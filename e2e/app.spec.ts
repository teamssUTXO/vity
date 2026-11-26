import type { Page } from "@playwright/test";
import { cleanup, day, expect, invoke, test } from "./fixtures";

type Task = { id: number; title: string; date: string; done: boolean; done_at: string | null; page_id: number | null };

test.describe.configure({ mode: "serial" });

test.afterEach(async ({ app }) => {
  await cleanup(app);
});

/** The calendar is small until the pointer is on it; wait until it has grown. */
async function widen(app: Page) {
  await app.locator(".vity-cal-col").hover({ position: { x: 8, y: 8 } });
  await expect(app.locator(".vity-cal-body:not([data-compact])")).toBeVisible();
}

test("add a task by typing, open its note, drag it to another day", async ({ app }) => {
  const today = day(0);
  const other = day(new Date().getDate() > 20 ? -3 : 3);
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  // Pick the day on the grown calendar (click the empty bottom: items cover the top).
  await widen(app);
  const cell = app.locator(`td[data-date="${today}"]`);
  const box = (await cell.boundingBox())!;
  await cell.click({ position: { x: 12, y: box.height - 8 } });
  // Picking a day shrinks the calendar back.
  await expect(app.locator(".vity-cal-body[data-compact]")).toBeVisible();

  const input = app.locator(`[data-task-input="${today}"]`);
  await input.fill("e2e typed task");
  await input.press("Enter");
  // The row keeps its look and stays ready for the next task.
  await expect(input).toHaveValue("");
  await expect(input).toHaveAttribute("placeholder", /./);
  // The day list shows it as a note line: no checkbox anywhere.
  await expect(app.locator("main section [data-day-item=task]", { hasText: "e2e typed task" })).toBeVisible();
  await expect(app.locator("[role=checkbox]")).toHaveCount(0);

  // Drag with real mouse events, in small steps like a person would.
  await widen(app);
  const chip = app.locator(".fc-event", { hasText: "e2e typed task" });
  await expect(chip).toBeVisible();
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
  await invoke(app, "page_update", {
    id: page.id,
    patch: { content: "e2e first line of the note", next_step: "e2e call", next_step_date: today },
  });
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  await widen(app);
  await expect(app.locator(`td[data-date="${today}"] .fc-event`, { hasText: "e2e dated note" })).toBeVisible();
  await app.getByRole("button", { name: "Today", exact: true }).and(app.locator(":not([data-nav])")).click();
  // Same line as a task in the day list, with the start of the note.
  const row = app.locator("main section [data-day-item=note]", { hasText: "e2e dated note" });
  await expect(row).toContainText("e2e first line of the note");
  await expect(row).toContainText("e2e call");
  await row.click();
  await expect(app.locator("textarea")).toHaveValue("e2e dated note");
});
