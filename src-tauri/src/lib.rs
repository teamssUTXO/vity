mod alert_window;
mod alerts;
mod alerts_cmd;
mod backup;
mod bar;
mod bar_window;
mod clock;
mod db;
mod hotkey;
mod i18n;
mod icon;
mod images;
mod mcp;
mod notes;
mod notes_cmd;
mod onboarding;
mod series;
mod sessions;
mod sessions_cmd;
mod tray;
mod updates;
mod window;

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;

use hotkey::{HotkeyState, HotkeyStatus};
use i18n::Locale;

/// Argument passed by the Windows "Run" entry so a login start stays in the tray.
const HIDDEN_ARG: &str = "--hidden";
/// Sent to every window when the UI language changes.
const LOCALE_CHANGED: &str = "locale-changed";

pub struct Db(pub Mutex<rusqlite::Connection>);

#[derive(Serialize)]
struct AppStatus {
    version: String,
    dev: bool,
    db_path: String,
    hotkey: HotkeyStatus,
    autostart_enabled: bool,
}

pub(crate) fn read_locale(db: &Db) -> Locale {
    let conn = db.0.lock().unwrap();
    db::get_setting(&conn, "locale").ok().flatten().map(|v| Locale::parse(&v)).unwrap_or_default()
}

#[tauri::command]
fn get_app_status(app: AppHandle, hotkey: State<HotkeyState>) -> AppStatus {
    let hk = hotkey.0.lock().unwrap().clone();
    AppStatus {
        version: app.package_info().version.to_string(),
        dev: cfg!(debug_assertions),
        db_path: db::shown_db_path().map(|p| p.display().to_string()).unwrap_or_default(),
        hotkey: hk,
        autostart_enabled: app.autolaunch().is_enabled().unwrap_or(false),
    }
}

#[tauri::command]
fn get_locale(db: State<Db>) -> Locale {
    read_locale(&db)
}

/// Saves the UI language and re-labels the tray, which the frontend cannot reach.
#[tauri::command]
fn set_locale(app: AppHandle, db: State<Db>, hotkey: State<HotkeyState>, locale: Locale) -> Result<(), String> {
    {
        let conn = db.0.lock().unwrap();
        db::set_setting(&conn, "locale", locale.code())?;
    }
    let shortcut = hotkey.0.lock().unwrap().label.clone();
    tray::apply_locale(&app, locale, &shortcut);
    // The other windows, the alert one kept loaded among them, follow.
    let _ = app.emit(LOCALE_CHANGED, locale.code());
    Ok(())
}

/// Saves the "start with Windows" choice. Only the installed build touches the
/// Run entry: a dev build would register a path inside target/debug.
#[tauri::command]
fn set_autostart(app: AppHandle, db: State<Db>, enabled: bool) -> Result<bool, String> {
    {
        let conn = db.0.lock().unwrap();
        db::set_setting(&conn, "autostart", if enabled { "1" } else { "0" })?;
    }
    if !cfg!(debug_assertions) {
        let autolaunch = app.autolaunch();
        let result = if enabled { autolaunch.enable() } else { autolaunch.disable() };
        result.map_err(|e| e.to_string())?;
    }
    Ok(enabled)
}

#[tauri::command]
fn get_autostart_setting(db: State<Db>) -> bool {
    let conn = db.0.lock().unwrap();
    db::setting_enabled(&conn, "autostart")
}

/// Opens Explorer on the database file.
#[tauri::command]
fn open_data_dir(app: AppHandle) -> Result<(), String> {
    let path = db::shown_db_path()?;
    app.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}

/// Writes all the data and its images to a zip in Downloads; `reveal` shows it in Explorer.
#[tauri::command]
fn data_export(app: AppHandle, db: State<Db>, reveal: Option<bool>) -> Result<String, String> {
    let path = save_backup(&db.0.lock().unwrap(), "vity")?;
    if reveal.unwrap_or(true) {
        let _ = app.opener().reveal_item_in_dir(&path);
    }
    Ok(path.display().to_string())
}

