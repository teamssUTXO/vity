//! The "in progress" bar's settings, and its commands: whether it shows while a
//! session runs, and where on screen it appears. The bar itself follows the session
//! in progress (see `bar_window`).

use rusqlite::Connection;
use tauri::{AppHandle, State};

use crate::db;
use crate::notes::Result;
use crate::{Db, alert_window, bar_window};

/// Setting: show the bar while a session runs (on unless turned off). Without it,
/// time is still counted.
pub const ENABLED_KEY: &str = "start_popup";
/// Setting: the screen corner (or top center) where the bar appears.
pub const POSITION_KEY: &str = "focus_position";
pub const POSITIONS: [&str; 5] = ["top-center", "top-left", "top-right", "bottom-left", "bottom-right"];

pub fn enabled(conn: &Connection) -> bool {
    !matches!(db::get_setting(conn, ENABLED_KEY), Ok(Some(v)) if v == "0")
}

pub fn position(conn: &Connection) -> String {
    match db::get_setting(conn, POSITION_KEY) {
        Ok(Some(v)) if POSITIONS.contains(&v.as_str()) => v,
        _ => POSITIONS[0].to_string(),
    }
}

pub fn set_position(conn: &Connection, value: &str) -> Result<String> {
    if !POSITIONS.contains(&value) {
        return Err(format!("Unknown position {value}"));
    }
    db::set_setting(conn, POSITION_KEY, value)?;
    Ok(value.to_string())
}

fn with<T>(db: &State<Db>, f: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
    let conn = db.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    f(&conn)
}

#[tauri::command]
pub fn bar_enabled_get(db: State<Db>) -> Result<bool> {
    with(&db, |c| Ok(enabled(c)))
}

/// Turning it off closes the bar; on, it comes back with the session in progress.
#[tauri::command]
pub fn bar_enabled_set(app: AppHandle, db: State<Db>, enabled: bool) -> Result<bool> {
    with(&db, |c| db::set_setting(c, ENABLED_KEY, if enabled { "1" } else { "0" }))?;
    alert_window::resync(&app);
    Ok(enabled)
}

#[tauri::command]
pub fn bar_position_get(db: State<Db>) -> Result<String> {
    with(&db, |c| Ok(position(c)))
}

/// Saves where the bar appears, and moves it there.
#[tauri::command]
pub fn bar_position_set(app: AppHandle, db: State<Db>, position: String) -> Result<String> {
    let saved = with(&db, |c| set_position(c, &position))?;
    bar_window::place_at(&app, &saved);
    Ok(saved)
}

/// Which side of the screen the bar sits on: it grows from there.
#[tauri::command]
pub fn bar_side(app: AppHandle) -> &'static str {
    bar_window::side(&app)
}

/// Called by the bar after it was dragged: keeps it out of the taskbar.
#[tauri::command]
pub fn bar_fit(app: AppHandle) {
    bar_window::fit(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_default_and_validate() {
        let c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        assert!(enabled(&c), "on by default");
        db::set_setting(&c, ENABLED_KEY, "0").unwrap();
        assert!(!enabled(&c));
        assert_eq!(position(&c), "top-center");
        assert_eq!(set_position(&c, "bottom-right").unwrap(), "bottom-right");
        assert!(set_position(&c, "middle").is_err());
        assert_eq!(position(&c), "bottom-right");
    }
}
