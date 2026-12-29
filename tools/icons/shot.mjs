/* tmp/icons/sheet.html to a PNG that can be sent straight to a phone. */
import { chromium } from "playwright";
import { dirname, join } from "path";
const ROOT = join(dirname(new URL(import.meta.url).pathname), "../..");
const b = await chromium.launch({ args: ["--mute-audio"] });
const p = await b.newPage({ viewport: { width: 960, height: 1200 }, deviceScaleFactor: 2 });
await p.goto("file://" + join(ROOT, "tmp/icons/sheet.html"));
await p.screenshot({ path: join(ROOT, "tmp/icons/sheet.png"), fullPage: true });
await b.close();
console.log("tmp/icons/sheet.png");
