//! Free public book APIs: Open Library and Google Books. ISBN first, then title + author.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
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
    pub sources: Vec<String>,
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(8))
        .timeout(Duration::from_secs(15))
        .user_agent("Folio/0.2 (open-source desktop ebook reader)")
        .build()
}

fn get_json(a: &ureq::Agent, url: &str) -> Option<Value> {
    a.get(url).call().ok()?.into_json::<Value>().ok()
}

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
        .map(|a| a.iter().filter_map(|x| x.as_str().or_else(|| x.get("name").and_then(|n| n.as_str())).map(|s| s.to_string())).collect())
        .unwrap_or_default()
}

fn from_google(v: &Value) -> OnlineMeta {
    let i = &v["volumeInfo"];
    let isbn = i["industryIdentifiers"].as_array().and_then(|a| {
        a.iter().find(|x| x["type"] == "ISBN_13").or_else(|| a.iter().find(|x| x["type"] == "ISBN_10"))
    }).and_then(|x| x["identifier"].as_str()).map(|s| s.to_string());
    let title = i["title"].as_str().map(|t| match i["subtitle"].as_str() {
        Some(st) if !st.is_empty() => format!("{t}: {st}"),
        _ => t.to_string(),
    });
    let cover = i["imageLinks"]["extraLarge"].as_str()
        .or(i["imageLinks"]["large"].as_str())
        .or(i["imageLinks"]["thumbnail"].as_str())
        .map(|u| u.replace("http://", "https://").replace("&edge=curl", "").replace("zoom=1", "zoom=0"));
    OnlineMeta {
        title,
        authors: strs(&i["authors"]),
        publisher: i["publisher"].as_str().map(|s| s.to_string()),
        published: i["publishedDate"].as_str().map(|s| s.to_string()),
        language: i["language"].as_str().map(|s| s.to_string()),
        page_count: i["pageCount"].as_i64().filter(|n| *n > 0),
        isbn,
        genres: strs(&i["categories"]),
        description: i["description"].as_str().map(crate::util::strip_html),
        cover_url: cover,
        sources: vec!["Google Books".into()],
    }
}

fn from_openlibrary_data(v: &Value) -> OnlineMeta {
    OnlineMeta {
        title: v["title"].as_str().map(|t| match v["subtitle"].as_str() {
            Some(st) if !st.is_empty() => format!("{t}: {st}"),
            _ => t.to_string(),
        }),
        authors: strs(&v["authors"]),
        publisher: strs(&v["publishers"]).into_iter().next(),
        published: v["publish_date"].as_str().map(|s| s.to_string()),
        page_count: v["number_of_pages"].as_i64(),
        genres: strs(&v["subjects"]).into_iter().take(6).collect(),
        cover_url: v["cover"]["large"].as_str().or(v["cover"]["medium"].as_str()).map(|s| s.to_string()),
        sources: vec!["Open Library".into()],
        ..Default::default()
    }
}

fn from_openlibrary_doc(d: &Value) -> OnlineMeta {
    OnlineMeta {
        title: d["title"].as_str().map(|s| s.to_string()),
        authors: strs(&d["author_name"]),
        publisher: strs(&d["publisher"]).into_iter().next(),
        published: d["first_publish_year"].as_i64().map(|y| y.to_string()),
        language: strs(&d["language"]).into_iter().next(),
        page_count: d["number_of_pages_median"].as_i64(),
        isbn: strs(&d["isbn"]).into_iter().find(|i| i.len() == 13),
        genres: strs(&d["subject"]).into_iter().take(6).collect(),
        cover_url: d["cover_i"].as_i64().map(|c| format!("https://covers.openlibrary.org/b/id/{c}-L.jpg")),
        sources: vec!["Open Library".into()],
        ..Default::default()
    }
}

