// In-memory stand-in for the Rust commands, used only by `pnpm dev` in a plain browser.
// It mirrors notes.rs closely enough to build and check the UI; it is not the source of truth.
import type { Page, PagePatch, PageSummary, Scope, SearchHit, Space } from "./notes";
import { MARK_END, MARK_START } from "./notes";
import type { Alert, AlertInput } from "./alerts";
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
    carried_from: null,
    tags: [],
    source: "user",
    created_at: now(),
    updated_at: now(),
    deleted_at: null,
    ...extra,
  });
}
seed(null, "Welcome to vity", welcome.trim(), { source: "vity" });
seed(1, "MCP server", "Expose **spaces**, pages and the calendar to Claude.\n\n- [ ] list tools\n- [ ] write skill", {
  status: "active",
  next_step: "Draft the tool list",
  next_step_date: "2026-12-02",
  tags: ["ai", "mcp"],
});
seed(1, "Release checklist", "# Before release\n\n1. Bump version\n2. Build NSIS installer");
seed(2, "Tomatoes", "Plant in **May**, water every evening.");
seed(null, "Idea: weekly review", "Every Friday, look back at done tasks.", { status: "idea", tags: ["habit"] });

// Days around today.
const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return toIsoDay(d);
};
let carryOver = true;
/** Local `YYYY-MM-DDTHH:MM:SS`, `secondsAgo` in the past. */
const localNow = (secondsAgo = 0) => {
  const d = new Date(Date.now() - secondsAgo * 1000);
  return `${toIsoDay(d)}T${d.toTimeString().slice(0, 8)}`;
};
type MockFocus = { alert_id: number; message: string; page_id: number | null; page_title: string | null; started_at: string };
let focusRows: MockFocus[] = [
  { alert_id: 1, message: "Write the podcast intro", page_id: null, page_title: null, started_at: localNow(754) },
];
let focusPosition = "top-center";
type MockLog = { id: number; alert_id: number | null; message: string; action: string; at: string };
const alertLog: MockLog[] = [];
const logAnswer = (x: { id: number; message: string }, action: string) =>
  alertLog.push({ id: alertLog.length + 1, alert_id: x.id, message: x.message, action, at: localNow() });
