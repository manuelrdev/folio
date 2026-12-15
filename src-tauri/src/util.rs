use std::cmp::Ordering;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub const BOOK_EXTS: &[&str] = &["epub", "pdf", "mobi", "azw3", "azw", "fb2"];
pub const COMIC_EXTS: &[&str] = &["cbz", "cbr", "cb7"];
pub const AUDIO_SINGLE_EXTS: &[&str] = &["m4b"];
pub const AUDIO_TRACK_EXTS: &[&str] = &["mp3", "m4a", "opus", "ogg", "flac"];
pub const IMAGE_EXTS: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "bmp"];

pub fn ext_of(p: &Path) -> String {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default()
}

pub fn is_image_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    IMAGE_EXTS.iter().any(|e| lower.ends_with(&format!(".{e}")))
}

/// Category of a format string: "book" | "comic" | "audio".
pub fn category_of(format: &str) -> &'static str {
    match format {
        "cbz" | "cbr" | "cb7" | "imgdir" => "comic",
        "m4b" | "mp3" | "m4a" | "opus" | "ogg" | "flac" | "audiodir" => "audio",
        _ => "book",
    }
}

/// Normalised key used to group multiple formats of the same work.
pub fn work_key(title: &str, author: &str) -> String {
    fn norm(s: &str) -> String {
        let s = s.to_lowercase();
        let s = s.split(&[':', '(', '['][..]).next().unwrap_or("").to_string();
        s.chars()
            .filter(|c| c.is_alphanumeric())
            .collect::<String>()
    }
    let a = author.split(&[';', ',', '&'][..]).next().unwrap_or("");
    // last name only so "J. R. R. Tolkien" == "Tolkien, J.R.R."
    let a_norm = {
        let parts: Vec<&str> = a.split_whitespace().collect();
        if a.contains(',') {
            parts.first().copied().unwrap_or("").to_string()
        } else {
            parts.last().copied().unwrap_or("").to_string()
        }
    };
    format!("{}|{}", norm(title), norm(&a_norm))
}

/// Natural ("human") ordering for file names: page2 < page10.
pub fn natural_cmp(a: &str, b: &str) -> Ordering {
    let mut ai = a.chars().peekable();
    let mut bi = b.chars().peekable();
    loop {
        match (ai.peek(), bi.peek()) {
            (None, None) => return Ordering::Equal,
            (None, _) => return Ordering::Less,
            (_, None) => return Ordering::Greater,
            (Some(ca), Some(cb)) if ca.is_ascii_digit() && cb.is_ascii_digit() => {
                let mut na = String::new();
                while let Some(c) = ai.peek() {
                    if c.is_ascii_digit() { na.push(*c); ai.next(); } else { break; }
                }
                let mut nb = String::new();
                while let Some(c) = bi.peek() {
                    if c.is_ascii_digit() { nb.push(*c); bi.next(); } else { break; }
                }
                let na_t = na.trim_start_matches('0');
                let nb_t = nb.trim_start_matches('0');
                let ord = na_t.len().cmp(&nb_t.len()).then_with(|| na_t.cmp(nb_t));
                if ord != Ordering::Equal { return ord; }
            }
            (Some(_), Some(_)) => {
                let ca = ai.next().unwrap().to_ascii_lowercase();
                let cb = bi.next().unwrap().to_ascii_lowercase();
                if ca != cb { return ca.cmp(&cb); }
            }
        }
    }
}

/// Title from a file name: strips extension, underscores and trailing bracketed tags.
pub fn title_from_path(p: &Path) -> String {
    let stem = if p.is_dir() {
        p.file_name().and_then(|s| s.to_str()).unwrap_or("Untitled").to_string()
    } else {
        p.file_stem().and_then(|s| s.to_str()).unwrap_or("Untitled").to_string()
    };
    let s = stem.replace('_', " ");
    let re = regex::Regex::new(r"\s*[\[(][^\])]*[\])]\s*$").unwrap();
    let s = re.replace_all(&s, "").to_string();
    let s = s.trim();
    if s.is_empty() { stem } else { s.to_string() }
}

pub fn strip_html(s: &str) -> String {
    let re = regex::Regex::new(r"<[^>]+>").unwrap();
    let out = re.replace_all(s, " ");
    let out = out
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ");
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn mime_for(name: &str) -> &'static str {
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".png") { "image/png" }
    else if lower.ends_with(".webp") { "image/webp" }
    else if lower.ends_with(".gif") { "image/gif" }
    else if lower.ends_with(".bmp") { "image/bmp" }
    else { "image/jpeg" }
}

/// Open a book file read-only without ever locking it against Explorer, OneDrive
/// or other apps. On Windows this passes FILE_SHARE_READ | FILE_SHARE_WRITE |
/// FILE_SHARE_DELETE explicitly; the handle is dropped as soon as the caller's
/// scope ends.
pub fn open_read(p: &Path) -> std::io::Result<std::fs::File> {
    let mut o = std::fs::OpenOptions::new();
    o.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        o.share_mode(0x1 | 0x2 | 0x4);
    }
    o.open(p)
}

/// Read a whole file through [`open_read`] in one tightly scoped call.
pub fn read_file(p: &Path) -> std::io::Result<Vec<u8>> {
    use std::io::Read;
    let mut f = open_read(p)?;
    let mut v = Vec::with_capacity(f.metadata().map(|m| m.len() as usize).unwrap_or(0));
    f.read_to_end(&mut v)?;
    Ok(v)
}

/// Read at most `limit` bytes from the start of a file.
pub fn read_head(p: &Path, limit: usize) -> std::io::Result<Vec<u8>> {
    use std::io::Read;
    let f = open_read(p)?;
    let mut v = Vec::with_capacity(limit);
    f.take(limit as u64).read_to_end(&mut v)?;
    Ok(v)
}
