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
    /// Why registration failed, in plain French, for the UI.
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
            eprintln!("[prod-vity] raccourci {shortcut} non enregistré : {e}");
            HotkeyStatus {
                shortcut: shortcut.to_string(),
                registered: false,
                error: Some(format!(
                    "Le raccourci {} est déjà utilisé par une autre application. Ferme-la ou choisis un autre raccourci.",
                    display(shortcut)
                )),
            }
        }
    };

    if let Some(state) = app.try_state::<HotkeyState>() {
        *state.0.lock().unwrap() = status.clone();
    }
    status
}

/// "Alt+Space" -> "Alt + Espace" for messages shown to the user.
pub fn display(shortcut: &str) -> String {
    shortcut
        .split('+')
        .map(|k| match k.trim() {
            "Space" => "Espace",
            "CommandOrControl" | "Control" | "Ctrl" => "Ctrl",
            "Shift" => "Maj",
            other => other,
        })
        .collect::<Vec<_>>()
        .join(" + ")
}
