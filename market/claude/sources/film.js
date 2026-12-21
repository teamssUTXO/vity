/**
 * The film, as a function of time: `draw(t)` shows the second t, whatever came before, so
 * frames can be made in any order. Positions are in bars of the music (125 BPM, 4 beats).
 */
import { Stage, W, H, rgb } from "./stage.js";

const BAR = 1.92, OFFSET = 0.013, FPS = 60;
window.DURATION = 110.6;

const INK = "#0a0a0a", WHITE = "#ffffff", PAPER = "#f7f7f5", MIST = "#ebebee";
/** Each task of the opening has its colour, the one of its space in the app. */
const INDIGO = "#4f46e5", TEAL = "#0d9488", ROSE = "#e11d48", ORANGE = "#ea580c", YELLOW = "#fbbf24", GREEN = "#15803d";

const st = new Stage(document.querySelector("canvas"), Number(new URLSearchParams(location.search).get("scale") ?? 2));

// ---- Movement -----------------------------------------------------------------------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, p) => (Array.isArray(a) ? a.map((v, i) => mix(v, b[i], p)) : a + (b - a) * p);
/** As a hand moves: leaves gently, arrives gently. */
const hand = (p) => ((p = clamp(p)), p * p * p * (10 + p * (6 * p - 15)));
const out = (p) => 1 - (1 - clamp(p)) ** 4;
const inn = (p) => clamp(p) ** 3;
/** How far from one bar to another. */
const pr = (b, from, to, ease = hand) => ease(clamp((b - from) / (to - from)));
/** A spring let go at a bar: 0, then 1, a little past it, 1. */
const spring = (b, from, hz = 2.2, damp = 0.62) => {
  const t = (b - from) * BAR;
  if (t <= 0) return 0;
  const w = 2 * Math.PI * hz, d = w * Math.sqrt(1 - damp * damp);
  return 1 - Math.exp(-damp * w * t) * (Math.cos(d * t) + ((damp * w) / d) * Math.sin(d * t));
};
/** A value that glides to the next ones, [bar it leaves, value, bars it takes]: moves may overlap. */
const glide = (b, first, ...moves) => {
  let v = first, was = first;
  for (const [at, to, dur = 0.6, ease = hand] of moves) {
    const p = pr(b, at, at + dur, ease);
    v = Array.isArray(v) ? v.map((x, i) => x + (to[i] - was[i]) * p) : v + (to - was) * p;
    was = to;
  }
  return v;
};
/** A blow: 0, then 1 two frames after a bar, then nothing, in about `len` bars. */
const flash = (b, at, len = 0.3) => (b < at ? 0 : Math.min(1, (b - at) / 0.017) * Math.exp((-4 * (b - at)) / len));
/** The shake something heavy gives as it lands. */
const shake = (b, at, amp) => {
  const t = (b - at) * BAR;
  if (t < 0 || t > 0.7) return [0, 0];
  const e = amp * Math.exp(-9 * t);
  return [e * Math.sin(t * 74), e * Math.sin(t * 61 + 1.1)];
};
/** A fixed die: the same throw in every frame. */
const die = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/** To and fro between two walls. */
const bounce = (x, lo, hi) => {
  const n = hi - lo, m = (((x - lo) % (2 * n)) + 2 * n) % (2 * n);
  return lo + (m > n ? 2 * n - m : m);
};

// ---- Pictures -----------------------------------------------------------------------
const reels = {}, SIZE = { call: [1440, 810], important: [1440, 810], note: [900, 660], find: [900, 660], bar: [360, 40], reminder: [360, 176], mcp: [1080, 462] };
let props = {};
const files = new Map(), missing = new Set(), waiting = new Map();
let tick = 0;
function pic(file) {
  const p = files.get(file);
  if (p) p.used = tick;
  else missing.add(file);
  return p ?? null;
}
const read = (file) => {
  if (!waiting.has(file)) waiting.set(file, fetch(`shots/${file}`).then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: "premultiply" })));
  return waiting.get(file);
};
/** The oldest pictures of the app leave their place to the new ones. */
const KEEP = 16;
async function develop(file) {
  const bitmap = await read(file);
  waiting.delete(file);
  let old = null;
  if (/\d{4}n?\.png$/.test(file)) {
    const film = [...files].filter(([f]) => /\d{4}n?\.png$/.test(f));
    if (film.length >= KEEP) {
      const [name, p] = film.filter(([, p]) => p.used < tick).sort((a, b) => a[1].used - b[1].used)[0] ?? [];
      if (p) (files.delete(name), (old = p));
    }
  }
  files.set(file, { ...st.texture(bitmap, old), used: tick });
  bitmap.close();
}
const logo = (name) => `logo:${name}`;

/** The picture of a clip at a bar: [file, pointer x, y, pressed, tracked box], and its number. */
function cut(clip, b) {
  const r = reels[clip], f = (b * BAR + OFFSET) * FPS - r.first, i = clamp(Math.round(f), 0, r.frames.length - 1);
  return { i, f, shot: r.frames[i], near: r.near?.[i] };
}
const marks = (clip) => Object.entries(reels[clip].marks).map(([k, f]) => [k, (f / FPS - OFFSET) / BAR]);

// ---- Sets ---------------------------------------------------------------------------
/** A colour from edge to edge, the logo's two lines drifting in it, huge. They set off again every 16 bars: a scene that crosses one says which side it is on. */
function field(color, bar, { since = 0, until = 99, ...o } = {}) {
  const b = clamp(bar, since, until - 0.001);
  const [r, g, bl] = rgb(color), light = r + g + bl > 2.2;
  const to = (k) => [r, g, bl].map((v) => clamp(v * k)).concat(1);
  st.fade(0, 0, W, H, light ? to(1) : to(1.09), light ? to(0.965) : to(0.9), 80, o);
  const c = light ? INK : WHITE, a = (light ? 0.022 : 0.055) * (o.a ?? 1);
  st.at({ x: W / 2, y: H / 2, rz: -16 }, () => {
    st.box(-1500 + 46 * (b % 16), -470, 1900, 300, c, { r: 150, a });
    st.box(-700 - 38 * (b % 16), 70, 1080, 300, c, { r: 150, a });
  });
}
/** Looks at the point `at` of what `fn` draws, brought to `to` on the screen. */
const look = ({ to = [W / 2, H / 2], at = [0, 0], zoom = 1, ...turn }, fn) =>
  st.at({ x: to[0], y: to[1], s: zoom, ...turn }, () => st.at({ x: -at[0], y: -at[1] }, fn));

/** A thin slab with its shadow, (0, 0) its corner. */
function slab(w, h, r, { depth = 9, color = "#cfcfd6", far = 1, a = 1 } = {}) {
  st.at({ y: 50 * far, z: -70 * far }, () => st.shadow(16, 16, w - 32, h - 32, r, 44 * far, { a: 0.36 * a }));
  st.shadow(0, 5, w, h, r, 11, { a: 0.16 * a });
  for (let z = -depth; z < 0; z += 3) st.at({ z }, () => st.box(0, 0, w, h, color, { r }));
}
const ARROW = "M0 0V21.5L5.2 16.9 8.6 24.6 12.4 22.9 9.1 15.4H16Z";
let arrow;
/** The pointer, its tip at (x, y). */
const pointer = (x, y, s = 1, down = 0) =>
  st.at({ x, y, s: s * (1 - 0.13 * down) }, () => {
    st.pic(arrow.dark, -8, -4, 32, 40, { a: 0.3, blur: 2.5 });
    st.pic(arrow.pic, -8, -8, 32, 40, { bias: -1 });
  });
/** The pointer of a clip, and the wave of each of its presses. */
function hands(clip, b, s = 1.35) {
  const r = reels[clip], { f } = cut(clip, b), last = r.frames.length - 1;
  const i = clamp(Math.floor(f), 0, last), j = Math.min(last, i + 1), p = clamp(f - i);
  const [, x0, y0, d0] = r.frames[i], [, x1, y1, d1] = r.frames[j];
  for (const [name, at] of marks(clip)) {
    if (!/^(click|grab|card|drop)/.test(name)) continue;
    const t = ((b - at) * BAR) / 0.5;
    if (t < 0 || t > 1) continue;
    const [, x, y] = r.frames[clamp(Math.round(r.marks[name] - r.first), 0, last)];
    st.ring(x, y, 5 + 34 * out(t), 3.2 * (1 - t) + 0.4, INK, { a: 0.4 * (1 - t) });
  }
  pointer(mix(x0, x1, p), mix(y0, y1, p), s, mix(d0, d1, p));
}
/** The app's window in its own pixels, (0, 0) its corner; `over` draws on it. */
function app(clip, b, { r = 11, far = 1, hold, mouse = false, dim = 0 } = {}, over) {
  const [w, h] = SIZE[clip] ?? [1280, 800];
  slab(w, h, r, { far });
  st.pic(pic(cut(clip, hold ?? b).shot[0]), 0, 0, w, h, { r, edge: [[0, 0, 0, 0.14], 1] });
  if (dim) st.box(0, 0, w, h, INK, { r, a: dim });
  over?.();
  if (mouse) hands(clip, b);
}
/** A piece of a clip's picture, [x, y, w, h] in app pixels: at its own place in the app, or `to` another. */
function piece(clip, b, [x, y, w, h], { to = [x, y], ...o } = {}) {
  const p = pic(cut(clip, b).shot[0]), k = p ? p.w / (SIZE[clip] ?? [1280, 800])[0] : 1;
  st.pic(p, ...to, w, h, { ...o, crop: [x * k, y * k, w * k, h * k] });
}
/** The frame of a screen of 1440 by 810, (0, 0) its corner. */
const screen = () => slab(1440 + 36, 810 + 36, 34, { depth: 24, color: "#27272a", far: 1.4 });
/** A rounded wave going out from a point. */
const wave = (x, y, b, at, { from = 20, to = 260, len = 0.5, width = 10, color = WHITE, a = 0.8 } = {}) => {
  const t = (b - at) / len;
  if (t < 0 || t > 1) return;
  st.ring(x, y, mix(from, to, out(t)), width * (1 - t) + 0.3, color, { a: a * (1 - t) });
};
/** Short strokes thrown around a point, all at once. */
function burst(x, y, b, at, { n = 14, from = 60, to = 300, width = 9, color = WHITE, len = 0.42, turn = 0 } = {}) {
  const t = (b - at) / len;
  if (t < 0 || t > 1) return;
  for (let i = 0; i < n; i++) {
    const far = i % 2 ? mix(from, to, 0.68) : to, head = mix(from, far, out(t)), tail = mix(from, far, hand(t));
    st.at({ x, y, rz: turn + (i / n) * 360 }, () => st.box(tail, -width / 2, head - tail + width, width, color, { r: width / 2, a: 1 - t ** 4 }));
  }
}
/** A line along a path (`path(u)`, u from 0 to 1), `run(u)` lighting it here and there. */
function wire(path, { n = 44, upto = 1, width = 4, color, light, run = () => 0 }) {
  let [x0, y0] = path(0);
  for (let i = 1; i <= n && i / n <= upto + 1e-6; i++) {
    const u = i / n, [x, y] = path(u), d = Math.hypot(x - x0, y - y0), on = clamp(run(u)), w = width * (1 + 0.9 * on);
    const [r, g, bl] = mix(rgb(color).slice(0, 3), rgb(light ?? color).slice(0, 3), on);
    st.at({ x: (x + x0) / 2, y: (y + y0) / 2, rz: (Math.atan2(y - y0, x - x0) * 180) / Math.PI }, () => st.box(-d / 2 - w / 2, -w / 2, d + w, w, [r, g, bl, 1], { r: w / 2 }));
    [x0, y0] = [x, y];
  }
}
/** A light that runs along a wire, `k` of them. */
const running = (b, { speed = 0.8, k = 1, from = 0, len = 0.16 } = {}) => (u) => {
  const p = ((((u - b * speed - from) * k) % 1) + 1) % 1;
  return p > 1 - len ? (p - 1 + len) / len : 0;
};

