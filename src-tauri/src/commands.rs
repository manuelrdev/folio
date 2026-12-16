//! Tauri commands exposed to the frontend.
use crate::util::{category_of, now_ms};
use crate::AppState;
use base64::Engine;
use rusqlite::{params, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use tauri::{Emitter, State};

type CmdResult<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BookSummary {
    pub id: i64,
    pub title: String,
    pub authors: Vec<String>,
    pub series: Option<String>,
    pub series_index: Option<f64>,
    pub genres: Vec<String>,
    pub formats: Vec<String>,
    pub categories: Vec<String>,
    pub progress: f64,
    pub status: String,
    pub rating: i64,
    pub date_added: i64,
    pub last_opened: Option<i64>,
    pub finish_date: Option<i64>,
    pub start_date: Option<i64>,
    pub cover320: Option<String>,
    pub cover640: Option<String>,
    pub palette: Option<Value>,
    pub page_count: Option<i64>,
    pub duration: Option<f64>,
    pub publisher: Option<String>,
    pub published: Option<String>,
    pub language: Option<String>,
    pub manga_rtl: bool,
    pub primary_file_id: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub id: i64,
    pub path: String,
    pub format: String,
    pub size: i64,
    pub file_count: i64,
    pub progress: f64,
    pub location: Option<String>,
    pub chapters: Option<Value>,
    pub parts: Option<Value>,
    pub updated: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookDetail {
    #[serde(flatten)]
    pub summary: BookSummary,
    pub description: Option<String>,
    pub review: Option<String>,
    pub isbn: Option<String>,
    pub files: Vec<FileInfo>,
    pub collections: Vec<i64>,
    pub sync_id: Option<String>,
    pub meta_fetched: Option<i64>,
    pub cover_source: Option<String>,
    pub meta_locked: bool,
    /// raw subject tags from the file / catalogues the genre was derived from
    pub subjects: Vec<String>,
}

const SUMMARY_SQL: &str = "
SELECT b.id, b.title, b.authors, b.series, b.series_index, b.genres, b.progress, b.status, b.rating,
       b.date_added, b.last_opened, b.finish_date, b.start_date, b.cover_hash, b.palette, b.page_count,
       b.duration, b.publisher, b.published, b.language, b.manga_rtl,
       (SELECT GROUP_CONCAT(format) FROM files f WHERE f.book_id=b.id) AS formats,
       (SELECT f.id FROM files f WHERE f.book_id=b.id ORDER BY f.updated DESC LIMIT 1) AS primary_file
FROM books b";

fn split(s: Option<String>) -> Vec<String> {
    s.unwrap_or_default()
        .split(';')
        .map(|x| x.trim().to_string())
        .filter(|x| !x.is_empty())
        .collect()
}

fn summary_from_row(covers: &crate::covers::CoverCache, r: &Row) -> rusqlite::Result<BookSummary> {
    let id: i64 = r.get(0)?;
    let hash: Option<String> = r.get(13)?;
    let formats: Vec<String> = r
        .get::<_, Option<String>>(21)?
        .unwrap_or_default()
        .split(',')
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect();
    let mut categories: Vec<String> = formats.iter().map(|f| category_of(f).to_string()).collect();
    categories.sort();
    categories.dedup();
    let palette: Option<String> = r.get(14)?;
    let cover = |tier: u32| {
        hash.as_ref()
            .map(|h| covers.path(id, h, tier).to_string_lossy().to_string())
    };
    Ok(BookSummary {
        id,
        title: r.get(1)?,
        authors: split(r.get(2)?),
        series: r.get(3)?,
        series_index: r.get(4)?,
        genres: split(r.get(5)?),
        progress: r.get(6)?,
        status: r.get(7)?,
        rating: r.get(8)?,
        date_added: r.get(9)?,
        last_opened: r.get(10)?,
        finish_date: r.get(11)?,
        start_date: r.get(12)?,
        cover320: cover(320),
        cover640: cover(640),
        palette: palette.and_then(|p| serde_json::from_str(&p).ok()),
        page_count: r.get(15)?,
        duration: r.get(16)?,
        publisher: r.get(17)?,
        published: r.get(18)?,
        language: r.get(19)?,
        manga_rtl: r.get::<_, i64>(20)? != 0,
        formats,
        categories,
        primary_file_id: r.get(22)?,
    })
}

#[tauri::command]
pub fn get_library(state: State<AppState>) -> CmdResult<Vec<BookSummary>> {
    let conn = state.db.conn.lock();
    let mut stmt = conn.prepare(SUMMARY_SQL).map_err(err)?;
    let rows = stmt
        .query_map([], |r| summary_from_row(&state.covers, r))
        .map_err(err)?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

/// One library card, as `get_library` returns it (used for live `book:updated` events).
pub fn book_summary(db: &crate::db::Db, covers: &crate::covers::CoverCache, id: i64) -> Option<BookSummary> {
    let conn = db.conn.lock();
    conn.query_row(&format!("{SUMMARY_SQL} WHERE b.id=?1"), [id], |r| summary_from_row(covers, r)).ok()
}

/// Tell the UI one book changed (cover / metadata), so grids update in place.
pub fn emit_book_updated(app: &tauri::AppHandle, db: &crate::db::Db, covers: &crate::covers::CoverCache, id: i64) {
    use tauri::Emitter;
    if let Some(b) = book_summary(db, covers, id) {
        if let Err(e) = app.emit("book:updated", b) {
            log::warn!("emit book:updated: {e}");
        }
    }
}

#[tauri::command]
pub fn get_book(state: State<AppState>, id: i64) -> CmdResult<BookDetail> {
    book_detail(&state, id)
}

pub fn book_detail(state: &AppState, id: i64) -> CmdResult<BookDetail> {
    let conn = state.db.conn.lock();
    let summary = conn
        .query_row(&format!("{SUMMARY_SQL} WHERE b.id=?1"), [id], |r| summary_from_row(&state.covers, r))
        .map_err(err)?;
    #[allow(clippy::type_complexity)]
    let subjects: String = conn
        .query_row("SELECT subjects FROM books WHERE id=?1", [id], |r| r.get(0))
        .unwrap_or_default();
    let (description, review, isbn, sync_id, meta_fetched, cover_source, meta_locked): (
        Option<String>, Option<String>, Option<String>, Option<String>, Option<i64>, Option<String>, bool,
    ) = conn
        .query_row(
            "SELECT description, review, isbn, sync_id, meta_fetched, cover_source, meta_locked FROM books WHERE id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get::<_, i64>(6)? != 0)),
        )
        .map_err(err)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, path, format, size, file_count, progress, location, chapters, parts, updated
             FROM files WHERE book_id=?1 ORDER BY id",
        )
        .map_err(err)?;
    let files = stmt
        .query_map([id], |r| {
            let chapters: Option<String> = r.get(7)?;
            let parts: Option<String> = r.get(8)?;
            Ok(FileInfo {
                id: r.get(0)?,
                path: r.get(1)?,
                format: r.get(2)?,
                size: r.get(3)?,
                file_count: r.get(4)?,
                progress: r.get(5)?,
                location: r.get(6)?,
                chapters: chapters.and_then(|c| serde_json::from_str(&c).ok()),
                parts: parts.and_then(|c| serde_json::from_str(&c).ok()),
                updated: r.get(9)?,
            })
        })
        .map_err(err)?
        .filter_map(|r| r.ok())
        .collect();
    let mut stmt = conn
        .prepare("SELECT collection_id FROM collection_books WHERE book_id=?1")
        .map_err(err)?;
    let collections = stmt
        .query_map([id], |r| r.get(0))
        .map_err(err)?
        .filter_map(|r| r.ok())
        .collect();
    Ok(BookDetail { summary, description, review, isbn, files, collections, sync_id, meta_fetched, cover_source, meta_locked, subjects: split(Some(subjects)) })
}

/// Re-derive genres / series / publishers after imports and metadata fetches.
/// Returns the books that changed.
pub fn renormalize(db: &crate::db::Db) -> Vec<i64> {
    let conn = db.conn.lock();
    crate::taxonomy::normalize_library(&conn).unwrap_or_else(|e| {
        log::warn!("normalize library: {e}");
        vec![]
    })
}

/// The curated genre list (for pickers).
#[tauri::command]
pub fn canonical_genres() -> Vec<&'static str> {
    crate::taxonomy::GENRES.to_vec()
}

fn group_column(kind: &str) -> CmdResult<(&'static str, &'static str)> {
    match kind {
        "genre" => Ok(("genres", "genre_manual")),
        "series" => Ok(("series", "series_manual")),
        "publisher" => Ok(("publisher", "publisher_manual")),
        _ => Err(format!("unknown group kind {kind}")),
    }
}

/// Rename a genre / series / publisher everywhere, or merge it into another one
/// (renaming to an existing name merges). An empty `to` removes it from those books.
#[tauri::command]
pub fn rename_group(app: tauri::AppHandle, state: State<AppState>, kind: String, from: String, to: String) -> CmdResult<usize> {
    let (col, flag) = group_column(&kind)?;
    let to = to.trim();
    let from_key = crate::taxonomy::group_key(&from);
    let conn = state.db.conn.lock();
    let rows: Vec<(i64, Option<String>)> = {
        let mut stmt = conn.prepare(&format!("SELECT id, {col} FROM books")).map_err(err)?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?.filter_map(|r| r.ok()).collect();
        rows
    };
    let mut n = 0;
    for (id, value) in rows {
        let Some(value) = value else { continue };
        let new = if col == "genres" {
            let list = split(Some(value.clone()));
            if !list.iter().any(|g| crate::taxonomy::group_key(g) == from_key) {
                continue;
            }
            let mut out: Vec<String> = vec![];
            for g in list {
                let g = if crate::taxonomy::group_key(&g) == from_key { to.to_string() } else { g };
                if !g.is_empty() && !out.iter().any(|x| x.eq_ignore_ascii_case(&g)) {
                    out.push(g);
                }
            }
            out.join("; ")
        } else {
            if crate::taxonomy::group_key(&value) != from_key {
                continue;
            }
            to.to_string()
        };
        let new: Option<String> = if new.is_empty() && col != "genres" { None } else { Some(new) };
        let clear_index = if col == "series" && new.is_none() { ", series_index=NULL" } else { "" };
        conn.execute(&format!("UPDATE books SET {col}=?1, {flag}=1{clear_index} WHERE id=?2"), params![new, id])
            .map_err(err)?;
        n += 1;
    }
    crate::taxonomy::normalize_library(&conn).map_err(err)?;
    drop(conn);
    let _ = app.emit("library-changed", ());
    Ok(n)
}

/// Bulk-assign a genre / series / publisher to the selected books (empty clears it).
#[tauri::command]
pub fn assign_group(app: tauri::AppHandle, state: State<AppState>, kind: String, ids: Vec<i64>, value: String) -> CmdResult<()> {
    let (col, flag) = group_column(&kind)?;
    let value = value.trim();
    let conn = state.db.conn.lock();
    for id in ids {
        let v: Option<&str> = if value.is_empty() && col != "genres" { None } else { Some(value) };
        let clear_index = if col == "series" { ", series_index=NULL" } else { "" };
        conn.execute(&format!("UPDATE books SET {col}=?1, {flag}=1{clear_index} WHERE id=?2"), params![v, id]).map_err(err)?;
    }
    crate::taxonomy::normalize_library(&conn).map_err(err)?;
    drop(conn);
    let _ = app.emit("library-changed", ());
    Ok(())
}

/// Update editable book fields. `patch` keys are camelCase field names.
#[tauri::command]
pub fn update_book(app: tauri::AppHandle, state: State<AppState>, id: i64, patch: HashMap<String, Value>) -> CmdResult<()> {
    let map: &[(&str, &str, bool)] = &[
        ("title", "title", true),
        ("authors", "authors", true),
        ("series", "series", true),
        ("seriesIndex", "series_index", true),
        ("publisher", "publisher", true),
        ("published", "published", true),
        ("language", "language", true),
        ("isbn", "isbn", true),
        ("description", "description", true),
        ("genres", "genres", true),
        ("pageCount", "page_count", false),
        ("rating", "rating", false),
        ("status", "status", false),
        ("review", "review", false),
        ("startDate", "start_date", false),
        ("finishDate", "finish_date", false),
        ("progress", "progress", false),
        ("mangaRtl", "manga_rtl", false),
    ];
    let conn = state.db.conn.lock();
    let mut locked = false;
    let mut synced = false;
    for (k, v) in patch {
        let Some((_, col, is_meta)) = map.iter().find(|(name, _, _)| *name == k) else { continue };
        let val: rusqlite::types::Value = match v {
            Value::Null => rusqlite::types::Value::Null,
            Value::Bool(b) => rusqlite::types::Value::Integer(b as i64),
            Value::Number(n) => {
                if let Some(i) = n.as_i64() { rusqlite::types::Value::Integer(i) }
                else { rusqlite::types::Value::Real(n.as_f64().unwrap_or(0.0)) }
            }
            Value::String(s) => rusqlite::types::Value::Text(s),
            Value::Array(a) => rusqlite::types::Value::Text(
                a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join("; "),
            ),
            Value::Object(_) => continue,
        };
        conn.execute(&format!("UPDATE books SET {col}=?1 WHERE id=?2"), params![val, id])
            .map_err(err)?;
        locked |= *is_meta;
        // the normaliser never overrides what the user typed
        let flag = match *col {
            "genres" => Some("genre_manual"),
            "series" | "series_index" => Some("series_manual"),
            "publisher" => Some("publisher_manual"),
            _ => None,
        };
        if let Some(flag) = flag {
            conn.execute(&format!("UPDATE books SET {flag}=1 WHERE id=?1"), [id]).map_err(err)?;
        }
        synced |= matches!(*col, "status" | "rating" | "progress" | "start_date" | "finish_date");
        if *col == "status" {
            let now = now_ms();
            conn.execute(
                "UPDATE books SET
                   finish_date = CASE WHEN status='completed' AND finish_date IS NULL THEN ?2
                                      WHEN status<>'completed' THEN NULL ELSE finish_date END,
                   start_date  = CASE WHEN status IN ('reading','rereading','completed') AND start_date IS NULL THEN ?2
                                      WHEN status='unread' THEN NULL ELSE start_date END,
                   progress    = CASE WHEN status='completed' THEN 1.0 WHEN status='unread' THEN 0 ELSE progress END
                 WHERE id=?1",
                params![id, now],
            )
            .map_err(err)?;
        }
    }
    if locked {
        conn.execute("UPDATE books SET meta_locked=1 WHERE id=?1", [id]).map_err(err)?;
        // a series / genre edit can change the other books of that series
        let changed = crate::taxonomy::normalize_library(&conn).unwrap_or_default();
        if changed.iter().any(|c| *c != id) {
            let _ = app.emit("library-changed", ());
        }
    }
    if synced {
        conn.execute("UPDATE books SET sync_updated=?1 WHERE id=?2", params![now_ms(), id]).map_err(err)?;
        drop(conn);
        state.sync.request(true);
    }
    Ok(())
}

#[tauri::command]
pub fn save_progress(
    state: State<AppState>,
    file_id: i64,
    progress: f64,
    location: Option<String>,
) -> CmdResult<()> {
    let now = now_ms();
    let progress = progress.clamp(0.0, 1.0);
    let conn = state.db.conn.lock();
    let book_id: i64 = conn
        .query_row("SELECT book_id FROM files WHERE id=?1", [file_id], |r| r.get(0))
        .map_err(err)?;
    conn.execute(
        "UPDATE files SET progress=?1, location=?2, updated=?3 WHERE id=?4",
        params![progress, location, now, file_id],
    )
    .map_err(err)?;
    conn.execute(
        "UPDATE books SET progress=?1, last_opened=?2,
           status = CASE
             WHEN ?1 >= 0.995 THEN 'completed'
             WHEN status IN ('unread') AND ?1 > 0 THEN 'reading'
             WHEN status = 'completed' AND ?1 < 0.98 THEN 'rereading'
             ELSE status END,
           start_date = COALESCE(start_date, ?2),
           finish_date = CASE WHEN ?1 >= 0.995 AND finish_date IS NULL THEN ?2 ELSE finish_date END,
           sync_updated = ?2
         WHERE id=?3",
        params![progress, now, book_id],
    )
    .map_err(err)?;
    drop(conn);
    // debounced: at most one sync every 15s while reading
    state.sync.request(false);
    Ok(())
}

#[tauri::command]
pub fn touch_book(state: State<AppState>, id: i64) -> CmdResult<()> {
    let conn = state.db.conn.lock();
    // opening a book is what starts it: set the start date only now
    conn.execute(
        "UPDATE books SET last_opened=?1, start_date=COALESCE(start_date, ?1), sync_updated=?1 WHERE id=?2",
        params![now_ms(), id],
    )
    .map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------- sessions

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: i64,
    pub book_id: i64,
    pub file_id: Option<i64>,
    pub started: i64,
    pub ended: i64,
    pub seconds: i64,
    pub start_progress: f64,
    pub end_progress: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

#[tauri::command]
pub fn start_session(state: State<AppState>, book_id: i64, file_id: Option<i64>, progress: f64) -> CmdResult<i64> {
    let now = now_ms();
    let conn = state.db.conn.lock();
    conn.execute(
        "INSERT INTO sessions(book_id, file_id, started, ended, seconds, start_progress, end_progress)
         VALUES (?1, ?2, ?3, ?3, 0, ?4, ?4)",
        params![book_id, file_id, now, progress],
    )
    .map_err(err)?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn update_session(state: State<AppState>, id: i64, seconds: i64, progress: f64) -> CmdResult<()> {
    let conn = state.db.conn.lock();
    conn.execute(
        "UPDATE sessions SET ended=?1, seconds=?2, end_progress=?3 WHERE id=?4",
        params![now_ms(), seconds, progress, id],
    )
    .map_err(err)?;
    // drop accidental zero-length sessions
    conn.execute("DELETE FROM sessions WHERE seconds < 5 AND ended - started > 600000", [])
        .map_err(err)?;
    Ok(())
}

fn session_from_row(r: &Row) -> rusqlite::Result<Session> {
    Ok(Session {
        id: r.get(0)?,
        book_id: r.get(1)?,
        file_id: r.get(2)?,
        started: r.get(3)?,
        ended: r.get(4)?,
        seconds: r.get(5)?,
        start_progress: r.get(6)?,
        end_progress: r.get(7)?,
        title: r.get(8).ok(),
    })
}

#[tauri::command]
pub fn get_sessions(state: State<AppState>, book_id: i64) -> CmdResult<Vec<Session>> {
    let conn = state.db.conn.lock();
    let mut stmt = conn
        .prepare(
            "SELECT id, book_id, file_id, started, ended, seconds, start_progress, end_progress
             FROM sessions WHERE book_id=?1 AND seconds >= 5 ORDER BY started DESC",
        )
        .map_err(err)?;
    let rows = stmt.query_map([book_id], session_from_row).map_err(err)?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

#[tauri::command]
pub fn get_history(state: State<AppState>, limit: i64) -> CmdResult<Vec<Session>> {
    let conn = state.db.conn.lock();
    let mut stmt = conn
        .prepare(
            "SELECT s.id, s.book_id, s.file_id, s.started, s.ended, s.seconds, s.start_progress,
                    s.end_progress, b.title
             FROM sessions s JOIN books b ON b.id=s.book_id
             WHERE s.seconds >= 5 ORDER BY s.started DESC LIMIT ?1",
        )
        .map_err(err)?;
    let rows = stmt.query_map([limit], session_from_row).map_err(err)?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayActivity {
    pub day: String,
    pub seconds: i64,
    pub sessions: i64,
    pub progress: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub activity: Vec<DayActivity>,
    pub hourly: Vec<i64>,
    pub finished: Vec<(i64, i64)>,
    pub total_seconds: i64,
    pub total_sessions: i64,
    pub avg_session: f64,
}

#[tauri::command]
pub fn get_stats(state: State<AppState>) -> CmdResult<Stats> {
    let conn = state.db.conn.lock();
    let since = now_ms() - 400 * 86_400_000;
    let mut stmt = conn
        .prepare(
            "SELECT date(started/1000, 'unixepoch', 'localtime') AS d, SUM(seconds), COUNT(*),
                    SUM(MAX(end_progress - start_progress, 0))
             FROM sessions WHERE started >= ?1 AND seconds >= 5 GROUP BY d ORDER BY d",
        )
        .map_err(err)?;
    let activity = stmt
        .query_map([since], |r| {
            Ok(DayActivity { day: r.get(0)?, seconds: r.get(1)?, sessions: r.get(2)?, progress: r.get(3)? })
        })
        .map_err(err)?
        .filter_map(|r| r.ok())
        .collect();
    let mut hourly = vec![0i64; 24];
    let mut stmt = conn
        .prepare(
            "SELECT CAST(strftime('%H', started/1000, 'unixepoch', 'localtime') AS INTEGER), SUM(seconds)
             FROM sessions WHERE seconds >= 5 GROUP BY 1",
        )
        .map_err(err)?;
    for row in stmt
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))
        .map_err(err)?
        .flatten()
    {
        if (0..24).contains(&row.0) {
            hourly[row.0 as usize] = row.1;
        }
    }
    let mut stmt = conn
        .prepare("SELECT id, finish_date FROM books WHERE status='completed' AND finish_date IS NOT NULL")
        .map_err(err)?;
    let finished = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(err)?
        .filter_map(|r| r.ok())
        .collect();
    let (total_seconds, total_sessions): (i64, i64) = conn
        .query_row("SELECT COALESCE(SUM(seconds),0), COUNT(*) FROM sessions WHERE seconds >= 5", [], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .map_err(err)?;
    Ok(Stats {
        activity,
        hourly,
        finished,
        total_seconds,
        total_sessions,
        avg_session: if total_sessions > 0 { total_seconds as f64 / total_sessions as f64 } else { 0.0 },
    })
}

// ---------------------------------------------------------------- highlights & bookmarks

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Highlight {
    pub id: i64,
    pub uid: String,
    pub book_id: i64,
    pub file_id: Option<i64>,
    pub location: String,
    pub text: String,
    pub note: Option<String>,
    pub color: String,
    pub position: f64,
    pub chapter: Option<String>,
    pub created: i64,
    pub updated: i64,
    pub book_title: String,
}

const HL_SQL: &str = "SELECT h.id, h.uid, h.book_id, h.file_id, h.location, h.text, h.note, h.color, h.position, h.chapter,
       h.created, h.updated, b.title FROM highlights h JOIN books b ON b.id=h.book_id";

fn hl_from_row(r: &Row) -> rusqlite::Result<Highlight> {
    Ok(Highlight {
        id: r.get(0)?,
        uid: r.get(1)?,
        book_id: r.get(2)?,
        file_id: r.get(3)?,
        location: r.get(4)?,
        text: r.get(5)?,
        note: r.get(6)?,
        color: r.get(7)?,
        position: r.get(8)?,
        chapter: r.get(9)?,
        created: r.get(10)?,
        updated: r.get(11)?,
        book_title: r.get(12)?,
    })
}

/// Highlights for one book in reading order, or all (newest first).
#[tauri::command]
pub fn list_highlights(state: State<AppState>, book_id: Option<i64>) -> CmdResult<Vec<Highlight>> {
    let conn = state.db.conn.lock();
    let order = if book_id.is_some() { "h.position ASC, h.created ASC" } else { "h.created DESC" };
    let mut stmt = conn
        .prepare(&format!("{HL_SQL} WHERE h.deleted=0 AND (?1 IS NULL OR h.book_id=?1) ORDER BY {order}"))
        .map_err(err)?;
    let rows = stmt.query_map([book_id], hl_from_row).map_err(err)?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

fn touch_sync(conn: &rusqlite::Connection, book_id: i64) {
    let _ = conn.execute("UPDATE books SET sync_updated=?1 WHERE id=?2", params![now_ms(), book_id]);
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn add_highlight(
    state: State<AppState>,
    book_id: i64,
    file_id: Option<i64>,
    location: String,
    text: String,
    note: Option<String>,
    color: Option<String>,
    position: Option<f64>,
    chapter: Option<String>,
) -> CmdResult<Highlight> {
    let now = now_ms();
    let uid = uuid::Uuid::new_v4().simple().to_string();
    let conn = state.db.conn.lock();
    conn.execute(
        "INSERT INTO highlights(book_id, file_id, location, text, note, color, created, uid, updated, deleted, position, chapter)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?7,0,?9,?10)",
        params![book_id, file_id, location, text, note, color.unwrap_or_else(|| "yellow".into()), now, uid, position.unwrap_or(0.0), chapter],
    )
    .map_err(err)?;
    let id = conn.last_insert_rowid();
    touch_sync(&conn, book_id);
    let h = conn.query_row(&format!("{HL_SQL} WHERE h.id=?1"), [id], hl_from_row).map_err(err)?;
    drop(conn);
    state.sync.request(false);
    Ok(h)
}

#[tauri::command]
pub fn update_highlight(state: State<AppState>, id: i64, note: Option<String>, color: Option<String>) -> CmdResult<()> {
    let conn = state.db.conn.lock();
    let note = note.filter(|n| !n.trim().is_empty());
    conn.execute(
        "UPDATE highlights SET note=?1, color=COALESCE(?2, color), updated=?3 WHERE id=?4",
        params![note, color, now_ms(), id],
    )
    .map_err(err)?;
    if let Ok(book_id) = conn.query_row("SELECT book_id FROM highlights WHERE id=?1", [id], |r| r.get(0)) {
        touch_sync(&conn, book_id);
    }
    drop(conn);
    state.sync.request(false);
    Ok(())
}

/// Soft delete so the deletion propagates to other devices.
#[tauri::command]
pub fn delete_highlight(state: State<AppState>, id: i64) -> CmdResult<()> {
    let conn = state.db.conn.lock();
    conn.execute("UPDATE highlights SET deleted=1, updated=?1 WHERE id=?2", params![now_ms(), id]).map_err(err)?;
    if let Ok(book_id) = conn.query_row("SELECT book_id FROM highlights WHERE id=?1", [id], |r| r.get(0)) {
        touch_sync(&conn, book_id);
    }
    drop(conn);
    state.sync.request(false);
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub id: i64,
    pub file_id: Option<i64>,
    pub location: String,
    pub label: Option<String>,
    pub created: i64,
}

#[tauri::command]
pub fn list_bookmarks(state: State<AppState>, book_id: i64) -> CmdResult<Vec<Bookmark>> {
    let conn = state.db.conn.lock();
    let mut stmt = conn
        .prepare("SELECT id, file_id, location, label, created FROM bookmarks WHERE book_id=?1 ORDER BY created DESC")
        .map_err(err)?;
    let rows = stmt
        .query_map([book_id], |r| {
            Ok(Bookmark { id: r.get(0)?, file_id: r.get(1)?, location: r.get(2)?, label: r.get(3)?, created: r.get(4)? })
        })
        .map_err(err)?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

#[tauri::command]
pub fn add_bookmark(state: State<AppState>, book_id: i64, file_id: Option<i64>, location: String, label: Option<String>) -> CmdResult<i64> {
    let conn = state.db.conn.lock();
    conn.execute(
        "INSERT INTO bookmarks(book_id, file_id, location, label, created) VALUES (?1,?2,?3,?4,?5)",
        params![book_id, file_id, location, label, now_ms()],
    )
    .map_err(err)?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn delete_bookmark(state: State<AppState>, id: i64) -> CmdResult<()> {
    state.db.conn.lock().execute("DELETE FROM bookmarks WHERE id=?1", [id]).map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------- collections & scopes

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub book_ids: Vec<i64>,
}

#[tauri::command]
pub fn list_collections(state: State<AppState>) -> CmdResult<Vec<Collection>> {
    let conn = state.db.conn.lock();
    let mut stmt = conn.prepare("SELECT id, name FROM collections ORDER BY name COLLATE NOCASE").map_err(err)?;
    let cols: Vec<(i64, String)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(err)?
        .filter_map(|r| r.ok())
        .collect();
    let mut out = vec![];
    for (id, name) in cols {
        let mut s = conn
            .prepare("SELECT book_id FROM collection_books WHERE collection_id=?1 ORDER BY added DESC")
            .map_err(err)?;
        let book_ids = s.query_map([id], |r| r.get(0)).map_err(err)?.filter_map(|r| r.ok()).collect();
        out.push(Collection { id, name, book_ids });
    }
    Ok(out)
}

#[tauri::command]
pub fn create_collection(state: State<AppState>, name: String) -> CmdResult<i64> {
    let conn = state.db.conn.lock();
    conn.execute("INSERT INTO collections(name, created) VALUES (?1, ?2)", params![name, now_ms()])
        .map_err(err)?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn rename_collection(state: State<AppState>, id: i64, name: String) -> CmdResult<()> {
    state.db.conn.lock().execute("UPDATE collections SET name=?1 WHERE id=?2", params![name, id]).map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn delete_collection(state: State<AppState>, id: i64) -> CmdResult<()> {
    state.db.conn.lock().execute("DELETE FROM collections WHERE id=?1", [id]).map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn set_in_collection(state: State<AppState>, collection_id: i64, book_id: i64, member: bool) -> CmdResult<()> {
    let conn = state.db.conn.lock();
    if member {
        conn.execute(
            "INSERT OR IGNORE INTO collection_books(collection_id, book_id, added) VALUES (?1,?2,?3)",
            params![collection_id, book_id, now_ms()],
        )
    } else {
        conn.execute(
            "DELETE FROM collection_books WHERE collection_id=?1 AND book_id=?2",
            params![collection_id, book_id],
        )
    }
    .map_err(err)?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scope {
    pub id: i64,
    pub name: String,
    pub icon: Option<String>,
    pub rules: Value,
}

#[tauri::command]
pub fn list_scopes(state: State<AppState>) -> CmdResult<Vec<Scope>> {
    let conn = state.db.conn.lock();
    let mut stmt = conn.prepare("SELECT id, name, icon, rules FROM scopes ORDER BY id").map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            let rules: String = r.get(3)?;
            Ok(Scope {
                id: r.get(0)?,
                name: r.get(1)?,
                icon: r.get(2)?,
                rules: serde_json::from_str(&rules).unwrap_or(Value::Null),
            })
        })
        .map_err(err)?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

#[tauri::command]
pub fn save_scope(state: State<AppState>, id: Option<i64>, name: String, icon: Option<String>, rules: Value) -> CmdResult<i64> {
    let conn = state.db.conn.lock();
    let rules = rules.to_string();
    match id {
        Some(id) => {
            conn.execute(
                "UPDATE scopes SET name=?1, icon=?2, rules=?3 WHERE id=?4",
                params![name, icon, rules, id],
            )
            .map_err(err)?;
            Ok(id)
        }
        None => {
            conn.execute(
                "INSERT INTO scopes(name, icon, rules, created) VALUES (?1,?2,?3,?4)",
                params![name, icon, rules, now_ms()],
            )
            .map_err(err)?;
            Ok(conn.last_insert_rowid())
        }
    }
}

#[tauri::command]
pub fn delete_scope(state: State<AppState>, id: i64) -> CmdResult<()> {
    state.db.conn.lock().execute("DELETE FROM scopes WHERE id=?1", [id]).map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------- settings & folders

#[tauri::command]
pub fn get_settings(state: State<AppState>) -> CmdResult<HashMap<String, Value>> {
    let conn = state.db.conn.lock();
    let mut stmt = conn.prepare("SELECT key, value FROM settings").map_err(err)?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(err)?;
    Ok(rows
        .filter_map(|r| r.ok())
        .map(|(k, v)| (k, serde_json::from_str(&v).unwrap_or(Value::String(v))))
        .collect())
}

#[tauri::command]
pub fn set_setting(state: State<AppState>, key: String, value: Value) -> CmdResult<()> {
    if key == "library_folders" {
        return Err("use add_library_folder / remove_library_folder".into());
    }
    state.db.set_setting(&key, &value.to_string()).map_err(err)?;
    if key == "autoFetchMetadata" && value == Value::Bool(true) {
        // books parsed locally while auto-fetch was off (meta_fetched = 0) go online now
        state.db.conn.lock().execute("UPDATE books SET meta_fetched=NULL WHERE meta_fetched=0", []).map_err(err)?;
        state.enricher.enqueue_missing();
    }
    Ok(())
}

#[tauri::command]
pub fn get_library_folders(state: State<AppState>) -> Vec<String> {
    state.db.library_folders()
}

fn save_folders(state: &AppState, folders: &[String]) -> CmdResult<()> {
    state
        .db
        .set_setting("library_folders", &serde_json::to_string(folders).map_err(err)?)
        .map_err(err)?;
    state.scanner.watch();
    state.scanner.scan_async();
    Ok(())
}

#[tauri::command]
pub fn add_library_folder(state: State<AppState>, path: String) -> CmdResult<Vec<String>> {
    let mut folders = state.db.library_folders();
    if !PathBuf::from(&path).is_dir() {
        return Err("Folder does not exist".into());
    }
    if !folders.contains(&path) {
        folders.push(path);
    }
    save_folders(&state, &folders)?;
    Ok(folders)
}

#[tauri::command]
pub fn remove_library_folder(state: State<AppState>, path: String) -> CmdResult<Vec<String>> {
    let mut folders = state.db.library_folders();
    folders.retain(|f| f != &path);
    save_folders(&state, &folders)?;
    Ok(folders)
}

#[tauri::command]
pub fn rescan_library(state: State<AppState>) {
    state.scanner.scan_async();
}

// ---------------------------------------------------------------- content

#[tauri::command]
pub async fn get_html_content(state: State<'_, AppState>, file_id: i64) -> CmdResult<String> {
    let (path, format): (String, String) = {
        let conn = state.db.conn.lock();
        conn.query_row("SELECT path, format FROM files WHERE id=?1", [file_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(err)?
    };
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(path);
        match format.as_str() {
            "fb2" => crate::meta::fb2::to_html(&p),
            "mobi" | "azw3" | "azw" => crate::meta::mobi::to_html(&p),
            other => Err(format!("{other} is not an HTML-convertible format")),
        }
    })
    .await
    .map_err(err)?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicInfo {
    pub count: usize,
    pub names: Vec<String>,
}

#[tauri::command]
pub async fn comic_info(state: State<'_, AppState>, file_id: i64) -> CmdResult<ComicInfo> {
    let pages = state.pages.clone();
    let idx = tauri::async_runtime::spawn_blocking(move || pages.index(file_id))
        .await
        .map_err(err)??;
    state.pages.prefetch(file_id, 0);
    Ok(ComicInfo { count: idx.names.len(), names: idx.names.clone() })
}

/// Store a cover (e.g. the first PDF page rendered by the reader, or a user-picked image).
#[tauri::command]
pub async fn set_cover(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    book_id: i64,
    data_base64: Option<String>,
    path: Option<String>,
    only_if_missing: Option<bool>,
    source: Option<String>,
) -> CmdResult<()> {
    if only_if_missing.unwrap_or(false) {
        let has: bool = state
            .db
            .conn
            .lock()
            .query_row("SELECT cover_hash IS NOT NULL FROM books WHERE id=?1", [book_id], |r| r.get(0))
            .map_err(err)?;
        if has {
            return Ok(());
        }
    }
    let bytes = match (data_base64, path) {
        (Some(b64), _) => {
            let raw = b64.split_once(',').map(|(_, d)| d.to_string()).unwrap_or(b64);
            base64::engine::general_purpose::STANDARD.decode(raw).map_err(err)?
        }
        (None, Some(p)) => crate::util::read_file(std::path::Path::new(&p)).map_err(err)?,
        _ => return Err("no image supplied".into()),
    };
    let covers = state.covers.clone();
    let (hash, pal) = tauri::async_runtime::spawn_blocking(move || covers.store(book_id, &bytes))
        .await
        .map_err(err)??;
    let conn = state.db.conn.lock();
    let old: Option<String> = conn
        .query_row("SELECT cover_hash FROM books WHERE id=?1", [book_id], |r| r.get(0))
        .optional()
        .map_err(err)?
        .flatten();
    if let Some(old) = old {
        if old != hash {
            state.covers.remove(book_id, &old);
        }
    }
    conn.execute(
        "UPDATE books SET cover_hash=?1, palette=?2, cover_source=?3 WHERE id=?4",
        params![hash, serde_json::to_string(&pal).map_err(err)?, source.unwrap_or_else(|| "user".into()), book_id],
    )
    .map_err(err)?;
    drop(conn);
    emit_book_updated(&app, &state.db, &state.covers, book_id);
    Ok(())
}

#[tauri::command]
pub fn reset_metadata_lock(state: State<AppState>, id: i64) -> CmdResult<()> {
    {
        let conn = state.db.conn.lock();
        conn.execute(
            "UPDATE books SET meta_locked=0, meta_quality=MIN(meta_quality, 1),
               genre_manual=0, series_manual=0, publisher_manual=0 WHERE id=?1",
            [id],
        )
        .map_err(err)?;
        // force re-extraction on the next scan
        conn.execute("UPDATE files SET mtime=0 WHERE book_id=?1", [id]).map_err(err)?;
    }
    state.scanner.scan_async();
    Ok(())
}

/// PDF page count discovered by the reader (for files too large to parse on scan).
#[tauri::command]
pub fn set_page_count(state: State<AppState>, book_id: i64, pages: i64) -> CmdResult<()> {
    state
        .db
        .conn
        .lock()
        .execute("UPDATE books SET page_count=?1 WHERE id=?2 AND page_count IS NULL", params![pages, book_id])
        .map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------- online metadata

/// "Fetch Book Info": query Open Library / Google Books now and overwrite with the result.
#[tauri::command]
pub async fn fetch_book_info(state: State<'_, AppState>, id: i64) -> CmdResult<FetchResult> {
    let en = state.enricher.clone();
    // re-parse the file, then the online waterfall; fills empty fields, never blanks one
    let report = tauri::async_runtime::spawn_blocking(move || en.enrich(id, crate::enrich::Mode::User, true))
        .await
        .map_err(err)??;
    let book = book_detail(&state, id)?;
    Ok(FetchResult { book, report })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchResult {
    pub book: BookDetail,
    pub report: crate::enrich::EnrichReport,
}

/// Edit Metadata → Search Online: top candidates for a custom title/author or ISBN.
#[tauri::command]
pub async fn search_online(state: State<'_, AppState>, title: String, author: Option<String>, isbn: Option<String>) -> CmdResult<Vec<crate::meta::online::OnlineMeta>> {
    let client = state.enricher.client();
    let q = crate::meta::online::Query {
        isbn: isbn.as_deref().and_then(crate::meta::filename::find_isbn).or(isbn.filter(|i| i.chars().filter(|c| c.is_ascii_digit()).count() >= 10)),
        title,
        author,
    };
    let (results, lk) = tauri::async_runtime::spawn_blocking(move || client.search(&q, 5)).await.map_err(err)?;
    if results.is_empty() && lk.requests > 0 && lk.failures == lk.requests {
        return Err(format!("Couldn’t reach the book catalogues: {}", lk.log.join(" · ")));
    }
    Ok(results)
}

/// Apply a result the user picked in Search Online (replaces fields, locks them).
#[tauri::command]
pub async fn apply_online(state: State<'_, AppState>, id: i64, meta: crate::meta::online::OnlineMeta) -> CmdResult<BookDetail> {
    let en = state.enricher.clone();
    tauri::async_runtime::spawn_blocking(move || en.apply(id, &meta, true)).await.map_err(err)??;
    book_detail(&state, id)
}

/// "Enrich Missing Metadata": queue every book that still lacks good metadata.
#[tauri::command]
pub fn enrich_missing(state: State<AppState>) -> usize {
    // "Re-parse & Fetch Metadata for All Books": re-reads every file with missing details
    state.enricher.enqueue_all()
}

#[tauri::command]
pub fn get_watch_status(state: State<AppState>) -> Vec<crate::scanner::WatchStatus> {
    state.scanner.watch_status()
}

// ---------------------------------------------------------------- sync

#[tauri::command]
pub fn sync_status(state: State<AppState>) -> crate::sync::SyncStatus {
    state.sync.status()
}

#[tauri::command]
pub async fn sync_now(state: State<'_, AppState>) -> CmdResult<crate::sync::SyncReport> {
    let s = state.sync.clone();
    tauri::async_runtime::spawn_blocking(move || s.sync_now()).await.map_err(err)?
}

#[tauri::command]
pub async fn sync_set_token(state: State<'_, AppState>, token: Option<String>) -> CmdResult<()> {
    let s = state.sync.clone();
    tauri::async_runtime::spawn_blocking(move || s.set_token(token)).await.map_err(err)?
}

#[tauri::command]
pub fn sync_configure(state: State<AppState>, backend: String, folder: Option<String>) -> CmdResult<()> {
    if !matches!(backend.as_str(), "off" | "folder" | "gist") {
        return Err("unknown sync backend".into());
    }
    if backend == "folder" {
        let f = folder.clone().ok_or("Choose a folder")?;
        if !PathBuf::from(&f).is_dir() {
            return Err("Folder does not exist".into());
        }
        state.db.set_str("sync_folder", &f).map_err(err)?;
    }
    state.db.set_str("sync_backend", &backend).map_err(err)?;
    state.sync.request(true);
    Ok(())
}

#[tauri::command]
pub fn remote_books(state: State<AppState>) -> Vec<crate::sync::SyncBook> {
    state.sync.remote_books()
}

/// "Locate File" for a book that so far exists only on another device.
#[tauri::command]
pub fn link_remote_book(state: State<AppState>, sync_id: String, path: String) -> CmdResult<()> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("File does not exist".into());
    }
    if state.sync.remote_book(&sync_id).is_none() {
        return Err("Unknown synced book".into());
    }
    // remember the chosen file's identity so the next sync attaches the remote progress to it
    state.scanner.link_file(&path, &sync_id);
    state.scanner.scan_async();
    Ok(())
}
