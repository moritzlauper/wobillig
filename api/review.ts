import type { IncomingMessage, ServerResponse } from 'node:http';
import priceReview from '../server/routes/price-review.js';
import mapReview from '../server/routes/map-review.js';
import communityReview from '../server/routes/community-review.js';

// The Hobby plan allows 12 functions per deployment, so the three password-protected review areas share one.
// vercel.json rewrites /output/price-review/production, /api/map-review and /api/community-review onto this file.
const routes = { price: priceReview, map: mapReview, community: communityReview };

export function reviewRoute(url = '/'): keyof typeof routes | undefined {
  const { pathname, searchParams } = new URL(url, 'http://localhost');
  const route = searchParams.get('route');
  if (route && route in routes) return route as keyof typeof routes;
  // Fallback in case the platform passes the original path instead of the rewrite destination.
  if (pathname.startsWith('/api/map-review')) return 'map';
  if (pathname.startsWith('/api/community-review')) return 'community';
  if (pathname.startsWith('/output/price-review/production') || pathname.startsWith('/api/price-review')) return 'price';
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const route = reviewRoute(req.url);
  if (!route) { res.statusCode = 404; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.end('Nicht gefunden.'); }
  return routes[route](req, res);
}
