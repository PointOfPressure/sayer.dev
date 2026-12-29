/* Type Lab: every font the page can use, and the loading behind them.

   Three kinds of font:
   - the 31 Picks, bundled with the site at one weight each, so they work offline;
   - the rest of the Fontsource catalogue (catalogue.json, made by
     tools/type-lab-catalogue.mjs), fetched from jsDelivr on demand;
   - the user's own: a dropped file, or one installed on the machine.

   A "face" is one font at one weight and style. Each loaded face gets its own
   family name, so the canvas can ask for it by name without the browser
   swapping in a synthetic bold. */

export const CDN = "https://cdn.jsdelivr.net/fontsource/fonts/";

/* the Picks: id, the bundled weight, and the kind of type it is */
const PICKS = [
  ["inter", 800, "Sans"], ["montserrat", 900, "Sans"], ["archivo-black", 400, "Sans"],
  ["anton", 400, "Condensed"], ["bebas-neue", 400, "Condensed"], ["oswald", 700, "Condensed"],
  ["roboto-slab", 800, "Slab"], ["alfa-slab-one", 400, "Slab"],
  ["playfair-display", 900, "Serif"], ["abril-fatface", 400, "Serif"], ["cinzel", 700, "Serif"], ["eb-garamond", 500, "Serif"],
  ["pacifico", 400, "Script"], ["lobster", 400, "Script"], ["great-vibes", 400, "Script"],
  ["caveat", 700, "Handwriting"], ["permanent-marker", 400, "Handwriting"],
  ["unifrakturmaguntia", 400, "Blackletter"], ["pirata-one", 400, "Blackletter"],
  ["press-start-2p", 400, "Pixel"], ["silkscreen", 400, "Pixel"], ["vt323", 400, "Pixel"],
  ["fredoka", 600, "Rounded"], ["nunito", 900, "Rounded"],
  ["bangers", 400, "Comic"], ["luckiest-guy", 400, "Comic"], ["comic-neue", 700, "Comic"],
  ["jetbrains-mono", 800, "Monospace"],
  ["monoton", 400, "Display"], ["orbitron", 900, "Display"], ["bungee", 400, "Display"]
];
const PICK_W = new Map(PICKS.map(([id, w]) => [id, w]));

/* chip -> catalogue category. Compare lists everything; Effects opens on
   "Logo": the Picks, then every display face, the ones made to be looked
   at rather than read, with the text faces a chip away. */
export const CATS = [["all", "All"], ["picks", "Picks"], ["sans-serif", "Sans"], ["serif", "Serif"], ["display", "Display"], ["handwriting", "Handwriting"], ["monospace", "Mono"]];
export const FX_CATS = [["logo", "Logo"], ["picks", "Picks"], ["display", "Display"], ["handwriting", "Handwriting"], ["sans-serif", "Sans"], ["serif", "Serif"], ["monospace", "Mono"], ["all", "All"]];

const KIND = { "sans-serif": "Sans", serif: "Serif", display: "Display", handwriting: "Handwriting", monospace: "Mono", other: "Other" };

/* ---------- the list of fonts ---------- */
export const all = [];          /* every font, Picks first in their own order, then A to Z */
const byId = new Map();
export const yours = [];        /* dropped and installed fonts, newest first */

function add(f) { byId.set(f.id, f); return f; }

/* The Picks are usable before the catalogue arrives (and if it never does). */
for (const [id, w, kind] of PICKS) {
  add({ id, family: id, kind, cat: "", weights: [w], italic: false, pick: w, cdn: false });
}

