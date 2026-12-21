/**
 * Films the app's real interface at 60 pictures a second, whatever time each picture
 * takes: see studio.page.js. No window opens: Chrome runs unseen, on made-up data.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { chromium } from "@playwright/test";
import { build } from "vite";

const HERE = import.meta.dirname;
const REPO = join(HERE, "../../..");
const APP = join(HERE, "set");
export const SHOTS = join(HERE, "shots");
/** A bar of the music, and where its first beat falls (seconds). */
export const BAR = 1.92;
export const OFFSET = 0.013;
export const FPS = 60;
/** The film's picture at a bar. */
export const frameAt = (bar) => Math.round((bar * BAR + OFFSET) * FPS);

/** Builds the frontend as `pnpm dev` serves it, with its in-memory backend. */
export async function buildApp() {
  process.env.NODE_ENV = "development";
  await build({ root: REPO, mode: "development", logLevel: "error", build: { outDir: APP, emptyOutDir: true } });
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml" };
const page$ = readFileSync(join(HERE, "studio.page.js"), "utf8");

/**
 * A window of the app, ready to film: `hash` picks which one ("" the app itself, "#alert",
 * "#bar", "#reminder"), `at` the time it is there, `setup` runs in the page to give it its data.
 */
export async function open({ hash = "", width = 1280, height = 800, scale = 3, at, setup, arg, commands, storage = {} }) {
  const browser = await chromium.launch({ channel: "chrome", args: ["--disable-lcd-text"] });
  const context = await browser.newContext({ viewport: { width, height }, locale: "fr-FR", timezoneId: "Europe/Paris" });
  await context.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    const file = join(APP, path === "/" ? "index.html" : path);
    return existsSync(file) ? route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? "application/octet-stream" }) : route.fulfill({ status: 404 });
  });
  const label = hash === "#alert" ? "alert-0" : hash === "#bar" ? "bar" : hash === "#reminder" ? "reminder" : "main";
  const mock = readdirSync(join(APP, "assets")).find((f) => /^mock-.*\.js$/.test(f));
  await context.addInitScript(`window.studioMock="/assets/${mock}";(${page$.trim().replace(/;$/, "").replace(/^\/\*\*[\s\S]*?\*\/\s*/, "")})(${JSON.stringify({ start: at, label })});
    for (const [k, v] of Object.entries(${JSON.stringify(storage)})) localStorage.setItem(k, v);`);
  if (commands) await context.addInitScript(`Object.assign(studio.commands, (${commands})())`);
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  page.on("pageerror", (e) => console.error(`[${label}]`, e.message));
  page.on("console", (m) => m.type() === "error" && console.error(`[${label}]`, m.text()));
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 });
  if (hash) await cdp.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  await page.goto(`http://vity.test/${hash}`);
  // The app waits for its backend while the scene's data goes in.
  await page.evaluate(async ([fn, a]) => {
    const { mockCall } = await import(window.studioMock);
    const from = studio.now;
    if (fn) await (0, eval)(`(${fn})`)(mockCall, a);
    studio.at(from);
    studio.open();
  }, [setup ? String(setup) : null, arg]);
  await page.addStyleTag({ content: "*{caret-animation:manual!important}.caret-off *{caret-color:transparent!important}" });
  await page.evaluate(() => studio.settle());
  return new Camera(browser, page, cdp);
}

/** Takes a picture of each `data-prop` of props.html: what the film shows that is not the app. */
export async function props() {
  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ deviceScaleFactor: 3, viewport: { width: 1480, height: 900 } });
  await context.route("**/*", (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    const file = path.startsWith("/node_modules/") ? join(REPO, path) : join(HERE, path);
    return existsSync(file) ? route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] }) : route.fulfill({ status: 404 });
  });
  const page = await context.newPage();
  await page.goto("http://vity.test/props.html");
  await page.evaluate(() => document.fonts.ready);
  mkdirSync(join(SHOTS, "props"), { recursive: true });
  const sizes = {};
  for (const el of await page.locator("[data-prop]").all()) {
    const name = await el.getAttribute("data-prop");
    await el.screenshot({ path: join(SHOTS, "props", `${name}.png`), omitBackground: true });
    const b = await el.boundingBox();
    sizes[name] = [b.width, b.height];
  }
  writeFileSync(join(SHOTS, "props.json"), JSON.stringify(sizes));
  return browser;
}

