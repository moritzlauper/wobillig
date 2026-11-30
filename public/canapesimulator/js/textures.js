// Prozedurale Texturen: alles wird zur Laufzeit in Canvas gemalt, keine Bilddateien.
import * as THREE from 'three';

export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Rauschen ----------
const PERM = new Uint8Array(512);
{
  const r = makeRng(1337);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}
const hash = (x, y) => PERM[(x & 255) + PERM[y & 255]] / 255;

export function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
export function fbm(x, y, oct = 4) {
  let s = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += amp * vnoise(x * f + i * 17.3, y * f - i * 9.1); n += amp; amp *= 0.5; f *= 2.02; }
  return s / n;
}
// kachelbares Rauschen (Periode p in Zellen)
function vnoiseP(x, y, p) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const m = (v) => ((v % p) + p) % p;
  const a = hash(m(ix), m(iy)), b = hash(m(ix + 1), m(iy)), c = hash(m(ix), m(iy + 1)), d = hash(m(ix + 1), m(iy + 1));
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbmP(x, y, p, oct = 4) {
  let s = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += amp * vnoiseP(x * f, y * f, p * f); n += amp; amp *= 0.5; f *= 2; }
  return s / n;
}
// Zellrauschen: Abstand zum naechsten Punkt und dessen Zufallswert
export function worley(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let d = 9, id = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const cx = ix + dx, cy = iy + dy;
    const px = cx + hash(cx, cy), py = cy + hash(cy + 71, cx + 113);
    const dd = (px - x) * (px - x) + (py - y) * (py - y);
    if (dd < d) { d = dd; id = hash(cx + 31, cy + 7); }
  }
  WORLEY_ID = id;
  return Math.sqrt(d);
}
export let WORLEY_ID = 0;

// ---------- Helfer ----------
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

export function tex(c, { repeat = 0, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}

// Pixel fuer Pixel malen. fn(u, v, out) setzt out = [r,g,b,a,hoehe]
export function paint(w, h, fn, withBump = false) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data;
  let bc, bctx, bimg, bd;
  if (withBump) { bc = canvas(w, h); bctx = bc.getContext('2d'); bimg = bctx.createImageData(w, h); bd = bimg.data; }
  const out = [0, 0, 0, 255, 0.5];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[3] = 255; out[4] = 0.5;
      fn((x + 0.5) / w, (y + 0.5) / h, out);
      const i = (y * w + x) * 4;
      d[i] = out[0]; d[i + 1] = out[1]; d[i + 2] = out[2]; d[i + 3] = out[3];
      if (withBump) { const g = clamp(out[4]) * 255; bd[i] = bd[i + 1] = bd[i + 2] = g; bd[i + 3] = 255; }
    }
  }
  ctx.putImageData(img, 0, 0);
  if (withBump) { bctx.putImageData(bimg, 0, 0); return { color: c, bump: bc }; }
  return c;
}
const set = (out, c, a) => { out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; if (a !== undefined) out[3] = a; };

// ---------- Unterlage / Tisch ----------
export function marbleTexture() {
  return paint(1024, 1024, (u, v, o) => {
    const n = fbm(u * 3.2, v * 3.2, 5);
    const vein = Math.abs(Math.sin((u * 1.6 + v * 2.4 + n * 4.2) * Math.PI * 1.3));
    const line = Math.pow(1 - vein, 14);
    const halo = Math.pow(1 - vein, 3);
    const fn = fbm(u * 9 + 4, v * 9, 4);
    const fine = Math.pow(1 - Math.abs(Math.sin((u * 5 - v * 3 + fn * 3.4) * Math.PI)), 40);
    const cloud = fbm(u * 2.2, v * 2.2, 4);
    let c = mix([247, 245, 241], [232, 230, 226], cloud);
    c = mix(c, [214, 214, 214], halo * 0.25);
    c = mix(c, [150, 152, 158], clamp(line * 0.42 + fine * 0.22));
    set(o, c);
  });
}

export function woodTexture() {
  return paint(512, 512, (u, v, o) => {
    const n = fbmP(u * 4, v * 4, 4, 4);
    const g = Math.sin((v * 22 + n * 5) * Math.PI);
    const fine = fbmP(u * 64, v * 4, 64, 2);
    let c = mix([44, 28, 19], [70, 46, 31], 0.5 + 0.5 * g);
    c = mix(c, [34, 21, 14], fine * 0.5);
    set(o, c);
  });
}

