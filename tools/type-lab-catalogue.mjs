/* Writes assets/js/type-lab/catalogue.json: the Fontsource catalogue, cut down
   to what Type Lab needs to list a font and fetch it from jsDelivr.

     node tools/type-lab-catalogue.mjs

   Left out: icon fonts, which are pictures rather than type, and the thirteen
   fonts with no Latin subset (two emoji fonts, one of them 5.8 MB, and nine
   for Khmer, Tamil, Lao, Myanmar and historic scripts), since the effects set
   the user's own text, which is almost always Latin.

   Shape, to keep it small: one array per font,
     [id, family, category, weights, italic, variable, licence, type, subsets]
   where category, licence and subsets point into the lists at the top and
   weights is a bit mask (bit 0 = 100 ... bit 8 = 900). */
import { writeFileSync } from "fs";
import { join, dirname } from "path";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const res = await fetch("https://api.fontsource.org/v1/fonts");
if (!res.ok) { throw new Error("Fontsource said " + res.status); }
const all = await res.json();

const cats = [], lics = [], subs = [];
const idx = (list, v) => { let i = list.indexOf(v); if (i < 0) { i = list.push(v) - 1; } return i; };
const fonts = [];
let skipped = 0;
for (const f of all) {
  if (f.category === "icons" || !f.subsets.includes("latin")) { skipped++; continue; }
  let mask = 0;
  for (const w of f.weights) { if (w % 100 === 0 && w >= 100 && w <= 900) { mask |= 1 << (w / 100 - 1); } }
  if (!mask) { skipped++; continue; }
  fonts.push([f.id, f.family, idx(cats, f.category), mask, f.styles.includes("italic") ? 1 : 0, f.variable ? 1 : 0,
    idx(lics, f.license), f.type === "google" ? 0 : 1, f.subsets.map((s) => idx(subs, s))]);
}
fonts.sort((a, b) => a[1].localeCompare(b[1], "en"));
const out = { made: new Date().toISOString().slice(0, 10), source: "https://api.fontsource.org/v1/fonts",
  cdn: "https://cdn.jsdelivr.net/fontsource/fonts/", categories: cats, licences: lics, subsets: subs, fonts };
const file = join(ROOT, "assets/js/type-lab/catalogue.json");
writeFileSync(file, JSON.stringify(out));
console.log(`catalogue: ${fonts.length} fonts, ${skipped} left out, ${(JSON.stringify(out).length / 1024).toFixed(0)} kB`);
