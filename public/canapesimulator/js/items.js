// Unterlagen, Beläge, Spiessli und Messer: Geometrie + Physikformen. Masse in Zentimetern.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as T from './textures.js';

const cache = new Map();
const once = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };
const M = (o) => new THREE.MeshStandardMaterial(o);
const rgb = (c) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
function mesh(geo, mat) { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; return m; }
const V = (x, y, z) => new CANNON.Vec3(x, y, z);

// ---------- Umrisse ----------
function ellipsePts(rx, ry, n = 72) {
  return Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.cos(a) * rx, Math.sin(a) * ry]; });
}
// konvexes Polygon (CCW) mit gerundeten Ecken
function roundPoly(verts, r, seg = 8) {
  const out = [], n = verts.length;
  for (let i = 0; i < n; i++) {
    const p = verts[(i + n - 1) % n], c = verts[i], q = verts[(i + 1) % n];
    const e1 = [c[0] - p[0], c[1] - p[1]], e2 = [q[0] - c[0], q[1] - c[1]];
    const l1 = Math.hypot(...e1), l2 = Math.hypot(...e2);
    const n1 = [-e1[1] / l1, e1[0] / l1], n2 = [-e2[1] / l2, e2[0] / l2];
    let b = [n1[0] + n2[0], n1[1] + n2[1]]; const bl = Math.hypot(...b); b = [b[0] / bl, b[1] / bl];
    const dist = r / (b[0] * n1[0] + b[1] * n1[1]);
    const ins = [c[0] + b[0] * dist, c[1] + b[1] * dist];
    let a1 = Math.atan2(-n1[1], -n1[0]), a2 = Math.atan2(-n2[1], -n2[0]);
    if (a2 < a1) a2 += Math.PI * 2;
    for (let k = 0; k <= seg; k++) { const a = a1 + (a2 - a1) * (k / seg); out.push([ins[0] + Math.cos(a) * r, ins[1] + Math.sin(a) * r]); }
  }
  return out;
}
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
function wavy(pts, amp, waves) {
  // Umriss gleichmässig abtasten und wellig versetzen
  const out = []; let per = 0; const L = [];
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); L.push(l); per += l; }
  const N = 220, step = per / N; let seg = 0, acc = 0;
  for (let k = 0; k < N; k++) {
    const s = k * step;
    while (acc + L[seg] < s) { acc += L[seg]; seg++; }
    const a = pts[seg], b = pts[(seg + 1) % pts.length], t = (s - acc) / L[seg];
    const dx = (b[0] - a[0]) / L[seg], dy = (b[1] - a[1]) / L[seg];
    const off = amp * (0.5 + 0.5 * Math.cos((s / per) * Math.PI * 2 * waves));
    out.push([a[0] + (b[0] - a[0]) * t + dy * off, a[1] + (b[1] - a[1]) * t - dx * off]);
  }
  return out;
}

// Konvexes Prisma (Punkte in x/z), Mittelpunkt im Ursprung
export function prismShape(ptsXZ, h, maxPts = 22) {
  let pts = ptsXZ;
  if (pts.length > maxPts) { const st = pts.length / maxPts; pts = Array.from({ length: maxPts }, (_, i) => ptsXZ[Math.floor(i * st)]); }
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  if (area < 0) pts = pts.slice().reverse();
  const n = pts.length, vertices = [], faces = [];
  for (const p of pts) vertices.push(V(p[0], -h / 2, p[1]));
  for (const p of pts) vertices.push(V(p[0], h / 2, p[1]));
  faces.push(pts.map((_, i) => i));
  faces.push(pts.map((_, i) => n + (n - 1 - i)));
  for (let i = 0; i < n; i++) faces.push([i, n + i, n + ((i + 1) % n), (i + 1) % n]);
  return new CANNON.ConvexPolyhedron({ vertices, faces });
}

// ---------- Unterlagen ----------
export const BASES = [
  { id: 'baguette', name: 'Baguette', pts: () => ellipsePts(3.05, 2.1), h: 1.2, b: 0.2 },
  { id: 'toast', name: 'Toast-Dreieck', pts: () => roundPoly([[-2.6, -2.6], [3.9, -2.6], [-2.6, 3.9]].map(([x, y]) => [x - 0.43, y - 0.43]), 0.32), h: 1.0, b: 0.12 },
  { id: 'blini', name: 'Blini', pts: () => ellipsePts(2.65, 2.65), h: 0.66, b: 0.22 },
  { id: 'cracker', name: 'Cracker', pts: () => wavy(roundPoly(rect(5.7, 4.55), 0.4), 0.1, 30), phys: () => roundPoly(rect(5.9, 4.75), 0.45), h: 0.45, b: 0.07 },
  { id: 'canapebrot', name: 'Canapébrot', pts: () => roundPoly(rect(5.7, 5.7), 0.26), h: 1.9, b: 0.16 },
  { id: 'pumpernickel', name: 'Pumpernickel', pts: () => roundPoly(rect(5.45, 5.45), 0.14), h: 0.95, b: 0.05 },
  { id: 'gurke', name: 'Gurkenscheibe', pts: () => ellipsePts(2.6, 2.6), h: 0.9, b: 0.08 },
];

