//! The clock, and what it puts on screen. Every second it moves sessions along,
//! fires due reminders, then shows what rings:
//! - a session (its start, its end, a break running long) or an important reminder:
//!   full screen on every screen, on top of everything, with every other call of
//!   the moment on the same screen (one screen, one sound);
//! - otherwise, reminders: a card in the corner of the primary screen.
//!
//! It also opens the "in progress" bar while a session runs (see `bar_window`), and
//! notices what an AI wrote over `vity --mcp`: every window then reads its data again.
//!
//! Each of these windows opens hidden and shows once its page is drawn
//! (`window_ready`), so it never flashes blank. The primary screen's full-screen
//! window stays loaded and hidden between calls: there, a call shows at once.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::time::{Duration, Instant};

use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::{Db, alerts, bar, bar_window, db, notes, sessions, sessions_cmd};

/// Full-screen windows are labelled "alert-0" (primary screen, plays the sound), "alert-1"…
pub const PREFIX: &str = "alert-";
const PRIMARY: &str = "alert-0";
/// The corner card for reminders.
const CARD: &str = "reminder";
const CARD_W: f64 = 360.0;
const CARD_H: f64 = 176.0;
const CARD_MARGIN: f64 = 16.0;
/// Sent to every window when what rings changes.
pub const CHANGED: &str = "alerts-changed";

/// What rang at the last sync (one key per call), to notice new ones.
static SHOWN: Mutex<Vec<String>> = Mutex::new(Vec::new());
/// Whether calls take the whole screen right now.
static FULL: AtomicBool = AtomicBool::new(false);
/// SQLite's count of writes made by other connections (an AI over MCP), as last seen.
static OUTSIDE: AtomicI64 = AtomicI64::new(-1);
/// When the clock last ran (local time, and UTC to measure a gap whatever the
/// clock changes do), and when that was last saved.
static ALIVE: Mutex<Option<(String, chrono::DateTime<chrono::Utc>, Instant)>> = Mutex::new(None);
/// Saved while a session runs, so time spent shut down is not counted as worked:
/// `<local time>|<UTC, RFC 3339>` (a local time alone from an older vity).
const ALIVE_KEY: &str = "alive_at";
/// How often it is saved: a session shut down counts this much at most past it.
const ALIVE_SAVE: Duration = Duration::from_secs(30);
/// A window whose page has not said it is drawn by then shows anyway: a slow
/// page never hides a call.
const READY_WAIT: Duration = Duration::from_secs(2);

/// Checks the clock every second. What rang when vity closed comes back.
pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || loop {
        sync(&app);
        std::thread::sleep(Duration::from_secs(1));
    });
}

/// `sync` from a command. Commands without `async` run on the main thread, where
/// creating a window would wait for the main thread itself (a deadlock on Windows).
pub fn resync(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || sync(&app));
}

/// What the clock found: the calls on screen, and how to show them.
struct Now {
    calls: Vec<String>,
    full: bool,
    bar: Option<String>,
}

fn read(app: &AppHandle) -> Option<Now> {
    let db = app.state::<Db>();
    let conn = db.0.lock().ok()?;
    let now = alerts::local_now();
    // Written from outside (`vity --mcp`): every window reads its data again.
    if let Ok(v) = conn.pragma_query_value(None, "data_version", |r| r.get::<_, i64>(0)) {
        let seen = OUTSIDE.swap(v, Ordering::SeqCst);
        if seen != -1 && seen != v {
            let _ = app.emit(sessions_cmd::CHANGED, ());
            let _ = app.emit(CHANGED, ());
        }
    }
    if came_back(&conn, &now) {
        let _ = app.emit(sessions_cmd::CHANGED, ());
    }
    match sessions::tick(&conn, &now, db::setting_enabled(&conn, sessions::CARRY_OVER_KEY)) {
        Ok(true) => {
            let _ = app.emit(sessions_cmd::CHANGED, ());
        }
        Ok(false) => {}
        Err(e) => eprintln!("[vity] sessions: {e}"),
    }
    // Once a day, from the first tick on: the pages left in the trash too long go for good.
    match notes::sweep_trash(&conn, chrono::Utc::now()) {
        Ok(0) => {}
        Ok(_) => {
            crate::images::clean(&conn);
            let _ = app.emit(sessions_cmd::CHANGED, ());
        }
        Err(e) => eprintln!("[vity] trash: {e}"),
    }
    if let Err(e) = alerts::fire_due(&conn, &now) {
        eprintln!("[vity] alerts: {e}");
    }
    let ringing = sessions::ringing(&conn, &now).unwrap_or_default();
    let fired = alerts::list_fired(&conn).unwrap_or_default();
    let full = !ringing.is_empty() || fired.iter().any(|a| a.important);
    // A call put off and back is a new call: its key carries when it rang.
    let calls = ringing
        .iter()
        .map(|s| format!("s{}@{}", s.id, s.call_at.as_deref().unwrap_or("")))
        .chain(fired.iter().map(|a| format!("r{}@{}", a.id, a.updated_at)))
        .collect();
    let running = sessions::active(&conn).ok().flatten().is_some();
    let bar = (running && bar::enabled(&conn)).then(|| bar::position(&conn));
    Some(Now { calls, full, bar })
}

