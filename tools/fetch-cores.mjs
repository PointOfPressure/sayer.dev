#!/usr/bin/env node
/* Fetches the console: EmulatorJS and the libretro cores it drives.

   /console/ plays the visitor's own cartridges. Nothing playable is fetched
   here and nothing playable ever ships: this script fetches the emulator and
   one core per system, which are programs, not games. The ROM comes off the
   visitor's own disk, stays in their own browser, and is never uploaded.
   That is the whole legal position of the page and it is why this file has
   no games table the way tools/fetch-dos.mjs does.

   EmulatorJS is GPL-3.0 (EmulatorJS/EmulatorJS on GitHub). Its cores are
   libretro cores compiled to WebAssembly, each carrying its own licence
   inside its .data pack, which the page shows. The licence text is taken
   from the SPDX list at a pinned commit and shipped alongside, because
   gnu.org answers a script with a 403.

   Every artefact comes from the version-pinned path on EmulatorJS's own
   CDN, is checked against a sha256 written here, and is then served from
   this site. The CDN is never touched at page load.

     tools/fetch-cores.mjs           fetch, verify, write cores/
     tools/fetch-cores.mjs --check   verify cores/ against the pins, no network
     tools/fetch-cores.mjs --hashes  print the pin tables for a new version

   The work directory keeps the downloads, so a second run is a copy. Set
   WORK=/some/dir to move it.

   ---- why each core has the variant it has ----

   EmulatorJS asks for `<core>[-thread][-legacy]-wasm.data`. Which one it
   asks for is not a choice the page makes, it is worked out at run time from
   two things: whether the browser has WebGL2, and what the core's own
   cores/reports/<core>.json says. The rule, from downloadGameCore() in
   emulator.min.js:

     webgl2Enabled = report.options.defaultWebGL2 (absent counts as false)
     suffix        = (supportsWebgl2 && webgl2Enabled) ? "" : "-legacy"

   So a core whose report says nothing about WebGL2 is always fetched as
   -legacy, however good the visitor's machine is, and shipping the plain
   build for it would ship a file nobody ever downloads. A core whose report
   does claim WebGL2 needs both: the plain build for machines that have
   WebGL2 and the -legacy build for machines that do not.

   `variants` below is that decision, and fetchAll() re-reads every report
   and refuses to run if the report and the table have drifted apart, so a
   version bump that changes a core's defaults cannot ship silently. */
import { createHash } from "crypto";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, copyFileSync } from "fs";
import { join, dirname, basename, relative } from "path";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "cores");
const WORK = process.env.WORK || "/tmp/cores-fetch";
const LIMIT = 25 * 1024 * 1024;
const MODE = process.argv[2] || "";

/* 4.2.3 is the newest stable release. 4.3.0-pre adds Intellivision and a 3DS
   core and is a pre-release; the page is better off on the tested one, and
   docs/console.md records what that costs us. */
const EJS_VERSION = "4.2.3";
const CDN = `https://cdn.emulatorjs.org/${EJS_VERSION}/data/`;
const SPDX = "https://raw.githubusercontent.com/spdx/license-list-data/c4a7237ec8f4654e867546f9f409749300f1bf4c/text/GPL-3.0-only.txt";

/* The emulator itself. loader.js is deliberately not here: it reads a wall
   of window.EJS_* globals and then builds the object, and assets/js/console.js
   builds the same object directly with the config it wants. */
const RUNTIME = [
  ["emulator.min.js", "emulator.min.js"],
  ["emulator.min.css", "emulator.min.css"],
  ["version.json", "version.json"],
  /* the archive readers: a visitor's ROM is very often in a zip, and 7z and
     rar turn up too. EmulatorJS loads whichever it needs, on demand. */
  ["compression/extractzip.js", "compression/extractzip.js"],
  ["compression/extract7z.js", "compression/extract7z.js"],
  ["compression/libunrar.js", "compression/libunrar.js"],
  ["compression/libunrar.wasm", "compression/libunrar.wasm"]
];

