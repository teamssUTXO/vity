//! Global shortcut that toggles the main window from anywhere in Windows.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::window;

#[derive(Clone, Serialize, Default)]
pub struct HotkeyStatus {
    pub shortcut: String,
    /// The shortcut as the keyboard shows it: punctuation keys by the character
    /// they type on this layout ("Ctrl+²" rather than "Ctrl+Quote" on AZERTY).
    pub label: String,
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
        Ok(()) => HotkeyStatus { shortcut: shortcut.to_string(), label: label(shortcut), registered: true, error: None },
        Err(e) => {
            eprintln!("[vity] could not register shortcut {shortcut}: {e}");
            HotkeyStatus { shortcut: shortcut.to_string(), label: label(shortcut), registered: false, error: Some(e.to_string()) }
        }
    };

    if let Some(state) = app.try_state::<HotkeyState>() {
        *state.0.lock().unwrap() = status.clone();
    }
    status
}

/// Punctuation keys by name, and the Windows key each name stands for. Which
/// character such a key types depends on the layout.
const PUNCTUATION: [(&str, u32); 12] = [
    ("Semicolon", 0xBA),
    ("Equal", 0xBB),
    ("Comma", 0xBC),
    ("Minus", 0xBD),
    ("Period", 0xBE),
    ("Slash", 0xBF),
    ("Backquote", 0xC0),
    ("BracketLeft", 0xDB),
    ("Backslash", 0xDC),
    ("BracketRight", 0xDD),
    ("Quote", 0xDE),
    ("IntlBackslash", 0xE2),
];

/// The shortcut with each punctuation key shown as the character it types here.
pub fn label(shortcut: &str) -> String {
    shortcut
        .split('+')
        .map(|k| {
            let k = k.trim();
            PUNCTUATION
                .iter()
                .find(|(name, _)| name.eq_ignore_ascii_case(k))
                .and_then(|&(_, vk)| typed(vk))
                .unwrap_or_else(|| k.to_string())
        })
        .collect::<Vec<_>>()
        .join("+")
}

/// The character a key types with no modifier, on the current layout.
#[cfg(windows)]
fn typed(vk: u32) -> Option<String> {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn MapVirtualKeyW(code: u32, map_type: u32) -> u32;
    }
    const MAPVK_VK_TO_CHAR: u32 = 2;
    // The top bit marks a dead key (^ on AZERTY); its character is in the low word.
    let c = unsafe { MapVirtualKeyW(vk, MAPVK_VK_TO_CHAR) } & 0xFFFF;
    char::from_u32(c).filter(|c| !c.is_control()).map(|c| c.to_uppercase().to_string())
}

#[cfg(not(windows))]
fn typed(_vk: u32) -> Option<String> {
    None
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_label_shows_punctuation_as_typed() {
        assert_eq!(label("Ctrl+Shift+K"), "Ctrl+Shift+K");
        assert_eq!(label("Alt+Space"), "Alt+Space");
        // Every layout types something on that key.
        #[cfg(windows)]
        assert_ne!(label("Ctrl+Quote"), "Ctrl+Quote");
    }
}
