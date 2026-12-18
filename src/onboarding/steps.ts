import type { MessageKey } from "../i18n/en";
import type { Route } from "../lib/route";
import type { Session } from "../lib/sessions";

/**
 * The getting-started guide, as data: a new step is a new entry here (and its
 * words in the dictionaries), nothing else to wire.
 *
 * - `screen` steps take the whole window (see Setup): the pitch, the name, the
 *   shortcut tried for real, the habits, an AI assistant plugged in, and the end.
 * - `coach` steps leave the app in front and point at a part of it (see Coach):
 *   the user does the thing for real; seen done (`task`), it is ticked and Next takes the guide on.
 */

/** What the guide watches of the app to tell a task done. */
export type Watch = {
  route: Route;
  spaces: number;
  /** The sessions of the note open (none elsewhere). */
  noteSessions: number;
  /** The session running or paused, if any. */
  active: number | null;
  /** A page's title typed, and left for its text (or anywhere else). */
  titled: boolean;
  /** The kinds of reminders tried from the guide. */
  tried: number;
  /** Times the "In progress" bar was opened by a hover. */
  barOpened: number;
  /** Words written in the open note's text. */
  written: boolean;
};

/** Done, from what the app is now and what it was when the step began. */
export type Task = { label: MessageKey; done: (now: Watch, then: Watch) => boolean };

export type Chapter = "basics" | "more";

export type ScreenStep = { id: "welcome" | "name" | "hotkey" | "habits" | "assistant" | "ready"; kind: "screen" };

export type CoachStep = {
  id: "space" | "note" | "write" | "text" | "plan" | "start" | "bar" | "stop" | "reminders" | "review" | "calendar";
  kind: "coach";
  chapter: Chapter;
  title: MessageKey;
  body: MessageKey;
  /**
   * The part of the app it points at: the first of these CSS selectors found on
   * screen, all its matches ringed together (or how to find them from today's
   * sessions, the newest space and whether the task is done). None found, it
   * waits in a corner.
   */
  target?: string[] | ((at: { today: Session[]; lastSpace: number | undefined; done: boolean }) => string[]);
  /** Where it waits when what it shows is a region: the bottom corner, or the top one. */
  corner?: "top";
  /** Where the app goes for it, from where it is (`undefined`: it stays). */
  route?: (now: Route, lastSpace: number | undefined) => Route | undefined;
  /** Something to do there; without one, the step only shows. */
  task?: Task;
  /** The field the task is typed in: it takes the focus when the step opens, not the card. */
  focus?: string;
  /** Done, it goes on at once: what comes next is the same gesture's sequel (no Next). */
  advance?: true;
  /** Left out when this says no: what it shows is turned off on this machine. */
  shown?: (machine: Machine) => boolean;
};

/** What the guide adapts to on this machine. */
export type Machine = { bar: boolean };

export type Step = ScreenStep | CoachStep;
export type StepId = Step["id"];

export const CHAPTERS: { id: Chapter; label: MessageKey }[] = [
  { id: "basics", label: "guide.chapterBasics" },
  { id: "more", label: "guide.chapterMore" },
];

/*
 * An idea, then its session, then the work: the note is planned from its own
 * page, and the session planned last is the one to start.
 */
