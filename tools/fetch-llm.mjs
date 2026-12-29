#!/usr/bin/env node
/* Fetches the language models /llm/ runs: the WebLLM runtime, one WebGPU
   library per model, and every weight shard.

   /tools/llm.html loads a model into the visitor's own GPU and talks to it
   there. Nothing about that is remote once the page is open, and this script
   is what makes that true: the runtime, the per-model WebAssembly library and
   every byte of every weight come off this origin. The upstream copies live
   on npm, on raw.githubusercontent.com and on Hugging Face, and each one is
   pinned by sha256 here before it is opened.

   The output goes to llm/ at the repository root, which deploy.sh mirrors to
   dist/llm/. Not under assets/: build.mjs copies assets wholesale into every
   scratch build, and the shelf is gigabytes.

     tools/fetch-llm.mjs                fetch, verify, write llm/
     tools/fetch-llm.mjs --check        verify llm/ against the pins, no network
     tools/fetch-llm.mjs --hashes       print the pin tables for a new version
     tools/fetch-llm.mjs --only=quick   one model, so the heavy end can be a
                                        second run
     tools/fetch-llm.mjs --wire=f.json  fold measured download figures into the
                                        manifest

   ---------- how a model is served ----------

   MLC publishes a model as a directory: mlc-chat-config.json, tokenizer.json,
   tensor-cache.json, and a run of params_shard_N.bin holding the quantised
   weights. tensor-cache.json is the index: one entry per shard, and inside it
   one record per tensor with the byte range it occupies in that shard.

   Cloudflare Pages refuses a file over 25 MiB and the shards are 30 to 500 MB,
   so they cannot ship as they are. Splitting them at tensor boundaries and
   rewriting the offsets would keep every file static, and it does not work:
   the embedding table of every model here is a single record larger than the
   limit on its own (509 MB in the 9B), and a record is decoded in one piece.

   So the shards are split at 24 MiB with no regard for what is inside them,
   and the page puts them back. What makes that clean rather than a patch on
   somebody else's fetch is where the join happens. WebLLM reads a shard
   through an artifact store keyed by URL, and it only goes to the network for
   a URL the store does not already hold. The page therefore downloads the
   parts itself, joins them, and writes the result into that store under the
   URL the shard would have had. WebLLM then finds every shard already there
   and fetches nothing. One consequence worth stating: the shard URLs in
   tensor-cache.json name files that do not exist on the server, and nothing
   ever asks for them, because the page fills the store before the engine is
   told to load.

   The store is IndexedDB, asked for with appConfig.cacheBackend, and not the
   Cache API that WebLLM uses by default. Chrome's Cache API refuses a single
   entry much over 192 MB: measured, 192 MB goes in and 256 MB comes back
   "Unexpected internal error" by put and by add alike, while IndexedDB took
   485 MB in the same test. Three of the five models here have a shard bigger
   than that.

   That also means the download is the browser's to keep. A second visit finds
   the shards still there and starts in seconds, which is what the shelf reads
   to say which models are already on this device.

   ---------- where the files sit ----------

   llm/mlc-ai/<repo>/resolve/<commit>/ is the upstream path, kept. Two reasons.
   It says on the tin which repository and which commit each directory came
   from, so the tree is its own provenance. And WebLLM rewrites any model URL
   that does not already look like a Hugging Face resolve path, appending
   resolve/main/ to it before it reads anything; a directory named the way the
   original is named is left alone.

   ---------- what is pinned ----------

   A Hugging Face resolve URL carrying a commit sha is content addressed, so
   the commit in MODELS is already a pin. It is not this repository's pin, so
   every upstream file is also hashed: one sha256 per model over its files
   concatenated in a fixed order, which is one line here instead of six
   hundred. What actually ships is covered the way os/ is: llm/parts.json
   carries a sha256 for every file under llm/ and is itself pinned below. */
