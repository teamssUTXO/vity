//! Global shortcut that toggles the main window from anywhere in Windows.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::window;

#[derive(Clone, Serialize, Default)]
pub struct HotkeyStatus {
    pub shortcut: String,
    pub registered: bool,
    /// Raw OS error when registration failed. The UI shows its own translated message.
    pub error: Option<String>,
}

#[derive(Default)]
pub struct HotkeyState(pub Mutex<HotkeyStatus>);

/// Registers `shortcut` (e.g. "Alt+Space"). Windows refuses a combination that another
/// program already holds; that case is reported instead of silently ignored.
pub fn register(app: &AppHandle, shortcut: &str) -> HotkeyStatus {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let result = gs.on_shortcut(shortcut, |app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            window::toggle(app);
        }
    });

    let status = match result {
        Ok(()) => HotkeyStatus { shortcut: shortcut.to_string(), registered: true, error: None },
        Err(e) => {
            eprintln!("[vity] could not register shortcut {shortcut}: {e}");
            HotkeyStatus { shortcut: shortcut.to_string(), registered: false, error: Some(e.to_string()) }
        }
    };

    if let Some(state) = app.try_state::<HotkeyState>() {
        *state.0.lock().unwrap() = status.clone();
    }
    status
}

fn current(app: &AppHandle) -> String {
    app.try_state::<HotkeyState>().map(|s| s.0.lock().unwrap().shortcut.clone()).unwrap_or_default()
}

/// Swaps the shortcut for `shortcut`. When it is refused (taken by another
/// program, or not a shortcut), the one before stays.
pub fn change(app: &AppHandle, shortcut: &str) -> Result<HotkeyStatus, String> {
    let before = current(app);
    let status = register(app, shortcut);
    if status.registered {
        return Ok(status);
    }
    register(app, &before);
    Err(status.error.unwrap_or_else(|| format!("Could not use {shortcut}")))
}

/// Lets go of the shortcut while a new one is typed, so pressing it does not
/// hide the window; then takes it back.
pub fn pause(app: &AppHandle, paused: bool) {
    if paused {
        let _ = app.global_shortcut().unregister_all();
    } else {
        register(app, &current(app));
    }
}
