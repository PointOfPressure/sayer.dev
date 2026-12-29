/* A static server for a build directory, for the browser checks in
   tools/os-fs-test.mjs and tools/os-apps-test.mjs. Nothing ships this; it
   exists so the checks can be run again.

     node tools/os-serve.mjs .osbuild 8843 */
import { createServer } from "http";
import { readFileSync, existsSync, statSync } from "fs";
import { join, extname } from "path";
const ROOT = process.argv[2];
const PORT = +(process.argv[3] || 8791);
const T = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
            ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".wasm": "application/wasm",
            ".txt": "text/plain", ".zip": "application/zip", ".map": "application/json" };
createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  let f = join(ROOT, p);
  try { if (existsSync(f) && statSync(f).isDirectory()) { f = join(f, "index.html"); } } catch {}
  if (!existsSync(f)) { res.writeHead(404); res.end("no"); return; }
  res.writeHead(200, { "content-type": T[extname(f)] || "application/octet-stream" });
  res.end(readFileSync(f));
}).listen(PORT, () => console.log("serving " + ROOT + " on " + PORT));
