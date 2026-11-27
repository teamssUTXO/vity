//! Tauri commands for alerts. Every change re-syncs the alert windows right away.

use tauri::{AppHandle, Emitter, State};

use crate::alerts::{self, Alert, AlertInput, Answer};
use crate::notes::Result;
use crate::{Db, alert_window, window};

fn with<T>(db: &State<Db>, f: impl FnOnce(&rusqlite::Connection) -> Result<T>) -> Result<T> {
    let conn = db.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    f(&conn)
}

#[tauri::command]
pub fn alerts_list(db: State<Db>) -> Result<Vec<Alert>> {
    with(&db, alerts::list_upcoming)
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

/// "Start" or "Done" from the alert screen. Starting opens the linked note.
#[tauri::command]
pub fn alert_answer(app: AppHandle, db: State<Db>, id: i64, answer: Answer) -> Result<Alert> {
    let (a, page) = with(&db, |c| alerts::answer(c, id, answer, &alerts::local_now()))?;
    alert_window::resync(&app);
    if let (Answer::Start, Some(page)) = (answer, page) {
        open_page(app, page);
    }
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
