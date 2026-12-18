import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, utimesSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { at, day, expect, invoke, mcp, newNote, newSpace, now, ownClipboard, passTime, plan, shownWindows, takesClicks, test, windows, type Session } from "./fixtures";
import { TINT, type Color } from "../src/lib/sessions";

/** "#e11d48" as computed styles give it, "rgb(225, 29, 72)". */
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

/**
 * What a test changed outside the app's data (the page's routes or emulation), put
 * back after it, even when it ran out of time: a test's own
 * `finally` does not run then, an afterEach does.
 */
const restore: (() => Promise<unknown>)[] = [];

test.afterEach(async () => {
  for (const undo of restore.splice(0).reverse()) await undo();
});

test("a day's card plans a session there; dragged onto another day, it opens in its card", async ({ app }) => {
  const today = day(0);
  // A day to come (shown in this month's six weeks): a past one would carry over back to today.
  const other = day(2);
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  // A press on the day only picks it; its "+", shown on hover, opens a card beside it,
  // ready to type in; Enter plans.
  const cell = app.locator(`td[data-date="${today}"]`);
  await cell.locator(".fc-daygrid-day-top").click();
  await expect(app.locator("[data-session-card]")).toHaveCount(0);
  await cell.hover();
  await cell.locator(".vity-day-add").click();
  const card = app.locator("[data-session-card]");
  await expect(card).toHaveAttribute("data-session-card", "new");
  await expect(app.locator("[data-session-title]")).toBeFocused();
  await app.keyboard.type("e2e typed session");
  await app.keyboard.press("Enter");
  await expect(card).toHaveCount(0);
  await expect(app.locator("[data-toast]")).toContainText("e2e typed session");
  const row = app.locator("main section [data-day-session]", { hasText: "e2e typed session" });
  await expect(row).toBeVisible();
  // The day shows it, in the month.
  await expect(app.locator(`td[data-date="${today}"] [data-cal-chip]`, { hasText: "e2e typed session" })).toBeVisible();

  // Drag the row onto another day with real mouse events, in small steps like a person would.
  // The day's list is under the month: in a short window, scroll it up to reach it.
  await row.scrollIntoViewIfNeeded();
  const target = app.locator(`td[data-date="${other}"]`);
  await expect(target).toBeInViewport();
  const from = (await row.boundingBox())!;
  const to = (await target.boundingBox())!;
  await app.mouse.move(from.x + 40, from.y + from.height / 2);
  await app.mouse.down();
  await app.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
  // Near the top edge the page scrolls by itself (the day's list may be long): follow
  // the day, like a person would, until it holds still.
  for (let box = to, i = 0; i < 20; i++) {
    await app.waitForTimeout(150);
    const now = (await target.boundingBox())!;
    if (now.y === box.y) break;
    box = now;
    await app.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  }
  await app.mouse.up();
  await expect
    .poll(async () => (await invoke<Session[]>(app, "sessions_list", { from: other, to: other })).some((s) => s.title === "e2e typed session"))
    .toBe(true);
  await expect(row).toHaveCount(0);

  // Its chip in the month opens its card; Escape leaves it as it was. So does its row, on its day.
  await app.locator(`td[data-date="${other}"] [data-cal-chip]`, { hasText: "e2e typed session" }).click();
  await expect(card).not.toHaveAttribute("data-session-card", "new");
  await expect(app.locator("[data-session-title]")).toHaveValue("e2e typed session");
  await app.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await row.click();
  await expect(app.locator("[data-session-title]")).toHaveValue("e2e typed session");
  await app.keyboard.press("Escape");
});

test("the week shows each day's sessions by the hour, and those at no set time on top", async ({ app }) => {
  const timed = await plan(app, { title: "e2e week block", start: "10:00", end: "11:30", color: "rose" });
  const untimed = await plan(app, { title: "e2e week any time" });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=week]").click();
  const week = app.locator("[data-week]");
  await expect(week.locator(`[data-session-block="${timed.id}"]`)).toBeVisible();
  await expect(week.locator(`[data-week-untimed="${untimed.id}"]`)).toBeVisible();
  // A day's name opens that day alone, by the hour, with its recap; a button goes back to the week.
  await week.locator(`[data-week-day="${day(0)}"]`).click();
  await expect(app.locator(`[data-agenda="${day(0)}"] [data-session-block="${timed.id}"]`)).toBeVisible();
  await expect(app.locator("[data-cal-recap]")).toBeVisible();
  await expect(app.locator("main section [data-day-session]", { hasText: "e2e week block" })).toBeVisible();
  await app.locator("[data-cal-back]").click();
  await expect(week.locator(`[data-session-block="${timed.id}"]`)).toBeVisible();
});

type Planned = Session & { day: string; start: string | null; end: string | null; alert_start: boolean; pages: { id: number }[] };
/** 0 for a Monday … 6 for a Sunday. */
const fromMonday = (iso: string) => (new Date(`${iso}T12:00`).getDay() + 6) % 7;

test("the month has as many rows as weeks it touches, none all in another month", async ({ app }) => {
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  await app.locator("[data-cal-today]").click();
  const next = app.getByRole("button", { name: /^(Next|Suivant)/ });
  const counts = new Set<number>();
  // A year of months: four, five and six weeks long.
  for (let i = 0; i < 12; i++) {
    const rows = app.locator(".vity-cal-body .fc-daygrid-body tr");
    await expect(rows.first().locator("td[data-date]").last()).not.toHaveClass(/fc-day-other/);
    const n = await rows.count();
    for (let r = 0; r < n; r++) {
      const days = rows.nth(r).locator("td[data-date]");
      const inMonth = await days.evaluateAll((tds) => tds.filter((td) => !td.classList.contains("fc-day-other")).length);
      expect(inMonth, `row ${r + 1} of month ${i + 1}`).toBeGreaterThan(0);
    }
    const daysInMonth = await rows.locator("td[data-date]:not(.fc-day-other)").count();
    const firstDay = await rows.locator("td[data-date]:not(.fc-day-other)").first().getAttribute("data-date");
    expect(n).toBe(Math.ceil((fromMonday(firstDay!) + daysInMonth) / 7));
    counts.add(n);
    const title = await app.locator(".vity-cal-title").textContent();
    await next.click();
    await expect(app.locator(".vity-cal-title")).not.toHaveText(title!);
  }
  expect(counts.size).toBeGreaterThan(1);
});

test("the year: a day's session count steps aside when pointed at, so its date shows", async ({ app }) => {
  await plan(app, { title: "e2e year count" });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=multiMonthYear]").click();
  await app.locator("[data-cal-today]").click();
  const cell = app.locator(`.fc-multimonth td[data-date="${day(0)}"]`);
  const mark = cell.locator(".vity-day-mark");
  await expect(mark).toHaveCSS("opacity", "1");
  await cell.hover();
  await expect(mark).toHaveCSS("opacity", "0");
  await app.mouse.move(0, 0);
  await expect(mark).toHaveCSS("opacity", "1");
});

test("the year goes to the next and back, its days' session counts drawn again", async ({ app }) => {
  await plan(app, { title: "e2e year counts" });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=multiMonthYear]").click();
  await app.locator("[data-cal-today]").click();
  const title = app.locator(".vity-cal-title");
  const year = (await title.textContent())!;
  const mark = app.locator(`.fc-multimonth td[data-date="${day(0)}"] .vity-day-mark`);
  await expect(mark).toHaveText(/^\d+$/);
  const n = Number(await mark.textContent());
  await app.getByRole("button", { name: /^(Next|Suivant)$/ }).click();
  await expect(title).toHaveText(String(Number(year) + 1));
  await expect(mark).toHaveCount(0);
  await app.getByRole("button", { name: /^(Previous|Précédent)$/ }).click();
  await expect(title).toHaveText(year);
  await expect(mark).toHaveText(String(n));
});

test("the arrows to the previous and next period come first, before the title they change", async ({ app }) => {
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  await app.locator("[data-cal-today]").click();
  const prev = app.getByRole("button", { name: /^(Previous|Précédent)$/ });
  const next = app.getByRole("button", { name: /^(Next|Suivant)$/ });
  const title = app.locator(".vity-cal-title");
  const [p, n, h] = [(await prev.boundingBox())!, (await next.boundingBox())!, (await title.boundingBox())!];
  expect(p.x + p.width).toBeLessThanOrEqual(n.x);
  expect(n.x + n.width).toBeLessThanOrEqual(h.x);
  for (const b of [p, n]) expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(32);

  const month = (await title.textContent())!;
  await next.click();
  await expect(title).not.toHaveText(month);
  await prev.click();
  await expect(title).toHaveText(month);
});

test("Today slides back the way time goes: from a later period leftwards, from an earlier one rightwards", async ({ app }) => {
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  await app.locator("[data-cal-today]").click();
  const title = app.locator(".vity-cal-title");
  const next = app.getByRole("button", { name: /^(Next|Suivant)$/ });
  const prev = app.getByRole("button", { name: /^(Previous|Précédent)$/ });
  // The slide a press on Today starts, read as it starts.
  const pressToday = () =>
    app.evaluate(() => {
      document.querySelector<HTMLElement>("[data-cal-today]")!.click();
      return document.documentElement.dataset.vt ?? "none";
    });
  const shown = async () => {
    await app.waitForFunction(() => !document.documentElement.dataset.vt);
    return title.textContent();
  };

  for (const view of ["dayGridMonth", "week"]) {
    await app.locator(`[data-view=${view}]`).click();
    const now = await shown();
    expect(await pressToday()).toBe("none");
    await next.click();
    await next.click();
    await shown();
    expect(await pressToday()).toBe("prev");
    expect(await shown()).toBe(now);
    await prev.click();
    await shown();
    expect(await pressToday()).toBe("next");
    expect(await shown()).toBe(now);
  }
});

test("a drag past the hours shown scrolls them: a session moved down the week, a new one drawn up on Today", async ({ app }) => {
  // Next week: the session is still to come, so it moves.
  const s = await plan(app, { title: "e2e edge drag", day: day(7), start: "10:00", end: "11:00", color: "sky" });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=week]").click();
  await app.locator("[data-cal-today]").click();
  await app.getByRole("button", { name: /^(Next|Suivant)$/ }).click();
  // The slide over: until then its picture covers the page and takes the pointer.
  await app.waitForFunction(() => !document.documentElement.dataset.vt);
  const week = app.locator("[data-week]");
  const block = app.locator(`[data-session-block="${s.id}"]`);
  await expect(block).toBeVisible();
  const b = (await block.boundingBox())!;
  const view = (await week.boundingBox())!;
  const top = await week.evaluate((e) => e.scrollTop);
  await app.mouse.move(b.x + b.width / 2, b.y + 10);
  await app.mouse.down();
  for (let y = b.y + 10; y < view.y + view.height + 4; y += 8) await app.mouse.move(b.x + b.width / 2, y);
  // Held there, the hours run on to the end of the day, the session with them.
  await expect.poll(() => week.evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop)).toBeLessThan(1);
  expect(await week.evaluate((e) => e.scrollTop)).toBeGreaterThan(top);
  await app.mouse.up();
  await expect.poll(async () => (await plannedAs(app, "e2e edge drag"))?.start).toBe("22:45");

  // Today: drawn up past the top of the hours, the day scrolls up to its start. Escape plans nothing.
  await app.locator("[data-nav=today]").click();
  const agenda = app.locator("[data-agenda]");
  const track = agenda.locator("[data-agenda-track]");
  const head = (await agenda.locator("[data-agenda-head]").boundingBox())!;
  const t = (await track.boundingBox())!;
  const x = t.x + t.width / 2;
  // A free spot just under the header, not on a session.
  let y = head.y + head.height + 70;
  while (await app.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest("[data-session-block]"), [x, y])) y += 12;
  const from = await agenda.evaluate((e) => e.scrollTop);
  expect(from).toBeGreaterThan(0);
  await app.mouse.move(x, y);
  await app.mouse.down();
  for (let to = y; to > head.y + head.height - 4; to -= 8) await app.mouse.move(x, to);
  await expect.poll(() => agenda.evaluate((e) => e.scrollTop)).toBe(0);
  await expect(app.locator("[data-agenda-preview]")).toContainText("00:00");
  await app.keyboard.press("Escape");
  await app.mouse.up();
  await expect(app.locator("[data-agenda-preview]")).toHaveCount(0);
  await expect(app.locator("[data-session-card]")).toHaveCount(0);
});

const plannedAs = async (app: Page, title: string) =>
  (await invoke<Planned[]>(app, "sessions_list", { from: day(-1), to: day(10) })).find((s) => s.title === title);

/** Drags with real mouse events, in small steps, from a point to another. */
async function drag(app: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await app.mouse.move(from.x, from.y);
  await app.mouse.down();
  await app.mouse.move(from.x + 8, from.y + 8, { steps: 3 });
  await app.mouse.move(to.x, to.y, { steps: 15 });
  await app.mouse.up();
}

test("the month: a day's list and the New session button plan by a card; a chip dragged goes back with Undo; a changed card stays", async ({ app }) => {
  // Days to come (a past one would carry over back to today), in one week so one month shows both.
  const sameWeek = fromMonday(day(2)) < 6;
  const [first, second] = sameWeek ? [day(2), day(3)] : [day(3), day(4)];
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  await app.locator("[data-cal-today]").click();
  if (!(await app.locator(`td[data-date="${first}"]`).count())) await app.getByRole("button", { name: /^(Next|Suivant)/ }).click();
  const card = app.locator("[data-session-card]");
  const title = app.locator("[data-session-title]");

  // A day picked, its list plans one more, at set times.
  await app.locator(`td[data-date="${first}"] .fc-daygrid-day-top`).click();
  await app.locator("[data-day-add]").click();
  await title.fill("e2e month planned");
  await card.locator("[data-session-timed=true]").click();
  await app.keyboard.press("Enter");
  await expect
    .poll(async () => {
      const s = await plannedAs(app, "e2e month planned");
      return s && [s.day, s.start, s.end];
    })
    .toEqual([first, "09:00", "10:00"]);

  // Its chip drags onto another day; Undo puts it back.
  const chip = app.locator("[data-cal-chip]", { hasText: "e2e month planned" });
  const from = (await chip.boundingBox())!;
  const to = (await app.locator(`td[data-date="${second}"]`).boundingBox())!;
  await drag(app, { x: from.x + 10, y: from.y + from.height / 2 }, { x: to.x + to.width / 2, y: to.y + to.height - 16 });
  await expect.poll(async () => (await plannedAs(app, "e2e month planned"))?.day).toBe(second);
  await app.locator("[data-toast-undo]").click();
  await expect.poll(async () => (await plannedAs(app, "e2e month planned"))?.day).toBe(first);

  // The button plans on the day picked (where the chip was dropped), its card under it.
  await app.locator("[data-cal-new]").click();
  await expect(card).toHaveAttribute("data-session-card", "new");
  await title.fill("e2e month button");
  await card.locator("[data-session-save]").click();
  await expect.poll(async () => (await plannedAs(app, "e2e month button"))?.day).toBe(second);

  // A card opens to read; changed, a press elsewhere keeps it; Escape leaves it as it was.
  await chip.click();
  await expect(card.locator("[data-session-save]")).toHaveCount(0);
  await title.fill("e2e month renamed");
  await app.locator(`td[data-date="${second}"] .fc-daygrid-day-top`).click();
  await expect(card).not.toHaveAttribute("data-session-card", "new");
  await expect(title).toHaveValue("e2e month renamed");
  await app.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  expect((await plannedAs(app, "e2e month planned"))?.day).toBe(first);
});

test("the week plans on any day: its top row's free space, an hour given by a drag, a block dragged to another day", async ({ app }) => {
  // Two days to come in one week (today counts if it is the only other one).
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=week]").click();
  await app.locator("[data-cal-today]").click();
  if (!(await app.locator(`[data-agenda-track="${day(1)}"]`).count())) await app.keyboard.press("ArrowRight");
  const week = app.locator("[data-week]");
  const shown: string[] = [];
  for (const d of [1, 2, 3, 4, 5, 6, 7, 0].map(day)) if (await week.locator(`[data-agenda-track="${d}"]`).count()) shown.push(d);
  const [a, b] = shown;

  // The free space of a day's top row plans a session at no set time.
  await week.locator(`[data-drop-date="${a}"]`).hover();
  await week.locator(`[data-week-add="${a}"]`).click();
  await expect(app.locator("[data-session-start]")).toHaveCount(0);
  await app.locator("[data-session-title]").fill("e2e week fit");
  await app.locator("[data-session-save]").click();
  const chip = week.locator("[data-week-untimed]", { hasText: "e2e week fit" });
  await expect(chip).toBeVisible();

  // Dragged onto 10:00 of a day, it gets that time, an hour long, and rings.
  await week.evaluate((el) => (el.scrollTop = 16 + 9 * 48));
  const track = (await week.locator(`[data-agenda-track="${b}"]`).boundingBox())!;
  const ten = track.y + (10 * 60 * track.height) / (24 * 60) + 6;
  const c = (await chip.boundingBox())!;
  await drag(app, { x: c.x + 10, y: c.y + c.height / 2 }, { x: track.x + track.width / 2, y: ten });
  await expect
    .poll(async () => {
      const s = await plannedAs(app, "e2e week fit");
      return s && [s.day, s.start, s.end, s.alert_start];
    })
    .toEqual([b, "10:00", "11:00", true]);

  // Its block drags onto another day, at the same time.
  const block = week.locator(`[data-agenda-track="${b}"] [data-session-block]`, { hasText: "e2e week fit" });
  const k = (await block.boundingBox())!;
  const other = (await week.locator(`[data-agenda-track="${a}"]`).boundingBox())!;
  await drag(app, { x: k.x + k.width / 2, y: k.y + 10 }, { x: other.x + other.width / 2, y: k.y + 10 });
  await expect
    .poll(async () => {
      const s = await plannedAs(app, "e2e week fit");
      return s && [s.day, s.start];
    })
    .toEqual([a, "10:00"]);
  await expect(week.locator(`[data-agenda-track="${a}"] [data-session-block]`, { hasText: "e2e week fit" })).toBeVisible();
});

