//! The thin always-on-top "in progress" bars, centered at the top of the primary
//! screen (like a phone's live activity), stacked downward when there are several.

use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

use crate::focus::FocusItem;

pub const PREFIX: &str = "focus-";
const WIDTH: f64 = 340.0;
const HEIGHT: f64 = 40.0;
const MARGIN: f64 = 6.0;

fn label(alert_id: i64) -> String {
    format!("{PREFIX}{alert_id}")
}

/// Opens the window for an item, or shows it again if it is already open.
/// Must not run on the main thread (see `alert_window::resync`).
pub fn open(app: &AppHandle, item: &FocusItem, slot: usize) {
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
    if let Ok(Some(m)) = app.primary_monitor() {
        let scale = m.scale_factor();
        let area = m.work_area();
        let (w_px, h_px, gap) = ((WIDTH * scale) as i32, (HEIGHT * scale) as i32, (MARGIN * scale) as i32);
        let x = area.position.x + (area.size.width as i32 - w_px) / 2;
        let y = area.position.y + gap + h_px * slot as i32;
        let _ = w.set_size(LogicalSize::new(WIDTH, HEIGHT));
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    let _ = w.show();
}

pub fn close(app: &AppHandle, alert_id: i64) {
    if let Some(w) = app.get_webview_window(&label(alert_id)) {
        let _ = w.destroy();
    }
}

/// Reopens the windows of items left in progress when vity quit.
pub fn restore(app: &AppHandle, items: Vec<FocusItem>) {
    let app = app.clone();
    std::thread::spawn(move || {
        for (slot, item) in items.iter().enumerate() {
            open(&app, item, slot);
        }
    });
}
