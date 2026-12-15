use super::Extracted;
use std::fs::File;
use std::io::Read;
use std::path::Path;

fn read_entry(zip: &mut zip::ZipArchive<File>, name: &str) -> Option<Vec<u8>> {
    let mut f = zip.by_name(name).ok()?;
    let mut buf = Vec::with_capacity(f.size() as usize);
    f.read_to_end(&mut buf).ok()?;
    Some(buf)
}

fn resolve(base: &str, href: &str) -> String {
    let href = href.split('#').next().unwrap_or(href);
    let decoded = percent_decode(href);
    let mut parts: Vec<&str> = if base.is_empty() { vec![] } else { base.split('/').collect() };
    for seg in decoded.split('/') {
        match seg {
            ".." => { parts.pop(); }
            "." | "" => {}
            s => parts.push(s),
        }
    }
    parts.join("/")
}

pub fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

pub fn extract(path: &Path) -> Option<Extracted> {
    let file = crate::util::open_read(path).ok()?;
    let mut zip = zip::ZipArchive::new(file).ok()?;
    let container = String::from_utf8(read_entry(&mut zip, "META-INF/container.xml")?).ok()?;
    let cdoc = roxmltree::Document::parse(&container).ok()?;
    let opf_path = cdoc
        .descendants()
        .find(|n| n.has_tag_name("rootfile"))?
        .attribute("full-path")?
        .to_string();
    let opf_dir = opf_path.rsplit_once('/').map(|(d, _)| d.to_string()).unwrap_or_default();
    let opf_raw = read_entry(&mut zip, &opf_path)?;
    let opf = String::from_utf8_lossy(&opf_raw).to_string();
    let doc = roxmltree::Document::parse_with_options(
        &opf,
        roxmltree::ParsingOptions { allow_dtd: true, ..Default::default() },
    )
    .ok()?;

    let mut ex = Extracted::default();
    let text_of = |name: &str| -> Vec<String> {
        doc.descendants()
            .filter(|n| n.is_element() && n.tag_name().name() == name)
            .filter_map(|n| n.text().map(|t| t.trim().to_string()))
            .filter(|t| !t.is_empty())
            .collect()
    };
    ex.title = text_of("title").into_iter().next();
    ex.authors = text_of("creator");
    ex.publisher = text_of("publisher").into_iter().next();
    ex.published = text_of("date").into_iter().next().map(|d| d.chars().take(10).collect());
    ex.language = text_of("language").into_iter().next();
    ex.description = text_of("description").into_iter().next().map(|d| crate::util::strip_html(&d));
    ex.genres = text_of("subject");
    for id in text_of("identifier") {
        let digits: String = id.chars().filter(|c| c.is_ascii_digit() || *c == 'X').collect();
        if digits.len() == 13 || digits.len() == 10 {
            if id.to_lowercase().contains("isbn") || digits.starts_with("978") || digits.starts_with("979") {
                ex.isbn = Some(digits);
                break;
            }
        }
    }

    // series: calibre meta or EPUB3 belongs-to-collection
    let mut cover_id: Option<String> = None;
    let mut collection_id: Option<String> = None;
    for m in doc.descendants().filter(|n| n.is_element() && n.tag_name().name() == "meta") {
        match (m.attribute("name"), m.attribute("content")) {
            (Some("calibre:series"), Some(c)) => ex.series = Some(c.to_string()),
            (Some("calibre:series_index"), Some(c)) => ex.series_index = c.parse().ok(),
            (Some("cover"), Some(c)) => cover_id = Some(c.to_string()),
            _ => {}
        }
        if m.attribute("property") == Some("belongs-to-collection") {
            ex.series = m.text().map(|t| t.trim().to_string());
            collection_id = m.attribute("id").map(|s| format!("#{s}"));
        }
    }
    if let Some(cid) = collection_id {
        for m in doc.descendants().filter(|n| n.is_element() && n.tag_name().name() == "meta") {
            if m.attribute("refines") == Some(cid.as_str()) && m.attribute("property") == Some("group-position") {
                ex.series_index = m.text().and_then(|t| t.trim().parse().ok());
            }
        }
    }

    // cover image
    let items: Vec<roxmltree::Node> = doc
        .descendants()
        .filter(|n| n.is_element() && n.tag_name().name() == "item")
        .collect();
    let mut cover_href: Option<String> = None;
    if let Some(id) = &cover_id {
        cover_href = items
            .iter()
            .find(|i| i.attribute("id") == Some(id.as_str()))
            .and_then(|i| i.attribute("href"))
            .map(|s| s.to_string());
    }
    if cover_href.is_none() {
        cover_href = items
            .iter()
            .find(|i| i.attribute("properties").map(|p| p.contains("cover-image")).unwrap_or(false))
            .and_then(|i| i.attribute("href"))
            .map(|s| s.to_string());
    }
    if cover_href.is_none() {
        cover_href = items
            .iter()
            .find(|i| {
                i.attribute("media-type").map(|m| m.starts_with("image/")).unwrap_or(false)
                    && (i.attribute("id").unwrap_or("").to_lowercase().contains("cover")
                        || i.attribute("href").unwrap_or("").to_lowercase().contains("cover"))
            })
            .and_then(|i| i.attribute("href"))
            .map(|s| s.to_string());
    }
    if let Some(href) = cover_href {
        let full = resolve(&opf_dir, &href);
        ex.cover = read_entry(&mut zip, &full);
    }

    // rough page estimate: ~1800 characters per page of compressed text content
    let mut text_bytes: u64 = 0;
    for i in 0..zip.len() {
        if let Ok(f) = zip.by_index(i) {
            let n = f.name().to_lowercase();
            if n.ends_with(".xhtml") || n.ends_with(".html") || n.ends_with(".htm") {
                text_bytes += f.size();
            }
        }
    }
    if text_bytes > 0 {
        ex.page_count = Some(((text_bytes as f64) / 2600.0).ceil().max(1.0) as i64);
    }
    Some(ex)
}
