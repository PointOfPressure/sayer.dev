/* Speech to Text's worker: Whisper on Transformers.js, off the page's thread
   so a long file does not freeze it. The runtime is ours (assets/js/vendor/
   transformers); the model comes from Hugging Face the first time and the
   browser keeps it after that. The ONNX runtime's WebAssembly is 28 MB, past
   what one file on the host may be, so it arrives in two parts and is put
   back together here. */
import { pipeline, env } from "/assets/js/vendor/transformers/transformers.min.js";

const V = "/assets/js/vendor/transformers/";
env.allowLocalModels = false;

let wasmUrl = null, asr = null, asrKey = "";

async function runtime() {
  if (wasmUrl) { return; }
  const parts = await Promise.all(["ort-jsep-part0.wasm", "ort-jsep-part1.wasm"].map(n =>
    fetch(V + n).then(r => { if (!r.ok) { throw new Error("The speech engine did not download."); } return r.blob(); })));
  wasmUrl = URL.createObjectURL(new Blob(parts, { type: "application/wasm" }));
  env.backends.onnx.wasm.wasmPaths = { mjs: new URL(V + "ort-wasm-simd-threaded.jsep.mjs", self.location.origin).href, wasm: wasmUrl };
}

async function gpu() {
  try { return !!(self.navigator.gpu && await self.navigator.gpu.requestAdapter()); } catch (e) { return false; }
}

async function load(model) {
  const useGpu = await gpu();
  const key = model + (useGpu ? ":gpu" : ":cpu");
  if (asr && asrKey === key) { return useGpu; }
  await runtime();
  const files = {};
  asr = await pipeline("automatic-speech-recognition", model, {
    device: useGpu ? "webgpu" : "wasm",
    dtype: useGpu ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
    progress_callback: p => {
      if (p.status === "progress" && p.total) {
        files[p.file] = [p.loaded, p.total];
        let got = 0, all = 0;
        for (const f in files) { got += files[f][0]; all += files[f][1]; }
        self.postMessage({ type: "download", got, all });
      }
    }
  });
  asrKey = key;
  return useGpu;
}

self.onmessage = async e => {
  const { audio, model, language, task, id } = e.data;
  try {
    self.postMessage({ type: "stage", id, text: "Loading the model" });
    const onGpu = await load(model);
    self.postMessage({ type: "stage", id, text: onGpu ? "Listening, on the graphics card" : "Listening" });
    const t0 = performance.now();
    const out = await asr(audio, {
      chunk_length_s: 30, stride_length_s: 5, return_timestamps: true,
      language: language === "auto" ? null : language, task
    });
    self.postMessage({ type: "done", id, chunks: out.chunks || [{ timestamp: [0, audio.length / 16000], text: out.text }], text: out.text, ms: performance.now() - t0, onGpu });
  } catch (err) {
    self.postMessage({ type: "error", id, text: String(err && err.message || err) });
  }
};
