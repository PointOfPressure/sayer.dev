// Local editor for the plain homepage (src/home-plain.html).
// Serves an editable copy, saves back to the source (and dist/), and publishes
// with the same wrangler deploy tools/deploy.sh ends with. LAN/Tailscale only.
import http from "node:http";
import { readFileSync, writeFileSync, copyFileSync, existsSync, statSync } from "node:fs";
import { normalize, extname } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = ROOT + "src/home-plain.html", DIST = ROOT + "dist/index.html";
const EDITOR = ROOT + "tools/home-editor.html";
const PORT = +(process.env.PORT || 8796);
let busy = false;
const body = req => new Promise((ok, no) => { let s = ""; req.on("data", c => s += c); req.on("end", () => ok(s)); req.on("error", no); });
http.createServer(async (req, res) => {
  const send = (code, type, b) => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(b); };
  const json = (code, o) => send(code, "application/json", JSON.stringify(o));
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) return send(200, "text/html; charset=utf-8", readFileSync(EDITOR, "utf8"));
    if (req.method === "GET" && req.url === "/page") return send(200, "text/html; charset=utf-8", readFileSync(SRC, "utf8"));
    if (req.method === "POST" && req.url === "/save") {
      const { html } = JSON.parse(await body(req));
      if (typeof html !== "string" || !html.includes("<h1")) return json(400, { ok: false, error: "empty page, not saved" });
      const cur = readFileSync(SRC, "utf8");
      const out = cur.replace(/<body>[\s\S]*<\/body>/, () => "<body>\n" + html.trim() + "\n</body>");
      writeFileSync(SRC + ".bak", cur);
      writeFileSync(SRC, out); copyFileSync(SRC, DIST);
      return json(200, { ok: true });
    }
    if (req.method === "POST" && req.url === "/publish") {
      if (busy) return json(409, { ok: false, error: "already publishing" });
      busy = true; copyFileSync(SRC, DIST);
      const p = spawn("script", ["-qec", "npx --yes wrangler pages deploy --commit-dirty=true --branch=main", "/dev/null"], { cwd: ROOT });
      let log = ""; p.stdout.on("data", d => log += d); p.stderr.on("data", d => log += d);
      p.on("close", code => { busy = false; const tail = log.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "").trim().split("\n").slice(-4).join("\n"); json(code === 0 ? 200 : 500, { ok: code === 0, tail }); });
      return;
    }
    if (req.method === "GET" && req.url.startsWith("/assets/")) {
      const rel = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^\/+/, "");
      const f = ROOT + rel;
      if (rel.startsWith("assets/") && existsSync(f) && statSync(f).isFile()) {
        const t = { ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".jpg": "image/jpeg", ".css": "text/css", ".js": "text/javascript" }[extname(f)] || "application/octet-stream";
        return send(200, t, readFileSync(f));
      }
    }
    send(404, "text/plain", "not found");
  } catch (e) { json(500, { ok: false, error: String(e.message || e) }); }
}).listen(PORT, "0.0.0.0", () => console.log("home editor on :" + PORT));