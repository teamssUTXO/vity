//! The clock that fires alerts, and the full-screen windows that show them:
//! one per screen, on top of everything, until each alert is done or snoozed.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

use crate::Db;
use crate::alerts;

/// Alert windows are labelled "alert-0" (primary screen, plays the sound), "alert-1"…
pub const PREFIX: &str = "alert-";
const PRIMARY: &str = "alert-0";
/// Sent to every window when the alerts on screen change.
pub const CHANGED: &str = "alerts-changed";

/// Ids on screen at the last sync, to notice new ones.
static SHOWN: Mutex<Vec<i64>> = Mutex::new(Vec::new());

#[derive(Clone, Serialize)]
struct Changed {
    /// A new alert appeared: play the sound.
    chime: bool,
}

/// Checks the clock every second. Alerts left on screen when vity closed come back.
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

/// Fires due alerts, then opens, refreshes or closes the alert windows to match.
pub fn sync(app: &AppHandle) {
    // One sync at a time (the clock and commands both call it): otherwise one could
    // read "nothing on screen" just before the other opens windows, then close them.
    let mut shown = SHOWN.lock().unwrap();
    let fired: Vec<i64> = {
        let db = app.state::<Db>();
        let Ok(conn) = db.0.lock() else { return };
        if let Err(e) = alerts::fire_due(&conn, &alerts::local_now()) {
            eprintln!("[vity] alerts: {e}");
        }
        alerts::list_fired(&conn).map(|v| v.into_iter().map(|a| a.id).collect()).unwrap_or_default()
    };

    if fired.is_empty() {
        if !shown.is_empty() || app.get_webview_window(PRIMARY).is_some() {
            close_all(app);
        }
        if !shown.is_empty() {
            // The main window lists alerts too: tell it the last one was answered.
            let _ = app.emit(CHANGED, Changed { chime: false });
        }
        shown.clear();
        return;
    }
    let chime = fired.iter().any(|id| !shown.contains(id));
    // Closed by hand (Alt+F4): an alert you can't miss comes back until answered.
    if app.get_webview_window(PRIMARY).is_none() {
        open_all(app);
    } else if chime {
        bring_to_front(app);
    }
    if fired != *shown {
        let _ = app.emit(CHANGED, Changed { chime });
        *shown = fired;
    }
}

fn open_all(app: &AppHandle) {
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

fn close_all(app: &AppHandle) {
    for (label, w) in app.webview_windows() {
        if label.starts_with(PREFIX) {
            let _ = w.destroy();
        }
    }
}
