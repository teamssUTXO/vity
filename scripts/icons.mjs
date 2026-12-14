// Draws vity's icon files from src-tauri/icons/app-icon.svg: `node scripts/icons.mjs`.
//
// The icon is a few rounded rectangles, so each size is drawn here rather than shrunk from
// one big picture: every edge is moved to the nearest whole pixel first, so the bars stay
// sharp lines even at 16 px. icon.ico holds a picture for every size Windows asks for:
// small icons (16 px a scale), the taskbar's (24 px a scale), big icons (32 px a scale),
// at 100 % to 300 %. icon.icns (macOS) is left as it is.
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";

const DIR = new URL("../src-tauri/icons/", import.meta.url);
const ICO = [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 128, 256];
const PNG = {
  "32x32.png": 32,
  "64x64.png": 64,
  "128x128.png": 128,
  "128x128@2x.png": 256,
  "icon.png": 512,
  "Square30x30Logo.png": 30,
  "Square44x44Logo.png": 44,
  "Square71x71Logo.png": 71,
  "Square89x89Logo.png": 89,
  "Square107x107Logo.png": 107,
  "Square142x142Logo.png": 142,
  "Square150x150Logo.png": 150,
  "Square284x284Logo.png": 284,
  "Square310x310Logo.png": 310,
  "StoreLogo.png": 50,
};

/** The SVG's rectangles, in its own units; anything else in it is refused. */
function readSvg(text) {
  const box = Number(/viewBox="0 0 (\d+) \1"/.exec(text)?.[1]);
  if (!box) throw new Error("app-icon.svg: expected a square viewBox");
  const shapes = [...text.matchAll(/<(\w+)([^>]*)\/>/g)].map(([, tag, attrs]) => {
    if (tag !== "rect") throw new Error(`app-icon.svg: only <rect> is drawn here, not <${tag}>`);
    const a = Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
    const hex = /^#([0-9a-f]{6})$/i.exec(a.fill)?.[1];
    if (!hex) throw new Error(`app-icon.svg: fill ${a.fill} is not #rrggbb`);
    const [x, y, w, h, r] = [a.x, a.y, a.width, a.height, a.rx ?? "0"].map(Number);
    return { x, y, w, h, r, rgb: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) };
  });
  return { box, shapes };
}

/**
 * A shape's start and end along one axis at `size` px, on whole pixels: a shape centred in
 * the icon stays centred; any other keeps its start and its length, so bars of one
 * thickness stay of one thickness. At least a pixel.
 */
function snap(start, length, box, size) {
  const k = size / box;
  const a = Math.round(start * k);
  return [a, start * 2 + length === box ? size - a : a + Math.max(1, Math.round(length * k))];
}

/** RGBA pixels of the icon at `size` px, each edge on a whole pixel, 16×16 samples a pixel. */
function draw({ box, shapes }, size) {
  const snapped = shapes.map((s) => {
    const [x0, x1] = snap(s.x, s.w, box, size);
    const [y0, y1] = snap(s.y, s.h, box, size);
    // A pill stays a pill.
    return { x0, y0, x1, y1, r: Math.min((s.r * size) / box, (x1 - x0) / 2, (y1 - y0) / 2), rgb: s.rgb };
  });
  const N = 16;
  const out = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let [r, g, b, a] = [0, 0, 0, 0]; // premultiplied
      for (const s of snapped) {
        const cover = coverage(s, px, py, N);
        if (!cover) continue;
        r = s.rgb[0] * cover + r * (1 - cover);
        g = s.rgb[1] * cover + g * (1 - cover);
        b = s.rgb[2] * cover + b * (1 - cover);
        a = cover + a * (1 - cover);
      }
      const o = (py * size + px) * 4;
      if (a > 0) [out[o], out[o + 1], out[o + 2]] = [r / a, g / a, b / a].map(Math.round);
      out[o + 3] = Math.round(a * 255);
    }
  }
  return out;
}

/** How much of pixel (px, py) a rounded rectangle covers, from 0 to 1. */
function coverage(s, px, py, n) {
  if (px + 1 <= s.x0 || px >= s.x1 || py + 1 <= s.y0 || py >= s.y1) return 0;
  const inside = (x, y) => {
    // Distance past the corner's circle, in the corner squares only.
    const dx = Math.max(s.x0 + s.r - x, x - (s.x1 - s.r), 0);
    const dy = Math.max(s.y0 + s.r - y, y - (s.y1 - s.r), 0);
    return dx * dx + dy * dy <= s.r * s.r;
  };
  // Away from the corners, a pixel between whole-pixel edges is fully in.
  if (inside(px, py) && inside(px + 1, py) && inside(px, py + 1) && inside(px + 1, py + 1)) return 1;
  let hit = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (inside(px + (i + 0.5) / n, py + (j + 0.5) / n)) hit++;
  return hit / (n * n);
}

function png(size, rgba) {
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(rows, y * (size * 4 + 1) + 1);
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length);
    head.write(type, 4, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** An .ico of PNG pictures, smallest first. */
function ico(pictures) {
  const head = Buffer.alloc(6 + 16 * pictures.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  let offset = head.length;
  pictures.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head[e] = head[e + 1] = size >= 256 ? 0 : size;
    head.writeUInt16LE(1, e + 4); // planes
    head.writeUInt16LE(32, e + 6); // bits a pixel
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pictures.map((p) => p.data)]);
}

const svg = readSvg(readFileSync(new URL("app-icon.svg", DIR), "utf8"));
const at = (size) => png(size, draw(svg, size));
writeFileSync(new URL("icon.ico", DIR), ico(ICO.map((size) => ({ size, data: at(size) }))));
for (const [name, size] of Object.entries(PNG)) writeFileSync(new URL(name, DIR), at(size));
console.log(`icon.ico (${ICO.join(", ")} px) and ${Object.keys(PNG).length} PNGs written in src-tauri/icons`);
