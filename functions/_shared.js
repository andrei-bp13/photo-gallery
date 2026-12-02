// Shared backend constants, validation, and auth/CSRF helpers

import { jwtVerify, parseCookies } from './_jwt.js';

export const ALLOWED_TAGS = ['people', 'streetart', 'nature', 'animals', 'objects', 'buildings'];
export const ALLOWED_TAG_SET = new Set(ALLOWED_TAGS);
export const ALLOWED_STATUSES = new Set(['current', 'new']);

const DEFAULT_R2_BASE = 'https://pub-0d81359dcf6343cba33754dd0dad97fc.r2.dev';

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
