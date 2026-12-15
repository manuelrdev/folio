//! Smart parsing of common ebook / textbook file names (Anna's Archive,
//! Z-Library, LibGen, "Author - Title (Year)", "[Author] Title"), used before
//! any online lookup and whenever a file has no usable embedded metadata.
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

fn digits_of(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_digit() || *c == 'X' || *c == 'x').collect::<String>().to_uppercase()
}

fn valid_isbn(d: &str) -> bool {
    match d.len() {
        13 => (d.starts_with("978") || d.starts_with("979")) && isbn13_ok(d),
        10 => isbn10_ok(d),
        _ => false,
    }
}

/// Find a valid ISBN-13 (preferred) or ISBN-10 anywhere in free text
/// (file names, PDF copyright pages, OPF identifiers). Checksums are verified.
pub fn find_isbn(s: &str) -> Option<String> {
    static LABELED: OnceLock<Regex> = OnceLock::new();
    static BARE13: OnceLock<Regex> = OnceLock::new();
    static BARE10: OnceLock<Regex> = OnceLock::new();
    let labeled = re(r"(?i)isbn(?:[-\s]?1[03])?[\s:_\-–]*((?:97[89][\s\-–]?)?(?:\d[\s\-–]?){9}[\dXx])", &LABELED);
    let bare13 = re(r"\b(97[89](?:[\s\-–]?\d){10})\b", &BARE13);
    let bare10 = re(r"\b(\d{9}[\dXx])\b", &BARE10);
    let mut ten: Option<String> = None;
    for c in labeled.captures_iter(s) {
        let d = digits_of(&c[1]);
        if d.len() == 13 && valid_isbn(&d) {
            return Some(d);
        }
        if d.len() == 10 && valid_isbn(&d) && ten.is_none() {
            ten = Some(d);
        }
    }
    for c in bare13.captures_iter(s) {
        let d = digits_of(&c[1]);
        if valid_isbn(&d) {
            return Some(d);
        }
    }
    if ten.is_some() {
        return ten;
    }
    bare10.captures_iter(s).map(|c| digits_of(&c[1])).find(|d| valid_isbn(d))
}

fn isbn13_ok(d: &str) -> bool {
    let sum: u32 = d.chars().enumerate().map(|(i, c)| c.to_digit(10).unwrap_or(0) * if i % 2 == 0 { 1 } else { 3 }).sum();
    sum % 10 == 0
}
fn isbn10_ok(d: &str) -> bool {
    let sum: u32 = d
        .chars()
        .enumerate()
        .map(|(i, c)| {
            let v = if c == 'X' || c == 'x' { 10 } else { c.to_digit(10).unwrap_or(99) };
            v * (10 - i as u32)
        })
        .sum();
    sum % 11 == 0
}