export const STEPS: Step[] = [
  { id: "welcome", kind: "screen" },
  { id: "name", kind: "screen" },
  { id: "hotkey", kind: "screen" },
  { id: "habits", kind: "screen" },
  {
    id: "space",
    kind: "coach",
    chapter: "basics",
    title: "guide.spaceTitle",
    body: "guide.spaceBody",
    // The + and, once clicked, the name being typed; then the space made.
    target: ({ lastSpace, done }) =>
      done && lastSpace !== undefined ? [`[data-drop-place="${lastSpace}"]`] : ["[data-space-add], [data-space-new]"],
    task: { label: "guide.spaceTask", done: (now, then) => now.spaces > then.spaces },
  },
  {
    id: "note",
    kind: "coach",
    chapter: "basics",
    title: "guide.noteTitle",
    body: "guide.noteBody",
    target: ["[data-new-page]"],
    // A list of notes, where the button is: the space just made, or the inbox.
    route: (now, lastSpace) => (now.view === "place" ? undefined : { view: "place", place: lastSpace ?? "inbox" }),
    task: {
      label: "guide.noteTask",
      done: (now, then) => now.route.view === "page" && JSON.stringify(now.route) !== JSON.stringify(then.route),
    },
    advance: true,
  },
  {
    id: "write",
    kind: "coach",
    chapter: "basics",
    title: "guide.writeTitle",
    body: "guide.writeBody",
    target: ["[data-page-title]"],
    task: { label: "guide.writeTask", done: (now) => now.titled },
    focus: "[data-page-title]",
    advance: true,
  },
  {
    id: "text",
    kind: "coach",
    chapter: "basics",
    title: "guide.textTitle",
    body: "guide.textBody",
    target: [".prose-vity"],
    task: { label: "guide.textTask", done: (now) => now.written },
    focus: ".prose-vity",
  },
  {
    id: "plan",
    kind: "coach",
    chapter: "basics",
    title: "guide.planTitle",
    body: "guide.planBody",
    // The button, then the editor it opens (the coach beside it, out of its way).
    target: ["[data-session-editor]", "[data-note-plan], [data-note-next-session]"],
    task: {
      label: "guide.planTask",
      done: (now, then) =>
        now.route.view === "page" && JSON.stringify(now.route) === JSON.stringify(then.route) && now.noteSessions > then.noteSessions,
    },
    advance: true,
  },
  {
    id: "start",
    kind: "coach",
    chapter: "basics",
    title: "guide.startTitle",
    body: "guide.startBody",
    // The ▶ of the session planned last (in "To fit in" or on the day's card) and its menu once open;
    // started, nothing: the card it shows then is the next step's.
    target: ({ today, done }) => {
      if (done) return [];
      const last = today.filter((s) => s.state === "planned").sort((a, b) => b.id - a.id)[0];
      const play = last ? `[data-session-play="${last.id}"]` : "[data-session-play]";
      return [`${play}, [role=dialog]:has([data-play-go])`];
    },
    route: () => ({ view: "today" }),
    task: { label: "guide.startTask", done: (now, then) => now.active !== null && now.active !== then.active },
  },
  {
    id: "bar",
    kind: "coach",
    chapter: "basics",
    title: "guide.barTitle",
    body: "guide.barBody",
    // The bar is its own window, on top of the screen: the coach shows its actions once it is opened.
    task: { label: "guide.barTask", done: (now, then) => now.barOpened > then.barOpened },
    // Turned off in Settings, no bar shows: nothing to hover.
    shown: ({ bar }) => bar,
  },
  {
    id: "stop",
    kind: "coach",
    chapter: "basics",
    title: "guide.stopTitle",
    body: "guide.stopBody",
    // The session running, on the day's card.
    target: ({ today }) => {
      const running = today.find((s) => s.state === "running" || s.state === "paused");
      return [running ? `[data-now="${running.id}"]` : "[data-now]"];
    },
    route: () => ({ view: "today" }),
    task: { label: "guide.stopTask", done: (now, then) => now.active === null && then.active !== null },
  },
  {
    id: "reminders",
    kind: "coach",
    chapter: "basics",
    title: "guide.remindersTitle",
    body: "guide.remindersBody",
    target: ["[data-alert-form]"],
    // A reminder tried shows its card in the bottom corner: the coach keeps out of its way.
    corner: "top",
    route: () => ({ view: "alerts" }),
    task: { label: "guide.remindersTask", done: (now) => now.tried >= 2 },
  },
  {
    id: "review",
    kind: "coach",
    chapter: "more",
    title: "guide.reviewTitle",
    body: "guide.reviewBody",
    route: () => ({ view: "review" }),
  },
  { id: "calendar", kind: "coach", chapter: "more", title: "guide.calendarTitle", body: "guide.calendarBody", route: () => ({ view: "calendar" }) },
  { id: "assistant", kind: "screen" },
  { id: "ready", kind: "screen" },
];

/** The whole-window steps, the ones the progress bars count. */
export const SCREENS = STEPS.filter((s): s is ScreenStep => s.kind === "screen");

export const isShown = (step: Step, machine: Machine) => step.kind !== "coach" || !step.shown || step.shown(machine);

/** Going from `from` to `to`, the step it lands on: one left out is passed, the way it goes. */
export function landing(from: number, to: number, machine: Machine) {
  const way = to < from ? -1 : 1;
  let at = Math.max(0, Math.min(to, STEPS.length - 1));
  while (!isShown(STEPS[at], machine) && STEPS[at + way]) at += way;
  return at;
}

/** Where a saved step stands; one the guide no longer has starts it over. */
export const indexOf = (id: string | null | undefined) => Math.max(0, STEPS.findIndex((s) => s.id === id));
