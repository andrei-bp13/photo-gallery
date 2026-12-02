import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_TAGS,
  getR2Base,
  sanitizeTags,
  safeParseTags,
  isSameOriginRequest,
} from '../functions/_shared.js';

describe('Tag validation and parsing', () => {
  it('accepts allowed tags and deduplicates them', () => {
    assert.deepEqual(sanitizeTags(['nature', 'animals', 'nature']), ['nature', 'animals']);
    assert.deepEqual(sanitizeTags([]), []);
    assert.deepEqual(sanitizeTags([...ALLOWED_TAGS]), [...ALLOWED_TAGS]);
  });

  it('rejects non-arrays, non-strings, and unknown tags', () => {
    assert.equal(sanitizeTags('nature'), null);
    assert.equal(sanitizeTags(null), null);
    assert.equal(sanitizeTags(['nature', 123]), null);
    assert.equal(sanitizeTags(['nature', 'not-a-tag']), null);
  });

  it('safely parses stored JSON tags without throwing on corruption', () => {
    assert.deepEqual(safeParseTags('["people","objects"]'), ['people', 'objects']);
    assert.deepEqual(safeParseTags('["people","invalid"]'), ['people']);
    assert.deepEqual(safeParseTags('not valid json'), []);
    assert.deepEqual(safeParseTags('{"a":1}'), []);
    assert.deepEqual(safeParseTags(null), []);
  });
});

describe('getR2Base', () => {
  it('strips trailing slashes from custom R2_PUBLIC_URL and falls back to default', () => {
    assert.equal(getR2Base({ R2_PUBLIC_URL: 'https://cdn.example.com///' }), 'https://cdn.example.com');
    assert.match(getR2Base({}), /^https:\/\/.+\.r2\.dev$/);
  });
});

describe('isSameOriginRequest (CSRF guard)', () => {
  it('accepts matching Origin header', () => {
    const req = new Request('https://orbitdust.art/api/photos', {
      method: 'POST',
      headers: { Origin: 'https://orbitdust.art' },
    });
    assert.equal(isSameOriginRequest(req), true);
  });

  it('rejects mismatched Origin header', () => {
    const req = new Request('https://orbitdust.art/api/photos', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(isSameOriginRequest(req), false);
  });

  it('falls back to Referer or Sec-Fetch-Site when Origin is absent', () => {
    const sameRef = new Request('https://orbitdust.art/api/photos', {
      method: 'DELETE',
      headers: { Referer: 'https://orbitdust.art/admin' },
    });
    assert.equal(isSameOriginRequest(sameRef), true);

    const crossRef = new Request('https://orbitdust.art/api/photos', {
      method: 'DELETE',
      headers: { Referer: 'https://evil.example/attack' },
    });
    assert.equal(isSameOriginRequest(crossRef), false);

    const sameSite = new Request('https://orbitdust.art/api/photos', {
      method: 'DELETE',
      headers: { 'Sec-Fetch-Site': 'same-origin' },
    });
    assert.equal(isSameOriginRequest(sameSite), true);

    const crossSite = new Request('https://orbitdust.art/api/photos', {
      method: 'DELETE',
      headers: { 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(isSameOriginRequest(crossSite), false);

    const noHeaders = new Request('https://orbitdust.art/api/photos', { method: 'DELETE' });
    assert.equal(isSameOriginRequest(noHeaders), false);
  });
});