fn clean(s: &str) -> String {
    s.replace('_', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches(|c: char| c == '-' || c == '.' || c == ',' || c == ';' || c.is_whitespace())
        .to_string()
}

fn looks_like_person(s: &str) -> bool {
    let words: Vec<&str> = s.split_whitespace().collect();
    (1..=5).contains(&words.len())
        && !s.chars().any(|c| c.is_ascii_digit())
        && words.iter().all(|w| w.chars().next().map(|c| c.is_uppercase()).unwrap_or(false) || w.len() <= 3)
}

fn split_authors(s: &str) -> Vec<String> {
    let s = s.replace(" and ", ", ").replace(" & ", ", ").replace(';', ",");
    let parts: Vec<String> = s.split(',').map(clean).filter(|p| !p.is_empty() && p.to_lowercase() != "et al").collect();
    // "Herbert, Frank" is one person written surname-first
    if parts.len() == 2 && parts.iter().all(|p| !p.contains(' ')) {
        return vec![format!("{} {}", parts[1], parts[0])];
    }
    let mut out: Vec<String> = vec![];
    for p in parts {
        if !out.contains(&p) {
            out.push(p);
        }
    }
    out
}

fn find_year(s: &str) -> Option<String> {
    static YEAR: OnceLock<Regex> = OnceLock::new();
    re(r"\b(1[5-9]\d\d|20\d\d)\b", &YEAR).find_iter(s).last().map(|m| m.as_str().to_string())
}

/// Segments that are download-site noise: content hashes, site names.
fn is_noise(seg: &str) -> bool {
    static HASH: OnceLock<Regex> = OnceLock::new();
    let l = seg.to_lowercase();
    re(r"(?i)^[0-9a-f]{16,}$", &HASH).is_match(seg.trim())
        || l.contains("anna's archive") || l.contains("anna’s archive") || l.contains("annas archive")
        || l.contains("z-library") || l.contains("zlibrary") || l.contains("z-lib") || l.contains("libgen")
        || l.contains("1lib") || l.contains("b-ok")
}

/// Year / edition segment such as "2025", "15, 2022", "2nd ed., 2019".
fn is_year_segment(seg: &str) -> bool {
    if find_year(seg).is_none() {
        return false;
    }
    let letters = seg.chars().filter(|c| c.is_alphabetic()).count();
    let l = seg.to_lowercase();
    letters == 0 || (letters <= 12 && (l.contains("ed") || l.contains("edition") || l.contains("rev")))
}

fn dedupe_publisher(seg: &str) -> String {
    let mut out: Vec<String> = vec![];
    for p in seg.split(';').map(clean).filter(|p| !p.is_empty()) {
        if !out.iter().any(|o| o.eq_ignore_ascii_case(&p)) {
            out.push(p);
        }
    }
    out.join("; ")
}

/// Remove download-site suffixes and a trailing "(2022)" / "[2022]" from a title.
pub fn clean_title(t: &str) -> String {
    static TRAIL_YEAR: OnceLock<Regex> = OnceLock::new();
    static SITE: OnceLock<Regex> = OnceLock::new();
    let t = re(r"(?i)\s*[\(\[](?:anna['’]?s archive|z-library|z-lib(?:\.org)?|libgen(?:\.\w+)?)[\)\]]", &SITE).replace_all(t, "");
    let t = re(r"\s*[\(\[]((?:1[5-9]|20)\d\d)[\)\]]\s*$", &TRAIL_YEAR).replace(&t, "");
    clean(&t)
}

/// A shorter title for catalogue searches: no edition, parentheticals or brackets.
/// "Thomas’ Calculus: Early Transcendentals, 15th Edition (2022)" → "Thomas' Calculus: Early Transcendentals"
pub fn search_title(t: &str) -> String {
    static PAREN: OnceLock<Regex> = OnceLock::new();
    static EDITION: OnceLock<Regex> = OnceLock::new();
    let t = t.replace(['’', '‘'], "'").replace(['“', '”'], "\"");
    let t = re(r"\s*[\(\[][^\)\]]*[\)\]]", &PAREN).replace_all(&t, "");
    let t = re(r"(?i)[,:;\-–]?\s*\b(?:\d+(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|revised|international|global|updated)\s+(?:edition|ed\.?)\b.*$", &EDITION)
        .replace(&t, "");
    clean(&t)
}

/// Parse a file stem. Returns `None` when the name has no recognisable structure.
pub fn parse(stem: &str) -> Option<ParsedName> {
    let stem = stem.replace('_', " ");
    let isbn_anywhere = find_isbn(&stem);

    // 1. "Title -- Author(s) -- Year -- Publisher -- isbn13 … -- <hash> -- Anna's Archive"
    if stem.contains(" -- ") {
        let parts: Vec<String> = stem.split(" -- ").map(clean).filter(|p| !p.is_empty()).collect();
        let mut out = ParsedName { title: clean_title(&parts[0]), ..Default::default() };
        if let Some(a) = parts.get(1) {
            if !is_year_segment(a) && find_isbn(a).is_none() && !is_noise(a) {
                out.authors = split_authors(a);
            }
        }
        for p in parts.iter().skip(2) {
            if is_noise(p) {
                continue;
            }
            if p.to_lowercase().contains("isbn") || (find_isbn(p).is_some() && p.chars().filter(|c| c.is_ascii_digit()).count() >= 10) {
                continue; // handled by isbn_anywhere
            }
            if is_year_segment(p) {
                if out.year.is_none() {
                    out.year = find_year(p);
                }
            } else if out.publisher.is_none() && p.chars().any(|c| c.is_alphabetic()) {
                out.publisher = Some(dedupe_publisher(p));
            }
        }
        out.year = out.year.or_else(|| find_year(&parts[0]).filter(|_| parts[0].contains('(') || parts[0].contains('[')));
        out.isbn = isbn_anywhere;
        return Some(out);
    }

    // strip a trailing "(2019)" / "[2019]" year
    static TRAIL: OnceLock<Regex> = OnceLock::new();
    let trail = re(r"\s*[\(\[]((?:1[5-9]|20)\d\d)[\)\]]\s*$", &TRAIL);
    let mut year = None;
    let mut body = clean_title(stem.trim());
    if let Some(c) = trail.captures(stem.trim()) {
        year = Some(c[1].to_string());
        body = clean(&trail.replace(&body, ""));
    }
    let isbn = isbn_anywhere;
    if let Some(i) = &isbn {
        // "Some Title 9781234567897" → drop the number from the title
        body = clean(&body.replace(i.as_str(), "").replace("isbn", "").replace("ISBN", ""));
    }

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
        || l.ends_with(".doc")
        || l.ends_with(".docx")
        || l.ends_with(".pdf")
        || l.ends_with(".indd")
        || l.ends_with(".qxd")
        || l.chars().all(|c| !c.is_alphabetic())
}

/// Map ISO 639-1/-2 codes (and MARC codes) to English language names.
pub fn language_name(code: &str) -> String {
    let c = code.trim().to_lowercase();
    let c = c.trim_start_matches("/languages/");
    let base = c.split(['-', '_']).next().unwrap_or(c);
    let name = match base {
        "en" | "eng" => "English",
        "es" | "spa" => "Spanish",
        "fr" | "fre" | "fra" => "French",
        "de" | "ger" | "deu" => "German",
        "it" | "ita" => "Italian",
        "pt" | "por" => "Portuguese",
        "nl" | "dut" | "nld" => "Dutch",
        "ru" | "rus" => "Russian",
        "ja" | "jpn" => "Japanese",
        "zh" | "chi" | "zho" => "Chinese",
        "ko" | "kor" => "Korean",
        "ar" | "ara" => "Arabic",
        "pl" | "pol" => "Polish",
        "sv" | "swe" => "Swedish",
        "da" | "dan" => "Danish",
        "no" | "nor" | "nb" | "nob" => "Norwegian",
        "fi" | "fin" => "Finnish",
        "tr" | "tur" => "Turkish",
        "el" | "gre" | "ell" => "Greek",
        "he" | "heb" => "Hebrew",
        "hi" | "hin" => "Hindi",
        "cs" | "cze" | "ces" => "Czech",
        "hu" | "hun" => "Hungarian",
        "ro" | "rum" | "ron" => "Romanian",
        "uk" | "ukr" => "Ukrainian",
        "ca" | "cat" => "Catalan",
        "la" | "lat" => "Latin",
        "id" | "ind" => "Indonesian",
        "vi" | "vie" => "Vietnamese",
        "th" | "tha" => "Thai",
        "fa" | "per" | "fas" => "Persian",
        _ => return code.trim().to_string(),
    };
    name.to_string()
}
