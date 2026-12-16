//! Metadata enrichment: local re-parse (file name, embedded data, PDF copyright
//! page) followed by the online catalogue waterfall, with a local JSON cache.
//!
//! Every fetched payload is written to `app_data_dir()/metadata/{sync_id}.json`
//! and indexed via `books.meta_fetched`, so it survives DB migrations and can be
//! inspected or synced. Work runs on one background thread (rate-limited) or,
//! for the "Fetch Book Info" button, on a blocking task for that one book.
use crate::covers::CoverCache;
use crate::db::Db;
use crate::meta::online::{self, OnlineMeta, Query};
use crate::meta;
use crate::util::{now_ms, work_key};
use parking_lot::Mutex;
use rusqlite::params;
use serde::Serialize;
use std::collections::VecDeque;
use std::path::PathBuf;
use parking_lot::Condvar;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Mode {
    /// background pass: local re-parse, online lookup only if enabled, JSON cache allowed
    Auto,
    /// user pressed "Fetch Book Info" or "Re-parse & Fetch all": always go online, no cache
    User,
}

/// What a fetch did, for the toast / settings log.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnrichReport {
    /// an online catalogue returned a match
    pub found: bool,
    /// field labels that changed: "Title", "Publisher", …
    pub updated: Vec<String>,
    pub sources: Vec<String>,
    /// request log ("200 https://…", "HTTP 429 …")
    pub log: Vec<String>,
    /// set when every online request failed (offline, blocked, quota)
    pub error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    done: usize,
    total: usize,
    current: Option<String>,
}

pub struct Enricher {
    app: AppHandle,
    db: Arc<Db>,
    covers: CoverCache,
    pub dir: PathBuf,
    queue: Mutex<VecDeque<(i64, Mode)>>,
    ready: Condvar,
    batch: Mutex<(usize, usize, usize)>, // (done, total, in flight)
    /// one catalogue lookup at a time, spaced out, shared by both workers
    online_gate: Mutex<()>,
}

/// Concurrent enrichment jobs (disk parsing + covers); network calls are serialised.
pub const WORKERS: usize = 2;

/// Snapshot of the columns enrichment reads and compares.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Row {
    pub sync_id: Option<String>,
    pub title: String,
    pub authors: String,
    pub publisher: Option<String>,
    pub published: Option<String>,
    pub language: Option<String>,
    pub isbn: Option<String>,
    pub description: Option<String>,
    pub genres: String,
    pub page_count: Option<i64>,
    pub quality: i64,
    pub locked: bool,
    pub cover_source: Option<String>,
    pub has_cover: bool,
    pub cover_hash: Option<String>,
}

/// Titles that are clearly a raw file name rather than a real title.
fn looks_raw(title: &str, stem: &str) -> bool {
    title == stem || title.contains(" -- ") || title.to_lowercase().contains("isbn") || title.contains("Anna's Archive")
}

impl Enricher {
    pub fn new(app: AppHandle, db: Arc<Db>, covers: CoverCache, dir: PathBuf) -> Arc<Self> {
        if let Err(e) = std::fs::create_dir_all(&dir) {
            log::error!("cannot create metadata cache {dir:?}: {e}");
        }
        let me = Arc::new(Enricher {
            app,
            db,
            covers,
            dir,
            queue: Mutex::new(VecDeque::new()),
            ready: Condvar::new(),
            batch: Mutex::new((0, 0, 0)),
            online_gate: Mutex::new(()),
        });
        for i in 0..WORKERS {
            let worker = me.clone();
            if let Err(e) = std::thread::Builder::new().name(format!("folio-enrich-{i}")).spawn(move || worker.run()) {
                log::error!("cannot start metadata worker {i}: {e}");
            }
        }
        me
    }

    pub fn auto_enabled(&self) -> bool {
        self.db.get_setting("autoFetchMetadata").map(|v| v.trim() != "false").unwrap_or(true)
    }

    fn google_key(&self) -> Option<String> {
        self.db.get_str("googleBooksApiKey")
    }

    pub fn client(&self) -> online::Client {
        online::Client::new(self.google_key())
    }

    pub fn enqueue(&self, ids: impl IntoIterator<Item = i64>, mode: Mode) -> usize {
        let mut q = self.queue.lock();
        let mut added = 0;
        for id in ids {
            if !q.iter().any(|(x, _)| *x == id) {
                q.push_back((id, mode));
                added += 1;
            }
        }
        drop(q);
        if added > 0 {
            self.batch.lock().1 += added;
            self.ready.notify_all();
            self.emit_progress(None);
        }
        added
    }