// Hochauflösende Holzmaserung, kachelbar. Fasern laufen entlang u.
export function woodGrain(size, light, dark, ringCol, { rings = 7, seed = 0 } = {}) {
  return paint(size, size, (u, v, o) => {
    const uu = u + seed * 0.37;
    const warp = fbmP(uu * 2, v * 4, 2, 4) * 1.2 + fbmP(uu * 8, v * 16, 8, 3) * 0.12;
    const ring = (v * rings + warp) % 1;
    const late = smooth(0.62, 0.8, ring) * smooth(1.0, 0.86, ring);
    const fiber = fbmP(uu * 6, v * 180, 6, 3);
    const streak = Math.pow(Math.abs(Math.sin((v * 140 + warp * 30) * Math.PI)), 18);
    // feine Poren, entlang der Faser gestreckt und weich auslaufend
    const pore = smooth(0.72, 0.92, vnoiseP(uu * 40, v * 600, 40)) * (0.6 + 0.4 * fiber);
    let c = mix(light, dark, fbmP(uu * 1.5, v * 3, 2, 3) * 0.6 + fiber * 0.25);
    c = mix(c, ringCol, late * 0.55 + streak * 0.18);
    c = mix(c, ringCol, pore * 0.22);
    set(o, c);
    o[4] = 0.55 - late * 0.12 - pore * 0.06 + fiber * 0.1;
  }, true);
}

// Signierter Abstand zum Polygonrand (positiv = innen), Einheiten wie die Punkte
function polyDist(px, py, pts) {
  let d = Infinity, inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[j], [bx, by] = pts[i];
    const ex = bx - ax, ey = by - ay;
    const t = clamp(((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey));
    const qx = ax + ex * t - px, qy = ay + ey * t - py;
    d = Math.min(d, qx * qx + qy * qy);
    if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
  }
  return (inside ? 1 : -1) * Math.sqrt(d);
}