// ---- Words --------------------------------------------------------------------------
/** A line whose words rise one by one on the sixteenths, and leave upwards. */
function say(b, text, from, to, x, y, px, color, { align = 0, step = 1 / 16, ...o } = {}) {
  if (b < from || b > to + 0.4) return;
  const words = text.split(" "), left = x - st.width(text, px, o) * align;
  words.forEach((w, i) => {
    const p = spring(b, from + i * step, 2.1, 0.72), q = pr(b, to + i * 0.012, to + i * 0.012 + 0.2, inn);
    if (p <= 0 || q >= 1) return;
    const dx = i ? st.width(`${words.slice(0, i).join(" ")} `, px, o) : 0;
    st.text(w, left + dx, y + (1 - p) * px * 1.15 - q * px * 1.25, px, color, { ...o, a: (o.a ?? 1) * clamp(p * 4), clip: [y - px * 1.02, y + px * 0.34] });
  });
}

// ---- The logo -----------------------------------------------------------------------
/** The icon, `s` wide around (0, 0). `hands` 1: its two lines are a clock's hands, at `turn` turns before ten. */
function icon(s, { hands = 0, turn = 0, square = INK, ink = WHITE, lines = 1 } = {}) {
  if (square) st.box(-s / 2, -s / 2, s, s, square, { r: 0.232 * s });
  const u = s / 896;
  const line = (x, y, len, angle, reach) => {
    // From a line of the note to a hand of the clock, turning about its end.
    const cx = mix(x + len / 2, 0, hands), cy = mix(y, 0, hands);
    st.at({ x: cx * u, y: cy * u, rz: angle * hands }, () => {
      const l = mix(len, reach, hands) * lines, x0 = mix(-len / 2, -38, hands);
      st.box(x0 * u, -38 * u, l * u, 76 * u, ink, { r: 38 * u, a: clamp(lines * 3) });
    });
  };
  line(-240, -122, 480, -90 - turn * 360, 330);
  line(-240, 74, 272, -150 - turn * 30, 235);
}

// ---- 1. Later (0-8) -----------------------------------------------------------------
const TASKS = ["Écrire la page d'accueil", "Appeler la banque", "Finir le rapport", "L'idée de cette nuit"];
function later(b) {
  st.box(0, 0, W, H, INK);
  if (b < 4) look({ zoom: 1 + 0.012 * b, at: [960, 560], to: [960, 560] }, () => TASKS.forEach((task, i) => {
    if (b < i) return;
    const n = Math.min(3, Math.floor(b)), y = (k) => 572 + (i - k) * 150;
    const at = mix(y(Math.max(i, n - 1)), y(n), n ? spring(b, n, 1.9, 0.8) : 1);
    const dim = i < n ? mix(1, 0.34, pr(b, n, n + 0.25)) : 1;
    const p = spring(b, i, 2, 0.75);
    st.text(task, 240 - (1 - p) * 70, at, 92, WHITE, { a: dim * clamp(p * 3) });
    if (b >= i + 0.5) st.at({ x: 1680, y: at, s: mix(1.35, 1, spring(b, i + 0.5, 2.6, 0.6)) }, () => st.text("Plus tard.", 0, 0, 92, "#8f8f8f", { align: 1, a: dim }));
  }));
  // It comes from everywhere.
  if (b >= 4 && b < 5.5) {
    const n = Math.min(84, 2 ** ((b - 4) * 4 + 1) * 1.7);
    for (let i = 0; i < 84; i++) {
      const born = 4 + Math.log2(Math.max(1, i / 1.7)) / 4 - 0.25;
      if (i >= n || b < Math.max(4, born)) continue;
      const z = -1500 + 1700 * die(i * 3 + 1) + (b - 4) * 620, x = (die(i * 5 + 2) - 0.5) * 3000, y = (die(i * 7 + 3) - 0.5) * 1750;
      const p = spring(b, Math.max(4, born), 3, 0.7), near = clamp((z + 1900) / 2100);
      st.at({ x: W / 2 + x, y: H / 2 + y, z, s: mix(1.6, 1, p) }, () => st.text("Plus tard.", 0, 40, 130, WHITE, { align: 0.5, a: clamp(p * 2) * mix(0.18, 1, near), blur: z > 350 ? (z - 350) / 60 : 0 }));
    }
  }
  if (b >= 5.5 && b < 7.2) look({ zoom: 1 + 0.035 * (b - 5.5), at: [960, 560], to: [960, 560] }, () => {
    say(b, "« Plus tard »,", 5.5, 6.8, W / 2, 520, 170, WHITE, { align: 0.5 });
    say(b, "c'est quand ?", 6, 6.8, W / 2, 690, 130, "#a3a3a3", { align: 0.5 });
  });
  if (b >= 7) {
    st.at({ x: W / 2, y: 540, s: mix(0.9, 1, spring(b, 7, 2, 0.8)) }, () => clock(b));
    say(b, TASKS[0], 7.25, 7.68, W / 2, 850, 64, "#a3a3a3", { align: 0.5 });
  }
}

/** The hour, each figure on its own drum, at the middle of the screen. */
function clock(b) {
  const px = 400, tight = pr(b, 7.42, 7.6), w = (c) => st.width(c, px), gap = 0.012 * px;
  // As they stop, the figures close up.
  const set = [w("1"), w("0"), w(":"), w("0"), w("0")], all = set.reduce((s, v) => s + v, 4 * gap);
  const place = set.map((v, i) => set.slice(0, i).reduce((s, u) => s + u + gap, -all / 2) + v / 2);
  const wide = [-1.75, -0.8, 0, 0.8, 1.75].map((k) => k * 0.72 * px);
  const drum = (i, to, land, turns) => {
    const v = mix(to - turns, to, pr(b, 7, land, out)), n = Math.floor(v);
    for (const k of [n, n + 1]) st.text(String(((k % 10) + 10) % 10), mix(wide[i], place[i], tight), 140 + (k - v) * px * 0.95, px, WHITE, { align: 0.5, clip: [-190, 190], a: clamp((b - 7) * 12) });
  };
  drum(0, 1, 7.22, 8);
  drum(1, 0, 7.32, 11);
  st.text(":", mix(wide[2], place[2], tight), 120, px, WHITE, { align: 0.5 });
  drum(3, 0, 7.42, 15);
  drum(4, 0, 7.52, 21);
}

// ---- 2. The name (8-10) -------------------------------------------------------------
function name(b) {
  st.box(0, 0, W, H, PAPER);
  field(PAPER, b);
  const S = 300, close = pr(b, 7.72, 8.02, inn), aside = pr(b, 8.42, 8.8);
  const w = mix(W, S, close), h = mix(H, S, close), punch = 1 + 0.2 * flash(b, 8.02, 0.35) * (b >= 8.02 ? 1 : 0);
  const x = W / 2 - 212 * aside, y = mix(540, 455, aside);
  wave(W / 2, 540, b, 8.02, { from: 150, to: 900, len: 0.75, width: 46, color: INK, a: 0.13 });
  wave(W / 2, 540, b, 8.12, { from: 150, to: 700, len: 0.7, width: 24, color: INK, a: 0.1 });
  // The name comes from behind the icon.
  const p = spring(b, 8.5, 1.7, 0.72);
  if (p > 0) st.text("vity", x + 190 - (1 - p) * 260, y + 76, 236, INK, { track: -0.04, a: clamp(p * 3 - 0.4) });
  if (close < 1) st.box(x - w / 2, y - h / 2, w, h, INK, { r: mix(0, 0.232 * S, close) });
  else {
    // Two hands at ten o'clock, then two lines of a note.
    const lines = spring(b, 8.95, 1.9, 0.6);
    st.at({ x, y, s: punch }, () => icon(S, { hands: 1 - lines, turn: 2.5 * (1 - out((b - 8.02) / 0.75)), lines: clamp((b - 8.02) * 14) }));
  }
  say(b, "Un bloc-notes qui sait quelle heure il est.", 8.65, 9.88, W / 2, 762, 70, "#3f3f46", { align: 0.5 });
}

