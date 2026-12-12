import { call } from "./call";
import type { Color } from "./sessions";

export type Status = "idea" | "active" | "paused" | "done";
export const STATUSES: Status[] = ["idea", "active", "paused", "done"];

/** Where a page lives: the inbox (no space) or a space id. */
export type Place = "inbox" | number;
/** "pinned": the notes pinned to the sidebar, in the order pinned. */
export type Scope = "inbox" | "all" | "pinned" | { space: number };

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
  /** Shown in the sidebar. */
  pinned: boolean;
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
  /** Shown in the sidebar. */
  pinned: boolean;
  source: string;
  created_at: string;
  updated_at: string;
  /** In the trash: it opens from a session, read only. */
  trashed: boolean;
  /** SHA-512 of `content`: sent back as `base` with a save of the text. */
  hash: string;
};

/** Absent fields are left alone; "" clears a nullable field. */
export type PagePatch = Partial<{
  title: string;
  content: string;
  status: Status | "";
  tags: string[];
  /** The hash of the text `content` replaces: a note changed since refuses the save. */
  base: string;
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
  pinPage: (id: number, pinned: boolean) => call<void>("page_pin", { id, pinned }),
  trashPage: (id: number) => call<void>("page_trash", { id }),
  restorePage: (id: number) => call<void>("page_restore", { id }),

  trash: () => call<PageSummary[]>("trash_list"),
  purge: (id: number | null) => call<void>("trash_purge", { id }),
  /** Days a note stays in the trash before it is deleted for good; 0 keeps it there. */
  trashDays: () => call<number>("trash_days_get"),
  setTrashDays: (days: number) => call<number>("trash_days_set", { days }),

  search: (query: string, limit = 20) => call<SearchHit[]>("search", { query, limit }),
};
