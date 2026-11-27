//! The clock, and what it puts on screen. Every second it moves sessions along,
//! fires due reminders, then shows what rings:
//! - a session (its start, its end, a break running long) or an important reminder:
//!   full screen on every screen, on top of everything, with every other call of
//!   the moment on the same screen (one screen, one sound);
//! - otherwise, reminders: a card in the corner of the primary screen.
//!
//! It also opens the "in progress" bar while a session runs (see `bar_window`).

use std::sync::Mutex;
use std::time::Duration;

use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder,
};

use crate::{Db, alerts, bar, bar_window, db, sessions, sessions_cmd};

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
    match sessions::tick(&conn, &now, db::setting_enabled(&conn, sessions::CARRY_OVER_KEY)) {
        Ok(true) => {
            let _ = app.emit(sessions_cmd::CHANGED, ());
        }
        Ok(false) => {}
        Err(e) => eprintln!("[vity] sessions: {e}"),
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

/// Moves the clock along, then opens, refreshes or closes the windows to match.
pub fn sync(app: &AppHandle) {
    // One sync at a time (the clock and commands both call it): otherwise one could
    // read "nothing on screen" just before the other opens windows, then close them.
    let mut shown = SHOWN.lock().unwrap();
    let Some(now) = read(app) else { return };
    bar_window::sync(app, now.bar.is_some(), now.bar.as_deref().unwrap_or_default());

    let card = !now.full && !now.calls.is_empty();
    if !now.full {
        close_full(app);
    }
    if let (false, Some(w)) = (card, app.get_webview_window(CARD)) {
        let _ = w.destroy();
    }
    if now.full {
        let new = now.calls.iter().any(|c| !shown.contains(c));
        // Closed by hand (Alt+F4): what you can't miss comes back until answered.
        if app.get_webview_window(PRIMARY).is_none() {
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
        let built = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html#alert".into()))
            .title("vity")
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .visible(false)
            .build();
        let Ok(w) = built else { continue };
        let _ = w.set_position(PhysicalPosition::new(m.position().x, m.position().y));
        let _ = w.set_size(PhysicalSize::new(m.size().width, m.size().height));
        let _ = w.show();
    }
    bring_to_front(app);
}

/// The reminder card, in the bottom right corner of the primary screen's work area.
/// It does not take the focus: it waits there, on top, until answered.
fn open_card(app: &AppHandle) {
    let built = WebviewWindowBuilder::new(app, CARD, WebviewUrl::App("index.html#reminder".into()))
        .title("vity")
        .inner_size(CARD_W, CARD_H)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .build();
    let Ok(w) = built else { return };
    if let Ok(Some(m)) = app.primary_monitor() {
        let scale = m.scale_factor();
        let area = m.work_area();
        let x = area.position.x + area.size.width as i32 - ((CARD_W + CARD_MARGIN) * scale) as i32;
        let y = area.position.y + area.size.height as i32 - ((CARD_H + CARD_MARGIN) * scale) as i32;
        let _ = w.set_size(LogicalSize::new(CARD_W, CARD_H));
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    let _ = w.show();
}

fn bring_to_front(app: &AppHandle) {
    for (label, w) in app.webview_windows() {
        if label.starts_with(PREFIX) {
            let _ = w.set_always_on_top(true);
            let _ = w.show();
        }
    }
    if let Some(w) = app.get_webview_window(PRIMARY) {
        let _ = w.set_focus();
    }
}

fn close_full(app: &AppHandle) {
    for (label, w) in app.webview_windows() {
        if label.starts_with(PREFIX) {
            let _ = w.destroy();
        }
    }
}