import { createHash } from "crypto";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, copyFileSync, openSync, readSync, closeSync } from "fs";
import { join, dirname, relative } from "path";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "llm");
const WORK = process.env.WORK || "/var/tmp/llm-fetch";
const LIMIT = 25 * 1024 * 1024;
/* One part under the limit, with room to spare for whatever a host adds. The
   9B is 509 MB in its largest shard, which is 22 parts of this size. */
const PART = 24 * 1024 * 1024;
const MODE = process.argv[2] || "";
const MB = 1024 * 1024;

/* ---------- the runtime ----------
   web-llm, Apache 2.0, mlc-ai/web-llm. From npm rather than from a CDN or a
   GitHub tag: the npm version is immutable, and the published bundle is one
   ES module with tvmjs, the tokenizer and its WebAssembly all inside it, so
   the page loads exactly one script and that script asks for nothing. */
const WEBLLM_VERSION = "0.2.84";
/* The model libraries are versioned separately from the package and the
   package names the pair, so both come from the same release. */
const MODEL_VERSION = "v0_2_84/base";
const LIBS_COMMIT = "025bcaf3780fa8254f5e5efd3bfea0a5397248f4";
const LIBS = `https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/${LIBS_COMMIT}/web-llm-models/${MODEL_VERSION}/`;
const NPM = `https://registry.npmjs.org/@mlc-ai/web-llm/-/web-llm-${WEBLLM_VERSION}.tgz`;
const HF = "https://huggingface.co/";

/* ---------- the shelf ----------
   Five tiers, in the order the page shows them. Each one was decided by
   running every plausible candidate in that tier through the same six prompts
   at the same settings; the transcripts and the ranking are in docs/LLM.md,
   and `beat` names what this one was chosen over.

   `mlc` is the model id in WebLLM's own prebuilt list, `commit` the Hugging
   Face commit its files are taken from, `vram` the figure WebLLM publishes
   for it, and `overrides` the settings WebLLM's prebuilt record applies on
   top of the model's own config. All q4f16_1: four bit weights, sixteen bit
   arithmetic, which is what a browser GPU is quickest at and what every one
   of these was compiled for. */
const MODELS = [
  {
    id: "tiny", tier: "Tiny", name: "SmolLM2 360M",
    mlc: "SmolLM2-360M-Instruct-q4f16_1-MLC",
    repo: "mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC",
    commit: "3a622fd89e0216e8bb10c410c007c786baa8a033",
    vram: 376.06, params: "360M", licence: "Apache 2.0, HuggingFaceTB",
    blurb: "The smallest thing here, for a machine that will not hold more. It loses the thread after about two turns.",
    beat: "SmolLM2 135M",
    overrides: { context_window_size: 4096 }
  },
  {
    id: "quick", tier: "Quick", name: "Qwen3.5 0.8B",
    mlc: "Qwen3.5-0.8B-q4f16_1-MLC",
    repo: "mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC",
    commit: "0ec138972555613c1d7812a821778ad0398c8790",
    vram: 1629.49, params: "0.8B", licence: "Apache 2.0, Alibaba",
    blurb: "Runs on almost anything, phones included.",
    beat: "Qwen3 0.6B, Qwen2.5 0.5B",
    thinking: true,
    overrides: { context_window_size: 4096, max_history_size: 1 }
  },
  {
    id: "middle", tier: "Middle", name: "Qwen3.5 2B",
    mlc: "Qwen3.5-2B-q4f16_1-MLC",
    repo: "mlc-ai/Qwen3.5-2B-q4f16_1-MLC",
    commit: "dd74e9c8a20c4546df85c844103bff87b6dcacad",
    vram: 2245.44, params: "2B", licence: "Apache 2.0, Alibaba",
    blurb: "Enough model to be useful, small enough for a laptop.",
    beat: "Qwen3 1.7B, SmolLM2 1.7B",
    thinking: true,
    overrides: { context_window_size: 4096, max_history_size: 1 }
  },
  {
    id: "good", tier: "Good", name: "Qwen3 4B",
    mlc: "Qwen3-4B-q4f16_1-MLC",
    repo: "mlc-ai/Qwen3-4B-q4f16_1-MLC",
    commit: "a5c9fab855e3ccbdfed2e7e69683d75f30332161",
    vram: 3431.59, params: "4B", licence: "Apache 2.0, Alibaba",
    blurb: "Wants a desktop graphics card and repays it.",
    beat: "Phi-4-mini, which would not load at all, and Qwen2.5 3B",
    thinking: true,
    overrides: { context_window_size: 4096 }
  },
  {
    id: "fun", tier: "For fun", name: "Qwen3.5 9B",
    mlc: "Qwen3.5-9B-q4f16_1-MLC",
    repo: "mlc-ai/Qwen3.5-9B-q4f16_1-MLC",
    commit: "c7c5d3f5a81e37b8facbb72970940a1b131314a8",
    vram: 6433.01, params: "9B", licence: "Apache 2.0, Alibaba",
    blurb: "Will not run for most people. Read the warning first.",
    beat: "Qwen3 8B, though neither would load on the card this was built on",
    thinking: true,
    warn: true,
    overrides: { context_window_size: 4096, max_history_size: 1 }
  }
];