// ---- 3. Ten o'clock (10-12) ---------------------------------------------------------
const BELL = [720, 265];
const callEye = (b) => ({
  to: glide(b, [960, 540], [10.22, [1296, 560], 0.6], [11.5, [1010, 560], 0.5]),
  at: glide(b, BELL, [10, [720, 405], 0.36, out], [11.5, [638, 540], 0.5]),
  zoom: glide(b, 5.4, [10, 1.42, 0.36, out], [10.22, 0.78, 0.6], [11.5, 2.05, 0.5]),
  ry: glide(b, 0, [10.22, -17, 0.6], [11.5, -5, 0.5]) + 1.5 * Math.sin(b * 2.2) * pr(b, 10.6, 11),
  rx: glide(b, 0, [10.22, 7, 0.6], [11.5, 2, 0.5]),
  rz: [10, 10.5, 11, 11.5].reduce((s, k) => s + shake(b, k, 0.7)[0], 0),
});
function call(b) {
  field(INDIGO, b);
  look(callEye(b), () => {
    st.at({ x: -18, y: -18 }, () => screen());
    st.box(-18, -18, 1476, 846, "#18181b", { r: 34 });
    st.pic(pic(cut("call", b).shot[0]), 0, 0, 1440, 810, { r: 18 });
    for (let k = 0; k < 8; k++) wave(...BELL, b, 10 + k / 4, { from: 26, to: 1250, len: 1.15, width: 20, color: "#a5b4fc", a: 0.75 });
    hands("call", b, 1.5);
  });
  say(b, "À 10 h,", 10.625, 11.62, 96, 520, 132, WHITE);
  say(b, "ça sonne.", 10.75, 11.62, 96, 664, 132, WHITE);
}

// ---- 4. Started (12-14) -------------------------------------------------------------
/** The running card, off the page and close: its left part, `w` wide around (0, 0). */
const CARD = [272, 201, 420, 147];
function runningCard(b, w) {
  const h = (w * CARD[3]) / CARD[2], own = (16 * w) / CARD[2], r = [own, 0.026 * w, 0.026 * w, own];
  st.at({ x: -w / 2, y: -h / 2 }, () => {
    slab(w, h, r, { far: 1.5, depth: 12 });
    st.pic(pic(cut("today", b).near), 0, 0, w, h, { r });
  });
}
const PAGE = [960, 764], PAGE_AT = [756, 275], PAGE_ZOOM = 1.62;
/** Where the card is: in its page, then before us, then up to the bar's place. */
function flight(b) {
  const off = spring(b, 12.5, 1.35, 0.68), fly = pr(b, 13.8, 14.06, (p) => mix(hand(p), p * p, 0.5));
  const home = [PAGE[0] + (CARD[0] + CARD[2] / 2 - PAGE_AT[0]) * PAGE_ZOOM, PAGE[1] + (CARD[1] + CARD[3] / 2 - PAGE_AT[1]) * PAGE_ZOOM];
  const sway = clamp(off) * (1 - fly), t = b - 12.5;
  return {
    x: mix(mix(home[0], 960, off), 960, fly), y: mix(mix(home[1], 640, off), 92, fly), z: 260 * Math.sin(Math.PI * clamp(off)) * (b < 12.8 ? 1 : 0),
    s: mix(mix((CARD[2] * PAGE_ZOOM) / 1400, 1, off), 0.21, fly), ry: 7 * Math.sin(t * 1.9) * sway, rx: 6 * Math.cos(t * 1.6) * sway - 24 * Math.sin(Math.PI * fly),
  };
}
const card = (b) => b >= 12.5 && st.at({ ...flight(b), o: 1 - pr(b, 14.03, 14.09) }, () => runningCard(b, 1400));
function start(b) {
  field(INDIGO, b);
  const p = spring(b, 12.1, 1.7, 0.74), back = pr(b, 12.5, 13.1);
  look({
    to: [PAGE[0], glide(b, mix(1700, PAGE[1], p), [12.5, 880, 0.6], [13.8, 1700, 0.28, inn])], at: PAGE_AT,
    zoom: glide(b, mix(1.2, PAGE_ZOOM, p), [12.5, 1.3, 0.6]), rx: glide(b, 26 * (1 - p), [12.5, 36, 0.6]), ry: glide(b, 0, [12.5, -8, 0.6]), rz: glide(b, 0, [12.5, 5, 0.6]),
  }, () => app("today", b, { dim: 0.16 * back }));
  say(b, "Vous cliquez, le chrono part.", 12.25, 13.8, W / 2, 196, 104, WHITE, { align: 0.5 });
}

// ---- 5. Over everything else (14-16) ------------------------------------------------
const OTHERS = [["doc", 14.25, -250, 10, -3], ["sheet", 14.5, 260, 40, 2.5], ["mail", 14.75, -130, -12, -1.5], ["slides", 15, 170, 26, 2], ["visio", 15.25, -20, 6, -1]];
function over(b) {
  st.fade(0, 0, W, H, "#312e81", "#6d63f5", 65);
  st.glow(1500, 200, 900, 700, "#a78bfa", { a: 0.35 });
  st.glow(260, 1000, 900, 600, "#1e1b4b", { a: 0.6 });
  const [sx, sy] = OTHERS.reduce((s, o) => shake(b, o[1] + 0.03, 5).map((v, i) => v + s[i]), [0, 0]);
  OTHERS.forEach(([name, at, x, y, rz], i) => {
    const p = spring(b, at, 1.9, 0.68);
    if (p <= 0) return;
    const under = OTHERS.slice(i + 1).reduce((s, o) => s + pr(b, o[1], o[1] + 0.2), 0);
    st.at({ x: 960 + x * p + sx, y: mix(1500, 500 + y, p) + sy - 10 * under, z: -60 * under, rz: rz * (2.6 - 1.6 * p), rx: 24 * (1 - p), s: 1.12 }, () =>
      st.at({ x: -520, y: -320 }, () => {
        slab(1040, 640, 12, { depth: 6 });
        st.pic(pic(`props/${name}.png`), 0, 0, 1040, 640, { r: 12, edge: [[0, 0, 0, 0.18], 1] });
        st.box(0, 0, 1040, 640, "#1e1b4b", { r: 12, a: 0.1 * under });
      }),
    );
  });
  // The bar, always on top.
  const p = spring(b, 14.02, 2.2, 0.6), close = glide(b, 0, [15.35, 1, 0.45]);
  const beat = OTHERS.reduce((s, o) => s + flash(b, o[1] + 0.04, 0.16), 0);
  if (p > 0) st.at({ x: 960, y: 40 + 66 * p, s: mix(3.5, 3.9, close) * (0.55 + 0.45 * p) * (1 + 0.05 * beat) }, () => {
    const open = b > 15.44 ? pr(b, 15.51, 15.64) : 0, w = mix(84, 352, open);
    st.shadow(-w / 2, -14, w, 32, 16, 9, { a: 0.4 });
    for (const [, at] of OTHERS) {
      const t = (b - at) / 0.34, g = 15 * out(t);
      if (t >= 0 && t < 1) st.box(-w / 2 - g, -16 - g, w + 2 * g, 32 + 2 * g, [0, 0, 0, 0], { r: 40, edge: [WHITE, 1.6 * (1 - t) + 0.1], a: 0.9 * (1 - t) });
    }
    st.pic(pic(cut("bar", b).shot[0]), -180, -20, 360, 40);
    const m = pr(b, 15.12, 15.44);
    if (b > 15.1) pointer(mix(236, 112, m), mix(120, 7, m), 0.55);
  });
  st.fade(0, 780, W, 300, [0.12, 0.1, 0.3, 0], [0.12, 0.1, 0.3, 0.86], 90);
  say(b, "Il reste affiché par-dessus vos autres apps.", 14.25, 15.86, W / 2, 1000, 80, WHITE, { align: 0.5 });
}

// ---- 6. Two in the morning (16-20) --------------------------------------------------
function key(x, y, w, label, down) {
  const h = 150;
  st.shadow(x, y + 26, w, h, 30, 26, { a: 0.7 });
  st.box(x, y + 20, w, h, "#17171c", { r: 30 });
  st.at({ x, y: y + 17 * down }, () => {
    st.fade(0, 0, w, h, "#3d3d48", "#2a2a32", 90, { r: 30 });
    st.box(0, 0, w, h, WHITE, { r: 30, a: 0.0011, edge: [[1, 1, 1, 0.14], 2] });
    st.text(label, w / 2, h / 2 + 19, 52, WHITE, { font: "Inter", weight: 500, align: 0.5 });
  });
}
function night(b) {
  st.box(0, 0, W, H, "#07070c");
  const lamp = b < 16.5 ? 0 : b < 16.54 ? 0.7 : b < 16.58 ? 0.15 : b < 16.62 ? 0.9 : b < 16.65 ? 0.4 : 1;
  const gone = pr(b, 16.98, 17.2);
  st.glow(1000, 420, 1100, 760, YELLOW, { a: 0.26 * lamp * (1 - gone) });
  // Then the light is the window's own.
  st.glow(1300, 640, 1500, 1000, "#c7d2fe", { a: 0.17 * pr(b, 17, 17.4) * (1 - pr(b, 19.72, 19.95)) });
  const x0 = W / 2 - st.width("2 h du matin, une idée.", 150) / 2;
  say(b, "2 h du matin,", 16, 16.95, x0, 440, 150, "#d4d4d8", { step: 1 / 16 });
  if (lamp && b < 17.2) st.text("une idée.", x0 + st.width("2 h du matin, ", 150), 440 - 190 * pr(b, 16.95, 17.15, inn), 150, YELLOW, { a: lamp * (1 - pr(b, 16.98, 17.13)) });

  // Alt + Space, wherever you are.
  const rise = spring(b, 16.5, 1.9, 0.68), down = pr(b, 16.95, 17, out) * (1 - pr(b, 17.1, 17.25)), leave = pr(b, 17.12, 17.4, inn);
  if (b > 16.5 && leave < 1) {
    const y = mix(1150, 720, rise) + 480 * leave;
    key(500, y, 220, "Alt", down);
    st.text("+", 768, y + 94, 60, "#71717a", { font: "Inter", weight: 400, align: 0.5 });
    key(816, y, 604, "Espace", down);
    wave(1118, y + 80, b, 17, { from: 60, to: 900, len: 0.6, width: 26, a: 0.5 });
  }

  // The window springs out of the key.
  const p = spring(b, 17, 1.7, 0.66), off = pr(b, 19.68, 19.92, inn);
  if (p > 0 && off < 1) {
    const eye = {
      to: [mix(1118, glide(b, 1330, [17.45, 1590, 0.9]), p), mix(800, 600, p)],
      at: glide(b, [450, 330], [17.35, [330, 200], 1.1], [18.6, [330, 246], 1]),
      zoom: mix(0.12, glide(b, 1.5, [17.35, 1.98, 1.3], [18.7, 2.14, 1.1]), p) * (1 - 0.94 * off),
      ry: glide(b, 0, [17.2, -13, 1.1], [18.6, -7, 1.2]), rx: glide(b, 14, [17, 5, 0.9]), rz: glide(b, 0, [17.2, 1.4, 1]),
      o: 1 - pr(b, 19.86, 19.93),
    };
    look(eye, () => app("note", b));
  }
  say(b, "Notez-la,", 17.75, 19.7, 96, 504, 104, WHITE);
  say(b, "rendormez-vous.", 18.5, 19.72, 96, 618, 104, WHITE);
}

