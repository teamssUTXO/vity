//! Local SQLite storage. One file shared by the desktop app and, later, the
//! `--mcp` mode, so everything lives behind plain SQL and WAL journaling.

use std::path::PathBuf;

use rusqlite::{Connection, OptionalExtension, params};

/// File name differs between debug and release so development never touches real data.
const DB_FILE: &str = if cfg!(debug_assertions) {
    "vity-dev.db"
} else {
    "vity.db"
};

pub const DEFAULT_HOTKEY: &str = "Alt+Space";

/// `%APPDATA%\vity`, created on demand.
pub fn data_dir() -> Result<PathBuf, String> {
    let base = dirs::data_dir().ok_or("AppData folder not found")?;
    let dir = base.join("vity");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Creating {}: {e}", dir.display()))?;
    Ok(dir)
}

pub fn db_path() -> Result<PathBuf, String> {
    Ok(data_dir()?.join(DB_FILE))
}

pub fn open() -> Result<Connection, String> {
    let path = db_path()?;
    let conn = Connection::open(&path).map_err(|e| format!("Opening {}: {e}", path.display()))?;
    conn.pragma_update(None, "journal_mode", "WAL").map_err(err)?;
    conn.pragma_update(None, "foreign_keys", "ON").map_err(err)?;
    conn.pragma_update(None, "busy_timeout", 5000).map_err(err)?;
    migrate(&conn)?;
    Ok(conn)
}

fn err(e: rusqlite::Error) -> String {
    e.to_string()
}

