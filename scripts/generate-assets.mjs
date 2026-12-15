#!/usr/bin/env node
// Procedurally renders the app icon and the bundled atmospheric backdrops.
// Backdrops are written as PNG and converted to WebP with `cwebp` (libwebp).
//   node scripts/generate-assets.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// ---------------------------------------------------------------- PNG encoder
const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy
      ? rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
      : raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------- noise helpers
let seed = 1337;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const smooth = (t) => t * t * (3 - 2 * t);
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  const u = smooth(xf), v = smooth(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 5) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; }
  return s;
}
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (c1, c2, t) => [mix(c1[0], c2[0], t), mix(c1[1], c2[1], t), mix(c1[2], c2[2], t)];
const hexc = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function render(w, h, fn) {
  const buf = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = fn(x, y);
      const i = (y * w + x) * 4;
      // tiny dither to avoid banding
      const d = (hash(x, y) - 0.5) * 2.2;
      buf[i] = clamp(r + d, 0, 255);
      buf[i + 1] = clamp(g + d, 0, 255);
      buf[i + 2] = clamp(b + d, 0, 255);
      buf[i + 3] = a;
    }
  }
  return buf;
}

function stars(w, h, count, maxR = 1.6) {
  const list = [];
  for (let i = 0; i < count; i++) {
    list.push({ x: rand() * w, y: rand() * h, r: 0.4 + Math.pow(rand(), 6) * maxR, b: 0.4 + rand() * 0.6 });
  }
  // spatial grid lookup
  const cell = 32, cols = Math.ceil(w / cell), grid = new Map();
  for (const s of list) {
    const k = Math.floor(s.y / cell) * cols + Math.floor(s.x / cell);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(s);
  }
  return (x, y) => {
    let v = 0;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const arr = grid.get((cy + dy) * cols + (cx + dx));
        if (!arr) continue;
        for (const s of arr) {
          const d2 = (x - s.x) ** 2 + (y - s.y) ** 2;
          v += s.b * Math.exp(-d2 / (s.r * s.r * 1.4));
        }
      }
    return v;
  };
}

function saveWebp(name, w, h, buf, q = 78) {
  const dir = join(root, "src/assets/backdrops");
  mkdirSync(dir, { recursive: true });
  const png = join(dir, `${name}.png`);
  writeFileSync(png, encodePNG(w, h, buf));
  execFileSync("cwebp", ["-quiet", "-q", String(q), "-m", "6", png, "-o", join(dir, `${name}.webp`)]);
  unlinkSync(png);
  console.log("backdrop", name);
}

const W = 1920, H = 1080;

// 1. Galaxy / event horizon
function galaxy() {
  seed = 11;
  const st = stars(W, H, 2600);
  const cx = W * 0.62, cy = H * 0.42;
  return render(W, H, (x, y) => {
    const dx = (x - cx) / W, dy = (y - cy) / W * 1.9; // tilt the disc
    const r = Math.hypot(dx, dy) + 1e-6;
    const th = Math.atan2(dy, dx);
    const arms = 2;
    const spiral = Math.cos(arms * th - Math.log(r) * 4.2);
    const n = fbm(x / 140, y / 140, 5);
    const armMask = Math.pow(clamp(spiral * 0.5 + 0.5), 3) * Math.exp(-r * 4.2) * (0.6 + n * 0.8);
    const core = Math.exp(-r * r * 260) * 1.4 + Math.exp(-r * 18) * 0.35;
    const dust = Math.pow(fbm(x / 60 + 7, y / 60, 4), 2) * Math.exp(-r * 5);
    const base = mix3(hexc("#05080d"), hexc("#0b1220"), y / H);
    let c = base;
    c = mix3(c, hexc("#1d6f86"), clamp(armMask * 1.3));
    c = mix3(c, hexc("#10d9a8"), clamp(armMask * 0.55 - dust * 0.4));
    c = mix3(c, hexc("#6b4bb8"), clamp(Math.exp(-r * 3) * n * 0.35));
    c = mix3(c, hexc("#ffe9c4"), clamp(core));
    const s = st(x, y) * 255 * (1 - clamp(core));
    return [c[0] + s, c[1] + s, c[2] + s * 1.05];
  });
}

