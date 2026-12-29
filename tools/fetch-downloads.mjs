#!/usr/bin/env node
/* Builds the downloadable thing for each project on /projects/: the program,
   not the source. The source is already on the site, file by file, behind
   tools/fetch-projects.mjs. This is the other half: the flatpak you install,
   the exe you double click, the zip you copy onto the calculator, the ISO you
   write to a stick.

   Four artefacts, from three kinds of input:

     chaser          a release asset. Downloaded from the repository's own
                     GitHub release and pinned by sha256; the app's source is
                     lost and the flatpak is the artefact.
     feathercord     built here. dotnet publish out of the pinned commit.
     maths-toolkit   built here. The exact file list the repository's README
                     says goes on the calculator, in a zip that is the same
                     bytes every time.
     claude-os       built here. The official Debian 13 netinst, verified
                     against Debian's signed checksums, remastered so that
                     preseed.cfg is in the initrd and the repository is on the
                     image. See buildClaudeOs() for what changes.

   Everything the site serves is pinned: the inputs by the sha256 of what was
   downloaded, and the outputs by the sha256 of what was produced, so --check
   can say the tree is exactly what this table describes without a network.

     tools/fetch-downloads.mjs           build and verify, write downloads/
     tools/fetch-downloads.mjs --check   verify against the pins, no network
     tools/fetch-downloads.mjs --hashes  print the pin tables

   Everything goes in downloads/, which deploy.sh mirrors to dist/downloads/
   the way it mirrors dos/. Pages will not serve a file over 25 MiB, and the
   Claude OS installer is 754 MiB, so an artefact past the limit is stored the
   way a six hour ASMR recording already is on this site: byte identical 8 MiB
   parts under downloads/parts/<file>/, with a sidecar naming the whole file's
   length and sha256 and every part's, and functions/dl/[name].js stitching
   them back into one download. The site has served a 660 MB file that way for
   weeks; R2 would need a payment card on the account and this needs nothing.

   Which shape an artefact takes is decided by its size, not declared, so a
   build that grows past the limit splits itself rather than failing a deploy.

   downloads/manifest.json is what build.mjs reads. An artefact that did not
   build is absent from it, and the page then shows no button rather than a
   link to nothing.

   The work directory keeps the downloads, so a second run is build only.
   WORK=/some/dir overrides it. */
import { createHash } from "crypto";
import { spawnSync } from "child_process";
import {
  readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync,
  statSync, cpSync, utimesSync
} from "fs";
import { join, dirname, relative } from "path";
import { deflateRawSync } from "zlib";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "downloads");
const PARTS = join(OUT, "parts");
const WORK = process.env.WORK || "/tmp/downloads-fetch";
const MODE = process.argv[2] || "";

/* Pages will not serve a file over this, and will not answer a Range request
   on one either. Anything larger is stored as parts and stitched back by
   functions/dl/[name].js. The part size is the same 8 MiB the ASMR streams
   settled on: small enough that a resumed download re-reads almost nothing,
   large enough that a 754 MiB image is 95 files rather than 754. */
const PAGES_MAX = 25 * 1024 * 1024;
const PART_SIZE = 8 * 1024 * 1024;
const partName = i => "a" + String(i).padStart(4, "0");

const PROJECTS = JSON.parse(readFileSync(join(ROOT, "src/data/projects.json"), "utf8"));
const OWNER = PROJECTS.owner;
/* the commit each build comes from is the one the code browser is pinned at,
   read from the same table, so the download and the source on the page can
   never be two different snapshots */
const commitOf = name => {
  const p = PROJECTS.featured.find(x => x.name.toLowerCase() === name);
  if (!p || !p.repo) { throw new Error(`no repo for ${name} in src/data/projects.json`); }
  return { repo: p.repo, commit: p.commit };
};

/* ---------- Debian ----------
   The netinst the Claude OS image is remastered from. Debian publishes
   SHA256SUMS signed by the CD signing key; both are fetched and the signature
   is checked with gpg when gpg has the key, which is the check that the ISO
   is the one Debian built rather than merely the one the mirror served. */
const DEBIAN_VERSION = "13.6.0";
/* the archive, not current/: current/ moves on to each point release and the
   pinned image vanished from it the day 13.6.0 stopped being the newest */
const DEBIAN_BASE = `https://cdimage.debian.org/cdimage/archive/${DEBIAN_VERSION}/amd64/iso-cd`;
const DEBIAN_ISO = `debian-${DEBIAN_VERSION}-amd64-netinst.iso`;
const DEBIAN_KEY = "DF9B9C49EAA9298432589D76DA87E80D6294BE9B";

/* sha256 of everything downloaded, by url. Written by --hashes. */
const SOURCE_SHA = {
  "https://github.com/PointOfPressure/chaser/releases/download/v0.1.1/chaser.flatpak": "e68ded1455437c31af83473f69727592b40d3e355d319af794f44545cc681fe8",
  "https://cdimage.debian.org/cdimage/archive/13.6.0/amd64/iso-cd/debian-13.6.0-amd64-netinst.iso": "65273beed27b2df543b68b65630ba525cfbad8df2b12035732b2dff87d6664e7",
  "https://codeload.github.com/pointofpressure/Feathercord/tar.gz/5f189a83d3dd58ac0e664f600cf6acd250d3d13f": "0278281aa2adc1593811678ca2a5d30e4e45319ec8155266fc05cfd17f334366",
  "https://codeload.github.com/pointofpressure/maths-toolkit-cg100/tar.gz/06187676d4d1ec37eb5047b938bc2649ea0d8ef8": "97a4813e4b969f0221c121cc32fca71e9a0dc4ec7030f31acd894b111e84e7e9",
  "https://codeload.github.com/pointofpressure/claude-os/tar.gz/a2a3cff76abaaccb7ce70ebc2a35769abf461a6d": "8bbe02e20828544abcf5d3535cc3d904629107e7f5cd3bdfbc9e94d5583336ec",
};

