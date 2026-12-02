import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { jwtSign } from '../functions/_jwt.js';
import { onRequest as globalMiddleware } from '../functions/_middleware.js';
import { onRequest as apiMiddleware } from '../functions/api/_middleware.js';
import { onRequest as adminMiddleware } from '../functions/admin/_middleware.js';
import { onRequestPost as authPost, onRequestDelete as authDelete } from '../functions/api/auth.js';
import { onRequestGet as photosGet, onRequestPatch as photosPatch, onRequestDelete as photosDelete } from '../functions/api/photos.js';
import { onRequestPost as publishPost } from '../functions/api/publish.js';
import { onRequestPost as refreshPost } from '../functions/api/refresh-gallery.js';
import { onRequestGet as galleryGet } from '../functions/api/gallery.js';
import { onRequestGet as tagsGet } from '../functions/api/tags.js';
import { onRequestGet as statsGet } from '../functions/api/stats.js';

const JWT_SECRET = 'test-secret-for-api-suite-at-least-32-chars';

// Minimal valid RIFF....WEBP header bytes for upload validation tests
function makeWebpBlob(extraBytes = 16, type = 'image/webp') {
  const bytes = new Uint8Array(12 + extraBytes);
  // "RIFF"
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  // "WEBP"
  bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  return new Blob([bytes], { type });
}

function makePbkdf2Hash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, Buffer.from(salt, 'hex'), 100000, 32, 'sha256').toString('hex');
  return `pbkdf2$sha256$100000$${salt}$${hash}`;
}

