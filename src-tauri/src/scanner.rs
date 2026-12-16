//! Multi-folder library scanner with incremental indexing, multi-format grouping
//! and a defensive file-system watcher.
//!
//! Windows safety rules (see README → "Windows notes"):
//! * Native (`ReadDirectoryChangesW`) watches are only registered on explicitly
//!   configured library folders that live on the system drive and are not
//!   `Documents`, the user profile, or a drive root. Everything else — external,
//!   removable and network drives — is polled.
//! * Any watcher error drops the watcher handle immediately and falls back to polling.
//! * Junctions / symlinks are never followed (Windows `Documents` contains legacy
//!   junctions such as `My Music` that loop or deny access).
//! * Disk work runs on a dedicated 2-thread pool, never on the UI thread.
//!
//! Linux: mounted media (`/media`, `/run/media`, `/mnt`) and network / FUSE file
//! systems are polled too; inotify only sees local changes and its per-user watch
//! limit is easy to exhaust with a recursive watch on a large drive.
use crate::covers::CoverCache;
use crate::db::Db;
use crate::enrich::Enricher;
use crate::meta::{self, Extracted};
use crate::util::*;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use parking_lot::Mutex;
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

/// Number of concurrent disk workers (metadata extraction, cover decoding).
pub const DISK_WORKERS: usize = 2;
/// How often polled (external / unwatchable) folders are rescanned.
const POLL_INTERVAL_MS: i64 = 5 * 60 * 1000;
/// Safety-net rescan for natively watched folders.
const FULL_RESCAN_MS: i64 = 30 * 60 * 1000;

