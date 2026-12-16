//! Library taxonomy: one clean genre per book, auto-detected series, tidy publishers.
//!
//! Imported metadata stores every raw subject tag (`dc:subject`, PDF keywords, Open
//! Library subjects…) in `books.subjects`. From those, `normalize_library` derives a
//! single curated genre per book, detects series from metadata and title patterns,
//! cleans publisher names, and makes every book of a series (and every edition of the
//! same title) share one genre. It runs at startup and after every import / metadata
//! fetch, and never touches a field the user edited (`*_manual` flags).

use once_cell::sync::Lazy;
use regex::Regex;
use rusqlite::{params, Connection};
use std::collections::HashMap;

/// Curated genres, most specific first within a tier.
/// Tier 3 = specific, 2 = broad ("Fiction"), 1 = audience only ("Children's").
struct Rule {
    genre: &'static str,
    tier: u8,
    /// Whole words or phrases; a trailing `*` matches any word starting with it.
    keywords: &'static [&'static str],
}

const RULES: &[Rule] = &[
    Rule { genre: "Manga & Comics", tier: 3, keywords: &["manga", "comic*", "graphic novel*", "bande dessinee", "manhwa", "manhua", "historietas"] },
    Rule { genre: "Science Fiction", tier: 3, keywords: &["science fiction", "sci fi", "scifi", "ciencia ficcion", "ficcao cientifica", "science fiction fantasy", "space opera", "cyberpunk", "dystopia*", "time travel", "sf space", "sf cyberpunk", "sf social", "sf heroic"] },
    Rule { genre: "Fantasy", tier: 3, keywords: &["fantasy", "fantasia", "fantastico", "fantastica", "fantastique", "phantastik", "sf fantasy", "magic", "wizards", "witches", "sorcery", "dragons", "epic fantasy", "high fantasy", "urban fantasy", "fairy tales"] },
    Rule { genre: "Mystery & Thriller", tier: 3, keywords: &["mystery", "mysteries", "thriller*", "suspense", "detective*", "crime fiction", "policial", "policiaca", "noir", "det classic", "det crime", "det police", "detective and mystery stories"] },
    Rule { genre: "Horror", tier: 3, keywords: &["horror", "terror", "horror tales", "ghost stories"] },
    Rule { genre: "Romance", tier: 3, keywords: &["romance", "love stories", "romantic*", "love romance"] },
    Rule { genre: "Historical Fiction", tier: 3, keywords: &["historical fiction", "novela historica", "romance historico", "prose history"] },
    Rule { genre: "Poetry", tier: 3, keywords: &["poetry", "poems", "poesia", "poesie", "verse"] },
    Rule { genre: "Drama", tier: 3, keywords: &["drama", "plays", "theater", "theatre", "teatro"] },
    Rule { genre: "Mathematics", tier: 3, keywords: &["mathemat*", "matematica*", "matematika", "calculus", "calculo", "algebra*", "geometr*", "trigonometr*", "statistic*", "estadistica", "probabilit*", "arithmetic", "topology", "number theory", "differential equations", "linear algebra", "analysis mathematics", "functions"] },
    Rule { genre: "Computer Science", tier: 3, keywords: &["computer science", "computer architecture", "computer organization", "computer program*", "programming", "programacion", "programacao", "software*", "algorithm*", "data structures", "databases", "database*", "operating systems", "computer networks", "artificial intelligence", "machine learning", "computers", "computing", "informatica", "c programming language", "c language", "python", "java", "javascript", "c++", "web development", "cybersecurity", "computer security"] },
    Rule { genre: "Engineering & Electronics", tier: 3, keywords: &["engineering", "ingenieria", "engenharia", "electronic*", "electric*", "elektron*", "elektrisch*", "circuit*", "logic design", "logic circuits", "digital electronics", "digital integrated circuits", "integrated circuits", "microprocessor*", "microcontroller*", "semiconductor*", "solid state electronics", "signal processing", "vlsi", "embedded systems", "mechanical*", "cad", "computer aided design", "solidworks", "autocad", "robotics", "control systems", "telecommunication*", "bauelement"] },
    Rule { genre: "Physics", tier: 3, keywords: &["physics", "fisica", "physik", "mechanics", "quantum*", "thermodynamics", "astronomy", "astrophysics", "cosmology", "relativity"] },
    Rule { genre: "Chemistry", tier: 3, keywords: &["chemistry", "quimica", "chemie", "biochemistry"] },
    Rule { genre: "Biology & Medicine", tier: 3, keywords: &["biology", "biologia", "medicine", "medical", "medicina", "anatomy", "physiology", "genetics", "neuroscience", "ecology", "zoology", "botany", "nursing", "health sciences"] },
    Rule { genre: "Business & Economics", tier: 3, keywords: &["business", "economics", "economia", "finance", "management", "marketing", "accounting", "entrepreneurship", "investing", "investment*"] },
    Rule { genre: "Psychology", tier: 3, keywords: &["psychology", "psicologia", "psychotherapy"] },
    Rule { genre: "Philosophy", tier: 3, keywords: &["philosophy", "filosofia", "philosophie", "ethics", "metaphysics"] },
    Rule { genre: "Religion & Spirituality", tier: 3, keywords: &["religion", "religio*", "spiritual*", "theology", "bible", "christianity", "islam", "buddhism"] },
    Rule { genre: "Biography & Memoir", tier: 3, keywords: &["biography", "biografia", "autobiography", "memoir*", "memorias"] },
    Rule { genre: "History", tier: 3, keywords: &["history", "historia", "histoire", "geschichte", "world war*", "ancient civilization*", "civilization"] },
    Rule { genre: "Politics & Society", tier: 3, keywords: &["politics", "political science", "sociology", "social science*", "government", "law", "derecho"] },
    Rule { genre: "Self-Help", tier: 3, keywords: &["self help", "self improvement", "personal development", "autoayuda", "motivation*", "productivity"] },
    Rule { genre: "Cooking", tier: 3, keywords: &["cooking", "cookbook*", "recipes", "cocina", "culinary"] },
    Rule { genre: "Art & Design", tier: 3, keywords: &["art", "arts", "painting", "drawing", "photography", "graphic design", "architecture", "illustration"] },
    Rule { genre: "Music", tier: 3, keywords: &["music", "musica", "musical instruments"] },
    Rule { genre: "Travel", tier: 3, keywords: &["travel", "viajes", "guidebooks"] },
    Rule { genre: "Language & Reference", tier: 3, keywords: &["dictionar*", "grammar", "language learning", "encyclopedia*", "reference", "linguistics"] },
    Rule { genre: "Health & Fitness", tier: 3, keywords: &["health", "fitness", "nutrition", "diet*", "exercise"] },
    Rule { genre: "Fiction", tier: 2, keywords: &["fiction", "novel", "novels", "novela", "romance novel", "ficcion", "ficcao", "roman", "prose", "literatura", "short stories", "cuentos", "prose classic", "prose contemporary", "literary fiction", "classics"] },
    Rule { genre: "Children's", tier: 1, keywords: &["juvenile*", "juvenil", "children*", "childrens", "child", "kids", "infantil", "young adult", "ya", "teen*", "child sf", "child tale", "child adv"] },
];