// ---- 7. Three weeks later (20-24) ---------------------------------------------------
const DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
function leaf(day, w, h) {
  const d = 11 + day, feb = d > 31;
  st.box(0, 0, w, h, WHITE, { r: 36, edge: [[0, 0, 0, 0.1], 2] });
  st.box(0, 0, w, 130, feb ? ROSE : INK, { r: [36, 36, 0, 0] });
  st.text(feb ? "Février" : "Janvier", w / 2, 88, 64, WHITE, { align: 0.5 });
  st.text(String(feb ? d - 31 : d), w / 2, 450, 340, INK, { align: 0.5, track: -0.04 });
  st.text(DAYS[day % 7], w / 2, 560, 50, "#71717a", { align: 0.5 });
}
const NOTES = ["Courses", "Voyage à Lisbonne", "Idées de podcast", "Code du portail", "Recette de la tarte", "Compte rendu", "Cadeau de Léa", "Liste de films", "Retours de la bêta", "Budget cuisine", "Livres à lire", "Plan du jardin", "Mots de passe Wi-Fi", "Questions au médecin", "Vocabulaire italien", "Playlist du dimanche", "Réunion de mardi", "Tailles des enfants"];
const TINTS = [["#eef0ff", INDIGO], ["#e2f5f2", TEAL], ["#fdebee", ROSE], ["#fdeee3", ORANGE], ["#e6f4fd", "#0284c7"], ["#f4ebfe", "#9333ea"]];
function noteCard(title, k, { hit = false } = {}) {
  const [, ink] = TINTS[k % TINTS.length], w = 330, h = 200;
  st.at({ x: -w / 2, y: -h / 2 }, () => {
    st.shadow(6, 16, w - 12, h, 20, 20, { a: 0.22 });
    st.box(0, 0, w, h, WHITE, { r: 20, edge: hit ? [INK, 4] : [[0, 0, 0, 0.08], 1.5] });
    st.box(24, 28, 12, 12, hit ? YELLOW : ink, { r: 6 });
    st.text(title, 46, 43, 25, INK);
    [0.86, 0.97, 0.72, 0.9, 0.45].forEach((u, i) => st.box(24, 72 + i * 23, (w - 48) * (u - 0.12 * die(k * 9 + i)), 9, "#e4e4e7", { r: 5 }));
  });
}
/** The height of what is found, opening from its search line: the app snaps from one to the next, the film glides. */
let heights;
function tall(b) {
  if (!heights) { let h = 82; heights = reels.find.frames.map(({ 4: box }) => (h = box ? mix(h, box[3], 0.17) : h)); }
  const { f } = cut("find", b), i = clamp(Math.floor(f), 0, heights.length - 2);
  return mix(heights[i], heights[i + 1], clamp(f - i));
}
function search(b) {
  field(YELLOW, b);
  // The days go by.
  const n = 21 * pr(b, 20.1, 20.86, (p) => mix(p, hand(p), 0.7)), away = pr(b, 20.97, 21.22, inn);
  if (b < 21.25) {
    const w = 560, h = 610, enter = spring(b, 20, 1.9, 0.62);
    st.at({ x: 1390, y: mix(1200, 555, enter) + 900 * away, rz: 4 - 14 * away, ry: -13, rx: 4 }, () =>
      st.at({ x: -w / 2, y: -h / 2 }, () => {
        slab(w, h, 36, { depth: 21, color: "#d6d3d1" });
        leaf(Math.min(21, Math.floor(n) + 1), w, h);
        // The leaves torn off: over the top and away.
        for (let i = Math.max(0, Math.floor(n) - 5); i <= Math.floor(n) && i < 21; i++) {
          const p = n - i;
          if (p <= 0) { leaf(i, w, h); continue; }
          const q = clamp(p / 4.6);
          st.at({ x: 260 * q * q * (die(i) - 0.2), y: -900 * q * q, z: 60 + 700 * q, rx: -100 * clamp(p / 2.6), rz: (die(i + 40) - 0.5) * 70 * q, o: 1 - inn(q) }, () => leaf(i, w, h));
        }
        if (n <= 0) leaf(0, w, h);
      }),
    );
  }
  say(b, "Trois semaines", 20, 20.95, 110, 520, 128, INK);
  say(b, "plus tard,", 20.125, 20.95, 110, 660, 128, INK);

  // Every note there is; each letter sends some away.
  // From when the list hides the page behind it, to when it opens the note.
  const seen = clamp(b, 21.335, 22.48), [px, py, pw, ph] = cut("find", seen).shot[4], k = 1.72;
  const top = 296, opened = b >= 22.5;
  if (b >= 21 && b < 23) {
    for (let i = 0; i < 46; i++) {
      const p = spring(b, 21 + 0.12 * die(i + 70), 1.3, 0.8), side = i % 2 ? 1 : -1;
      const z = -1300 + 1450 * die(i * 5 + 1), deep = (2600 - z) / 2600, x = side * (560 + 520 * die(i * 3 + 5)) * (0.25 + 0.75 * p);
      const group = Math.floor(die(i * 11 + 2) * 4), t = Math.max(0, (b - (21.5 + group / 8 + 0.05 * die(i))) * BAR);
      if (t > 1.1) continue;
      // All of them under the caption, near or far.
      const y = (390 + 760 * die(i * 7 + 9) - 540) * p + (1 - p) * 60;
      st.at({ x: 960 + x * deep + 26 * Math.sin(b * 1.7 + i), y: 540 + y * deep + 2600 * t * t - 200 * t, z, rz: (die(i + 3) - 0.5) * 26 + (die(i + 8) - 0.5) * 260 * t, ry: 16 * Math.sin(b * 1.3 + i * 2), rx: 60 * t, o: clamp(p * 3) }, () => noteCard(NOTES[i % NOTES.length], i));
    }
    // The one: it goes to its line of the palette.
    const p = spring(b, 21.08, 1.4, 0.75), f = pr(b, 21.92, 22.2);
    if (f < 1) st.at({ x: mix(960 + 660 * p, 960, f), y: mix(660, top + 103 * k, f) + 14 * Math.sin(b * 2), z: 60 * (1 - f) + 260 * Math.sin(Math.PI * f), rz: mix(6, 0, f), ry: -12 * (1 - f), s: mix(1.05, 0.5, f), o: clamp(p * 3) * (1 - pr(b, 22.12, 22.19)) }, () => noteCard("L'idée de cette nuit", 0, { hit: b >= 21.875 }));
  }
  if (b > 21.25 && b < 22.6) {
    const p = spring(b, 21.25, 2.1, 0.66), enter = pr(b, 22.4, 22.5) * (1 - pr(b, 22.5, 22.55));
    st.at({ x: 960, y: top + 60 * (1 - p), s: k * mix(0.8, 1, p) * (1 - 0.03 * enter), o: clamp(p * 3) * (1 - pr(b, 22.52, 22.6)) }, () =>
      st.at({ x: -pw / 2 }, () => {
        // The list on top, its last line at the bottom, wherever that is by now.
        const h = tall(Math.min(b, seen)), foot = 34, list = Math.min(ph, h) - foot;
        slab(pw, h, 16, { depth: 6, a: clamp(p * 2) });
        st.box(0, 0, pw, h, WHITE, { r: 16, edge: ["#e5e5e5", 1] });
        piece("find", seen, [px, py, pw, list], { r: [16, 16, 0, 0], to: [0, 0] });
        piece("find", seen, [px, py + ph - foot, pw, foot], { r: [0, 0, 16, 16], to: [0, h - foot] });
        // Its line lights up as it lands.
        if (b > 22.16) st.box(7, 84, 586, 37.5, YELLOW, { r: 8, ink: true, a: 0.75 * flash(b, 22.16, 0.7) + 0.35 * enter });
        wave(pw / 2, 103, b, 22.16, { from: 40, to: 420, len: 0.4, width: 8, color: INK, a: 0.18 });
      }),
    );
  }
  if (opened) {
    const p = spring(b, 22.5, 1.8, 0.68);
    const eye = { to: [960, mix(296, 268, p)], at: [glide(b, 450, [22.75, 366, 0.9]), 0], zoom: mix(1.15, 1.62, p) * glide(b, 1, [22.75, 1.26, 0.9]), rx: 7 * Math.sin(Math.PI * pr(b, 22.5, 22.8)) + glide(b, 0, [22.55, 5, 0.8]), ry: glide(b, 0, [22.6, 5, 1]), o: clamp((b - 22.5) * 18) };
    look(eye, () => app("find", b, {}, () => {
      // What was typed that night, under a marker.
      const m = pr(b, 22.95, 23.35);
      if (m > 0) st.box(127, 219, 219 * m, 24, YELLOW, { r: 5, ink: true, a: 0.8 });
    }));
  }
  say(b, "un mot suffit pour la retrouver.", 21.25, 23.82, W / 2, 190, 104, INK, { align: 0.5, step: 1 / 8 });
}