#[derive(Debug, Clone)]
pub struct Unit {
    pub path: PathBuf,
    pub format: String,
    pub size: i64,
    pub mtime: i64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub running: bool,
    pub done: usize,
    pub total: usize,
    pub phase: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchStatus {
    pub path: String,
    pub mode: String, // "watch" | "poll" | "missing"
    pub reason: Option<String>,
}

enum WatchMsg {
    Changed,
    Failed(String),
}

pub struct Scanner {
    app: AppHandle,
    db: Arc<Db>,
    covers: CoverCache,
    pool: rayon::ThreadPool,
    running: AtomicBool,
    pending: AtomicBool,
    stopped: AtomicBool,
    last_scan: AtomicI64,
    watcher: Mutex<Option<RecommendedWatcher>>,
    status: Mutex<Vec<WatchStatus>>,
    enricher: OnceLock<Arc<Enricher>>,
    sync: OnceLock<Arc<crate::sync::SyncEngine>>,
}

fn mtime_ms(p: &Path) -> i64 {
    std::fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn skip_entry(e: &walkdir::DirEntry) -> bool {
    if e.depth() == 0 {
        return false;
    }
    let name = e.file_name().to_string_lossy();
    if name.starts_with('.') || name.starts_with('~') {
        return true;
    }
    matches!(
        name.as_ref(),
        "__MACOSX" | "$RECYCLE.BIN" | "System Volume Information" | "node_modules" | "My Music" | "My Pictures" | "My Videos"
    ) || e.path_is_symlink()
}

/// Is it safe to put a native recursive watcher on this folder? Returns the reason if not.
pub fn watch_refusal(root: &Path) -> Option<&'static str> {
    let canon = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let same = |p: Option<PathBuf>| p.map(|p| std::fs::canonicalize(&p).unwrap_or(p) == canon).unwrap_or(false);
    if canon.parent().is_none() || canon.components().count() <= 2 && cfg!(windows) {
        return Some("drive root");
    }
    if same(dirs::home_dir()) || same(dirs::home_dir().and_then(|h| h.parent().map(|p| p.to_path_buf()))) {
        return Some("user profile folder");
    }
    if same(dirs::document_dir()) || same(dirs::desktop_dir()) || same(dirs::download_dir()) {
        return Some("system folder (Documents/Desktop/Downloads)");
    }
    #[cfg(windows)]
    {
        let s = canon.to_string_lossy().replace("\\\\?\\", "");
        if s.starts_with("\\\\") || s.starts_with("UNC\\") {
            return Some("network drive");
        }
        let system = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into()).to_uppercase();
        if let Some(drive) = s.get(0..2) {
            if drive.to_uppercase() != system {
                return Some("external or secondary drive");
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if canon.starts_with("/Volumes") {
            return Some("external drive");
        }
    }
    #[cfg(target_os = "linux")]
    {
        // removable / mounted media: inotify can't see changes made by other machines,
        // and a recursive watch on a big drive can exhaust the per-user inotify limit
        if ["/media", "/run/media", "/mnt"].iter().any(|m| canon.starts_with(m)) {
            return Some("external or mounted drive");
        }
        if is_network_fs(&canon) {
            return Some("network drive");
        }
    }
    None
}

/// Is `path` on a network / FUSE file system (NFS, SMB, sshfs, rclone…)? inotify
/// only reports local changes there, so such folders are polled instead.
#[cfg(target_os = "linux")]
fn is_network_fs(path: &Path) -> bool {
    let Ok(mounts) = std::fs::read_to_string("/proc/self/mounts") else { return false };
    // the longest mount point that contains `path` decides
    let mut best: Option<(usize, &str)> = None;
    for line in mounts.lines() {
        let mut it = line.split_whitespace();
        let (Some(_), Some(dir), Some(fs)) = (it.next(), it.next(), it.next()) else { continue };
        let dir = dir.replace("\\040", " ");
        if path.starts_with(&dir) && best.map_or(true, |(len, _)| dir.len() > len) {
            best = Some((dir.len(), fs));
        }
    }
    best.is_some_and(|(_, fs)| {
        matches!(fs, "nfs" | "nfs4" | "cifs" | "smb3" | "smbfs" | "9p" | "afs" | "ceph" | "glusterfs" | "davfs")
            || fs.starts_with("fuse.") && fs != "fuse.portal"
    })
}

/// Walk a root folder and turn files/folders into library "units".
pub fn discover(root: &Path) -> Vec<Unit> {
    #[derive(Default)]
    struct DirInfo {
        audio: Vec<(PathBuf, i64, i64)>,
        images: usize,
        image_bytes: i64,
        image_mtime: i64,
        has_units: bool,
    }
    let mut units = vec![];
    let mut dirs: HashMap<PathBuf, DirInfo> = HashMap::new();
    for entry in walkdir::WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| !skip_entry(e))
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let p = entry.path().to_path_buf();
        let ext = ext_of(&p);
        let meta = entry.metadata().ok();
        let size = meta.as_ref().map(|m| m.len() as i64).unwrap_or(0);
        let mtime = meta
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let parent = p.parent().map(|x| x.to_path_buf()).unwrap_or_default();
        if BOOK_EXTS.contains(&ext.as_str()) || COMIC_EXTS.contains(&ext.as_str()) || AUDIO_SINGLE_EXTS.contains(&ext.as_str()) {
            units.push(Unit { path: p, format: ext, size, mtime });
            dirs.entry(parent).or_default().has_units = true;
        } else if AUDIO_TRACK_EXTS.contains(&ext.as_str()) {
            dirs.entry(parent).or_default().audio.push((p, size, mtime));
        } else if IMAGE_EXTS.contains(&ext.as_str()) {
            let d = dirs.entry(parent).or_default();
            d.images += 1;
            d.image_bytes += size;
            d.image_mtime = d.image_mtime.max(mtime);
        }
    }
    for (dir, info) in dirs {
        if info.audio.len() >= 2 {
            units.push(Unit {
                path: dir.clone(),
                format: "audiodir".into(),
                size: info.audio.iter().map(|a| a.1).sum(),
                mtime: info.audio.iter().map(|a| a.2).max().unwrap_or(0),
            });
        } else if let Some((p, size, mtime)) = info.audio.into_iter().next() {
            let ext = ext_of(&p);
            units.push(Unit { path: p, format: ext, size, mtime });
        } else if info.images >= 2 && !info.has_units && dir != root {
            units.push(Unit { path: dir, format: "imgdir".into(), size: info.image_bytes, mtime: info.image_mtime });
        }
    }
    units
}

/// A single file the user linked explicitly (e.g. via "Locate File" for a synced book).
fn unit_for_file(p: &Path) -> Option<Unit> {
    let ext = ext_of(p);
    let known = BOOK_EXTS.contains(&ext.as_str()) || COMIC_EXTS.contains(&ext.as_str())
        || AUDIO_SINGLE_EXTS.contains(&ext.as_str()) || AUDIO_TRACK_EXTS.contains(&ext.as_str());
    let meta = std::fs::metadata(p).ok()?;
    if !known || !meta.is_file() {
        return None;
    }
    Some(Unit { path: p.to_path_buf(), format: ext, size: meta.len() as i64, mtime: mtime_ms(p) })
}

