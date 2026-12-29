/* Pulls the media back out of the live site.

   Everything else here is in git or is regenerable from a script. The audio is
   neither: 9.2 GB of it, ripped once, excluded from the repo because it does
   not belong in one, and living in exactly two places. One of those is this
   disk, which has failed before. The other is the deployment, which is a
   perfectly good backup as long as something knows how to read it back.

   That is this. It rebuilds dist/asmr and dist/breakcore from what is being
   served, using the same manifests the pages use, so a rebuild on an empty
   disk needs nothing that is not either in the repo or on the internet.

     node tools/restore-media.mjs --check     what is missing, downloads nothing
     node tools/restore-media.mjs             fetch whatever is missing
     node tools/restore-media.mjs --force     fetch everything again          */
import { mkdirSync, writeFileSync, existsSync, statSync } from "fs";
import { dirname, join } from "path";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const SITE = (process.env.SITE || "https://sayer.pages.dev").replace(/\/$/, "");
const DIST = join(ROOT, "dist");
const CHECK = process.argv.includes("--check");
const FORCE = process.argv.includes("--force");
const PARALLEL = 8;

async function grab(rel) {
  const dest = join(DIST, rel);
  if (!FORCE && existsSync(dest) && statSync(dest).size > 0) { return 0; }
  if (CHECK) { return -1; }
  const r = await fetch(`${SITE}/${rel}`);
  if (!r.ok) { throw new Error(`${r.status} ${rel}`); }
  const buf = Buffer.from(await r.arrayBuffer());
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, buf);
  return buf.length;
}

/* run the queue with a fixed number in flight: nine and a half thousand
   sequential requests takes hours, and all of them at once takes the site out */
async function run(list, label) {
  let done = 0, missing = 0, bytes = 0, failed = [];
  const queue = list.slice();
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let rel = queue.pop(); rel; rel = queue.pop()) {
      try {
        const n = await grab(rel);
        if (n === -1) { missing++; } else { bytes += n; }
      } catch (e) { failed.push(e.message); }
      if (++done % 250 === 0) {
        process.stdout.write(`  ${label}: ${done}/${list.length}\r`);
      }
    }
  }));
  console.log(`  ${label}: ${list.length} files, ${missing} missing, ` +
    `${(bytes / 1073741824).toFixed(2)} GB fetched, ${failed.length} failed`);
  for (const f of failed.slice(0, 5)) { console.log(`    ! ${f}`); }
  return { missing, bytes, failed: failed.length };
}

console.log(`${CHECK ? "checking against" : "restoring from"} ${SITE}\n`);

/* ---------- the ASMR library ---------- */
const streams = await (await fetch(`${SITE}/asmr/streams.json`)).json();
mkdirSync(join(DIST, "asmr"), { recursive: true });
writeFileSync(join(DIST, "asmr/streams.json"), JSON.stringify(streams, null, 1));

const asmr = [];
for (const [slug, s] of Object.entries(streams)) {
  if (s.cover) { asmr.push(`asmr/covers/${s.cover}`); }
  for (let i = 0; i < s.parts; i++) {
    asmr.push(`asmr/parts/${slug}/a${String(i).padStart(4, "0")}`);
  }
}
console.log(`asmr: ${Object.keys(streams).length} streams, ${asmr.length} files`);
const a = await run(asmr, "asmr");

/* ---------- the breakcore mix ----------
   No manifest for this one, just numbered parts, so the end of the list is
   found by asking for the first one that is not there. */
const bc = [];
for (let i = 0; ; i++) {
  const rel = `breakcore/audio/a${String(i).padStart(3, "0")}`;
  if (existsSync(join(DIST, rel))) { bc.push(rel); continue; }
  const r = await fetch(`${SITE}/${rel}`, { method: "HEAD" });
  if (!r.ok) { break; }
  bc.push(rel);
}
for (const extra of ["breakcore/peaks.json"]) {
  if ((await fetch(`${SITE}/${extra}`, { method: "HEAD" })).ok) { bc.push(extra); }
}
console.log(`breakcore: ${bc.length} files`);
const b = await run(bc, "breakcore");

const missing = a.missing + b.missing;
console.log(CHECK
  ? `\n${missing} file(s) missing locally${missing ? "; run without --check to fetch them" : ", nothing to do"}`
  : `\n${((a.bytes + b.bytes) / 1073741824).toFixed(2)} GB restored, ${a.failed + b.failed} failed`);
