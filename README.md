# Orbit Dust — Photo Gallery

Personal photo gallery built with **Astro** and **Cloudflare Pages** (Pages Functions, D1, R2, and Cloudflare Image Resizing).

## Architecture

- **Frontend (`src/`)**: Static Astro pages (`/`, `/about`, `/login`, `/admin`) with self-hosted fonts and a service worker (`public/sw.js`) for bounded image caching.
- **API & Auth (`functions/`)**: Cloudflare Pages Functions with centralized auth & same-origin CSRF middleware (`functions/api/_middleware.js`), JWT (`HS256`) sessions, D1 photo metadata, and R2 object storage.
- **Manifest Snapshot (`scripts/generate-manifest.mjs`)**: Runs on `prebuild` to sync `src/photos-manifest.json` from the live R2 `gallery-manifest.json` snapshot.

## Environment Variables (Cloudflare Pages Secrets)

Configure these in Cloudflare Pages → Settings → Environment variables (or `.dev.vars` locally):

| Variable | Description |
| --- | --- |
| `JWT_SECRET` | Random high-entropy secret (≥ 32 bytes) used to sign `HS256` session cookies. |
| `AUTH_USERNAME` | Admin login username. |
| `AUTH_PASSWORD_HASH` | Password hash in `pbkdf2$sha256$<iterations>$<saltHex>$<hashHex>` format (legacy unsalted SHA-256 hex is also accepted for migration). |
| `R2_PUBLIC_URL` | Optional override for the public R2 bucket URL (default set in `wrangler.toml`). |
| `PUBLIC_R2_BASE` | Optional build-time override for the public R2 base URL. |
| `PUBLIC_SITE_BASE` | Optional build-time override for the site origin used for `/cdn-cgi/image` (defaults to `https://orbitdust.art`). |

### Generating a PBKDF2 Password Hash

Run with Node.js (≥ 22):

```bash
node -e "const c=require('crypto');const p=process.argv[1];const s=c.randomBytes(16).toString('hex');const h=c.pbkdf2Sync(p,Buffer.from(s,'hex'),100000,32,'sha256').toString('hex');console.log('pbkdf2$sha256$100000$'+s+'$'+h)" "YOUR_PASSWORD"
```

## Database Migrations (D1)

Apply schema and index migrations with Wrangler:

```bash
npx wrangler d1 migrations apply orbitdust-db --remote
```

## Security Notes

- HTTP security headers (including CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`) are configured in `public/_headers`.
- For brute-force protection on `/api/auth`, configure a Cloudflare WAF Rate Limiting rule (e.g., 10 requests / 5 minutes per IP on `POST /api/auth`).

## Commands

| Command | Action |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Start local dev server at `localhost:4321` |
| `npm run build` | Refresh manifest snapshot and build to `./dist/` |
| `npm run preview` | Preview the built site locally |
