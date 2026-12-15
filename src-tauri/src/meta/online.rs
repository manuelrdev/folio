//! Free public book catalogues: Google Books and Open Library.
//!
//! All HTTP happens here in Rust (rustls TLS, no OpenSSL, no browser CORS/CSP).
//! Providers run as a waterfall — ISBN first, then cleaned title + author — and
//! their answers are merged field by field without ever replacing a value with
//! an empty one. Every request is logged with its URL and outcome.
use super::filename::{language_name, search_title};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

pub const USER_AGENT: &str = "FolioDesktop/0.2.2 (+https://github.com/manuelrdev/folio)";

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct OnlineMeta {
    pub title: Option<String>,
    pub authors: Vec<String>,
    pub publisher: Option<String>,
    pub published: Option<String>,
    pub language: Option<String>,
    pub page_count: Option<i64>,
    pub isbn: Option<String>,
    pub genres: Vec<String>,
    pub description: Option<String>,
    pub cover_url: Option<String>,
    /// further cover candidates, tried in order when `cover_url` has no image
    pub cover_alts: Vec<String>,
    pub sources: Vec<String>,
}

impl OnlineMeta {
    /// Every cover URL worth trying, best first, without duplicates.
    pub fn cover_candidates(&self) -> Vec<String> {
        let mut out: Vec<String> = vec![];
        for u in self.cover_url.iter().chain(self.cover_alts.iter()) {
            if !out.contains(u) {
                out.push(u.clone());
            }
        }
        out
    }
}

/// What to look for.
#[derive(Debug, Clone, Default)]
pub struct Query {
    pub isbn: Option<String>,
    pub title: String,
    pub author: Option<String>,
}

/// Result of a lookup, with a human-readable log of every request made.
#[derive(Debug, Default)]
pub struct Lookup {
    pub meta: Option<OnlineMeta>,
    pub log: Vec<String>,
    /// number of requests that failed (network / HTTP error / bad JSON)
    pub failures: usize,
    pub requests: usize,
}

pub struct Client {
    agent: ureq::Agent,
    google_key: Option<String>,
}

impl Client {
    pub fn new(google_key: Option<String>) -> Self {
        let agent = ureq::AgentBuilder::new()
            .timeout_connect(Duration::from_secs(10))
            .timeout(Duration::from_secs(15))
            .user_agent(USER_AGENT)
            .redirects(5)
            .build();
        Client { agent, google_key: google_key.filter(|k| !k.trim().is_empty()) }
    }

    fn get_json(&self, url: &str, lk: &mut Lookup) -> Option<Value> {
        lk.requests += 1;
        // never log the API key
        let shown = match &self.google_key {
            Some(k) => url.replace(k.as_str(), "***"),
            None => url.to_string(),
        };
        match self.agent.get(url).set("Accept", "application/json").call() {
            Ok(resp) => {
                let status = resp.status();
                match resp.into_json::<Value>() {
                    Ok(v) => {
                        log::info!("GET {shown} -> {status}");
                        lk.log.push(format!("{status} {shown}"));
                        Some(v)
                    }
                    Err(e) => {
                        log::warn!("GET {shown} -> {status}, invalid JSON: {e}");
                        lk.log.push(format!("{status} {shown} (invalid JSON: {e})"));
                        lk.failures += 1;
                        None
                    }
                }
            }
            Err(ureq::Error::Status(code, resp)) => {
                let body: String = resp.into_string().unwrap_or_default().chars().take(160).collect();
                let hint = if code == 429 && shown.contains("googleapis") {
                    " — Google Books daily quota for keyless requests is used up; add a free API key in Settings → Book Info"
                } else {
                    ""
                };
                log::warn!("GET {shown} -> HTTP {code}: {body}");
                lk.log.push(format!("HTTP {code} {shown}{hint}"));
                // 404 just means "not in this catalogue"
                if code != 404 {
                    lk.failures += 1;
                }
                None
            }
            Err(e) => {
                log::warn!("GET {shown} failed: {e}");
                lk.log.push(format!("network error {shown}: {e}"));
                lk.failures += 1;
                None
            }
        }
    }