    fn ids(&self, sql: &str) -> Vec<i64> {
        let conn = self.db.conn.lock();
        let mut stmt = match conn.prepare(sql) {
            Ok(s) => s,
            Err(e) => {
                log::error!("enrich query failed: {e}");
                return vec![];
            }
        };
        let rows = stmt.query_map([], |r| r.get(0));
        rows.map(|r| r.filter_map(|x| x.ok()).collect()).unwrap_or_default()
    }

    /// Background pass over books that still lack details (skips ones already tried).
    pub fn enqueue_missing(&self) -> usize {
        let ids = self.ids(
            "SELECT id FROM books WHERE (meta_fetched IS NULL) AND
               (meta_quality = 0 OR authors = '' OR publisher IS NULL OR published IS NULL OR isbn IS NULL
                OR language IS NULL OR (genres = '' AND subjects = '') OR description IS NULL OR page_count IS NULL
                OR cover_hash IS NULL OR cover_source = 'pdfpage')",
        );
        self.enqueue(ids, Mode::Auto)
    }

    /// "Re-parse & Fetch Metadata for All Books": every book with any missing field.
    pub fn enqueue_all(&self) -> usize {
        let ids = self.ids(
            "SELECT id FROM books WHERE
               meta_quality = 0 OR authors = '' OR publisher IS NULL OR published IS NULL OR isbn IS NULL
               OR language IS NULL OR (genres = '' AND subjects = '') OR description IS NULL OR page_count IS NULL
               OR cover_hash IS NULL OR cover_source = 'pdfpage'
             ORDER BY last_opened DESC NULLS LAST, date_added DESC",
        );
        self.enqueue(ids, Mode::User)
    }

    fn emit_progress(&self, current: Option<String>) {
        let (done, total, _) = *self.batch.lock();
        if let Err(e) = self.app.emit("enrich-progress", Progress { done, total, current }) {
            log::warn!("emit enrich-progress: {e}");
        }
    }

    fn run(self: Arc<Self>) {
        loop {
            let (id, mode) = {
                let mut q = self.queue.lock();
                while q.is_empty() {
                    self.ready.wait(&mut q);
                }
                q.pop_front().expect("non-empty queue")
            };
            self.batch.lock().2 += 1; // never hold queue + batch locks together
            self.emit_progress(self.title_of(id));
            let online = mode == Mode::User || self.auto_enabled();
            match self.enrich(id, mode, online) {
                Ok(r) => log::info!("book {id}: updated {:?} from {:?}", r.updated, r.sources),
                Err(e) => log::warn!("book {id}: metadata failed: {e}"),
            }
            // new subjects / publisher → curated genre, series, clean publisher
            let others = crate::commands::renormalize(&self.db);
            crate::commands::emit_book_updated(&self.app, &self.db, &self.covers, id);
            for other in others.into_iter().filter(|o| *o != id).take(50) {
                crate::commands::emit_book_updated(&self.app, &self.db, &self.covers, other);
            }
            let queue_empty = self.queue.lock().is_empty();
            let finished = {
                let mut b = self.batch.lock();
                b.0 += 1;
                b.2 = b.2.saturating_sub(1);
                b.2 == 0 && queue_empty
            };
            if finished {
                self.emit_progress(None);
                *self.batch.lock() = (0, 0, 0);
                let _ = self.app.emit("library-changed", ());
            }
        }
    }

    fn title_of(&self, id: i64) -> Option<String> {
        self.db.conn.lock().query_row("SELECT title FROM books WHERE id=?1", [id], |r| r.get(0)).ok()
    }