/* One row per core we ship. `systems` is what EmulatorJS calls the machine,
   and is what console.js passes as the system; the first name in a row is
   the core EmulatorJS picks for those systems by default. */
const CORES = [
  { core: "fceumm", variants: ["-legacy"], systems: ["nes"] },
  { core: "snes9x", variants: ["-legacy"], systems: ["snes"] },
  { core: "gambatte", variants: ["-legacy"], systems: ["gb"] },
  { core: "mgba", variants: ["-legacy"], systems: ["gba"] },
  { core: "melonds", variants: ["", "-legacy"], systems: ["nds"] },
  { core: "mupen64plus_next", variants: ["", "-legacy"], systems: ["n64"] },
  { core: "beetle_vb", variants: ["-legacy"], systems: ["vb"] },
  { core: "genesis_plus_gx", variants: ["-legacy"], systems: ["segaMS", "segaGG", "segaMD", "segaCD"] },
  { core: "picodrive", variants: ["-legacy"], systems: ["sega32x"] },
  { core: "yabause", variants: ["-legacy"], systems: ["segaSaturn"] },
  { core: "pcsx_rearmed", variants: ["", "-legacy"], systems: ["psx"] },
  { core: "ppsspp", variants: ["-thread"], systems: ["psp"], assets: "cores/ppsspp-assets.zip" },
  { core: "mednafen_pce", variants: ["-legacy"], systems: ["pce"] },
  { core: "mednafen_pcfx", variants: ["-legacy"], systems: ["pcfx"] },
  { core: "mednafen_ngp", variants: ["-legacy"], systems: ["ngp"] },
  { core: "mednafen_wswan", variants: ["-legacy"], systems: ["ws"] },
  { core: "handy", variants: ["-legacy"], systems: ["lynx"] },
  { core: "virtualjaguar", variants: ["-legacy"], systems: ["jaguar"] },
  { core: "stella2014", variants: ["-legacy"], systems: ["atari2600"] },
  { core: "a5200", variants: ["-legacy"], systems: ["atari5200"] },
  { core: "prosystem", variants: ["-legacy"], systems: ["atari7800"] },
  { core: "gearcoleco", variants: ["-legacy"], systems: ["coleco"] },
  { core: "opera", variants: ["-legacy"], systems: ["3do"] },
  { core: "fbneo", variants: ["-legacy"], systems: ["arcade"] },
  { core: "mame2003_plus", variants: ["-legacy"], systems: ["mame"] },
  { core: "puae", variants: ["-legacy"], systems: ["amiga"] },
  { core: "vice_x64sc", variants: ["-legacy"], systems: ["c64"] },
  { core: "vice_xvic", variants: ["-legacy"], systems: ["vic20"] }
];

/* sha256 of every file downloaded, by url. Written by --hashes and pasted
   here; a download that does not match is refused. */
const SOURCE_SHA = {
  "https://raw.githubusercontent.com/spdx/license-list-data/c4a7237ec8f4654e867546f9f409749300f1bf4c/text/GPL-3.0-only.txt": "fb981668c18a279e285fc4d83fba1e836cc84dd4daa73c9697d3cfd2d8aca6e0",
};

/* sha256 of every file that ships, keyed by its path under cores/. Written
   by --hashes, pasted here, and what --check and the deploy guard verify. */