/* sha256 of every artefact that ships, keyed by its path under downloads/. An
   artefact that is not in here is not pinned yet; --hashes prints the table.
   A split artefact is pinned by its sidecar, and the sidecar carries the
   sha256 of the whole file and of every part, so one line still covers ninety
   five of them and --check can name the part that is wrong.
   manifest.json is not in here: it carries a generated timestamp. */
const HASHES = {
  "downloads/chaser.flatpak": "e68ded1455437c31af83473f69727592b40d3e355d319af794f44545cc681fe8",
  "downloads/maths-toolkit-cg100.zip": "5ba86cf2fd7cbcb4ac07ab74ce5d19991e111b900e0c8e30b9ef445438cb5c9c",
  "downloads/parts/Feathercord.exe.json": "d630c5a6880f0f016dc9bb621ed6f9f0a164459a6863de377187c702fa7567c9",
  "downloads/parts/claude-os-13.6.0-amd64.iso.json": "31571d6195cc611d3f2ed56c6917d4316c80b38da2159d7d4f8fdb6a72c37b30",
};

const sha256 = buf => createHash("sha256").update(buf).digest("hex");
const fileHash = p => sha256(readFileSync(p));
const mb = n => (n / 1048576).toFixed(2) + " MB";
const kb = n => (n / 1024).toFixed(0) + " kB";

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28, ...opts });
  if (r.error) { throw r.error; }
  return r;
}
function must(cmd, args, opts = {}) {
  const r = run(cmd, args, opts);
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} exited ${r.status}\n${(r.stderr || "").slice(-4000)}`);
  }
  return r;
}
const have = cmd => run("sh", ["-c", `command -v ${cmd}`]).status === 0;

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 0) { return dest; }
  process.stdout.write(`    fetching ${url}\n`);
  const res = await fetch(url, { headers: { "User-Agent": "sayer-site" }, redirect: "follow" });
  if (!res.ok) { throw new Error(`${res.status} for ${url}`); }
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  return dest;
}

/* Downloaded, then checked against the table. A mirror that served something
   else, or a download that was cut short, stops here rather than being built
   into an artefact somebody then installs. */
async function source(url, name) {
  const saved = join(WORK, name);
  await download(url, saved);
  const got = fileHash(saved);
  const want = SOURCE_SHA[url];
  if (want && got !== want) {
    throw new Error(`${name}\n    ${url}\n    expected ${want}\n    got      ${got}\n` +
      `    Delete ${saved} and rerun if the download was cut short.`);
  }
  return { path: saved, hash: got, pinned: !!want };
}

/* A repository at the commit the code browser is pinned at, unpacked. `at`
   overrides that commit, which exactly one build needs and says why. */
async function repo(name, at) {
  const { repo: r, commit: pinned } = commitOf(name);
  const commit = at || pinned;
  const url = `https://codeload.github.com/${OWNER}/${r}/tar.gz/${commit}`;
  const got = await source(url, `${r}-${commit.slice(0, 12)}.tar.gz`);
  const dir = join(WORK, `src-${name}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  must("tar", ["xzf", got.path, "-C", dir, "--strip-components=1"]);
  return { dir, commit, repo: r, url, hash: got.hash, pinned: got.pinned };
}

/* ---------- a zip that is the same every time ----------
   The same writer as tools/fetch-dos.mjs: local headers, central directory,
   end record, written directly, because every zip package Node has stamps the
   current time on each entry and the point of a pinned artefact is that the
   same inputs give the same bytes. Entries arrive sorted, every timestamp is
   1980-01-01 00:00, deflate is zlib's level 9. */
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

/* ================= chaser =================
   A GTK4 launcher for Sober, the Roblox runtime on Linux. The application's
   own source is lost; what survives is the flatpak the repository released,
   so that is what is served, at the sha256 GitHub records for the asset. */
async function buildChaser() {
  const url = "https://github.com/PointOfPressure/chaser/releases/download/v0.1.1/chaser.flatpak";
  const got = await source(url, "chaser.flatpak");
  return {
    file: "chaser.flatpak",
    bytes: readFileSync(got.path),
    version: "v0.1.1",
    platform: "Linux",
    sources: { [url]: got.hash },
    note: "the release asset, unaltered"
  };
}

/* ================= Feathercord =================
   A Discord client for Windows on the WebView2 runtime Windows 10 and 11
   This needs the .NET SDK. It is not installed system wide anywhere here; the
   official script puts it under ~/.dotnet without root:

     curl -fsSL https://dot.net/v1/dotnet-install.sh | bash -s -- --channel 9.0

   WinForms cross-compiles from Linux with EnableWindowsTargeting, so the
   platform is not the obstacle. The obstacle is the source at the commit
   src/data/projects.json pins: commit 1785766, "Tighten README and comments",
   deleted sixty lines from Program.cs, and every one of them was a
   declaration that happened to sit directly under a comment. `static class
   Program`, `class PopupForm : Form`, the `try` before the single instance
   catch, the field list of MainForm and the opening of the injected CSS
   string are all gone, and the compiler reports sixty errors on it.

   So this one build, and only this one, is taken from the commit before that,
   5f189a8, which is the same program with its README not yet rewritten. The
   code browser on the page still shows the pinned commit, and the version
   line under the button names the one the exe came from, so the two are not
   quietly claimed to be the same thing. When Program.cs is whole again, drop
   FEATHERCORD_AT and this comment with it.

   Self-contained, not framework-dependent. Framework-dependent is 1.6 MB and
   fails on any Windows machine without the .NET Desktop Runtime, with a
   dialog telling the person to go and install one: the whole ask here was
   download, double click, login page. Self-contained is 146 MB, or 63 MB with
   the bundle compressed, which is 8 parts. That is the size the owner's bar
   costs and the parts make it a non-question. */
const FEATHERCORD_AT = "5f189a83d3dd58ac0e664f600cf6acd250d3d13f";

async function buildFeathercord() {
  const r = await repo("feathercord", FEATHERCORD_AT);
  const dotnet = existsSync(join(process.env.HOME, ".dotnet/dotnet"))
    ? join(process.env.HOME, ".dotnet/dotnet") : "dotnet";
  if (!existsSync(dotnet) && !have("dotnet")) {
    throw new Error("no dotnet SDK. Install one under ~/.dotnet with the official script.");
  }
  const outDir = join(WORK, "feathercord-publish");
  rmSync(outDir, { recursive: true, force: true });
  const args = [
    "publish", "-c", "Release", "-r", "win-x64",
    "--self-contained", "true",
    "-p:PublishSingleFile=true",
    "-p:IncludeNativeLibrariesForSelfExtract=true",
    /* the bundle deflated: 146 MB becomes 63 MB, and it is unpacked once on
       first run rather than on every launch */
    "-p:EnableCompressionInSingleFile=true",
    "-p:EnableWindowsTargeting=true",
    "-p:DebugType=none",
    "-o", outDir
  ];
  const res = run(dotnet, args, {
    cwd: r.dir,
    env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: "1", DOTNET_NOLOGO: "1" }
  });
  if (res.status !== 0) {
    const errs = (res.stdout || "").split("\n").filter(l => / error [A-Z]{2}\d+/.test(l));
    throw new Error(
      `dotnet publish failed with ${errs.length} compiler errors. The first three:\n` +
      errs.slice(0, 3).map(l => "      " + l.trim()).join("\n"));
  }
  const exe = join(outDir, "Feathercord.exe");
  if (!existsSync(exe)) { throw new Error("dotnet publish succeeded but wrote no Feathercord.exe"); }
  return {
    file: "Feathercord.exe",
    bytes: readFileSync(exe),
    version: `1.0.0 at ${r.commit.slice(0, 7)}`,
    platform: "Windows",
    sources: { [r.url]: r.hash },
    note: "self-contained, so nothing has to be installed first"
  };
}

/* ================= the maths toolkit =================
   MicroPython for the Casio fx-CG100. The repository has no build step; what
   it has is a README that names exactly which files go on the calculator and
   which must not, because casioplot.py is a desktop stub that would shadow
   the module the calculator has built in, and the tests and the hardware
   probes are desktop only. That list is the bundling step, so it is written
   out here and checked against the tree: a file that has been renamed stops
   the build rather than shipping a zip that half works. */
/* The toolkit installs the way its own deploy.sh does it, since the repo was
   reorganised in October 2026: the two launchers as .py, every other device
   module precompiled to .mpy by MicroPython 1.9.4's mpy-cross with
   -mno-unicode, the one build the fx-CG100 loads (and loads several times
   faster than the .py). The module list is the repo's own, devlint's
   DEVICE_FILES, which is what deploy.sh reads too, so a module added upstream
   is shipped without this file changing. */
const CG100_LAUNCHERS = ["maths.py", "module.py"];
/* named so a rename upstream is caught rather than silently shipped */
const CG100_EXCLUDED = ["casioplot.py", "tests.py", "stress.py", "devlint.py", "casioshot.py"];
const MPYCROSS = process.env.MPYCROSS || join(process.env.HOME, "dev/cg100/bin/mpy-cross-1.9.4");

async function buildMathsToolkit() {
  const r = await repo("maths toolkit");
  if (!existsSync(MPYCROSS)) {
    throw new Error(`maths-toolkit: mpy-cross 1.9.4 not found at ${MPYCROSS} (set MPYCROSS)`);
  }
  const device = JSON.parse(must("python3", ["-I", "-c",
    "import json, sys; sys.path.insert(0, '.'); import devlint; print(json.dumps(list(devlint.DEVICE_FILES)))"],
    { cwd: r.dir }).stdout);
  for (const f of CG100_LAUNCHERS.concat(device)) {
    if (!existsSync(join(r.dir, f))) {
      throw new Error(`maths-toolkit: devlint lists ${f} and the repository has no such file`);
    }
  }
  for (const f of CG100_EXCLUDED) {
    if (!existsSync(join(r.dir, f))) {
      throw new Error(`maths-toolkit: ${f} is meant to be left out and is no longer there; ` +
        `check devlint's DEVICE_FILES against the tree`);
    }
  }
  const out = join(WORK, "maths-toolkit-mpy");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const mods = device.filter(f => CG100_LAUNCHERS.indexOf(f) < 0);
  for (const f of mods) {
    must(MPYCROSS, ["-mno-unicode", "-o", join(out, f.replace(/\.py$/, ".mpy")), f], { cwd: r.dir });
  }
  const entries = CG100_LAUNCHERS.concat(["LICENSE", "README.md"])
    .map(name => ({ name, data: readFileSync(join(r.dir, name)) }))
    .concat(mods.map(f => f.replace(/\.py$/, ".mpy"))
      .map(name => ({ name, data: readFileSync(join(out, name)) })))
    .sort((x, y) => x.name < y.name ? -1 : 1);
  return {
    file: "maths-toolkit-cg100.zip",
    bytes: zip(entries),
    version: r.commit.slice(0, 7),
    platform: "Calculator",
    sources: { [r.url]: r.hash },
    note: `${entries.length} files: the two launchers, the modules precompiled to .mpy, the licence and the README`
  };
}

