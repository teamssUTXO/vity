//! vity's icon on its windows and in the tray, at the size Windows draws each one.
//!
//! Tauri gives every window one 32 px picture of the app icon, as its small icon only:
//! it reads the icon size before the app turns DPI aware, and sets no big icon. The
//! taskbar then stretches that small icon to its own size (48 px at 200 %) and blurs it.
//! Here each window gets both icons straight from the exe's icon.ico, which holds a
//! picture for every size: the small one at the small icon size of its screen, the big
//! one at the taskbar's.

#[cfg(windows)]
mod win {
    use std::ffi::c_void;
    use std::sync::Mutex;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn LoadImageW(instance: *mut c_void, name: *const u16, kind: u32, cx: i32, cy: i32, flags: u32) -> *mut c_void;
        fn PostMessageW(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> i32;
        fn GetDpiForWindow(hwnd: *mut c_void) -> u32;
        fn GetDpiForSystem() -> u32;
        fn GetSystemMetricsForDpi(index: i32, dpi: u32) -> i32;
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetModuleHandleW(name: *const u16) -> *mut c_void;
    }

    const IMAGE_ICON: u32 = 1;
    const WM_SETICON: u32 = 0x0080;
    const ICON_SMALL: usize = 0;
    const ICON_BIG: usize = 1;
    const SM_CXSMICON: i32 = 49;
    /// Where tauri-build puts icon.ico in the exe (`WINDOWS_APP_ICON_RESOURCE_ID`).
    const APP_ICON: usize = 32512;

    /// Icons loaded so far, one per size, kept for the app's life: windows come and go.
    static LOADED: Mutex<Vec<(i32, usize)>> = Mutex::new(Vec::new());

    /// The app icon's picture of `size` px.
    fn icon(size: i32) -> Option<usize> {
        let mut loaded = LOADED.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(&(_, h)) = loaded.iter().find(|(s, _)| *s == size) {
            return Some(h);
        }
        let h = unsafe { LoadImageW(GetModuleHandleW(std::ptr::null()), APP_ICON as *const u16, IMAGE_ICON, size, size, 0) } as usize;
        (h != 0).then(|| {
            loaded.push((size, h));
            h
        })
    }

    /// The small icon size at `dpi`: 16 px at 100 %, 32 at 200 %.
    pub fn small(dpi: u32) -> u32 {
        unsafe { GetSystemMetricsForDpi(SM_CXSMICON, dpi) }.max(16) as u32
    }

    pub fn set(hwnd: *mut c_void) {
        let dpi = unsafe { GetDpiForWindow(hwnd) };
        if dpi == 0 {
            return;
        }
        let small = small(dpi) as i32;
        // The taskbar draws a window's big icon at 24 px a scale, one and a half small icons,
        // and shrinks a bigger one (the usual 32 px a scale) as softly as it stretches.
        for (kind, size) in [(ICON_SMALL, small), (ICON_BIG, small * 3 / 2)] {
            if let Some(h) = icon(size) {
                // Posted: windows are built from other threads too, never to wait on the UI one.
                unsafe { PostMessageW(hwnd, WM_SETICON, kind, h as isize) };
            }
        }
    }

    pub fn system_dpi() -> u32 {
        unsafe { GetDpiForSystem() }
    }
}

/// Gives a window vity's icon at the sizes for its screen; again when it moves to another.
pub fn set_for(window: &tauri::Window) {
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        win::set(hwnd.0);
    }
    #[cfg(not(windows))]
    let _ = window;
}

/// vity's icon for the tray, which Windows draws at the small icon size of the main screen.
pub fn tray(app: &tauri::App) -> Option<tauri::image::Image<'_>> {
    #[cfg(windows)]
    if let Ok(icon) = tauri::image::Image::from_app_icon_resource(win::small(win::system_dpi())) {
        return Some(icon);
    }
    app.default_window_icon().cloned()
}
