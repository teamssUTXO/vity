import type { MessageKey } from "../i18n/en";
import type { Alert } from "./alerts";
import { nextTime } from "./alerts";
import { fromMin, isActive, shownNow, toMin, type Session } from "./sessions";

/**
 * The words under the greeting on Today: what the day holds, from its sessions,
 * its reminders and the time. A pure function of them, so every case is testable
 * with a fixed clock.
 *
 * `main` is the first case that fits; `extra` adds one thing more. Neither names
 * the session on the day's card (`shownNow`), which already says it.
 */
export type Line = { key: MessageKey; vars: LineVars };
export type LineVars = { title?: string; message?: string; time?: string; n?: number; day?: string };

const LATE = 22 * 60;
const WAKE = 5 * 60;
const EVENING = 18 * 60;

export function dayLine({
  day,
  wake,
  reminders,
  now,
}: {
  /** Today's sessions, one still running since yesterday included. */
  day: Session[];
  /** Tomorrow's sessions: the next day the user wakes up to, before 05:00 that is today. */
  wake: Session[];
  /** Today's reminders still to come. */
  reminders: Alert[];
  /** Local time: today's `YYYY-MM-DD` and minutes since midnight. */
  now: { day: string; min: number };
}): { main: Line | null; extra: Line | null } {
  const first = main(day, wake, now);
  const more = extra(day, reminders, now);
  // The one session to fit in is the one carried over: saying so once is enough.
  if (first?.key === "today.lineFitOne" && more?.key === "today.lineCarried") return { main: null, extra: more };
  return { main: first, extra: more };
}

function main(day: Session[], wake: Session[], now: { day: string; min: number }): Line | null {
  const planned = day.filter((s) => s.state === "planned");

  if (now.min >= LATE || now.min < WAKE) {
    const n = (now.min < WAKE ? planned : wake.filter((s) => s.state === "planned")).length;
    return { key: n === 0 ? "today.lineLateNone" : n === 1 ? "today.lineLateOne" : "today.lineLate", vars: { n } };
  }

  const missed = day
    .filter((s) => s.state === "missed" && s.day === now.day && s.start)
    .sort((a, b) => toMin(b.start!) - toMin(a.start!))[0];
  if (missed) return { key: "today.lineMissed", vars: { title: missed.title, time: missed.start! } };

  const shown = shownNow(day, now.min);
  if (shown) {
    const after = planned.filter((s) => s.id !== shown.id && s.start && s.end && toMin(s.end) > now.min);
    if (after.length === 1) return { key: "today.lineThen", vars: { title: after[0].title, time: after[0].start! } };
    if (after.length > 1) {
      const end = Math.max(...after.map((s) => toMin(s.end!)));
      return { key: "today.lineThenMany", vars: { n: after.length, time: fromMin(end) } };
    }
  }

  const fit = planned.filter((s) => s.start === null).length;
  if (fit > 0) return { key: fit === 1 ? "today.lineFitOne" : "today.lineFit", vars: { n: fit } };

  if (shown) return null;
  if (day.some((s) => s.state === "done" || s.state === "stopped" || isActive(s))) return { key: "today.lineDone", vars: {} };
  return { key: now.min >= EVENING ? "today.lineEmptyEvening" : "today.lineEmpty", vars: {} };
}

function extra(day: Session[], reminders: Alert[], now: { day: string; min: number }): Line | null {
  const carried = day
    .filter((s) => s.state === "planned" && s.start === null && s.carried_from)
    .sort((a, b) => a.carried_from!.localeCompare(b.carried_from!))[0];
  if (carried) return { key: "today.lineCarried", vars: { title: carried.title, day: carried.carried_from! } };

  const next = reminders
    .map((a) => ({ a, at: nextTime(a) }))
    .filter(({ at }) => at.slice(0, 10) === now.day && toMin(at.slice(11, 16)) > now.min)
    .sort((x, y) => x.at.localeCompare(y.at))[0];
  if (next) return { key: "today.lineReminder", vars: { message: next.a.message, time: next.at.slice(11, 16) } };
  return null;
}