const HASHES = {
  "ejs/compression/extract7z.js": "4ac9933b995a516cb6b3ca4027db860278372a20c21c405d93ceb1998498853a",
  "ejs/compression/extractzip.js": "3cc825428724213acd43d30552a78008e0869b2326de17dee240dbff9ee2f629",
  "ejs/compression/libunrar.js": "bc35b98ec95020ec047f4762de3e66629741eee3826022195498d2a1e0fc102c",
  "ejs/compression/libunrar.wasm": "e4ea9bd0b13a9767916b424469e30205f47f267ecd9125ed56fb9ff0b9bc1b58",
  "ejs/cores/a5200-legacy-wasm.data": "f1813f8e316c59cd62ff93512389abb5a3471843557880fd3b2abd5f10d993b7",
  "ejs/cores/beetle_vb-legacy-wasm.data": "0a48fe957c002e01f7c5801765af36e5dd82410900727db5ac51459631aa888d",
  "ejs/cores/fbneo-legacy-wasm.data": "9dbb6242c028f4179549f324688b654353881beb552292f939bc6171a0828b5f",
  "ejs/cores/fceumm-legacy-wasm.data": "f1054b094e7149fd6278485bc1b2e51ff75c5259048ddb1134171e53d651f239",
  "ejs/cores/gambatte-legacy-wasm.data": "940a7381d51223c0be0c0f98d1a988d42cc98d03c27b392cbd29cb9f357b5f62",
  "ejs/cores/gearcoleco-legacy-wasm.data": "64de8d0c89b3e56d52c9419d5eae7f7f93d04a4dac36eedf543e4180ec9d2ca0",
  "ejs/cores/genesis_plus_gx-legacy-wasm.data": "2a1edeb68d7ec882149ed3cd5d3aa95a6ac231ebabaf82cdb56175a8b62967cc",
  "ejs/cores/handy-legacy-wasm.data": "6fadae42b263deca542d5de8ff6b663ebfbf03d2b013b89e980b9273b873bd84",
  "ejs/cores/mame2003_plus-legacy-wasm.data": "a01286082b7b2b83cc10e702afaf730f5effedb49e583a6ca73f59bc28b0c12a",
  "ejs/cores/mednafen_ngp-legacy-wasm.data": "694089f04886d400b3672077ec9f32f408df26a8b204af6b4f3723197ea749c8",
  "ejs/cores/mednafen_pce-legacy-wasm.data": "c3d6e52680175b5528964b2c506a462bfd330d856661f28c5a54f7114b9b9a4c",
  "ejs/cores/mednafen_pcfx-legacy-wasm.data": "77c01ee45a7c694f8397009636182b2a8b7557b0353c2ea7bade64ab4088ba3a",
  "ejs/cores/mednafen_wswan-legacy-wasm.data": "5f75fd9d9b93a5e807ef086843c603371eb1a17fed73ff7398e16c5f5ba72605",
  "ejs/cores/melonds-legacy-wasm.data": "9707c56d903daa699dbc725b065e63bc09834a94b143ee0f3b3c1520c6e3b54f",
  "ejs/cores/melonds-wasm.data": "f3ad9e42bb3ccd5c9bece23445b56e2d10d2cae8cc33a2c0591529d0a83cdfeb",
  "ejs/cores/mgba-legacy-wasm.data": "e300d2f368c82bf61d77c972c36e367cf16408ec3d50beede080337519a3d696",
  "ejs/cores/mupen64plus_next-legacy-wasm.data": "425072f4bf94eec02633cbe9b84f47d6803dc0ec1b3c3b8de3ebbd2eb5617c3f",
  "ejs/cores/mupen64plus_next-wasm.data": "2da1cbce9fda395e3ae83ca5787353baa159142d45ef3ea90f108b92524f76cc",
  "ejs/cores/opera-legacy-wasm.data": "41d3a7336cd304693c86974b50df5f7a90d9557077b01e0a1e928b3a38fe4f86",
  "ejs/cores/pcsx_rearmed-legacy-wasm.data": "88faee73d06c597a68a8b78e5621d97feefca134c64b623e65f0a900037456da",
  "ejs/cores/pcsx_rearmed-wasm.data": "fe5515f6c29f093f0e8c01824b213804f1f76eb9cb4c97c72fe2cc17606bfbc2",
  "ejs/cores/picodrive-legacy-wasm.data": "cc42b0c95e9edfd0e5c689211e8e85e45f4525be2d814af8ca9331ef90e0620b",
  "ejs/cores/ppsspp-assets.zip": "046f52792a06e3b6d07c8ff3961f11271102080760be4b2c38b1a3260054bad4",
  "ejs/cores/ppsspp-thread-wasm.data": "cb46c33a3a8444b707f7a03fe00414d916ab55a41e85fbf0c59611aa643252da",
  "ejs/cores/prosystem-legacy-wasm.data": "18cb399796b85461bd357bd17b08171b3728758eed170a9992dfc79ee071864e",
  "ejs/cores/puae-legacy-wasm.data": "8d49f7b0bdb83992904a5f9a0d4b0c12e6e6b9b2e9bb619095b5ca6e6547279b",
  "ejs/cores/reports/a5200.json": "956ea9075dd5c54c9bb1d0d819df0a7b867df05d7727a808e66fb5411374aab1",
  "ejs/cores/reports/beetle_vb.json": "7e7255fc5e211029d533ccec19458fd8a123a7a87319a2ae4d5c554622e50515",
  "ejs/cores/reports/fbneo.json": "d2c5e07c2afc2b53937f14b721d7d025ad599d111e9627fc77e9b3fd17450e70",
  "ejs/cores/reports/fceumm.json": "13dbbfba0ea1bea087c97c38f47dd49c3fb8f16c3f5ed5678dd75d352b737132",
  "ejs/cores/reports/gambatte.json": "a240a47bd6b2a38a6c46ee63c80bdcd24befbd50474453df4898d49282bd5f57",
  "ejs/cores/reports/gearcoleco.json": "6046e0af623369cac4924f521ff74c91c2644fedf4a677f48c9074ea7028e046",
  "ejs/cores/reports/genesis_plus_gx.json": "5936a8ce8d7f010d5bfdd8c3bba2b2414f103b3a703121e56f2724b24dbe7ff3",
  "ejs/cores/reports/handy.json": "995faa51abe88c8d68c1cbf044f2af63f7a0aca315c7c546d65cb63c57c8e60a",
  "ejs/cores/reports/mame2003_plus.json": "bda548626942b8878beb6de3487043eea80e633bd53dd69e7bae7457373a48a1",
  "ejs/cores/reports/mednafen_ngp.json": "c47ef44f074a6b67f9f328e8c39bb846fce0ceb0ead1053f59c44360fd722162",
  "ejs/cores/reports/mednafen_pce.json": "3c82092f1433cc2cf0d9265e137f44c5a80f5a7dfbfcb712ef659797299a67ca",
  "ejs/cores/reports/mednafen_pcfx.json": "43404cd63ee017b7a459b1b495af156a6688db74d2285709652c4c8cbdc326d0",
  "ejs/cores/reports/mednafen_wswan.json": "47abb197c89d5af5a1cbbf998e902db3f71f065303f7a2af29f78a9af4695b45",
  "ejs/cores/reports/melonds.json": "568f4ca9e4fb6ca8220d48047ae5ee3a7a1452c820b6718ef8b3888efed05a6a",
  "ejs/cores/reports/mgba.json": "08219f6c855a9d996f04ed21169bb0c5ac64d469a8a536468b9876205b5c268d",
  "ejs/cores/reports/mupen64plus_next.json": "270105553cec57fd1058c50e0541b8b89dbd30b2323fd70682036f6919b805cc",
  "ejs/cores/reports/opera.json": "0245b492b516ef4b1c0490e3f05dbeb1d74074ea767cd54fc34747e31b2a0203",
  "ejs/cores/reports/pcsx_rearmed.json": "93b99266955ab16e9aa0faa0d6338f4a29b50c197764dd48be945573a5b449c1",
  "ejs/cores/reports/picodrive.json": "2b09f29e095a003c15abf8e5bdfb0eaca96d6c6121183b3bd92ed85e860918d3",
  "ejs/cores/reports/ppsspp.json": "4816d70f1ba5f7081da671ca185d0e048035362df3329b532c7892d4bad343bb",
  "ejs/cores/reports/prosystem.json": "e76f6a0fa395b175f6ddde0b574a3cb358dca0c359c6fd37e68b85a549ba21ee",
  "ejs/cores/reports/puae.json": "a49ac77870e383d85894aaf791aa21bd104488a40e726c0b7aba8113a55094c8",
  "ejs/cores/reports/snes9x.json": "dc7ac963eb7935a7ac78956235ac0b8912ec785c57026336825aa2ed8031b3ad",
  "ejs/cores/reports/stella2014.json": "c9920b95db48f678294daa72a289c19846e74ba69ca6d6094a76fb9f560fb39a",
  "ejs/cores/reports/vice_x64sc.json": "5c50bc4ff5546a2c6fc4bb7949efd200ea0ac6b4723713e742fb659228e9a3aa",
  "ejs/cores/reports/vice_xvic.json": "9c3439164e63320da512deded61cdbfa37ce018eedb3995e9eb0af616a0198fe",
  "ejs/cores/reports/virtualjaguar.json": "b0480bce0c86509a2a90b25808369e5637db1d6003fdf83c0e3330df21db1110",
  "ejs/cores/reports/yabause.json": "8d32a3a96f0bcb1c6a1e82cfb48fabf11e3d817f9c4a6628a800fe1b0e31844e",
  "ejs/cores/snes9x-legacy-wasm.data": "7d427a575cefad98ff400493fa1d7e892da63fe7bab68979babd9cea0bfaaf3b",
  "ejs/cores/stella2014-legacy-wasm.data": "6dc81bb0c3c5833af69aa750491a6ecd547ec9b91c21bd55ed9a77d5b0a8dd08",
  "ejs/cores/vice_x64sc-legacy-wasm.data": "8a22bc81c0dd7104cd23ceec5117a9f47ca9503e280e4fbc9d0346f51b75253e",
  "ejs/cores/vice_xvic-legacy-wasm.data": "42067705c2fd9c3861247f0d251a1481a85b5c00fb7ba93798ed0fe65b9fdd70",
  "ejs/cores/virtualjaguar-legacy-wasm.data": "7bc810ba5a62377ccd59c859aa7904961e3d15480e06b9737fbd32d00bb8a887",
  "ejs/cores/yabause-legacy-wasm.data": "2ff77ea6321dfa5aa0e1960bc67cda7ac75a53d154c33beea8a0bae5c2e3c4b8",
  "ejs/emulator.min.css": "16406c60b2dc3b04ae9b115e308613e6f567a0cc7068e21d9d0c1e5030fb395e",
  "ejs/emulator.min.js": "a9bb75bc4a29d6c91047888057af14e17f4915a4619e6bc6e257dac5de1b6eed",
  "ejs/LICENSE-GPL-3.0.txt": "fb981668c18a279e285fc4d83fba1e836cc84dd4daa73c9697d3cfd2d8aca6e0",
  "ejs/version.json": "d8991427000a96fb97daefdb62178071e9bbff911760706148e584ae8d69f9e7",
};