/// Replaces all the data with a backup file's (sent as the request's body: a zip, or a
/// `.json` alone), once the data as it is is saved in Downloads (that file's path is
/// returned). Then what reads the data at start is set up again.
#[tauri::command]
fn data_import(app: AppHandle, db: State<Db>, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("data_import takes the backup file's bytes as the request body".into());
    };
    let (kept, shortcut) = {
        let conn = db.0.lock().unwrap();
        let kept = backup::import_file(&conn, bytes, &images::dir()?, || save_backup(&conn, "vity-before-import"))?;
        (kept, db::get_setting(&conn, "hotkey")?.unwrap_or_else(|| db::DEFAULT_HOTKEY.into()))
    };
    alert_window::resync(&app);
    let _ = hotkey::change(&app, &shortcut);
    let label = app.state::<HotkeyState>().0.lock().unwrap().label.clone();
    tray::apply_locale(&app, read_locale(&db), &label);
    Ok(kept.display().to_string())
}

/// `<name>-YYYY-MM-DD-HH-MM-SS.zip` in Downloads, written whole or not at all.
fn save_backup(conn: &rusqlite::Connection, name: &str) -> Result<std::path::PathBuf, String> {
    let dir = dirs::download_dir().or_else(dirs::home_dir).ok_or("Downloads folder not found")?;
    backup::save(conn, &dir, name, &alerts::local_now(), &images::dir()?)
}

/// Changes the show / hide shortcut, keeps it, and re-labels the tray.
#[tauri::command]
fn set_hotkey(app: AppHandle, db: State<Db>, shortcut: String) -> Result<HotkeyStatus, String> {
    let status = hotkey::change(&app, shortcut.trim())?;
    {
        let conn = db.0.lock().unwrap();
        db::set_setting(&conn, "hotkey", &status.shortcut)?;
    }
    tray::apply_locale(&app, read_locale(&db), &status.label);
    Ok(status)
}

#[tauri::command]
fn pause_hotkey(app: AppHandle, paused: bool) {
    hotkey::pause(&app, paused);
}