// 2. Nebula
function nebula() {
  seed = 23;
  const st = stars(W, H, 1800);
  return render(W, H, (x, y) => {
    const u = x / W, v = y / H;
    const n1 = fbm(u * 3.2, v * 3.2 + 4, 6);
    const n2 = fbm(u * 5 + 9, v * 5, 5);
    const warp = fbm(u * 2 + n1 * 1.5, v * 2 + n2 * 1.5, 5);
    let c = mix3(hexc("#06070f"), hexc("#0d0b1d"), v);
    c = mix3(c, hexc("#3a1f6e"), clamp(Math.pow(warp, 2.2) * 1.6));
    c = mix3(c, hexc("#c0407a"), clamp(Math.pow(warp, 4) * 2.2 * (1 - u)));
    c = mix3(c, hexc("#1fb5b0"), clamp(Math.pow(n2, 3.2) * 1.8 * u));
    const s = st(x, y) * 230;
    return [c[0] + s, c[1] + s, c[2] + s];
  });
}

// 3. Aurora over mountains
function aurora() {
  seed = 37;
  const st = stars(W, H, 1400);
  return render(W, H, (x, y) => {
    const u = x / W, v = y / H;
    let c = mix3(hexc("#02060b"), hexc("#0a1a24"), v);
    const s = st(x, y) * 200 * (1 - v);
    const band = (off, col, amp) => {
      const center = 0.32 + off + Math.sin(u * 5 + off * 10) * 0.06 + (fbm(u * 3, off * 10, 3) - 0.5) * 0.12;
      const d = v - center;
      const curtain = Math.pow(fbm(u * 40, v * 3 + off, 3), 2) * 1.8;
      const k = clamp(Math.exp(-d * d * 260) * (d < 0 ? 1 : Math.exp(-d * 30)) * curtain * amp);
      c = mix3(c, col, k);
    };
    band(0.0, hexc("#18e0a0"), 1.2);
    band(0.08, hexc("#4fb8ff"), 0.7);
    band(-0.06, hexc("#9b5cff"), 0.45);
    // mountains
    const m1 = 0.72 + (fbm(u * 4, 3, 5) - 0.5) * 0.22;
    const m2 = 0.82 + (fbm(u * 6, 8, 5) - 0.5) * 0.14;
    if (v > m1) c = mix3(c, hexc("#06111a"), 0.92);
    if (v > m2) c = hexc("#03080c");
    return [c[0] + (v < m1 ? s : 0), c[1] + (v < m1 ? s : 0), c[2] + (v < m1 ? s : 0)];
  });
}

// 4. Cozy library: warm bokeh, shelves silhouettes
function library() {
  seed = 41;
  const bokeh = [];
  for (let i = 0; i < 70; i++) bokeh.push({ x: rand() * W, y: rand() * H * 0.9, r: 20 + rand() * 90, a: 0.08 + rand() * 0.22, warm: rand() });
  return render(W, H, (x, y) => {
    const u = x / W, v = y / H;
    let c = mix3(hexc("#140c07"), hexc("#070504"), v);
    // window glow
    const g = Math.exp(-((u - 0.3) ** 2 * 6 + (v - 0.35) ** 2 * 5));
    c = mix3(c, hexc("#5a3415"), clamp(g * 0.9));
    // shelves: vertical book spines in two bands
    for (const [top, bottom] of [[0.16, 0.42], [0.5, 0.78]]) {
      if (v > top && v < bottom) {
        const col = Math.floor(x / 26);
        const hgt = top + (bottom - top) * (0.15 + hash(col, 3) * 0.25);
        if (v > hgt) {
          const tone = hash(col, 7);
          const spine = mix3(hexc("#1b100a"), hexc("#3b1f12"), tone);
          c = mix3(c, spine, 0.8 * (1 - g * 0.4));
        }
      }
      if (Math.abs(v - bottom) < 0.008) c = hexc("#0d0805");
    }
    for (const b of bokeh) {
      const d = Math.hypot(x - b.x, y - b.y);
      if (d < b.r) {
        const edge = clamp((b.r - d) / 3);
        const col = b.warm > 0.3 ? hexc("#ffb35c") : hexc("#ffdca8");
        c = mix3(c, col, b.a * edge * (0.7 + 0.3 * (d / b.r)));
      }
    }
    const vig = clamp(1 - ((u - 0.5) ** 2 + (v - 0.5) ** 2) * 1.4);
    return [c[0] * vig, c[1] * vig, c[2] * vig];
  });
}