/// Merge `b` into `a`, keeping `a`'s values when present.
fn merge(mut a: OnlineMeta, b: OnlineMeta) -> OnlineMeta {
    a.title = a.title.or(b.title);
    if a.authors.is_empty() { a.authors = b.authors; }
    a.publisher = a.publisher.or(b.publisher);
    a.published = a.published.or(b.published);
    a.language = a.language.or(b.language);
    a.page_count = a.page_count.or(b.page_count);
    a.isbn = a.isbn.or(b.isbn);
    if a.genres.is_empty() { a.genres = b.genres; }
    // Google's synopses are usually richer
    a.description = match (a.description, b.description) {
        (Some(x), Some(y)) => Some(if y.len() > x.len() { y } else { x }),
        (x, y) => x.or(y),
    };
    a.cover_url = a.cover_url.or(b.cover_url);
    a.sources.extend(b.sources);
    a
}

fn title_matches(want: &str, got: &Option<String>) -> bool {
    let (w, g) = (norm(want), got.as_deref().map(norm).unwrap_or_default());
    if w.len() < 4 || g.len() < 4 { return false; }
    let (short, long) = if w.len() < g.len() { (&w, &g) } else { (&g, &w) };
    long.contains(short.as_str()) || short.len() > 12 && long.contains(&short[..12])
}

pub fn fetch(isbn: Option<&str>, title: &str, author: Option<&str>) -> Result<Option<OnlineMeta>, String> {
    let a = agent();
    let mut found: Option<OnlineMeta> = None;

    if let Some(isbn) = isbn.filter(|i| i.len() == 10 || i.len() == 13) {
        if let Some(v) = get_json(&a, &format!("https://openlibrary.org/api/books?bibkeys=ISBN:{isbn}&format=json&jscmd=data")) {
            if let Some(d) = v.get(format!("ISBN:{isbn}")) {
                let mut m = from_openlibrary_data(d);
                m.isbn = Some(isbn.to_string());
                if m.cover_url.is_none() {
                    m.cover_url = Some(format!("https://covers.openlibrary.org/b/isbn/{isbn}-L.jpg?default=false"));
                }
                found = Some(m);
            }
        }
        if let Some(v) = get_json(&a, &format!("https://www.googleapis.com/books/v1/volumes?maxResults=1&q=isbn:{isbn}")) {
            if let Some(item) = v["items"].as_array().and_then(|i| i.first()) {
                let g = from_google(item);
                found = Some(match found { Some(f) => merge(f, g), None => g });
            }
        }
    }

    if found.is_none() && !title.trim().is_empty() {
        let mut q = format!("intitle:{}", enc(title));
        if let Some(au) = author.filter(|s| !s.is_empty()) {
            q.push_str(&format!("+inauthor:{}", enc(au.split_whitespace().last().unwrap_or(au))));
        }
        if let Some(v) = get_json(&a, &format!("https://www.googleapis.com/books/v1/volumes?maxResults=5&q={q}")) {
            if let Some(item) = v["items"].as_array().and_then(|items| items.iter().find(|it| title_matches(title, &it["volumeInfo"]["title"].as_str().map(|s| s.to_string())))) {
                found = Some(from_google(item));
            }
        }
        let mut url = format!("https://openlibrary.org/search.json?limit=5&title={}", enc(title));
        if let Some(au) = author.filter(|s| !s.is_empty()) {
            url.push_str(&format!("&author={}", enc(au)));
        }
        if let Some(v) = get_json(&a, &url) {
            if let Some(d) = v["docs"].as_array().and_then(|docs| docs.iter().find(|d| title_matches(title, &d["title"].as_str().map(|s| s.to_string())))) {
                let o = from_openlibrary_doc(d);
                found = Some(match found { Some(f) => merge(f, o), None => o });
            }
        }
    }
    Ok(found)
}

/// Download a cover image; returns None for placeholders / tiny images.
pub fn download_cover(url: &str) -> Option<Vec<u8>> {
    use std::io::Read;
    let resp = agent().get(url).call().ok()?;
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
