//! Tauri commands for alerts. Every change re-syncs the alert windows right away.

use tauri::{AppHandle, Emitter, State};

use crate::alerts::{self, Alert, AlertInput, Answer, LogEntry};
use crate::notes::Result;
use crate::focus::{self, FocusItem};
use crate::{Db, alert_window, db, focus_window, window};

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

/// Sent to every window when "in progress" items change.
const FOCUS_CHANGED: &str = "focus-changed";

#[tauri::command]
pub fn focus_list(db: State<Db>) -> Result<Vec<FocusItem>> {
    with(&db, focus::list)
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

/// "Start" or "Done", from the alert screen or Today. Starting puts the item "in
/// progress" (shown on Today) and opens its small bar, unless the bar is turned off
/// in settings: then `open_note` opens the linked note instead.
#[tauri::command]
pub fn alert_answer(app: AppHandle, db: State<Db>, id: i64, answer: Answer, open_note: Option<bool>) -> Result<Alert> {
    let (a, page) = with(&db, |c| alerts::answer(c, id, answer, &alerts::local_now()))?;
    alert_window::resync(&app);
    if answer == Answer::Start {
        let (item, slot, popup, position) = with(&db, |c| {
            let item = FocusItem {
                alert_id: a.id,
                message: a.message.clone(),
                page_id: page,
                page_title: a.page_title.clone(),
                started_at: alerts::local_now(),
            };
            focus::add(c, item.clone())?;
            Ok((item, focus::list(c)?.len() - 1, focus::popup_enabled(c), focus::position(c)))
        })?;
        let _ = app.emit(FOCUS_CHANGED, ());
        if popup {
            // Not on the main thread: creating a window there deadlocks on Windows.
            let app = app.clone();
            std::thread::spawn(move || focus_window::open(&app, &item, &position, slot));
        } else if let (Some(page), true) = (page, open_note.unwrap_or(true)) {
            open_page(app, page);
        }
    }
    Ok(a)
}

#[tauri::command]
pub fn focus_get(db: State<Db>, alert_id: i64) -> Result<Option<FocusItem>> {
    with(&db, |c| focus::get(c, alert_id))
}

/// Closes an "in progress" window; `done` also marks its note done.
#[tauri::command]
pub fn focus_close(app: AppHandle, db: State<Db>, alert_id: i64, done: bool) -> Result<()> {
    with(&db, |c| {
        alerts::log_end(c, alert_id, done, &alerts::local_now())?;
        let item = focus::remove(c, alert_id)?;
        if let (true, Some(pid)) = (done, item.and_then(|i| i.page_id)) {
            let patch = crate::notes::PagePatch { status: Some("done".into()), ..Default::default() };
            // The note may have been deleted since: closing still works.
            let _ = crate::notes::update_page(c, pid, &patch);
        }
        Ok(())
    })?;
    focus_window::close(&app, alert_id);
    let _ = app.emit(FOCUS_CHANGED, ());
    Ok(())
}

#[tauri::command]
pub fn start_popup_get(db: State<Db>) -> Result<bool> {
    with(&db, |c| Ok(focus::popup_enabled(c)))
}

/// Turning the bar off closes the open ones; turning it on shows them again.
#[tauri::command]
pub fn start_popup_set(app: AppHandle, db: State<Db>, enabled: bool) -> Result<bool> {
    let (items, position) = with(&db, |c| {
        db::set_setting(c, focus::POPUP_KEY, if enabled { "1" } else { "0" })?;
        Ok((focus::list(c)?, focus::position(c)))
    })?;
    if enabled {
        focus_window::restore(&app, items, position);
    } else {
        focus_window::close_all(&app);
    }
    Ok(enabled)
}

#[tauri::command]
pub fn focus_position_get(db: State<Db>) -> Result<String> {
    with(&db, |c| Ok(focus::position(c)))
}

/// Saves where the bars appear, and moves the open ones there.
#[tauri::command]
pub fn focus_position_set(app: AppHandle, db: State<Db>, position: String) -> Result<String> {
    let (saved, items) = with(&db, |c| Ok((focus::set_position(c, &position)?, focus::list(c)?)))?;
    focus_window::replace_all(&app, &items, &saved);
    Ok(saved)
}

/// Hovered, a bar widens from its timer to the full bar; it shrinks back after.
#[tauri::command]
pub fn focus_expand(app: AppHandle, alert_id: i64, open: bool) -> String {
    focus_window::expand(&app, alert_id, open)
}

/// Called by a bar after it was dragged: keeps it out of the taskbar.
#[tauri::command]
pub fn focus_fit(app: AppHandle, alert_id: i64) {
    focus_window::fit(&app, alert_id);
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
