// Object store for wobillig on the own server, replacing Vercel Blob (deploy/store/README.md).
// Files live under DATA_DIR. GET returns a strong ETag (SHA-256 of the content); PUT honours If-Match and
// If-None-Match: *, so the read-modify-write loops in server/*.ts keep their conflict detection.
// Node only, no dependencies. One process: writes to the same path are serialised in memory.
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const DATA_DIR = process.env.DATA_DIR || '/data';
const TOKEN = process.env.STORE_TOKEN || '';
const PORT = Number(process.env.PORT || 3000);
const MAX_BYTES = 25 * 1024 * 1024;
const TYPES = { json: 'application/json', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', txt: 'text/plain' };

if (TOKEN.length < 32) throw new Error('STORE_TOKEN must be set (at least 32 characters)');
const want = Buffer.from(`Bearer ${TOKEN}`);
const authorised = header => { const have = Buffer.from(header || ''); return have.length === want.length && timingSafeEqual(have, want); };
const etagOf = body => `"${createHash('sha256').update(body).digest('hex')}"`;
const locks = new Map();
async function locked(path, task) {
  const before = locks.get(path) || Promise.resolve();
  const run = before.then(task, task);
  const tail = run.catch(() => undefined);
  locks.set(path, tail);
  try { return await run; } finally { if (locks.get(path) === tail) locks.delete(path); }
}
async function current(file) {
  try { return await readFile(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function body(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', chunk => { size += chunk.length; if (size > MAX_BYTES) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(chunk); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

createServer(async (req, res) => {
  const send = (status, payload = '', headers = {}) => { res.writeHead(status, { 'cache-control': 'no-store', ...headers }); res.end(payload); };
  try {
    const url = new URL(req.url, 'http://store');
    if (url.pathname === '/health') return send(200, 'ok');
    if (!authorised(req.headers.authorization)) return send(401);
    if (!url.pathname.startsWith('/o/')) return send(404);
    const path = decodeURIComponent(url.pathname.slice(3));
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/.test(path) || path.split('/').some(part => part === '..')) return send(400);
    const file = join(DATA_DIR, path);
    const type = TYPES[path.split('.').pop()?.toLowerCase()] || 'application/octet-stream';

    if (req.method === 'GET' || req.method === 'HEAD') {
      const data = await current(file);
      if (!data) return send(404);
      res.writeHead(200, { 'content-type': type, 'content-length': data.length, etag: etagOf(data), 'cache-control': 'no-store' });
      return res.end(req.method === 'HEAD' ? undefined : data);
    }
    if (req.method === 'PUT') {
      const data = await body(req);
      return await locked(path, async () => {
        const old = await current(file);
        const ifMatch = req.headers['if-match'];
        if (req.headers['if-none-match'] === '*' && old) return send(412);
        if (ifMatch && (!old || etagOf(old) !== ifMatch)) return send(412);
        await mkdir(dirname(file), { recursive: true });
        const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
        await writeFile(temp, data);
        await rename(temp, file);
        return send(200, '', { etag: etagOf(data) });
      });
    }
    if (req.method === 'DELETE') {
      await locked(path, () => rm(file, { force: true }));
      return send(204);
    }
    return send(405);
  } catch (error) {
    if (!res.headersSent) send(error.status || 500);
    if (!error.status) console.error(error);
  }
}).listen(PORT, () => console.log(`wobillig-store on ${PORT}, data in ${DATA_DIR}`));
