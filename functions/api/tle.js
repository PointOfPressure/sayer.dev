/* Orbits for /satellites/: the ISS, Tiangong, Hubble and the newest Starlink
   train, as two-line element sets from CelesTrak.

   CelesTrak asks that nobody fetches the same data more often than it changes,
   which is every couple of hours at most, so the answer is cached at the edge
   for four hours and every visitor in that window shares one fetch. The key
   drops the query string, so ?x=1 can't walk round the cache and turn this into
   a way to hammer CelesTrak.

   The Starlink group is the whole constellation, about 10,000 satellites and
   1.5 MB of text. Only the newest launch is kept: those satellites still fly in
   a line a few days after launch, the "train" people see. Launches are told
   apart by the international designator, year and launch number, in columns
   10 to 17 of line 1.

   Each group is fetched on its own, and CelesTrak refuses a repeat download
   of a group within two hours, so a group can be missing; the page fills any
   gap from the copy of the elements it ships with and says how old that is.
   With no ISS at all this answers 502 and the page uses that copy throughout. */

const CT = "https://celestrak.org/NORAD/elements/gp.php";
const TTL = 4 * 3600;
const KEEP = { 25544: "ISS", 48274: "Tiangong", 20580: "Hubble" };

export async function onRequestGet(context) {
  const cache = caches.default;
  const key = new Request(new URL(context.request.url).origin + "/api/tle");
  const hit = await cache.match(key);
  if (hit) {
    const r = new Response(hit.body, hit);
    r.headers.set("x-cache", "hit");
    return r;
  }
  /* each group on its own: Starlink failing shouldn't take the ISS with it */
  const [stations, hubble, starlink] = await Promise.allSettled([
    get(`${CT}?GROUP=stations&FORMAT=tle`),
    get(`${CT}?CATNR=20580&FORMAT=tle`),
    get(`${CT}?GROUP=starlink&FORMAT=tle`),
  ]);
  const text = (r) => (r.status === "fulfilled" ? r.value : "");
  const sats = pick(parse(text(stations) + "\n" + text(hubble)), parse(text(starlink)));
  if (!sats.some((s) => s.id === 25544)) {
    const why = [stations, hubble, starlink].find((r) => r.status === "rejected");
    return json({ ok: false, error: why ? String(why.reason.message || why.reason) : "no elements" }, 502, 60);
  }
  const res = json({ ok: true, source: "CelesTrak", fetched: new Date().toISOString(), sats }, 200, TTL);
  res.headers.set("x-cache", "miss");
  context.waitUntil(cache.put(key, res.clone()));
  return res;
}

async function get(url) {
  const r = await fetch(url, { headers: { "user-agent": "sayer.pages.dev satellite page" }, cf: { cacheTtl: TTL } });
  if (!r.ok) { throw new Error(`CelesTrak ${r.status}`); }
  const t = await r.text();
  if (!/^1 /m.test(t)) { throw new Error("CelesTrak sent no elements"); }
  return t;
}

/* name, line 1, line 2, for every set in the text */
function parse(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean), out = [];
  for (let i = 0; i + 2 < lines.length; i++) {
    if (lines[i + 1]?.startsWith("1 ") && lines[i + 2]?.startsWith("2 ")) {
      out.push({ name: lines[i].trim(), l1: lines[i + 1], l2: lines[i + 2] });
      i += 2;
    }
  }
  return out;
}

function pick(named, starlink) {
  const out = [];
  for (const s of named) {
    const id = +s.l1.slice(2, 7);
    if (KEEP[id] && !out.some((o) => o.id === id)) { out.push({ id, name: KEEP[id], group: KEEP[id], l1: s.l1, l2: s.l2 }); }
  }
  /* the newest launch: 2-digit year (57-99 is the 1900s), then launch number */
  const launch = (s) => {
    const y = +s.l1.slice(9, 11), n = +s.l1.slice(11, 14);
    return (y < 57 ? 2000 + y : 1900 + y) * 1000 + n;
  };
  let newest = 0;
  if (!starlink.length) { return out; }
  for (const s of starlink) { if (/^STARLINK/.test(s.name)) { newest = Math.max(newest, launch(s)); } }
  const train = starlink.filter((s) => /^STARLINK/.test(s.name) && launch(s) === newest)
    .sort((a, b) => a.l1.slice(14, 17).localeCompare(b.l1.slice(14, 17)))
    .slice(0, 40);
  const tag = `${Math.floor(newest / 1000)}-${String(newest % 1000).padStart(3, "0")}`;
  for (const s of train) { out.push({ id: +s.l1.slice(2, 7), name: s.name, group: `Starlink ${tag}`, l1: s.l1, l2: s.l2 }); }
  return out;
}

function json(o, status, maxAge) {
  return new Response(JSON.stringify(o), {
    status,
    headers: { "content-type": "application/json", "cache-control": `public, max-age=${maxAge}` },
  });
}