/// Title words that identify a genre when the subjects don't (only tier-3 genres).
const TITLE_RULES: &[(&str, &[&str])] = &[
    ("Mathematics", &["calculus", "calculo", "algebra", "geometry", "trigonometry", "statistics", "probability", "mathematics", "matematica", "matematicas", "precalculus", "differential equations"]),
    ("Computer Science", &["programming", "programar", "programacion", "programacao", "algorithms", "python", "java", "javascript", "c++", "software", "computer science", "data structures", "machine learning", "deep learning"]),
    ("Engineering & Electronics", &["circuit", "circuits", "electronic", "electronics", "electronica", "solidworks", "autocad", "engineering", "microelectronic", "vlsi", "signals and systems", "digital design", "parametric modeling", "electric", "electrical"]),
    ("Physics", &["physics", "fisica"]),
    ("Chemistry", &["chemistry", "quimica"]),
];

pub const GENRES: &[&str] = &[
    "Fantasy", "Science Fiction", "Mystery & Thriller", "Horror", "Romance", "Historical Fiction", "Fiction",
    "Poetry", "Drama", "Manga & Comics", "Children's", "Mathematics", "Computer Science", "Engineering & Electronics",
    "Physics", "Chemistry", "Biology & Medicine", "Business & Economics", "Psychology", "Philosophy",
    "Religion & Spirituality", "Biography & Memoir", "History", "Politics & Society", "Self-Help", "Cooking",
    "Art & Design", "Music", "Travel", "Language & Reference", "Health & Fitness",
];