    fn google(&self, q: &str, max: u32, lk: &mut Lookup) -> Vec<Value> {
        let mut url = format!("https://www.googleapis.com/books/v1/volumes?q={q}&maxResults={max}&printType=books");
        if let Some(k) = &self.google_key {
            url.push_str(&format!("&key={}", enc(k)));
        }
        self.get_json(&url, lk)
            .and_then(|v| v["items"].as_array().cloned())
            .unwrap_or_default()
    }

    // ------------------------------------------------------------ waterfall

    pub fn fetch(&self, q: &Query) -> Lookup {
        let mut lk = Lookup::default();
        let mut found: Option<OnlineMeta> = None;
        let isbn = q.isbn.as_deref().map(|i| i.replace(['-', ' '], "")).filter(|i| i.len() == 10 || i.len() == 13);

        if let Some(isbn) = isbn.as_deref() {
            // 1. Google Books by ISBN
            if let Some(item) = self.google(&format!("isbn:{isbn}"), 1, &mut lk).first() {
                found = merge_opt(found, from_google(item));
            }
            // 2. Open Library by ISBN (edition data)
            if let Some(v) = self.get_json(&format!("https://openlibrary.org/api/books?bibkeys=ISBN:{isbn}&format=json&jscmd=data"), &mut lk) {
                if let Some(d) = v.get(format!("ISBN:{isbn}")) {
                    let mut m = from_openlibrary_data(d);
                    m.isbn = Some(isbn.to_string());
                    // a guess: only exists when someone uploaded a cover for this edition
                    m.cover_alts.push(format!("https://covers.openlibrary.org/b/isbn/{isbn}-L.jpg?default=false"));
                    found = merge_opt(found, m);
                }
            }
            //    + edition record (language, pages) and its work (description, subjects)
            if let Some(ed) = self.get_json(&format!("https://openlibrary.org/isbn/{isbn}.json"), &mut lk) {
                let mut m = OnlineMeta { sources: vec!["Open Library".into()], ..Default::default() };
                m.language = ed["languages"].as_array().and_then(|a| a.first()).and_then(|l| l["key"].as_str()).map(language_name);
                m.page_count = ed["number_of_pages"].as_i64().filter(|n| *n > 0);
                m.published = ed["publish_date"].as_str().map(str::to_string);
                m.publisher = strs(&ed["publishers"]).into_iter().next();
                if let Some(work) = ed["works"].as_array().and_then(|w| w.first()).and_then(|w| w["key"].as_str()) {
                    if let Some(w) = self.get_json(&format!("https://openlibrary.org{work}.json"), &mut lk) {
                        m.description = text_field(&w["description"]);
                        m.genres = clean_genres(strs(&w["subjects"]));
                        if m.cover_url.is_none() {
                            m.cover_url = w["covers"].as_array().and_then(|c| c.first()).and_then(|c| c.as_i64())
                                .filter(|c| *c > 0)
                                .map(|c| format!("https://covers.openlibrary.org/b/id/{c}-L.jpg"));
                        }
                    }
                }
                found = merge_opt(found, m);
            }
        }

        let title = q.title.trim();
        let have_core = found
            .as_ref()
            .map(|f| f.title.is_some() && !f.authors.is_empty() && f.cover_url.is_some() && !f.genres.is_empty())
            .unwrap_or(false);
        if !have_core && !title.is_empty() {
            let short = search_title(title);
            let author_last = q.author.as_deref().and_then(|a| a.split_whitespace().last()).map(str::to_string);
            // 3. Google Books by title + first author, retried with the shortened title
            let mut titles = vec![title.to_string()];
            if short != title && !short.is_empty() {
                titles.push(short.clone());
            }
            for t in &titles {
                let mut qs = format!("intitle:{}", enc(t));
                if let Some(a) = &author_last {
                    qs.push_str(&format!("+inauthor:{}", enc(a)));
                }
                let items = self.google(&qs, 5, &mut lk);
                if let Some(item) = items.iter().find(|it| title_matches(t, it["volumeInfo"]["title"].as_str())) {
                    found = merge_opt(found, from_google(item));
                    break;
                }
            }
            // 4. Open Library search by title + author
            for t in &titles {
                let mut url = format!("https://openlibrary.org/search.json?limit=5&title={}", enc(t));
                if let Some(a) = q.author.as_deref().filter(|a| !a.is_empty()) {
                    url.push_str(&format!("&author={}", enc(a)));
                }
                url.push_str("&fields=key,title,subtitle,author_name,publisher,first_publish_year,language,number_of_pages_median,isbn,subject,cover_i");
                let docs = self.get_json(&url, &mut lk).and_then(|v| v["docs"].as_array().cloned()).unwrap_or_default();
                if let Some(d) = docs.iter().find(|d| title_matches(t, d["title"].as_str())) {
                    found = merge_opt(found, from_openlibrary_doc(d));
                    break;
                }
            }
        }
        if let Some(f) = found.as_mut() {
            f.sources.dedup();
            if f.isbn.is_none() {
                f.isbn = isbn;
            }
        }
        lk.meta = found;
        lk
    }

