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
fn parses_annas_archive_style_names() {
    use crate::meta::filename::parse;
    let p = parse("Parametric Modeling with SOLIDWORKS 2025 -- Paul J Schilling, Randy H Shih -- 2025 -- SDC Publications -- isbn13 9781630576998").unwrap();
    assert_eq!(p.title, "Parametric Modeling with SOLIDWORKS 2025");
    assert_eq!(p.authors, vec!["Paul J Schilling", "Randy H Shih"]);
    assert_eq!(p.year.as_deref(), Some("2025"));
    assert_eq!(p.publisher.as_deref(), Some("SDC Publications"));
    assert_eq!(p.isbn.as_deref(), Some("9781630576998"));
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

#[test]
#[ignore = "network"]
fn online_lookup_by_isbn() {
    let m = crate::meta::online::fetch(Some("9781630576998"), "Parametric Modeling with SOLIDWORKS 2025", Some("Paul J Schilling")).unwrap().unwrap();
    println!("{m:#?}");
    assert!(m.title.is_some());
}
