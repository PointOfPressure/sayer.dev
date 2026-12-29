/* Renders assets/img/og.png, the card every shared link shows.

   The card is a real frame of the homepage: the orrery is a WebGL shader, and
   nothing hand-drawn was going to look like it, so this loads the site, waits
   for the sphere to render, hides the page furniture and lays the wordmark
   over the top. What people see in Discord is therefore what they get when
   they click, which is the only honest way to make a card worth clicking.

     node tools/og-image.mjs                                                   */
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { chromium } from "playwright";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const SITE = process.env.OG_SITE || "https://sayer.pages.dev/";

/* The counts the site itself shows, read from the built Apps page, so the
   card and the page cannot disagree. The manifest counted pages that are not
   shipped, which is how a card said 51 tools while the site listed 77. */
const appsDesc = readFileSync(join(ROOT, "dist/apps/index.html"), "utf8")
  .match(/<meta name="description" content="(\d+) games and (\d+) tools/);
if (!appsDesc) { throw new Error("build the site first: dist/apps/index.html has no counts"); }
const GAMES = +appsDesc[1], TOOLS = +appsDesc[2];

/* no --use-gl override: Playwright's default headless already has a working
   WebGL, and forcing swiftshader here produced a black frame */
const browser = await chromium.launch({ args: ["--mute-audio"] });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(SITE, { waitUntil: "networkidle", timeout: 45000 });

/* the orrery fades in and settles; a frame taken too early is a black square */
await page.waitForFunction(() => {
  const c = document.getElementById("orrCanvas");
  return c && c.classList.contains("up");
}, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(5200);

await page.addStyleTag({ content: `
  /* hide the furniture by name. A blanket :not() rule also caught the canvas
     the whole card is made of. */
  .nav-wrap, .orr-copy, .orr-find, .orr-find-wrap, .orr-list-btn, .orr-tiles, .orr-sec, .orr-hint, footer, #load,
  .sec-head, .cards, .arc-grid, .page-head { display: none !important; }
  html, body { background: #000 !important; overflow: hidden !important; }

  /* Type bottom left, the shader keeps the right half. The gradient is a
     one-sided scrim rather than a vignette: a centred vignette dimmed the
     sphere, which is the only reason the card is worth looking at. */
  #ogcard { position: fixed; inset: 0; z-index: 9999;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    color: #f5f5f7; -webkit-font-smoothing: antialiased;
    display: flex; align-items: flex-end;
    background:
      linear-gradient(to right, rgba(0,0,0,.90) 0%, rgba(0,0,0,.72) 34%,
                                rgba(0,0,0,.12) 62%, rgba(0,0,0,0) 100%),
      linear-gradient(to top, rgba(0,0,0,.80) 0%, rgba(0,0,0,.18) 34%, rgba(0,0,0,0) 62%); }
  #ogcard .og-in { padding: 0 0 62px 68px; max-width: 700px; }
  #ogcard .og-mark { font-size: 104px; font-weight: 600; letter-spacing: -.055em;
    line-height: .95; margin: 0; text-shadow: 0 4px 50px rgba(0,0,0,.85); }
  #ogcard .og-tag { margin: 20px 0 0; font-size: 29px; font-weight: 450; color: #ededf0;
    letter-spacing: -.015em; line-height: 1.32; text-shadow: 0 2px 26px rgba(0,0,0,.9); }
  #ogcard .og-meta { margin-top: 30px; display: flex; gap: 9px; }
  #ogcard .og-pill { font-size: 19px; letter-spacing: -.01em;
    color: #ededf0; padding: 9px 19px; border-radius: 999px;
    border: 1px solid rgba(255,255,255,.22); background: rgba(255,255,255,.07); }
  #ogcard .og-pill b { color: #f5f5f7; font-weight: 600; }
` });

/* the counts are passed in: this function body runs in the page, where
   nothing from this file is in scope */
await page.evaluate(([games, tools]) => {
  const d = document.createElement("div");
  d.id = "ogcard";
  d.innerHTML =
    '<div class="og-in">' +
      '<h1 class="og-mark">sayer</h1>' +
      '<p class="og-tag">Games and tools.</p>' +
      '<div class="og-meta">' +
        `<span class="og-pill"><b>${games}</b> games</span>` +
        `<span class="og-pill"><b>${tools}</b> tools</span>` +
      "</div>" +
    "</div>";
  document.body.appendChild(d);
}, [GAMES, TOOLS]);
await page.waitForTimeout(400);
await page.screenshot({ path: join(ROOT, "assets/img/og.png") });
await browser.close();
console.log("assets/img/og.png written from a live frame of the homepage");
