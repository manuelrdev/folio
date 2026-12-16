//! Cross-device sync of reading state via a human-readable `folio-sync.json`,
//! stored either in a user-chosen synced folder (iCloud Drive, OneDrive, Dropbox,
//! NAS…) or in a private GitHub Gist.
//!
//! Books are matched by `sync_id` (never by path). Book state is last-writer-wins
//! on `updatedAt`; highlights merge individually by `uid` (soft-deletes propagate).
use crate::db::Db;
use crate::util::now_ms;
use parking_lot::Mutex;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const FILE_NAME: &str = "folio-sync.json";
const KEYRING_SERVICE: &str = "app.folio.reader";
const KEYRING_USER: &str = "github-gist-token";
const MIN_INTERVAL_MS: i64 = 15_000;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SyncHighlight {
    pub uid: String,
    pub location: String,
    pub text: String,
    pub note: Option<String>,
    pub color: String,
    pub position: f64,
    pub chapter: Option<String>,
    pub format: Option<String>,
    pub created: i64,
    pub updated: i64,
    pub deleted: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SyncBook {
    pub sync_id: String,
    pub title: String,
    pub authors: Vec<String>,
    pub isbn: Option<String>,
    pub cover_url: Option<String>,
    pub page_count: Option<i64>,
    pub duration: Option<f64>,
    pub status: String,
    pub rating: i64,
    pub progress: f64,
    pub format: Option<String>,
    pub location: Option<String>,
    pub last_opened: Option<i64>,
    pub start_date: Option<i64>,
    pub finish_date: Option<i64>,
    pub updated_at: i64,
    pub device: String,
    pub highlights: Vec<SyncHighlight>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncDoc {
    pub app: String,
    pub version: u32,
    pub updated_at: i64,
    pub books: BTreeMap<String, SyncBook>,
}

impl Default for SyncDoc {
    fn default() -> Self {
        SyncDoc { app: "Folio".into(), version: 1, updated_at: 0, books: BTreeMap::new() }
    }
}

pub fn merge(a: SyncDoc, b: SyncDoc) -> SyncDoc {
    let mut out = SyncDoc { updated_at: a.updated_at.max(b.updated_at), ..Default::default() };
    let mut keys: Vec<String> = a.books.keys().chain(b.books.keys()).cloned().collect();
    keys.sort();
    keys.dedup();
    for k in keys {
        let merged = match (a.books.get(&k), b.books.get(&k)) {
            (Some(x), None) | (None, Some(x)) => x.clone(),
            (Some(x), Some(y)) => {
                let (newer, older) = if x.updated_at >= y.updated_at { (x, y) } else { (y, x) };
                let mut m = newer.clone();
                if m.title.is_empty() { m.title = older.title.clone(); }
                if m.authors.is_empty() { m.authors = older.authors.clone(); }
                m.isbn = m.isbn.clone().or(older.isbn.clone());
                m.cover_url = m.cover_url.clone().or(older.cover_url.clone());
                m.page_count = m.page_count.or(older.page_count);
                m.duration = m.duration.or(older.duration);
                let mut hl: BTreeMap<String, SyncHighlight> = BTreeMap::new();
                for h in older.highlights.iter().chain(newer.highlights.iter()) {
                    match hl.get(&h.uid) {
                        Some(e) if e.updated >= h.updated => {}
                        _ => {
                            hl.insert(h.uid.clone(), h.clone());
                        }
                    }
                }
                m.highlights = hl.into_values().collect();
                m
            }
            (None, None) => continue,
        };
        out.books.insert(k, merged);
    }
    out
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub backend: String,
    pub folder: Option<String>,
    pub gist_connected: bool,
    pub gist_id: Option<String>,
    pub last_sync: Option<i64>,
    pub last_error: Option<String>,
    pub running: bool,
    pub device: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub pulled: usize,
    pub pushed: usize,
    pub remote_only: usize,
}

pub struct SyncEngine {
    app: AppHandle,
    db: Arc<Db>,
    running: Mutex<()>,
    requested: AtomicBool,
    last: AtomicI64,
    last_error: Mutex<Option<String>>,
}

fn http() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(8))
        .timeout(Duration::from_secs(20))
        .user_agent("Folio-sync")
        .build()
}

fn keyring() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(keyring_err)
}

