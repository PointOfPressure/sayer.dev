/* Counts what people actually open, and what they stay for.

   First party on purpose. There is no third-party script, no cookie, no
   identifier and no IP written anywhere: a row is a day, a path and a count,
   which is the least that still answers "is anyone playing this". Nothing
   here can be joined back to a person, so there is nothing to put a consent
   banner in front of.

   Two kinds of event:
     view    the page opened
     stay    still open and interacted with after 30 seconds

   A pile of views with no stays means people arrive and leave, which is worth
   knowing and is not the same number as a pageview.                          */

const DAY = () => new Date().toISOString().slice(0, 10);

/* The counts are shown publicly, so they have to survive someone sitting on
   F5. One count per visitor, per page, per day.

   The visitor is never stored. What goes in the table is a SHA-256 of the
   address with the path, the kind and the day mixed in, truncated: it answers
   "have I already seen this exact combination today" and nothing else. The day
   is part of the input, so yesterday's digests cannot be matched against
   today's, and the rows are dropped the next day anyway. */
async function firstToday(env, ip, path, kind, day) {
  const bytes = new TextEncoder().encode(`sayer|${ip}|${path}|${kind}|${day}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const h = [...new Uint8Array(digest)].slice(0, 12)
    .map(b => b.toString(16).padStart(2, "0")).join("");

  const r = await env.STATS.prepare(
    "INSERT OR IGNORE INTO seen (h, day) VALUES (?, ?)").bind(h, day).run();
  return (r.meta && r.meta.changes) > 0;
}

/* the site is 94 known pages; anything else is noise or someone poking at it */
const OK_PATH = /^\/[a-z0-9\-/]{0,64}$/;

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.STATS) { return json({ ok: false, why: "no database bound" }, 503); }

  let body;
  try { body = await request.json(); } catch { return json({ ok: false }, 400); }

  let path = String(body.p || "").split("?")[0].split("#")[0];
  if (!path.startsWith("/")) { path = "/" + path; }
  if (path.length > 1 && !path.endsWith("/")) { path += "/"; }
  if (!OK_PATH.test(path)) { return json({ ok: false }, 400); }

  const kind = body.k === "stay" ? "stay" : "view";

  /* a headless crawler that runs scripts still should not count as a visit */
  const ua = request.headers.get("user-agent") || "";
  if (/bot|crawl|spider|headless|preview|slurp|facebookexternalhit|discordbot/i.test(ua)) {
    return json({ ok: true, counted: false });
  }

  const day = DAY();
  const ip = request.headers.get("cf-connecting-ip") || "";
  if (!await firstToday(env, ip, path, kind, day)) {
    return json({ ok: true, counted: false });
  }

  await env.STATS.prepare(
    `INSERT INTO hits (day, path, kind, n) VALUES (?, ?, ?, 1)
     ON CONFLICT (day, path, kind) DO UPDATE SET n = n + 1`
  ).bind(day, path, kind).run();

  /* yesterday's digests are dead weight; clear them out now and then rather
     than running a scheduled job for one table */
  if (Math.random() < 0.02) {
    context.waitUntil(
      env.STATS.prepare("DELETE FROM seen WHERE day < ?").bind(day).run());
  }

  return json({ ok: true, counted: true });
}

function json(o, status = 200) {
  return new Response(JSON.stringify(o), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}
