//! Showing, hiding and placing the main window.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, PhysicalPosition, Webview, WebviewWindow};

pub const MAIN: &str = "main";

/// Presses closer than this are treated as one (fat-finger double taps).
const DEBOUNCE: Duration = Duration::from_millis(120);
/// Right after we show the window, Windows may not report it as focused yet.
/// Within this grace period a press always hides instead of re-showing.
const FOCUS_GRACE: Duration = Duration::from_millis(600);

#[derive(Default)]
struct ToggleClock {
    last_toggle: Option<Instant>,
    last_show: Option<Instant>,
}

static CLOCK: Mutex<ToggleClock> = Mutex::new(ToggleClock { last_toggle: None, last_show: None });

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN)
}

fn within(t: Option<Instant>, d: Duration) -> bool {
    t.is_some_and(|t| t.elapsed() < d)
}

/// Hotkey / tray behaviour: hide when in front, otherwise bring to front.
///
/// `is_focused` lags behind `set_focus` on Windows, so a fast second press used to
/// see "visible but not focused" and show again instead of hiding. We trust our own
/// recent show over the reported focus state.
pub fn toggle(app: &AppHandle) {
    let Some(w) = main_window(app) else { return };
    let recently_shown = {
        let mut clock = CLOCK.lock().unwrap();
        if within(clock.last_toggle, DEBOUNCE) {
            return;
        }
        clock.last_toggle = Some(Instant::now());
        within(clock.last_show, FOCUS_GRACE)
    };

    let visible = w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false);
    let in_front = visible && (recently_shown || w.is_focused().unwrap_or(false));
    if in_front {
        hide(app);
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
    set_drawing(&w, true);
    let _ = w.show();
    let _ = w.set_focus();
    // Window focus alone can leave keyboard focus outside WebView2, which made
    // Escape and typing ignored until the user clicked inside.
    let _ = AsRef::<Webview>::as_ref(&w).set_focus();
    CLOCK.lock().unwrap().last_show = Some(Instant::now());
}

pub fn hide(app: &AppHandle) {
    if let Some(w) = main_window(app) {
        let _ = w.hide();
        set_drawing(&w, false);
    }
    CLOCK.lock().unwrap().last_show = None;
}

/// Tells WebView2 whether its page is on screen. A hidden window alone keeps
/// drawing its frames (transitions, animations) as if seen; told, it stops until shown.
fn set_drawing(w: &WebviewWindow, on: bool) {
    #[cfg(windows)]
    let _ = w.with_webview(move |webview| unsafe {
        let _ = webview.controller().SetIsVisible(on);
    });
    #[cfg(not(windows))]
    let _ = (w, on);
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
