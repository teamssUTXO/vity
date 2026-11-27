import { call } from "./call";

/** Something started from an alert, shown in a small always-on-top window. */
export type FocusItem = {
  alert_id: number;
  message: string;
  page_id: number | null;
  page_title: string | null;
  /** Local time it was started, `YYYY-MM-DDTHH:MM:SS`. */
  started_at: string;
};

export const focus = {
  get: (alertId: number) => call<FocusItem | null>("focus_get", { alertId }),
  /** Closes the window; `done` also marks the linked note done. */
  close: (alertId: number, done: boolean) => call<void>("focus_close", { alertId, done }),
  popupEnabled: () => call<boolean>("start_popup_get"),
  setPopup: (enabled: boolean) => call<boolean>("start_popup_set", { enabled }),
};