/* The four files WebLLM reads out of a model directory, in the order they are
   hashed. Everything else in an MLC repository (vocab.json, merges.txt, the
   readme) is never opened by the runtime and is not shipped. */
const FLAT = ["mlc-chat-config.json", "tensor-cache.json", "tokenizer.json"];

/* sha256 of every source. The model entries are one hash over that model's
   files concatenated in order: the three flat files, then the shards in the
   order tensor-cache.json lists them, then the model library. Written by
   --hashes and pasted here; a download that does not match is refused. */
const SOURCE_SHA = {
  "https://registry.npmjs.org/@mlc-ai/web-llm/-/web-llm-0.2.84.tgz": "05051196e25ecb2123f145ef963e9fbf54ade6a5fb0d1322e25f887e8d8f2a62",
  "SmolLM2-360M-Instruct-q4f16_1-MLC": "261fd90b18210e4ab3006c0d59ac0ea48540eb0a59a6cfa5bedba06bedab7533",
  "Qwen3.5-0.8B-q4f16_1-MLC": "47cb419b11f79358740c4c722cb2dbb4ef7cd76e967f211dfc4f3e79e5dc7633",
  "Qwen3.5-2B-q4f16_1-MLC": "81389970e06bc177fe245bc28f843902e4d9b7d5fa2b500554eb4ec28c08cf25",
  "Qwen3-4B-q4f16_1-MLC": "13001252c2344358e5ddc99996ca332d7f24fb98eb69cb4e72ea82b0750acbdd",
  "Qwen3.5-9B-q4f16_1-MLC": "9e9971b9b41ab033a1c4eded5bdf09f742bc43d46511996814c11b83df57f05a",
};

/* sha256 of the vendored runtime, keyed by path under llm/. The weights are
   not in here: they are hundreds of parts and the table would be longer than
   the script. llm/parts.json carries one line per shipped file and is itself
   pinned below, which comes to the same guarantee. */
const HASHES = {
  "web-llm/LICENSE": "d412ab9d5ac17e6931705aac01e5a0d323da5acd2e89a2c19aa8fc05becc59ad",
  "web-llm/web-llm.js": "4917bf1b8969ca20a0b74b2773cbc9c14f77ce7427df491cd56c252f9a6070c7",
};

const PARTS_SHA = "edb68e174e82d9af7cb1d325c51ca7d2305515cfa12d19aa58b7d9aace145043";

const sha256 = buf => createHash("sha256").update(buf).digest("hex");
const fileHash = p => sha256(readFileSync(p));
const mb = n => n >= MB ? (n / MB).toFixed(1) + " MB" : (n / 1024).toFixed(1) + " KB";

function hashBig(paths) {
  const h = createHash("sha256");
  const buf = Buffer.alloc(4 * MB);
  for (const p of paths) {
    const fd = openSync(p, "r");
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (!n) { break; }
      h.update(buf.subarray(0, n));
    }
    closeSync(fd);
  }
  return h.digest("hex");
}

