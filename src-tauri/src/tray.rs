//! Icon in the Windows notification area.

use tauri::{
    App, Emitter,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

use crate::window;

pub fn create(app: &App, shortcut_label: &str) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Ouvrir vity", true, None::<&str>)?;
    let mcp = MenuItem::with_id(app, "mcp", "MCP", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quitter", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&open, &mcp, &PredefinedMenuItem::separator(app)?, &quit],
    )?;

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip(format!("vity ({shortcut_label})"))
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
    Ok(())
}