/// Stable, path-independent identity: ISBN → SHA-256(first 64 KB + size) → title+author.
pub fn compute_sync_id(isbn: Option<&str>, unit: &Unit, title: &str, authors: &str) -> String {
    if let Some(i) = isbn.filter(|i| i.len() == 13 || i.len() == 10) {
        return format!("isbn-{i}");
    }
    let sample: Option<PathBuf> = if unit.path.is_dir() {
        let mut files: Vec<PathBuf> = std::fs::read_dir(&unit.path)
            .ok()
            .map(|rd| rd.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.is_file()).collect())
            .unwrap_or_default();
        files.sort_by(|a, b| natural_cmp(&a.to_string_lossy(), &b.to_string_lossy()));
        files.into_iter().find(|f| {
            let e = ext_of(f);
            AUDIO_TRACK_EXTS.contains(&e.as_str()) || IMAGE_EXTS.contains(&e.as_str())
        })
    } else {
        Some(unit.path.clone())
    };
    if let Some(head) = sample.and_then(|p| read_head(&p, 64 * 1024).ok()) {
        let mut h = Sha256::new();
        h.update(&head);
        h.update(unit.size.to_le_bytes());
        let hex: String = h.finalize().iter().take(12).map(|b| format!("{b:02x}")).collect();
        return format!("sha-{hex}");
    }
    let k = work_key(title, authors).replace('|', "-");
    format!("title-{k}")
}

impl Scanner {
    pub fn new(app: AppHandle, db: Arc<Db>, covers: CoverCache) -> Arc<Self> {
        let pool = rayon::ThreadPoolBuilder::new()
            .num_threads(DISK_WORKERS)
            .thread_name(|i| format!("folio-disk-{i}"))
            .build()
            .expect("disk worker pool");
        let me = Arc::new(Scanner {
            app,
            db,
            covers,
            pool,
            running: AtomicBool::new(false),
            pending: AtomicBool::new(false),
            stopped: AtomicBool::new(false),
            last_scan: AtomicI64::new(0),
            watcher: Mutex::new(None),
            status: Mutex::new(vec![]),
            enricher: OnceLock::new(),
            sync: OnceLock::new(),
        });
        me.start_poller();
        me
    }

    pub fn set_enricher(&self, e: Arc<Enricher>) {
        let _ = self.enricher.set(e);
    }

    pub fn set_sync(&self, s: Arc<crate::sync::SyncEngine>) {
        let _ = self.sync.set(s);
    }

    fn sync_links(&self) -> HashMap<String, String> {
        self.db
            .get_setting("sync_links")
            .and_then(|v| serde_json::from_str(&v).ok())
            .unwrap_or_default()
    }

    /// Attach a local file to a book synced from another device.
    pub fn link_file(&self, path: &str, sync_id: &str) {
        let mut links = self.sync_links();
        links.insert(path.to_string(), sync_id.to_string());
        let _ = self.db.set_setting("sync_links", &serde_json::to_string(&links).unwrap_or_default());
        // the file may live outside every library folder
        let inside = self.db.library_folders().iter().any(|f| Path::new(path).starts_with(f));
        if !inside {
            self.add_extra_file(path);
        }
        // already indexed? re-point it right away
        let conn = self.db.conn.lock();
        let _ = conn.execute(
            "UPDATE books SET sync_id=?1 WHERE id=(SELECT book_id FROM files WHERE path=?2)",
            params![sync_id, path],
        );
        let _ = conn.execute("UPDATE files SET mtime=0 WHERE path=?1", [path]);
    }

    pub fn watch_status(&self) -> Vec<WatchStatus> {
        self.status.lock().clone()
    }

    fn progress(&self, running: bool, done: usize, total: usize, phase: &str) {
        let _ = self.app.emit("scan-progress", ScanProgress { running, done, total, phase: phase.to_string() });
    }