fn fold_char(c: char) -> char {
    match c {
        'á' | 'à' | 'â' | 'ä' | 'ã' | 'å' => 'a',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'í' | 'ì' | 'î' | 'ï' => 'i',
        'ó' | 'ò' | 'ô' | 'ö' | 'õ' | 'ø' => 'o',
        'ú' | 'ù' | 'û' | 'ü' => 'u',
        'ñ' => 'n',
        'ç' => 'c',
        'ß' => 's',
        _ => c,
    }
}

/// Lower-case, accents folded, punctuation as spaces (`+` kept for "c++"), single-spaced.
pub fn normalize_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars().flat_map(char::to_lowercase).map(fold_char) {
        if c.is_alphanumeric() || c == '+' {
            out.push(c);
        } else if !out.ends_with(' ') {
            out.push(' ');
        }
    }
    out.trim().to_string()
}

fn matches(text: &str, keyword: &str) -> bool {
    let padded = format!(" {text} ");
    match keyword.strip_suffix('*') {
        Some(stem) => padded.contains(&format!(" {stem}")),
        None => padded.contains(&format!(" {keyword} ")),
    }
}

fn rule(genre: &str) -> Option<&'static Rule> {
    RULES.iter().find(|r| r.genre == genre)
}

/// Votes per genre from raw subject tags.
fn subject_votes(subjects: &[String]) -> HashMap<&'static str, u32> {
    let mut votes = HashMap::new();
    for s in subjects {
        // `series:Harry_Potter` and similar machine tags carry no genre
        if s.contains(':') && !s.contains(' ') {
            continue;
        }
        let t = normalize_text(s);
        if t.is_empty() {
            continue;
        }
        for r in RULES {
            if r.keywords.iter().any(|k| matches(&t, k)) {
                *votes.entry(r.genre).or_insert(0) += 1;
            }
        }
    }
    votes
}

/// Highest tier wins, then most votes, then the rule order above.
fn best(votes: &HashMap<&'static str, u32>) -> Option<&'static str> {
    votes
        .iter()
        .filter(|(_, n)| **n > 0)
        .max_by_key(|(g, n)| {
            let r = rule(g);
            let order = RULES.iter().position(|x| x.genre == **g).unwrap_or(0);
            (r.map_or(0, |r| r.tier), **n, usize::MAX - order)
        })
        .map(|(g, _)| *g)
}

fn title_genre(title: &str) -> Option<&'static str> {
    let t = normalize_text(title);
    TITLE_RULES.iter().find(|(_, words)| words.iter().any(|w| matches(&t, &normalize_text(w)))).map(|(g, _)| *g)
}

/// The one canonical genre for a book, from its subjects, title and formats.
pub fn canonical_genre(subjects: &[String], title: &str, comic_only: bool) -> Option<&'static str> {
    if comic_only {
        return Some("Manga & Comics");
    }
    let from_subjects = best(&subject_votes(subjects));
    let tier = from_subjects.and_then(rule).map_or(0, |r| r.tier);
    if tier >= 3 {
        return from_subjects;
    }
    title_genre(title).or(from_subjects)
}

// ── Series ───────────────────────────────────────────────────────────────────

static RE_PAREN_SERIES: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\(([^()#]+?),?\s*#\s*(\d+(?:\.\d+)?)\)").unwrap());
static RE_BOOK_N: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)^(.+?)[\s,:-]+(?:book|vol\.?|volume|tome|tomo|livro|libro|band)\s*(\d+(?:\.\d+)?)\b").unwrap()
});
static RE_NAME_N_DASH: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"^(.+?)\s+#?(\d{1,3}(?:\.\d+)?)\s*[-–—:]\s+(.+)$").unwrap());
static RE_AND_THE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)^(.+?)\s+and\s+the\s+\S").unwrap());
static RE_EDITION: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)\b\d+\s*(?:st|nd|rd|th|a|o)?\s*(?:e|ed|edition|edicao|edicion)\b\.?|,").unwrap());
static RE_PUBLISHER_SERIES: Lazy<Regex> = Lazy::new(|| Regex::new(r"^\s*([^,#]+?),\s*#\s*(\d+(?:\.\d+)?)").unwrap());

