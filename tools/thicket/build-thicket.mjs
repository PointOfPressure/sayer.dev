/* Thicket: builds and proves the element graph.

   Three tab separated sources in this directory, because a graph of six
   hundred nodes is only maintainable if a human can read a diff of it:

     elements.txt   id, name, group, note        one line per element
     recipes.txt    a + b = c                    one line per recipe
     icons.txt      id, shapes                   one drawing per element

   Writes src/data/thicket-recipes.json, which is the graph the page plays,
   and assets/img/thicket.svg, which is every drawing in one sprite so the
   page fetches once instead of six hundred times.

   It refuses to write anything it cannot prove: an element nobody can reach
   from the four bases, a recipe naming something that does not exist, a
   drawing off the quarter unit, two drawings with the same silhouette. Run
   it and read the report; the numbers in docs and in the page's own readout
   come from here and nowhere else. */
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { join, dirname } from "path";

const HERE = dirname(new URL(import.meta.url).pathname);
const ROOT = join(HERE, "../..");
const BASES = ["water", "earth", "fire", "air"];
const GROUPS = ["earth", "water", "air", "fire", "life", "plant", "beast",
                "food", "craft", "tool", "place", "culture", "science", "space"];

const bad = [];
const fail = m => bad.push(m);
const lines = f => readFileSync(join(HERE, f), "utf8").split("\n")
  .map((t, i) => ({ t: t.replace(/\r$/, ""), n: i + 1 }))
  .filter(l => l.t.trim() && !l.t.startsWith("#"));

/* ---------- elements ---------- */
const el = new Map();
for (const { t, n } of lines("elements.txt")) {
  const [id, name, group, note] = t.split("\t");
  if (!id || !name || !group || !note) { fail(`elements.txt:${n}: needs id, name, group and note`); continue; }
  if (!/^[a-z][a-z0-9-]*$/.test(id)) { fail(`elements.txt:${n}: ${id} is not a slug`); continue; }
  if (el.has(id)) { fail(`elements.txt:${n}: ${id} is listed twice`); continue; }
  if (!GROUPS.includes(group)) { fail(`elements.txt:${n}: ${id} is in no group called ${group}`); }
  /* the site's copy rules, enforced rather than remembered */
  if (/[-–—]/.test(note.replace(/(?<=[a-z])-(?=[a-z])/g, ""))) { fail(`elements.txt:${n}: ${id} has a dash in its note`); }
  if (/!/.test(note)) { fail(`elements.txt:${n}: ${id} has an exclamation mark`); }
  if (note.length > 150) { fail(`elements.txt:${n}: ${id} note is ${note.length} characters, cap is 150`); }
  if (!/[.?]$/.test(note)) { fail(`elements.txt:${n}: ${id} note does not end in a full stop`); }
  el.set(id, { id, name, group, note });
}
for (const b of BASES) { if (!el.has(b)) { fail(`the base ${b} is not an element`); } }

/* ---------- recipes ---------- */
const rec = [];
const pairs = new Map();
for (const { t, n } of lines("recipes.txt")) {
  const m = /^([a-z0-9-]+)\s*\+\s*([a-z0-9-]+)\s*=\s*([a-z0-9-]+)$/.exec(t.trim());
  if (!m) { fail(`recipes.txt:${n}: not "a + b = c": ${t.trim().slice(0, 50)}`); continue; }
  const [, a, b, c] = m;
  for (const id of [a, b, c]) { if (!el.has(id)) { fail(`recipes.txt:${n}: ${id} is not an element`); } }
  if (c === a || c === b) { fail(`recipes.txt:${n}: ${c} is made of itself`); continue; }
  if (BASES.includes(c)) { fail(`recipes.txt:${n}: ${c} is a base and cannot be made`); continue; }
  const key = [a, b].sort().join("+");
  if (pairs.has(key)) { fail(`recipes.txt:${n}: ${a} + ${b} already makes ${pairs.get(key)}`); continue; }
  pairs.set(key, c);
  rec.push([a, b, c]);
}
if (bad.length) { console.error(bad.join("\n")); process.exit(1); }