function walk(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { out.push(...walk(p, base)); } else { out.push(relative(base, p)); }
  }
  return out;
}

/* A fetch that gives up rather than half-writing: a truncated shard is the
   input to a sha256 of the whole model, so it has to fail loudly here and not
   quietly later. */
async function download(url, dest, expect) {
  if (existsSync(dest) && statSync(dest).size > 0 && (!expect || statSync(dest).size === expect)) { return statSync(dest).size; }
  mkdirSync(dirname(dest), { recursive: true });
  let last;
  for (let go = 0; go < 5; go++) {
    try {
      const res = await fetch(url);
      if (!res.ok) { throw new Error(`${res.status}`); }
      const buf = Buffer.from(await res.arrayBuffer());
      if (expect && buf.length !== expect) { throw new Error(`${buf.length} bytes, wanted ${expect}`); }
      writeFileSync(dest, buf);
      return buf.length;
    } catch (e) { last = e; }
  }
  throw new Error(`${url}: ${last.message}`);
}

/* Splitting, the way the page will ask for it back: fixed size pieces named by
   their index, so the page needs the count and nothing else. */
function split(file, into, stem) {
  const size = statSync(file).size;
  const count = Math.ceil(size / PART);
  const fd = openSync(file, "r");
  const names = [];
  const buf = Buffer.alloc(PART);
  for (let i = 0; i < count; i++) {
    const n = readSync(fd, buf, 0, PART, i * PART);
    const name = `${stem}-${i}`;
    writeFileSync(join(into, name), buf.subarray(0, n));
    names.push(name);
  }
  closeSync(fd);
  return names;
}

