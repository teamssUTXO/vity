import { cleanup, day, expect, invoke, test } from "./fixtures";

type Task = { id: number; title: string; date: string; done: boolean; done_at: string | null; page_id: number | null };

test.describe.configure({ mode: "serial" });

test.afterEach(async ({ app }) => {
  await cleanup(app);
});

test("task commands work through the real bridge", async ({ app }) => {
  const D1 = "2099-01-05";
  const D2 = "2099-01-06";
  const a = await invoke<Task>(app, "task_create", { title: "e2e alpha", date: D1 });
  const b = await invoke<Task>(app, "task_create", { title: "e2e beta", date: D1 });
  expect(a.page_id).toBeGreaterThan(0);

  const list = () => invoke<Task[]>(app, "tasks_range", { from: D1, to: D1 });
  expect((await list()).map((t) => t.title)).toEqual(["e2e alpha", "e2e beta"]);

  await invoke(app, "tasks_reorder", { date: D1, ids: [b.id, a.id] });
  expect((await list())[0].id).toBe(b.id);

  const done = await invoke<Task>(app, "task_update", { id: a.id, patch: { done: true } });
  expect(done.done).toBe(true);
  expect(done.done_at).toBeTruthy();

  await invoke(app, "task_update", { id: b.id, patch: { date: D2 } });
  expect((await invoke<Task[]>(app, "tasks_range", { from: D2, to: D2 }))[0].id).toBe(b.id);

  const pageId = await invoke<number>(app, "task_open", { id: a.id });
  expect((await invoke<Task>(app, "task_for_page", { pageId })).id).toBe(a.id);
  await invoke(app, "page_update", { id: pageId, patch: { title: "e2e alpha renamed" } });
  expect((await list())[0].title).toBe("e2e alpha renamed");

  const was = await invoke<boolean>(app, "carry_over_get");
  expect(await invoke(app, "carry_over_set", { enabled: false })).toBe(false);
  expect(await invoke(app, "carry_over_get")).toBe(false);
  await invoke(app, "carry_over_set", { enabled: was });
  expect(typeof (await invoke(app, "tasks_carry_over", { today: "2000-01-01" }))).toBe("number");
});

test("title bar shows the date and the time", async ({ app }) => {
  await expect(app.locator("header time")).toHaveText(/\d{1,2}:\d{2}:\d{2}/);
});

test("calendar views and Ctrl + wheel zoom", async ({ app }) => {
  await app.locator("[data-nav=calendar]").click();
  const cells = app.locator(".fc-daygrid-day:not(.fc-day-disabled)");

  await app.locator("[data-view=dayGridMonth]").click();
  await expect(cells).toHaveCount(42);
  await app.locator("[data-view=week]").click();
  await expect(cells).toHaveCount(7);
  await app.locator("[data-view=workWeek]").click();
  await expect(cells).toHaveCount(5);

  // Real wheel events with Ctrl held: zoom out to the month, then the year.
  const ratio = await app.evaluate(() => window.devicePixelRatio);
  await app.locator(".vity-cal-body").hover();
  await app.keyboard.down("Control");
  await app.mouse.wheel(0, 120);
  await expect(app.locator("[role=radio][aria-checked=true]")).toHaveAttribute("data-view", "week");
  await app.waitForTimeout(400);
  await app.mouse.wheel(0, 120);
  await app.waitForTimeout(400);
  await app.mouse.wheel(0, 120);
  await expect(app.locator("[role=radio][aria-checked=true]")).toHaveAttribute("data-view", "multiMonthYear");
  await expect(cells).toHaveCount(await app.evaluate(() => (new Date().getFullYear() % 4 === 0 ? 366 : 365)));
  await app.waitForTimeout(400);
  await app.mouse.wheel(0, -120);
  await app.keyboard.up("Control");
  await expect(app.locator("[role=radio][aria-checked=true]")).toHaveAttribute("data-view", "dayGridMonth");
  expect(await app.evaluate(() => window.devicePixelRatio)).toBe(ratio);
});

test("add a task by typing, open its note, drag it to another day", async ({ app }) => {
  const today = day(0);
  const other = day(new Date().getDate() > 20 ? -3 : 3);
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  // Click the empty bottom of the cell: tasks may cover its top.
  const cell = app.locator(`td[data-date="${today}"]`);
  const box = (await cell.boundingBox())!;
  await cell.click({ position: { x: 12, y: box.height - 8 } });

  const input = app.locator(`[data-task-input="${today}"]`);
  await input.fill("e2e typed task");
  await input.press("Enter");
  // The row keeps its look and stays ready for the next task.
  await expect(input).toHaveValue("");
  await expect(input).toHaveAttribute("placeholder", /./);
  const chip = app.locator(".fc-event", { hasText: "e2e typed task" });
  await expect(chip).toBeVisible();

  // Drag with real mouse events, in small steps like a person would.
  const from = (await chip.boundingBox())!;
  const to = (await app.locator(`td[data-date="${other}"]`).boundingBox())!;
  await app.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await app.mouse.down();
  await app.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
  await app.mouse.up();
  await expect
    .poll(async () => (await invoke<Task[]>(app, "tasks_range", { from: other, to: other })).some((t) => t.title === "e2e typed task"))
    .toBe(true);

  // Clicking the task opens its note, which shows the task day but no checkbox.
  await app.locator(".fc-event", { hasText: "e2e typed task" }).click();
  await expect(app.locator("textarea")).toHaveValue("e2e typed task");
  await expect(app.locator("section[aria-label] [role=checkbox]")).toHaveCount(0);
});

test("a note with a next-step date shows in the calendar", async ({ app }) => {
  const today = day(0);
  const page = await invoke<{ id: number }>(app, "page_create", { spaceId: null, title: "e2e dated note" });
  await invoke(app, "page_update", { id: page.id, patch: { next_step: "e2e call", next_step_date: today } });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  await expect(app.locator(`td[data-date="${today}"] .fc-event`, { hasText: "e2e dated note" })).toBeVisible();
});