// Oberseite einer Unterlage. pts = Umriss in cm (Shape-Koordinaten), kind = Brotsorte
export function baseTopTexture(kind, pts) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const w = maxX - minX, d = maxY - minY;
  const size = 768;
  const W = size, H = Math.round(size * d / w);
  // Umriss vereinfachen fuer schnellere Abstandsberechnung
  const step = Math.max(1, Math.floor(pts.length / 40));
  const sp = pts.filter((_, i) => i % step === 0);
  const fns = {
    baguette(sx, sy, e, o) {
      // Krume: unregelmässige Poren in zwei Grössen, warm-cremig
      const warp = fbm(sx * 1.7, sy * 1.7, 3) * 1.6;
      const p1 = worley(sx * 4.2 + warp, sy * 4.2 - warp); const id = WORLEY_ID;
      const p2 = worley(sx * 9 + warp * 2, sy * 9);
      const big = smooth(0.42, 0.18, p1) * smooth(0.25, 0.75, id);
      const small = smooth(0.3, 0.12, p2) * 0.7;
      const hole = clamp(big + small);
      const n = fbm(sx * 5, sy * 5, 4);
      let c = mix([246, 232, 198], [232, 212, 168], n);
      c = mix(c, [200, 172, 126], hole * 0.75);
      c = mix(c, [255, 246, 222], smooth(0.18, 0.02, p1) * (1 - hole) * 0.0 + smooth(0.55, 0.45, p1) * 0.12);
      const crust = smooth(0.2, 0.02, e);
      c = mix(c, mix([214, 152, 78], [150, 88, 38], smooth(0.1, 0, e)), crust);
      set(o, c); o[4] = 0.75 - hole * 0.55 + n * 0.08 - crust * 0.1;
    },
    toast(sx, sy, e, o) {
      const p1 = worley(sx * 9, sy * 9);
      const hole = smooth(0.3, 0.1, p1);
      const n = fbm(sx * 2.5, sy * 2.5, 4);
      const toastAmt = clamp(n * 0.9 + smooth(1.2, 0, e) * 0.35 - 0.25);
      let c = mix([240, 222, 186], [206, 150, 88], toastAmt);
      c = mix(c, [168, 120, 70], hole * 0.6);
      const crust = smooth(0.26, 0.03, e);
      c = mix(c, [128, 72, 32], crust);
      set(o, c); o[4] = 0.7 - hole * 0.4 - crust * 0.2;
    },
    blini(sx, sy, e, o) {
      const n = fbm(sx * 3.2, sy * 3.2, 5);
      const spots = smooth(0.52, 0.66, n);
      const pore = smooth(0.13, 0.04, worley(sx * 8, sy * 8));
      let c = mix([236, 200, 132], [222, 172, 98], fbm(sx * 1.4, sy * 1.4, 2));
      c = mix(c, [160, 98, 44], spots * 0.85);
      c = mix(c, [130, 84, 40], pore * 0.6);
      c = mix(c, [238, 210, 150], smooth(0.35, 0.0, e) * 0.8);
      set(o, c); o[4] = 0.6 - pore * 0.4 + spots * 0.1;
    },
    cracker(sx, sy, e, o) {
      const n = fbm(sx * 4, sy * 4, 4);
      const blis = smooth(0.58, 0.72, fbm(sx * 2.6 + 3, sy * 2.6, 4));
      let c = mix([228, 180, 100], [212, 158, 80], n);
      c = mix(c, [244, 206, 136], blis * 0.7);
      // Stupflöcher im Raster
      const gx = (sx / 0.95) - Math.round(sx / 0.95), gy = (sy / 0.95) - Math.round(sy / 0.95);
      const hd = Math.sqrt(gx * gx + gy * gy) * 0.95;
      const hole = smooth(0.11, 0.06, hd);
      c = mix(c, [150, 96, 40], hole * 0.9);
      const edge = smooth(0.35, 0.0, e);
      c = mix(c, [176, 112, 48], edge * 0.8);
      const salt = worley(sx * 14, sy * 14) < 0.07 && WORLEY_ID > 0.8;
      if (salt) c = mix(c, [252, 250, 244], 0.85);
      set(o, c); o[4] = 0.6 + blis * 0.25 - hole * 0.5 - edge * 0.1;
    },
    pumpernickel(sx, sy, e, o) {
      const g = worley(sx * 5.5, sy * 7); const id = WORLEY_ID;
      const grain = smooth(0.38, 0.18, g);
      const n = fbm(sx * 6, sy * 6, 3);
      let c = mix([62, 40, 25], [48, 30, 18], n);
      c = mix(c, id > 0.5 ? [96, 64, 40] : [34, 20, 12], grain * 0.8);
      c = mix(c, [40, 25, 15], smooth(0.12, 0, e));
      set(o, c); o[4] = 0.5 + grain * (id > 0.5 ? 0.35 : -0.25) + n * 0.1;
    },
    canapebrot(sx, sy, e, o) {
      const p1 = worley(sx * 11, sy * 11), p2 = worley(sx * 4 + 3, sy * 4);
      const hole = smooth(0.3, 0.1, p1) * 0.8 + smooth(0.18, 0.05, p2) * 0.6;
      const n = fbm(sx * 4, sy * 4, 4);
      let c = mix([248, 240, 222], [236, 224, 198], n);
      c = mix(c, [214, 198, 166], clamp(hole) * 0.7);
      c = mix(c, [232, 218, 188], smooth(0.12, 0, e) * 0.6);
      set(o, c); o[4] = 0.7 - hole * 0.45 + n * 0.08;
    },
    gurke(sx, sy, e, o, rr) {
      cucumberPixel(rr.r, rr.a, o);
    },
  };
  const fn = fns[kind];
  const cxm = (minX + maxX) / 2, cym = (minY + maxY) / 2, rad = Math.max(w, d) / 2;
  return paint(W, H, (u, v, o) => {
    const sx = minX + u * w, sy = maxY - v * d;
    const e = polyDist(sx, sy, sp);
    const rr = { r: Math.hypot(sx - cxm, sy - cym) / rad, a: Math.atan2(sy - cym, sx - cxm) };
    fn(sx, sy, e, o, rr);
  }, true);
}

