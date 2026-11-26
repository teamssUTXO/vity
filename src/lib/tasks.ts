import { call } from "./call";

export type Task = {
  id: number;
  title: string;
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string;
  done: boolean;
  done_at: string | null;
  page_id: number | null;
  /** First day the task was planned on, when carry-over moved it. */
  carried_from: string | null;
  position: number;
  source: string;
  created_at: string;
  /** From the task's note: start of its text and its next step. */
  excerpt: string;
  next_step: string | null;
};

export type TaskPatch = Partial<{ title: string; date: string; done: boolean }>;

export const tasks = {
  range: (from: string, to: string) => call<Task[]>("tasks_range", { from, to }),
  day: (date: string) => call<Task[]>("tasks_range", { from: date, to: date }),
  create: (title: string, date: string) => call<Task>("task_create", { title, date }),
  /** Id of the task's note, created on the spot for older tasks. */
  open: (id: number) => call<number>("task_open", { id }),
  forPage: (pageId: number) => call<Task | null>("task_for_page", { pageId }),
  update: (id: number, patch: TaskPatch) => call<Task>("task_update", { id, patch }),
  remove: (id: number) => call<void>("task_delete", { id }),
  reorder: (date: string, ids: number[]) => call<void>("tasks_reorder", { date, ids }),
  /** Moves unfinished past tasks to `today` (when enabled); returns how many moved. */
  carryOver: (today: string) => call<number>("tasks_carry_over", { today }),
  carryOverEnabled: () => call<boolean>("carry_over_get"),
  setCarryOver: (enabled: boolean) => call<boolean>("carry_over_set", { enabled }),
};
