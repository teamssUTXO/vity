import { cleanup, day, expect, invoke, test } from "./fixtures";

type Task = { id: number; title: string; date: string; done: boolean; done_at: string | null; page_id: number | null };

test.describe.configure({ mode: "serial" });

test.afterEach(async ({ app }) => {
  await cleanup(app);
});

test("add a task by typing, drag it onto another day, open its note", async ({ app }) => {
  const today = day(0);
  const other = day(new Date().getDate() > 20 ? -3 : 3);
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  await app.locator(`td[data-date="${today}"]`).click();

  const input = app.locator(`[data-task-input="${today}"]`);
  await input.fill("e2e typed task");
  await input.press("Enter");
  // The row keeps its look and stays ready for the next one.
  await expect(input).toHaveValue("");
  await expect(input).toHaveAttribute("placeholder", /./);
  // The day list shows it as a note line: no checkbox anywhere.
  const row = app.locator("main section [data-day-item=task]", { hasText: "e2e typed task" });
  await expect(row).toBeVisible();
  await expect(app.locator("[role=checkbox]")).toHaveCount(0);
  // The day shows how much is planned on it.
  await expect(app.locator(`td[data-date="${today}"] .vity-day-mark`)).toBeVisible();

  // Drag the row onto another day with real mouse events, in small steps like a person would.
  const from = (await row.boundingBox())!;
  const to = (await app.locator(`td[data-date="${other}"]`).boundingBox())!;
  await app.mouse.move(from.x + 40, from.y + from.height / 2);
  await app.mouse.down();
  await app.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
  await app.mouse.up();
  await expect
    .poll(async () => (await invoke<Task[]>(app, "tasks_range", { from: other, to: other })).some((t) => t.title === "e2e typed task"))
    .toBe(true);
  await expect(row).toHaveCount(0);

  // On its new day, clicking the row opens its note, which has no checkbox.
  await app.locator(`td[data-date="${other}"]`).click();
  await row.click();
  await expect(app.locator("textarea")).toHaveValue("e2e typed task");
  await expect(app.locator("section[aria-label] [role=checkbox]")).toHaveCount(0);
});

test("a note with a next-step date shows in the calendar", async ({ app }) => {
  const today = day(0);
  const page = await invoke<{ id: number }>(app, "page_create", { spaceId: null, title: "e2e dated note" });
  await invoke(app, "page_update", {
    id: page.id,
    patch: { content: "# e2e dated note\ne2e first line of the note", next_step: "e2e call", next_step_date: today },
  });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  await app.locator("[data-cal-today]").click();
  // Same line as a task in the day list. Next step first; the note's text only shows when there is no next step.
  const row = app.locator("main section [data-day-item=note]", { hasText: "e2e dated note" });
  await expect(row).toContainText("e2e call");
  await expect(row).not.toContainText("e2e first line of the note");
  await invoke(app, "page_update", { id: page.id, patch: { next_step: "" } });
  await app.locator("[data-nav=today]").click();
  await app.locator("[data-nav=calendar]").click();
  // The note repeats its title as first line: the preview skips it.
  await expect(row).toContainText("e2e first line of the note");
  await expect(row).not.toContainText("e2e dated note ·");
  await row.click();
  await expect(app.locator("textarea")).toHaveValue("e2e dated note");
});
