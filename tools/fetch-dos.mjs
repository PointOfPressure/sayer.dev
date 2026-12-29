#!/usr/bin/env node
/* Fetches the arcade: js-dos and the DOS games it runs.

   The arcade pages under /games/ are shells around js-dos, a DOSBox build for
   the browser, and each shell loads one bundle: a zip with the game's files
   and the dosbox.conf that starts it. This script is the list of exactly what
   those are. Every game is a shareware episode or a freeware release whose
   own distribution terms say it may be passed around unmodified; the terms
   are quoted, with where each archive came from, in docs/arcade.md. Nothing
   here is fetched from a CDN at page load: the visitor downloads it from this
   site, once, and the browser keeps it.

   Each entry names the upstream archive and its sha256, checked before the
   archive is opened; the bundle is then assembled from the archive's own
   files, plus the config committed under tools/dos/, in a fixed order with
   fixed timestamps, so the same inputs give the same bytes and the bundle's
   sha256 can be pinned as well. Two of the Apogee archives wrap the game in
   id Software's own .SHR installer format (PKWARE DCL compression, not zip),
   which is unpacked here rather than by an outside tool; the rest are zips
   and go through unzip.

   The output goes to dos/ at the repository root, which deploy.sh mirrors
   to dist/dos/. Not under assets/: build.mjs copies assets wholesale into
   every scratch build and the games are 30 MB. dos/ is not in git for the
   same reason the Doom WAD is not.

     tools/fetch-dos.mjs           fetch, verify, write dos/
     tools/fetch-dos.mjs --check   verify dos/ against the pins, no network
     tools/fetch-dos.mjs --hashes  print the pin tables for a new version

   The work directory keeps the downloaded archives, so a second run is
   extraction only. WORK=/some/dir overrides it. */
import { createHash } from "crypto";
import { execFileSync } from "child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, copyFileSync } from "fs";
import { join, dirname, basename, relative } from "path";
import { deflateRawSync } from "zlib";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "dos");
const CONF = join(ROOT, "tools", "dos");
const WORK = process.env.WORK || "/tmp/dos-fetch";
const LIMIT = 25 * 1024 * 1024;
const MODE = process.argv[2] || "";

/* ---------- js-dos ----------
   v8, GPL-2.0 (the package.json says so; the repository carries no licence
   file, so the GPL text is taken from the SPDX licence list at a pinned
   commit and shipped alongside; gnu.org answers a script with a 403).
   Only the DOSBox backend is taken: the DOSBox-X one is 8 MB more and is
   for Windows 9x images, and the file explorer, networking and sockdrive
   pieces are for a UI this site does not show. */
const JSDOS_VERSION = "8.4.1";
const JSDOS = {
  dir: "js-dos",
  sources: [
    { url: `https://registry.npmjs.org/js-dos/-/js-dos-${JSDOS_VERSION}.tgz` },
    { url: "https://raw.githubusercontent.com/spdx/license-list-data/c4a7237ec8f4654e867546f9f409749300f1bf4c/text/GPL-2.0-only.txt", name: "LICENSE-GPL-2.0.txt" }
  ],
  files: [
    ["package/dist/js-dos.js", "js-dos.js"],
    ["package/dist/js-dos.css", "js-dos.css"],
    ["package/dist/emulators/emulators.js", "emulators/emulators.js"],
    ["package/dist/emulators/wdosbox.js", "emulators/wdosbox.js"],
    ["package/dist/emulators/wdosbox.wasm", "emulators/wdosbox.wasm"],
    ["package/dist/emulators/wlibzip.js", "emulators/wlibzip.js"],
    ["package/dist/emulators/wlibzip.wasm", "emulators/wlibzip.wasm"],
    ["package/package.json", "package.json"],
    ["LICENSE-GPL-2.0.txt", "LICENSE-GPL-2.0.txt"]
  ]
};

