use super::{Chapter, Extracted, Part};
use crate::util::{natural_cmp, AUDIO_TRACK_EXTS};
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::tag::{Accessor, ItemKey};
use std::path::Path;

pub fn sniff_mime(b: &[u8]) -> &'static str {
    if b.starts_with(&[0x89, b'P', b'N', b'G']) { "image/png" }
    else if b.starts_with(b"GIF8") { "image/gif" }
    else if b.len() > 12 && &b[8..12] == b"WEBP" { "image/webp" }
    else { "image/jpeg" }
}

struct Basic {
    title: Option<String>,
    album: Option<String>,
    artist: Option<String>,
    album_artist: Option<String>,
    genre: Option<String>,
    year: Option<String>,
    comment: Option<String>,
    publisher: Option<String>,
    series: Option<String>,
    duration: f64,
    cover: Option<Vec<u8>>,
}

fn read_basic(path: &Path) -> Option<Basic> {
    let tagged = {
        let mut f = crate::util::open_read(path).ok()?;
        lofty::read_from(&mut f).ok()?
    };
    let duration = tagged.properties().duration().as_secs_f64();
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag());
    let mut b = Basic {
        title: None, album: None, artist: None, album_artist: None, genre: None,
        year: None, comment: None, publisher: None, series: None, duration, cover: None,
    };
    if let Some(tag) = tag {
        b.title = tag.title().map(|s| s.to_string());
        b.album = tag.album().map(|s| s.to_string());
        b.artist = tag.artist().map(|s| s.to_string());
        b.genre = tag.genre().map(|s| s.to_string());
        b.comment = tag.comment().map(|s| s.to_string());
        b.album_artist = tag.get_string(&ItemKey::AlbumArtist).map(|s| s.to_string());
        b.year = tag
            .get_string(&ItemKey::RecordingDate)
            .or_else(|| tag.get_string(&ItemKey::Year))
            .map(|s| s.to_string());
        b.publisher = tag.get_string(&ItemKey::Publisher).or_else(|| tag.get_string(&ItemKey::Label)).map(|s| s.to_string());
        b.series = tag.get_string(&ItemKey::Movement).or_else(|| tag.get_string(&ItemKey::ContentGroup)).map(|s| s.to_string());
        b.cover = tag.pictures().first().map(|p| p.data().to_vec());
    }
    Some(b)
}

fn split_people(s: &str) -> Vec<String> {
    s.split(&[';', '/', '&'][..])
        .map(|a| a.trim().to_string())
        .filter(|a| !a.is_empty())
        .collect()
}

pub fn extract_file(path: &Path) -> Option<Extracted> {
    let b = read_basic(path)?;
    let mut ex = Extracted::default();
    ex.title = b.album.clone().or(b.title.clone());
    ex.authors = split_people(b.album_artist.as_deref().or(b.artist.as_deref()).unwrap_or(""));
    ex.genres = b.genre.map(|g| split_people(&g)).unwrap_or_default();
    ex.published = b.year;
    ex.publisher = b.publisher;
    ex.series = b.series;
    ex.description = b.comment;
    ex.duration = Some(b.duration);
    ex.cover = b.cover;
    let ext = crate::util::ext_of(path);
    if ext == "m4b" || ext == "m4a" {
        let tag = crate::util::open_read(path).ok().and_then(|f| mp4ameta::Tag::read_from(&mut std::io::BufReader::new(f)).ok());
        if let Some(tag) = tag {
            let chapters: Vec<Chapter> = tag
                .chapters()
                .iter()
                .map(|c| Chapter { title: c.title.clone(), start: c.start.as_secs_f64(), part: 0 })
                .collect();
            if !chapters.is_empty() {
                ex.chapters = Some(chapters);
            }
            if ex.description.is_none() {
                ex.description = tag.description().map(|s| s.to_string());
            }
        }
    }
    ex.parts = Some(vec![Part {
        path: path.to_string_lossy().to_string(),
        duration: b.duration,
        title: ex.title.clone().unwrap_or_default(),
    }]);
    Some(ex)
}

/// A folder of audio tracks treated as one audiobook; each track becomes a chapter.
pub fn extract_dir(dir: &Path) -> Option<Extracted> {
    let mut tracks: Vec<std::path::PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.is_file() && AUDIO_TRACK_EXTS.contains(&crate::util::ext_of(p).as_str()))
        .collect();
    tracks.sort_by(|a, b| natural_cmp(&a.to_string_lossy(), &b.to_string_lossy()));
    if tracks.is_empty() {
        return None;
    }
    let mut ex = Extracted::default();
    let mut parts = vec![];
    let mut chapters = vec![];
    let mut total = 0.0;
    for (i, t) in tracks.iter().enumerate() {
        let b = read_basic(t);
        let dur = b.as_ref().map(|b| b.duration).unwrap_or(0.0);
        let title = b
            .as_ref()
            .and_then(|b| b.title.clone())
            .unwrap_or_else(|| crate::util::title_from_path(t));
        if i == 0 {
            if let Some(b) = &b {
                ex.title = b.album.clone();
                ex.authors = split_people(b.album_artist.as_deref().or(b.artist.as_deref()).unwrap_or(""));
                ex.genres = b.genre.as_deref().map(split_people).unwrap_or_default();
                ex.published = b.year.clone();
                ex.publisher = b.publisher.clone();
                ex.description = b.comment.clone();
                ex.cover = b.cover.clone();
            }
        }
        chapters.push(Chapter { title: title.clone(), start: total, part: i });
        parts.push(Part { path: t.to_string_lossy().to_string(), duration: dur, title });
        total += dur;
    }
    if ex.cover.is_none() {
        // folder.jpg / cover.jpg next to the tracks
        for name in ["cover.jpg", "cover.png", "folder.jpg", "folder.png", "Cover.jpg", "Folder.jpg"] {
            if let Ok(bytes) = crate::util::read_file(&dir.join(name)) {
                ex.cover = Some(bytes);
                break;
            }
        }
    }
    ex.duration = Some(total);
    ex.file_count = parts.len() as i64;
    ex.chapters = Some(chapters);
    ex.parts = Some(parts);
    Some(ex)
}
