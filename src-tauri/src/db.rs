//! Local SQLite storage. One file shared by the desktop app and the `--mcp`
//! server, so everything lives behind plain SQL and WAL journaling.

use std::path::PathBuf;

use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};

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

/// The database file as Explorer finds it. Started from a packaged (MSIX) app, as a
/// dev build run from one is, vity's AppData writes land in that package's
/// LocalCache; Explorer, outside the package, only sees them there. Windows tells
/// where an open file really is.
pub fn shown_db_path() -> Result<PathBuf, String> {
    let path = db_path()?;
    #[cfg(windows)]
    if let Some(real) = std::fs::File::open(&path).ok().and_then(|f| final_path(&f)) {
        return Ok(real);
    }
    Ok(path)
}

#[cfg(windows)]
fn final_path(file: &std::fs::File) -> Option<PathBuf> {
    use std::os::windows::io::AsRawHandle;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetFinalPathNameByHandleW(file: *mut std::ffi::c_void, path: *mut u16, len: u32, flags: u32) -> u32;
    }
    let mut buf = vec![0u16; 1024];
    let n = unsafe { GetFinalPathNameByHandleW(file.as_raw_handle(), buf.as_mut_ptr(), buf.len() as u32, 0) } as usize;
    if n == 0 || n >= buf.len() {
        return None;
    }
    let path = String::from_utf16_lossy(&buf[..n]);
    // `\\?\C:\…` for a drive, `\\?\UNC\server\…` for a share.
    let path = match path.strip_prefix(r"\\?\UNC\") {
        Some(share) => format!(r"\\{share}"),
        None => path.strip_prefix(r"\\?\").unwrap_or(&path).to_string(),
    };
    Some(PathBuf::from(path))
}

pub fn open() -> Result<Connection, String> {
    let path = db_path()?;
    let conn = Connection::open(&path).map_err(|e| format!("Opening {}: {e}", path.display()))?;
    conn.pragma_update(None, "journal_mode", "WAL").map_err(err)?;
    conn.pragma_update(None, "foreign_keys", "ON").map_err(err)?;
    conn.pragma_update(None, "busy_timeout", 5000).map_err(err)?;
    let current = version(&conn)?;
    if current > 0 && current < MIGRATIONS.len() {
        save_copy(&conn, &data_dir()?.join("backups"))?;
    }
    migrate(&conn)?;
    Ok(conn)
}

/// Before an update changes the schema, an exact copy of the database as it was:
/// `backups\vity-v15.db`, one per version left behind. No copy, no upgrade.
fn save_copy(conn: &Connection, dir: &std::path::Path) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("Creating {}: {e}", dir.display()))?;
    let stem = DB_FILE.trim_end_matches(".db");
    let part = dir.join(format!("{stem}.{}.part", std::process::id()));
    let _ = std::fs::remove_file(&part);
    conn.execute("VACUUM INTO ?1", params![part.to_string_lossy()])
        .map_err(|e| format!("Copying the database before upgrading it: {e}"))?;
    // The app and `--mcp` may start together: the other one may have upgraded in
    // the meantime, so the copy is named after the version it really holds.
    let copied = version(&Connection::open(&part).map_err(err)?)?;
    if copied >= MIGRATIONS.len() {
        return std::fs::remove_file(&part).map_err(|e| e.to_string());
    }
    let dest = dir.join(format!("{stem}-v{copied}.db"));
    std::fs::rename(&part, &dest).map_err(|e| format!("Saving {}: {e}", dest.display()))
}