/* ---------- the games ----------
   `source` is the upstream archive; `assemble` is handed the directory it
   was unpacked into and an add(pathInBundle, hostPath) function, and says
   which of the files go in. Everything the publisher shipped goes in
   unmodified, installer and container left out: the archives that wrap the
   game in INSTALL.EXE plus a .SHR are packaging, and the .SHR's contents
   are the program. Anything under tools/dos/<id>/ is added on top, which
   is where a game's own configuration file lives when the game would
   otherwise stop at its setup program on first run. `conf` is the
   dosbox.conf and `touch` the on-screen controls for phones, both in
   tools/dos/.

   Five of these come from Apogee's own ftp.3drealms.com, the share/
   directory, as mirrored on the Internet Archive in December 2015 shortly
   before 3D Realms took the server down; the archive serves a single file
   out of the 386 MB zip. The Debian game-data-packager project pins the
   same archives by hash (1rott13.zip, 1wolf14.zip, 3dduke13.zip), which is
   the cross-check that these are the bytes Apogee published. */
const FTP = "https://archive.org/download/ftp.3drealms.com-20151208/ftp.3drealms.com-20151208.zip/ftp.3drealms.com%2Fshare%2F";

const GAMES = [
  {
    id: "tyrian", title: "Tyrian 2000",
    source: { url: "https://www.camanis.net/tyrian/tyrian2000.zip" },
    /* the zip was made on a system that lowercased every name; DOS names are
       upper case and the game's own setup looks for them that way */
    assemble(src, add) { addTree(join(src, "tyrian2000"), add, n => n.toUpperCase()); }
  },
  {
    id: "keen", title: "Commander Keen: Marooned on Mars",
    source: { url: FTP + "1keen.zip", name: "1keen.zip" },
    assemble(src, add) {
      add("FILE_ID.DIZ", join(src, "FILE_ID.DIZ"));
      addShr(join(src, "CK1SW131.SHR"), add);
    }
  },
  {
    id: "wolf3d", title: "Wolfenstein 3D",
    source: { url: FTP + "1wolf14.zip", name: "1wolf14.zip" },
    assemble(src, add) {
      add("FILE_ID.DIZ", join(src, "FILE_ID.DIZ"));
      addShr(join(src, "W3DSW14.SHR"), add);
    }
  },
  {
    id: "duke3d", title: "Duke Nukem 3D",
    source: { url: FTP + "3dduke13.zip", name: "3dduke13.zip" },
    assemble(src, add) {
      add("FILE_ID.DIZ", join(src, "FILE_ID.DIZ"));
      addTree(unzipTo(join(src, "DN3DSW13.SHR"), join(src, "game")), add);
    }
  },
  {
    id: "rott", title: "Rise of the Triad: The HUNT Begins",
    source: { url: FTP + "1rott13.zip", name: "1rott13.zip" },
    assemble(src, add) {
      add("FILE_ID.DIZ", join(src, "FILE_ID.DIZ"));
      addTree(unzipTo(join(src, "ROTTSW13.SHR"), join(src, "game")), add);
    }
  },
  {
    id: "raptor", title: "Raptor: Call of the Shadows",
    source: { url: FTP + "1rap12.zip", name: "1rap12.zip" },
    assemble(src, add) {
      add("FILE_ID.DIZ", join(src, "FILE_ID.DIZ"));
      addTree(unzipTo(join(src, "RAPSW12.SHR"), join(src, "game")), add);
    }
  },
  {
    id: "jazz", title: "Jazz Jackrabbit",
    source: { url: "https://archive.org/download/JazzJackrabbit/jazz11.zip" },
    /* Jazz will not start until its SETUP.EXE has been run, and what SETUP
       does is write SOUNDCRD.INF naming a sound driver, and fill in the
       ten byte configuration block inside that driver, MDRV004D.MUS, with
       the card's port, IRQ and DMA. Epic's licence asks that no file be
       altered, so MDRV004D.MUS stays as shipped and the configured copy
       goes in beside it under its own name, which is the name the
       SOUNDCRD.INF in tools/dos/jazz/ points at. The ten bytes are the ones
       SETUP wrote when run inside js-dos and asked for a Sound Blaster 16
       at 220, IRQ 7, DMA 1. */
    assemble(src, add) {
      addTree(src, add);
      const driver = Buffer.from(readFileSync(join(src, "MDRV004D.MUS")));
      const block = { 567: 1, 584: 102, 592: 40, 593: 2, 596: 7, 608: 1, 612: 1, 616: 204, 617: 116, 629: 160 };
      for (const [at, v] of Object.entries(block)) {
        if (driver[at] !== 0) { throw new Error(`jazz: MDRV004D.MUS byte ${at} is not the blank the patch expects`); }
        driver[at] = v;
      }
      add("MDRVSB16.MUS", driver);
    }
  }
];

