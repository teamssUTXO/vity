import type { MessageKey } from "../i18n/en";
import type { Route } from "../lib/route";

/**
 * The getting-started guide, as data: a new step is a new entry here (and its
 * words in the dictionaries), nothing else to wire.
 *
 * - `screen` steps take the whole window (see Setup): the pitch, the name, the
 *   shortcut tried for real, the habits, and the end.
 * - `coach` steps leave the app in front and point at a part of it (see Coach):
 *   the user does the thing for real, and the step sees it done (`task`).
 */

/** What the guide watches of the app to tell a task done. */
export type Watch = {
  route: Route;
  spaces: number;
  sessionsToday: number;
  paletteOpen: boolean;
};

/** Done, from what the app is now and what it was when the step began. */
export type Task = { label: MessageKey; done: (now: Watch, then: Watch) => boolean; doneLabel: MessageKey };

export type Chapter = "welcome" | "setup" | "basics" | "more";

type Common<Id extends string> = { id: Id; chapter: Chapter | null };

export type ScreenStep = Common<"welcome" | "name" | "hotkey" | "habits" | "ready"> & { kind: "screen" };

export type CoachStep = Common<"space" | "note" | "search" | "session" | "places" | "assistant"> & {
  kind: "coach";
  title: MessageKey;
  body: MessageKey;
  /** The part of the app it points at (a CSS selector); none, it waits in a corner. */
  target?: string;
  /** Where the app goes for it. */
  route?: Route;
  /** Something to do there; without one, the step only shows. */
  task?: Task;
};

export type Step = ScreenStep | CoachStep;
export type StepId = Step["id"];

export const CHAPTERS: { id: Chapter; label: MessageKey }[] = [
  { id: "welcome", label: "guide.chapterWelcome" },
  { id: "setup", label: "guide.chapterSetup" },
  { id: "basics", label: "guide.chapterBasics" },
  { id: "more", label: "guide.chapterMore" },
];

export const STEPS: Step[] = [
  { id: "welcome", kind: "screen", chapter: "welcome" },
  { id: "name", kind: "screen", chapter: "welcome" },
  { id: "hotkey", kind: "screen", chapter: "setup" },
  { id: "habits", kind: "screen", chapter: "setup" },
  {
    id: "space",
    kind: "coach",
    title: "guide.spaceTitle",
    body: "guide.spaceBody",
    chapter: "basics",
    target: "[data-space-add]",
    task: { label: "guide.spaceTask", doneLabel: "guide.spaceDone", done: (now, then) => now.spaces > then.spaces },
  },
  {
    id: "note",
    kind: "coach",
    title: "guide.noteTitle",
    body: "guide.noteBody",
    chapter: "basics",
    task: {
      label: "guide.noteTask",
      doneLabel: "guide.noteDone",
      // A page opened since the step began: Ctrl N opens the new one.
      done: (now, then) => now.route.view === "page" && JSON.stringify(now.route) !== JSON.stringify(then.route),
    },
  },
  {
    id: "search",
    kind: "coach",
    title: "guide.searchTitle",
    body: "guide.searchBody",
    chapter: "basics",
    target: "[data-search]",
    task: { label: "guide.searchTask", doneLabel: "guide.searchDone", done: (now) => now.paletteOpen },
  },
  {
    id: "session",
    kind: "coach",
    title: "guide.sessionTitle",
    body: "guide.sessionBody",
    chapter: "basics",
    target: "[data-agenda]",
    route: { view: "today" },
    task: { label: "guide.sessionTask", doneLabel: "guide.sessionDone", done: (now, then) => now.sessionsToday > then.sessionsToday },
  },
  { id: "places", kind: "coach", chapter: "more", title: "guide.placesTitle", body: "guide.placesBody", target: "[data-nav-main]" },
  { id: "assistant", kind: "coach", chapter: "more", title: "guide.assistantTitle", body: "guide.assistantBody", target: "[data-nav=mcp]" },
  { id: "ready", kind: "screen", chapter: null },
];

/** Where a saved step stands; one the guide no longer has starts it over. */
export const indexOf = (id: string | null | undefined) => Math.max(0, STEPS.findIndex((s) => s.id === id));