test("a session repeats every day; changed from one on, then deleted with the next ones", async ({ app }) => {
  const titles = async (from: number, to: number) =>
    (await invoke<Session[]>(app, "sessions_list", { from: day(from), to: day(to) }))
      .filter((s) => s.title.startsWith("e2e"))
      .map((s) => s.title);
  await plan(app, { title: "e2e daily", day: day(1), start: "21:00", end: "21:30" });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  // Its day picked, then the session's row: its card.
  const open = async (offset: number, title: string) => {
    await app.locator(`td[data-date="${day(offset)}"] .fc-daygrid-day-top`).click();
    await app.locator("main section [data-day-session]", { hasText: title }).click();
    await expect(app.locator("[data-session-title]")).toHaveValue(title);
  };

  // Every day, from the full editor ("more options").
  await open(1, "e2e daily");
  await app.locator("[data-session-more]").click();
  await app.locator("[data-repeat-preset=daily]").click();
  // Repeating, "until" shows right away, for good by default.
  await expect(app.locator("[data-repeat-until]")).toBeVisible();
  await app.locator("[data-session-save]").click();
  await expect.poll(() => titles(1, 4)).toEqual(["e2e daily", "e2e daily", "e2e daily", "e2e daily"]);

  // Renamed from the second day on: the first keeps its name.
  await open(2, "e2e daily");
  await app.locator("[data-session-title]").fill("e2e daily renamed");
  await app.locator("[data-session-save]").click();
  await app.locator("[data-session-scope=save] [data-scope=following]").click();
  await expect.poll(() => titles(1, 4)).toEqual(["e2e daily", "e2e daily renamed", "e2e daily renamed", "e2e daily renamed"]);
  await expect(app.locator(`main section [data-day-session]`, { hasText: "e2e daily renamed" }).getByRole("img")).toBeVisible();

  // Deleted from the third day on: the series ends the day before.
  await open(3, "e2e daily renamed");
  await app.locator("[data-session-delete]").click();
  await app.locator("[data-session-scope=delete] [data-scope=following]").click();
  await expect.poll(() => titles(1, 30)).toEqual(["e2e daily", "e2e daily renamed"]);
});

test("the review shows how a series held", async ({ app }) => {
  const s = await plan<Session & { series_id: number }>(app, { title: "e2e series review", start: "00:00", end: "00:01" }, { weekdays: 0b111_1111, until: null });
  // The clock finds its slot gone by.
  await expect.poll(async () => (await invoke<Session>(app, "session_get", { id: s.id })).state).toBe("missed");
  await app.locator("[data-nav=review]").click();
  await expect(app.locator(`[data-review-series="${s.series_id}"]`)).toContainText("e2e series review");
});

test("the review counts the sessions of the week, per project, per hour and in the history", async ({ app }) => {
  const space = await newSpace(app, "e2e review space");
  const page = await newNote(app, "e2e review note", space.id);
  const s = await plan(app, { title: "", page_ids: [page.id] });
  await invoke(app, "session_start", { id: s.id, until: at(30).slice(11) });
  // A project shows only with time worked: two seconds of it.
  await app.waitForTimeout(2_000);
  await invoke<Session>(app, "session_finish", { id: s.id, done: true });
  const reminder = await invoke<{ id: number }>(app, "alert_create", {
    input: { message: "e2e review reminder", fire_at: at(0), recurrence: null, page_id: page.id },
  });
  await invoke(app, "alert_done", { id: reminder.id });
  await app.locator("[data-nav=review]").click();
  // The history and the days hour by hour come folded; opened, they hold the session.
  const history = app.locator("[data-review-history]");
  const days = app.locator("[data-review-days]");
  await expect(history).not.toHaveAttribute("open");
  await expect(days).not.toHaveAttribute("open");
  await history.locator("summary").click();
  await expect(app.locator(`[data-review-session="${s.id}"]`)).toContainText("e2e review note");
  await days.locator("summary").click();
  const block = app.locator(`[data-review-lane="${day(0)}"] [data-review-block="${s.id}"]`);
  await expect(block).toBeVisible();
  // Pointed at (or reached with the keyboard), a session and a reminder sum themselves up.
  const summary = app.locator("[data-review-days] [role=tooltip]");
  await block.focus();
  await expect(summary).toContainText("e2e review note");
  await expect(summary).toContainText(/Done|Terminée/);
  await block.blur();
  await app.locator(`[data-review-lane="${day(0)}"] [data-review-reminder="${reminder.id}"]`).hover();
  await expect(summary).toContainText("e2e review reminder");
  await expect(summary).toContainText(/Done at|Terminé à/);
  await expect(app.locator(`[data-review-project="${space.id}"]`)).toHaveCount(1);
  // Today's column has a slice of that space's time, in its colour.
  const slice = app.locator(`[data-review-day="${day(0)}"] [data-review-slice="${space.id}"]`);
  await expect(slice).toHaveCount(1);
  const color = (await invoke<{ id: number; color: Color | null }[]>(app, "spaces_list")).find((x) => x.id === space.id)?.color ?? "gray";
  await expect(slice).toHaveCSS("background-color", rgb(TINT[color].ink));
  await app.locator("[data-review-period=month]").click();
  await expect(app.locator(`[data-review-session="${s.id}"]`)).toBeVisible();
});

test("a note planned in a session shows on its day, on Today and in the note", async ({ app }) => {
  const today = day(0);
  const page = await newNote(app, "e2e planned note");
  await plan(app, { title: "", day: today, page_ids: [page.id] });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  await app.locator("[data-cal-today]").click();
  // Named after its note, which it lists.
  await expect(app.locator("main section [data-day-session]", { hasText: "e2e planned note" })).toBeVisible();
  // With no set time, it waits in "to fit in" on Today.
  await app.locator("[data-nav=today]").click();
  await expect(app.locator("[data-fit]", { hasText: "e2e planned note" })).toBeVisible();
  // The note shows it among its properties.
  await app.locator(`[data-drop-place="inbox"]`).click();
  await app.locator(`[data-page-row="${page.id}"] button`).first().click();
  await expect(app.locator("[data-note-next-session]")).toBeVisible();
  // On its day in the calendar, the note opens straight from the session's row.
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-cal-today]").click();
  await app.locator("main section [data-day-session]", { hasText: "e2e planned note" }).locator(`[data-note-link="${page.id}"]`).click();
  await expect(app.locator("[data-session-card]")).toHaveCount(0);
  await expect(app.locator("[data-note-next-session]")).toBeVisible();
});

test("a note in the trash stays in its session, marked; opens read only, from there or the trash, and comes back; a new session does not find it", async ({ app }) => {
  const page = await newNote(app, "e2e trashed note");
  await plan(app, { title: "e2e with a trashed note", page_ids: [page.id] });
  await invoke(app, "page_trash", { id: page.id });
  // Trashed from outside the app: Today, shown again, reads it anew.
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-nav=today]").click();
  const link = app.locator("[data-fit]", { hasText: "e2e with a trashed note" }).locator(`[data-note-link="${page.id}"]`);
  // Faded red, as something no longer at hand.
  // The danger red (oklab, as Tailwind mixes it) at 60 %.
  const fadedRed = /^oklab\(0\.50\d* 0\.16\d* 0\.08\d* \/ 0\.6\)$/;
  await expect(link).toHaveCSS("color", fadedRed);
  // A new session's search does not offer it.
  await app.keyboard.press("n");
  const card = app.locator('[data-session-card="new"]');
  await card.locator("[data-session-notes]").fill("e2e trashed");
  await expect(app.getByRole("option", { name: /e2e trashed note/ })).toHaveCount(0);
  await app.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  // In the session's card too.
  await app.locator("[data-fit]", { hasText: "e2e with a trashed note" }).getByText("e2e with a trashed note").click();
  const chip = app.locator("[data-session-card] [data-note-trashed]");
  await expect(chip).toHaveText("e2e trashed note");
  await expect(chip).toHaveCSS("color", fadedRed);
  await app.keyboard.press("Escape");
  await expect(app.locator("[data-session-card]")).toHaveCount(0);
  // The trash opens it too, with the same notice.
  await app.locator("[data-nav=trash]").click();
  await app.locator(`[data-trash-open="${page.id}"]`).click();
  await expect(app.locator("[data-page-trashed]")).toBeVisible();
  await app.locator("[data-nav=today]").click();
  // From the session it opens, read only, and says where it is.
  await link.click();
  await expect(app.locator("[data-page-trashed]")).toBeVisible();
  await expect(app.locator("[data-page-title]")).toHaveAttribute("readonly", "");
  await expect(app.locator(".prose-vity")).toHaveAttribute("contenteditable", "false");
  await app.locator("[data-page-restore]").click();
  await expect(app.locator("[data-page-trashed]")).toHaveCount(0);
  await expect(app.locator(".prose-vity")).toHaveAttribute("contenteditable", "true");
});

test("Today greets by name as its title, with what the day holds said under it", async ({ app }) => {
  const { first_name } = await invoke<{ first_name: string | null }>(app, "profile_get");
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-nav=today]").click();
  const title = app.locator("main h1[data-today-hello]");
  if (first_name) await expect(title).toHaveText(new RegExp(`^(Bonjour|Bonsoir|Good morning,|Good afternoon,|Good evening,) ${first_name}\\.$`));
  else await expect(title).toHaveText(/^(Aujourd'hui|Today)$/);
  // A few words say what the day holds, unless the day's card alone has it all; no date above the greeting.
  await expect(app.locator("[data-today-line], [data-now-card]").first()).toBeVisible();
  await expect(title.locator("xpath=preceding-sibling::*")).toHaveCount(0);
});

test("Today: a session to fit in starts with ▶, takes a break, ends done", async ({ app }) => {
  const s = await plan(app, { title: "e2e fit me", color: "teal" });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-nav=today]").click();
  const fit = app.locator(`[data-fit="${s.id}"]`);
  await expect(fit).toBeVisible();

  // ▶ asks until when, below the session it starts (all of it left in view), in steps of half an hour.
  await fit.locator("[data-session-play]").click();
  const menu = app.getByRole("dialog").filter({ has: app.locator("[data-play-go]") });
  await expect(menu).toBeVisible();
  // It pops in from a little above: measure where it lands, once it has.
  await menu.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const row = (await fit.boundingBox())!;
  const panel = (await menu.boundingBox())!;
  expect(panel.y >= row.y + row.height || panel.y + panel.height <= row.y, JSON.stringify({ row, panel })).toBe(true);
  const lengths = (await menu.locator("[data-play-choice]").allTextContents()).map((c) => c.split("→")[0].trim());
  const minute = now().getHours() * 60 + now().getMinutes();
  const fits = [[30, "30 min"], [60, "1 h"], [90, "1 h 30"]].filter(([len]) => minute + (len as number) < 24 * 60).map(([, label]) => label);
  for (const label of fits) expect(lengths).toContain(label);
  // The first choice starts it now.
  await app.locator("[data-play-go]").click();
  const card = app.locator(`[data-now="${s.id}"]`);
  await expect(card).toHaveAttribute("data-state", "running");
  await expect(fit).toHaveCount(0);
  await expect(app.locator(`[data-session-block="${s.id}"]`)).toBeVisible();

  await card.locator("[data-now-pause]").click();
  await expect(card).toHaveAttribute("data-state", "paused");
  await card.locator("[data-now-pause]").click();
  await expect(card).toHaveAttribute("data-state", "running");
  await card.locator("[data-now-done]").click();
  await expect(card).toHaveCount(0);
  expect((await invoke<Session>(app, "session_get", { id: s.id })).state).toBe("done");
});

test("a session's colour changes from its dot: at once from a list, in the draft from its card; back to its space's", async ({ app }) => {
  const space = await newSpace(app, "e2e colours");
  await invoke(app, "space_set_color", { id: space.id, color: "teal" });
  const page = await newNote(app, "e2e colour note", space.id);
  const s = await plan<{ id: number }>(app, { title: "e2e colour dot", page_ids: [page.id] });
  const saved = async () => (await invoke<{ color: Color | null }>(app, "session_get", { id: s.id })).color;
  const colours = app.getByRole("dialog", { name: /^(Color|Couleur)$/ });
  const shows = (dot: Locator, color: Color) => expect(dot.locator("span")).toHaveCSS("background-color", rgb(TINT[color].ink));

  // To fit in, on Today: its space's colour until one is picked, saved as soon as picked.
  await app.locator("[data-nav=today]").click();
  const row = app.locator(`[data-fit="${s.id}"]`);
  const dot = row.locator("[data-session-color]");
  await expect(dot).toHaveAttribute("data-session-color", "auto");
  await shows(dot, "teal");
  await dot.click();
  await expect(colours.getByRole("radio", { name: /^(Color of its space|Couleur de son espace)$/ })).toHaveAttribute("aria-checked", "true");
  await colours.getByRole("radio", { name: "Rose" }).click();
  await expect.poll(saved).toBe("rose");
  await shows(dot, "rose");
  // The press stayed on the dot: the session did not open, nor leave its list.
  await expect(colours).toHaveCount(0);
  await expect(app.locator("[data-session-card]")).toHaveCount(0);
  await expect(row).toBeVisible();
  // Back to its space's colour.
  await dot.click();
  await colours.getByRole("radio", { name: /^(Color of its space|Couleur de son espace)$/ }).click();
  await expect.poll(saved).toBe(null);
  await shows(dot, "teal");

  // In the calendar's list of the day, a row that drags and opens: the same.
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  await app.locator("[data-cal-today]").click();
  const listed = app.locator(`main section [data-day-session="${s.id}"]`);
  await listed.locator("[data-session-color]").click();
  await colours.getByRole("radio", { name: "Violet" }).click();
  await expect.poll(saved).toBe("violet");
  await shows(listed.locator("[data-session-color]"), "violet");
  await expect(app.locator("[data-session-card]")).toHaveCount(0);

  // In its card, the colour picked is part of what Save keeps.
  await listed.click();
  const card = app.locator(`[data-session-card="${s.id}"]`);
  await card.locator("[data-session-color]").click();
  await colours.getByRole("radio", { name: /^(Amber|Ambre)$/ }).click();
  await shows(card.locator("[data-session-color]"), "amber");
  expect(await saved()).toBe("violet");
  await card.locator("[data-session-save]").click();
  await expect(card).toHaveCount(0);
  await expect.poll(saved).toBe("amber");
});

test("Today: a session planned from its card moves one note or more forward", async ({ app }) => {
  const notes = [];
  for (const title of ["e2e link one", "e2e link two"]) notes.push(await newNote(app, title));
  await app.locator("[data-nav=today]").click();
  await app.keyboard.press("n");
  const card = app.locator('[data-session-card="new"]');
  await card.locator("[data-session-title]").fill("e2e linked session");
  const field = card.locator("[data-session-notes]");
  for (const title of ["e2e link one", "e2e link two"]) {
    await field.fill(title);
    await app.getByRole("option", { name: new RegExp(`^${title}`) }).click();
  }
  await expect(card.locator("[data-note-link]")).toHaveText(["e2e link one", "e2e link two"]);
  // A note taken off before saving is not linked.
  await card.getByRole("button", { name: /^(Remove|Retirer) e2e link two$/ }).click();
  await expect(card.locator("[data-note-link]")).toHaveText(["e2e link one"]);
  await field.fill("e2e link two");
  await app.getByRole("option", { name: /^e2e link two/ }).click();
  await card.locator("[data-session-save]").click();
  await expect(card).toHaveCount(0);
  await expect
    .poll(async () => (await plannedAs(app, "e2e linked session"))?.pages.map((p) => p.id).sort((a, b) => a - b))
    .toEqual(notes.map((n) => n.id).sort((a, b) => a - b));
});