/* sha256 of every archive downloaded, by url. Written by --hashes and pasted
   here; a download that does not match is refused before it is opened. */
const SOURCE_SHA = {
  "https://registry.npmjs.org/js-dos/-/js-dos-8.4.1.tgz": "e8e45ce111c5c536105f067d983bc58a4e8f53a32db6ffadc7098ac07d936c1a",
  "https://raw.githubusercontent.com/spdx/license-list-data/c4a7237ec8f4654e867546f9f409749300f1bf4c/text/GPL-2.0-only.txt": "aaf135472f81c5b4a0dca9367e5bb5e9750032b5bebe5442b36e4c0a47430df3",
  "https://www.camanis.net/tyrian/tyrian2000.zip": "348bc76e73514e452279b8730cf217daf0f70a282f07b6b94af653d87e921667",
  "https://archive.org/download/ftp.3drealms.com-20151208/ftp.3drealms.com-20151208.zip/ftp.3drealms.com%2Fshare%2F1keen.zip": "c1b6c2ba73183a4e4fa049694a4da68628113229346fc6d0ed410d740d17791b",
  "https://archive.org/download/ftp.3drealms.com-20151208/ftp.3drealms.com-20151208.zip/ftp.3drealms.com%2Fshare%2F1wolf14.zip": "cb2a2ef7ecef14152c65ff93cc3b84fbd3e8eb0c5c1de41a6fc8cdef559451a8",
  "https://archive.org/download/ftp.3drealms.com-20151208/ftp.3drealms.com-20151208.zip/ftp.3drealms.com%2Fshare%2F3dduke13.zip": "c67efd179022bc6d9bde54f404c707cbcbdc15423c20be72e277bc2bdddf3d0e",
  "https://archive.org/download/ftp.3drealms.com-20151208/ftp.3drealms.com-20151208.zip/ftp.3drealms.com%2Fshare%2F1rott13.zip": "eea67a85845d52fa0ee7272e3ae24b79769ed1e8bdff7b1360904078bc51ad1e",
  "https://archive.org/download/ftp.3drealms.com-20151208/ftp.3drealms.com-20151208.zip/ftp.3drealms.com%2Fshare%2F1rap12.zip": "7d6b062dcdc76d9ea02d8d71af14e5043223581d792f6ead4eb1316fd0351552",
  "https://archive.org/download/JazzJackrabbit/jazz11.zip": "1c54ec7b25096b3e9e6525ed2864fcef383a41ee37d61e98352705afca0e6ee4",
};

/* sha256 of every file that ships, keyed by its path under dos/. Written by
   --hashes, pasted here, and what --check and the deploy guard verify. */
