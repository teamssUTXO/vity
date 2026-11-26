// End-to-end check against the real desktop app (Rust commands + WebView2 UI).
//
// 1. Start the app with remote debugging:
//      $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9222"; pnpm tauri dev
// 2. Run: node scripts/e2e.mjs [screenshot-dir]
//
// It talks to the WebView over the Chrome DevTools Protocol, calls every task command
// through the real Tauri bridge, drives the UI, and saves screenshots. It only touches
// tasks whose title starts with "e2e" and removes them at the end, so the dev database stays clean.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PORT = 9222;
const shotsDir = process.argv[2];

const targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json());
const page = targets.find((t) => t.type === "page" && t.url.startsWith("http"));
if (!page) throw new Error("No WebView page found: is the app running with remote debugging?");

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, fail) => {
  ws.onopen = ok;
  ws.onerror = fail;
});
let seq = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
};
const send = (method, params = {}) =>
  new Promise((ok) => {
    const id = ++seq;
    pending.set(id, ok);
    ws.send(JSON.stringify({ id, method, params }));
  });

async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) {
    throw new Error(r.result.exceptionDetails.exception?.description ?? JSON.stringify(r.result.exceptionDetails));
  }
  return r.result?.result?.value;
}
const invoke = (cmd, args = {}) =>
  evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  if (!ok) failures++;
}
async function shot(name) {
  if (!shotsDir) return;
  mkdirSync(shotsDir, { recursive: true });
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(shotsDir, `${name}.png`), Buffer.from(r.result.data, "base64"));
}
const center = (sel) =>
  evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
async function click(selector, text) {
  const ok = await evaluate(`(() => {
    const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
    const el = ${text ? `els.find((e) => e.textContent.trim() === ${JSON.stringify(text)})` : "els[0]"};
    if (!el) return false;
    el.click();
    return true;
  })()`);
  if (!ok) throw new Error(`Nothing to click: ${selector} ${text ?? ""}`);
  await sleep(400);
}

