/* Push every URL in the live sitemap to IndexNow.

   Bing, Yandex and Seznam accept a push instead of waiting to crawl. Google
   does not take part; it wants Search Console. Run after a deploy:

     node tools/indexnow.mjs

   The key file is published to the site root by build.mjs, which is what
   proves the submission came from someone who controls the site. */
import { readFileSync } from "fs";
import { execFileSync } from "child_process";
import { dirname, join } from "path";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const HOST = "sayer.dev";
const key = readFileSync(join(ROOT, "src/data/indexnow-key.txt"), "utf8").trim();

/* curl rather than fetch: Cloudflare answers 403 to a bare Node user agent */
const xml = execFileSync("curl", ["-sf", `https://${HOST}/sitemap.xml`], { encoding: "utf8" });
const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
if (!urls.length) { throw new Error("no urls in the sitemap"); }

const live = execFileSync("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}",
  `https://${HOST}/${key}.txt`], { encoding: "utf8" });
if (live !== "200") { throw new Error(`key file is not live (${live}); deploy first`); }

const body = JSON.stringify({
  host: HOST, key,
  keyLocation: `https://${HOST}/${key}.txt`,
  urlList: urls
});

for (const endpoint of ["https://api.indexnow.org/indexnow",
                        "https://www.bing.com/indexnow",
                        "https://yandex.com/indexnow"]) {
  const code = execFileSync("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}",
    "-X", "POST", "-H", "Content-Type: application/json; charset=utf-8",
    "--data-binary", body, endpoint], { encoding: "utf8" });
  console.log(`${code === "200" || code === "202" ? "ok  " : "FAIL"} ${endpoint}  ${code}`);
}
console.log(`${urls.length} urls submitted`);
