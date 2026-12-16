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

/// Names another data folder, for a debug build only: the end-to-end tests run on a
/// fresh one, and a developer may keep theirs out of AppData.
const DATA_DIR_VAR: &str = "VITY_DATA_DIR";

/// The one folder holding vity's data (database, images, backups), app and `--mcp`
/// alike: `%APPDATA%\vity`, or the folder `VITY_DATA_DIR` names. Created on demand.
pub fn data_dir() -> Result<PathBuf, String> {
    let dir = match chosen_dir(std::env::var_os(DATA_DIR_VAR).as_deref(), cfg!(debug_assertions))? {
        Some(dir) => dir,
        None => dirs::data_dir().ok_or("AppData folder not found")?.join("vity"),
    };
    std::fs::create_dir_all(&dir).map_err(|e| format!("Creating {}: {e}", dir.display()))?;
    Ok(dir)
}

/// The folder `VITY_DATA_DIR` names, heeded by a debug build only. A full path: a
/// relative one would follow whatever folder the app was started from.
fn chosen_dir(var: Option<&std::ffi::OsStr>, debug: bool) -> Result<Option<PathBuf>, String> {
    match var {
        Some(path) if debug => match std::path::Path::new(path) {
            p if p.is_absolute() => Ok(Some(p.to_path_buf())),
            p => Err(format!("{DATA_DIR_VAR} must be a full path, not \"{}\"", p.display())),
        },
        _ => Ok(None),
    }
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
/// `backups\vity-v1.db`, one per version left behind. No copy, no upgrade.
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
const MIGRATIONS: &[&str] = &[include_str!("../migrations/0001_schema.sql")];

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
    use std::ffi::OsStr;

    #[test]
    fn the_data_folder_variable_is_a_full_path_heeded_by_debug_builds_only() {
        let full = if cfg!(windows) { r"C:\vity data" } else { "/vity data" };
        assert_eq!(chosen_dir(Some(OsStr::new(full)), true), Ok(Some(PathBuf::from(full))));
        assert_eq!(chosen_dir(None, true), Ok(None));
        assert_eq!(chosen_dir(Some(OsStr::new(full)), false), Ok(None));
        assert_eq!(chosen_dir(Some(OsStr::new("data")), false), Ok(None));
        for bad in ["data", "", r"\data"] {
            assert!(chosen_dir(Some(OsStr::new(bad)), true).is_err(), "{bad:?}");
        }
    }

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
        // A database left behind by an update: here, one from before the first schema.
        conn.execute_batch("CREATE TABLE spaces (name TEXT); INSERT INTO spaces (name) VALUES ('kept');").unwrap();
        save_copy(&conn, &dir.join("backups")).unwrap();

        let stem = DB_FILE.trim_end_matches(".db");
        let copy = Connection::open(dir.join("backups").join(format!("{stem}-v0.db"))).unwrap();
        assert_eq!(version(&copy).unwrap(), 0);
        let name: String = copy.query_row("SELECT name FROM spaces", [], |r| r.get(0)).unwrap();
        assert_eq!(name, "kept");
        drop((conn, copy));
        let left: Vec<_> = std::fs::read_dir(dir.join("backups")).unwrap().collect();
        assert_eq!(left.len(), 1, "no .part file left");
        std::fs::remove_dir_all(&dir).unwrap();
    }

}