test("Today: a session added to \"to fit in\" takes notes found by their title; a note alone names it", async ({ app }) => {
  const notes = [];
  for (const title of ["e2e fit note one", "e2e fit note two"]) notes.push(await newNote(app, title));
  await app.locator("[data-nav=today]").click();
  await app.locator("[data-fit-add]").click();
  const form = app.locator("[data-fit-form]");
  const title = form.locator("[data-fit-input]");
  const search = form.locator("[data-session-notes]");
  const link = async (note: string) => {
    await search.fill(note);
    await app.getByRole("option", { name: new RegExp(`^${note}`) }).click();
  };
  await title.fill("e2e fit linked");
  await link("e2e fit note one");
  await link("e2e fit note two");
  await expect(form.locator("[data-note-link]")).toHaveText(["e2e fit note one", "e2e fit note two"]);
  // Enter adds it, with its notes, shown in its row.
  await search.press("Enter");
  await expect
    .poll(async () => (await plannedAs(app, "e2e fit linked"))?.pages.map((p) => p.id))
    .toEqual(notes.map((n) => n.id));
  const row = app.locator("[data-fit]", { hasText: "e2e fit linked" });
  await expect(row.locator("[data-note-link]")).toHaveText(["e2e fit note one", "e2e fit note two"]);
  expect((await plannedAs(app, "e2e fit linked"))?.start).toBeNull();

  // It stays open, empty, for the next one: a note with no title is named after the note.
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("");
  await expect(form.locator("[data-note-link]")).toHaveCount(0);
  await link("e2e fit note two");
  await expect(title).toHaveAttribute("placeholder", "e2e fit note two");
  await title.press("Enter");
  await expect.poll(async () => (await plannedAs(app, "e2e fit note two"))?.pages.map((p) => p.id)).toEqual([notes[1].id]);

  // Enter on a note's cross takes the note off, and adds nothing.
  await link("e2e fit note one");
  await form.getByRole("button", { name: /^(Remove|Retirer) e2e fit note one$/ }).press("Enter");
  await expect(form.locator("[data-note-link]")).toHaveCount(0);
  expect(await plannedAs(app, "e2e fit note one")).toBeUndefined();

  // Escape closes it.
  await title.press("Escape");
  await expect(form).toHaveCount(0);
});

test("Today: a session of the day dropped on \"to fit in\" loses its time, and Undo gives it back", async ({ app }) => {
  const hour = now().getHours();
  const at = (h: number) => `${String(h).padStart(2, "0")}:00`;
  const s = await plan(app, { title: "e2e back to fit", start: at(hour + 1), end: at(hour + 2), color: "violet", alert_start: true });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-nav=today]").click();
  const block = app.locator(`[data-agenda] [data-session-block="${s.id}"]`);
  await block.scrollIntoViewIfNeeded();
  const zone = app.locator("[data-fit-drop]");
  const press = async () => {
    const b = (await block.boundingBox())!;
    const z = (await zone.boundingBox())!;
    await app.mouse.move(b.x + b.width / 2, b.y + 10);
    await app.mouse.down();
    await app.mouse.move(b.x + b.width / 2 + 8, b.y + 18, { steps: 3 });
    await app.mouse.move(z.x + z.width / 2, z.y + z.height / 2, { steps: 12 });
  };

  // Over the list, it lights up; Escape leaves the session where it was.
  await press();
  await expect(zone).toHaveAttribute("data-drop-over", "");
  await app.keyboard.press("Escape");
  await app.mouse.up();
  await expect(zone).not.toHaveAttribute("data-drop-over");
  expect((await plannedAs(app, "e2e back to fit"))?.start).toBe(at(hour + 1));

  // Dropped there, it keeps its day and waits to be fitted in, its ring with its time gone.
  await press();
  await app.mouse.up();
  await expect.poll(async () => {
    const p = await plannedAs(app, "e2e back to fit");
    return p && [p.day, p.start, p.end, p.alert_start];
  }).toEqual([day(0), null, null, false]);
  await expect(app.locator(`[data-fit="${s.id}"]`)).toBeVisible();
  await expect(block).toHaveCount(0);

  await app.locator("[data-toast-undo]").click();
  await expect.poll(async () => (await plannedAs(app, "e2e back to fit"))?.start).toBe(at(hour + 1));
  await expect(app.locator(`[data-fit="${s.id}"]`)).toHaveCount(0);
});

test("Today: a session to fit in dragged onto the day gets the hour it lands on", async ({ app }) => {
  const s = await plan(app, { title: "e2e fit dragged", color: "teal" });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-nav=today]").click();
  const row = app.locator(`[data-fit="${s.id}"]`);
  await expect(row).toBeVisible();
  const r = (await row.boundingBox())!;
  const hours = (await app.locator("[data-agenda] [data-agenda-track]").boundingBox())!;
  await drag(app, { x: r.x + 40, y: r.y + r.height / 2 }, { x: hours.x + hours.width / 2, y: hours.y + hours.height / 2 });
  await expect.poll(async () => (await plannedAs(app, "e2e fit dragged"))?.start).toBe("12:00");
  await expect(row).toHaveCount(0);
  await expect(app.locator(`[data-agenda] [data-session-block="${s.id}"]`)).toBeVisible();
});

test("Today: dragging on the day plans a session there; Escape while dragging plans nothing", async ({ app }) => {
  await app.locator("[data-nav=today]").click();
  const scroller = app.locator("[data-agenda]");
  await scroller.scrollIntoViewIfNeeded();
  // The end of the day, clear of the hours now shown.
  await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const view = (await scroller.boundingBox())!;
  const x = view.x + view.width * 0.7;
  const y = view.y + view.height - 120;
  const drag = async (escape: boolean) => {
    await app.mouse.move(x, y);
    await app.mouse.down();
    await app.mouse.move(x, y + 60, { steps: 8 });
    if (escape) await app.keyboard.press("Escape");
    await app.mouse.up();
  };
  await drag(true);
  await expect(app.locator("[data-session-title]")).toHaveCount(0);
  await drag(false);
  const title = app.locator("[data-session-title]");
  await expect(title).toBeFocused();
  await title.fill("e2e dragged session");
  await title.press("Enter");
  await expect(app.locator("[data-session-block]", { hasText: "e2e dragged session" })).toBeVisible();
  // The drag let go of with Escape left nothing behind.
  expect((await invoke<Session[]>(app, "sessions_list", { from: day(0), to: day(0) })).map((x) => x.title)).toEqual(["e2e dragged session"]);
});

test("Today: the wheel scrolls the day with the pointer on a session", async ({ app }) => {
  // Early in the night, out of the way of the user's day.
  await plan(app, { title: "e2e under the wheel", start: "02:00", end: "04:00" });
  await app.reload();
  await app.locator("[data-nav=today]").click();
  const scroller = app.locator("[data-agenda]");
  const block = app.locator("[data-session-block]", { hasText: "e2e under the wheel" });
  await scroller.evaluate((el) => el.scrollTo(0, 0));
  const box = (await block.boundingBox())!;
  await app.mouse.move(box.x + box.width / 2, box.y + 20);
  await app.mouse.wheel(0, 200);
  // A clipped block is a box that cannot scroll: the wheel goes on to the day.
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
});

test("Today: a session opened among others stays in its column", async ({ app }) => {
  // Clear of now: a session reached by the clock starts.
  const a = await plan(app, { title: "e2e first", start: "01:00", end: "02:00", color: "teal" });
  const b = await plan(app, { title: "e2e second", start: "01:30", end: "02:30", color: "teal" });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-nav=today]").click();
  const blockA = app.locator(`[data-session-block="${a.id}"]`);
  const blockB = app.locator(`[data-session-block="${b.id}"]`);
  await blockB.scrollIntoViewIfNeeded();
  await blockB.click({ position: { x: 20, y: 12 } });
  await expect(app.locator("[data-session-title]")).toHaveValue("e2e second");

  // No outline across the day: the open one is drawn where it is, beside the other.
  await expect(app.locator("[data-agenda-preview]")).toHaveCount(0);
  await expect(blockB).toHaveCSS("outline-style", "solid");
  const [boxA, boxB] = [(await blockA.boundingBox())!, (await blockB.boundingBox())!];
  expect(boxA.x + boxA.width).toBeLessThanOrEqual(boxB.x);
});

test("Today: a dropped block shows where it lands at once, keeps its length; dragged from its open card, Undo puts it back", async ({ app }) => {
  // Clear of now (a session reached by the clock starts), its last move to 21:45 included.
  const s = await plan<Session & { start: string; end: string }>(app, { title: "e2e dragged", start: "22:00", end: "23:00", color: "teal" });
  const times = async () => {
    const x = await invoke<{ start: string; end: string }>(app, "session_get", { id: s.id });
    return `${x.start}–${x.end}`;
  };
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-nav=today]").click();
  const block = app.locator(`[data-session-block="${s.id}"]`);
  /** Drags the block by some hours; gives the times it showed on each frame for a second after the drop. */
  const drag = async (hours: number) => {
    await block.scrollIntoViewIfNeeded();
    const b = (await block.boundingBox())!;
    await app.mouse.move(b.x + 30, b.y + 15);
    await app.mouse.down();
    await app.mouse.move(b.x + 30, b.y + 15 + hours * 48, { steps: 10 });
    const frames = app.evaluate(
      (id) =>
        new Promise<string[]>((done) => {
          const seen = new Set<string>();
          const t0 = performance.now();
          const tick = () => {
            seen.add(document.querySelector(`[data-session-block="${id}"]`)?.getAttribute("aria-label") ?? "");
            if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
            else done([...seen]);
          };
          requestAnimationFrame(tick);
        }),
      s.id,
    );
    await app.mouse.up();
    return frames;
  };

  // Two hours down, as far as the day goes: it ends at 23:45, still an hour long,
  // and shows there from the drop on, never back where it was while it saves.
  expect(await drag(2)).toEqual(["e2e dragged, 22:45 – 23:45"]);
  await expect.poll(times).toBe("22:45–23:45");

  // Its card open (nothing changed), a drag leaves the card and moves it; Undo puts it back.
  await block.click({ position: { x: 30, y: 12 } });
  await expect(app.locator("[data-session-title]")).toHaveValue("e2e dragged");
  expect(await drag(-1)).toEqual(["e2e dragged, 21:45 – 22:45"]);
  await expect(app.locator("[data-session-card]")).toHaveCount(0);
  await expect.poll(times).toBe("21:45–22:45");
  await app.locator("[data-toast-undo]").click();
  await expect.poll(times).toBe("22:45–23:45");
});

test("Delete deletes the session open in its card, with Undo; typing in its title, it types", async ({ app }) => {
  type Kept = Session & { day: string; color: Color | null };
  const s = await plan<Kept>(app, { title: "e2e delete key", color: "teal" });
  const there = async () => (await invoke<Kept[]>(app, "sessions_list", { from: day(0), to: day(0) })).filter((x) => x.title === "e2e delete key");
  await app.locator("[data-nav=today]").click();
  const row = () => app.locator("[data-fit]", { hasText: "e2e delete key" });
  const card = app.locator("[data-session-card]");
  const title = card.locator("[data-session-title]");

  // Open to read: the card holds the focus, not its title.
  await row().click({ position: { x: 60, y: 12 } });
  await expect(card).toBeFocused();
  // In its title, Delete deletes a letter, and the session stays.
  await title.click();
  await app.keyboard.press("Home");
  await app.keyboard.press("Delete");
  await expect(title).toHaveValue("2e delete key");
  expect(await there()).toHaveLength(1);
  await app.keyboard.press("Escape");
  await expect(card).toHaveCount(0);

  // Opened again, Delete deletes it; Undo brings it back as it was.
  await row().click({ position: { x: 60, y: 12 } });
  await expect(card).toBeFocused();
  await app.keyboard.press("Delete");
  await expect(card).toHaveCount(0);
  await expect(row()).toHaveCount(0);
  expect(await there()).toHaveLength(0);
  await expect(app.locator("[data-toast]")).toContainText(/(Deleted|Supprimée) ?: e2e delete key/);
  await app.locator("[data-toast-undo]").click();
  await expect(row()).toBeVisible();
  const [back] = await there();
  expect([back.day, back.start, back.end, back.color, back.state]).toEqual([s.day, s.start, s.end, "teal", "planned"]);

  // A block of the day, opened: the same.
  const at = now().getHours() < 22 ? ["22:00", "23:00"] : ["06:00", "07:00"];
  const timed = await plan(app, { title: "e2e delete block", start: at[0], end: at[1] });
  await app.reload();
  await app.locator(`[data-agenda] [data-session-block="${timed.id}"]`).click();
  await expect(app.locator(`[data-session-card="${timed.id}"]`)).toBeFocused();
  await app.keyboard.press("Delete");
  await expect(app.locator(`[data-session-block="${timed.id}"]`)).toHaveCount(0);
  await expect(app.locator("[data-toast]")).toContainText("e2e delete block");

  // The shortcuts help lists it, by the key's name on the keyboard.
  await app.keyboard.press("?");
  const help = app.locator("[data-shortcuts] dl > div", { hasText: /^(Delete the open session|Supprimer la session ouverte)/ });
  await expect(help.locator("kbd")).toHaveText(/^(Delete|Suppr)$/);
  await app.keyboard.press("Escape");
});

test("Today: a session opens to read in its card, the day keeping its width; Save shows once changed", async ({ app }) => {
  const page = await newNote(app, "e2e quick note");
  const s = await plan(app, { title: "e2e quick look", page_ids: [page.id] });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-nav=today]").click();
  const agenda = app.locator("[data-agenda]");
  const editor = app.locator("[data-session-card]");
  const save = app.locator("[data-session-save]");
  const title = app.locator("[data-session-title]");
  const width = async () => (await agenda.boundingBox())!.width;
  const before = await width();
  const openIt = async () => {
    // Its row, past its colour dot (which opens its colours).
    await app.locator(`[data-fit="${s.id}"]`).click({ position: { x: 60, y: 12 } });
    await expect(title).toHaveValue("e2e quick look");
  };

  // Open, nothing to save yet; the day stays as wide.
  await openIt();
  await expect(save).toHaveCount(0);
  expect(await width()).toBe(before);
  // Its date picks from a calendar shown whole, not cut by the panel.
  await editor.locator("button[aria-expanded]:not([data-session-color])").first().click();
  await expect(editor.locator("[role=dialog]")).toBeInViewport({ ratio: 1 });
  await app.keyboard.press("Escape");
  await expect(editor.locator("[role=dialog]")).toHaveCount(0);
  // A press outside leaves it.
  await app.locator("h1").click();
  await expect(editor).toHaveCount(0);

  // Changed, Save shows; a press outside keeps it open; changed back, Save goes.
  await openIt();
  await title.fill("e2e quick look, renamed");
  await expect(save).toBeVisible();
  await app.locator("h1").click();
  await expect(editor).toHaveCount(1);
  await title.fill("e2e quick look");
  await expect(save).toHaveCount(0);

  // Its note opens from its chip, the change saved on the way.
  await title.fill("e2e quick look, renamed");
  await editor.locator(`[data-note-link="${page.id}"]`).click();
  await expect(app.locator("[data-note-next-session]")).toBeVisible();
  expect((await invoke<Session>(app, "session_get", { id: s.id })).title).toBe("e2e quick look, renamed");
});

test("a reminder comes as a card in the corner, waits 5 minutes, comes back and is done", async ({ app }) => {
  // Planned from the Reminders view: typed, later today, every day.
  const later = at(120).slice(0, 10) === day(0) ? at(120).slice(11) : "23:59";
  await app.locator("[data-nav=alerts]").click();
  await app.locator("[data-alert-message]").fill("e2e water the plants");
  await app.locator("[data-alert-time]").fill(later);
  await app.locator("[data-alert-repeat]").click();
  await app.locator("[role=menuitemradio]").nth(1).click();
  await expect(app.locator("[data-alert-repeat]")).toContainText(/every day|tous les jours/i);
  await app.locator("[data-alert-message]").press("Enter");
  await expect(app.locator("[data-alert-row]", { hasText: "e2e water the plants" })).toBeVisible();

  // Due now: a card in the corner, not the whole screen, with one chime.
  const alert = await invoke<{ id: number }>(app, "alert_create", {
    input: { message: "e2e call Sam", fire_at: at(0), recurrence: null, page_id: null },
  });
  const cards = async () => (await shownWindows(app, "#reminder")).length;
  await expect.poll(cards, { timeout: 10_000 }).toBe(1);
  expect(await shownWindows(app, "#alert")).toHaveLength(0);
  const card = (await shownWindows(app, "#reminder"))[0];
  await expect(card.locator("[data-reminder]")).toContainText("e2e call Sam");
  await card.waitForTimeout(1500);
  expect(await card.evaluate(() => (window as { vityChimes?: number }).vityChimes ?? 0)).toBe(1);

  // "In 5 minutes", the only delay: the card goes and the reminder waits.
  await takesClicks(card);
  await card.locator("[data-reminder-later]").click();
  await expect.poll(cards, { timeout: 10_000 }).toBe(0);
  const snoozed = (await invoke<{ id: number; snoozed_until: string | null; state: string }[]>(app, "alerts_list")).find((a) => a.id === alert.id)!;
  expect([snoozed.state, !!snoozed.snoozed_until]).toEqual(["pending", true]);

  // Planned again for now: it comes back; done closes it.
  await invoke(app, "alert_update", { id: alert.id, input: { message: "e2e call Sam", fire_at: at(0), recurrence: null, page_id: null } });
  await expect.poll(cards, { timeout: 10_000 }).toBe(1);
  const again = (await shownWindows(app, "#reminder"))[0];
  await takesClicks(again);
  await again.locator("[data-reminder-done]").click();
  await expect.poll(cards, { timeout: 10_000 }).toBe(0);
  // The list in the main window follows without a reload, and "Recent" tells how it went.
  await expect(app.locator("[data-alert-row]", { hasText: "e2e call Sam" })).toHaveCount(0);
  const log = await invoke<{ alert_id: number; action: string }[]>(app, "alerts_recent", { limit: 50 });
  expect(log.filter((e) => e.alert_id === alert.id).map((e) => e.action)).toEqual(["done", "snoozed"]);
});