async function vendorRuntime(seen, record) {
  console.log(`==> web-llm ${WEBLLM_VERSION}`);
  const tgz = join(WORK, `web-llm-${WEBLLM_VERSION}.tgz`);
  await download(NPM, tgz);
  const got = fileHash(tgz);
  if (SOURCE_SHA[NPM] && SOURCE_SHA[NPM] !== got) {
    throw new Error(`${NPM}\n    expected ${SOURCE_SHA[NPM]}\n    got      ${got}`);
  }
  if (!SOURCE_SHA[NPM]) { seen[NPM] = got; }
  const src = join(WORK, `web-llm-${WEBLLM_VERSION}`);
  rmSync(src, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  const { execFileSync } = await import("child_process");
  execFileSync("tar", ["xzf", tgz, "-C", src]);
  const dir = join(OUT, "web-llm");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let total = 0;
  for (const [from, to] of [["package/lib/index.js", "web-llm.js"], ["package/LICENSE", "LICENSE"]]) {
    const f = join(src, from);
    if (!existsSync(f)) { throw new Error(`web-llm: ${from} is not in the package`); }
    copyFileSync(f, join(dir, to));
    total += record(`web-llm/${to}`, join(dir, to)).size;
  }
  console.log(`    2 files, ${mb(total)}`);
  return { version: WEBLLM_VERSION, modelVersion: MODEL_VERSION, libsCommit: LIBS_COMMIT, bytes: total };
}

/* Two of these running at once share the work directory and both write
   manifest.json and parts.json, and what comes out is a manifest missing
   whichever model the other one was on. The second one refuses to start. */
function lock() {
  const at = join(WORK, "lock");
  mkdirSync(WORK, { recursive: true });
  if (existsSync(at)) {
    const pid = Number(readFileSync(at, "utf8"));
    let alive = false;
    try { process.kill(pid, 0); alive = true; } catch { alive = false; }
    if (alive) { throw new Error(`another fetch-llm is already running as pid ${pid}. Wait for it, or remove ${at} if it is gone.`); }
  }
  writeFileSync(at, String(process.pid));
  const drop = () => { try { rmSync(at); } catch { /* going down anyway */ } };
  process.on("exit", drop);
  process.on("SIGINT", () => { drop(); process.exit(130); });
}

async function fetchAll(only) {
  lock();
  mkdirSync(WORK, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  const seen = {};
  const record = (rel, p) => {
    const size = statSync(p).size;
    if (size > LIMIT) { throw new Error(`llm/${rel} is ${mb(size)}, over the ${mb(LIMIT)} Pages limit`); }
    if (rel.startsWith("web-llm/")) {
      const h = fileHash(p);
      if (HASHES[rel] && HASHES[rel] !== h) { throw new Error(`llm/${rel}: hash changed\n    pinned ${HASHES[rel]}\n    got    ${h}`); }
      if (!HASHES[rel]) { seen[rel] = h; }
    }
    return { size };
  };

  const manifest = existsSync(join(OUT, "manifest.json"))
    ? JSON.parse(readFileSync(join(OUT, "manifest.json"), "utf8"))
    : { generated: null, webllm: null, limit: LIMIT, models: [] };
  const previous = new Map((manifest.models || []).map(m => [m.id, m]));
  const parts = existsSync(join(OUT, "parts.json"))
    ? JSON.parse(readFileSync(join(OUT, "parts.json"), "utf8"))
    : {};

  const webllm = await vendorRuntime(seen, record);

  const shelf = [];
  for (const m of MODELS) {
    if (only.length && !only.includes(m.id)) {
      const old = previous.get(m.id);
      if (old) { shelf.push(old); }
      continue;
    }
    console.log(`==> ${m.id}: ${m.name} (${m.mlc})`);
    const rel = `${m.repo}/resolve/${m.commit}`;
    const dir = join(OUT, rel);
    const cache = join(WORK, m.mlc);
    mkdirSync(cache, { recursive: true });
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, "p"), { recursive: true });
    const at = f => `${HF}${m.repo}/resolve/${m.commit}/${f}`;

    /* the three flat files first, because tensor-cache.json names the shards */
    let bytes = 0;
    const order = [];
    for (const f of FLAT) {
      const to = join(cache, f);
      bytes += await download(at(f), to);
      order.push(to);
    }
    const index = JSON.parse(readFileSync(join(cache, "tensor-cache.json"), "utf8"));
    const shards = index.records.map(r => r.dataPath);
    if (!shards.length) { throw new Error(`${m.id}: tensor-cache.json lists no shards`); }

    for (let i = 0; i < shards.length; i++) {
      const to = join(cache, shards[i]);
      bytes += await download(at(shards[i]), to);
      order.push(to);
      process.stdout.write(`\r    ${i + 1}/${shards.length} shards, ${mb(bytes)}   `);
    }
    const lib = `${m.mlc.replace(/-MLC$/, "")}_cs1k-webgpu.wasm`;
    const libAt = join(cache, "lib.wasm");
    const libBytes = await download(LIBS + lib, libAt);
    order.push(libAt);
    process.stdout.write(`\r    ${shards.length} shards and the library, ${mb(bytes + libBytes)}          \n`);

    const digest = hashBig(order);
    const want = SOURCE_SHA[m.mlc];
    if (want && digest !== want) {
      throw new Error(`${m.id}: the upstream files are not the ones pinned\n    pinned ${want}\n    got    ${digest}`);
    }
    if (!want) { seen[m.mlc] = digest; }

    /* what ships: the flat files and the library whole, the shards in pieces */
    const files = [];
    for (const f of [...FLAT, "lib.wasm"]) {
      const from = f === "lib.wasm" ? libAt : join(cache, f);
      copyFileSync(from, join(dir, f));
      record(`${rel}/${f}`, join(dir, f));
      files.push(f);
    }
    const out = [];
    for (let i = 0; i < shards.length; i++) {
      const names = split(join(cache, shards[i]), join(dir, "p"), String(i));
      for (const n of names) { record(`${rel}/p/${n}`, join(dir, "p", n)); files.push("p/" + n); }
      out.push({ path: shards[i], bytes: statSync(join(cache, shards[i])).size, parts: names.length });
    }

    const shipped = files.reduce((n, f) => n + statSync(join(dir, f)).size, 0);
    console.log(`    ${files.length} files, ${mb(shipped)} on disk, ${out.reduce((n, s) => n + s.parts, 0)} parts of ${mb(PART)}`);

    const old = previous.get(m.id);
    shelf.push({
      id: m.id, tier: m.tier, name: m.name, mlc: m.mlc, params: m.params,
      blurb: m.blurb, beat: m.beat, licence: m.licence,
      vram: m.vram, thinking: !!m.thinking, warn: !!m.warn,
      dir: rel + "/",
      bytes: shipped, wire: old && old.wire && old.bytes === shipped ? old.wire : null,
      files: files.length, part: PART,
      overrides: m.overrides,
      shards: out,
      source: `${HF}${m.repo}/tree/${m.commit}`, sha256: digest
    });
    parts[m.id] = files.map(f => [`${rel}/${f}`, fileHash(join(dir, f))]);
  }

  shelf.sort((a, b) => MODELS.findIndex(m => m.id === a.id) - MODELS.findIndex(m => m.id === b.id));

  /* anything under llm/ this run did not account for is stale: an old commit
     of a model still on the shelf as much as a model that has left it */
  const live = new Set(shelf.map(m => m.id));
  for (const k of Object.keys(parts)) { if (!live.has(k)) { delete parts[k]; } }
  const kept = new Set(shelf.map(m => join(OUT, m.dir)));
  const owner = join(OUT, "mlc-ai");
  if (existsSync(owner)) {
    for (const repo of readdirSync(owner)) {
      const rd = join(owner, repo, "resolve");
      if (!existsSync(rd)) { continue; }
      for (const commit of readdirSync(rd)) {
        if (!kept.has(join(rd, commit) + "/")) {
          console.log(`==> removing llm/mlc-ai/${repo}/resolve/${commit}, not on the shelf`);
          rmSync(join(rd, commit), { recursive: true, force: true });
        }
      }
      if (!readdirSync(rd).length) { rmSync(join(owner, repo), { recursive: true, force: true }); }
    }
  }

  writeFileSync(join(OUT, "parts.json"), JSON.stringify(parts, null, 0));
  writeFileSync(join(OUT, "manifest.json"), JSON.stringify({
    generated: new Date().toISOString(),
    webllm,
    limit: LIMIT,
    part: PART,
    models: shelf
  }, null, 1));

  let files = 0, total = 0;
  for (const rel of walk(OUT)) { files++; total += statSync(join(OUT, rel)).size; }
  console.log(`\n==> llm/ is ${files} files, ${mb(total)}, ${shelf.length} models`);

  const unpinned = Object.keys(seen);
  if (unpinned.length) {
    console.log(`${unpinned.length} hashes are not pinned yet. Run with --hashes and paste the tables in.`);
  }
}

