//! Cover thumbnail cache: decodes covers off the UI thread and writes WebP tiers.
use crate::palette::{self, Palette};
use image::imageops::FilterType;
use image::DynamicImage;
use std::path::{Path, PathBuf};

pub const TIERS: [u32; 2] = [320, 640];

#[derive(Clone)]
pub struct CoverCache {
    pub dir: PathBuf,
}

impl CoverCache {
    pub fn new(dir: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&dir);
        CoverCache { dir }
    }

    pub fn path(&self, book_id: i64, hash: &str, tier: u32) -> PathBuf {
        self.dir.join(format!("{book_id}-{hash}-{tier}.webp"))
    }

    pub fn remove(&self, book_id: i64, hash: &str) {
        for t in TIERS {
            let _ = std::fs::remove_file(self.path(book_id, hash, t));
        }
    }

    /// Decode, resize to each tier, encode WebP and return (hash, palette).
    pub fn store(&self, book_id: i64, bytes: &[u8]) -> Result<(String, Palette), String> {
        let img = image::load_from_memory(bytes).map_err(|e| e.to_string())?;
        let hash = sha1_smol::Sha1::from(bytes).digest().to_string()[..12].to_string();
        let mut small: Option<DynamicImage> = None;
        for tier in TIERS {
            let resized = if img.width() > tier {
                let h = (img.height() as f64 * tier as f64 / img.width() as f64).round() as u32;
                img.resize_exact(tier, h.max(1), FilterType::CatmullRom)
            } else {
                img.clone()
            };
            write_webp(&resized, &self.path(book_id, &hash, tier))?;
            if tier == TIERS[0] {
                small = Some(resized);
            }
        }
        let pal = palette::extract(small.as_ref().unwrap_or(&img));
        Ok((hash, pal))
    }
}

fn write_webp(img: &DynamicImage, path: &Path) -> Result<(), String> {
    let rgba = img.to_rgba8();
    let enc = webp::Encoder::from_rgba(rgba.as_raw(), rgba.width(), rgba.height());
    let mem = enc.encode(82.0);
    std::fs::write(path, &*mem).map_err(|e| e.to_string())
}
