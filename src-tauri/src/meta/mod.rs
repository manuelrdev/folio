//! Metadata extraction for every supported format.
use serde::{Deserialize, Serialize};
use std::path::Path;

pub mod audio;
pub mod comic;
pub mod epub;
pub mod fb2;
pub mod mobi;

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
        _ => Extracted::default(), // pdf: page count & cover are filled in lazily by the reader
    };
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