const sha256 = buf => createHash("sha256").update(buf).digest("hex");
const fileHash = p => sha256(readFileSync(p));
const mb = n => (n / 1048576).toFixed(1) + " MB";

function walk(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { out.push(...walk(p, base)); } else { out.push(relative(base, p)); }
  }
  return out;
}

/* ---- the one change made to what upstream ships ----
   EmulatorJS reaches out to its own CDN twice on its own account: once on
   construction, to compare its version against
   cdn.emulatorjs.org/stable/data/version.json, and once as a failsafe, to
   fetch a core from the CDN when the local copy 404s. Both are reasonable
   defaults for a site that has not thought about it, and both are the one
   thing /console/ promises never to do: a request to somebody else's server
   hands them the visitor's address, and the page says on its face that
   nothing here does that. So the host is rewritten to a path on this site,
   which does not exist, and both reach a 404 instead of a stranger.

   GPL-3.0 allows the change and asks that it be stated, which is what this
   comment and the line in docs/console.md are for; the licence ships beside
   the file. The count is asserted, so an upstream version that adds or drops
   one of these stops the fetch rather than shipping a surprise. */
const PATCH = [
  { file: "ejs/emulator.min.js", from: "https://cdn.emulatorjs.org/", to: "/cores/ejs/offline/", count: 3 },
  { file: "ejs/emulator.min.js", from: "https://netplay.emulatorjs.org", to: "/cores/ejs/offline/netplay", count: 1 }
];

