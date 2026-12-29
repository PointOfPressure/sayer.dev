/* Renders a per-page social card into assets/img/og/<slug>.jpg.

   Every page used to share one card, so a link to the clicker looked exactly
   like a link to the homepage in Discord. Each page now gets its own.

   Since 29 Oct 2026 the card is the page itself: a screenshot of the app in
   its frameless window view (?os=1), with the title and the short line over a
   one-sided scrim. The first screenshot attempt came out mostly black for
   anything drawn at a fixed aspect; that is solved by cropping to the page's
   main canvas when it has one and filling the card from it, so a canvas app
   is shown edge to edge and a form-and-buttons tool is shown as its page.
   The orrery backdrops these replaced stopped working when the homepage
   stopped running the orrery on desktop.

     node tools/og-cards.mjs                  every page
     node tools/og-cards.mjs clicker doom     just those
     OG_SITE=http://localhost:8790 node tools/og-cards.mjs   from the dev server */
import { mkdirSync, readFileSync, readdirSync } from "fs";
import { dirname, join } from "path";
import { chromium } from "playwright";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const SITE = (process.env.OG_SITE || "https://sayer.pages.dev").replace(/\/$/, "");
const OUT = join(ROOT, "assets/img/og");
const ONLY = process.argv.slice(2);

/* ---------- what to make a card for ---------- */
const manifest = JSON.parse(readFileSync(join(ROOT, "src/data/manifest.json"), "utf8"));
const pages = [];
/* the short line, not the description: a card is read at a glance */
for (const g of manifest.games) { pages.push({ slug: g.url.replace(/\.html$/, ""), title: g.title, desc: g.short || g.desc, kind: "game" }); }
for (const t of manifest.tools) { pages.push({ slug: t.url.replace(/\.html$/, ""), title: t.title, desc: t.short || t.desc, kind: "tool" }); }

