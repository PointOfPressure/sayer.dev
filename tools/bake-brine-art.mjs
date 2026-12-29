/* Bake Brine's cold open and its bookend.

   The minute is composed from parts at runtime, and a composition can come
   out at the wrong width, lose a character on a font whose metrics nobody
   tested, or drift the day somebody edits a sprite. A baked frame cannot:
   what plays is the exact grid that was looked at.

   So this runs assets/js/brine-art.js's own generator over every sequence, at
   both widths, at the rate the player draws at, and writes the frames out to
   assets/js/brine-art-baked.js. The drawings stay in brine-art.js and stay
   editable; changing one means running this again rather than editing baked
   output, which is why the bake is never touched by hand.

     node tools/bake-brine-art.mjs            write the bake
     node tools/bake-brine-art.mjs --check    bake to memory and diff it
                                              against the generator, frame by
                                              frame, without writing anything

   What comes out, per sequence and width:

     base   the first frame, w*h characters, no line breaks
     mask   the ember of the first frame, as sparse records
     d[i]   frame i to frame i+1, as four character records: three base
            thirty six digits of cell index, then the character
     m[i]   the same for the ember mask, with a digit for the level

   A frame that does not move is an empty delta, which is what "do not bake
   what does not move" comes to once the frames are deltas. */

import { readFileSync, writeFileSync, statSync } from "fs";
import { gzipSync, brotliCompressSync, constants as ZC } from "zlib";
import { dirname, join } from "path";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const SRC = join(ROOT, "assets/js/brine-art.js");
const OUT = join(ROOT, "assets/js/brine-art-baked.js");

/* Ten a second. The fastest thing in the minute is the mark travelling the
   winder rope at nine steps a second, so ten frames carries everything in it,
   and every frame past that is delta bytes for motion nobody can see. */
const FPS = 10;
const WIDTHS = [[76, 22], [54, 18]];    /* wide and narrow, and their rows */

/* Load the generator the way a page would, with just enough window for it. */
const g = { window: {} };
new Function("window", readFileSync(SRC, "utf8"))(g.window);
const Art = g.window.BrineArt;
if (!Art || !Art._compose) { throw new Error("brine-art.js did not expose its baker's door"); }

/* Records are a gap and a character, not an index and a character. Changes
   in a frame come out in index order and the gaps between them are small, so
   one character carries the gap almost every time. A gap of more than sixty
   three is written as one or more full stops and then the remainder. Two
   bytes a cell instead of four. */
const A64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+/";
function gap(n) {
  let s = "";
  while (n >= 63) { s += A64[63]; n -= 63; }
  return s + A64[n];
}

function cells(grid) {
  const c = [], e = [];
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x < grid.w; x++) { c.push(grid.c[y][x]); e.push(grid.e[y][x] | 0); }
  }
  return { c, e };
}

function encode(pairs) {
  let s = "", last = -1;
  for (const [i, ch] of pairs) { s += gap(i - last - 1) + ch; last = i; }
  return s;
}
function delta(prev, next) {
  const out = [];
  for (let i = 0; i < next.length; i++) { if (next[i] !== prev[i]) { out.push([i, next[i]]); } }
  return encode(out);
}
function maskDelta(prev, next) {
  const out = [];
  for (let i = 0; i < next.length; i++) { if (next[i] !== prev[i]) { out.push([i, String(next[i])]); } }
  return encode(out);
}
function sparseMask(e) {
  const out = [];
  for (let i = 0; i < e.length; i++) { if (e[i]) { out.push([i, String(e[i])]); } }
  return encode(out);
}

function bakeOne(name, length, cols, rows) {
  const n = Math.round(length * FPS) + 1;
  let prev = null;
  const out = { w: cols, h: rows, n, base: "", mask: "", d: [], m: [] };
  let moving = 0;
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    const { c, e } = cells(Art._compose(name, t, cols, rows));
    if (!prev) {
      out.base = c.join("");
      out.mask = sparseMask(e);
    } else {
      const dc = delta(prev.c, c), dm = maskDelta(prev.e, e);
      out.d.push(dc);
      out.m.push(dm);
      if (dc || dm) { moving++; }
    }
    prev = { c, e };
  }
  return { key: name + "@" + cols, data: out, moving, n };
}

const seqs = Art._seq();
const bake = { v: Art._BAKE_V, fps: FPS, seq: {} };
const report = [];
for (const [name, spec] of Object.entries(seqs)) {
  for (const [cols, rows] of WIDTHS) {
    const r = bakeOne(name, spec.length, cols, rows);
    bake.seq[r.key] = r.data;
    report.push(r);
  }
}

/* --check: play the bake back and diff it against the generator */
function decodeAll(k) {
  const frames = [];
  const c = k.base.split(""), e = new Array(c.length).fill(0);
  const apply = (str, arr, num) => {
    let i = -1, p = 0;
    while (p < str.length) {
      let g = 0, c;
      while ((c = A64.indexOf(str.charAt(p++))) === 63) { g += 63; }
      i += g + c + 1;
      arr[i] = num ? (str.charCodeAt(p) - 48) : str.charAt(p);
      p++;
    }
  };
  apply(k.mask, e, true);
  frames.push({ c: c.slice(), e: e.slice() });
  for (let i = 0; i < k.d.length; i++) {
    apply(k.d[i], c, false);
    apply(k.m[i], e, true);
    frames.push({ c: c.slice(), e: e.slice() });
  }
  return frames;
}

let bad = 0, checked = 0;
for (const [name, spec] of Object.entries(seqs)) {
  for (const [cols, rows] of WIDTHS) {
    const k = bake.seq[name + "@" + cols];
    const played = decodeAll(k);
    for (let i = 0; i < k.n; i++) {
      const live = cells(Art._compose(name, i / FPS, cols, rows));
      checked++;
      if (played[i].c.join("") !== live.c.join("") || played[i].e.join("") !== live.e.join("")) {
        if (bad < 5) { console.log(`  MISMATCH ${name}@${cols} frame ${i}`); }
        bad++;
      }
    }
  }
}

const body = "window.BrineArtBaked=" + JSON.stringify(bake) + ";\n";
const raw = Buffer.byteLength(body);
const gz = gzipSync(Buffer.from(body), { level: 9 }).length;
const br = brotliCompressSync(Buffer.from(body), { params: { [ZC.BROTLI_PARAM_QUALITY]: 11 } }).length;

console.log("bake");
for (const r of report) {
  console.log(`  ${r.key.padEnd(12)} ${String(r.n).padStart(4)} frames, ${String(r.moving).padStart(4)} of them move`);
}
console.log(`frames  ${checked} composed and diffed, ${bad} mismatched`);
console.log(`size    ${(raw / 1024).toFixed(1)} kB raw, ${(gz / 1024).toFixed(1)} kB gzipped, ${(br / 1024).toFixed(1)} kB brotli`);

if (process.argv.includes("--check")) {
  console.log("check only, nothing written");
  process.exit(bad ? 1 : 0);
}
if (bad) { console.log("refusing to write a bake that does not match the generator"); process.exit(1); }

const header = "/* Brine's cold open and bookend, baked.\n" +
  "   Generated by tools/bake-brine-art.mjs from assets/js/brine-art.js.\n" +
  "   Do not edit: change the drawing and run the baker again.\n" +
  "   " + report.map(r => r.key + " " + r.n).join(", ") + " */\n";
writeFileSync(OUT, header + body);
console.log(`wrote    assets/js/brine-art-baked.js  ${(statSync(OUT).size / 1024).toFixed(1)} kB`);
