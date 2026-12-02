import { ALLOWED_STATUSES, safeParseTags, sanitizeTags } from '../_shared.js';

// GET /api/photos?status=current|new  — list photos from D1
// (Auth & CSRF enforced by functions/api/_middleware.js)
export async function onRequestGet(ctx) {
  const url = new URL(ctx.request.url);
  const status = url.searchParams.get('status');

  let stmt;
  if (status !== null && status !== '') {
    if (!ALLOWED_STATUSES.has(status)) {
      return Response.json({ error: 'Invalid status' }, { status: 400 });
    }
    stmt = ctx.env.DB.prepare('SELECT * FROM photos WHERE status = ? ORDER BY upload_date DESC').bind(status);
  } else {
    stmt = ctx.env.DB.prepare('SELECT * FROM photos ORDER BY upload_date DESC');
  }

  const { results } = await stmt.all();
  const photos = results.map(p => ({
    ...p,
    tags: safeParseTags(p.tags),
    landscape: !!p.landscape,
  }));
  return Response.json({ photos }, { headers: { 'Cache-Control': 'no-store' } });
}

// PATCH /api/photos  — update tags for a photo
export async function onRequestPatch(ctx) {
  let body;
  try {
    body = await ctx.request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const { id, tags } = body || {};
  if (typeof id !== 'string' || !id.trim()) {
    return Response.json({ error: 'Missing or invalid id' }, { status: 400 });
  }

  const cleanTags = sanitizeTags(tags);
  if (!cleanTags) {
    return Response.json({ error: 'Invalid tags' }, { status: 400 });
  }

  const res = await ctx.env.DB.prepare('UPDATE photos SET tags = ? WHERE id = ?')
    .bind(JSON.stringify(cleanTags), id)
    .run();

  if (!res.meta?.changes) {
    return Response.json({ error: 'Photo not found' }, { status: 404 });
  }

  return Response.json({ ok: true, tags: cleanTags });
}

// DELETE /api/photos?id=xxx  — delete from R2 (using DB-verified filename) and D1
export async function onRequestDelete(ctx) {
  const url = new URL(ctx.request.url);
  const id = url.searchParams.get('id');

  if (!id || !id.trim()) {
    return Response.json({ error: 'Missing id' }, { status: 400 });
  }

  const existing = await ctx.env.DB.prepare('SELECT filename FROM photos WHERE id = ?')
    .bind(id)
    .first();

  if (!existing) {
    return Response.json({ error: 'Photo not found' }, { status: 404 });
  }

  await Promise.all([
    ctx.env.R2.delete(existing.filename),
    ctx.env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(id).run(),
  ]);

  return Response.json({ ok: true });
}