const HASHES = {
  "duke3d.jsdos": "47db6261899e10edc9219526e7ddd0fec5250e1eda0e7dccdbc1149988235238",
  "jazz.jsdos": "9b026ee54967e3196e5800b9a8124a7ef94fe409e1a5398195c63e0050817dc0",
  "js-dos/emulators/emulators.js": "5d9ca14da8fe75d2f1abb5a374aee14774fafd9f87c159cbcc411ca80c51c645",
  "js-dos/emulators/wdosbox.js": "71397a28a933269e9e3f2e91fd917c0ec05958adf3b2052574fc57eb6b1ee5e1",
  "js-dos/emulators/wdosbox.wasm": "aea62e7ea836424ce912728692d3168df63828b5fabfebc2b18cd1d2b19beda2",
  "js-dos/emulators/wlibzip.js": "b8e55c2aa4c96e961c9965f289c0f40b5d44f02a557dcf980ddc29787b493842",
  "js-dos/emulators/wlibzip.wasm": "25064d970c42ca7ea0fdb8b058204d6e41cc8826a676219677772f5591e8337b",
  "js-dos/js-dos.css": "3c3e0512901781f3076deb31027e2f4528662617527ccb72da661a7cdda98fbf",
  "js-dos/js-dos.js": "9e083d840e4de87d9089463faff596b41beb56d5181ff3bd5b7c12b4c07b7982",
  "js-dos/LICENSE-GPL-2.0.txt": "aaf135472f81c5b4a0dca9367e5bb5e9750032b5bebe5442b36e4c0a47430df3",
  "js-dos/package.json": "d8ea077d1d1a1c516004b4a720c6bc0bd53025095070ed57943ed29f523f8b34",
  "keen.jsdos": "53ed22bec28fbf2eee75596fe49d8a68afa81450fffd69017f5ce66ca96c48c6",
  "raptor.jsdos": "ecb8c465eebd339de455a2119564b7140f27566dbadeac536bb4bd47d164fba4",
  "rott.jsdos": "ccdde04c2e28299db106510abbd0b48905fe623c7295f004e379d5a44ffb1c93",
  "tyrian.jsdos": "2883f08aad2757d975cbaf703a2ebde95da4462aa6ff69b39a49c422d5459775",
  "wolf3d.jsdos": "9b53490264dd0f2ef5446562e6296067e4adbe31b45cbb712a56d821dbad34f8",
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

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 0) { return; }
  process.stdout.write(`    fetching ${url}\n`);
  const res = await fetch(url);
  if (!res.ok) { throw new Error(`${res.status} for ${url}`); }
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

/* unzip exits 1 for a warning it recovered from, which is what a zip with a
   self-extractor stub in front of it earns, so 1 is fine and 2 up is not. */
function unzipTo(archive, into) {
  mkdirSync(into, { recursive: true });
  try { execFileSync("unzip", ["-o", "-q", archive, "-d", into], { stdio: "pipe" }); }
  catch (e) { if (e.status !== 1) { throw new Error(`unzip failed on ${archive}: ${e.stderr}`); } }
  return into;
}

function extract(archive, into) {
  mkdirSync(into, { recursive: true });
  if (/\.tgz$|\.tar\.gz$/.test(archive)) { execFileSync("tar", ["xzf", archive, "-C", into]); }
  else if (/\.zip$/i.test(archive)) { unzipTo(archive, into); }
  else { copyFileSync(archive, join(into, basename(archive))); }
}

function addTree(dir, add, rename) {
  for (const rel of walk(dir)) { add(rename ? rename(rel) : rel, join(dir, rel)); }
}

/* ---------- id Software's .SHR installer ----------
   The container behind INSTALL.EXE on the early Apogee releases: a 0x3A
   byte header, then one record per file of a 16 byte name, 0x78 bytes
   nobody reads, a 32 bit little-endian compressed size, 0x1C more bytes,
   and that many bytes of PKWARE Data Compression Library "implode" data.
   The layout is the one Hans de Goede worked out for id-shr-extract in the
   dynamite package; the names come out in the case the header has them. */
function addShr(path, add) {
  const buf = readFileSync(path);
  let p = 0x3a;
  while (p + 16 <= buf.length) {
    let name = "";
    for (let i = 0; i < 16 && buf[p + i] !== 0; i++) { name += String.fromCharCode(buf[p + i]); }
    if (!/^[\x21-\x7e]+$/.test(name)) { throw new Error(`${basename(path)}: bad name in the SHR header at ${p}`); }
    p += 0x88;
    const size = buf.readUInt32LE(p);
    p += 4 + 0x1c;
    const out = blast(buf.subarray(p, p + size));
    p += size;
    add(name, out);
  }
}

