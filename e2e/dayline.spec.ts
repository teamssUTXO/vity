import { expect, test } from "@playwright/test";
import type { Alert } from "../src/lib/alerts";
import { dayLine } from "../src/lib/dayline";
import type { Session } from "../src/lib/sessions";

// The words under Today's greeting, case by case, on a fixed clock: no app needed.

const DAY = "2026-12-11";
let id = 0;
const session = (over: Partial<Session>): Session => ({
  id: ++id,
  title: "Work",
  day: DAY,
  start: null,
  end: null,
  color: null,
  space_id: null,
  space_color: null,
  pages: [],
  alert_start: false,
  alert_end: false,
  state: "planned",
  extended: false,
  call_at: null,
  carried_from: null,
  worked_secs: 0,
  run_started_at: null,
  last_run_end: null,
  source: "app",
  series_id: null,
  repeat: null,
  ...over,
});
const reminder = (message: string, fire_at: string): Alert =>
  ({ id: ++id, message, fire_at, recurrence: null, snoozed_until: null, page_id: null, page_title: null, important: false, state: "pending", source: "app", created_at: "" }) as Alert;
const at = (time: string) => ({ day: DAY, min: Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) });
const line = (o: { day?: Session[]; wake?: Session[]; reminders?: Alert[]; now: string }) =>
  dayLine({ day: o.day ?? [], wake: o.wake ?? [], reminders: o.reminders ?? [], now: at(o.now) });

test("an empty day is the user's, and their evening too", () => {
  expect(line({ now: "10:00" }).main?.key).toBe("today.lineEmpty");
  expect(line({ now: "19:00" }).main?.key).toBe("today.lineEmptyEvening");
});

test("late at night, it counts what the user wakes up to", () => {
  const tomorrow = [session({ day: "2026-12-12", start: "09:00", end: "10:00" }), session({ day: "2026-12-12" })];
  expect(line({ now: "23:00", wake: tomorrow }).main).toEqual({ key: "today.lineLate", vars: { n: 2 } });
  expect(line({ now: "23:00", wake: tomorrow.slice(0, 1) }).main?.key).toBe("today.lineLateOne");
  expect(line({ now: "23:00" }).main?.key).toBe("today.lineLateNone");
  // Past midnight, the day woken up to is the date already begun.
  expect(line({ now: "01:30", day: [session({ start: "09:00", end: "10:00" })], wake: tomorrow }).main).toEqual({ key: "today.lineLateOne", vars: { n: 1 } });
});

test("a session whose slot went by is offered a new one", () => {
  const day = [session({ title: "Early", start: "08:00", end: "09:00", state: "missed" }), session({ title: "Gym", start: "11:00", end: "12:00", state: "missed" })];
  expect(line({ now: "14:00", day }).main).toEqual({ key: "today.lineMissed", vars: { title: "Gym", time: "11:00" } });
});

test("it never names the session on the day's card, only what comes after", () => {
  const running = session({ title: "Now", start: "14:00", end: "15:00", state: "running" });
  const next = session({ title: "Read", start: "17:00", end: "18:00" });
  expect(line({ now: "14:30", day: [running, next] }).main).toEqual({ key: "today.lineThen", vars: { title: "Read", time: "17:00" } });
  const later = session({ title: "Gym", start: "19:00", end: "20:30" });
  expect(line({ now: "14:30", day: [running, next, later] }).main).toEqual({ key: "today.lineThenMany", vars: { n: 2, time: "20:30" } });
  // The card shows the next one when none runs: it is not named either.
  expect(line({ now: "12:00", day: [next] }).main).toBeNull();
});

test("sessions with no time left to fit are counted", () => {
  expect(line({ now: "10:00", day: [session({})] }).main?.key).toBe("today.lineFitOne");
  expect(line({ now: "10:00", day: [session({}), session({})] }).main).toEqual({ key: "today.lineFit", vars: { n: 2 } });
});

test("a day with all its sessions over is wrapped up", () => {
  const day = [session({ start: "09:00", end: "10:00", state: "done" }), session({ start: "11:00", end: "12:00", state: "skipped" })];
  expect(line({ now: "15:00", day }).main?.key).toBe("today.lineDone");
});

test("one thing more: the oldest session carried over, else the next reminder", () => {
  const day = [session({ title: "Old", carried_from: "2026-11-26" }), session({ title: "Newer", carried_from: "2026-12-01" })];
  expect(line({ now: "10:00", day }).extra).toEqual({ key: "today.lineCarried", vars: { title: "Old", day: "2026-11-26" } });
  // The only one to fit in, carried over: said once, not counted then named.
  expect(line({ now: "10:00", day: day.slice(0, 1) })).toEqual({ main: null, extra: { key: "today.lineCarried", vars: { title: "Old", day: "2026-11-26" } } });
  const reminders = [reminder("Gone", `${DAY}T09:00`), reminder("Call Lea", `${DAY}T18:00`), reminder("Tomorrow", "2026-12-12T08:00")];
  expect(line({ now: "10:00", reminders }).extra).toEqual({ key: "today.lineReminder", vars: { message: "Call Lea", time: "18:00" } });
  expect(line({ now: "19:00", reminders }).extra).toBeNull();
});