/* --check: is llm/ exactly what the pins say? No network. Run by deploy.sh, so
   a missing or altered file stops the deploy before it ships a page whose
   every load fails. */
function check() {
  let bad = 0, n = 0, total = 0;
  const keys = Object.keys(HASHES);
  if (!keys.length || !PARTS_SHA) { console.log("    nothing pinned, run --hashes"); return false; }
  for (const k of keys) {
    const p = join(OUT, k);
    n++;
    if (!existsSync(p)) { console.log(`    MISSING llm/${k}`); bad++; continue; }
    total += statSync(p).size;
    if (fileHash(p) !== HASHES[k]) { console.log(`    CHANGED llm/${k}`); bad++; }
  }
  const pj = join(OUT, "parts.json");
  if (!existsSync(pj) || fileHash(pj) !== PARTS_SHA) {
    console.log("    parts.json is missing or not the one that is pinned");
    return false;
  }
  n++;
  total += statSync(pj).size;
  const parts = JSON.parse(readFileSync(pj, "utf8"));
  for (const [id, files] of Object.entries(parts)) {
    let missing = 0, changed = 0;
    for (const [rel, want] of files) {
      const p = join(OUT, rel);
      n++;
      if (!existsSync(p)) { missing++; continue; }
      const size = statSync(p).size;
      total += size;
      if (size > LIMIT) { console.log(`    TOO BIG llm/${rel}, ${mb(size)}`); bad++; }
      if (fileHash(p) !== want) { changed++; }
    }
    if (missing) { console.log(`    ${id}: ${missing} files missing`); bad += missing; }
    if (changed) { console.log(`    ${id}: ${changed} files changed`); bad += changed; }
  }
  const manifest = join(OUT, "manifest.json");
  if (!existsSync(manifest)) { console.log("    MISSING llm/manifest.json"); bad++; }
  else { n++; total += statSync(manifest).size; }
  console.log(`    web-llm ${WEBLLM_VERSION}, ${Object.keys(parts).length} models, ${n} files, ${mb(total)}, ${bad ? bad + " problems" : "all match"}`);
  return bad === 0;
}