    /// Run a scan on a background thread; coalesces concurrent requests.
    pub fn scan_async(self: &Arc<Self>) {
        if self.stopped.load(Ordering::SeqCst) {
            return;
        }
        if self.running.swap(true, Ordering::SeqCst) {
            self.pending.store(true, Ordering::SeqCst);
            return;
        }
        let me = self.clone();
        std::thread::Builder::new()
            .name("folio-scan".into())
            .spawn(move || {
                loop {
                    me.pending.store(false, Ordering::SeqCst);
                    if let Err(e) = me.scan() {
                        log::error!("scan failed: {e}");
                    }
                    me.last_scan.store(now_ms(), Ordering::SeqCst);
                    if !me.pending.load(Ordering::SeqCst) || me.stopped.load(Ordering::SeqCst) {
                        break;
                    }
                }
                me.running.store(false, Ordering::SeqCst);
                me.progress(false, 0, 0, "idle");
            })
            .ok();
    }

    fn extra_files(&self) -> Vec<PathBuf> {
        self.db
            .get_setting("extra_files")
            .and_then(|v| serde_json::from_str::<Vec<String>>(&v).ok())
            .unwrap_or_default()
            .into_iter()
            .map(PathBuf::from)
            .collect()
    }

    pub fn add_extra_file(&self, path: &str) {
        let mut files: Vec<String> = self
            .db
            .get_setting("extra_files")
            .and_then(|v| serde_json::from_str(&v).ok())
            .unwrap_or_default();
        if !files.iter().any(|f| f == path) {
            files.push(path.to_string());
            let _ = self.db.set_setting("extra_files", &serde_json::to_string(&files).unwrap_or_default());
        }
    }

    fn scan(&self) -> Result<(), String> {
        let roots: Vec<PathBuf> = self.db.library_folders().into_iter().map(PathBuf::from).collect();
        self.progress(true, 0, 0, "discovering");
        // Roots are walked one after another (not in parallel) so a slow external
        // drive is never hit by several directory walkers at once.
        let mut units: Vec<Unit> = vec![];
        for r in roots.iter().filter(|r| r.exists()) {
            units.extend(discover(r));
        }
        units.extend(self.extra_files().iter().filter_map(|p| unit_for_file(p)));

        let existing: HashMap<String, (i64, i64, i64)> = {
            let conn = self.db.conn.lock();
            let mut stmt = conn.prepare("SELECT path, size, mtime, id FROM files").map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| Ok((r.get::<_, String>(0)?, (r.get(1)?, r.get(2)?, r.get(3)?))))
                .map_err(|e| e.to_string())?;
            rows.filter_map(|r| r.ok()).collect()
        };

        let seen: HashSet<String> = units.iter().map(|u| u.path.to_string_lossy().to_string()).collect();
        let changed: Vec<Unit> = units
            .into_iter()
            .filter(|u| match existing.get(u.path.to_string_lossy().as_ref()) {
                Some((size, mtime, _)) => *size != u.size || *mtime != u.mtime,
                None => true,
            })
            .collect();

        // Files under a root that is currently unreachable (unplugged drive) are kept.
        let offline_roots: Vec<&PathBuf> = roots.iter().filter(|r| !r.exists()).collect();
        let removed: Vec<i64> = existing
            .iter()
            .filter(|(p, _)| !seen.contains(*p) && !offline_roots.iter().any(|r| Path::new(p).starts_with(r)))
            .map(|(_, v)| v.2)
            .collect();
        if !removed.is_empty() {
            self.remove_files(&removed)?;
            let _ = self.app.emit("library-changed", ());
        }

