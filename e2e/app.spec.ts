import { alertWindows, at, cleanup, day, expect, focusWindows, invoke, test } from "./fixtures";

type Note = { id: number; title: string; next_step_date: string | null };

test.describe.configure({ mode: "serial" });

test.afterEach(async ({ app }) => {
  await cleanup(app);
});

test("add a note to a day by typing, drag it onto another day, open it", async ({ app }) => {
  const today = day(0);
  const other = day(new Date().getDate() > 20 ? -3 : 3);
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=dayGridMonth]").click();
  await app.locator(`td[data-date="${today}"]`).click();

  const input = app.locator(`[data-day-input="${today}"]`);
  await input.fill("e2e typed note");
  await input.press("Enter");
  // The row keeps its look and stays ready for the next one.
  await expect(input).toHaveValue("");
  await expect(input).toHaveAttribute("placeholder", /./);
  // The day list shows it as a note line: no checkbox anywhere.
  const row = app.locator("main section [data-day-item]", { hasText: "e2e typed note" });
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
    .poll(async () => (await invoke<Note[]>(app, "pages_due", { from: other, to: other })).some((n) => n.title === "e2e typed note"))
    .toBe(true);
  await expect(row).toHaveCount(0);

  // On its new day, clicking the row opens its note, which has no checkbox.
  await app.locator(`td[data-date="${other}"]`).click();
  await row.click();
  await expect(app.locator("textarea")).toHaveValue("e2e typed note");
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
  // Next step first; the note's text only shows when there is no next step.
  const row = app.locator("main section [data-day-item]", { hasText: "e2e dated note" });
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

test("an alert opens full screen, waits 5 minutes, comes back and is started", async ({ app }) => {
  // The screen shows the oldest alert first: never answer one of the user's own.
  const onScreen = await invoke<{ message: string }[]>(app, "alerts_fired");
  test.skip(onScreen.some((a) => !a.message.startsWith("e2e")), "One of your alerts is on screen: answer it, then run again.");
  // Planned from the Alerts view: typed, later today, every day.
  const later = at(120).slice(0, 10) === day(0) ? at(120).slice(11) : "23:59";
  await app.locator("[data-nav=alerts]").click();
  await app.locator("[data-alert-message]").fill("e2e water the plants");
  await app.locator("[data-alert-time]").fill(later);
  await app.locator("[role=radiogroup] [role=radio]").nth(1).click();
  await app.locator("[data-alert-message]").press("Enter");
  await expect(app.locator("[data-alert-row]", { hasText: "e2e water the plants" })).toBeVisible();

  // Due now: a window opens on every screen, over everything.
  const alert = await invoke<{ id: number }>(app, "alert_create", {
    input: { message: "e2e call Sam", fire_at: at(0), recurrence: null, page_id: null },
  });
  await expect.poll(() => alertWindows(app).length, { timeout: 10_000 }).toBeGreaterThan(0);
  const screen = alertWindows(app)[0];
  await expect(screen.locator("h1")).toHaveText("e2e call Sam");
  // One chime, from the primary screen only (it used to ring twice).
  await screen.waitForTimeout(2500);
  let chimes = 0;
  for (const w of alertWindows(app)) chimes += await w.evaluate(() => (window as { vityChimes?: number }).vityChimes ?? 0);
  expect(chimes).toBe(1);

  // "Later": only 5 minutes; the windows close and the alert waits.
  await screen.locator("[data-alert-later]").click();
  await expect.poll(() => alertWindows(app).length, { timeout: 10_000 }).toBe(0);
  const listed = await invoke<{ id: number; snoozed_until: string | null; state: string }[]>(app, "alerts_list");
  const snoozed = listed.find((a) => a.id === alert.id)!;
  expect(snoozed.state).toBe("pending");
  expect(snoozed.snoozed_until).toBeTruthy();

  // Planned again for now: it comes back; Enter starts it, which closes it.
  await invoke(app, "alert_update", {
    id: alert.id,
    input: { message: "e2e call Sam", fire_at: at(0), recurrence: null, page_id: null },
  });
  await expect.poll(() => alertWindows(app).length, { timeout: 10_000 }).toBeGreaterThan(0);
  const again = alertWindows(app)[0];
  await expect(again.locator("h1")).toHaveText("e2e call Sam");
  // "Already done" is there, but quiet; Enter starts.
  await expect(again.locator("[data-alert-done]")).toBeVisible();
  await again.locator("[data-alert-start]").focus();
  await again.keyboard.press("Enter");
  await expect.poll(() => alertWindows(app).length, { timeout: 10_000 }).toBe(0);
  const after = await invoke<{ id: number }[]>(app, "alerts_list");
  expect(after.some((a) => a.id === alert.id)).toBe(false);
  // The list in the main window follows without a reload.
  await expect(app.locator("[data-alert-row]", { hasText: "e2e call Sam" })).toHaveCount(0);

  // Started: a thin bar stays on screen with it, until its check marks it done.
  await expect
    .poll(async () => {
      for (const w of focusWindows(app)) if ((await w.locator("[data-focus]").textContent())?.includes("e2e call Sam")) return true;
      return false;
    }, { timeout: 10_000 })
    .toBe(true);
  let note = focusWindows(app)[0];
  for (const w of focusWindows(app)) if ((await w.locator("[data-focus]").textContent())?.includes("e2e call Sam")) note = w;
  await expect(note.locator("[data-focus]")).toContainText("e2e call Sam");
  // Today shows it in large too.
  await app.locator("[data-nav=today]").click();
  await expect(app.locator("[data-now]", { hasText: "e2e call Sam" })).toBeVisible();
  // At rest the bar is only its timer; hovered, it widens and shows its check.
  await expect(note.locator("[data-focus]")).not.toHaveAttribute("data-open");
  await note.locator("[data-focus]").hover();
  await expect(note.locator("[data-focus]")).toHaveAttribute("data-open", "true");
  // Done from the bar ends it everywhere.
  await note.locator("[data-focus-done]").click();
  await expect(app.locator("[data-now]", { hasText: "e2e call Sam" })).toHaveCount(0);
  // "Lately" tells how it was answered: put off once, then started and finished.
  const log = await invoke<{ alert_id: number; action: string }[]>(app, "alerts_recent", { limit: 50 });
  expect(log.filter((e) => e.alert_id === alert.id).map((e) => e.action)).toEqual(["finished", "snoozed"]);
});

test("the alerts timeline loads a page at a time", async ({ app }) => {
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

test("an alert being edited is left as it was by clicking elsewhere", async ({ app }) => {
  const alert = await invoke<{ id: number }>(app, "alert_create", {
    input: { message: "e2e edit me", fire_at: `${day(2)}T10:00`, recurrence: null, page_id: null },
  });
  await app.locator("[data-nav=alerts]").click();
  const row = app.locator(`[data-alert-row="${alert.id}"] button[aria-pressed]`);
  const message = app.locator("[data-alert-message]");
  const time = app.locator("[data-alert-time]");
  await row.click();
  await expect(message).toHaveValue("e2e edit me");
  await expect(row).toHaveAttribute("aria-pressed", "true");
  // The time is typed the way people write it; the list of quarter hours opens with it.
  await time.fill("9h30");
  await expect(app.locator("[role=listbox] [data-slot='09:30']")).toHaveAttribute("aria-selected", "true");
  // A click elsewhere drops the changes.
  await app.locator("main h1").click();
  await expect(message).toHaveValue("");
  await expect(app.locator("[data-alert-form]")).toHaveAttribute("data-alert-form", "new");
  const fireAt = async () => (await invoke<{ id: number; fire_at: string }[]>(app, "alerts_list")).find((a) => a.id === alert.id)?.fire_at;
  expect(await fireAt()).toBe(`${day(2)}T10:00`);
  // Picked from the list and saved, it moves.
  await row.click();
  await time.click();
  await app.locator("[role=listbox] [data-slot='10:45']").click();
  await expect(time).toHaveValue("10:45");
  await message.press("Enter");
  await expect.poll(fireAt).toBe(`${day(2)}T10:45`);
});

test("drag a note from a list onto a space in the sidebar", async ({ app }) => {
  const space = await invoke<{ id: number }>(app, "space_create", { name: "e2e space" });
  const page = await invoke<{ id: number }>(app, "page_create", { spaceId: null, title: "e2e moving note" });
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
