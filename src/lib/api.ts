import { invoke } from "@tauri-apps/api/core";
import type { Locale } from "../i18n";

export type HotkeyStatus = {
  shortcut: string;
  /** As the keyboard shows it: punctuation keys by the character they type here. */
  label: string;
  registered: boolean;
  /** Raw OS error; the UI shows its own translated message. */
  error: string | null;
};

export type AppStatus = {
  version: string;
  dev: boolean;
  db_path: string;
  hotkey: HotkeyStatus;
  autostart_enabled: boolean;
};

export const api = {
  getAppStatus: () => invoke<AppStatus>("get_app_status"),
  getLocale: () => invoke<Locale>("get_locale"),
  /** The window this page is in opened hidden: its page is drawn, it can show. */
  windowReady: () => invoke<void>("window_ready"),
  setLocale: (locale: Locale) => invoke<void>("set_locale", { locale }),
  /** The saved choice; the installed build applies it to the Windows Run entry. */
  getAutostart: () => invoke<boolean>("get_autostart_setting"),
  setAutostart: (enabled: boolean) => invoke<boolean>("set_autostart", { enabled }),
  openDataDir: () => invoke<void>("open_data_dir"),
  /** Writes all the data and its images to a zip in Downloads, shown in Explorer; returns its path. */
  exportData: () => invoke<string>("data_export"),
  /** Replaces all the data with a backup file's (a zip, or a .json alone); returns where the data before was saved. */
  importData: (file: Uint8Array) => invoke<string>("data_import", file),
  /** Takes the new show / hide shortcut, or fails and keeps the old one. */
  setHotkey: (shortcut: string) => invoke<HotkeyStatus>("set_hotkey", { shortcut }),
  /** Lets go of the shortcut while a new one is typed. */
  pauseHotkey: (paused: boolean) => invoke<void>("pause_hotkey", { paused }),
  hideMainWindow: () => invoke<void>("hide_main_window"),
  quitApp: () => invoke<void>("quit_app"),
};
