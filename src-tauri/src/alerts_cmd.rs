//! Tauri commands for alerts. Every change re-syncs the alert windows right away.

use tauri::{AppHandle, Emitter, State};

use crate::alerts::{self, Alert, AlertInput, Answer};
use crate::notes::Result;
use crate::focus::{self, FocusItem};
use crate::{Db, alert_window, db, focus_window, window};

fn with<T>(db: &State<Db>, f: impl FnOnce(&rusqlite::Connection) -> Result<T>) -> Result<T> {
    let conn = db.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    f(&conn)
}

#[tauri::command]
pub fn alerts_list(db: State<Db>) -> Result<Vec<Alert>> {
    with(&db, alerts::list_upcoming)
}

#[tauri::command]
pub fn alerts_recent(db: State<Db>) -> Result<Vec<Alert>> {
    with(&db, |c| alerts::list_recent(c, 8))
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

/// "Start" or "Done" from the alert screen. Starting shows the small "in progress"
/// window (unless turned off in settings, then it opens the linked note instead).
#[tauri::command]
pub fn alert_answer(app: AppHandle, db: State<Db>, id: i64, answer: Answer) -> Result<Alert> {
    let (a, page) = with(&db, |c| alerts::answer(c, id, answer, &alerts::local_now()))?;
    alert_window::resync(&app);
    if answer == Answer::Start {
        let started = with(&db, |c| {
            if !focus::popup_enabled(c) {
                return Ok(None);
            }
            let item = FocusItem {
                alert_id: a.id,
                message: a.message.clone(),
                page_id: page,
                page_title: a.page_title.clone(),
                started_at: alerts::local_now(),
            };
            focus::add(c, item.clone())?;
            Ok(Some((item, focus::list(c)?.len() - 1)))
        })?;
        match (started, page) {
            (Some((item, slot)), _) => {
                // Not on the main thread: creating a window there deadlocks on Windows.
                let _ = app.emit(FOCUS_CHANGED, ());
                let app = app.clone();
                std::thread::spawn(move || focus_window::open(&app, &item, slot));
            }
            (None, Some(page)) => open_page(app, page),
            (None, None) => {}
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

#[tauri::command]
pub fn start_popup_set(db: State<Db>, enabled: bool) -> Result<bool> {
    with(&db, |c| db::set_setting(c, focus::POPUP_KEY, if enabled { "1" } else { "0" }).map(|_| enabled))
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
