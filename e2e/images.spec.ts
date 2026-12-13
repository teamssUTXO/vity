import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { imagePlan, imageSize, KEEP_BYTES } from "../src/lib/imageEncode";

// What vity reads from an image file's first bytes, and what it then does with it: no app needed.

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const be16 = (n: number) => [n >> 8, n & 0xff];
const be32 = (n: number) => [...be16(n >>> 16), ...be16(n & 0xffff)];
const le16 = (n: number) => [n & 0xff, n >> 8];
const le24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, n >> 16];

test("an image's format and size are read from its header", () => {
  const png = bytes([0x89], "PNG\r\n\x1a\n", be32(13), "IHDR", be32(4000), be32(3000), [8, 6, 0, 0, 0]);
  expect(imageSize(png)).toEqual({ kind: "png", width: 4000, height: 3000 });

  // A JPEG names its size after its other segments (here JFIF, then EXIF data).
  const jfif = [0xff, 0xe0, ...be16(16), ..."JFIF\0".split("").map((c) => c.charCodeAt(0)), 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const exif = [0xff, 0xe1, ...be16(40), ...new Array(38).fill(0x45)];
  const jpeg = bytes([0xff, 0xd8], jfif, exif, [0xff, 0xc0], be16(17), [8], be16(2448), be16(3264), new Array(12).fill(0));
  expect(imageSize(jpeg)).toEqual({ kind: "jpeg", width: 3264, height: 2448 });

  const gif = bytes("GIF89a", le16(640), le16(480), [0, 0, 0]);
  expect(imageSize(gif)).toEqual({ kind: "gif", width: 640, height: 480 });

  const riff = (chunk: string, data: number[]) => bytes("RIFF", be32(0), "WEBP", chunk, be32(0), data);
  expect(imageSize(riff("VP8X", [0x10, 0, 0, 0, ...le24(2999), ...le24(1999)]))).toEqual({ kind: "webp", width: 3000, height: 2000 });
  expect(imageSize(riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(1920), ...le16(1080)]))).toEqual({ kind: "webp", width: 1920, height: 1080 });
  const lossless = (1023 & 0x3fff) | ((767 & 0x3fff) << 14);
  expect(imageSize(riff("VP8L", [0x2f, lossless & 0xff, (lossless >> 8) & 0xff, (lossless >> 16) & 0xff, lossless >>> 24]))).toEqual({
    kind: "webp",
    width: 1024,
    height: 768,
  });

  expect(imageSize(bytes("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
  expect(imageSize(bytes([0xff, 0xd8, 0x00, 0x00]))).toBeNull();
});

test("an image light enough is kept as it came; a heavy or big one goes to WebP, its longest side at 2000 px", () => {
  const size = (kind: "png" | "jpeg" | "webp" | "gif", width: number, height: number) => ({ kind, width, height });
  expect(imagePlan(size("png", 1200, 800), 200_000)).toEqual({ keep: true });
  expect(imagePlan(size("webp", 2000, 1500), KEEP_BYTES)).toEqual({ keep: true });
  expect(imagePlan(size("png", 1200, 800), KEEP_BYTES + 1)).toEqual({ keep: false });
  expect(imagePlan(size("jpeg", 4000, 3000), 1_000_000)).toEqual({ keep: false, resizeWidth: 2000 });
  expect(imagePlan(size("jpeg", 3000, 4000), 250_000)).toEqual({ keep: false, resizeHeight: 2000 });
  // A GIF may move: never encoded again.
  expect(imagePlan(size("gif", 4000, 4000), 9_000_000)).toEqual({ keep: true });
  // A format only the browser reads (BMP, AVIF…): encoded, scaled once its size is known.
  expect(imagePlan(null, 50_000)).toEqual({ keep: false });
});

test("the main window leaves files dropped from the system to the page, so a note takes them", () => {
  const conf = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"));
  const main = conf.app.windows.find((w: { label: string }) => w.label === "main");
  // On by default, Tauri's own drop takes the files: the page never sees them. A test
  // in the page cannot tell, its events are made there.
  expect(main.dragDropEnabled).toBe(false);
});
