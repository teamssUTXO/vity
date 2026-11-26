import { notes, type PageSummary } from "./notes";
import { tasks, type Task } from "./tasks";

/**
 * Something planned on a day. A task and a note with a dated next step are both
 * notes: this is the one shape the UI uses for both, so lists, previews, drag and
 * drop and actions behave the same whatever the item came from.
 */
export type DayItem = {
  /** Stable key, also the drag id: "t12" for task 12, "p5" for page 5. */
  key: string;
  source: { kind: "task"; task: Task } | { kind: "note"; page: PageSummary };
  title: string;
  /** The day it is planned on: the task day, or the note's next-step date. */
  date: string;
  /** The note's "Done" status (a task is done exactly when its note is). */
  done: boolean;
  nextStep: string | null;
  excerpt: string;
  /** First day it was planned on, while it is still open after that day. */
  lateSince: string | null;
};

export function fromTask(task: Task): DayItem {
  return {
    key: `t${task.id}`,
    source: { kind: "task", task },
    title: task.title,
    date: task.date,
    done: task.done,
    nextStep: task.next_step,
    excerpt: task.excerpt,
    lateSince: task.done ? null : task.carried_from,
  };
}

export function fromNote(page: PageSummary, today: string, untitled: string): DayItem {
  const date = page.next_step_date!;
  const done = page.status === "done";
  return {
    key: `p${page.id}`,
    source: { kind: "note", page },
    title: page.title || untitled,
    date,
    done,
    nextStep: page.next_step,
    excerpt: page.excerpt,
    lateSince: !done && date < today ? date : null,
  };
}

/** Tasks first (in their saved order), then dated notes that are not a listed task's own note. */
export function dayItems(taskList: Task[], pages: PageSummary[], today: string, untitled: string): DayItem[] {
  const own = new Set(taskList.map((t) => t.page_id));
  return [
    ...taskList.map(fromTask),
    ...pages.filter((p) => p.next_step_date && !own.has(p.id)).map((p) => fromNote(p, today, untitled)),
  ];
}

/** Plans the item on another day. */
export function moveItem(item: DayItem, date: string) {
  return item.source.kind === "task"
    ? tasks.update(item.source.task.id, { date })
    : notes.updatePage(item.source.page.id, { next_step_date: date });
}

/** Deleting a task moves its note to the trash; a dated note goes to the trash too. */
export function removeItem(item: DayItem) {
  return item.source.kind === "task" ? tasks.remove(item.source.task.id) : notes.trashPage(item.source.page.id);
}

/** Id of the item's note (created on the spot for older tasks that have none). */
export function itemPageId(item: DayItem) {
  return item.source.kind === "task" ? tasks.open(item.source.task.id) : Promise.resolve(item.source.page.id);
}
