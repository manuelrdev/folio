use super::Extracted;
use crate::util::{is_image_name, natural_cmp};
use std::fs::File;
use std::io::Read;
use std::path::Path;

fn open_7z(path: &Path) -> Result<sevenz_rust::SevenZReader<File>, sevenz_rust::Error> {
    let f = crate::util::open_read(path)?;
    let len = f.metadata()?.len();
    sevenz_rust::SevenZReader::new(f, len, sevenz_rust::Password::empty())
}

/// The real container type of a comic file. `.cbr` files are frequently ZIP or 7z
/// archives with a different extension; genuine RAR archives are not supported
/// because no open-source RAR decoder is available.
pub fn effective_format(path: &Path, format: &str) -> Result<String, String> {
    if format != "cbr" && format != "cbz" && format != "cb7" {
        return Ok(format.to_string());
    }
    let mut head = [0u8; 8];
    let n = crate::util::open_read(path).and_then(|mut f| f.read(&mut head)).map_err(|e| e.to_string())?;
    let head = &head[..n];
    if head.starts_with(b"PK\x03\x04") || head.starts_with(b"PK\x05\x06") {
        Ok("cbz".into())
    } else if head.starts_with(&[b'7', b'z', 0xBC, 0xAF, 0x27, 0x1C]) {
        Ok("cb7".into())
    } else if head.starts_with(b"Rar!") {
        Err("This CBR is RAR-compressed. RAR is a proprietary format, so Folio can't open it — convert it to CBZ (e.g. with 7-Zip) and it will appear automatically.".into())
    } else {
        Ok(format.to_string())
    }
}

/// Sorted list of image entry names inside a comic container.
pub fn list_pages(path: &Path, format: &str) -> Result<Vec<String>, String> {
    let format = effective_format(path, format)?;
    let format = format.as_str();
    let mut names: Vec<String> = match format {
        "cbz" => {
            let f = crate::util::open_read(path).map_err(|e| e.to_string())?;
            let zip = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
            zip.file_names()
                .filter(|n| is_image_name(n) && !n.starts_with("__MACOSX"))
                .map(|s| s.to_string())
                .collect()
        }
        "cb7" => {
            let mut v = vec![];
            let reader = open_7z(path)
                .map_err(|e| e.to_string())?;
            for e in reader.archive().files.iter() {
                if !e.is_directory() && is_image_name(e.name()) {
                    v.push(e.name().to_string());
                }
            }
            v
        }
        "imgdir" => {
            let mut v = vec![];
            for entry in std::fs::read_dir(path).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                let name = entry.file_name().to_string_lossy().to_string();
                if entry.path().is_file() && is_image_name(&name) && !name.starts_with('.') {
                    v.push(name);
                }
            }
            v
        }
        _ => return Err(format!("unsupported comic format {format}")),
    };
    names.sort_by(|a, b| natural_cmp(a, b));
    Ok(names)
}

/// Read a single page's bytes.
pub fn read_page(path: &Path, format: &str, name: &str) -> Result<Vec<u8>, String> {
    let format = effective_format(path, format)?;
    match format.as_str() {
        "cbz" => {
            let f = crate::util::open_read(path).map_err(|e| e.to_string())?;
            let mut zip = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
            let mut entry = zip.by_name(name).map_err(|e| e.to_string())?;
            let mut buf = Vec::with_capacity(entry.size() as usize);
            entry.read_to_end(&mut buf).map_err(|e| e.to_string())?;
            Ok(buf)
        }
        "cb7" => {
            let mut out: Option<Vec<u8>> = None;
            let mut reader = open_7z(path)
                .map_err(|e| e.to_string())?;
            reader
                .for_each_entries(|entry, r| {
                    if entry.name() == name {
                        let mut buf = vec![];
                        r.read_to_end(&mut buf)?;
                        out = Some(buf);
                        return Ok(false);
                    }
                    // must drain the stream for solid archives
                    std::io::copy(r, &mut std::io::sink())?;
                    Ok(true)
                })
                .map_err(|e| e.to_string())?;
            out.ok_or_else(|| "page not found".into())
        }
        "imgdir" => crate::util::read_file(&path.join(name)).map_err(|e| e.to_string()),
        _ => Err("unsupported".into()),
    }
}

fn read_comicinfo(path: &Path, format: &str) -> Option<String> {
    let format = effective_format(path, format).ok()?;
    match format.as_str() {
        "cbz" => {
            let f = crate::util::open_read(path).ok()?;
            let mut zip = zip::ZipArchive::new(f).ok()?;
            let name = zip
                .file_names()
                .find(|n| n.to_lowercase().ends_with("comicinfo.xml"))?
                .to_string();
            let mut e = zip.by_name(&name).ok()?;
            let mut s = String::new();
            e.read_to_string(&mut s).ok()?;
            Some(s)
        }
        "imgdir" => crate::util::read_file(&path.join("ComicInfo.xml")).ok().and_then(|b| String::from_utf8(b).ok()),
        _ => None,
    }
}

pub fn extract(path: &Path, format: &str) -> Option<Extracted> {
    let pages = list_pages(path, format).ok()?;
    let mut ex = Extracted { page_count: Some(pages.len() as i64), ..Default::default() };
    if format == "imgdir" {
        ex.file_count = pages.len() as i64;
    }
    if let Some(first) = pages.iter().find(|p| p.to_lowercase().contains("cover")).or(pages.first()) {
        ex.cover = read_page(path, format, first).ok();
    }
    if let Some(xml) = read_comicinfo(path, format) {
        if let Ok(doc) = roxmltree::Document::parse(&xml) {
            let get = |tag: &str| -> Option<String> {
                doc.descendants()
                    .find(|n| n.has_tag_name(tag))
                    .and_then(|n| n.text())
                    .map(|t| t.trim().to_string())
                    .filter(|t| !t.is_empty())
            };
            let series = get("Series");
            let number = get("Number");
            ex.title = get("Title").or_else(|| {
                series.as_ref().map(|s| match &number {
                    Some(n) => format!("{s} #{n}"),
                    None => s.clone(),
                })
            });
            ex.series = series;
            ex.series_index = number.and_then(|n| n.parse().ok()).or_else(|| get("Volume").and_then(|v| v.parse().ok()));
            let mut authors = vec![];
            for tag in ["Writer", "Penciller", "Artist"] {
                if let Some(w) = get(tag) {
                    for a in w.split(',') {
                        let a = a.trim().to_string();
                        if !a.is_empty() && !authors.contains(&a) {
                            authors.push(a);
                        }
                    }
                }
            }
            ex.authors = authors;
            ex.publisher = get("Publisher");
            ex.description = get("Summary");
            ex.language = get("LanguageISO");
            ex.genres = get("Genre")
                .map(|g| g.split(',').map(|s| s.trim().to_string()).collect())
                .unwrap_or_default();
            if let Some(y) = get("Year") {
                let m = get("Month").unwrap_or_else(|| "1".into());
                ex.published = Some(format!("{}-{:0>2}", y, m));
            }
            ex.manga_rtl = get("Manga").map(|m| m.contains("RightToLeft")).unwrap_or(false);
        }
    }
    Some(ex)
}
