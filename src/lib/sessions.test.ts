import { expect, test } from "vitest";
import { en } from "../i18n/en";
import { fr } from "../i18n/fr";
import {
  clock,
  colorOf,
  EVERY_DAY,
  formatDuration,
  fromMin,
  repeatLabel,
  sameRepeat,
  shownNow,
  toMin,
  WEEKDAYS,
  weekdayBit,
  WEEKEND,
  workedSecs,
  type Session,
} from "./sessions";

// Time, durations and repeats as vity shows them: no app needed.

/** The app's own words, placeholders filled. */
const words =
  (messages: Record<string, string>) =>
  (key: string, vars: Record<string, string | number> = {}) =>
    messages[key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name]));

const session = (over: Partial<Session>) =>
  ({ id: 1, title: "", day: "2026-12-16", start: null, end: null, color: null, space_color: null, state: "planned", worked_secs: 0, run_started_at: null, ...over }) as Session;

test("a time of day goes to minutes and back, kept within the day", () => {
  expect(toMin("00:00")).toBe(0);
  expect(toMin("09:05")).toBe(545);
  expect(toMin("23:59")).toBe(1439);
  expect(fromMin(545)).toBe("09:05");
  expect(fromMin(90.4)).toBe("01:30");
  expect(fromMin(-10)).toBe("00:00");
  expect(fromMin(24 * 60 + 30)).toBe("23:59");
  for (const time of ["00:00", "07:30", "12:45", "23:59"]) expect(fromMin(toMin(time))).toBe(time);
});

test("a duration reads in minutes, hours, or both; a timer like a call's", () => {
  const t = words(en);
  expect(formatDuration(t, 38 * 60)).toBe("38 min");
  expect(formatDuration(t, 2 * 3600)).toBe("2 h");
  expect(formatDuration(t, 3600 + 5 * 60)).toBe("1 h 05");
  expect(formatDuration(t, 29)).toBe("0 min");
  expect(formatDuration(t, -60)).toBe("0 min");
  expect(clock(247)).toBe("4:07");
  expect(clock(3750)).toBe("1:02:30");
  expect(clock(-3)).toBe("0:00");
});

test("a repeat is named by its days, in the language shown", () => {
  const monday = weekdayBit("2026-12-14");
  const sunday = weekdayBit("2026-12-20");
  expect([monday, sunday]).toEqual([1, 64]);
  const label = (weekdays: number, messages: Record<string, string> = en, intl = "en") => repeatLabel(words(messages), intl, { weekdays, until: null });
  expect(label(EVERY_DAY)).toBe("Every day");
  expect(label(WEEKDAYS)).toBe("Weekdays");
  expect(label(WEEKEND)).toBe("On weekends");
  expect(label(monday)).toBe("Every Monday");
  expect(label(0b001_0101)).toBe("Mon, Wed, Fri");
  expect(label(monday, fr, "fr")).toMatch(/lundi/);
});

test("two repeats are the same when their days and their end are", () => {
  expect(sameRepeat(null, null)).toBe(true);
  expect(sameRepeat({ weekdays: WEEKDAYS, until: null }, null)).toBe(false);
  expect(sameRepeat({ weekdays: WEEKDAYS, until: null }, { weekdays: WEEKDAYS, until: null })).toBe(true);
  expect(sameRepeat({ weekdays: WEEKDAYS, until: "2027-01-01" }, { weekdays: WEEKDAYS, until: null })).toBe(false);
  expect(sameRepeat({ weekdays: WEEKDAYS, until: null }, { weekdays: WEEKEND, until: null })).toBe(false);
});

test("a session's colour is its own, else its space's, else grey", () => {
  expect(colorOf({ color: "teal", space_color: "rose" })).toBe("teal");
  expect(colorOf({ color: null, space_color: "rose" })).toBe("rose");
  expect(colorOf({ color: null, space_color: null })).toBe("gray");
});

test("the day's card shows the session under way, else the next one still to end", () => {
  const now = toMin("10:00");
  const past = session({ id: 1, start: "08:00", end: "09:00" });
  const later = session({ id: 2, start: "14:00", end: "15:00" });
  const soon = session({ id: 3, start: "11:00", end: "12:00" });
  const loose = session({ id: 4 });
  const done = session({ id: 5, start: "09:30", end: "10:30", state: "done" });
  expect(shownNow([past, later, soon, loose, done], now)?.id).toBe(3);
  // Still on until its end: it shows past its start.
  expect(shownNow([session({ id: 6, start: "09:00", end: "10:30" }), soon], now)?.id).toBe(6);
  expect(shownNow([soon, session({ id: 7, state: "paused" })], now)?.id).toBe(7);
  expect(shownNow([past, loose, done], now)).toBeUndefined();
});

test("time worked counts the run still open", () => {
  const now = Date.parse("2026-12-16T10:00:00");
  expect(workedSecs(session({ worked_secs: 600 }), now)).toBe(600);
  expect(workedSecs(session({ worked_secs: 600, run_started_at: "2026-12-16T09:58:30" }), now)).toBe(690);
  // A clock a little behind never takes time off.
  expect(workedSecs(session({ worked_secs: 600, run_started_at: "2026-12-16T10:00:05" }), now)).toBe(600);
});
