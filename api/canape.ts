import type { IncomingMessage, ServerResponse } from 'node:http';
import { browserIdentity } from '../server/browser-identity.js';
import { authorizedMapReviewer } from '../server/map-review.js';
import { CanapeError, canapeRound, canapeStore, hideEntry, publicView, settleRounds, submitEntry, voteEntry } from '../server/canape-contest.js';

const limits = new Map<string, { count: number; until: number }>();
// Instanzlokaler Schutz. Einreichungen sind zusätzlich pro Person und Anschluss und Runde begrenzt.
function allowed(ip: string): boolean {
  const now = Date.now();
  for (const [key, limit] of limits) if (limit.until <= now) limits.delete(key);
  const limit = limits.get(ip) || { count: 0, until: now + 60000 };
  if (limit.count >= 40 || (!limits.has(ip) && limits.size >= 1000)) return false;
  limit.count++;
  limits.set(ip, limit);
  return true;
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const reply = (status: number, body: unknown) => { res.statusCode = status; res.end(JSON.stringify(body)); };
  if (!['GET', 'POST', 'DELETE'].includes(req.method || '')) { res.setHeader('Allow', 'GET, POST, DELETE'); return reply(405, {}); }
  try {
    if (req.headers['sec-fetch-site'] === 'cross-site') return reply(403, {});
    const secret = process.env.BLOB_READ_WRITE_TOKEN;
    if (!secret) return reply(req.method === 'GET' ? 200 : 503, { enabled: false });
    const params = new URL(req.url || '/', 'http://localhost').searchParams;
    const store = canapeStore();
    const round = canapeRound();

    // Fotos: privat gespeichert, hier ausgeliefert. Eine Einreichung ändert sich nie, darf also lange im Cache bleiben.
    const photo = params.get('photo');
    if (req.method === 'GET' && photo) {
      if (!/^\d{1,5}-[a-f0-9]{16}$/.test(photo)) return reply(400, {});
      const jpeg = await store.getPhoto(photo);
      if (!jpeg) return reply(404, {});
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
      return res.end(jpeg);
    }

    if (req.method === 'DELETE') {
      if (!authorizedMapReviewer(req.headers.authorization)) { res.setHeader('WWW-Authenticate', 'Basic realm="wobillig"'); return reply(401, {}); }
      const r = Number(params.get('round')), id = params.get('entry') || '';
      if (!Number.isInteger(r) || r < 0 || !/^[a-f0-9]{16}$/.test(id)) return reply(400, {});
      await hideEntry(store, r, id);
      return reply(200, { hidden: id });
    }

    const owner = browserIdentity(req, res, secret);
    if (req.method === 'GET') {
      const hall = await settleRounds(store, round).catch(async () => (await store.readHall()).state);
      const { state } = await store.readRound(round);
      return reply(200, publicView(state, hall, owner));
    }

    const origin = req.headers.origin;
    if (typeof origin !== 'string' || new URL(origin).host !== req.headers.host) return reply(403, {});
    if (!req.headers['content-type']?.startsWith('application/json')) return reply(415, {});
    // Der Notschalter für Community-Beiträge pausiert auch den Wettbewerb.
    if (process.env.COMMUNITY_WRITES_PAUSED === 'true') return reply(503, { code: 'paused' });
    const ip = String(req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress || 'unknown');
    if (!allowed(ip)) { res.setHeader('Retry-After', '60'); return reply(429, { code: 'rate' }); }
    let body = req.body;
    if (body === undefined) {
      const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of req) {
        size += Buffer.byteLength(chunk);
        if (size > 300_000) return reply(413, { code: 'size' });
        chunks.push(Buffer.from(chunk));
      }
      body = Buffer.concat(chunks).toString('utf8');
    }
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return reply(400, {}); } }
    const input = body as Record<string, unknown> | null;
    if (!input || typeof input !== 'object') return reply(400, {});
    const state = input.action === 'submit' ? await submitEntry(store, round, owner, ip, input, secret)
      : input.action === 'vote' ? await voteEntry(store, round, owner, input.entry, input.value)
        : null;
    if (!state) return reply(400, {});
    const { state: hall } = await store.readHall();
    return reply(200, publicView(state, hall, owner));
  } catch (error) {
    if (error instanceof CanapeError) return reply(error.status, { error: error.message, code: error.code });
    return reply(503, {});
  }
}