function patch(rel, buf) {
  let text = null;
  for (const p of PATCH) {
    if (p.file !== rel) { continue; }
    if (text === null) { text = buf.toString("utf8"); }
    const n = text.split(p.from).length - 1;
    if (n !== p.count) {
      throw new Error(`${rel}: expected ${p.count} of "${p.from}", found ${n}.\n` +
                      "    Upstream has changed. Look at what it does with them before changing the count.");
    }
    text = text.split(p.from).join(p.to);
  }
  return text === null ? buf : Buffer.from(text, "utf8");
}

/* every artefact this version ships, as [url, path under cores/] */
function plan() {
  const list = [[SPDX, "ejs/LICENSE-GPL-3.0.txt"]];
  for (const [from, to] of RUNTIME) { list.push([CDN + from, "ejs/" + to]); }
  for (const c of CORES) {
    list.push([`${CDN}cores/reports/${c.core}.json`, `ejs/cores/reports/${c.core}.json`]);
    for (const v of c.variants) {
      const name = `${c.core}${v}-wasm.data`;
      list.push([`${CDN}cores/${name}`, `ejs/cores/${name}`]);
    }
    if (c.assets) { list.push([CDN + c.assets, "ejs/" + c.assets]); }
  }
  return list;
}

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 0) { return; }
  mkdirSync(dirname(dest), { recursive: true });
  process.stdout.write(`    fetching ${url}\n`);
  const res = await fetch(url);
  if (!res.ok) { throw new Error(`${res.status} for ${url}`); }
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

