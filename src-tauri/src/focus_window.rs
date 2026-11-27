//! The thin always-on-top "in progress" bars, like a phone's live activity. They
//! appear at the place chosen in settings (top center by default), stacked away from
//! the screen edge when there are several, and can be dragged anywhere on screen.
//! At rest a bar is only its timer; hovering widens it to the full bar.

use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::focus::FocusItem;

pub const PREFIX: &str = "focus-";
/// The full bar, shown while hovered.
const WIDTH: f64 = 360.0;
/// At rest: just the timer.
const COMPACT: f64 = 92.0;
const HEIGHT: f64 = 40.0;
const MARGIN: f64 = 6.0;

fn label(alert_id: i64) -> String {
    format!("{PREFIX}{alert_id}")
}

/// Puts a bar at its default place on the primary screen's work area (the screen
/// without the taskbar), `slot` bars away from the edge.
fn place(app: &AppHandle, w: &WebviewWindow, position: &str, slot: usize) {
    let Ok(Some(m)) = app.primary_monitor() else { return };
    let scale = m.scale_factor();
    let area = m.work_area();
    let (w_px, h_px, gap) = ((COMPACT * scale) as i32, (HEIGHT * scale) as i32, (MARGIN * scale) as i32);
    let (ax, ay) = (area.position.x, area.position.y);
    let (aw, ah) = (area.size.width as i32, area.size.height as i32);
    let x = match position {
        "top-left" | "bottom-left" => ax + gap,
        "top-right" | "bottom-right" => ax + aw - w_px - gap,
        _ => ax + (aw - w_px) / 2,
    };
    let y = if position.starts_with("bottom") {
        ay + ah - gap - h_px * (slot as i32 + 1)
    } else {
        ay + gap + h_px * slot as i32
    };
    let _ = w.set_size(LogicalSize::new(COMPACT, HEIGHT));
    let _ = w.set_position(PhysicalPosition::new(x, y));
}

/// Widens a bar to the full bar (`open`) or back to its timer. It grows from the
/// side of the screen it is on, so it stays in place under the pointer: returns
/// that side, "left", "center" or "right", for the page to grow the same way.
pub fn expand(app: &AppHandle, alert_id: i64, open: bool) -> String {
    let side = String::from("center");
    let Some(w) = app.get_webview_window(&label(alert_id)) else { return side };
    let (Ok(pos), Ok(size)) = (w.outer_position(), w.outer_size()) else { return side };
    let Some(m) = w.current_monitor().ok().flatten() else { return side };
    let area = m.work_area();
    let (ax, aw) = (area.position.x, area.size.width as i32);
    let old = size.width as i32;
    let new = ((if open { WIDTH } else { COMPACT }) * m.scale_factor()) as i32;
    let mid = pos.x + old / 2 - ax;
    let (side, x) = if mid < aw / 3 {
        ("left", pos.x)
    } else if mid > aw * 2 / 3 {
        ("right", pos.x + old - new)
    } else {
        ("center", pos.x + (old - new) / 2)
    };
    if new != old {
        let _ = w.set_size(LogicalSize::new(if open { WIDTH } else { COMPACT }, HEIGHT));
        let _ = w.set_position(PhysicalPosition::new(x, pos.y));
    }
    side.into()
}

/// Opens the window for an item, or shows it again if it is already open.
/// Must not run on the main thread (see `alert_window::resync`).
pub fn open(app: &AppHandle, item: &FocusItem, position: &str, slot: usize) {
    if let Some(w) = app.get_webview_window(&label(item.alert_id)) {
        let _ = w.show();
        return;
    }
    let url = WebviewUrl::App(format!("index.html#focus={}", item.alert_id).into());
    let built = WebviewWindowBuilder::new(app, label(item.alert_id), url)
        .title("vity")
        .inner_size(WIDTH, HEIGHT)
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
    place(app, &w, position, slot);
    let _ = w.show();
}

/// Moves the open bars back to their default place (after the setting changed).
pub fn replace_all(app: &AppHandle, items: &[FocusItem], position: &str) {
    for (slot, item) in items.iter().enumerate() {
        if let Some(w) = app.get_webview_window(&label(item.alert_id)) {
            place(app, &w, position, slot);
        }
    }
}

/// After a drag: keeps the bar inside its screen's work area. Over the taskbar it
/// would be hidden whenever Windows brings the taskbar to the front (Start, Win key).
pub fn fit(app: &AppHandle, alert_id: i64) {
    let Some(w) = app.get_webview_window(&label(alert_id)) else { return };
    let (Ok(pos), Ok(size)) = (w.outer_position(), w.outer_size()) else { return };
    let monitor = w.current_monitor().ok().flatten().or_else(|| app.primary_monitor().ok().flatten());
    let Some(m) = monitor else { return };
    let area = m.work_area();
    let (ax, ay) = (area.position.x, area.position.y);
    let max_x = ax + area.size.width as i32 - size.width as i32;
    let max_y = ay + area.size.height as i32 - size.height as i32;
    let x = pos.x.clamp(ax, max_x.max(ax));
    let y = pos.y.clamp(ay, max_y.max(ay));
    if (x, y) == (pos.x, pos.y) {
        return;
    }
    // Glide there (ease-out, about 200 ms) rather than jump. Not on the main thread:
    // the sleeps would freeze the app.
    std::thread::spawn(move || {
        const STEPS: i32 = 14;
        for i in 1..=STEPS {
            let t = f64::from(i) / f64::from(STEPS);
            let k = 1.0 - (1.0 - t).powi(3);
            let step = |from: i32, to: i32| from + (f64::from(to - from) * k).round() as i32;
            let _ = w.set_position(PhysicalPosition::new(step(pos.x, x), step(pos.y, y)));
            std::thread::sleep(std::time::Duration::from_millis(14));
        }
    });
}

pub fn close(app: &AppHandle, alert_id: i64) {
    if let Some(w) = app.get_webview_window(&label(alert_id)) {
        let _ = w.destroy();
    }
}

pub fn close_all(app: &AppHandle) {
    for (l, w) in app.webview_windows() {
        if l.starts_with(PREFIX) {
            let _ = w.destroy();
        }
    }
}

/// Opens the windows of items in progress (at launch, or when the bar is turned on).
pub fn restore(app: &AppHandle, items: Vec<FocusItem>, position: String) {
    let app = app.clone();
    std::thread::spawn(move || {
        for (slot, item) in items.iter().enumerate() {
            open(&app, item, &position, slot);
        }
    });
}
