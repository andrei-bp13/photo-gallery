# Orbit Dust — Photo Gallery

Personal photography portfolio and admin panel built with **Astro** and **Cloudflare Pages** (Pages Functions, D1, R2, and Cloudflare Image Resizing).

## Architecture

- **Frontend (`src/`)**
  - `/` ([src/pages/index.astro](src/pages/index.astro)): Responsive 4-column photo grid, camera LCD slideshow, animated tag filters, and fullscreen swipeable lightbox with "enhance" (2400px AVIF/WebP).
  - `/about` ([src/pages/about.astro](src/pages/about.astro)): Full-bleed about page.
  - `/login` ([src/pages/login.astro](src/pages/login.astro)): Admin login page with same-origin redirect validation.
  - `/admin` ([src/pages/admin.astro](src/pages/admin.astro)): Protected photo manager (client-side WebP conversion/resize, tagging, publish, delete, and live manifest refresh).
  - `/admin/statistics` ([src/pages/admin/statistics.astro](src/pages/admin/statistics.astro)): Protected visitor analytics dashboard with `24H`, `7 DAYS`, `1 MONTH`, `1 YEAR`, and `ALL TIME` filters, country breakdown, and 25-per-page paginated visitor log.
  - Shared UI & helpers: `src/components/BrandMark.astro`, `src/components/SiteHeader.astro`, `src/styles/fonts.css`, and `src/lib/gallery.ts`.
- **Backend (`functions/`)**
  - `functions/_middleware.js`: Logs public `GET` visits (`/` and `/about`) into D1 asynchronously via `ctx.waitUntil()` using Cloudflare's `CF-Connecting-IP` and `cf.country` metadata.
  - `functions/admin/_middleware.js`: Protects `/admin` and `/admin/*` via `HS256` JWT cookie verification.
  - `functions/api/_middleware.js`: Enforces same-origin CSRF protection on all mutating `/api/*` requests and requires authentication by default on all non-public endpoints.
  - Public APIs: `GET /api/gallery`, `GET /api/tags`, `POST|DELETE /api/auth`.
  - Admin APIs: `GET|PATCH|DELETE /api/photos`, `POST /api/publish`, `POST /api/refresh-gallery`, `GET /api/stats`.
- **Build & Caching**
  - `scripts/generate-manifest.mjs`: Runs on `prebuild` to refresh `src/photos-manifest.json` from the live R2 `gallery-manifest.json` snapshot (falls back to the committed manifest on network errors).
  - `public/sw.js`: Service worker with bounded (180-entry) cache for R2 / `/cdn-cgi/image/` WebP assets.
  - `public/_headers`: Strict CSP (`script-src 'self'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Cache-Control: no-store` on `/admin` and `/login`.

## Environment Variables & Secrets

Copy `.dev.vars.example` to `.dev.vars` for local `wrangler pages dev`, or configure these in **Cloudflare Pages → Settings → Variables and Secrets**:

| Variable | Type | Description |
| --- | --- | --- |
| `JWT_SECRET` | Secret | Random high-entropy string (≥ 32 chars) used to sign `HS256` session cookies. |
| `AUTH_USERNAME` | Secret | Admin username. |
| `AUTH_PASSWORD_HASH` | Secret | Salted PBKDF2 hash (`pbkdf2$sha256$100000$<saltHex>$<hashHex>`). Legacy SHA-256 hex is also accepted for zero-downtime migration. |
| `R2_PUBLIC_URL` | Plain text | Public R2 bucket URL (default set in `wrangler.toml`). |
| `PUBLIC_R2_BASE` | Plain text | Optional build-time override for the public R2 base URL. |
| `PUBLIC_SITE_BASE` | Plain text | Optional build-time override for the site origin used by `/cdn-cgi/image` (defaults to `https://orbitdust.art`). |

### Generating a PBKDF2 Password Hash (PowerShell)

Prompts without echoing or saving your password to shell history:

```powershell
$sec = Read-Host "Enter admin password" -AsSecureString
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
$env:ADMIN_PW = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
[System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)

@'
const crypto = require('crypto');
const salt = crypto.randomBytes(16).toString('hex');
const hash = crypto.pbkdf2Sync(process.env.ADMIN_PW, Buffer.from(salt, 'hex'), 100000, 32, 'sha256').toString('hex');
console.log(`pbkdf2$sha256$100000$${salt}$${hash}`);
'@ | node

Remove-Item Env:ADMIN_PW
```

## Database Migrations (D1)

Migrations live in `migrations/` (`0001_create_photos.sql`, `0002_indexes_and_constraints.sql`, `0003_create_visits.sql`). The one-time historical seed lives in `scripts/seed_existing.sql` so it is never re-executed automatically.

```powershell
npx wrangler d1 migrations apply orbitdust-db --remote
```

## Testing & Commands

Tests use Node's built-in test runner (`node:test`) with zero extra dependencies.

| Command | Action |
| --- | --- |
| `npm install` | Install dependencies |
| `npm test` | Run all unit tests (`tests/*.test.mjs`) |
| `npm run dev` | Start local Astro dev server at `localhost:4321` |
| `npm run build` | Refresh manifest snapshot and build to `./dist/` |
| `npm run preview` | Preview the built site locally |

## Deployment & Branches

- `master` (tracking `camera-fork/master`, `andrei-bp13/photo-gallery-camera`) is connected to Cloudflare Pages and auto-deploys on push.
- `legacy-carousel` preserves the original initial carousel/grid version (`3cadc85`).
- Recommended Cloudflare zone rule: **Security → Security rules → Rate limiting rules** on `URI Path equals /api/auth` (5 requests / 10 seconds → Block).