fn keyring_err(e: keyring::Error) -> String {
    if cfg!(target_os = "linux") && matches!(e, keyring::Error::PlatformFailure(_) | keyring::Error::NoStorageAccess(_)) {
        return format!(
            "No system keyring is available to store the token ({e}). Install and unlock GNOME Keyring or KWallet \
             (any freedesktop Secret Service provider works), then try again."
        );
    }
    e.to_string()
}

pub fn gist_token() -> Option<String> {
    keyring().ok()?.get_password().ok().filter(|t| !t.is_empty())
}

fn gh(req: ureq::Request, token: &str) -> ureq::Request {
    req.set("Authorization", &format!("Bearer {token}"))
        .set("Accept", "application/vnd.github+json")
        .set("X-GitHub-Api-Version", "2022-11-28")
}

fn gh_err(e: ureq::Error) -> String {
    match e {
        ureq::Error::Status(401, _) => "GitHub rejected the token (401). Check it has the “gist” scope.".into(),
        ureq::Error::Status(404, _) => "Gist not found (404).".into(),
        ureq::Error::Status(c, r) => format!("GitHub error {c}: {}", r.into_string().unwrap_or_default()),
        other => other.to_string(),
    }
}

impl SyncEngine {
    pub fn new(app: AppHandle, db: Arc<Db>) -> Arc<Self> {
        let me = Arc::new(SyncEngine {
            app,
            db,
            running: Mutex::new(()),
            requested: AtomicBool::new(true), // sync once shortly after start
            last: AtomicI64::new(0),
            last_error: Mutex::new(None),
        });
        let weak = Arc::downgrade(&me);
        std::thread::Builder::new()
            .name("folio-sync".into())
            .spawn(move || {
                std::thread::sleep(Duration::from_secs(8));
                loop {
                    let Some(me) = weak.upgrade() else { return };
                    if me.backend() != "off"
                        && me.requested.load(Ordering::SeqCst)
                        && now_ms() - me.last.load(Ordering::SeqCst) >= MIN_INTERVAL_MS
                    {
                        me.requested.store(false, Ordering::SeqCst);
                        let _ = me.sync_now();
                    }
                    drop(me);
                    std::thread::sleep(Duration::from_secs(5));
                }
            })
            .ok();
        me
    }

    pub fn backend(&self) -> String {
        self.db.get_str("sync_backend").unwrap_or_else(|| "off".into())
    }

    fn folder(&self) -> Option<PathBuf> {
        self.db.get_str("sync_folder").map(PathBuf::from)
    }

    fn gist_id(&self) -> Option<String> {
        self.db.get_str("sync_gist_id")
    }

    pub fn device(&self) -> String {
        if let Some(d) = self.db.get_str("device_id") {
            return d;
        }
        let os = if cfg!(windows) { "Windows" } else if cfg!(target_os = "macos") { "Mac" } else { "Linux" };
        let id = format!("{os}-{}", &uuid::Uuid::new_v4().simple().to_string()[..6]);
        let _ = self.db.set_str("device_id", &id);
        id
    }

    /// Ask for a sync soon (debounced to at most one every 15s).
    pub fn request(&self, immediate: bool) {
        self.requested.store(true, Ordering::SeqCst);
        if immediate {
            self.last.store(0, Ordering::SeqCst);
        }
    }

    pub fn status(&self) -> SyncStatus {
        let last = self.last.load(Ordering::SeqCst);
        SyncStatus {
            backend: self.backend(),
            folder: self.folder().map(|p| p.to_string_lossy().to_string()),
            gist_connected: gist_token().is_some(),
            gist_id: self.gist_id(),
            last_sync: (last > 0).then_some(last),
            last_error: self.last_error.lock().clone(),
            running: self.running.try_lock().is_none(),
            device: self.device(),
        }
    }

    pub fn set_token(&self, token: Option<String>) -> Result<(), String> {
        let entry = keyring()?;
        match token.filter(|t| !t.trim().is_empty()) {
            Some(t) => {
                let t = t.trim().to_string();
                // validate before saving
                gh(http().get("https://api.github.com/gists?per_page=1"), &t).call().map_err(gh_err)?;
                entry.set_password(&t).map_err(keyring_err)?;
            }
            None => {
                let _ = entry.delete_credential();
                let _ = self.db.set_str("sync_gist_id", "");
            }
        }
        Ok(())
    }

    // ------------------------------------------------------------ backends

