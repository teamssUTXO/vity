import { call } from "./call";

/** Something started from an alert, shown in the thin "in progress" bar and on Today. */
export type FocusItem = {
  alert_id: number;
  message: string;
  page_id: number | null;
  page_title: string | null;
  /** Local time it was started, `YYYY-MM-DDTHH:MM:SS`. */
  started_at: string;
};

/** Sent by the backend when in-progress items start or end. */
export const FOCUS_CHANGED = "focus-changed";

/** Where the bars appear by default. */
export const FOCUS_POSITIONS = ["top-center", "top-left", "top-right", "bottom-left", "bottom-right"] as const;
export type FocusPosition = (typeof FOCUS_POSITIONS)[number];

export const focus = {
  list: () => call<FocusItem[]>("focus_list"),
  get: (alertId: number) => call<FocusItem | null>("focus_get", { alertId }),
  /** Ends it and closes its bar; `done` also marks the linked note done. */
  close: (alertId: number, done: boolean) => call<void>("focus_close", { alertId, done }),
  popupEnabled: () => call<boolean>("start_popup_get"),
  setPopup: (enabled: boolean) => call<boolean>("start_popup_set", { enabled }),
  position: () => call<FocusPosition>("focus_position_get"),
  setPosition: (position: FocusPosition) => call<FocusPosition>("focus_position_set", { position }),
  /** After a drag: moves the bar back inside the screen, off the taskbar. */
  fit: (alertId: number) => call<void>("focus_fit", { alertId }),
  /** Widens the bar's window to the full bar, or back to its timer; says which way it grows. */
  expand: (alertId: number, open: boolean) => call<"left" | "center" | "right">("focus_expand", { alertId, open }),
};

/** Time since a local `YYYY-MM-DDTHH:MM:SS`, like a call timer: "4:07", "1:02:30". */
export function elapsed(local: string) {
  const s = Math.max(0, Math.floor((Date.now() - new Date(local).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