/* ================= Claude OS =================
   The thing itself is an installer, so the download is one: the official
   Debian 13 amd64 netinst, remastered.

   What changes, and nothing else:

     1. preseed.cfg goes into the root of both initrds, which is where
        debian-installer looks for one before it asks anything. The stock
        entries in the boot menu therefore install Claude OS too, which is
        the point of the image.
     2. The repository goes on the image at /claude-os, and the preseed's
        late_command is changed to copy it from there when it is present
        rather than cloning over the network. One line, so that an install
        on a machine whose network comes up late still lands with the repo
        in /opt/claude-os. The GitHub clone stays as the fallback.
     3. One menu entry is added at the top of both the BIOS menu and the
        UEFI one, named for what it does, carrying the auto=true
        priority=critical that docs/INSTALL.md tells a person to type. It is
        the default; everything Debian shipped is still below it.
     4. md5sum.txt is rewritten, or the installer's own integrity check would
        fail on the three files that changed.

   Partitioning stays interactive, because the repository's preseed
   deliberately does not answer it: the target dual-boots Windows and a
   guessed recipe could take the wrong partition. That is why the disclaimer
   on the page says the disk you point it at, rather than the disk.

   The image is rebuilt by loading the netinst into xorriso, replacing those
   files and replaying the boot equipment, rather than by unpacking it to a
   directory and running mkisofs over that. Unpacking loses the hard links
   between firmware/ and pool/, and the rebuilt image came out 195 MB larger
   than the one Debian ships for no gain; replay keeps the El Torito BIOS
   record, the EFI one, the isohybrid MBR and the GPT and APM tables exactly
   as they were, and finishes in two seconds. */
