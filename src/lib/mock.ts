// In-memory stand-in for the Rust commands, used only by `pnpm dev` in a plain browser.
// It mirrors notes.rs closely enough to build and check the UI; it is not the source of truth.
import type { Page, PagePatch, PageSummary, Scope, SearchHit, Space } from "./notes";
import { MARK_END, MARK_START } from "./notes";
import type { Task, TaskPatch } from "./tasks";
import { toIsoDay } from "./dates";
// Same welcome page the Rust side seeds on first launch.
import welcome from "../../src-tauri/welcome/en.md?raw";

const now = () => new Date().toISOString();
let nextId = 100;

const spaces: Space[] = [
  { id: 1, name: "vity", position: 0, page_count: 0 },
  { id: 2, name: "Garden", position: 1, page_count: 0 },
];

type Row = Page & { deleted_at: string | null };
const pages: Row[] = [];

function seed(space_id: number | null, title: string, content: string, extra: Partial<Row> = {}) {
  pages.push({
    id: nextId++,
    space_id,
    title,
    content,
    status: null,
    next_step: null,
    next_step_date: null,
    tags: [],
    source: "user",
    created_at: now(),
    updated_at: now(),
    deleted_at: null,
    ...extra,
  });
}
seed(null, "Welcome to vity", welcome.trim(), { source: "vity" });
seed(1, "MCP server", "Expose **spaces**, pages and tasks to Claude.\n\n- [ ] list tools\n- [ ] write skill", {
  status: "active",
  next_step: "Draft the tool list",
  next_step_date: "2026-12-02",
  tags: ["ai", "mcp"],
});
seed(1, "Release checklist", "# Before release\n\n1. Bump version\n2. Build NSIS installer");
seed(2, "Tomatoes", "Plant in **May**, water every evening.");
seed(null, "Idea: weekly review", "Every Friday, look back at done tasks.", { status: "idea", tags: ["habit"] });

// Day tasks around today, so the calendar has something to show.
const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return toIsoDay(d);
};
const taskRows: Task[] = [];
let carryOver = true;
function addTask(title: string, date: string, extra: Partial<Task> = {}, body = "") {
  const position = taskRows.filter((t) => t.date === date).length;
  seed(null, title, body);
  const page_id = pages[pages.length - 1].id;
  const t: Task = {
    id: nextId++,
    title,
    date,
    done: false,
    done_at: null,
    page_id,
    carried_from: null,
    position,
    source: "user",
    created_at: now(),
    excerpt: "",
    next_step: null,
    ...extra,
  };
  taskRows.push(t);
  return t;
}
addTask("Reply to the printer", day(-2), {}, "Ask for the October invoice and the price of the new toner.");
addTask("Send the invoice", day(-1), { done: true, done_at: now() });
pages[pages.length - 1].status = "done";
addTask("Review the MCP tool list", day(0), {}, "Check names and descriptions. Remove the tools nobody uses.");
addTask("Book the dentist", day(0));
addTask("Write the release notes", day(2));
addTask("Team lunch", day(5));
const taskOrder = (a: Task, b: Task) =>
  a.date.localeCompare(b.date) || Number(a.done) - Number(b.done) || a.position - b.position || a.id - b.id;
const findTask = (id: number) => {
  const t = taskRows.find((t) => t.id === id);
  if (!t) throw new Error(`Task ${id} not found`);
  return t;
};

