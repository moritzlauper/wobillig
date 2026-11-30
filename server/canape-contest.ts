import { createHmac } from 'node:crypto';
import { get, put, BlobPreconditionFailedError } from '@vercel/blob';

// Canapé-Simulator: alle drei Tage eine Runde. Muss mit public/canapesimulator/js/contest.js übereinstimmen.
export const CANAPE_EPOCH = Date.UTC(2026, 10, 27, 23, 0, 0); // 28. November 2026, 00:00 in Zürich
export const CANAPE_ROUND_MS = 3 * 24 * 3600 * 1000;
export const canapeRound = (now = Date.now()) => Math.floor((now - CANAPE_EPOCH) / CANAPE_ROUND_MS);
export const canapeRoundEnd = (round: number) => CANAPE_EPOCH + (round + 1) * CANAPE_ROUND_MS;
export const CANAPE_SETTINGS = ['Apéro', 'Marmor', 'Spital', 'Hochzeit', 'Sterneküche', 'Kantine', 'Hundenapf'];
const MAX_ENTRIES = 300, MAX_PER_IP = 3, PHOTO_SIZE = 420, MAX_PHOTO_BYTES = 160_000, MAX_CODE = 30_000;

export type CanapeEntry = { id: string; owner: string; ip: string; name: string; title?: string; code: string; verdict: string; setting: string; ts: number; hidden?: boolean };
// votes[voter][entryId]: +1 lecker, -1 nein
export type CanapeRoundState = { version: 1; round: number; entries: CanapeEntry[]; votes: Record<string, Record<string, number>> };
export type CanapeWinner = { round: number; id: string; name: string; title?: string; code: string; verdict: string; setting: string; score: number; likes: number; nopes: number; count: number };
export type CanapeHall = { version: 1; winners: CanapeWinner[]; settled: number[] };
export type CanapeStore = {
  readRound(round: number): Promise<{ state: CanapeRoundState; etag?: string }>;
  writeRound(state: CanapeRoundState, etag?: string): Promise<void>;
  readHall(): Promise<{ state: CanapeHall; etag?: string }>;
  writeHall(state: CanapeHall, etag?: string): Promise<void>;
  putPhoto(key: string, jpeg: Buffer): Promise<void>;
  getPhoto(key: string): Promise<Buffer | null>;
};
export class CanapeConflict extends Error {}
export class CanapeError extends Error {
  constructor(message: string, public status: number, public code: string) { super(message); }
}
export const emptyRound = (round: number): CanapeRoundState => ({ version: 1, round, entries: [], votes: {} });
export const emptyHall = (): CanapeHall => ({ version: 1, winners: [], settled: [] });

export function canapeStore(): CanapeStore {
  const base = `canape/${process.env.VERCEL_ENV === 'production' ? 'production' : 'development'}`;
  async function readJson<T>(path: string): Promise<{ value?: T; etag?: string }> {
    const result = await get(path, { access: 'private', useCache: false, headers: { 'accept-encoding': 'identity' } });
    if (!result) return {};
    if (result.statusCode !== 200) throw new Error('Unexpected canapé storage response');
    return { value: await new Response(result.stream).json() as T, etag: result.blob.etag };
  }
  async function writeJson(path: string, value: unknown, etag?: string) {
    try {
      await put(path, JSON.stringify(value), { access: 'private', contentType: 'application/json', addRandomSuffix: false,
        allowOverwrite: Boolean(etag), ...(etag ? { ifMatch: etag } : {}) });
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError || (!etag && error instanceof Error && /already exists/i.test(error.message))) throw new CanapeConflict();
      throw error;
    }
  }
  return {
    async readRound(round) {
      const { value, etag } = await readJson<CanapeRoundState>(`${base}/runde-${round}.json`);
      if (!value) return { state: emptyRound(round) };
      if (value.version !== 1 || value.round !== round || !Array.isArray(value.entries) || typeof value.votes !== 'object') throw new Error('Invalid canapé round');
      return { state: value, etag };
    },
    writeRound: (state, etag) => writeJson(`${base}/runde-${state.round}.json`, state, etag),
    async readHall() {
      const { value, etag } = await readJson<CanapeHall>(`${base}/ruhmeshalle.json`);
      if (!value) return { state: emptyHall() };
      if (value.version !== 1 || !Array.isArray(value.winners) || !Array.isArray(value.settled)) throw new Error('Invalid canapé hall');
      return { state: value, etag };
    },
    writeHall: (state, etag) => writeJson(`${base}/ruhmeshalle.json`, state, etag),
    async putPhoto(key, jpeg) {
      await put(`${base}/fotos/${key}.jpg`, jpeg, { access: 'private', contentType: 'image/jpeg', addRandomSuffix: false, allowOverwrite: true });
    },
    async getPhoto(key) {
      const result = await get(`${base}/fotos/${key}.jpg`, { access: 'private', headers: { 'accept-encoding': 'identity' } });
      if (!result || result.statusCode !== 200) return null;
      return Buffer.from(await new Response(result.stream).arrayBuffer());
    },
  };
}