/* PKWARE DCL "explode", after Mark Adler's blast.c (zlib contrib, 2003). A
   two byte header says whether literals are Huffman coded and how big the
   dictionary is, then a stream of literals and length/distance pairs under
   three fixed Huffman codes, ended by length 519. Whole files are small
   enough to keep the entire output as the window. */
function blast(input) {
  const MAXBITS = 13;
  let inPos = 0, bitbuf = 0, bitcnt = 0;

  function bits(need) {
    let val = bitbuf;
    while (bitcnt < need) {
      if (inPos >= input.length) { throw new Error("blast: ran out of input"); }
      val |= input[inPos++] << bitcnt;
      bitcnt += 8;
    }
    bitbuf = val >> need;
    bitcnt -= need;
    return val & ((1 << need) - 1);
  }

  /* rep[] packs code lengths as (count - 1) << 4 | length */
  function construct(rep) {
    const length = [];
    for (const r of rep) { for (let n = (r >> 4) + 1; n > 0; n--) { length.push(r & 15); } }
    const count = new Array(MAXBITS + 1).fill(0);
    for (const l of length) { count[l]++; }
    const offs = new Array(MAXBITS + 1).fill(0);
    for (let len = 1; len < MAXBITS; len++) { offs[len + 1] = offs[len] + count[len]; }
    const symbol = new Array(length.length).fill(0);
    for (let s = 0; s < length.length; s++) { if (length[s] !== 0) { symbol[offs[length[s]]++] = s; } }
    return { count, symbol };
  }

  function decode(h) {
    let code = 0, first = 0, index = 0, len = 1, next = 1;
    let bb = bitbuf, left = bitcnt;
    for (;;) {
      while (left-- > 0) {
        code |= (bb & 1) ^ 1;
        bb >>= 1;
        const count = h.count[next++];
        if (code < first + count) {
          bitbuf = bb;
          bitcnt = (bitcnt - len) & 7;
          return h.symbol[index + (code - first)];
        }
        index += count;
        first = (first + count) << 1;
        code <<= 1;
        len++;
      }
      left = (MAXBITS + 1) - len;
      if (left === 0) { break; }
      if (inPos >= input.length) { throw new Error("blast: ran out of input"); }
      bb = input[inPos++];
      if (left > 8) { left = 8; }
    }
    throw new Error("blast: bad code");
  }

  const litcode = construct([11, 124, 8, 7, 28, 7, 188, 13, 76, 4, 10, 8, 12, 10, 12, 10, 8, 23, 8,
    9, 7, 6, 7, 8, 7, 6, 55, 8, 23, 24, 12, 11, 7, 9, 11, 12, 6, 7, 22, 5,
    7, 24, 6, 11, 9, 6, 7, 22, 7, 11, 38, 7, 9, 8, 25, 11, 8, 11, 9, 12,
    8, 12, 5, 38, 5, 38, 5, 11, 7, 5, 6, 21, 6, 10, 53, 8, 7, 24, 10, 27,
    44, 253, 253, 253, 252, 252, 252, 13, 12, 45, 12, 45, 12, 61, 12, 45,
    44, 173]);
  const lencode = construct([2, 35, 36, 53, 38, 23]);
  const distcode = construct([2, 20, 53, 230, 247, 151, 248]);
  const base = [3, 2, 4, 5, 6, 7, 8, 9, 10, 12, 16, 24, 40, 72, 136, 264];
  const extra = [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8];

  const lit = bits(8);
  if (lit > 1) { throw new Error("blast: bad literal flag"); }
  const dict = bits(8);
  if (dict < 4 || dict > 6) { throw new Error("blast: bad dictionary size"); }

  const out = [];
  for (;;) {
    if (bits(1)) {
      let symbol = decode(lencode);
      let len = base[symbol] + bits(extra[symbol]);
      if (len === 519) { break; }
      symbol = len === 2 ? 2 : dict;
      const dist = (decode(distcode) << symbol) + bits(symbol) + 1;
      if (dist > out.length) { throw new Error("blast: distance before the start"); }
      while (len-- > 0) { out.push(out[out.length - dist]); }
    } else {
      out.push(lit ? decode(litcode) : bits(8));
    }
  }
  return Buffer.from(out);
}