const ISO_DATE = "2026090600000000";
/* the same instant in the format -alter_date takes: MMDDhhmmCCYY */
const ISO_STAMP = "090600002026";

async function buildClaudeOs() {
  for (const t of ["xorriso", "cpio", "gzip"]) {
    if (!have(t)) { throw new Error(`claude-os: ${t} is not installed`); }
  }
  const url = `${DEBIAN_BASE}/${DEBIAN_ISO}`;
  const iso = await source(url, DEBIAN_ISO);

  /* Debian's checksum file, and its signature. The sha256 above already
     pinned the download; this is the independent statement that the pin is
     Debian's number and not one somebody handed us. */
  const sums = join(WORK, "SHA256SUMS");
  await download(`${DEBIAN_BASE}/SHA256SUMS`, sums);
  await download(`${DEBIAN_BASE}/SHA256SUMS.sign`, join(WORK, "SHA256SUMS.sign"));
  const line = readFileSync(sums, "utf8").split("\n").find(l => l.endsWith(" " + DEBIAN_ISO));
  if (!line) { throw new Error(`claude-os: ${DEBIAN_ISO} is not in Debian's SHA256SUMS`); }
  if (line.split(/\s+/)[0] !== iso.hash) {
    throw new Error(`claude-os: the ISO does not match Debian's SHA256SUMS`);
  }
  if (have("gpg")) {
    const v = run("gpg", ["--verify", join(WORK, "SHA256SUMS.sign"), sums]);
    if (v.status === 0 && /Good signature/.test(v.stderr || "")) {
      console.log(`    SHA256SUMS carries a good signature from ${DEBIAN_KEY.slice(-8)}`);
    } else {
      console.log(`    gpg cannot check the signature here (no key: gpg --recv-keys ${DEBIAN_KEY}).` +
        ` The checksum itself matched.`);
    }
  }

  const r = await repo("claude-os");
  const tree = join(WORK, "iso-tree");
  rmSync(tree, { recursive: true, force: true });
  console.log("    unpacking the netinst");
  must("xorriso", ["-osirrox", "on", "-indev", iso.path, "-extract", "/", tree]);
  must("chmod", ["-R", "u+w", tree]);

  /* 2. the repository on the image, and the one line of the preseed that
     points at it. Everything else in preseed.cfg is the repository's. */
  const preseedSrc = readFileSync(join(r.dir, "preseed.cfg"), "utf8");
  const CLONE = /d-i preseed\/late_command string \\\n[^\n]*\n/;
  if (!CLONE.test(preseedSrc)) {
    throw new Error("claude-os: preseed.cfg no longer has the late_command this patches");
  }
  const preseed = preseedSrc.replace(CLONE,
    "d-i preseed/late_command string \\\n" +
    "    if [ -d /cdrom/claude-os ]; then cp -a /cdrom/claude-os /target/opt/claude-os; " +
    "else in-target git clone https://github.com/PointOfPressure/claude-os.git /opt/claude-os || true; fi\n");
  cpSync(r.dir, join(tree, "claude-os"), { recursive: true });

  /* 1. preseed.cfg into the root of each initrd. debian-installer unpacks the
     initrd and reads /preseed.cfg out of it before the first question, which
     is the only way to preseed the questions that come before the network is
     up. A gzip stream followed by a second gzip stream is one gzip stream, so
     the cpio is simply appended. */
  const pdir = join(WORK, "initrd-add");
  rmSync(pdir, { recursive: true, force: true });
  mkdirSync(pdir, { recursive: true });
  writeFileSync(join(pdir, "preseed.cfg"), preseed);
  utimesSync(join(pdir, "preseed.cfg"), 0, 0);
  const cpio = must("sh", ["-c",
    /* --reproducible zeroes the inode number, device and mtime cpio would
       otherwise copy out of the filesystem, which changed every run and took
       the ISO's sha256 with it. gzip -n leaves the name and timestamp out. */
    `cd ${JSON.stringify(pdir)} && echo preseed.cfg | cpio -o -H newc --reproducible --quiet | gzip -9n`],
    { encoding: "buffer" }).stdout;
  for (const rel of ["install.amd/initrd.gz", "install.amd/gtk/initrd.gz"]) {
    const p = join(tree, rel);
    if (!existsSync(p)) { throw new Error(`claude-os: the netinst has no ${rel}`); }
    writeFileSync(p, Buffer.concat([readFileSync(p), cpio]));
    console.log(`    preseed appended to ${rel}`);
  }

  /* 3. the menu entry, first and default, in both bootloaders. */
  const KOPTS = "auto=true priority=critical";
  const txtCfg = join(tree, "isolinux/txt.cfg");
  const txt = readFileSync(txtCfg, "utf8");
  if (!/^label install$/m.test(txt)) { throw new Error("claude-os: isolinux/txt.cfg is not the shape this patches"); }
  writeFileSync(join(tree, "isolinux/claude.cfg"),
    "label claudeos\n" +
    "\tmenu label Install ^Claude OS\n" +
    "\tmenu default\n" +
    "\tkernel /install.amd/vmlinuz\n" +
    `\tappend vga=788 initrd=/install.amd/initrd.gz ${KOPTS} --- quiet \n`);

  /* The entry is included before Debian's own so that it is first as well as
     highlighted, and the timeout is pointed at it. Debian's last included
     file sets a thirty second countdown onto the speech synthesis installer,
     which is the right default for a Debian disc and the wrong one for this:
     a stick left alone at the menu would have installed plain Debian aloud. */
  const menuCfg = join(tree, "isolinux/menu.cfg");
  const menu = readFileSync(menuCfg, "utf8");
  if (!menu.includes("include gtk.cfg")) { throw new Error("claude-os: isolinux/menu.cfg is not the shape this patches"); }
  writeFileSync(menuCfg,
    menu.replace("include gtk.cfg", "include claude.cfg\ninclude gtk.cfg") +
    "\nontimeout claudeos\n");

  const grubCfg = join(tree, "boot/grub/grub.cfg");
  const grub = readFileSync(grubCfg, "utf8");
  const anchor = "menuentry --hotkey=g 'Graphical install' {";
  if (!grub.includes(anchor)) { throw new Error("claude-os: boot/grub/grub.cfg is not the shape this patches"); }
  writeFileSync(grubCfg, grub.replace(anchor,
    "menuentry --hotkey=c 'Install Claude OS' {\n" +
    "    set background_color=black\n" +
    `    linux    /install.amd/vmlinuz vga=788 ${KOPTS} --- quiet \n` +
    "    initrd   /install.amd/initrd.gz\n" +
    "}\n" + anchor));

  /* 4. md5sum.txt, or "Check disc for defects" reports the disc is broken. */
  console.log("    rewriting md5sum.txt");
  const sumLines = [];
  const walkAll = (dir, base) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { walkAll(p, base); }
      else if (e.isFile()) { sumLines.push([relative(base, p), p]); }
    }
  };
  walkAll(tree, tree);
  const md5 = sumLines
    .filter(([rel]) => rel !== "md5sum.txt" && !rel.startsWith("isolinux/boot.cat"))
    .map(([rel, p]) => `${createHash("md5").update(readFileSync(p)).digest("hex")}  ./${rel}`)
    .join("\n") + "\n";
  writeFileSync(join(tree, "md5sum.txt"), md5);

  /* Fixed timestamps on everything that goes into the image, and a fixed
     volume date below, so two runs of this give one ISO. Only the files that
     are mapped in matter; the rest keep whatever Debian recorded. */
  const stamp = p => { try { utimesSync(p, 0, 0); } catch { /* fine */ } };
  for (const rel of ["install.amd/initrd.gz", "install.amd/gtk/initrd.gz",
    "isolinux/claude.cfg", "isolinux/menu.cfg", "boot/grub/grub.cfg",
    "md5sum.txt"]) { stamp(join(tree, rel)); }
  const stampTree = d => {
    stamp(d);
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { stampTree(p); } else { stamp(p); }
    }
  };
  stampTree(join(tree, "claude-os"));

  const outName = `claude-os-${DEBIAN_VERSION}-amd64.iso`;
  const outPath = join(WORK, outName);
  rmSync(outPath, { force: true });
  console.log("    rebuilding the image");
  must("xorriso", [
    "-indev", iso.path, "-outdev", outPath,
    "-boot_image", "any", "replay",
    "-volid", `CLAUDE OS ${DEBIAN_VERSION}`,
    /* the volume's own creation and modification stamps, or every run would
       differ in those bytes and the sha256 could not be pinned */
    "-volume_date", "uuid", ISO_DATE,
    /* and the GPT's disk GUID, which xorriso otherwise draws at random: two
       runs then differed at byte 529, the GPT header's own checksum */
    "-boot_image", "any", "gpt_disk_guid=modification-date",
    "-map", join(tree, "install.amd/initrd.gz"), "/install.amd/initrd.gz",
    "-map", join(tree, "install.amd/gtk/initrd.gz"), "/install.amd/gtk/initrd.gz",
    "-map", join(tree, "isolinux/claude.cfg"), "/isolinux/claude.cfg",
    "-map", join(tree, "isolinux/menu.cfg"), "/isolinux/menu.cfg",
    "-map", join(tree, "boot/grub/grub.cfg"), "/boot/grub/grub.cfg",
    "-map", join(tree, "md5sum.txt"), "/md5sum.txt",
    "-map", join(tree, "claude-os"), "/claude-os",
    /* Rock Ridge records a ctime as well as an mtime, and a ctime cannot be
       set on a file on disk: every run stamped the nodes this maps in with
       the moment they were written, and 121 bytes of the image moved with
       it. Set on the image instead, after the mapping. */
    "-alter_date_r", "b", ISO_STAMP, "/claude-os", "/install.amd", "/isolinux",
    "/boot/grub/grub.cfg", "/md5sum.txt", "--",
    "-alter_date_r", "c", ISO_STAMP, "/claude-os", "/install.amd", "/isolinux",
    "/boot/grub/grub.cfg", "/md5sum.txt", "--"
  ]);

  /* the two boot records and the isohybrid MBR have to have survived, or the
     stick boots on nothing */
  const etr = must("xorriso", ["-indev", outPath, "-report_el_torito", "plain"]);
  const et = (etr.stdout || "") + (etr.stderr || "");
  for (const want of ["BIOS", "UEFI", "isohybrid"]) {
    if (!et.includes(want)) { throw new Error(`claude-os: the rebuilt image has no ${want} boot record`); }
  }

  return {
    file: outName,
    bytes: readFileSync(outPath),
    version: `Debian ${DEBIAN_VERSION} + ${r.commit.slice(0, 7)}`,
    platform: "USB installer",
    sources: { [url]: iso.hash, [r.url]: r.hash },
    note: "the official Debian netinst with the preseed in the initrd"
  };
}