// Leinwand für den Aufstrich: liegt knapp über der Oberseite der Unterlage
export class SpreadLayer {
  constructor(pts, top) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    this.w = maxX - minX; this.d = maxY - minY;
    this.W = 512; this.H = Math.round(512 * this.d / this.w);
    this.pxPerCm = this.W / this.w;
    const mk = () => { const c = T.canvas(this.W, this.H); return [c, c.getContext('2d')]; };
    [this.cv, this.ctx] = mk(); [this.hcv, this.hctx] = mk();
    [this.ccv, this.cctx] = mk(); [this.chcv, this.chctx] = mk();
    // Dicke des Aufstrichs: wird als Verschiebung auf das Netz gelegt, damit man aufhäufen kann
    [this.tcv, this.tctx] = mk(); [this.ctcv, this.ctctx] = mk();
    // Umriss leicht nach innen versetzt als Clip
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, k = 1.0;
    this.clip = new Path2D();
    pts.forEach(([x, y], i) => {
      const px = ((cx + (x - cx) * k) - minX) / this.w * this.W, py = (maxY - (cy + (y - cy) * k)) / this.d * this.H;
      i ? this.clip.lineTo(px, py) : this.clip.moveTo(px, py);
    });
    this.clip.closePath();
    this.poly = pts.map(([x, y]) => [(x - minX) / this.w * this.W, (maxY - y) / this.d * this.H]);
    // Randmaske: die Dicke läuft zum Brotrand hin auf null aus, damit man nirgends unter den Aufstrich sieht
    this.edge = T.canvas(this.W, this.H);
    // breiter Übergang: zum Rand hin wird es flach, in der Mitte bleibt die volle Höhe, so entsteht eine Kuppel
    { const e = this.edge.getContext('2d'), fade = this.pxPerCm * 1.2;
      e.fillStyle = '#000'; e.fillRect(0, 0, this.W, this.H); e.fillStyle = '#fff'; e.fill(this.clip);
      e.lineJoin = 'round'; e.strokeStyle = 'rgba(0,0,0,0.12)';
      for (let i = 0; i < 16; i++) { e.lineWidth = fade * 2 * (1 - i / 16); e.stroke(this.clip); }
      // Ringe weichzeichnen, sonst sieht man an der Flanke Treppenstufen; danach wieder auf die Brotform beschneiden
      const sm = T.canvas(Math.ceil(this.W / 10), Math.ceil(this.H / 10)), sc = sm.getContext('2d');
      sc.imageSmoothingQuality = 'high'; sc.drawImage(this.edge, 0, 0, sm.width, sm.height);
      e.imageSmoothingQuality = 'high'; e.drawImage(sm, 0, 0, this.W, this.H);
      e.globalCompositeOperation = 'destination-in'; e.fill(this.clip); e.globalCompositeOperation = 'destination-over'; e.fillStyle = '#000'; e.fillRect(0, 0, this.W, this.H); e.globalCompositeOperation = 'source-over'; }
    this.map = T.tex(this.cv); this.bump = T.tex(this.hcv, { srgb: false }); this.thick = T.tex(this.tcv, { srgb: false });
    this.maxThick = 2.4;
    const mat = new THREE.MeshPhysicalMaterial({ map: this.map, bumpMap: this.bump, bumpScale: 5, displacementMap: this.thick, displacementScale: this.maxThick, transparent: false, alphaTest: 0.35, roughness: 0.3, clearcoat: 0, clearcoatRoughness: 0.08, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(this.w, this.d, 160, Math.max(8, Math.round(160 * this.d / this.w))), mat);
    this.mesh.castShadow = true;
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.set(cx, top + 0.012, -cy);
    this.mesh.receiveShadow = true;
    this.strokes = []; this.cur = null; this.patterns = new Map();
    this.used = new Set();
  }
  inside(px, py) {
    let inside = false; const p = this.poly;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      if ((p[i][1] > py) !== (p[j][1] > py) && px < ((p[j][0] - p[i][0]) * (py - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
    }
    return inside;
  }
  pattern(idx) {
    if (!this.patterns.has(idx)) this.patterns.set(idx, this.ctx.createPattern(T.spreadPattern(T.SPREADS[idx]), 'repeat'));
    return this.patterns.get(idx);
  }
  begin(spread, px, py) { this.cur = { s: spread, p: [px, py], chunk: 0 }; this.render(); }
  add(px, py) {
    const c = this.cur; if (!c) return;
    const lx = c.p[c.p.length - 2], ly = c.p[c.p.length - 1];
    if (Math.hypot(px - lx, py - ly) < 2.5) return;
    c.p.push(px, py);
    if (this.chunkLen(c) > 170) this.commitChunk(c);
    this.render();
  }
  end() {
    const c = this.cur; if (!c) return null;
    this.commitChunk(c, true);
    this.cur = null;
    const rec = { s: c.s, p: c.p.slice() };
    this.strokes.push(rec); this.used.add(c.s);
    this.render();
    return rec;
  }
  chunkLen(c) { let l = 0; for (let i = c.chunk + 2; i < c.p.length; i += 2) l += Math.hypot(c.p[i] - c.p[i - 2], c.p[i + 1] - c.p[i - 1]); return l; }
  commitChunk(c, last = false) {
    const pts = c.p.slice(c.chunk);
    if (pts.length >= 2) this.drawChunk(this.cctx, this.chctx, c.s, pts, this.strokes.length * 31 + c.chunk, this.ctctx);
    c.chunk = Math.max(0, c.p.length - 2);
    if (last) c.chunk = c.p.length;
  }
  drawChunk(ctx, hctx, s, pts, seed, tctx) {
    const sp = T.SPREADS[s], r = T.makeRng(seed + 7), bw = this.pxPerCm * 1.45;
    const path = (off) => {
      ctx.beginPath(); hctx.beginPath();
      const n = pts.length / 2;
      for (let i = 0; i < n; i++) {
        const x = pts[i * 2], y = pts[i * 2 + 1];
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
        let dx = pts[b * 2] - pts[a * 2], dy = pts[b * 2 + 1] - pts[a * 2 + 1];
        const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
        const px = x - dy * off, py = y + dx * off;
        if (i === 0) { ctx.moveTo(px, py); hctx.moveTo(px, py); } else { ctx.lineTo(px, py); hctx.lineTo(px, py); }
      }
      if (n === 1) { ctx.lineTo(pts[0] + 0.1, pts[1]); hctx.lineTo(pts[0] + 0.1, pts[1]); }
    };
    for (const c of [ctx, hctx]) { c.save(); c.clip(this.clip); c.lineCap = 'round'; c.lineJoin = 'round'; }
    // Grundschicht
    path(0);
    ctx.globalAlpha = 0.78; ctx.strokeStyle = this.pattern(s); ctx.lineWidth = bw; ctx.stroke();
    hctx.globalAlpha = 0.45; hctx.strokeStyle = '#fff'; hctx.lineWidth = bw; hctx.stroke();
    // Wülste an den Kanten der Klinge
    for (const side of [-1, 1]) {
      path(side * bw * 0.46);
      ctx.globalAlpha = 0.35; ctx.strokeStyle = `rgb(${sp.c2.join(',')})`; ctx.lineWidth = bw * 0.12; ctx.stroke();
      hctx.globalAlpha = 0.5; hctx.strokeStyle = '#fff'; hctx.lineWidth = bw * 0.1; hctx.stroke();
    }
    // Messerspuren
    for (let k = 0; k < 9; k++) {
      const off = (k / 8 - 0.5) * bw * 0.8 + (r() - 0.5) * bw * 0.06;
      path(off);
      const light = k % 2 === 0;
      ctx.globalAlpha = 0.12 + r() * 0.22; ctx.strokeStyle = `rgb(${(light ? sp.light : sp.c2).join(',')})`;
      ctx.lineWidth = 0.8 + r() * 2.4; ctx.stroke();
      hctx.globalAlpha = 0.25 + r() * 0.2; hctx.strokeStyle = light ? '#fff' : '#000'; hctx.lineWidth = 1 + r() * 2; hctx.stroke();
    }
    for (const c of [ctx, hctx]) c.restore();
    // Dicke: viele feine Abstufungen ergeben ein rundes Profil, jeder Strich legt etwas drauf
    if (tctx) {
      tctx.save(); tctx.clip(this.clip); tctx.lineCap = 'round'; tctx.lineJoin = 'round'; tctx.strokeStyle = '#fff';
      tctx.beginPath(); tctx.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) tctx.lineTo(pts[i], pts[i + 1]);
      if (pts.length === 2) tctx.lineTo(pts[0] + 0.1, pts[1]);
      // schmaler als der sichtbare Strich, damit die Dicke vor dem Rand ausläuft (keine Wände, nichts zum Durchschauen)
      // additiv: jeder Strich legt gleich viel drauf, öfter streichen ergibt einen höheren Hügel
      tctx.globalCompositeOperation = 'lighter';
      tctx.globalAlpha = 0.011;
      for (let k = 0; k < 10; k++) { tctx.lineWidth = bw * (0.8 - k * 0.07); tctx.stroke(); }
      tctx.restore();
    }
  }
  // mittlere Dicke der bestrichenen Fläche in cm (für die Physik)
  thickness() {
    const c = T.canvas(48, 48), x = c.getContext('2d');
    x.drawImage(this.tcv, 0, 0, 48, 48);
    const d = x.getImageData(0, 0, 48, 48).data;
    const vals = [];
    for (let i = 0; i < d.length; i += 4) if (d[i] > 6) vals.push(d[i]);
    if (!vals.length) return { mean: 0, high: 0, max: 0, cover: 0 };
    vals.sort((a, b) => a - b);
    const k = (v) => (v / 255) * this.maxThick;
    return { mean: k(vals.reduce((a, b) => a + b, 0) / vals.length), high: k(vals[Math.floor(vals.length * 0.8)]), max: k(vals[vals.length - 1]), cover: vals.length / (48 * 48) };
  }
  render() {
    const { ctx, hctx } = this;
    ctx.clearRect(0, 0, this.W, this.H); ctx.drawImage(this.ccv, 0, 0);
    hctx.globalAlpha = 1; hctx.fillStyle = '#000'; hctx.fillRect(0, 0, this.W, this.H); hctx.drawImage(this.chcv, 0, 0);
    // Dicke erst in eine Zwischenfläche, dann weichzeichnen: so entsteht ein runder Hügel ohne Stufen
    if (!this.raw) { this.raw = T.canvas(this.W, this.H); this.rawctx = this.raw.getContext('2d'); this.small = T.canvas(Math.ceil(this.W / 7), Math.ceil(this.H / 7)); this.smallctx = this.small.getContext('2d'); }
    const raw = this.rawctx; raw.globalAlpha = 1; raw.globalCompositeOperation = 'source-over'; raw.fillStyle = '#000'; raw.fillRect(0, 0, this.W, this.H); raw.drawImage(this.ctcv, 0, 0);
    const c = this.cur;
    if (c) {
      const pts = c.p.slice(c.chunk);
      if (pts.length >= 2) this.drawChunk(ctx, hctx, c.s, pts, this.strokes.length * 31 + c.chunk, raw);
    }
    const sm = this.smallctx; sm.imageSmoothingEnabled = true; sm.imageSmoothingQuality = 'high';
    sm.drawImage(this.raw, 0, 0, this.small.width, this.small.height);
    const t = this.tctx; t.globalAlpha = 1; t.globalCompositeOperation = 'source-over'; t.imageSmoothingEnabled = true; t.imageSmoothingQuality = 'high';
    t.drawImage(this.small, 0, 0, this.W, this.H);
    t.globalAlpha = 1; t.globalCompositeOperation = 'multiply'; t.drawImage(this.edge, 0, 0); t.globalCompositeOperation = 'source-over';
    this.map.needsUpdate = true; this.bump.needsUpdate = true; this.thick.needsUpdate = true;
  }
  // hook(i) läuft vor Strich i und einmal am Schluss: dort malt main.js Spuren in der richtigen Reihenfolge
  replay(strokes, hook) {
    this.cctx.clearRect(0, 0, this.W, this.H); this.chctx.clearRect(0, 0, this.W, this.H); this.ctctx.clearRect(0, 0, this.W, this.H);
    this.strokes = []; this.used = new Set();
    for (const st of strokes) {
      hook?.(this.strokes.length);
      const c = { s: st.s, p: [], chunk: 0 };
      for (let i = 0; i < st.p.length; i += 2) {
        c.p.push(st.p[i], st.p[i + 1]);
        if (c.p.length > 2 && this.chunkLen(c) > 170) this.commitChunk(c);
      }
      this.commitChunk(c, true);
      this.strokes.push({ s: st.s, p: st.p.slice() }); this.used.add(st.s);
    }
    hook?.(this.strokes.length, true);
    this.render();
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.map.dispose(); this.bump.dispose(); this.thick.dispose(); }
}

export function buildBase(def) {
  const pts = def.pts(), h = def.h, b = def.b;
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: h - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 4, curveSegments: 4 });
  geo.rotateX(-Math.PI / 2); geo.translate(0, b, 0);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const w = maxX - minX, d = maxY - minY;
  const { top, side } = once('base:' + def.id, () => {
    const t = T.baseTopTexture(def.id, pts), s = T.crustTexture(def.id);
    return { top: t, side: s };
  });
  // eigene Kopie der Oberseite: Getränke, Brenner und Hammer malen darauf
  const topCanvas = T.canvas(top.color.width, top.color.height);
  const topCtx = topCanvas.getContext('2d'); topCtx.drawImage(top.color, 0, 0);
  const topMap = T.tex(topCanvas), topBump = T.tex(top.bump, { srgb: false });
  for (const t of [topMap, topBump]) { t.repeat.set(1 / w, 1 / d); t.offset.set(-minX / w, -minY / d); }
  const sideMap = T.tex(side.color, { repeat: 0.7 }), sideBump = T.tex(side.bump, { srgb: false, repeat: 0.7 });
  const capMat = new THREE.MeshPhysicalMaterial({ map: topMap, bumpMap: topBump, bumpScale: 2.2, roughness: def.id === 'gurke' ? 0.45 : 0.9, clearcoat: 0, clearcoatRoughness: 0.08 });
  const sideMat = M({ map: sideMap, bumpMap: sideBump, bumpScale: 1.5, roughness: def.id === 'gurke' ? 0.4 : 0.85 });
  const m = mesh(geo, [capMat, sideMat]);
  // Physik: Umriss um die Fase erweitert
  const pp = def.phys ? def.phys() : pts;
  const cxm = (minX + maxX) / 2, cym = (minY + maxY) / 2;
  const outer = pp.map(([x, y]) => { const dx = x - cxm, dy = y - cym, l = Math.hypot(dx, dy) || 1; return [x + (dx / l) * b, -(y + (dy / l) * b)]; });
  const shapeP = prismShape(outer, h);
  const spread = new SpreadLayer(pts, h);
  const radius = Math.max(w, d) / 2 + b;
  const inner = Math.min(w, d) / 2;
  return { def, mesh: m, shape: shapeP, top: h, h0: h, outer, spread, pts, radius, inner, center: [cxm, -cym], topCanvas, topCtx, topMap, capMat, sideMat, soak: 0, crush: 0, burn: 0 };
}