        let total = changed.len();
        let mut done = 0;
        let mut new_books = vec![];
        for chunk in changed.chunks(16) {
            if self.stopped.load(Ordering::SeqCst) {
                break;
            }
            use rayon::prelude::*;
            let extracted: Vec<(Unit, Extracted)> = self.pool.install(|| {
                chunk.par_iter().map(|u| (u.clone(), meta::extract(&u.path, &u.format))).collect()
            });
            let mut cover_jobs: Vec<(i64, Vec<u8>)> = vec![];
            for (unit, ex) in extracted {
                match self.upsert(&unit, ex) {
                    Ok((job, new_id)) => {
                        if let Some(j) = job {
                            cover_jobs.push(j);
                        }
                        if let Some(id) = new_id {
                            new_books.push(id);
                        }
                    }
                    Err(e) => log::warn!("index {:?}: {e}", unit.path),
                }
            }
            let results: Vec<(i64, Result<(String, crate::palette::Palette), String>)> = self.pool.install(|| {
                cover_jobs.into_par_iter().map(|(id, bytes)| (id, self.covers.store(id, &bytes))).collect()
            });
            {
                let conn = self.db.conn.lock();
                for (id, res) in results {
                    if let Ok((hash, pal)) = res {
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
                            "UPDATE books SET cover_hash=?1, palette=?2, cover_source='embedded' WHERE id=?3",
                            params![hash, serde_json::to_string(&pal).unwrap_or_default(), id],
                        );
                    }
                }
            }
            done += chunk.len();
            self.progress(true, done, total, "indexing");
            crate::commands::renormalize(&self.db);
            let _ = self.app.emit("library-changed", ());
        }
        if !new_books.is_empty() {
            if let Some(s) = self.sync.get() {
                s.request(true);
            }
        }
        if let Some(en) = self.enricher.get() {
            // local re-parse always (incl. PDF copyright-page ISBN); online only if enabled
            if !new_books.is_empty() {
                en.enqueue(new_books, crate::enrich::Mode::Auto);
            }
        }
        Ok(())
    }

    fn remove_files(&self, ids: &[i64]) -> Result<(), String> {
        let conn = self.db.conn.lock();
        for id in ids {
            let _ = conn.execute("DELETE FROM files WHERE id=?1", [id]);
        }
        let orphans: Vec<(i64, Option<String>)> = {
            let mut stmt = conn
                .prepare("SELECT id, cover_hash FROM books WHERE id NOT IN (SELECT DISTINCT book_id FROM files)")
                .map_err(|e| e.to_string())?;
            let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(|e| e.to_string())?;
            rows.filter_map(|r| r.ok()).collect()
        };
        for (id, hash) in orphans {
            if let Some(h) = hash {
                self.covers.remove(id, &h);
            }
            let _ = conn.execute("DELETE FROM books WHERE id=?1", [id]);
        }
        Ok(())
    }

    /// Insert or update a unit. Returns (cover job, id of a newly created book).
    fn upsert(&self, unit: &Unit, ex: Extracted) -> Result<(Option<(i64, Vec<u8>)>, Option<i64>), String> {
        let path = unit.path.to_string_lossy().to_string();
        let title = ex.title.clone().unwrap_or_else(|| title_from_path(&unit.path));
        let authors = ex.authors.join("; ");
        let key = work_key(&title, &authors);
        let chapters = ex.chapters.as_ref().map(|c| serde_json::to_string(c).unwrap_or_default());
        let parts = ex.parts.as_ref().map(|c| serde_json::to_string(c).unwrap_or_default());
        let now = now_ms();
        // hashing happens before taking the DB lock
        let linked = self.sync_links().remove(&path);
        let sync_id = linked.clone().unwrap_or_else(|| compute_sync_id(ex.isbn.as_deref(), unit, &title, &authors));
        let conn = self.db.conn.lock();

        let existing: Option<(i64, i64)> = conn
            .query_row("SELECT id, book_id FROM files WHERE path=?1", [&path], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
            .map_err(|e| e.to_string())?;

        let mut new_book = None;
        let book_id = if let Some((file_id, book_id)) = existing {
            conn.execute(
                "UPDATE files SET size=?1, mtime=?2, file_count=?3, chapters=?4, parts=?5 WHERE id=?6",
                params![unit.size, unit.mtime, ex.file_count, chapters, parts, file_id],
            )
            .map_err(|e| e.to_string())?;
            self.update_book_meta(&conn, book_id, &title, &authors, &key, &ex, true)?;
            book_id
        } else {
            let candidate: Option<i64> = conn
                .query_row(
                    "SELECT b.id FROM books b WHERE (b.work_key=?1 AND ?2 <> '' OR b.sync_id=?4) AND
                       NOT EXISTS (SELECT 1 FROM files f WHERE f.book_id=b.id AND f.format=?3)
                     LIMIT 1",
                    params![key, authors, unit.format, sync_id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            let book_id = match candidate {
                Some(id) => {
                    self.update_book_meta(&conn, id, &title, &authors, &key, &ex, false)?;
                    id
                }
                None => {
                    conn.execute(
                        "INSERT INTO books(work_key, title, authors, series, series_index, publisher, published,
                           language, isbn, description, subjects, page_count, duration, manga_rtl, date_added,
                           sync_id, meta_quality)
                         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
                        params![
                            key, title, authors, ex.series, ex.series_index, ex.publisher, ex.published,
                            ex.language, ex.isbn, ex.description, ex.genres.join("; "), ex.page_count,
                            ex.duration, ex.manga_rtl as i64, now, sync_id, ex.quality
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                    let id = conn.last_insert_rowid();
                    new_book = Some(id);
                    id
                }
            };
            conn.execute(
                "INSERT INTO files(book_id, path, format, size, mtime, file_count, chapters, parts, updated)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,NULL)",
                params![book_id, path, unit.format, unit.size, unit.mtime, ex.file_count, chapters, parts],
            )
            .map_err(|e| e.to_string())?;
            book_id
        };
        // backfill identity for books indexed before sync existed
        let sql = if linked.is_some() {
            "UPDATE books SET sync_id=?1 WHERE id=?2"
        } else {
            "UPDATE books SET sync_id=?1 WHERE id=?2 AND sync_id IS NULL"
        };
        conn.execute(sql, params![sync_id, book_id]).map_err(|e| e.to_string())?;

        let (has_cover, source): (bool, Option<String>) = conn
            .query_row("SELECT cover_hash IS NOT NULL, cover_source FROM books WHERE id=?1", [book_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap_or((false, None));
        // never overwrite a cover the user picked or one fetched online
        let protected = matches!(source.as_deref(), Some("user") | Some("online"));
        let replaceable = !has_cover || source.as_deref() == Some("pdfpage") || (existing.is_some() && !protected);
        let job = match ex.cover {
            Some(bytes) if replaceable => Some((book_id, bytes)),
            _ => None,
        };
        Ok((job, new_book))
    }

    /// Fill or refresh book metadata unless the user (or an online fetch) has set it.
    #[allow(clippy::too_many_arguments)]
    fn update_book_meta(
        &self,
        conn: &rusqlite::Connection,
        id: i64,
        title: &str,
        authors: &str,
        key: &str,
        ex: &Extracted,
        overwrite: bool,
    ) -> Result<(), String> {
        let (locked, quality): (bool, i64) = conn
            .query_row("SELECT meta_locked, meta_quality FROM books WHERE id=?1", [id], |r| Ok((r.get::<_, i64>(0)? != 0, r.get(1)?)))
            .unwrap_or((false, 1));
        if locked || quality >= 2 {
            return Ok(());
        }
        let sql = if overwrite {
            "UPDATE books SET title=?2, authors=?3, work_key=?4,
               series=COALESCE(?5, series), series_index=COALESCE(?6, series_index),
               publisher=COALESCE(?7, publisher), published=COALESCE(?8, published),
               language=COALESCE(?9, language), isbn=COALESCE(?10, isbn),
               description=COALESCE(?11, description),
               subjects=CASE WHEN ?12 <> '' THEN ?12 ELSE subjects END,
               page_count=COALESCE(?13, page_count), duration=COALESCE(?14, duration), meta_quality=?15
             WHERE id=?1"
        } else {
            "UPDATE books SET
               series=COALESCE(series, ?5), series_index=COALESCE(series_index, ?6),
               publisher=COALESCE(publisher, ?7), published=COALESCE(published, ?8),
               language=COALESCE(language, ?9), isbn=COALESCE(isbn, ?10),
               description=COALESCE(description, ?11),
               subjects=CASE WHEN subjects = '' THEN ?12 ELSE subjects END,
               page_count=COALESCE(page_count, ?13), duration=COALESCE(duration, ?14)
             WHERE id=?1 AND (?2 IS NOT NULL OR ?3 IS NOT NULL OR ?4 IS NOT NULL OR ?15 IS NOT NULL)"
        };
        conn.execute(
            sql,
            params![
                id, title, authors, key, ex.series, ex.series_index, ex.publisher, ex.published,
                ex.language, ex.isbn, ex.description, ex.genres.join("; "), ex.page_count, ex.duration, ex.quality
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Drop every watcher handle (app exit, folder changes).
    pub fn unwatch(&self) {
        if let Some(w) = self.watcher.lock().take() {
            drop(w);
        }
    }

    pub fn shutdown(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        self.unwatch();
    }

    /// (Re)build watchers for the configured library folders.
    pub fn watch(self: &Arc<Self>) {
        self.unwatch();
        let roots = self.db.library_folders();
        let mut status = vec![];
        let (tx, rx) = std::sync::mpsc::channel::<WatchMsg>();
        let tx_cb = tx.clone();
        let watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| match res {
            Ok(ev) => {
                if !matches!(ev.kind, notify::EventKind::Access(_)) {
                    let _ = tx_cb.send(WatchMsg::Changed);
                }
            }
            Err(e) => {
                let _ = tx_cb.send(WatchMsg::Failed(e.to_string()));
            }
        });
        let mut watcher = match watcher {
            Ok(w) => Some(w),
            Err(e) => {
                log::warn!("watcher unavailable, polling instead: {e}");
                None
            }
        };
        let mut watching = 0;
        for r in &roots {
            let p = Path::new(r);
            if !p.exists() {
                status.push(WatchStatus { path: r.clone(), mode: "missing".into(), reason: Some("folder not reachable".into()) });
                continue;
            }
            if let Some(reason) = watch_refusal(p) {
                status.push(WatchStatus { path: r.clone(), mode: "poll".into(), reason: Some(reason.into()) });
                continue;
            }
            match watcher.as_mut().map(|w| w.watch(p, RecursiveMode::Recursive)) {
                Some(Ok(())) => {
                    watching += 1;
                    status.push(WatchStatus { path: r.clone(), mode: "watch".into(), reason: None });
                }
                Some(Err(e)) => {
                    // a recursive watch can fail half-way (e.g. the inotify watch limit on
                    // Linux): drop whatever part of it was registered
                    if let Some(w) = watcher.as_mut() {
                        let _ = w.unwatch(p);
                    }
                    status.push(WatchStatus { path: r.clone(), mode: "poll".into(), reason: Some(e.to_string()) })
                }
                None => status.push(WatchStatus { path: r.clone(), mode: "poll".into(), reason: Some("watcher unavailable".into()) }),
            }
        }
        *self.status.lock() = status;
        if watching == 0 {
            // nothing to watch natively: don't keep an idle OS watcher around
            drop(watcher);
            return;
        }
        *self.watcher.lock() = watcher;
        drop(tx);
        let me = self.clone();
        std::thread::Builder::new()
            .name("folio-watch".into())
            .spawn(move || {
                while let Ok(msg) = rx.recv() {
                    match msg {
                        WatchMsg::Changed => {
                            // debounce: wait for 2s of quiet
                            loop {
                                match rx.recv_timeout(Duration::from_millis(2000)) {
                                    Ok(WatchMsg::Changed) => continue,
                                    Ok(WatchMsg::Failed(e)) => {
                                        me.fail_watch(&e);
                                        return;
                                    }
                                    Err(_) => break,
                                }
                            }
                            me.scan_async();
                        }
                        WatchMsg::Failed(e) => {
                            me.fail_watch(&e);
                            return;
                        }
                    }
                }
            })
            .ok();
    }

    /// Watcher errored (drive unplugged, handle invalidated, buffer overflow…):
    /// release the OS handle right away and fall back to polling.
    fn fail_watch(self: &Arc<Self>, err: &str) {
        log::warn!("file watcher failed, switching to polling: {err}");
        self.unwatch();
        for s in self.status.lock().iter_mut() {
            if s.mode == "watch" {
                s.mode = "poll".into();
                s.reason = Some(format!("watcher error: {err}"));
            }
        }
        self.scan_async();
    }

    /// Lightweight periodic rescans for polled folders (and a slow safety net for watched ones).
    fn start_poller(self: &Arc<Self>) {
        let weak = Arc::downgrade(self);
        std::thread::Builder::new()
            .name("folio-poll".into())
            .spawn(move || loop {
                std::thread::sleep(Duration::from_secs(60));
                let Some(me) = weak.upgrade() else { return };
                if me.stopped.load(Ordering::SeqCst) {
                    return;
                }
                let since = now_ms() - me.last_scan.load(Ordering::SeqCst);
                let polled = me.status.lock().iter().any(|s| s.mode != "watch");
                if (polled && since >= POLL_INTERVAL_MS) || since >= FULL_RESCAN_MS {
                    me.scan_async();
                }
            })
            .ok();
    }
}
