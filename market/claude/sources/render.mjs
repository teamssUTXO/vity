/**
 * Renders film.html, frame by frame.
 *   node render.mjs still out/ 12.5 13 …            a picture at each of these bars
 *   node render.mjs part <from> <to> out.mp4        frames [from, to), 60 a second
 *   --scale=1                                       1920 by 1080, to look at (4K without it)
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createReadStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { chromium } from "@playwright/test";

const HERE = import.meta.dirname, REPO = join(HERE, "../../..");
const scale = Number(process.argv.find((a) => a.startsWith("--scale="))?.slice(8) ?? 2);
const [mode, ...args] = process.argv.slice(2).filter((a) => !a.startsWith("--"));

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const server = createServer((q, r) => {
  const path = normalize(decodeURIComponent(q.url.split("?")[0]));
  const file = /^[\\/]node_modules/.test(path) ? join(REPO, path) : join(HERE, path);
  if (!existsSync(file)) return r.writeHead(404).end();
  r.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(r);
}).listen(0, "127.0.0.1");
await once(server, "listening");

const browser = await chromium.launch({ channel: "chrome", args: ["--ignore-gpu-blocklist"] });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
const page = await context.newPage();
page.on("console", (m) => m.type() === "error" && !/404/.test(m.text()) && console.error(m.text()));
page.on("pageerror", (e) => { console.error(e); process.exit(1); });
await page.goto(`http://127.0.0.1:${server.address().port}/film.html?scale=${scale}`);
await page.evaluate(() => window.READY);
const cdp = await context.newCDPSession(page);
await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: scale, mobile: false });
const shoot = async (t, format) => {
  const n = await page.evaluate((s) => window.draw(s), t);
  const { data } = await cdp.send("Page.captureScreenshot", { ...format, optimizeForSpeed: true });
  return [Buffer.from(data, "base64"), n];
};
const JPEG = { format: "jpeg", quality: 98 };
if (mode === "still") {
  const [dir, ...bars] = args;
  mkdirSync(dir, { recursive: true });
  for (const b of bars) {
    const t = Date.now(), f = Math.round((Number(b) * 1.92 + 0.013) * 60), [data, n] = await shoot(f / 60, JPEG);
    writeFileSync(join(dir, `${Number(b).toFixed(3).padStart(6, "0")}.jpg`), data);
    console.log(b, `${n} instants`, `${Date.now() - t} ms`);
  }
} else {
  const [from, to] = args.map(Number);
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", "60", "-c:v", "mjpeg", "-i", "-", "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709:flags=lanczos+accurate_rnd+full_chroma_int+full_chroma_inp,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "12", "-threads", "3", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", args[2]], { stdio: ["pipe", "inherit", "inherit"] });
  for (let f = from; f < to; f++) if (!ff.stdin.write((await shoot(f / 60, JPEG))[0])) await once(ff.stdin, "drain");
  ff.stdin.end();
  const [code] = await once(ff, "close");
  if (code) process.exitCode = code;
}
await browser.close();
server.close();
