/**
 * The film's stage: pictures, shapes and words as flat cards in a 3D space, seen through
 * one lens. A frame is the average of several instants while the shutter is open, as many
 * as its fastest card needs: that is what makes fast moves smooth. Nothing snaps to a pixel.
 */
export const W = 1920, H = 1080;
/** How far the eye is from the picture's plane. */
const EYE = 2600;
/** Part of a frame during which the shutter is open. */
const SHUTTER = 0.55;
const MAX_INSTANTS = 40;

const VERT = `#version 300 es
layout(location=0) in vec2 c;
uniform mat4 M; uniform vec4 box; uniform float pad;
out vec2 p;
void main() {
  vec2 h = box.zw * .5, q = (c * 2. - 1.) * (h + pad);
  p = q;
  gl_Position = M * vec4(box.xy + h + q, 0., 1.);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 p; out vec4 o;
uniform vec4 box, uv, color, color2, edge, maskA, maskB;
uniform vec4 round_;
uniform float edgeW, sigma, blur, bias;
uniform vec2 maskR;
uniform int kind, masks, ink;
uniform sampler2D tex;
float sd(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
float cover(float d) { return clamp(.5 - d / max(length(vec2(dFdx(d), dFdy(d))), 1e-5), 0., 1.); }
vec2 erf2(vec2 x) { vec2 s = sign(x), a = abs(x); x = 1. + (.278393 + (.230389 + .078108 * a * a) * a) * a; x *= x; return s - s / (x * x); }
float blurredRow(float x, float y, float s, float r, vec2 h) {
  float d = min(h.y - r - abs(y), 0.), c = h.x - r + sqrt(max(0., r * r - d * d));
  vec2 i = .5 + .5 * erf2((x + vec2(-c, c)) * (sqrt(.5) / s));
  return i.y - i.x;
}
/* A rounded box blurred by a gaussian (after Evan Wallace). */
float shade(vec2 q, vec2 h, float s, float r) {
  float lo = q.y - h.y, hi = q.y + h.y, a = clamp(-3. * s, lo, hi), b = clamp(3. * s, lo, hi), st = (b - a) / 6., y = a + st * .5, v = 0.;
  for (int i = 0; i < 6; i++) { v += blurredRow(q.x, q.y - y, s, r, h) * exp(-y * y / (2. * s * s)) / (2.5066 * s) * st; y += st; }
  return v;
}
vec4 look(vec2 u) {
  vec2 dx = dFdx(u), dy = dFdy(u);
  if (blur > 0.) {
    vec2 px = blur * uv.zw / box.zw, size = vec2(textureSize(tex, 0));
    float lod = max(0., log2(max(px.x * size.x, px.y * size.y) * .55));
    vec4 s = vec4(0.); float n = 0.;
    for (int i = 0; i < 24; i++) {
      float f = float(i) + .5, a = f * 2.39996, r = sqrt(f / 24.), w = exp(-1.6 * r * r);
      s += textureLod(tex, u + vec2(cos(a), sin(a)) * r * px * 1.6, lod) * w; n += w;
    }
    return s / n;
  }
  return .25 * (texture(tex, u + .125 * dx + .375 * dy, bias) + texture(tex, u - .125 * dx - .375 * dy, bias)
              + texture(tex, u + .375 * dx - .125 * dy, bias) + texture(tex, u - .375 * dx + .125 * dy, bias));
}
void main() {
  vec2 h = box.zw * .5;
  float r = p.x < 0. ? (p.y < 0. ? round_.x : round_.w) : (p.y < 0. ? round_.y : round_.z);
  vec2 t = p / box.zw + .5;
  if (kind == 3) o = color * shade(p, h, sigma, r);
  else {
    float d = sd(p, h, r), c = cover(d);
    vec4 f = color;
    if (kind == 1) f = look(uv.xy + t * uv.zw) * color.a;
    else if (kind == 2) f = look(uv.xy + t * uv.zw).a * color;
    else if (kind == 4) f = mix(color, color2, clamp(dot(p, edge.xy) / edge.z + .5, 0., 1.));
    else if (kind == 5) f = mix(color, color2, smoothstep(0., 1., length(p / h)));
    if (edgeW > 0. && kind != 4) { float e = c * (1. - cover(d + edgeW)); f = mix(f, vec4(edge.rgb, 1.) * edge.a + f * (1. - edge.a), e); }
    o = f * c;
  }
  if (masks > 0) {
    float m = cover(sd(gl_FragCoord.xy - maskA.xy, maskA.zw, maskR.x));
    if (masks > 1) m = max(m, cover(sd(gl_FragCoord.xy - maskB.xy, maskB.zw, maskR.y)));
    o *= m;
  }
  /* As ink on paper: what is dark stays dark. */
  if (ink > 0) o = vec4(1. - o.a + o.rgb, 1.);
}`;
const FULL = `#version 300 es
layout(location=0) in vec2 c; out vec2 t; void main() { t = c; gl_Position = vec4(c * 2. - 1., 0., 1.); }`;
const ADD = `#version 300 es
precision highp float; in vec2 t; out vec4 o; uniform sampler2D tex; uniform float k;
void main() { vec3 c = texture(tex, t).rgb; o = vec4(pow(c, vec3(2.2)) * k, 1.); }`;
const SHOW = `#version 300 es
precision highp float; in vec2 t; out vec4 o; uniform sampler2D tex; uniform float gamma, seed;
float n(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
void main() {
  vec3 c = pow(texture(tex, t).rgb, vec3(gamma));
  /* Soft shades keep no steps: a grain finer than one level. */
  o = vec4(c + (n(gl_FragCoord.xy) + n(gl_FragCoord.yx + 7.) - 1.) / 255. * .75, 1.);
}`;

