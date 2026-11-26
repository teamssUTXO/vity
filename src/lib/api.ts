import { invoke } from "@tauri-apps/api/core";

export type HotkeyStatus = {
  shortcut: string;
  registered: boolean;
  error: string | null;
};

export type AppStatus = {
  version: string;
  dev: boolean;
  db_path: string;
  hotkey: HotkeyStatus;
  hotkey_label: string;
  autostart_enabled: boolean;
};

export const api = {
  getAppStatus: () => invoke<AppStatus>("get_app_status"),
  hideMainWindow: () => invoke<void>("hide_main_window"),
  quitApp: () => invoke<void>("quit_app"),
};
