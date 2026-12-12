import { call } from "./call";

/**
 * Colours a session or a space can take (see sessions.rs); none is grey. In the
 * order new spaces take them: neighbours stay apart, colour blindness included
 * (checked with the dataviz palette validator).
 */
export const COLORS = ["indigo", "amber", "teal", "rose", "sky", "orange", "green", "violet"] as const;
export type Color = (typeof COLORS)[number];

/**
 * Each colour, grey included: `ink` for marks (a dot, a bar, an icon: 3:1 on white
 * at least), `bg` for a soft tint, `text` for words set on that tint (4.5:1 on it).
 * A colour never writes words straight on white: they stay ink.
 */
export const TINT: Record<Color | "gray", { ink: string; bg: string; text: string }> = {
  indigo: { ink: "#4f46e5", bg: "#eef0ff", text: "#4338ca" },
  amber: { ink: "#d97706", bg: "#fdf6dc", text: "#a16207" },
  teal: { ink: "#0d9488", bg: "#e2f5f2", text: "#0f766e" },
  rose: { ink: "#e11d48", bg: "#fdebee", text: "#be123c" },
  sky: { ink: "#0284c7", bg: "#e6f4fd", text: "#0369a1" },
  orange: { ink: "#ea580c", bg: "#fdeee3", text: "#c2410c" },
  green: { ink: "#16a34a", bg: "#e7f7ec", text: "#15803d" },
  violet: { ink: "#9333ea", bg: "#f4ebfe", text: "#7e22ce" },
  gray: { ink: "#737373", bg: "#f2f2f2", text: "#525252" },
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
  /** `trashed`: still linked, shown as in the trash. */
  pages: { id: number; title: string; space_id: number | null; trashed: boolean }[];
  alert_start: boolean;
  alert_end: boolean;
  state: SessionState;
  /** Minutes added past the planned end. */
  /** Its end was pushed back ("+15 min"): it rings right at its end from then on. */
  extended: boolean;
  /** When it rings next, local `YYYY-MM-DDTHH:MM:SS`. */
  call_at: string | null;
  carried_from: string | null;
  /** Seconds worked in closed runs; add the open run for live time. */
  worked_secs: number;
  run_started_at: string | null;
  /** When the break began (paused) or when it ended. */
  last_run_end: string | null;
  source: string;
  /** The series it comes from, and how that series repeats. */
  series_id: number | null;
  repeat: Repeat | null;
};

/** How a session repeats (see series.rs). */
export type Repeat = {
  /** Days of the week it comes back on: bit 0 is Monday, bit 6 Sunday. */
  weekdays: number;
  /** Last day it comes back; null repeats for good. */
  until: string | null;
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
  /** With `repeat`, starts a series and returns its first session. */
  create: (input: SessionInput, repeat: Repeat | null = null) => call<Session>("session_create", { input, repeat }),
  /** This session only, even in a series. */
  update: (id: number, input: SessionInput) => call<Session>("session_update", { id, input }),
  /**
   * This session and its series from it on: with a repeat the series changes (or
   * starts here), without one it ends with this session.
   */
  updateFollowing: (id: number, input: SessionInput, repeat: Repeat | null) =>
    call<Session>("session_update_following", { id, input, repeat }),
  /** With `following`, its series ends before it. */
  remove: (id: number, following = false) => call<void>("session_delete", { id, following }),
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

/** Whether it can move as it is: not started, or never done. */
export const canMove = (s: Session) => s.state === "planned" || s.state === "missed" || s.state === "skipped";

/**
 * Puts a session on a day, at these times (none: any time). One that can move
 * moves; one under way or over is planned again there. Given a time it had not,
 * it rings when it starts, like a session planned with one.
 */
export function moveSession(s: Session, day: string, start: string | null, end: string | null) {
  if (!canMove(s)) return sessions.reschedule(s.id, day, start, end);
  const ring = start !== null && (s.start === null || s.alert_start);
  return sessions.update(s.id, { ...inputOf(s), day, start, end, alert_start: ring, alert_end: start !== null && s.alert_end });
}

/** Its colour: picked, else its space's, else grey (no note). */
export const colorOf = (s: Pick<Session, "color" | "space_color">): Color | "gray" => s.color ?? s.space_color ?? "gray";

export const isActive = (s: Session) => s.state === "running" || s.state === "paused";
export const isOver = (s: Session) => s.state === "done" || s.state === "stopped";

/** What the day's card shows now: the session running or paused, else the next one with a time still to come. */
export function shownNow(day: Session[], now: number): Session | undefined {
  return (
    day.find(isActive) ??
    day.filter((s) => s.state === "planned" && s.end && toMin(s.end) > now).sort((a, b) => toMin(a.start!) - toMin(b.start!))[0]
  );
}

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

/** The last minute a session can end at: its day's 23:59. */
export const LAST_MIN = 24 * 60 - 1;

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

/** Weekday masks (bit 0 is Monday). */
export const EVERY_DAY = 0b111_1111;
export const WEEKDAYS = 0b001_1111;
export const WEEKEND = 0b110_0000;
/** The bit of the weekday of a `YYYY-MM-DD` day. */
export const weekdayBit = (day: string) => 1 << ((new Date(`${day}T12:00:00`).getDay() + 6) % 7);

export const sameRepeat = (a: Repeat | null, b: Repeat | null) =>
  a === b || (!!a && !!b && a.weekdays === b.weekdays && (a.until ?? null) === (b.until ?? null));

/** The days of a mask, Monday first, as dates of a week (to name them with Intl). */
export const maskDays = (mask: number) =>
  Array.from({ length: 7 }, (_, i) => i).filter((i) => mask & (1 << i)).map((i) => new Date(2024, 0, 1 + i));

type RepeatKey = "repeat.daily" | "repeat.weekdays" | "repeat.weekend" | "repeat.weekly";
/** "Every day", "Weekdays", "Every Monday", "Mon, Wed, Fri". */
export function repeatLabel(t: (key: RepeatKey, vars?: Record<string, string>) => string, intl: string, r: Repeat) {
  if (r.weekdays === EVERY_DAY) return t("repeat.daily");
  if (r.weekdays === WEEKDAYS) return t("repeat.weekdays");
  if (r.weekdays === WEEKEND) return t("repeat.weekend");
  const days = maskDays(r.weekdays);
  if (days.length === 1) return t("repeat.weekly", { day: new Intl.DateTimeFormat(intl, { weekday: "long" }).format(days[0]) });
  const short = new Intl.DateTimeFormat(intl, { weekday: "short" });
  return days.map((d) => short.format(d)).join(", ");
}
