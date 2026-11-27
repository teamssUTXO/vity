import { call } from "./call";

/**
 * Colours a session or a space can take (see sessions.rs); none is grey. In the
 * order new spaces take them: neighbours stay apart, colour blindness included
 * (checked with the dataviz palette validator).
 */
export const COLORS = ["indigo", "amber", "teal", "rose", "sky", "orange", "green", "violet"] as const;
export type Color = (typeof COLORS)[number];

/** Ink and tint of each colour, grey included: soft enough for a calm agenda. */
export const TINT: Record<Color | "gray", { ink: string; bg: string }> = {
  indigo: { ink: "#4f46e5", bg: "#eef0ff" },
  amber: { ink: "#ca8a04", bg: "#fdf6dc" },
  teal: { ink: "#0d9488", bg: "#e2f5f2" },
  rose: { ink: "#e11d48", bg: "#fdebee" },
  sky: { ink: "#0284c7", bg: "#e6f4fd" },
  orange: { ink: "#ea580c", bg: "#fdeee3" },
  green: { ink: "#16a34a", bg: "#e7f7ec" },
  violet: { ink: "#9333ea", bg: "#f4ebfe" },
  gray: { ink: "#737373", bg: "#f2f2f2" },
};

export type SessionState = "planned" | "running" | "paused" | "done" | "stopped" | "skipped" | "missed";

export type Session = {
  id: number;
  title: string;
  /** Local `YYYY-MM-DD`. */
  day: string;
  /** `HH:MM`, both set or both null (a session for the day, at no set time). */
  start: string | null;
  end: string | null;
  /** Picked for this session; null follows its space. */
  color: Color | null;
  /** Space of its first note, and that space's colour. */
  space_id: number | null;
  space_color: Color | null;
  pages: { id: number; title: string; space_id: number | null }[];
  alert_start: boolean;
  alert_end: boolean;
  state: SessionState;
  /** Minutes added past the planned end. */
  extra_min: number;
  /** When it rings next, local `YYYY-MM-DDTHH:MM:SS`. */
  call_at: string | null;
  carried_from: string | null;
  /** Seconds worked in closed runs; add the open run for live time. */
  worked_secs: number;
  run_started_at: string | null;
  /** When the break began (paused) or when it ended. */
  last_run_end: string | null;
  source: string;
};

export type SessionInput = {
  title: string;
  day: string;
  start: string | null;
  end: string | null;
  color: Color | null;
  page_ids: number[];
  alert_start: boolean;
  alert_end: boolean;
};

/** Sent by the backend when sessions change (by the user or by the clock). */
export const SESSIONS_CHANGED = "sessions-changed";

export const sessions = {
  /** From one day to another, both included, in day and time order. */
  list: (from: string, to: string) => call<Session[]>("sessions_list", { from, to }),
  forPage: (pageId: number) => call<Session[]>("sessions_for_page", { pageId }),
  get: (id: number) => call<Session>("session_get", { id }),
  /** The one running or on a break. */
  active: () => call<Session | null>("session_active"),
  /** Ringing now: their start, their end, or a break running long. */
  ringing: () => call<Session[]>("sessions_ringing"),
  create: (input: SessionInput) => call<Session>("session_create", { input }),
  update: (id: number, input: SessionInput) => call<Session>("session_update", { id, input }),
  remove: (id: number) => call<void>("session_delete", { id }),
  /** Starts it now; one without times runs `until` (`HH:MM`). Ends the one running. */
  start: (id: number, until?: string) => call<Session>("session_start", { id, until }),
  pause: (id: number) => call<Session>("session_pause", { id }),
  resume: (id: number) => call<Session>("session_resume", { id }),
  /** `done`: finished; otherwise stopped (it can start again while its slot lasts). */
  finish: (id: number, done: boolean) => call<Session>("session_finish", { id, done }),
  extend: (id: number, minutes: number) => call<Session>("session_extend", { id, minutes }),
  snooze: (id: number, minutes: number) => call<Session>("session_snooze", { id, minutes }),
  /** "Not today": returns the copy waiting on the next day. */
  skip: (id: number) => call<Session>("session_skip", { id }),
  reschedule: (id: number, day: string, start: string | null, end: string | null) =>
    call<Session>("session_reschedule", { id, day, start, end }),
  carryOverEnabled: () => call<boolean>("carry_over_get"),
  /** Minutes on a break before "still on a break?" rings; 0 is never. */
  pauseReminder: () => call<number>("pause_reminder_get"),
  setPauseReminder: (minutes: number) => call<number>("pause_reminder_set", { minutes }),
  setCarryOver: (enabled: boolean) => call<boolean>("carry_over_set", { enabled }),
};

export const inputOf = (s: Session): SessionInput => ({
  title: s.title,
  day: s.day,
  start: s.start,
  end: s.end,
  color: s.color,
  page_ids: s.pages.map((p) => p.id),
  alert_start: s.alert_start,
  alert_end: s.alert_end,
});

/** Its colour: picked, else its space's, else grey (no note). */
export const colorOf = (s: Pick<Session, "color" | "space_color">): Color | "gray" => s.color ?? s.space_color ?? "gray";

export const isActive = (s: Session) => s.state === "running" || s.state === "paused";
export const isOver = (s: Session) => s.state === "done" || s.state === "stopped";

/** `HH:MM` ↔ minutes since midnight. */
export const toMin = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const fromMin = (min: number) => {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(min)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** Minutes since midnight now, and the local `HH:MM`. */
export const nowMin = (d = new Date()) => d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;

/** Seconds worked so far, the open run included. */
export const workedSecs = (s: Session, now = Date.now()) =>
  s.worked_secs + (s.run_started_at ? Math.max(0, Math.floor((now - new Date(s.run_started_at).getTime()) / 1000)) : 0);

/** End with the minutes added, in minutes since midnight. */
export const endMin = (s: Session) => (s.end ? toMin(s.end) + s.extra_min : null);

type DurationKey = "duration.m" | "duration.h" | "duration.hm";
/** "38 min", "2 h", "1 h 05". */
export function formatDuration(t: (key: DurationKey, vars: Record<string, string | number>) => string, secs: number) {
  const m = Math.max(0, Math.round(secs / 60));
  const h = Math.floor(m / 60);
  if (!h) return t("duration.m", { m });
  return m % 60 ? t("duration.hm", { h, m: String(m % 60).padStart(2, "0") }) : t("duration.h", { h });
}

/** Like a call timer: "4:07", "1:02:30". */
export function clock(secs: number) {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
