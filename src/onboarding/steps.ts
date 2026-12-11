import type { MessageKey } from "../i18n/en";
import type { Route } from "../lib/route";

/**
 * The getting-started guide, as data: a new step is a new entry here (and its
 * words in the dictionaries), nothing else to wire.
 *
 * - `screen` steps take the whole window (see Setup): the pitch, the name, the
 *   shortcut tried for real, the habits, both kinds of reminders tried, the move
 *   to the app, and the end.
 * - `coach` steps leave the app in front and point at a part of it (see Coach):
 *   the user does the thing for real; seen done (`task`), the guide goes on.
 */

/** What the guide watches of the app to tell a task done. */
export type Watch = {
  route: Route;
  spaces: number;
  sessionsToday: number;
  /** A page's title typed, and left for its text (or anywhere else). */
  titled: boolean;
};

/** Done, from what the app is now and what it was when the step began. */
export type Task = { label: MessageKey; done: (now: Watch, then: Watch) => boolean };

export type Chapter = "basics" | "more";

export type ScreenStep = { id: "welcome" | "name" | "hotkey" | "habits" | "reminders" | "practice" | "ready"; kind: "screen" };

export type CoachStep = {
  id: "space" | "session" | "note" | "write" | "places" | "assistant";
  kind: "coach";
  chapter: Chapter;
  title: MessageKey;
  body: MessageKey;
  /** The part of the app it points at (CSS selectors, all ringed together); none, it waits in a corner. */
  target?: string;
  /** Where the app goes for it, from where it is (`undefined`: it stays). */
  route?: (now: Route, lastSpace: number | undefined) => Route | undefined;
  /** Something to do there; without one, the step only shows. */
  task?: Task;
};

export type Step = ScreenStep | CoachStep;
export type StepId = Step["id"];

export const CHAPTERS: { id: Chapter; label: MessageKey }[] = [
  { id: "basics", label: "guide.chapterBasics" },
  { id: "more", label: "guide.chapterMore" },
];

/*
 * The note comes after the session: the next steps keep the app where it is,
 * so a title being typed is never taken away.
 */
export const STEPS: Step[] = [
  { id: "welcome", kind: "screen" },
  { id: "name", kind: "screen" },
  { id: "hotkey", kind: "screen" },
  { id: "habits", kind: "screen" },
  { id: "reminders", kind: "screen" },
  { id: "practice", kind: "screen" },
  {
    id: "space",
    kind: "coach",
    chapter: "basics",
    title: "guide.spaceTitle",
    body: "guide.spaceBody",
    // The + and, once clicked, the name being typed.
    target: "[data-space-add], [data-space-new]",
    task: { label: "guide.spaceTask", done: (now, then) => now.spaces > then.spaces },
  },
  {
    id: "session",
    kind: "coach",
    chapter: "basics",
    title: "guide.sessionTitle",
    body: "guide.sessionBody",
    target: "[data-agenda]",
    route: () => ({ view: "today" }),
    task: { label: "guide.sessionTask", done: (now, then) => now.sessionsToday > then.sessionsToday },
  },
  {
    id: "note",
    kind: "coach",
    chapter: "basics",
    title: "guide.noteTitle",
    body: "guide.noteBody",
    target: "[data-new-page]",
    // A list of notes, where the button is: the space just made, or the inbox.
    route: (now, lastSpace) => (now.view === "place" ? undefined : { view: "place", place: lastSpace ?? "inbox" }),
    task: {
      label: "guide.noteTask",
      done: (now, then) => now.route.view === "page" && JSON.stringify(now.route) !== JSON.stringify(then.route),
    },
  },
  {
    id: "write",
    kind: "coach",
    chapter: "basics",
    title: "guide.writeTitle",
    body: "guide.writeBody",
    target: "[data-page-title]",
    task: { label: "guide.writeTask", done: (now) => now.titled },
  },
  { id: "places", kind: "coach", chapter: "more", title: "guide.placesTitle", body: "guide.placesBody", target: "[data-nav-main]" },
  { id: "assistant", kind: "coach", chapter: "more", title: "guide.assistantTitle", body: "guide.assistantBody", target: "[data-nav=mcp]" },
  { id: "ready", kind: "screen" },
];

/** The whole-window steps, the ones the progress bars count. */
export const SCREENS = STEPS.filter((s): s is ScreenStep => s.kind === "screen");

/** Where a saved step stands; one the guide no longer has starts it over. */
export const indexOf = (id: string | null | undefined) => Math.max(0, STEPS.findIndex((s) => s.id === id));
