// In-memory stand-in for the Rust commands, used only by `pnpm dev` in a plain browser.
// It mirrors notes.rs closely enough to build and check the UI; it is not the source of truth.
import type { Page, PagePatch, PageSummary, Scope, SearchHit, Space } from "./notes";
import { MARK_END, MARK_START } from "./notes";
import type { Alert, AlertInput } from "./alerts";
import { toIsoDay } from "./dates";
import { seedSessions, sessionCall } from "./mock-sessions";
import { COLORS, type Color } from "./sessions";
// Same welcome page the Rust side seeds on first launch.
import welcome from "../../src-tauri/welcome/en.md?raw";

const now = () => new Date().toISOString();
let nextId = 100;

const spaces: Space[] = [
  { id: 1, name: "vity", color: "indigo", icon: "rocket", description: "The app itself: what to build next.", position: 0, page_count: 0 },
  { id: 2, name: "Garden", color: "green", icon: "sprout", description: "", position: 1, page_count: 0 },
];

type Row = Page & { deleted_at: string | null };
const pages: Row[] = [];
/** Ids of the pinned notes, in the order pinned (as `pin_position` in notes.rs). */
const pinOrder: number[] = [];

function seed(space_id: number | null, title: string, content: string, extra: Partial<Row> = {}) {
  pages.push({
    id: nextId++,
    space_id,
    title,
    content,
    status: null,
    tags: [],
    pinned: false,
    source: "user",
    created_at: now(),
    updated_at: now(),
    deleted_at: null,
    trashed: false,
    // The browser preview checks no conflicts.
    hash: "",
    ...extra,
  });
}
seed(null, "Welcome to vity", welcome.trim(), { source: "vity" });
seed(1, "MCP server", "Expose **spaces**, pages and the calendar to Claude.\n\n- [ ] list tools\n- [ ] write skill", {
  status: "active",
  tags: ["ai", "mcp"],
});
seed(1, "Release checklist", "# Before release\n\n1. Bump version\n2. Build NSIS installer");
seed(2, "Tomatoes", "Plant in **May**, water every evening.");
seed(null, "Idea: weekly review", "Every Friday, look back at done tasks.", { status: "idea", tags: ["habit"] });

let carryOver = true;
/** Local `YYYY-MM-DDTHH:MM:SS`, `secondsAgo` in the past. */
const localNow = (secondsAgo = 0) => {
  const d = new Date(Date.now() - secondsAgo * 1000);
  return `${toIsoDay(d)}T${d.toTimeString().slice(0, 8)}`;
};
let barPosition = "top-center";
let pauseReminder = 10;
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
  // Reminders answered in the past days, for the review's days.
  const answered = (ago: number, time: string, message: string) => {
    const d = new Date();
    d.setDate(d.getDate() - ago);
    alertLog.push({ id: alertLog.length + 1, alert_id: null, message, action: "done", at: `${toIsoDay(d)}T${time}:00` });
  };
  answered(1, "09:05", "Send the invoice");
  answered(2, "18:30", "Water the plants");
  answered(4, "12:15", "Call the dentist");
});
let barEnabled = true;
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
    important: input.important ?? false,
    state: "pending",
    source: "user",
    created_at: now(),
    updated_at: now(),
  };
  alertRows.push(a);
  return a;
}
// Notes planned around today, so the calendar and Today have something to show.
seed(null, "Reply to the printer", "Ask for the October invoice and the price of the new toner.");
seed(1, "Review the MCP tool list", "Check names and descriptions. Remove the tools nobody uses.");
seed(null, "Book the dentist", "");
const sessionCtx = {
  notes: () => pages.filter((p) => !p.deleted_at),
  spaceColor: (id: number | null) => (spaces.find((s) => s.id === id)?.color ?? null) as Color | null,
  nextId: () => nextId++,
};
seedSessions(sessionCtx, {
  printer: pages.find((p) => p.title === "Reply to the printer")!.id,
  review: pages.find((p) => p.title === "Review the MCP tool list")!.id,
  dentist: pages.find((p) => p.title === "Book the dentist")!.id,
});