export function crustTexture(kind) {
  const pal = {
    baguette: [[190, 120, 52], [150, 86, 36]], toast: [[150, 92, 42], [118, 66, 28]],
    blini: [[226, 186, 118], [206, 160, 92]], cracker: [[204, 146, 70], [182, 122, 54]], canapebrot: [[244, 234, 212], [226, 212, 182]],
    pumpernickel: [[54, 34, 21], [40, 24, 14]], gurke: [[46, 82, 34], [30, 60, 24]],
  }[kind];
  if (kind === 'canapebrot') return paint(256, 256, (u, v, o) => {
    const p = worley(u * 26, v * 26), n = fbmP(u * 8, v * 8, 8, 3);
    set(o, mix(mix(pal[0], pal[1], n), [206, 190, 158], smooth(0.3, 0.1, p) * 0.7)); o[4] = 0.6 - smooth(0.3, 0.1, p) * 0.4;
  }, true);
  return paint(256, 256, (u, v, o) => {
    const n = fbmP(u * 8, v * 8, 8, 4);
    const s = kind === 'gurke' ? 0.5 + 0.5 * Math.sin(u * Math.PI * 24 + n * 4) : n;
    set(o, mix(pal[0], pal[1], s));
    o[4] = n;
  }, true);
}

// ---------- runde Scheiben (Texturkoordinaten wie CylinderGeometry-Deckel) ----------
function circular(size, fn, withBump = false) {
  return paint(size, size, (u, v, o) => {
    const x = (u - 0.5) * 2, y = (0.5 - v) * 2;
    const r = Math.min(1, Math.hypot(x, y)); const a = Math.atan2(y, x);
    fn(r, a, x, y, o);
  }, withBump);
}

function cucumberPixel(r, a, o) {
  const n = fbm(Math.cos(a) * r * 6 + 10, Math.sin(a) * r * 6, 3);
  if (r > 0.94) { set(o, mix([38, 72, 30], [24, 52, 20], 0.5 + 0.5 * Math.sin(a * 40 + n * 6))); o[4] = 0.6; return; }
  if (r > 0.89) { set(o, mix([150, 186, 92], [118, 160, 70], n)); o[4] = 0.55; return; }
  const lobe = 0.44 + 0.07 * Math.cos(3 * (a - 0.4));
  let c = mix([222, 236, 182], [204, 224, 160], n);
  c = mix(c, [236, 242, 206], smooth(0.2, 0.85, r) * 0.25);
  if (r < lobe) {
    c = mix(c, [190, 212, 146], 0.55);
    // Kerne entlang der drei Lappen
    const k = Math.round((a - 0.4) / (Math.PI * 2 / 3));
    const la = 0.4 + k * (Math.PI * 2 / 3);
    const da = Math.atan2(Math.sin(a - la), Math.cos(a - la));
    const seedLine = Math.abs(da) * r;
    const along = (r * 9) % 1;
    const sd = Math.hypot(seedLine * 7, (along - 0.5) * 0.9);
    if (r > 0.12 && r < lobe - 0.05 && seedLine < 0.1) c = mix(c, [240, 240, 214], smooth(0.5, 0.25, sd));
  }
  // radiale Fasern
  c = mix(c, [196, 214, 150], (0.5 + 0.5 * Math.sin(a * 60 + n * 3)) * 0.08);
  set(o, c); o[4] = 0.5;
}
export const cucumberTexture = () => circular(512, (r, a, x, y, o) => cucumberPixel(r, a, o), true);

export const pickleTexture = () => circular(512, (r, a, x, y, o) => {
  const n = fbm(x * 5 + 7, y * 5, 3);
  if (r > 0.93) { set(o, mix([92, 100, 34], [70, 78, 24], 0.5 + 0.5 * Math.sin(a * 30 + n * 5))); o[4] = 0.6; return; }
  let c = mix([196, 186, 76], [176, 168, 58], n);
  c = mix(c, [214, 206, 110], smooth(0.2, 0.85, r) * 0.25);
  const lobe = 0.42 + 0.06 * Math.cos(3 * a);
  let h = 0.5;
  if (r < lobe) {
    c = mix(c, [168, 160, 64], 0.4);
    const s = worley(x * 9 + 2, y * 9);
    if (WORLEY_ID > 0.5 && r > 0.1) { const k = smooth(0.2, 0.1, s); c = mix(c, [226, 220, 160], k); h += k * 0.2; }
  }
  set(o, c); o[4] = h;
}, true);
export const onionTexture = () => circular(512, (r, a, x, y, o) => {
  const n = fbm(x * 6, y * 6, 3);
  const ring = (r * 7 + n * 0.25) % 1;
  const edge = smooth(0.12, 0.0, Math.min(ring, 1 - ring));
  if (r < 0.12) { set(o, [244, 232, 240]); return; }
  let c = mix([250, 238, 244], [236, 214, 228], n);
  c = mix(c, [150, 46, 112], edge * 0.85);
  set(o, c, r > 0.97 ? 0 : 255); o[4] = 0.5 + edge * 0.2;
}, true);
export const eggTexture = () => circular(512, (r, a, x, y, o) => {
  const n = fbm(x * 5 + 3, y * 5, 4);
  const yolkR = 0.5 + (fbm(Math.cos(a) * 1.5, Math.sin(a) * 1.5, 2) - 0.5) * 0.12;
  if (r < yolkR) {
    let c = mix([246, 196, 70], [236, 172, 46], n);
    c = mix(c, [250, 214, 110], smooth(yolkR * 0.8, 0, r) * 0.4);
    c = mix(c, [206, 190, 120], smooth(yolkR - 0.07, yolkR, r) * 0.6);
    set(o, c); o[4] = 0.55 + n * 0.2;
  } else {
    let c = mix([250, 249, 244], [234, 234, 228], smooth(0.8, 1, r));
    c = mix(c, [240, 238, 232], n * 0.4);
    set(o, c); o[4] = 0.5;
  }
}, true);