// ---- 8. The week, the year (24-32) --------------------------------------------------
/** The pointer's path, smoothed: what the camera follows. */
const trail = {};
function follow(clip, b) {
  if (!trail[clip]) {
    let [, x, y] = reels[clip].frames[0], vx = 0, vy = 0;
    const w = 5.2, dt = 1 / FPS;
    trail[clip] = reels[clip].frames.map(([, tx, ty]) => {
      vx += (w * w * (tx - x) - 2 * w * vx) * dt;
      vy += (w * w * (ty - y) - 2 * w * vy) * dt;
      return [(x += vx * dt), (y += vy * dt)];
    });
  }
  const { f } = cut(clip, b), t = trail[clip], i = clamp(Math.floor(f), 0, t.length - 2);
  return mix(t[i], t[i + 1], clamp(f - i));
}
const BANK = [261.7, 358, 156.72, 46];
const SPORT = [[98, 430, 156.7, 46], [425.42, 430, 156.72, 46], [752.84, 430, 156.72, 46]];
const LAND = [28, 28.125, 28.25];
const YEAR = [40, 142, 808, 590];
/** The session's panel, on the right of the window. */
const PANEL = [920, 36, 360, 764];
function week(b) {
  const rose = pr(b, 26.3, 26.75), [fx, fy] = follow("week", b);
  field(TEAL, b);
  const near = pr(b, 24.4, 24.8) * (1 - pr(b, 26.2, 26.6));
  const heavy = [[26, 9], [28, 9], [28.125, 9], [28.25, 11]].reduce((s, [at, a]) => shake(b, at, a).map((v, i) => v + s[i]), [0, 0]);
  const eye = {
    to: [960 + heavy[0], glide(b, 720, [24, 238, 0.75]) + heavy[1]],
    at: [glide(b, 640, [24, 470, 0.7], [26.25, 640, 0.5]) + near * 0.35 * (fx - 230), glide(b, 420, [24, 0, 0.75])],
    zoom: glide(b, 0.92, [24, 1.72, 0.75], [26.25, 1.32, 0.5], [28.4, 1.24, 0.7], [29.3, 1.2, 0.8], [30.24, 1.16, 0.35]),
    rx: glide(b, 58, [24, 9, 0.8], [26.3, 5, 0.6], [28.45, 15, 0.7], [29.3, 5, 0.6], [30.35, 11, 0.6]),
    ry: glide(b, 0, [24.1, 4, 0.8], [25.2, -4, 0.9], [26.4, 6, 0.6], [27.2, -9, 0.5], [28.2, 0, 0.6], [29.3, 9, 0.6], [30.1, -3, 0.6]),
    rz: glide(b, -24, [24, 0, 0.75], [28.45, -2, 0.7], [29.3, 0, 0.5]),
  };
  if (rose > 0) {
    let from = [700, 700];
    look(eye, () => (from = st.project(178, 430)));
    if (rose < 1) st.within([[from[0] - 2100 * rose, from[1] - 2100 * rose, 4200 * rose, 4200 * rose, 2100 * rose]], () => field(ROSE, b));
    else field(ROSE, b, { until: 32 });
  }
  look(eye, () => {
    const year = pr(b, 30.55, 30.9);
    app("week", b, { dim: 0.3 * year }, () => {
      // The bank's block, off the page as it lands.
      const t = spring(b, 25.99, 2.4, 0.5), [x, y, w, h] = BANK;
      if (b >= 25.99 && b < 26.6) st.at({ x: x + w / 2, y: y + h / 2, z: 150 * (1 - t), s: mix(1.35, 1, t) }, () => st.at({ x: -x - w / 2, y: -y - h / 2 }, () => {
        st.shadow(x, y + 6, w, h, 6, 12, { a: 0.3 * (1 - pr(b, 26.2, 26.55)) });
        piece("week", 26.1, BANK, { r: 6 });
      }));
      wave(x + w / 2, y + h / 2, b, 26, { from: 30, to: 330, len: 0.55, width: 14, color: TEAL });
      burst(x + w / 2, y + h / 2, b, 26, { from: 95, to: 270, width: 6, color: TEAL });

      // The quick card, then the full panel, come off the page too.
      const [quick] = reels.week.boxes.card, c = pr(b, 26.62, 26.8) * (1 - pr(b, 27.3, 27.36));
      if (c > 0) st.at({ z: 130 * c }, () => { st.shadow(quick[0], quick[1] + 14, quick[2], quick[3], 16, 24, { a: 0.35 * c }); piece("week", b, quick, { r: 16 }); });
      const e = pr(b, 27.44, 27.62) * (1 - pr(b, 27.96, 27.995));
      if (e > 0) {
        piece("week", 27.3, [PANEL[0] - 40, PANEL[1], PANEL[2] + 40, PANEL[3]], { r: [0, 0, 11, 0] });
        st.box(0, 0, 1280, 800, INK, { r: 11, a: 0.16 * e });
        st.at({ z: 130 * e }, () => { st.shadow(PANEL[0], PANEL[1] + 14, PANEL[2], PANEL[3], 10, 30, { a: 0.4 * e }); piece("week", b, PANEL, { r: [11 * e, 11 * e, 11, 11 * e] }); });
      }

      // Three blocks fall on their days.
      if (b >= 28 && b < 29.24) {
        SPORT.forEach(([x, y, w, h], i) => b < LAND[i] && piece("week", 26.08, [x - 1, y - 1, w + 2, h + 2]));
        SPORT.forEach(([x, y, w, h], i) => {
          const p = pr(b, LAND[i] - 0.13, LAND[i], (q) => q * q);
          if (b > LAND[i] - 0.13 && b < LAND[i] + 0.4)
            st.at({ x: x + w / 2, y: y + h / 2 - 190 * (1 - p), z: 700 * (1 - p), s: b < LAND[i] ? mix(2.2, 1, p) : 1 + 0.12 * flash(b, LAND[i], 0.25), rz: (i - 1) * 14 * (1 - p), o: clamp(p * 6) }, () => st.at({ x: -x - w / 2, y: -y - h / 2 }, () => {
              st.shadow(x, y + 8 + 40 * (1 - p), w, h, 6, 14, { a: 0.3 * p });
              piece("week", 28.7, [x, y, w, h], { r: 6 });
            }));
          wave(x + w / 2, y + h / 2, b, LAND[i], { from: 30, to: 300, len: 0.55, width: 14, color: ROSE });
          burst(x + w / 2, y + h / 2, b, LAND[i], { from: 95, to: 230, width: 6, color: ROSE, n: 12, turn: 9 * i });
        });
      }
      // In the month it comes again, and again.
      reels.week.boxes.again.slice(1).forEach(([x, y, w, h], i) => {
        const q = Math.sin(Math.PI * pr(b, 29.5 + i / 16, 29.5 + i / 16 + 0.3, (v) => v));
        if (q > 0 && b < 30.24) st.at({ x: x + w / 2, y: y + h / 2, z: 90 * q, s: 1 + 0.35 * q }, () => st.at({ x: -x - w / 2, y: -y - h / 2 }, () => { st.shadow(x, y + 4, w, h, 6, 10, { a: 0.35 * q }); piece("week", b, [x, y, w, h], { r: 5 }); }));
      });
      if (year > 0) theYear(b, year);
    });
    if (b < 29.2) hands("week", b);
  });
  say(b, "La banque ?", 24.25, 26.25, 100, 168, 112, WHITE);
  say(b, "Mardi, 11 h.", 25.5, 26.27, 100 + st.width("La banque ? ", 112), 168, 112, WHITE, { step: 1 / 8 });
  say(b, "Le sport, trois fois par semaine.", 26.5, 28.88, 100, 168, 104, WHITE, { step: 1 / 8 });
  say(b, "Toute l'année, si vous y croyez.", 29.12, 31.82, 100, 168, 104, WHITE, { step: 1 / 8 });
}
/** The year's own card, close to January, then whole: its marks run to the end of December. */
function theYear(b, up) {
  const [x, y, w, h] = YEAR, still = pic("year.png");
  const cx = glide(b, x, [30.55, 116, 0.35], [31, 203, 0.75]), cy = glide(b, y, [30.55, 36, 0.35]), s = glide(b, 1, [30.55, 1.9, 0.35], [31, 1.08, 0.75]);
  st.at({ x: cx, y: cy, z: 90 * up, s }, () => {
    slab(w, h, 16, { depth: 9, a: up });
    st.at({ x: -x, y: -y }, () => {
      piece("week", 31.4, YEAR, { r: 16 });
      reels.week.boxes.marks.forEach(([mx, my, mw], i, all) => {
        const p = spring(b, 30.75 + 0.95 * (i / all.length) ** 0.85, 3.4, 0.42);
        if (p <= 0 || !still) return;
        const k = still.w / 1280, c = 0.4;
        st.at({ x: mx + mw / 2, y: my + mw / 2, s: p }, () => st.pic(still, -mw / 2 + c, -mw / 2 + c, mw - 2 * c, mw - 2 * c, { r: mw, crop: [(mx + c) * k, (my + c) * k, (mw - 2 * c) * k, (mw - 2 * c) * k] }));
      });
    });
  });
}