    fn read_remote(&self) -> Result<Option<SyncDoc>, String> {
        match self.backend().as_str() {
            "folder" => {
                let dir = self.folder().ok_or("Choose a sync folder first.")?;
                let p = dir.join(FILE_NAME);
                if !p.exists() {
                    return Ok(None);
                }
                let bytes = crate::util::read_file(&p).map_err(|e| e.to_string())?;
                serde_json::from_slice(&bytes).map(Some).map_err(|e| format!("{FILE_NAME} is not valid: {e}"))
            }
            "gist" => {
                let token = gist_token().ok_or("Add a GitHub token first.")?;
                let id = match self.gist_id() {
                    Some(id) => id,
                    None => match self.find_gist(&token)? {
                        Some(id) => id,
                        None => return Ok(None),
                    },
                };
                let v: serde_json::Value = gh(http().get(&format!("https://api.github.com/gists/{id}")), &token)
                    .call()
                    .map_err(gh_err)?
                    .into_json()
                    .map_err(|e| e.to_string())?;
                let f = &v["files"][FILE_NAME];
                let content = if f["truncated"].as_bool().unwrap_or(false) {
                    let raw = f["raw_url"].as_str().ok_or("missing raw_url")?;
                    gh(http().get(raw), &token).call().map_err(gh_err)?.into_string().map_err(|e| e.to_string())?
                } else {
                    f["content"].as_str().unwrap_or("").to_string()
                };
                if content.trim().is_empty() {
                    return Ok(None);
                }
                serde_json::from_str(&content).map(Some).map_err(|e| e.to_string())
            }
            _ => Err("Sync is off.".into()),
        }
    }

    fn find_gist(&self, token: &str) -> Result<Option<String>, String> {
        for page in 1..=5 {
            let list: Vec<serde_json::Value> = gh(http().get(&format!("https://api.github.com/gists?per_page=100&page={page}")), token)
                .call()
                .map_err(gh_err)?
                .into_json()
                .map_err(|e| e.to_string())?;
            if let Some(g) = list.iter().find(|g| g["files"].get(FILE_NAME).is_some()) {
                let id = g["id"].as_str().unwrap_or("").to_string();
                let _ = self.db.set_str("sync_gist_id", &id);
                return Ok(Some(id));
            }
            if list.len() < 100 {
                break;
            }
        }
        Ok(None)
    }

    fn write_remote(&self, doc: &SyncDoc) -> Result<(), String> {
        let body = serde_json::to_string_pretty(doc).map_err(|e| e.to_string())?;
        match self.backend().as_str() {
            "folder" => {
                let dir = self.folder().ok_or("Choose a sync folder first.")?;
                let tmp = dir.join(format!(".{FILE_NAME}.{}.tmp", self.device()));
                std::fs::write(&tmp, body).map_err(|e| e.to_string())?;
                std::fs::rename(&tmp, dir.join(FILE_NAME)).map_err(|e| e.to_string())
            }
            "gist" => {
                let token = gist_token().ok_or("Add a GitHub token first.")?;
                let files = serde_json::json!({ FILE_NAME: { "content": body } });
                match self.gist_id() {
                    Some(id) => {
                        gh(http().request("PATCH", &format!("https://api.github.com/gists/{id}")), &token)
                            .send_json(serde_json::json!({ "files": files }))
                            .map_err(gh_err)?;
                    }
                    None => {
                        let v: serde_json::Value = gh(http().post("https://api.github.com/gists"), &token)
                            .send_json(serde_json::json!({ "description": "Folio reading sync", "public": false, "files": files }))
                            .map_err(gh_err)?
                            .into_json()
                            .map_err(|e| e.to_string())?;
                        let id = v["id"].as_str().unwrap_or("").to_string();
                        let _ = self.db.set_str("sync_gist_id", &id);
                    }
                }
                Ok(())
            }
            _ => Err("Sync is off.".into()),
        }
    }

    // ------------------------------------------------------------ local state

