import { requireAuth } from '../_shared.js';

export async function onRequest(ctx) {
  const payload = await requireAuth(ctx);

  if (!payload) {
    const loginUrl = new URL('/login', ctx.request.url);
    loginUrl.searchParams.set('next', new URL(ctx.request.url).pathname);
    return Response.redirect(loginUrl.toString(), 302);
  }

  return ctx.next();
}