function makeMockR2() {
  const store = new Map();
  return {
    store,
    async put(key, value, opts) {
      store.set(key, { body: value, opts });
    },
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      return { body: entry.body };
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

function makeMockDB(handlers = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async all() {
          calls.push({ op: 'all', sql, bound });
          if (handlers.all) return handlers.all(sql, bound);
          return { results: [] };
        },
        async first() {
          calls.push({ op: 'first', sql, bound });
          if (handlers.first) return handlers.first(sql, bound);
          return null;
        },
        async run() {
          calls.push({ op: 'run', sql, bound });
          if (handlers.run) return handlers.run(sql, bound);
          return { meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };
}

async function makeAuthCookie() {
  const token = await jwtSign({ sub: 'admin', exp: Math.floor(Date.now() / 1000) + 3600 }, JWT_SECRET);
  return `auth_token=${token}`;
}

describe('API & Admin middlewares', () => {
  it('blocks unauthenticated requests to protected /api/* routes', async () => {
    const req = new Request('https://orbitdust.art/api/photos');
    const res = await apiMiddleware({
      request: req,
      env: { JWT_SECRET },
      data: {},
      next: async () => Response.json({ ok: true }),
    });
    assert.equal(res.status, 401);
  });

  it('allows public GET routes (/api/gallery, /api/tags) without auth', async () => {
    for (const path of ['/api/gallery', '/api/tags']) {
      const res = await apiMiddleware({
        request: new Request(`https://orbitdust.art${path}`),
        env: { JWT_SECRET },
        data: {},
        next: async () => Response.json({ ok: true }),
      });
      assert.equal(res.status, 200);
    }
  });

  it('blocks cross-origin mutating API requests with 403', async () => {
    const cookie = await makeAuthCookie();
    const res = await apiMiddleware({
      request: new Request('https://orbitdust.art/api/photos', {
        method: 'DELETE',
        headers: { Cookie: cookie, Origin: 'https://evil.example' },
      }),
      env: { JWT_SECRET },
      data: {},
      next: async () => Response.json({ ok: true }),
    });
    assert.equal(res.status, 403);
  });

  it('passes authenticated same-origin mutating API requests', async () => {
    const cookie = await makeAuthCookie();
    const data = {};
    const res = await apiMiddleware({
      request: new Request('https://orbitdust.art/api/photos', {
        method: 'PATCH',
        headers: { Cookie: cookie, Origin: 'https://orbitdust.art' },
      }),
      env: { JWT_SECRET },
      data,
      next: async () => Response.json({ ok: true }),
    });
    assert.equal(res.status, 200);
    assert.equal(data.user?.sub, 'admin');
  });

  it('redirects unauthenticated /admin and /admin/statistics to /login?next=...', async () => {
    const res = await adminMiddleware({
      request: new Request('https://orbitdust.art/admin/statistics'),
      env: { JWT_SECRET },
      next: async () => new Response('ok'),
    });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('Location'), 'https://orbitdust.art/login?next=%2Fadmin%2Fstatistics');
  });
});

describe('Global visit tracking middleware', () => {
  const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

  it('logs public GET / and /about visits asynchronously via waitUntil', async () => {
    const DB = makeMockDB();
    const pending = [];
    const req = new Request('https://orbitdust.art/', {
      headers: { 'CF-Connecting-IP': '203.0.113.10', 'CF-IPCountry': 'ro', 'User-Agent': BROWSER_UA },
    });
    const res = await globalMiddleware({
      request: req,
      env: { DB },
      waitUntil: (p) => pending.push(p),
      next: async () => new Response('ok', { status: 200 }),
    });
    assert.equal(res.status, 200);
    await Promise.all(pending);

    assert.equal(DB.calls.length, 1);
    assert.deepEqual(DB.calls[0].bound, ['203.0.113.10', 'RO', '/']);
  });

  it('does not log /admin, /api/*, prefetches, bots, or 404 responses', async () => {
    const DB = makeMockDB();
    const pending = [];
    const cases = [
      { url: 'https://orbitdust.art/admin', headers: { 'User-Agent': BROWSER_UA }, status: 200 },
      { url: 'https://orbitdust.art/api/gallery', headers: { 'User-Agent': BROWSER_UA }, status: 200 },
      { url: 'https://orbitdust.art/', headers: { 'User-Agent': BROWSER_UA, 'Sec-Purpose': 'prefetch' }, status: 200 },
      { url: 'https://orbitdust.art/', headers: { 'User-Agent': 'Googlebot/2.1' }, status: 200 },
      { url: 'https://orbitdust.art/', headers: { 'User-Agent': BROWSER_UA }, status: 404 },
    ];
    for (const c of cases) {
      await globalMiddleware({
        request: new Request(c.url, { headers: c.headers }),
        env: { DB },
        waitUntil: (p) => pending.push(p),
        next: async () => new Response('x', { status: c.status }),
      });
    }
    await Promise.all(pending);
    assert.equal(DB.calls.length, 0);
  });
});

describe('POST & DELETE /api/auth', () => {
  it('fails closed when auth env vars are missing', async () => {
    const res = await authPost({
      request: new Request('https://orbitdust.art/api/auth', {
        method: 'POST',
        body: JSON.stringify({ username: 'a', password: 'b' }),
      }),
      env: {},
    });
    assert.equal(res.status, 500);
  });

  it('sets HttpOnly, Secure, SameSite=Strict cookie on valid login and clears on DELETE', async () => {
    const env = {
      JWT_SECRET,
      AUTH_USERNAME: 'admin',
      AUTH_PASSWORD_HASH: makePbkdf2Hash('correct-horse'),
    };
    const res = await authPost({
      request: new Request('https://orbitdust.art/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'correct-horse' }),
      }),
      env,
    });
    assert.equal(res.status, 200);
    const setCookie = res.headers.get('Set-Cookie') || '';
    assert.match(setCookie, /^auth_token=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /Secure/);
    assert.match(setCookie, /SameSite=Strict/);

    const del = await authDelete();
    assert.equal(del.status, 200);
    assert.match(del.headers.get('Set-Cookie') || '', /Max-Age=0/);
  });
});

describe('/api/photos', () => {
  it('rejects invalid status query values', async () => {
    const DB = makeMockDB();
    const res = await photosGet({
      request: new Request('https://orbitdust.art/api/photos?status=deleted'),
      env: { DB },
    });
    assert.equal(res.status, 400);
  });

  it('validates tags on PATCH and returns 404 when photo is missing', async () => {
    const DB = makeMockDB({ run: () => ({ meta: { changes: 0 } }) });
    const bad = await photosPatch({
      request: new Request('https://orbitdust.art/api/photos', {
        method: 'PATCH',
        body: JSON.stringify({ id: 'p1', tags: ['not-allowed'] }),
      }),
      env: { DB },
    });
    assert.equal(bad.status, 400);

    const notFound = await photosPatch({
      request: new Request('https://orbitdust.art/api/photos', {
        method: 'PATCH',
        body: JSON.stringify({ id: 'missing', tags: ['nature'] }),
      }),
      env: { DB },
    });
    assert.equal(notFound.status, 404);
  });

  it('deletes the DB-verified filename from R2 and ignores client-supplied filename', async () => {
    const R2 = makeMockR2();
    await R2.put('real-photo.webp', 'data');
    await R2.put('gallery-manifest.json', '[]');

    const DB = makeMockDB({
      first: () => ({ filename: 'real-photo.webp' }),
    });

    const res = await photosDelete({
      request: new Request('https://orbitdust.art/api/photos?id=p1&filename=gallery-manifest.json', {
        method: 'DELETE',
      }),
      env: { DB, R2 },
    });
    assert.equal(res.status, 200);
    assert.equal(R2.store.has('real-photo.webp'), false);
    assert.equal(R2.store.has('gallery-manifest.json'), true);
  });
});

describe('POST /api/publish', () => {
  it('rejects spoofed MIME type with non-WebP magic bytes', async () => {
    const fd = new FormData();
    fd.append('file', new Blob(['not-a-webp-image-bytes'], { type: 'image/webp' }), 'fake.webp');
    fd.append('filename', 'fake.webp');

    const res = await publishPost({
      request: new Request('https://orbitdust.art/api/publish', { method: 'POST', body: fd }),
      env: { DB: makeMockDB(), R2: makeMockR2() },
    });
    assert.equal(res.status, 415);
  });

  it('rejects duplicate filenames with 409', async () => {
    const fd = new FormData();
    fd.append('file', makeWebpBlob(), 'dup.webp');
    fd.append('filename', 'dup.webp');

    const DB = makeMockDB({ first: () => ({ id: 'existing-id' }) });
    const res = await publishPost({
      request: new Request('https://orbitdust.art/api/publish', { method: 'POST', body: fd }),
      env: { DB, R2: makeMockR2() },
    });
    assert.equal(res.status, 409);
  });

  it('uploads valid WebP, stores sanitized tags, and returns photo metadata', async () => {
    const fd = new FormData();
    fd.append('file', makeWebpBlob(), '../my photo.webp');
    fd.append('filename', '../my photo.webp');
    fd.append('landscape', 'true');
    fd.append('tags', JSON.stringify(['nature', 'animals', 'nature']));

    const R2 = makeMockR2();
    const DB = makeMockDB({ first: () => null });

    const res = await publishPost({
      request: new Request('https://orbitdust.art/api/publish', { method: 'POST', body: fd }),
      env: { DB, R2, R2_PUBLIC_URL: 'https://cdn.example.com' },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.photo.filename, 'my photo.webp');
    assert.equal(data.photo.url, 'https://cdn.example.com/my%20photo.webp');
    assert.deepEqual(data.photo.tags, ['nature', 'animals']);
    assert.equal(R2.store.has('my photo.webp'), true);
  });
});

describe('/api/refresh-gallery, /api/gallery, and /api/tags', () => {
  it('writes manifest to R2 and serves it via /api/gallery', async () => {
    const R2 = makeMockR2();
    const DB = makeMockDB({
      all: () => ({
        results: [
          { filename: 'a.webp', tags: '["nature"]', landscape: 1 },
          { filename: 'b.webp', tags: 'corrupt-json', landscape: 0 },
        ],
      }),
    });

    const emptyRes = await galleryGet({ env: { R2 } });
    assert.deepEqual(await emptyRes.json(), []);

    const refRes = await refreshPost({ env: { DB, R2 } });
    assert.deepEqual(await refRes.json(), { ok: true, count: 2 });

    const liveRes = await galleryGet({ env: { R2 } });
    assert.deepEqual(await liveRes.json(), [
      { name: 'a.webp', landscape: true, tags: ['nature'] },
      { name: 'b.webp', landscape: false, tags: [] },
    ]);

    const tagsRes = await tagsGet({ env: { DB } });
    assert.deepEqual(await tagsRes.json(), {
      photos: [
        { filename: 'a.webp', tags: ['nature'] },
        { filename: 'b.webp', tags: [] },
      ],
    });
  });
});

describe('GET /api/stats', () => {
  it('rejects invalid range parameter', async () => {
    const res = await statsGet({
      request: new Request('https://orbitdust.art/api/stats?range=10y'),
      env: { DB: makeMockDB() },
    });
    assert.equal(res.status, 400);
  });

  it('returns summary, country breakdown, and pagination metadata', async () => {
    const DB = makeMockDB({
      first: () => ({ totalVisits: 30, uniqueVisitors: 12, countriesCount: 2 }),
      all: (sql) => {
        if (sql.includes('GROUP BY country')) {
          return { results: [{ country: 'RO', visits: 20, unique_ips: 8 }] };
        }
        return {
          results: Array.from({ length: 25 }, (_, i) => ({
            id: i + 1,
            ip: '203.0.113.1',
            country: 'RO',
            path: '/',
            visited_at: '2026-12-02 10:00:00',
          })),
        };
      },
    });

    const res = await statsGet({
      request: new Request('https://orbitdust.art/api/stats?range=7d&limit=25&offset=0'),
      env: { DB },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.range, '7d');
    assert.equal(data.totalVisits, 30);
    assert.equal(data.uniqueVisitors, 12);
    assert.equal(data.visits.length, 25);
    assert.equal(data.hasMore, true);
  });

  it('returns tableMissing gracefully if visits migration has not been applied', async () => {
    const DB = makeMockDB({
      first: () => { throw new Error('D1_ERROR: no such table: visits'); },
    });
    const res = await statsGet({
      request: new Request('https://orbitdust.art/api/stats?range=all'),
      env: { DB },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.tableMissing, true);
    assert.equal(data.totalVisits, 0);
  });
});
