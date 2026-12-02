// Shared gallery configuration and helpers used by both Astro SSR and client scripts.

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const R2_BASE = (
  env.PUBLIC_R2_BASE || 'https://pub-0d81359dcf6343cba33754dd0dad97fc.r2.dev'
).replace(/\/+$/, '');

export const SITE_BASE = (
  env.PUBLIC_SITE_BASE || 'https://orbitdust.art'
).replace(/\/+$/, '');

export const ALLOWED_TAGS = [
  'people',
  'streetart',
  'nature',
  'animals',
  'objects',
  'buildings',
] as const;

export const CF_WIDTHS = [400, 600, 900, 1280] as const;

// Portrait fills 1 of 4 columns (~25vw mobile / ~285px desktop); landscape fills 2 (~50vw / ~575px).
export const PORTRAIT_SIZES = '(max-width: 640px) 25vw, 285px';
export const LANDSCAPE_SIZES = '(max-width: 640px) 50vw, 575px';

export function r2Url(name: string): string {
  return `${R2_BASE}/${encodeURIComponent(name)}`;
}

// Cloudflare Image Resizing: orbitdust.art has Transformations enabled, so
// /cdn-cgi/image/<opts>/<source> resizes + re-encodes (AVIF/WebP via format=auto)
// on the fly and edge-caches the result.
export function cfImg(name: string, w: number): string {
  return `${SITE_BASE}/cdn-cgi/image/width=${w},quality=80,format=auto/${r2Url(name)}`;
}

export function cfSrcset(name: string): string {
  return CF_WIDTHS.map((w) => `${cfImg(name, w)} ${w}w`).join(', ');
}

export function photoLabel(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'photo';
}

export function shuffle<T>(arr: readonly T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Group into rows: a landscape photo takes the space of two portraits,
// so each row holds either 4 portraits, or 2 portraits + 1 landscape (or 2 landscapes).
export function packRows<T>(items: readonly T[], isLandscape: (item: T) => boolean): { items: T[]; cols: number }[] {
  const result: { items: T[]; cols: number }[] = [];
  let i = 0;
  let landscapeLeft = true;
  while (i < items.length) {
    const chunk: T[] = [];
    let cols = 0;
    while (i < items.length) {
      const cost = isLandscape(items[i]) ? 2 : 1;
      if (cols + cost > 4) break;
      chunk.push(items[i]);
      cols += cost;
      i++;
    }
    const ls = chunk.filter(isLandscape);
    const ps = chunk.filter((item) => !isLandscape(item));
    let arranged: T[];
    if (ls.length > 0 && ps.length > 0) {
      arranged = landscapeLeft ? [...ls, ...ps] : [...ps, ...ls];
      landscapeLeft = !landscapeLeft;
    } else {
      arranged = [...ls, ...ps];
    }
    result.push({ items: arranged, cols });
  }
  return result;
}