const strip = (md: string) =>
  md
    .split("\n")
    .map((l) => l.replace(/^\s*(#+|>|[-*] \[[ xX]\]|[-*]|\d+\.)\s*/, "").replace(/\*\*|__|`/g, ""))
    .filter(Boolean)
    .join(" · ");
const excerpt = (md: string) => {
  const s = strip(md);
  return s.length > 160 ? s.slice(0, 160).trimEnd() + "…" : s;
};
/** A task as the backend returns it: with its note's preview. */
const withNote = (t: Task): Task => {
  const p = pages.find((p) => p.id === t.page_id);
  return { ...t, excerpt: p ? excerpt(p.content) : "", next_step: p?.next_step ?? null };
};
const summary = (p: Row): PageSummary => ({
  id: p.id,
  space_id: p.space_id,
  title: p.title,
  status: p.status,
  next_step: p.next_step,
  next_step_date: p.next_step_date,
  tags: p.tags,
  excerpt: excerpt(p.content),
  updated_at: p.updated_at,
  deleted_at: p.deleted_at,
});
const live = () => pages.filter((p) => !p.deleted_at);
const byUpdated = (a: Row, b: Row) => b.updated_at.localeCompare(a.updated_at);
const find = (id: number) => {
  const p = live().find((p) => p.id === id);
  if (!p) throw new Error(`Page ${id} not found`);
  return p;
};
const withCounts = () =>
  spaces.map((s) => ({ ...s, page_count: live().filter((p) => p.space_id === s.id).length }));
const strip_accents = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function search(query: string, limit: number): SearchHit[] {
  const words = query.split(/\s+/).filter(Boolean).map(strip_accents);
  const hit = (p: Row, snippet: string): SearchHit => ({
    id: p.id,
    title: p.title,
    space_id: p.space_id,
    space_name: spaces.find((s) => s.id === p.space_id)?.name ?? null,
    snippet,
  });
  if (!words.length) return live().sort(byUpdated).slice(0, limit).map((p) => hit(p, ""));
  return live()
    .filter((p) => {
      const hay = strip_accents([p.title, p.content, p.tags.join(" ")].join(" "));
      return words.every((w) => hay.includes(w));
    })
    .slice(0, limit)
    .map((p) => {
      const text = strip(p.content);
      const i = strip_accents(text).indexOf(words[0]);
      if (i < 0) return hit(p, "");
      const start = Math.max(0, i - 40);
      const end = i + words[0].length;
      return hit(
        p,
        (start > 0 ? "…" : "") +
          text.slice(start, i) +
          MARK_START +
          text.slice(i, end) +
          MARK_END +
          text.slice(end, end + 60),
      );
    });
}

export async function mockCall<T>(cmd: string, a: Record<string, unknown>): Promise<T> {
  await new Promise((r) => setTimeout(r, 30));
  const id = a.id as number;
  const result = ((): unknown => {
    switch (cmd) {
      case "spaces_list":
        return withCounts();
      case "space_create": {
        const s = { id: nextId++, name: String(a.name).trim(), position: spaces.length, page_count: 0 };
        if (!s.name) throw new Error("Space name is empty");
        spaces.push(s);
        return s;
      }
      case "space_rename":
        spaces.find((s) => s.id === id)!.name = String(a.name).trim();
        return null;
      case "space_delete":
        for (const p of pages.filter((p) => p.space_id === id)) {
          p.deleted_at ??= now();
          p.space_id = null;
        }
        spaces.splice(spaces.findIndex((s) => s.id === id), 1);
        return null;
      case "pages_list": {
        const scope = a.scope as Scope;
        return live()
          .filter((p) =>
            scope === "all" ? true : scope === "inbox" ? p.space_id === null : p.space_id === scope.space,
          )
          .sort(byUpdated)
          .map(summary);
      }
      case "pages_due":
        return live()
          .filter((p) => p.next_step_date && p.next_step_date >= String(a.from) && p.next_step_date <= String(a.to))
          .map(summary);
      case "page_get":
        return { ...find(id) };
      case "page_create": {
        seed((a.spaceId as number | null) ?? null, String(a.title ?? ""), "");
        return { ...pages[pages.length - 1] };
      }
      case "page_update": {
        const p = find(id);
        const patch = a.patch as PagePatch;
        for (const [k, v] of Object.entries(patch)) {
          (p as Record<string, unknown>)[k] = v === "" && k !== "title" && k !== "content" ? null : v;
        }
        p.updated_at = now();
        for (const t of taskRows.filter((t) => t.page_id === p.id)) {
          if (patch.title?.trim()) t.title = patch.title.trim();
          if (patch.status !== undefined && t.done !== (patch.status === "done")) {
            t.done = patch.status === "done";
            t.done_at = t.done ? now() : null;
          }
        }
        return { ...p };
      }
      case "page_move":
        find(id).space_id = (a.spaceId as number | null) ?? null;
        return null;
      case "page_trash":
        find(id).deleted_at = now();
        return null;
      case "page_restore": {
        const p = pages.find((p) => p.id === id)!;
        p.deleted_at = null;
        return null;
      }
      case "trash_list":
        return pages.filter((p) => p.deleted_at).map(summary);
      case "trash_purge": {
        const keep = pages.filter((p) => !p.deleted_at || (a.id != null && p.id !== a.id));
        pages.splice(0, pages.length, ...keep);
        return null;
      }
      case "search":
        return search(String(a.query), Number(a.limit ?? 20));
      case "tasks_range":
        return taskRows
          .filter((t) => t.date >= String(a.from) && t.date <= String(a.to))
          .filter((t) => !pages.find((p) => p.id === t.page_id)?.deleted_at)
          .sort(taskOrder)
          .map(withNote);
      case "task_create": {
        const title = String(a.title).trim();
        if (!title) throw new Error("Task title is empty");
        return withNote(addTask(title, String(a.date)));
      }
      case "task_update": {
        const t = findTask(id);
        const patch = a.patch as TaskPatch;
        if (patch.title !== undefined) {
          t.title = patch.title.trim();
          const p = pages.find((p) => p.id === t.page_id);
          if (p) p.title = t.title;
        }
        if (patch.date !== undefined && patch.date !== t.date) {
          t.position = taskRows.filter((x) => x.date === patch.date).length;
          t.date = patch.date;
          t.carried_from = null;
        }
        if (patch.done !== undefined) {
          t.done = patch.done;
          t.done_at = patch.done ? now() : null;
          const p = pages.find((p) => p.id === t.page_id);
          if (p) p.status = patch.done ? "done" : p.status === "done" ? null : p.status;
        }
        return withNote(t);
      }
      case "task_delete": {
        const t = findTask(id);
        taskRows.splice(taskRows.indexOf(t), 1);
        const p = pages.find((p) => p.id === t.page_id);
        if (p) p.deleted_at ??= now();
        return null;
      }
      case "task_open": {
        const t = findTask(id);
        if (!live().some((p) => p.id === t.page_id)) {
          seed(null, t.title, "");
          t.page_id = pages[pages.length - 1].id;
        }
        return t.page_id;
      }
      case "task_for_page":
        return taskRows.find((t) => t.page_id === a.pageId && !pages.find((p) => p.id === t.page_id)?.deleted_at) ?? null;
      case "tasks_reorder":
        (a.ids as number[]).forEach((tid, i) => (findTask(tid).position = i));
        return null;
      case "tasks_carry_over": {
        if (!carryOver) return 0;
        const today = String(a.today);
        const late = taskRows.filter((t) => !t.done && t.date < today).sort(taskOrder);
        for (const t of taskRows.filter((t) => t.date === today)) t.position += late.length;
        late.forEach((t, i) => {
          t.carried_from ??= t.date;
          t.date = today;
          t.position = i;
        });
        return late.length;
      }
      case "carry_over_get":
        return carryOver;
      case "carry_over_set":
        carryOver = Boolean(a.enabled);
        return carryOver;
      default:
        throw new Error(`mock: unknown command ${cmd}`);
    }
  })();
  return result as T;
}
