/**
 * Films the real app, a picture per step, for film.html to play back in time with the
 * music. Everything shown is made up. Saves to shots/ (ignored by git).
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { testApp } from "../../../e2e/app";
import { at, day, expect, invoke, mcp, newNote, newSpace, plan, shownWindows, test, windows } from "../../../e2e/fixtures";

const OUT = process.env.VITY_FILM_SHOTS ?? join(import.meta.dirname, "shots");
const SIZE = { width: 1280, height: 800 };

type Frame = { f: string; x: number; y: number; down: boolean; tag?: string };
const reel: Record<string, Frame[]> = {};

/** A page seen at twice its size, so the camera can come close. */
class Camera {
  x = 900;
  y = 640;
  down = false;
  constructor(readonly page: Page, readonly cdp: CDPSession) {}
  static async on(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride", { ...SIZE, deviceScaleFactor: 2, mobile: false });
    return new Camera(page, cdp);
  }
  async snap(seq: string, tag?: string) {
    const frames = (reel[seq] ??= []);
    const f = `${seq}-${String(frames.length).padStart(3, "0")}.jpg`;
    const { data } = await this.cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 94 });
    writeFileSync(join(OUT, f), Buffer.from(data, "base64"));
    frames.push({ f, x: this.x, y: this.y, down: this.down, tag });
  }
  /** Moves the pointer there with an ease, a picture per step. */
  async go(seq: string, x: number, y: number, steps: number, tag?: string) {
    const [x0, y0] = [this.x, this.y];
    for (let i = 1; i <= steps; i++) {
      const p = i / steps;
      const e = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
      this.x = x0 + (x - x0) * e;
      this.y = y0 + (y - y0) * e;
      await this.page.mouse.move(this.x, this.y);
      await this.page.waitForTimeout(16);
      await this.snap(seq, i === steps ? tag : undefined);
    }
  }
  async press() {
    this.down = true;
    await this.page.mouse.down();
  }
  async release() {
    this.down = false;
    await this.page.mouse.up();
  }
  async type(seq: string, text: string) {
    for (const c of text) {
      await this.page.keyboard.type(c);
      await this.page.waitForTimeout(25);
      await this.snap(seq);
    }
  }
}

const center = async (page: Page, sel: string, nth = 0) => {
  const b = (await page.locator(sel).nth(nth).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, ...{ w: b.width, h: b.height, left: b.x, top: b.y } };
};

