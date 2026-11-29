import { call } from "./call";
import type { Color } from "./sessions";

export type Status = "idea" | "active" | "paused" | "done";
export const STATUSES: Status[] = ["idea", "active", "paused", "done"];

/** Where a page lives: the inbox (no space) or a space id. */
export type Place = "inbox" | number;
export type Scope = "inbox" | "all" | { space: number };

export const placeToScope = (p: Place): Scope => (p === "inbox" ? "inbox" : { space: p });
export const placeOf = (spaceId: number | null): Place => spaceId ?? "inbox";

export type Space = {
  id: number;
  name: string;
  color: Color | null;
  /** Name of its icon, see SpaceIcon; none shows a hash. */
  icon: string | null;
  /** What it is for; "" when not written. */
  description: string;
  position: number;
  page_count: number;
};

export type PageSummary = {
  id: number;
  space_id: number | null;
  title: string;
  status: Status | null;
  /** Day of its next session still to do. */
  next_session: string | null;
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
  setSpaceColor: (id: number, color: Color) => call<void>("space_set_color", { id, color }),
  setSpaceIcon: (id: number, icon: string | null) => call<void>("space_set_icon", { id, icon }),
  setSpaceDescription: (id: number, description: string) => call<void>("space_set_description", { id, description }),

  pages: (scope: Scope) => call<PageSummary[]>("pages_list", { scope }),
  page: (id: number) => call<Page>("page_get", { id }),
  createPage: (place: Place, title?: string) =>
    call<Page>("page_create", { spaceId: place === "inbox" ? null : place, title }),
  updatePage: (id: number, patch: PagePatch) => call<Page>("page_update", { id, patch }),
  movePage: (id: number, place: Place) =>
    call<void>("page_move", { id, spaceId: place === "inbox" ? null : place }),
  trashPage: (id: number) => call<void>("page_trash", { id }),
  restorePage: (id: number) => call<void>("page_restore", { id }),

  trash: () => call<PageSummary[]>("trash_list"),
  purge: (id: number | null) => call<void>("trash_purge", { id }),

  search: (query: string, limit = 20) => call<SearchHit[]>("search", { query, limit }),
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
