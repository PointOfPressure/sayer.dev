/* Compression Bench's worker: holds the file, runs one compressor at one
   level per message, times both directions and checks the round trip byte
   for byte. Off the page's thread so a slow level never freezes the page. */
let data = null;
const libs = {};
async function lib(name) {
  if (libs[name]) { return libs[name]; }
  if (name === "fflate") { libs[name] = await import("/assets/js/vendor/fflate/fflate.min.mjs"); }
  if (name === "brotli") { const m = await import("/assets/js/vendor/brotli/brotli_wasm.js"); await m.default(); libs[name] = m; }
  if (name === "zstd") { const m = await import("/assets/js/vendor/zstd/zstd.min.mjs"); await m.init(); libs[name] = m; }
  return libs[name];
}
async function streamed(Kind, fmt, bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new Kind(fmt));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function codec(algo, level) {
  if (algo === "gzip") { const f = await lib("fflate"); return { c: (b) => f.gzipSync(b, { level, mtime: 0 }), d: (b) => f.gunzipSync(b) }; }
  if (algo === "cs-gzip") { return { c: (b) => streamed(CompressionStream, "gzip", b), d: (b) => streamed(DecompressionStream, "gzip", b) }; }
  if (algo === "brotli") { const m = await lib("brotli"); return { c: (b) => m.compress(b, { quality: level }), d: (b) => m.decompress(b) }; }
  if (algo === "zstd") {
    const m = await lib("zstd");
    /* the frame records its size, so decompression gets a buffer that fits */
    return { c: (b) => m.compress(b, level), d: (b) => m.decompress(b, { defaultHeapSize: b.length * 8 + 1048576 }) };
  }
  throw new Error("unknown " + algo);
}
/* a quick job is repeated until about a third of a second has gone, so the
   timing is not just the clock's resolution */
async function timed(fn, arg) {
  let out, runs = 0;
  const t0 = performance.now();
  do { out = await fn(arg); runs++; } while (performance.now() - t0 < 300 && runs < 25 && performance.now() - t0 < 60 * runs);
  return { out, ms: (performance.now() - t0) / runs, runs };
}
function same(a, b) {
  if (a.length !== b.length) { return false; }
  for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) { return false; } }
  return true;
}
self.onmessage = async (e) => {
  const m = e.data;
  if (m.cmd === "file") { data = new Uint8Array(m.buf); self.postMessage({ cmd: "ready" }); return; }
  if (m.cmd !== "job") { return; }
  try {
    const k = await codec(m.algo, m.level);
    const c = await timed(k.c, data);
    const packed = c.out instanceof Uint8Array ? c.out : new Uint8Array(c.out);
    const d = await timed(k.d, packed);
    const ok = same(d.out, data);
    const copy = packed.slice();
    self.postMessage({ cmd: "done", id: m.id, size: copy.length, ct: c.ms, dt: d.ms, runs: c.runs, ok, out: copy.buffer }, [copy.buffer]);
  } catch (err) {
    self.postMessage({ cmd: "done", id: m.id, error: String((err && err.message) || err) });
  }
};
