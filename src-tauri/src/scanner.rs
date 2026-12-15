//! Multi-folder library scanner with incremental indexing, multi-format grouping
//! and a debounced file-system watcher.
use crate::covers::CoverCache;
use crate::db::Db;
use crate::meta::{self, Extracted};
use crate::util::*;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use parking_lot::Mutex;
use rayon::prelude::*;
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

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

pub struct Scanner {
    app: AppHandle,
    db: Arc<Db>,
    covers: CoverCache,
    running: AtomicBool,
    pending: AtomicBool,
    watcher: Mutex<Option<RecommendedWatcher>>,
}

fn mtime_ms(p: &Path) -> i64 {
    std::fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn is_hidden(e: &walkdir::DirEntry) -> bool {
    e.depth() > 0
        && e.file_name()
            .to_str()
            .map(|s| s.starts_with('.') || s == "__MACOSX" || s == "$RECYCLE.BIN")
            .unwrap_or(false)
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
        .follow_links(true)
        .into_iter()
        .filter_entry(|e| !is_hidden(e))
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let p = entry.path().to_path_buf();
        let ext = ext_of(&p);
        let meta = entry.metadata().ok();
        let size = meta.as_ref().map(|m| m.len() as i64).unwrap_or(0);
        let mtime = mtime_ms(&p);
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

impl Scanner {
    pub fn new(app: AppHandle, db: Arc<Db>, covers: CoverCache) -> Arc<Self> {
        Arc::new(Scanner {
            app,
            db,
            covers,
            running: AtomicBool::new(false),
            pending: AtomicBool::new(false),
            watcher: Mutex::new(None),
        })
    }

    fn progress(&self, running: bool, done: usize, total: usize, phase: &str) {
        let _ = self.app.emit(
            "scan-progress",
            ScanProgress { running, done, total, phase: phase.to_string() },
        );
    }

    /// Run a scan on a background thread; coalesces concurrent requests.
    pub fn scan_async(self: &Arc<Self>) {
        if self.running.swap(true, Ordering::SeqCst) {
            self.pending.store(true, Ordering::SeqCst);
            return;
        }
        let me = self.clone();
        std::thread::spawn(move || {
            loop {
                me.pending.store(false, Ordering::SeqCst);
                if let Err(e) = me.scan() {
                    log::error!("scan failed: {e}");
                }
                if !me.pending.load(Ordering::SeqCst) {
                    break;
                }
            }
            me.running.store(false, Ordering::SeqCst);
            me.progress(false, 0, 0, "idle");
        });
    }

    fn scan(&self) -> Result<(), String> {
        let roots: Vec<PathBuf> = self.db.library_folders().into_iter().map(PathBuf::from).collect();
        self.progress(true, 0, 0, "discovering");
        let units: Vec<Unit> = roots
            .par_iter()
            .filter(|r| r.exists())
            .flat_map(|r| discover(r))
            .collect();

        let existing: HashMap<String, (i64, i64, i64)> = {
            let conn = self.db.conn.lock();
            let mut stmt = conn
                .prepare("SELECT path, size, mtime, id FROM files")
                .map_err(|e| e.to_string())?;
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

        // removed files (deleted from disk or library folder removed)
        let removed: Vec<i64> = existing
            .iter()
            .filter(|(p, _)| !seen.contains(*p))
            .map(|(_, v)| v.2)
            .collect();
        if !removed.is_empty() {
            self.remove_files(&removed)?;
            let _ = self.app.emit("library-changed", ());
        }

        let total = changed.len();
        let mut done = 0;
        for chunk in changed.chunks(24) {
            let extracted: Vec<(Unit, Extracted)> = chunk
                .par_iter()
                .map(|u| (u.clone(), meta::extract(&u.path, &u.format)))
                .collect();
            let mut cover_jobs: Vec<(i64, Vec<u8>)> = vec![];
            for (unit, ex) in extracted {
                match self.upsert(&unit, ex) {
                    Ok(Some(job)) => cover_jobs.push(job),
                    Ok(None) => {}
                    Err(e) => log::warn!("index {:?}: {e}", unit.path),
                }
            }
            let results: Vec<(i64, Result<(String, crate::palette::Palette), String>)> = cover_jobs
                .into_par_iter()
                .map(|(id, bytes)| (id, self.covers.store(id, &bytes)))
                .collect();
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
                        if let Some(old) = old {
                            if old != hash {
                                self.covers.remove(id, &old);
                            }
                        }
                        let _ = conn.execute(
                            "UPDATE books SET cover_hash=?1, palette=?2 WHERE id=?3",
                            params![hash, serde_json::to_string(&pal).unwrap_or_default(), id],
                        );
                    }
                }
            }
            done += chunk.len();
            self.progress(true, done, total, "indexing");
            let _ = self.app.emit("library-changed", ());
        }
        Ok(())
    }

    fn remove_files(&self, ids: &[i64]) -> Result<(), String> {
        let conn = self.db.conn.lock();
        for id in ids {
            let _ = conn.execute("DELETE FROM files WHERE id=?1", [id]);
        }
        // orphaned books (keep nothing without files)
        let orphans: Vec<(i64, Option<String>)> = {
            let mut stmt = conn
                .prepare("SELECT id, cover_hash FROM books WHERE id NOT IN (SELECT DISTINCT book_id FROM files)")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(|e| e.to_string())?;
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

    /// Insert or update a unit; returns a cover job if the book needs a cover.
    fn upsert(&self, unit: &Unit, ex: Extracted) -> Result<Option<(i64, Vec<u8>)>, String> {
        let path = unit.path.to_string_lossy().to_string();
        let title = ex.title.clone().unwrap_or_else(|| title_from_path(&unit.path));
        let authors = ex.authors.join("; ");
        let key = work_key(&title, &authors);
        let chapters = ex.chapters.as_ref().map(|c| serde_json::to_string(c).unwrap_or_default());
        let parts = ex.parts.as_ref().map(|c| serde_json::to_string(c).unwrap_or_default());
        let now = now_ms();
        let conn = self.db.conn.lock();

        let existing: Option<(i64, i64)> = conn
            .query_row("SELECT id, book_id FROM files WHERE path=?1", [&path], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
            .map_err(|e| e.to_string())?;

        let book_id = if let Some((file_id, book_id)) = existing {
            conn.execute(
                "UPDATE files SET size=?1, mtime=?2, file_count=?3, chapters=?4, parts=?5 WHERE id=?6",
                params![unit.size, unit.mtime, ex.file_count, chapters, parts, file_id],
            )
            .map_err(|e| e.to_string())?;
            self.update_book_meta(&conn, book_id, &title, &authors, &key, &ex, true)?;
            book_id
        } else {
            // group with an existing work that does not yet have this format
            let candidate: Option<i64> = conn
                .query_row(
                    "SELECT b.id FROM books b WHERE b.work_key=?1 AND ?2 <> '' AND
                       NOT EXISTS (SELECT 1 FROM files f WHERE f.book_id=b.id AND f.format=?3)
                     LIMIT 1",
                    params![key, authors, unit.format],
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
                           language, isbn, description, genres, page_count, duration, manga_rtl, date_added)
                         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
                        params![
                            key, title, authors, ex.series, ex.series_index, ex.publisher, ex.published,
                            ex.language, ex.isbn, ex.description, ex.genres.join("; "), ex.page_count,
                            ex.duration, ex.manga_rtl as i64, now
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                    conn.last_insert_rowid()
                }
            };
            conn.execute(
                "INSERT INTO files(book_id, path, format, size, mtime, file_count, chapters, parts, updated)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                params![book_id, path, unit.format, unit.size, unit.mtime, ex.file_count, chapters, parts, now],
            )
            .map_err(|e| e.to_string())?;
            book_id
        };

        let has_cover: bool = conn
            .query_row("SELECT cover_hash IS NOT NULL FROM books WHERE id=?1", [book_id], |r| r.get(0))
            .unwrap_or(false);
        Ok(match ex.cover {
            Some(bytes) if !has_cover || existing.is_some() => Some((book_id, bytes)),
            _ => None,
        })
    }

    /// Fill or refresh book metadata unless the user has locked (edited) it.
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
        let locked: bool = conn
            .query_row("SELECT meta_locked FROM books WHERE id=?1", [id], |r| r.get::<_, i64>(0))
            .map(|v| v != 0)
            .unwrap_or(false);
        if locked {
            return Ok(());
        }
        let sql = if overwrite {
            "UPDATE books SET title=?2, authors=?3, work_key=?4,
               series=COALESCE(?5, series), series_index=COALESCE(?6, series_index),
               publisher=COALESCE(?7, publisher), published=COALESCE(?8, published),
               language=COALESCE(?9, language), isbn=COALESCE(?10, isbn),
               description=COALESCE(?11, description),
               genres=CASE WHEN ?12 <> '' THEN ?12 ELSE genres END,
               page_count=COALESCE(?13, page_count), duration=COALESCE(?14, duration)
             WHERE id=?1"
        } else {
            "UPDATE books SET
               series=COALESCE(series, ?5), series_index=COALESCE(series_index, ?6),
               publisher=COALESCE(publisher, ?7), published=COALESCE(published, ?8),
               language=COALESCE(language, ?9), isbn=COALESCE(isbn, ?10),
               description=COALESCE(description, ?11),
               genres=CASE WHEN genres = '' THEN ?12 ELSE genres END,
               page_count=COALESCE(page_count, ?13), duration=COALESCE(duration, ?14)
             WHERE id=?1 AND (?2 IS NOT NULL OR ?3 IS NOT NULL OR ?4 IS NOT NULL)"
        };
        conn.execute(
            sql,
            params![
                id, title, authors, key, ex.series, ex.series_index, ex.publisher, ex.published,
                ex.language, ex.isbn, ex.description, ex.genres.join("; "), ex.page_count, ex.duration
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    /// (Re)start watching every library folder; changes trigger a debounced rescan.
    pub fn watch(self: &Arc<Self>) {
        let roots = self.db.library_folders();
        let (tx, rx) = std::sync::mpsc::channel::<()>();
        let watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            if let Ok(ev) = res {
                if !matches!(ev.kind, notify::EventKind::Access(_)) {
                    let _ = tx.send(());
                }
            }
        });
        let mut watcher = match watcher {
            Ok(w) => w,
            Err(e) => {
                log::warn!("watcher unavailable: {e}");
                return;
            }
        };
        for r in &roots {
            let _ = watcher.watch(Path::new(r), RecursiveMode::Recursive);
        }
        *self.watcher.lock() = Some(watcher);
        let me = self.clone();
        std::thread::spawn(move || {
            while rx.recv().is_ok() {
                // debounce: wait for 2s of quiet
                while rx.recv_timeout(Duration::from_millis(2000)).is_ok() {}
                me.scan_async();
            }
        });
    }
}
