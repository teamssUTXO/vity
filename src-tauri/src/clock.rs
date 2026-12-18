//! What time it is for vity. A debug build may run shifted by `VITY_CLOCK_OFFSET_MS`:
//! the end-to-end tests start the day at 08:00 whatever the hour, so none waits for
//! daytime. The backend and every window take the same shift, and keep ticking.

use std::sync::OnceLock;

use chrono::{Duration, NaiveDateTime};
use tauri::plugin::TauriPlugin;
use tauri::Runtime;

const OFFSET_VAR: &str = "VITY_CLOCK_OFFSET_MS";

/// Milliseconds added to the real clock: 0 unless a debug build was given some.
pub fn offset_ms() -> i64 {
    static OFFSET: OnceLock<i64> = OnceLock::new();
    *OFFSET.get_or_init(|| chosen_offset(std::env::var(OFFSET_VAR).ok().as_deref(), cfg!(debug_assertions)))
}

/// The shift `VITY_CLOCK_OFFSET_MS` names, heeded by a debug build only.
fn chosen_offset(var: Option<&str>, debug: bool) -> i64 {
    match var {
        Some(v) if debug => v.trim().parse().unwrap_or_else(|_| panic!("{OFFSET_VAR} must be a whole number of milliseconds, not \"{v}\"")),
        _ => 0,
    }
}

/// Local time, shifted as set.
pub fn local_now() -> NaiveDateTime {
    chrono::Local::now().naive_local() + Duration::milliseconds(offset_ms())
}

/// Puts the same shift in every window's `Date`, before the page's own scripts run.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    let builder = tauri::plugin::Builder::new("clock");
    match offset_ms() {
        0 => builder.build(),
        off => builder.js_init_script(window_script(off)).build(),
    }
}

/// `Date` as the page sees it: now and `new Date()` shifted, a date given kept as given.
fn window_script(off: i64) -> String {
    format!(
        "(() => {{
  const Real = Date;
  const now = () => Real.now() + {off};
  function Shifted(...args) {{
    if (!new.target) return new Real(now()).toString();
    return args.length ? new Real(...args) : new Real(now());
  }}
  Shifted.prototype = Real.prototype;
  Shifted.now = now;
  Shifted.parse = Real.parse;
  Shifted.UTC = Real.UTC;
  globalThis.Date = Shifted;
}})();"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_shift_is_for_a_debug_build_only() {
        assert_eq!(chosen_offset(Some("3600000"), true), 3_600_000);
        assert_eq!(chosen_offset(Some("-90000"), true), -90_000);
        assert_eq!(chosen_offset(Some("3600000"), false), 0);
        assert_eq!(chosen_offset(None, true), 0);
    }

    #[test]
    #[should_panic(expected = "whole number of milliseconds")]
    fn a_shift_that_is_not_a_number_is_refused() {
        chosen_offset(Some("08:00"), true);
    }
}