// 5. Dusk dunes with a large moon
function dusk() {
  seed = 53;
  const st = stars(W, H, 900);
  return render(W, H, (x, y) => {
    const u = x / W, v = y / H;
    let c = mix3(hexc("#0b0f24"), hexc("#d0675a"), Math.pow(v, 2.2));
    c = mix3(c, hexc("#f2a65a"), clamp(Math.exp(-((v - 0.66) ** 2) * 60) * 0.6));
    const md = Math.hypot(x - W * 0.7, y - H * 0.34);
    c = mix3(c, hexc("#f6e7cf"), clamp((120 - md) / 2));
    c = mix3(c, hexc("#f6e7cf"), clamp(Math.exp(-md / 160) * 0.25));
    const s = st(x, y) * 200 * clamp(1 - v * 1.8);
    c = [c[0] + s, c[1] + s, c[2] + s];
    const layers = [
      [0.68, "#3a1d3a", 3, 0.05],
      [0.76, "#24142a", 4, 0.06],
      [0.86, "#120a18", 2.4, 0.07],
    ];
    for (const [base, col, f, amp] of layers) {
      const hgt = base + Math.sin(u * f * 3.1 + base * 20) * amp + (fbm(u * 5, base * 9, 3) - 0.5) * 0.04;
      if (v > hgt) c = mix3(hexc(col), c, clamp((hgt + 0.01 - v) * 100 + 0.0));
    }
    return c;
  });
}

// ---------------------------------------------------------------- app icon
function icon() {
  const S = 1024;
  return render(S, S, (x, y) => {
    const u = x / S - 0.5, v = y / S - 0.5;
    // rounded square mask (squircle-ish)
    const R = 0.42, rad = 0.1;
    const qx = Math.abs(u) - (R - rad), qy = Math.abs(v) - (R - rad);
    const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
    const alpha = clamp(0.5 - dist * S) * 255;
    if (alpha <= 0) return [0, 0, 0, 0];
    let c = mix3(hexc("#0f1a24"), hexc("#06090d"), clamp(v + 0.5));
    // galaxy glow
    const r = Math.hypot(u, v * 1.0);
    c = mix3(c, hexc("#0e5c55"), clamp(Math.exp(-r * 6) * 0.9));
    // orbit ring (tilted ellipse)
    const ang = -0.45;
    const ex = u * Math.cos(ang) - v * Math.sin(ang);
    const ey = (u * Math.sin(ang) + v * Math.cos(ang)) * 2.6;
    const ring = Math.abs(Math.hypot(ex, ey) - 0.3);
    c = mix3(c, hexc("#10d9a8"), clamp(1 - ring * 70) * (ey > 0 || Math.hypot(u, v) > 0.17 ? 1 : 0.0));
    c = mix3(c, hexc("#10d9a8"), clamp(Math.exp(-ring * 40) * 0.35));
    // open book: two pages as a "V" of curves
    const bx = u, by = v + 0.02;
    const pageH = 0.16, pageW = 0.15;
    const inBook = Math.abs(bx) < pageW && by > -pageH + Math.abs(bx) * 0.35 && by < pageH * 0.75 + Math.abs(bx) * 0.35;
    if (inBook) {
      const shade = 0.88 - Math.abs(bx) * 0.9;
      c = mix3(hexc("#e9fff8"), hexc("#9cf2dc"), 1 - shade);
      if (Math.abs(bx) < 0.006) c = hexc("#0b7d68");
      // text lines
      const line = (by + 1) * 60 - Math.abs(bx) * 21;
      if (Math.abs(bx) > 0.03 && Math.abs(bx) < pageW - 0.025 && line % 2 < 0.45 && by < pageH * 0.6 && by > -pageH + 0.06) {
        c = mix3(c, hexc("#0b7d68"), 0.35);
      }
    }
    // planet dot on the orbit
    const pd = Math.hypot(u - 0.255, v + 0.17);
    c = mix3(c, hexc("#ffffff"), clamp((0.035 - pd) * S / 3));
    c = mix3(c, hexc("#10d9a8"), clamp(Math.exp(-pd * 30) * 0.4));
    return [...c, alpha];
  });
}

const which = process.argv[2];
if (!which || which === "icon") {
  const buf = icon();
  mkdirSync(join(root, "src-tauri/icons"), { recursive: true });
  writeFileSync(join(root, "src-tauri/icons/app-icon.png"), encodePNG(1024, 1024, buf));
  console.log("icon written");
}
if (!which || which === "backdrops") {
  saveWebp("galaxy", W, H, galaxy());
  saveWebp("nebula", W, H, nebula());
  saveWebp("aurora", W, H, aurora());
  saveWebp("library", W, H, library());
  saveWebp("dusk", W, H, dusk());
}
