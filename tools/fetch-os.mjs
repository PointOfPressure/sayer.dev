#!/usr/bin/env node
/* Fetches the machines: v86 and the operating systems it boots.

   /games/os.html is a shell around v86, an x86 PC that recompiles itself to
   WebAssembly as it runs, and the shelf beside it is a list of disk images
   ordered by how much machine each one needs: a boot sector that is 512
   bytes at one end, Haiku wanting 1.28 GB at the other. This script is the
   list of exactly what those are. Every image is one a person is allowed to
   pass on, and the term that permits each one, with where it came from, is
   quoted in docs/OS.md. Nothing is fetched from anybody's CDN at page load:
   the visitor downloads it from this site, and the browser keeps it.

   The images come from i.copy.sh, which is where copy.sh's own v86 page
   loads them from, and the boot options come from src/browser/main.js in the
   v86 repository at the same commit as the emulator, because that file is
   the only record of which memory size and which controller each of these
   systems actually wants. Each source is pinned by sha256 before it is
   opened, the same way the arcade's archives are.

   The output goes to os/ at the repository root, which deploy.sh mirrors to
   dist/os/. Not under assets/: build.mjs copies assets wholesale into every
   scratch build, and the shelf is gigabytes.

     tools/fetch-os.mjs                fetch, verify, write os/
     tools/fetch-os.mjs --check        verify os/ against the pins, no network
     tools/fetch-os.mjs --hashes       print the pin tables for a new version
     tools/fetch-os.mjs --tier=machine fetch one tier only, so the heavy end
                                       can be a second run
     tools/fetch-os.mjs --wire=f.json  fold measured wire numbers into the
                                       manifest
     CHUNK=1048576 tools/fetch-os.mjs --only=haiku
                                       re-split one machine at another part
                                       size, to measure what that size costs

   ---------- how an image is served ----------

   Cloudflare Pages refuses a file over 25 MiB, and the shelf has images of
   two gigabytes, so the big ones have to be split. Most of them are split
   for a different reason: an image served whole is async: false and v86
   downloads every byte of it before the machine starts, so a hard disk or a
   CD is split from 4 MiB up and only a floppy stays in one piece.

   v86 reads a split image through AsyncXHRPartfileBuffer, and the thing to
   know about that buffer, which is not what docs/OS.md said before this
   script was written, is that the part size and the read granularity are the
   same number: it asks for exactly one file per fixed_chunk_size block,
   named

     <dir>/<start>-<start + fixed_chunk_size><ext>

   so "img/haiku/.img.zst" with a 2 MiB chunk fetches
   "img/haiku/0-2097152.img.zst" first. There is a second naming scheme in
   that file, filename-00000000, which is what GNU split produces, but
   buffer_from_object passes partfile_alt_format as a hard-coded false, so
   the offset names are the only ones reachable from the normal V86({hda:...})
   path. Splitting at 24 MiB with 1 MiB reads inside a part is not a thing
   v86 can do.

   That makes the chunk size the whole trade: it is what a single read costs
   over the wire, and it is what decides how many files land in dist/, which
   is the budget that actually binds: Pages allows 20,000 files per site and
   os/ is allowed 9,000 of them. 1 MiB for anything under 128 MB, 2 MiB above
   it. That was picked by measuring, not guessing: NetBSD cold boots 27.4 MB
   at 4 MiB parts and 20.9 MB at 2 MiB, and 1 MiB across the machine tier
   would come to about 9,800 files, over the ceiling on its own. The numbers
   are in docs/OS.md.

   Every part is then zstd-compressed on its own, which is what upstream does
   to its own parts and what v86 undoes in the wasm when the url ends .zst.
   A disk image is mostly zeroes and this is worth about two thirds of the
   bytes. Node's built-in zstd at level 19 with a checksum produces the same
   bytes as `zstd -19`, which was checked against one of copy.sh's own parts
   before this was relied on.

   The work directory keeps the downloaded images, so a second run is
   splitting only. WORK=/some/dir overrides it. Assembling a part-served
   image means one request per upstream part, so the first run of the machine
   tier is a few thousand requests and takes a while. */
import { createHash } from "crypto";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, copyFileSync, createWriteStream, openSync, readSync, closeSync } from "fs";
import { join, dirname, basename, relative } from "path";
import { zstdCompress, zstdDecompressSync, constants as zc } from "zlib";
import { promisify } from "util";

/* zstd at level 19 over nine gigabytes is the slowest thing here by a wide
   margin, and the synchronous call uses one core of the twenty four on this
   machine. The callback form runs on libuv's pool instead, so a dozen parts
   are packed at a time, which measured at about 440% CPU against 100%. The
   pool is asked to widen as well, which only takes if libuv has not already
   built it, so `UV_THREADPOOL_SIZE=16 node tools/fetch-os.mjs` is the way to
   be sure of it. */
process.env.UV_THREADPOOL_SIZE ||= "16";
const squeeze = promisify(zstdCompress);
const LANES = 12;

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "os");
const WORK = process.env.WORK || "/var/tmp/os-fetch";
const LIMIT = 25 * 1024 * 1024;
/* A file over the Pages limit has to be split. An image well under it still
   should be, because a whole-file image is `async: false` and v86 downloads
   every byte of it before the machine starts, and `wire` is the number a
   phone cares about. So a hard disk or a CD is split from 4 MiB up, and only
   a floppy stays in one piece: a 1.44 MB floppy is read almost end to end
   anyway, and no floppy here is bigger than that. */
const WHOLE = 4 * 1024 * 1024;
const WHOLE_FLOPPY = 24 * 1024 * 1024;
const MODE = process.argv[2] || "";
const KB = 1024, MB = 1024 * 1024;

/* ---------- the emulator ----------
   v86, Simplified BSD (BSD-2-Clause), copy/v86. Taken from npm rather than
   from the GitHub release, because the release tag is "latest" and a bot
   moves it: a hash pinned against it would break within the week. The npm
   version is immutable and its package.json records the commit it was built
   from, so the two halves that have to agree, the emulator and the boot
   options in src/browser/main.js, can be taken from one commit.

   The BIOS is not in the npm package and has to come from the repository at
   that commit. SeaBIOS and its VGA BIOS are LGPL-3, so their licence ships
   beside them. The debug builds of both are four times the size and print
   to a console nobody is reading, so only the small ones are taken, and
   v86-fallback.wasm comes along because libv86 reaches for it by name when
   the browser refuses the main one. */
const V86_VERSION = "0.5.458";
const V86_COMMIT = "d96be77";
const RAW = `https://raw.githubusercontent.com/copy/v86/${V86_COMMIT}/`;
const V86 = {
  dir: "v86",
  sources: [
    { url: `https://registry.npmjs.org/v86/-/v86-${V86_VERSION}.tgz` },
    { url: RAW + "bios/seabios.bin", name: "seabios.bin" },
    { url: RAW + "bios/vgabios.bin", name: "vgabios.bin" },
    { url: RAW + "bios/COPYING.LESSER", name: "COPYING.LESSER" }
  ],
  files: [
    ["package/build/libv86.js", "libv86.js"],
    ["package/build/v86.wasm", "v86.wasm"],
    ["package/build/v86-fallback.wasm", "v86-fallback.wasm"],
    ["package/LICENSE", "LICENSE"],
    ["package/package.json", "package.json"],
    ["seabios.bin", "bios/seabios.bin"],
    ["vgabios.bin", "bios/vgabios.bin"],
    ["COPYING.LESSER", "bios/COPYING-LGPL-3.0.txt"]
  ]
};