export class Camera {
  x = 900;
  y = 640;
  down = false;
  /** The clip being filmed. */
  clip = null;
  /** An element whose place is kept with each picture. */
  track = "";
  /** The only part of the window to film: { x, y, width, height, scale }. */
  crop = null;
  /** A part of the window also filmed, from closer. */
  near = null;
  constructor(browser, page, cdp) {
    Object.assign(this, { browser, page, cdp });
  }
  close() {
    return this.browser.close();
  }
  /** Lets time pass without filming. */
  async wait(seconds) {
    for (let i = 0; i < seconds * FPS; i++) await this.page.evaluate((ms) => studio.pass(ms), 1000 / FPS);
  }
  /** From now on every picture goes into this clip, the first one at this bar of the film. */
  start(name, bar) {
    mkdirSync(join(SHOTS, name), { recursive: true });
    for (const f of readdirSync(join(SHOTS, name))) rmSync(join(SHOTS, name, f));
    this.clip = { name, first: frameAt(bar), frames: [], marks: {}, boxes: {}, near: [], seen: new Map() };
  }
  get frame() {
    return this.clip.first + this.clip.frames.length;
  }
  mark(name) {
    this.clip.marks[name] = this.frame;
  }
  /** Remembers where these elements are now, for the editing. */
  async boxes(selectors) {
    for (const [name, sel] of Object.entries(selectors)) {
      const list = await this.page.locator(sel).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 100) / 100); }));
      this.clip.boxes[name] = list;
    }
  }
  /** Films until this bar while the clock runs ahead, `seconds` in all, gathering speed then slowing down. */
  async lapse(seconds, bar) {
    const from = this.frame, n = frameAt(bar) - from;
    const ease = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
    for (let i = 1; i <= n; i++) {
      await this.page.evaluate((ms) => studio.at(studio.now + ms), (ease(i / n) - ease((i - 1) / n)) * seconds * 1000);
      await this.roll();
    }
  }
  async shot(clip = this.crop) {
    return (await this.cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, ...(clip && { clip }) })).data;
  }
  /** A picture apart from the clip. */
  async still(name) {
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await this.shot(), "base64"));
  }
  /** One picture of the film: 1/60 s passes, then the shutter. */
  async roll() {
    await this.page.evaluate((ms) => studio.pass(ms), 1000 / FPS);
    const { clip } = this;
    const f = this.keep(await this.shot(), "");
    if (this.near) clip.near.push(this.keep(await this.shot(this.near), "n"));
    const seen = [f, Math.round(this.x * 100) / 100, Math.round(this.y * 100) / 100, this.down ? 1 : 0];
    if (this.track) {
      seen.push(await this.page.evaluate((sel) => {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        return r ? [r.x, r.y, r.width, r.height] : null;
      }, this.track));
    }
    clip.frames.push(seen);
  }
  /** Saves a picture; one like another already taken is kept once. */
  keep(data, kind) {
    const { clip } = this, key = kind + createHash("md5").update(data).digest("hex");
    if (!clip.seen.has(key)) {
      const f = `${clip.name}/${String(clip.frames.length).padStart(4, "0")}${kind}.png`;
      writeFileSync(join(SHOTS, f), Buffer.from(data, "base64"));
      clip.seen.set(key, f);
    }
    return clip.seen.get(key);
  }
  /** Films until this bar. */
  async until(bar) {
    while (this.frame < frameAt(bar)) await this.roll();
  }
  /** Moves the pointer there, to arrive at this bar, by a slight arc. */
  async move(x, y, bar, bend = 0.06) {
    const [x0, y0] = [this.x, this.y];
    const from = this.frame, n = Math.max(1, frameAt(bar) - from);
    const [nx, ny] = [-(y - y0) * bend, (x - x0) * bend];
    for (let i = 1; i <= n; i++) {
      const p = i / n;
      // Least jerk: how a hand moves.
      const e = p * p * p * (10 + p * (6 * p - 15));
      const arc = Math.sin(Math.PI * e);
      this.x = x0 + (x - x0) * e + nx * arc;
      this.y = y0 + (y - y0) * e + ny * arc;
      await this.page.mouse.move(this.x, this.y);
      await this.roll();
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
  /** Types a text, a letter every `every` pictures. */
  async type(text, every = 4) {
    for (const c of text) {
      if (c === "\n") await this.page.keyboard.press("Enter");
      else await this.page.keyboard.type(c);
      await this.page.evaluate(() => studio.typed());
      for (let i = 0; i < every; i++) await this.roll();
    }
  }
  async key(k) {
    await this.page.keyboard.press(k);
    await this.page.evaluate(() => studio.typed());
  }
  /** Saves the clip's reel: its first picture's place in the film, its pictures, its marks. */
  save() {
    const { name, first, frames, marks, boxes, near } = this.clip;
    writeFileSync(join(SHOTS, `${name}.json`), JSON.stringify({ first, marks, boxes, frames, near }));
    console.log(`${name}: ${frames.length} pictures, ${this.clip.seen.size} different`);
    this.clip = null;
  }
}