/* ---------- reachability ----------
   A breadth first walk from the four bases. An element enters the frontier
   the first time both halves of one of its recipes are already in hand,
   which is exactly what a player can do, so the depth it lands at is the
   number of steps a player must take to hold it. */
const have = new Set(BASES);
const depth = new Map(BASES.map(b => [b, 0]));
const madeBy = new Map();
let step = 0, grew = true;
while (grew) {
  grew = false; step++;
  const next = [];
  for (const [a, b, c] of rec) {
    if (have.has(c) || !have.has(a) || !have.has(b)) { continue; }
    next.push([c, [a, b]]);
  }
  for (const [c, from] of next) {
    if (have.has(c)) { continue; }
    have.add(c); depth.set(c, step); madeBy.set(c, from); grew = true;
  }
}
const orphans = [...el.keys()].filter(id => !have.has(id));
const uncooked = [...el.keys()].filter(id => !BASES.includes(id) && !rec.some(r => r[2] === id));
for (const id of uncooked) { fail(`${id} has no recipe at all`); }
for (const id of orphans) { if (!uncooked.includes(id)) { fail(`${id} has recipes but none a player can ever reach`); } }

/* an element nothing is made from: the leaves of the thicket */
const used = new Set(rec.flatMap(r => [r[0], r[1]]));
const finals = [...el.keys()].filter(id => !used.has(id));

/* ---------- icons ---------- */
const HEAD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"' +
  ' stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">';
const art = new Map();
for (const { t, n } of lines("icons.txt")) {
  const [id, body] = t.split("\t");
  if (!id || !body) { fail(`icons.txt:${n}: needs an id and shapes`); continue; }
  if (!el.has(id)) { fail(`icons.txt:${n}: ${id} is not an element`); continue; }
  if (art.has(id)) { fail(`icons.txt:${n}: ${id} is drawn twice`); continue; }
  const b = body.trim();
  if (/#|url\(|gradient|<text|<image/i.test(b)) { fail(`icons.txt:${n}: ${id} is not monoline`); }
  if (/opacity="0"|width="0"|height="0"|r="0"/.test(b)) { fail(`icons.txt:${n}: ${id} has an invisible shape`); }
  /* the same rule the page icons keep: every edge lands on the quarter unit
     and inside the 24 box, so nothing is blurred at 16 pixels */
  const check = (v, what) => {
    if (Math.abs(v * 4 - Math.round(v * 4)) > 1e-9) { fail(`icons.txt:${n}: ${id} ${what} ${v} is off the quarter unit`); }
    if (v < -0.5 || v > 24.5) { fail(`icons.txt:${n}: ${id} ${what} ${v} is outside the box`); }
  };
  for (const m of b.matchAll(/\b(x|y|width|height|cx|cy)="(-?[\d.]+)"/g)) { check(parseFloat(m[2]), m[1]); }
  for (const d of b.matchAll(/\sd="([^"]+)"/g)) {
    for (const seg of d[1].matchAll(/([MLHV])\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?/g)) {
      check(parseFloat(seg[2]), "path");
      if (seg[3] !== undefined) { check(parseFloat(seg[3]), "path"); }
    }
  }
  art.set(id, b);
}
for (const id of el.keys()) { if (!art.has(id)) { fail(`${id} has no drawing`); } }

/* two drawings are the same drawing when they normalise to the same string:
   numbers rounded, shapes sorted, fills reduced to a letter */
const seen = new Map();
for (const [id, b] of art) {
  const norm = b.replace(/\s+/g, " ").replace(/fill="currentColor" stroke="none"/g, "F")
    .replace(/-?\d+(\.\d+)?/g, x => String(Math.round(parseFloat(x) * 2) / 2))
    .split(/(?=<)/).map(s => s.trim()).sort().join("");
  if (seen.has(norm)) { fail(`${id} and ${seen.get(norm)} draw the same shape`); }
  seen.set(norm, id);
}
if (bad.length) { const shown = process.env.THICKET_ALL ? bad : bad.slice(0, 60); console.error(shown.join("\n")); if (bad.length > shown.length) { console.error(`...and ${bad.length - shown.length} more`); } process.exit(1); }