/// The clock runs every second: a longer gap means the computer slept, or was off
/// (vity closed), since it last ran. The session in progress then stops counting
/// from that moment (see `sessions::came_back`). The time is kept in memory and,
/// while a session runs, saved now and then: what a shutdown leaves behind.
fn came_back(conn: &rusqlite::Connection, now: &str) -> bool {
    let utc = chrono::Utc::now();
    let mut alive = ALIVE.lock().unwrap();
    // The last tick, in local time (when the session stopped counting) and in UTC
    // (how long ago, whatever the clock changes did in between).
    let since = match alive.as_ref() {
        Some((last, last_utc, _)) => Some((last.clone(), Some(*last_utc))),
        None => db::get_setting(conn, ALIVE_KEY).ok().flatten().map(|v| read_alive(&v)),
    };
    let changed = since.is_some_and(|(since, since_utc)| {
        let away = match since_utc {
            Some(at) => utc - at,
            // Saved by an older vity: local times only.
            None => sessions::parse_now(now).and_then(|n| Ok(n - sessions::parse_now(&since)?)).unwrap_or_default(),
        };
        sessions::came_back(conn, &since, now, away).unwrap_or_else(|e| {
            eprintln!("[vity] sessions: {e}");
            false
        })
    });
    let running = sessions::active(conn).ok().flatten().is_some_and(|s| s.state == "running");
    let saved = alive.as_ref().map(|(_, _, at)| *at);
    let save = running && saved.is_none_or(|at| at.elapsed() >= ALIVE_SAVE);
    if save {
        if let Err(e) = db::set_setting(conn, ALIVE_KEY, &format!("{now}|{}", utc.to_rfc3339())) {
            eprintln!("[vity] {e}");
        }
    }
    let at = if save { Instant::now() } else { saved.unwrap_or_else(Instant::now) };
    *alive = Some((now.to_string(), utc, at));
    changed
}

/// `ALIVE_KEY`'s value: the local time, and the UTC one when a vity that saves it did.
fn read_alive(v: &str) -> (String, Option<chrono::DateTime<chrono::Utc>>) {
    match v.split_once('|') {
        Some((local, at)) => (local.to_string(), chrono::DateTime::parse_from_rfc3339(at).ok().map(|d| d.to_utc())),
        None => (v.to_string(), None),
    }
}

/// Moves the clock along, then opens, refreshes or closes the windows to match.
pub fn sync(app: &AppHandle) {
    // One sync at a time (the clock and commands both call it): otherwise one could
    // read "nothing on screen" just before the other opens windows, then close them.
    let mut shown = SHOWN.lock().unwrap();
    let Some(now) = read(app) else { return };
    bar_window::sync(app, now.bar.is_some(), now.bar.as_deref().unwrap_or_default());

    let card = !now.full && !now.calls.is_empty();
    let was_full = FULL.swap(now.full, Ordering::SeqCst);
    if !now.full {
        close_full(app);
        // Loaded and hidden, ready for the next call.
        if app.get_webview_window(PRIMARY).is_none() {
            build(app, PRIMARY, "alert");
        }
    }
    if let (false, Some(w)) = (card, app.get_webview_window(CARD)) {
        let _ = w.destroy();
    }
    if now.full {
        let new = now.calls.iter().any(|c| !shown.contains(c));
        // Closed by hand (Alt+F4): what you can't miss comes back until answered.
        if !was_full || app.get_webview_window(PRIMARY).is_none() {
            open_full(app);
        } else if new {
            bring_to_front(app);
        }
    } else if card && app.get_webview_window(CARD).is_none() {
        open_card(app);
    }
    if now.calls != *shown {
        // The windows reload, and chime for calls they had not shown yet. The main
        // window lists reminders too.
        let _ = app.emit(CHANGED, ());
        *shown = now.calls;
    }
}