/* ---------- the table ----------
   Each entry says which project's page carries the button, what the thing is
   for the person about to click it, and what has to be said before they do.
   The copy lives here rather than in build.mjs so that the sentence and the
   file it describes are written in one place. */
const ARTEFACTS = [
  {
    id: "chaser",
    build: buildChaser,
    label: "Download for Linux",
    kind: "Flatpak bundle",
    what: "Install it with flatpak, then launch Chaser from the app menu like anything else.",
    disclaimer: "Linux only. It manages a Sober install you already have rather than replacing it.",
    install: [
      ["Install it", "Open a terminal wherever the file landed and run:",
        "flatpak install --user ./chaser.flatpak"],
      ["Run it", "From your app menu, or:",
        "flatpak run org.chaser.Chaser"],
      ["What it needs", "Sober, the Roblox runtime for Linux, installed as a flatpak from Flathub. Chaser writes profiles and FastFlags into that install and starts it. It is not a Roblox client of its own."],
      ["If flatpak is not there", "Every mainstream distribution packages it. Install flatpak first, then run the command above."]
    ]
  },
  {
    id: "feathercord",
    build: buildFeathercord,
    label: "Download for Windows",
    kind: "Windows executable",
    what: "Double click it and Discord's login page opens in the window. Nothing to install.",
    disclaimer: "Unsigned, so Windows warns about it once. It is a window onto Discord's own web client and needs an account you already have.",
    install: [
      ["Run it", "Double click Feathercord.exe. Nothing is installed and nothing is written outside your own user folder."],
      ["The warning Windows shows", "Windows says \"Windows protected your PC\" for any program nobody has paid to sign. Click More info, then Run anyway."],
      ["Checking it is this file", "The sha256 above is what you compare against. In PowerShell, in the folder you saved it to:",
        "Get-FileHash .\\Feathercord.exe"],
      ["What it needs", "The WebView2 runtime, which Windows 10 and 11 already carry. Nothing else."],
      ["What it is not", "It is not a modified Discord and it does nothing to your account beyond logging in. It loads Discord's unaltered web app."]
    ]
  },
  {
    id: "maths-toolkit",
    build: buildMathsToolkit,
    label: "Download for the calculator",
    kind: "MicroPython files",
    what: "Copy the files to the calculator over USB and run maths.py from its Python app.",
    disclaimer: "Not affiliated with or endorsed by Casio. Whether a program may be on your calculator in an exam is your exam board's rule and your responsibility, not this page's. Use at your own risk.",
    install: [
      ["Connect the calculator", "Plug the fx-CG100 into the computer with its USB cable and choose USB Flash on the calculator when it asks. It appears as a removable drive."],
      ["Clear out an older version", "If an earlier version is on the calculator, delete its .py and .mpy files from the drive first. This one is laid out differently, and old modules left beside it are dead weight."],
      ["Copy the files", "Unzip the download and copy every .py and .mpy file to the root of that drive, not into a folder. They all have to sit at the top level or the imports fail."],
      ["Eject and run", "Eject the drive, unplug the cable, open the Python app on the calculator, choose maths.py and run it."],
      ["Finding your way round", "The home menu holds Calculate, Calculus and Algebra, A-Level Maths and Further Maths. The back key goes up a level. Angle mode, and whether working is shown, are both on the home menu."],
      ["Exams", "Exam mode on the fx-CG100 blocks stored programs. Check your exam board's calculator rules before an exam and clear or lock the calculator as they require."]
    ]
  },
  {
    id: "claude-os",
    build: buildClaudeOs,
    label: "Download the USB installer",
    kind: "Bootable ISO",
    what: "Write it to a USB stick, boot the machine from it, and it installs itself.",
    disclaimer: "This formats the partition you point it at and everything on that partition goes. It installs a headless machine on which an agent runs as root. It is for a spare computer, not the one you use.",
    install: [
      ["Write it to a stick, on Windows", "Use Rufus. Pick the ISO, pick the stick, leave the mode at ISO Image, press Start. Anything already on the stick goes."],
      ["On macOS", "Find the stick, unmount it, then write. Check the number twice: the wrong one overwrites the wrong disk.",
        "diskutil list\ndiskutil unmountDisk /dev/diskN\nsudo dd if=claude-os-13.6.0-amd64.iso of=/dev/rdiskN bs=4m"],
      ["On Linux", "GNOME Disks, choose the stick, Restore Disk Image, pick the ISO. Or, checking the letter twice:",
        "sudo dd if=claude-os-13.6.0-amd64.iso of=/dev/sdX bs=4M status=progress oflag=sync"],
      ["First boot", "Boot the machine from the stick. BIOS and UEFI both work. Install Claude OS is the first entry and the one the countdown lands on. Every question is answered already except two: your password, and partitioning."],
      ["Partitioning is the careful part", "Choose Manual. Format only the partition you mean to give it, as btrfs, mounted at /. Leave the EFI partition alone and do not tick format on it, or nothing else on the machine boots. The confirmation screen lists exactly what will be formatted, and reading that screen is the whole safeguard."],
      ["After it reboots", "Log in and run the bootstrap. It reshapes the filesystem and asks for a reboot; run it again after that and it finishes in about fifteen minutes.",
        "sudo /opt/claude-os/bootstrap.sh\nsudo reboot\nsudo /opt/claude-os/bootstrap.sh\nsudo /opt/claude-os/doctor.sh"]
    ]
  }
];

