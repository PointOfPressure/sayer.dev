/* Background Remover's worker: IMG.LY's background removal (an ISNet model on
   ONNX Runtime) runs here, off the page's thread. The library is ours
   (assets/js/vendor/bg-removal); the model and the runtime's WebAssembly come
   from IMG.LY the first time and stay in Cache Storage after that.

   In:  { id, w, h, buf, model }   buf is RGBA, transferred
   Out: { id, stage, got, all } while it works, then
        { id, ok: true, w, h, alpha } (one byte a pixel) or { id, ok: false, error } */
import { segmentForeground } from "/assets/js/vendor/bg-removal/bg-removal.min.mjs";

self.onmessage = async (e) => {
  const { id, w, h, buf, model } = e.data;
  const files = {};
  try {
    const blob = new Blob([buf], { type: `image/x-rgba8;width=${w};height=${h}` });
    const out = await segmentForeground(blob, {
      model,
      output: { format: "image/x-rgba8" },
      progress: (key, got, all) => {
        if (key.startsWith("fetch:")) {
          files[key] = [got, all];
          let g = 0, a = 0;
          for (const k in files) { g += files[k][0]; a += files[k][1]; }
          self.postMessage({ id, stage: "download", got: g, all: a });
        } else if (key === "compute:inference" || key === "compute:decode") {
          self.postMessage({ id, stage: "compute" });
        }
      }
    });
    const rgba = new Uint8Array(await out.arrayBuffer());
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) { alpha[i] = rgba[i * 4 + 3]; }
    self.postMessage({ id, ok: true, w, h, alpha: alpha.buffer }, [alpha.buffer]);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};
