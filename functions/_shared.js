// Shared backend constants, validation, bot detection, and auth/CSRF helpers

import { jwtVerify, parseCookies } from './_jwt.js';
import { ALLOWED_TAGS, DEFAULT_R2_BASE } from '../shared/constants.js';

export { ALLOWED_TAGS };
export const ALLOWED_TAG_SET = new Set(ALLOWED_TAGS);
export const ALLOWED_STATUSES = new Set(['current', 'new']);

const BOT_UA_PATTERN = /bot|crawl|spider|slurp|bingpreview|mediapartners|facebookexternalhit|twitterbot|whatsapp|telegrambot|discordbot|linkedinbot|pinterest|curl|wget|python-requests|go-http-client|headlesschrome|lighthouse|uptimerobot|pingdom|datadog|statuscake|ahrefs|semrush|mj12bot|dotbot|petalbot|yandex|baiduspider|duckduckbot|applebot|bytespider|gptbot|claudebot/i;

export function isLikelyBot(userAgent) {
  if (!userAgent || typeof userAgent !== 'string' || !userAgent.trim()) return true;
  return BOT_UA_PATTERN.test(userAgent);
}

export function getR2Base(env) {
  return (env?.R2_PUBLIC_URL || DEFAULT_R2_BASE).replace(/\/+$/, '');
}

export function sanitizeTags(tags) {
  if (!Array.isArray(tags)) return null;
  const out = [];
  const seen = new Set();
  for (const t of tags) {
    if (typeof t !== 'string') return null;
    if (!ALLOWED_TAG_SET.has(t)) return null;
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

export function safeParseTags(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(t => typeof t === 'string' && ALLOWED_TAG_SET.has(t));
  } catch {
    return [];
  }
}

export async function requireAuth(ctx) {
  const cookies = parseCookies(ctx.request);
  const token = cookies['auth_token'];
  if (!token || !ctx.env?.JWT_SECRET) return null;
  return jwtVerify(token, ctx.env.JWT_SECRET);
}

// Verify same-origin for mutating requests to mitigate CSRF.
export function isSameOriginRequest(request) {
  const reqOrigin = new URL(request.url).origin;
  const origin = request.headers.get('Origin');
  if (origin) {
    return origin === reqOrigin;
  }
  const referer = request.headers.get('Referer');
  if (referer) {
    try {
      return new URL(referer).origin === reqOrigin;
    } catch {
      return false;
    }
  }
  const secFetchSite = request.headers.get('Sec-Fetch-Site');
  if (secFetchSite) {
    return secFetchSite === 'same-origin' || secFetchSite === 'none';
  }
  return false;
}