let catalogueP = null;
export function loadCatalogue() {
  catalogueP = catalogueP || fetch("/assets/js/type-lab/catalogue.json").then((r) => {
    if (!r.ok) { throw new Error("catalogue " + r.status); }
    return r.json();
  }).then((c) => {
    const picks = [], rest = [];
    for (const [id, family, ci, mask, italic, variable, li, type, subs] of c.fonts) {
      const weights = [];
      for (let b = 0; b < 9; b++) { if (mask & (1 << b)) { weights.push((b + 1) * 100); } }
      const cat = c.categories[ci];
      const f = { id, family, cat, kind: KIND[cat] || "Other", weights, italic: !!italic, variable: !!variable,
        licence: c.licences[li], other: !!type, subsets: subs.map((s) => c.subsets[s]), cdn: true };
      if (PICK_W.has(id)) {
        const p = byId.get(id);
        Object.assign(p, { family, cat, weights, italic: f.italic, variable: f.variable, licence: f.licence, subsets: f.subsets, cdn: true });
      } else { rest.push(add(f)); }
    }
    for (const [id] of PICKS) { picks.push(byId.get(id)); }
    all.length = 0; all.push(...picks, ...rest);
    return all;
  });
  return catalogueP;
}
/* before the catalogue is in, or if it fails, the Picks are the list */
for (const [id] of PICKS) { all.push(byId.get(id)); }
/* Picks get their proper names straight away, not their ids */
const PICK_NAMES = { "inter": "Inter", "montserrat": "Montserrat", "archivo-black": "Archivo Black", "anton": "Anton", "bebas-neue": "Bebas Neue",
  "oswald": "Oswald", "roboto-slab": "Roboto Slab", "alfa-slab-one": "Alfa Slab One", "playfair-display": "Playfair Display",
  "abril-fatface": "Abril Fatface", "cinzel": "Cinzel", "eb-garamond": "EB Garamond", "pacifico": "Pacifico", "lobster": "Lobster",
  "great-vibes": "Great Vibes", "caveat": "Caveat", "permanent-marker": "Permanent Marker", "unifrakturmaguntia": "UnifrakturMaguntia",
  "pirata-one": "Pirata One", "press-start-2p": "Press Start 2P", "silkscreen": "Silkscreen", "vt323": "VT323", "fredoka": "Fredoka",
  "nunito": "Nunito", "bangers": "Bangers", "luckiest-guy": "Luckiest Guy", "comic-neue": "Comic Neue", "jetbrains-mono": "JetBrains Mono",
  "monoton": "Monoton", "orbitron": "Orbitron", "bungee": "Bungee" };
for (const [id] of PICKS) { byId.get(id).family = PICK_NAMES[id]; }

export const font = (id) => byId.get(id);
export function addYours(f) { add(f); yours.unshift(f); return f; }
export function dropYours(id) { byId.delete(id); const i = yours.findIndex((f) => f.id === id); if (i >= 0) { yours.splice(i, 1); } }

export function filter(cat, q) {
  q = (q || "").trim().toLowerCase();
  let list = cat === "picks" ? all.filter((f) => f.pick)
    : cat === "logo" ? all.filter((f) => f.pick || f.cat === "display")
    : cat === "all" ? all : all.filter((f) => f.cat === cat);
  if (cdnDown) { list = list.filter((f) => f.pick); }
  if (cat === "all" || cat === "picks" || cat === "logo") { list = [...yours, ...list]; }
  if (q) { list = list.filter((f) => f.family.toLowerCase().includes(q)); }
  return list;
}

/* ---------- weights ---------- */
const nearest = (ws, w) => ws.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a), ws[0]);
/* Heavy type suits the effects that bevel, extrude or fill letters; the
   rest start at regular. A Pick keeps the weight it is bundled at. */
const HEAVY = new Set(["chrome", "extrude", "comic", "fire", "gold", "retro"]);
export function defaultWeight(f, fx) {
  if (f.pick) { return f.pick; }
  if (!f.weights || !f.weights.length) { return 400; }
  if (HEAVY.has(fx)) { return Math.max(...f.weights.filter((w) => w <= 900)); }
  return nearest(f.weights, 400);
}
export function fitWeight(f, w) { return f.weights && f.weights.length ? (f.weights.includes(w) ? w : nearest(f.weights, w)) : w; }
export const regular = (f) => (f.pick ? f.pick : f.weights && f.weights.length ? nearest(f.weights, 400) : 400);

