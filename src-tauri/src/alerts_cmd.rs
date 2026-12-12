//! Tauri commands for alerts. Every change re-syncs the alert windows right away.

use tauri::{AppHandle, Emitter, State};

use crate::alerts::{self, Alert, AlertInput, DayMark, LogEntry};
use crate::notes::Result;
use crate::{Db, alert_window, window};

fn with<T>(db: &State<Db>, f: impl FnOnce(&rusqlite::Connection) -> Result<T>) -> Result<T> {
    let conn = db.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    f(&conn)
}

/// Alerts to come, soonest first, a page at a time.
#[tauri::command]
pub fn alerts_list(db: State<Db>, limit: Option<i64>, offset: Option<i64>) -> Result<Vec<Alert>> {
    with(&db, |c| alerts::list_upcoming(c, limit.unwrap_or(-1), offset.unwrap_or(0)))
}

#[tauri::command]
pub fn alerts_recent(db: State<Db>, limit: Option<i64>) -> Result<Vec<LogEntry>> {
    with(&db, |c| alerts::list_recent(c, limit.unwrap_or(5).clamp(1, 50)))
}

/// The reminders of a stretch of days: done then, or still to come then.
#[tauri::command]
pub fn alerts_between(db: State<Db>, from: String, to: String) -> Result<Vec<DayMark>> {
    with(&db, |c| alerts::marks_between(c, &from, &to))
}

#[tauri::command]
pub fn alerts_fired(db: State<Db>) -> Result<Vec<Alert>> {
    with(&db, alerts::list_fired)
}

#[tauri::command]
pub fn alert_create(app: AppHandle, db: State<Db>, input: AlertInput) -> Result<Alert> {
    let a = with(&db, |c| alerts::create(c, &input, "user"))?;
    alert_window::resync(&app);
    Ok(a)
}

#[tauri::command]
pub fn alert_update(app: AppHandle, db: State<Db>, id: i64, input: AlertInput) -> Result<Alert> {
    let a = with(&db, |c| alerts::update(c, id, &input))?;
    alert_window::resync(&app);
    Ok(a)
}

#[tauri::command]
pub fn alert_delete(app: AppHandle, db: State<Db>, id: i64) -> Result<()> {
    with(&db, |c| alerts::delete(c, id))?;
    alert_window::resync(&app);
    Ok(())
}

/// "Done", from the alert screen or the reminder card.
#[tauri::command]
pub fn alert_done(app: AppHandle, db: State<Db>, id: i64) -> Result<Alert> {
    let a = with(&db, |c| alerts::done(c, id, &alerts::local_now()))?;
    alert_window::resync(&app);
    Ok(a)
}

#[tauri::command]
pub fn alert_snooze(app: AppHandle, db: State<Db>, id: i64, minutes: i64) -> Result<Alert> {
    let a = with(&db, |c| alerts::snooze(c, id, minutes, &alerts::local_now()))?;
    alert_window::resync(&app);
    Ok(a)
}

/// Shows the main window on a note (from an alert linked to it).
#[tauri::command]
pub fn open_page(app: AppHandle, id: i64) {
    window::show(&app);
    let _ = app.emit_to(window::MAIN, "navigate", format!("page:{id}"));
}

/// Shows the main window on Today (from the bar).
#[tauri::command]
pub fn open_today(app: AppHandle) {
    window::show(&app);
    let _ = app.emit_to(window::MAIN, "navigate", "today");
}