/* ---------- writing an artefact out ----------
   Under the limit it is one file. Over it, it is 8 MiB parts in a directory
   of its own plus a sidecar: the whole file's length and sha256, the part
   size, and the sha256 of every part. functions/dl/[name].js reads that
   sidecar to answer a Range request without reading a byte it does not need,
   and --check reads it to say which part went wrong rather than that
   something did. The sidecar is what the pin table holds, so one pinned line
   covers ninety five files. */
function writeArtefact(bytes, file) {
  if (bytes.length <= PAGES_MAX) {
    writeFileSync(join(OUT, file), bytes);
    return { rel: `downloads/${file}`, href: `/downloads/${file}`,
             split: false, files: 1, sha256: sha256(bytes) };
  }
  const dir = join(PARTS, file);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const hashes = [];
  for (let i = 0, n = 0; i < bytes.length; i += PART_SIZE, n++) {
    const part = bytes.subarray(i, Math.min(i + PART_SIZE, bytes.length));
    writeFileSync(join(dir, partName(n)), part);
    hashes.push(sha256(part));
  }
  const side = {
    file, bytes: bytes.length, sha256: sha256(bytes),
    part: PART_SIZE, parts: hashes.length, hashes
  };
  const rel = `downloads/parts/${file}.json`;
  writeFileSync(join(ROOT, rel), JSON.stringify(side, null, 1));
  return { rel, href: `/dl/${file}`, split: true, files: hashes.length + 1,
           sha256: side.sha256, parts: hashes.length };
}

