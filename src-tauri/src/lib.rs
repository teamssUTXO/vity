mod db;
mod hotkey;
mod tray;
mod window;

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt;

use hotkey::{HotkeyState, HotkeyStatus};

/// Argument passed by the Windows "Run" entry so a login start stays in the tray.
const HIDDEN_ARG: &str = "--hidden";

pub struct Db(pub Mutex<rusqlite::Connection>);

#[derive(Serialize)]
struct AppStatus {
    version: String,
    dev: bool,
    db_path: String,
    hotkey: HotkeyStatus,
    hotkey_label: String,
    autostart_enabled: bool,
}

#[tauri::command]
fn get_app_status(app: AppHandle, hotkey: State<HotkeyState>) -> AppStatus {
    let hk = hotkey.0.lock().unwrap().clone();
    AppStatus {
        version: app.package_info().version.to_string(),
        dev: cfg!(debug_assertions),
        db_path: db::db_path().map(|p| p.display().to_string()).unwrap_or_default(),
        hotkey_label: hotkey::display(&hk.shortcut),
        hotkey: hk,
        autostart_enabled: app.autolaunch().is_enabled().unwrap_or(false),
    }
}

#[tauri::command]
fn hide_main_window(app: AppHandle) {
    window::hide(&app);
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be first: a second launch just brings the running window to front.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            window::show(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().args([HIDDEN_ARG]).build())
        .manage(HotkeyState::default())
        .setup(|app| {
            let conn = db::open().map_err(|e| format!("Base de données : {e}"))?;
            let shortcut = db::get_setting(&conn, "hotkey")?.unwrap_or_else(|| db::DEFAULT_HOTKEY.into());
            let want_autostart = db::setting_enabled(&conn, "autostart");
            app.manage(Db(Mutex::new(conn)));

            let handle = app.handle().clone();
            let status = hotkey::register(&handle, &shortcut);
            tray::create(app, &hotkey::display(&status.shortcut))?;

            // Only the installed build registers itself at login: a dev build would
            // leave a Run entry pointing at target/debug.
            if !cfg!(debug_assertions) {
                let autolaunch = app.autolaunch();
                let enabled = autolaunch.is_enabled().unwrap_or(false);
                if want_autostart && !enabled {
                    let _ = autolaunch.enable();
                } else if !want_autostart && enabled {
                    let _ = autolaunch.disable();
                }
            }

            let started_hidden = std::env::args().any(|a| a == HIDDEN_ARG);
            if !started_hidden {
                window::show(&handle);
            }
            Ok(())
        })
        .on_window_event(|win, event| {
            // The close button sends the app back to the tray; "Quitter" lives in the tray menu.
            if win.label() == window::MAIN {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    window::hide(win.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![get_app_status, hide_main_window, quit_app])
        .run(tauri::generate_context!())
        .expect("error while running vity");
}