    fn row(&self, id: i64) -> Result<Row, String> {
        load_row(&self.db, id)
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

    fn write_cache(&self, sync_id: &str, q: &Query, m: &OnlineMeta, log: &[String]) {
        let payload = serde_json::json!({
            "syncId": sync_id,
            "fetchedAt": now_ms(),
            "query": { "isbn": q.isbn, "title": q.title, "author": q.author },
            "data": m,
            "requests": log,
        });
        let path = self.cache_path(sync_id);
        let tmp = path.with_extension("json.tmp");
        let res = serde_json::to_vec_pretty(&payload)
            .map_err(|e| e.to_string())
            .and_then(|b| std::fs::write(&tmp, b).map_err(|e| e.to_string()))
            .and_then(|_| std::fs::rename(&tmp, &path).map_err(|e| e.to_string()));
        if let Err(e) = res {
            log::warn!("cannot write metadata cache {path:?}: {e}");
        }
    }

    // ------------------------------------------------------------ local re-parse

    /// Re-run the local parsers and save what they find; then prefer an embedded cover.
    fn reparse(&self, id: i64, before: &Row) -> Result<(), String> {
        if let Some(bytes) = reparse_local(&self.db, id, before)? {
            if !before.has_cover || before.cover_source.as_deref() == Some("pdfpage") {
                self.store_cover(id, &bytes, "embedded", before.cover_hash.as_deref());
            }
        }
        Ok(())
    }

    fn store_cover(&self, id: i64, bytes: &[u8], source: &str, old: Option<&str>) -> bool {
        store_cover(&self.db, &self.covers, id, bytes, source, old)
    }

    // ------------------------------------------------------------ full pipeline

    /// Re-parse locally, then (if `online`) query the catalogues and merge.
    pub fn enrich(&self, id: i64, mode: Mode, online: bool) -> Result<EnrichReport, String> {
        let before = self.row(id)?;
        let mut report = EnrichReport::default();
        if let Err(e) = self.reparse(id, &before) {
            log::warn!("book {id}: local re-parse: {e}");
            report.log.push(format!("local: {e}"));
        }
        if online {
            let _gate = self.online_gate.lock();
            let res = self.lookup_and_apply(id, mode, &mut report);
            // be polite to the free catalogues (gate is held, so this spaces both workers)
            std::thread::sleep(Duration::from_millis(700));
            res?;
        } else if let Err(e) = self.db.conn.lock().execute("UPDATE books SET meta_fetched=0 WHERE id=?1 AND meta_fetched IS NULL", [id]) {
            log::warn!("mark book {id} as parsed: {e}");
        }
        let after = self.row(id)?;
        report.updated = changed_fields(&before, &after);
        Ok(report)
    }

    fn lookup_and_apply(&self, id: i64, mode: Mode, report: &mut EnrichReport) -> Result<(), String> {
        let b = self.row(id)?;
        let sync_id = b.sync_id.clone().unwrap_or_else(|| format!("book-{id}"));
        let author = b.authors.split(';').map(str::trim).find(|s| !s.is_empty()).map(str::to_string);
        let q = Query { isbn: b.isbn.clone(), title: b.title.clone(), author };

        let meta = match (mode, self.cached(&sync_id)) {
            (Mode::Auto, Some(m)) => {
                report.log.push(format!("cache {}", self.cache_path(&sync_id).display()));
                Some(m)
            }
            _ => {
                let lk = self.client().fetch(&q);
                report.log.extend(lk.log.iter().cloned());
                if lk.meta.is_none() && lk.requests > 0 && lk.failures == lk.requests {
                    let last = lk.log.last().cloned().unwrap_or_default();
                    let msg = format!("Couldn’t reach the book catalogues ({last})");
                    report.error = Some(msg.clone());
                    // don't mark as tried: retry when back online
                    return if mode == Mode::User { Err(msg) } else { Ok(()) };
                }
                if let Some(m) = &lk.meta {
                    self.write_cache(&sync_id, &q, m, &lk.log);
                }
                lk.meta
            }
        };
        let Some(m) = meta else {
            if let Err(e) = self.db.conn.lock().execute("UPDATE books SET meta_fetched=-1 WHERE id=?1", [id]) {
                log::warn!("mark book {id} as not found: {e}");
            }
            return Ok(());
        };
        report.found = true;
        report.sources = m.sources.clone();
        self.apply(id, &m, false)?;
        Ok(())
    }

    /// Write catalogue data into the book. `overwrite` = the user picked this exact
    /// result in "Search Online", so non-empty values replace current ones.
    pub fn apply(&self, id: i64, m: &OnlineMeta, overwrite: bool) -> Result<(), String> {
        apply_meta(&self.db, &self.covers, &self.client(), id, m, overwrite)
    }
}

fn e2<T>(r: rusqlite::Result<T>) -> Result<T, String> {
    r.map_err(|e| e.to_string())
}

fn changed_fields(a: &Row, b: &Row) -> Vec<String> {
    let mut out = vec![];
    let mut chk = |name: &str, changed: bool| {
        if changed {
            out.push(name.to_string());
        }
    };
    chk("Title", a.title != b.title);
    chk("Authors", a.authors != b.authors);
    chk("Publisher", a.publisher != b.publisher);
    chk("Published", a.published != b.published);
    chk("Language", a.language != b.language);
    chk("Pages", a.page_count != b.page_count);
    chk("ISBN", a.isbn != b.isbn);
    chk("Genres", a.genres != b.genres);
    chk("Synopsis", a.description != b.description);
    chk("Cover", a.cover_hash != b.cover_hash);
    out
}

pub(crate) fn load_row(db: &Db, id: i64) -> Result<Row, String> {
        db
            .conn
            .lock()
            .query_row(
                "SELECT sync_id, title, authors, publisher, published, language, isbn, description, subjects, page_count,
                        meta_quality, meta_locked, cover_source, cover_hash IS NOT NULL, cover_hash
                 FROM books WHERE id=?1",
                [id],
                |r| {
                    Ok(Row {
                        sync_id: r.get(0)?,
                        title: r.get(1)?,
                        authors: r.get(2)?,
                        publisher: r.get(3)?,
                        published: r.get(4)?,
                        language: r.get(5)?,
                        isbn: r.get(6)?,
                        description: r.get(7)?,
                        genres: r.get(8)?,
                        page_count: r.get(9)?,
                        quality: r.get(10)?,
                        locked: r.get::<_, i64>(11)? != 0,
                        cover_source: r.get(12)?,
                        has_cover: r.get(13)?,
                        cover_hash: r.get(14)?,
                    })
                },
            )
            .map_err(|e| format!("book {id} not found: {e}"))
    }

