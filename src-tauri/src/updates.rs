//! Updates: whether vity looks for a new version by itself, and showing the window
//! of the vity an update restarts. The check and the install are the updater
//! plugin's, driven by the page (src/lib/updates.ts).

use rusqlite::Connection;
use tauri::State;

use crate::Db;
use crate::db;
use crate::notes::Result;

/// Setting: look for a new version at launch and every few hours (on unless turned off).
pub const CHECK_KEY: &str = "check_updates";
/// Set while an update installs. The installer restarts vity with the arguments it
/// had, `--hidden` when it started at login: this one shows the window anyway.
const SHOW_NEXT_KEY: &str = "show_after_update";

pub fn check_enabled(conn: &Connection) -> bool {
    !matches!(db::get_setting(conn, CHECK_KEY), Ok(Some(v)) if v == "0")
}

pub fn set_check(conn: &Connection, enabled: bool) -> Result<bool> {
    db::set_setting(conn, CHECK_KEY, if enabled { "1" } else { "0" })?;
    Ok(enabled)
}

/// Whether this start follows an update; asked once, at start.
pub fn take_show_next(conn: &Connection) -> bool {
    let show = db::setting_enabled(conn, SHOW_NEXT_KEY);
    if show {
        let _ = db::set_setting(conn, SHOW_NEXT_KEY, "0");
    }
    show
}

fn with<T>(db: &State<Db>, f: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
    let conn = db.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    f(&conn)
}

#[tauri::command]
pub fn updates_check_get(db: State<Db>) -> Result<bool> {
    with(&db, |c| Ok(check_enabled(c)))
}

#[tauri::command]
pub fn updates_check_set(db: State<Db>, enabled: bool) -> Result<bool> {
    with(&db, |c| set_check(c, enabled))
}

/// Called just before an update installs (`true`), and again if it fails (`false`).
#[tauri::command]
pub fn updates_show_next(db: State<Db>, show: bool) -> Result<()> {
    with(&db, |c| db::set_setting(c, SHOW_NEXT_KEY, if show { "1" } else { "0" }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn looking_for_new_versions_is_on_until_turned_off() {
        let c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        assert!(check_enabled(&c), "on in a new database");
        assert!(!set_check(&c, false).unwrap());
        assert!(!check_enabled(&c));
        assert!(set_check(&c, true).unwrap());
        assert!(check_enabled(&c));
    }

    #[test]
    fn the_start_after_an_update_shows_the_window_once() {
        let c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        assert!(!take_show_next(&c), "an ordinary start");
        db::set_setting(&c, SHOW_NEXT_KEY, "1").unwrap();
        assert!(take_show_next(&c), "the start after the update");
        assert!(!take_show_next(&c), "and only that one");
    }
}
