/* Does the noise machine click, and how fast does it arrive.

     node tools/nm/clicks.mjs

   The DSP is a classic script with no imports, so it runs here with a stub
   port and no browser: every parameter the page can move is moved in the
   middle of a render and what comes out is measured.

   Two numbers, because a click on broadband noise is not one thing.

     spike  the loudest 1 ms of high frequency energy in the 5 ms either side
            of the change, in dB over the 99th percentile of the same measure
            everywhere else in the same signal. A ramped change adds no high
            frequency energy at all; an edge adds a great deal.

     rise   for a thing arriving out of silence, the time from 40 dB below its
            settled level to 3 dB below it, in milliseconds. There is no
            "before" to compare a first appearance with, so what is measured
            is how quickly it appears.

   The bar: a spike more than 6 dB over what the signal throws up by itself is
   a click, and so is a rise of under 15 ms. */
import { readFileSync } from "fs";
import { dirname, join } from "path";

const HERE = dirname(new URL(import.meta.url).pathname);
const FS = 48000, RQ = 128;
const FRAME = Math.round(FS / 1000);          /* 1 ms */
const JUMP_BAR = 6, RISE_BAR = 15;
globalThis.sampleRate = FS;
(0, eval)(readFileSync(join(HERE, "../../assets/js/noise-dsp.js"), "utf8"));
const { NoiseProcessor, COLOURS, BEDS, Svf } = globalThis.NoiseDsp;

function make(opts) {
  const p = new NoiseProcessor({ processorOptions: { seed: 0x1234abcd, ...opts } });
  p.port = { postMessage() {} };
  return p;
}
function render(p, blocks, into, offset) {
  const l = new Float32Array(RQ), r = new Float32Array(RQ);
  for (let b = 0; b < blocks; b++) {
    p.process([], [[l, r]]);
    into[0].set(l, offset + b * RQ);
    into[1].set(r, offset + b * RQ);
  }
}

/* A click is broadband, and the thing it is hiding in is not: brown noise has
   almost nothing above four kilohertz, so putting the output through a high
   pass first is what separates an edge from the sound the machine is meant to
   be making. Every legitimate change on this page is ramped, so a ramp adds
   no high frequency energy and an unramped one adds a great deal. */
function highpass(x) {
  const f = new Svf().set(4000, 0.7, FS), out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) { f.p(x[i]); out[i] = f.hp; }
  return out;
}

function frames(x) {
  const n = Math.floor(x.length / FRAME), out = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let acc = 0;
    for (let i = k * FRAME; i < (k + 1) * FRAME; i++) { acc += x[i] * x[i]; }
    out[k] = Math.sqrt(acc / FRAME);
  }
  return out;
}
const dB = v => v <= 1e-12 ? -240 : 20 * Math.log10(v);

function measure(x, atFrame) {
  const e = frames(highpass(x));
  const away = [], near = [];
  for (let k = 0; k < e.length; k++) {
    if (Math.abs(k - atFrame) <= 5) { near.push(e[k]); }
    else if (Math.abs(k - atFrame) > 30) { away.push(e[k]); }
  }
  away.sort((a, b) => a - b);
  const p99 = away.length ? away[Math.min(away.length - 1, Math.floor(away.length * 0.99))] : 0;
  const spike = dB(Math.max(...near)) - dB(p99);

  /* how fast it arrived, for anything that came out of silence */
  const w = frames(x);
  let acc = 0, n = 0;
  for (let k = Math.floor(w.length * 0.8); k < w.length; k++) { acc += w[k] * w[k]; n++; }
  const settled = Math.sqrt(acc / Math.max(1, n));
  let before = 0;
  for (let k = Math.max(0, atFrame - 60); k < atFrame; k++) { if (w[k] > before) { before = w[k]; } }
  let rise = null;
  if (before < settled * 1e-3 && settled > 1e-6) {
    let lo = -1;
    for (let k = atFrame; k < w.length; k++) {
      if (lo < 0 && w[k] > settled * 0.01) { lo = k; }
      if (lo >= 0 && w[k] > settled * 0.708) { rise = k - lo; break; }
    }
  }
  return { spike, p99, rise };
}