test("an important reminder takes every screen", async ({ app }) => {
  await invoke(app, "alert_create", { input: { message: "e2e pay the rent", fire_at: at(0), recurrence: null, page_id: null, important: true } });
  await expect.poll(async () => (await shownWindows(app, "#alert")).length, { timeout: 10_000 }).toBeGreaterThan(0);
  const screen = (await shownWindows(app, "#alert"))[0];
  // On screen only once drawn: the text is there already.
  expect(await screen.locator("h1").textContent()).toBe("e2e pay the rent");
  expect(await shownWindows(app, "#reminder")).toHaveLength(0);
  await screen.keyboard.press("Enter");
  await expect.poll(async () => (await shownWindows(app, "#alert")).length, { timeout: 10_000 }).toBe(0);
});

test("a session rings when it starts; started, the bar follows it until done", async ({ app }) => {
  const start = at(0);
  const end = at(30).slice(11);
  // The primary screen's window stays loaded between calls: its chimes add up.
  const chimes = async () => {
    let n = 0;
    for (const w of windows(app, "#alert")) n += await w.evaluate(() => (window as { vityChimes?: number }).vityChimes ?? 0);
    return n;
  };
  const before = await chimes();
  const s = await plan(app, { title: "e2e write the intro", start: start.slice(11), end, alert_start: true });
  await expect.poll(async () => (await shownWindows(app, "#alert")).length, { timeout: 10_000 }).toBeGreaterThan(0);
  const screen = (await shownWindows(app, "#alert"))[0];
  await expect(screen.locator("h1")).toHaveText("e2e write the intro");
  // One chime, from the primary screen only.
  await screen.waitForTimeout(1500);
  expect((await chimes()) - before).toBe(1);
  await screen.locator("[data-call-start]").click();
  await expect.poll(async () => (await shownWindows(app, "#alert")).length, { timeout: 10_000 }).toBe(0);

  // Started: the bar shows it, timer only at rest, the full bar when hovered.
  await expect.poll(() => windows(app, "#bar").length, { timeout: 10_000 }).toBe(1);
  const bar = windows(app, "#bar")[0].locator("[data-bar]");
  await expect(bar).toHaveAttribute("data-state", "running");
  await expect(bar).not.toHaveAttribute("data-open");
  await bar.hover();
  await expect(bar).toHaveAttribute("data-open", "true");
  // Today shows it in large too.
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-nav=today]").click();
  await expect(app.locator(`[data-now="${s.id}"]`)).toHaveAttribute("data-state", "running");
  // A break taken on Today shows on the bar at once.
  await app.locator(`[data-now="${s.id}"] [data-now-pause]`).click();
  await expect(bar).toHaveAttribute("data-state", "paused");
  await bar.locator("[data-bar-pause]").click();
  await expect(app.locator(`[data-now="${s.id}"]`)).toHaveAttribute("data-state", "running");
  // Done from the bar ends it everywhere.
  await bar.locator("[data-bar-done]").click();
  await expect.poll(() => windows(app, "#bar").length, { timeout: 10_000 }).toBe(0);
  await expect(app.locator(`[data-now="${s.id}"]`)).toHaveCount(0);
  expect((await invoke<Session>(app, "session_get", { id: s.id })).state).toBe("done");
});

test("a session ending as the next one starts asks one thing: start it, or more time on this one", async ({ app }) => {
  const input = (title: string, from: number, to: number, alert_start: boolean) => ({
    input: { title, day: day(0), start: at(from).slice(11), end: at(to).slice(11), color: null, page_ids: [], alert_start, alert_end: false },
  });
  // Started while its slot is still ahead, then made to end now: a planned session
  // whose end is already here would be marked missed by the clock before it starts.
  const a = await invoke<Session>(app, "session_create", input("e2e first part", -20, 30, false));
  await invoke(app, "session_start", { id: a.id, until: null });
  await invoke(app, "session_update", { id: a.id, ...input("e2e first part", -20, 0, false) });
  const b = await invoke<Session>(app, "session_create", input("e2e second part", 0, 30, true));
  await expect.poll(async () => (await shownWindows(app, "#alert")).length, { timeout: 10_000 }).toBeGreaterThan(0);
  const screen = (await shownWindows(app, "#alert"))[0];
  await expect(screen.locator(`[data-call="t${a.id}-${b.id}"]`)).toBeVisible();
  // No "in 5 minutes" on the next one: the two calls would drift apart and ring in turn.
  await expect(screen.locator("[data-call-later]")).toHaveCount(0);
  await screen.locator("[data-call-extend]").click();
  await expect.poll(async () => (await shownWindows(app, "#alert")).length, { timeout: 10_000 }).toBe(0);
  const [a2, b2] = await Promise.all([a, b].map((s) => invoke<Session>(app, "session_get", { id: s.id })));
  expect(a2.call_at).toBe(b2.call_at);
  expect(b2.start).toBe(a2.end);
  await invoke(app, "session_finish", { id: a.id, done: true });
});

test("the reminders list loads a page at a time", async ({ app }) => {
  for (let i = 0; i < 21; i++) {
    const time = `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`;
    await invoke(app, "alert_create", {
      input: { message: `e2e page ${i}`, fire_at: `${day(2)}T${time}`, recurrence: null, page_id: null },
    });
  }
  await app.locator("[data-nav=alerts]").click();
  const rows = app.locator("[data-alert-row]", { hasText: "e2e page" });
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeLessThan(21);
  const more = app.locator("[data-alerts-more]");
  while (await more.isVisible()) await more.click();
  await expect(rows).toHaveCount(21);
});

test("an alert being edited opens in its row and is left as it was by clicking elsewhere", async ({ app }) => {
  const alert = await invoke<{ id: number }>(app, "alert_create", {
    input: { message: "e2e edit me", fire_at: `${day(2)}T10:00`, recurrence: null, page_id: null },
  });
  await app.locator("[data-nav=alerts]").click();
  const row = app.locator(`[data-alert-row="${alert.id}"]`);
  const form = row.locator("[data-alert-form=edit]");
  const message = form.locator("[data-alert-message]");
  const time = form.locator("[data-alert-time]");
  await row.locator("button").first().click();
  await expect(message).toHaveValue("e2e edit me");
  await expect(message).toBeFocused();
  // The time is typed the way people write it; the list of quarter hours opens with it.
  await time.fill("9h30");
  await expect(app.locator("[role=listbox] [data-slot='09:30']")).toHaveAttribute("aria-selected", "true");
  // A click elsewhere drops the changes.
  await app.locator("main h1").click();
  await expect(form).toHaveCount(0);
  await expect(row).toContainText("10:00");
  const fireAt = async () => (await invoke<{ id: number; fire_at: string }[]>(app, "alerts_list")).find((a) => a.id === alert.id)?.fire_at;
  expect(await fireAt()).toBe(`${day(2)}T10:00`);
  // Picked from the list and saved, it moves.
  await row.locator("button").first().click();
  await time.click();
  await app.locator("[role=listbox] [data-slot='10:45']").click();
  await expect(time).toHaveValue("10:45");
  await message.press("Enter");
  await expect.poll(fireAt).toBe(`${day(2)}T10:45`);
  await expect(form).toHaveCount(0);
});

test("drag a note from a list onto a space in the sidebar", async ({ app }) => {
  const space = await newSpace(app, "e2e space");
  const page = await newNote(app, "e2e moving note");
  await app.reload();
  await app.locator(`[data-drop-place="inbox"]`).click();
  const row = app.locator(`[data-page-row="${page.id}"]`);
  const target = app.locator(`[data-drop-place="${space.id}"]`);
  const from = (await row.boundingBox())!;
  const to = (await target.boundingBox())!;
  await app.mouse.move(from.x + 60, from.y + from.height / 2);
  await app.mouse.down();
  await app.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
  await expect(target).toHaveClass(/vity-drop-target/);
  await app.mouse.up();
  await expect
    .poll(async () => (await invoke<{ space_id: number | null }>(app, "page_get", { id: page.id })).space_id)
    .toBe(space.id);
  // It left the inbox list.
  await expect(row).toHaveCount(0);
});

test("the sidebar: a line always sets the inbox apart, from the spaces or from the word that there are none", async ({ app }) => {
  const sidebar = app.locator("aside", { has: app.locator("[data-nav=settings]") });
  const inbox = sidebar.locator('[data-drop-place="inbox"]');
  const line = sidebar.locator("[data-spaces-line]");
  /** Top to bottom, each under the one before. */
  const inOrder = async (...items: Locator[]) => {
    const boxes = await Promise.all(items.map(async (l) => (await l.boundingBox())!));
    return boxes.every((b, i) => i === 0 || b.y >= boxes[i - 1].y + boxes[i - 1].height);
  };

  // With spaces: the inbox, the line, the spaces.
  const space = await newSpace(app, "e2e line space");
  await app.reload();
  await expect(sidebar.locator(`[data-drop-place="${space.id}"]`)).toBeVisible();
  const first = sidebar.locator("nav [data-drop-place]").nth(1);
  expect(await inOrder(inbox, line, first)).toBe(true);

  // With none yet: the inbox, the line, the word that there are none.
  await standIn(app, "spaces_list", []);
  await app.reload();
  const none = sidebar.locator("[data-spaces-empty]");
  await expect(none).toHaveText(/^(No spaces yet|Pas encore d'espace)/);
  await expect(line).toBeVisible();
  expect(await inOrder(inbox, line, none)).toBe(true);
});

test("a note pinned from its list shows in the sidebar, opens from there and is unpinned there", async ({ app }) => {
  const page = await newNote(app, "e2e pinned note");
  await app.reload();
  await app.locator(`[data-drop-place="inbox"]`).click();
  const row = app.locator(`[data-page-row="${page.id}"]`);
  await row.hover();
  await row.locator("[data-pin]").click();
  const pinned = app.locator(`[data-pinned="${page.id}"]`);
  await expect(pinned).toBeVisible();
  await expect(row.locator("[data-pin]")).toHaveAttribute("aria-pressed", "true");

  // Opened from the sidebar: its row there is the current one, not the inbox's, and its pin is on.
  await pinned.locator("button").first().click();
  await expect(pinned.locator("button").first()).toHaveAttribute("aria-current", "page");
  await expect(app.locator(`[data-drop-place="inbox"]`)).not.toHaveAttribute("aria-current", "page");
  const pin = app.locator("nav [data-pin]");
  await expect(pin).toHaveAttribute("aria-pressed", "true");

  // Unpinned from the sidebar, the note's own pin follows.
  await pinned.hover();
  await pinned.locator("button").last().click();
  await expect(pinned).toHaveCount(0);
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  await expect(app.locator(`[data-drop-place="inbox"]`)).toHaveAttribute("aria-current", "page");
  // And pinned again from the note.
  await pin.click();
  await expect(pinned).toBeVisible();
});

test("the MCP page: a long day of activity unfolds, then folds again", async ({ app }) => {
  // Seven notes from the assistant today: more than a day shows folded.
  const lines = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "vity e2e" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    ...Array.from({ length: 7 }, (_, i) => ({
      jsonrpc: "2.0",
      id: i + 2,
      method: "tools/call",
      params: { name: "create_note", arguments: { title: `e2e fold ${i + 1}` } },
    })),
  ];
  const ids = mcp(lines)
    .filter((r) => r.id! > 1)
    .map((r) => (JSON.parse(r.result.content[0].text) as { id: number }).id);
  expect(ids).toHaveLength(7);

  await app.locator("[data-nav=mcp]").click();
  const fold = app.locator(`[data-mcp-fold="${day(0)}"]`);
  const shown = async () => {
    let n = 0;
    for (const id of ids) n += await app.locator(`[data-mcp-made="note:${id}"]`).count();
    return n;
  };
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  expect(await shown()).toBeLessThan(7);
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect.poll(shown).toBe(7);
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect.poll(shown).toBeLessThan(7);
});

/** One tool call to the real MCP server, as an AI client makes it. */
function mcpCall(name: string, args: Record<string, unknown>) {
  const lines = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "vity e2e" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } },
  ];
  const reply = mcp(lines).find((r) => r.id === 2)!;
  expect(reply.result.isError, reply.result.content[0].text).toBeFalsy();
}

test("a note open while an assistant adds to it: its line comes in, and what was being typed is kept", async ({ app }) => {
  const page = await newNote(app, "e2e shared list");
  await invoke(app, "page_update", { id: page.id, patch: { content: "- eggs" } });
  await app.locator(`[data-drop-place="inbox"]`).click();
  await app.locator(`[data-page-row="${page.id}"] button`).first().click();
  const body = app.locator(".prose-vity");
  await expect(body).toContainText("eggs");
  // Added while the note sits open: it shows there.
  mcpCall("update_note", { id: page.id, append: "- milk from the assistant" });
  await expect(body).toContainText("milk from the assistant");
  // Added while what was just typed waits to be saved: both stay.
  await body.getByText("milk from the assistant").click();
  await app.keyboard.press("End");
  await app.keyboard.type(" and oat");
  mcpCall("update_note", { id: page.id, append: "- bread from the assistant" });
  await expect(body).toContainText("bread from the assistant");
  await expect(body).toContainText("milk from the assistant and oat");
  await expect
    .poll(async () => (await invoke<{ content: string }>(app, "page_get", { id: page.id })).content)
    .toMatch(/eggs[\s\S]*milk from the assistant and oat[\s\S]*bread from the assistant/);
});

test("an assistant over MCP: what it makes shows at once and on the MCP page; Settings give the way to connect", async ({ app }) => {
  await app.locator(`[data-drop-place="inbox"]`).click();
  // The real server, as an AI client starts it: one request per line on stdin.
  const lines = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "vity e2e" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "create_note", arguments: { title: "e2e from the assistant", status: "idea" } } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "plan_session", arguments: { title: "e2e planned by the assistant", day: day(5) } } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "create_reminder", arguments: { message: "e2e reminded by the assistant", at: `${day(5)}T18:00` } } },
  ];
  const replies = mcp(lines);
  expect(replies.map((r) => r.id)).toEqual([1, 2, 3, 4]);
  const note = JSON.parse(replies[1].result.content[0].text) as { id: number; status: string };
  expect(note.status).toBe("idea");

  // The app was open on the inbox: the note comes in by itself.
  await expect(app.locator(`[data-page-row="${note.id}"]`)).toBeVisible();
  await app.locator("[data-nav=mcp]").click();
  await expect(app.locator("[data-mcp-client]")).toContainText("vity e2e");
  await expect(app.locator("[data-mcp-connect]")).toHaveText(/Connection settings|Paramètres de connexion/);
  // Its activity, by kind: the filter keeps one kind, and the arrows move it.
  const session = JSON.parse(replies[2].result.content[0].text) as { id: number };
  const filter = app.getByRole("radiogroup", { name: /Show|Afficher/ });
  await filter.getByRole("radio", { name: /Sessions/ }).click();
  await expect(app.locator(`[data-mcp-made="session:${session.id}"]`)).toBeVisible();
  await expect(app.locator(`[data-mcp-made="note:${note.id}"]`)).toHaveCount(0);
  await app.keyboard.press("ArrowRight");
  await expect(filter.getByRole("radio", { name: /Reminders|Rappels/ })).toHaveAttribute("aria-checked", "true");
  await expect(app.locator("[data-mcp-made^=reminder]").first()).toBeVisible();
  await filter.getByRole("radio", { name: /All|Tout/ }).click();
  await app.locator(`[data-mcp-made="note:${note.id}"]`).click();
  await expect(app.getByRole("textbox", { name: /title|titre/i })).toHaveValue("e2e from the assistant");

  await app.locator("[data-nav=mcp]").click();
  await app.locator("[data-mcp-connect]").click();
  const command = app.locator("pre").first();
  await expect(command).toContainText("claude mcp add --scope user vity");
  await expect(command).toContainText("vity.exe\" --mcp");
  await ownClipboard(app);
  await command.locator("..").getByRole("button").click();
  await expect(command.locator("..").getByRole("button")).toHaveAttribute("aria-label", /Copied|Copié/);
  expect(await app.evaluate(() => navigator.clipboard.readText())).toContain("claude mcp add --scope user vity");
});

