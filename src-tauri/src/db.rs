use parking_lot::Mutex;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;

pub struct Db {
    pub conn: Mutex<Connection>,
}

const MIGRATIONS: &[&str] = &[
    // v1 — initial schema
    r#"
    CREATE TABLE books (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        work_key      TEXT NOT NULL,
        title         TEXT NOT NULL,
        authors       TEXT NOT NULL DEFAULT '',
        series        TEXT,
        series_index  REAL,
        publisher     TEXT,
        published     TEXT,
        language      TEXT,
        isbn          TEXT,
        description   TEXT,
        genres        TEXT NOT NULL DEFAULT '',
        page_count    INTEGER,
        duration      REAL,
        rating        INTEGER NOT NULL DEFAULT 0,
        status        TEXT NOT NULL DEFAULT 'unread',
        progress      REAL NOT NULL DEFAULT 0,
        review        TEXT,
        manga_rtl     INTEGER NOT NULL DEFAULT 0,
        date_added    INTEGER NOT NULL,
        last_opened   INTEGER,
        start_date    INTEGER,
        finish_date   INTEGER,
        cover_hash    TEXT,
        palette       TEXT,
        meta_locked   INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX idx_books_work ON books(work_key);
    CREATE INDEX idx_books_added ON books(date_added);

    CREATE TABLE files (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        book_id     INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        path        TEXT NOT NULL UNIQUE,
        format      TEXT NOT NULL,
        size        INTEGER NOT NULL DEFAULT 0,
        mtime       INTEGER NOT NULL DEFAULT 0,
        file_count  INTEGER NOT NULL DEFAULT 1,
        progress    REAL NOT NULL DEFAULT 0,
        location    TEXT,
        chapters    TEXT,
        parts       TEXT,
        updated     INTEGER
    );
    CREATE INDEX idx_files_book ON files(book_id);

    CREATE TABLE sessions (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        book_id         INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        file_id         INTEGER,
        started         INTEGER NOT NULL,
        ended           INTEGER NOT NULL,
        seconds         INTEGER NOT NULL DEFAULT 0,
        start_progress  REAL NOT NULL DEFAULT 0,
        end_progress    REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX idx_sessions_book ON sessions(book_id);
    CREATE INDEX idx_sessions_started ON sessions(started);

    CREATE TABLE highlights (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        book_id   INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        file_id   INTEGER,
        location  TEXT NOT NULL,
        text      TEXT NOT NULL,
        note      TEXT,
        color     TEXT NOT NULL DEFAULT 'yellow',
        created   INTEGER NOT NULL
    );
    CREATE INDEX idx_highlights_book ON highlights(book_id);

    CREATE TABLE bookmarks (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        book_id   INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        file_id   INTEGER,
        location  TEXT NOT NULL,
        label     TEXT,
        created   INTEGER NOT NULL
    );

    CREATE TABLE collections (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        name     TEXT NOT NULL,
        created  INTEGER NOT NULL
    );
    CREATE TABLE collection_books (
        collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        book_id       INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        added         INTEGER NOT NULL,
        PRIMARY KEY (collection_id, book_id)
    );

    CREATE TABLE scopes (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        name     TEXT NOT NULL,
        icon     TEXT,
        rules    TEXT NOT NULL,
        created  INTEGER NOT NULL
    );

    CREATE TABLE settings (
        key    TEXT PRIMARY KEY,
        value  TEXT NOT NULL
    );
    "#,
    // v2 — sync identity, metadata provenance, synced highlights, date fixes
    r#"
    ALTER TABLE books ADD COLUMN sync_id TEXT;
    ALTER TABLE books ADD COLUMN sync_updated INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE books ADD COLUMN meta_quality INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE books ADD COLUMN meta_fetched INTEGER;
    ALTER TABLE books ADD COLUMN cover_source TEXT;
    ALTER TABLE books ADD COLUMN cover_url TEXT;
    CREATE INDEX idx_books_sync ON books(sync_id);

    ALTER TABLE highlights ADD COLUMN uid TEXT;
    ALTER TABLE highlights ADD COLUMN updated INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE highlights ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE highlights ADD COLUMN position REAL NOT NULL DEFAULT 0;
    ALTER TABLE highlights ADD COLUMN chapter TEXT;
    UPDATE highlights SET uid = lower(hex(randomblob(16))), updated = created WHERE uid IS NULL;
    CREATE UNIQUE INDEX idx_highlights_uid ON highlights(uid);

    CREATE TABLE remote_books (
        sync_id  TEXT PRIMARY KEY,
        data     TEXT NOT NULL,
        updated  INTEGER NOT NULL
    );

    UPDATE books SET start_date = NULL WHERE status = 'unread' AND progress = 0;
    UPDATE books SET finish_date = NULL WHERE status <> 'completed';
    "#,
    // v3 — 0.2.x never re-parsed existing files; retry every "not found" book once
    // with the new pipeline, and show language names instead of ISO codes
    r#"
    UPDATE books SET meta_fetched = NULL WHERE meta_fetched = -1;
    UPDATE books SET language = CASE lower(language)
        WHEN 'en' THEN 'English' WHEN 'eng' THEN 'English' WHEN 'en-us' THEN 'English' WHEN 'en-gb' THEN 'English'
        WHEN 'es' THEN 'Spanish' WHEN 'spa' THEN 'Spanish' WHEN 'fr' THEN 'French' WHEN 'fre' THEN 'French'
        WHEN 'de' THEN 'German' WHEN 'ger' THEN 'German' WHEN 'it' THEN 'Italian' WHEN 'ita' THEN 'Italian'
        WHEN 'pt' THEN 'Portuguese' WHEN 'por' THEN 'Portuguese' WHEN 'pt-br' THEN 'Portuguese'
        WHEN 'nl' THEN 'Dutch' WHEN 'ru' THEN 'Russian' WHEN 'ja' THEN 'Japanese' WHEN 'zh' THEN 'Chinese'
        WHEN 'ko' THEN 'Korean' WHEN 'ar' THEN 'Arabic' WHEN 'pl' THEN 'Polish'
        ELSE language END
      WHERE language IS NOT NULL;
    "#,
    // v4 — raw subject tags move to `subjects`; `genres` becomes the curated genre
    // derived from them (taxonomy.rs). Fields the user edits are flagged so the
    // normaliser leaves them alone.
    r#"
    ALTER TABLE books ADD COLUMN subjects TEXT NOT NULL DEFAULT '';
    ALTER TABLE books ADD COLUMN genre_manual INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE books ADD COLUMN series_manual INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE books ADD COLUMN publisher_manual INTEGER NOT NULL DEFAULT 0;
    UPDATE books SET subjects = genres;
    UPDATE books SET series = NULL WHERE trim(series) = '';
    "#,
];

impl Db {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let conn = Connection::open(path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "temp_store", "MEMORY")?;
        conn.pragma_update(None, "cache_size", -8000)?; // ~8 MB page cache
        let db = Db { conn: Mutex::new(conn) };
        db.migrate()?;
        db.seed()?;
        Ok(db)
    }

    fn migrate(&self) -> rusqlite::Result<()> {
        let mut conn = self.conn.lock();
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        for (i, sql) in MIGRATIONS.iter().enumerate() {
            let v = (i + 1) as i64;
            if v > version {
                let tx = conn.transaction()?;
                tx.execute_batch(sql)?;
                tx.pragma_update(None, "user_version", v)?;
                tx.commit()?;
            }
        }
        Ok(())
    }

    fn seed(&self) -> rusqlite::Result<()> {
        let conn = self.conn.lock();
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM scopes", [], |r| r.get(0))?;
        let seeded: Option<String> = conn
            .query_row("SELECT value FROM settings WHERE key='seeded'", [], |r| r.get(0))
            .optional()?;
        if count == 0 && seeded.is_none() {
            let now = crate::util::now_ms();
            let defaults = [
                ("Unread Sci-Fi", "sparkles", r#"{"match":"all","rules":[{"field":"status","op":"is","value":"unread"},{"field":"genre","op":"contains","value":"science fiction"}]}"#),
                ("Audio Books", "headphones", r#"{"match":"all","rules":[{"field":"format","op":"is","value":"audio"}]}"#),
                ("Rated 4+ Stars", "star", r#"{"match":"all","rules":[{"field":"rating","op":"gte","value":"4"}]}"#),
            ];
            for (name, icon, rules) in defaults {
                conn.execute(
                    "INSERT INTO scopes(name, icon, rules, created) VALUES (?1, ?2, ?3, ?4)",
                    params![name, icon, rules, now],
                )?;
            }
            conn.execute(
                "INSERT OR REPLACE INTO settings(key, value) VALUES ('seeded', 'true')",
                [],
            )?;
        }
        Ok(())
    }

    pub fn get_setting(&self, key: &str) -> Option<String> {
        let conn = self.conn.lock();
        conn.query_row("SELECT value FROM settings WHERE key=?1", [key], |r| r.get(0))
            .optional()
            .ok()
            .flatten()
    }

    pub fn set_setting(&self, key: &str, value: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO settings(key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    /// Read a setting stored as a JSON string (as the frontend writes them).
    pub fn get_str(&self, key: &str) -> Option<String> {
        let raw = self.get_setting(key)?;
        let v = serde_json::from_str::<serde_json::Value>(&raw).ok();
        match v {
            Some(serde_json::Value::String(s)) => Some(s),
            Some(serde_json::Value::Null) => None,
            Some(other) => Some(other.to_string()),
            None => Some(raw),
        }
        .filter(|s| !s.is_empty())
    }

    pub fn set_str(&self, key: &str, value: &str) -> rusqlite::Result<()> {
        self.set_setting(key, &serde_json::Value::String(value.to_string()).to_string())
    }

    pub fn library_folders(&self) -> Vec<String> {
        self.get_setting("library_folders")
            .and_then(|v| serde_json::from_str::<Vec<String>>(&v).ok())
            .unwrap_or_default()
    }
}