    fn export_local(&self) -> Result<SyncDoc, String> {
        let device = self.device();
        let conn = self.db.conn.lock();
        let mut doc = SyncDoc { updated_at: now_ms(), ..Default::default() };
        let mut stmt = conn
            .prepare(
                "SELECT b.id, b.sync_id, b.title, b.authors, b.isbn, b.cover_url, b.page_count, b.duration, b.status,
                        b.rating, b.progress, b.last_opened, b.start_date, b.finish_date, b.sync_updated,
                        (SELECT f.format FROM files f WHERE f.book_id=b.id ORDER BY COALESCE(f.updated,0) DESC LIMIT 1),
                        (SELECT f.location FROM files f WHERE f.book_id=b.id ORDER BY COALESCE(f.updated,0) DESC LIMIT 1)
                 FROM books b
                 WHERE b.sync_id IS NOT NULL AND (b.sync_updated > 0 OR EXISTS (SELECT 1 FROM highlights h WHERE h.book_id=b.id))",
            )
            .map_err(|e| e.to_string())?;
        let rows: Vec<(i64, SyncBook)> = stmt
            .query_map([], |r| {
                let authors: String = r.get(3)?;
                Ok((
                    r.get(0)?,
                    SyncBook {
                        sync_id: r.get(1)?,
                        title: r.get(2)?,
                        authors: authors.split(';').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect(),
                        isbn: r.get(4)?,
                        cover_url: r.get(5)?,
                        page_count: r.get(6)?,
                        duration: r.get(7)?,
                        status: r.get(8)?,
                        rating: r.get(9)?,
                        progress: r.get(10)?,
                        last_opened: r.get(11)?,
                        start_date: r.get(12)?,
                        finish_date: r.get(13)?,
                        updated_at: r.get(14)?,
                        format: r.get(15)?,
                        location: r.get(16)?,
                        device: device.clone(),
                        highlights: vec![],
                    },
                ))
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();
        let mut hs = conn
            .prepare(
                "SELECT h.uid, h.location, h.text, h.note, h.color, h.position, h.chapter, f.format, h.created, h.updated, h.deleted
                 FROM highlights h LEFT JOIN files f ON f.id = h.file_id WHERE h.book_id=?1",
            )
            .map_err(|e| e.to_string())?;
        for (id, mut book) in rows {
            book.highlights = hs
                .query_map([id], |r| {
                    Ok(SyncHighlight {
                        uid: r.get(0)?,
                        location: r.get(1)?,
                        text: r.get(2)?,
                        note: r.get(3)?,
                        color: r.get(4)?,
                        position: r.get(5)?,
                        chapter: r.get(6)?,
                        format: r.get(7)?,
                        created: r.get(8)?,
                        updated: r.get(9)?,
                        deleted: r.get::<_, i64>(10)? != 0,
                    })
                })
                .map_err(|e| e.to_string())?
                .filter_map(|r| r.ok())
                .collect();
            doc.books.insert(book.sync_id.clone(), book);
        }
        // keep other devices' books we only know about remotely
        let mut rs = conn.prepare("SELECT data FROM remote_books").map_err(|e| e.to_string())?;
        for data in rs.query_map([], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?.flatten() {
            if let Ok(b) = serde_json::from_str::<SyncBook>(&data) {
                doc.books.entry(b.sync_id.clone()).or_insert(b);
            }
        }
        Ok(doc)
    }

    /// Apply the merged document to the local DB. Returns (books updated, remote-only books).
    fn apply(&self, doc: &SyncDoc) -> Result<(usize, usize), String> {
        let conn = self.db.conn.lock();
        let mut pulled = 0;
        let mut remote_only = 0;
        for b in doc.books.values() {
            let local: Option<(i64, i64)> = conn
                .query_row("SELECT id, sync_updated FROM books WHERE sync_id=?1 LIMIT 1", [&b.sync_id], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()
                .map_err(|e| e.to_string())?;
            let Some((book_id, local_updated)) = local else {
                let reading = b.progress > 0.0 && b.progress < 0.995 || b.status == "reading" || b.status == "rereading";
                if reading {
                    conn.execute(
                        "INSERT INTO remote_books(sync_id, data, updated) VALUES (?1, ?2, ?3)
                         ON CONFLICT(sync_id) DO UPDATE SET data=excluded.data, updated=excluded.updated",
                        params![b.sync_id, serde_json::to_string(b).unwrap_or_default(), b.updated_at],
                    )
                    .map_err(|e| e.to_string())?;
                    remote_only += 1;
                } else {
                    conn.execute("DELETE FROM remote_books WHERE sync_id=?1", [&b.sync_id]).map_err(|e| e.to_string())?;
                }
                continue;
            };
            conn.execute("DELETE FROM remote_books WHERE sync_id=?1", [&b.sync_id]).map_err(|e| e.to_string())?;
            let file_for = |format: Option<&str>| -> Option<i64> {
                conn.query_row(
                    "SELECT id FROM files WHERE book_id=?1 ORDER BY (format = ?2) DESC, COALESCE(updated,0) DESC LIMIT 1",
                    params![book_id, format.unwrap_or("")],
                    |r| r.get(0),
                )
                .ok()
            };
            if b.updated_at > local_updated {
                conn.execute(
                    "UPDATE books SET progress=?1, status=?2, rating=?3, last_opened=COALESCE(?4, last_opened),
                       start_date=COALESCE(start_date, ?5), finish_date=?6, sync_updated=?7 WHERE id=?8",
                    params![b.progress, b.status, b.rating, b.last_opened, b.start_date, b.finish_date, b.updated_at, book_id],
                )
                .map_err(|e| e.to_string())?;
                if let Some(fmt) = b.format.as_deref() {
                    conn.execute(
                        "UPDATE files SET progress=?1, location=?2, updated=?3 WHERE book_id=?4 AND format=?5",
                        params![b.progress, b.location, b.updated_at, book_id, fmt],
                    )
                    .map_err(|e| e.to_string())?;
                }
                pulled += 1;
            }
            for h in &b.highlights {
                let existing: Option<i64> = conn
                    .query_row("SELECT updated FROM highlights WHERE uid=?1", [&h.uid], |r| r.get(0))
                    .optional()
                    .map_err(|e| e.to_string())?;
                match existing {
                    Some(u) if h.updated > u => {
                        conn.execute(
                            "UPDATE highlights SET note=?1, color=?2, deleted=?3, updated=?4 WHERE uid=?5",
                            params![h.note, h.color, h.deleted as i64, h.updated, h.uid],
                        )
                        .map_err(|e| e.to_string())?;
                    }
                    None if !h.deleted => {
                        conn.execute(
                            "INSERT INTO highlights(book_id, file_id, location, text, note, color, created, uid, updated, deleted, position, chapter)
                             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,0,?10,?11)",
                            params![book_id, file_for(h.format.as_deref()), h.location, h.text, h.note, h.color, h.created, h.uid, h.updated, h.position, h.chapter],
                        )
                        .map_err(|e| e.to_string())?;
                    }
                    _ => {}
                }
            }
        }
        Ok((pulled, remote_only))
    }

    pub fn sync_now(&self) -> Result<SyncReport, String> {
        if self.backend() == "off" {
            return Err("Sync is off. Choose a sync method in Settings → Sync.".into());
        }
        let Some(_guard) = self.running.try_lock() else {
            return Err("A sync is already running.".into());
        };
        let _ = self.app.emit("sync-status", "running");
        let result: Result<SyncReport, String> = (|| {
            let local = self.export_local()?;
            let remote = self.read_remote()?.unwrap_or_default();
            let merged = merge(remote, local);
            let (pulled, remote_only) = self.apply(&merged)?;
            self.write_remote(&merged)?;
            Ok(SyncReport { pulled, pushed: merged.books.len(), remote_only })
        })();
        self.last.store(now_ms(), Ordering::SeqCst);
        match &result {
            Ok(r) => {
                *self.last_error.lock() = None;
                if r.pulled > 0 || r.remote_only > 0 {
                    let _ = self.app.emit("library-changed", ());
                }
                let _ = self.app.emit("sync-status", "done");
            }
            Err(e) => {
                *self.last_error.lock() = Some(e.clone());
                let _ = self.app.emit("sync-status", "error");
            }
        }
        result
    }

    /// Final push on exit (best effort, skipped when sync is off).
    pub fn sync_now_if_enabled(&self) -> Result<(), String> {
        // only when there are unsynced changes
        if self.backend() == "off" || !self.requested.load(Ordering::SeqCst) {
            return Ok(());
        }
        self.sync_now().map(|_| ())
    }

    pub fn remote_books(&self) -> Vec<SyncBook> {
        let conn = self.db.conn.lock();
        let Ok(mut stmt) = conn.prepare("SELECT data FROM remote_books ORDER BY updated DESC") else { return vec![] };
        let rows = stmt.query_map([], |r| r.get::<_, String>(0));
        rows.map(|r| r.flatten().filter_map(|d| serde_json::from_str(&d).ok()).collect()).unwrap_or_default()
    }

    pub fn remote_book(&self, sync_id: &str) -> Option<SyncBook> {
        self.remote_books().into_iter().find(|b| b.sync_id == sync_id)
    }
}