export const radishTexture = () => circular(512, (r, a, x, y, o) => {
  const n = fbm(x * 4, y * 4, 3);
  const rim = 0.93 + (vnoise(a * 6 + 20, 1) - 0.5) * 0.03;
  if (r > rim) { set(o, mix([198, 26, 92], [160, 18, 70], n)); return; }
  let c = mix([252, 249, 249], [244, 238, 240], n);
  c = mix(c, [240, 150, 196], smooth(0.62, rim, r) * (0.55 + 0.4 * vnoise(a * 9, 3)));
  const fib = 0.5 + 0.5 * Math.sin(a * 90 + n * 4);
  c = mix(c, [236, 228, 232], fib * 0.18 * r);
  set(o, c); o[4] = 0.5 + fib * 0.12 * r;
}, true);

export const salamiTexture = () => circular(512, (r, a, x, y, o) => {
  if (r > 0.95) { set(o, mix([214, 204, 196], [170, 150, 140], fbm(a * 4, 2, 2))); return; }
  const n = fbm(x * 6, y * 6, 4);
  let c = mix([168, 42, 48], [118, 24, 32], n);
  const f = worley(x * 7 + 50, y * 7); const id = WORLEY_ID;
  const fat = id > 0.45 ? smooth(0.32, 0.2, f) : 0;
  c = mix(c, [244, 222, 214], fat);
  const p = worley(x * 13 + 9, y * 13);
  const pep = WORLEY_ID > 0.9 ? smooth(0.12, 0.05, p) : 0;
  c = mix(c, [30, 20, 18], pep);
  set(o, c); o[4] = 0.45 + fat * 0.2 + n * 0.15 - pep * 0.2;
}, true);

export const lemonTexture = () => circular(512, (r, a, x, y, o) => {
  if (r > 0.92) { set(o, mix([246, 204, 40], [226, 176, 20], fbm(a * 8, r * 4, 2))); return; }
  if (r > 0.86) { set(o, [250, 244, 214]); return; }
  if (r < 0.1) { set(o, [248, 240, 206]); return; }
  const seg = 10, sa = ((a / (Math.PI * 2)) * seg + seg) % 1;
  const wall = Math.min(sa, 1 - sa) * r * 6;
  const ves = worley(r * 18, sa * 4 + Math.floor((a / (Math.PI * 2)) * seg) * 7);
  let c = mix([250, 226, 96], [240, 206, 64], ves);
  const wl = smooth(0.12, 0.03, wall);
  c = mix(c, [252, 246, 214], wl);
  set(o, c); o[4] = 0.4 + wl * 0.35 + (1 - ves) * 0.15;
}, true);

