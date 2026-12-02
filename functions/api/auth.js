import { jwtSign, timingSafeEqualStr, verifyPassword } from '../_jwt.js';

const SESSION_MAX_AGE = 7 * 24 * 3600; // 7 days

export async function onRequestPost(ctx) {
  if (!ctx.env?.JWT_SECRET || !ctx.env?.AUTH_USERNAME || !ctx.env?.AUTH_PASSWORD_HASH) {
    return Response.json({ error: 'Authentication is not configured' }, { status: 500 });
  }

  let body;
  try {
    body = await ctx.request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const { username, password } = body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return Response.json({ error: 'Missing credentials' }, { status: 400 });
  }

  const [validUser, validPass] = await Promise.all([
    timingSafeEqualStr(username, ctx.env.AUTH_USERNAME),
    verifyPassword(password, ctx.env.AUTH_PASSWORD_HASH),
  ]);

  if (!validUser || !validPass) {
    await new Promise(r => setTimeout(r, 300));
    return Response.json({ error: 'Invalid credentials' }, { status: 401 });
  }

  const token = await jwtSign(
    { sub: username, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE },
    ctx.env.JWT_SECRET
  );

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Set-Cookie': `auth_token=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_MAX_AGE}`,
    },
  });
}

export async function onRequestDelete() {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Set-Cookie': 'auth_token=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0',
    },
  });
}