// ---- Matrices (columns first) ----
const mul = (a, b) => {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
const shift = (x, y, z = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const size = (x, y = x, z = 1) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
const spin = (deg, a, b) => {
  const m = size(1), t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  m[a * 5] = c; m[b * 5] = c; m[a * 4 + b] = s; m[b * 4 + a] = -s;
  return m;
};
/** From the film's pixels (y down, z toward the eye) to the screen. */
const LENS = mul([2 / W, 0, 0, 0, 0, -2 / H, 0, 0, 0, 0, 0, -1 / EYE, 0, 0, 0, 1], shift(-W / 2, -H / 2));

export const rgb = (hex, a = 1) => {
  if (Array.isArray(hex)) return hex.length > 3 ? hex.map((v, i) => (i < 3 ? v : v * a)) : [...hex, a];
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a];
};
const pre = ([r, g, b, a], o = 1) => [r * a * o, g * a * o, b * a * o, a * o];

export class Stage {
  constructor(canvas, scale) {
    canvas.width = W * scale;
    canvas.height = H * scale;
    this.scale = scale;
    const gl = (this.gl = canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" }));
    gl.getExtension("EXT_color_buffer_float");
    this.sharp = gl.getExtension("EXT_texture_filter_anisotropic");
    const program = (v, f) => {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      const at = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
        const { name } = gl.getActiveUniform(p, i);
        at[name] = gl.getUniformLocation(p, name);
      }
      return { p, at };
    };
    this.cards = program(VERT, FRAG);
    this.add = program(FULL, ADD);
    this.show = program(FULL, SHOW);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    const target = () => {
      const tex = gl.createTexture(), fb = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, canvas.width, canvas.height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fb };
    };
    this.instant = target();
    this.sum = target();
    // Bound while nothing else is: a target cannot be read and drawn at once.
    this.blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.words = new Map();
    this.pad = document.createElement("canvas").getContext("2d");
    this.begin();
  }

  // ---- Where things go ----
  begin() {
    this.list = [];
    this.m = LENS;
    this.stack = [];
    this.o = 1;
    this.mask = null;
  }
  /** Draws `fn` moved, turned (degrees) and scaled around the point (x, y, z). */
  at({ x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1, sx = s, sy = s, o = 1 }, fn) {
    if (o <= 0.001) return;
    const { m, o: was } = this;
    let n = mul(m, shift(x, y, z));
    if (rz) n = mul(n, spin(rz, 0, 1));
    if (ry) n = mul(n, spin(ry, 0, 2));
    if (rx) n = mul(n, spin(rx, 1, 2));
    this.m = sx === 1 && sy === 1 ? n : mul(n, size(sx, sy));
    this.o = was * o;
    fn();
    this.m = m;
    this.o = was;
  }
  /** Draws `fn` inside these boxes of the screen only: [x, y, w, h, radius], one or two of them. */
  within(boxes, fn) {
    const was = this.mask;
    this.mask = boxes;
    fn();
    this.mask = was;
  }
  /** Where a point of the current space lands on the screen. */
  project(x, y) {
    const { m } = this, w = m[3] * x + m[7] * y + m[15];
    return [((m[0] * x + m[4] * y + m[12]) / w + 1) * (W / 2), (1 - (m[1] * x + m[5] * y + m[13]) / w) * (H / 2)];
  }

  // ---- What there is to draw ----
  push(kind, x, y, w, h, o) {
    const a = this.o * (o.a ?? 1);
    if (a <= 0.001 || w <= 0 || h <= 0) return;
    this.list.push({ kind, m: this.m, x, y, w, h, mask: this.mask, ...o, a });
  }
  /** A box of plain colour: `r` its corners, `edge` [colour, width], `ink` to colour what is under it. */
  box(x, y, w, h, color, o = {}) {
    this.push(0, x, y, w, h, { color: rgb(color), ...o });
  }
  /** A box shaded from one colour to another, along an angle. */
  fade(x, y, w, h, from, to, deg = 90, o = {}) {
    const t = (deg * Math.PI) / 180, d = [Math.cos(t), Math.sin(t)];
    this.push(4, x, y, w, h, { color: rgb(from), color2: rgb(to), edge4: [d[0], d[1], Math.abs(d[0]) * w + Math.abs(d[1]) * h, 0], ...o });
  }
  /** A disc of light: a colour at its centre, nothing at its edge. */
  glow(x, y, rx, ry, color, o = {}) {
    this.push(5, x - rx, y - ry, 2 * rx, 2 * ry, { color: rgb(color), color2: [0, 0, 0, 0], ...o });
  }
  ring(x, y, r, width, color, o = {}) {
    this.push(0, x - r, y - r, 2 * r, 2 * r, { color: [0, 0, 0, 0], r, edge: [color, width], ...o });
  }
  disc(x, y, r, color, o = {}) {
    this.push(0, x - r, y - r, 2 * r, 2 * r, { color: rgb(color), r, ...o });
  }
  shadow(x, y, w, h, r, sigma, o = {}) {
    this.push(3, x, y, w, h, { color: rgb(o.color ?? "#000000"), r, sigma, ...o });
  }
  /** A picture, or the part `crop` [x, y, w, h] of it, in its own pixels. */
  pic(p, x, y, w, h, o = {}) {
    if (!p) return;
    const [u, v, uw, vh] = o.crop ?? [0, 0, p.w, p.h];
    this.push(1, x, y, w, h, { tex: p.tex, uv: [u / p.w, v / p.h, uw / p.w, vh / p.h], ...o });
  }

  // ---- Words ----
  /** A word set in type, once: a mask to be coloured. */
  word(text, px, { font = "Outfit", weight = 600, track = font === "Outfit" ? -0.02 : -0.01 } = {}) {
    const id = `${text}|${px}|${font}|${weight}|${track}`;
    let w = this.words.get(id);
    if (w) return w;
    const { gl, pad: c } = this, k = Math.min(3, 9000 / (px * text.length * 0.62 + px));
    const style = () => {
      c.font = `${weight} ${px * k}px ${font}`;
      c.letterSpacing = `${track * px * k}px`;
    };
    style();
    const adv = c.measureText(text).width, m = Math.ceil(px * k * 0.3);
    c.canvas.width = Math.ceil(adv) + 2 * m;
    c.canvas.height = Math.ceil(px * k * 1.4) + 2 * m;
    style();
    c.fillStyle = "#fff";
    c.textBaseline = "alphabetic";
    const base = m + px * k * 1.05;
    c.fillText(text, m, base);
    w = { ...this.texture(c.canvas), adv: adv / k, x: -m / k, y: -base / k, W: c.canvas.width / k, H: c.canvas.height / k };
    this.words.set(id, w);
    return w;
  }
  width(text, px, o) {
    return this.word(text, px, o).adv;
  }
  /** Writes a text from the left end of its baseline (`align`: 0 left, .5 centred, 1 right). */
  text(text, x, y, px, color, o = {}) {
    const w = this.word(text, px, o);
    let [bx, by, bw, bh] = [x + w.x - w.adv * (o.align ?? 0), y + w.y, w.W, w.H], crop = [0, 0, w.w, w.h];
    if (o.clip) {
      // Only what is between these two heights.
      const top = Math.max(by, o.clip[0]), low = Math.min(by + bh, o.clip[1]);
      if (low <= top) return;
      crop = [0, ((top - by) / bh) * w.h, w.w, ((low - top) / bh) * w.h];
      [by, bh] = [top, low - top];
    }
    this.push(2, bx, by, bw, bh, { tex: w.tex, uv: [0, crop[1] / w.h, 1, crop[3] / w.h], color: rgb(color), ...o, r: 0 });
  }

  // ---- Pictures ----
  texture(source, old) {
    const { gl } = this, tex = old?.tex ?? gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !(source instanceof ImageBitmap));
    if (old && old.w === source.width && old.h === source.height) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.sharp) gl.texParameterf(gl.TEXTURE_2D, this.sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return { tex, w: source.width, h: source.height };
  }

  // ---- The camera ----
  /** How far, in the film's real pixels, the fastest card goes between two instants. */
  reach(a, b) {
    let far = 0;
    const spot = (c, x, y) => {
      const { m } = c, w = m[3] * x + m[7] * y + m[15];
      return w > 0.05 ? [((m[0] * x + m[4] * y + m[12]) / w) * (W / 2), ((m[1] * x + m[5] * y + m[13]) / w) * (H / 2)] : null;
    };
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const [p, q] = [a[i], b[i]];
      if (p.kind !== q.kind || p.tex !== q.tex) continue;
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const s = spot(p, p.x + u * p.w, p.y + v * p.h), e = spot(q, q.x + u * q.w, q.y + v * q.h);
        // What stays out of the picture needs nothing.
        if (!s || !e || (Math.abs(s[0]) > W && Math.abs(e[0]) > W) || (Math.abs(s[1]) > H && Math.abs(e[1]) > H)) continue;
        far = Math.max(far, Math.hypot(s[0] - e[0], s[1] - e[1]));
      }
    }
    return far * this.scale;
  }
  /** Takes the frame at `t` (seconds): `compose(t)` draws the film at an instant. */
  shoot(t, compose, fps = 60) {
    const { gl } = this, open = SHUTTER / fps;
    const list = (at) => (this.begin(), compose(at), this.list);
    const ends = [list(t - open / 2), list(t + open / 2)];
    const n = Math.min(MAX_INSTANTS, Math.max(1, Math.ceil(this.reach(...ends) / 5)));
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    if (n > 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sum.fb);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    for (let i = 0; i < n; i++) {
      this.draw(n === 1 ? list(t) : list(t + open * ((i + 0.5) / n - 0.5)));
      if (n > 1) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.sum.fb);
        gl.useProgram(this.add.p);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.uniform1f(this.add.at.k, 1 / n);
        gl.bindTexture(gl.TEXTURE_2D, this.instant.tex);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.show.p);
    gl.blendFunc(gl.ONE, gl.ZERO);
    gl.uniform1f(this.show.at.gamma, n > 1 ? 1 / 2.2 : 1);
    gl.uniform1f(this.show.at.seed, (t * 7.13) % 10);
    gl.bindTexture(gl.TEXTURE_2D, (n > 1 ? this.sum : this.instant).tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return n;
  }
  draw(list) {
    const { gl, scale } = this, { p, at } = this.cards;
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.instant.fb);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(p);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let ink = false;
    gl.uniform1i(at.ink, 0);
    for (const c of list) {
      if (!!c.ink !== ink) {
        ink = !!c.ink;
        gl.uniform1i(at.ink, ink ? 1 : 0);
        gl.blendFunc(ink ? gl.DST_COLOR : gl.ONE, ink ? gl.ZERO : gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.uniform1i(at.kind, c.kind);
      gl.uniformMatrix4fv(at.M, false, c.m);
      gl.uniform4f(at.box, c.x, c.y, c.w, c.h);
      gl.uniform1f(at.pad, c.kind === 3 ? c.sigma * 3 : 2);
      const r = Array.isArray(c.r) ? c.r : [c.r ?? 0, c.r ?? 0, c.r ?? 0, c.r ?? 0], most = Math.min(c.w, c.h) / 2;
      gl.uniform4f(at.round_, Math.min(r[0], most), Math.min(r[1], most), Math.min(r[2], most), Math.min(r[3], most));
      gl.uniform4fv(at.color, c.color ? pre(c.color, c.a) : [0, 0, 0, c.a]);
      gl.uniform4fv(at.color2, c.color2 ? pre(c.color2, c.a) : [0, 0, 0, 0]);
      gl.uniform1f(at.sigma, c.sigma ?? 1);
      gl.uniform1f(at.edgeW, c.edge ? c.edge[1] : 0);
      gl.uniform4fv(at.edge, c.edge4 ?? (c.edge ? rgb(c.edge[0], c.a) : [0, 0, 0, 0]));
      gl.uniform1f(at.blur, c.blur ?? 0);
      gl.uniform1f(at.bias, c.bias ?? -0.8);
      if (c.tex) {
        gl.uniform4fv(at.uv, c.uv);
        gl.bindTexture(gl.TEXTURE_2D, c.tex);
      }
      gl.uniform1i(at.masks, c.mask?.length ?? 0);
      c.mask?.forEach(([x, y, w, h, rad], i) => {
        gl.uniform4f(i ? at.maskB : at.maskA, (x + w / 2) * scale, (H - y - h / 2) * scale, (w / 2) * scale, (h / 2) * scale);
      });
      if (c.mask) gl.uniform2f(at.maskR, c.mask[0][4] * scale, (c.mask[1]?.[4] ?? 0) * scale);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }
}
