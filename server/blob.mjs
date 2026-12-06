// Storage for the community data: the own store on the Exoscale server (deploy/store/README.md) when
// WOBILLIG_STORE_URL and WOBILLIG_STORE_TOKEN are set, otherwise Vercel Blob as before. Offers the part of
// @vercel/blob that server/*.ts and scripts/*.mjs use, with the same results and errors, so callers only
// change their import.
import * as vercel from '@vercel/blob';

export const BlobPreconditionFailedError = vercel.BlobPreconditionFailedError;

function store() {
  const url = process.env.WOBILLIG_STORE_URL;
  const token = process.env.WOBILLIG_STORE_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

const objectUrl = (base, pathname) => `${base}/o/${pathname.split('/').map(encodeURIComponent).join('/')}`;

async function request(pathname, init) {
  const own = store();
  const res = await fetch(objectUrl(own.url, pathname), { ...init, headers: { ...init.headers, authorization: `Bearer ${own.token}` }, cache: 'no-store' });
  if (res.status === 401) throw new Error('Store refused the token');
  return res;
}

export async function get(pathname, options) {
  if (!store()) return vercel.get(pathname, options);
  const res = await request(pathname, { method: 'GET', headers: {} });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Store answered ${res.status} for ${pathname}`);
  return {
    statusCode: 200,
    stream: res.body,
    headers: res.headers,
    blob: { pathname, etag: res.headers.get('etag') ?? '', contentType: res.headers.get('content-type') ?? '', size: Number(res.headers.get('content-length') ?? 0) },
  };
}

export async function put(pathname, body, options = {}) {
  if (!store()) return vercel.put(pathname, body, options);
  const headers = { 'content-type': options.contentType || 'application/octet-stream' };
  if (options.ifMatch) headers['if-match'] = options.ifMatch;
  else if (!options.allowOverwrite) headers['if-none-match'] = '*';
  const res = await request(pathname, { method: 'PUT', headers, body });
  if (res.status === 412) {
    if (options.ifMatch) throw new BlobPreconditionFailedError();
    // The message Vercel Blob uses; server/*.ts recognise a lost race on a new object by it.
    throw new Error('Vercel Blob: This blob already exists, use `allowOverwrite: true` if you want to overwrite it.');
  }
  if (!res.ok) throw new Error(`Store answered ${res.status} for ${pathname}`);
  return { pathname, url: objectUrl(store().url, pathname), downloadUrl: objectUrl(store().url, pathname), contentType: headers['content-type'], etag: res.headers.get('etag') ?? '' };
}

export async function del(pathnames, options) {
  if (!store()) return vercel.del(pathnames, options);
  for (const pathname of Array.isArray(pathnames) ? pathnames : [pathnames]) {
    const res = await request(pathname, { method: 'DELETE', headers: {} });
    if (!res.ok && res.status !== 404) throw new Error(`Store answered ${res.status} for ${pathname}`);
  }
}
