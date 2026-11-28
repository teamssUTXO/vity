//! Tauri commands for sessions. Each change tells every window and re-syncs the
//! alert screen, since a session may start or stop ringing.

use tauri::{AppHandle, Emitter, State};

use crate::alerts::local_now;
use crate::notes::Result;
use crate::series::{self, Repeat};
use crate::sessions::{self, Session, SessionInput};
use crate::{Db, alert_window, db};

/// Sent to every window when sessions change (by the user or by the clock).
pub const CHANGED: &str = "sessions-changed";

fn with<T>(db: &State<Db>, f: impl FnOnce(&rusqlite::Connection) -> Result<T>) -> Result<T> {
    let conn = db.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    f(&conn)
}

/// Runs a change, then lets the windows know.
fn change<T>(app: &AppHandle, db: &State<Db>, f: impl FnOnce(&rusqlite::Connection, &str) -> Result<T>) -> Result<T> {
    let out = with(db, |c| f(c, &local_now()))?;
    let _ = app.emit(CHANGED, ());
    alert_window::resync(app);
    Ok(out)
}

/// Repeating sessions up to `to` are made first, so they show.
#[tauri::command]
pub fn sessions_list(db: State<Db>, from: String, to: String) -> Result<Vec<Session>> {
    with(&db, |c| {
        series::fill_for(c, &to, &local_now())?;
        sessions::list_range(c, &from, &to)
    })
}

#[tauri::command]
pub fn session_get(db: State<Db>, id: i64) -> Result<Session> {
    with(&db, |c| sessions::get(c, id))
}

/// Sessions carrying a note, latest first.
#[tauri::command]
pub fn sessions_for_page(db: State<Db>, page_id: i64) -> Result<Vec<Session>> {
    with(&db, |c| sessions::list_for_page(c, page_id))
}

/// The session running or on a break, if any.
#[tauri::command]
pub fn session_active(db: State<Db>) -> Result<Option<Session>> {
    with(&db, sessions::active)
}

/// Sessions ringing now: their start, their end, or a break running long.
#[tauri::command]
pub fn sessions_ringing(db: State<Db>) -> Result<Vec<Session>> {
    with(&db, |c| sessions::ringing(c, &local_now()))
}

/// With `repeat`, starts a series and returns its first session.
#[tauri::command]
pub fn session_create(app: AppHandle, db: State<Db>, input: SessionInput, repeat: Option<Repeat>) -> Result<Session> {
    change(&app, &db, |c, now| match &repeat {
        Some(r) => series::create(c, &input, r, "user", now),
        None => sessions::create(c, &input, "user"),
    })
}

/// Changes this session only, even in a series.
#[tauri::command]
pub fn session_update(app: AppHandle, db: State<Db>, id: i64, input: SessionInput) -> Result<Session> {
    change(&app, &db, |c, _| sessions::update(c, id, &input))
}

/// Changes this session and its series from it on (see `series::update_following`).
#[tauri::command]
pub fn session_update_following(
    app: AppHandle,
    db: State<Db>,
    id: i64,
    input: SessionInput,
    repeat: Option<Repeat>,
) -> Result<Session> {
    change(&app, &db, |c, now| series::update_following(c, id, &input, repeat.as_ref(), now))
}

/// With `following`, its series ends before it.
#[tauri::command]
pub fn session_delete(app: AppHandle, db: State<Db>, id: i64, following: Option<bool>) -> Result<()> {
    change(&app, &db, |c, _| series::delete(c, id, following.unwrap_or(false)))
}

/// Starts it now; a session for the day without times runs `until` (`HH:MM`).
#[tauri::command]
pub fn session_start(app: AppHandle, db: State<Db>, id: i64, until: Option<String>) -> Result<Session> {
    change(&app, &db, |c, now| sessions::start(c, id, until.as_deref(), now))
}

#[tauri::command]
pub fn session_pause(app: AppHandle, db: State<Db>, id: i64) -> Result<Session> {
    change(&app, &db, |c, now| sessions::pause(c, id, now))
}

#[tauri::command]
pub fn session_resume(app: AppHandle, db: State<Db>, id: i64) -> Result<Session> {
    change(&app, &db, |c, now| sessions::resume(c, id, now))
}

/// Ends it now: `done` when finished, otherwise stopped.
#[tauri::command]
pub fn session_finish(app: AppHandle, db: State<Db>, id: i64, done: bool) -> Result<Session> {
    change(&app, &db, |c, now| sessions::finish(c, id, done, now))
}

#[tauri::command]
pub fn session_extend(app: AppHandle, db: State<Db>, id: i64, minutes: i64) -> Result<Session> {
    change(&app, &db, |c, now| sessions::extend(c, id, minutes, now))
}

#[tauri::command]
pub fn session_snooze(app: AppHandle, db: State<Db>, id: i64, minutes: i64) -> Result<Session> {
    change(&app, &db, |c, now| sessions::snooze(c, id, minutes, now))
}

/// "Not today": returns the copy planned for the next day.
#[tauri::command]
pub fn session_skip(app: AppHandle, db: State<Db>, id: i64) -> Result<Session> {
    change(&app, &db, |c, now| sessions::skip(c, id, now))
}

/// Plans it at another time; returns the session now planned (itself, or a copy).
#[tauri::command]
pub fn session_reschedule(
    app: AppHandle,
    db: State<Db>,
    id: i64,
    day: String,
    start: Option<String>,
    end: Option<String>,
) -> Result<Session> {
    change(&app, &db, |c, now| sessions::reschedule(c, id, &day, start.as_deref(), end.as_deref(), now))
}

#[tauri::command]
pub fn carry_over_get(db: State<Db>) -> Result<bool> {
    with(&db, |c| Ok(db::setting_enabled(c, sessions::CARRY_OVER_KEY)))
}

/// Turning it on moves past sessions for the day to today right away.
#[tauri::command]
pub fn carry_over_set(app: AppHandle, db: State<Db>, enabled: bool) -> Result<bool> {
    change(&app, &db, |c, now| {
        db::set_setting(c, sessions::CARRY_OVER_KEY, if enabled { "1" } else { "0" })?;
        sessions::tick(c, now, enabled)?;
        Ok(enabled)
    })
}

#[tauri::command]
pub fn pause_reminder_get(db: State<Db>) -> Result<i64> {
    with(&db, |c| Ok(sessions::pause_reminder(c)))
}

#[tauri::command]
pub fn pause_reminder_set(app: AppHandle, db: State<Db>, minutes: i64) -> Result<i64> {
    change(&app, &db, |c, _| sessions::set_pause_reminder(c, minutes))
}
