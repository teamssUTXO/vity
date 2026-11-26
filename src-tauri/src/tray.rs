//! Icon in the Windows notification area.

use tauri::{
    App, AppHandle, Emitter, Manager, Wry,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

use crate::i18n::{self, Locale};
use crate::window;

const TRAY_ID: &str = "main";

/// Menu entries kept around so their text can follow the language setting.
pub struct TrayMenu {
    open: MenuItem<Wry>,
    mcp: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

pub fn create(app: &App, locale: Locale, shortcut: &str) -> tauri::Result<()> {
    let labels = i18n::tray_labels(locale);
    let open = MenuItem::with_id(app, "open", labels.open, true, None::<&str>)?;
    let mcp = MenuItem::with_id(app, "mcp", labels.mcp, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", labels.quit, true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&open, &mcp, &PredefinedMenuItem::separator(app)?, &quit],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip(tooltip(locale, shortcut))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => window::show(app),
            "mcp" => {
                window::show(app);
                // The frontend switches to the MCP view on this event.
                let _ = app.emit_to(window::MAIN, "navigate", "mcp");
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                window::toggle(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    app.manage(TrayMenu { open, mcp, quit });
    Ok(())
}

/// Re-labels the menu and tooltip after a language change.
pub fn apply_locale(app: &AppHandle, locale: Locale, shortcut: &str) {
    let labels = i18n::tray_labels(locale);
    if let Some(menu) = app.try_state::<TrayMenu>() {
        let _ = menu.open.set_text(labels.open);
        let _ = menu.mcp.set_text(labels.mcp);
        let _ = menu.quit.set_text(labels.quit);
    }
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(tooltip(locale, shortcut)));
    }
}

fn tooltip(locale: Locale, shortcut: &str) -> String {
    format!("vity ({})", i18n::shortcut_label(shortcut, locale))
}
