//! Online metadata enrichment worker + local JSON metadata cache.
//!
//! Every fetched payload is written to `app_data_dir()/metadata/{sync_id}.json`
//! (and indexed via `books.meta_fetched`) so it survives DB migrations and can be
//! inspected or synced. Requests are rate-limited and run on one background thread.
use crate::covers::CoverCache;
use crate::db::Db;
use crate::meta::online::{self, OnlineMeta};
use crate::util::{now_ms, work_key};
use parking_lot::Mutex;
use rusqlite::{params, OptionalExtension};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::{Arc, Condvar};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub struct Enricher {
    app: AppHandle,
    db: Arc<Db>,
    covers: CoverCache,
    pub dir: PathBuf,
    queue: Mutex<VecDeque<i64>>,
    signal: (std::sync::Mutex<bool>, Condvar),
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    remaining: usize,
    current: Option<String>,
}

struct BookRow {
    sync_id: Option<String>,
    title: String,
    authors: String,
    isbn: Option<String>,
    quality: i64,
    cover_source: Option<String>,
    has_cover: bool,
}

impl Enricher {
    pub fn new(app: AppHandle, db: Arc<Db>, covers: CoverCache, dir: PathBuf) -> Arc<Self> {
        let _ = std::fs::create_dir_all(&dir);
        let me = Arc::new(Enricher {
            app,
            db,
            covers,
            dir,
            queue: Mutex::new(VecDeque::new()),
            signal: (std::sync::Mutex::new(false), Condvar::new()),
        });
        let worker = me.clone();
        std::thread::Builder::new()
            .name("folio-enrich".into())
            .spawn(move || worker.run())
            .ok();
        me
    }

    pub fn auto_enabled(&self) -> bool {
        self.db.get_setting("autoFetchMetadata").map(|v| v.trim() != "false").unwrap_or(true)
    }

    pub fn enqueue(&self, ids: impl IntoIterator<Item = i64>) {
        let mut q = self.queue.lock();
        for id in ids {
            if !q.contains(&id) {
                q.push_back(id);
            }
        }
        drop(q);
        let (m, c) = &self.signal;
        *m.lock().unwrap() = true;
        c.notify_one();
    }

    /// Queue every book that still lacks good metadata. Returns how many were queued.
    pub fn enqueue_missing(&self) -> usize {
        let ids: Vec<i64> = {
            let conn = self.db.conn.lock();
            let mut stmt = match conn.prepare(
                "SELECT id FROM books WHERE meta_locked = 0 AND (meta_fetched IS NULL OR meta_fetched < 0) AND
                   (meta_quality = 0 OR authors = '' OR cover_hash IS NULL OR cover_source = 'pdfpage'
                    OR description IS NULL OR page_count IS NULL)",
            ) {
                Ok(s) => s,
                Err(_) => return 0,
            };
            let rows = stmt.query_map([], |r| r.get(0));
            rows.map(|r| r.filter_map(|x| x.ok()).collect()).unwrap_or_default()
        };
        let n = ids.len();
        self.enqueue(ids);
        n
    }

    fn run(self: Arc<Self>) {
        loop {
            let next = self.queue.lock().pop_front();
            match next {
                Some(id) => {
                    let remaining = self.queue.lock().len();
                    let _ = self.app.emit("enrich-progress", Progress { remaining: remaining + 1, current: self.title_of(id) });
                    if let Err(e) = self.enrich(id, false) {
                        log::warn!("metadata fetch for {id} failed: {e}");
                    }
                    let _ = self.app.emit("library-changed", ());
                    if remaining == 0 {
                        let _ = self.app.emit("enrich-progress", Progress { remaining: 0, current: None });
                    }
                    // be polite to the free APIs
                    std::thread::sleep(Duration::from_millis(1200));
                }
                None => {
                    let (m, c) = &self.signal;
                    let mut ready = m.lock().unwrap();
                    while !*ready {
                        ready = c.wait(ready).unwrap();
                    }
                    *ready = false;
                }
            }
        }
    }

    fn title_of(&self, id: i64) -> Option<String> {
        self.db.conn.lock().query_row("SELECT title FROM books WHERE id=?1", [id], |r| r.get(0)).ok()
    }

    fn row(&self, id: i64) -> Result<BookRow, String> {
        self.db
            .conn
            .lock()
            .query_row(
                "SELECT sync_id, title, authors, isbn, meta_quality, cover_source, cover_hash IS NOT NULL FROM books WHERE id=?1",
                [id],
                |r| {
                    Ok(BookRow {
                        sync_id: r.get(0)?,
                        title: r.get(1)?,
                        authors: r.get(2)?,
                        isbn: r.get(3)?,
                        quality: r.get(4)?,
                        cover_source: r.get(5)?,
                        has_cover: r.get(6)?,
                    })
                },
            )
            .map_err(|e| e.to_string())
    }