test("film", async ({ app }) => {
  test.setTimeout(600_000);
  mkdirSync(OUT, { recursive: true });
  for (const f of readdirSync(OUT)) rmSync(join(OUT, f));

  await invoke(app, "set_locale", { locale: "fr" });
  await invoke(app, "profile_set", { profile: { first_name: "Alex", last_name: "" } });
  const launch = await newSpace(app, "Lancement");
  const writing = await newSpace(app, "Écriture");
  const home = await newSpace(app, "Maison");
  const note = async (title: string, space: number | null, content: string, status: string | null = null, tags: string[] = []) => {
    const n = await newNote(app, title, space);
    await invoke(app, "page_update", { id: n.id, patch: { content, status, tags } });
    return n;
  };
  const landing = await note("Page d'accueil", launch.id, "## Objectif\n\nDire ce que fait l'app en cinq secondes.\n\n- [x] Accroche, premier jet\n- [ ] Captures des trois vues\n- [ ] Relecture avec Sam", "active", ["web"]);
  const beta = await note("Retours de la bêta", launch.id, "Douze réponses pour l'instant.", "active");
  const essay = await note("Essai : la productivité lente", writing.id, "Faire moins de choses, à un rythme naturel, en soignant la qualité.", "active");
  await note("Idées de podcast", writing.id, "Le travail profond, avec l'invité d'un petit studio.", "idea");
  await note("Voyage à Lisbonne", home.id, "## Jours\n\n| Jour | Programme |\n| :--- | :--- |\n| Vendredi | Alfama, Miradouro da Graça |\n| Samedi | Belém, pastéis |\n| Dimanche | Sintra |", "idea", ["voyage"]);
  await note("Courses", home.id, "- [ ] Café en grains\n- [ ] Lait d'avoine\n- [x] Citrons");

  // Last week, done: what the review counts.
  const past: number[] = [];
  const done = async (offset: number, title: string, start: string, end: string, ids: number[], color: string | null = null) =>
    past.push((await plan(app, { title, day: day(offset), start, end, page_ids: ids, color })).id);
  for (const [o, s, e] of [[-7, "09:30", "11:30"], [-6, "10:00", "12:00"], [-4, "09:00", "11:00"], [-3, "14:00", "16:30"]] as const) await done(o, "Page d'accueil", s, e, [landing.id]);
  for (const [o, s, e] of [[-7, "14:00", "15:30"], [-5, "09:30", "12:00"], [-3, "09:30", "11:00"]] as const) await done(o, "Brouillon de l'essai", s, e, [essay.id]);
  for (const [o, s, e] of [[-6, "14:30", "16:00"], [-4, "14:00", "15:00"]] as const) await done(o, "Retours de la bêta", s, e, [beta.id]);
  for (const o of [-6, -4, -2]) await done(o, "Sport", "18:00", "19:00", [], "rose");
  await done(0, "Appel d'équipe", "09:00", "09:30", [], "sky");
  const main = await plan(app, { title: "Écrire la page d'accueil", start: "10:00", end: "11:30", page_ids: [landing.id], alert_start: true });
  await plan(app, { title: "Brouillon de l'essai", start: "14:00", end: "15:30", page_ids: [essay.id] });
  await plan(app, { title: "Sport", start: "18:00", end: "19:00", color: "rose" });
  const bank = await plan(app, { title: "Appeler la banque", color: "teal" });
  await plan(app, { title: "Appel d'équipe", day: day(1), start: "09:00", end: "09:30", color: "sky" });
  await plan(app, { title: "Retours de la bêta", day: day(3), start: "13:00", end: "14:30", page_ids: [beta.id] });
  const db = new DatabaseSync(join(testApp().data, "vity-dev.db"));
  for (const id of past) {
    db.prepare("UPDATE sessions SET state = 'done' WHERE id = ?").run(id);
    db.prepare("INSERT INTO session_runs (session_id, started_at, ended_at) SELECT id, day || 'T' || start_time || ':00', day || 'T' || end_time || ':00' FROM sessions WHERE id = ?").run(id);
  }
  db.close();

  await app.reload();
  await app.locator("[data-nav=today]").waitFor();
  const cam = await Camera.on(app);

  // 1. At 10:00 vity calls: a click starts the session, and Today counts the time.
  await app.locator("[data-nav=today]").click();
  await app.mouse.move(cam.x, cam.y);
  await app.waitForTimeout(900);
  await cam.snap("today", "idle");
  await expect.poll(async () => (await shownWindows(app, "#alert")).length, { timeout: 200_000 }).toBeGreaterThan(0);
  const [call] = await shownWindows(app, "#alert");
  const ring = await Camera.on(call);
  await call.waitForTimeout(900);
  await ring.snap("call", "shown");
  const go = await center(call, "[data-call-start]");
  await ring.go("call", go.x, go.y, 24, "over");
  await call.locator("[data-call-start]").click();
  await app.locator(`[data-now="${main.id}"][data-state=running]`).waitFor();
  // The card that waited slides away first.
  await expect(app.locator(`[data-now="${main.id}"]`)).toHaveCount(1);
  for (let i = 0; i < 10; i++) {
    await app.waitForTimeout(880);
    await cam.snap("today", i ? undefined : "running");
  }

  // 2. A note written in one go.
  await app.locator(`[data-drop-place="inbox"]`).click();
  await app.locator("[data-new-page]").click();
  await app.waitForTimeout(700);
  await app.locator("[data-page-title]").click();
  await cam.snap("note", "empty");
  await cam.type("note", "Newsletter de janvier");
  await app.locator(".prose-vity").click();
  await cam.snap("note", "body");
  await cam.type("note", "Trois sujets, pas plus.");
  await app.keyboard.press("Enter");
  await cam.type("note", "[ ] ");
  await cam.type("note", "Les nouveautés");
  await app.keyboard.press("Enter");
  await cam.type("note", "Un conseil");
  await app.keyboard.press("Enter");
  await cam.type("note", "Une question");
  await app.waitForTimeout(700);

  // 3. Everything is found again.
  await app.keyboard.press("Control+k");
  await app.waitForTimeout(500);
  await cam.snap("find", "open");
  await cam.type("find", "lisb");
  await app.waitForTimeout(400);
  await cam.snap("find", "found");
  await app.keyboard.press("Enter");
  await app.waitForTimeout(700);
  await cam.snap("find", "note");

  // 4. The week: a task gets its hour, a session is drawn.
  await app.locator("[data-nav=calendar]").click();
  await app.locator("[data-view=week]").click();
  await app.waitForTimeout(700);
  const week = app.locator("[data-week]");
  await week.evaluate((el) => (el.scrollTop = 16 + 7.5 * 48));
  await app.waitForTimeout(300);
  const track = async (d: string) => (await week.locator(`[data-agenda-track="${d}"]`).boundingBox())!;
  const yAt = (t: { y: number; height: number }, h: number) => t.y + (h / 24) * t.height;
  cam.x = 700; cam.y = 700;
  await app.mouse.move(cam.x, cam.y);
  await cam.snap("week", "idle");
  const chip = (await week.locator("[data-week-untimed]", { hasText: "Appeler la banque" }).boundingBox())!;
  await cam.go("week", chip.x + 40, chip.y + chip.height / 2, 18, "over-chip");
  await cam.press();
  const t2 = await track(day(1));
  await cam.go("week", t2.x + t2.width / 2, yAt(t2, 11) + 6, 40, "dropped");
  await cam.release();
  await app.waitForTimeout(450);
  await cam.snap("week", "bank");
  const t3 = await track(day(2));
  await cam.go("week", t3.x + t3.width / 2, yAt(t3, 9) + 2, 20, "over-draw");
  await cam.press();
  await cam.go("week", t3.x + t3.width / 2, yAt(t3, 11) + 1, 26, "drawn");
  await cam.release();
  await app.locator("[data-session-title]").waitFor();
  await app.waitForTimeout(450);
  await cam.snap("week", "card");
  await cam.type("week", "Newsletter de janvier");
  await app.keyboard.press("Enter");
  await app.waitForTimeout(700);
  await cam.snap("week", "saved");
  expect((await invoke<{ start: string }>(app, "session_get", { id: bank.id })).start).toBeTruthy();

  // 5. An assistant plans, through vity's own MCP server, the week open.
  cam.x = 1270; cam.y = 790;
  await app.mouse.move(cam.x, cam.y);
  // The toast of the session drawn goes first.
  await app.waitForTimeout(9000);
  await cam.snap("ai", "before");
  const calls: [string, object][] = [
    ["plan_session", { title: "Préparer la démo", day: day(3), start: "09:00", end: "11:00", note_ids: [landing.id] }],
    ["plan_session", { title: "Préparer la démo", day: day(4), start: "10:00", end: "12:00", note_ids: [landing.id] }],
    ["plan_session", { title: "Préparer la démo", day: day(2), start: "14:00", end: "16:00", note_ids: [landing.id] }],
  ];
  for (const [name, args] of calls) {
    const r = mcp([
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Claude", version: "1" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } },
    ]);
    expect(r[1].result.isError ?? false, JSON.stringify(r[1])).toBe(false);
    await app.waitForTimeout(900);
    await cam.snap("ai", name);
  }
  await app.locator("[data-nav=mcp]").click();
  await app.waitForTimeout(1500);
  await cam.snap("mcp", "page");

  // 6. The review of last week.
  await app.locator("[data-nav=review]").click();
  await app.waitForTimeout(900);
  await cam.snap("review", "this-week");
  await app.keyboard.press("ArrowLeft");
  await app.waitForTimeout(900);
  await cam.snap("review", "last-week");

  // 7. The bar, always on top while a session runs.
  const bar = windows(app, "#bar")[0];
  if (bar) {
    const c = await bar.context().newCDPSession(bar);
    await c.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    const { data } = await c.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(OUT, "bar.png"), Buffer.from(data, "base64"));
  }

  // 8. What matters takes the whole screen.
  await invoke(app, "alert_create", { input: { message: "Envoyer la facture à Sam", fire_at: at(0), recurrence: null, page_id: null, important: true } });
  await expect.poll(async () => (await shownWindows(app, "#alert")).length, { timeout: 15_000 }).toBeGreaterThan(0);
  const [alert] = await shownWindows(app, "#alert");
  const big = await Camera.on(alert);
  await alert.waitForTimeout(900);
  await big.snap("alert", "shown");
  await alert.keyboard.press("Enter");
  await alert.waitForTimeout(500);

  writeFileSync(join(OUT, "reel.json"), JSON.stringify(reel));
});
