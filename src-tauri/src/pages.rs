//! Comic/manga page server: `folio://localhost/page/{file_id}/{index}`.
//! Keeps a small LRU of decoded archive indexes and page bytes, and pre-fetches
//! the next pages on a background thread so page turns are instant.
use crate::db::Db;
use crate::meta::comic;
use crate::util::{is_image_name, mime_for, natural_cmp};
use lru::LruCache;
use parking_lot::Mutex;
use std::num::NonZeroUsize;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::http::{Response, StatusCode};

pub struct PageIndex {
    pub path: PathBuf,
    pub format: String,
    pub names: Vec<String>,
}

pub struct Pages {
    db: Arc<Db>,
    extract_dir: PathBuf,
    indexes: Mutex<LruCache<i64, Arc<PageIndex>>>,
    bytes: Mutex<LruCache<(i64, usize), Arc<Vec<u8>>>>,
}

pub const PREFETCH: usize = 3;

impl Pages {
    pub fn new(db: Arc<Db>, extract_dir: PathBuf) -> Arc<Self> {
        Arc::new(Pages {
            db,
            extract_dir,
            indexes: Mutex::new(LruCache::new(NonZeroUsize::new(8).unwrap())),
            bytes: Mutex::new(LruCache::new(NonZeroUsize::new(24).unwrap())),
        })
    }

    pub fn index(&self, file_id: i64) -> Result<Arc<PageIndex>, String> {
        if let Some(idx) = self.indexes.lock().get(&file_id) {
            return Ok(idx.clone());
        }
        let (path, format): (String, String) = {
            let conn = self.db.conn.lock();
            conn.query_row("SELECT path, format FROM files WHERE id=?1", [file_id], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .map_err(|e| e.to_string())?
        };
        let mut path = PathBuf::from(path);
        let mut format = comic::effective_format(&path, &format)?;
        let names = if format == "cb7" {
            // 7z is usually solid: extract once to disk so random access is cheap.
            let dest = self.extract_dir.join(file_id.to_string());
            if !dest.exists() {
                std::fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
                let src = crate::util::open_read(&path).map_err(|e| e.to_string())?;
                sevenz_rust::decompress(src, &dest).map_err(|e| e.to_string())?;
            }
            let mut names: Vec<String> = walkdir::WalkDir::new(&dest)
                .into_iter()
                .filter_map(|e| e.ok())
                .filter(|e| e.file_type().is_file())
                .filter_map(|e| {
                    let rel = e.path().strip_prefix(&dest).ok()?.to_string_lossy().to_string();
                    if is_image_name(&rel) { Some(rel) } else { None }
                })
                .collect();
            names.sort_by(|a, b| natural_cmp(a, b));
            path = dest;
            format = "imgdir".into();
            names
        } else {
            comic::list_pages(&path, &format)?
        };
        let idx = Arc::new(PageIndex { path, format, names });
        self.indexes.lock().put(file_id, idx.clone());
        Ok(idx)
    }

    pub fn page(&self, file_id: i64, i: usize) -> Result<Arc<Vec<u8>>, String> {
        if let Some(b) = self.bytes.lock().get(&(file_id, i)) {
            return Ok(b.clone());
        }
        let idx = self.index(file_id)?;
        let name = idx.names.get(i).ok_or("page out of range")?;
        let data = Arc::new(comic::read_page(&idx.path, &idx.format, name)?);
        self.bytes.lock().put((file_id, i), data.clone());
        Ok(data)
    }

    pub fn prefetch(self: &Arc<Self>, file_id: i64, from: usize) {
        let me = self.clone();
        std::thread::spawn(move || {
            let count = me.index(file_id).map(|i| i.names.len()).unwrap_or(0);
            for i in from..(from + PREFETCH).min(count) {
                let cached = me.bytes.lock().contains(&(file_id, i));
                if !cached {
                    let _ = me.page(file_id, i);
                }
            }
        });
    }

    pub fn handle(self: &Arc<Self>, uri_path: &str) -> Response<Vec<u8>> {
        let parts: Vec<&str> = uri_path.trim_start_matches('/').split('/').collect();
        let bad = |code: StatusCode, msg: &str| {
            Response::builder()
                .status(code)
                .header("Access-Control-Allow-Origin", "*")
                .body(msg.as_bytes().to_vec())
                .unwrap()
        };
        if parts.len() != 3 || parts[0] != "page" {
            return bad(StatusCode::NOT_FOUND, "not found");
        }
        let (Ok(file_id), Ok(i)) = (parts[1].parse::<i64>(), parts[2].parse::<usize>()) else {
            return bad(StatusCode::BAD_REQUEST, "bad request");
        };
        match self.page(file_id, i) {
            Ok(bytes) => {
                self.prefetch(file_id, i + 1);
                let mime = self
                    .index(file_id)
                    .ok()
                    .and_then(|idx| idx.names.get(i).map(|n| mime_for(n)))
                    .unwrap_or("image/jpeg");
                Response::builder()
                    .status(StatusCode::OK)
                    .header("Content-Type", mime)
                    .header("Cache-Control", "max-age=86400")
                    .header("Access-Control-Allow-Origin", "*")
                    .body(bytes.as_ref().clone())
                    .unwrap()
            }
            Err(e) => bad(StatusCode::INTERNAL_SERVER_ERROR, &e),
        }
    }
}
