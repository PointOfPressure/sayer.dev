/* Reads the counters back. Served to /stats/, which is not linked from the
   nav and not in the sitemap: the numbers are for whoever built the site, not
   a scoreboard on the front page.

     /api/stats            last 30 days
     /api/stats?days=90    a longer window                                    */

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env.STATS) { return json({ ok: false, why: "no database bound" }, 503); }

  const url = new URL(request.url);

  /* Unlisted is not the same as private, and this returns view counts for
     every page rather than the floored subset /api/plays publishes. The token
     is a Pages secret, compared in constant time so the endpoint cannot be
     used to guess it a character at a time. */
  const given = url.searchParams.get("k") || cookie(request, "sayer_stats") || "";
  if (!env.STATS_TOKEN || !same(given, env.STATS_TOKEN)) {
    return json({ ok: false, why: "unauthorised" }, 401);
  }

  const days = Math.min(365, Math.max(1, Number(url.searchParams.get("days")) || 30));
  const from = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

  const perPage = await env.STATS.prepare(
    `SELECT path,
            SUM(CASE WHEN kind = 'view' THEN n ELSE 0 END) AS views,
            SUM(CASE WHEN kind = 'stay' THEN n ELSE 0 END) AS stays
       FROM hits WHERE day >= ?
       GROUP BY path ORDER BY views DESC`
  ).bind(from).all();

  const perDay = await env.STATS.prepare(
    `SELECT day,
            SUM(CASE WHEN kind = 'view' THEN n ELSE 0 END) AS views,
            SUM(CASE WHEN kind = 'stay' THEN n ELSE 0 END) AS stays
       FROM hits WHERE day >= ?
       GROUP BY day ORDER BY day`
  ).bind(from).all();

  const rows = perPage.results || [];
  return json({
    ok: true,
    days,
    from,
    totals: {
      views: rows.reduce((t, r) => t + r.views, 0),
      stays: rows.reduce((t, r) => t + r.stays, 0),
      pages: rows.length
    },
    pages: rows,
    daily: perDay.results || []
  });
}

/* length is not secret, so comparing it up front is fine; the bytes are */
function same(a, b) {
  if (a.length !== b.length) { return false; }
  let diff = 0;
  for (let i = 0; i < a.length; i++) { diff |= a.charCodeAt(i) ^ b.charCodeAt(i); }
  return diff === 0;
}

function cookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) { return decodeURIComponent(v.join("=")); }
  }
  return "";
}

function json(o, status = 200) {
  return new Response(JSON.stringify(o), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}