fn version(conn: &Connection) -> Result<usize, String> {
    conn.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
        .map(|v| v as usize)
        .map_err(err)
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
    // v6 — no more tasks: something planned on a day is a note with a date (its
    // next-step date). Each task becomes its note, dated, done and carried like it was.
    r#"
    ALTER TABLE pages ADD COLUMN carried_from TEXT;
    INSERT INTO pages (title, source, next_step_date, status, created_at, updated_at)
        SELECT title, 'task', date, CASE WHEN done = 1 THEN 'done' END, created_at, updated_at
        FROM tasks WHERE page_id IS NULL;
    UPDATE pages SET
        next_step_date = (SELECT t.date FROM tasks t WHERE t.page_id = pages.id ORDER BY t.id LIMIT 1),
        carried_from = (SELECT t.carried_from FROM tasks t WHERE t.page_id = pages.id ORDER BY t.id LIMIT 1),
        status = CASE
            WHEN (SELECT t.done FROM tasks t WHERE t.page_id = pages.id ORDER BY t.id LIMIT 1) = 1 THEN 'done'
            ELSE status END
        WHERE id IN (SELECT page_id FROM tasks WHERE page_id IS NOT NULL);
    DROP TABLE tasks;
    UPDATE settings SET key = 'carry_over' WHERE key = 'carry_over_tasks';
    "#,
    // v7 — how each alert was answered, for "Lately" (and a history later): started,
    // already done, put off, then stopped or finished. Times are local, like alerts.
    r#"
    CREATE TABLE alert_log (
        id        INTEGER PRIMARY KEY,
        alert_id  INTEGER REFERENCES alerts(id) ON DELETE CASCADE,
        message   TEXT    NOT NULL,
        action    TEXT    NOT NULL
                  CHECK (action IN ('started','done','snoozed','stopped','finished')),
        at        TEXT    NOT NULL
    );
    CREATE INDEX idx_alert_log_at ON alert_log(at);
    INSERT INTO alert_log (alert_id, message, action, at)
        SELECT id, message, 'done', strftime('%Y-%m-%dT%H:%M:%S', updated_at, 'localtime')
        FROM alerts WHERE state = 'done';
    "#,
    // v8 — sessions: time set aside on a day (at set times or not), with the notes
    // to move forward. Runs hold the time actually worked (a break is the gap
    // between two runs). Alerts stay as reminders, full screen when important.
    r#"
    CREATE TABLE sessions (
        id            INTEGER PRIMARY KEY,
        title         TEXT    NOT NULL,
        day           TEXT    NOT NULL,
        start_time    TEXT,
        end_time      TEXT,
        color         TEXT,
        alert_start   INTEGER NOT NULL DEFAULT 0,
        alert_end     INTEGER NOT NULL DEFAULT 0,
        state         TEXT    NOT NULL DEFAULT 'planned'
                      CHECK (state IN ('planned','running','paused','done','stopped','skipped','missed')),
        extra_min     INTEGER NOT NULL DEFAULT 0,
        call_at       TEXT,
        carried_from  TEXT,
        source        TEXT    NOT NULL DEFAULT 'user',
        created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        CHECK ((start_time IS NULL) = (end_time IS NULL)),
        CHECK (end_time IS NULL OR end_time > start_time)
    );
    CREATE INDEX idx_sessions_day ON sessions(day, start_time);
    CREATE INDEX idx_sessions_call ON sessions(call_at) WHERE call_at IS NOT NULL;
    CREATE INDEX idx_sessions_state ON sessions(state);

    CREATE TABLE session_pages (
        session_id  INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        page_id     INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
        position    INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (session_id, page_id)
    );
    CREATE INDEX idx_session_pages_page ON session_pages(page_id);

    CREATE TABLE session_runs (
        id          INTEGER PRIMARY KEY,
        session_id  INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        started_at  TEXT    NOT NULL,
        ended_at    TEXT
    );
    CREATE INDEX idx_session_runs_session ON session_runs(session_id);

    ALTER TABLE alerts ADD COLUMN important INTEGER NOT NULL DEFAULT 0;
    INSERT OR IGNORE INTO settings (key, value) VALUES ('pause_reminder', '10');
    "#,
    // v9 — a note is planned by a session, not by a date of its own: each dated
    // note becomes a session for that day (done if the note was), carried like it
    // was. Spaces get a colour, which their sessions take.
    r#"
    CREATE TEMP TABLE dated AS
        SELECT id, CASE WHEN trim(title) = '' THEN 'Untitled' ELSE trim(title) END AS title, next_step_date AS day,
               CASE WHEN status = 'done' THEN 'done' ELSE 'planned' END AS state, carried_from, created_at, updated_at
        FROM pages WHERE next_step_date IS NOT NULL AND deleted_at IS NULL;
    INSERT INTO sessions (id, title, day, state, carried_from, created_at, updated_at)
        SELECT (SELECT COALESCE(MAX(id), 0) FROM sessions) + ROW_NUMBER() OVER (ORDER BY id),
               title, day, state, carried_from, created_at, updated_at
        FROM dated;
    INSERT INTO session_pages (session_id, page_id)
        SELECT (SELECT COALESCE(MAX(id), 0) FROM sessions) - (SELECT COUNT(*) FROM dated)
               + ROW_NUMBER() OVER (ORDER BY id), id
        FROM dated;
    DROP TABLE dated;
    ALTER TABLE pages DROP COLUMN next_step_date;
    ALTER TABLE pages DROP COLUMN carried_from;
    UPDATE spaces SET color = (
        SELECT CASE COUNT(*) % 8 WHEN 0 THEN 'indigo' WHEN 1 THEN 'sky' WHEN 2 THEN 'teal' WHEN 3 THEN 'green'
               WHEN 4 THEN 'amber' WHEN 5 THEN 'orange' WHEN 6 THEN 'rose' ELSE 'violet' END
        FROM spaces o WHERE o.id < spaces.id)
     WHERE color IS NULL;
    "#,
    // v10 — reminders no longer start anything (sessions do): their answers are
    // "done" or "snoozed", and the bars started from them are gone.
    r#"
    UPDATE alert_log SET action = 'done' WHERE action IN ('started', 'stopped', 'finished');
    DELETE FROM settings WHERE key = 'focus_items';
    "#,
    // v11 — repeating sessions: a series holds what its sessions copy and the
    // weekdays they come back on (bit 0 is Monday). Its sessions are made ahead of
    // time, each for one day of the series (`series_day`), up to `filled_to`.
    r#"
    CREATE TABLE session_series (
        id           INTEGER PRIMARY KEY,
        title        TEXT    NOT NULL,
        start_time   TEXT,
        end_time     TEXT,
        color        TEXT,
        alert_start  INTEGER NOT NULL DEFAULT 0,
        alert_end    INTEGER NOT NULL DEFAULT 0,
        weekdays     INTEGER NOT NULL CHECK (weekdays BETWEEN 1 AND 127),
        first_day    TEXT    NOT NULL,
        last_day     TEXT,
        filled_to    TEXT    NOT NULL,
        source       TEXT    NOT NULL DEFAULT 'user',
        created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        CHECK ((start_time IS NULL) = (end_time IS NULL)),
        CHECK (last_day IS NULL OR last_day >= first_day)
    );

    CREATE TABLE series_pages (
        series_id  INTEGER NOT NULL REFERENCES session_series(id) ON DELETE CASCADE,
        page_id    INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
        position   INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (series_id, page_id)
    );

    ALTER TABLE sessions ADD COLUMN series_id INTEGER REFERENCES session_series(id) ON DELETE SET NULL;
    ALTER TABLE sessions ADD COLUMN series_day TEXT;
    CREATE UNIQUE INDEX idx_sessions_series ON sessions(series_id, series_day) WHERE series_id IS NOT NULL;
    "#,
    // v12 — a note's next step is its next session now: the field goes. Spaces
    // get an icon of their own.
    r#"
    ALTER TABLE pages DROP COLUMN next_step;
    ALTER TABLE spaces ADD COLUMN icon TEXT;
    "#,
    // v13 — a space says what it is for.
    r#"
    ALTER TABLE spaces ADD COLUMN description TEXT NOT NULL DEFAULT '';
    "#,
    // v14 — a session's end is its real end: "+15 min" moves it (within its day)
    // instead of adding minutes on the side, and only `extended` remembers it.
    r#"
    ALTER TABLE sessions ADD COLUMN extended INTEGER NOT NULL DEFAULT 0;
    UPDATE sessions SET
        extended = 1,
        end_time = CASE
            WHEN CAST(substr(end_time, 1, 2) AS INTEGER) * 60 + CAST(substr(end_time, 4, 2) AS INTEGER) + extra_min >= 1440
            THEN '23:59'
            ELSE strftime('%H:%M', '2000-01-01 ' || end_time, '+' || extra_min || ' minutes')
        END
    WHERE extra_min > 0 AND end_time IS NOT NULL;
    ALTER TABLE sessions DROP COLUMN extra_min;
    "#,
    // v15 — a note can be pinned to the sidebar, where pinned notes keep the order they were pinned in.
    r#"
    ALTER TABLE pages ADD COLUMN pin_position INTEGER;
    "#,
];