// ---------- Beläge ----------
const P = (o) => new THREE.MeshPhysicalMaterial(o);
function slice(id, r, h, capFn, side, opt = {}) {
  const mats = once('mat:' + id, () => {
    const t = capFn(), color = t.color || t;
    const common = { roughness: opt.rough ?? 0.55, clearcoat: opt.clear ?? 0, clearcoatRoughness: 0.3 };
    const cap = P({ ...common, map: T.tex(color), bumpMap: t.bump ? T.tex(t.bump, { srgb: false }) : null, bumpScale: 1.2 });
    const s = P({ ...common, color: rgb(side) });
    return [s, cap, cap];
  });
  // leicht unregelmässiger Schnitt statt perfekter Kreis
  const geo = new THREE.CylinderGeometry(r, r, h, 72, 1);
  const pos = geo.attributes.position, wob = (opt.seed ?? 0) * 7.1;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), rr = Math.hypot(x, z);
    if (rr < 1e-4) continue;
    const a = Math.atan2(z, x), k = 1 + (T.vnoise(Math.cos(a) * 1.6 + wob, Math.sin(a) * 1.6) - 0.5) * 0.06;
    pos.setX(i, x * k); pos.setZ(i, z * k);
  }
  geo.computeVertexNormals();
  const obj = mesh(geo, mats);
  return { obj, shapes: [{ s: new CANNON.Cylinder(r, r, h, 12) }], h: h / 2 };
}
function sphereish(id, r, scale, color, opt = {}) {
  const mat = once('mat:' + id, () => P({ color: rgb(color), roughness: opt.rough ?? 0.4, map: opt.map ? opt.map() : null, clearcoat: opt.clear ?? 0.4, clearcoatRoughness: 0.2 }));
  const g = new THREE.SphereGeometry(r, 48, 32); g.scale(...scale);
  return mesh(g, mat);
}
// Gefalteter Lappen mit echter Dicke: Ober- und Unterseite plus Rand entlang der Alpha-Kante
function folded(id, w, d, amp, texFn, seed, opt = {}) {
  const r = T.makeRng(seed);
  const variant = Math.floor(r() * 3);
  const thick = opt.thick ?? 0.1;
  const mat = once(`mat:${id}:${variant}`, () => P({ map: T.tex(texFn(variant * 5.3)), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.35, sheen: 0.4, sheenRoughness: 0.5, sheenColor: new THREE.Color(1, 0.85, 0.8) }));
  const ph = r() * 6, ph2 = r() * 6;
  const fold = (x, z) => amp * Math.sin(x * (opt.waves ?? 2.3) + ph) + amp * 0.35 * Math.sin(x * 5.1 + ph2) + amp * 0.3 * Math.sin(z * 3.1 + ph2) + (T.fbm(x + seed, z, 2) - 0.5) * amp * 0.6;
  const g = new THREE.PlaneGeometry(w, d, 64, 44); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, fold(pos.getX(i), pos.getZ(i)) + thick / 2);
  g.computeVertexNormals();
  const bottom = g.clone(); bottom.translate(0, -thick, 0);
  const grp = new THREE.Group();
  grp.add(mesh(g, mat), mesh(bottom, mat));
  // Rand: Streifen entlang des Umrisses
  const outline = once(`outline:${id}:${variant}`, () => T.blobOutline(variant * 5.3, opt.sx ?? 0.47, opt.sy ?? 0.44, opt.wob ?? 0.25, 96, opt.p ?? 2));
  const verts = [], idx = [];
  outline.forEach(([u, v], i) => {
    const x = (u - 0.5) * w, z = (v - 0.5) * d, y = fold(x, z);
    verts.push(x, y + thick / 2, z, x, y - thick / 2, z);
    const j = (i + 1) % outline.length;
    idx.push(i * 2, j * 2, i * 2 + 1, j * 2, j * 2 + 1, i * 2 + 1);
  });
  const rim = new THREE.BufferGeometry();
  rim.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); rim.setIndex(idx); rim.computeVertexNormals();
  const rimMat = once(`rim:${id}`, () => P({ color: rgb(opt.rim ?? [228, 120, 80]), roughness: 0.5, clearcoat: 0.3, side: THREE.DoubleSide }));
  grp.add(mesh(rim, rimMat));
  // für das weiche Anschmiegen in main.js: Geometrien und ihre Ausgangslage
  const geos = [g, bottom, rim];
  grp.userData.drape = { w, d, geos, base: geos.map((x) => x.attributes.position.array.slice()) };
  return grp;
}
function seg(a, b, r, sides = 5) {
  const dir = new THREE.Vector3().subVectors(b, a); const len = dir.length();
  const g = new THREE.CylinderGeometry(r * 0.8, r, len, sides, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}

export const TOPPINGS = [
  // Fisch & Fleisch
  { id: 'lachs', name: 'Rauchlachs', cat: 'Fisch & Fleisch', build(seed) {
    // verschiedene Grössen, von der kleinen Tranche bis zur grossen Scheibe
    // längliche Tranchen in verschiedenen Grössen: zwei grosse decken ein Canapé
    const r = T.makeRng(seed), s = 0.8 + r() * 0.4;
    const obj = folded('lachs', 7.0 * s, 3.9 * s, 0.24, T.salmonTexture, seed, { thick: 0.08, rim: [222, 98, 56], ...T.SALMON_SHAPE, waves: 1.9 });
    return { obj, shapes: [{ s: new CANNON.Box(V(2.9 * s, 0.13, 1.5 * s)) }], mass: 0.4, h: 0.18 };
  } },
  { id: 'schinken', name: 'Rohschinken', cat: 'Fisch & Fleisch', build(seed) {
    const r = T.makeRng(seed), s = 0.8 + r() * 0.4;
    const obj = folded('schinken', 7.4 * s, 3.8 * s, 0.26, T.hamTexture, seed + 3, { thick: 0.06, rim: [176, 56, 68], ...T.HAM_SHAPE, waves: 1.7 });
    return { obj, shapes: [{ s: new CANNON.Box(V(3.0 * s, 0.12, 1.45 * s)) }], mass: 0.35, h: 0.18 };
  } },
  { id: 'salami', name: 'Salami', cat: 'Fisch & Fleisch', build(seed) {
    // dünne Scheibe, die sich anschmiegt und über Kanten hängt
    const s = 0.9 + T.makeRng(seed)() * 0.2, D = 4.6 * s;
    const obj = folded('salami', D, D, 0.05, () => T.salamiSheetTexture(), seed, { thick: 0.09, rim: [190, 172, 160], sx: 0.5, sy: 0.5, wob: 0, p: 2, waves: 1.2 });
    return { obj, shapes: [{ s: new CANNON.Cylinder(D * 0.48, D * 0.48, 0.12, 14) }], mass: 0.3, h: 0.08 };
  } },
  { id: 'crevette', name: 'Crevette', cat: 'Fisch & Fleisch', build(seed) {
    const r = T.makeRng(seed), s = 0.9 + r() * 0.2;
    const g = new THREE.Group();
    const mats = once('mat:crevette', () => [M({ color: rgb([244, 138, 96]), roughness: 0.35 }), M({ color: rgb([248, 182, 150]), roughness: 0.35 }), M({ color: rgb([226, 84, 52]), roughness: 0.4 })]);
    const R = 0.72 * s, shapes = [], N = 9;
    const sphere = new THREE.SphereGeometry(1, 16, 12);
    let last;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1), ang = Math.PI * 0.2 + t * Math.PI * 1.3, rad = 0.4 * s * (1 - t * 0.55);
      const m = mesh(sphere, mats[i % 2]);
      m.scale.set(rad * 0.95, rad * 0.78, rad * 1.25);
      m.position.set(Math.cos(ang) * R, rad * 0.78, Math.sin(ang) * R);
      m.rotation.y = -ang;
      g.add(m); last = { ang, rad };
      if (i % 2 === 0 && i < N - 1) shapes.push({ s: new CANNON.Sphere(rad * 0.85), o: V(m.position.x, rad * 0.8, m.position.z) });
    }
    const tail = new THREE.ConeGeometry(0.26 * s, 0.55 * s, 8); tail.scale(1, 1, 0.35);
    for (const sgn of [-1, 1]) {
      const t = mesh(tail, mats[2]);
      const a = last.ang + 0.18;
      t.position.set(Math.cos(a) * R + sgn * 0.08, 0.14, Math.sin(a) * R);
      t.rotation.set(0, -a, Math.PI / 2 + sgn * 0.5);
      g.add(t);
    }
    // um den Schwerpunkt zentrieren
    const c = shapes.reduce((acc, sh) => acc.vadd(sh.o), V(0, 0, 0)).scale(1 / shapes.length);
    g.children.forEach((ch) => ch.position.sub(new THREE.Vector3(c.x, c.y, c.z)));
    shapes.forEach((sh) => sh.o.vsub(c, sh.o));
    return { obj: g, shapes, mass: 0.2, h: 0.35 };
  } },
  { id: 'kaviar', name: 'Kaviar', cat: 'Fisch & Fleisch', build(seed) {
    const r = T.makeRng(seed);
    const mat = once('mat:kaviar', () => P({ color: rgb([28, 26, 24]), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }));
    const geo = once('geo:kaviar', () => new THREE.SphereGeometry(0.1, 16, 12));
    const N = 64, im = new THREE.InstancedMesh(geo, mat, N), dummy = new THREE.Object3D(), R = 0.72;
    for (let i = 0; i < N; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R;
      dummy.position.set(Math.cos(a) * d, -0.12 + Math.sqrt(Math.max(0, 1 - (d / R) ** 2)) * 0.3 + r() * 0.03, Math.sin(a) * d);
      const sc = 0.85 + r() * 0.3; dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
    }
    im.castShadow = im.receiveShadow = true;
    const g = new THREE.Group(); g.add(im);
    return { obj: g, shapes: [{ s: new CANNON.Cylinder(0.74, 0.74, 0.3, 10) }], mass: 0.15, h: 0.2 };
  } },
  // Gemüse & Obst
  { id: 'gurke', name: 'Gurke', cat: 'Gemüse & Obst', build(seed) {
    const s = 0.92 + T.makeRng(seed)() * 0.16;
    return { ...slice('gurke', 1.25 * s, 0.28, T.cucumberTexture, [40, 76, 32], { rough: 0.35, clear: 0.6, seed }), mass: 0.35 };
  } },
  { id: 'radieschen', name: 'Radieschen', cat: 'Gemüse & Obst', build(seed) {
    const s = 0.9 + T.makeRng(seed)() * 0.2;
    return { ...slice('radieschen', 0.95 * s, 0.2, T.radishTexture, [196, 28, 92], { rough: 0.38, clear: 0.5, seed }), mass: 0.15 };
  } },
  { id: 'ei', name: 'Eischeibe', cat: 'Gemüse & Obst', build(seed) {
    const s = 0.94 + T.makeRng(seed)() * 0.12;
    return { ...slice('ei', 1.2 * s, 0.4, T.eggTexture, [246, 244, 236], { rough: 0.42, clear: 0.2, seed }), mass: 0.35 };
  } },
  { id: 'tomate', name: 'Cherrytomate', cat: 'Gemüse & Obst', build(seed) {
    const r = 0.78 * (0.9 + T.makeRng(seed)() * 0.2);
    const mats = once('mat:tomate', () => [P({ color: rgb([208, 34, 22]), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12 }), P({ map: T.tex(T.tomatoTexture()), roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.15 })]);
    const g = new THREE.Group();
    const dome = new THREE.SphereGeometry(r, 56, 24, 0, Math.PI * 2, 0, Math.PI / 2); dome.rotateX(Math.PI);
    const dm = mesh(dome, mats[0]); dm.position.y = r / 2;
    const face = new THREE.CircleGeometry(r, 64); face.rotateX(-Math.PI / 2);
    const fm = mesh(face, mats[1]); fm.position.y = r / 2 + 0.002;
    g.add(dm, fm);
    return { obj: g, shapes: [{ s: new CANNON.Cylinder(r, r * 0.5, r, 12) }], mass: 0.15, h: r / 2 };
  } },
  { id: 'olive', name: 'Schwarze Olive', cat: 'Gemüse & Obst', build() {
    const obj = sphereish('olive', 0.48, [1.3, 1, 1], [46, 28, 40], { rough: 0.2 });
    return { obj, shapes: [{ s: new CANNON.Sphere(0.52) }], mass: 0.12, h: 0.48, round: true };
  } },
  { id: 'olivegruen', name: 'Grüne Olive', cat: 'Gemüse & Obst', build() {
    const g = new THREE.Group();
    g.add(sphereish('olivegruen', 0.48, [1.3, 1, 1], [134, 146, 54], { rough: 0.28 }));
    const pim = once('mat:pimento', () => M({ color: rgb([214, 48, 28]), roughness: 0.4 }));
    const p = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 16), pim); p.rotation.z = Math.PI / 2; p.position.x = 0.6;
    g.add(p);
    return { obj: g, shapes: [{ s: new CANNON.Sphere(0.52) }], mass: 0.12, h: 0.48, round: true };
  } },
  { id: 'kapern', name: 'Kapern', cat: 'Gemüse & Obst', count: 6, scatter: 0.75, build(seed) {
    const s = 0.85 + T.makeRng(seed)() * 0.3;
    const obj = sphereish('kapern', 0.15 * s, [1, 0.85, 1.15], [108, 120, 60], { rough: 0.55, map: () => T.tex(T.noiseColorTexture([120, 132, 66], [84, 96, 44], 10)) });
    return { obj, shapes: [{ s: new CANNON.Box(V(0.15 * s, 0.125 * s, 0.17 * s)) }], mass: 0.03, h: 0.13 * s };
  } },
  { id: 'spargel', name: 'Spargelspitze', cat: 'Gemüse & Obst', build(seed) {
    const s = 0.9 + T.makeRng(seed)() * 0.2;
    const mats = once('mat:spargel', () => [M({ map: T.tex(T.asparagusTexture()), roughness: 0.5 }), M({ color: rgb([96, 124, 48]), roughness: 0.55 })]);
    const g = new THREE.Group();
    const st = new THREE.CylinderGeometry(0.26, 0.28, 2.2 * s, 16); st.rotateZ(Math.PI / 2);
    const tip = new THREE.SphereGeometry(0.3, 16, 12); tip.scale(1.7, 0.92, 0.92);
    const tm = mesh(tip, mats[1]); tm.position.x = 1.1 * s + 0.3;
    g.add(mesh(st, mats[0]), tm);
    return { obj: g, shapes: [{ s: new CANNON.Box(V(1.35 * s, 0.27, 0.27)) }], mass: 0.18, h: 0.28 };
  } },
  { id: 'peperoni', name: 'Peperoni', cat: 'Gemüse & Obst', build(seed) {
    const r = T.makeRng(seed), v = Math.floor(r() * 3);
    const cols = [[206, 34, 24], [242, 178, 18], [70, 138, 42]];
    const mat = once('mat:peperoni' + v, () => M({ color: rgb(cols[v]), roughness: 0.22 }));
    const g = new THREE.BoxGeometry(2.6, 0.12, 0.55, 24, 1, 2), pos = g.attributes.position, R = 2.1;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), th = x / R;
      pos.setX(i, (R - z) * Math.sin(th)); pos.setZ(i, R - (R - z) * Math.cos(th) - 0.38);
    }
    g.computeVertexNormals();
    return { obj: mesh(g, mat), shapes: [{ s: new CANNON.Box(V(1.2, 0.08, 0.38)) }], mass: 0.08, h: 0.1 };
  } },
  { id: 'zitrone', name: 'Zitrone', cat: 'Gemüse & Obst', build(seed) {
    const s = 0.92 + T.makeRng(seed)() * 0.16;
    return { ...slice('zitrone', 1.2 * s, 0.22, T.lemonTexture, [240, 196, 32], { rough: 0.35, clear: 0.7, seed }), mass: 0.25 };
  } },
  { id: 'traube', name: 'Traube', cat: 'Gemüse & Obst', build(seed) {
    const red = T.makeRng(seed)() > 0.5;
    const obj = sphereish(red ? 'traube-rot' : 'traube', 0.52, [1, 0.94, 1.12], red ? [104, 36, 62] : [182, 198, 96], { rough: 0.3 });
    return { obj, shapes: [{ s: new CANNON.Sphere(0.53) }], mass: 0.15, h: 0.5, round: true };
  } },
  { id: 'feige', name: 'Feige', cat: 'Gemüse & Obst', build(seed) {
    const r = 0.9 * (0.92 + T.makeRng(seed)() * 0.16);
    const mats = once('mat:feige', () => [M({ color: rgb([86, 38, 70]), roughness: 0.6 }), M({ map: T.tex(T.figTexture()), roughness: 0.55 })]);
    const g = new THREE.Group();
    const dome = new THREE.SphereGeometry(r, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2); dome.rotateX(Math.PI); dome.scale(1, 0.85, 1.22);
    const dm = mesh(dome, mats[0]); dm.position.y = r * 0.42;
    const face = new THREE.CircleGeometry(r, 36); face.rotateX(-Math.PI / 2); face.scale(1, 1, 1.22);
    const fm = mesh(face, mats[1]); fm.position.y = r * 0.42 + 0.002;
    g.add(dm, fm);
    return { obj: g, shapes: [{ s: new CANNON.Cylinder(r, r * 0.55, r * 0.85, 12) }], mass: 0.2, h: r * 0.42 };
  } },
  { id: 'granatapfel', name: 'Granatapfel', cat: 'Gemüse & Obst', count: 8, scatter: 0.65, build() {
    const mat = once('mat:granat', () => P({ color: rgb([178, 14, 40]), roughness: 0.1, emissive: rgb([60, 0, 10]), clearcoat: 1, clearcoatRoughness: 0.05 }));
    const geo = once('geo:granat', () => { const g = new THREE.SphereGeometry(0.13, 20, 14); g.scale(1, 0.85, 1.35); return g; });
    return { obj: mesh(geo, mat), shapes: [{ s: new CANNON.Box(V(0.13, 0.11, 0.17)) }], mass: 0.02, h: 0.11 };
  } },
  // Käse & Nüsse
  { id: 'kaese', name: 'Emmentaler', cat: 'Käse & Nüsse', build(seed) {
    const s = 0.9 + T.makeRng(seed)() * 0.2;
    const mat = once('mat:kaese', () => M({ map: T.tex(T.emmentalerTexture()), roughness: 0.6 }));
    return { obj: mesh(new THREE.BoxGeometry(1.1 * s, 1.1 * s, 1.1 * s), mat), shapes: [{ s: new CANNON.Box(V(0.55 * s, 0.55 * s, 0.55 * s)) }], mass: 0.3, h: 0.55 * s };
  } },
  { id: 'brie', name: 'Brie', cat: 'Käse & Nüsse', build() {
    const mats = once('mat:brie', () => [M({ map: T.tex(T.rindTexture()), roughness: 0.8 }), M({ color: rgb([244, 228, 176]), roughness: 0.55 })]);
    const tri = [[0, 0], [2.3, -0.72], [2.3, 0.72]];
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(tri.map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.8, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
    g.rotateX(-Math.PI / 2); g.translate(-1.53, -0.4, 0);
    const shape = prismShape(tri.map(([x, y]) => [x - 1.53, -y]), 0.88);
    return { obj: mesh(g, mats), shapes: [{ s: shape }], mass: 0.3, h: 0.44 };
  } },
  { id: 'mozzarella', name: 'Mozzarella', cat: 'Käse & Nüsse', build(seed) {
    const s = 0.9 + T.makeRng(seed)() * 0.2;
    const obj = sphereish('mozzarella', 0.5 * s, [1, 0.92, 1], [248, 246, 238], { rough: 0.45 });
    return { obj, shapes: [{ s: new CANNON.Sphere(0.5 * s) }], mass: 0.2, h: 0.46, round: true };
  } },
  { id: 'baumnuss', name: 'Baumnuss', cat: 'Käse & Nüsse', build(seed) {
    const r = T.makeRng(seed);
    const mat = once('mat:nuss', () => M({ map: T.tex(T.nutTexture()), roughness: 0.75 }));
    const g = new THREE.SphereGeometry(0.75, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    const pos = g.attributes.position, off = r() * 10;
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i);
      const n = T.fbm(v.x * 3 + off, v.z * 3 + v.y * 2, 3);
      const groove = Math.exp(-(v.x * v.x) / 0.01) * 0.25;
      v.multiplyScalar(1 + (n - 0.5) * 0.35 - groove);
      pos.setXYZ(i, v.x * 1.1, v.y * 0.6, v.z * 0.95);
    }
    g.computeVertexNormals(); g.translate(0, -0.2, 0);
    return { obj: mesh(g, mat), shapes: [{ s: new CANNON.Cylinder(0.55, 0.8, 0.42, 10) }], mass: 0.08, h: 0.24 };
  } },
  // Kräuter & Deko
  { id: 'dill', name: 'Dill', cat: 'Kräuter & Deko', build(seed) {
    const r = T.makeRng(seed);
    const mat = once('mat:dill', () => M({ color: rgb([74, 122, 42]), roughness: 0.6 }));
    const geos = [], A = new THREE.Vector3(-1.1, 0.05, 0), B = new THREE.Vector3(1.0, 0.05, (r() - 0.5) * 0.4);
    geos.push(seg(A, B, 0.04, 5));
    for (let i = 0; i < 7; i++) {
      const t = 0.15 + i * 0.12, p = A.clone().lerp(B, t);
      const side = i % 2 ? 1 : -1, ang = side * (0.6 + r() * 0.5), len = 0.5 + r() * 0.35;
      const q = p.clone().add(new THREE.Vector3(Math.cos(ang) * len, 0.04 + r() * 0.05, Math.sin(ang) * len));
      geos.push(seg(p, q, 0.022, 4));
      for (let k = 1; k <= 6; k++) {
        const pp = p.clone().lerp(q, k / 6.5);
        for (const sg of [-1, 1]) {
          const a2 = ang + sg * (0.7 + r() * 0.3);
          const tip = pp.clone().add(new THREE.Vector3(Math.cos(a2) * 0.2, 0.03 + r() * 0.06, Math.sin(a2) * 0.2));
          geos.push(seg(pp, tip, 0.012, 3));
        }
      }
    }
    const g = mergeGeometries(geos); geos.forEach((x) => x.dispose());
    return { obj: mesh(g, mat), shapes: [{ s: new CANNON.Box(V(1.05, 0.07, 0.5)), o: V(0, 0.05, 0) }], mass: 0.02, h: 0.12 };
  } },
  { id: 'schnittlauch', name: 'Schnittlauch', cat: 'Kräuter & Deko', count: 3, scatter: 0.45, build(seed) {
    const len = 2.2 + T.makeRng(seed)() * 0.6;
    const mat = once('mat:schnitt', () => M({ color: rgb([58, 118, 38]), roughness: 0.45 }));
    const g = new THREE.CylinderGeometry(0.055, 0.055, len, 8); g.rotateZ(Math.PI / 2);
    return { obj: mesh(g, mat), shapes: [{ s: new CANNON.Box(V(len / 2, 0.07, 0.07)) }], mass: 0.01, h: 0.07 };
  } },
  { id: 'kresse', name: 'Kresse', cat: 'Kräuter & Deko', build(seed) {
    const r = T.makeRng(seed);
    const mats = once('mat:kresse', () => [M({ color: rgb([226, 238, 206]), roughness: 0.5 }), M({ color: rgb([104, 162, 50]), roughness: 0.5, side: THREE.DoubleSide })]);
    const stems = [], leaves = [];
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2 + r() * 0.5, len = 0.5 + r() * 0.45;
      const p0 = new THREE.Vector3(Math.cos(a) * 0.08, 0.04, Math.sin(a) * 0.08);
      const p1 = new THREE.Vector3(Math.cos(a) * len, 0.12 + r() * 0.12, Math.sin(a) * len);
      stems.push(seg(p0, p1, 0.022, 4));
      for (const sg of [-1, 1]) {
        const l = new THREE.CircleGeometry(0.19, 12); l.scale(1, 0.62, 1); l.rotateX(-Math.PI / 2 + 0.3);
        l.rotateY(-a + sg * 0.6); l.translate(p1.x + Math.cos(a + sg * 0.6) * 0.1, p1.y + 0.02, p1.z + Math.sin(a + sg * 0.6) * 0.1);
        leaves.push(l);
      }
    }
    const g = new THREE.Group();
    g.add(mesh(mergeGeometries(stems), mats[0]), mesh(mergeGeometries(leaves), mats[1]));
    g.children.forEach((c) => (c.position.y = -0.1));
    return { obj: g, shapes: [{ s: new CANNON.Box(V(0.7, 0.12, 0.7)) }], mass: 0.02, h: 0.15 };
  } },
  { id: 'tupfer', name: 'Frischkäsetupfer', cat: 'Kräuter & Deko', build(seed) {
    const r = T.makeRng(seed);
    // weich und leicht zerlaufen, wie frisch gespritzter Frischkäse
    const mat = once('mat:tupfer', () => P({ color: rgb([250, 248, 240]), roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.25 }));
    const pts = [], turns = 2.4, ph = r() * 6;
    for (let i = 0; i <= 80; i++) { const t = i / 80, a = ph + t * turns * Math.PI * 2, rad = 0.74 * (1 - t) + 0.05; pts.push(new THREE.Vector3(Math.cos(a) * rad, 0.12 + t * 0.5 - t * t * 0.08, Math.sin(a) * rad)); }
    const path = new THREE.CatmullRomCurve3(pts);
    const segs = 160, rs = 12, g = new THREE.TubeGeometry(path, segs, 0.33, rs, false), pos = g.attributes.position;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs, c = path.getPointAt(u), tp = 1 - u * 0.75;
      for (let j = 0; j <= rs; j++) {
        const k = i * (rs + 1) + j; const v = new THREE.Vector3().fromBufferAttribute(pos, k).sub(c);
        const ridge = 1 + 0.05 * Math.cos(j / rs * Math.PI * 2 * 6);
        v.multiplyScalar(tp * ridge); v.y *= 0.72; v.add(c); pos.setXYZ(k, v.x, v.y, v.z);
      }
    }
    g.computeVertexNormals();
    const base = new THREE.SphereGeometry(0.86, 24, 12); base.scale(1, 0.26, 1); base.translate(0, 0.12, 0);
    const grp = new THREE.Group(); grp.add(mesh(g, mat), mesh(base, mat));
    grp.children.forEach((c) => (c.position.y = -0.35));
    return { obj: grp, shapes: [{ s: new CANNON.Cylinder(0.3, 0.9, 0.7, 10) }], mass: 0.12, h: 0.35 };
  } },
  { id: 'gold', name: 'Blattgold', cat: 'Kräuter & Deko', build(seed) {
    const r = T.makeRng(seed);
    const mat = once('mat:gold', () => M({ map: T.tex(T.goldTexture()), color: rgb([255, 214, 120]), metalness: 1, roughness: 0.28, side: THREE.DoubleSide }));
    const g = new THREE.PlaneGeometry(1.1, 0.9, 10, 8); g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, (r() - 0.5) * 0.08 + (T.fbm(pos.getX(i) * 3 + seed, pos.getZ(i) * 3, 2) - 0.5) * 0.25);
    g.computeVertexNormals();
    return { obj: mesh(g, mat), shapes: [{ s: new CANNON.Box(V(0.5, 0.05, 0.42)) }], mass: 0.01, h: 0.08 };
  } },
  { id: 'spiess', name: 'Spiessli', cat: 'Kräuter & Deko', special: 'spiess', build(seed) {
    return { obj: toothpick(3.2, seed % FRILLS.length), shapes: [], mass: 0, h: 0 };
  } },
  { id: 'kruemel', name: 'Krümel', cat: 'intern', hidden: true, build(seed) {
    const r = T.makeRng(seed), s = 0.1 + r() * 0.14;
    const crust = r() > 0.7;
    const mat = once('mat:kruemel' + crust, () => M({ color: rgb(crust ? [196, 132, 66] : [240, 224, 186]), roughness: 0.95 }));
    // rundliche Brocken: Kugel mit verbeulter Oberfläche (zusammenhängende Ecken, keine Splitter)
    const g = new THREE.SphereGeometry(s, 9, 7);
    const pos = g.attributes.position, off = r() * 10;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const k = 0.8 + T.vnoise(x / s * 1.3 + off, (y + z) / s * 1.3) * 0.4;
      pos.setXYZ(i, x * k, y * k * 0.75, z * k);
    }
    g.computeVertexNormals(); g.scale(1, 0.7 + r() * 0.5, 0.8 + r() * 0.4);
    return { obj: mesh(g, mat), shapes: [{ s: new CANNON.Box(V(s * 0.8, s * 0.6, s * 0.7)) }], mass: 0.005, h: s * 0.6 };
  } },
  { id: 'essiggurke', name: 'Essiggurke', cat: 'Gemüse & Obst', build(seed) {
    const s = 0.9 + T.makeRng(seed)() * 0.2;
    return { ...slice('essiggurke', 0.85 * s, 0.24, T.pickleTexture, [96, 104, 36], { rough: 0.3, clear: 1, seed }), mass: 0.12 };
  } },
  { id: 'zwiebel', name: 'Rote Zwiebel', cat: 'Gemüse & Obst', build(seed) {
    const r = T.makeRng(seed), s = 0.9 + r() * 0.2;
    const mat = once('mat:zwiebel', () => { const t = T.onionTexture(); return P({ map: T.tex(t.color), bumpMap: T.tex(t.bump, { srgb: false }), bumpScale: 1, alphaTest: 0.5, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide }); });
    const g = new THREE.CylinderGeometry(1.15 * s, 1.15 * s, 0.1, 64, 1);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), z = pos.getZ(i); pos.setY(i, pos.getY(i) + Math.sin(x * 1.5 + seed) * 0.08); void z; }
    g.computeVertexNormals();
    return { obj: mesh(g, mat), shapes: [{ s: new CANNON.Cylinder(1.1 * s, 1.1 * s, 0.14, 12) }], mass: 0.05, h: 0.08 };
  } },
  { id: 'meerrettich', name: 'Meerrettich', cat: 'Gemüse & Obst', build(seed) {
    // frisch geriebener Meerrettich: ein lockeres Häufchen feiner Fäden
    const r = T.makeRng(seed), R = 0.75;
    const mat = once('mat:meerrettich', () => P({ color: rgb([242, 236, 214]), roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.4 }));
    const geos = [];
    for (let i = 0; i < 90; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R;
      const y = 0.03 + (1 - (d / R) ** 2) * 0.42 * (0.4 + r() * 0.6);
      const p = new THREE.Vector3(Math.cos(a) * d, y, Math.sin(a) * d);
      const dir = new THREE.Vector3(r() - 0.5, (r() - 0.5) * 0.5, r() - 0.5).normalize().multiplyScalar(0.18 + r() * 0.22);
      geos.push(seg(p.clone().sub(dir), p.clone().add(dir), 0.028 + r() * 0.015, 4));
    }
    const g = mergeGeometries(geos); geos.forEach((x) => x.dispose());
    g.translate(0, -0.22, 0);
    return { obj: mesh(g, mat), shapes: [{ s: new CANNON.Cylinder(0.5, 0.78, 0.44, 10) }], mass: 0.05, h: 0.22 };
  } },
];