/// Series hinted by this book alone: a `series:` tag, "(Series, #3)", "Series Book 3",
/// "Series 5 - Title" (only when the name repeats in the title) or a "Series, #1"
/// that some converters put in the publisher field.
pub fn series_hint(title: &str, subjects: &[String], raw_publisher: Option<&str>) -> Option<(String, Option<f64>)> {
    let tag = subjects.iter().find_map(|s| {
        let (k, v) = s.split_once(':')?;
        (k.trim().eq_ignore_ascii_case("series") && !v.trim().is_empty()).then(|| v.trim().replace('_', " "))
    });
    let from_publisher = raw_publisher.and_then(|p| {
        let c = RE_PUBLISHER_SERIES.captures(p)?;
        Some((c[1].trim().to_string(), c[2].parse().ok()))
    });
    if let Some(c) = RE_PAREN_SERIES.captures(title) {
        return Some((c[1].trim().to_string(), c[2].parse().ok()));
    }
    if let Some(c) = RE_NAME_N_DASH.captures(title) {
        let name = c[1].trim();
        if name.split_whitespace().count() >= 1 && normalize_text(&c[3]).contains(&normalize_text(name)) {
            return Some((name.to_string(), c[2].parse().ok()));
        }
    }
    if let Some(c) = RE_BOOK_N.captures(title) {
        let name = c[1].trim().trim_end_matches([',', ':', '-']).trim();
        if !name.is_empty() {
            return Some((name.to_string(), c[2].parse().ok()));
        }
    }
    match (tag, from_publisher) {
        (Some(t), Some((p, idx))) if normalize_text(&t) == normalize_text(&p) => Some((t, idx)),
        (Some(t), _) => Some((t, None)),
        (None, Some((p, idx))) if normalize_text(title).contains(&normalize_text(&p)) => Some((p, idx)),
        _ => None,
    }
}

/// "Harry Potter and the …" style prefix (≥ 2 words), used only when ≥ 2 books share it.
fn and_the_prefix(title: &str) -> Option<String> {
    let c = RE_AND_THE.captures(title)?;
    let p = c[1].trim();
    (p.split_whitespace().count() >= 2).then(|| p.to_string())
}

// ── Publishers ───────────────────────────────────────────────────────────────

const PUBLISHER_ALIASES: &[(&str, &str)] = &[
    ("pearson", "Pearson"),
    ("scholastic", "Scholastic"),
    ("john wiley", "Wiley"),
    ("wiley", "Wiley"),
    ("mcgraw hill", "McGraw Hill"),
    ("o reilly", "O'Reilly"),
    ("oreilly", "O'Reilly"),
    ("springer", "Springer"),
    ("elsevier", "Elsevier"),
    ("cengage", "Cengage"),
    ("harpercollins", "HarperCollins"),
    ("harper collins", "HarperCollins"),
    ("simon schuster", "Simon & Schuster"),
    ("penguin random house", "Penguin Random House"),
    ("bloomsbury", "Bloomsbury"),
    ("oxford university press", "Oxford University Press"),
    ("cambridge university press", "Cambridge University Press"),
    ("pottermore", "Pottermore"),
    ("morgan kaufmann", "Morgan Kaufmann"),
    ("no starch", "No Starch Press"),
    ("packt", "Packt"),
    ("manning", "Manning"),
];

const LEGAL_SUFFIXES: &[&str] = &[
    "inc", "incorporated", "ltd", "limited", "llc", "l l c", "co", "corp", "corporation", "gmbh", "s a", "sa", "s l",
    "sl", "plc", "pvt", "private", "pty", "ag", "kg", "srl", "ltda", "editora", "editorial",
];
const GENERIC_SUFFIXES: &[&str] = &["education", "publishing group", "publishing", "publishers", "publisher", "group", "books"];

static RE_DATEISH: Lazy<Regex> = Lazy::new(|| Regex::new(r"\b\d{4}-\d{2}\b|#\s*\d").unwrap());

