import { safeParseTags } from '../_shared.js';

// POST /api/refresh-gallery
// Reads every current photo (filename, tags, orientation) from D1 and writes a
// public gallery-manifest.json snapshot to R2. The frontpage reads that snapshot
// to build the gallery + camera slideshow, so this is what makes published and
// deleted photos (and tag edits) take effect on the public site.
// (Auth & CSRF enforced by functions/api/_middleware.js)
export async function onRequestPost(ctx) {
  const { results } = await ctx.env.DB
    .prepare("SELECT filename, tags, landscape FROM photos WHERE status = 'current' ORDER BY upload_date DESC")
    .all();

  const manifest = results.map(p => ({
    name: p.filename,
    landscape: !!p.landscape,
    tags: safeParseTags(p.tags),
  }));

  await ctx.env.R2.put('gallery-manifest.json', JSON.stringify(manifest), {
    httpMetadata: {
      contentType: 'application/json',
      cacheControl: 'public, max-age=60',
    },
  });

  return Response.json({ ok: true, count: manifest.length });
}