export const TOPPING_INDEX = new Map(TOPPINGS.map((t, i) => [t.id, i]));

// ---------- Spiessli ----------
export const FRILLS = [[214, 52, 44], [44, 108, 206], [46, 150, 74], [232, 176, 28], [210, 72, 152], [140, 70, 200]];
export function toothpick(L, frill) {
  const g = new THREE.Group();
  const wood = once('mat:holz', () => M({ color: rgb([226, 196, 140]), roughness: 0.7 }));
  const col = FRILLS[frill % FRILLS.length];
  const foil = once('mat:foil' + frill, () => M({ color: rgb(col), metalness: 0.55, roughness: 0.3, side: THREE.DoubleSide }));
  const foil2 = once('mat:foil2' + frill, () => M({ color: rgb(col.map((c) => Math.min(255, c + 60))), metalness: 0.55, roughness: 0.3, side: THREE.DoubleSide }));
  const stick = mesh(new THREE.CylinderGeometry(0.055, 0.055, L, 10), wood); stick.position.y = L / 2;
  const tip = mesh(new THREE.ConeGeometry(0.055, 0.3, 10), wood); tip.rotation.x = Math.PI; tip.position.y = -0.15;
  const band = mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.32, 12), foil); band.position.y = L - 0.2;
  g.add(stick, tip, band);
  const strip = new THREE.PlaneGeometry(0.045, 0.55); strip.translate(0, 0.275, 0);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2, tilt = 0.35 + (i % 3) * 0.22;
    const s = mesh(strip, i % 2 ? foil : foil2);
    s.position.set(0, L - 0.05, 0);
    s.rotation.set(0, a, 0); s.rotateX(tilt);
    s.castShadow = true;
    g.add(s);
  }
  return g;
}