/* `warm` is a change made `gap` ms before the one being measured, so a second
   colour picked while the first is still crossfading is measured at the
   second press and not at the first. */
function probe(name, opts, change, { pre = 400, post = 900, warm = null, gap = 0 } = {}) {
  const p = make(opts);
  const preN = Math.round(pre / 1000 * FS / RQ) * RQ;
  const gapN = Math.round(gap / 1000 * FS / RQ) * RQ;
  const postN = Math.round(post / 1000 * FS / RQ) * RQ;
  const L = new Float32Array(preN + gapN + postN), R = new Float32Array(preN + gapN + postN);
  render(p, preN / RQ, [L, R], 0);
  if (warm) { warm(p); render(p, gapN / RQ, [L, R], preN); }
  change(p);
  render(p, postN / RQ, [L, R], preN + gapN);
  const atFrame = Math.round((preN + gapN) / FRAME);
  const a = measure(L, atFrame), b = measure(R, atFrame);
  const spike = Math.max(a.spike, b.spike);
  const rise = a.rise === null ? b.rise : (b.rise === null ? a.rise : Math.min(a.rise, b.rise));
  const bad = spike > JUMP_BAR || (rise !== null && rise < RISE_BAR);
  const riseTxt = rise === null ? "" : `   rise ${String(rise).padStart(3)} ms`;
  console.log(`${bad ? "CLICK" : "ok   "} ${name.padEnd(40)} spike ${spike.toFixed(1).padStart(6)} dB${riseTxt}`);
  return bad ? 1 : 0;
}

let bad = 0;
const loud = { level: 0.8, colour: 1 };

console.log("colour changes, one to each of the other five");
for (let k = 0; k < 6; k++) {
  if (k === 1) { continue; }
  bad += probe(`pink to ${COLOURS[k]}`, loud, p => p.handle({ t: "colour", v: k }));
}
console.log("\ncolour changed again while the first change is still crossfading");
for (const gap of [10, 40, 80, 119]) {
  bad += probe(`pink to violet, brown ${String(gap).padStart(3)} ms in`, loud,
    p => p.handle({ t: "colour", v: 2 }),
    { warm: p => p.handle({ t: "colour", v: 4 }), gap });
  bad += probe(`brown to violet, white ${String(gap).padStart(3)} ms in`, { level: 0.8, colour: 2 },
    p => p.handle({ t: "colour", v: 0 }),
    { warm: p => p.handle({ t: "colour", v: 4 }), gap });
}

console.log("\nlevel moved");
bad += probe("level 0.8 to 0.2", loud, p => p.handle({ t: "level", v: 0.2 }));
bad += probe("level 0.8 to 0", loud, p => p.handle({ t: "level", v: 0 }));
bad += probe("level 0 to 0.8", { level: 0, colour: 1 }, p => p.handle({ t: "level", v: 0.8 }));

console.log("\nevery bed brought up out of nothing, and taken back down");
for (let i = 0; i < 10; i++) {
  bad += probe(`${BEDS[i]} 0 to 0.8`, { level: 0, beds: Array(10).fill(0) }, p => p.handle({ t: "bed", i, v: 0.8 }));
  const on = Array(10).fill(0); on[i] = 0.8;
  bad += probe(`${BEDS[i]} 0.8 to 0`, { level: 0, beds: on }, p => p.handle({ t: "bed", i, v: 0 }));
}

console.log("\nthe whole machine changed at once");
bad += probe("ten beds up, all silenced", { level: 0.4, beds: Array(10).fill(0.6) },
  p => p.handle({ t: "beds", v: Array(10).fill(0) }));
bad += probe("preset swap, colour level and beds", { level: 0.3, colour: 1, beds: [0.2, 0, 0, 0, 0, 0, 0, 0, 0, 0.6] }, p => {
  p.handle({ t: "colour", v: 2 });
  p.handle({ t: "level", v: 0.8 });
  p.handle({ t: "beds", v: [0, 0.7, 0.2, 0, 0, 0, 0, 0, 0, 0] });
});

console.log(`\n${bad} click${bad === 1 ? "" : "s"}: jump over ${JUMP_BAR} dB or rise under ${RISE_BAR} ms`);
process.exit(bad ? 1 : 0);