export const tomatoTexture = () => circular(512, (r, a, x, y, o) => {
  const n = fbm(x * 4, y * 4, 3);
  if (r > 0.8) { set(o, mix([216, 44, 30], [190, 30, 20], n)); return; }
  const k = Math.round(a / (Math.PI * 2 / 3));
  const da = Math.abs(Math.atan2(Math.sin(a - k * Math.PI * 2 / 3), Math.cos(a - k * Math.PI * 2 / 3)));
  if (r < 0.2 || da * r < 0.07) { set(o, mix([222, 70, 50], [200, 50, 36], n)); return; }
  let c = mix([228, 120, 66], [210, 90, 50], n);
  const s = worley(x * 8 + 5, y * 8);
  if (WORLEY_ID > 0.35 && r > 0.3 && r < 0.72) c = mix(c, [240, 222, 150], smooth(0.22, 0.12, s));
  set(o, c);
});

export const figTexture = () => circular(512, (r, a, x, y, o) => {
  const n = fbm(x * 5, y * 5, 3);
  if (r > 0.93) { set(o, mix([96, 44, 78], [70, 30, 56], n)); return; }
  if (r > 0.78) { set(o, mix([232, 222, 186], [216, 200, 160], n)); return; }
  let c = mix([186, 52, 72], [150, 32, 56], 0.5 + 0.5 * Math.sin(a * 50 + n * 8));
  c = mix(c, [226, 160, 140], smooth(0.4, 0.78, r) * 0.5);
  const s = worley(x * 16, y * 16);
  if (WORLEY_ID > 0.5) c = mix(c, [236, 200, 120], smooth(0.18, 0.08, s));
  set(o, c);
});

// ---------- flache Lappen mit Alpha-Umriss ----------
// p = 2 ergibt eine Ellipse, grössere p eine Form mit geraden Seiten und runden Ecken
function blob(u, v, seed, sx = 0.47, sy = 0.44, wob = 0.25, p = 2) {
  const dx = Math.abs(u - 0.5) / sx, dy = Math.abs(v - 0.5) / sy;
  const r = p === 2 ? Math.hypot(dx, dy) : Math.pow(dx ** p + dy ** p, 1 / p);
  return r + (fbm(u * 3 + seed, v * 3, 3) - 0.5) * wob;
}
// Umriss eines Lappens in Texturkoordinaten (u nach rechts, v nach unten), passend zur Alpha-Kante
export function blobOutline(seed, sx = 0.47, sy = 0.44, wob = 0.25, n = 72, p = 2) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    let lo = 0, hi = 0.75;
    for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (blob(0.5 + ca * m, 0.5 + sa * m, seed, sx, sy, wob, p) > 1) hi = m; else lo = m; }
    out.push([0.5 + ca * lo, 0.5 + sa * lo]);
  }
  return out;
}
// Rauchlachs-Tranche: längliches Rechteck mit runden Ecken, kräftiges Orange, nur feine Fettlinien
export const SALMON_SHAPE = { sx: 0.485, sy: 0.46, wob: 0.1, p: 4 };
export const salmonTexture = (seed = 0) => paint(640, 360, (u, v, o) => {
  const b = blob(u, v, seed, SALMON_SHAPE.sx, SALMON_SHAPE.sy, SALMON_SHAPE.wob, SALMON_SHAPE.p);
  if (b > 1) { set(o, [230, 104, 60], 0); return; }
  const n = fbm(u * 3 + seed, v * 3, 4), fine = fbm(u * 40 + seed, v * 14, 2);
  const f = Math.abs(Math.sin((u * 7.5 + v * 2.6 + n * 1.1) * Math.PI));
  let c = mix([238, 112, 62], [226, 92, 50], n);
  c = mix(c, [246, 136, 84], fine * 0.35);
  c = mix(c, [250, 182, 146], smooth(0.955, 0.995, f) * 0.75);
  c = mix(c, [252, 168, 124], smooth(0.85, 0.99, b) * 0.35);
  c = mix(c, [150, 98, 92], smooth(0.86, 0.99, v) * smooth(0.75, 0.98, b) * 0.6);
  set(o, c, 255);
});
// Rohschinken: längliche, unregelmässige Tranche, tiefrot, feine Marmorierung, heller Fettrand an einer Längsseite
export const HAM_SHAPE = { sx: 0.485, sy: 0.455, wob: 0.2, p: 3 };
export const hamTexture = (seed = 0) => paint(640, 340, (u, v, o) => {
  const b = blob(u, v, seed, HAM_SHAPE.sx, HAM_SHAPE.sy, HAM_SHAPE.wob, HAM_SHAPE.p);
  if (b > 1) { set(o, [176, 52, 64], 0); return; }
  const n = fbm(u * 3 + seed, v * 3, 4), fine = fbm(u * 30 + seed, v * 9, 2);
  let c = mix([182, 54, 66], [140, 30, 46], n);
  c = mix(c, [204, 84, 92], fine * 0.3);
  const marb = Math.pow(1 - Math.abs(Math.sin((u * 5 + v * 1.5 + fbm(u * 6 + 2, v * 6, 3) * 2.2) * Math.PI)), 22);
  c = mix(c, [238, 206, 200], marb * 0.55);
  const edge = v + (fbm(u * 5 + seed, 7, 3) - 0.5) * 0.14;
  const fatBand = smooth(0.74, 0.84, edge);
  c = mix(c, [246, 234, 222], fatBand);
  c = mix(c, [214, 120, 128], smooth(0.85, 1, b) * (1 - fatBand) * 0.35);
  set(o, c, 255);
});