/* ---------- where the images come from ----------
   i.copy.sh is the host copy.sh's own v86 page loads from. Images under a
   directory are already split there, at the chunk size main.js gives for
   them, so they are pulled part by part, decompressed if they are .zst,
   concatenated, and the whole image is hashed before anything is written.
   That is the pin: one sha256 per image, not one per part. */
const IMAGES = "https://i.copy.sh/";

/* ---------- the shelf ----------
   In the order the page shows them, which is the point of the whole thing:
   512 bytes, then a floppy, then a disk, then a machine.

   `src` is either a single file on i.copy.sh, or { dir, ext, chunk, bytes },
   an image that host serves in parts, where `chunk` is the size i.copy.sh
   serves them at and comes from main.js, not from anything we choose. What
   this script writes is a separate decision made by size further down. `boot` is what goes to the V86
   constructor, minus the urls this script fills in. `state` names an upstream
   state file: v86 can save and restore an entire machine, and for anything
   that takes four minutes to boot the state is the difference between a
   desktop and a progress bar.

   `terms` is the short form of what docs/OS.md says at length. An image with
   nothing that can be written in that field is not in this list; the ones
   that were considered and left out are named in the doc, with why. */
const SHELF = [
  /* ---------- sector: a whole system in 512 bytes ---------- */
  {
    id: "bootlogo", name: "bootLogo", year: 2024, tier: "sector",
    blurb: "Logo, the turtle and all, in a boot sector. Type FD 50 RT 90 and watch it draw.",
    terms: "BSD-2-Clause, nanochess/bootLogo",
    src: { file: "bootlogo.img", bytes: 512 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false
  },
  {
    id: "bootbasic", name: "bootBASIC", year: 2019, tier: "sector",
    blurb: "A BASIC interpreter with line numbers, GOTO and PRINT, in 512 bytes.",
    terms: "BSD-2-Clause, nanochess/bootBASIC",
    src: { file: "bootbasic.img", bytes: 512 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false,
    note: "The prompt is a > and it wants line numbers. Try 10 print \"hi\" then run."
  },
  {
    id: "sectorforth", name: "sectorforth", year: 2020, tier: "sector",
    blurb: "Forth in a boot sector: eight primitives, and everything else is written in itself once you are inside.",
    terms: "MIT, cesarblum/sectorforth",
    src: { file: "sectorforth.img", bytes: 512 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false,
    note: "It answers nothing until you speak Forth to it. Try: 2 3 + ."
  },
  {
    id: "sectorlisp", name: "SectorLISP", year: 2022, tier: "sector",
    blurb: "A LISP with a garbage collector, in 436 bytes.",
    terms: "ISC, jart/sectorlisp",
    src: { file: "sectorlisp-friendly.bin", bytes: 512 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false,
    note: "No prompt, no banner, nothing. Type an expression such as (CONS (QUOTE A) (QUOTE B)) and press Enter."
  },
  {
    id: "tetros", name: "TetrOS", year: 2016, tier: "sector",
    blurb: "Tetris in a boot sector: falling pieces, rotation, line clears.",
    terms: "MIT, daniel-e/tetros",
    src: { file: "tetros.img", bytes: 512 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false
  },
  {
    id: "bootrogue", name: "bootRogue", year: 2019, tier: "sector",
    blurb: "A roguelike in 512 bytes: rooms, corridors, a monster and a way down.",
    terms: "BSD-2-Clause, nanochess/bootRogue",
    src: { file: "bootrogue.img", bytes: 512 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false
  },
  {
    id: "dino", name: "dino", year: 2020, tier: "sector",
    blurb: "Chrome's offline dinosaur, with no Chrome and no operating system under it.",
    terms: "MIT, franeklubi/dino",
    src: { file: "bootdino.img", bytes: 512 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false
  },
  {
    id: "mcp", name: "M/CP", year: 2021, tier: "sector",
    blurb: "A monitor in a boot sector: read memory, write memory, jump to it. The whole of a 1975 front panel, without the switches.",
    terms: "BSD-3-Clause, ybuzoku/MCP",
    src: { file: "mcp2.img", bytes: 512 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false
  },
  {
    id: "stillalive", name: "Still Alive", year: 2022, tier: "sector",
    blurb: "It boots and sings. Nothing else.",
    terms: "MIT, maniekx86/stillalive-os",
    src: { file: "stillalive-os.img", bytes: 368640 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: false, mouse: false
  },
  {
    id: "bootos", name: "bootOS", year: 2019, tier: "sector",
    blurb: "512 bytes with a filesystem, a command line, and files that save.",
    terms: "BSD-2-Clause, nanochess/bootOS",
    src: { file: "bootos-all.img", bytes: 368640 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false,
    note: "dir lists the disk, and you can write a file and get it back after a reboot."
  },
  {
    id: "floppybird", name: "Floppy Bird", year: 2014, tier: "sector",
    blurb: "Flappy Bird with no operating system under it.",
    terms: "MIT, icebreaker/floppybird",
    src: { file: "floppybird.img", bytes: 1474560 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false
  },

  /* ---------- floppy: 1.44 MB, and one of them is a desktop ---------- */
  {
    id: "kolibrios", name: "KolibriOS", year: 2004, tier: "floppy",
    blurb: "A complete graphical desktop, written in assembly, on a 1.44 MB floppy. A window manager in about a second.",
    terms: "GPL-2.0, kolibrios.org",
    src: { file: "kolibri.img", bytes: 1474560 },
    boot: { fda: true, memory_size: 128 * MB, vga_memory_size: 8 * MB },
    keys: true, mouse: true,
    note: "Everything on the desktop is on the floppy: the browser, the media player, the games, the assembler."
  },
  {
    id: "freedos", name: "FreeDOS", year: 1998, tier: "floppy",
    blurb: "The DOS that outlived DOS, on a 720 KB boot floppy, still the thing BIOS updates ship on.",
    terms: "GPL-2.0 kernel, freedos.org",
    src: { file: "freedos722.img", bytes: 737280 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false,
    note: "Whoever built this floppy left three games on it. Type invaders, snake or tetris."
  },
  {
    id: "snowdrop", name: "Snowdrop OS", year: 2017, tier: "floppy",
    blurb: "One person's operating system written from nothing in assembly, with a file manager, a text editor, a BASIC, an assembler, a debugger and a Tetris.",
    terms: "author's grant, sebastianmihai.com",
    src: { file: "snowdrop.img", bytes: 1474560 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: true
  },
  {
    id: "sanos", name: "Sanos", year: 2002, tier: "floppy",
    blurb: "A kernel built to run a JVM and nothing else.",
    terms: "BSD-3-Clause, jbox.dk/sanos",
    src: { file: "sanos-flp.img", bytes: 1474560 },
    boot: { hda: true, memory_size: 128 * MB },
    keys: true, mouse: false,
    note: "It goes looking for a DHCP server and keeps looking. There is no network in here, and v86 always presents the card anyway, so the timeouts scroll for a while before it settles."
  },
  {
    id: "gentleos16", name: "GentleOS/16", year: 2021, tier: "floppy",
    blurb: "Real mode, 16 bit, and a grid of small green programs: a clock, a calendar, a calculator, a piano and some card games.",
    terms: "GPL-2.0, luke8086/gentleos",
    src: { file: "gentleos16-fd1440.img", bytes: 1474560 },
    boot: { fda: true, memory_size: 32 * MB },
    keys: true, mouse: false
  },
  {
    id: "mu", name: "Mu", year: 2021, tier: "floppy",
    blurb: "No C, no libc, no POSIX: a stack of small languages on the bare machine, small enough to hold in your head.",
    terms: "GPL-2.0, akkartik/mu",
    src: { file: "mu-shell.img", bytes: 10321920 },
    boot: { hda: true, memory_size: 256 * MB, mouse_disabled_default: true },
    keys: true, mouse: false
  },

  /* ---------- disk: it wants a hard drive ---------- */
  {
    id: "duskos", name: "Dusk OS", year: 2022, tier: "disk",
    blurb: "A Forth operating system written for the day the supply chain stops, meant to be understood completely by one person and to run on whatever is left.",
    terms: "CC0, duskos.org",
    src: { file: "duskos.img", bytes: 8388608 },
    boot: { hda: true, memory_size: 128 * MB },
    keys: true, mouse: false
  },
  {
    id: "buildroot", name: "Buildroot Linux", year: 2024, tier: "disk",
    blurb: "A Linux kernel and busybox, nothing else.",
    terms: "GPL-2.0, kernel.org and buildroot.org, see below",
    src: { file: "buildroot-bzimage68.bin", bytes: 10068480 },
    /* bzimage is one of the files v86 insists on having whole before it will
       start, the same as the BIOS and a state, so this one cannot be split
       however small the parts are set. At 10 MB that is fine. 64 MB of memory
       is a floor rather than a preference: at 32 MB the kernel decompresses
       and then says nothing on either console. */
    boot: { bzimage: true, memory_size: 64 * MB, cmdline: "console=ttyS0 tsc=reliable mitigations=off random.trust_cpu=on" },
    keys: true, mouse: false,
    note: "Its output goes to the serial port and not to the screen, so the picture stays on the last line of the kernel decompressing. The shell is on the other end of ttyS0, which is where /terminal/ reads it."
  },
  {
    id: "gentleos32", name: "GentleOS/32", year: 2022, tier: "disk",
    blurb: "The same author's second attempt, in protected mode this time, with a windowing system on top.",
    terms: "GPL-2.0, luke8086/gentleos32",
    src: { file: "gentleos32-disk.img", bytes: 8388608 },
    boot: { hda: true, memory_size: 128 * MB },
    keys: true, mouse: true
  },
  {
    id: "quantixos", name: "QuantixOS", year: 2023, tier: "disk",
    blurb: "A hobby kernel under a licence with no conditions at all.",
    terms: "0BSD, MrGilli/QuantixOS",
    src: { file: "quantixos.iso", bytes: 11784192 },
    boot: { cdrom: true, memory_size: 128 * MB },
    keys: true, mouse: true,
    note: "A GRUB menu with one entry and no timer comes first, so press Enter. Then it asks for a password, and the password is root."
  },
  {
    id: "tinycore", name: "Tiny Core Linux", year: 2019, tier: "disk",
    blurb: "A Linux desktop in nineteen megabytes, the whole distribution.",
    terms: "GPL-2.0, tinycorelinux.net",
    src: { file: "TinyCore-11.0.iso", bytes: 19922944 },
    boot: { hda: true, memory_size: 256 * MB },
    keys: true, mouse: true,
    note: "A boot menu comes up with a countdown. Press Enter rather than waiting it out."
  },
  {
    id: "openwrt", name: "OpenWrt", year: 2018, tier: "disk",
    blurb: "The Linux inside almost every router worth reflashing, here with nothing to route.",
    terms: "GPL-2.0, openwrt.org",
    src: { file: "openwrt-18.06.1-x86-legacy-combined-squashfs.img", bytes: 19846474 },
    boot: { hda: true, memory_size: 128 * MB },
    keys: true, mouse: false,
    note: "It boots to a wall of kernel messages and then asks you to press Enter for a shell."
  },
  {
    id: "helenos", name: "HelenOS", year: 2024, tier: "disk",
    blurb: "A microkernel: every driver, filesystem and the network stack are ordinary programs, and killing one does not take the machine down.",
    terms: "BSD-3-Clause, helenos.org",
    src: { file: "HelenOS-0.14.1-ia32.iso", bytes: 25792512 },
    boot: { cdrom: true, memory_size: 256 * MB },
    keys: true, mouse: true
  },
  {
    id: "elks", name: "ELKS", year: 2022, tier: "disk",
    blurb: "Linux for the 8086: a Unix in 640 KB on 1981 hardware.",
    terms: "GPL-2.0, ghaerr/elks",
    src: { file: "elks-hd32-fat.img", bytes: 32514048 },
    boot: { hda: true, memory_size: 32 * MB },
    keys: true, mouse: false,
    note: "It stops at a login prompt. The name is root, and there is no password."
  },
  {
    id: "tilck", name: "Tilck", year: 2024, tier: "disk",
    blurb: "A tiny kernel that runs ordinary Linux binaries, small enough to read in a weekend.",
    terms: "BSD-2-Clause, vvaltchev/tilck",
    src: { file: "tilck.img", bytes: 37748736 },
    boot: { hda: true, memory_size: 128 * MB },
    keys: true, mouse: false,
    note: "Its own bootloader comes up first and waits. Press b."
  },
  {
    id: "slitaz", name: "SliTaz", year: 2024, tier: "disk",
    blurb: "A full Linux desktop, browser included, in under sixty megabytes.",
    terms: "GPL-2.0, slitaz.org",
    src: { file: "slitaz-rolling-2024.iso", bytes: 56573952 },
    boot: { hda: true, memory_size: 512 * MB },
    keys: true, mouse: true
  },
  {
    id: "skift", name: "Skift", year: 2020, tier: "disk",
    blurb: "A hobby desktop with its own compositor and widget toolkit.",
    terms: "MIT, skift-org/skift",
    src: { file: "skift-20200910.iso", bytes: 64452608 },
    boot: { cdrom: true, memory_size: 256 * MB },
    keys: true, mouse: true
  },
  {
    id: "toaruos", name: "ToaruOS", year: 2018, tier: "disk",
    blurb: "A complete Unix-like system, kernel to compositor, written from nothing by one person.",
    terms: "NCSA, klange/toaruos",
    src: { file: "toaruos-1.6.1-core.iso", bytes: 67567616 },
    boot: { cdrom: true, memory_size: 512 * MB, acpi: true },
    keys: true, mouse: true,
    note: "Its own boot menu comes up first. Press Enter for a normal boot."
  },
  {
    id: "sortix", name: "Sortix", year: 2016, tier: "disk",
    blurb: "A Unix built from scratch to be coherent rather than compatible.",
    terms: "ISC, sortix.org",
    src: { file: "sortix-1.0-i686.iso", bytes: 71075840 },
    boot: { cdrom: true, memory_size: 512 * MB },
    keys: true, mouse: false
  },

  /* ---------- machine: it wants a real computer ---------- */
  {
    id: "skiffos", name: "SkiffOS", year: 2024, tier: "machine",
    blurb: "A Linux built to host other Linuxes.",
    terms: "MIT, skiffos/SkiffOS",
    src: { dir: "skiffos/", ext: ".iso", chunk: MB, bytes: 124672000 },
    boot: { cdrom: true, memory_size: 512 * MB },
    keys: true, mouse: false
  },
  {
    id: "unix-v7", name: "Unix V7", year: 1979, tier: "machine",
    blurb: "The Seventh Edition, the one everything after it is descended from, ported to the PC. sh, ed, cc, and the source to all of it on the disk.",
    terms: "Caldera 2002 ancient Unix licence, nordier.com",
    src: { dir: "unix-v7x86-0.8a/", ext: ".img", chunk: 256 * KB, bytes: 152764416 },
    boot: { hda: true, memory_size: 128 * MB },
    keys: true, mouse: false,
    note: "It stops at BOOT [hd(0,0)unix]: and waits. Press Enter and it comes up at a # prompt, already root. It is 1979 in here."
  },
  {
    id: "9front", name: "9front", year: 2024, tier: "machine",
    blurb: "Plan 9, what Bell Labs built after Unix, where everything is a file.",
    terms: "MIT, 9front.org",
    src: { dir: "9front-10931.386/", ext: ".iso", chunk: MB, bytes: 489453568 },
    state: "9front_state-v3.bin.zst",
    boot: { hda: true, memory_size: 128 * MB, acpi: true },
    keys: true, mouse: true
  },
  {
    id: "netbsd", name: "NetBSD", year: 2008, tier: "machine",
    blurb: "The BSD that runs on everything.",
    terms: "BSD-2-Clause, netbsd.org",
    src: { dir: "netbsd/", ext: ".img", chunk: MB, bytes: 511000064 },
    boot: { hda: true, memory_size: 256 * MB },
    keys: true, mouse: false
  },
  {
    id: "minix", name: "MINIX 3", year: 2014, tier: "machine",
    blurb: "The teaching system Linus Torvalds was annoyed by, grown into a self-healing microkernel. It also runs inside every recent Intel chipset.",
    terms: "BSD-3-Clause, minix3.org",
    src: { dir: "minix-3.3.0/", ext: ".iso", chunk: MB, bytes: 605581312 },
    boot: { cdrom: true, memory_size: 256 * MB },
    keys: true, mouse: false,
    note: "It cold boots to a login prompt and tells you what to type: root, then Enter."
  },
  {
    id: "redox", name: "Redox", year: 2024, tier: "machine",
    blurb: "A Unix-like system written entirely in Rust, microkernel and all, with a desktop on top of it.",
    terms: "MIT, redox-os.org",
    src: { dir: "redox_demo_i686_2024-09-07_1225_harddrive/", ext: ".img", chunk: MB, bytes: 671088640 },
    state: "redox_state-v2.bin.zst",
    boot: { hda: true, memory_size: 1024 * MB, acpi: true },
    keys: true, mouse: true,
    note: "It opens on its login screen. The user is already filled in, the password is blank, click Login."
  },
  {
    id: "serenity", name: "SerenityOS", year: 2024, tier: "machine",
    blurb: "A 1990s desktop rebuilt from nothing: its own browser, its own compiler, no third party code.",
    terms: "BSD-2-Clause, serenityos.org",
    src: { dir: "serenity-v3/", ext: ".img.zst", chunk: MB, bytes: 734003200 },
    state: "serenity_state-v4.bin.zst",
    boot: { hda: true, memory_size: 512 * MB, mac_address_translation: true },
    keys: true, mouse: true
  },
  {
    id: "reactos", name: "ReactOS", year: 2025, tier: "machine",
    blurb: "Windows NT rebuilt from the outside in, by people who never saw the source.",
    terms: "GPL-2.0, reactos.org",
    src: { dir: "reactos-v3/", ext: ".img", chunk: MB, bytes: 734003200 },
    state: "reactos_state-v3.bin.zst",
    boot: { hda: true, memory_size: 512 * MB, acpi: true, net_device_type: "virtio", mac_address_translation: true },
    keys: true, mouse: true,
    note: "The Start button works. It is not Windows, and that is the whole trick."
  },
  {
    id: "openbsd", name: "OpenBSD", year: 2019, tier: "machine",
    blurb: "The BSD that audits everything and ships with most of it off.",
    terms: "ISC and BSD, openbsd.org",
    src: { dir: "openbsd/", ext: ".img", chunk: MB, bytes: 1073741824 },
    state: "openbsd_state-v2.bin.zst",
    boot: { hda: true, memory_size: 256 * MB },
    keys: true, mouse: false
  },
  {
    id: "fiwix", name: "FiwixOS", year: 2024, tier: "machine",
    blurb: "A Unix kernel written from nothing, compatible with Linux 2.0.",
    terms: "MIT, fiwix.org",
    src: { dir: "FiwixOS-3.4-i386/", ext: ".img", chunk: MB, bytes: 1073741824 },
    boot: { hda: true, memory_size: 256 * MB },
    keys: true, mouse: false
  },
  {
    id: "haiku", name: "Haiku", year: 2024, tier: "machine",
    blurb: "BeOS, finished by strangers twenty years after Be went under. 1.28 GB of disk to open a window.",
    terms: "MIT, haiku-os.org",
    src: { dir: "haiku-v5/", ext: ".img", chunk: MB, bytes: 1342177280 },
    state: "haiku_state-v5.bin.zst",
    coldNote: "The heaviest thing on the shelf by a distance. Its saved state is 36.5 MiB, which is over what Pages will serve as one file, so it ships in two pieces: opened from those it is 36.5 MB and arrives on a desktop, and started cold it reads 428 MB off the disk and takes minutes, stopping at its own boot manager on the way, where you press Enter.",
    boot: { hda: true, memory_size: 512 * MB, acpi: true },
    keys: true, mouse: true
  },
  {
    id: "freebsd", name: "FreeBSD", year: 2018, tier: "machine",
    blurb: "Two gigabytes of the operating system that runs Netflix and the PlayStation, in a tab.",
    terms: "BSD-2-Clause, freebsd.org",
    src: { dir: "freebsd/", ext: ".img", chunk: MB, bytes: 2147483648 },
    state: "freebsd_state-v2.bin.zst",
    boot: { hda: true, memory_size: 256 * MB },
    keys: true, mouse: false
  }
];

/* sha256 of every file downloaded, by url, and of every part-served image
   after its parts are put back together, by id. Written by --hashes and
   pasted here; a download that does not match is refused before it is
   opened. */
const SOURCE_SHA = {
  "https://registry.npmjs.org/v86/-/v86-0.5.458.tgz": "39238ec38eb940096af057eb3b99513dcd6e6e911e4e40dd4ef582cee7debc45",
  "https://raw.githubusercontent.com/copy/v86/d96be77/bios/seabios.bin": "73e3f359102e3a9982c35fce98eb7cd08f18303ac7f1ba6ebfbe6cdc1c244d98",
  "https://raw.githubusercontent.com/copy/v86/d96be77/bios/vgabios.bin": "a4bc0d80cc3ca028c73dafa8fee396b8d054ce87ebd8abfbd31b06b437607880",
  "https://raw.githubusercontent.com/copy/v86/d96be77/bios/COPYING.LESSER": "a853c2ffec17057872340eee242ae4d96cbf2b520ae27d903e1b2fef1a5f9d1c",
  "bootlogo": "62855369efbde2d724e9f8488d0d7cb41bc62f5bcc53385f18d79d9a3dcebaf0",
  "bootbasic": "64fcff7e2cdfcd3e2cd383a77dfec47fb6d0b3f62a004137dd3a07620b787027",
  "sectorforth": "d3eb189451081566f1074db787c4df47e279a93e681d8064be6ba70dadd10332",
  "sectorlisp": "2b71dffae9900f3aa280ad6eb3bb2752dffb589a8d9a5463515683d03e7021d8",
  "tetros": "fb9c23e1ffbe25ee35e2dd5a4f60c7e79710d0319ffa83da89fe0dd8a79f293c",
  "bootrogue": "fa2fe4eb87c6cbc3e36b969eb2dc8ff1acdaebbbff75bd442e45b2d1a6499c3f",
  "dino": "16181cacc35919c8c7a9e6f71320c06f2ea13a8a0a9319fb67f1a106e97c890a",
  "mcp": "32232171a3a2bd08f852fbbab870f16d6f38ac3564c6d991bc19a06129bcc9b6",
  "stillalive": "267ce04d2109ca118c662208060430345fbecd464d6797f5febf27bebc05773c",
  "bootos": "20927188a96cca1cc41bd43a24186cd6fb3e68a4f82fdaf7c2e59c9bfd874653",
  "floppybird": "5db1b469e25e9eda7b8c0f666d6b655bab083c85618a9453ee72f1201cca840f",
  "kolibrios": "f3ec74d5b70e5b7a8b0d053a1ada738a75159366b50af8a427845f87e0a91be5",
  "freedos": "8ecc7604d4c17c16e136d219a92e64747196d9ae044690e90be9ca0468b1ff12",
  "snowdrop": "42dd2fdba85d2ddc00aed7eb5ddd5f1b50d13c6477a4eff8fb88eba8c05d2e28",
  "sanos": "17a9f41624f3fa4bad1a79430ac3be80b5494add02e8eb51b8448e107a9076de",
  "gentleos16": "b4b73fb8f9662d8d55ed5563803e7ce61e0cacef700e5b24f1f947d16482a201",
  "mu": "59cbf1e653aa62be7665eced3021bb4883bf96188591f9b0a176566ec38b6344",
  "duskos": "5b0633abf967bdea319a454126da687db3ee7e0ce6636c2e0665d00fe406f51a",
  "buildroot": "507a759c70ab7a490a233be454d0b5b88bc667956a410b531cb4edc091e2eb1c",
  "gentleos32": "782f09b57fa76cb55f9e24af2a7b12173673f4dc6ce2e1155f3e09b13a33d298",
  "quantixos": "904e32a4a3c877702482511d2c7f0eceaed248c92ba149b82a839d37b604c418",
  "tinycore": "778fc3788d9df3de72970827968b2b195aca827401db6f6f9cbdb737d4300bda",
  "openwrt": "b89d73d079322f844a49c7d829f91054159bfec06a65261114127bd440a2e36a",
  "helenos": "1b15da0459cbfe28a6d3058675c2c20a4b03584cfb4d034c0ccb17b521791ccb",
  "elks": "9793dc3b1c8c5edfa9672dcfa3c899d1842e817f4c99f9f2be0855decb700c08",
  "tilck": "3abdca1f619510dab0fc471bad9a2b829070d8b9c6d078edefa85a839bb6f1c2",
  "slitaz": "9ed8798ac6a4b9add3251b7c9249679991ecda28da78299444e5f7d978104c4e",
  "skift": "04d52655b182ed8956576a1a51c0976c45571a1137698c13a42f300125dc1b70",
  "toaruos": "f0ebb2b5ea96d938d8cc942dd75e549318b7cce3a1f88bfe291a648a4e857ea5",
  "sortix": "03d91cf60e409300f4cb7cbe115f0c86de36841386644a340457fe6ec6a535b7",
  "skiffos": "e151b70ffabc815f10db6ecb512de4a79794b2cd738104c3736a50394a148490",
  "unix-v7": "f2aee043d6847008b00330cc72e168ff8e59ada5e2ddfa50808708c0ff7793df",
  "9front": "f16b62e85ae453a8ccc1687750427092d8c57e8622d449b8b2a37c7765753872",
  "https://i.copy.sh/9front_state-v3.bin.zst": "dafb89e4de53c35d0e9786080fa0038d70fe8df2b5e19bada93011e7027aaa78",
  "netbsd": "1864506ebba977423a166d18ca7dbdcb49f01033220bfec566b5d4ce51936abd",
  "minix": "389be8cbc2b74022671c082d0b88511b17e63b18003a14647b03331e3467b4c4",
  "redox": "36b5b93f986196943bc5cd27359d85b7427c76baa5cd85d6d90932f0cee01401",
  "https://i.copy.sh/redox_state-v2.bin.zst": "2c5bbd280418cd8e6d028cbbb1789b16881113bf7ee9eb2f6a7ec09471425f2e",
  "serenity": "9ec55a6cd66c2a764ea98c22b3ae8f75587bbb4861a11dedc55d038f40e21134",
  "https://i.copy.sh/serenity_state-v4.bin.zst": "7bbfc514e53e3050de85cca474943a101738716baf6d69ab4d9c891eb370d8e4",
  "reactos": "c09de8d90a7831d48324c8b1f7a4a8f1667ad5294ebfc43ab5ae094c9e581fec",
  "https://i.copy.sh/reactos_state-v3.bin.zst": "570d7a162c05c636ce26873a44ef24761c35f9913cce04be2605a51a8338ac1b",
  "openbsd": "90158597e5e9c7ba5ba038618d4eae7dac5d7e265a34c91a0c958c2364bbbebf",
  "https://i.copy.sh/openbsd_state-v2.bin.zst": "6d2445feba2a1eb76b27ecb0247333536edfc716e938c69b3f4afb54af792f09",
  "fiwix": "ef757b3cd03d7db355efb96daa8ea3bd0cbfd58aa7adfdbd671f7d23d6976dc7",
  "haiku": "a4ff063f8c24f15a562ceb12d9a4f094aedd2b90ce926a88fe407d41ff95d1cf",
  "https://i.copy.sh/haiku_state-v5.bin.zst": "bb21f81b140063662b798d861f6caf55329615b41df6944a7ad8d72ab967b321",
  "freebsd": "5f9b96399e0e9bc0604c733f52cd4a73e322b77e41562d71dfca44656e9a6931",
  "https://i.copy.sh/freebsd_state-v2.bin.zst": "cd7b8f9e8b2d76ff50d4b6f839ba9afdbc3332e4989c65af626acc616a417ddc",
};

/* sha256 of the vendored emulator files, keyed by path under os/. The images
   are not in here: a split machine is thousands of parts and the table would
   be longer than the script. os/parts.json carries one line per shipped file
   and is itself pinned below, which comes to the same guarantee. */
const HASHES = {
  "v86/bios/COPYING-LGPL-3.0.txt": "a853c2ffec17057872340eee242ae4d96cbf2b520ae27d903e1b2fef1a5f9d1c",
  "v86/bios/seabios.bin": "73e3f359102e3a9982c35fce98eb7cd08f18303ac7f1ba6ebfbe6cdc1c244d98",
  "v86/bios/vgabios.bin": "a4bc0d80cc3ca028c73dafa8fee396b8d054ce87ebd8abfbd31b06b437607880",
  "v86/libv86.js": "11ac63cc342d37f68182f409d08f84a3750e1d48a027718fd9c0ed821e872c37",
  "v86/LICENSE": "3f61ba65e3215b09ef264ba8d777d73c19644309fbb705967634eb5147e500a0",
  "v86/package.json": "e13e9d5ab112a256a2e04664b613c520dafc2a78f1d45daeec1e56eb6c72e6c9",
  "v86/v86-fallback.wasm": "6a79b9b0ba69dbfdcfdf2ded7fdf1048c0813ab7e4f6bf602949b13d058fe97a",
  "v86/v86.wasm": "6121632f6d657d03f2286341ed87edcafd4945fa65ae765b4c7fd0bf2554a9c7",
};

const PARTS_SHA = "dceeb70493175a11dd159b442ec225a9e54e69368d3e43542d3ee67d5be4d962";

const sha256 = buf => createHash("sha256").update(buf).digest("hex");
const fileHash = p => sha256(readFileSync(p));
const mb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : (n / 1024).toFixed(1) + " KB";

function hashBig(p) {
  const h = createHash("sha256");
  const fd = openSync(p, "r");
  const buf = Buffer.alloc(4 * MB);
  for (;;) {
    const n = readSync(fd, buf, 0, buf.length, null);
    if (!n) { break; }
    h.update(buf.subarray(0, n));
  }
  closeSync(fd);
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

/* A fetch that gives up rather than half-writing: the part files are the
   input to a sha256 of the whole image, so a truncated one has to fail
   loudly here and not quietly later. */
async function download(url, dest, expect) {
  if (existsSync(dest) && statSync(dest).size > 0 && (!expect || statSync(dest).size === expect)) { return; }
  mkdirSync(dirname(dest), { recursive: true });
  let last;
  for (let go = 0; go < 4; go++) {
    try {
      const res = await fetch(url);
      if (!res.ok) { throw new Error(`${res.status}`); }
      const buf = Buffer.from(await res.arrayBuffer());
      if (expect && buf.length !== expect) { throw new Error(`${buf.length} bytes, wanted ${expect}`); }
      writeFileSync(dest, buf);
      return;
    } catch (e) { last = e; }
  }
  throw new Error(`${url}: ${last.message}`);
}

/* i.copy.sh serves a split image as one file per chunk, named by the byte
   range it covers, and compresses each one when the extension says .zst.
   Putting the image back together is the only way to hash the thing itself
   rather than somebody's slicing of it. */
async function assemble(m, dest) {
  const { dir, ext, chunk, bytes } = m.src;
  const count = Math.ceil(bytes / chunk);
  const zstd = ext.endsWith(".zst");
  const cache = join(WORK, "parts", m.id);
  mkdirSync(cache, { recursive: true });
  const out = createWriteStream(dest);
  let done = 0, pulled = 0;
  for (let i = 0; i < count; i++) {
    const start = i * chunk;
    const name = `${start}-${start + chunk}${ext}`;
    const at = join(cache, name);
    if (!existsSync(at) || !statSync(at).size) {
      await download(IMAGES + dir + name, at);
      pulled++;
    }
    let block = readFileSync(at);
    if (zstd) { block = zstdDecompressSync(block); }
    const want = Math.min(chunk, bytes - start);
    if (!out.write(block.subarray(0, want))) { await new Promise(r => out.once("drain", r)); }
    done += want;
    if (i % 64 === 0 || i === count - 1) { process.stdout.write(`\r    ${i + 1}/${count} parts, ${mb(done)}   `); }
  }
  await new Promise(r => out.end(r));
  const got = statSync(dest).size;
  if (got !== bytes) { throw new Error(`${m.id}: assembled ${got} bytes from ${count} parts, wanted ${bytes}`); }
  process.stdout.write(`\r    ${count} parts, ${mb(done)}, ${pulled} fetched          \n`);
}

/* Splitting, the way v86 will ask for it back: one file per chunk, named by
   the byte range, zero-padded to a full chunk at the end so the decompressor
   always gets what it was promised, and each one zstd on its own. This is
   what tools/split-image.py in the v86 repository does, and the bytes come
   out identical to the parts copy.sh publishes. */
async function split(image, into, chunk, ext) {
  const size = statSync(image).size;
  const count = Math.ceil(size / chunk);
  const names = [];
  for (let start = 0; start < size; start += chunk) { names.push(`${start}-${start + chunk}${ext}.zst`); }

  /* zstd at level 19 is deterministic, so parts that are already there for an
     image whose sha256 has just been checked are the parts this would write.
     Skipping them is what makes a second run cost seconds instead of half an
     hour, and --check hashes every one of them afterwards anyway, so a part
     that is somehow wrong is still caught before a deploy. */
  if (names.every(n => existsSync(join(into, n))) && readdirSync(into).filter(n => n.endsWith(".zst") && n !== "state.bin.zst").length === count) {
    const bytes = names.reduce((n, f) => n + statSync(join(into, f)).size, 0);
    return { files: names, bytes, chunk, count, kept: true };
  }

  rmSync(into, { recursive: true, force: true });
  mkdirSync(into, { recursive: true });
  const fd = openSync(image, "r");
  const files = [];
  const running = new Set();
  let total = 0, done = 0, failure = null;
  for (let start = 0; start < size; start += chunk) {
    const buf = Buffer.alloc(chunk);
    const n = readSync(fd, buf, 0, chunk, start);
    if (n < chunk) { buf.fill(0, n); }
    const name = `${start}-${start + chunk}${ext}.zst`;
    files.push(name);
    /* the lanes catch their own failures and hand them back through
       `failure`, because a rejected promise that has already been taken out
       of the set is an unhandled rejection and a silently short image */
    const job = (async () => {
      try {
        const packed = await squeeze(buf, { params: { [zc.ZSTD_c_compressionLevel]: 19, [zc.ZSTD_c_checksumFlag]: 1 } });
        writeFileSync(join(into, name), packed);
        total += packed.length;
        done++;
        if (done % 32 === 0 || done === count) { process.stdout.write(`\r    packing ${done}/${count}   `); }
      } catch (e) { failure = failure || e; }
    })();
    running.add(job);
    job.then(() => running.delete(job));
    if (running.size >= LANES) { await Promise.race(running); }
  }
  await Promise.all(running);
  closeSync(fd);
  if (failure) { throw failure; }
  if (done !== count) { throw new Error(`${into}: wrote ${done} of ${count} parts`); }
  process.stdout.write("\r                         \r");
  return { files, bytes: total, chunk, count };
}

async function fetchSource(url, dest) {
  await download(url, dest);
  const got = fileHash(dest);
  const want = SOURCE_SHA[url];
  if (want && got !== want) {
    throw new Error(`${url}\n    expected ${want}\n    got      ${got}\n    Delete ${dest} and rerun if the download was cut short.`);
  }
  return { hash: got, pinned: !!want };
}

async function vendorV86(seen, record) {
  console.log(`==> v86 ${V86_VERSION} (copy/v86 ${V86_COMMIT})`);
  const src = join(WORK, `v86-${V86_VERSION}`);
  mkdirSync(src, { recursive: true });
  for (const s of V86.sources) {
    const name = s.name || basename(new URL(s.url).pathname);
    const saved = join(WORK, `v86-${V86_VERSION}-${name}`);
    const got = await fetchSource(s.url, saved);
    if (!got.pinned) { seen[s.url] = got.hash; }
    if (s.name) { copyFileSync(saved, join(src, s.name)); }
    else { const { execFileSync } = await import("child_process"); execFileSync("tar", ["xzf", saved, "-C", src]); }
  }
  const dir = join(OUT, V86.dir);
  rmSync(dir, { recursive: true, force: true });
  let total = 0;
  for (const [from, to] of V86.files) {
    const f = join(src, from);
    if (!existsSync(f)) { throw new Error(`v86: ${from} is not in the archive`); }
    mkdirSync(dirname(join(dir, to)), { recursive: true });
    copyFileSync(f, join(dir, to));
    total += record(`${V86.dir}/${to}`, join(dir, to)).size;
  }
  console.log(`    ${V86.files.length} files, ${mb(total)}`);
  return { version: V86_VERSION, commit: V86_COMMIT, bytes: total };
}

/* Two of these running at once share the work directory and both write the
   same assembled image, and what comes out is a file of the right name and
   the wrong length. That happened once, silently, and cost an hour, so the
   second one now refuses to start. */
function lock() {
  const at = join(WORK, "lock");
  mkdirSync(WORK, { recursive: true });
  if (existsSync(at)) {
    const pid = Number(readFileSync(at, "utf8"));
    let alive = false;
    try { process.kill(pid, 0); alive = true; } catch { alive = false; }
    if (alive) { throw new Error(`another fetch-os is already running as pid ${pid}. Wait for it, or remove ${at} if it is gone.`); }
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
  /* the limit is checked here, on every file, before anything downstream
     can assume it fits. The emulator files are pinned one by one in HASHES;
     the image parts go through parts.json instead. */
  const record = (rel, p) => {
    const size = statSync(p).size;
    if (size > LIMIT) { throw new Error(`os/${rel} is ${mb(size)}, over the ${mb(LIMIT)} Pages limit`); }
    if (!rel.startsWith("img/")) {
      const h = fileHash(p);
      if (HASHES[rel] && HASHES[rel] !== h) { throw new Error(`os/${rel}: hash changed\n    pinned ${HASHES[rel]}\n    got    ${h}`); }
      if (!HASHES[rel]) { seen[rel] = h; }
    }
    return { size };
  };

  const manifest = existsSync(join(OUT, "manifest.json"))
    ? JSON.parse(readFileSync(join(OUT, "manifest.json"), "utf8"))
    : { generated: null, v86: null, limit: LIMIT, machines: [] };
  const previous = new Map(manifest.machines.map(m => [m.id, m]));
  const parts = existsSync(join(OUT, "parts.json"))
    ? JSON.parse(readFileSync(join(OUT, "parts.json"), "utf8"))
    : {};

  const v86 = await vendorV86(seen, record);

  const shelf = [];
  for (const m of SHELF) {
    const keep = !only.length || only.includes(m.tier) || only.includes(m.id);
    if (!keep) {
      const old = previous.get(m.id);
      if (old) { shelf.push(old); }
      continue;
    }
    console.log(`==> ${m.id}: ${m.name} (${m.tier})`);
    const dir = join(OUT, "img", m.id);
    mkdirSync(dir, { recursive: true });
    const image = join(WORK, `img-${m.id}`);
    const ext = m.src.file ? m.src.file.slice(m.src.file.lastIndexOf(".")) : m.src.ext.replace(/\.zst$/, "");

    if (m.src.file) {
      await download(IMAGES + m.src.file, image, m.src.bytes);
    } else if (!existsSync(image) || statSync(image).size !== m.src.bytes) {
      await assemble(m, image);
    }
    const bytes = statSync(image).size;
    if (bytes !== (m.src.bytes ?? bytes)) { throw new Error(`${m.id}: ${bytes} bytes, main.js says ${m.src.bytes}`); }
    const hash = hashBig(image);
    const want = SOURCE_SHA[m.id];
    if (want && hash !== want) { throw new Error(`${m.id}: image sha256 changed\n    pinned ${want}\n    got    ${hash}`); }
    if (!want) { seen[m.id] = hash; }

    /* small enough to serve whole, or split into what v86 will ask for */
    const boot = { ...m.boot };
    const which = boot.fda ? "fda" : boot.cdrom ? "cdrom" : boot.bzimage ? "bzimage" : "hda";
    delete boot.fda; delete boot.cdrom; delete boot.hda; delete boot.bzimage;
    let files;
    if (bytes <= (which === "fda" || which === "bzimage" ? WHOLE_FLOPPY : WHOLE)) {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      /* the terminal page looks for a machine whose boot carries a bzimage,
         so that one is named for what it is rather than for a disk */
      const name = (which === "bzimage" ? "bzimage" : "disk") + ext;
      copyFileSync(image, join(dir, name));
      record(`img/${m.id}/${name}`, join(dir, name));
      files = [name];
      boot[which] = { url: `img/${m.id}/${name}`, size: bytes, async: false };
      console.log(`    one file, ${mb(bytes)}`);
    } else {
      /* 1 MiB under 128 MB, 4 MiB above it. CHUNK= overrides it, which is
         only for measuring what a different part size costs over the wire:
         a normal run puts it back. */
      const chunk = Number(process.env.CHUNK) || (bytes > 128 * MB ? 2 * MB : MB);
      const s = await split(image, dir, chunk, ext);
      for (const f of s.files) { record(`img/${m.id}/${f}`, join(dir, f)); }
      files = s.files;
      boot[which] = { url: `img/${m.id}/${ext}.zst`, size: bytes, async: true, fixed_chunk_size: chunk, use_parts: true };
      console.log(`    ${s.count} parts of ${mb(chunk)}, ${mb(s.bytes)} on disk (${(100 * s.bytes / bytes).toFixed(0)}% of the image)${s.kept ? ", already there" : ""}`);
    }

    /* v86 loads a state as one whole file: add_file treats initial_state as
       something that must exist before boot, so there is no part path for it
       the way there is for a disk. A state over the Pages limit therefore
       cannot ship at all, and the machine cold boots instead. Haiku is the
       one this bites: 229 MB of memory, 36.5 MiB compressed, and recompressing
       it at zstd -22 --long=31 only reaches 31.7 MiB. */
    let state, stateParts, stateBytes, note = m.note;
    if (m.state) {
      const saved = join(WORK, `state-${m.id}.bin.zst`);
      const got = await fetchSource(IMAGES + m.state, saved);
      if (!got.pinned) { seen[IMAGES + m.state] = got.hash; }
      const size = statSync(saved).size;
      if (size > LIMIT) {
        /* Over the Pages limit, so it cannot be one url. It can still be one
           buffer: v86 takes initial_state as { buffer: ArrayBuffer } as well
           as { url }, and restore_state sniffs the zstd magic itself. So the
           state ships in pieces under 24 MiB and the manifest offers them as
           `stateParts`, which is additive: a page that ignores the field cold
           boots this machine exactly as before. For Haiku that is the
           difference between 36.5 MiB and 428 MB. */
        const step = 24 * MB;
        const buf = readFileSync(saved);
        stateParts = [];
        for (let at = 0, i = 0; at < buf.length; at += step, i++) {
          const name = `state.bin.zst-${i}`;
          writeFileSync(join(dir, name), buf.subarray(at, at + step));
          record(`img/${m.id}/${name}`, join(dir, name));
          files.push(name);
          stateParts.push(`img/${m.id}/${name}`);
        }
        stateBytes = size;
        console.log(`    state is ${mb(size)}, over the ${mb(LIMIT)} Pages limit, so it ships as ${stateParts.length} pieces`);
        note = m.coldNote || note;
      } else {
        copyFileSync(saved, join(dir, "state.bin.zst"));
        record(`img/${m.id}/state.bin.zst`, join(dir, "state.bin.zst"));
        files.push("state.bin.zst");
        state = `img/${m.id}/state.bin.zst`;
        console.log(`    state ${mb(size)}`);
      }
    }

    boot.bios = { url: "v86/bios/seabios.bin" };
    boot.vga_bios = { url: "v86/bios/vgabios.bin" };

    const old = previous.get(m.id);
    shelf.push({
      id: m.id, name: m.name, year: m.year, tier: m.tier,
      bytes, wire: old && old.wire && old.bytes === bytes ? old.wire : null,
      blurb: m.blurb, terms: m.terms,
      boot, ...(state ? { state } : {}), ...(stateParts ? { stateParts, stateBytes } : {}),
      keys: m.keys, mouse: m.mouse, ...(note ? { note } : {}),
      source: m.src.file ? IMAGES + m.src.file : IMAGES + m.src.dir, sha256: hash,
      files: files.length
    });
    parts[m.id] = files.map(f => [`img/${m.id}/${f}`, fileHash(join(dir, f))]);
  }

  const order = { sector: 0, floppy: 1, disk: 2, machine: 3 };
  shelf.sort((a, b) => order[a.tier] - order[b.tier] || SHELF.findIndex(m => m.id === a.id) - SHELF.findIndex(m => m.id === b.id));

  /* anything under os/img/ this run did not account for is stale */
  const live = new Set(shelf.map(m => m.id));
  const imgdir = join(OUT, "img");
  if (existsSync(imgdir)) {
    for (const d of readdirSync(imgdir)) {
      if (!live.has(d)) {
        console.log(`==> removing os/img/${d}, no longer on the shelf`);
        rmSync(join(imgdir, d), { recursive: true, force: true });
        delete parts[d];
      }
    }
  }
  for (const k of Object.keys(parts)) { if (!live.has(k)) { delete parts[k]; } }

  writeFileSync(join(OUT, "parts.json"), JSON.stringify(parts, null, 0));
  writeFileSync(join(OUT, "manifest.json"), JSON.stringify({
    generated: new Date().toISOString(),
    v86,
    limit: LIMIT,
    machines: shelf
  }, null, 1));

  let files = 0, total = 0;
  for (const rel of walk(OUT)) { files++; total += statSync(join(OUT, rel)).size; }
  console.log(`\n==> os/ is ${files} files, ${mb(total)}, ${shelf.length} machines`);

  const unpinned = Object.keys(seen);
  if (unpinned.length) {
    console.log(`${unpinned.length} hashes are not pinned yet. Run with --hashes and paste the tables in.`);
  }
}

/* --check: is os/ exactly what the pins say? No network. Run by deploy.sh,
   so a missing or altered file stops the deploy before it ships a page whose
   every load fails. The images go through os/parts.json, which is itself
   pinned, so one line in this file covers several thousand of them. */
function check() {
  let bad = 0, n = 0, total = 0;
  const keys = Object.keys(HASHES);
  if (!keys.length || !PARTS_SHA) { console.log("    nothing pinned, run --hashes"); return false; }
  for (const k of keys) {
    const p = join(OUT, k);
    n++;
    if (!existsSync(p)) { console.log(`    MISSING os/${k}`); bad++; continue; }
    total += statSync(p).size;
    if (fileHash(p) !== HASHES[k]) { console.log(`    CHANGED os/${k}`); bad++; }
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
      if (size > LIMIT) { console.log(`    TOO BIG os/${rel}, ${mb(size)}`); bad++; }
      if (fileHash(p) !== want) { changed++; }
    }
    if (missing) { console.log(`    ${id}: ${missing} files missing`); bad += missing; }
    if (changed) { console.log(`    ${id}: ${changed} files changed`); bad += changed; }
  }
  const manifest = join(OUT, "manifest.json");
  if (!existsSync(manifest)) { console.log("    MISSING os/manifest.json"); bad++; }
  else { n++; total += statSync(manifest).size; }
  console.log(`    v86 ${V86_VERSION}, ${Object.keys(parts).length} machines, ${n} files, ${mb(total)}, ${bad ? bad + " problems" : "all match"}`);
  return bad === 0;
}

/* Three tables, in the shape they are pasted in above. */
function printHashes() {
  const src = [];
  for (const s of V86.sources) {
    const name = s.name || basename(new URL(s.url).pathname);
    const saved = join(WORK, `v86-${V86_VERSION}-${name}`);
    if (existsSync(saved)) { src.push(`  "${s.url}": "${fileHash(saved)}",`); }
  }
  for (const m of SHELF) {
    const image = join(WORK, `img-${m.id}`);
    if (existsSync(image)) { src.push(`  "${m.id}": "${hashBig(image)}",`); }
    if (m.state) {
      const saved = join(WORK, `state-${m.id}.bin.zst`);
      if (existsSync(saved)) { src.push(`  "${IMAGES + m.state}": "${fileHash(saved)}",`); }
    }
  }
  const out = [];
  const dir = join(OUT, V86.dir);
  if (existsSync(dir)) {
    for (const rel of walk(dir)) { out.push(`  "${V86.dir}/${rel}": "${fileHash(join(dir, rel))}",`); }
  }
  const pj = join(OUT, "parts.json");
  console.log("const SOURCE_SHA = {\n" + src.join("\n") + "\n};\n\nconst HASHES = {\n" + out.join("\n") + "\n};\n");
  console.log(`const PARTS_SHA = "${existsSync(pj) ? fileHash(pj) : ""}";`);
}

/* `wire` is measured, never estimated: a harness boots each machine in
   headless chromium with the network log open and counts the bytes of that
   machine's own files. This folds the answer into the manifest, because the
   manifest is what the page reads and a number nobody can see is not a
   number. */
function foldWire(from) {
  const measured = JSON.parse(readFileSync(from, "utf8"));
  const at = join(OUT, "manifest.json");
  const manifest = JSON.parse(readFileSync(at, "utf8"));
  let n = 0, missing = [];
  for (const m of manifest.machines) {
    const w = measured[m.id];
    if (w && typeof w.wire === "number" && w.wire > 0) {
      m.wire = w.wire;
      /* the harness gave up before the machine stopped reading, so the number
         is a floor and the page should say "at least" rather than a figure */
      if (w.capped) { m.wireIsFloor = true; } else { delete m.wireIsFloor; }
      n++;
    } else if (m.wire === null) { missing.push(m.id); }
  }
  writeFileSync(at, JSON.stringify(manifest, null, 1));
  console.log(`    ${n} of ${manifest.machines.length} machines have a measured wire`);
  if (missing.length) { console.log(`    still unmeasured: ${missing.join(", ")}`); }
}

if (MODE.startsWith("--wire=")) {
  foldWire(MODE.slice(7));
} else if (MODE === "--check") {
  process.exit(check() ? 0 : 1);
} else if (MODE === "--hashes") {
  printHashes();
} else {
  const only = process.argv.slice(2).filter(a => a.startsWith("--tier=") || a.startsWith("--only="))
    .flatMap(a => a.split("=")[1].split(","));
  await fetchAll(only);
  console.log("==> done");
}