// ---- 9. Ask Claude (32-37) ----------------------------------------------------------
/** The same question: as it is typed, then as it is sent. */
const TYPED = ["Trouve-moi deux heures pour finir", "le rapport avant vendredi."], ASK = ["Trouve-moi deux heures", "pour finir le rapport", "avant vendredi."];
const CHIP = [98, 188, 154.7, 20], SLOT = [589.14, 242, 156.7, 94];
const TILE = { w: 640, h: 700 };
/** Types a line: only its first letters show. */
function typed(text, n, x, y, px, color, o = {}) {
  if (n > 0) st.text(text.slice(0, n), x, y, px, color, { font: "Inter", weight: 450, ...o });
}
function chat(b) {
  const { w, h } = TILE, f = { font: "Inter", weight: 450 };
  slab(w, h, 34, { depth: 12 });
  st.box(0, 0, w, h, WHITE, { r: 34, edge: [[0, 0, 0, 0.1], 1.5] });
  st.pic(pic(logo("claude")), 38, 34, 44, 44);
  st.text("Claude", 98, 67, 31, INK);
  st.box(0, 108, w, 1.5, "#ececef");
  // The question, typed below, then sent.
  const sent = spring(b, 33.62, 2, 0.7), all = TYPED.join(" ").length, n = Math.floor(clamp((b - 32.45) / 1.05) * all + 0.001);
  st.box(30, h - 162, w - 60, 132, "#fafafa", { r: 26, edge: ["#e4e4e7", 1.5] });
  if (b < 33.62) {
    const [first, second] = TYPED, rest = n - first.length - 1;
    typed(first, Math.min(n, first.length), 56, h - 112, 27, INK);
    typed(second, rest, 56, h - 74, 27, INK);
    const [line, at] = rest < 0 ? [first.slice(0, n), h - 138] : [second.slice(0, rest), h - 100];
    if (b > 32.2 && (n < all || (b * 4) % 1 < 0.6)) st.box(58 + (line ? st.width(line, 27, f) : 0), at, 2.5, 32, INK);
  } else st.text("Votre message", 56, h - 88, 27, "#a1a1aa", f);
  const press = flash(b, 33.6, 0.2) * (b > 33.6 ? 1 : 0);
  st.at({ x: w - 72, y: h - 68, s: 1 - 0.16 * press }, () => { st.disc(0, 0, 25, b > 32.5 && b < 33.62 ? ORANGE : "#d4d4d8"); st.at({ rz: -90 }, () => { st.box(-10, -2, 20, 4, WHITE, { r: 2 }); st.at({ x: 9, rz: 45 }, () => { st.box(-11, -2, 12, 4, WHITE, { r: 2 }); }); st.at({ x: 9, rz: -45 }, () => { st.box(-11, -2, 12, 4, WHITE, { r: 2 }); }); }); });
  if (sent > 0) st.at({ x: w - 34, y: mix(h - 180, 136, sent), s: mix(0.7, 1, sent), o: clamp(sent * 3) }, () => {
    st.box(-392, 0, 392, 148, INK, { r: [26, 26, 7, 26] });
    ASK.forEach((l, i) => st.text(l, -364, 48 + i * 37, 27, WHITE, f));
  });
  [["list_sessions", 33.95, 34.72], ["plan_session", 34.8, 36]].forEach(([tool, from, done], i) => {
    const p = spring(b, from, 2.2, 0.66);
    if (p <= 0) return;
    const ok = spring(b, done, 2.6, 0.5), label = `vity · ${tool}`, tw = st.width(label, 23, { font: "Consolas", weight: 400, track: 0 });
    st.at({ x: 34, y: 318 + i * 62, o: clamp(p * 2) }, () => {
      st.box(0, 0, tw + 76, 48, b < done ? "#fff4ec" : "#f4f4f5", { r: 24, edge: [b < done ? ORANGE : "#e4e4e7", 1.5] });
      if (ok <= 0) for (let k = 0; k < 8; k++) st.at({ x: 30, y: 24, rz: k * 45 }, () => st.box(6, -1.6, 7, 3.2, ORANGE, { r: 2, a: 0.2 + 0.8 * ((((k / 8 - b * 3) % 1) + 1) % 1) }));
      else st.at({ x: 30, y: 25, s: ok }, () => { st.at({ x: -3, y: 4, rz: 45 }, () => st.box(-9, -1.8, 10, 3.6, GREEN, { r: 2 })); st.at({ x: -3, y: 4, rz: -48 }, () => st.box(-1.5, -1.8, 18, 3.6, GREEN, { r: 2 })); });
      st.text(label, 54, 32, 23, "#52525b", { font: "Consolas", weight: 400, track: 0 });
    });
  });
  say(b, "C'est calé : jeudi,", 36.2, 99, 40, 480, 31, INK, { ...f, weight: 500 });
  say(b, "de 9 h à 11 h.", 36.3, 99, 40, 522, 31, INK, { ...f, weight: 500 });
}
function claude(b) {
  field(ORANGE, b, { since: 32 });
  const [sx, sy] = shake(b, 36, 12);
  const eye = {
    to: [960 + sx, 650 + sy],
    at: glide(b, [-560, 170], [32.05, [-650, 20], 0.9], [33.72, [330, -20], 0.75], [34.8, [60, -130], 0.5], [35.3, [430, -70], 0.65], [36.14, [-40, 0], 0.5]),
    zoom: glide(b, 0.7, [32.05, 1.08, 0.8], [32.7, 1.14, 0.9], [33.72, 1.04, 0.75], [34.8, 1.42, 0.5], [35.6, 1.5, 0.4], [36.14, 0.86, 0.5]) * (1 + 0.06 * flash(b, 36, 0.3) * (b >= 36 ? 1 : 0)),
    ry: glide(b, 0, [32.05, 15, 0.8], [33.72, -13, 0.9], [35, -3, 0.8], [36.14, 0, 0.5]),
    rx: glide(b, 26, [32.05, 5, 0.8], [35, 12, 0.6], [35.8, 4, 0.5]),
  };
  look(eye, () => {
    // From one to the other, while a tool runs.
    const on = pr(b, 33.9, 34.1), busy = on * (1 - pr(b, 36, 36.2));
    if (on > 0) wire((u) => [mix(-372, -198, u), mix(20, -14, hand(u)) + 22 * Math.sin(u * Math.PI)], { n: 30, upto: on, width: 5, color: "#ffc6a3", light: WHITE, run: (u) => busy * running(b, { speed: 1.4, len: 0.4 })(u) });
    st.at({ x: -1010, y: -350, ry: glide(b, 0, [36.14, 9, 0.5]) }, () => chat(b));
    st.at({ x: -200, y: -390, ry: glide(b, 0, [36.14, -7, 0.5]) }, () => app("ai", b, {}, () => {
      // It reads the week, day after day.
      const r = (b - 34) / 0.7;
      if (r > 0 && r < 1.15) {
        const x = 93 + 1146 * r;
        st.fade(Math.max(93, x - 260), 60, Math.min(260, x - 93), 676, [0.92, 0.35, 0.05, 0], [0.92, 0.35, 0.05, 0.22], 0, { a: 1 - pr(b, 34.72, 34.8) });
        if (x < 1239) st.box(x - 1.5, 60, 3, 676, ORANGE);
      }
      reels.ai.boxes.blocks.forEach((box, i) => {
        if (i === 8) return;
        const at = 34 + (0.7 * (box[0] + 78 - 93)) / 1146, p = flash(b, at, 0.35);
        if (b < at || p < 0.02) return;
        const [x, y, w, h] = box;
        st.at({ x: x + w / 2, y: y + h / 2, z: 80 * p, s: 1 + 0.12 * p }, () => st.at({ x: -x - w / 2, y: -y - h / 2 }, () => { st.shadow(x, y + 5, w, h, 6, 9, { a: 0.35 * p }); piece("ai", 33, box, { r: 6 }); }));
      });
      const cx = SLOT[0] + SLOT[2] / 2, cy = SLOT[1] + SLOT[3] / 2;
      wave(cx, cy, b, 36, { from: 60, to: 420, len: 0.6, width: 18, color: ORANGE });
      burst(cx, cy, b, 36, { from: 105, to: 330, width: 8, color: ORANGE, n: 18, len: 0.5 });
      // The report leaves the day it was waiting on, for Thursday at nine.
      if (b > 34.95 && b < 36.6) {
        if (b < 36) {
          st.box(CHIP[0] - 1, CHIP[1] - 1, CHIP[2] + 2, CHIP[3] + 2, "#fcfcfc");
          st.box(CHIP[0], CHIP[1], CHIP[2], CHIP[3], WHITE, { r: 6, a: 0.5, edge: ["#fed7aa", 1] });
          // Its place, waiting.
          const q = pr(b, 35.1, 35.35);
          st.box(SLOT[0], SLOT[1], SLOT[2], SLOT[3], "#fdeee3", { r: 6, a: 0.55 * q, edge: [ORANGE, 1.5] });
        }
        const up = pr(b, 34.95, 35.2), go = pr(b, 35.2, 36, (p) => mix(hand(p), p * p, 0.55)), arc = Math.sin(Math.PI * go);
        const land = b >= 36, [x, y, w, h] = mix(CHIP, SLOT, go), s = land ? 1 + 0.12 * flash(b, 36, 0.25) : 1 + 0.5 * up * (1 - go * 0.6);
        st.at({ x: x + w / 2, y: y + h / 2 - 90 * arc, z: land ? 0 : 90 * up * (1 - go) + 240 * arc, s, rz: -7 * arc }, () => st.at({ x: -w / 2, y: -h / 2 }, () => {
          st.shadow(0, 8 + 40 * arc, w, h, 6, 14, { a: 0.4 * (land ? 1 - pr(b, 36.1, 36.5) : up) });
          const p = pic(cut("ai", 33).shot[0]), q = pic(cut("ai", 36.9).shot[0]), k = 3, m = pr(go, 0.4, 0.58);
          st.box(0, 0, w, h, "#fdeee3", { r: 6 });
          if (m < 1) st.pic(p, 0, (h - 20) / 2, w, 20, { r: 6, a: 1 - m, crop: CHIP.map((v) => v * k) });
          if (m > 0) st.pic(q, 0, 0, w, h, { r: 6, a: m, crop: SLOT.map((v) => v * k) });
        }));
      }
    }));
  });
  st.fade(0, 0, W, 300, [0.86, 0.32, 0.03, 0.96], [0.92, 0.345, 0.047, 0], 90, { a: pr(b, 32.1, 32.4) });
  say(b, "Pour le rapport, demandez à Claude.", 32.12, 36.86, W / 2, 160, 100, WHITE, { align: 0.5, step: 1 / 8 });
}

// ---- 10. Or another one (37-40) -----------------------------------------------------
const MINDS = ["claude", "openai", "gemini", "mistral", "deepseek"];
function minds(b) {
  st.box(0, 0, W, H, INK);
  st.glow(1100, 640, 1400, 900, "#3730a3", { a: 0.4 });
  const [w, h] = SIZE.mcp;
  const eye = {
    to: [glide(b, 460, [37, 316, 0.8]), glide(b, 420, [37, 268, 0.8])], zoom: glide(b, 1.15, [37, 1.42, 0.8], [38.55, 1.7, 1]),
    ry: glide(b, -24, [37, -7, 0.9], [38.3, 1.5, 1.6]), rx: glide(b, 18, [37, 5, 0.9], [38.3, 1, 1.6]),
  };
  let into = [330, 640];
  const now = Math.floor((b - 37.75) * 4), live = b > 37.75 ? now % 5 : -1;
  look(eye, () => {
    slab(w, h, 20);
    st.pic(pic(cut("mcp", b).shot[0]), 0, 0, w, h, { r: 20 });
    into = st.project(20, 262);
  });
  MINDS.forEach((m, i) => {
    const p = spring(b, 37 + i / 8, 2.2, 0.56), y = 312 + i * 147;
    if (p <= 0) return;
    // Each one plugged into the same place.
    const on = pr(b, 37.25 + i / 8, 37.6 + i / 8);
    if (on > 0) wire((u) => [mix(206, into[0], u), mix(y, into[1], hand(u))], { n: 36, upto: on, width: 4, color: "#4b4b57", light: WHITE, run: running(b, { speed: 1.1, from: i * 0.23, len: 0.28 }) });
    const beat = i === live ? flash(b, 37.75 + now / 4, 0.4) : 0;
    st.at({ x: 150, y, s: p * (1 + 0.12 * beat) }, () => {
      if (beat) st.glow(0, 0, 160, 160, "#818cf8", { a: 0.8 * beat });
      st.box(-56, -56, 112, 112, WHITE, { r: 30 });
      st.pic(pic(logo(m)), -32, -32, 64, 64);
    });
  });
  say(b, "Toute IA compatible MCP fait l'affaire.", 37.06, 39.84, W / 2, 172, 96, WHITE, { align: 0.5 });
}

