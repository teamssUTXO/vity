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
    Ok(shown(&db_path()?))
}

/// Where a file of vity's folder really is, for another program to open it (see above).
pub fn shown(path: &std::path::Path) -> PathBuf {
    #[cfg(windows)]
    if let Some(real) = std::fs::File::open(path).ok().and_then(|f| final_path(&f)) {
        return real;
    }
    path.to_path_buf()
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

/// Runs `f` all or nothing: a write in several steps that fails halfway leaves
/// nothing behind. A savepoint, so it also nests inside a transaction.
pub fn atomic<T>(conn: &Connection, f: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    conn.execute_batch("SAVEPOINT atomic").map_err(err)?;
    match f() {
        Ok(out) => conn.execute_batch("RELEASE atomic").map(|_| out).map_err(err),
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK TO atomic; RELEASE atomic");
            Err(e)
        }
    }
}

fn version(conn: &Connection) -> Result<usize, String> {
    conn.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
        .map(|v| v as usize)
        .map_err(err)
}

fn err(e: rusqlite::Error) -> String {
    e.to_string()
}

/// One file per version in `migrations/`, applied in order: `PRAGMA user_version`
/// counts the ones a database has had. A new one is a new file and a line here.
const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/0001_base_schema.sql"),
    include_str!("../migrations/0002_ui_language.sql"),
    include_str!("../migrations/0003_page_search.sql"),
    include_str!("../migrations/0004_one_page_kind.sql"),
    include_str!("../migrations/0005_done_tasks_status.sql"),
    include_str!("../migrations/0006_tasks_become_notes.sql"),
    include_str!("../migrations/0007_alert_log.sql"),
    include_str!("../migrations/0008_sessions.sql"),
    include_str!("../migrations/0009_notes_planned_by_sessions.sql"),
    include_str!("../migrations/0010_reminders_start_nothing.sql"),
    include_str!("../migrations/0011_repeating_sessions.sql"),
    include_str!("../migrations/0012_drop_next_step.sql"),
    include_str!("../migrations/0013_space_description.sql"),
    include_str!("../migrations/0014_session_real_end.sql"),
    include_str!("../migrations/0015_pinned_notes.sql"),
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
    fn every_migration_file_is_applied_in_its_place() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("migrations");
        let mut names: Vec<String> =
            std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into()).collect();
        names.sort();
        assert_eq!(names.len(), MIGRATIONS.len(), "every file in migrations/ needs its line in MIGRATIONS: {names:?}");
        for (i, name) in names.iter().enumerate() {
            assert!(name.starts_with(&format!("{:04}_", i + 1)) && name.ends_with(".sql"), "{name} is not number {}", i + 1);
            assert_eq!(std::fs::read_to_string(dir.join(name)).unwrap(), MIGRATIONS[i], "{name} is not line {} of MIGRATIONS", i + 1);
        }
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
