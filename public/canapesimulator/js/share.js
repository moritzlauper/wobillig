// Zustand als Link (im #-Teil der Adresse) und lokale Sammlung im Browser.

// Base64url, dann "-" und "_" maskiert, damit nur Buchstaben, Ziffern und "-" vorkommen.
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '').replace(/-/g, '-0').replace(/_/g, '-1');
}
function unb64(str) {
  const s = str.replace(/-1/g, '_').replace(/-0/g, '-').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function pipe(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

export async function encodeState(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if ('CompressionStream' in window) {
    try { return 'z' + b64(await pipe(raw, new CompressionStream('deflate-raw'))); } catch { /* weiter ohne Kompression */ }
  }
  return 'j' + b64(raw);
}

export async function decodeState(str) {
  const kind = str[0], bytes = unb64(str.slice(1));
  const raw = kind === 'z' ? await pipe(bytes, new DecompressionStream('deflate-raw')) : bytes;
  return JSON.parse(new TextDecoder().decode(raw));
}

// ---------- Sammlung ----------
const KEY = 'canape.sammlung.v1', NR = 'canape.nummer';

export function loadCollection() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
export function nextNumber() {
  let n = 0;
  try { n = parseInt(localStorage.getItem(NR) || '0', 10) || 0; } catch { /* egal */ }
  const list = loadCollection();
  for (const e of list) n = Math.max(n, e.nr);
  return n + 1;
}
export function saveToCollection(entry) {
  const list = loadCollection();
  list.unshift(entry);
  try { localStorage.setItem(NR, String(entry.nr)); } catch { /* egal */ }
  while (list.length) {
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 80))); return true; }
    catch { list.pop(); if (!list.length) return false; }
  }
  return false;
}
export function clearCollection() {
  try { localStorage.removeItem(KEY); } catch { /* egal */ }
}

export function formatWhen(ts) {
  const d = new Date(ts), now = new Date();
  const hm = d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return `Heute, ${hm}`;
  if (diff === 1) return `Gestern, ${hm}`;
  return `${d.toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' })}, ${hm}`;
}