fn smart_case(s: &str) -> String {
    if s.chars().any(|c| c.is_lowercase()) {
        return s.to_string();
    }
    s.split(' ')
        .map(|w| {
            let letters = w.chars().filter(|c| c.is_alphabetic()).count();
            if letters <= 6 {
                w.to_string() // acronyms: SDC, CADCIM, MIT
            } else {
                let mut cs = w.chars();
                cs.next().map(|f| f.to_uppercase().chain(cs.flat_map(char::to_lowercase)).collect()).unwrap_or_default()
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Clean a publisher name: "Pearson Education, Inc" → "Pearson", "Scholastic Inc." →
/// "Scholastic". Returns None for values that aren't a publisher at all (dates,
/// "Series, #1", edition notes).
pub fn clean_publisher(raw: &str) -> Option<String> {
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > 80 || RE_DATEISH.is_match(raw) || !raw.chars().any(char::is_alphabetic) {
        return None;
    }
    let key = normalize_text(raw);
    if key.split(' ').any(|w| w == "version" || w == "edition" || w == "edicao" || w == "edicion") {
        return None;
    }
    for (alias, name) in PUBLISHER_ALIASES {
        if key == *alias || key.starts_with(&format!("{alias} ")) {
            return Some(name.to_string());
        }
    }
    // strip ", Inc." / " Private Limited" / " Publishing" … from the end, repeatedly
    let mut words: Vec<&str> = raw.split_whitespace().collect();
    loop {
        let joined = normalize_text(&words.join(" "));
        let before = words.len();
        for suffix in LEGAL_SUFFIXES.iter().chain(GENERIC_SUFFIXES) {
            let n = suffix.split(' ').count();
            if words.len() > n && joined.ends_with(&format!(" {suffix}")) {
                // drop as many raw words as the suffix spans ("S.A." is one raw word)
                let mut drop = 0;
                let mut acc = String::new();
                for w in words.iter().rev() {
                    drop += 1;
                    acc = format!("{} {acc}", normalize_text(w)).trim().to_string();
                    if acc == *suffix {
                        break;
                    }
                }
                if acc == *suffix && words.len() > drop {
                    words.truncate(words.len() - drop);
                }
                break;
            }
        }
        if words.len() == before {
            break;
        }
    }
    let name = words.join(" ");
    let name = name.trim().trim_end_matches([',', '.', ';', '&', '-']).trim();
    (!name.is_empty()).then(|| smart_case(name))
}

/// Case-insensitive key two spellings of one name share.
pub fn group_key(s: &str) -> String {
    normalize_text(s)
}

// ── Library pass ─────────────────────────────────────────────────────────────

struct Row {
    id: i64,
    title: String,
    subjects: Vec<String>,
    genres: String,
    genre_manual: bool,
    series: Option<String>,
    series_index: Option<f64>,
    series_manual: bool,
    publisher: Option<String>,
    publisher_manual: bool,
    comic_only: bool,
}

fn split(s: &str) -> Vec<String> {
    s.split(';').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect()
}

/// Re-derive genre / series / publisher for the whole library. Returns the ids of
/// books that changed. Cheap: string work only, ~1 ms per thousand books.
pub fn normalize_library(conn: &Connection) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = conn.prepare(
        "SELECT b.id, b.title, b.subjects, b.genres, b.genre_manual, b.series, b.series_index, b.series_manual,
                b.publisher, b.publisher_manual,
                NOT EXISTS (SELECT 1 FROM files f WHERE f.book_id=b.id AND f.format NOT IN ('cbz','cbr','cb7','imgdir'))
                  AND EXISTS (SELECT 1 FROM files f WHERE f.book_id=b.id)
         FROM books b",
    )?;
    let rows: Vec<Row> = stmt
        .query_map([], |r| {
            Ok(Row {
                id: r.get(0)?,
                title: r.get(1)?,
                subjects: split(&r.get::<_, String>(2)?),
                genres: r.get(3)?,
                genre_manual: r.get::<_, i64>(4)? != 0,
                series: r.get::<_, Option<String>>(5)?.filter(|s| !s.trim().is_empty()),
                series_index: r.get(6)?,
                series_manual: r.get::<_, i64>(7)? != 0,
                publisher: r.get(8)?,
                publisher_manual: r.get::<_, i64>(9)? != 0,
                comic_only: r.get(10)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    drop(stmt);

    // 1. series: metadata first, then per-book hints, then shared "X and the …" prefixes
    let mut series: Vec<(Option<String>, Option<f64>)> = rows
        .iter()
        .map(|b| {
            if b.series.is_some() || b.series_manual {
                return (b.series.clone(), b.series_index);
            }
            match series_hint(&b.title, &b.subjects, b.publisher.as_deref()) {
                Some((name, idx)) => (Some(name), idx.or(b.series_index)),
                None => (None, b.series_index),
            }
        })
        .collect();
    let mut prefix_count: HashMap<String, usize> = HashMap::new();
    for b in &rows {
        if let Some(p) = and_the_prefix(&b.title) {
            *prefix_count.entry(group_key(&p)).or_insert(0) += 1;
        }
    }
    let known: HashMap<String, String> = series
        .iter()
        .filter_map(|(s, _)| s.as_ref().map(|s| (group_key(s), s.clone())))
        .collect();
    for (i, b) in rows.iter().enumerate() {
        if series[i].0.is_some() || b.series_manual {
            continue;
        }
        if let Some(p) = and_the_prefix(&b.title) {
            let key = group_key(&p);
            if prefix_count.get(&key).copied().unwrap_or(0) >= 2 || known.contains_key(&key) {
                series[i].0 = Some(known.get(&key).cloned().unwrap_or(p));
            }
        }
    }
    // one spelling per series: the most common one (manual spellings win)
    let mut spellings: HashMap<String, HashMap<String, usize>> = HashMap::new();
    for (i, (s, _)) in series.iter().enumerate() {
        if let Some(s) = s {
            let weight = if rows[i].series_manual { 1000 } else { 1 };
            *spellings.entry(group_key(s)).or_default().entry(s.trim().to_string()).or_insert(0) += weight;
        }
    }
    for (i, (s, _)) in series.iter_mut().enumerate() {
        if rows[i].series_manual {
            continue;
        }
        if let Some(name) = s.as_ref().and_then(|n| spellings.get(&group_key(n))).and_then(|m| m.iter().max_by_key(|(n, c)| (**c, n.len())).map(|(n, _)| n.clone())) {
            *s = Some(name);
        }
    }

    // 2. genre per book, then one genre per series / per title (all editions agree)
    let own: Vec<Option<&'static str>> = rows.iter().map(|b| canonical_genre(&b.subjects, &b.title, b.comic_only)).collect();
    let title_key = |t: &str| -> String {
        let t = t.split([':', '(', '[']).next().unwrap_or(t);
        let t = RE_EDITION.replace_all(t, " ").to_string();
        format!("title:{}", normalize_text(&t))
    };
    let group_of = |i: usize| -> String {
        series[i].0.as_ref().map(|s| format!("series:{}", group_key(s))).unwrap_or_else(|| title_key(&rows[i].title))
    };
    let mut group_votes: HashMap<String, HashMap<&'static str, u32>> = HashMap::new();
    for (i, b) in rows.iter().enumerate() {
        let votes = group_votes.entry(group_of(i)).or_default();
        if b.genre_manual {
            for g in split(&b.genres) {
                if let Some(g) = GENRES.iter().find(|x| x.eq_ignore_ascii_case(&g)) {
                    *votes.entry(g).or_insert(0) += 1000;
                }
            }
        } else if let Some(g) = own[i] {
            *votes.entry(g).or_insert(0) += 1;
        }
    }

    // 3. write what changed
    let mut changed = Vec::new();
    for (i, b) in rows.iter().enumerate() {
        let genres = if b.genre_manual {
            b.genres.clone()
        } else {
            let votes = &group_votes[&group_of(i)];
            // manual votes (≥ 1000) decide outright; otherwise tier, then count
            let manual = votes.iter().filter(|(_, n)| **n >= 1000).max_by_key(|(_, n)| **n).map(|(g, _)| *g);
            manual.or_else(|| best(votes)).or(own[i]).unwrap_or("").to_string()
        };
        let (s, idx) = &series[i];
        let publisher = if b.publisher_manual { b.publisher.clone() } else { b.publisher.as_deref().and_then(clean_publisher) };
        if genres != b.genres || *s != b.series || *idx != b.series_index || publisher != b.publisher {
            conn.execute(
                "UPDATE books SET genres=?1, series=?2, series_index=?3, publisher=?4 WHERE id=?5",
                params![genres, s, idx, publisher, b.id],
            )?;
            changed.push(b.id);
        }
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn genres_from_messy_subjects() {
        let g = |subjects: &[&str], title: &str| canonical_genre(&s(subjects), title, false);
        assert_eq!(g(&["Calculus", "Geometry, Analytic"], "Thomas' Calculus"), Some("Mathematics"));
        assert_eq!(g(&[], "Thomas' Calculus, 15 e"), Some("Mathematics"));
        assert_eq!(
            g(&["Electronic digital computers", "Circuits", "Logic circuits", "Logic design", "Digital integrated circuits"], "Digital Design"),
            Some("Engineering & Electronics")
        );
        assert_eq!(
            g(&["Digital electronics", "Logic design", "Computer architecture", "Computer organization", "Microprocessors"], "Digital Design and Computer Architecture"),
            Some("Engineering & Electronics")
        );
        assert_eq!(
            g(&["Solid state electronics", "Elektronisches Bauelement", "Electronic apparatus and appliances", "Electric apparatus and appliances"], "Electronic Devices"),
            Some("Engineering & Electronics")
        );
        assert_eq!(g(&["Novela, Infantil, Juvenil, Fantástico"], "Harry Potter and the Goblet of Fire"), Some("Fantasy"));
        assert_eq!(g(&["series:Harry_Potter", "Ghosts", "Monsters", "Vampires", "Witches"], "Harry Potter and the Sorcerer's Stone"), Some("Fantasy"));
        assert_eq!(g(&["the Elder Wand", "dementors", "Juvenile literature", "Juvenile works", "Death"], "Harry Potter and the Deathly Hallows"), Some("Children's"));
        assert_eq!(g(&["Fantasy fiction", "Juvenile fiction"], "X"), Some("Fantasy"));
        assert_eq!(g(&["Science fiction", "Fiction"], "X"), Some("Science Fiction"));
        assert_eq!(g(&[], "Deitel - C Como programar - 6a edicao"), Some("Computer Science"));
        assert_eq!(g(&[], "Introductory Circuit Analysis"), Some("Engineering & Electronics"));
        assert_eq!(g(&[], "Parametric Modeling with SOLIDWORKS 2025"), Some("Engineering & Electronics"));
        assert_eq!(g(&["problems, exercises, etc."], "Untitled"), None);
        assert_eq!(canonical_genre(&[], "One Piece", true), Some("Manga & Comics"));
    }

    #[test]
    fn publishers() {
        assert_eq!(clean_publisher("Pearson Education, Inc").as_deref(), Some("Pearson"));
        assert_eq!(clean_publisher("Pearson").as_deref(), Some("Pearson"));
        assert_eq!(clean_publisher("Scholastic Inc.").as_deref(), Some("Scholastic"));
        assert_eq!(clean_publisher("CADCIM TECHNOLOGYS PRIVATE LIMITED").as_deref(), Some("CADCIM Technologys"));
        assert_eq!(clean_publisher("SDC Publications").as_deref(), Some("SDC Publications"));
        assert_eq!(clean_publisher("Pottermore Publishing").as_deref(), Some("Pottermore"));
        assert_eq!(clean_publisher("Penguin Books Ltd.").as_deref(), Some("Penguin"));
        assert_eq!(clean_publisher("MIT Press").as_deref(), Some("MIT Press"));
        assert_eq!(clean_publisher("Harry Potter, #1, New York, USA, 1998-10"), None);
        assert_eq!(clean_publisher("Conventional Current Version, conventional current"), None);
        assert_eq!(clean_publisher("Mañjula").as_deref(), Some("Mañjula"));
    }

    #[test]
    fn series_hints() {
        let h = |t: &str, sub: &[&str], p: Option<&str>| series_hint(t, &s(sub), p);
        assert_eq!(h("Harry Potter 5 - Harry Potter and the Order of the Phoenix", &[], None), Some(("Harry Potter".into(), Some(5.0))));
        assert_eq!(h("Harry Potter and the Sorcerer's Stone", &["series:Harry_Potter"], Some("Harry Potter, #1, New York, USA, 1998-10")), Some(("Harry Potter".into(), Some(1.0))));
        assert_eq!(h("The Way of Kings (The Stormlight Archive, #1)", &[], None), Some(("The Stormlight Archive".into(), Some(1.0))));
        assert_eq!(h("Dune Book 2", &[], None), Some(("Dune".into(), Some(2.0))));
        assert_eq!(h("Windows 10 - The Missing Manual", &[], None), None);
        assert_eq!(h("SOLIDWORKS 2026 with Videos for Designers, 24th Edition", &[], None), None);
        assert_eq!(h("Thomas' Calculus, 15 e", &[], None), None);
    }

    #[test]
    fn library_pass() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT, subjects TEXT NOT NULL DEFAULT '', genres TEXT NOT NULL DEFAULT '',
               genre_manual INTEGER NOT NULL DEFAULT 0, series TEXT, series_index REAL, series_manual INTEGER NOT NULL DEFAULT 0,
               publisher TEXT, publisher_manual INTEGER NOT NULL DEFAULT 0);
             CREATE TABLE files (book_id INTEGER, format TEXT);",
        )
        .unwrap();
        let add = |id: i64, title: &str, subjects: &str, series: Option<&str>, publisher: Option<&str>| {
            conn.execute("INSERT INTO books(id,title,subjects,series,publisher) VALUES (?1,?2,?3,?4,?5)", params![id, title, subjects, series, publisher]).unwrap();
            conn.execute("INSERT INTO files VALUES (?1,'epub')", [id]).unwrap();
        };
        add(3, "Harry Potter and the Deathly Hallows", "the Elder Wand; dementors; Juvenile literature; Juvenile works; Death", None, Some("Mañjula"));
        add(4, "Harry Potter and The Chamber of Secrets", "child_sf", Some("Harry Potter"), None);
        add(5, "Harry Potter 5 - Harry Potter and the Order of the Phoenix", "", None, None);
        add(7, "Harry Potter and the Goblet of Fire", "Novela, Infantil, Juvenil, Fantástico", Some("Harry Potter"), Some("ePubLibre"));
        add(9, "Harry Potter and the Prisoner of Azkaban", "", None, Some("Pottermore Publishing"));
        add(14, "Harry Potter and the Sorcerer's Stone", "series:Harry_Potter; Ghosts; Monsters; Vampires; Witches", None, Some("Harry Potter, #1, New York, USA, 1998-10"));
        add(1, "Introductory Circuit Analysis", "", None, Some("Pearson Education, Inc"));
        add(2, "Thomas' Calculus: Early Transcendentals", "Calculus; Geometry, Analytic", None, Some("Pearson"));
        add(12, "Thomas' Calculus, 15 e", "", None, None);
        // a manual genre is kept as typed
        add(20, "My Notes", "Calculus", None, None);
        conn.execute("UPDATE books SET genres='Poetry', genre_manual=1 WHERE id=20", []).unwrap();
        normalize_library(&conn).unwrap();
        // idempotent
        assert!(normalize_library(&conn).unwrap().is_empty());

        let get = |id: i64| -> (String, Option<String>, Option<f64>, Option<String>) {
            conn.query_row("SELECT genres, series, series_index, publisher FROM books WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).unwrap()
        };
        for id in [3, 4, 5, 7, 9, 14] {
            let (g, s, _, _) = get(id);
            assert_eq!(g, "Fantasy", "book {id}");
            assert_eq!(s.as_deref(), Some("Harry Potter"), "book {id}");
        }
        assert_eq!(get(5).2, Some(5.0));
        assert_eq!(get(14).2, Some(1.0));
        assert_eq!(get(14).3, None);
        assert_eq!(get(9).3.as_deref(), Some("Pottermore"));
        assert_eq!(get(1).3.as_deref(), Some("Pearson"));
        assert_eq!(get(1).0, "Engineering & Electronics");
        assert_eq!(get(2).0, "Mathematics");
        assert_eq!(get(12).0, "Mathematics");
        assert_eq!(get(12).1, None);
        assert_eq!(get(20).0, "Poetry");
    }
}

/// Dry run on a copy of a real library: `FOLIO_DB_COPY=… cargo test real_library -- --ignored --nocapture`
#[cfg(test)]
#[test]
#[ignore]
fn real_library() {
    let Ok(path) = std::env::var("FOLIO_DB_COPY") else { return };
    let db = crate::db::Db::open(std::path::Path::new(&path)).unwrap();
    let conn = db.conn.lock();
    let changed = normalize_library(&conn).unwrap();
    println!("changed {} books", changed.len());
    let mut stmt = conn.prepare("SELECT title, genres, series, series_index, publisher FROM books ORDER BY genres, series, title").unwrap();
    for r in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, Option<f64>>(3)?, r.get::<_, Option<String>>(4)?))).unwrap() {
        let (t, g, s, i, p) = r.unwrap();
        println!("{:<28} | {:<16} {:<4} | {:<22} | {}", g, s.unwrap_or_default(), i.map(|x| x.to_string()).unwrap_or_default(), p.unwrap_or_default(), t.chars().take(55).collect::<String>());
    }
}