    /// The readable (non-audio) file of a book, else any file.
pub(crate) fn primary_file(db: &Db, id: i64) -> Option<(PathBuf, String)> {
    db
        .conn
        .lock()
        .query_row(
            "SELECT path, format FROM files WHERE book_id=?1
             ORDER BY (format IN ('pdf','epub','mobi','azw3','azw','fb2')) DESC, COALESCE(updated,0) DESC LIMIT 1",
            [id],
            |r| Ok((PathBuf::from(r.get::<_, String>(0)?), r.get::<_, String>(1)?)),
        )
        .ok()
}

/// Re-run the file-name / embedded / copyright-page parser on the book's file and
/// save what it finds straight away, so details show even when offline.
/// Returns the embedded cover, if any.
pub(crate) fn reparse_local(db: &Db, id: i64, before: &Row) -> Result<Option<Vec<u8>>, String> {
        let Some((path, format)) = primary_file(db, id) else {
            return Err("book has no files".into());
        };
        if !path.exists() {
            return Err(format!("file not reachable: {}", path.display()));
        }
        let mut ex = meta::extract(&path, &format);
        if ex.isbn.is_none() && format == "pdf" && before.isbn.is_none() {
            ex.isbn = meta::pdf::scan_isbn(&path);
        }
        let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
        let conn = db.conn.lock();
        let fill = |col: &str, val: Option<&str>| -> rusqlite::Result<usize> {
            match val.map(str::trim).filter(|v| !v.is_empty()) {
                Some(v) => conn.execute(&format!("UPDATE books SET {col}=?1 WHERE id=?2 AND ({col} IS NULL OR {col}='')"), params![v, id]),
                None => Ok(0),
            }
        };
        let e = |r: rusqlite::Result<usize>| r.map_err(|e| e.to_string());
        // replace a raw file-name title with the parsed one (never a user-edited title)
        if let Some(t) = ex.title.as_deref().filter(|t| !t.is_empty()) {
            if !before.locked && (looks_raw(&before.title, &stem) || before.title.trim().is_empty()) && t != before.title {
                e(conn.execute("UPDATE books SET title=?1, meta_quality=0 WHERE id=?2", params![t, id]))?;
            }
        }
        if !ex.authors.is_empty() {
            e(fill("authors", Some(&ex.authors.join("; "))))?;
        }
        e(fill("publisher", ex.publisher.as_deref()))?;
        e(fill("published", ex.published.as_deref()))?;
        e(fill("language", ex.language.as_deref()))?;
        e(fill("isbn", ex.isbn.as_deref()))?;
        e(fill("description", ex.description.as_deref()))?;
        if !ex.genres.is_empty() {
            e(fill("subjects", Some(&ex.genres.join("; "))))?;
        }
        if let Some(pc) = ex.page_count {
            e(conn.execute("UPDATE books SET page_count=?1 WHERE id=?2 AND page_count IS NULL", params![pc, id]))?;
        }
        // keep the grouping key in sync with the cleaned title / authors
        let (title, authors): (String, String) = e2(conn.query_row("SELECT title, authors FROM books WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?))))?;
        e(conn.execute("UPDATE books SET work_key=?1 WHERE id=?2", params![work_key(&title, &authors), id]))?;
        Ok(ex.cover)
    }

pub(crate) fn store_cover(db: &Db, covers: &CoverCache, id: i64, bytes: &[u8], source: &str, old: Option<&str>) -> bool {
        match covers.store(id, bytes) {
            Ok((hash, pal)) => {
                if let Some(old) = old.filter(|o| *o != hash) {
                    covers.remove(id, old);
                }
                let res = db.conn.lock().execute(
                    "UPDATE books SET cover_hash=?1, palette=?2, cover_source=?3 WHERE id=?4",
                    params![hash, serde_json::to_string(&pal).unwrap_or_default(), source, id],
                );
                if let Err(e) = res {
                    log::warn!("save cover for {id}: {e}");
                    return false;
                }
                true
            }
            Err(e) => {
                log::warn!("cover for {id} could not be decoded: {e}");
                false
            }
        }
    }

    /// Write catalogue data into the book. `overwrite` = the user picked this exact
    /// result in "Search Online", so non-empty values replace current ones.
pub(crate) fn apply_meta(db: &Db, covers: &CoverCache, client: &online::Client, id: i64, m: &OnlineMeta, overwrite: bool) -> Result<(), String> {
        let b = load_row(db, id)?;
        {
            let conn = db.conn.lock();
            let set = |col: &str, val: Option<&str>, replace: bool| -> Result<usize, String> {
                let Some(v) = val.map(str::trim).filter(|v| !v.is_empty()) else { return Ok(0) };
                let sql = if replace {
                    format!("UPDATE books SET {col}=?1 WHERE id=?2")
                } else {
                    format!("UPDATE books SET {col}=?1 WHERE id=?2 AND ({col} IS NULL OR {col}='')")
                };
                conn.execute(&sql, params![v, id]).map_err(|e| format!("update {col}: {e}"))
            };
            // names: replace file-name-derived values, never ones the user typed
            let names_replaceable = overwrite || (!b.locked && b.quality == 0);
            set("title", m.title.as_deref(), names_replaceable)?;
            let authors = m.authors.join("; ");
            set("authors", Some(&authors), names_replaceable)?;
            set("publisher", m.publisher.as_deref(), overwrite)?;
            set("published", m.published.as_deref(), overwrite)?;
            set("language", m.language.as_deref(), overwrite)?;
            set("isbn", m.isbn.as_deref(), overwrite)?;
            set("description", m.description.as_deref(), overwrite)?;
            let subjects = m.genres.join("; ");
            set("subjects", Some(&subjects), overwrite)?;
            if let Some(pc) = m.page_count {
                // the real PDF page count beats a catalogue's estimate
                let sql = if overwrite { "UPDATE books SET page_count=?1 WHERE id=?2" } else { "UPDATE books SET page_count=?1 WHERE id=?2 AND page_count IS NULL" };
                conn.execute(sql, params![pc, id]).map_err(|e| format!("update page_count: {e}"))?;
            }
            let (title, authors): (String, String) = conn
                .query_row("SELECT title, authors FROM books WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(|e| e.to_string())?;
            conn.execute(
                "UPDATE books SET work_key=?1, meta_fetched=?2, cover_url=COALESCE(?3, cover_url),
                   meta_quality=CASE WHEN ?4 THEN 2 ELSE meta_quality END WHERE id=?5",
                params![work_key(&title, &authors), now_ms(), m.cover_url, names_replaceable && m.title.is_some(), id],
            )
            .map_err(|e| e.to_string())?;
            if overwrite {
                conn.execute("UPDATE books SET meta_locked=1 WHERE id=?1", [id]).map_err(|e| e.to_string())?;
            }
        }
        let b = load_row(db, id)?;
        let want_cover = !b.has_cover || b.cover_source.as_deref() == Some("pdfpage") || (overwrite && b.cover_source.as_deref() != Some("user"));
        if want_cover {
            match m.cover_candidates().iter().find_map(|u| client.download_cover(u)) {
                Some(bytes) => {
                    store_cover(db, covers, id, &bytes, "online", b.cover_hash.as_deref());
                }
                None => log::info!("book {id}: no catalogue cover available"),
            }
        }
        Ok(())
    }
