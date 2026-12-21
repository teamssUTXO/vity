/**
 * Renders film.html, frame by frame.
 *   node render.mjs still 12.5 out.jpg [more bars and files…]   one picture at a bar
 *   node render.mjs part <from> <to> out.mp4                    frames [from, to) at 60 fps
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const here = import.meta.dirname;
writeFileSync(join(here, "shots/reel.js"), `window.REEL=${readFileSync(join(here, "shots/reel.json"), "utf8")}`);
const [mode, ...args] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on("pageerror", (e) => { console.error(e); process.exit(1); });
await page.goto(pathToFileURL(join(here, "film.html")).href);
await page.evaluate(() => window.READY);
const cdp = await page.context().newCDPSession(page);
const shoot = async (t) => {
  await page.evaluate((s) => window.draw(s), t);
  const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 96, optimizeForSpeed: true });
  return Buffer.from(data, "base64");
};
if (mode === "still") for (let i = 0; i < args.length; i += 2) writeFileSync(args[i + 1], await shoot(Number(args[i]) * 1.92 + 0.013));
else {
  const [from, to] = args.map(Number);
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", "60", "-c:v", "mjpeg", "-i", "-", "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-threads", "2", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", args[2]], { stdio: ["pipe", "inherit", "inherit"] });
  for (let f = from; f < to; f++) if (!ff.stdin.write(await shoot(f / 60))) await once(ff.stdin, "drain");
  ff.stdin.end();
  const [code] = await once(ff, "close");
  if (code) process.exitCode = code;
}
await browser.close();