/* the work directory mirrors the output tree, so a file is downloaded once
   and the second run is a copy */
const workPath = rel => join(WORK, rel);

async function fetchAll() {
  mkdirSync(WORK, { recursive: true });
  const seen = {};
  const shipped = {};
  const items = plan();

  console.log(`==> EmulatorJS ${EJS_VERSION}, ${CORES.length} cores, ${items.length} files`);
  for (const [url, rel] of items) {
    const saved = workPath(rel);
    await download(url, saved);
    const got = fileHash(saved);
    const want = SOURCE_SHA[url];
    if (want && got !== want) {
      throw new Error(`${rel}\n    expected ${want}\n    got      ${got}\n    Delete ${saved} and rerun if the download was cut short.`);
    }
    if (!want) { seen[url] = got; }
  }

  /* The reports are the emulator's own account of what each core needs, so
     they are the check on the variants table rather than a thing to trust
     blindly. A core whose report has gained or lost defaultWebGL2 would
     otherwise ship a build nothing ever asks for. */
  for (const c of CORES) {
    const report = JSON.parse(readFileSync(workPath(`ejs/cores/reports/${c.core}.json`), "utf8"));
    const opts = report.options || {};
    const wants = [];
    if (opts.requireThreads) { wants.push("-thread"); }
    else {
      wants.push("-legacy");
      if (opts.defaultWebGL2) { wants.unshift(""); }
    }
    const a = [...c.variants].sort().join(",");
    const b = [...wants].sort().join(",");
    if (a !== b) {
      throw new Error(`${c.core}: the report asks for [${b}] and the table says [${a}].\n` +
                      "    Update `variants` for this core and say why in the comment above it.");
    }
  }

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const manifest = {
    generated: new Date().toISOString(),
    emulatorjs: EJS_VERSION, limit: LIMIT,
    dataPath: "/cores/ejs/",
    bytes: 0, cores: {}
  };
  for (const [, rel] of items) {
    const dest = join(OUT, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, patch(rel, readFileSync(workPath(rel))));
    const size = statSync(dest).size;
    if (size > LIMIT) { throw new Error(`${rel} is ${mb(size)}, over the Pages limit of ${mb(LIMIT)}`); }
    const h = fileHash(dest);
    if (HASHES[rel] && HASHES[rel] !== h) { throw new Error(`${rel}: hash changed\n    pinned ${HASHES[rel]}\n    got    ${h}`); }
    if (!HASHES[rel]) { seen[rel] = h; }
    shipped[rel] = { size, sha256: h };
    manifest.bytes += size;
  }

  for (const c of CORES) {
    let bytes = 0;
    const files = {};
    for (const v of c.variants) {
      const rel = `ejs/cores/${c.core}${v}-wasm.data`;
      files[`${c.core}${v}-wasm.data`] = shipped[rel];
      bytes += shipped[rel].size;
    }
    if (c.assets) { bytes += shipped["ejs/" + c.assets].size; }
    manifest.cores[c.core] = { systems: c.systems, variants: c.variants, bytes, files };
    console.log(`    ${c.core.padEnd(18)} ${c.systems.join(", ").padEnd(28)} ${mb(bytes)}`);
  }
  writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));
  console.log(`==> ${items.length + 1} files, ${mb(manifest.bytes)}`);

  const unpinned = Object.keys(seen);
  if (unpinned.length) {
    console.log(`\n${unpinned.length} hashes are not pinned yet. Run with --hashes and paste the tables in.`);
  }
  return manifest;
}

