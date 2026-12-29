/* Text to Speech's worker: Kokoro on Transformers.js, off the page's thread.
   The runtime is ours (assets/js/vendor/transformers, shared with Speech to
   Text); the model and the voices come from Hugging Face the first time and
   the browser keeps them after that. Text goes in a sentence at a time, and
   each sentence's sound is posted back as soon as it is made, so playing can
   start before the whole text is done. */
import { env } from "/assets/js/vendor/transformers/transformers.min.js";
import { KokoroTTS, TextSplitterStream } from "/assets/js/vendor/kokoro/kokoro.min.mjs";

const V = "/assets/js/vendor/transformers/";
const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
env.allowLocalModels = false;
try { env.logLevel = 40; } catch (e) {} /* errors only: the model loads with a harmless architecture warning */

let wasmUrl = null, tts = null, loading = null, stopAt = 0;

/* the ONNX runtime's WebAssembly is two parts on the host, joined here */
async function runtime() {
  if (wasmUrl) { return; }
  const parts = await Promise.all(["ort-jsep-part0.wasm", "ort-jsep-part1.wasm"].map((n) =>
    fetch(V + n).then((r) => { if (!r.ok) { throw new Error("The speech engine did not download."); } return r.blob(); })));
  wasmUrl = URL.createObjectURL(new Blob(parts, { type: "application/wasm" }));
  env.backends.onnx.wasm.wasmPaths = { mjs: new URL(V + "ort-wasm-simd-threaded.jsep.mjs", self.location.origin).href, wasm: wasmUrl };
}

function load() {
  if (tts) { return Promise.resolve(tts); }
  if (loading) { return loading; }
  loading = (async () => {
    self.postMessage({ type: "stage", text: "Loading the model" });
    await runtime();
    const files = {};
    tts = await KokoroTTS.from_pretrained(MODEL, {
      dtype: "q8", device: "wasm",
      progress_callback: (p) => {
        if (p.status === "progress" && p.total) {
          files[p.file] = [p.loaded, p.total];
          let got = 0, all = 0;
          for (const f in files) { got += files[f][0]; all += files[f][1]; }
          self.postMessage({ type: "download", got, all });
        }
      }
    });
    return tts;
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

/* sentences from Kokoro's own splitter; one that is still too long for the
   model's 510 tokens is cut again at a comma or a space */
function pieces(text) {
  const out = [];
  text.split(/\n\s*\n/).forEach((para, pi) => {
    const s = new TextSplitterStream();
    s.push(para.replace(/\s*\n\s*/g, " "));
    s.close();
    let first = true;
    for (const sent of s.sentences) {
      let rest = sent.trim();
      while (rest.length > 300) {
        let cut = Math.max(rest.lastIndexOf(", ", 300), rest.lastIndexOf("; ", 300), rest.lastIndexOf(": ", 300));
        if (cut < 120) { cut = rest.lastIndexOf(" ", 300); }
        if (cut < 1) { cut = 300; }
        out.push({ text: rest.slice(0, cut + 1).trim(), para: first && pi > 0 });
        first = false;
        rest = rest.slice(cut + 1).trim();
      }
      if (rest) { out.push({ text: rest, para: first && pi > 0 }); first = false; }
    }
  });
  return out;
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === "stop") { stopAt = m.id; return; }
  if (m.type === "load") {
    try { await load(); self.postMessage({ type: "ready" }); }
    catch (err) { self.postMessage({ type: "error", text: String(err && err.message || err) }); }
    return;
  }
  if (m.type !== "speak") { return; }
  const id = m.id;
  try {
    const model = await load();
    const list = pieces(m.text);
    self.postMessage({ type: "plan", id, total: list.length });
    for (let i = 0; i < list.length; i++) {
      if (stopAt >= id) { break; }
      const out = await model.generate(list[i].text, { voice: m.voice, speed: m.speed });
      const audio = out.audio || out.data;
      const copy = new Float32Array(audio);
      self.postMessage({ type: "chunk", id, index: i, total: list.length, text: list[i].text, para: list[i].para,
                         audio: copy, rate: out.sampling_rate || 24000 }, [copy.buffer]);
    }
    self.postMessage({ type: "done", id, stopped: stopAt >= id });
  } catch (err) {
    self.postMessage({ type: "error", id, text: String(err && err.message || err) });
  }
};
