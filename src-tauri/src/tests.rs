//! Unit tests for format detection, metadata extraction and colour safety.
use crate::meta;
use crate::palette;
use crate::scanner::discover;
use crate::util::*;
use std::io::Write;
use std::path::{Path, PathBuf};

fn tmpdir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("folio-test-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn png_bytes(r: u8, g: u8, b: u8) -> Vec<u8> {
    let img = image::RgbImage::from_pixel(40, 60, image::Rgb([r, g, b]));
    let mut out = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgb8(img).write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}

fn write_zip(path: &Path, entries: &[(&str, Vec<u8>)]) {
    let f = std::fs::File::create(path).unwrap();
    let mut z = zip::ZipWriter::new(f);
    let opts: zip::write::SimpleFileOptions = zip::write::SimpleFileOptions::default();
    for (name, data) in entries {
        z.start_file(*name, opts).unwrap();
        z.write_all(data).unwrap();
    }
    z.finish().unwrap();
}

fn make_epub(path: &Path) {
    let container = br#"<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#.to_vec();
    let opf = br#"<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
 <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>The Test Voyage</dc:title>
  <dc:creator>Ada Lovelace</dc:creator>
  <dc:publisher>Folio Press</dc:publisher>
  <dc:language>en</dc:language>
  <dc:identifier id="id">urn:isbn:9780000000002</dc:identifier>
  <dc:subject>Science Fiction</dc:subject>
  <dc:description>&lt;p&gt;A tale.&lt;/p&gt;</dc:description>
  <meta name="calibre:series" content="Voyages"/>
  <meta name="calibre:series_index" content="2"/>
  <meta name="cover" content="cov"/>
 </metadata>
 <manifest>
  <item id="cov" href="images/cover.png" media-type="image/png"/>
  <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
 </manifest>
 <spine><itemref idref="c1"/></spine>
</package>"#.to_vec();
    write_zip(path, &[
        ("mimetype", b"application/epub+zip".to_vec()),
        ("META-INF/container.xml", container),
        ("OEBPS/content.opf", opf),
        ("OEBPS/images/cover.png", png_bytes(200, 40, 40)),
        ("OEBPS/ch1.xhtml", b"<html><body><p>Hello</p></body></html>".to_vec()),
    ]);
}

#[test]
fn natural_sort_orders_pages() {
    let mut v = vec!["p10.jpg", "p2.jpg", "p1.jpg"];
    v.sort_by(|a, b| natural_cmp(a, b));
    assert_eq!(v, vec!["p1.jpg", "p2.jpg", "p10.jpg"]);
}

#[test]
fn work_key_groups_name_orders() {
    assert_eq!(work_key("Dune", "Frank Herbert"), work_key("Dune: Deluxe Edition", "Herbert, Frank"));
    assert_ne!(work_key("Dune", "Frank Herbert"), work_key("Dune Messiah", "Frank Herbert"));
}

#[test]
fn epub_metadata_is_extracted() {
    let d = tmpdir("epub");
    let p = d.join("voyage.epub");
    make_epub(&p);
    let ex = meta::extract(&p, "epub");
    assert_eq!(ex.title.as_deref(), Some("The Test Voyage"));
    assert_eq!(ex.authors, vec!["Ada Lovelace"]);
    assert_eq!(ex.series.as_deref(), Some("Voyages"));
    assert_eq!(ex.series_index, Some(2.0));
    assert_eq!(ex.isbn.as_deref(), Some("9780000000002"));
    assert_eq!(ex.description.as_deref(), Some("A tale."));
    assert!(ex.cover.is_some(), "cover should be found via <meta name=cover>");
}