// Breite und Höhe aus dem SOF-Segment eines JPEG
export function jpegSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const length = buf.readUInt16BE(i + 2);
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    if (marker === 0xda || length < 2) return null;
    i += 2 + length;
  }
  return null;
}

// Nur Fotos, wie sie der Simulator macht: JPEG, 420 × 420 Pixel
export function parsePhoto(value: unknown): Buffer {
  const prefix = 'data:image/jpeg;base64,';
  if (typeof value !== 'string' || !value.startsWith(prefix) || value.length > MAX_PHOTO_BYTES * 1.4) throw new CanapeError('Das Foto fehlt oder ist zu gross.', 400, 'photo');
  const buf = Buffer.from(value.slice(prefix.length), 'base64');
  const size = jpegSize(buf);
  if (buf.length > MAX_PHOTO_BYTES || !size || size.width !== PHOTO_SIZE || size.height !== PHOTO_SIZE) throw new CanapeError('Das Foto ist ungültig.', 400, 'photo');
  return buf;
}

export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export const entryId = (owner: string, round: number, secret: string) => createHmac('sha256', secret).update(`canape-entry:${round}:${owner}`).digest('hex').slice(0, 16);
export const canapeIp = (ip: string, round: number, secret: string) => createHmac('sha256', secret).update(`canape-ip:${round}:${ip}`).digest('hex');

export function tally(state: CanapeRoundState) {
  const result: Record<string, { likes: number; nopes: number }> = {};
  const owners = new Map(state.entries.map(entry => [entry.id, entry.owner]));
  for (const [voter, votes] of Object.entries(state.votes)) {
    for (const [id, value] of Object.entries(votes)) {
      if (!owners.has(id) || owners.get(id) === voter) continue;
      const row = result[id] ||= { likes: 0, nopes: 0 };
      if (value > 0) row.likes++; else row.nopes++;
    }
  }
  return result;
}

export function ranking(state: CanapeRoundState) {
  const t = tally(state);
  return state.entries.filter(entry => !entry.hidden)
    .map(entry => ({ entry, likes: t[entry.id]?.likes ?? 0, nopes: t[entry.id]?.nopes ?? 0 }))
    .map(row => ({ ...row, score: row.likes - row.nopes }))
    .sort((a, b) => b.score - a.score || b.likes - a.likes || a.entry.ts - b.entry.ts);
}

const photoUrl = (round: number, id: string) => `/api/canape?photo=${round}-${id}`;

// Was der Browser sieht: keine Besitzer, keine IP-Hashes, keine fremden Stimmen
export function publicView(state: CanapeRoundState, hall: CanapeHall, owner: string, now = Date.now()) {
  const mine = state.votes[owner] || {};
  return {
    enabled: true,
    round: state.round,
    endsAt: canapeRoundEnd(state.round),
    now,
    entries: ranking(state).map(({ entry, likes, nopes, score }) => ({
      id: entry.id, name: entry.name, title: entry.title || '', code: entry.code, verdict: entry.verdict, setting: entry.setting, ts: entry.ts,
      likes, nopes, score, mine: entry.owner === owner, myVote: mine[entry.id] ?? null, photo: photoUrl(state.round, entry.id),
    })),
    hall: hall.winners.slice(0, 30).map(winner => ({ ...winner, photo: photoUrl(winner.round, winner.id) })),
  };
}