test("the MCP page plays what an assistant can do, one example after another", async ({ app }) => {
  await app.clock.install({ time: now() });
  await app.locator("[data-nav=mcp]").click();
  await expect(app.getByRole("tablist", { name: /Examples|Exemples/ }).getByRole("tab")).toHaveCount(5);
  await expect(app.locator("[data-mcp-use=capture]")).toHaveAttribute("aria-selected", "true");

  // Picked, an example plays in the chat: each tool it calls lights up the card it writes
  // to while it runs, then shows checked; what it made comes under the reply, with its kind.
  await app.locator("[data-mcp-use=plan]").click();
  const chat = app.locator("[data-mcp-transcript=plan]");
  await passTime(app, () => app.locator("[data-mcp-out=sessions][data-lit]").isVisible(), 200);
  const made = chat.locator("[data-mcp-chat-made=session]");
  await passTime(app, async () => /Work on the report|Avancer le rapport/.test((await made.textContent()) ?? ""), 500);
  await expect(made).toContainText("Session");
  await expect(chat.locator("[data-mcp-tool]")).toHaveText(["vity · get_today", "vity · list_sessions", "vity · plan_session"]);
  await passTime(app, async () => (await chat.locator("[data-mcp-tool][data-state=done]").count()) === 3, 500);
  // The cards on the right only light up: they hold nothing, and rest once it is done.
  await expect(app.locator("[data-mcp-out]")).toHaveText(["Notes", /Spaces|Espaces/, "Sessions", /Reminders|Rappels/]);
  await expect(app.locator("[data-mcp-out][data-lit]")).toHaveCount(0);

  // The arrows go from one example to the next; left alone, the next one follows.
  await app.keyboard.press("ArrowRight");
  await expect(app.locator("[data-mcp-use=find]")).toHaveAttribute("aria-selected", "true");
  // Its time on show is a CSS animation, run to its end here.
  await app.locator(".mcp-progress").evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
  await expect(app.locator("[data-mcp-use=remind]")).toHaveAttribute("aria-selected", "true");
});

test("the MCP page with nothing from an assistant yet: one assistant's mark, then the next slides in; with reduced motion, all stays still", async ({ app }) => {
  // The activity is emptied in the page only: the app answers mcp_status without it.
  await app.locator("[data-nav=today]").click();
  await app.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (input, init) => {
      const res = await real(input, init);
      if (!String(input).endsWith("/mcp_status")) return res;
      return new Response(JSON.stringify({ ...(await res.json()), activity: [] }), { headers: res.headers });
    };
  });
  // The mark that sits in the frame ("" while two slide past each other).
  const inFrame = () =>
    app.evaluate(() => {
      const frame = document.querySelector("[data-mcp-reel]")!.getBoundingClientRect();
      const marks = [...document.querySelectorAll<HTMLElement>("[data-mcp-reel] [data-logo]")];
      return marks.find((m) => Math.abs(m.getBoundingClientRect().top - frame.top) < 1)?.dataset.logo ?? "";
    });

  await app.clock.install({ time: now() });
  await app.locator("[data-nav=mcp]").click();
  await expect(app.getByRole("img", { name: "Claude, ChatGPT, Gemini, DeepSeek, Mistral" })).toBeVisible();
  await expect.poll(inFrame).toBe("Claude");
  await passTime(app, async () => (await inFrame()) === "ChatGPT", 500);

  // With less motion asked for, the first one stays.
  await app.emulateMedia({ reducedMotion: "reduce" });
  try {
    await app.locator("[data-nav=today]").click();
    await app.locator("[data-nav=mcp]").click();
    await expect.poll(inFrame).toBe("Claude");
    await app.clock.runFor(4_500);
    expect(await inFrame()).toBe("Claude");
    // And an example shows played already: played, it takes over six seconds.
    await app.locator("[data-mcp-use=remind]").click();
    const chat = app.locator("[data-mcp-transcript=remind]");
    await expect(chat.locator("[data-mcp-chat-made][data-state=done]")).toHaveCount(2, { timeout: 2_000 });
    await expect(chat.locator("[data-mcp-tool][data-state=done]")).toHaveCount(3, { timeout: 2_000 });
    await expect(chat).toContainText(/Two reminders created|Deux rappels créés/, { timeout: 2_000 });
    await expect(app.locator("[data-mcp-out][data-lit]")).toHaveCount(0);
  } finally {
    await app.emulateMedia({ reducedMotion: null });
  }
});

/** Opens a note from the inbox's list. */
async function openNote(app: Page, id: number) {
  await app.locator(`[data-drop-place="inbox"]`).click();
  await app.locator(`[data-page-row="${id}"] button`).first().click();
  return app.locator(".prose-vity");
}

const saved = (app: Page, id: number) => async () => (await invoke<{ content: string }>(app, "page_get", { id })).content;

/** Pastes into the note text copied from elsewhere, with HTML beside it or not. */
async function pasteText(app: Page, text: string, html = "") {
  await app.evaluate(
    ([text, html]) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      if (html) data.setData("text/html", html);
      document.querySelector(".prose-vity")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    },
    [text, html] as const,
  );
}

