import { getR2Base, sanitizeTags } from '../_shared.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

function isWebpBytes(bytes) {
  if (bytes.length < 12) return false;
  // RIFF....WEBP
  return (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  );
}

// POST /api/publish
// Accepts multipart/form-data:
//   file      — WebP blob (already converted + resized by the browser)
//   filename  — desired filename (e.g. "myphoto.webp")
//   landscape — "true" or "false"
//   tags      — optional JSON array of allowed tags
// (Auth & CSRF enforced by functions/api/_middleware.js)
export async function onRequestPost(ctx) {
  let formData;
  try {
    formData = await ctx.request.formData();
  } catch {
    return Response.json({ error: 'Invalid form data' }, { status: 400 });
  }

  const file = formData.get('file');
  const rawFilename = formData.get('filename');
  const landscape = formData.get('landscape') === 'true';
  const rawTags = formData.get('tags');

  if (!(file instanceof Blob) || typeof rawFilename !== 'string' || !rawFilename.trim()) {
    return Response.json({ error: 'Missing file or filename' }, { status: 400 });
  }
  if (file.size === 0) {
    return Response.json({ error: 'Empty file' }, { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return Response.json({ error: `File exceeds ${MAX_FILE_BYTES / (1024 * 1024)} MB limit` }, { status: 413 });
  }
  if (!file.type.includes('webp')) {
    return Response.json({ error: `File must be WebP (got ${file.type || 'unknown'})` }, { status: 415 });
  }

  let tags = [];
  if (typeof rawTags === 'string' && rawTags.trim()) {
    try {
      const parsed = JSON.parse(rawTags);
      const clean = sanitizeTags(parsed);
      if (!clean) return Response.json({ error: 'Invalid tags' }, { status: 400 });
      tags = clean;
    } catch {
      return Response.json({ error: 'Invalid tags JSON' }, { status: 400 });
    }
  }

  // Verify actual WebP magic bytes before storing
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (!isWebpBytes(bytes)) {
    return Response.json({ error: 'File content is not a valid WebP image' }, { status: 415 });
  }

  // Sanitise filename: strip path separators, leading dots, and disallowed chars; ensure .webp
  const stripped = rawFilename
    .replace(/[/\\]/g, '')
    .replace(/[^a-zA-Z0-9._\- ]/g, '')
    .replace(/^\.+/, '')
    .trim();
  const baseName = (stripped.replace(/\.[^.]+$/, '') || `photo-${Date.now()}`).replace(/\.+$/, '');
  const finalName = `${baseName}.webp`;

  // Prevent silently overwriting an existing R2 object / duplicating a D1 row
  const duplicate = await ctx.env.DB.prepare('SELECT id FROM photos WHERE LOWER(filename) = LOWER(?)')
    .bind(finalName)
    .first();
  if (duplicate) {
    return Response.json({ error: `A photo named "${finalName}" already exists` }, { status: 409 });
  }

  const r2Base = getR2Base(ctx.env);
  const url = `${r2Base}/${encodeURIComponent(finalName)}`;
  const id = crypto.randomUUID();

  // Upload the single full-size WebP to R2. Responsive variants are produced on
  // the fly by Cloudflare Image Resizing (/cdn-cgi/image), so no thumbnail.
  await ctx.env.R2.put(finalName, buf, {
    httpMetadata: { contentType: 'image/webp' },
  });

  // Save to D1 (clean up R2 object if D1 insert fails)
  try {
    await ctx.env.DB.prepare(
      'INSERT INTO photos (id, filename, url, tags, landscape, status) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(id, finalName, url, JSON.stringify(tags), landscape ? 1 : 0, 'current').run();
  } catch (err) {
    await ctx.env.R2.delete(finalName).catch(() => {});
    throw err;
  }

  return Response.json({
    ok: true,
    photo: { id, filename: finalName, url, tags, landscape, status: 'current' },
  });
}
