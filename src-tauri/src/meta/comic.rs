use super::Extracted;
use crate::util::{is_image_name, natural_cmp};
use std::fs::File;
use std::io::Read;
use std::path::Path;

/// Sorted list of image entry names inside a comic container.
pub fn list_pages(path: &Path, format: &str) -> Result<Vec<String>, String> {
    let mut names: Vec<String> = match format {
        "cbz" => {
            let f = File::open(path).map_err(|e| e.to_string())?;
            let zip = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
            zip.file_names()
                .filter(|n| is_image_name(n) && !n.starts_with("__MACOSX"))
                .map(|s| s.to_string())
                .collect()
        }
        "cbr" => {
            let archive = unrar::Archive::new(path)
                .open_for_listing()
                .map_err(|e| e.to_string())?;
            let mut v = vec![];
            for entry in archive {
                let entry = entry.map_err(|e| e.to_string())?;
                let name = entry.filename.to_string_lossy().to_string();
                if entry.is_file() && is_image_name(&name) {
                    v.push(name);
                }
            }
            v
        }
        "cb7" => {
            let mut v = vec![];
            let reader = sevenz_rust::SevenZReader::open(path, sevenz_rust::Password::empty())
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
    match format {
        "cbz" => {
            let f = File::open(path).map_err(|e| e.to_string())?;
            let mut zip = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
            let mut entry = zip.by_name(name).map_err(|e| e.to_string())?;
            let mut buf = Vec::with_capacity(entry.size() as usize);
            entry.read_to_end(&mut buf).map_err(|e| e.to_string())?;
            Ok(buf)
        }
        "cbr" => {
            let mut archive = unrar::Archive::new(path)
                .open_for_processing()
                .map_err(|e| e.to_string())?;
            while let Some(header) = archive.read_header().map_err(|e| e.to_string())? {
                let entry_name = header.entry().filename.to_string_lossy().to_string();
                if entry_name == name {
                    let (data, _) = header.read().map_err(|e| e.to_string())?;
                    return Ok(data);
                }
                archive = header.skip().map_err(|e| e.to_string())?;
            }
            Err("page not found".into())
        }
        "cb7" => {
            let mut out: Option<Vec<u8>> = None;
            let mut reader = sevenz_rust::SevenZReader::open(path, sevenz_rust::Password::empty())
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
        "imgdir" => std::fs::read(path.join(name)).map_err(|e| e.to_string()),
        _ => Err("unsupported".into()),
    }
}

fn read_comicinfo(path: &Path, format: &str) -> Option<String> {
    match format {
        "cbz" => {
            let f = File::open(path).ok()?;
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
        "imgdir" => std::fs::read_to_string(path.join("ComicInfo.xml")).ok(),
        "cbr" => {
            let mut archive = unrar::Archive::new(path).open_for_processing().ok()?;
            while let Some(header) = archive.read_header().ok()? {
                let n = header.entry().filename.to_string_lossy().to_lowercase();
                if n.ends_with("comicinfo.xml") {
                    let (data, _) = header.read().ok()?;
                    return String::from_utf8(data).ok();
                }
                archive = header.skip().ok()?;
            }
            None
        }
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
