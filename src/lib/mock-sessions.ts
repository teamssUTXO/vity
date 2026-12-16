// In-memory sessions for `pnpm dev` in a plain browser (see mock.ts). Mirrors
// sessions.rs closely enough to build the UI; the clock (auto start, missed,
// carry-over) and the rings are left to the real app.
import { toIsoDay } from "./dates";
import { fromMin, toMin, weekdayBit, type Color, type Repeat, type Session, type SessionInput } from "./sessions";

type Note = { id: number; title: string; space_id: number | null };
type Ctx = { notes: () => Note[]; spaceColor: (id: number | null) => Color | null; nextId: () => number };

const pad = (n: number) => String(n).padStart(2, "0");
const localNow = (d = new Date()) => `${toIsoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const secs = (from: string, to: string) => Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 1000));

type Row = Omit<Session, "space_id" | "space_color" | "pages" | "worked_secs" | "run_started_at" | "last_run_end"> & {
  page_ids: number[];
  runs: { from: string; to: string | null }[];
};
const rows: Row[] = [];

function view(r: Row, ctx: Ctx): Session {
  const notes = ctx.notes();
  const pages = r.page_ids.map((id) => notes.find((n) => n.id === id)).filter((n): n is Note => !!n);
  const open = r.runs.find((x) => x.to === null);
  return {
    ...r,
    pages: pages.map((p) => ({ ...p, trashed: false })),
    space_id: pages[0]?.space_id ?? null,
    space_color: pages[0] ? ctx.spaceColor(pages[0].space_id) : null,
    worked_secs: r.runs.reduce((s, x) => s + (x.to ? secs(x.from, x.to) : 0), 0),
    run_started_at: open?.from ?? null,
    last_run_end: r.runs.map((x) => x.to).filter(Boolean).sort().pop() ?? null,
  };
}

function clean(input: SessionInput, ctx: Ctx) {
  const title = input.title.trim() || ctx.notes().find((n) => n.id === input.page_ids[0])?.title.trim() || "";
  if (!title) throw new Error("Session title is empty");
  if ((input.start === null) !== (input.end === null)) throw new Error("A session needs both a start and an end time, or neither");
  if (input.start && input.end && input.end <= input.start) throw new Error("A session must end after it starts");
  return { ...input, title, page_ids: [...new Set(input.page_ids)] };
}

/** A series' days: four weeks from `from` on its weekdays (series.rs makes them as time goes). */
function seriesDays(from: string, r: Repeat) {
  const days: string[] = [];
  for (let i = 0; i < 28; i++) {
    const d = new Date(`${from}T12:00:00`);
    d.setDate(d.getDate() + i);
    const day = toIsoDay(d);
    if (r.until && day > r.until) break;
    if (r.weekdays & weekdayBit(day)) days.push(day);
  }
  return days;
}
let lastSeries = 0;

const order = (a: Row, b: Row) =>
  a.day.localeCompare(b.day) || Number(a.start !== null) - Number(b.start !== null) || (a.start ?? "").localeCompare(b.start ?? "") || a.id - b.id;

/** Answers the session commands; `undefined` for any other command. */
export function sessionCall(cmd: string, a: Record<string, unknown>, ctx: Ctx): unknown {
  const find = (id: number) => {
    const r = rows.find((x) => x.id === id);
    if (!r) throw new Error(`Session ${id} not found`);
    return r;
  };
  const out = (r: Row) => view(r, ctx);
  const active = () => rows.find((r) => r.state === "running" || r.state === "paused");
  const close = (r: Row, done: boolean) => {
    for (const x of r.runs) x.to ??= localNow();
    r.state = done ? "done" : "stopped";
    r.call_at = null;
  };
  switch (cmd) {
    case "sessions_list":
      return rows.filter((r) => r.day >= String(a.from) && r.day <= String(a.to)).sort(order).map(out);
    case "sessions_for_page":
      return rows.filter((r) => r.page_ids.includes(Number(a.pageId))).sort(order).reverse().map(out);
    case "session_get":
      return out(find(Number(a.id)));
    case "session_active": {
      const r = active();
      return r ? out(r) : null;
    }
    case "sessions_ringing":
      return [];
    case "session_create": {
      const input = clean(a.input as SessionInput, ctx);
      const repeat = (a.repeat as Repeat | null) ?? null;
      const make = (day: string, series_id: number | null): Row => {
        const r: Row = { id: ctx.nextId(), state: "planned", extended: false, call_at: null, carried_from: null, source: "user", runs: [], ...input, day, series_id, repeat };
        rows.push(r);
        return r;
      };
      if (!repeat) return out(make(input.day, null));
      const sid = ++lastSeries;
      const made = seriesDays(input.day, repeat).map((d) => make(d, sid));
      if (!made.length) throw new Error("This repeat takes no day before it ends");
      return out(made[0]);
    }
    case "session_update_following": {
      const r = find(Number(a.id));
      const input = clean(a.input as SessionInput, ctx);
      const repeat = (a.repeat as Repeat | null) ?? null;
      const sid = r.series_id ?? ++lastSeries;
      const next = rows.filter((x) => x.series_id === sid && x.day > r.day && x.state === "planned");
      for (const x of next) rows.splice(rows.indexOf(x), 1);
      Object.assign(r, input, { series_id: repeat || r.series_id ? sid : null, repeat });
      if (repeat) {
        for (const day of seriesDays(r.day, repeat).filter((d) => d > r.day)) {
          rows.push({ ...r, ...input, id: ctx.nextId(), day, state: "planned", runs: [], extended: false, call_at: null });
        }
      }
      for (const x of rows.filter((x) => x.series_id === sid)) x.repeat = repeat;
      return out(r);
    }
    case "session_update": {
      const r = find(Number(a.id));
      Object.assign(r, clean(a.input as SessionInput, ctx));
      if (r.state === "missed" || r.state === "skipped") r.state = "planned";
      return out(r);
    }
    case "session_delete": {
      const r = find(Number(a.id));
      const gone = a.following && r.series_id ? rows.filter((x) => x.series_id === r.series_id && x.day >= r.day && (x === r || x.state === "planned")) : [r];
      for (const x of gone) rows.splice(rows.indexOf(x), 1);
      return null;
    }
    case "session_start": {
      const r = find(Number(a.id));
      const now = new Date();
      if (r.start === null || r.day !== toIsoDay(now)) {
        if (!a.until) throw new Error("Say until when this session runs");
        Object.assign(r, { day: toIsoDay(now), start: fromMin(now.getHours() * 60 + now.getMinutes()), end: String(a.until), extended: false });
      }
      const other = active();
      if (other && other !== r) close(other, other.end !== null && toMin(other.end) <= now.getHours() * 60 + now.getMinutes());
      r.runs.push({ from: localNow(), to: null });
      r.state = "running";
      return out(r);
    }
    case "session_pause": {
      const r = find(Number(a.id));
      for (const x of r.runs) x.to ??= localNow();
      r.state = "paused";
      return out(r);
    }
    case "session_resume": {
      const r = find(Number(a.id));
      r.runs.push({ from: localNow(), to: null });
      r.state = "running";
      return out(r);
    }
    case "session_finish": {
      const r = find(Number(a.id));
      close(r, Boolean(a.done));
      return out(r);
    }
    case "session_extend": {
      const r = find(Number(a.id));
      // As the backend: from its end, or from now once over, within its day.
      const now = new Date();
      const end = Math.max(toMin(r.end!), now.getHours() * 60 + now.getMinutes());
      const to = Math.min(end + Number(a.minutes), 24 * 60 - 1);
      const from = toMin(r.start!);
      Object.assign(r, { end: fromMin(to), extended: true });
      // Those it runs over: pushed back, or covered whole, left to do at any time that day.
      for (const x of rows.filter((x) => x !== r && x.day === r.day && x.state === "planned" && x.start && toMin(x.start) >= from && toMin(x.start) < to)) {
        Object.assign(x, toMin(x.end!) > to ? { start: fromMin(to) } : { start: null, end: null });
      }
      return out(r);
    }
    case "session_snooze":
      return out(find(Number(a.id)));
    case "session_skip": {
      const r = find(Number(a.id));
      r.state = "skipped";
      const d = new Date();
      d.setDate(d.getDate() + 1);
      const copy: Row = { ...r, id: ctx.nextId(), day: toIsoDay(d), start: null, end: null, state: "planned", runs: [], call_at: null, series_id: null, repeat: null };
      rows.push(copy);
      return out(copy);
    }
    case "session_reschedule": {
      const r = find(Number(a.id));
      Object.assign(r, { day: String(a.day), start: (a.start as string) ?? null, end: (a.end as string) ?? null, state: "planned" });
      return out(r);
    }
    default:
      return undefined;
  }
}

/** A day planned around now, so Today, the calendar and notes have something to show. */
export function seedSessions(ctx: Ctx, notes: { review: number; printer: number; dentist: number }) {
  const day = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return toIsoDay(d);
  };
  // Around now, kept inside the day so every slot stays valid at any hour.
  const h = Math.min(19, Math.max(4, new Date().getHours()));
  const at = (hour: number, min = 0) => fromMin(hour * 60 + min);
  const plan = (input: Partial<SessionInput> & { title: string; day: string }) =>
    sessionCall("session_create", { input: { start: null, end: null, color: null, page_ids: [], alert_start: false, alert_end: false, ...input } }, ctx) as Session;
  const done = plan({ title: "Emails & admin", day: day(0), start: at(h - 3), end: at(h - 2), color: "amber" });
  const r = rows.find((x) => x.id === done.id)!;
  r.state = "done";
  r.runs.push({ from: `${day(0)}T${at(h - 3)}:00`, to: `${day(0)}T${at(h - 2, -8)}:00` });
  const running = plan({ title: "", day: day(0), start: at(h - 1), end: at(h + 1), page_ids: [notes.review], alert_end: true });
  const live = rows.find((x) => x.id === running.id)!;
  live.state = "running";
  live.runs.push({ from: `${day(0)}T${at(h - 1)}:00`, to: `${day(0)}T${at(h - 1, 40)}:00` }, { from: localNow(new Date(Date.now() - 9 * 60_000)), to: null });
  plan({ title: "Network review", day: day(0), start: at(h + 2), end: at(h + 3, 30), color: "teal", alert_start: true });
  sessionCall(
    "session_create",
    {
      input: { title: "Sport", day: day(0), start: at(h + 4), end: at(h + 4, 45), color: "rose", page_ids: [], alert_start: false, alert_end: false },
      repeat: { weekdays: 0b001_0101 | weekdayBit(day(0)), until: null },
    },
    ctx,
  );
  plan({ title: "", day: day(0), page_ids: [notes.printer] });
  plan({ title: "", day: day(0), page_ids: [notes.dentist] });
  plan({ title: "Write the release notes", day: day(2), start: "10:00", end: "11:30", alert_start: true });
  plan({ title: "Team lunch", day: day(5) });
  // The days before, gone by, for the review to show; each coloured by a note of its space when there is one.
  const noteIn = (color: Color) => ctx.notes().find((n) => n.space_id !== null && ctx.spaceColor(n.space_id) === color)?.id;
  const was = (ago: number, start: string, end: string, title: string, color: Color, state: Session["state"], worked = toMin(end) - toMin(start)) => {
    const note = noteIn(color);
    const made = plan({ title, day: day(-ago), start, end, color: note ? null : color, page_ids: note ? [note] : [] });
    const r = rows.find((x) => x.id === made.id)!;
    r.state = state;
    if (worked) r.runs.push({ from: `${day(-ago)}T${start}:00`, to: `${day(-ago)}T${fromMin(toMin(start) + worked)}:00` });
  };
  for (const ago of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    was(ago, "08:30", ago % 3 ? "11:00" : "10:00", ago % 2 ? "Sync engine" : "Review redesign", "indigo", "done");
    if (ago % 4 !== 3) was(ago, "14:00", "15:30", "Network course", "teal", ago % 5 ? "done" : "skipped");
    if (ago % 2) was(ago, "18:00", "18:45", "Sport", "rose", ago === 5 ? "missed" : "done");
    if (ago % 3 === 1) was(ago, "16:00", "17:00", "Vegetable garden", "green", "stopped", 35);
  }
}
