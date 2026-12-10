import { beforeEach, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { emptyCategoryCounts } from '../src/categories';

const mocks = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), record: vi.fn(), usage: vi.fn() }));
vi.mock('../server/usage-events.js', async importOriginal => ({
  ...await importOriginal<typeof import('../server/usage-events')>(),
  usageStore: () => ({}),
  recordUsage: mocks.usage,
}));
vi.mock('../server/category-popularity.js', async importOriginal => ({
  ...await importOriginal<typeof import('../server/category-popularity')>(),
  categoryStore: () => ({ read: mocks.read, write: mocks.write }),
  recordCategoryClick: mocks.record,
}));
import handler from '../api/categories';

const browser = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
async function request(method: string, body?: unknown, headers: Record<string, string> = {}, chunks?: string[]) {
  const req = Object.assign(Readable.from(chunks || []), { method, url: '/api/categories', body,
    headers: { host: 'example.org', origin: 'https://example.org', 'content-type': 'application/json', 'user-agent': browser, ...headers }, socket: { remoteAddress: '127.0.0.1' } }) as unknown as IncomingMessage;
  let data: any;
  const res = { statusCode: 0, setHeader: vi.fn(), end: (text: string) => { data = JSON.parse(text); } } as unknown as ServerResponse;
  await handler(req, res);
  return { status: res.statusCode, data };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'test-secret');
  mocks.read.mockResolvedValue({ state: { days: {}, visitorDay: 'today', visitors: { private: ['coffee'] } } });
  mocks.record.mockResolvedValue({ coffee: 0, beer: 0, pizza: 0, kebab: 1 });
});
it('returns only aggregate counts and never visitor identifiers', async () => {
  expect((await request('GET')).data).toEqual({ counts: emptyCategoryCounts() });
});
it('rejects foreign requests, invalid categories, methods and large bodies before recording', async () => {
  expect((await request('POST', { category: 'kebab' }, { origin: 'https://other.org' })).status).toBe(403);
  expect((await request('POST', { category: 'kebab' }, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect((await request('POST', { category: 'fake' })).status).toBe(400);
  expect((await request('POST', '{invalid')).status).toBe(400);
  expect((await request('POST', {}, { 'content-type': 'text/plain' })).status).toBe(415);
  expect((await request('POST', undefined, {}, [' '.repeat(8193)])).status).toBe(413);
  expect((await request('POST', { category: 'beer', padding: 'x'.repeat(600) })).status).toBe(413);
  expect((await request('DELETE')).status).toBe(405);
  expect(mocks.record).not.toHaveBeenCalled();
});
it('accepts all category clicks with a private daily hash, including streamed bodies', async () => {
  const result = await request('POST', undefined, {}, ['{"category":"kebab"}']);
  expect(result.status).toBe(200);
  expect(mocks.record.mock.calls[0][1]).toBe('kebab');
  expect(mocks.record.mock.calls[0][2]).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(result.data)).not.toContain('127.0.0.1');
  expect((await request('POST', { category: 'apartments' })).status).toBe(200);
  expect(mocks.record.mock.calls[1][1]).toBe('apartments');
});
it('fails gracefully when shared storage is unavailable', async () => {
  mocks.read.mockRejectedValue(new Error('offline'));
  expect((await request('GET')).status).toBe(503);
});
it('records a batch of usage events without touching the category counts', async () => {
  const events = [{ name: 'smart_search_applied', data: { search: 'beer · cheap', city: 'zurich' } }];
  expect((await request('POST', { events })).status).toBe(200);
  expect(mocks.usage).toHaveBeenCalledWith({}, events);
  expect(mocks.record).not.toHaveBeenCalled();
  expect((await request('POST', { events: [{ name: 'page_url', data: {} }] })).status).toBe(400);
  expect((await request('POST', { events }, { origin: 'https://evil.example' })).status).toBe(403);
  expect(mocks.usage).toHaveBeenCalledTimes(1);
});
it('answers crawlers and scripts without counting them', async () => {
  const events = [{ name: 'category_changed', data: { category: 'beer', city: 'zurich' } }];
  for (const agent of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36', 'python-requests/2.32.3', '']) {
    expect((await request('POST', { events }, { 'user-agent': agent })).status).toBe(200);
    const click = await request('POST', { category: 'beer' }, { 'user-agent': agent });
    expect(click.status).toBe(200);
    expect(click.data.counts).toBeDefined();
  }
  expect(mocks.usage).not.toHaveBeenCalled();
  expect(mocks.record).not.toHaveBeenCalled();
});
