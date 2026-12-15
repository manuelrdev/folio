//! Metadata extraction for every supported format.
use serde::{Deserialize, Serialize};
use std::path::Path;

pub mod audio;
pub mod comic;
pub mod epub;
pub mod fb2;
pub mod filename;
pub mod mobi;
pub mod online;
pub mod pdf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chapter {
    pub title: String,
    /// seconds from the start of the whole book
    pub start: f64,
    /// index into `parts` (multi-file audiobooks)
    pub part: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Part {
    pub path: String,
    pub duration: f64,
    pub title: String,
}

#[derive(Debug, Default)]
pub struct Extracted {
    pub title: Option<String>,
    pub authors: Vec<String>,
    pub series: Option<String>,
    pub series_index: Option<f64>,
    pub publisher: Option<String>,
    pub published: Option<String>,
    pub language: Option<String>,
    pub isbn: Option<String>,
    pub description: Option<String>,
    pub genres: Vec<String>,
    pub page_count: Option<i64>,
    pub duration: Option<f64>,
    pub cover: Option<Vec<u8>>,
    pub chapters: Option<Vec<Chapter>>,
    pub parts: Option<Vec<Part>>,
    pub manga_rtl: bool,
    pub file_count: i64,
    /// 0 = derived from the file name, 1 = embedded metadata
    pub quality: i64,
}

fn clean(s: Option<String>) -> Option<String> {
    s.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

pub fn extract(path: &Path, format: &str) -> Extracted {
    let mut ex = match format {
        "epub" => epub::extract(path).unwrap_or_default(),
        "mobi" | "azw3" | "azw" => mobi::extract(path).unwrap_or_default(),
        "fb2" => fb2::extract(path).unwrap_or_default(),
        "cbz" | "cbr" | "cb7" | "imgdir" => comic::extract(path, format).unwrap_or_default(),
        "m4b" | "mp3" | "m4a" | "opus" | "ogg" | "flac" => audio::extract_file(path).unwrap_or_default(),
        "audiodir" => audio::extract_dir(path).unwrap_or_default(),
        "pdf" => pdf::extract(path).unwrap_or_default(),
        _ => Extracted::default(),
    };
    ex.quality = 1;
    if ex.title.as_deref().map(filename::is_junk_title).unwrap_or(true) {
        ex.title = None;
    }
    // Smart filename fallback: fills gaps, and replaces titles that are just the raw name.
    let stem = if path.is_dir() {
        path.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string()
    } else {
        path.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string()
    };
    let title_is_name = ex.title.as_deref().map(|t| t == stem || t.contains(" -- ")).unwrap_or(true);
    if let Some(p) = filename::parse(&stem) {
        if title_is_name && !p.title.is_empty() {
            ex.title = Some(p.title);
            ex.quality = 0;
        }
        if ex.authors.is_empty() {
            ex.authors = p.authors;
        }
        ex.isbn = ex.isbn.or(p.isbn);
        ex.publisher = ex.publisher.or(p.publisher);
        // a year in the file name is the edition year; a PDF's creation date is not
        if format == "pdf" && p.year.is_some() {
            ex.published = p.year;
        } else {
            ex.published = ex.published.or(p.year);
        }
    } else if title_is_name {
        ex.quality = 0;
    }
    if let Some(t) = ex.title.as_deref() {
        ex.title = Some(filename::clean_title(t));
    }
    ex.language = ex.language.map(|l| filename::language_name(&l));
    ex.title = clean(ex.title);
    ex.publisher = clean(ex.publisher);
    ex.description = clean(ex.description);
    ex.series = clean(ex.series);
    ex.authors.retain(|a| !a.trim().is_empty());
    ex.genres.retain(|g| !g.trim().is_empty());
    if ex.file_count == 0 {
        ex.file_count = 1;
    }
    ex
}
