/* Photo Filters' worker: photon (Rust, WebAssembly) runs the looks and the
   adjustments here, so a full-size save never holds the page up.

   In:  { id, op: "source", key, w, h, buf }        keeps a copy of the pixels
        { id, op: "render", key, s, scale }          one look plus adjustments
        { id, op: "thumbs", key, looks: [name, ...] } each look on its own
   Out: { id, ok: true, w, h, buf } / { id, ok: true, bufs } / { id, ok: false, error } */
const V = "/assets/js/vendor/photon/";
let P = null;
const sources = {};

async function photon() {
  if (!P) {
    const m = await import(V + "photon_rs.min.mjs");
    await m.default({ module_or_path: V + "photon_rs_bg.wasm" });
    P = m;
  }
  return P;
}

/* photon's own fifteen named filters, then its looks that are functions */
const NAMED = new Set(["oceanic", "islands", "marine", "seagreen", "flagblue", "liquid", "diamante", "radio", "twenties",
  "rosetint", "mauve", "bluechrome", "vintage", "perfume", "serenity"]);
const FNS = { golden: "golden", lofi: "lofi", pastel: "pastel_pink", cali: "cali", dramatic: "dramatic", firenze: "firenze",
  obsidian: "obsidian", neue: "neue", lix: "lix", ryo: "ryo", sepia: "sepia", mono: "grayscale_human_corrected",
  horizon: "duotone_horizon", lilac: "duotone_lilac", ochre: "duotone_ochre", violette: "duotone_violette" };

function look(p, img, name) {
  if (!name || name === "none") { return; }
  if (NAMED.has(name)) { p.filter(img, name); return; }
  if (FNS[name]) { p[FNS[name]](img); }
}

/* photon's saturate_* adds a fixed amount, which tints greys red, so
   saturation is a plain mix away from (or towards) each pixel's luma */
function saturate(px, v) {
  const k = 1 + v / 100;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    px[i] = l + (r - l) * k; px[i + 1] = l + (g - l) * k; px[i + 2] = l + (b - l) * k;
  }
}
function vignette(px, w, h, v) {
  const a = v / 100, cx = w / 2, cy = h / 2, inv = 1 / Math.hypot(cx, cy);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - cx, y - cy) * inv;
      const t = Math.min(1, Math.max(0, (d - 0.35) / 0.65));
      const f = 1 - a * 0.85 * t * t * (3 - 2 * t), i = (y * w + x) * 4;
      px[i] *= f; px[i + 1] *= f; px[i + 2] *= f;
    }
  }
}

function render(p, src, s) {
  const { w, h } = src;
  let img = new p.PhotonImage(src.buf, w, h);
  look(p, img, s.look);
  if (s.brightness) { p.adjust_brightness(img, Math.round(s.brightness * 1.28)); }
  if (s.contrast) { p.adjust_contrast(img, s.contrast * 1.2); }
  if (s.hue) { p.hue_rotate_hsl(img, ((s.hue + 360) % 360) / 360); }
  if (s.warmth) { const t = Math.round(s.warmth * 0.35); p.alter_channels(img, t, Math.round(t * 0.15), -t); }
  let px = img.get_raw_pixels();
  img.free();
  if (s.saturation) { const c = new Uint8ClampedArray(px.buffer, px.byteOffset, px.length); saturate(c, s.saturation); }
  if (s.sharpen) {
    const a = new p.PhotonImage(px, w, h);
    p.sharpen(a);
    const sh = a.get_raw_pixels(), k = s.sharpen / 100;
    a.free();
    const c = new Uint8ClampedArray(px.buffer, px.byteOffset, px.length);
    for (let i = 0; i < c.length; i += 4) {
      c[i] += (sh[i] - c[i]) * k; c[i + 1] += (sh[i + 1] - c[i + 1]) * k; c[i + 2] += (sh[i + 2] - c[i + 2]) * k;
    }
  }
  if (s.blur) {
    const r = Math.max(1, Math.round((s.blur / 100) * 0.015 * Math.max(w, h)));
    img = new p.PhotonImage(px, w, h);
    p.gaussian_blur(img, r);
    px = img.get_raw_pixels();
    img.free();
  }
  if (s.vignette) { vignette(new Uint8ClampedArray(px.buffer, px.byteOffset, px.length), w, h, s.vignette); }
  return px;
}

self.onmessage = async (e) => {
  const d = e.data;
  try {
    const p = await photon();
    if (d.op === "source") {
      sources[d.key] = { w: d.w, h: d.h, buf: new Uint8Array(d.buf) };
      postMessage({ id: d.id, ok: true });
      return;
    }
    const src = sources[d.key];
    if (!src) { throw new Error("No picture loaded."); }
    if (d.op === "render") {
      const out = render(p, src, d.s);
      const buf = out.buffer.byteLength === out.length ? out.buffer : out.slice().buffer;
      postMessage({ id: d.id, ok: true, w: src.w, h: src.h, buf }, [buf]);
      if (d.drop) { delete sources[d.key]; }
      return;
    }
    if (d.op === "thumbs") {
      const bufs = d.looks.map((name) => {
        const img = new p.PhotonImage(new Uint8Array(src.buf), src.w, src.h);
        look(p, img, name);
        const out = img.get_raw_pixels();
        img.free();
        return out.buffer;
      });
      postMessage({ id: d.id, ok: true, w: src.w, h: src.h, bufs }, bufs);
    }
  } catch (err) {
    postMessage({ id: d.id, ok: false, error: String((err && err.message) || err) });
  }
};