/// Each entry upgrades the schema by one version (tracked in `PRAGMA user_version`).
const MIGRATIONS: &[&str] = &[
    // v1 — base schema. Timestamps are ISO-8601 UTC strings; task dates are local `YYYY-MM-DD`.
    r#"
    CREATE TABLE spaces (
        id          INTEGER PRIMARY KEY,
        name        TEXT    NOT NULL,
        color       TEXT,
        position    INTEGER NOT NULL DEFAULT 0,
        archived    INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE TABLE pages (
        id              INTEGER PRIMARY KEY,
        space_id        INTEGER REFERENCES spaces(id) ON DELETE SET NULL,
        kind            TEXT    NOT NULL DEFAULT 'note' CHECK (kind IN ('note','card')),
        title           TEXT    NOT NULL DEFAULT '',
        content         TEXT    NOT NULL DEFAULT '',
        status          TEXT,
        next_step       TEXT,
        next_step_date  TEXT,
        tags            TEXT    NOT NULL DEFAULT '[]',
        postit          TEXT,
        source          TEXT    NOT NULL DEFAULT 'user',
        position        INTEGER NOT NULL DEFAULT 0,
        created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        deleted_at      TEXT
    );
    CREATE INDEX idx_pages_space ON pages(space_id);

    CREATE TABLE tasks (
        id            INTEGER PRIMARY KEY,
        title         TEXT    NOT NULL,
        date          TEXT    NOT NULL,
        done          INTEGER NOT NULL DEFAULT 0,
        done_at       TEXT,
        page_id       INTEGER REFERENCES pages(id) ON DELETE SET NULL,
        carried_from  TEXT,
        position      INTEGER NOT NULL DEFAULT 0,
        source        TEXT    NOT NULL DEFAULT 'user',
        created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX idx_tasks_date ON tasks(date);

    CREATE TABLE alerts (
        id             INTEGER PRIMARY KEY,
        message        TEXT    NOT NULL,
        fire_at        TEXT    NOT NULL,
        recurrence     TEXT,
        snoozed_until  TEXT,
        page_id        INTEGER REFERENCES pages(id) ON DELETE SET NULL,
        state          TEXT    NOT NULL DEFAULT 'pending'
                       CHECK (state IN ('pending','fired','done','cancelled')),
        source         TEXT    NOT NULL DEFAULT 'user',
        created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX idx_alerts_due ON alerts(state, fire_at);

    CREATE TABLE settings (
        key    TEXT PRIMARY KEY,
        value  TEXT NOT NULL
    );
    INSERT INTO settings (key, value) VALUES
        ('hotkey', 'Alt+Space'),
        ('autostart', '1'),
        ('carry_over_tasks', '1');
    "#,
    // v2 — UI language. English by default, French available.
    r#"
    INSERT OR IGNORE INTO settings (key, value) VALUES ('locale', 'en');
    "#,
    // v3 — full-text search over pages, kept in sync by triggers.
    r#"
    CREATE VIRTUAL TABLE pages_fts USING fts5(
        title, content, tags,
        content = 'pages', content_rowid = 'id',
        tokenize = 'unicode61 remove_diacritics 2'
    );
    CREATE TRIGGER pages_fts_ai AFTER INSERT ON pages BEGIN
        INSERT INTO pages_fts (rowid, title, content, tags)
        VALUES (new.id, new.title, new.content, new.tags);
    END;
    CREATE TRIGGER pages_fts_ad AFTER DELETE ON pages BEGIN
        INSERT INTO pages_fts (pages_fts, rowid, title, content, tags)
        VALUES ('delete', old.id, old.title, old.content, old.tags);
    END;
    CREATE TRIGGER pages_fts_au AFTER UPDATE OF title, content, tags ON pages BEGIN
        INSERT INTO pages_fts (pages_fts, rowid, title, content, tags)
        VALUES ('delete', old.id, old.title, old.content, old.tags);
        INSERT INTO pages_fts (rowid, title, content, tags)
        VALUES (new.id, new.title, new.content, new.tags);
    END;
    INSERT INTO pages_fts (pages_fts) VALUES ('rebuild');
    CREATE INDEX idx_pages_updated ON pages(updated_at);
    "#,
    // v4 — one kind of page: status, next step and tags are optional properties of any page.
    r#"
    ALTER TABLE pages DROP COLUMN kind;
    "#,
    // v5 — a task is done when its page has the "done" status: align the two.
    r#"
    UPDATE pages SET status = 'done'
     WHERE id IN (SELECT page_id FROM tasks WHERE done = 1 AND page_id IS NOT NULL);
    UPDATE tasks SET done = 1, done_at = COALESCE(done_at, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     WHERE done = 0 AND page_id IN (SELECT id FROM pages WHERE status = 'done');
    "#,
];

pub(crate) fn migrate(conn: &Connection) -> Result<(), String> {
    let current: usize = conn
        .pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
        .map_err(err)? as usize;
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(current) {
        let version = i + 1;
        conn.execute_batch(&format!("BEGIN; {sql}\nPRAGMA user_version = {version}; COMMIT;"))
            .map_err(|e| format!("Migration v{version}: {e}"))?;
    }
    Ok(())
}

pub fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>, String> {
    conn.query_row("SELECT value FROM settings WHERE key = ?1", params![key], |r| r.get(0))
        .optional()
        .map_err(err)
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map(|_| ())
    .map_err(err)
}

pub fn setting_enabled(conn: &Connection, key: &str) -> bool {
    matches!(get_setting(conn, key), Ok(Some(v)) if v == "1")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_apply_and_seed_settings() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        let v: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap();
        assert_eq!(v as usize, MIGRATIONS.len());
        assert_eq!(get_setting(&conn, "hotkey").unwrap().as_deref(), Some(DEFAULT_HOTKEY));
        assert!(setting_enabled(&conn, "carry_over_tasks"));
        assert_eq!(get_setting(&conn, "locale").unwrap().as_deref(), Some("en"));
        // Running again is a no-op.
        migrate(&conn).unwrap();
    }

    #[test]
    fn set_setting_upserts() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        set_setting(&conn, "locale", "fr").unwrap();
        set_setting(&conn, "new_key", "x").unwrap();
        assert_eq!(get_setting(&conn, "locale").unwrap().as_deref(), Some("fr"));
        assert_eq!(get_setting(&conn, "new_key").unwrap().as_deref(), Some("x"));
    }
}
