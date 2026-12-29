/* Static server for a scratch build, with the fetched shelves (dos, cores,
   runtimes, music, os, windows, llm, projects, downloads) read from the repo
   root the way deploy.sh mirrors them. node tools/fs-serve.mjs .fs-build 8791 */
import { createServer } from "http";
import { statSync, createReadStream, existsSync } from "fs";
import { join, extname, dirname } from "path";
const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const DIST = join(ROOT, process.argv[2] || ".fs-build");
const PORT = +(process.argv[3] || 8791);
const T = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".wasm": "application/wasm", ".woff2": "font/woff2", ".woff": "font/woff", ".mp3": "audio/mpeg", ".ogg": "audio/ogg",
  ".txt": "text/plain", ".xml": "application/xml", ".ico": "image/x-icon", ".zip": "application/zip", ".data": "application/octet-stream" };
createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p.endsWith("/")) p += "index.html";
  const cands = [join(DIST, p), join(ROOT, p), join(ROOT, "src/standalone", p), join(DIST, p + ".html"), join(DIST, p, "index.html")];
  for (const f of cands) {
    try {
      if (existsSync(f) && statSync(f).isFile()) {
        res.writeHead(200, { "content-type": T[extname(f)] || "application/octet-stream",
          "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp",
          "cache-control": "no-store" });
        createReadStream(f).pipe(res); return;
      }
    } catch (e) {}
  }
  res.writeHead(404); res.end("404 " + p);
}).listen(PORT, process.env.HOST || "127.0.0.1", () => console.log("http://" + (process.env.HOST || "127.0.0.1") + ":" + PORT + "/ from " + DIST));