/* ---------- a zip that is the same every time ----------
   Node has no zip writer of its own and the usual packages stamp the
   current time on every entry, so this writes the format directly: local
   headers, central directory, end record. Entries arrive sorted, every
   timestamp is 1980-01-01 00:00 (the earliest DOS time), and deflate is
   zlib's at level 9, which does not change between runs. Entries that
   deflate no smaller are stored. */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) { c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) { c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); }
  return (c ^ 0xffffffff) >>> 0;
}

function zip(entries) {
  const parts = [], central = [];
  let offset = 0;
  const dosTime = 0, dosDate = (1 << 5) | 1;
  for (const e of entries) {
    const name = Buffer.from(e.name, "latin1");
    const raw = e.data;
    let comp = deflateRawSync(raw, { level: 9 });
    let method = 8;
    if (comp.length >= raw.length) { comp = raw; method = 0; }
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, comp);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(dosTime, 12);
    cd.writeUInt16LE(dosDate, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += local.length + name.length + comp.length;
  }
  const cdSize = central.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...parts, ...central, eocd]);
}

/* ---------- the bundle ----------
   js-dos wants .jsdos/dosbox.conf in the zip and reads .jsdos/jsdos.json
   beside it for the touch controls; the game sits at the root and the
   conf's [autoexec] mounts that root as C:. */
function bundle(game, src) {
  const entries = new Map();
  const add = (name, data) => {
    if (entries.has(name)) { throw new Error(`${game.id}: ${name} added twice`); }
    entries.set(name, Buffer.isBuffer(data) ? data : readFileSync(data));
  };
  game.assemble(src, add);
  const extra = join(CONF, game.id);
  if (existsSync(extra)) { addTree(extra, add); }
  add(".jsdos/dosbox.conf", join(CONF, `${game.id}.conf`));
  const touch = JSON.parse(readFileSync(join(CONF, `${game.id}.json`), "utf8"));
  add(".jsdos/jsdos.json", Buffer.from(JSON.stringify({ version: "8", layersConfig: touch }, null, 1)));
  const sorted = [...entries.keys()].sort().map(name => ({ name, data: entries.get(name) }));
  return { bytes: zip(sorted), files: sorted.length };
}

async function fetchSource(s, tag) {
  const name = s.name || basename(new URL(s.url).pathname);
  const saved = join(WORK, `${tag}-${name}`);
  await download(s.url, saved);
  const got = fileHash(saved);
  const want = SOURCE_SHA[s.url];
  if (want && got !== want) {
    throw new Error(`${tag}: ${s.url}\n    expected ${want}\n    got      ${got}\n    Delete ${saved} and rerun if the download was cut short.`);
  }
  return { saved, name, hash: got, pinned: !!want };
}

