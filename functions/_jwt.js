// Shared JWT & cryptographic helpers using Web Crypto API (no external deps)

const enc = new TextEncoder();
const dec = new TextDecoder();

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function b64urlEncode(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

function b64urlDecodeBytes(str) {
  let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  return base64ToBytes(b64);
}

function b64urlDecodeText(str) {
  return dec.decode(b64urlDecodeBytes(str));
}

function bytesToHex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function getKey(secret, usage) {
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage]
  );
}

export async function jwtSign(payload, secret) {
  if (!secret) throw new Error('JWT_SECRET is not configured');
  const key = await getKey(secret, 'sign');
  const header = b64urlEncode(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64urlEncode(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${header}.${body}`));
  return `${header}.${body}.${b64urlEncode(sig)}`;
}

export async function jwtVerify(token, secret) {
  if (!token || !secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(b64urlDecodeText(parts[0]));
    if (!header || header.alg !== 'HS256') return null;

    const key = await getKey(secret, 'verify');
    const sigBytes = b64urlDecodeBytes(parts[2]);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(`${parts[0]}.${parts[1]}`));
    if (!valid) return null;

    const payload = JSON.parse(b64urlDecodeText(parts[1]));
    if (!payload || typeof payload.exp !== 'number') return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(request) {
  const header = request.headers.get('Cookie') || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k) cookies[k.trim()] = v.join('=').trim();
  }
  return cookies;
}

export async function sha256bytes(str) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(str));
  return new Uint8Array(buf);
}

export async function sha256hex(str) {
  return bytesToHex(await sha256bytes(str));
}

export function timingSafeEqualBytes(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) {
    return false;
  }
  if (typeof crypto.subtle?.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(a, b);
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

// Constant-time string comparison by comparing SHA-256 digests of equal length.
export async function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const [ha, hb] = await Promise.all([sha256bytes(a), sha256bytes(b)]);
  return timingSafeEqualBytes(ha, hb);
}

// Verifies password against either:
//   1. Recommended PBKDF2 format: pbkdf2$sha256$<iterations>$<saltHex>$<hashHex>
//   2. Legacy unsalted SHA-256 hex (64 hex chars) for zero-downtime migration
export async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string' || !storedHash) {
    return false;
  }

  if (storedHash.startsWith('pbkdf2$sha256$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 5) return false;
    const iterations = Number.parseInt(parts[2], 10);
    const salt = hexToBytes(parts[3]);
    const expected = hexToBytes(parts[4]);
    if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 1000000 || !salt || !expected) {
      return false;
    }
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derived = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
        keyMaterial,
        expected.length * 8
      )
    );
    return timingSafeEqualBytes(derived, expected);
  }

  // Legacy SHA-256 hex fallback
  const expected = hexToBytes(storedHash.toLowerCase());
  if (!expected || expected.length !== 32) return false;
  const actual = await sha256bytes(password);
  return timingSafeEqualBytes(actual, expected);
}
