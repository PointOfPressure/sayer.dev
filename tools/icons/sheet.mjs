/* The review sheet. Writes src/pages/icons.html, every icon at 16, 24 and 48
   on the site's ground, grouped the way the homepage groups the site, and
   tmp/icons/sheet.html, which tools/icons/shot.mjs turns into a PNG that can
   be sent to a phone. Reads a finished build's search.json for the grouping,
   so the sheet and the homepage cannot disagree about where a page belongs. */
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "fs";
import { join, dirname } from "path";
const HERE = dirname(new URL(import.meta.url).pathname);
const ROOT = join(HERE, "../..");
const BUILD = join(ROOT, process.argv[2] || ".iconbuild");

const search = JSON.parse(readFileSync(join(BUILD, "search.json"), "utf8"));
const tiles = JSON.parse(readFileSync(join(BUILD, "tiles.json"), "utf8"));
const icons = {};
for (const f of readdirSync(join(ROOT, "assets/icons")).filter(f => f.endsWith(".svg"))) {
  icons[f.slice(0, -4)] = readFileSync(join(ROOT, "assets/icons", f), "utf8")
    .replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").trim();
}
const table = {};
for (const line of readFileSync(join(ROOT, "docs/icons.md"), "utf8").split("\n")) {
  const m = /^\| ([a-z0-9-]+) \| ([^|]+) \|/.exec(line);
  if (m) { table[m[1]] = m[2].trim(); }
}

/* every page under the first tile it belongs to, the way the phone homepage
   files it; the section icons and the index pages go last, on their own */
const placed = new Set();
const groups = [];
for (const t of tiles) {
  if (t.id === "all") { continue; }
  const of = search.filter(e => (e.tiles || []).includes(t.id) && e.kind !== "site")
    .map(e => e.url.replace(/^\/|\/$/g, "")).filter(s => icons[s] && !placed.has(s));
  of.forEach(s => placed.add(s));
  if (of.length) { groups.push([t.label, of]); }
}
const rest = search.filter(e => e.kind !== "site").map(e => e.url.replace(/^\/|\/$/g, ""))
  .filter(s => icons[s] && !placed.has(s));
rest.forEach(s => placed.add(s));
if (rest.length) { groups.push(["Everything else", rest]); }
const sections = Object.keys(icons).filter(s => !placed.has(s)).sort();
if (sections.length) { groups.push(["Sections and indexes", sections]); }
const total = groups.reduce((n, g) => n + g[1].length, 0);

const sprite = '<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">' +
  Object.keys(icons).sort().map(s => `<symbol id="pi-${s}" viewBox="0 0 24 24" fill="none"` +
    ` stroke="currentColor">${icons[s]}</symbol>`).join("") +
  "</svg>";
const use = s => `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#pi-${s}"></use></svg>`;

/* ---------- the page on the site ---------- */
const rows = groups.map(([name, of]) => `    <section class="ish-sec">
      <h2>${name} <i>${of.length}</i></h2>
      <div class="ish-grid">
${of.map(s => `        <div class="ish"><div class="ish-sizes"><span class="s16">${use(s)}</span>` +
  `<span class="s24">${use(s)}</span><span class="s48">${use(s)}</span></div>` +
  `<b>${s}</b><i>${table[s] || ""}</i></div>`).join("\n")}
      </div>
    </section>`).join("\n\n");

const CSS = `
      .ish-sec { margin-top: 40px; }
      .ish-sec h2 { margin: 0 0 14px; font-size: 12px; font-weight: 600; letter-spacing: .14em;
        text-transform: uppercase; color: var(--text-3); }
      .ish-sec h2 i { font-style: normal; margin-left: 8px; color: var(--text-3); opacity: .6; }
      .ish-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
      .ish { padding: 14px 12px 12px; border-radius: 14px; background-color: rgba(255,255,255,.04);
        border: 1px solid rgba(255,255,255,.08); }
      .ish-sizes { display: flex; align-items: flex-end; gap: 12px; min-height: 50px; }
      .ish svg { display: block; stroke-width: 1.5; stroke-linecap: round;
        stroke-linejoin: round; overflow: visible; color: var(--text-1); }
      .ish .s16 svg { width: 16px; height: 16px; }
      .ish .s24 svg { width: 24px; height: 24px; }
      .ish .s48 svg { width: 48px; height: 48px; }
      .ish b { display: block; margin-top: 12px; font-size: 12.5px; font-weight: 570;
        letter-spacing: -.01em; color: var(--text-1); word-break: break-word; }
      .ish i { display: block; margin-top: 3px; font-size: 11px; font-style: normal;
        line-height: 1.45; color: var(--text-3); }
`;
writeFileSync(join(ROOT, "src/pages/icons.html"), `<!--
title: Icons · sayer
desc: Every page icon on the site at three sizes.
scripts: <meta name="robots" content="noindex, nofollow" />
-->
    <style>${CSS}    </style>
    <header class="page-head">
      <h1>Icons</h1>
      <p class="lede">Every icon, at 16, 24 and 48, in the order the homepage
        files them.</p>
      <div class="count">${total} of them</div>
    </header>

${rows}
`);

/* ---------- the contact sheet ---------- */
mkdirSync(join(ROOT, "tmp/icons"), { recursive: true });
const cells = groups.flatMap(([name, of]) =>
  [`<div class="hd">${name}</div>`].concat(of.map(s =>
    `<figure>${use(s)}<figcaption>${s}</figcaption></figure>`)));
writeFileSync(join(ROOT, "tmp/icons/sheet.html"), `<!doctype html><meta charset="utf-8">
<style>
  body { margin: 0; padding: 28px 24px 32px; background: #000; color: #f5f5f7;
    font: 400 13px/1.4 -apple-system, "Segoe UI", system-ui, sans-serif; width: 900px; }
  h1 { margin: 0 0 4px; font-size: 19px; font-weight: 600; letter-spacing: -.02em; }
  h1 span { color: #6e6e73; font-weight: 400; }
  .g { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; margin-top: 18px; }
  .hd { grid-column: 1 / -1; margin: 14px 0 2px; font-size: 10.5px; font-weight: 600;
    letter-spacing: .16em; text-transform: uppercase; color: #6e6e73; }
  figure { margin: 0; padding: 14px 8px 10px; border-radius: 12px; text-align: center;
    background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.08); }
  figure svg { width: 48px; height: 48px; stroke-width: 1.5;
    stroke-linecap: round; stroke-linejoin: round; overflow: visible; }
  figcaption { margin-top: 9px; font-size: 10.5px; color: #a1a1a6; word-break: break-word; }
</style>
${sprite}
<h1>sayer page icons <span>${total}</span></h1>
<div class="g">${cells.join("")}</div>
`);
console.log(`sheet   : ${total} icons, ${groups.length} groups, src/pages/icons.html and tmp/icons/sheet.html`);
