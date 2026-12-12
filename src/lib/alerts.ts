import { call } from "./call";
import { formatDay, todayIso, toIsoDay } from "./dates";

export type Recurrence = "daily" | "weekdays" | "weekly";
export const RECURRENCES: Recurrence[] = ["daily", "weekdays", "weekly"];
/** The one delay a call offers ("in 5 minutes"), so putting things off stays the exception. */
export const LATER = 5;

export type Alert = {
  id: number;
  message: string;
  /** Local time, `YYYY-MM-DDTHH:MM`. */
  fire_at: string;
  recurrence: Recurrence | null;
  /** End of a snooze, local `YYYY-MM-DDTHH:MM:SS`. */
  snoozed_until: string | null;
  page_id: number | null;
  page_title: string | null;
  /** Full screen; otherwise a card in a corner. */
  important: boolean;
  state: "pending" | "fired" | "done" | "cancelled";
  source: string;
  created_at: string;
  /** Last change: for a done alert, when it was answered (UTC). */
  updated_at: string;
};

/** One answer to a reminder, for "Lately". */
export type AlertAction = "done" | "snoozed";
export type AlertLogEntry = {
  id: number;
  alert_id: number | null;
  message: string;
  action: AlertAction;
  /** Local time, `YYYY-MM-DDTHH:MM:SS`. */
  at: string;
};

/** A reminder on a day, for the review: when it was done, or when it is due. */
export type DayMark = {
  alert_id: number | null;
  message: string;
  /** Local `YYYY-MM-DDTHH:MM`. */
  at: string;
  done: boolean;
  important: boolean;
  page_title: string | null;
};

export type AlertInput = {
  message: string;
  fire_at: string;
  recurrence: Recurrence | null;
  page_id: number | null;
  important?: boolean;
};

/** Sent by the backend when the alerts on screen change. */
export const ALERTS_CHANGED = "alerts-changed";

export const alerts = {
  /** Still to come or on screen, soonest first; `limit` at a time when given. */
  list: (limit?: number, offset = 0) => call<Alert[]>("alerts_list", { limit, offset }),
  fired: () => call<Alert[]>("alerts_fired"),
  /** Answered lately, most recent first. */
  recent: (limit = 5) => call<AlertLogEntry[]>("alerts_recent", { limit }),
  /** The reminders of the days `from` to `to`: done then, or still to come then. */
  between: (from: string, to: string) => call<DayMark[]>("alerts_between", { from, to }),
  create: (input: AlertInput) => call<Alert>("alert_create", { input }),
  update: (id: number, input: AlertInput) => call<Alert>("alert_update", { id, input }),
  remove: (id: number) => call<void>("alert_delete", { id }),
  done: (id: number) => call<Alert>("alert_done", { id }),
  snooze: (id: number, minutes: number) => call<Alert>("alert_snooze", { id, minutes }),
  openPage: (id: number) => call<void>("open_page", { id }),
  /** Shows the main window on Today. */
  openToday: () => call<void>("open_today"),
};

/** When the alert shows next: the end of its snooze, or its time. */
export const nextTime = (a: Alert) => (a.snoozed_until ?? a.fire_at).slice(0, 16);

/** "Today 15:00", "Tomorrow 09:30", "2 Dec 18:00". */
export function formatWhen(localTime: string, intl: string, words: { today: string; tomorrow: string }) {
  const [day, time] = localTime.split("T");
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const label = day === todayIso() ? words.today : day === toIsoDay(tomorrow) ? words.tomorrow : formatDay(day, intl);
  return `${label} ${time.slice(0, 5)}`;
}
