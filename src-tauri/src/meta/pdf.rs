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

/// Largest PDF we fully parse to read copyright-page text (memory guard).
const MAX_TEXT_SCAN_BYTES: u64 = 250 * 1024 * 1024;

/// Look for an ISBN on the first pages (title / copyright page) and the last two.
/// Runs only on the background enrichment path, never during the folder scan.
pub fn scan_isbn(path: &Path) -> Option<String> {
    let len = std::fs::metadata(path).ok()?.len();
    if len > MAX_TEXT_SCAN_BYTES {
        log::info!("isbn scan skipped for {path:?}: {len} bytes");
        return None;
    }
    let bytes = crate::util::read_file(path).ok()?;
    let doc = match lopdf::Document::load_mem(&bytes) {
        Ok(d) => d,
        Err(e) => {
            log::warn!("isbn scan: cannot parse {path:?}: {e}");
            return None;
        }
    };
    drop(bytes);
    let total = doc.get_pages().len() as u32;
    let mut pages: Vec<u32> = (1..=total.min(8)).collect();
    pages.extend([total.saturating_sub(1), total].iter().filter(|p| **p > 8));
    for p in pages {
        if let Ok(text) = doc.extract_text_with_limit(&[p], 8 * 1024 * 1024) {
            if let Some(i) = super::filename::find_isbn(&text) {
                log::info!("isbn {i} found on page {p} of {path:?}");
                return Some(i);
            }
        }
    }
    None
}
