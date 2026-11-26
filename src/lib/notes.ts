import { call } from "./call";

export type Status = "idea" | "active" | "paused" | "done";
export const STATUSES: Status[] = ["idea", "active", "paused", "done"];

/** Where a page lives: the inbox (no space) or a space id. */
export type Place = "inbox" | number;
export type Scope = "inbox" | "all" | { space: number };

export const placeToScope = (p: Place): Scope => (p === "inbox" ? "inbox" : { space: p });
export const placeOf = (spaceId: number | null): Place => spaceId ?? "inbox";

export type Space = { id: number; name: string; position: number; page_count: number };

export type PageSummary = {
  id: number;
  space_id: number | null;
  title: string;
  status: Status | null;
  next_step: string | null;
  next_step_date: string | null;
  /** First day it was planned on, when carry-over moved it since. */
  carried_from: string | null;
  tags: string[];
  excerpt: string;
  updated_at: string;
  deleted_at: string | null;
};

export type Page = {
  id: number;
  space_id: number | null;
  title: string;
  content: string;
  status: Status | null;
  next_step: string | null;
  next_step_date: string | null;
  carried_from: string | null;
  tags: string[];
  source: string;
  created_at: string;
  updated_at: string;
};

/** Absent fields are left alone; "" clears a nullable field. */
export type PagePatch = Partial<{
  title: string;
  content: string;
  status: Status | "";
  next_step: string;
  next_step_date: string;
  tags: string[];
}>;

export type SearchHit = {
  id: number;
  title: string;
  space_id: number | null;
  space_name: string | null;
  /** Matches are wrapped in \u0001 … \u0002. */
  snippet: string;
};

export const MARK_START = "\u0001";
export const MARK_END = "\u0002";

export const notes = {
  spaces: () => call<Space[]>("spaces_list"),
  createSpace: (name: string) => call<Space>("space_create", { name }),
  renameSpace: (id: number, name: string) => call<void>("space_rename", { id, name }),
  deleteSpace: (id: number) => call<void>("space_delete", { id }),

  pages: (scope: Scope) => call<PageSummary[]>("pages_list", { scope }),
  page: (id: number) => call<Page>("page_get", { id }),
  /** Pages whose next step falls between two days (YYYY-MM-DD), for the calendar. */
  due: (from: string, to: string) => call<PageSummary[]>("pages_due", { from, to }),
  /** `date` plans the new page on that day (its next-step date). */
  createPage: (place: Place, title?: string, date?: string) =>
    call<Page>("page_create", { spaceId: place === "inbox" ? null : place, title, date }),
  updatePage: (id: number, patch: PagePatch) => call<Page>("page_update", { id, patch }),
  movePage: (id: number, place: Place) =>
    call<void>("page_move", { id, spaceId: place === "inbox" ? null : place }),
  trashPage: (id: number) => call<void>("page_trash", { id }),
  restorePage: (id: number) => call<void>("page_restore", { id }),

  trash: () => call<PageSummary[]>("trash_list"),
  purge: (id: number | null) => call<void>("trash_purge", { id }),

  search: (query: string, limit = 20) => call<SearchHit[]>("search", { query, limit }),

  /** Moves unfinished notes of past days to `today` (when enabled); returns how many moved. */
  carryOver: (today: string) => call<number>("pages_carry_over", { today }),
  carryOverEnabled: () => call<boolean>("carry_over_get"),
  setCarryOver: (enabled: boolean) => call<boolean>("carry_over_set", { enabled }),
};

/**
 * The one line shown under a note's title, everywhere notes are listed:
 * its next step first; otherwise the start of its text; otherwise nothing.
 * The excerpt drops the title when the note repeats it as its first line.
 */
export function notePreview(
  title: string,
  nextStep: string | null,
  excerpt: string,
): { kind: "step"; text: string } | { kind: "text"; text: string } | null {
  if (nextStep?.trim()) return { kind: "step", text: nextStep.trim() };
  const text = withoutTitle(excerpt, title);
  return text ? { kind: "text", text } : null;
}

/** Removes the first excerpt line ("Title · rest…") when it is exactly the title. */
export function withoutTitle(excerpt: string, title: string) {
  const text = excerpt.trim();
  const t = title.trim().toLowerCase();
  if (!t) return text;
  const lower = text.toLowerCase();
  if (lower === t) return "";
  if (lower.startsWith(`${t} · `)) return text.slice(t.length + 3);
  return text;
}