/* --check: is cores/ exactly what the table says? No network. deploy.sh runs
   it, so a missing or altered file stops the deploy. */
function check() {
  let bad = 0, n = 0, total = 0;
  const keys = Object.keys(HASHES);
  if (!keys.length) { console.log("    nothing pinned, run --hashes"); return false; }
  for (const k of keys) {
    const p = join(OUT, k);
    n++;
    if (!existsSync(p)) { console.log(`    MISSING cores/${k}`); bad++; continue; }
    total += statSync(p).size;
    if (fileHash(p) !== HASHES[k]) { console.log(`    CHANGED cores/${k}`); bad++; }
  }
  for (const [, rel] of plan()) {
    if (!HASHES[rel]) { console.log(`    ${rel}: not pinned, run --hashes`); bad++; }
  }
  if (!existsSync(join(OUT, "manifest.json"))) { console.log("    MISSING cores/manifest.json"); bad++; }
  console.log(`    EmulatorJS ${EJS_VERSION}, ${CORES.length} cores, ${n} files, ${mb(total)}, ${bad ? bad + " problems" : "all match"}`);
  return bad === 0;
}

/* Two tables, in the shape they are pasted in above. */
function printHashes() {
  const src = [], out = [];
  for (const [url, rel] of plan()) {
    const saved = workPath(rel);
    if (url === SPDX && existsSync(saved)) { src.push(`  "${url}": "${fileHash(saved)}",`); }
  }
  if (existsSync(OUT)) {
    for (const rel of walk(OUT)) {
      if (rel === "manifest.json") { continue; }
      out.push(`  "${rel}": "${fileHash(join(OUT, rel))}",`);
    }
  }
  console.log("const SOURCE_SHA = {\n" + src.join("\n") + "\n};\n\nconst HASHES = {\n" + out.join("\n") + "\n};");
}

if (MODE === "--check") {
  process.exit(check() ? 0 : 1);
} else if (MODE === "--hashes") {
  printHashes();
} else {
  await fetchAll();
  console.log("==> done");
}
