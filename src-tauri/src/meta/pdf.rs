use super::Extracted;
use std::path::Path;

/// Files larger than this skip in-Rust parsing (the reader fills the page count later)
/// to keep memory low while scanning big textbooks on slow drives.
const MAX_PARSE_BYTES: u64 = 120 * 1024 * 1024;

pub fn extract(path: &Path) -> Option<Extracted> {
    let f = crate::util::open_read(path).ok()?;
    if f.metadata().ok()?.len() > MAX_PARSE_BYTES {
        return None;
    }
    let meta = lopdf::Document::load_metadata_from(std::io::BufReader::new(f)).ok()?;
    let mut ex = Extracted::default();
    if meta.page_count > 0 {
        ex.page_count = Some(meta.page_count as i64);
    }
    ex.title = meta.title.filter(|t| !super::filename::is_junk_title(t));
    ex.authors = meta
        .author
        .map(|a| a.split(&[';', '&'][..]).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();
    ex.description = meta.subject.filter(|s| s.len() > 20);
    ex.published = meta
        .creation_date
        .and_then(|d| d.trim_start_matches("D:").get(0..4).map(|y| y.to_string()))
        .filter(|y| y.chars().all(|c| c.is_ascii_digit()));
    Some(ex)
}
