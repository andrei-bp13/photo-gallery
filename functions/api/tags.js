import { safeParseTags } from '../_shared.js';

// GET /api/tags
// Public, no auth. Returns just { filename, tags } for every current photo so the
// frontpage can drive its tag filter for logged-out visitors too.
export async function onRequestGet(ctx) {
  const { results } = await ctx.env.DB
    .prepare("SELECT filename, tags FROM photos WHERE status = 'current'")
    .all();

  const photos = results.map(p => ({
    filename: p.filename,
    tags: safeParseTags(p.tags),
  }));

  return Response.json({ photos }, {
    headers: { 'Cache-Control': 'public, max-age=60' },
  });
}