// ---- 11. Reminders (40-44) ----------------------------------------------------------
function remind(b) {
  field(MIST, b);
  const full = b >= 42, [sx, sy] = shake(b, 42, 9);
  const eye = {
    to: [glide(b, 1140, [40, 1090, 1.4], [41.4, 960, 0.55]) + sx, glide(b, 700, [41.4, 640, 0.55], [43.72, 540, 0.3]) + sy],
    at: glide(b, [1236, 708], [41.4, [720, 405], 0.55]),
    zoom: glide(b, 2.5, [40, 2.62, 1.4], [41.4, 0.92, 0.55], [42.05, 0.98, 1.7], [43.72, 1.42, 0.3]) * (1 + 0.06 * flash(b, 42, 0.3) * (full ? 1 : 0)),
    ry: glide(b, 10, [40, 3, 1.4], [41.4, 0, 0.55]), rx: glide(b, 4, [41.4, 6, 0.5], [42, 2, 1.4], [43.72, 0, 0.3]),
  };
  look(eye, () => {
    st.at({ x: -18, y: -18 }, () => screen());
    st.box(-18, -18, 1476, 846, "#18181b", { r: 34 });
    const r = 1650 * pr(b, 42, 42.2, (p) => p ** 1.5);
    if (r < 1650) {
      st.fade(0, 0, 1440, 810, "#c7d2fe", "#e0e7ff", 60, { r: 18 });
      st.box(120, 90, 900, 560, WHITE, { r: 12, a: 0.55 });
      [0.5, 0.82, 0.76, 0.86, 0.6, 0, 0.8, 0.84, 0.42].forEach((u, i) => u && st.box(190, 160 + i * 46, 760 * u, i ? 14 : 24, "#c7d2fe", { r: 12, a: 0.8 }));
      const p = spring(b, 40.5, 1.8, 0.62);
      if (p > 0) st.at({ x: 1440 - 360 - 8 + 420 * (1 - p), y: 810 - 176 - 14 }, () => {
        st.shadow(8, 36, 344, 132, 16, 20, { a: 0.3 * clamp(p) });
        st.pic(pic(cut("reminder", b).shot[0]), 0, 0, 360, 176);
        for (const k of [40.62, 40.87, 41.12]) wave(31, 58, b, k, { from: 8, to: 110, len: 0.5, width: 4, color: INDIGO, a: 0.7 });
      });
    }
    // The next one starts from the corner too, and does not stop there.
    if (full) {
      const show = () => {
        st.box(0, 0, 1440, 810, WHITE, { r: 18 });
        st.pic(pic(cut("important", b).shot[0]), 0, 0, 1440, 810, { r: 18 });
        for (let k = 0; k < 7; k++) wave(720, 281, b, 42.1 + k / 4, { from: 26, to: 1250, len: 1.15, width: 18, color: "#a1a1aa", a: 0.6 });
      };
      if (r < 1650) {
        const [x, y] = st.project(1252, 716), [x1, y1] = st.project(1252 - Math.max(1, r), 716), R = Math.hypot(x1 - x, y1 - y);
        st.within([[x - R, y - R, 2 * R, 2 * R, R]], show);
      } else show();
    }
  });
  say(b, "Un rappel s'affiche", 40, 41.42, 110, 330, 112, INK);
  say(b, "dans un coin.", 40.25, 41.44, 110, 452, 112, INK);
  say(b, "S'il est important, il prend tout l'écran.", 41.75, 43.68, W / 2, 158, 92, INK, { align: 0.5 });
}

// ---- 12. What there is not (44-47.6) ------------------------------------------------
const POPS = [
  ["compte", 44, 960, 540, 1.35, -1], ["code", 44.25, 520, 350, 1.2, 3], ["formule", 44.5, 1370, 690, 1.1, -3], ["cookies", 44.625, 640, 850, 1.15, 2],
  ["notif", 44.75, 1480, 270, 1.2, 4], ["robot", 44.8125, 300, 640, 1.1, -5], ["essai", 44.875, 1010, 330, 1.2, 2], ["equipe", 44.9375, 1620, 660, 1.05, 5],
  ["avis", 45, 780, 600, 1.15, -4], ["mobile", 45.04, 1200, 900, 1.15, 3], ["sync", 45.07, 400, 180, 1.1, -3], ["cookies", 45.1, 1300, 140, 1.05, -2],
  ["essai", 45.12, 230, 930, 1.1, 4], ["notif", 45.14, 960, 760, 1.2, -3], ["code", 45.155, 1660, 930, 1.05, -4], ["avis", 45.17, 560, 480, 1.1, 5],
  ["mobile", 45.185, 1330, 480, 1.1, 2], ["compte", 45.2, 960, 420, 1.15, -2], ["sync", 45.21, 900, 980, 1.15, 3], ["formule", 45.22, 900, 600, 1.2, 1],
];
const BLOWN = 45.25;
const ZOOM = 46.42;
/** The sentence's full stop grows, and it was the screen of a PC. */
function noneOfIt(b) {
  field(MIST, b);
  const [sx, sy] = POPS.reduce((s, p) => shake(b, p[1] + 0.02, 5).map((v, i) => v + s[i]), shake(b, BLOWN, 22));
  if (b < ZOOM) {
    const none = "Ici, pas de compte à créer.", r = 1900 * pr(b, ZOOM - 0.14, ZOOM, inn), x = W / 2 + st.width(none, 136) / 2 - 20;
    say(b, none, BLOWN + 0.06, 47, W / 2, 582, 136, INK, { align: 0.5 });
    if (r > 0) st.within([[x - r, 572 - r, 2 * r, 2 * r, r]], () => desktop(-390, -310, 2700, 1700));
  } else st.at({ y: -1300 * pr(b, 47.46, 47.72, inn) }, () => home(b));
  st.at({ x: sx, y: sy }, () => POPS.forEach(([name, at, x, y, s, rz], i) => {
    const p = spring(b, at, 2.6, 0.55), t = Math.max(0, (b - BLOWN - 0.02 * die(i)) * BAR);
    if (p <= 0 || t > 0.75) return;
    const [w, h] = props[`pop-${name}`], a = Math.atan2(y - 560 + (die(i) - 0.5) * 200, x - 960 + (die(i + 9) - 0.5) * 500);
    // At last, all of it blown away.
    st.at({ x: x + Math.cos(a) * 3400 * t, y: y + Math.sin(a) * 2600 * t + 1500 * t * t, z: 900 * t, s: s * mix(0.5, 1, p), rz: rz + (die(i + 5) - 0.5) * 500 * t, rx: 200 * t * (die(i + 6) - 0.5), o: clamp(p * 4) * (1 - inn(t / 0.75)) }, () =>
      st.at({ x: -w / 2, y: -h / 2 }, () => {
        st.shadow(4, 14, w - 8, h, 18, 26, { a: 0.3 });
        st.pic(pic(`props/pop-${name}.png`), 0, 0, w, h, { r: 18, edge: [[0, 0, 0, 0.12], 1] });
      }),
    );
  }));
}
/** What is on, in a screen of this size. */
const desktop = (x, y, w, h) => st.fade(x + 18, y + 18, w - 36, h - 36, "#e0e7ff", "#c7d2fe", 60, { r: 22 });
/** The notes, at home: they go to and fro in the PC, and never out. */
function home(b) {
  const p = spring(b, ZOOM, 1.5, 0.7);
  if (p <= 0) return;
  const w = mix(2700, 1160, p), h = mix(1700, 662, p), x = (W - w) / 2, y = mix(540, 602, p) - h / 2;
  st.box(960 - 110, y + h - 4, 220, 90, "#27272a");
  st.box(960 - 230, y + h + 80, 460, 24, "#27272a", { r: 12 });
  st.shadow(x, y + 20, w, h, 44, 46, { a: 0.25 });
  st.box(x, y, w, h, "#18181b", { r: 38 });
  desktop(x, y, w, h);
  const s = 0.62, cw = 165 * s + 6, ch = 100 * s + 6, t = (b - ZOOM) * BAR, at = 960 + (y + h / 2 - 540);
  for (let i = 0; i < 12; i++) {
    const v = 420 + 300 * die(i + 2), a = die(i * 3) * 6.28;
    const cx = bounce(960 + Math.cos(a) * v * (t + 0.35), x + 18 + cw, x + w - 18 - cw), cy = bounce(at - 420 + Math.sin(a) * v * (t + 0.35), y + 18 + ch, y + h - 18 - ch);
    st.at({ x: cx, y: cy, s: s * clamp(p * 1.4) }, () => noteCard(NOTES[(i * 5) % NOTES.length], i));
  }
  say(b, "Vos notes restent sur votre PC.", 46.5, 47.5, W / 2, 178, 108, INK, { align: 0.5 });
}

// ---- 13. Done (47.6-49.5) -----------------------------------------------------------
function done(b) {
  const green = pr(b, 48, 48.4, out), [sx, sy] = shake(b, 48, 26);
  if (b >= 47.72) field(MIST, b, { until: 48 });
  if (green > 0) {
    if (green < 1) st.within([[960 - 1300 * green, 560 - 1300 * green, 2600 * green, 2600 * green, 1300 * green]], () => field(GREEN, b));
    else field(GREEN, b);
  }
  const p = spring(b, 47.55, 1.8, 0.7), away = pr(b, 49.2, 49.48, inn);
  const s = glide(b, 1.72, [47.6, 1.8, 0.4], [48.03, 1.88, 1.2]) * (1 - 0.07 * flash(b, 48, 0.3) * (b >= 48 ? 1 : 0));
  for (const [at, r] of [[48, 1500], [48.08, 1150], [48.18, 800]]) wave(960, 560, b, at, { from: 200, to: r, len: 0.8, width: 60, a: 0.35 });
  burst(960, 560, b, 48, { from: 330, to: 1050, width: 18, n: 26, len: 0.6, turn: 7 });
  st.at({ x: 960 + sx, y: mix(1500, 560, p) - 1200 * away + sy, s, rx: glide(b, 26, [47.6, 6, 0.4], [48.1, 0, 0.8]), ry: glide(b, -10, [47.6, 0, 0.6], [48.2, 6, 1]), rz: b >= 48 ? 1.2 * shake(b, 48, 1.4)[0] : 0 }, () =>
    st.at({ x: -484, y: -73.5 }, () => {
      slab(968, 147, 20, { far: 1.2, depth: 12 });
      st.pic(pic(cut("done", b).near), 0, 0, 968, 147, { r: 20, edge: [[0, 0, 0, 0.1], 1] });
      st.at({ x: -272, y: -201 }, () => hands("done", b, 1.2));
    }),
  );
  say(b, "Une de faite.", 48.06, 49.22, 116, 290, 112, WHITE);
  say(b, "La suivante est à 14 h.", 48.33, 49.24, 116 + st.width("Une de faite. ", 112), 290, 112, WHITE, { step: 1 / 20 });
}