// Salami als dünne, biegsame Scheibe mit Pelle; ausserhalb des Kreises durchsichtig
export const salamiSheetTexture = () => paint(512, 512, (u, v, o) => {
  const x = (u - 0.5) * 2, y = (0.5 - v) * 2, rr = Math.hypot(x, y);
  if (rr > 1) { set(o, [200, 186, 176], 0); return; }
  if (rr > 0.955) { set(o, mix([222, 212, 202], [176, 156, 146], fbm(Math.atan2(y, x) * 4, 2, 2))); return; }
  const n = fbm(x * 6, y * 6, 4);
  let c = mix([172, 44, 50], [116, 22, 30], n);
  const f = worley(x * 7 + 50, y * 7); const id = WORLEY_ID;
  const fat = id > 0.45 ? smooth(0.32, 0.2, f) : 0;
  c = mix(c, [246, 226, 216], fat);
  const p = worley(x * 13 + 9, y * 13);
  c = mix(c, [30, 20, 18], WORLEY_ID > 0.9 ? smooth(0.12, 0.05, p) : 0);
  set(o, c, 255);
});

// ---------- kleine Flaechen ----------
export const emmentalerTexture = () => paint(256, 256, (u, v, o) => {
  const n = fbm(u * 6, v * 6, 3);
  let c = mix([246, 220, 128], [236, 204, 104], n);
  const h1 = Math.hypot(u - 0.32, v - 0.4), h2 = Math.hypot(u - 0.74, v - 0.72);
  const hole = Math.min(h1 / 0.16, h2 / 0.1);
  if (hole < 1) c = mix([214, 176, 76], [240, 212, 120], hole * hole);
  set(o, c);
});
export const rindTexture = () => paint(256, 256, (u, v, o) => {
  const n = fbm(u * 10, v * 10, 4);
  set(o, mix([248, 246, 238], [222, 216, 196], smooth(0.45, 0.75, n)));
});
export const goldTexture = () => paint(128, 128, (u, v, o) => {
  const n = fbm(u * 8, v * 8, 4);
  set(o, mix([255, 226, 140], [210, 160, 60], n));
});
export const nutTexture = () => paint(256, 256, (u, v, o) => {
  const n = fbm(u * 7, v * 7, 4);
  const vein = Math.pow(1 - Math.abs(Math.sin((u * 6 + n * 4) * Math.PI)), 6);
  set(o, mix(mix([150, 98, 52], [118, 72, 36], n), [86, 52, 26], vein * 0.6));
});
export const asparagusTexture = () => paint(128, 64, (u, v, o) => {
  const n = fbm(u * 8, v * 4, 3);
  let c = mix([132, 160, 70], [104, 136, 52], n);
  const scale = worley(u * 10, v * 5);
  c = mix(c, [120, 120, 64], smooth(0.2, 0.05, scale) * 0.5 * u);
  set(o, c);
});
export const noiseColorTexture = (c1, c2, f = 6) => paint(128, 128, (u, v, o) => {
  set(o, mix(c1, c2, fbmP(u * f, v * f, f, 3)));
});

