import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('Security headers & CSP compliance', () => {
  it('defines baseline security headers and strict script-src in public/_headers', () => {
    const headers = fs.readFileSync(path.join(ROOT, 'public/_headers'), 'utf8');
    assert.match(headers, /X-Content-Type-Options:\s*nosniff/);
    assert.match(headers, /X-Frame-Options:\s*DENY/);
    assert.match(headers, /Referrer-Policy:/);
    assert.match(headers, /Content-Security-Policy:/);
    assert.match(headers, /script-src 'self';/);
    assert.match(headers, /connect-src 'self' https:\/\/pub-0d81359dcf6343cba33754dd0dad97fc\.r2\.dev/);
    assert.match(headers, /\/admin[\s\S]*Cache-Control:\s*no-store/);
  });

  it('built HTML pages contain zero inline scripts and zero inline event handlers', () => {
    const distDir = path.join(ROOT, 'dist');
    if (!fs.existsSync(distDir)) return; // skip if dist/ has not been built yet

    const htmlFiles = [
      'dist/index.html',
      'dist/about/index.html',
      'dist/login/index.html',
      'dist/admin/index.html',
      'dist/admin/statistics/index.html',
    ];

    for (const rel of htmlFiles) {
      const full = path.join(ROOT, rel);
      assert.ok(fs.existsSync(full), `Expected built file ${rel} to exist`);
      const html = fs.readFileSync(full, 'utf8');
      const inlineScripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/gi)];
      const inlineHandlers = [...html.matchAll(/\son[a-z]+\s*=/gi)];
      assert.equal(inlineScripts.length, 0, `${rel} contains inline <script>`);
      assert.equal(inlineHandlers.length, 0, `${rel} contains inline event handler`);
    }
  });
});