export async function submitEntry(store: CanapeStore, round: number, owner: string, ip: string, input: Record<string, unknown>, secret: string, now = Date.now()) {
  const photo = parsePhoto(input.photo);
  const code = typeof input.code === 'string' && input.code.length <= MAX_CODE && /^[zj][A-Za-z0-9-]+$/.test(input.code) ? input.code : '';
  if (!code) throw new CanapeError('Das Canapé fehlt.', 400, 'code');
  const setting = CANAPE_SETTINGS.includes(String(input.setting)) ? String(input.setting) : 'Apéro';
  const entry: CanapeEntry = { id: entryId(owner, round, secret), owner, ip: canapeIp(ip, round, secret), name: cleanText(input.name, 24) || 'Anonym', title: cleanText(input.title, 40),
    code, verdict: cleanText(input.verdict, 160), setting, ts: now };
  for (let attempt = 0; attempt < 5; attempt++) {
    const { state, etag } = await store.readRound(round);
    if (state.entries.some(e => e.owner === owner)) throw new CanapeError('Du hast in dieser Runde schon eingereicht.', 409, 'already');
    if (state.entries.filter(e => e.ip === entry.ip).length >= MAX_PER_IP) throw new CanapeError('Von diesem Anschluss kamen in dieser Runde schon genug Canapés.', 429, 'limit');
    if (state.entries.length >= MAX_ENTRIES) throw new CanapeError('Diese Runde ist voll.', 507, 'full');
    if (attempt === 0) await store.putPhoto(`${round}-${entry.id}`, photo);
    state.entries.push(entry);
    try { await store.writeRound(state, etag); return state; }
    catch (error) { if (!(error instanceof CanapeConflict)) throw error; }
  }
  throw new CanapeError('Gerade ist viel los. Bitte nochmals versuchen.', 503, 'busy');
}

export async function voteEntry(store: CanapeStore, round: number, owner: string, id: unknown, value: unknown) {
  if (typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id) || (value !== 1 && value !== -1)) throw new CanapeError('Ungültige Bewertung.', 400, 'vote');
  for (let attempt = 0; attempt < 5; attempt++) {
    const { state, etag } = await store.readRound(round);
    const entry = state.entries.find(e => e.id === id && !e.hidden);
    if (!entry) throw new CanapeError('Dieses Canapé gibt es in dieser Runde nicht.', 404, 'missing');
    if (entry.owner === owner) throw new CanapeError('Das eigene Canapé bewertest du nicht.', 403, 'own');
    if (state.votes[owner]?.[id] === value) return state;
    state.votes[owner] = { ...state.votes[owner], [id]: value };
    try { await store.writeRound(state, etag); return state; }
    catch (error) { if (!(error instanceof CanapeConflict)) throw error; }
  }
  throw new CanapeError('Gerade ist viel los. Bitte nochmals versuchen.', 503, 'busy');
}

// Abgelaufene Runden auswerten. Wer zuerst nach Rundenende vorbeischaut, schreibt den Sieger.
export async function settleRounds(store: CanapeStore, current: number) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { state: hall, etag } = await store.readHall();
    const open = [current - 1, current - 2, current - 3].filter(r => r >= 0 && !hall.settled.includes(r));
    if (!open.length) return hall;
    for (const r of open) {
      const { state } = await store.readRound(r);
      const [best] = ranking(state);
      if (best) {
        const { entry, likes, nopes, score } = best;
        hall.winners.push({ round: r, id: entry.id, name: entry.name, title: entry.title || '', code: entry.code, verdict: entry.verdict, setting: entry.setting, score, likes, nopes, count: ranking(state).length });
      }
      hall.settled.push(r);
    }
    hall.winners.sort((a, b) => b.round - a.round);
    hall.settled = hall.settled.sort((a, b) => b - a).slice(0, 60);
    try { await store.writeHall(hall, etag); return hall; }
    catch (error) { if (!(error instanceof CanapeConflict)) throw error; }
  }
  return (await store.readHall()).state;
}

// Moderation: blendet eine Einreichung aus
export async function hideEntry(store: CanapeStore, round: number, id: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { state, etag } = await store.readRound(round);
    const entry = state.entries.find(e => e.id === id);
    if (!entry) throw new CanapeError('Nicht gefunden.', 404, 'missing');
    entry.hidden = true;
    try { await store.writeRound(state, etag); return state; }
    catch (error) { if (!(error instanceof CanapeConflict)) throw error; }
  }
  throw new CanapeError('Gerade ist viel los. Bitte nochmals versuchen.', 503, 'busy');
}