/* ---------- build ---------- */
async function buildAll() {
  mkdirSync(WORK, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  mkdirSync(PARTS, { recursive: true });

  const manifest = { generated: new Date().toISOString(), pagesLimit: PAGES_MAX, items: {} };
  const seenSrc = {}, seenOut = {};
  const keepTop = new Set(["manifest.json", "parts"]);
  const keepPart = new Set();
  const failed = [];
  let files = 0;

  for (const a of ARTEFACTS) {
    console.log(`==> ${a.id}`);
    let built;
    try {
      built = await a.build();
    } catch (e) {
      console.log(`    NOT PRODUCED: ${e.message}`);
      failed.push({ id: a.id, why: e.message });
      continue;
    }
    for (const [url, h] of Object.entries(built.sources || {})) {
      if (!SOURCE_SHA[url]) { seenSrc[url] = h; }
    }
    /* size decides the shape: Pages will not serve past its limit */
    const w = writeArtefact(built.bytes, built.file);
    files += w.files;
    if (w.split) { keepPart.add(built.file); keepPart.add(built.file + ".json"); }
    else { keepTop.add(built.file); }

    const h = fileHash(join(ROOT, w.rel));
    if (HASHES[w.rel] && HASHES[w.rel] !== "PENDING" && HASHES[w.rel] !== h) {
      throw new Error(`${w.rel}: hash changed\n    pinned ${HASHES[w.rel]}\n    got    ${h}`);
    }
    if (!HASHES[w.rel] || HASHES[w.rel] === "PENDING") { seenOut[w.rel] = h; }

    manifest.items[a.id] = {
      file: built.file,
      href: w.href,
      /* whole file, or stitched back together from parts by /dl/ */
      host: w.split ? "parts" : "pages",
      available: true,
      parts: w.split ? w.parts : 0,
      bytes: built.bytes.length,
      sha256: w.sha256,
      version: built.version,
      platform: built.platform,
      label: a.label,
      kind: a.kind,
      what: a.what,
      disclaimer: a.disclaimer,
      install: a.install,
      note: built.note
    };
    console.log(`    ${built.file}, ${built.bytes.length > PAGES_MAX ? mb(built.bytes.length) : kb(built.bytes.length)}` +
      `, ${w.split ? w.parts + " parts" : "one file"}, ${w.sha256.slice(0, 12)}`);
  }

  /* anything in the tree this run did not write is stale */
  for (const f of readdirSync(OUT)) {
    if (keepTop.has(f)) { continue; }
    console.log(`==> removing downloads/${f}, no longer built`);
    rmSync(join(OUT, f), { recursive: true, force: true });
  }
  if (existsSync(PARTS)) {
    for (const f of readdirSync(PARTS)) {
      if (keepPart.has(f)) { continue; }
      console.log(`==> removing downloads/parts/${f}, no longer built`);
      rmSync(join(PARTS, f), { recursive: true, force: true });
    }
  }
  manifest.notProduced = failed;
  writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));

  const unpinned = Object.keys(seenSrc).length + Object.keys(seenOut).length;
  if (unpinned) {
    console.log(`\n${unpinned} hashes are not pinned yet. Run with --hashes and paste the tables in.`);
  }
  if (failed.length) {
    console.log(`\n${failed.length} of ${ARTEFACTS.length} did not build. Their pages carry no button.`);
  }
  console.log(`\n${files + 1} files in downloads/, which is what a deploy adds to dist/.`);
  return manifest;
}

