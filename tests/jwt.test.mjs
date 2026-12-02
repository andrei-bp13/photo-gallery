import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  jwtSign,
  jwtVerify,
  parseCookies,
  sha256hex,
  timingSafeEqualBytes,
  timingSafeEqualStr,
  verifyPassword,
} from '../functions/_jwt.js';

const SECRET = 'super-secret-jwt-signing-key-at-least-32-chars';

describe('JWT signing and verification', () => {
  it('signs and verifies a valid HS256 token including UTF-8 claims', async () => {
    const exp = Math.floor(Date.now() / 1000) + 300;
    const token = await jwtSign({ sub: 'andrêi', role: 'admin', exp }, SECRET);
    const payload = await jwtVerify(token, SECRET);

    assert.equal(payload?.sub, 'andrêi');
    assert.equal(payload?.role, 'admin');
    assert.equal(payload?.exp, exp);
  });

  it('throws when signing without a secret', async () => {
    await assert.rejects(() => jwtSign({ sub: 'admin', exp: 9999999999 }, ''), /JWT_SECRET/);
  });

  it('rejects tokens signed with a different secret', async () => {
    const token = await jwtSign({ sub: 'admin', exp: Math.floor(Date.now() / 1000) + 60 }, SECRET);
    assert.equal(await jwtVerify(token, 'wrong-secret-key'), null);
  });

  it('rejects tampered payloads and malformed tokens', async () => {
    const token = await jwtSign({ sub: 'admin', exp: Math.floor(Date.now() / 1000) + 60 }, SECRET);
    const [h, , s] = token.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ sub: 'root', exp: 9999999999 })).toString('base64url');
    assert.equal(await jwtVerify(`${h}.${forgedPayload}.${s}`, SECRET), null);
    assert.equal(await jwtVerify('not.a.valid.jwt.token', SECRET), null);
    assert.equal(await jwtVerify('', SECRET), null);
    assert.equal(await jwtVerify(null, SECRET), null);
  });

  it('rejects tokens with non-HS256 alg header', async () => {
    const fakeHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const fakeBody = Buffer.from(JSON.stringify({ sub: 'admin', exp: Math.floor(Date.now() / 1000) + 60 })).toString('base64url');
    assert.equal(await jwtVerify(`${fakeHeader}.${fakeBody}.`, SECRET), null);
  });

  it('rejects tokens missing exp or with expired exp', async () => {
    const noExp = await jwtSign({ sub: 'admin' }, SECRET);
    assert.equal(await jwtVerify(noExp, SECRET), null);

    const expired = await jwtSign({ sub: 'admin', exp: Math.floor(Date.now() / 1000) - 5 }, SECRET);
    assert.equal(await jwtVerify(expired, SECRET), null);
  });
});

describe('parseCookies', () => {
  it('parses multiple cookies and preserves = in values', () => {
    const req = new Request('https://orbitdust.art/admin', {
      headers: { Cookie: 'a=1; auth_token=abc.def.ghi==; theme=dark' },
    });
    assert.deepEqual(parseCookies(req), {
      a: '1',
      auth_token: 'abc.def.ghi==',
      theme: 'dark',
    });
  });

  it('returns empty object when Cookie header is absent', () => {
    const req = new Request('https://orbitdust.art/');
    assert.deepEqual(parseCookies(req), {});
  });
});

describe('Constant-time comparisons and password verification', () => {
  it('compares byte arrays and strings in constant time', async () => {
    assert.equal(timingSafeEqualBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3])), true);
    assert.equal(timingSafeEqualBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4])), false);
    assert.equal(timingSafeEqualBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3])), false);

    assert.equal(await timingSafeEqualStr('admin', 'admin'), true);
    assert.equal(await timingSafeEqualStr('admin', 'Admin'), false);
    assert.equal(await timingSafeEqualStr('admin', 'admin2'), false);
  });

  it('verifies PBKDF2-SHA256 password hashes', async () => {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.pbkdf2Sync('MyP@ss$word!', Buffer.from(salt, 'hex'), 100000, 32, 'sha256').toString('hex');
    const stored = `pbkdf2$sha256$100000$${salt}$${derived}`;

    assert.equal(await verifyPassword('MyP@ss$word!', stored), true);
    assert.equal(await verifyPassword('wrong-password', stored), false);
  });

  it('verifies legacy SHA-256 hex password hashes', async () => {
    const legacy = await sha256hex('legacy-pass');
    assert.equal(await verifyPassword('legacy-pass', legacy), true);
    assert.equal(await verifyPassword('other-pass', legacy), false);
  });

  it('rejects malformed or out-of-range PBKDF2 hashes', async () => {
    assert.equal(await verifyPassword('pw', ''), false);
    assert.equal(await verifyPassword('pw', 'pbkdf2$sha256$5$abcd$1234'), false); // too few iterations
    assert.equal(await verifyPassword('pw', 'pbkdf2$sha256$100000$nothex$nothex'), false);
    assert.equal(await verifyPassword('pw', 'short-hex'), false);
  });
});
