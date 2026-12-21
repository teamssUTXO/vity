/**
 * Films every scene of the app, in time with the music (positions are bars of the film):
 *   node capture.mjs            all of them, four at a time
 *   node capture.mjs week note  these ones
 *   --nobuild                   on the frontend as last built
 */
import { buildApp, open, props } from "./studio.mjs";
import { commands, on, seed } from "./story.mjs";

const center = (b) => [b.x + b.width / 2, b.y + b.height / 2];
const WEEK = { "vity.sidebarOpen": "0", "vity.calendarView.v4": "week" };
/** A window made small, for what is typed to be large in the film. */
const SMALL = { width: 900, height: 660, scale: 4, storage: { "vity.sidebarOpen": "0" } };
const HOUR = 48;
/** The windows that take the whole screen. */
const SCREEN = { hash: "#alert", width: 1440, height: 810, scale: 8 / 3 };
const set = (o) => open({ setup: seed, arg: {}, commands, ...o });

/** The calendar's week, scrolled to this hour. */
async function week(cam, hour) {
  await cam.page.keyboard.press("Control+2");
  await cam.wait(0.6);
  await cam.page.locator("[data-week]").evaluate((el, top) => (el.scrollTop = top), 16 + hour * HOUR);
  await cam.wait(0.2);
}
const click = async (cam, sel, bar) => {
  await cam.move(...center(await cam.page.locator(sel).first().boundingBox()), bar);
  await cam.press();
  await cam.release();
  cam.mark(`click ${sel}`);
};
/** A reminder due, as the backend tells it. */
const due = (cam, alert) =>
  cam.page.evaluate((a) => {
    studio.commands.alerts_fired = () => [{ id: 1, recurrence: null, snoozed_until: null, page_id: null, page_title: null, state: "fired", source: "mcp", created_at: "", updated_at: "", ...a }];
    studio.emit("alerts-changed");
  }, alert);

