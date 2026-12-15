//! Smart parsing of common ebook / textbook file names, used when a file has no
//! usable embedded metadata.
use regex::Regex;
use std::sync::OnceLock;

#[derive(Debug, Default, PartialEq)]
pub struct ParsedName {
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<String>,
    pub publisher: Option<String>,
    pub isbn: Option<String>,
}

fn re(pat: &'static str, cell: &'static OnceLock<Regex>) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pat).unwrap())
}

/// Extract a valid-looking ISBN-13 or ISBN-10 from free text.
pub fn find_isbn(s: &str) -> Option<String> {
    static R: OnceLock<Regex> = OnceLock::new();
    let r = re(r"(?i)(?:isbn(?:-?1[03])?[:\s]*)?\b((?:97[89][-\s]?)?(?:\d[-\s]?){9}[\dX])\b", &R);
    for c in r.captures_iter(s) {
        let digits: String = c[1].chars().filter(|ch| ch.is_ascii_digit() || *ch == 'X' || *ch == 'x').collect();
        if digits.len() == 13 && (digits.starts_with("978") || digits.starts_with("979")) && isbn13_ok(&digits) {
            return Some(digits);
        }
        if digits.len() == 10 && isbn10_ok(&digits) {
            return Some(digits.to_uppercase());
        }
    }
    None
}

fn isbn13_ok(d: &str) -> bool {
    let sum: u32 = d.chars().enumerate().map(|(i, c)| c.to_digit(10).unwrap_or(0) * if i % 2 == 0 { 1 } else { 3 }).sum();
    sum % 10 == 0
}
fn isbn10_ok(d: &str) -> bool {
    let sum: u32 = d.chars().enumerate().map(|(i, c)| {
        let v = if c == 'X' || c == 'x' { 10 } else { c.to_digit(10).unwrap_or(99) };
        v * (10 - i as u32)
    }).sum();
    sum % 11 == 0
}

fn clean(s: &str) -> String {
    s.replace('_', " ").split_whitespace().collect::<Vec<_>>().join(" ").trim_matches(|c: char| c == '-' || c == '.' || c == ',' || c.is_whitespace()).to_string()
}

fn looks_like_person(s: &str) -> bool {
    let words: Vec<&str> = s.split_whitespace().collect();
    (1..=5).contains(&words.len())
        && !s.chars().any(|c| c.is_ascii_digit())
        && words.iter().all(|w| w.chars().next().map(|c| c.is_uppercase()).unwrap_or(false) || w.len() <= 3)
}

fn split_authors(s: &str) -> Vec<String> {
    let s = s.replace(" and ", ", ").replace(" & ", ", ").replace(';', ",");
    let parts: Vec<String> = s.split(',').map(clean).filter(|p| !p.is_empty()).collect();
    // "Herbert, Frank" is one person written surname-first
    if parts.len() == 2 && parts.iter().all(|p| !p.contains(' ')) {
        return vec![format!("{} {}", parts[1], parts[0])];
    }
    parts
}

/// Parse a file stem. Returns `None` when the name has no recognisable structure.
pub fn parse(stem: &str) -> Option<ParsedName> {
    static YEAR: OnceLock<Regex> = OnceLock::new();
    static HASH: OnceLock<Regex> = OnceLock::new();
    let year_re = re(r"^(1[5-9]\d\d|20\d\d)$", &YEAR);
    let hash_re = re(r"(?i)^[0-9a-f]{16,}$", &HASH);
    let stem = stem.replace('_', " ");

    // 1. "Title -- Author(s) -- Year -- Publisher -- isbn13 9781630576998 -- <hash> -- Anna's Archive"
    if stem.contains(" -- ") {
        let parts: Vec<String> = stem.split(" -- ").map(clean).filter(|p| !p.is_empty()).collect();
        let mut out = ParsedName { title: parts[0].clone(), ..Default::default() };
        if let Some(a) = parts.get(1) {
            if !year_re.is_match(a) && find_isbn(a).is_none() {
                out.authors = split_authors(a);
            }
        }
        for p in parts.iter().skip(2) {
            let low = p.to_lowercase();
            if year_re.is_match(p) {
                out.year = Some(p.clone());
            } else if low.contains("isbn") || find_isbn(p).is_some() && p.chars().filter(|c| c.is_ascii_digit()).count() >= 10 {
                if out.isbn.is_none() {
                    out.isbn = find_isbn(p);
                }
            } else if hash_re.is_match(p) || low.contains("archive") || low.contains("libgen") || low.contains("z-lib") {
                // download-site noise
            } else if out.publisher.is_none() && p.len() > 1 {
                out.publisher = Some(p.clone());
            }
        }
        return Some(out);
    }

    // strip a trailing "(2019)" / "[2019]" year
    static TRAIL: OnceLock<Regex> = OnceLock::new();
    let trail = re(r"\s*[\(\[]((?:1[5-9]|20)\d\d)[\)\]]\s*$", &TRAIL);
    let mut year = None;
    let mut body = stem.trim().to_string();
    if let Some(c) = trail.captures(&body) {
        year = Some(c[1].to_string());
        body = trail.replace(&body, "").to_string();
    }
    let isbn = find_isbn(&body);

    // 2. "[Author] Title"
    static BRACKET: OnceLock<Regex> = OnceLock::new();
    if let Some(c) = re(r"^\[([^\]]+)\]\s*(.+)$", &BRACKET).captures(&body) {
        return Some(ParsedName { title: clean(&c[2]), authors: split_authors(&c[1]), year, isbn, publisher: None });
    }

    // 3. "Author - Title"
    if let Some((left, right)) = body.split_once(" - ") {
        let (left, right) = (clean(left), clean(right));
        if looks_like_person(&left) && !right.is_empty() {
            return Some(ParsedName { title: right, authors: split_authors(&left), year, isbn, publisher: None });
        }
    }
    if year.is_some() || isbn.is_some() {
        return Some(ParsedName { title: clean(&body), authors: vec![], year, isbn, publisher: None });
    }
    None
}

/// Embedded titles that are really junk produced by authoring tools.
pub fn is_junk_title(t: &str) -> bool {
    let l = t.trim().to_lowercase();
    l.is_empty()
        || l == "untitled"
        || l.starts_with("microsoft word")
        || l.ends_with(".doc") || l.ends_with(".docx") || l.ends_with(".pdf") || l.ends_with(".indd") || l.ends_with(".qxd")
        || l.chars().all(|c| !c.is_alphabetic())
}