test("a Markdown table pasted as text comes in as a table, aligned as written; other text comes in as lines", async ({ app }) => {
  const page = await newNote(app, "e2e pasted table");
  await invoke(app, "page_update", { id: page.id, patch: { content: "Stock" } });
  const body = await openNote(app, page.id);
  await body.getByText("Stock").click();
  await app.keyboard.press("End");
  await pasteText(app, "| Produit | En stock | Prix |\n| :------ | :------: | ---: |\n| Livre | Oui | 19.99€ |");
  const rows = body.locator("table tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.first().locator("th")).toHaveText(["Produit", "En stock", "Prix"]);
  await expect(rows.nth(1).locator("td")).toHaveText(["Livre", "Oui", "19.99€"]);
  await expect.poll(saved(app, page.id)).toMatch(/^Stock\n\n\| Produit +\| En stock +\| Prix +\|\n\| :-+ \| :-+: \| -+: \|\n\| Livre +\| Oui +\| 19\.99€ +\|\n/);

  // Text with no table (no line of dashes under its first row) goes in line by line, as before.
  await body.locator("p").last().click();
  await pasteText(app, "- one\n| a | b |");
  await expect(body.locator("p").nth(-2)).toHaveText("- one");
  await expect(body.locator("p").last()).toHaveText("| a | b |");
  await expect(body.locator("ul")).toHaveCount(0);
  await expect(body.locator("table")).toHaveCount(1);
  // Copied from a page (HTML beside the text), the HTML goes in, as before.
  await pasteText(app, "| a | b |\n| - | - |\n| 1 | 2 |", "<p>from a page</p>");
  await expect(body.getByText("from a page")).toBeVisible();
  await expect(body.locator("table")).toHaveCount(1);
  // In a cell, the text goes in the cell: a table holds no table.
  await body.getByText("Oui").click();
  await pasteText(app, "| a | b |\n| - | - |\n| 1 | 2 |");
  await expect(body.locator("table")).toHaveCount(1);
});

/** Right-clicks at the end of a line of the note, as a person opening its menu there; gives the point. */
async function rightClickAfter(line: Locator) {
  const box = (await line.boundingBox())!;
  const at = { x: Math.round(box.x + box.width - 2), y: Math.round(box.y + box.height / 2) };
  await line.page().mouse.click(at.x, at.y, { button: "right" });
  return at;
}

/** Where a few letters of a line of the note are on screen: the middle of their box. */
async function lettersAt(app: Page, line: string, from: number, to: number) {
  return app.evaluate(
    ([line, from, to]) => {
      const p = [...document.querySelectorAll(".prose-vity p")].find((el) => el.textContent === line)!;
      const range = document.createRange();
      range.setStart(p.firstChild!, from);
      range.setEnd(p.firstChild!, to);
      const r = range.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },
    [line, from, to] as const,
  );
}

test("a right click in a note opens its menu there: cut, copy, paste, and a table or an image to put in", async ({ app }) => {
  const page = await newNote(app, "e2e right click");
  await invoke(app, "page_update", { id: page.id, patch: { content: "Alpha beta\n\nGamma" } });
  const body = await openNote(app, page.id);
  await ownClipboard(app);
  const menu = app.getByRole("menu");
  const items = menu.getByRole("menuitem");
  const item = (name: RegExp) => menu.getByRole("menuitem", { name });

  // The note's own menu keeps to the note.
  await app.getByRole("button", { name: /^(More actions|Plus d'actions)$/ }).click();
  await expect(items).toHaveText([/^(Move to trash|Mettre à la corbeille)$/]);
  await app.keyboard.press("Escape");

  // Nothing selected: paste, and what goes in, by the pointer, where the click was.
  const g = await lettersAt(app, "Gamma", 0, 1);
  await app.mouse.click(g.x, g.y, { button: "right" });
  await expect(items).toHaveText([/^(Paste|Coller)/, /^(Insert a table|Insérer un tableau)$/, /^(Insert an image|Insérer une image)$/]);
  await expect
    .poll(async () => {
      const box = (await menu.boundingBox())!;
      return Math.abs(box.x - g.x) <= 1 && Math.abs(box.y - g.y) <= 1;
    })
    .toBe(true);
  await app.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await rightClickAfter(body.getByText("Gamma"));
  await item(/^(Insert a table|Insérer un tableau)$/).click();
  await expect(body.locator("table tr")).toHaveCount(3);
  await expect.poll(saved(app, page.id)).toMatch(/^Alpha beta\n\nGamma\n\n\| +\| +\| +\|\n/);

  // In a table, the table can go; no table goes in a table.
  await body.locator("table td").first().click({ button: "right" });
  await expect(items).toHaveText([/^(Paste|Coller)/, /^(Insert an image|Insérer une image)$/, /^(Delete the table|Supprimer le tableau)$/]);
  await item(/^(Delete the table|Supprimer le tableau)$/).click();
  await expect(body.locator("table")).toHaveCount(0);

  // A word selected: cut and copy too. Copied, it pastes where the next right click is.
  const beta = await lettersAt(app, "Alpha beta", 6, 10);
  await app.mouse.dblclick(beta.x, beta.y);
  await app.mouse.click(beta.x, beta.y, { button: "right" });
  await expect(items).toHaveText([
    /^(Cut|Couper)/,
    /^(Copy|Copier)/,
    /^(Paste|Coller)/,
    /^(Insert a table|Insérer un tableau)$/,
    /^(Insert an image|Insérer une image)$/,
  ]);
  await item(/^(Copy|Copier)/).click();
  await rightClickAfter(body.getByText("Gamma"));
  await item(/^(Paste|Coller)/).click();
  await expect(body.getByText(/^Gamma/)).toHaveText("Gammabeta");
  const alpha = await lettersAt(app, "Alpha beta", 0, 5);
  await app.mouse.dblclick(alpha.x, alpha.y);
  await app.mouse.click(alpha.x, alpha.y, { button: "right" });
  await item(/^(Cut|Couper)/).click();
  await expect(body.locator("p").first()).toHaveText(/^\s?beta$/);
});

test("a table grows from the bars along its edges; a row or a column changes from its grip", async ({ app }) => {
  const page = await newNote(app, "e2e table");
  await invoke(app, "page_update", { id: page.id, patch: { content: "Groceries" } });
  const body = await openNote(app, page.id);
  await rightClickAfter(body.getByText("Groceries"));
  await app.getByRole("menuitem", { name: /^(Insert a table|Insérer un tableau)$/ }).click();
  const rows = body.locator("table tr");
  const head = rows.first().locator("th");
  const firstCells = body.locator("table tr > :first-child");
  await expect(rows).toHaveCount(3);
  await expect(head).toHaveCount(3);
  // The caret waits in the first cell.
  await app.keyboard.type("Fruit");
  await app.keyboard.press("Tab");
  await app.keyboard.type("Qty");
  await app.keyboard.press("Tab");
  await app.keyboard.press("Tab");
  await app.keyboard.type("Pears");

  // Nothing shows over the table until the pointer is on it.
  const handles = app.locator("[data-table-handles]");
  await app.locator("[data-page-title]").hover();
  await expect(handles).toHaveCount(0);
  // A bar along its bottom adds a row, one along its right side a column; the caret goes in.
  await body.getByText("Pears").hover();
  await app.getByRole("button", { name: /^(Add a row|Ajouter une ligne)$/ }).click();
  await expect(rows).toHaveCount(4);
  await app.keyboard.type("Plums");
  await app.getByRole("button", { name: /^(Add a column|Ajouter une colonne)$/ }).click();
  await expect(head).toHaveCount(4);
  await app.keyboard.type("Note");
  await expect(head).toHaveText(["Fruit", "Qty", "", "Note"]);
  await expect(firstCells).toHaveText(["Fruit", "Pears", "", "Plums"]);

  // A cell's grips sit on its column's top edge and its row's left edge, clear of the line above.
  await head.nth(1).hover();
  const grip = (await app.locator("[data-table-grip=col]").boundingBox())!;
  const cell = (await head.nth(1).boundingBox())!;
  const above = await app.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents([...document.querySelectorAll(".prose-vity p")].find((p) => p.textContent === "Groceries")!);
    return range.getBoundingClientRect().bottom;
  });
  expect(grip.y).toBeGreaterThanOrEqual(above);
  expect(Math.abs(grip.x + grip.width / 2 - (cell.x + cell.width / 2))).toBeLessThanOrEqual(1);
  await expect(app.locator("[data-table-grip=row]")).toBeVisible();

  /** Opens, from its grip, the menu of the row or the column of a cell; it is outlined meanwhile. */
  const lineMenu = async (axis: "row" | "col", of: Locator) => {
    await app.locator("[data-page-title]").hover();
    await of.hover();
    await app.locator(`[data-table-grip=${axis}]`).click();
    await expect(app.locator(`[data-table-line=${axis}]`)).toBeVisible();
    return app.getByRole("menu");
  };
  const pick = async (menu: Locator, name: RegExp) => menu.getByRole("menuitem", { name }).click();

  let menu = await lineMenu("col", head.nth(1));
  await expect(menu.getByRole("menuitem")).toHaveText([
    /^(Insert left|Insérer à gauche)$/,
    /^(Insert right|Insérer à droite)$/,
    /^(Duplicate|Dupliquer)$/,
    /^(Clear contents|Effacer le contenu)$/,
    /^(Delete|Supprimer)$/,
  ]);
  await pick(menu, /^(Duplicate|Dupliquer)$/);
  await expect(head).toHaveText(["Fruit", "Qty", "Qty", "", "Note"]);
  await pick(await lineMenu("col", head.nth(3)), /^(Delete|Supprimer)$/);
  await expect(head).toHaveText(["Fruit", "Qty", "Qty", "Note"]);
  await pick(await lineMenu("col", head.nth(2)), /^(Insert right|Insérer à droite)$/);
  await app.keyboard.type("Size");
  await pick(await lineMenu("col", head.nth(2)), /^(Insert left|Insérer à gauche)$/);
  await app.keyboard.type("Kind");
  await expect(head).toHaveText(["Fruit", "Qty", "Kind", "Qty", "Size", "Note"]);
  await pick(await lineMenu("col", head.nth(3)), /^(Clear contents|Effacer le contenu)$/);
  await expect(head).toHaveText(["Fruit", "Qty", "Kind", "", "Size", "Note"]);

  menu = await lineMenu("row", firstCells.nth(1));
  await expect(menu.getByRole("menuitem")).toHaveText([
    /^(Insert above|Insérer au-dessus)$/,
    /^(Insert below|Insérer en dessous)$/,
    /^(Duplicate|Dupliquer)$/,
    /^(Clear contents|Effacer le contenu)$/,
    /^(Delete|Supprimer)$/,
  ]);
  await pick(menu, /^(Duplicate|Dupliquer)$/);
  await expect(firstCells).toHaveText(["Fruit", "Pears", "Pears", "", "Plums"]);
  await pick(await lineMenu("row", firstCells.nth(3)), /^(Delete|Supprimer)$/);
  await pick(await lineMenu("row", firstCells.nth(2)), /^(Clear contents|Effacer le contenu)$/);
  await expect(firstCells).toHaveText(["Fruit", "Pears", "", "Plums"]);
  await pick(await lineMenu("row", firstCells.nth(2)), /^(Insert above|Insérer au-dessus)$/);
  await app.keyboard.type("Figs");
  await pick(await lineMenu("row", firstCells.nth(1)), /^(Insert below|Insérer en dessous)$/);
  await app.keyboard.type("Kiwis");
  await expect(firstCells).toHaveText(["Fruit", "Pears", "Kiwis", "Figs", "", "Plums"]);
  // With the empty line after it, to write on below.
  await expect.poll(saved(app, page.id)).toBe(
    [
      "Groceries",
      "",
      "| Fruit | Qty | Kind |     | Size | Note |",
      "| ----- | --- | ---- | --- | ---- | ---- |",
      "| Pears |     |      |     |      |      |",
      "| Kiwis |     |      |     |      |      |",
      "| Figs  |     |      |     |      |      |",
      "|       |     |      |     |      |      |",
      "| Plums |     |      |     |      |      |",
      "",
      "",
    ].join("\n"),
  );

  // The last column of a table takes the table with it.
  const single = await newNote(app, "e2e table single");
  await invoke(app, "page_update", { id: single.id, patch: { content: "| One |\n| --- |\n| 1   |\n\nAfter" } });
  const other = await openNote(app, single.id);
  await pick(await lineMenu("col", other.locator("th")), /^(Delete|Supprimer)$/);
  await expect(other.locator("table")).toHaveCount(0);
  await expect.poll(saved(app, single.id)).toBe("After");
});

/** Pastes into the note an image drawn in the page: a flat one, or noise (heavy as a photo). */
async function pasteImage(app: Page, name: string, width: number, height: number, noise = false) {
  await app.evaluate(
    async ([name, width, height, noise]) => {
      const canvas = new OffscreenCanvas(width, height);
      const g = canvas.getContext("2d")!;
      if (noise) {
        // Seeded: the same picture, so the same file in vity's folder, at each run.
        let seed = 1;
        const px = g.createImageData(width, height);
        for (let i = 0; i < px.data.length; i++) px.data[i] = i % 4 === 3 ? 255 : (seed = (seed * 1664525 + 1013904223) >>> 0) >>> 24;
        g.putImageData(px, 0, 0);
      } else {
        g.fillStyle = "#c2410c";
        g.fillRect(0, 0, width, height);
      }
      const file = new File([await canvas.convertToBlob({ type: "image/png" })], name, { type: "image/png" });
      const data = new DataTransfer();
      data.items.add(file);
      document.querySelector(".prose-vity")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    },
    [name, width, height, noise] as const,
  );
}

/** The width an image of the note shows at, once loaded (0 while it is not). */
const loadedWidth = (img: ReturnType<Page["locator"]>) => img.evaluate((el: HTMLImageElement) => (el.complete ? el.naturalWidth : 0));

test("an image pasted in a note shows, is kept in vity's folder, and is there again when the note opens", async ({ app }) => {
  const page = await newNote(app, "e2e image");
  await invoke(app, "page_update", { id: page.id, patch: { content: "Photo below" } });
  let body = await openNote(app, page.id);
  await body.getByText("Photo below").click();
  await app.keyboard.press("End");
  await pasteImage(app, "e2e-tile.png", 120, 80);
  // ProseMirror puts img elements of its own after an image ending a line.
  const img = body.locator(".note-image img");
  await expect(img).toHaveAttribute("src", /^http:\/\/vity-image\.localhost\/[0-9a-f]{64}\.png$/);
  await expect.poll(() => loadedWidth(img)).toBe(120);
  await expect.poll(saved(app, page.id)).toMatch(/^Photo below\n\n!\[e2e-tile\]\(images\/[0-9a-f]{64}\.png\)/);

  // A big, heavy one goes in as WebP, 2000 px wide, after the first.
  await pasteImage(app, "e2e-photo.png", 3000, 1200, true);
  await expect(img).toHaveCount(2);
  await expect(img.nth(1)).toHaveAttribute("src", /\.webp$/);
  await expect.poll(() => loadedWidth(img.nth(1))).toBe(2000);
  await expect.poll(saved(app, page.id)).toMatch(/\.png\)\n\n!\[e2e-photo\]\(images\/[0-9a-f]{64}\.webp\)/);

  // From the right click menu, a file picked, put in where the click was.
  await app.keyboard.press("Enter");
  await app.keyboard.type("end");
  const picking = app.waitForEvent("filechooser");
  await rightClickAfter(body.getByText("end", { exact: true }));
  await app.getByRole("menuitem", { name: /^(Insert an image|Insérer une image)$/ }).click();
  const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
  await (await picking).setFiles({ name: "e2e-dot.gif", mimeType: "image/gif", buffer: gif });
  await expect(img).toHaveCount(3);
  await expect.poll(saved(app, page.id)).toMatch(/!\[e2e-dot\]\(images\/[0-9a-f]{64}\.gif\)/);

  // Away and back: read from the folder again.
  await app.locator("[data-nav=today]").click();
  body = await openNote(app, page.id);
  await expect.poll(() => loadedWidth(body.locator(".note-image img").first())).toBe(120);
  await expect.poll(() => loadedWidth(body.locator(".note-image img").nth(1))).toBe(2000);
  await expect.poll(() => loadedWidth(body.locator(".note-image img").nth(2))).toBe(1);
});

test("an image dropped in a note goes where it is dropped, and the caret stays where it was", async ({ app }) => {
  const page = await newNote(app, "e2e drop");
  await invoke(app, "page_update", { id: page.id, patch: { content: "First line\n\nSecond line" } });
  const body = await openNote(app, page.id);
  await body.getByText("First line").click();
  await app.keyboard.press("End");
  const second = (await body.getByText("Second line").boundingBox())!;
  await app.evaluate(
    async ([x, y]) => {
      const canvas = new OffscreenCanvas(50, 40);
      canvas.getContext("2d")!.fillRect(0, 0, 50, 40);
      const data = new DataTransfer();
      data.items.add(new File([await canvas.convertToBlob({ type: "image/png" })], "e2e-drop.png", { type: "image/png" }));
      document.querySelector(".prose-vity")!.dispatchEvent(new DragEvent("drop", { dataTransfer: data, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    },
    [second.x + 1, second.y + second.height / 2] as const,
  );
  await expect(body.locator(".note-image img")).toHaveCount(1);
  await app.keyboard.type("!");
  await expect.poll(saved(app, page.id)).toMatch(/^First line!\n\n!\[e2e-drop\]\(images\/[0-9a-f]{64}\.png\)\n\nSecond line$/);
});

test("a file dropped where a note does not take it stays out of the window", async ({ app }) => {
  const page = await newNote(app, "e2e drop away");
  await invoke(app, "page_update", { id: page.id, patch: { content: "Text" } });
  await openNote(app, page.id);
  // Left to the page, a file dropped opens in the window in place of vity.
  const kept = await app.evaluate(() => {
    const send = (type: string, on: Element) => {
      const data = new DataTransfer();
      data.items.add(new File(["%PDF-1.7"], "e2e.pdf", { type: "application/pdf" }));
      const taken = !on.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
      return `${type} ${taken ? "taken" : "left"} ${data.dropEffect}`;
    };
    const nav = document.querySelector("nav")!;
    return [send("dragover", nav), send("drop", nav), send("drop", document.querySelector(".prose-vity")!)];
  });
  expect(kept).toEqual(["dragover taken none", "drop taken none", "drop taken none"]);
});

test("an image whose file is gone shows as a box naming it, and stays in the note's text", async ({ app }) => {
  const gone = `images/${"0".repeat(64)}.png`;
  const page = await newNote(app, "e2e missing image");
  await invoke(app, "page_update", { id: page.id, patch: { content: `Before\n\n![lost](${gone})\n\nAfter` } });
  const body = await openNote(app, page.id);
  const box = body.locator("[data-image-missing]");
  await expect(box).toHaveText(new RegExp(`^(Image not found: |Image introuvable : )${gone}$`));
  await expect(body.locator(".note-image img")).toHaveCount(0);
  await body.getByText("After").click();
  await app.keyboard.press("End");
  await app.keyboard.type(" all");
  await expect.poll(saved(app, page.id)).toBe(`Before\n\n![lost](${gone})\n\nAfter all`);
});

/** Stores a small image in vity's folder, as a paste does; returns its link and its file. */
async function storeImage(app: Page, width = 33, height = 21) {
  const link = await app.evaluate(
    async ([width, height]) => {
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext("2d")!.fillRect(0, 0, width, height);
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
      return (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<string> } }).__TAURI_INTERNALS__.invoke("image_save", bytes);
    },
    [width, height] as const,
  );
  const { db_path } = await invoke<{ db_path: string }>(app, "get_app_status");
  return { link, file: join(dirname(db_path), "images-dev", link.slice("images/".length)) };
}

test("an image is resized from the handles on its sides: its width goes in the note's Markdown, its height follows", async ({ app }) => {
  const { link } = await storeImage(app, 600, 300);
  const page = await newNote(app, "e2e resize");
  await invoke(app, "page_update", { id: page.id, patch: { content: `Before\n\n![plan](${link})\n\nAfter` } });
  let body = await openNote(app, page.id);
  const img = body.locator(".note-image img").first();
  await expect.poll(() => loadedWidth(img)).toBe(600);
  const size = async () => {
    const box = (await img.boundingBox())!;
    return [Math.round(box.width), Math.round(box.height)];
  };
  expect(await size()).toEqual([600, 300]);

  // Its handles show while the pointer is on it.
  const right = body.locator("[data-image-handle=right]");
  const left = body.locator("[data-image-handle=left]");
  await body.getByText("Before").hover();
  await expect(right).toHaveCSS("opacity", "0");
  await img.hover();
  await expect(right).toHaveCSS("opacity", "1");
  await expect(left).toHaveCSS("opacity", "1");

  /** Drags a handle sideways by `dx` px, in steps, as a hand does. */
  const drag = async (handle: Locator, dx: number) => {
    await img.hover();
    const box = (await handle.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await app.mouse.move(x, y);
    await app.mouse.down();
    await app.mouse.move(x + dx, y, { steps: 8 });
    await app.mouse.up();
  };
  await drag(right, -100);
  expect(await size()).toEqual([500, 250]);
  await expect.poll(saved(app, page.id)).toBe(`Before\n\n![plan|500](${link})\n\nAfter`);
  // The left one mirrors it: dragged outwards, the image grows.
  await drag(left, -40);
  expect(await size()).toEqual([540, 270]);
  // Never under 80 px, nor wider than the note.
  await drag(right, -1000);
  expect(await size()).toEqual([80, 40]);
  const column = await body.evaluate((el) => el.clientWidth);
  await drag(right, column - 80 + 20);
  expect(await size()).toEqual([column, column / 2]);
  await expect.poll(saved(app, page.id)).toBe(`Before\n\n![plan|${column}](${link})\n\nAfter`);

  // Opened again, it shows at its width; one written wider than the note fits in it.
  await invoke(app, "page_update", { id: page.id, patch: { content: `Before\n\n![plan|320](${link})\n\n![wide|3000](${link})` } });
  await app.locator("[data-nav=today]").click();
  body = await openNote(app, page.id);
  await expect.poll(size).toEqual([320, 160]);
  await expect.poll(async () => Math.round((await body.locator(".note-image img").nth(1).boundingBox())!.width)).toBe(column);
});

test("an image no note links to goes when its note is deleted for good", async ({ app }) => {
  const { link, file } = await storeImage(app);
  expect(existsSync(file)).toBe(true);
  const page = await newNote(app, "e2e image to purge");
  await invoke(app, "page_update", { id: page.id, patch: { content: `![](${link})` } });
  await invoke(app, "page_trash", { id: page.id });
  // Saved more than an hour ago: a younger file may belong to a note not saved yet.
  const before = new Date(Date.now() - 2 * 3600_000);
  utimesSync(file, before, before);
  await invoke(app, "trash_purge", { id: page.id });
  expect(existsSync(file)).toBe(false);
});

test("a space takes an icon and a colour from its page; its notes show their next session", async ({ app }) => {
  const space = await newSpace(app, "e2e space look");
  const page = await newNote(app, "e2e planned later", space.id);
  await plan(app, { title: "", day: day(3), page_ids: [page.id] });
  await app.reload();
  await app.locator(`[data-drop-place="${space.id}"]`).click();
  await expect(app.locator(`[data-page-row="${page.id}"] [data-next-session="${day(3)}"]`)).toBeVisible();

  await app.locator("[data-space-look-open]").click();
  await app.locator(`[data-space-look="${space.id}"] [data-space-icon="rocket"]`).click();
  await app.locator(`[data-space-look="${space.id}"] [data-space-color="rose"]`).click();
  await expect
    .poll(async () => (await invoke<{ id: number; icon: string | null; color: string }[]>(app, "spaces_list")).find((s) => s.id === space.id))
    .toMatchObject({ icon: "rocket", color: "rose" });
  // Its colour marks it: its row in the sidebar while open, the icons of its notes, the line by their count.
  await expect(app.locator(`[data-drop-place="${space.id}"]`)).toHaveCSS("background-color", rgb(TINT.rose.bg));
  await expect(app.locator(`[data-page-row="${page.id}"] svg`).first()).toHaveCSS("color", rgb(TINT.rose.ink));
  await expect(app.locator("[data-place-line]")).toHaveCSS("background-color", rgb(TINT.rose.ink));
});

test("the keyboard goes everywhere: pages, the shortcuts help, the calendar, a new session or reminder", async ({ app }) => {
  const current = app.locator("aside [aria-current=page]");
  await app.locator("[data-nav=today]").click();
  await app.keyboard.press("Control+2");
  await expect(current).toHaveAttribute("data-nav", "calendar");
  // "?" lists every shortcut; Escape closes it.
  await app.keyboard.press("?");
  await expect(app.locator("[data-shortcuts]")).toBeVisible();
  await app.keyboard.press("Escape");
  await expect(app.locator("[data-shortcuts]")).toHaveCount(0);
  // The calendar's views by their letter.
  const view = app.locator("[data-view][aria-checked=true]");
  await app.keyboard.press("w");
  await expect(view).toHaveAttribute("data-view", "week");
  await app.keyboard.press("m");
  await expect(view).toHaveAttribute("data-view", "dayGridMonth");
  // N plans a session on the day picked.
  await app.keyboard.press("n");
  await expect(app.locator("[data-session-card=new]")).toBeVisible();
  await app.keyboard.press("Escape");
  // On the reminders, N goes to writing one; there, letters are typed, not shortcuts.
  await app.keyboard.press("Control+3");
  await app.keyboard.press("n");
  const message = app.locator("[data-alert-form=new] [data-alert-message]");
  await expect(message).toBeFocused();
  await app.keyboard.type("nm");
  await expect(message).toHaveValue("nm");
  await message.fill("");
  await expect(current).toHaveAttribute("data-nav", "alerts");
  // Alt + ← goes back.
  await app.keyboard.press("Alt+ArrowLeft");
  await expect(current).toHaveAttribute("data-nav", "calendar");
  // The review goes back a period with ←, and to this one with T.
  await app.keyboard.press("Control+4");
  const range = app.locator("[data-review-range]");
  const now = await range.textContent();
  await app.keyboard.press("ArrowLeft");
  await expect(range).not.toHaveText(now!);
  await app.keyboard.press("t");
  await expect(range).toHaveText(now!);
});

test("the show / hide shortcut is changed by pressing the new keys", async ({ app }) => {
  await app.locator("[data-nav=settings]").click();
  const field = app.locator("[data-shortcut-field]");
  await app.locator("[data-shortcut-change]").click();
  await expect(field).toHaveAttribute("data-shortcut-field", "recording");
  // Without a modifier it waits for one.
  await app.keyboard.press("F9");
  await expect(field).toHaveAttribute("data-shortcut-field", "recording");
  await app.keyboard.press("Control+Alt+Shift+F9");
  await expect(field).toHaveAttribute("data-shortcut-field", "idle");
  await expect(field.locator("kbd")).toHaveText(["Ctrl", "Alt", /Shift|Maj/, "F9"]);
  const now = (await invoke<{ hotkey: { shortcut: string; registered: boolean } }>(app, "get_app_status")).hotkey;
  expect(now).toMatchObject({ shortcut: "Ctrl+Alt+Shift+F9", label: "Ctrl+Alt+Shift+F9", registered: true, error: null });
});

test("Settings save all the data and its images in a zip, and take one back only once asked", async ({ app }) => {
  const { link, file } = await storeImage(app);
  const gone = `images/${"0".repeat(64)}.png`;
  const page = await newNote(app, "e2e backup note");
  await invoke(app, "page_update", { id: page.id, patch: { content: `![](${link}) ![](${gone})` } });
  const path = await invoke<string>(app, "data_export", { reveal: false });
  try {
    expect(path).toMatch(/\.zip$/);
    // Windows' own tar reads zips.
    const tar = (...args: string[]) => spawnSync("C:\\Windows\\System32\\tar.exe", args, { maxBuffer: 1 << 30 }).stdout;
    const listed = tar("-tf", path).toString().split(/\r?\n/);
    expect(listed).toContain("vity.json");
    expect(listed).toContain(link);
    expect(tar("-xOf", path, link).equals(readFileSync(file))).toBe(true);
    const json = tar("-xOf", path, "vity.json").toString();
    const backup = JSON.parse(json) as { format: string; tables: Record<string, { title?: string }[]> };
    expect(backup.format).toBe("vity-backup");
    expect(backup.tables.pages.some((p) => p.title === "e2e backup note")).toBe(true);

    // Picking a backup asks first; left alone, nothing changes.
    await app.locator("[data-nav=settings]").click();
    await app.locator("[data-backup-file]").setInputFiles(path);
    const ask = app.getByRole("alertdialog");
    await expect(ask).toContainText(basename(path));
    await ask.getByRole("button", { name: /^(Cancel|Annuler)$/ }).click();
    await expect(ask).toHaveCount(0);

    // A .json alone, as vity wrote before, an image of it not there: asked the same.
    await app.locator("[data-backup-file]").setInputFiles({ name: "e2e-backup.json", mimeType: "application/json", buffer: Buffer.from(json) });
    await expect(ask).toContainText("e2e-backup.json");
    await ask.getByRole("button", { name: /^(Cancel|Annuler)$/ }).click();
    await expect(ask).toHaveCount(0);

    // A file that is not a backup is refused, with a word why, and nothing is replaced.
    await app.locator("[data-backup-file]").setInputFiles({ name: "e2e-not-a-backup.json", mimeType: "application/json", buffer: Buffer.from("{}") });
    await app.getByRole("alertdialog").getByRole("button", { name: /^(Replace|Remplacer)$/ }).click();
    await expect(app.locator("[data-backup-note]")).toContainText(/isn't a vity backup|pas une sauvegarde vity/);
    const pages = await invoke<{ title: string }[]>(app, "pages_list", { scope: "all" });
    expect(pages.some((p) => p.title === "e2e backup note")).toBe(true);
    expect(existsSync(file)).toBe(true);
  } finally {
    rmSync(path, { force: true });
  }
});

test("the days a note stays in the trash are set in Settings and told in the trash", async ({ app }) => {
  await app.locator("[data-nav=settings]").click();
  await app.locator("[data-trash-days]").click();
  // Longer than the default: what the sweep may take is never more than usual.
  await app.getByRole("menuitemradio", { name: /^(90 days|90 jours)$/ }).click();
  await expect(app.locator("[data-trash-days]")).toContainText("90");
  expect(await invoke<number>(app, "trash_days_get")).toBe(90);
  await app.getByRole("button", { name: /^(Corbeille|Trash)$/ }).click();
  await expect(app.locator("main header, main").first()).toContainText(/90 (days|jours)/);
});

/**
 * Stands in for a command of the app (a Rust one, or a plugin's) where the page
 * calls it, until the test ends: it answers `body`, or fails with it.
 */
async function standIn(app: Page, cmd: string, body: unknown, ok = true) {
  restore.push(() => app.unroute(`http://ipc.localhost/${encodeURIComponent(cmd)}`));
  await app.route(`http://ipc.localhost/${encodeURIComponent(cmd)}`, (route) =>
    route.fulfill({
      headers: {
        "Content-Type": "application/json",
        "Tauri-Response": ok ? "ok" : "error",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Expose-Headers": "Tauri-Response",
      },
      body: JSON.stringify(body),
    }),
  );
}

/** Looks for a new version now, as the installed build does at launch (src/lib/updates.ts). */
async function checkNow(app: Page) {
  await app.evaluate(() => void (window as { vityCheckNow?: () => Promise<void> }).vityCheckNow!());
}

test("Settings › Updates: the version running, up to date until a newer one is found, a check left to the installed build, looking by itself turned off and kept off", async ({ app }) => {
  await app.clock.install({ time: now() });
  const status = await invoke<{ version: string; dev: boolean }>(app, "get_app_status");
  await invoke(app, "updates_check_set", { enabled: true });

  await app.locator("[data-nav=settings]").click();
  const section = app.locator("section").filter({ has: app.getByRole("heading", { name: /^(Updates|Mises à jour)$/ }) });
  await expect(section).toContainText(`Version ${status.version}`);
  // Up to date before vity ever looked.
  const said = section.locator("[data-update-said]");
  const check = section.locator("[data-update-check]");
  await expect(said).toHaveText(/^(Up to date|À jour)$/);
  // A dev build never looks for a new version: its button waits for the installed one.
  expect(status.dev).toBe(true);
  await expect(check).toBeDisabled();
  await expect(section).toContainText(/installed version|version installée/);
  // Nothing newer: no button in the title bar.
  await expect(app.locator("header [data-update-button]")).toHaveCount(0);

  // A look that gets no answer (a dev build has no release server, like a computer
  // offline) tries again, then gives up without a word: still up to date.
  // Its arrows turn like a loader while it looks, and stop once it is over.
  const turning = () => check.locator("svg").evaluate((el) => el.getAnimations().some((a) => a.playState === "running"));
  await checkNow(app);
  await expect(check).toHaveAttribute("aria-busy", "true");
  await expect.poll(turning).toBe(true);
  await expect(said).toHaveText(/^(Up to date|À jour)$/);
  await passTime(app, async () => (await check.getAttribute("aria-busy")) === "false");
  await expect.poll(turning).toBe(false);
  await expect(said).toHaveText(/^(Up to date|À jour)$/);
  await expect(section).not.toContainText(/Did not work|Ça n'a pas marché|error/i);
  // With less motion asked for, they stay still.
  restore.push(() => app.emulateMedia({ reducedMotion: null }));
  await app.emulateMedia({ reducedMotion: "reduce" });
  await checkNow(app);
  await expect(check).toHaveAttribute("aria-busy", "true");
  expect(await turning()).toBe(false);
  await passTime(app, async () => (await check.getAttribute("aria-busy")) === "false");
  await app.emulateMedia({ reducedMotion: null });

  const look = section.getByRole("switch", { name: /^(Check for updates automatically|Rechercher des mises à jour automatiquement)$/ });
  await expect(look).toHaveAttribute("aria-checked", "true");
  await look.click();
  await expect(look).toHaveAttribute("aria-checked", "false");
  await app.reload();
  await app.locator("[data-nav=settings]").click();
  await expect(look).toHaveAttribute("aria-checked", "false");
  expect(await invoke<boolean>(app, "updates_check_get")).toBe(false);
});

test("a newer version shows as a button at the right of the title bar: it opens its dialog, an install that fails says so, Later hides it", async ({ app }) => {
  // The release server, stood in for where the page calls the updater: it offers
  // vity 9.9.9, whose download fails. Installing marks the next start, and unmarks
  // it on failure.
  await standIn(app, "plugin:updater|check", { rid: -1, currentVersion: "0.0.0", version: "9.9.9", body: "e2e what is new", rawJson: {} });
  await standIn(app, "plugin:updater|download_and_install", "e2e no download", false);
  await checkNow(app);

  const button = app.locator("header [data-update-button]");
  await expect(button).toHaveText(/^vity 9\.9\.9 (is available|est disponible)$/);
  // At the right of the title bar, before the window's buttons, with room between them.
  const minimize = app.locator("header").getByRole("button", { name: /^(Minimize|Réduire)$/ });
  const [at, next] = [(await button.boundingBox())!, (await minimize.boundingBox())!];
  expect(at.x).toBeGreaterThan((await app.evaluate(() => innerWidth)) / 2);
  expect(next.x - (at.x + at.width)).toBeGreaterThanOrEqual(8);
  // Not in the sidebar any more.
  await expect(app.locator("aside", { has: app.locator("[data-nav=settings]") })).not.toContainText("9.9.9");

  // The title bar moves the window, yet the button takes a click.
  await button.click();
  const dialog = app.locator("[data-update-dialog]");
  await expect(dialog).toContainText(/vity 9\.9\.9 (is available|est disponible)/);
  await expect(dialog).toContainText("e2e what is new");
  const installBtn = dialog.getByRole("button", { name: /^(Install and restart|Installer et redémarrer)$/ });
  await installBtn.click();
  await expect(app.locator("[data-toast]")).toContainText("e2e no download");
  // Still found, to try again.
  await expect(installBtn).toBeEnabled();
  await expect(button).toBeVisible();

  await dialog.getByRole("button", { name: /^(Later|Plus tard)$/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(button).toHaveCount(0);
  // Settings still has it.
  await app.locator("[data-nav=settings]").click();
  const section = app.locator("section").filter({ has: app.getByRole("heading", { name: /^(Updates|Mises à jour)$/ }) });
  await expect(section.locator("[data-update-said]")).toHaveText(/^vity 9\.9\.9 (is available|est disponible)$/);
  await expect(section.getByRole("button", { name: /^(See|Voir)$/ })).toBeVisible();
});

test("the getting-started guide, end to end: from Settings to the welcome note, each step done for real", async ({ app }) => {
  // The whole guide, done for real (and a loaded machine).
  test.setTimeout(180_000);
  type Profile = { first_name: string; last_name: string };
  const step = () => invoke<string | null>(app, "onboarding_get");
  await app.locator("[data-nav=settings]").click();
  await app.locator("[data-guide-restart]").click();
  await expect(app.locator("[data-guide=welcome]")).toBeVisible();
  await expect.poll(step).toBe("welcome");
  // Six screens; the rest happens in the app itself.
  await expect(app.locator("[data-progress-step]")).toHaveCount(6);

  // The name, then the screens that follow; Back goes back.
  await app.locator("[data-guide-next]").click();
  await app.locator("[data-guide-name=first_name]").fill("e2e Ada");
  await app.locator("[data-guide-next]").click();
  await expect(app.locator("[data-guide=hotkey]")).toBeVisible();
  expect((await invoke<Profile>(app, "profile_get")).first_name).toBe("e2e Ada");
  await expect(app.locator("[data-guide-hotkey=waiting]")).toBeVisible();
  await app.locator("[data-guide-back]").click();
  await expect(app.locator("[data-guide-name=first_name]")).toHaveValue("e2e Ada");
  await app.locator("[data-guide-skip]").click();
  await app.locator("[data-guide-skip]").click();
  await expect(app.locator("[data-guide=habits]")).toBeVisible();
  await expect(app.locator("[data-guide=habits] [role=switch]")).toHaveCount(2);
  await app.locator("[data-guide-next]").click();

  // Over the app: a space made for real is seen done; the guide waits for Next.
  const coach = app.locator("[data-coach]");
  await expect(coach).toHaveAttribute("data-coach", "space");
  await expect(coach).toContainText(/1 (sur|of) 9/);
  await expect(app.locator("[data-coach-spot]")).toBeVisible();
  await app.locator("[data-space-add]").click();
  await expect(app.locator("[data-space-new] input")).toBeFocused();
  await app.keyboard.type("e2e guide space");
  await app.keyboard.press("Enter");
  await expect(app.locator("[data-coach-task=done]")).toBeVisible();
  const spaces = await invoke<{ id: number; name: string }[]>(app, "spaces_list");
  const space = spaces.find((x) => x.name === "e2e guide space");
  expect(space, JSON.stringify(spaces.map((x) => x.name))).toBeDefined();
  // The ring goes from the + to the space made.
  const ringed = async (selector: string) => {
    const [ring, it] = [await app.locator("[data-coach-spot]").boundingBox(), await app.locator(selector).boundingBox()];
    if (!ring || !it) return false;
    const [x, y] = [it.x + it.width / 2, it.y + it.height / 2];
    return x > ring.x && x < ring.x + ring.width && y > ring.y && y < ring.y + ring.height;
  };
  await expect.poll(() => ringed(`[data-drop-place="${space!.id}"]`)).toBe(true);
  await app.waitForTimeout(2_000);
  await expect(coach).toHaveAttribute("data-coach", "space");
  await coach.locator("[data-guide-next]").click();

  // The note: its button, in the space just made; made, the guide goes on at once to its title.
  await expect(coach).toHaveAttribute("data-coach", "note");
  await expect(app.locator(`[data-drop-place="${space!.id}"]`)).toHaveAttribute("aria-current", "page");
  // Clicks made while a step animates in go to the page's root: wait for it to end.
  await expect(app.locator("html[data-vt]")).toHaveCount(0);
  await app.locator("[data-new-page]").click();
  const made = () => invoke<{ id: number; title: string }[]>(app, "pages_list", { scope: { space: space!.id } });
  await expect.poll(async () => (await made()).length).toBe(1);
  await expect(coach).toHaveAttribute("data-coach", "write");
  const title = app.locator("[data-page-title]");
  await expect(title).toBeFocused();
  // Named "e2e …" so the clean-up takes it.
  await app.keyboard.type("e2e guide note");
  await expect(app.locator("[data-coach-task=todo]")).toBeVisible();
  await app.keyboard.press("Enter");
  await expect(title).not.toBeFocused();
  await expect.poll(async () => (await made())[0].title).toBe("e2e guide note");

  // Enter goes on to its text, typed where the focus already is; then Next.
  await expect(coach).toHaveAttribute("data-coach", "text");
  await expect(app.locator(".prose-vity")).toBeFocused();
  await app.keyboard.type("A first line.");
  await expect(app.locator("[data-coach-task=done]")).toBeVisible();
  await coach.locator("[data-guide-next]").click();

  // Back on a step done: it is still ticked, and waits for Next.
  await expect(coach).toHaveAttribute("data-coach", "plan");
  await coach.locator("[data-guide-back]").click();
  await expect(coach).toHaveAttribute("data-coach", "text");
  await expect(app.locator("[data-coach-task=done]")).toBeVisible();
  await coach.locator("[data-guide-next]").click();

  // The note planned from its own page: the session is born linked to it, and the guide goes on to Today.
  await expect(coach).toHaveAttribute("data-coach", "plan");
  await expect(app.locator("html[data-vt]")).toHaveCount(0);
  await app.locator("[data-note-plan]").click();
  await app.locator("[data-session-editor] [data-session-save]").click();
  const planned = await invoke<Session[]>(app, "sessions_for_page", { pageId: (await made())[0].id });
  expect(planned.map((x) => x.title)).toEqual(["e2e guide note"]);

  // Then started from Today: ▶, a length, and it runs.
  await expect(coach).toHaveAttribute("data-coach", "start");
  await expect(app.locator("[data-nav=today]")).toHaveAttribute("aria-current", "page");
  await expect(app.locator("html[data-vt]")).toHaveCount(0);
  await expect.poll(() => ringed(`[data-session-play="${planned[0].id}"]`)).toBe(true);
  await app.locator(`[data-fit="${planned[0].id}"] [data-session-play]`).click();
  await app.locator("[data-play-go]").click();
  await expect(app.locator("[data-coach-task=done]")).toBeVisible();
  // Started, the ring leaves the card: it is the next step's.
  await expect(app.locator("[data-coach-spot]")).toHaveCount(0);
  await expect(app.locator(`[data-now="${planned[0].id}"]`)).toHaveAttribute("data-state", "running");
  await coach.locator("[data-guide-next]").click();

  // The "In progress" bar: opened by a hover (sent as the backend sends it), then its actions told.
  await expect(coach).toHaveAttribute("data-coach", "bar");
  await expect(app.locator("[data-coach-task=todo]")).toBeVisible();
  await expect(app.locator("[data-guide-bar-actions]")).toHaveCount(0);
  await expect.poll(() => windows(app, "#bar").length, { timeout: 10_000 }).toBe(1);
  // Ringed in its own window while the guide points at it.
  await expect(windows(app, "#bar")[0].locator("[data-bar][data-pointed]")).toBeVisible();
  const hover = (over: boolean) =>
    app.evaluate(
      (payload) =>
        (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__.invoke(
          "plugin:event|emit",
          { event: "bar-hover", payload },
        ),
      over,
    );
  await hover(true);
  await expect(windows(app, "#bar")[0].locator("[data-bar][data-open]")).toBeVisible();
  await hover(false);
  await expect(app.locator("[data-coach-task=done]")).toBeVisible();
  await expect(app.locator("[data-guide-bar-actions] li")).toHaveCount(4);
  await coach.locator("[data-guide-next]").click();
  await expect(windows(app, "#bar")[0].locator("[data-bar][data-pointed]")).toHaveCount(0);

  // Then stopped from its card in Today: the bar goes with it.
  await expect(coach).toHaveAttribute("data-coach", "stop");
  await expect(app.locator("html[data-vt]")).toHaveCount(0);
  await app.locator(`[data-now="${planned[0].id}"] [data-now-stop]`).click();
  await expect(app.locator("[data-coach-task=done]")).toBeVisible();
  await expect.poll(() => windows(app, "#bar").length, { timeout: 10_000 }).toBe(0);
  await coach.locator("[data-guide-next]").click();

  // Both kinds of reminders, tried for real from the coach (out of the corner they show in), each answered.
  await expect(coach).toHaveAttribute("data-coach", "reminders");
  await expect(app.locator("[data-nav=alerts]")).toHaveAttribute("aria-current", "page");
  const box = (await coach.boundingBox())!;
  expect(box.y).toBeLessThan(100);
  await expect(app.locator("html[data-vt]")).toHaveCount(0);
  await coach.locator("[data-guide-reminder=normal]").click();
  const cards = async () => (await shownWindows(app, "#reminder")).length;
  await expect.poll(cards, { timeout: 10_000 }).toBe(1);
  const card = (await shownWindows(app, "#reminder"))[0];
  await takesClicks(card);
  await card.locator("[data-reminder-done]").click();
  await expect.poll(cards, { timeout: 10_000 }).toBe(0);
  await coach.locator("[data-guide-reminder=important]").click();
  const screens = async () => (await shownWindows(app, "#alert")).length;
  await expect.poll(screens, { timeout: 10_000 }).toBeGreaterThan(0);
  await (await shownWindows(app, "#alert"))[0].keyboard.press("Enter");
  await expect.poll(screens, { timeout: 10_000 }).toBe(0);
  await expect(app.locator("[data-coach-task=done]")).toBeVisible();
  await coach.locator("[data-guide-next]").click();

  // Going further: the review, where the session started is already counted in its space; then the calendar.
  await expect(coach).toHaveAttribute("data-coach", "review");
  await expect(app.locator("[data-nav=review]")).toHaveAttribute("aria-current", "page");
  await expect(app.locator(`[data-review-project="${space!.id}"]`)).toBeVisible();
  // The whole page is what it shows: nothing ringed.
  await expect(app.locator("[data-coach-spot]")).toHaveCount(0);
  await coach.locator("[data-guide-next]").click();
  await expect(coach).toHaveAttribute("data-coach", "calendar");
  await expect(app.locator("[data-nav=calendar]")).toHaveAttribute("aria-current", "page");
  await coach.locator("[data-guide-next]").click();

  // An assistant plugged in for real: the way to connect for the one picked, then it is seen connecting.
  await expect(app.locator("[data-guide=assistant]")).toBeVisible();
  await expect(app.locator("[data-guide-assistant=waiting]")).toBeVisible();
  await expect(app.locator("[data-guide=assistant] pre")).toContainText("claude mcp add --scope user vity");
  await app.locator("[data-guide-client=claude-desktop]").click();
  await expect(app.locator("[data-guide=assistant] pre")).toContainText('"mcpServers"');
  const hello = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "e2e guide client" } } };
  mcp([hello]);
  await expect(app.locator("[data-guide-assistant=connected]")).toContainText("e2e guide client", { timeout: 15_000 });
  await app.locator("[data-guide-next]").click();

  // Picked up where it was after a restart of the window.
  await expect(app.locator("[data-guide=ready]")).toBeVisible();
  await app.reload();
  await expect(app.locator("[data-guide=ready]")).toContainText("e2e Ada");
  await app.locator("[data-guide-next]").click();
  // It ends on the welcome page: its title big first, then on the page.
  // It stays a moment only: read at once.
  const outro = app.locator("[data-outro] h1");
  await expect(outro).toBeVisible();
  const big = await outro.innerText();
  await expect(app.locator("[data-guide]")).toHaveCount(0);
  await expect.poll(step).toBe(null);
  const welcome = await invoke<number>(app, "onboarding_finish");
  const page = await invoke<{ title: string }>(app, "page_get", { id: welcome });
  expect(big).toBe(page.title);
  await expect(outro).toHaveCount(0);
  await expect(app.locator("[data-page-title]")).toHaveValue(page.title);
  // The session started to try it is stopped, its time kept.
  const tried = await invoke<Session[]>(app, "sessions_for_page", { pageId: (await made())[0].id });
  expect(tried.map((x) => x.state)).toEqual(["stopped"]);
});

test("Ctrl+K finds a note by its words and opens it; its actions go to a page; Escape closes it", async ({ app }) => {
  const found = await newNote(app, "e2e palette found");
  await invoke(app, "page_update", { id: found.id, patch: { content: "A recipe for banana bread." } });
  await newNote(app, "e2e palette other");
  const palette = app.getByRole("dialog", { name: /^(Search and commands|Recherche et commandes)$/ });
  const field = palette.getByRole("combobox");

  await app.keyboard.press("Control+k");
  await expect(field).toBeFocused();
  await field.fill("banana");
  await expect(palette.getByRole("option").first()).toContainText("e2e palette found");
  await expect(palette).not.toContainText("e2e palette other");
  await field.press("Enter");
  await expect(palette).toHaveCount(0);
  await expect(app.locator("[data-page-title]")).toHaveValue("e2e palette found");

  await app.keyboard.press("Control+k");
  await field.fill("zzqqx");
  await expect(palette).toContainText(/No results for “zzqqx”|Rien trouvé pour « zzqqx »/);
  // Typed, its words pick actions too.
  await field.fill((await invoke(app, "get_locale")) === "fr" ? "param" : "sett");
  await palette.getByRole("option", { name: /^(Settings|Paramètres)/ }).click();
  await expect(palette).toHaveCount(0);
  await expect(app.getByRole("heading", { name: /^(Updates|Mises à jour)$/ })).toBeVisible();

  await app.keyboard.press("Control+k");
  await expect(field).toBeFocused();
  await app.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
});

test("a note takes a status and tags under its title; its list shows them and filters by status", async ({ app }) => {
  const note = await newNote(app, "e2e status note");
  const plain = await newNote(app, "e2e plain note");
  const saved = async () => {
    const p = await invoke<{ status: string | null; tags: string[] }>(app, "page_get", { id: note.id });
    return { status: p.status, tags: p.tags };
  };
  await openNote(app, note.id);

  await app.getByRole("button", { name: /^(Status|Statut)$/ }).click();
  await app.getByRole("menuitemradio", { name: /^(In progress|En cours)$/ }).click();
  await expect(app.locator("[data-page-status=active]")).toBeVisible();
  await expect.poll(async () => (await saved()).status).toBe("active");

  const tags = app.getByRole("textbox", { name: /^Tags$/ });
  await tags.fill("Work");
  await tags.press("Enter");
  await tags.fill("#later");
  await tags.press(",");
  // The same tag again, whatever its case, is not added twice.
  await tags.fill("work");
  await tags.press("Enter");
  await expect.poll(async () => (await saved()).tags).toEqual(["Work", "later"]);
  // Backspace in the empty field takes the last one off; its cross takes any.
  await tags.press("Backspace");
  await expect.poll(async () => (await saved()).tags).toEqual(["Work"]);
  await tags.fill("e2e");
  await tags.press("Enter");
  await app.getByRole("button", { name: /^(Remove tag|Retirer le tag) e2e$/ }).click();
  await expect.poll(async () => (await saved()).tags).toEqual(["Work"]);

  await app.locator(`[data-drop-place="inbox"]`).click();
  const row = app.locator(`[data-page-row="${note.id}"]`);
  await expect(row).toContainText("#Work");
  const filter = app.getByRole("radiogroup", { name: /^(Show|Afficher)$/ });
  await filter.getByRole("radio", { name: /^(In progress|En cours)$/ }).click();
  await expect(row).toBeVisible();
  await expect(app.locator(`[data-page-row="${plain.id}"]`)).toHaveCount(0);
  await filter.getByRole("radio", { name: /^(All|Tout)$/ }).click();
  await expect(app.locator(`[data-page-row="${plain.id}"]`)).toBeVisible();

  // No status left in the list: no filter either.
  await openNote(app, note.id);
  await app.locator("[data-page-status=active]").click();
  await app.getByRole("menuitem", { name: /^(No status|Aucun statut)$/ }).click();
  await expect.poll(async () => (await saved()).status).toBe(null);
  await app.locator(`[data-drop-place="inbox"]`).click();
  await expect(row).toBeVisible();
  await expect(filter).toHaveCount(0);
});

test("a space is deleted from its menu in the sidebar once confirmed; its notes go to the trash", async ({ app }) => {
  const space = await newSpace(app, "e2e doomed space");
  const note = await newNote(app, "e2e doomed note", space.id);
  await app.reload();
  const link = app.locator(`[data-drop-place="${space.id}"]`);
  const remove = async () => {
    await link.hover();
    await app.getByRole("button", { name: /^(Options for|Options de) e2e doomed space$/ }).click();
    await app.getByRole("menuitem", { name: /^(Delete space|Supprimer l'espace)$/ }).click();
    return app.getByRole("alertdialog");
  };

  // Cancelled, it stays.
  let dialog = await remove();
  await expect(dialog).toContainText(/Delete “e2e doomed space”\?|Supprimer « e2e doomed space » \?/);
  await dialog.getByRole("button", { name: /^(Cancel|Annuler)$/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(link).toBeVisible();

  // Open, then deleted: back to the inbox, its note in the trash.
  await link.click();
  dialog = await remove();
  await dialog.getByRole("button", { name: /^(Delete|Supprimer)$/ }).click();
  await expect(link).toHaveCount(0);
  await expect(app.locator("[data-place-count]")).toBeVisible();
  expect(await invoke<unknown[]>(app, "spaces_list")).toEqual([]);
  expect((await invoke<{ id: number }[]>(app, "trash_list")).map((p) => p.id)).toEqual([note.id]);
});

test("the language is changed in Settings: the window follows at once and keeps it", async ({ app }) => {
  const was = await invoke<"en" | "fr">(app, "get_locale");
  const other = was === "fr" ? "en" : "fr";
  try {
    await app.locator("[data-nav=settings]").click();
    await app.getByRole("button", { name: /^(Language|Langue)$/ }).click();
    await app.getByRole("menuitemradio", { name: other === "fr" ? "Français" : "English" }).click();
    await expect(app.locator("html")).toHaveAttribute("lang", other);
    await expect(app.locator("[data-nav=today]")).toContainText(other === "fr" ? "Aujourd'hui" : "Today");
    await expect(app.getByRole("button", { name: other === "fr" ? "Langue" : "Language" })).toContainText(other === "fr" ? "Français" : "English");
    // Kept by the app, for the next start.
    expect(await invoke(app, "get_locale")).toBe(other);
    await app.reload();
    await expect(app.locator("[data-nav=today]")).toContainText(other === "fr" ? "Aujourd'hui" : "Today");
  } finally {
    await invoke(app, "set_locale", { locale: was });
  }
});

test("the trash deletes one note for good, or empties all at once, each only once confirmed", async ({ app }) => {
  const one = await newNote(app, "e2e gone for good");
  const two = await newNote(app, "e2e emptied away");
  for (const n of [one, two]) await invoke(app, "page_trash", { id: n.id });
  const inTrash = async () => (await invoke<{ id: number }[]>(app, "trash_list")).map((p) => p.id);
  await app.locator("[data-nav=trash]").click();
  const ask = app.getByRole("alertdialog");

  // Cancelled: the note stays.
  await app.locator(`[data-trash-delete="${one.id}"]`).click();
  await expect(ask).toContainText("e2e gone for good");
  await ask.getByRole("button", { name: /^(Cancel|Annuler)$/ }).click();
  expect(await inTrash()).toContain(one.id);

  // Confirmed: that note alone is gone, from the trash and from vity.
  await app.locator(`[data-trash-delete="${one.id}"]`).click();
  await ask.getByRole("button", { name: /^(Delete permanently|Supprimer définitivement)$/ }).click();
  await expect(app.locator(`[data-trash-delete="${one.id}"]`)).toHaveCount(0);
  expect(await inTrash()).not.toContain(one.id);
  expect(await inTrash()).toContain(two.id);
  await expect(invoke(app, "page_get", { id: one.id })).rejects.toBeTruthy();

  // Emptied: nothing is left, and the button goes with the last note.
  await app.locator("[data-trash-empty]").click();
  await ask.getByRole("button", { name: /^(Empty the trash|Vider la corbeille)$/ }).click();
  await expect.poll(inTrash).toEqual([]);
  await expect(app.locator("[data-trash-empty]")).toHaveCount(0);
});

test("Ctrl + wheel in the calendar zooms out from the week to the month and the year, and back in", async ({ app }) => {
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=week]").click();
  const shown = (v: string) => expect(app.locator(`[data-view=${v}]`)).toHaveAttribute("aria-checked", "true");
  await shown("week");
  const zoom = async (deltaY: number) => {
    // One step per gesture: the calendar waits a moment before the next.
    await app.waitForTimeout(400);
    await app.mouse.move(640, 500);
    await app.keyboard.down("Control");
    await app.mouse.wheel(0, deltaY);
    await app.keyboard.up("Control");
  };
  await zoom(120);
  await shown("dayGridMonth");
  await zoom(120);
  await shown("multiMonthYear");
  // Past the year, it stays there.
  await zoom(120);
  await shown("multiMonthYear");
  await zoom(-120);
  await shown("dayGridMonth");
  await zoom(-120);
  await shown("week");
});

test("the lightbulb lists the Markdown shortcuts, and each one typed in a note makes what it says", async ({ app }) => {
  const note = await newNote(app, "e2e markdown tips");
  const body = await openNote(app, note.id);
  const bulb = app.getByRole("button", { name: /^(Markdown shortcuts|Raccourcis Markdown)$/ });
  await bulb.click();
  await expect(bulb).toHaveAttribute("aria-expanded", "true");
  for (const typed of ["#", "##", "-", "1.", "[ ]", ">", "---", "**text**", "~~text~~"]) {
    await expect(app.getByText(typed, { exact: true })).toBeVisible();
  }
  await app.keyboard.press("Escape");
  await expect(bulb).not.toHaveAttribute("aria-expanded", "true");

  // Each line shortcut, typed at the start of a line; an empty line leaves a list or a quote.
  await body.click();
  await app.keyboard.type("# Big\n## Smaller\n- bullet\n\n1. first\n\n[ ] task\n\n> quoted\n\nSome **bold** and ~~struck~~ words\n---");
  await expect
    .poll(saved(app, note.id))
    .toMatch(/^# Big\n\n## Smaller\n\n- bullet\n\n1\. first\n\n- \[ \] task\n\n> quoted\n\nSome \*\*bold\*\* and ~~struck~~ words\n\n---/);
});

test("Settings: where the bar opens, the break reminder and carrying over are kept, and the bar opens where set", async ({ app }) => {
  const was = {
    position: await invoke<string>(app, "bar_position_get"),
    pause: await invoke<number>(app, "pause_reminder_get"),
    carry: await invoke<boolean>(app, "carry_over_get"),
  };
  try {
    await app.locator("[data-nav=settings]").click();
    await app.locator("[data-focus-position]").click();
    await app.getByRole("menuitemradio", { name: /^(Bottom right|En bas à droite)$/ }).click();
    await expect(app.locator("[data-focus-position]")).toContainText(/Bottom right|En bas à droite/);
    await app.locator("[data-pause-reminder]").click();
    await app.getByRole("menuitemradio", { name: /^(Never|Jamais)$/ }).click();
    const carry = app.getByRole("switch", { name: /^(Carry over what's unfinished|Reporter ce qui n'est pas terminé)$/ });
    await carry.click();
    await expect(carry).toHaveAttribute("aria-checked", String(!was.carry));
    expect(await invoke<string>(app, "bar_position_get")).toBe("bottom-right");
    expect(await invoke<number>(app, "pause_reminder_get")).toBe(0);
    expect(await invoke<boolean>(app, "carry_over_get")).toBe(!was.carry);

    // Kept: the page opened again shows them as set.
    await app.reload();
    await app.locator("[data-nav=settings]").click();
    await expect(app.locator("[data-focus-position]")).toContainText(/Bottom right|En bas à droite/);
    await expect(app.locator("[data-pause-reminder]")).toContainText(/Never|Jamais/);
    await expect(carry).toHaveAttribute("aria-checked", String(!was.carry));

    // A session started puts the bar in that corner of the screen; set top left, the next one goes there.
    const corner = async () => {
      await expect.poll(() => windows(app, "#bar").length, { timeout: 10_000 }).toBe(1);
      return windows(app, "#bar")[0].evaluate(() => {
        // Chromium gives where the screen's free area starts, past a taskbar on the left or top.
        const s = screen as Screen & { availLeft: number; availTop: number };
        return {
          left: window.screenX - s.availLeft,
          top: window.screenY - s.availTop,
          right: s.availLeft + s.availWidth - (window.screenX + window.outerWidth),
          bottom: s.availTop + s.availHeight - (window.screenY + window.outerHeight),
        };
      });
    };
    const first = await plan(app, { title: "e2e bar in the corner" });
    await invoke(app, "session_start", { id: first.id, until: at(30).slice(11) });
    const low = await corner();
    expect(low.right).toBeLessThan(120);
    expect(low.bottom).toBeLessThan(120);
    await invoke(app, "session_finish", { id: first.id, done: true });
    await expect.poll(() => windows(app, "#bar").length, { timeout: 10_000 }).toBe(0);

    await invoke(app, "bar_position_set", { position: "top-left" });
    const next = await plan(app, { title: "e2e bar at the top" });
    await invoke(app, "session_start", { id: next.id, until: at(30).slice(11) });
    const high = await corner();
    expect(high.left).toBeLessThan(120);
    expect(high.top).toBeLessThan(120);
    await invoke(app, "session_finish", { id: next.id, done: true });
    await expect.poll(() => windows(app, "#bar").length, { timeout: 10_000 }).toBe(0);
  } finally {
    await invoke(app, "bar_position_set", { position: was.position });
    await invoke(app, "pause_reminder_set", { minutes: was.pause });
    await invoke(app, "carry_over_set", { enabled: was.carry });
  }
});
