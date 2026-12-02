// GET /api/stats?range=24h|7d|1m|1y|all&limit=200&offset=0
// Admin-only (auth & CSRF enforced by functions/api/_middleware.js).

const RANGE_CLAUSES = {
  '24h': "WHERE visited_at >= datetime('now', '-1 day')",
  '7d':  "WHERE visited_at >= datetime('now', '-7 days')",
  '1m':  "WHERE visited_at >= datetime('now', '-1 month')",
  '1y':  "WHERE visited_at >= datetime('now', '-1 year')",
  'all': '',
};

export async function onRequestGet(ctx) {
  const url = new URL(ctx.request.url);
  const range = url.searchParams.get('range') || 'all';
  if (!(range in RANGE_CLAUSES)) {
    return Response.json({ error: 'Invalid range' }, { status: 400 });
  }

  const rawLimit = Number.parseInt(url.searchParams.get('limit') || '200', 10);
  const rawOffset = Number.parseInt(url.searchParams.get('offset') || '0', 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 1000) : 200;
  const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0;

  const where = RANGE_CLAUSES[range];

  try {
    const [summary, countryRes, visitsRes] = await Promise.all([
      ctx.env.DB
        .prepare(`SELECT COUNT(*) AS totalVisits, COUNT(DISTINCT ip) AS uniqueVisitors, COUNT(DISTINCT country) AS countriesCount FROM visits ${where}`)
        .first(),
      ctx.env.DB
        .prepare(`SELECT country, COUNT(*) AS visits, COUNT(DISTINCT ip) AS unique_ips FROM visits ${where} GROUP BY country ORDER BY visits DESC`)
        .all(),
      ctx.env.DB
        .prepare(`SELECT id, ip, country, path, visited_at FROM visits ${where} ORDER BY visited_at DESC LIMIT ? OFFSET ?`)
        .bind(limit, offset)
        .all(),
    ]);

    const totalVisits = Number(summary?.totalVisits || 0);
    const uniqueVisitors = Number(summary?.uniqueVisitors || 0);
    const countriesCount = Number(summary?.countriesCount || 0);
    const visits = visitsRes.results || [];

    return Response.json(
      {
        range,
        totalVisits,
        uniqueVisitors,
        countriesCount,
        byCountry: countryRes.results || [],
        visits,
        offset,
        limit,
        hasMore: offset + visits.length < totalVisits,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    const msg = String(err?.message || err);
    if (msg.includes('no such table')) {
      return Response.json(
        {
          tableMissing: true,
          range,
          totalVisits: 0,
          uniqueVisitors: 0,
          countriesCount: 0,
          byCountry: [],
          visits: [],
          offset: 0,
          limit,
          hasMore: false,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return Response.json({ error: 'Failed to load statistics' }, { status: 500 });
  }
}