const D1 = "2099-01-05";
const D2 = "2099-01-06";
const created = [];
try {
  // ---- Commands through the real bridge
  const a = await invoke("task_create", { title: "e2e alpha", date: D1 });
  const b = await invoke("task_create", { title: "e2e beta", date: D1 });
  created.push(a.id, b.id);
  check("task_create returns a task with its page", a.title === "e2e alpha" && a.page_id > 0);

  let day = await invoke("tasks_range", { from: D1, to: D1 });
  check("tasks_range lists the day", day.map((t) => t.title).join() === "e2e alpha,e2e beta");

  await invoke("tasks_reorder", { date: D1, ids: [b.id, a.id] });
  day = await invoke("tasks_range", { from: D1, to: D1 });
  check("tasks_reorder changes the order", day[0].id === b.id);

  const done = await invoke("task_update", { id: a.id, patch: { done: true } });
  check("task_update checks a task", done.done === true && !!done.done_at);

  await invoke("task_update", { id: b.id, patch: { date: D2 } });
  check("task_update moves a task", (await invoke("tasks_range", { from: D2, to: D2 }))[0]?.id === b.id);

  const pid = await invoke("task_open", { id: a.id });
  const linked = await invoke("task_for_page", { pageId: pid });
  check("task_open / task_for_page link task and note", pid === a.page_id && linked?.id === a.id);

  await invoke("page_update", { id: pid, patch: { title: "e2e alpha renamed" } });
  check(
    "renaming the note renames the task",
    (await invoke("tasks_range", { from: D1, to: D1 }))[0]?.title === "e2e alpha renamed",
  );

  const was = await invoke("carry_over_get");
  check("carry_over_set false", (await invoke("carry_over_set", { enabled: false })) === false);
  check("carry_over_get reads it back", (await invoke("carry_over_get")) === false);
  await invoke("carry_over_set", { enabled: was });
  check("tasks_carry_over runs", typeof (await invoke("tasks_carry_over", { today: "2000-01-01" })) === "number");

  // ---- UI: Today, then the calendar
  await click('[data-nav="today"]');
  await shot("today");
  check(
    "title bar shows the date and time",
    /\d{1,2}:\d{2}:\d{2}/.test((await evaluate(`document.querySelector("header time")?.textContent`)) ?? ""),
  );
  await click('[data-nav="calendar"]');
  await click('[data-view="month"]');
  const hasGrid = await evaluate(`document.querySelectorAll("[data-day]").length`);
  check("calendar shows 42 days", hasGrid === 42, String(hasGrid));
  await shot("calendar");

  // ---- Calendar views: Ctrl + real mouse wheel zooms out to the year, then back in
  const viewNow = () => evaluate(`document.querySelector('[role=radio][aria-checked=true]')?.dataset.view`);
  const wheelAt = await center("[data-day]");
  const ratioBefore = await evaluate(`window.devicePixelRatio`);
  const wheel = async (deltaY) => {
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: wheelAt.x, y: wheelAt.y, deltaX: 0, deltaY, modifiers: 2 });
    await sleep(350);
  };
  await wheel(120);
  check("Ctrl + wheel down zooms out to the year", (await viewNow()) === "year");
  check("year view shows every day of the year", (await evaluate(`document.querySelectorAll("[data-day]").length`)) >= 365);
  await shot("calendar-year");
  await wheel(-120);
  await wheel(-120);
  check("Ctrl + wheel up zooms in to the week", (await viewNow()) === "week");
  check("week view shows 7 days", (await evaluate(`document.querySelectorAll("[data-day]").length`)) === 7);
  await wheel(-120);
  check("then to the work week (5 days)", (await evaluate(`document.querySelectorAll("[data-day]").length`)) === 5);
  await shot("calendar-workweek");
  check("Ctrl + wheel does not zoom the whole window", ratioBefore === (await evaluate(`window.devicePixelRatio`)));
  await click('[data-view="month"]');

  // ---- UI: add a task by typing, then drag it to another day in the calendar
  const today = await evaluate(`(() => { const d = new Date(); return d.toISOString().slice(0, 10) && [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"); })()`);
  const other = await evaluate(`(() => { const d = new Date(); d.setDate(d.getDate() + (d.getDate() > 20 ? -3 : 3)); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"); })()`);
  await click('[data-day="' + today + '"]');
  await click('[data-task-add="' + today + '"]');
  await evaluate(`(() => {
    const input = document.querySelector('[data-task-input="${today}"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(input, "e2e typed task");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  })()`);
  await sleep(600);
  let todays = await invoke("tasks_range", { from: today, to: today });
  const typed = todays.find((x) => x.title === "e2e typed task");
  check("typing in the add row creates a task", !!typed);
  if (typed) created.push(typed.id);
  await evaluate(`document.activeElement?.blur()`);
  await sleep(300);

  const from = await evaluate(`(() => {
    const el = [...document.querySelectorAll("[data-day] span[role=button]")].find((e) => e.textContent === "e2e typed task");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  const to = await center('[data-day="' + other + '"]');
  check("the new task shows in its calendar cell", !!from);
  if (from && to) {
    const mouse = (type, p, buttons) =>
      send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", buttons, clickCount: 1 });
    await mouse("mouseMoved", from, 0);
    await mouse("mousePressed", from, 1);
    for (let i = 1; i <= 12; i++) {
      await mouse("mouseMoved", { x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 }, 1);
      await sleep(16);
    }
    await mouse("mouseReleased", to, 0);
    await sleep(700);
    const moved = (await invoke("tasks_range", { from: other, to: other })).some((x) => x.id === typed?.id);
    check("dragging a task onto another day moves it", moved);
    await shot("calendar-after-drag");
  }
} finally {
  for (const id of created) {
    const page = await invoke("tasks_range", { from: "2000-01-01", to: "2099-12-31" }).then(
      (all) => all.find((t) => t.id === id)?.page_id,
    );
    await invoke("task_delete", { id }).catch(() => {});
    if (page) await invoke("trash_purge", { id: page }).catch(() => {});
  }
  const left = (await invoke("tasks_range", { from: "2000-01-01", to: "2099-12-31" })).filter((t) =>
    t.title.startsWith("e2e"),
  );
  check("cleanup leaves no test task", left.length === 0, JSON.stringify(left));
  ws.close();
}
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