const strip = (md: string) =>
  md
    .split("\n")
    .map((l) =>
      l
        .replace(/^\s*(#+|>)?\s*([-*+] |\d+[.)] )?(\[[ xX]\] )?/, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\*|`|~~|__|==|<[/a-zA-Z][^>]*>/g, "")
        .trim(),
    )
    .filter((l) => l && !/^[-*_]{3,}$/.test(l));
/** Like notes.rs: the first line in plain words, the title left out, "…" when more follows. */
const excerpt = (md: string, title: string) => {
  const lines = strip(md.replace(/```[\s\S]*?```/g, ""));
  if (title.trim() && lines[0]?.toLowerCase() === title.trim().toLowerCase()) lines.shift();
  if (!lines.length) return "";
  const first = lines[0].slice(0, 160);
  return lines.length > 1 || first.length < lines[0].length ? `${first.trimEnd()}…` : first;
};
const summary = (p: Row): PageSummary => ({
  id: p.id,
  space_id: p.space_id,
  title: p.title,
  status: p.status,
  next_session:
    (sessionCall("sessions_for_page", { pageId: p.id }, sessionCtx) as { day: string; state: string }[])
      .filter((x) => x.state === "planned" || x.state === "running" || x.state === "paused")
      .map((x) => x.day)
      .sort()[0] ?? null,
  tags: p.tags,
  excerpt: excerpt(p.content, p.title),
  pinned: p.pinned,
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
      const text = strip(p.content).join(" · ");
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
    const session = sessionCall(cmd, a, sessionCtx);
    if (session !== undefined) return session;
    switch (cmd) {
      case "spaces_list":
        return withCounts();
      case "space_create": {
        const colors = COLORS;
        const s = { id: nextId++, name: String(a.name).trim(), color: colors[spaces.length % 8], icon: null, description: "", position: spaces.length, page_count: 0 };
        if (!s.name) throw new Error("Space name is empty");
        spaces.push(s);
        return s;
      }
      case "space_set_color":
        spaces.find((s) => s.id === id)!.color = a.color as Color;
        return null;
      case "space_set_description":
        spaces.find((s) => s.id === id)!.description = String(a.description).trim().slice(0, 500);
        return null;
      case "space_set_icon":
        spaces.find((s) => s.id === id)!.icon = (a.icon as string | null) ?? null;
        return null;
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
        if (scope === "pinned") return pinOrder.map((pid) => live().find((p) => p.id === pid)).filter((p) => p !== undefined).map(summary);
        return live()
          .filter((p) =>
            scope === "all" ? true : scope === "inbox" ? p.space_id === null : p.space_id === scope.space,
          )
          .sort(byUpdated)
          .map(summary);
      }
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
        return { ...p };
      }
      case "page_move":
        find(id).space_id = (a.spaceId as number | null) ?? null;
        return null;
      case "page_pin": {
        const p = find(id);
        p.pinned = Boolean(a.pinned);
        const at = pinOrder.indexOf(id);
        if (!p.pinned && at >= 0) pinOrder.splice(at, 1);
        if (p.pinned && at < 0) pinOrder.push(id);
        return null;
      }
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
          addAlert({ message: "Call Sam about the podcast", fire_at: `${toIsoDay(new Date())}T15:00`, recurrence: null, page_id: null });
          addAlert({ message: "Stretch and drink water", fire_at: `${toIsoDay(new Date())}T15:30`, recurrence: "daily", page_id: null });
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
      case "alert_done": {
        const x = alertRows.find((r) => r.id === id)!;
        x.state = "done";
        x.updated_at = now();
        logAnswer(x, "done");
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
      case "alerts_between": {
        const within = (at: string) => at.slice(0, 10) >= String(a.from) && at.slice(0, 10) <= String(a.to);
        const done = alertLog
          .filter((l) => l.action === "done" && within(l.at))
          .map((l) => ({ alert_id: l.alert_id, message: l.message, at: l.at.slice(0, 16), done: true, important: false, page_title: null }));
        const coming = alertRows
          .filter((x) => (x.state === "pending" || x.state === "fired") && within(x.snoozed_until ?? x.fire_at))
          .map((x) => ({ alert_id: x.id, message: x.message, at: (x.snoozed_until ?? x.fire_at).slice(0, 16), done: false, important: x.important, page_title: x.page_title }));
        return [...done, ...coming].sort((x, y) => x.at.localeCompare(y.at));
      }
      case "alerts_recent":
        return alertLog.slice(-Number(a.limit ?? 5)).reverse();
      case "open_today":
        return null;
      case "bar_position_get":
        return barPosition;
      case "bar_position_set":
        barPosition = String(a.position);
        return barPosition;
      case "bar_fit":
        return null;
      case "bar_side":
        return "center";
      case "bar_enabled_get":
        return barEnabled;
      case "bar_enabled_set":
        barEnabled = Boolean(a.enabled);
        return barEnabled;
      case "pause_reminder_get":
        return pauseReminder;
      case "pause_reminder_set":
        pauseReminder = Number(a.minutes);
        return pauseReminder;
      case "mcp_status":
        return { command: "C:\Program Files\vity\vity.exe", args: ["--mcp"], client: null, activity: [] };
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