async function fetchAll() {
  mkdirSync(WORK, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  const seen = {};
  const manifest = { generated: new Date().toISOString(), limit: LIMIT, jsdos: null, games: {} };
  const shipped = {};
  const record = (rel, p) => {
    const size = statSync(p).size;
    if (size > LIMIT) { throw new Error(`${rel} is ${mb(size)}, over the Pages limit`); }
    const h = fileHash(p);
    if (HASHES[rel] && HASHES[rel] !== h) { throw new Error(`${rel}: hash changed\n    pinned ${HASHES[rel]}\n    got    ${h}`); }
    if (!HASHES[rel]) { seen[rel] = h; }
    shipped[rel] = { size, sha256: h };
    return shipped[rel];
  };

  console.log(`==> js-dos ${JSDOS_VERSION}`);
  const jsSrc = join(WORK, `js-dos-${JSDOS_VERSION}`);
  rmSync(jsSrc, { recursive: true, force: true });
  mkdirSync(jsSrc, { recursive: true });
  for (const s of JSDOS.sources) {
    const got = await fetchSource(s, `js-dos-${JSDOS_VERSION}`);
    if (!got.pinned) { seen[s.url] = got.hash; }
    if (s.name) { copyFileSync(got.saved, join(jsSrc, s.name)); } else { extract(got.saved, jsSrc); }
  }
  const jsDir = join(OUT, JSDOS.dir);
  rmSync(jsDir, { recursive: true, force: true });
  const jsFiles = {};
  let jsTotal = 0;
  for (const [from, to] of JSDOS.files) {
    const f = join(jsSrc, from);
    if (!existsSync(f)) { throw new Error(`js-dos: ${from} is not in the archive`); }
    mkdirSync(dirname(join(jsDir, to)), { recursive: true });
    copyFileSync(f, join(jsDir, to));
    const r = record(`${JSDOS.dir}/${to}`, join(jsDir, to));
    jsFiles[to] = r;
    jsTotal += r.size;
  }
  manifest.jsdos = { version: JSDOS_VERSION, dir: JSDOS.dir, bytes: jsTotal, files: jsFiles };
  console.log(`    ${Object.keys(jsFiles).length} files, ${mb(jsTotal)}`);

  for (const game of GAMES) {
    console.log(`==> ${game.id}: ${game.title}`);
    const src = join(WORK, `src-${game.id}`);
    rmSync(src, { recursive: true, force: true });
    mkdirSync(src, { recursive: true });
    const got = await fetchSource(game.source, game.id);
    if (!got.pinned) { seen[game.source.url] = got.hash; }
    extract(got.saved, src);
    const b = bundle(game, src);
    const name = `${game.id}.jsdos`;
    writeFileSync(join(OUT, name), b.bytes);
    const r = record(name, join(OUT, name));
    manifest.games[game.id] = {
      title: game.title, file: name, files: b.files, bytes: r.size, sha256: r.sha256,
      source: game.source.url, sourceSha256: got.hash
    };
    console.log(`    ${b.files} files in the bundle, ${mb(r.size)}`);
  }

  /* anything in dos/ this table did not write is stale */
  const keep = new Set([...Object.keys(shipped).map(k => k.split("/")[0]), "manifest.json"]);
  for (const d of readdirSync(OUT)) {
    if (!keep.has(d)) {
      console.log(`==> removing dos/${d}, no longer pinned`);
      rmSync(join(OUT, d), { recursive: true, force: true });
    }
  }
  writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));

  const unpinned = Object.keys(seen);
  if (unpinned.length) {
    console.log(`\n${unpinned.length} hashes are not pinned yet. Run with --hashes and paste the tables in.`);
  }
  return manifest;
}

/* --check: is dos/ exactly what the table says? No network. Used by
   deploy.sh, so a missing or altered file stops the deploy. */
function check() {
  let bad = 0, n = 0, total = 0;
  const keys = Object.keys(HASHES);
  if (!keys.length) { console.log("    nothing pinned, run --hashes"); return false; }
  for (const k of keys) {
    const p = join(OUT, k);
    n++;
    if (!existsSync(p)) { console.log(`    MISSING dos/${k}`); bad++; continue; }
    total += statSync(p).size;
    if (fileHash(p) !== HASHES[k]) { console.log(`    CHANGED dos/${k}`); bad++; }
  }
  for (const g of GAMES) {
    if (!HASHES[`${g.id}.jsdos`]) { console.log(`    ${g.id}: bundle not pinned, run --hashes`); bad++; }
  }
  console.log(`    js-dos ${JSDOS_VERSION}, ${GAMES.length} games, ${n} files, ${mb(total)}, ${bad ? bad + " problems" : "all match"}`);
  return bad === 0;
}

/* Two tables, in the shape they are pasted in above. */
function printHashes() {
  const src = [], out = [];
  const sources = [...JSDOS.sources.map(s => [s, `js-dos-${JSDOS_VERSION}`]), ...GAMES.map(g => [g.source, g.id])];
  for (const [s, tag] of sources) {
    const name = s.name || basename(new URL(s.url).pathname);
    const saved = join(WORK, `${tag}-${name}`);
    if (existsSync(saved)) { src.push(`  "${s.url}": "${fileHash(saved)}",`); }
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
