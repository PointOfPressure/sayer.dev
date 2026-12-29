/* Generates assets/icons/<slug>.svg from the tab separated source sets in this
   directory: slug, the shapes, five words for what it depicts, and why. Also
   writes docs/icons.md. One file per set so the sets stay readable. */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from "fs";
import { join, dirname } from "path";
const HERE = dirname(new URL(import.meta.url).pathname);
const ROOT = join(HERE, "../..");
const OUT = join(ROOT, "assets/icons");

const rows = [];
for (const f of readdirSync(HERE).filter(f => /^set-\d+\.txt$/.test(f)).sort()) {
  for (const line of readFileSync(join(HERE, f), "utf8").split("\n")) {
    if (!line.trim()) { continue; }
    const [slug, body, depicts, why] = line.split("\t");
    if (!slug || !body) { throw new Error("bad row in " + f + ": " + line.slice(0, 40)); }
    rows.push({ slug, body: body.trim(), depicts, why, set: f });
  }
}

/* the style is one rule, so it is asserted rather than typed on every shape */
const HEAD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"' +
  ' stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">';

const bad = [];
for (const r of rows) {
  if (/opacity="0"/.test(r.body)) { bad.push(r.slug + ": an invisible shape"); }
  if (/width="0"|height="0"|r="\.01"|r="0"/.test(r.body)) { bad.push(r.slug + ": a zero sized shape"); }
  if (/#|url\(|gradient|<text|<image/i.test(r.body)) { bad.push(r.slug + ": not monoline"); }
  /* the rule that matters for crispness: where a stroked edge lands. Absolute
     move and line coordinates in a path, and the box of every rect and the
     centre of every circle, sit on the quarter unit and inside the 24 box.
     Radii and the control points of a curve are free: a filled dot has no
     edge to align, and a bezier's handles never touch the ink. */
  const check = (v, what) => {
    if (Math.abs(v * 4 - Math.round(v * 4)) > 1e-9) { bad.push(r.slug + ": " + what + " " + v + " is off the quarter unit"); }
    if (v < -0.5 || v > 24.5) { bad.push(r.slug + ": " + what + " " + v + " is outside the box"); }
  };
  for (const m of r.body.matchAll(/\b(x|y|width|height|cx|cy)="(-?[\d.]+)"/g)) { check(parseFloat(m[2]), m[1]); }
  for (const d of r.body.matchAll(/\sd="([^"]+)"/g)) {
    for (const seg of d[1].matchAll(/([MLHV])\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?/g)) {
      check(parseFloat(seg[2]), "path");
      if (seg[3] !== undefined) { check(parseFloat(seg[3]), "path"); }
    }
  }
}
const seen = new Map();
for (const r of rows) {
  /* two icons share a silhouette when their shapes normalise to the same
     string: numbers rounded, order of the shapes ignored, colour dropped */
  const norm = r.body.replace(/\s+/g, " ").replace(/fill="currentColor" stroke="none"/g, "F")
    .replace(/-?\d+(\.\d+)?/g, n => String(Math.round(parseFloat(n) * 2) / 2))
    .split(/(?=<)/).map(s => s.trim()).sort().join("");
  if (seen.has(norm)) { bad.push(r.slug + " and " + seen.get(norm) + " draw the same shape"); }
  seen.set(norm, r.slug);
}
const dupSlug = rows.map(r => r.slug).filter((s, i, a) => a.indexOf(s) !== i);
for (const s of dupSlug) { bad.push(s + " is listed twice"); }
if (bad.length) { console.error(bad.join("\n")); process.exit(1); }

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
let bytes = 0;
for (const r of rows) {
  const svg = HEAD + r.body + "</svg>\n";
  bytes += svg.length;
  writeFileSync(join(OUT, r.slug + ".svg"), svg);
}
const doc = ["# The icons", "",
  "One icon per page, plus the section icons the homepage tiles use. Monoline,",
  "24 unit grid, 1.5 unit stroke, round caps and joins, `currentColor`, solid",
  "only where a dot or a filled cell is the metaphor. Sources are the tab",
  "separated sets in `tools/icons/`; `node tools/icons/build-icons.mjs` writes",
  "`assets/icons/` and this table, and refuses to write anything off the",
  "quarter unit or any two that normalise to the same shape.", "",
  "| slug | depicts | why |", "|---|---|---|"];
for (const r of rows) { doc.push(`| ${r.slug} | ${r.depicts} | ${r.why} |`); }
mkdirSync(join(ROOT, "docs"), { recursive: true });
writeFileSync(join(ROOT, "docs/icons.md"), doc.join("\n") + "\n");
console.log(`icons   : ${rows.length} written, ${bytes} bytes on disk`);
