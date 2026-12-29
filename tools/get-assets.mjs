// Downloads what the repository leaves out (assets-manifest.json) from the live site, and checks every file.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = process.env.SITE || "https://sayer.dev";
const files = JSON.parse(readFileSync(join(ROOT, "assets-manifest.json"), "utf8"));
const sum = b => createHash("sha256").update(b).digest("hex");
const todo = files.filter(f => !existsSync(join(ROOT, f.path)) || sum(readFileSync(join(ROOT, f.path))) !== f.sha256);
let done = 0; const bad = [];

async function one(f) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(SITE + f.url.split("/").map(encodeURIComponent).join("/"));
      if (!r.ok) throw new Error(String(r.status));
      const b = Buffer.from(await r.arrayBuffer());
      if (sum(b) !== f.sha256) throw new Error("not the expected file");
      mkdirSync(dirname(join(ROOT, f.path)), { recursive: true });
      writeFileSync(join(ROOT, f.path), b);
      if (++done % 100 === 0) console.log(done + " of " + todo.length);
      return;
    } catch (e) { if (i === 3) bad.push(f.path + ": " + e.message); else await new Promise(r => setTimeout(r, 500 * 2 ** i)); }
  }
}
const queue = todo.slice();
await Promise.all(Array.from({ length: 12 }, async () => { while (queue.length) await one(queue.shift()); }));
console.log(files.length - todo.length + " already here, " + done + " downloaded, " + bad.length + " failed");
for (const b of bad) console.log("  " + b);
process.exit(bad.length ? 1 : 0);