    pub fn cache_path(&self, sync_id: &str) -> PathBuf {
        let safe: String = sync_id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).collect();
        self.dir.join(format!("{safe}.json"))
    }

    /// Load the cached JSON payload for a book, if any.
    pub fn cached(&self, sync_id: &str) -> Option<OnlineMeta> {
        let bytes = std::fs::read(self.cache_path(sync_id)).ok()?;
        let v: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
        serde_json::from_value(v["data"].clone()).ok()
    }

    /// Fetch (or reuse the JSON cache) and apply metadata. `force` = user clicked
    /// "Fetch Book Info": refetch and overwrite every field the APIs returned.
    pub fn enrich(&self, id: i64, force: bool) -> Result<Option<OnlineMeta>, String> {
        let b = self.row(id)?;
        let sync_id = b.sync_id.clone().unwrap_or_else(|| format!("book-{id}"));
        let cached = if force { None } else { self.cached(&sync_id) };
        let meta = match cached {
            Some(m) => Some(m),
            None => {
                let first_author = b.authors.split(';').next().map(|s| s.trim().to_string());
                let m = online::fetch(b.isbn.as_deref(), &b.title, first_author.as_deref())?;
                if let Some(m) = &m {
                    let payload = serde_json::json!({
                        "syncId": sync_id,
                        "fetchedAt": now_ms(),
                        "query": { "isbn": b.isbn, "title": b.title, "author": first_author },
                        "data": m,
                    });
                    let tmp = self.cache_path(&sync_id).with_extension("json.tmp");
                    if std::fs::write(&tmp, serde_json::to_vec_pretty(&payload).unwrap_or_default()).is_ok() {
                        let _ = std::fs::rename(&tmp, self.cache_path(&sync_id));
                    }
                }
                m
            }
        };
        let Some(m) = meta else {
            // remember the miss so we don't hammer the APIs on every start
            let _ = self.db.conn.lock().execute("UPDATE books SET meta_fetched=-1 WHERE id=?1", [id]);
            return Ok(None);
        };
        self.apply(id, &b, &m, force)?;
        Ok(Some(m))
    }

    fn apply(&self, id: i64, b: &BookRow, m: &OnlineMeta, force: bool) -> Result<(), String> {
        let replace_names = force || b.quality == 0;
        {
            let conn = self.db.conn.lock();
            let set = |col: &str, val: &Option<String>| -> rusqlite::Result<usize> {
                match val.as_deref().filter(|v| !v.trim().is_empty()) {
                    Some(v) if force => conn.execute(&format!("UPDATE books SET {col}=?1 WHERE id=?2"), params![v, id]),
                    Some(v) => conn.execute(&format!("UPDATE books SET {col}=?1 WHERE id=?2 AND ({col} IS NULL OR {col}='')"), params![v, id]),
                    None => Ok(0),
                }
            };
            if replace_names {
                if let Some(t) = m.title.as_deref().filter(|t| !t.is_empty()) {
                    conn.execute("UPDATE books SET title=?1 WHERE id=?2", params![t, id]).map_err(|e| e.to_string())?;
                }
                if !m.authors.is_empty() {
                    conn.execute("UPDATE books SET authors=?1 WHERE id=?2", params![m.authors.join("; "), id]).map_err(|e| e.to_string())?;
                }
            } else if !m.authors.is_empty() {
                set("authors", &Some(m.authors.join("; "))).map_err(|e| e.to_string())?;
            }
            set("publisher", &m.publisher).map_err(|e| e.to_string())?;
            set("published", &m.published).map_err(|e| e.to_string())?;
            set("language", &m.language).map_err(|e| e.to_string())?;
            set("isbn", &m.isbn).map_err(|e| e.to_string())?;
            set("description", &m.description).map_err(|e| e.to_string())?;
            if !m.genres.is_empty() {
                set("genres", &Some(m.genres.join("; "))).map_err(|e| e.to_string())?;
            }
            if let Some(pc) = m.page_count {
                let sql = if force { "UPDATE books SET page_count=?1 WHERE id=?2" } else { "UPDATE books SET page_count=?1 WHERE id=?2 AND page_count IS NULL" };
                conn.execute(sql, params![pc, id]).map_err(|e| e.to_string())?;
            }
            let (title, authors): (String, String) = conn
                .query_row("SELECT title, authors FROM books WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(|e| e.to_string())?;
            conn.execute(
                "UPDATE books SET work_key=?1, meta_fetched=?2, cover_url=COALESCE(?3, cover_url),
                   meta_quality=CASE WHEN ?4 THEN 2 ELSE meta_quality END WHERE id=?5",
                params![work_key(&title, &authors), now_ms(), m.cover_url, replace_names, id],
            )
            .map_err(|e| e.to_string())?;
        }
        // high-res cover: replace missing covers and auto-rendered PDF first pages
        let want_cover = force || !b.has_cover || b.cover_source.as_deref() == Some("pdfpage");
        if want_cover {
            if let Some(bytes) = m.cover_url.as_deref().and_then(online::download_cover) {
                if let Ok((hash, pal)) = self.covers.store(id, &bytes) {
                    let conn = self.db.conn.lock();
                    let old: Option<String> = conn
                        .query_row("SELECT cover_hash FROM books WHERE id=?1", [id], |r| r.get(0))
                        .optional()
                        .ok()
                        .flatten()
                        .flatten();
                    if let Some(old) = old.filter(|o| *o != hash) {
                        self.covers.remove(id, &old);
                    }
                    let _ = conn.execute(
                        "UPDATE books SET cover_hash=?1, palette=?2, cover_source='online' WHERE id=?3",
                        params![hash, serde_json::to_string(&pal).unwrap_or_default(), id],
                    );
                }
            }
        }
        Ok(())
    }
}
