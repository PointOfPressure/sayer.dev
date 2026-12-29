/* Type Lab: font file formats and the engines that read and write them.

   TTF and OTF are the font itself (an "sfnt"). WOFF wraps each of its tables
   in zlib, which the browser's own CompressionStream speaks, so WOFF is done
   here in a page of code. WOFF2 transforms the glyph tables before Brotli
   and needs Google's encoder, which arrives as WebAssembly the first time it
   is needed. Subsetting is HarfBuzz's hb-subset, also loaded on first use. */

const V = "/assets/js/vendor/";
let otP = null, w2P = null, w2dP = null, hbP = null;

export async function opentype() {
  otP = otP || import(V + "opentype/opentype.min.mjs").then((m) => (m.parse ? m : m.default));
  return otP;
}
async function woff2Full() { w2P = w2P || import(V + "woff2/woff2.mjs"); return w2P; }
async function woff2Dec() {
  /* the full encoder can decode too, so a page that already has it uses it */
  if (w2P) { return (await w2P).decompress; }
  w2dP = w2dP || import(V + "woff2/woff2-decompress.mjs").then((m) => m.default);
  return w2dP;
}

export function kind(bytes) {
  const b = bytes, tag = String.fromCharCode(b[0], b[1], b[2], b[3]);
  if (tag === "wOF2") { return "woff2"; }
  if (tag === "wOFF") { return "woff"; }
  if (tag === "OTTO") { return "otf"; }
  if (tag === "ttcf") { return "ttc"; }
  if ((b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) || tag === "true") { return "ttf"; }
  return null;
}

/* any of the four in, the bare sfnt out */
export async function toSfnt(bytes) {
  const k = kind(bytes);
  if (k === "ttf" || k === "otf") { return bytes; }
  if (k === "woff") { return unwoff(bytes); }
  if (k === "woff2") { return new Uint8Array(await (await woff2Dec())(bytes)); }
  if (k === "ttc") { throw new Error("That is a font collection (.ttc). Open one of the fonts inside it instead."); }
  throw new Error("That is not a font file this page can read: TTF, OTF, WOFF or WOFF2.");
}

export async function woff2(sfnt) { return new Uint8Array(await (await woff2Full()).compress(sfnt)); }

async function stream(bytes, how, dir) {
  const s = new Blob([bytes]).stream().pipeThrough(dir === "in" ? new CompressionStream(how) : new DecompressionStream(how));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
const pad4 = (n) => (n + 3) & ~3;

async function unwoff(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = v.getUint16(12), total = v.getUint32(16);
  const out = new Uint8Array(total), o = new DataView(out.buffer);
  o.setUint32(0, v.getUint32(4));
  o.setUint16(4, n);
  let p2 = 1, e = 0; while (p2 * 2 <= n) { p2 *= 2; e++; }
  o.setUint16(6, p2 * 16); o.setUint16(8, e); o.setUint16(10, n * 16 - p2 * 16);
  let at = 12 + n * 16;
  for (let i = 0; i < n; i++) {
    const r = 44 + i * 20;
    const tag = v.getUint32(r), off = v.getUint32(r + 4), comp = v.getUint32(r + 8), orig = v.getUint32(r + 12), sum = v.getUint32(r + 16);
    let data = b.subarray(off, off + comp);
    if (comp < orig) { data = await stream(data, "deflate", "out"); }
    const d = 12 + i * 16;
    o.setUint32(d, tag); o.setUint32(d + 4, sum); o.setUint32(d + 8, at); o.setUint32(d + 12, orig);
    out.set(data.subarray(0, orig), at);
    at += pad4(orig);
  }
  return out;
}

export async function woff(s) {
  const v = new DataView(s.buffer, s.byteOffset, s.byteLength);
  const n = v.getUint16(4), tables = [];
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    tables.push({ tag: v.getUint32(r), sum: v.getUint32(r + 4), off: v.getUint32(r + 8), len: v.getUint32(r + 12) });
  }
  tables.sort((x, y) => x.tag - y.tag);
  let sfntSize = 12 + n * 16;
  for (const t of tables) {
    const raw = s.subarray(t.off, t.off + t.len);
    const z = await stream(raw, "deflate", "in");
    t.data = z.length < raw.length ? z : raw;
    sfntSize += pad4(t.len);
  }
  let size = 44 + n * 20;
  for (const t of tables) { size += pad4(t.data.length); }
  const out = new Uint8Array(size), o = new DataView(out.buffer);
  o.setUint32(0, 0x774F4646); o.setUint32(4, v.getUint32(0)); o.setUint32(8, size);
  o.setUint16(12, n); o.setUint32(16, sfntSize); o.setUint16(20, 1); o.setUint16(22, 0);
  let at = 44 + n * 20;
  tables.forEach((t, i) => {
    const r = 44 + i * 20;
    o.setUint32(r, t.tag); o.setUint32(r + 4, at); o.setUint32(r + 8, t.data.length); o.setUint32(r + 12, t.len); o.setUint32(r + 16, t.sum);
    out.set(t.data, at); at += pad4(t.data.length);
  });
  return out;
}

/* HarfBuzz's subsetter, straight on its exports: the wasm imports nothing */
async function hb() {
  const url = V + "harfbuzz/hb-subset.wasm";
  hbP = hbP || (async () => {
    let r;
    try { r = await WebAssembly.instantiateStreaming(fetch(url), {}); }
    catch (e) { r = await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(), {}); }
    return r.instance.exports;
  })();
  hbP.catch(() => { hbP = null; });
  return hbP;
}

export async function subset(sfnt, codepoints) {
  const e = await hb();
  const ptr = e.malloc(sfnt.length);
  new Uint8Array(e.memory.buffer).set(sfnt, ptr);
  const blob = e.hb_blob_create(ptr, sfnt.length, 2 /* writable */, 0, 0);
  const face = e.hb_face_create(blob, 0);
  e.hb_blob_destroy(blob);
  const input = e.hb_subset_input_create_or_fail();
  const set = e.hb_subset_input_unicode_set(input);
  for (const c of codepoints) { e.hb_set_add(set, c); }
  const sub = e.hb_subset_or_fail(face, input);
  e.hb_subset_input_destroy(input);
  if (!sub) { e.free(ptr); throw new Error("HarfBuzz could not subset this font."); }
  const res = e.hb_face_reference_blob(sub);
  const len = e.hb_blob_get_length(res), at = e.hb_blob_get_data(res, 0);
  const out = new Uint8Array(e.memory.buffer).slice(at, at + len);
  e.hb_blob_destroy(res); e.free(ptr);
  return out;
}