    /// Manual search (Edit Metadata → Search Online): up to `limit` candidates.
    pub fn search(&self, q: &Query, limit: usize) -> (Vec<OnlineMeta>, Lookup) {
        let mut lk = Lookup::default();
        let mut out: Vec<OnlineMeta> = vec![];
        let isbn = q.isbn.as_deref().map(|i| i.replace(['-', ' '], "")).filter(|i| !i.is_empty());
        let gq = match &isbn {
            Some(i) => format!("isbn:{i}"),
            None => {
                let mut s = format!("intitle:{}", enc(q.title.trim()));
                if let Some(a) = q.author.as_deref().filter(|a| !a.trim().is_empty()) {
                    s.push_str(&format!("+inauthor:{}", enc(a.trim())));
                }
                s
            }
        };
        out.extend(self.google(&gq, limit as u32, &mut lk).iter().map(from_google));
        let mut url = match &isbn {
            Some(i) => format!("https://openlibrary.org/search.json?limit={limit}&isbn={i}"),
            None => format!("https://openlibrary.org/search.json?limit={limit}&title={}", enc(q.title.trim())),
        };
        if isbn.is_none() {
            if let Some(a) = q.author.as_deref().filter(|a| !a.trim().is_empty()) {
                url.push_str(&format!("&author={}", enc(a.trim())));
            }
        }
        url.push_str("&fields=key,title,subtitle,author_name,publisher,first_publish_year,language,number_of_pages_median,isbn,subject,cover_i");
        if let Some(docs) = self.get_json(&url, &mut lk).and_then(|v| v["docs"].as_array().cloned()) {
            out.extend(docs.iter().map(from_openlibrary_doc));
        }
        // de-duplicate by ISBN / title
        let mut seen: Vec<String> = vec![];
        out.retain(|m| {
            let k = m.isbn.clone().unwrap_or_else(|| norm(m.title.as_deref().unwrap_or("")));
            if seen.contains(&k) { false } else { seen.push(k); true }
        });
        out.truncate(limit);
        (out, lk)
    }

    /// Download a cover image; returns None for placeholders / tiny images.
    pub fn download_cover(&self, url: &str) -> Option<Vec<u8>> {
        use std::io::Read;
        let resp = match self.agent.get(url).call() {
            Ok(r) => r,
            Err(e) => {
                log::warn!("cover {url}: {e}");
                return None;
            }
        };
        let mut buf = Vec::new();
        resp.into_reader().take(15 * 1024 * 1024).read_to_end(&mut buf).ok()?;
        if buf.len() < 2048 {
            return None;
        }
        let img = image::load_from_memory(&buf).ok()?;
        if img.width() < 80 || img.height() < 100 {
            return None;
        }
        Some(buf)
    }
}