// ---------- Messer ----------
export function makeKnife() {
  const g = new THREE.Group();
  const metal = M({ color: rgb([214, 216, 222]), metalness: 1, roughness: 0.22 });
  const handleM = M({ color: rgb([238, 234, 226]), roughness: 0.35 });
  const s = new THREE.Shape();
  s.moveTo(0, -0.62); s.lineTo(3.4, -0.62); s.absarc(3.4, 0, 0.62, -Math.PI / 2, Math.PI / 2, false); s.lineTo(0, 0.62); s.lineTo(-0.6, 0.18); s.lineTo(-0.6, -0.18); s.closePath();
  const blade = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.02, bevelSegments: 2 });
  blade.rotateX(-Math.PI / 2);
  const bm = mesh(blade, metal);
  const handle = new THREE.CapsuleGeometry(0.32, 3.2, 6, 16); handle.rotateZ(Math.PI / 2); handle.translate(-2.4, 0.1, 0);
  const hm = mesh(handle, handleM);
  const blobMat = M({ color: 0xffffff, roughness: 0.45 });
  const blob = new THREE.SphereGeometry(0.5, 16, 10); blob.scale(1.3, 0.22, 0.9); blob.translate(3.2, 0.07, 0);
  const bl = mesh(blob, blobMat);
  const inner = new THREE.Group(); inner.add(bm, hm, bl);
  inner.position.x = -3.95; // Kontaktpunkt an der Klingenspitze
  const tilt = new THREE.Group(); tilt.add(inner); tilt.rotation.z = -0.22;
  g.add(tilt);
  g.userData.blob = blobMat;
  return g;
}