const scenes = {
  /** What is not vity: other apps' windows, pop-ups. */
  props,

  /** 10-12: ten o'clock, the call takes the screen. */
  async call() {
    const cam = await set({ ...SCREEN, at: on(11, "09:59:59") });
    await cam.wait(1);
    cam.x = 1240;
    cam.y = 760;
    cam.start("call", 9.98);
    await cam.page.evaluate(async () => {
      studio.commands.sessions_ringing = () => (window.gone ? [] : [S.landing]);
      studio.emit("sessions-changed");
    });
    await cam.until(10.2);
    await cam.boxes({ ring: ".vity-alert-ring", title: "h1", start: "[data-call-start]", later: "[data-call-later]" });
    await cam.until(11.2);
    await click(cam, "[data-call-start]", 12);
    await cam.until(12.1);
    cam.save();
    return cam;
  },

  /** 12-14: the session starts, its time runs. */
  async today() {
    const cam = await set({ at: on(11, "10:00:00"), storage: { "vity.sidebarOpen": "1" } });
    await cam.wait(0.5);
    cam.near = { x: 272, y: 201, width: 420, height: 147, scale: 3 };
    cam.start("today", 11.9);
    await cam.until(12);
    await cam.page.evaluate(async () => {
      const { mockCall } = await import(window.studioMock);
      void mockCall("session_start", { id: S.landing.id }).then(() => studio.emit("sessions-changed"));
    });
    await cam.until(12.4);
    await cam.boxes({ card: "[data-now-card]", timer: "[data-now-timer]", now: "[data-now]" });
    await cam.until(14.4);
    cam.save();
    return cam;
  },

  /** 14-16: the bar over everything else; an hour goes by; hovered, it opens. */
  async bar() {
    const cam = await set({ hash: "#bar", width: 360, height: 40, scale: 8, at: on(11, "10:00:03"), arg: { running: "10:00:00" } });
    await cam.wait(0.2);
    cam.start("bar", 13.9);
    await cam.until(14.4);
    await cam.lapse(47 * 60, 15.45);
    cam.mark("hover");
    await cam.page.evaluate(() => studio.emit("bar-hover", true));
    await cam.until(16.3);
    cam.save();
    return cam;
  },

  /** 17-20: two in the morning, an idea is typed. */
  async note() {
    const cam = await set({ ...SMALL, at: on(11, "02:07:21") });
    const { page } = cam;
    await cam.wait(0.3);
    await page.keyboard.press("Control+n");
    await cam.wait(0.6);
    await page.locator("[data-page-title]").click();
    await cam.wait(0.1);
    cam.start("note", 16.9);
    await cam.until(17.5);
    cam.mark("title");
    await cam.type("L'idée de cette nuit", 7);
    await cam.boxes({ title: "[data-page-title]" });
    await cam.until(18.75);
    await cam.key("Enter");
    cam.mark("body");
    await cam.until(18.8);
    await cam.type("Commencer la démo par la fin.", 4);
    cam.mark("typed");
    await cam.boxes({ body: ".prose-vity" });
    await cam.until(20.2);
    cam.save();
    return cam;
  },

  /** 21-24: three weeks later, a word finds it again. */
  async find() {
    const later = "2027-02-01";
    const cam = await set({
      at: Date.parse(`${later}T10:24:08+01:00`),
      arg: { idea: true, extra: [["Point avec Sam", later, "11:00", "12:00", { color: "violet" }], ["Préparer la démo", later, "14:00", "16:00", { note: "landing" }], ["Relire le rapport", later, null, null, { note: "report" }]] },
      ...SMALL,
    });
    const { page } = cam;
    await cam.wait(0.5);
    cam.start("find", 20.9);
    cam.track = "[role=dialog]";
    await cam.until(21.25);
    await cam.key("Control+k");
    cam.mark("open");
    await cam.until(21.35);
    await cam.boxes({ palette: "#palette-list" });
    await cam.until(21.5);
    for (const [i, c] of [..."démo"].entries()) {
      cam.mark(`letter ${i}`);
      await page.keyboard.type(c);
      await page.evaluate(() => studio.typed());
      await cam.until(21.5 + (i + 1) / 8);
    }
    await cam.until(22.4);
    await cam.boxes({ found: "#palette-list", hit: "#palette-list [role=option]" });
    await cam.until(22.5);
    await cam.key("Enter");
    cam.mark("enter");
    await cam.until(23);
    await cam.boxes({ title: "[data-page-title]", body: ".prose-vity" });
    await cam.until(24.2);
    cam.save();
    return cam;
  },

  /** 24-32: the bank gets its hour; sport comes back three times a week, all year long. */
  async week() {
    const cam = await set({ at: on(11, "11:42:00"), storage: WEEK });
    const { page } = cam;
    await cam.wait(0.2);
    await week(cam, 8.5);
    const track = (d) => page.locator(`[data-agenda-track="2027-01-${d}"]`).boundingBox();
    const y = (t, h) => t.y + h * HOUR;
    const mon = await track(11), tue = await track(12);
    cam.x = 760;
    cam.y = 560;
    await page.mouse.move(cam.x, cam.y);
    await cam.wait(0.3);

    cam.start("week", 24);
    await cam.boxes({ days: "[data-agenda-track]", chips: "[data-week-untimed]" });
    await cam.until(24.25);
    const chip = await page.locator("[data-week-untimed]", { hasText: "Appeler la banque" }).boundingBox();
    await cam.move(chip.x + 52, chip.y + chip.height / 2, 24.75);
    await cam.press();
    cam.mark("grab");
    await cam.until(24.82);
    await cam.move(tue.x + tue.width / 2, y(tue, 11) + 8, 25.9);
    await cam.until(26);
    await cam.release();
    cam.mark("drop");
    await cam.until(26.1);

    // Sport: drawn on Monday, 12:30 to 13:30, then every Monday, Wednesday and Friday.
    const at = mon.x + mon.width * 0.6;
    await cam.move(at, y(mon, 12.5) + 2, 26.38);
    await cam.press();
    await cam.move(at + 2, y(mon, 13.5) + 1, 26.6, 0);
    await cam.release();
    cam.mark("card");
    await cam.until(26.65);
    await cam.boxes({ card: "[data-session-card]", bank: "[data-session-block]" });
    await cam.type("Sport", 4);
    await click(cam, "[data-session-card] [data-session-color]", 27.02);
    await cam.until(27.05);
    await click(cam, '[data-session-card] [role=radio][aria-label="Rose"]', 27.18);
    await cam.until(27.2);
    await click(cam, "[data-session-more]", 27.35);
    await cam.until(27.43);
    await click(cam, '[data-repeat-preset="custom"]', 27.58);
    await cam.until(27.6);
    await click(cam, '[data-repeat-day="2"]', 27.72);
    await click(cam, '[data-repeat-day="4"]', 27.83);
    await click(cam, "[data-session-save]", 28);
    await cam.until(28.05);
    await cam.move(640, 560, 28.9);
    await cam.boxes({ sport: "[data-session-block]" });
    await cam.until(29.25);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, 120);
    cam.mark("month");
    await cam.until(29.9);
    await cam.boxes({ again: ".fc-daygrid-event:has-text('Sport')" });
    await cam.until(30.2);
    // The year's marks come one by one in the editing: filmed without them, then taken whole.
    const marks = await page.addStyleTag({ content: ".vity-day-mark{visibility:hidden}" });
    await cam.until(30.25);
    await page.mouse.wheel(0, 120);
    cam.mark("year");
    await cam.until(30.75);
    await cam.boxes({ marks: ".vity-day-mark", months: ".fc-multimonth-month" });
    await cam.until(32.3);
    await marks.evaluate((e) => e.remove());
    await cam.wait(0.1);
    await cam.still("year");
    cam.save();
    return cam;
  },

  /** 32-37: asked to, the assistant finds the report its two hours. */
  async ai() {
    const cam = await set({
      at: on(11, "11:46:00"),
      arg: { extra: [["Appeler la banque", 12, "11:00", "12:00", { color: "teal" }], ...[11, 13, 15].map((d) => ["Sport", d, "12:30", "13:30", { color: "rose" }])], bank: false },
      storage: WEEK,
    });
    await cam.wait(0.2);
    await week(cam, 8.5);
    await cam.page.mouse.move(640, 790);
    cam.start("ai", 31.9);
    await cam.boxes({ chip: "[data-week-untimed]", days: "[data-agenda-track]" });
    await cam.until(35.93);
    await cam.page.evaluate(async () => {
      const { mockCall } = await import(window.studioMock);
      void mockCall("session_reschedule", { id: S.report.id, day: "2027-01-14", start: "09:00", end: "11:00" }).then(() => studio.emit("sessions-changed"));
    });
    await cam.until(36.2);
    cam.mark("placed");
    await cam.boxes({ blocks: "[data-session-block]" });
    await cam.until(37.3);
    cam.save();
    return cam;
  },

  /** 37-40: the app's own page about assistants, playing one of its examples. */
  async mcp() {
    const cam = await set({ at: on(11, "11:52:00"), storage: { "vity.sidebarOpen": "0" } });
    const { page } = cam;
    await cam.wait(0.2);
    await page.evaluate(() => {
      const made = (kind, id, title, day, start, end, at) => ({ kind, id, title, space_id: null, day, start, end, created_at: `2027-01-${at}` });
      studio.commands.mcp_status = () => ({
        command: "vity.exe", args: ["--mcp"], client: { name: "Claude", at: "2027-01-11T11:46:00" },
        activity: [made("session", S.report.id, "Finir le rapport", "2027-01-14", "09:00", "11:00", "11T11:46:20"), made("note", N.beta, "Retours de la bêta", null, null, null, "11T09:41:00")],
      });
      studio.emit("navigate", "mcp");
    });
    await cam.wait(1);
    await page.locator('[data-mcp-use="remind"]').click();
    // The example in view, whole.
    await page.locator("#mcp-use-panel").evaluate((el) => {
      while (el && !(el.scrollHeight > el.clientHeight + 40 && getComputedStyle(el).overflowY === "auto")) el = el.parentElement;
      el.scrollTop = 250;
    });
    // Its first words are already there when the film gets to it: its answer comes in time.
    await cam.wait(1.15);
    cam.crop = { x: 100, y: 118, width: 1080, height: 462, scale: 4 / 3 };
    cam.start("mcp", 36.9);
    await cam.boxes({ panel: "#mcp-use-panel", outs: "[data-mcp-out]", chat: "#mcp-use-panel > div:first-of-type", tabs: "[data-mcp-use]" });
    await cam.until(40.3);
    cam.save();
    return cam;
  },

  /** 40-42: a reminder, in its corner of the screen. */
  async reminder() {
    const cam = await set({ hash: "#reminder", width: 360, height: 176, scale: 8, at: on(12, "09:00:00") });
    await cam.wait(0.2);
    cam.start("reminder", 40.48);
    await due(cam, { message: "Appeler le plombier", fire_at: "2027-01-12T09:00", important: false });
    await cam.until(42.3);
    cam.save();
    return cam;
  },

  /** 42-44: an important one takes it all. */
  async important() {
    const cam = await set({ ...SCREEN, at: on(11, "11:30:00") });
    await cam.wait(0.2);
    cam.start("important", 41.98);
    await due(cam, { message: "Rendre le dossier", fire_at: "2027-01-11T11:30", important: true });
    await cam.until(42.2);
    await cam.boxes({ ring: ".vity-alert-ring", title: "h1", done: "[data-call-done]" });
    await cam.until(44.3);
    cam.save();
    return cam;
  },

  /** 47-49: done, stamped on the beat. */
  async done() {
    const cam = await set({ at: on(11, "11:26:40"), arg: { running: "10:00:00" }, storage: { "vity.sidebarOpen": "1" } });
    await cam.wait(1.2);
    cam.x = 1010;
    cam.y = 640;
    await cam.page.mouse.move(cam.x, cam.y);
    cam.near = { x: 272, y: 201, width: 968, height: 147, scale: 1.4 };
    cam.start("done", 47);
    await cam.boxes({ card: "[data-now-card]", done: "[data-now-done]" });
    await cam.until(47.2);
    await click(cam, "[data-now-done]", 47.93);
    await cam.until(49.8);
    cam.save();
    return cam;
  },

  /** 49.5-52: the week in review. */
  async review() {
    const cam = await set({ at: on(15, "17:40:00"), arg: { past: true, weekDone: true }, storage: { "vity.sidebarOpen": "0" } });
    await cam.wait(0.5);
    cam.start("review", 49.4);
    await cam.page.keyboard.press("Control+4");
    await cam.until(50.6);
    await cam.boxes({ figures: "main .grid.grid-cols-2 > *", days: "[data-review-day]", projects: "[data-review-project]" });
    await cam.until(52.3);
    cam.save();
    return cam;
  },
};

const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!process.argv.includes("--nobuild")) await buildApp();
const queue = Object.keys(scenes).filter((n) => !only.length || only.includes(n));
const bad = [];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let n; (n = queue.shift()); ) {
    const t = Date.now();
    await scenes[n]().then(
      (cam) => (console.log(`${n} in ${Math.round((Date.now() - t) / 1000)} s`), cam.close()),
      (e) => bad.push(`${n}: ${e.stack ?? e}`),
    );
  }
}));
if (bad.length) {
  console.error(bad.join("\n"));
  process.exit(1);
}