/* ---------- write ---------- */
const byId = {};
for (const id of [...el.keys()].sort()) {
  const e = el.get(id);
  byId[id] = { name: e.name, group: e.group, note: e.note, depth: depth.get(id) };
  if (!used.has(id)) { byId[id].final = 1; }
}
mkdirSync(join(ROOT, "src/data"), { recursive: true });
writeFileSync(join(ROOT, "src/data/thicket-recipes.json"), JSON.stringify({
  bases: BASES,
  groups: GROUPS,
  elements: byId,
  /* sorted so the file is stable and a diff is a diff */
  recipes: rec.map(([a, b, c]) => [a, b, c].join("")).length ? rec.map(r => [r[0], r[1], r[2]])
    .sort((x, y) => (x[0] + x[1]).localeCompare(y[0] + y[1])) : []
}, null, 0) + "\n");

const sprite = '<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">' +
  [...art.keys()].sort().map(id => `<symbol id="th-${id}" viewBox="0 0 24 24" fill="none" stroke="currentColor">${art.get(id)}</symbol>`).join("") +
  "</svg>\n";
mkdirSync(join(ROOT, "assets/img"), { recursive: true });
writeFileSync(join(ROOT, "assets/img/thicket.svg"), sprite);

/* one drawing on its own, for anything that wants a file rather than a symbol */
if (process.argv.includes("--one")) {
  const id = process.argv[process.argv.indexOf("--one") + 1];
  console.log(HEAD + art.get(id) + "</svg>");
}

/* ---------- the copy has to agree with the graph ----------
   The page and the catalogue both say the number out loud, in words. Add
   thirty elements and those two sentences become a lie that nothing else in
   the build would notice, so they are checked here against the count that
   was just proved. */
const WORDS = (n) => {
  const ones = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  const under = (v) => v < 20 ? ones[v] : tens[Math.floor(v / 10)] + (v % 10 ? " " + ones[v % 10] : "");
  if (n < 100) { return under(n); }
  return ones[Math.floor(n / 100)] + " hundred" + (n % 100 ? " and " + under(n % 100) : "");
};
const said = WORDS(el.size);
const copy = [["src/games/thicket.html", "the page"], ["src/data/manifest.json", "the catalogue"]];
for (const [f, what] of copy) {
  let text = "";
  try { text = readFileSync(join(ROOT, f), "utf8"); } catch (e) { fail(f + " is not there"); continue; }
  if (f.endsWith(".json")) {
    const row = JSON.parse(text).games.find(g => g.url === "thicket.html");
    text = row ? row.desc : "";
    if (!row) { fail("thicket is not in the catalogue"); continue; }
  }
  if (text.indexOf(said) < 0) { fail(what + " does not say \"" + said + "\", which is how many there now are"); }
}
if (bad.length) { console.error(bad.join("\n")); process.exit(1); }

/* ---------- the report ---------- */
const hist = {};
for (const d of depth.values()) { hist[d] = (hist[d] || 0) + 1; }
const deepest = Math.max(...depth.values());
const perGroup = {};
for (const e of el.values()) { perGroup[e.group] = (perGroup[e.group] || 0) + 1; }
const ing = {};
for (const [a, b] of rec) { ing[a] = (ing[a] || 0) + 1; ing[b] = (ing[b] || 0) + 1; }
const busiest = Object.entries(ing).sort((x, y) => y[1] - x[1]).slice(0, 5);
console.log(`thicket : ${el.size} elements, ${rec.length} recipes, ${BASES.length} bases`);
console.log(`          reachable ${have.size}/${el.size}, orphans ${orphans.length}, deepest ${deepest} steps`);
console.log(`          depth ` + Object.keys(hist).sort((a, b) => a - b).map(d => `${d}:${hist[d]}`).join(" "));
console.log(`          finals ${finals.length}, branching ${(rec.length * 2 / el.size).toFixed(2)} uses per element`);
console.log(`          busiest ` + busiest.map(([k, v]) => `${k}:${v}`).join(" "));
console.log(`          groups ` + GROUPS.map(g => `${g}:${perGroup[g] || 0}`).join(" "));
console.log(`          wrote src/data/thicket-recipes.json and assets/img/thicket.svg (${sprite.length} bytes)`);
