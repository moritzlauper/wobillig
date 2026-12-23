// Small DOM helpers and the two pieces every exercise uses: the keyboard and the note contour.
import { mod } from './theory.js';

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return node;
}
// Accidentals come from another font than the letters, so they get their own size.
export function music(text) {
  const out = document.createDocumentFragment();
  for (const part of String(text).split(/([♭♯])/)) out.append(/[♭♯]/.test(part) ? el('span', { class: part === '♭' ? 'acc flat' : 'acc sharp' }, part) : part);
  return out;
}
export const thousands = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2019');
export const seconds = ms => (ms / 1000).toFixed(1);

const BLACK = new Set([1, 3, 6, 8, 10]);
export class Keyboard {
  constructor(input) {
    this.input = input; this.node = el('div', { class: 'keys', 'aria-label': 'Klaviatur' });
    this.marks = new Map(); this.keys = new Map(); this.latch = false; this.pointers = new Map();
    this.off = input.on(e => this.paint(e.midi));
    this.node.addEventListener('pointerdown', e => this.pointer(e, true));
    for (const type of ['pointerup', 'pointercancel']) this.node.addEventListener(type, e => this.pointer(e, false));
    this.node.addEventListener('contextmenu', e => e.preventDefault());
    this.fit = () => { if (this.want) this.range(...this.want); };
    addEventListener('resize', this.fit);
    this.range(60, 84);
  }
  destroy() { this.off(); removeEventListener('resize', this.fit); this.release(); }
  // Shows whole octaves around lo..hi, fewer of them on a narrow screen.
  range(lo, hi) {
    this.want = [lo, hi];
    const room = Math.max(1, Math.min(4, Math.floor(innerWidth / 330) + 1));
    const from = Math.floor(lo / 12) * 12;
    let octaves = Math.min(room, Math.ceil((hi + 1 - from) / 12));
    if (octaves < room && octaves < 2) octaves = 2;
    if (this.lo === from && this.octaves === octaves) return;
    this.lo = from; this.octaves = octaves; this.input.octave = Math.max(36, Math.min(72, from));
    this.node.replaceChildren(); this.keys.clear();
    const whites = octaves * 7;
    let w = 0;
    for (let m = from; m < from + octaves * 12; m++) {
      const black = BLACK.has(mod(m));
      const key = el('div', { class: black ? 'key black' : 'key white', 'data-midi': m,
        style: black ? `left:${(w / whites) * 100}%;width:${(0.62 / whites) * 100}%` : `left:${(w / whites) * 100}%;width:${100 / whites}%` }, el('span', { class: 'tag' }));
      if (!black) w++;
      this.keys.set(m, key); this.node.append(key);
    }
    for (const m of this.keys.keys()) this.paint(m);
  }
  // marks: Map or list of [midi, class, label]; anything outside the visible octaves is folded into them.
  mark(list = []) {
    this.marks.clear();
    for (const [midi, cls, label] of list) {
      let m = midi;
      while (m < this.lo) m += 12;
      while (m >= this.lo + this.octaves * 12) m -= 12;
      this.marks.set(m, [cls, label]);
    }
    for (const m of this.keys.keys()) this.paint(m);
  }
  markPcs(pcs, cls, name) { this.mark([...this.keys.keys()].filter(m => pcs.includes(mod(m))).map(m => [m, cls, name(m)])); }
  paint(m) {
    const key = this.keys.get(m);
    if (!key) return;
    const mark = this.marks.get(m), black = BLACK.has(mod(m));
    key.className = `key ${black ? 'black' : 'white'}${mark ? ' ' + mark[0] : ''}${this.input.held.has(m) ? ' down' : ''}`;
    key.firstChild.replaceChildren(music(mark?.[1] || ''));
  }
  pointer(e, on) {
    if (on) {
      const key = e.target.closest?.('.key');
      if (!key) return;
      e.preventDefault();
      const midi = +key.dataset.midi;
      // A mouse has one finger: in chord exercises a click holds the key until the next click.
      if (this.latch && e.pointerType === 'mouse') { this.input.press(midi, !this.input.held.has(midi)); return; }
      this.pointers.set(e.pointerId, midi); this.input.press(midi, true);
    } else if (this.pointers.has(e.pointerId)) { this.input.press(this.pointers.get(e.pointerId), false); this.pointers.delete(e.pointerId); }
  }
  release() { if (this.input.src === 'touch') this.input.releaseAll(); }
}

// Notes as bars: time to the right, pitch upwards. notes: [{ midi, at, len, hand? }] in sixteenths.
export function contour(notes, steps, name) {
  const NS = 'http://www.w3.org/2000/svg', W = 100, lows = notes.map(n => n.midi), lo = Math.min(...lows), hi = Math.max(...lows);
  const rows = Math.max(7, hi - lo + 1), H = 46, unit = (H - 6) / rows, svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'contour'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('preserveAspectRatio', 'xMinYMid meet');
  const add = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; svg.append(n); return n; };
  for (let s = 0; s <= steps; s += 4) add('line', { x1: s / steps * W, x2: s / steps * W, y1: 0, y2: H, class: s % 16 ? 'beat' : 'bar' });
  const size = Math.max(2.2, unit * 0.95), bars = notes.map(n => {
    const y = H - 3 - (n.midi - lo + 1) * unit + (unit - size) / 2 - (rows - (hi - lo + 1)) * unit / 2;
    const bar = add('rect', { x: n.at / steps * W + 0.25, y, width: Math.max(1.2, n.len / steps * W - 0.6), height: size, rx: size / 2.4, class: `note ${n.hand || ''}` });
    add('text', { x: n.at / steps * W + 0.4, y: y - 0.9, class: 'name' }, name(n.midi));
    return bar;
  });
  return { node: svg, light(at) { notes.forEach((n, i) => bars[i].classList.toggle('now', at >= n.at && at < n.at + n.len)); }, hit(i, ok) { bars[i]?.classList.add(ok ? 'ok' : 'miss'); }, clear() { bars.forEach(b => b.classList.remove('ok', 'miss', 'now')); } };
}

export function toast(text, cls = '') {
  const node = el('div', { class: `toast ${cls}` }, music(text));
  document.getElementById('toasts').append(node);
  setTimeout(() => node.classList.add('gone'), 3600); setTimeout(() => node.remove(), 4200);
}
