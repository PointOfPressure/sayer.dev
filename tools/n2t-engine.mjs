#!/usr/bin/env node
/* The nand2tetris simulator engine for /nand2tetris/, bundled from its source.

     git clone https://github.com/nand2tetris/web-ide tmp/rip/ext/web-ide   (commit below, npm ci in it)
     node tools/n2t-engine.mjs tmp/rip/ext/web-ide

   Only the `simulator` workspace (chips, HDL/TST/CMP/ASM/VM parsers, CPU, VM,
   the test runner) and the course files from `projects` go in. Their React UI,
   Monaco and the rest stay out: the page draws its own. Writes
   assets/js/vendor/n2t/: n2t.js (the engine and projects 1 to 8, ESM),
   pong.js (Pong as machine code, fetched only when picked), LICENSE, NOTICE. */
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const COMMIT = "80be8ff";
const src = resolve(process.argv[2] || "tmp/rip/ext/web-ide");
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, "assets/js/vendor/n2t");
mkdirSync(out, { recursive: true });

const head = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: src }).toString().trim();
if (head !== COMMIT) { console.warn(`n2t: source is at ${head}, pinned ${COMMIT}`); }

const S = "./simulator/src/", P = "./projects/src/";
const entry = `
export { parse as parseHdl } from "${S}chip/builder.js";
export { getBuiltinChip, hasBuiltinChip } from "${S}chip/builtins/index.js";
export { Clock } from "${S}chip/clock.js";
export { ChipTest } from "${S}test/chiptst.js";
export { CPUTest } from "${S}test/cputst.js";
export { VMTest } from "${S}test/vmtst.js";
export { TST } from "${S}languages/tst.js";
export { CMP } from "${S}languages/cmp.js";
export { ASM } from "${S}languages/asm.js";
export { VM } from "${S}languages/vm.js";
export { Vm } from "${S}vm/vm.js";
export { CPU } from "${S}cpu/cpu.js";
export { ROM, RAM } from "${S}cpu/memory.js";
export { loadAsm, loadHack } from "${S}loader.js";
export { asm as disasm } from "${S}util/asm.js";
export { FileSystem, RecordFileSystemAdapter } from "@davidsouther/jiffies/fs.ts";
export { isErr, Ok, Err } from "@davidsouther/jiffies/result.ts";
export { CHIP_PROJECTS, BUILTIN_CHIP_PROJECTS, VM_PROJECTS } from "${P}base.js";
import { CHIPS as p1 } from "${P}project_01/index.js";
import { CHIPS as p2 } from "${P}project_02/index.js";
import { CHIPS as p3 } from "${P}project_03/index.js";
import { TESTS as p4 } from "${P}project_04/index.js";
import { CHIPS as p5, BUILTIN_CHIPS as b5 } from "${P}project_05/index.js";
import { AddAsm } from "${P}samples/project_06/01_add.js";
import { MaxAsm, MaxLAsm } from "${P}samples/project_06/02_max.js";
import { RectAsm, RectLAsm } from "${P}samples/project_06/03_rect.js";
import { VMS as p7 } from "${P}project_07/index.js";
import { VMS as p8 } from "${P}project_08/index.js";
const p6 = { "Add.asm": AddAsm, "Max.asm": MaxAsm, "MaxL.asm": MaxLAsm, "Rect.asm": RectAsm, "RectL.asm": RectLAsm };
export const FILES = { "01": p1, "02": p2, "03": p3, "04": p4, "05": p5, "06": p6, "07": p7, "08": p8 };
export const BUILTIN_HDL = b5;
`;

const banner = `/* nand2tetris web IDE simulator, github.com/nand2tetris/web-ide @ ${COMMIT}.
   (c) David Souther and contributors, MIT (LICENSE alongside). Course files by
   Noam Nisan and Shimon Schocken. Bundled by tools/n2t-engine.mjs. */`;
const r = await build({
  stdin: { contents: entry, resolveDir: src, loader: "ts", sourcefile: "n2t-entry.ts" },
  bundle: true, format: "esm", target: "es2022", platform: "browser",
  minify: true, legalComments: "none", treeShaking: true,
  outfile: join(out, "n2t.js"), banner: { js: banner }, metafile: true, logLevel: "warning",
});
const size = readFileSync(join(out, "n2t.js")).length;

/* Pong as machine code: 27k words as one hex string is a third of the
   assembly and needs no assembler pass */
const pongTs = readFileSync(join(src, "projects/src/samples/project_06/04_pong_asm.ts"), "utf8");
const words = pongTs.slice(pongTs.indexOf("export const PongHack = [")).match(/-?\d+/g).map(Number);
const hex = words.map(w => (w & 0xffff).toString(16).padStart(4, "0")).join("");
writeFileSync(join(out, "pong.js"), `/* Pong, compiled from Jack by the course tools; from nand2tetris/web-ide @ ${COMMIT}, MIT. */\nexport const PONG = "${hex}";\n`);

copyFileSync(join(src, "LICENSE"), join(out, "LICENSE"));
writeFileSync(join(out, "NOTICE"), `nand2tetris simulator engine

What: the simulator workspace of the nand2tetris web IDE (chip simulator, HDL,
TST, CMP, ASM and VM parsers, the Hack CPU, the VM, the test runner) and the
course project files, bundled into one ES module. pong.js is the Pong program
from the same repository as Hack machine code.

Source: https://github.com/nand2tetris/web-ide, commit ${COMMIT}
Authors: David Souther and contributors. The course and its project files are by
Noam Nisan and Shimon Schocken (nand2tetris.org).
Licence: MIT, see LICENSE.
Changes: none to the code. Their React UI is not included; tools/n2t-engine.mjs
builds this from the source.
`);
const top = Object.entries(r.metafile.outputs[Object.keys(r.metafile.outputs)[0]].inputs)
  .sort((a, b) => b[1].bytesInOutput - a[1].bytesInOutput).slice(0, 12)
  .map(([k, v]) => `  ${(v.bytesInOutput / 1024).toFixed(1).padStart(6)} kB ${k.replace(/^.*node_modules\//, "")}`);
console.log(`n2t.js ${(size / 1024).toFixed(0)} kB, pong.js ${(hex.length / 1024).toFixed(0)} kB\n` + top.join("\n"));
if (process.env.N2T_GROUPS) {
  const g = {};
  for (const [k, v] of Object.entries(r.metafile.outputs[Object.keys(r.metafile.outputs)[0]].inputs)) {
    const key = k.includes("node_modules/") ? k.replace(/^.*node_modules\/((@[^/]+\/)?[^/]+).*$/, "$1") : k.split("/").slice(4, 6).join("/");
    g[key] = (g[key] || 0) + v.bytesInOutput;
  }
  console.log(Object.entries(g).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${(v / 1024).toFixed(1)} ${k}`).join("\n"));
}