// ---------------------------------------------------------------- parsing

fn enc(s: &str) -> String {
    let mut o = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => o.push(b as char),
            b' ' => o.push('+'),
            _ => o.push_str(&format!("%{b:02X}")),
        }
    }
    o
}

fn norm(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

fn strs(v: &Value) -> Vec<String> {
    v.as_array()
        .map(|a| {
            a.iter()
                .filter_map(|x| x.as_str().or_else(|| x.get("name").and_then(|n| n.as_str())).map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

fn text_field(v: &Value) -> Option<String> {
    v.as_str()
        .or_else(|| v["value"].as_str())
        .map(crate::util::strip_html)
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() > 10)
}

/// Strip catalogue noise like "[RENTAL EDITION]" from titles.
fn clean_cat_title(t: &str) -> String {
    let mut out = String::new();
    let mut depth = 0;
    for c in t.chars() {
        match c {
            '[' => depth += 1,
            ']' => depth = (depth - 1).max(0),
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ").trim_matches(|c: char| c == ':' || c.is_whitespace()).to_string()
}

fn join_title(t: Option<&str>, sub: Option<&str>) -> Option<String> {
    let t = clean_cat_title(t?);
    if t.is_empty() {
        return None;
    }
    Some(match sub.map(clean_cat_title).filter(|s| !s.is_empty() && !t.to_lowercase().contains(&s.to_lowercase())) {
        Some(s) => format!("{t}: {s}"),
        None => t,
    })
}

/// Top subject tags: short, no "Accessible book"-style catalogue noise, de-duplicated.
pub fn clean_genres(raw: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for g in raw {
        for part in g.split(['/', '—']) {
            let p = part.trim().trim_end_matches('.').to_string();
            let l = p.to_lowercase();
            if p.is_empty() || p.len() > 40 || l.contains("accessible book") || l.contains("protected daisy")
                || l.contains("in library") || l.starts_with("nyt:") || l.contains("open library") || l == "general"
                || l.contains("textbooks") && p.len() > 30
            {
                continue;
            }
            if !out.iter().any(|o| o.eq_ignore_ascii_case(&p)) {
                out.push(p);
            }
        }
        if out.len() >= 5 {
            break;
        }
    }
    out.truncate(5);
    out
}

fn from_google(v: &Value) -> OnlineMeta {
    let i = &v["volumeInfo"];
    let isbn = i["industryIdentifiers"]
        .as_array()
        .and_then(|a| a.iter().find(|x| x["type"] == "ISBN_13").or_else(|| a.iter().find(|x| x["type"] == "ISBN_10")))
        .and_then(|x| x["identifier"].as_str())
        .map(|s| s.to_string());
    let cover = i["imageLinks"]["extraLarge"].as_str()
        .or(i["imageLinks"]["large"].as_str())
        .or(i["imageLinks"]["medium"].as_str())
        .or(i["imageLinks"]["thumbnail"].as_str())
        .map(|u| u.replace("http://", "https://").replace("&edge=curl", "").replace("zoom=1", "zoom=0"));
    OnlineMeta {
        title: join_title(i["title"].as_str(), i["subtitle"].as_str()),
        authors: strs(&i["authors"]),
        publisher: i["publisher"].as_str().map(|s| s.trim_matches('"').to_string()),
        published: i["publishedDate"].as_str().map(|s| s.to_string()),
        language: i["language"].as_str().map(language_name),
        page_count: i["pageCount"].as_i64().filter(|n| *n > 0),
        isbn,
        genres: clean_genres(strs(&i["categories"])),
        description: text_field(&i["description"]),
        cover_url: cover,
        cover_alts: vec![],
        sources: vec!["Google Books".into()],
    }
}

fn from_openlibrary_data(v: &Value) -> OnlineMeta {
    OnlineMeta {
        title: join_title(v["title"].as_str(), v["subtitle"].as_str()),
        authors: strs(&v["authors"]),
        publisher: strs(&v["publishers"]).into_iter().next(),
        published: v["publish_date"].as_str().map(|s| s.to_string()),
        page_count: v["number_of_pages"].as_i64().filter(|n| *n > 0),
        genres: clean_genres(strs(&v["subjects"])),
        description: text_field(&v["notes"]).filter(|n| !n.starts_with("Source title")),
        cover_url: v["cover"]["large"].as_str().or(v["cover"]["medium"].as_str()).map(|s| s.to_string()),
        sources: vec!["Open Library".into()],
        ..Default::default()
    }
}

fn from_openlibrary_doc(d: &Value) -> OnlineMeta {
    OnlineMeta {
        title: join_title(d["title"].as_str(), d["subtitle"].as_str()),
        authors: strs(&d["author_name"]),
        publisher: strs(&d["publisher"]).into_iter().next(),
        published: d["first_publish_year"].as_i64().map(|y| y.to_string()),
        language: strs(&d["language"]).into_iter().next().map(|l| language_name(&l)),
        page_count: d["number_of_pages_median"].as_i64().filter(|n| *n > 0),
        isbn: strs(&d["isbn"]).into_iter().find(|i| i.len() == 13),
        genres: clean_genres(strs(&d["subject"])),
        cover_url: d["cover_i"].as_i64().filter(|c| *c > 0).map(|c| format!("https://covers.openlibrary.org/b/id/{c}-L.jpg")),
        sources: vec!["Open Library".into()],
        ..Default::default()
    }
}

/// Merge `b` into `a`: keep `a`'s non-empty values, fill gaps from `b`.
pub fn merge(mut a: OnlineMeta, b: OnlineMeta) -> OnlineMeta {
    let pick = |x: Option<String>, y: Option<String>| x.filter(|v| !v.trim().is_empty()).or(y.filter(|v| !v.trim().is_empty()));
    a.title = pick(a.title, b.title);
    if a.authors.is_empty() {
        a.authors = b.authors;
    }
    a.publisher = pick(a.publisher, b.publisher);
    a.published = pick(a.published, b.published);
    a.language = pick(a.language, b.language);
    a.page_count = a.page_count.or(b.page_count);
    a.isbn = pick(a.isbn, b.isbn);
    if a.genres.is_empty() {
        a.genres = b.genres;
    }
    // prefer the richer synopsis
    a.description = match (a.description, b.description) {
        (Some(x), Some(y)) => Some(if y.len() > x.len() { y } else { x }),
        (x, y) => x.or(y),
    };
    if a.cover_url.is_none() {
        a.cover_url = b.cover_url;
    } else if let Some(u) = b.cover_url {
        a.cover_alts.push(u);
    }
    a.cover_alts.extend(b.cover_alts);
    for s in b.sources {
        if !a.sources.contains(&s) {
            a.sources.push(s);
        }
    }
    a
}

fn merge_opt(a: Option<OnlineMeta>, b: OnlineMeta) -> Option<OnlineMeta> {
    Some(match a {
        Some(a) => merge(a, b),
        None => b,
    })
}

fn title_matches(want: &str, got: Option<&str>) -> bool {
    let (w, g) = (norm(&search_title(want)), norm(&search_title(got.unwrap_or(""))));
    if w.len() < 4 || g.len() < 4 {
        return false;
    }
    let (short, long) = if w.len() < g.len() { (&w, &g) } else { (&g, &w) };
    let prefix: String = short.chars().take(12).collect();
    long.contains(short.as_str()) || (short.chars().count() > 12 && long.contains(&prefix))
}