/* ---------- faces ---------- */
export const faceKey = (f, w, italic) => `${f.id}@${w}${italic ? "i" : ""}`;
export const familyOf = (f, w, italic) => "tl-" + faceKey(f, w, italic).replace(/[^a-z0-9-]/gi, "_");
export function urlOf(f, w, italic) {
  if (f.pick && w === f.pick && !italic) { return `/assets/fonts/type-lab/${f.id}.woff2`; }
  if (!f.cdn) { return null; }
  return `${CDN}${f.id}@latest/latin-${w}-${italic ? "italic" : "normal"}.woff2`;
}

export let cdnDown = false;
const listeners = new Set();
export const onCdnDown = (fn) => listeners.add(fn);

const faces = new Map();        /* key -> { p: Promise, face, ok, used } */
const queue = [];               /* lazy loads waiting for a slot */
let running = 0;
const LIMIT = 6, KEEP = 260;

export const isReady = (f, w, italic) => { const e = faces.get(faceKey(f, w, italic)); return !!(e && e.ok); };

/* Load one face. `lazy` ones (list rows) wait in the queue, six at a time,
   and are dropped if their row has scrolled away before their turn; the
   canvas's own requests skip the queue. */
export function load(f, w, italic, lazy, still) {
  const key = faceKey(f, w, italic);
  const e = faces.get(key);
  if (e) {
    e.used = performance.now();
    /* wanted now, but still waiting its turn in the queue: start it */
    if (!lazy && !e.started) {
      const i = queue.findIndex((j) => j.key === key);
      if (i >= 0) { queue.splice(i, 1); }
      e.go();
    }
    return e.p;
  }
  const entry = { used: performance.now(), ok: false, started: false };
  let go;
  entry.p = new Promise((ok, bad) => {
    go = () => {
      if (entry.started) { return; }
      entry.started = true;
      running++;
      let src;
      if (f.bytes) { src = f.bytes; }
      else if (f.local) { src = `local("${f.local.replace(/"/g, "")}")`; }
      else { const u = urlOf(f, w, italic); src = u ? `url(${u}) format("woff2")` : null; }
      if (!src) { running--; pump(); bad(new Error("no source")); return; }
      const face = new FontFace(familyOf(f, w, italic), src, { display: "block" });
      face.load().then((ff) => {
        document.fonts.add(ff); entry.face = ff; entry.ok = true; ok(ff);
      }, (err) => {
        faces.delete(key);
        if (f.cdn && !(f.pick && w === f.pick && !italic)) { probe(); }
        bad(err);
      }).finally(() => { running--; pump(); trim(); });
    };
  });
  entry.p.catch(() => {});
  entry.go = go;
  faces.set(key, entry);
  if (lazy) { queue.push({ go, still, key }); pump(); } else { go(); }
  return entry.p;
}
function pump() {
  while (running < LIMIT && queue.length) {
    /* newest first: the rows in view now matter more than the ones scrolled past */
    const job = queue.pop();
    const e = faces.get(job.key);
    if (!e || e.started) { continue; }
    if (job.still && !job.still()) { faces.delete(job.key); continue; }
    job.go();
  }
}
/* Fonts stay in memory once added, so the least recently used are let go
   when there are more than a few hundred; a row that needs one again
   fetches it from the browser's cache. */
let keep = () => new Set();
export function protect(fn) { keep = fn; }
function trim() {
  if (faces.size <= KEEP) { return; }
  const safe = keep();
  const old = [...faces.entries()].filter(([k, e]) => e.ok && !safe.has(k)).sort((a, b) => a[1].used - b[1].used);
  for (const [k, e] of old.slice(0, faces.size - KEEP)) { document.fonts.delete(e.face); faces.delete(k); }
}

