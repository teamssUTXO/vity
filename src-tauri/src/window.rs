//! Showing, hiding and placing the main window.

use tauri::{AppHandle, Manager, PhysicalPosition, WebviewWindow};

pub const MAIN: &str = "main";

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN)
}

/// Hotkey / tray behaviour: hide when in front, otherwise bring to front.
pub fn toggle(app: &AppHandle) {
    let Some(w) = main_window(app) else { return };
    let in_front = w.is_visible().unwrap_or(false)
        && w.is_focused().unwrap_or(false)
        && !w.is_minimized().unwrap_or(false);
    if in_front {
        let _ = w.hide();
    } else {
        show(app);
    }
}

pub fn show(app: &AppHandle) {
    let Some(w) = main_window(app) else { return };
    let was_visible = w.is_visible().unwrap_or(false);
    let _ = w.unminimize();
    if !was_visible {
        move_to_cursor_monitor(&w);
    }
    let _ = w.show();
    let _ = w.set_focus();
}

pub fn hide(app: &AppHandle) {
    if let Some(w) = main_window(app) {
        let _ = w.hide();
    }
}

/// Opens the window on the screen the user is working on, centered in its work area.
/// Keeps the current position when the window is already on that screen.
fn move_to_cursor_monitor(w: &WebviewWindow) {
    let Ok(cursor) = w.cursor_position() else { return };
    let Ok(Some(target)) = w.monitor_from_point(cursor.x, cursor.y) else { return };
    if let Ok(Some(current)) = w.current_monitor() {
        if current.name() == target.name() && current.position() == target.position() {
            return;
        }
    }
    let Ok(size) = w.outer_size() else { return };
    let area = target.work_area();
    let x = area.position.x + (area.size.width as i32 - size.width as i32) / 2;
    let y = area.position.y + (area.size.height as i32 - size.height as i32) / 2;
    let _ = w.set_position(PhysicalPosition::new(x.max(area.position.x), y.max(area.position.y)));
}
