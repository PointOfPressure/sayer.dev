// Keeps .dev-build in step with the source: rebuilds a moment after anything
// under src/, assets/ or build.mjs changes. tools/fs-serve.mjs serves it on
// :8790 (systemd user units sayer-dev-watch and sayer-dev-serve).
// It polls file times once a second (2,000 files, a few milliseconds):
// fs.watch went deaf after files were replaced rather than written in place.
import { readdirSync, statSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
const ROOT = new URL("..", import.meta.url).pathname;
const OUT = ".dev-build";
let building = false, again = false, last = 0;
function newest() {
  let m = statSync(join(ROOT, "build.mjs")).mtimeMs;
  const walk = d => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { walk(p); } else { const t = statSync(p).mtimeMs; if (t > m) { m = t; } }
    }
  };
  walk(join(ROOT, "src")); walk(join(ROOT, "assets"));
  return m;
}
function build() {
  if (building) { again = true; return; }
  building = true; again = false;
  const t0 = Date.now();
  const p = spawn(process.execPath, ["build.mjs", OUT], { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  p.stderr.on("data", d => { err += d; });
  p.on("close", code => {
    building = false;
    console.log(new Date().toISOString().slice(11, 19), code === 0 ? "built" : "build failed", ((Date.now() - t0) / 1000).toFixed(1) + "s", code ? err.slice(-400) : "");
    if (again) { build(); }
  });
}
last = newest(); build();
setInterval(() => {
  let m; try { m = newest(); } catch (e) { return; }
  if (m > last) { last = m; build(); }
}, 1000);
