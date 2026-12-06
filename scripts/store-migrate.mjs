// One-time copy of every object from Vercel Blob into the own store (deploy/store/README.md).
// Needs BLOB_READ_WRITE_TOKEN, WOBILLIG_STORE_URL and WOBILLIG_STORE_TOKEN, for example:
//   node --env-file=.env.local scripts/store-migrate.mjs [--dry-run]
// Overwrites what the store already holds under the same path, so run it right before switching over.
import { get, list } from '@vercel/blob';

const dry = process.argv.includes('--dry-run');
const base = process.env.WOBILLIG_STORE_URL?.replace(/\/+$/, '');
const token = process.env.WOBILLIG_STORE_TOKEN;
if (!process.env.BLOB_READ_WRITE_TOKEN || !base || !token) throw new Error('BLOB_READ_WRITE_TOKEN, WOBILLIG_STORE_URL und WOBILLIG_STORE_TOKEN sind nötig.');

let cursor, copied = 0, bytes = 0;
do {
  const page = await list({ cursor, limit: 1000 });
  for (const item of page.blobs) {
    if (dry) { console.log(`${item.pathname} ${item.size}`); copied++; bytes += item.size; continue; }
    const result = await get(item.pathname, { access: 'private', useCache: false, headers: { 'accept-encoding': 'identity' } });
    if (!result || result.statusCode !== 200) throw new Error(`Konnte ${item.pathname} nicht lesen`);
    const body = Buffer.from(await new Response(result.stream).arrayBuffer());
    const res = await fetch(`${base}/o/${item.pathname.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'PUT', body, headers: { authorization: `Bearer ${token}`, 'content-type': result.blob.contentType || 'application/octet-stream' },
    });
    if (!res.ok) throw new Error(`Store antwortete ${res.status} für ${item.pathname}`);
    copied++; bytes += body.length;
  }
  cursor = page.hasMore ? page.cursor : undefined;
} while (cursor);
console.log(`${dry ? 'Gefunden' : 'Kopiert'}: ${copied} Objekte, ${(bytes / 1024 / 1024).toFixed(1)} MB`);