#[test]
fn cbz_pages_and_comicinfo() {
    let d = tmpdir("cbz");
    let p = d.join("issue.cbz");
    let info = br#"<ComicInfo><Series>Star Rider</Series><Number>3</Number><Writer>Jo Doe</Writer><Manga>YesAndRightToLeft</Manga></ComicInfo>"#.to_vec();
    write_zip(&p, &[
        ("page10.png", png_bytes(1, 2, 3)),
        ("page2.png", png_bytes(1, 2, 3)),
        ("page1.png", png_bytes(1, 2, 3)),
        ("ComicInfo.xml", info),
    ]);
    let pages = meta::comic::list_pages(&p, "cbz").unwrap();
    assert_eq!(pages, vec!["page1.png", "page2.png", "page10.png"]);
    let ex = meta::extract(&p, "cbz");
    assert_eq!(ex.title.as_deref(), Some("Star Rider #3"));
    assert_eq!(ex.page_count, Some(3));
    assert!(ex.manga_rtl);
    assert!(ex.cover.is_some());
}

#[test]
fn fb2_metadata_and_html() {
    let d = tmpdir("fb2");
    let p = d.join("tale.fb2");
    std::fs::write(&p, r#"<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
 <description><title-info><genre>sf</genre><author><first-name>Ivan</first-name><last-name>Petrov</last-name></author>
 <book-title>Northern Tale</book-title><lang>ru</lang><sequence name="North" number="1"/></title-info></description>
 <body><section><title><p>One</p></title><p>Snow <emphasis>fell</emphasis>.</p></section></body>
</FictionBook>"#).unwrap();
    let ex = meta::extract(&p, "fb2");
    assert_eq!(ex.title.as_deref(), Some("Northern Tale"));
    assert_eq!(ex.authors, vec!["Ivan Petrov"]);
    assert_eq!(ex.series.as_deref(), Some("North"));
    let html = meta::fb2::to_html(&p).unwrap();
    assert!(html.contains("<em>fell</em>"));
}

#[test]
fn discover_groups_folders() {
    let d = tmpdir("discover");
    make_epub(&d.join("a.epub"));
    let audio = d.join("Audiobook");
    std::fs::create_dir_all(&audio).unwrap();
    std::fs::write(audio.join("01.mp3"), b"x").unwrap();
    std::fs::write(audio.join("02.mp3"), b"x").unwrap();
    let comic = d.join("Scans");
    std::fs::create_dir_all(&comic).unwrap();
    std::fs::write(comic.join("1.jpg"), b"x").unwrap();
    std::fs::write(comic.join("2.jpg"), b"x").unwrap();
    let mut units = discover(&d);
    units.sort_by(|a, b| a.format.cmp(&b.format));
    let formats: Vec<&str> = units.iter().map(|u| u.format.as_str()).collect();
    assert_eq!(formats, vec!["audiodir", "epub", "imgdir"]);
}

#[test]
fn accent_is_wcag_safe() {
    for c in [[20.0, 20.0, 120.0], [120.0, 10.0, 10.0], [30.0, 30.0, 30.0], [10.0, 200.0, 160.0]] {
        let a = palette::make_accent_safe(c);
        assert!(palette::contrast(a, [17.0, 23.0, 32.0]) >= 4.5, "accent {a:?} vs surface");
        assert!(palette::contrast(a, [6.0, 12.0, 16.0]) >= 4.5, "dark ink on accent {a:?}");
    }
}

#[test]
fn palette_extracts_from_cover() {
    let img = image::load_from_memory(&png_bytes(200, 40, 40)).unwrap();
    let p = palette::extract(&img);
    assert!(p.dominant.starts_with('#') && p.accent_safe.len() == 7);
}

#[test]
fn parses_author_title_names() {
    use crate::meta::filename::parse;
    let p = parse("Ursula K. Le Guin - The Dispossessed (1974)").unwrap();
    assert_eq!(p.title, "The Dispossessed");
    assert_eq!(p.authors, vec!["Ursula K. Le Guin"]);
    assert_eq!(p.year.as_deref(), Some("1974"));
    let p = parse("[Herbert, Frank] Dune").unwrap();
    assert_eq!(p.title, "Dune");
    assert_eq!(p.authors, vec!["Frank Herbert"]);
    assert!(parse("just a plain title").is_none());
}

#[test]
fn sync_merge_is_per_book_and_per_highlight() {
    use crate::sync::*;
    let hl = |uid: &str, updated: i64, note: &str| SyncHighlight {
        uid: uid.into(), updated, note: Some(note.into()), color: "yellow".into(), ..Default::default()
    };
    let mut a = SyncDoc::default();
    a.books.insert("x".into(), SyncBook { sync_id: "x".into(), progress: 0.5, updated_at: 200,
        highlights: vec![hl("h1", 10, "mac"), hl("h2", 50, "mac-new")], ..Default::default() });
    a.books.insert("only-a".into(), SyncBook { sync_id: "only-a".into(), updated_at: 1, ..Default::default() });
    let mut b = SyncDoc::default();
    b.books.insert("x".into(), SyncBook { sync_id: "x".into(), progress: 0.2, updated_at: 100,
        highlights: vec![hl("h1", 20, "win-new"), hl("h2", 40, "win"), hl("h3", 5, "win-only")], ..Default::default() });
    let m = merge(a, b);
    assert_eq!(m.books.len(), 2);
    let x = &m.books["x"];
    assert_eq!(x.progress, 0.5); // newer book state wins
    let note = |u: &str| x.highlights.iter().find(|h| h.uid == u).unwrap().note.clone().unwrap();
    assert_eq!(note("h1"), "win-new");
    assert_eq!(note("h2"), "mac-new");
    assert_eq!(note("h3"), "win-only");
}

#[test]
fn refuses_to_watch_profile_and_documents() {
    if let Some(home) = dirs::home_dir() {
        assert!(crate::scanner::watch_refusal(&home).is_some());
    }
    if let Some(docs) = dirs::document_dir() {
        assert!(crate::scanner::watch_refusal(&docs).is_some());
    }
    assert!(crate::scanner::watch_refusal(std::path::Path::new("/")).is_some());
}

const SOLIDWORKS: &str = "Parametric Modeling with SOLIDWORKS 2025 -- Paul J Schilling, Randy H Shih -- 2025 -- SDC Publications -- isbn13 9781630576998.pdf";
const THOMAS: &str = "Thomas’ Calculus: Early Transcendentals, 15th Edition (2022) -- Joel R Hass, Christopher E Heil, Maurice D Weir, -- 15, 2022 -- Pearson; Pearson -- isbn13 9780137559893 -- ca33a08bbe2ed2ef4769d8ff9fbdde41 -- Anna's Archive.pdf";

fn stem(name: &str) -> String {
    std::path::Path::new(name).file_stem().unwrap().to_str().unwrap().to_string()
}

#[test]
fn parses_solidworks_filename() {
    let p = crate::meta::filename::parse(&stem(SOLIDWORKS)).unwrap();
    assert_eq!(p.title, "Parametric Modeling with SOLIDWORKS 2025");
    assert_eq!(p.authors, vec!["Paul J Schilling", "Randy H Shih"]);
    assert_eq!(p.year.as_deref(), Some("2025"));
    assert_eq!(p.publisher.as_deref(), Some("SDC Publications"));
    assert_eq!(p.isbn.as_deref(), Some("9781630576998"));
}

#[test]
fn parses_thomas_calculus_filename() {
    let p = crate::meta::filename::parse(&stem(THOMAS)).unwrap();
    assert_eq!(p.title, "Thomas’ Calculus: Early Transcendentals, 15th Edition");
    assert_eq!(p.authors, vec!["Joel R Hass", "Christopher E Heil", "Maurice D Weir"]);
    assert_eq!(p.year.as_deref(), Some("2022"));
    assert_eq!(p.publisher.as_deref(), Some("Pearson"));
    assert_eq!(p.isbn.as_deref(), Some("9780137559893"));
    assert_eq!(crate::meta::filename::search_title(&p.title), "Thomas' Calculus: Early Transcendentals");
}

#[test]
fn finds_isbns_in_free_text() {
    use crate::meta::filename::find_isbn;
    assert_eq!(find_isbn("ISBN-13: 978-0-13-755989-3 (hardcover)").as_deref(), Some("9780137559893"));
    assert_eq!(find_isbn("ISBN 10: 0-13-755989-5").as_deref(), Some("0137559895"));
    assert_eq!(find_isbn("Printed in USA 9781630576998").as_deref(), Some("9781630576998"));
    assert_eq!(find_isbn("isbn 9781630576999"), None, "bad checksum must be rejected");
    assert_eq!(find_isbn("Copyright 2022 by Pearson Education, Inc."), None);
}

#[test]
fn metadata_merge_never_blanks_a_field() {
    use crate::meta::online::{merge, OnlineMeta};
    let google = OnlineMeta {
        title: Some("Thomas' Calculus".into()),
        authors: vec!["Joel Hass".into()],
        publisher: None,
        language: Some("English".into()),
        description: Some("short".into()),
        sources: vec!["Google Books".into()],
        ..Default::default()
    };
    let ol = OnlineMeta {
        title: Some("".into()),
        publisher: Some("Pearson".into()),
        published: Some("Feb 08, 2022".into()),
        page_count: Some(1200),
        genres: vec!["Calculus".into()],
        description: Some("A much longer synopsis of the book.".into()),
        sources: vec!["Open Library".into()],
        ..Default::default()
    };
    let m = merge(google, ol);
    assert_eq!(m.title.as_deref(), Some("Thomas' Calculus"));
    assert_eq!(m.publisher.as_deref(), Some("Pearson"));
    assert_eq!(m.language.as_deref(), Some("English"));
    assert_eq!(m.page_count, Some(1200));
    assert_eq!(m.description.as_deref(), Some("A much longer synopsis of the book."));
    assert_eq!(m.sources, vec!["Google Books", "Open Library"]);
    assert_eq!(crate::meta::filename::language_name("eng"), "English");
    assert_eq!(crate::meta::filename::language_name("/languages/spa"), "Spanish");
}

/// A book indexed by 0.1/0.2 (raw file-name title, every detail empty) is fixed by
/// the local re-parse that "Fetch Book Info" and the startup backfill now run first.
#[test]
fn backfills_existing_rows_from_file_names() {
    let dir = tmpdir("backfill");
    let db = crate::db::Db::open(&dir.join("t.sqlite3")).unwrap();
    for (i, name) in [SOLIDWORKS, THOMAS].iter().enumerate() {
        let file = dir.join(name);
        std::fs::write(&file, b"%PDF-1.4 not a real pdf").unwrap();
        let raw_title = stem(name);
        let conn = db.conn.lock();
        conn.execute(
            "INSERT INTO books(id, work_key, title, authors, date_added) VALUES (?1, 'k', ?2, '', 0)",
            rusqlite::params![i as i64 + 1, raw_title],
        ).unwrap();
        conn.execute(
            "INSERT INTO files(book_id, path, format) VALUES (?1, ?2, 'pdf')",
            rusqlite::params![i as i64 + 1, file.to_string_lossy()],
        ).unwrap();
    }
    for id in [1, 2] {
        let before = crate::enrich::load_row(&db, id).unwrap();
        crate::enrich::reparse_local(&db, id, &before).unwrap();
    }
    let a = crate::enrich::load_row(&db, 1).unwrap();
    assert_eq!(a.title, "Parametric Modeling with SOLIDWORKS 2025");
    assert_eq!(a.authors, "Paul J Schilling; Randy H Shih");
    assert_eq!(a.publisher.as_deref(), Some("SDC Publications"));
    assert_eq!(a.published.as_deref(), Some("2025"));
    assert_eq!(a.isbn.as_deref(), Some("9781630576998"));
    let b = crate::enrich::load_row(&db, 2).unwrap();
    assert_eq!(b.title, "Thomas’ Calculus: Early Transcendentals, 15th Edition");
    assert_eq!(b.authors, "Joel R Hass; Christopher E Heil; Maurice D Weir");
    assert_eq!(b.publisher.as_deref(), Some("Pearson"));
    assert_eq!(b.published.as_deref(), Some("2022"));
    assert_eq!(b.isbn.as_deref(), Some("9780137559893"));
}

/// The JSON keys the Book Detail page reads must be exactly what Rust sends.
#[test]
fn book_detail_json_keys_match_the_ui() {
    use crate::commands::{BookDetail, BookSummary};
    let summary = BookSummary {
        id: 1, title: "T".into(), authors: vec!["A".into()], series: None, series_index: None,
        genres: vec!["Calculus".into()], formats: vec!["pdf".into()], categories: vec!["book".into()],
        progress: 0.0, status: "unread".into(), rating: 0, date_added: 0, last_opened: None,
        finish_date: None, start_date: None, cover320: None, cover640: None, palette: None,
        page_count: Some(1351), duration: None, publisher: Some("Pearson".into()), published: Some("2022".into()),
        language: Some("English".into()), manga_rtl: false, primary_file_id: None,
    };
    let d = BookDetail {
        summary, description: Some("Synopsis".into()), review: None, isbn: Some("9780137559893".into()),
        files: vec![], collections: vec![], sync_id: None, meta_fetched: None, cover_source: None, meta_locked: false, subjects: vec![],
    };
    let v = serde_json::to_value(&d).unwrap();
    println!("{}", serde_json::to_string_pretty(&v).unwrap());
    for (k, want) in [
        ("publisher", serde_json::json!("Pearson")),
        ("published", serde_json::json!("2022")),
        ("language", serde_json::json!("English")),
        ("pageCount", serde_json::json!(1351)),
        ("isbn", serde_json::json!("9780137559893")),
        ("genres", serde_json::json!(["Calculus"])),
        ("authors", serde_json::json!(["A"])),
        ("description", serde_json::json!("Synopsis")),
    ] {
        assert_eq!(v[k], want, "key {k}");
    }
}

#[test]
#[ignore = "network"]
fn live_lookup_both_samples() {
    let c = crate::meta::online::Client::new(None);
    for name in [SOLIDWORKS, THOMAS] {
        let p = crate::meta::filename::parse(&stem(name)).unwrap();
        let q = crate::meta::online::Query { isbn: p.isbn.clone(), title: p.title.clone(), author: p.authors.first().cloned() };
        let lk = c.fetch(&q);
        println!("--- {}\n{}\n{:#?}", p.title, lk.log.join("\n"), lk.meta);
        let m = lk.meta.expect("a catalogue match");
        assert!(m.publisher.is_some(), "publisher");
        assert!(m.published.is_some(), "published");
    }
}

/// Full pipeline against a throw-away DB: raw 0.1-style rows → re-parse → live
/// catalogue waterfall → saved columns (what Book Detail then shows).
#[test]
#[ignore = "network"]
fn live_end_to_end_backfill_and_fetch() {
    let dir = tmpdir("e2e");
    let db = crate::db::Db::open(&dir.join("t.sqlite3")).unwrap();
    let covers = crate::covers::CoverCache::new(dir.join("covers"));
    let client = crate::meta::online::Client::new(None);
    for (i, name) in [SOLIDWORKS, THOMAS].iter().enumerate() {
        let file = dir.join(name);
        std::fs::write(&file, b"%PDF-1.4 not a real pdf").unwrap();
        let conn = db.conn.lock();
        conn.execute("INSERT INTO books(id, work_key, title, authors, date_added) VALUES (?1, 'k', ?2, '', 0)",
            rusqlite::params![i as i64 + 1, stem(name)]).unwrap();
        conn.execute("INSERT INTO files(book_id, path, format) VALUES (?1, ?2, 'pdf')",
            rusqlite::params![i as i64 + 1, file.to_string_lossy()]).unwrap();
    }
    for id in [1i64, 2] {
        let before = crate::enrich::load_row(&db, id).unwrap();
        crate::enrich::reparse_local(&db, id, &before).unwrap();
        let r = crate::enrich::load_row(&db, id).unwrap();
        let q = crate::meta::online::Query { isbn: r.isbn.clone(), title: r.title.clone(), author: r.authors.split(';').next().map(|s| s.trim().to_string()) };
        let lk = client.fetch(&q);
        crate::enrich::apply_meta(&db, &covers, &client, id, lk.meta.as_ref().expect("match"), false).unwrap();
        let after = crate::enrich::load_row(&db, id).unwrap();
        println!("{after:#?}");
        assert!(after.publisher.is_some() && after.published.is_some() && after.language.is_some() && after.isbn.is_some());
        assert!(after.page_count.is_some());
        println!("cover downloaded: {}", after.has_cover);
    }
}