/* One font failing is that font. Inter failing too is the CDN. */
let probing = null;
function probe() {
  if (cdnDown || probing) { return; }
  probing = fetch(CDN + "inter@latest/latin-400-normal.woff2", { cache: "no-store" })
    .then((r) => { if (!r.ok) { throw new Error(String(r.status)); } })
    .catch(() => { cdnDown = true; listeners.forEach((fn) => fn()); })
    .finally(() => { probing = null; });
}

/* the file behind a face, for SVG: a WOFF2 to unpack, or a dropped file */
export async function bytesOf(f, w, italic) {
  if (f.bytes) { return new Uint8Array(f.bytes); }
  if (f.data) { return new Uint8Array(await (await f.data.blob()).arrayBuffer()); }
  const u = urlOf(f, w, italic);
  const r = await fetch(u);
  if (!r.ok) { throw new Error("font " + r.status); }
  return new Uint8Array(await r.arrayBuffer());
}

/* ---------- a virtual list ----------
   Only the rows in view (and a few either side) exist; the rest is an empty
   spacer of the right height. Rows are recycled as it scrolls. */
export class VList {
  constructor(host, o) {
    this.host = host; this.o = o; this.items = []; this.h = o.rowHeight; this.els = new Map(); this.active = -1;
    host.classList.add("tl-vlist");
    this.space = document.createElement("div"); this.space.className = "tl-vspace"; this.space.setAttribute("role", "presentation");
    host.appendChild(this.space);
    this.io = new IntersectionObserver((es) => {
      for (const e of es) { o.seen && o.seen(e.target, e.isIntersecting); }
    }, { root: host });
    let raf = 0;
    host.addEventListener("scroll", () => { if (!raf) { raf = requestAnimationFrame(() => { raf = 0; this.paint(); }); } }, { passive: true });
    new ResizeObserver(() => this.paint()).observe(host);
  }
  set(items) {
    this.items = items; this.active = Math.min(this.active, items.length - 1);
    for (const el of this.els.values()) { this.io.unobserve(el); el.remove(); }
    this.els.clear();
    this.space.style.height = items.length * this.h + "px";
    this.paint();
  }
  setRowHeight(h) { this.h = h; this.set(this.items); }
  paint() {
    const top = this.host.scrollTop, H = this.host.clientHeight || 400;
    const a = Math.max(0, Math.floor(top / this.h) - 3), b = Math.min(this.items.length, Math.ceil((top + H) / this.h) + 3);
    for (const [i, el] of this.els) {
      if (i < a || i >= b) { this.io.unobserve(el); el.remove(); this.els.delete(i); }
    }
    for (let i = a; i < b; i++) {
      let el = this.els.get(i);
      if (!el) {
        el = this.o.make(this.items[i], i);
        el.style.top = i * this.h + "px"; el.style.height = this.h + "px";
        el.dataset.i = String(i);
        /* only the rows in view exist, so each says where it sits in the whole list */
        el.setAttribute("role", "option"); el.setAttribute("aria-setsize", String(this.items.length)); el.setAttribute("aria-posinset", String(i + 1));
        if (this.o.idPrefix) { el.id = this.o.idPrefix + i; }
        this.space.appendChild(el); this.els.set(i, el); this.io.observe(el);
      }
      el.classList.toggle("on", i === this.active);
      el.setAttribute("aria-selected", i === this.active ? "true" : "false");
    }
  }
  refresh() { for (const [i, el] of this.els) { this.o.update && this.o.update(el, this.items[i], i); } }
  setActive(i, scroll) {
    this.active = i;
    if (scroll && i >= 0) {
      const y = i * this.h, top = this.host.scrollTop, H = this.host.clientHeight;
      if (y < top) { this.host.scrollTop = y; } else if (y + this.h > top + H) { this.host.scrollTop = y + this.h - H; }
    }
    this.paint();
  }
  visibleKeys() { return [...this.els.values()]; }
}