/** Two alerts later today, so Today and the Alerts page have something to show. */
const laterToday = (hours: number) => {
  const d = new Date(Date.now() + hours * 3600_000);
  return d.getDate() === new Date().getDate() ? `${toIsoDay(d)}T${d.toTimeString().slice(0, 5)}` : `${toIsoDay(new Date())}T23:30`;
};
queueMicrotask(() => {
  addAlert({ message: "Call Sam about the podcast", fire_at: laterToday(1), recurrence: null, page_id: null });
  addAlert({ message: "Stretch and drink water", fire_at: laterToday(3), recurrence: "daily", page_id: null });
});
let startPopup = true;
const alertRows: Alert[] = [];
function addAlert(input: AlertInput): Alert {
  const message = input.message.trim();
  if (!message) throw new Error("Alert message is empty");
  const a: Alert = {
    id: nextId++,
    message,
    fire_at: input.fire_at,
    recurrence: input.recurrence,
    snoozed_until: null,
    page_id: input.page_id,
    page_title: pages.find((p) => p.id === input.page_id && !p.deleted_at)?.title ?? null,
    state: "pending",
    source: "user",
    created_at: now(),
    updated_at: now(),
  };
  alertRows.push(a);
  return a;
}
// Notes planned around today, so the calendar and Today have something to show.
seed(null, "Reply to the printer", "Ask for the October invoice and the price of the new toner.", {
  next_step_date: day(0),
  carried_from: day(-2),
});
seed(null, "Send the invoice", "", { next_step_date: day(-1), status: "done" });
seed(null, "Review the MCP tool list", "Check names and descriptions. Remove the tools nobody uses.", {
  next_step_date: day(0),
});
seed(null, "Book the dentist", "", { next_step_date: day(0) });
seed(null, "Write the release notes", "", { next_step_date: day(2) });
seed(null, "Team lunch", "", { next_step_date: day(5) });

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
const summary = (p: Row): PageSummary => ({
  id: p.id,
  space_id: p.space_id,
  title: p.title,
  status: p.status,
  next_step: p.next_step,
  next_step_date: p.next_step_date,
  carried_from: p.carried_from,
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
          .sort((x, y) => x.next_step_date!.localeCompare(y.next_step_date!) || x.id - y.id)
          .map(summary);
      case "page_get":
        return { ...find(id) };
      case "page_create": {
        seed((a.spaceId as number | null) ?? null, String(a.title ?? ""), "", {
          next_step_date: (a.date as string | null) ?? null,
        });
        return { ...pages[pages.length - 1] };
      }
      case "page_update": {
        const p = find(id);
        const patch = a.patch as PagePatch;
        for (const [k, v] of Object.entries(patch)) {
          (p as Record<string, unknown>)[k] = v === "" && k !== "title" && k !== "content" ? null : v;
        }
        p.updated_at = now();
        if (patch.next_step_date !== undefined) p.carried_from = null;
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
      case "pages_carry_over": {
        if (!carryOver) return 0;
        const today = String(a.today);
        const late = live().filter((p) => p.next_step_date && p.next_step_date < today && p.status !== "done");
        for (const p of late) {
          p.carried_from ??= p.next_step_date;
          p.next_step_date = today;
        }
        return late.length;
      }
      case "alerts_list": {
        const all = alertRows
          .filter((x) => x.state === "pending" || x.state === "fired")
          .sort((x, y) => (x.snoozed_until ?? x.fire_at).localeCompare(y.snoozed_until ?? y.fire_at));
        const from = Number(a.offset ?? 0);
        return a.limit == null ? all.slice(from) : all.slice(from, from + Number(a.limit));
      }
      case "alerts_fired":
        // The browser has no alert windows: /#alert shows these as if they fired.
        if (!alertRows.length) {
          addAlert({ message: "Call Sam about the podcast", fire_at: `${day(0)}T15:00`, recurrence: null, page_id: null });
          addAlert({ message: "Stretch and drink water", fire_at: `${day(0)}T15:30`, recurrence: "daily", page_id: null });
        }
        return alertRows.filter((x) => x.state !== "done").slice(0, 3);
      case "alert_create":
        return addAlert(a.input as AlertInput);
      case "alert_update": {
        const x = alertRows.find((r) => r.id === id)!;
        Object.assign(x, a.input as AlertInput, { state: "pending", snoozed_until: null });
        return x;
      }
      case "alert_delete":
        alertRows.splice(alertRows.findIndex((r) => r.id === id), 1);
        return null;
      case "alert_answer": {
        const x = alertRows.find((r) => r.id === id)!;
        x.state = "done";
        x.updated_at = now();
        logAnswer(x, a.answer === "start" ? "started" : "done");
        if (a.answer === "start") {
          focusRows = focusRows.filter((f) => f.alert_id !== x.id);
          focusRows.push({ alert_id: x.id, message: x.message, page_id: x.page_id, page_title: x.page_title, started_at: localNow() });
        }
        return x;
      }
      case "alert_snooze": {
        const x = alertRows.find((r) => r.id === id)!;
        x.state = "done";
        logAnswer(x, "snoozed");
        return x;
      }
      case "open_page":
        return null;
      case "alerts_recent":
        return alertLog.slice(-Number(a.limit ?? 5)).reverse();
      case "focus_list":
        return focusRows;
      case "focus_get":
        return (
          focusRows.find((f) => f.alert_id === Number(a.alertId)) ?? {
            alert_id: Number(a.alertId),
            message: "Call Sam about the podcast",
            page_id: null,
            page_title: null,
            started_at: localNow(),
          }
        );
      case "focus_close": {
        const started = [...alertLog].reverse().find((e) => e.alert_id === Number(a.alertId) && e.action === "started");
        if (started) Object.assign(started, { action: a.done ? "finished" : "stopped", at: localNow() });
        focusRows = focusRows.filter((f) => f.alert_id !== Number(a.alertId));
        return null;
      }
      case "focus_position_get":
        return focusPosition;
      case "focus_position_set":
        focusPosition = String(a.position);
        return focusPosition;
      case "focus_fit":
        return null;
      case "focus_expand":
        return "center";
      case "start_popup_get":
        return startPopup;
      case "start_popup_set":
        startPopup = Boolean(a.enabled);
        return startPopup;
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
