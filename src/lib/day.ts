import type { PageSummary } from "./notes";

/**
 * Something planned on a day is a note with a date: its next-step date. These
 * helpers read a note as a day item, so every day list behaves the same.
 */

/** The day a note is planned on. */
export const plannedDay = (page: PageSummary) => page.next_step_date!;

export const isDone = (page: PageSummary) => page.status === "done";

/**
 * First day it was planned on, while it is still open after that day: carried over
 * by the app, or simply left on a past day when carry-over is off.
 */
export function lateSince(page: PageSummary, today: string): string | null {
  if (isDone(page)) return null;
  if (page.carried_from) return page.carried_from;
  return plannedDay(page) < today ? plannedDay(page) : null;
}