// ---- 14. The week in review (49.4-52) -----------------------------------------------
function review(b) {
  field(GREEN, b);
  const p = spring(b, 49.42, 1.5, 0.74), fall = pr(b, 51.82, 52, inn);
  const eye = {
    to: [960, mix(1500, 262, p) + 900 * fall], at: [glide(b, 640, [49.9, 560, 1], [50.8, 720, 1.1]), 44],
    zoom: glide(b, 1.36, [49.9, 1.46, 1.2]), rx: glide(b, 34, [49.4, 10, 0.9], [50.5, 4, 1.2]), ry: glide(b, 0, [49.6, 6, 0.8], [50.6, -5, 1.2]), rz: 5 * fall,
  };
  look(eye, () => app("review", b, {}, () => {
    // Its figures lean out, one after the other.
    reels.review.boxes.figures.slice(0, 4).forEach(([x, y, w, h], i) => {
      const q = Math.sin(Math.PI * pr(b, 50 + i / 4, 50.55 + i / 4, (v) => v));
      if (q > 0) st.at({ x: x + w / 2, y: y + h / 2, z: 90 * q, s: 1 + 0.06 * q }, () => st.at({ x: -x - w / 2, y: -y - h / 2 }, () => { st.shadow(x, y + 8, w, h, 16, 18, { a: 0.3 * q }); piece("review", b, [x, y, w, h], { r: 16 }); }));
    });
  }));
  say(b, "Vendredi, vous savez où est passée la semaine.", 49.55, 51.8, W / 2, 158, 82, WHITE, { align: 0.5 });
}

// ---- 15. The same list (52-54), and the name (54-57.6) ------------------------------
const ANSWERS = [["Terminé", "#4ade80", 52.5], ["Mardi, 11:00", "#2dd4bf", 52.75], ["Jeudi, 9:00", "#fb923c", 53], ["Notée", YELLOW, 53.25]];
function end(b) {
  st.box(0, 0, W, H, INK);
  field(INK, b, { a: pr(b, 54, 54.7) });
  TASKS.forEach((task, i) => {
    const y = 347 + i * 150, p = spring(b, 52 + i / 32, 2, 0.76), q = pr(b, 53.86 + i * 0.02, 54.02 + i * 0.02, inn);
    if (p <= 0 || q >= 1) return;
    const [now, color, at] = ANSWERS[i], turn = spring(b, at, 1.9, 0.6), x = -1500 * q;
    st.text(task, 240 - (1 - p) * 70 + x, y, 92, WHITE, { a: clamp(p * 3) });
    // Each "later" turns over: there is a time behind it.
    st.at({ x: 1680 + 1500 * q, y: y - 32, rx: turn * 180 }, () => {
      if (turn < 0.5) st.text("Plus tard.", 0, 32, 92, "#8f8f8f", { align: 1, a: clamp(p * 3) });
      else st.at({ rx: 180 }, () => st.text(now, 0, 32, 92, color, { align: 1 }));
    });
    if (b > at) st.glow(1500, y - 32, 520, 130, color, { a: 0.3 * flash(b, at, 0.5) });
  });
  if (b < 54) return;
  // The clock stops at a note again.
  const S = 300, pop = spring(b, 54, 2, 0.62), line = spring(b, 54.42, 1.8, 0.62), p = spring(b, 54.5, 1.6, 0.74), aside = pr(b, 54.45, 54.85);
  const x = 960 - 212 * aside, y = mix(500, 342, aside);
  // All of it stays to the last frame: it is what a player stops on.
  if (p > 0) st.text("vity", x + 190 - (1 - p) * 260, y + 76, 236, WHITE, { track: -0.04, a: clamp(p * 3 - 0.4) });
  st.at({ x, y, s: pop }, () => icon(S, { square: WHITE, ink: INK, hands: 1 - line, turn: 1.5 * (1 - out((b - 54) / 0.55)) }));
  wave(960, 500, b, 54.02, { from: 160, to: 1000, len: 0.7, width: 40, a: 0.16 });
  say(b, "Gratuit et open source.", 55, 99, W / 2, 632, 84, WHITE, { align: 0.5, step: 1 / 8 });
  const u = spring(b, 55.5, 2.1, 0.6), url = "github.com/teamssUTXO/vity", f = { font: "Inter", weight: 550, track: -0.02 }, w = st.width(url, 42, f) + 100;
  if (u > 0) st.at({ x: W / 2, y: 768, s: mix(0.7, 1, u), o: clamp(u * 3) }, () => { st.box(-w / 2, -48, w, 96, WHITE, { r: 48 }); st.text(url, 0, 15, 42, INK, { ...f, align: 0.5 }); });
  const q = pr(b, 55.75, 56);
  st.text("Pour Windows 10 et 11", W / 2, 904, 33, "#a3a3a3", { font: "Inter", weight: 500, align: 0.5, a: q });
  st.text("Musique : « Werq », Kevin MacLeod (incompetech.com), extraits. Licence Creative Commons BY 4.0 : creativecommons.org/licenses/by/4.0", W / 2, 1026, 21, "#8a8a8a", { font: "Inter", weight: 450, align: 0.5, a: q });
}

// ---- From one to the next -----------------------------------------------------------
/** The logo's two lines sweep across, the next picture inside them. */
function sweep(b, at, fn) {
  const p = pr(b, at - 0.2, at + 0.12, (q) => clamp(q) ** 2.2), q = pr(b, at - 0.13, at + 0.18, (x) => clamp(x) ** 2.2), w = W + 700;
  if (q >= 1) return fn(b);
  st.within([[-w + (w - 200) * p, -300, w, H / 2 + 302, 280], [-w + (w - 200) * q, H / 2 - 2, w, H / 2 + 302, 280]], () => fn(b));
}
/** The next picture opens as a disc from a point. */
function open(b, at, [x, y], fn, len = 0.32) {
  const r = 2300 * pr(b, at, at + len, (p) => clamp(p) ** 1.8);
  if (r >= 2300) return fn(b);
  if (r > 0) st.within([[x - r, y - r, 2 * r, 2 * r, r]], () => fn(b));
}
function compose(t) {
  const b = (t - OFFSET) / BAR;
  if (b < 7.72) return later(b);
  if (b < 10) {
    name(b);
    // The last of the clock, on the black that closes.
    if (b < 7.94) {
      const go = pr(b, 7.72, 7.94, inn);
      st.at({ x: W / 2, y: 540, s: 1 - 0.68 * go, o: 1 - go }, () => clock(b));
    }
    return;
  }
  if (b < 12) return call(b);
  if (b < 12.3) {
    call(b);
    let from = [960, 560];
    look(callEye(12), () => (from = st.project(638, 545)));
    return open(b, 12, from, start);
  }
  if (b < 13.8) { start(b); return card(b); }
  if (b < 14.1) { start(b); open(b, 13.8, [960, 92], over, 0.28); return card(b); }
  if (b < 15.95) return over(b);
  if (b < 16) { over(b); return st.box(0, 0, W, H, "#07070c", { a: pr(b, 15.95, 16) }); }
  if (b < 20) return night(b);
  if (b < 23.8) return search(b);
  if (b < 24.18) { search(b); return sweep(b, 24, week); }
  if (b < 31.8) return week(b);
  if (b < 32.18) { week(b); return sweep(b, 32, claude); }
  if (b < 36.92) return claude(b);
  if (b < 37.2) { claude(b); return open(b, 36.92, [960, 640], minds, 0.26); }
  if (b < 39.8) return minds(b);
  if (b < 40.18) { minds(b); return sweep(b, 40, remind); }
  if (b < 44) return remind(b);
  if (b < 47.5) return noneOfIt(b);
  if (b < 47.72) { noneOfIt(b); return done(b); }
  if (b < 49.44) return done(b);
  if (b < 52) return review(b);
  end(b);
}

// ---- Frames -------------------------------------------------------------------------
/** The pictures an instant needs and does not have. */
function lacks(t) {
  missing.clear();
  st.begin();
  compose(t);
  return [...missing];
}
window.draw = async (t) => {
  tick++;
  for (let list; (list = lacks(t)).length; ) for (const f of list) await develop(f);
  const n = st.shoot(t, compose, FPS);
  st.gl.finish();
  // The next ones, while this one is saved.
  for (const k of [1, 2, 3]) for (const f of lacks(Math.min(window.DURATION, t + k / FPS))) void read(f);
  return n;
};
window.READY = (async () => {
  await Promise.all([document.fonts.load("600 80px Outfit"), document.fonts.load("450 80px Inter")]);
  const get = async (n) => (await fetch(`shots/${n}.json`)).json();
  await Promise.all(["call", "today", "bar", "note", "find", "week", "ai", "mcp", "reminder", "important", "done", "review"].map(async (n) => (reels[n] = await get(n))));
  props = await get("props");
  // The pointer, and the marks of the assistants, drawn large.
  const draw = (w, h, k, fn) => {
    const c = Object.assign(document.createElement("canvas"), { width: w * k, height: h * k }), g = c.getContext("2d");
    g.scale(k, k);
    fn(g);
    return st.texture(c);
  };
  const path = new Path2D(ARROW);
  const shape = (fill, line) => (g) => { g.translate(8, 8); g.lineJoin = "round"; g.lineWidth = 2.6; g.strokeStyle = line; g.stroke(path); g.fillStyle = fill; g.fill(path); };
  arrow = { pic: draw(32, 40, 16, shape(INK, WHITE)), dark: draw(32, 40, 16, shape(INK, INK)) };
  await Promise.all(["claude-color", "openai", "gemini-color", "mistral-color", "deepseek-color"].map(async (n) => {
    const im = new Image(256, 256);
    im.src = `/node_modules/@lobehub/icons-static-svg/icons/${n}.svg`;
    await im.decode();
    files.set(logo(n.replace("-color", "")), { ...draw(64, 64, 4, (g) => g.drawImage(im, 0, 0, 64, 64)), used: 0 });
  }));
})();