fn open_full(app: &AppHandle) {
    let mut monitors = app.available_monitors().unwrap_or_default();
    let primary = app.primary_monitor().ok().flatten();
    // The primary screen first: its window plays the sound and takes the keyboard.
    if let Some(p) = &primary {
        monitors.sort_by_key(|m| m.position() != p.position());
    }
    if monitors.is_empty() {
        monitors.extend(primary);
    }
    for (i, m) in monitors.iter().enumerate() {
        let label = format!("{PREFIX}{i}");
        // The primary screen's one is usually there already, loaded and hidden.
        let Some(w) = app.get_webview_window(&label).or_else(|| build(app, &label, "alert")) else { continue };
        let _ = w.set_position(PhysicalPosition::new(m.position().x, m.position().y));
        let _ = w.set_size(PhysicalSize::new(m.size().width, m.size().height));
        show_late(app, label);
    }
}

/// A hidden window of the app's page at `#{hash}`, which shows once drawn. It
/// knows the language from the start: nothing to ask before drawing.
pub fn build(app: &AppHandle, label: &str, hash: &str) -> Option<WebviewWindow> {
    let locale = crate::read_locale(&app.state::<Db>()).code();
    let mut window = WebviewWindowBuilder::new(app, label, WebviewUrl::App(format!("index.html#{hash}").into()))
        .title("vity")
        .initialization_script(format!("window.__VITY_LOCALE__ = {locale:?};"))
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false);
    if hash != "alert" {
        // The card and the bar float on screen, and leave the focus where it is.
        window = window.transparent(true).focused(false);
    }
    let window = window.build().ok()?;
    crate::icon::set_for(&window.as_ref().window());
    Some(window)
}

/// Shows a window, unless it is a full-screen one and calls no longer take the
/// screen. The primary screen's one takes the keyboard.
fn reveal(w: &WebviewWindow) {
    let full = w.label().starts_with(PREFIX);
    if full && !FULL.load(Ordering::SeqCst) || w.is_visible().unwrap_or(true) {
        return;
    }
    let _ = w.show();
    if w.label() == PRIMARY {
        let _ = w.set_focus();
    }
}

/// Shows the window if its page has not by `READY_WAIT`.
pub fn show_late(app: &AppHandle, label: String) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(READY_WAIT);
        if let Some(w) = app.get_webview_window(&label) {
            reveal(&w);
        }
    });
}

/// A window's page says it is drawn: the window shows.
#[tauri::command]
pub fn window_ready(window: WebviewWindow) {
    reveal(&window);
}

/// The reminder card, in the bottom right corner of the primary screen's work area.
/// It does not take the focus: it waits there, on top, until answered.
fn open_card(app: &AppHandle) {
    let Some(w) = build(app, CARD, "reminder") else { return };
    if let Ok(Some(m)) = app.primary_monitor() {
        let scale = m.scale_factor();
        let area = m.work_area();
        let x = area.position.x + area.size.width as i32 - ((CARD_W + CARD_MARGIN) * scale) as i32;
        let y = area.position.y + area.size.height as i32 - ((CARD_H + CARD_MARGIN) * scale) as i32;
        let _ = w.set_size(LogicalSize::new(CARD_W, CARD_H));
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    show_late(app, CARD.into());
}

/// A new call while calls are on screen: their windows come back on top.
fn bring_to_front(app: &AppHandle) {
    for (label, w) in app.webview_windows() {
        if label.starts_with(PREFIX) && w.is_visible().unwrap_or(false) {
            let _ = w.set_always_on_top(true);
            let _ = w.show();
        }
    }
    if let Some(w) = app.get_webview_window(PRIMARY) {
        let _ = w.set_focus();
    }
}

/// The primary screen's window hides, ready for the next call; the others close.
fn close_full(app: &AppHandle) {
    for (label, w) in app.webview_windows() {
        if label == PRIMARY {
            if w.is_visible().unwrap_or(false) {
                let _ = w.hide();
            }
        } else if label.starts_with(PREFIX) {
            let _ = w.destroy();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_last_tick_reads_back_in_both_forms() {
        let (local, utc) = read_alive("2026-12-13T00:00:24|2026-12-12T23:00:24.625739600+00:00");
        assert_eq!(local, "2026-12-13T00:00:24");
        assert_eq!(utc.unwrap().to_rfc3339(), "2026-12-12T23:00:24.625739600+00:00");
        assert_eq!(read_alive("2026-12-12T23:27:25"), ("2026-12-12T23:27:25".to_string(), None), "as an older vity saved it");
    }
}
