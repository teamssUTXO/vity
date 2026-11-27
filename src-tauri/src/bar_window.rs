//! The thin always-on-top "in progress" bar, like a phone's live activity: one
//! window while a session runs, at the place chosen in settings, which can be
//! dragged anywhere on screen. At rest it is only its timer; hovered, it widens to
//! the full bar.
//!
//! The window always has the full bar's size, so widening is a plain animation in
//! the page, never a window resize (which stuttered). Around the bar the window is
//! transparent and lets clicks through: a watcher follows the pointer, makes the
//! window catch it only over the bar, and tells the page when the bar is hovered.

use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const LABEL: &str = "bar";
/// Sent to the bar when the pointer comes over it (true) or leaves it (false).
const HOVER: &str = "bar-hover";
/// Window size: the full bar and a little room for its shadow.
const WIDTH: f64 = 360.0;
const HEIGHT: f64 = 40.0;
/// The bar inside it, at rest (timer only) and widened. Must match BarWindow.tsx.
const PAD: f64 = 4.0;
const COMPACT: f64 = 84.0;
const BAR_H: f64 = 32.0;
const MARGIN: f64 = 6.0;
/// How often the watcher looks at the pointer.
const WATCH: Duration = Duration::from_millis(40);

fn window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(LABEL)
}

/// Opens the bar for the session in progress, or closes it. Called by the clock
/// (`alert_window::sync`), never on the main thread.
pub fn sync(app: &AppHandle, show: bool, position: &str) {
    match (window(app), show) {
        (Some(w), false) => {
            let _ = w.destroy();
        }
        (None, true) => open(app, position),
        _ => {}
    }
}

fn open(app: &AppHandle, position: &str) {
    let built = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html#bar".into()))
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
    place(app, &w, position);
    let _ = w.set_ignore_cursor_events(true);
    let _ = w.show();
    watch(app.clone());
}

/// Its default place on the primary screen's work area (the screen without the taskbar).
fn place(app: &AppHandle, w: &WebviewWindow, position: &str) {
    let Ok(Some(m)) = app.primary_monitor() else { return };
    let scale = m.scale_factor();
    let area = m.work_area();
    let (w_px, h_px, gap) = ((WIDTH * scale) as i32, (HEIGHT * scale) as i32, (MARGIN * scale) as i32);
    let (ax, ay) = (area.position.x, area.position.y);
    let (aw, ah) = (area.size.width as i32, area.size.height as i32);
    let x = match position {
        "top-left" | "bottom-left" => ax + gap,
        "top-right" | "bottom-right" => ax + aw - w_px - gap,
        _ => ax + (aw - w_px) / 2,
    };
    let y = if position.starts_with("bottom") { ay + ah - gap - h_px } else { ay + gap };
    let _ = w.set_size(LogicalSize::new(WIDTH, HEIGHT));
    let _ = w.set_position(PhysicalPosition::new(x, y));
}

/// Moves the open bar back to its default place (after the setting changed).
pub fn place_at(app: &AppHandle, position: &str) {
    if let Some(w) = window(app) {
        place(app, &w, position);
    }
}

/// The side of its screen the bar is on: "left", "center" or "right". At rest the
/// bar keeps to that side of its window, and widens from it.
pub fn side(app: &AppHandle) -> &'static str {
    window(app).map_or("center", |w| side_of(&w))
}

fn side_of(w: &WebviewWindow) -> &'static str {
    let (Ok(pos), Ok(size)) = (w.outer_position(), w.outer_size()) else { return "center" };
    let Some(m) = w.current_monitor().ok().flatten() else { return "center" };
    let area = m.work_area();
    let mid = pos.x + size.width as i32 / 2 - area.position.x;
    let width = area.size.width as i32;
    if mid < width / 3 {
        "left"
    } else if mid > width * 2 / 3 {
        "right"
    } else {
        "center"
    }
}

/// Follows the pointer while the bar is open: over the bar the window takes the
/// pointer (hover, drag, clicks); elsewhere clicks go through to what is below.
/// Widened, the bar counts as hovered over its full width, so it doesn't fold
/// back while the pointer moves along it.
fn watch(app: AppHandle) {
    thread::spawn(move || {
        let mut over = false;
        while let Some(w) = window(&app) {
            let hit = (|| {
                let cursor = app.cursor_position().ok()?;
                let pos = w.outer_position().ok()?;
                let scale = w.scale_factor().ok()?;
                let width = if over { WIDTH - 2.0 * PAD } else { COMPACT };
                let x = match side_of(&w) {
                    "left" => PAD,
                    "right" => WIDTH - PAD - width,
                    _ => (WIDTH - width) / 2.0,
                };
                let (cx, cy) = ((cursor.x - f64::from(pos.x)) / scale, (cursor.y - f64::from(pos.y)) / scale);
                Some((x..=x + width).contains(&cx) && (PAD..=PAD + BAR_H).contains(&cy))
            })()
            .unwrap_or(false);
            if hit != over {
                over = hit;
                let _ = w.set_ignore_cursor_events(!hit);
                let _ = w.emit_to(LABEL, HOVER, hit);
            }
            thread::sleep(WATCH);
        }
    });
}

/// After a drag: keeps the bar inside its screen's work area. Over the taskbar it
/// would be hidden whenever Windows brings the taskbar to the front (Start, Win key).
pub fn fit(app: &AppHandle) {
    let Some(w) = window(app) else { return };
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
    thread::spawn(move || {
        const STEPS: i32 = 14;
        for i in 1..=STEPS {
            let t = f64::from(i) / f64::from(STEPS);
            let k = 1.0 - (1.0 - t).powi(3);
            let step = |from: i32, to: i32| from + (f64::from(to - from) * k).round() as i32;
            let _ = w.set_position(PhysicalPosition::new(step(pos.x, x), step(pos.y, y)));
            thread::sleep(Duration::from_millis(14));
        }
    });
}