#[tauri::command]
fn hide_main_window(app: AppHandle) {
    window::hide(&app);
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// A startup failure the user has to see: the installed build has no console.
fn show_fatal(message: &str) {
    eprintln!("[vity] {message}");
    #[cfg(windows)]
    {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn MessageBoxW(hwnd: *mut std::ffi::c_void, text: *const u16, caption: *const u16, kind: u32) -> i32;
        }
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        const MB_ICONERROR: u32 = 0x10;
        unsafe { MessageBoxW(std::ptr::null_mut(), wide(message).as_ptr(), wide("vity").as_ptr(), MB_ICONERROR) };
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Started by an AI client: an MCP server on stdio, without any window. Before
    // the single-instance plugin, which would hand this launch to the running app.
    if std::env::args().any(|a| a == mcp::ARG) {
        if let Err(e) = mcp::serve() {
            eprintln!("[vity mcp] {e}");
            std::process::exit(1);
        }
        return;
    }
    tauri::Builder::default()
        // Must be first: a second launch just brings the running window to front.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            window::show(app);
        }))
        .plugin(clock::plugin())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().args([HIDDEN_ARG]).build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(HotkeyState::default())
        .register_asynchronous_uri_scheme_protocol(images::SCHEME, |_ctx, request, responder| {
            let path = request.uri().path().to_string();
            tauri::async_runtime::spawn_blocking(move || responder.respond(images::serve(&path)));
        })
        .setup(|app| {
            let conn = db::open().map_err(|e| {
                let message = format!("Database: {e}");
                show_fatal(&message);
                message
            })?;
            if let Err(e) = onboarding::run(&conn, sys_locale::get_locale().as_deref()) {
                eprintln!("[vity] first launch setup failed: {e}");
            }
            let shortcut = db::get_setting(&conn, "hotkey")?.unwrap_or_else(|| db::DEFAULT_HOTKEY.into());
            let want_autostart = db::setting_enabled(&conn, "autostart");
            let updated = updates::take_show_next(&conn);
            let db = Db(Mutex::new(conn));
            let locale = read_locale(&db);
            app.manage(db);

            if let Some(main) = app.get_webview_window(window::MAIN) {
                icon::set_for(&main.as_ref().window());
            }
            let handle = app.handle().clone();
            // The clock: moves sessions along, rings, and shows the bar.
            alert_window::start(&handle);
            let status = hotkey::register(&handle, &shortcut);
            tray::create(app, locale, &status.label)?;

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

            // Started at login, it stays in the tray, its page at rest until shown;
            // restarted by an update the user asked for, it shows.
            if std::env::args().any(|a| a == HIDDEN_ARG) && !updated {
                window::hide(&handle);
            } else {
                window::show(&handle);
            }
            Ok(())
        })
        .on_window_event(|win, event| match event {
            // The close button sends the app back to the tray; "Quit" lives in the tray menu.
            WindowEvent::CloseRequested { api, .. } if win.label() == window::MAIN => {
                api.prevent_close();
                window::hide(win.app_handle());
            }
            WindowEvent::ScaleFactorChanged { .. } => icon::set_for(win),
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            get_app_status,
            get_locale,
            set_locale,
            alert_window::window_ready,
            set_autostart,
            get_autostart_setting,
            open_data_dir,
            data_export,
            data_import,
            images::image_save,
            set_hotkey,
            pause_hotkey,
            hide_main_window,
            quit_app,
            alerts_cmd::alerts_list,
            alerts_cmd::alerts_fired,
            alerts_cmd::alerts_recent,
            alerts_cmd::alerts_between,
            alerts_cmd::alert_create,
            alerts_cmd::alert_update,
            alerts_cmd::alert_delete,
            alerts_cmd::alert_done,
            alerts_cmd::alert_snooze,
            alerts_cmd::open_page,
            alerts_cmd::open_today,
            bar::bar_enabled_get,
            bar::bar_enabled_set,
            bar::bar_position_get,
            bar::bar_position_set,
            bar::bar_side,
            bar::bar_fit,
            updates::updates_check_get,
            updates::updates_check_set,
            updates::updates_show_next,
            sessions_cmd::sessions_list,
            sessions_cmd::session_get,
            sessions_cmd::sessions_for_page,
            sessions_cmd::carry_over_get,
            sessions_cmd::carry_over_set,
            sessions_cmd::session_active,
            sessions_cmd::sessions_ringing,
            sessions_cmd::session_create,
            sessions_cmd::session_update,
            sessions_cmd::session_update_following,
            sessions_cmd::session_delete,
            sessions_cmd::session_start,
            sessions_cmd::session_pause,
            sessions_cmd::session_resume,
            sessions_cmd::session_finish,
            sessions_cmd::session_extend,
            sessions_cmd::session_snooze,
            sessions_cmd::session_skip,
            sessions_cmd::session_reschedule,
            sessions_cmd::pause_reminder_get,
            sessions_cmd::pause_reminder_set,
            notes_cmd::spaces_list,
            notes_cmd::trash_days_get,
            notes_cmd::trash_days_set,
            notes_cmd::space_create,
            notes_cmd::space_rename,
            notes_cmd::space_set_color,
            notes_cmd::space_set_icon,
            notes_cmd::space_set_description,
            notes_cmd::space_delete,
            notes_cmd::pages_list,
            notes_cmd::page_get,
            notes_cmd::page_create,
            notes_cmd::page_update,
            notes_cmd::page_move,
            notes_cmd::page_pin,
            notes_cmd::page_trash,
            notes_cmd::page_restore,
            notes_cmd::trash_list,
            notes_cmd::trash_purge,
            notes_cmd::search,
            mcp::mcp_status,
            onboarding::onboarding_get,
            onboarding::onboarding_set,
            onboarding::onboarding_finish,
            onboarding::profile_get,
            onboarding::profile_set,
        ])
        .run(tauri::generate_context!())
        .expect("error while running vity");
}