// ---------- Aufstriche ----------
export const SPREADS = [
  { id: 'butter', name: 'Butter', c: [248, 228, 150], c2: [236, 210, 120], light: [255, 242, 196] },
  { id: 'frischkaese', name: 'Frischkäse', c: [250, 248, 240], c2: [232, 228, 216], light: [255, 255, 252] },
  { id: 'kraeuter', name: 'Kräuterfrischkäse', c: [246, 246, 236], c2: [226, 228, 210], light: [255, 255, 250], flecks: [[66, 118, 44], [36, 84, 28]], fd: 0.9 },
  { id: 'lachsmousse', name: 'Lachsmousse', c: [246, 172, 140], c2: [232, 148, 118], light: [252, 204, 180], flecks: [[60, 110, 50]], fd: 0.3 },
  { id: 'avocado', name: 'Avocado', c: [170, 196, 84], c2: [132, 168, 60], light: [204, 220, 120], flecks: [[90, 120, 40]], fd: 0.3 },
  { id: 'thon', name: 'Thonmousse', c: [226, 210, 176], c2: [202, 184, 146], light: [240, 230, 204], flecks: [[150, 128, 96]], fd: 0.7 },
  { id: 'tapenade', name: 'Tapenade', c: [58, 48, 38], c2: [40, 34, 28], light: [96, 84, 60], flecks: [[110, 106, 52], [20, 16, 14]], fd: 1.2 },
  { id: 'pastete', name: 'Leberpastete', c: [158, 108, 86], c2: [136, 90, 70], light: [184, 136, 112] },
  { id: 'randen', name: 'Randenhummus', c: [178, 42, 96], c2: [148, 30, 78], light: [210, 90, 140], flecks: [[220, 140, 170]], fd: 0.4 },
  { id: 'senf', name: 'Senf', c: [226, 172, 40], c2: [204, 148, 26], light: [242, 204, 90], flecks: [[164, 112, 30], [246, 220, 140]], fd: 1.4 },
  { id: 'meerrettich', name: 'Meerrettichcreme', c: [246, 242, 228], c2: [230, 224, 204], light: [254, 252, 244], flecks: [[216, 206, 174], [238, 232, 210]], fd: 1.6 },
];

export function spreadPattern(sp) {
  const size = 128;
  const c = paint(size, size, (u, v, o) => {
    const n = fbmP(u * 4, v * 4, 4, 4);
    set(o, mix(sp.c, sp.c2, n));
  });
  if (sp.flecks) {
    const ctx = c.getContext('2d');
    const r = makeRng(sp.id.length * 97);
    const count = Math.round(140 * sp.fd);
    for (let i = 0; i < count; i++) {
      const col = sp.flecks[Math.floor(r() * sp.flecks.length)];
      ctx.fillStyle = `rgb(${col.join(',')})`;
      const x = r() * size, y = r() * size, s = 0.6 + r() * 1.6;
      for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
        ctx.beginPath(); ctx.ellipse(x + ox, y + oy, s, s * (0.5 + r() * 0.6), r() * 3, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  return c;
}

// Vorschaubild eines Aufstrichs: ein Klecks mit Messerspur
export function spreadSwatch(sp, size = 160) {
  const c = canvas(size, size), ctx = c.getContext('2d');
  const pat = ctx.createPattern(spreadPattern(sp), 'repeat');
  const r = makeRng(sp.id.length * 13 + 5);
  ctx.translate(size / 2, size / 2);
  ctx.beginPath();
  const N = 28;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const rad = size * (0.36 + (fbm(Math.cos(a) * 1.2 + sp.id.length, Math.sin(a) * 1.2, 2) - 0.5) * 0.16);
    const x = Math.cos(a) * rad, y = Math.sin(a) * rad * 0.82;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
  ctx.fillStyle = pat; ctx.fill(); ctx.restore();
  ctx.save(); ctx.clip();
  for (let k = 0; k < 14; k++) {
    const y = -size * 0.4 + k * size * 0.06 + r() * 4;
    ctx.strokeStyle = `rgba(${(k % 2 ? sp.light : sp.c2).join(',')},${0.25 + r() * 0.3})`;
    ctx.lineWidth = 1 + r() * 2.5;
    ctx.beginPath(); ctx.moveTo(-size / 2, y); ctx.bezierCurveTo(-size * 0.1, y - 10 + r() * 20, size * 0.1, y - 10 + r() * 20, size / 2, y + r() * 8); ctx.stroke();
  }
  const g = ctx.createRadialGradient(-size * 0.1, -size * 0.12, 2, 0, 0, size * 0.4);
  g.addColorStop(0, 'rgba(255,255,255,0.28)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(-size / 2, -size / 2, size, size);
  ctx.restore();
  return c;
}
