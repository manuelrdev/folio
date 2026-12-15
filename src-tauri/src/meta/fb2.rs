use super::Extracted;
use base64::Engine;
use std::path::Path;

pub fn read_fb2(path: &Path) -> Option<String> {
    let bytes = crate::util::read_file(path).ok()?;
    // honour a declared windows-1251 encoding crudely by falling back to lossy utf8
    Some(String::from_utf8_lossy(&bytes).to_string())
}

pub fn extract(path: &Path) -> Option<Extracted> {
    let xml = read_fb2(path)?;
    let doc = roxmltree::Document::parse_with_options(
        &xml,
        roxmltree::ParsingOptions { allow_dtd: true, ..Default::default() },
    )
    .ok()?;
    let title_info = doc.descendants().find(|n| n.has_tag_name("title-info"))?;
    let child_text = |node: roxmltree::Node, tag: &str| -> Option<String> {
        node.children()
            .find(|n| n.is_element() && n.tag_name().name() == tag)
            .map(|n| n.descendants().filter(|d| d.is_text()).filter_map(|d| d.text()).collect::<Vec<_>>().join(" "))
            .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|s| !s.is_empty())
    };
    let mut ex = Extracted::default();
    ex.title = child_text(title_info, "book-title");
    ex.language = child_text(title_info, "lang");
    ex.description = child_text(title_info, "annotation");
    for a in title_info.children().filter(|n| n.is_element() && n.tag_name().name() == "author") {
        let parts: Vec<String> = ["first-name", "middle-name", "last-name"]
            .iter()
            .filter_map(|t| child_text(a, t))
            .collect();
        if !parts.is_empty() {
            ex.authors.push(parts.join(" "));
        }
    }
    ex.genres = title_info
        .children()
        .filter(|n| n.is_element() && n.tag_name().name() == "genre")
        .filter_map(|n| n.text().map(|t| t.replace('_', " ")))
        .collect();
    if let Some(seq) = title_info.children().find(|n| n.is_element() && n.tag_name().name() == "sequence") {
        ex.series = seq.attribute("name").map(|s| s.to_string());
        ex.series_index = seq.attribute("number").and_then(|n| n.parse().ok());
    }
    if let Some(pub_info) = doc.descendants().find(|n| n.has_tag_name("publish-info")) {
        ex.publisher = child_text(pub_info, "publisher");
        ex.published = child_text(pub_info, "year");
        ex.isbn = child_text(pub_info, "isbn").map(|s| s.replace('-', ""));
    }
    // cover
    let cover_id = doc
        .descendants()
        .find(|n| n.has_tag_name("coverpage"))
        .and_then(|c| c.children().find(|n| n.is_element()))
        .and_then(|img| {
            img.attributes()
                .find(|a| a.name() == "href")
                .map(|a| a.value().trim_start_matches('#').to_string())
        });
    if let Some(id) = cover_id {
        if let Some(bin) = doc
            .descendants()
            .find(|n| n.has_tag_name("binary") && n.attribute("id") == Some(id.as_str()))
        {
            let data: String = bin.text().unwrap_or("").chars().filter(|c| !c.is_whitespace()).collect();
            ex.cover = base64::engine::general_purpose::STANDARD.decode(data).ok();
        }
    }
    let chars = xml.len() as f64;
    ex.page_count = Some((chars / 2600.0).ceil().max(1.0) as i64);
    Some(ex)
}

/// Convert an FB2 document to simple, paginatable HTML with inline images.
pub fn to_html(path: &Path) -> Result<String, String> {
    let xml = read_fb2(path).ok_or("cannot read file")?;
    let doc = roxmltree::Document::parse_with_options(
        &xml,
        roxmltree::ParsingOptions { allow_dtd: true, ..Default::default() },
    )
    .map_err(|e| e.to_string())?;
    let mut binaries = std::collections::HashMap::new();
    for b in doc.descendants().filter(|n| n.has_tag_name("binary")) {
        if let Some(id) = b.attribute("id") {
            let ct = b.attribute("content-type").unwrap_or("image/jpeg");
            let data: String = b.text().unwrap_or("").chars().filter(|c| !c.is_whitespace()).collect();
            binaries.insert(id.to_string(), format!("data:{ct};base64,{data}"));
        }
    }
    let mut out = String::new();
    fn esc(s: &str) -> String {
        s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
    }
    fn walk(n: roxmltree::Node, out: &mut String, bins: &std::collections::HashMap<String, String>) {
        if n.is_text() {
            out.push_str(&esc(n.text().unwrap_or("")));
            return;
        }
        if !n.is_element() {
            return;
        }
        let tag = n.tag_name().name();
        let (open, close): (String, &str) = match tag {
            "section" => ("<section>".into(), "</section>"),
            "title" => ("<h2>".into(), "</h2>"),
            "subtitle" => ("<h3>".into(), "</h3>"),
            "p" => ("<p>".into(), "</p>"),
            "emphasis" => ("<em>".into(), "</em>"),
            "strong" => ("<strong>".into(), "</strong>"),
            "epigraph" | "cite" => ("<blockquote>".into(), "</blockquote>"),
            "poem" | "stanza" => ("<div class=\"poem\">".into(), "</div>"),
            "v" => ("<p class=\"verse\">".into(), "</p>"),
            "empty-line" => ("<br/>".into(), ""),
            "text-author" => ("<p class=\"author\">".into(), "</p>"),
            "a" => {
                let href = n.attributes().find(|a| a.name() == "href").map(|a| a.value()).unwrap_or("");
                (format!("<a href=\"{}\">", esc(href)), "</a>")
            }
            "image" => {
                let href = n
                    .attributes()
                    .find(|a| a.name() == "href")
                    .map(|a| a.value().trim_start_matches('#'))
                    .unwrap_or("");
                if let Some(src) = bins.get(href) {
                    out.push_str(&format!("<img src=\"{src}\"/>"));
                }
                return;
            }
            "binary" | "description" => return,
            _ => (String::new(), ""),
        };
        out.push_str(&open);
        for c in n.children() {
            walk(c, out, bins);
        }
        out.push_str(close);
    }
    for body in doc.descendants().filter(|n| n.has_tag_name("body")) {
        let id = body.attribute("name").unwrap_or("main");
        out.push_str(&format!("<div class=\"fb2-body\" data-name=\"{id}\">"));
        for c in body.children() {
            walk(c, &mut out, &binaries);
        }
        out.push_str("</div>");
    }
    Ok(out)
}
