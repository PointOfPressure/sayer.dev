/* The public half of the counters.

   /api/stats returns everything and is for whoever built the site. This one is
   read by every visitor, so it gives out as little as it can: play counts, for
   pages that have enough of them to be worth showing, and a site total.

   The floor is the point. A page showing "3 plays" reads as abandoned, which
   is worse for it than showing nothing at all, so anything under the floor is
   simply absent from the response and the card stays quiet. The threshold is
   enforced here rather than in the page, so a small number never leaves the
   server in the first place.

   A play is a stay: the page open and being used thirty seconds in. Views are
   not published, because "opened the tab" is not a number worth boasting with
   and inflating it would be the easy lie.                                     */

const FLOOR = 10;              /* per page */
const TOTAL_FLOOR = 50;        /* site wide, on the homepage */
const WINDOW_DAYS = 365;

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env.STATS) { return json({ ok: false, plays: {} }, 503, 60); }

  /* This is on the path of every page load, and a cache-control header alone
     does not get a Worker response into Cloudflare's cache: without this it
     ran two aggregates against the whole table for every visitor.

     The key deliberately drops the query string, so appending ?cb=1 cannot
     walk around the cache and turn a public endpoint into a way to hammer the
     database. */
  const cache = caches.default;
  const key = new Request(new URL(request.url).origin + "/api/plays");
  const cached = await cache.match(key);
  if (cached) {
    const r = new Response(cached.body, cached);
    r.headers.set("x-cache", "hit");
    return r;
  }

  const from = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString().slice(0, 10);

  const rows = (await env.STATS.prepare(
    `SELECT path, SUM(n) AS plays
       FROM hits WHERE kind = 'stay' AND day >= ?
       GROUP BY path HAVING plays >= ?
       ORDER BY plays DESC`
  ).bind(from, FLOOR).all()).results || [];

  const total = (await env.STATS.prepare(
    "SELECT SUM(n) AS n FROM hits WHERE kind = 'stay' AND day >= ?"
  ).bind(from).first()) || { n: 0 };

  const plays = {};
  for (const r of rows) { plays[r.path] = r.plays; }

  /* the site total carries its own floor, for the same reason the per-page one
     does: a homepage announcing twelve plays is an argument against itself */
  const n = total.n || 0;

  /* five minutes at the edge: the number moves slowly and this is on the path
     of every page view */
  const res = json({ ok: true, floor: FLOOR, total: n >= TOTAL_FLOOR ? n : 0, plays }, 200, 300);
  res.headers.set("x-cache", "miss");
  context.waitUntil(cache.put(key, res.clone()));
  return res;
}

function json(o, status = 200, maxAge = 0) {
  return new Response(JSON.stringify(o), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": `public, max-age=${maxAge}`
    }
  });
}
