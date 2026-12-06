import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The own store (deploy/store/server.mjs) behind server/blob.mjs must behave like Vercel Blob for the
// read-modify-write loops in server/*.ts: a strong ETag, a conflict error on a stale ETag and on a new
// object that already exists.
const TOKEN = 'test-token-0123456789abcdef0123456789abcdef';
let child: ChildProcess;
let dir: string;
let blob: typeof import('../server/blob.mjs');

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'wobillig-store-'));
  const port = 30000 + Math.floor(Math.random() * 20000);
  child = spawn(process.execPath, ['deploy/store/server.mjs'], { env: { ...process.env, DATA_DIR: dir, STORE_TOKEN: TOKEN, PORT: String(port) }, stdio: 'pipe' });
  await new Promise<void>((resolve, reject) => {
    child.stdout!.on('data', chunk => { if (String(chunk).includes('wobillig-store on')) resolve(); });
    child.on('exit', code => reject(new Error(`store exited with ${code}`)));
  });
  process.env.WOBILLIG_STORE_URL = `http://127.0.0.1:${port}/`;
  process.env.WOBILLIG_STORE_TOKEN = TOKEN;
  blob = await import('../server/blob.mjs');
});

afterAll(async () => {
  delete process.env.WOBILLIG_STORE_URL;
  delete process.env.WOBILLIG_STORE_TOKEN;
  child?.kill();
  await rm(dir, { recursive: true, force: true });
});

describe('own store behind server/blob.mjs', () => {
  it('reads what was written, with a strong ETag', async () => {
    expect(await blob.get('prices/test.json', { access: 'private' })).toBeNull();
    await blob.put('prices/test.json', JSON.stringify({ entries: [1] }), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: false });
    const result = await blob.get('prices/test.json', { access: 'private' });
    expect(result?.statusCode).toBe(200);
    expect(result?.blob.etag).toMatch(/^"[0-9a-f]{64}"$/);
    expect(await new Response(result!.stream).json()).toEqual({ entries: [1] });
  });

  it('refuses a stale ETag and a second new object, as Vercel Blob does', async () => {
    const first = await blob.get('categories/test.json', { access: 'private' });
    expect(first).toBeNull();
    await blob.put('categories/test.json', '{"n":1}', { access: 'private', addRandomSuffix: false, allowOverwrite: false });
    await expect(blob.put('categories/test.json', '{"n":2}', { access: 'private', addRandomSuffix: false, allowOverwrite: false })).rejects.toThrow(/already exists/i);
    const { blob: { etag } } = (await blob.get('categories/test.json', { access: 'private' }))!;
    await blob.put('categories/test.json', '{"n":3}', { access: 'private', addRandomSuffix: false, allowOverwrite: true, ifMatch: etag });
    await expect(blob.put('categories/test.json', '{"n":4}', { access: 'private', addRandomSuffix: false, allowOverwrite: true, ifMatch: etag })).rejects.toBeInstanceOf(blob.BlobPreconditionFailedError);
    expect(await new Response((await blob.get('categories/test.json', { access: 'private' }))!.stream).json()).toEqual({ n: 3 });
  });

  it('stores images and deletes them', async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    await blob.put('canape/fotos/a.jpg', jpeg, { access: 'private', contentType: 'image/jpeg', addRandomSuffix: false, allowOverwrite: true });
    const result = await blob.get('canape/fotos/a.jpg', { access: 'private' });
    expect(Buffer.from(await new Response(result!.stream).arrayBuffer())).toEqual(jpeg);
    await blob.del('canape/fotos/a.jpg');
    expect(await blob.get('canape/fotos/a.jpg', { access: 'private' })).toBeNull();
  });
});