/// Brings the schema up to date, one version per transaction. The version is read
/// under the write lock, so two processes opening the database together (the app
/// and `--mcp`, after an update) never run the same step twice.
pub(crate) fn migrate(conn: &Connection) -> Result<(), String> {
    migrate_to(conn, MIGRATIONS.len())
}

fn migrate_to(conn: &Connection, target: usize) -> Result<(), String> {
    loop {
        let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate).map_err(err)?;
        let current = version(&tx)?;
        if current > MIGRATIONS.len() {
            return Err(format!(
                "This database comes from a newer vity (schema v{current}, this one knows v{}). Install the latest vity.",
                MIGRATIONS.len()
            ));
        }
        if current >= target {
            return Ok(());
        }
        let next = current + 1;
        tx.execute_batch(MIGRATIONS[current]).map_err(|e| format!("Migration v{next}: {e}"))?;
        tx.pragma_update(None, "user_version", next as i64).map_err(err)?;
        tx.commit().map_err(err)?;
    }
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

    #[cfg(windows)]
    #[test]
    fn a_file_is_found_where_it_really_is() {
        let path = std::env::temp_dir().join("vity-final-path-test.txt");
        std::fs::write(&path, "x").unwrap();
        let real = final_path(&std::fs::File::open(&path).unwrap()).unwrap();
        assert!(!real.to_string_lossy().starts_with(r"\\?\"), "no verbatim prefix: {real:?}");
        assert!(real.exists() && real.ends_with("vity-final-path-test.txt"), "{real:?}");
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn migrations_apply_and_seed_settings() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        let v: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap();
        assert_eq!(v as usize, MIGRATIONS.len());
        assert_eq!(get_setting(&conn, "hotkey").unwrap().as_deref(), Some(DEFAULT_HOTKEY));
        assert!(setting_enabled(&conn, "carry_over"));
        assert_eq!(get_setting(&conn, "locale").unwrap().as_deref(), Some("en"));
        // Running again is a no-op.
        migrate(&conn).unwrap();
    }

    #[test]
    fn a_database_from_a_newer_vity_is_refused_untouched() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        let newer = MIGRATIONS.len() + 1;
        conn.pragma_update(None, "user_version", newer as i64).unwrap();
        let e = migrate(&conn).unwrap_err();
        assert!(e.contains("newer vity"), "{e}");
        assert_eq!(version(&conn).unwrap(), newer);
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vity-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn two_processes_upgrading_together_both_succeed() {
        let dir = temp_dir("migrate-race");
        let path = dir.join("race.db");
        let opened = || {
            let c = Connection::open(&path).unwrap();
            c.pragma_update(None, "journal_mode", "WAL").unwrap();
            c.pragma_update(None, "busy_timeout", 5000).unwrap();
            c
        };
        migrate_to(&opened(), 1).unwrap();
        let racers: Vec<_> = (0..4)
            .map(|_| {
                let c = opened();
                std::thread::spawn(move || migrate(&c))
            })
            .collect();
        for r in racers {
            r.join().unwrap().unwrap();
        }
        assert_eq!(version(&opened()).unwrap(), MIGRATIONS.len());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_upgrade_keeps_a_copy_of_the_old_database() {
        let dir = temp_dir("migrate-copy");
        let conn = Connection::open(dir.join("old.db")).unwrap();
        migrate_to(&conn, 14).unwrap();
        conn.execute("INSERT INTO spaces (name) VALUES ('kept')", []).unwrap();
        save_copy(&conn, &dir.join("backups")).unwrap();
        migrate(&conn).unwrap();

        let stem = DB_FILE.trim_end_matches(".db");
        let copy = Connection::open(dir.join("backups").join(format!("{stem}-v14.db"))).unwrap();
        assert_eq!(version(&copy).unwrap(), 14);
        let name: String = copy.query_row("SELECT name FROM spaces", [], |r| r.get(0)).unwrap();
        assert_eq!(name, "kept");
        drop((conn, copy));
        let left: Vec<_> = std::fs::read_dir(dir.join("backups")).unwrap().collect();
        assert_eq!(left.len(), 1, "no .part file left");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn v14_folds_added_minutes_into_the_end() {
        let conn = Connection::open_in_memory().unwrap();
        migrate_to(&conn, 13).unwrap();
        conn.execute_batch(
            "INSERT INTO sessions (id, title, day, start_time, end_time, extra_min) VALUES
                (1, 'plain', '2026-11-27', '10:00', '11:00', 0),
                (2, 'pushed', '2026-11-27', '10:00', '11:00', 30),
                (3, 'past midnight', '2026-11-27', '23:00', '23:50', 25),
                (4, 'any time', '2026-11-27', NULL, NULL, 0);",
        )
        .unwrap();
        migrate_to(&conn, 14).unwrap();
        let rows: Vec<(i64, Option<String>, bool)> = conn
            .prepare("SELECT id, end_time, extended FROM sessions ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            rows,
            [
                (1, Some("11:00".into()), false),
                (2, Some("11:30".into()), true),
                (3, Some("23:59".into()), true),
                (4, None, false),
            ]
        );
    }

    #[test]
    fn v9_plans_dated_notes_with_sessions() {
        let conn = Connection::open_in_memory().unwrap();
        migrate_to(&conn, 8).unwrap();
        conn.execute_batch(
            "INSERT INTO spaces (id, name) VALUES (1, 'a'), (2, 'b');
             INSERT INTO sessions (id, title, day) VALUES (7, 'Already there', '2026-11-25');
             INSERT INTO pages (id, title, next_step_date, status, carried_from) VALUES
                (1, 'Open', '2026-11-26', NULL, '2026-11-20'),
                (2, 'Done', '2026-11-26', 'done', NULL),
                (3, ' ', '2026-11-27', NULL, NULL),
                (4, 'Undated', NULL, NULL, NULL);",
        )
        .unwrap();
        migrate(&conn).unwrap();
        let rows: Vec<(String, String, String, Option<String>, i64)> = conn
            .prepare(
                "SELECT s.title, s.day, s.state, s.carried_from, sp.page_id FROM sessions s
                 JOIN session_pages sp ON sp.session_id = s.id ORDER BY sp.page_id",
            )
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        let row = |t: &str, d: &str, s: &str, c: Option<&str>, p| {
            (t.to_string(), d.to_string(), s.to_string(), c.map(String::from), p)
        };
        assert_eq!(
            rows,
            [
                row("Open", "2026-11-26", "planned", Some("2026-11-20"), 1),
                row("Done", "2026-11-26", "done", None, 2),
                row("Untitled", "2026-11-27", "planned", None, 3),
            ]
        );
        let titles: Vec<String> = conn
            .prepare("SELECT title FROM sessions ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(titles, ["Already there", "Open", "Done", "Untitled"]);
        let colors: Vec<String> = conn
            .prepare("SELECT color FROM spaces ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(colors, ["indigo", "sky"]);
        assert!(conn.prepare("SELECT next_step_date FROM pages").is_err(), "the column is gone");
    }

    #[test]
    fn v6_turns_tasks_into_dated_notes() {
        let conn = Connection::open_in_memory().unwrap();
        migrate_to(&conn, 5).unwrap();
        conn.execute_batch(
            "INSERT INTO pages (id, title) VALUES (1, 'with page');
             INSERT INTO tasks (title, date, done, page_id, carried_from) VALUES
                ('with page', '2026-11-26', 0, 1, '2026-11-20'),
                ('no page', '2026-11-27', 1, NULL, NULL);",
        )
        .unwrap();
        migrate_to(&conn, 6).unwrap();

        let row = |title: &str| {
            conn.query_row(
                "SELECT next_step_date, carried_from, status FROM pages WHERE title = ?1",
                params![title],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, Option<String>>(2)?)),
            )
            .unwrap()
        };
        assert_eq!(row("with page"), ("2026-11-26".into(), Some("2026-11-20".into()), None));
        assert_eq!(row("no page"), ("2026-11-27".into(), None, Some("done".into())));
        let tasks: i64 = conn
            .query_row("SELECT count(*) FROM sqlite_master WHERE name = 'tasks'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(tasks, 0);
        assert!(setting_enabled(&conn, "carry_over"));
    }
}
