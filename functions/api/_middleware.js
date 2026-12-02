import { isSameOriginRequest, requireAuth } from '../_shared.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isPublicRoute(pathname, method) {
  if (pathname === '/api/auth') return true;
  if (method === 'GET' && (pathname === '/api/gallery' || pathname === '/api/tags')) return true;
  return false;
}

export async function onRequest(ctx) {
  const { pathname } = new URL(ctx.request.url);
  const method = ctx.request.method.toUpperCase();

  // CSRF check on all state-changing API requests
  if (MUTATING_METHODS.has(method) && !isSameOriginRequest(ctx.request)) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }

  // Require authentication by default for all non-public API endpoints
  if (!isPublicRoute(pathname, method)) {
    const payload = await requireAuth(ctx);
    if (!payload) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    ctx.data.user = payload;
  }

  return ctx.next();
}
