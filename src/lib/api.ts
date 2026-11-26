import { invoke } from "@tauri-apps/api/core";
import type { Locale } from "../i18n";

export type HotkeyStatus = {
  shortcut: string;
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
  setLocale: (locale: Locale) => invoke<void>("set_locale", { locale }),
  hideMainWindow: () => invoke<void>("hide_main_window"),
  quitApp: () => invoke<void>("quit_app"),
};
