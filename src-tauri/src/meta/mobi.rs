use super::Extracted;
use base64::Engine;
use mobi::headers::ExthRecord;
use mobi::Mobi;
use std::path::Path;

fn cover_index(m: &Mobi) -> Option<usize> {
    let rec = m.metadata.exth.get_record(ExthRecord::CoverOffset)?;
    let bytes = rec.first()?;
    if bytes.len() >= 4 {
        Some(u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as usize)
    } else {
        None
    }
}

pub fn extract(path: &Path) -> Option<Extracted> {
    let m = Mobi::from_read(crate::util::open_read(path).ok()?).ok()?;
    let mut ex = Extracted::default();
    let t = m.title();
    ex.title = if t.trim().is_empty() { None } else { Some(t) };
    ex.authors = m
        .author()
        .map(|a| a.split(&['&', ';'][..]).map(|s| s.trim().to_string()).collect())
        .unwrap_or_default();
    ex.publisher = m.publisher();
    ex.description = m.description().map(|d| crate::util::strip_html(&d));
    ex.isbn = m.isbn();
    ex.published = m.publish_date().map(|d| d.chars().take(10).collect());
    let images = m.image_records();
    let idx = cover_index(&m).unwrap_or(0);
    ex.cover = images.get(idx).or(images.first()).map(|r| r.content.to_vec());
    let len = m.content_as_string_lossy().len() as f64;
    ex.page_count = Some((len / 2600.0).ceil().max(1.0) as i64);
    Some(ex)
}

/// Convert MOBI/AZW3 text to HTML with inlined images (`recindex` → data URI).
pub fn to_html(path: &Path) -> Result<String, String> {
    let m = Mobi::from_read(crate::util::open_read(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let html = m.content_as_string_lossy();
    let images = m.image_records();
    let re = regex::Regex::new(r#"(?i)<img([^>]*?)recindex\s*=\s*["']?0*(\d+)["']?([^>]*)>"#).unwrap();
    let out = re.replace_all(&html, |caps: &regex::Captures| {
        let n: usize = caps[2].parse().unwrap_or(1);
        match images.get(n.saturating_sub(1)) {
            Some(rec) => {
                let mime = crate::meta::audio::sniff_mime(rec.content);
                let b64 = base64::engine::general_purpose::STANDARD.encode(rec.content);
                format!("<img{} src=\"data:{};base64,{}\"{}>", &caps[1], mime, b64, &caps[3])
            }
            None => String::new(),
        }
    });
    // KF8 text may contain <mbp:pagebreak/> markers; turn them into breaks
    let out = out.replace("<mbp:pagebreak/>", "<div class=\"pagebreak\"></div>");
    Ok(out)
}