/* --check: is downloads/ exactly what the table says? No network. Used by
   deploy.sh, so a missing or altered file stops the deploy.

   A sidecar is checked against the pin, and then every part it names against
   the sidecar. That is 800 MB of sha256, two or three seconds, and it is the
   only thing standing between a part that got truncated on a copy and a
   download that installs a corrupt disk image. */
function check() {
  let bad = 0, n = 0, total = 0, parts = 0;
  const keys = Object.keys(HASHES).filter(k => HASHES[k] !== "PENDING");
  if (!keys.length) { console.log("    nothing pinned, run --hashes"); return false; }
  for (const k of keys) {
    const p = join(ROOT, k);
    n++;
    if (!existsSync(p)) { console.log(`    MISSING ${k}`); bad++; continue; }
    const size = statSync(p).size;
    total += size;
    if (size > PAGES_MAX) { console.log(`    ${k} is ${mb(size)}, over the Pages limit`); bad++; }
    if (fileHash(p) !== HASHES[k]) { console.log(`    CHANGED ${k}`); bad++; continue; }
    if (!k.endsWith(".json")) { continue; }

    const side = JSON.parse(readFileSync(p, "utf8"));
    const dir = join(PARTS, side.file);
    let seen = 0;
    for (let i = 0; i < side.parts; i++) {
      const q = join(dir, partName(i));
      if (!existsSync(q)) { console.log(`    MISSING downloads/parts/${side.file}/${partName(i)}`); bad++; continue; }
      const sz = statSync(q).size;
      total += sz; seen += sz; parts++;
      if (sz > PAGES_MAX) { console.log(`    ${side.file}/${partName(i)} is ${mb(sz)}, over the Pages limit`); bad++; }
      if (fileHash(q) !== side.hashes[i]) { console.log(`    CHANGED downloads/parts/${side.file}/${partName(i)}`); bad++; }
    }
    if (seen !== side.bytes) {
      console.log(`    ${side.file}: the parts are ${seen} bytes and the sidecar says ${side.bytes}`); bad++;
    }
  }
  if (!existsSync(join(OUT, "manifest.json"))) { console.log("    MISSING downloads/manifest.json"); bad++; }
  console.log(`    ${n} pinned, ${parts} parts, ${mb(total)}, ${bad ? bad + " problems" : "all match"}`);
  return bad === 0;
}

function printHashes() {
  const src = [], out = [];
  if (existsSync(OUT)) {
    for (const f of readdirSync(OUT).sort()) {
      if (f === "manifest.json" || f === "parts") { continue; }
      out.push(`  "downloads/${f}": "${fileHash(join(OUT, f))}",`);
    }
  }
  if (existsSync(PARTS)) {
    for (const f of readdirSync(PARTS).sort()) {
      if (!f.endsWith(".json")) { continue; }
      out.push(`  "downloads/parts/${f}": "${fileHash(join(PARTS, f))}",`);
    }
  }
  if (existsSync(WORK)) {
    for (const [url, name] of KNOWN_SOURCES()) {
      const p = join(WORK, name);
      if (existsSync(p)) { src.push(`  "${url}": "${fileHash(p)}",`); }
    }
  }
  console.log("const SOURCE_SHA = {\n" + src.join("\n") + "\n};\n\nconst HASHES = {\n" + out.join("\n") + "\n};");
}
function KNOWN_SOURCES() {
  const list = [[
    "https://github.com/PointOfPressure/chaser/releases/download/v0.1.1/chaser.flatpak", "chaser.flatpak"
  ], [`${DEBIAN_BASE}/${DEBIAN_ISO}`, DEBIAN_ISO]];
  for (const n of ["feathercord", "maths toolkit", "claude-os"]) {
    const { repo: r } = commitOf(n);
    const commit = n === "feathercord" ? FEATHERCORD_AT : commitOf(n).commit;
    list.push([`https://codeload.github.com/${OWNER}/${r}/tar.gz/${commit}`,
      `${r}-${commit.slice(0, 12)}.tar.gz`]);
  }
  return list;
}

if (MODE === "--check") {
  process.exit(check() ? 0 : 1);
} else if (MODE === "--hashes") {
  printHashes();
} else {
  await buildAll();
  console.log("==> done");
}