/* the hand-written pages carry their title and description in a leading comment */
for (const f of readdirSync(join(ROOT, "src/pages"))) {
  const slug = f.replace(/\.html$/, "");
  if (slug === "index" || slug === "404") { continue; }
  const raw = readFileSync(join(ROOT, "src/pages", f), "utf8");
  const m = raw.match(/^<!--\s*([\s\S]*?)-->/);
  const meta = {};
  if (m) {
    for (const line of m[1].trim().split("\n")) {
      const i = line.indexOf(":");
      if (i > 0) { meta[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
    }
  }
  pages.push({
    slug,
    title: (meta.title || slug).replace(/\s*[·|]\s*sayer\s*$/i, "").trim(),
    desc: meta.desc || "",
    kind: "page"
  });
}
/* The counts the site itself shows, read from the built Apps page, so the
   card and the page cannot disagree. The manifest counted pages that are not
   shipped, which is how a card said 51 tools while the site listed 77. */
const appsDesc = readFileSync(join(ROOT, "dist/apps/index.html"), "utf8")
  .match(/<meta name="description" content="(\d+) games and (\d+) tools/);
if (!appsDesc) { throw new Error("build the site first: dist/apps/index.html has no counts"); }
const GAMES = +appsDesc[1], TOOLS = +appsDesc[2];
pages.push({ slug: "apps", title: "Apps", desc: `${GAMES} games and ${TOOLS} tools.`, kind: "index" });
pages.push({ slug: "games", title: "Games", desc: `${GAMES} games.`, kind: "index" });
pages.push({ slug: "tools", title: "Tools", desc: `${TOOLS} tools.`, kind: "index" });
pages.push({ slug: "projects", title: "Projects", desc: "A Minecraft server and its community, a Rust Minecraft server, a multiplayer game and a Discord bot.", kind: "index" });

const wanted = ONLY.length ? pages.filter(p => ONLY.includes(p.slug)) : pages;

/* ---------- a picture of each page ---------- */
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ["--mute-audio", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
/* pages that draw something worth waiting for get longer to draw it */
const SLOW = new Set(["slime-mould", "reaction-diffusion", "flock", "lenia", "fluid", "dendrite", "erosion", "sandpile", "cosmos", "evolve", "doom"]);
async function picture(p) {
  /* a slightly smaller window at a higher scale: the same pixels, but a page
     of controls reads at a glance instead of as small grey type */
  const pg = await browser.newPage({ viewport: { width: 960, height: 504 }, deviceScaleFactor: 1.875 });
  try {
    const frameless = p.kind === "game" || p.kind === "tool";
    /* a card render is not a visit: the play counter behind "Most used" never hears of it */
    await pg.route("**/api/plays**", r => r.abort());
    const url = SITE + "/" + p.slug + "/" + (frameless ? "?os=1" : "");
    /* the dev server answers 404 while it rebuilds; a page that errors gets
       one more go, and a page that still errors gets no card */
    let res = await pg.goto(url, { waitUntil: "domcontentloaded", timeout: 40000 });
    if (!res || res.status() >= 400) { await pg.waitForTimeout(4000); res = await pg.goto(url, { waitUntil: "domcontentloaded", timeout: 40000 }); }
    if (!res || res.status() >= 400) { throw new Error("status " + (res ? res.status() : "none")); }
    if (!frameless) {
      await pg.addStyleTag({ content: ".nav-wrap, footer, #load { display: none !important; } html, body { background: #000 !important; }" });
    }
    await pg.waitForTimeout(SLOW.has(p.slug) ? 7000 : 3500);
    /* a game waiting behind its start card is shown playing, not waiting */
    if (p.kind === "game") {
      const go = pg.locator("button:visible", { hasText: /^(Play|Start|Break|Deal|New game|Play Freedoom)$/ }).first();
      if (await go.count()) { await go.click({ timeout: 2000 }).catch(() => {}); await pg.waitForTimeout(p.slug === "doom" ? 9000 : 1500); }
    }
    /* the biggest canvas, when it covers enough of the page to be the point
       of it; a cubing.js cube or an xterm draws into one too */
    /* a terminal's canvas is its text; cropped to it the card is three huge words */
    const box = p.slug === "terminal" ? null : await pg.evaluate(() => {
      const c = [...document.querySelectorAll("canvas")].map(e => e.getBoundingClientRect())
        .filter(r => r.width > 0 && r.height > 0).sort((a, b) => b.width * b.height - a.width * a.height)[0];
      if (!c || c.width * c.height < innerWidth * innerHeight * 0.22) { return null; }
      /* a square board cropped to a wide card loses its pieces off the top
         and bottom; show the whole page round it instead */
      if (c.width / c.height < 1.35) { return null; }
      const x = Math.max(0, c.left), y = Math.max(0, c.top);
      /* a few pixels in from the edge: canvases often carry a border or a frame line */
      return { x: x + 3, y: y + 3, width: Math.min(c.width, innerWidth - x) - 6, height: Math.min(c.height, innerHeight - y) - 6 };
    });
    const buf = await pg.screenshot({ type: "jpeg", quality: 90, timeout: 60000, ...(box ? { clip: box } : {}) });
    return buf.toString("base64");
  } catch (e) {
    console.log("no picture for", p.slug, e.message.split("\n")[0]);
    return null;
  } finally { await pg.close(); }
}

/* the cards get a browser of their own: a heavy WebGL page in the other one
   can starve it badly enough that laying out a card times out */
const plain = await chromium.launch();
const card = await plain.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

let done = 0;
for (const p of wanted) {
  const bg = await picture(p);
  if (!bg) { continue; }
  /* long titles need to come down a size or they wrap into the description */
  const size = p.title.length > 22 ? 62 : p.title.length > 14 ? 76 : 92;
  try {
  await card.setContent(`<style>
  * { margin: 0; box-sizing: border-box; }
  body { width: 1200px; height: 630px; overflow: hidden; background: #000;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    color: #f5f5f7; -webkit-font-smoothing: antialiased; }
  .bg { position: fixed; inset: 0;
    background: url(data:image/jpeg;base64,${bg}) center / cover no-repeat #000; }
  /* one-sided scrim, not a vignette: the page is the point of the card, so
     only the corner the words sit in is darkened */
  .scrim { position: fixed; inset: 0; background:
    linear-gradient(to right, rgba(0,0,0,.78) 0%, rgba(0,0,0,.42) 32%, rgba(0,0,0,0) 56%),
    linear-gradient(to top, rgba(0,0,0,.86) 0%, rgba(0,0,0,.3) 30%, rgba(0,0,0,0) 52%); }
  .in { position: fixed; inset: 0; display: flex; flex-direction: column;
    justify-content: flex-end; padding: 0 0 58px 68px; }
  h1 { font-size: ${size}px; font-weight: 600; letter-spacing: -.05em; line-height: .98;
    max-width: 760px; text-shadow: 0 4px 46px rgba(0,0,0,.88); }
  p { margin-top: 20px; font-size: 27px; font-weight: 450; color: #ededf0; max-width: 720px;
    letter-spacing: -.015em; line-height: 1.33; text-shadow: 0 2px 24px rgba(0,0,0,.9);
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .foot { position: fixed; right: 62px; bottom: 58px; font-size: 20px; font-weight: 500;
    color: #ededf0; letter-spacing: -.01em; text-shadow: 0 2px 20px rgba(0,0,0,.95); }
</style>
<div class="bg"></div><div class="scrim"></div>
<div class="in">
  <h1>${esc(p.title)}</h1>
  ${p.desc ? `<p>${esc(p.desc)}</p>` : ""}
</div>
<div class="foot">sayer.pages.dev</div>`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await card.waitForTimeout(120);
  await card.screenshot({ path: join(OUT, p.slug + ".jpg"), type: "jpeg", quality: 88, timeout: 60000 });
  if (++done % 20 === 0) { console.log(done + " cards"); }
  } catch (e) { console.log("card failed for", p.slug, e.message.split("\n")[0]); }
}

await browser.close();
await plain.close();

/* build.mjs reads this directory directly, so there is no index to keep in step */
const written = readdirSync(OUT).filter(f => f.endsWith(".jpg"));
const kb = written.reduce((t, f) => t + readFileSync(join(OUT, f)).length, 0) / 1024;
console.log(`${wanted.length} cards rendered, ${written.length} on disk, ${(kb / 1024).toFixed(1)} MB total`);
