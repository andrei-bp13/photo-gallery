// Global Cloudflare Pages Functions middleware:
// Logs public page visits (/ and /about) into D1 asynchronously via ctx.waitUntil
// so there is zero latency impact on visitors. Obvious bots and prefetches are skipped.

import { isLikelyBot } from './_shared.js';

const TRACKED_PATHS = new Set(['/', '/about']);

export async function onRequest(ctx) {
  const response = await ctx.next();

  if (ctx.request.method !== 'GET' || response.status >= 400 || !ctx.env?.DB) {
    return response;
  }

  const purpose = (
    ctx.request.headers.get('Sec-Purpose') ||
    ctx.request.headers.get('Purpose') ||
    ''
  ).toLowerCase();
  if (purpose.includes('prefetch')) {
    return response;
  }

  if (isLikelyBot(ctx.request.headers.get('User-Agent'))) {
    return response;
  }

  const rawPath = new URL(ctx.request.url).pathname;
  const path = rawPath.replace(/\/+$/, '') || '/';
  if (!TRACKED_PATHS.has(path)) {
    return response;
  }

  const ip = ctx.request.headers.get('CF-Connecting-IP') || 'Unknown';
  const country = (
    ctx.request.cf?.country ||
    ctx.request.headers.get('CF-IPCountry') ||
    'Unknown'
  ).toUpperCase();

  ctx.waitUntil(
    ctx.env.DB
      .prepare('INSERT INTO visits (ip, country, path) VALUES (?, ?, ?)')
      .bind(ip, country, path)
      .run()
      .catch(() => {})
  );

  return response;
}