/* Three tables, in the shape they are pasted in above. */
function printHashes() {
  const src = [];
  const tgz = join(WORK, `web-llm-${WEBLLM_VERSION}.tgz`);
  if (existsSync(tgz)) { src.push(`  "${NPM}": "${fileHash(tgz)}",`); }
  for (const m of MODELS) {
    const cache = join(WORK, m.mlc);
    if (!existsSync(cache)) { continue; }
    const idx = join(cache, "tensor-cache.json");
    if (!existsSync(idx)) { continue; }
    const shards = JSON.parse(readFileSync(idx, "utf8")).records.map(r => r.dataPath);
    const order = [...FLAT.map(f => join(cache, f)), ...shards.map(s => join(cache, s)), join(cache, "lib.wasm")];
    if (!order.every(existsSync)) { continue; }
    src.push(`  "${m.mlc}": "${hashBig(order)}",`);
  }
  const out = [];
  const dir = join(OUT, "web-llm");
  if (existsSync(dir)) {
    for (const rel of walk(dir)) { out.push(`  "web-llm/${rel}": "${fileHash(join(dir, rel))}",`); }
  }
  const pj = join(OUT, "parts.json");
  console.log("const SOURCE_SHA = {\n" + src.join("\n") + "\n};\n\nconst HASHES = {\n" + out.join("\n") + "\n};\n");
  console.log(`const PARTS_SHA = "${existsSync(pj) ? fileHash(pj) : ""}";`);
}

/* `wire` is measured, never estimated: a harness loads each model in a real
   browser with the network log open and counts the bytes of that model's own
   files. This folds the answer into the manifest, because the manifest is what
   the page reads and a number nobody can see is not a number. */
function foldWire(from) {
  const measured = JSON.parse(readFileSync(from, "utf8"));
  const at = join(OUT, "manifest.json");
  const manifest = JSON.parse(readFileSync(at, "utf8"));
  let n = 0;
  const missing = [];
  for (const m of manifest.models) {
    const w = measured[m.id];
    if (w && typeof w.wire === "number" && w.wire > 0) {
      m.wire = w.wire;
      /* the card and the clock are only worth recording for a run that got as
         far as answering. A load that lost the device measured a download and
         nothing else. */
      if (w.ok && typeof w.gpuMB === "number") { m.gpuMB = w.gpuMB; } else { delete m.gpuMB; }
      if (w.ok && typeof w.loadMs === "number") { m.loadMs = w.loadMs; } else { delete m.loadMs; }
      if (w.ok && typeof w.tps === "number" && w.tps > 0) { m.tps = Number(w.tps.toFixed(1)); } else { delete m.tps; }
      n++;
    } else if (m.wire == null) { missing.push(m.id); }
  }
  writeFileSync(at, JSON.stringify(manifest, null, 1));
  console.log(`    ${n} of ${manifest.models.length} models have a measured download`);
  if (missing.length) { console.log(`    still unmeasured: ${missing.join(", ")}`); }
}

if (MODE.startsWith("--wire=")) {
  foldWire(MODE.slice(7));
} else if (MODE === "--check") {
  process.exit(check() ? 0 : 1);
} else if (MODE === "--hashes") {
  printHashes();
} else {
  const only = process.argv.slice(2).filter(a => a.startsWith("--only="))
    .flatMap(a => a.split("=")[1].split(","));
  await fetchAll(only);
  console.log("==> done");
}
