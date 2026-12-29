/* Image Resizer's encoder. A module worker, so a slow AVIF or JPEG XL encode
   never holds the page up. The codecs are jSquash's builds of Squoosh's
   (assets/js/vendor/jsquash); each is imported the first time it is asked
   for and kept for the rest of the session.

   In:  { id, fmt, opts, width, height, buf }  buf is RGBA, transferred
   Out: { id, stage: "loading" | "encoding" }, then
        { id, ok: true, buf } or { id, ok: false, error } */
const BASE = "/assets/js/vendor/jsquash/";
const MODS = {
  png: "oxipng/codec/pkg/squoosh_oxipng.js",
  jpeg: "jpeg/encode.js",
  webp: "webp/encode.js",
  avif: "avif/encode.js",
  jxl: "jxl/encode.js"
};
const ready = {};
let latest = 0;   /* a job that is no longer the newest is dropped before it encodes */

function load(fmt) {
  if (!ready[fmt]) {
    ready[fmt] = import(BASE + MODS[fmt]).then(async (m) => {
      /* OxiPNG is called on its single-threaded build directly. jSquash's
         wrapper picks the threaded one inside a worker, and that build's
         helper imports a bare directory ("../../../") that only a bundler
         can resolve, so it never starts when served as plain files. */
      if (fmt === "png") {
        await m.default();
        return (img, o) => m.optimise_raw(img.data, img.width, img.height, o.level, false, false).buffer;
      }
      /* init fetches and compiles the wasm now rather than inside the first
         encode, so the page can say which of the two it is waiting on */
      if (m.init) { await m.init(); }
      return m.default;
    });
    ready[fmt].catch(() => { delete ready[fmt]; });
  }
  return ready[fmt];
}

self.onmessage = async (e) => {
  const { id, fmt, opts, width, height, buf } = e.data;
  latest = id;
  try {
    if (!MODS[fmt]) { throw new Error("Unknown format " + fmt); }
    if (!ready[fmt]) { postMessage({ id, stage: "loading" }); }
    const encode = await load(fmt);
    if (id !== latest) { return; }
    postMessage({ id, stage: "encoding" });
    const out = await encode(new ImageData(new Uint8ClampedArray(buf), width, height), opts);
    /* a threaded build can hand back shared memory, which cannot be transferred */
    const bytes = out instanceof ArrayBuffer ? out : new Uint8Array(out).slice().buffer;
    postMessage({ id, ok: true, buf: bytes }, [bytes]);
  } catch (err) {
    postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};
