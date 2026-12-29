/* sayer: static build.
   Reads content fragments from src/pages, wraps each in src/templates/base.html,
   generates the games and tools indexes from src/data/manifest.json, copies
   assets, and carries the surviving legacy pages through untouched.

   Deliberately dependency-free: node build.mjs, nothing to install. */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, cpSync, rmSync, existsSync } from "fs";
import { join, dirname } from "path";
import { execSync } from "child_process";

const ROOT = dirname(new URL(import.meta.url).pathname);
const SRC = join(ROOT, "src");
const DIST = process.argv[2] ? join(ROOT, process.argv[2]) : join(ROOT, "dist");
const LEGACY = "./legacy";

const manifest = JSON.parse(readFileSync(join(SRC, "data/manifest.json"), "utf8"));
/* ---------- pages that are only ever applications ----------
   SayerOS has apps of its own now: Files, Notes, the image viewer, the
   screenshot tool, the task manager and Settings. They are pages of this
   site like everything else, built the same way and run in a window the same
   way, and the desktop finds them the only way it finds anything, by reading
   /search.json. But Files on its own address is a file browser for a
   filesystem the visitor has never put anything in, and a task manager
   outside the desktop has no tasks to manage. So `osOnly: true` on the
   manifest row means: build it, list it in /search.json so the desktop can
   open it, and leave it out of everything the site itself advertises. The
   games and tools indexes, the section pages, the tiles, the counts, the
   suggestions rail, the previous and next links, and the sitemap.

   One predicate, read everywhere, so a row can never be half in and half
   out of the site. */
const osOnly = it => !!(it && it.osOnly);
const siteRows = [...manifest.games, ...manifest.tools].filter(it => !osOnly(it));
/* what the palette offers before a query is typed */
const PIN = { "terminal.html": 1, "fractals.html": 2, "doom.html": 3, "clicker.html": 4, "noom-td.html": 5, "cryptex.html": 6, "synth.html": 7, "typing-test.html": 8, "pathfinder.html": 9 };
const base = readFileSync(join(SRC, "templates/base.html"), "utf8");
const ICONS = readFileSync(join(ROOT, "assets/img/icons.svg"), "utf8")
  .replace(/<!--[\s\S]*?-->/g, "").replace(/\n\s*/g, "").trim();

/* ---------- the page icons ----------
   One drawing per page in assets/icons/<slug>.svg, written by
   tools/icons/build-icons.mjs from the tab separated sets beside it. Each one
   is monoline on a 24 unit grid, so the whole style lives in one CSS rule
   here rather than on every shape: the files carry the attributes too, so a
   file opened on its own still looks right, and the sprite swaps the two
   fill attributes for a class to save the repetition.

   All 152 of them come to 36 kB, which no page needs: a page draws its own
   icon, the four on its rail and, on an index, one per card. So the symbols a
   page actually uses are inlined into that page and the whole set is written
   once to /assets/img/pages.svg for the palette and SayerOS, which need every
   icon but only after someone opens them. */
const PAGE_ICON = {};
for (const f of readdirSync(join(ROOT, "assets/icons")).filter(f => f.endsWith(".svg"))) {
  PAGE_ICON[f.slice(0, -4)] = readFileSync(join(ROOT, "assets/icons", f), "utf8")
    .replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").trim();
}
/* fill and stroke are attributes on the symbol, not CSS on the <svg> that
   points at it: a selector does not reach inside a <use>, and an inherited
   CSS fill would beat the presentation attribute on the one shape in an icon
   that is meant to be solid. The rest of the style does inherit cleanly. */
const piSymbol = slug => `<symbol id="pi-${slug}" viewBox="0 0 24 24" fill="none"` +
  ` stroke="currentColor">${PAGE_ICON[slug]}</symbol>`;
const PI_CSS = "<style>svg.pi{width:1em;height:1em;flex:none;" +
  "stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;overflow:visible}" +
  ".card-top:has(>svg.pi){justify-content:flex-start;gap:11px}" +
  ".card-top>svg.pi{font-size:21px;color:var(--text-2)}" +
  ".card-top>svg.pi+h3{margin-right:auto}" +
  ".card3d:hover .card-top>svg.pi{color:var(--text-1)}" +
  ".more-pop a>svg.pi{display:block;font-size:19px;margin-bottom:9px;color:var(--text-3)}" +
  ".more-pop a:hover>svg.pi{color:var(--text-1)}" +
  ".card3d.ut .ut-top{display:flex;align-items:center;gap:9px}" +
  ".card3d.ut .ut-top>svg.pi{font-size:18px;color:var(--text-3)}" +
  ".card3d.ut:hover .ut-top>svg.pi{color:var(--text-1)}</style>";
/* the symbols a page needs, deduplicated, in one hidden sprite */
function piSprite(slugs) {
  const want = [...new Set(slugs)].filter(s => PAGE_ICON[s]);
  if (!want.length) { return ""; }
  return PI_CSS + '<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">' +
    want.map(piSymbol).join("") + "</svg>";
}
const PI = slug => PAGE_ICON[slug]
  ? `<svg class="pi" aria-hidden="true" focusable="false"><use href="#pi-${slug}"></use></svg>` : "";
/* a manifest row, or a site path, reduced to the name its icon file carries */
const piSlug = it => typeof it === "string"
  ? it.replace(/^\/|\/$/g, "") : it.url.replace(/\.html$/, "");

/* ---------- the line under a name ----------
   Three to eight words saying what a page is, written by hand in the
   manifest's "short" and nowhere else. The homepage shows it on hover, every
   pill in the catalogue shows it under the title, and a page whose name is
   already the whole explanation carries an empty one on purpose. */
const SHORT_MAX = 44;
const shortOf = it => String((it && it.short) || "");

/* ---------- the phone's sections ----------
   A phone never starts the orrery; it gets the plain list, and a list of
   everything is a long scroll before the thing you came for. So on a phone
   the homepage opens on a grid of tiles, one per section, and a tap opens
   that section as the same list, narrowed. Forty tags would be forty tiles
   and most of the tail is one page each, so the tags fold into these nine.

   This table is the whole mapping. A row belongs to a tile when any of its
   tags, or its manifest group, is listed on that tile; the count on the tile
   is taken from the same rule; "all" is every row. Tagging a new page is all
   it takes to file it, and a page that reaches no tile is named at the end
   of the build rather than dropped into Everything unnoticed. The icons are
   drawn in the nav search glyph's hairline, a few strokes each, inline, so
   the grid costs no requests. They are the same drawings the rest of the
   site uses, read from assets/icons/, so a tile and a card cannot drift. */
const ICON = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"` +
  ` stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TILES = [
  { id: "arcade", label: "Arcade", groups: ["arcade"],
    tags: ["arcade", "shooter", "sport", "rhythm", "incremental", "tower defence", "roguelike", "adventure"],
    icon: PAGE_ICON["arcade"] },
  { id: "board", label: "Board and cards", tags: ["board", "cards", "dice"],
    icon: PAGE_ICON["board"] },
  { id: "puzzle", label: "Puzzles", tags: ["puzzle", "word", "memory", "typing"],
    icon: PAGE_ICON["puzzle"] },
  /* Simulations and Generative were two tiles holding the same twenty pages
     between them, split on a distinction nobody browsing makes. One tile. */
  { id: "chaos", label: "Chaos", tags: ["simulation", "physics", "sandbox", "generative", "visual", "star map"],
    icon: PAGE_ICON["chaos"] },
  { id: "maths", label: "Maths", tags: ["maths", "algorithm", "graph", "finance"],
    icon: PAGE_ICON["maths"] },
  { id: "util", label: "Utilities", groups: ["utility"],
    tags: ["dev", "encoding", "css", "image", "colour", "time", "messages", "study", "experiment", "animation"],
    icon: PAGE_ICON["utilities"] },
  { id: "sound", label: "Sound", tags: ["audio", "music", "instrument"],
    icon: PAGE_ICON["sound"] },
  { id: "all", label: "Everything", tags: [],
    icon: PAGE_ICON["all"] }
];
function tilesOf(item) {
  const tags = item.tags || [];
  return TILES.filter(t => t.id === "all" ||
                           t.tags.some(tag => tags.includes(tag)) ||
                           (t.groups || []).includes(item.group)).map(t => t.id);
}

/* ---------- the catalogue ----------
   The indexes used to be grids of description cards, three lines of prose per
   page, and forty of them is a wall you read rather than a list you scan. The
   owner opened SayerOS on a phone, where there is no desktop and the apps come
   up as a plain list of pills, and asked for that everywhere. So this is it:
   one pill per page, its icon, its name, and the manifest's short line under
   it, two across on a phone and up to five on a desk.

   The sections and their order are TILES, the same table SayerOS's launcher
   groups by, so a page sits under the same heading in both places. tileOf is
   the launcher's rule too: the first tile that claims the row, not every tile
   it belongs to. A row no tile claims lands in Also here rather than being
   dropped, which is how a new tag makes itself known. */
const tileOf = item => TILES.find(t => t.id !== "all" &&
  (t.tags.some(tag => (item.tags || []).includes(tag)) ||
   (t.groups || []).includes(item.group))) || null;

/* Where a section has a page of its own, its heading carries the way there. */
const CAT_LINK = {
  arcade: ["/arcade/", "DOS games"],
  chaos: ["/chaos/", "See all"],
  maths: ["/maths/", "See all"],
  util: ["/utilities/", "See all"]
};

/* ---------- the library ----------
   Games, Tools, Chaos, Maths, Utilities and the DOS shelf were six indexes
   reached three different ways (two from the bar, Chaos from a menu, the rest
   from headings). Since 21 Oct 2026 they are one place, Apps, with a row of
   tabs along the top of every one of them, so each is one tap from the
   others. Each keeps its address, so nothing anyone linked to has moved.

   A tile is an icon and a name. What a page is comes up on hover, after a
   moment's pause, so it is there for anyone who stops to look and not for
   anyone scanning. A phone has no hover, so there the short line sits under
   the name instead. */
const LIB_TABS = [
  ["apps", "/apps/", "All"],
  ["games", "/games/", "Games"],
  ["tools", "/tools/", "Tools"],
  ["chaos", "/chaos/", "Chaos"],
  ["maths", "/maths/", "Maths"],
  ["utilities", "/utilities/", "Utilities"],
  ["arcade", "/arcade/", "DOS"]
];
function libHead(active, title) {
  return `    <header class="lib-head">
      <h1 class="vh">${esc(title)}</h1>
      <nav class="lib-tabs" aria-label="Apps">
${LIB_TABS.map(([id, href, label]) =>
    `        <a href="${href}"${id === active ? ' class="on" aria-current="page"' : ""}>${label}</a>`).join("\n")}
      </nav>
    </header>`;
}

function tile(item, big) {
  const s = shortOf(item), d = item.desc || "";
  return `        <a class="tile${big ? " tile-lg" : ""}" href="/${item.url.replace(/\.html$/, "")}/">` +
    PI(piSlug(item)) +
    `<span class="tile-t"><b>${esc(item.title)}</b>` + (s ? `<i>${esc(s)}</i>` : "") + `</span>` +
    (d ? `<span class="peek" aria-hidden="true"><span>${esc(d)}</span><em class="peek-p"></em></span>` : "") +
    `</a>`;
}

function pillGrid(items, big) {
  return `      <div class="tiles${big ? " tiles-lg" : ""}">\n${items.map(i => tile(i, big)).join("\n")}\n      </div>`;
}

function catSection(name, items, link, id, big) {
  return `    <section class="lib-sec"${id ? ` id="${id}"` : ""}>
      <div class="lib-sh"><h2>${esc(name)}</h2>` +
    (link ? `<a href="${link[0]}">${esc(link[1])}</a>` : "") +
    `</div>
${pillGrid(items, big)}
    </section>`;
}

/* One section per tile, in the table's order, with the ones nothing claims at
   the end. A set that lands in a single tile gets no heading at all. */
function catGroups(items, links) {
  const claimed = TILES.filter(t => t.id !== "all")
    .map(t => [t, items.filter(i => tileOf(i) === t)]).filter(([, of]) => of.length);
  /* a heading over a single tile costs more than it earns */
  const filled = claimed.filter(([, of]) => of.length > 1);
  const left = items.filter(i => !tileOf(i))
    .concat(claimed.filter(([, of]) => of.length === 1).flatMap(([, of]) => of));
  if (filled.length === 1 && !left.length) {
    return `    <section class="lib-sec">\n${pillGrid(filled[0][1])}\n    </section>`;
  }
  const secs = filled.map(([t, of]) =>
    catSection(t.label, of, (links || []).includes(t.id) ? CAT_LINK[t.id] : null, t.id));
  if (left.length) { secs.push(catSection("Other", left, null, "other")); }
  return secs.join("\n\n");
}

/* ---------- the listening room ----------
   Three things this site serves that are not games and not tools: the two long
   mixes and the ASMR library. They are hand built, they live only in dist/,
   and until now nothing on the site linked to any of them: /breakcore/ had
   been live for a month and was reachable only by typing it. They are not
   pages of the kind the indexes count, so they are not in the manifest, not in
   the counts, not in the tiles and not in the sitemap; they are one more
   section of pills at the foot of /tools/, which is where a visitor already
   goes for sound. They were in the nav's More menu too until 20 Oct 2026,
   when he took them out of it. */
const LISTENING = [
  { url: "personal", title: "Outsider House", short: "House mix",
    desc: "An outsider house mix, every track credited." },
  { url: "breakcore", title: "Heavenly Breakcore", short: "Breakcore mix",
    desc: "A breakcore mix, every track credited." },
  { url: "asmr", title: "ASMR", short: "60 hours, by creator",
    desc: "The ASMR library, 60 hours, by creator." }
];

/* One stylesheet, loaded by the pages that draw pills and nowhere else. It
   goes in the template's {{scripts}} slot rather than {{pagelinks}} because
   {{pagelinks}} sits above site.css in the head: a rule there loses every tie
   to the site's own, and folding a .card3d into a pill on a phone is nothing
   but ties. {{scripts}} is the last thing in the head. */
const CAT_CSS = '<link rel="stylesheet" href="/assets/css/catalogue.css" />';

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* ---------- social cards ----------
   tools/og-cards.mjs writes one card per page. A page without one falls back
   to the homepage card rather than shipping a broken image url. */
const CARDS = new Set(
  existsSync(join(ROOT, "assets/img/og"))
    ? readdirSync(join(ROOT, "assets/img/og")).filter(f => f.endsWith(".jpg")).map(f => f.slice(0, -4))
    : []);
const OG_V = "6";
function ogimage(path) {
  const slug = (path || "/").replace(/^\/|\/$/g, "");
  return slug && CARDS.has(slug)
    ? `/assets/img/og/${slug}.jpg?v=${OG_V}`
    : `/assets/img/og.png?v=${OG_V}`;
}

/* ---------- page assembly ---------- */
function render(meta, content, opts = {}) {
  let html = base
    .replace("{{title}}", esc(meta.title))
    .replace("{{ogtitle}}", esc(meta.ogtitle || meta.title))
    .replace(/\{\{desc\}\}/g, esc(meta.desc))
    .replace(/\{\{path\}\}/g, meta.path || "/")
    .replace(/\{\{ogimage\}\}/g, ogimage(opts.og || meta.path))
    .replace("{{content}}", content)
    .replace("{{scripts}}", opts.scripts || "")
    .replace("{{pagelinks}}", opts.pagelinks || "")
    .replace("{{more}}", moreDock(opts))
    .replace("{{bodyattrs}}", opts.bodyattrs || "")
    /* after the content is in, not before: {{count}} is written in the page
       body, so substituting it on the bare template replaced nothing */
    .replace(/\{\{count\}\}/g, String(siteRows.length));
  /* Games and Tools were two entries in the bar and are one, Apps, since
     21 Oct 2026: anything that used to light either lights Apps */
  if (opts.navGames || opts.navTools) { opts = Object.assign({}, opts, { navApps: true }); }
  for (const k of ["navApps", "navAbout", "navProjects"]) {
    /* Wall and About now each appear twice (the nav row and the mobile
       overflow menu's copy of the same links), so every occurrence has to
       go, not just the first one a plain .replace stops at. */
    html = html.replaceAll(`{{${k}}}`, opts[k] ? ' class="on"' : "");
  }
  /* Last, because the sprite is decided by what the finished page draws: every
     <use> in it is collected and only those symbols are inlined. A card, a
     rail link or a page nav can add an icon without also telling this
     function about it, and nothing ships a drawing nobody points at. Not the
     homepage, which is at its load ceiling and draws its tiles inline. */
  const used = [...new Set([...html.matchAll(/href="#pi-([a-z0-9-]+)"/g)].map(m => m[1]))];
  html = html.replace("{{icons}}", meta.path === "/" ? "" : ICONS + piSprite(used));
  return html;
}

function write(rel, html) {
  const out = join(DIST, rel);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
}

/* The arcade gets a card of its own: numbered, and three to a row rather than
   two. Moving it off the games page was to stop it being a different component;
   this is so it does not read as the same page a second time. A cabinet row is
   numbered, and thirty five of them is a lineup rather than a shortlist. */
function arcadeCard(item, n) {
  return `        <a class="card3d glass ac" data-3d data-tilt="12" href="/${item.url.replace(/\.html$/, "")}/">
          <div class="card-top">${PI(piSlug(item))}<h3>${esc(item.title)}</h3></div>
        </a>`;
}

/* The tools page had the same problem the games page solved: the terminal is
   roughly fifty times the size of anything else in the list and was sitting in
   the grid as though it were another one-screen utility. It gets the top of
   the page, and now shares it, and the rest follow. The blurb is assembled
   from whichever of them actually shipped, so cutting one does not leave the
   page describing something that is not there. */
const FEATURED_TOOLS = ["sayer.html", "llm.html", "radio.html", "terminal.html", "code-runner.html", "slime-mould.html"];
/* There used to be a LEAD_COPY table here: one long clause per featured item,
   joined with semicolons into a single sentence above the cards. Five of them
   ran to thirteen lines on a phone, so the games index opened with an essay
   about five games instead of showing any. The cards underneath already carry
   a description each, and they are the thing you tap. */
function toolsPage(items) {
  const leads = FEATURED_TOOLS.map(u => items.find(i => i.url === u)).filter(Boolean);
  const rest = items.filter(i => leads.indexOf(i) < 0);
  return `${libHead("tools", "Tools")}
${leads.length ? catSection("Featured", leads, null, "featured", true) : ""}

${catGroups(rest, ["chaos", "maths", "util"])}

${catSection("Listening", LISTENING, null, "listening")}`;
}

/* The one-job tools get their own page for the same reason the arcade did: a
   converter and a thing you can lose an hour in are not the same kind of
   object, and fifty in one list made the list read as fifty converters.

   Grouped by the job rather than alphabetically, because that is how you arrive
   at one of these: you do not know its name, you know you want a hash. Denser
   than the other indexes too, three to a row with a single line each, since the
   point is to find one quickly and leave rather than to browse. */
const UTIL_GROUPS = [
  ["Text and data", ["text-case.html", "word-tools.html", "diff-checker.html",
                     "lorem-ipsum.html", "regex.html", "json-tool.html"]],
  ["Encoding and hashing", ["encode.html", "hash.html", "cipher.html",
                            "morse-code.html", "entropy.html"]],
  ["Generators", ["password.html", "uuid-generator.html", "meta-tags.html"]],
  ["Colour", ["colour-picker.html", "gradient-gen.html"]],
  ["Time", ["timer.html", "timestamp.html"]],
  ["Measuring things", ["screen-ruler.html", "key-viewer.html", "dms.html"]]
];

function utilitiesPage(items) {
  const placed = new Set(UTIL_GROUPS.flatMap(g => g[1]));
  const left = items.filter(i => !placed.has(i.url));
  const secs = UTIL_GROUPS.map(([name, urls]) => {
    const of = urls.map(u => items.find(i => i.url === u)).filter(Boolean);
    if (!of.length) { return ""; }
    return catSection(name, of, null);
  }).filter(Boolean);
  if (left.length) { secs.push(catSection("Other", left, null)); }
  return `${libHead("utilities", "Utilities")}

${secs.join("\n\n")}`;
}

/* The maths tools get their own index. They are a set rather than a pile: you
   arrive needing a distribution or a matrix, not a browse. */
/* One grid, no sections: the whole point is that they sit together. */
function chaosPage(items) {
  return `${libHead("chaos", "Chaos")}

${catGroups(items)}`;
}

function mathsPage(items) {
  const groups = [
    ["Algebra", ["equation-solver.html", "matrices.html", "complex-numbers.html", "sequences.html"]],
    ["Calculus and analysis", ["graphing-calculator.html", "numerical-methods.html"]],
    ["Geometry", ["vectors.html", "triangle-solver.html"]],
    ["Data", ["statistics.html", "distributions.html"]],
    ["Arithmetic", ["calc.html", "base-converter.html", "unit-converter.html", "prime-checker.html"]]
  ];
  const placed = new Set(groups.flatMap(g => g[1]));
  const leftovers = items.filter(i => !placed.has(i.url));
  const sections = groups.map(([name, urls]) => {
    const of = urls.map(u => items.find(i => i.url === u)).filter(Boolean);
    if (!of.length) { return ""; }
    return catSection(name, of, null);
  }).filter(Boolean);

  if (leftovers.length) { sections.push(catSection("Other", leftovers, null)); }

  return `${libHead("maths", "Maths")}

${sections.join("\n\n")}`;
}

/* The games page leads with the originals at full size; the arcade
   reimplementations get their own page (/arcade/) rather than a compact list
   here, so this just links to it. */
/* Three of them now, not one. A visitor landing here has forty nine things in
   front of them and no way to tell which are an afternoon and which are a
   minute, and the ones worth the afternoon were sitting in the grid looking
   exactly like whack-a-mole. */
/* The six to open with. Fractals and the logic bench stay; the rest are the
   ones built since, which are better than what they replace. */
const FEATURED_GAMES = ["sayer.html", "llm.html", "os.html", "console.html", "windows.html", "thicket.html", "brine.html", "fractals.html", "logic.html", "falling-sand.html", "noom-td.html", "doom.html"];
/* The arcade is a shelf of DOS games now (group "dos", each on js-dos), with
   its own authored page at src/pages/arcade.html. They are not originals, so
   they stay out of that section and the page carries one card to the shelf. */
function gamesPage(items) {
  const leads = FEATURED_GAMES.map(u => items.find(i => i.url === u)).filter(Boolean);
  const rest = items.filter(i => leads.indexOf(i) < 0);
  return `${libHead("games", "Games")}
${leads.length ? catSection("Featured", leads, null, "featured", true) : ""}

${catGroups(rest, ["arcade", "chaos"])}`;
}

/* The front of Apps: what to try, then the sections as one tile each. It
   lists no page twice and no long run of anything: everything else is a tap
   into a section or a search away. */
const FEATURED_APPS = ["sayer.html", "thicket.html", "doom.html", "llm.html", "terminal.html", "radio.html"];
function secTile(href, icon, label, n) {
  return `        <a class="sec-tile" href="${href}">${PI(icon)}<b>${esc(label)}</b>` +
    (n ? `<span>${n}</span>` : "") + `</a>`;
}
function appsPage(all, games, tools, sets) {
  const leads = FEATURED_APPS.map(u => all.find(i => i.url === u)).filter(Boolean);
  const count = (set, id) => set.filter(i => (tileOf(i) || {}).id === id).length;
  const gameSecs = [
    secTile("/games/#arcade", "arcade", "Arcade", count(games, "arcade")),
    secTile("/games/#board", "board", "Board and cards", count(games, "board")),
    secTile("/games/#puzzle", "puzzle", "Puzzles", count(games, "puzzle")),
    secTile("/chaos/", "chaos", "Chaos", sets.chaos),
    secTile("/arcade/", "games", "DOS games", sets.dos)
  ];
  const toolSecs = [
    secTile("/maths/", "maths", "Maths", sets.maths),
    secTile("/utilities/", "utilities", "Utilities", sets.util),
    secTile("/tools/#sound", "sound", "Sound", count(tools, "sound")),
    secTile("/tools/#listening", "jukebox", "Listening", LISTENING.length)
  ];
  return `${libHead("apps", "Apps")}
    <button class="lib-search" type="button" data-palette>
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="7" cy="7" r="4.6"></circle><path d="M10.4 10.4 14 14"></path></svg>
      <span>Search ${all.length} apps</span><kbd>ctrl K</kbd>
    </button>

${catSection("Featured", leads, null, "featured", true)}

    <section class="lib-sec" id="games">
      <div class="lib-sh"><h2>Games</h2><a href="/games/">See all ${games.length}</a></div>
      <div class="secs">
${gameSecs.join("\n")}
      </div>
    </section>

    <section class="lib-sec" id="tools">
      <div class="lib-sh"><h2>Tools</h2><a href="/tools/">See all ${tools.length}</a></div>
      <div class="secs">
${toolSecs.join("\n")}
      </div>
    </section>`;
}

/* The arcade remakes get their own page: a plain grid of cards, same as any
   other index. The "arcade" tag is hidden for the same reason "maths" is
   hidden on the maths page: every card here would carry it. */
function arcadePage(items) {
  return `    <header class="page-head">
      <h1>Arcade</h1>
    </header>

    <section>
      <div class="cards cards-arc">
${items.map((i, n) => arcadeCard(i, n + 1)).join("\n")}
      </div>
    </section>`;
}

/* ---------- pages ---------- */
const pages = readdirSync(join(SRC, "pages")).filter(f => f.endsWith(".html"));
for (const f of pages) {
  const raw = readFileSync(join(SRC, "pages", f), "utf8");
  const m = raw.match(/^<!--\s*([\s\S]*?)-->\s*/);
  const meta = {};
  if (m) {
    for (const line of m[1].trim().split("\n")) {
      const i = line.indexOf(":");
      if (i > 0) { meta[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
    }
  }
  const content = raw.slice(m ? m[0].length : 0);
  const slug = f.replace(/\.html$/, "");
  const rel = slug === "index" ? "index.html" : `${slug}/index.html`;
  meta.path = slug === "index" ? "/" : `/${slug}/`;
  const shelf = slug === "arcade";
  write(rel, render(meta, shelf
    ? libHead("arcade", "DOS games") + "\n" + content.replace(/\s*<h1>Arcade<\/h1>/, "")
    : content, {
    scripts: (meta.scripts || "") + (shelf ? CAT_CSS : ""),
    bodyattrs: shelf ? ' class="lib"' : "",
    navApps: shelf,
    navAbout: slug === "about"
  }));
}


/* ---------- assets ---------- */
/* dereference, or a build root whose assets/ is a symlink back here has the
   minifier rewrite the repository's own sources in place. It happened once:
   fifty one shipped files, recovered from git and from a source map. */
cpSync(join(ROOT, "assets"), join(DIST, "assets"), { recursive: true, dereference: true });
cpSync(join(ROOT, "assets/img/favicon.svg"), join(DIST, "favicon.svg"));

/* The whole page icon set as one file. Every page inlines only the symbols it
   draws, but the palette can offer any of the 152 and SayerOS lists all of
   them, so both fetch this once, on the first open, rather than making every
   page carry 36 kB it will not use. */
writeFileSync(join(DIST, "assets/img/pages.svg"),
  '<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">' +
  Object.keys(PAGE_ICON).sort().map(piSymbol).join("") + "</svg>");

/* Thicket plays a graph of 655 elements that tools/thicket/build-thicket.mjs
   writes and proves. The authored file lives with the other data the build
   reads; the page fetches it at runtime, so it also has to ship. */
mkdirSync(join(DIST, "assets/data"), { recursive: true });
cpSync(join(SRC, "data/thicket-recipes.json"), join(DIST, "assets/data/thicket-recipes.json"));

/* Minify what ships, and only what ships. The source keeps its comments,
   because they are most of what makes it worth reading, and the deployed copy
   keeps a source map, so devtools still shows the original file with those
   comments in it. Measured over the whole of assets/: 53.0 kB of brotli down to
   32.3 kB, and orrery.js alone from 29.8 to 18.4.

   It is optional on purpose. `node build.mjs` still runs with nothing
   installed, exactly as the note at the top of this file says; if esbuild is
   not there the build says so and ships the readable copy. */
let esbuild = null;
try { esbuild = await import("esbuild"); } catch { /* not installed, fine */ }

if (esbuild) {
  const jobs = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const f = join(dir, e.name);
      if (e.isDirectory()) {
        /* vendored code arrives minified and carries a licence header that a
           second pass would strip */
        if (e.name !== "vendor") { walk(f); }
      } else if (/\.(js|css)$/.test(e.name) && !/\.min\.(js|css)$/.test(e.name)) {
        jobs.push(f);
      }
    }
  };
  walk(join(DIST, "assets"));

  let before = 0, after = 0;
  for (const f of jobs) {
    before += readFileSync(f).length;
    await esbuild.build({
      entryPoints: [f], outfile: f, allowOverwrite: true,
      minify: true, sourcemap: true, target: "es2022", logLevel: "silent"
    });
    after += readFileSync(f).length;
  }
  console.log(`minify : ${jobs.length} files, ${(before / 1024).toFixed(0)} kB -> ` +
              `${(after / 1024).toFixed(0)} kB, source maps alongside`);
} else {
  console.log("minify : skipped, esbuild not installed (the build does not need it)");
}

/* ---------- rewritten games & tools ----------
   Nothing is inherited from the old site any more: no legacy pages, no
   style.css, no app.js, no js/. A page ships only once it has been rewritten
   natively, or hand-migrated into src/migrated/. */
let shipped = 0;
const descDrift = [];
const MIGRATED = join(SRC, "migrated");
const catalogue = [];

/* Every game and tool page carries a link to the one before it and the one
   after it, so the whole site can be walked from any page without going back
   to an index. The order is the catalogue's own, games then tools, and it
   wraps at both ends. It is worked out here, before anything is rendered,
   because a page is written the moment its file is found and its neighbours
   have to be known by then. Only entries that will actually ship count: a
   manifest line with no file behind it would otherwise be a dead link. */
const ORDER = siteRows.filter(it => {
  const slug = it.url.replace(/\.html$/, "");
  return existsSync(join(SRC, "games", slug + ".html")) ||
         existsSync(join(SRC, "tools", slug + ".html")) ||
         existsSync(join(MIGRATED, it.url));
});
function neighbours(item) {
  const i = ORDER.indexOf(item);
  if (i < 0 || ORDER.length < 2) { return null; }
  const at = k => ORDER[(k + ORDER.length) % ORDER.length];
  return { prev: at(i - 1), next: at(i + 1) };
}
function pageNav(item) {
  const n = neighbours(item);
  if (!n) { return { pagelinks: "", pagenav: "" }; }
  const href = it => "/" + it.url.replace(/\.html$/, "") + "/";
  return {
    pagelinks: `<link rel="prev" href="${href(n.prev)}" />\n<link rel="next" href="${href(n.next)}" />`,
    pnPrev: `      <a class="pn-prev" href="${href(n.prev)}" title="${esc(n.prev.title)} ([)">${ICON_USE("chevron-left")}<span class="pn-t">${esc(n.prev.title)}</span></a>\n`,
    pnNext: `      <a class="pn-next" href="${href(n.next)}" title="${esc(n.next.title)} (])"><span class="pn-t">${esc(n.next.title)}</span>${ICON_USE("chevron-right")}</a>\n`
  };
}

/* The way on from a page, out of the footer and out of the page: the previous
   and next pages either side of a button that opens the four on its rail. It
   sits in the footer's top margin, so it takes no room of its own, and shows
   only once the page has been read to the end (site.js sets html.at-end). */
function moreDock(o) {
  if (!o.pnPrev && !o.rail) { return ""; }
  return `    <nav class="endnav" aria-label="More like this">\n` + (o.pnPrev || "") +
    (o.rail ? `      <button class="more-btn" type="button" aria-expanded="false" aria-controls="morePop">More like this</button>\n` +
      `      <div class="more-pop" id="morePop" hidden>\n${o.rail}\n      </div>\n` : "") +
    (o.pnNext || "") + `    </nav>\n`;
}

/* ---------- the suggestions rail ----------
   Four linked pages beside every game and tool, chosen here rather than at
   runtime so the graph is fixed and can be checked. Affinity is shared tags
   first, then the manifest group, then the same kind, with the catalogue
   order breaking ties, so the choice is deterministic and never the page
   itself. The graph then has to be strongly connected, every page reachable
   from every other by rails alone: pages with only inbound rails, or a
   cluster that only points at itself, would strand a reader. Kosaraju finds
   the components, and while there is more than one, the first page of each
   sink component swaps its weakest link for the next page in the catalogue
   outside the component. The count of swaps is printed. */
const ICON_USE = name => `<svg class="ic" width="18" height="18" aria-hidden="true" focusable="false"><use href="#ic-${name}"></use></svg>`;
const RAIL = new Map();
{
  const items = ORDER;
  const n = items.length;
  const tagsOf = it => new Set((it.tags || []).filter(t => t !== "game" && t !== "tool"));
  const kindOf = it => manifest.games.includes(it) ? "game" : "tool";
  const tagSets = items.map(tagsOf);
  const links = items.map((it, i) => {
    const scored = [];
    for (let j = 0; j < n; j++) {
      if (j === i) { continue; }
      let sc = 0;
      for (const t of tagSets[i]) { if (tagSets[j].has(t)) { sc += 3; } }
      if (it.group && it.group === items[j].group) { sc += 2; }
      if (kindOf(it) === kindOf(items[j])) { sc += 1; }
      /* ties fall to the nearer page in catalogue order, wrapping */
      const dist = Math.min((j - i + n) % n, (i - j + n) % n);
      scored.push({ j, sc, dist });
    }
    scored.sort((a, b) => b.sc - a.sc || a.dist - b.dist || a.j - b.j);
    return scored.slice(0, 4).map(x => x.j);
  });
  const scc = () => {
    const order = [], seen = new Array(n).fill(false);
    const dfs1 = u => { seen[u] = true; for (const v of links[u]) { if (!seen[v]) { dfs1(v); } } order.push(u); };
    for (let u = 0; u < n; u++) { if (!seen[u]) { dfs1(u); } }
    const rev = Array.from({ length: n }, () => []);
    links.forEach((L, u) => L.forEach(v => rev[v].push(u)));
    const comp = new Array(n).fill(-1);
    let c = 0;
    const dfs2 = (u, id) => { comp[u] = id; for (const v of rev[u]) { if (comp[v] < 0) { dfs2(v, id); } } };
    for (let k = order.length - 1; k >= 0; k--) { if (comp[order[k]] < 0) { dfs2(order[k], c++); } }
    return { comp, count: c };
  };
  let swaps = 0, guard = 0;
  const pinned = new Set();
  for (;;) {
    const { comp, count } = scc();
    if (count <= 1 || guard++ > n) { break; }
    /* sinks are components no link leaves, sources ones no link enters;
       a link from a sink to a source joins the two, and the condensation of
       a graph that is not yet one component always has one of each */
    const out = new Set(), inb = new Set();
    links.forEach((L, u) => L.forEach(v => { if (comp[v] !== comp[u]) { out.add(comp[u]); inb.add(comp[v]); } }));
    const firstOf = new Map();
    for (let u = 0; u < n; u++) { if (!firstOf.has(comp[u])) { firstOf.set(comp[u], u); } }
    const sources = [...firstOf.keys()].filter(c => !inb.has(c));
    const sinks = [...firstOf.keys()].filter(c => !out.has(c));
    sinks.forEach((c, k) => {
      /* the slot given up is one that pointed inside the component, and a
         slot that was already redirected is never taken back, or two sinks
         could trade the same slot for ever */
      let u = -1, slot = -1;
      for (let x = 0; x < n && u < 0; x++) {
        if (comp[x] !== c) { continue; }
        for (let y = 3; y >= 0; y--) {
          if (comp[links[x][y]] === c && !pinned.has(x + ":" + y)) { u = x; slot = y; break; }
        }
      }
      if (u < 0) { return; }
      let target = sources.length ? firstOf.get(sources[k % sources.length]) : u;
      if (comp[target] === c) {
        target = (u + 1) % n;
        while (comp[target] === c) { target = (target + 1) % n; }
      }
      if (!links[u].includes(target)) { links[u][slot] = target; pinned.add(u + ":" + slot); swaps++; }
    });
  }
  const { count } = scc();
  if (count !== 1) { throw new Error("rail graph is not strongly connected"); }
  items.forEach((it, i) => RAIL.set(it, links[i].map(j => items[j])));
  console.log(`rail    : ${n} pages, 4 links each, strongly connected, ${swaps} link${swaps === 1 ? "" : "s"} redirected`);
}
function railFor(item) {
  const of = RAIL.get(item);
  if (!of) { return ""; }
  const kind = it => (it.tags || []).find(t => t !== "game" && t !== "tool") || it.group || (manifest.games.includes(it) ? "game" : "tool");
  return of.map(it => `        <a href="/${it.url.replace(/\.html$/, "")}/">${PI(piSlug(it))}<b>${esc(it.title)}</b></a>`).join("\n");
}

/* ---------- which keys a page reads ----------
   game.js mirrors W A S D onto the arrow keys, or the reverse, on pages that
   only read one of the two. Which one is decided here from the page's own
   script: an arrow key named anywhere counts, and a letter counts when it is
   read as a key (compared, switched on, or looked up in a held-keys table),
   not when it is any string that happens to be one letter long. A page can
   say `keys: both|arrows|wasd|none` in its header instead. */
/* ---------- the (i) ----------
   Every game and tool page used to end in small print: the key list, the
   credits and licences, the rules, a note on how it was built. Necessary on
   the page, but not as paragraphs under the stage. They go behind an (i)
   beside the title now, the way SayerOS and the mixes keep theirs, and open
   when asked for. Nothing is deleted and nothing moves out of the document,
   so a script that writes into one of them still finds it.

   What counts as small print is read off each page's top level: a block
   whose class ends -keys, -src, -note(s), -credit(s), -rules or -blurb, and
   any paragraph in the header under the title. A block the page fills in
   itself (an id and no text yet, like Cosmos's readout of the picked object)
   is the application, not a note, and stays where it is. */
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
function topBlocks(html) {
  const out = []; let depth = 0, start = -1, top = null, m;
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g;
  while ((m = re.exec(html))) {
    if (m[0].startsWith("<!--")) { continue; }
    const close = m[1] === "/", tag = m[2].toLowerCase();
    if (!close && (tag === "script" || tag === "style")) {
      const end = html.indexOf(`</${tag}>`, re.lastIndex);
      const stop = end < 0 ? html.length : end + tag.length + 3;
      if (depth === 0) { out.push({ tag, attrs: m[3], start: m.index, end: stop }); }
      re.lastIndex = stop; continue;
    }
    if (VOID_TAGS.has(tag) || /\/\s*$/.test(m[3])) {
      if (depth === 0) { out.push({ tag, attrs: m[3], start: m.index, end: re.lastIndex }); }
      continue;
    }
    if (!close) { if (depth === 0) { start = m.index; top = { tag, attrs: m[3] }; } depth++; }
    else {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && top) { out.push({ ...top, start, end: re.lastIndex }); top = null; }
    }
  }
  return out;
}
/* the (i) is drawn, not typed: a letter i in the UI font is an upright stick
   that reads as a stray character. An italic i with a dot and a turned foot. */
const INFO_I = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">' +
  '<circle cx="13.9" cy="6.3" r="1.6" fill="currentColor"/>' +
  '<path d="M10.4 10.5h2.9l-2.2 7.2c-.25.85.3 1.2 1.05.75l1.45-.9" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const NOTE_CLASS = /^(?:g-keys|[a-z]+-(?:keys|src|notes?|credits?|rules|blurb))$/;
function foldNotes(html) {
  const blocks = topBlocks(html);
  const head = blocks.find(b => b.tag === "header");
  if (!head) { return html; }
  const textOf = s => s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "")
    .replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, " ").trim();
  const notes = blocks.filter(b => {
    if (b.end <= head.end || !/^(p|div|dl)$/.test(b.tag)) { return false; }
    const cls = ((b.attrs.match(/class="([^"]*)"/) || [])[1] || "").split(/\s+/)[0];
    if (!NOTE_CLASS.test(cls)) { return false; }
    const body = html.slice(b.start, b.end);
    if (/\bid="/.test(b.attrs) && !textOf(body)) { return false; }
    return !/<(input|select|textarea|button)\b/.test(body);
  });
  let header = html.slice(head.start, head.end);
  const headNotes = [];
  header = header.replace(/<p\b[^>]*>[\s\S]*?<\/p>/g, p => { headNotes.push(p); return ""; });
  const moved = headNotes.concat(notes.map(b => html.slice(b.start, b.end)));
  if (!moved.length || !/<h1\b/.test(header)) { return html; }
  header = header.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/, h =>
    `<div class="h-row">${h}<button class="info-btn" type="button" data-info="pageInfo" ` +
    `aria-expanded="false" aria-controls="pageInfo" aria-label="About this page">${INFO_I}</button>` +
    /* inside the row and positioned off it, so opening it covers the page
       rather than pushing everything under the title down */
    `\n    <div class="info-pop" id="pageInfo" hidden>\n${moved.join("\n")}\n    </div></div>`);
  let out = html;
  for (const b of notes.slice().sort((x, y) => y.start - x.start)) {
    out = out.slice(0, b.start) + out.slice(b.end);
  }
  out = out.slice(0, head.start) + header + out.slice(head.end);
  return out;
}

function keysMode(raw, meta, item) {
  if (meta.keys) { return meta.keys.trim(); }
  /* a DOS game reads its own keyboard inside the emulator, and A is jump in
     half of them, so nothing is mirrored there unless the page asks */
  if (item && item.group === "dos") { return "none"; }
  const arrows = /Arrow(?:Up|Down|Left|Right)|keyCode\s*===?\s*(?:37|38|39|40)\b|case\s+(?:37|38|39|40)\s*:/.test(raw);
  const wasd = /(?:key|k|code)\s*===?\s*["'](?:[wasd]|Key[WASD])["']|case\s+["'](?:[wasd]|Key[WASD])["']\s*:|(?:down|keys|held|pressed|state)\s*(?:\.[wasd]\b|\[\s*["'][wasd]["']\s*\])|["']Key[WASD]["']/.test(raw);
  return arrows && wasd ? "both" : arrows ? "arrows" : wasd ? "wasd" : "none";
}
const keyModes = {};

for (const item of [...manifest.games, ...manifest.tools]) {
  const slug = item.url.replace(/\.html$/, "");
  const inGames = join(SRC, "games", slug + ".html");
  const inTools = join(SRC, "tools", slug + ".html");
  const native = existsSync(inGames) ? inGames : inTools;
  const mig = join(MIGRATED, item.url);

  if (existsSync(native)) {
    const raw = readFileSync(native, "utf8");
    const mm = raw.match(/^<!--\s*([\s\S]*?)-->\s*/);
    const meta = { title: item.title, desc: item.desc };
    if (mm) {
      for (const line of mm[1].trim().split("\n")) {
        const i = line.indexOf(":");
        if (i > 0) { meta[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
      }
    }
    /* The description used to be written twice, once in the manifest for the
       index card and the social card, once in the page header for its meta
       tag, and the build could only warn when the two drifted. Now the page
       is simply the source: its own desc is copied onto the manifest entry
       here, so the card, the social image, the search index and the meta tag
       all read the same line and there is nothing to keep in step by hand.
       tools/sync-manifest-desc.mjs writes the same value back into the
       committed manifest so the stored copy matches too. */
    if (meta.desc.trim() !== item.desc.trim()) {
      descDrift.push(slug);
      item.desc = meta.desc.trim();
    }

    meta.path = "/" + slug + "/";
    /* every page on the game shell gets the sound library in front of it, so
       the shell can offer the mute control without the page asking */
    let scripts = meta.scripts || "";
    if (scripts.includes("/assets/js/game.js") && !scripts.includes("/assets/js/sfx.js")) {
      scripts = scripts.replace('<script src="/assets/js/game.js">', '<script src="/assets/js/sfx.js"></script><script src="/assets/js/game.js">');
    }
    const keys = keysMode(raw, meta, item);
    keyModes[keys] = (keyModes[keys] || 0) + 1;
    write(slug + "/index.html", render(meta, foldNotes(raw.slice(mm ? mm[0].length : 0)),
      { scripts, ...pageNav(item), rail: railFor(item),
        bodyattrs: keys === "none" ? "" : ` data-keys="${keys}"` }));
    catalogue.push(item); shipped++;
  } else if (existsSync(mig)) {
    mkdirSync(join(DIST, slug), { recursive: true });
    cpSync(mig, join(DIST, slug, "index.html"));
    /* the one migrated page carries its own assets under its own path, so
       nothing from the old site sits at the site root */
    const deps = join(SRC, "migrated", slug + "-assets");
    if (existsSync(deps)) { cpSync(deps, join(DIST, slug), { recursive: true }); }
    catalogue.push(item); shipped++;
  }
}

/* the indexes list only what actually exists */
const shippedGames = manifest.games.filter(g => catalogue.includes(g) && !osOnly(g));
/* One page can belong in both indexes. The fractal viewer is a thing to play
   with and a thing to use, and leaving it out of Tools to keep the data tidy
   would be the data winning over the site. It stays a game in the manifest, so
   the totals do not count it twice, and is lent to the tools list here. */
const shippedTools = manifest.tools.filter(t => catalogue.includes(t) && !osOnly(t))
  .concat(manifest.games.filter(g => g.also === "tools" && catalogue.includes(g) && !osOnly(g)));

/* The simulations are the one set where the split between a game and a tool
   says nothing: the pendulum and the falling sand are filed as games, the
   attractors and the fluid as tools, and they are the same kind of thing to
   look at. Someone hunting the attractors under Games was not finding them.
   Whichever list a simulation is not in, it is lent to. */
const SIM_TAGS = ["simulation", "generative", "physics", "sandbox"];
/* Pool is a game of skill that happens to run on physics, and the ambient
   soundscape belongs to Sound. Everything else that carries one of those tags
   is one of the ones you start and then just watch. */
const NOT_CHAOS = ["pool.html", "ambient.html"];
/* the harmonograph is one of these and its tags do not say so */
const ALSO_CHAOS = ["resonance.html"];
const isSim = it => (ALSO_CHAOS.indexOf(it.url) >= 0) ||
  ((it.tags || []).some(t => SIM_TAGS.includes(t)) && NOT_CHAOS.indexOf(it.url) < 0);
const chaos = siteRows
  .filter(it => catalogue.includes(it) && isSim(it))
  .sort((a, b) => a.title.localeCompare(b.title));
const lentToGames = manifest.tools.filter(t => catalogue.includes(t) && isSim(t) &&
  !shippedGames.includes(t));
const lentToTools = manifest.games.filter(g => catalogue.includes(g) && isSim(g) &&
  !shippedTools.includes(g));
write("games/index.html", render(
  { title: "Games · sayer", desc: `${shippedGames.length} browser games.`, path: "/games/" },
  gamesPage(shippedGames),
  { navApps: true, scripts: CAT_CSS, bodyattrs: ' class="lib"' }));
write("tools/index.html", render(
  { title: "Tools · sayer", desc: `${shippedTools.length} tools.`, path: "/tools/" },
  toolsPage(shippedTools),
  { navApps: true, scripts: CAT_CSS, bodyattrs: ' class="lib"' }));

/* The generated arcade index only stands in while there is no authored one.
   src/pages/arcade.html is the shelf's own page, written above with the
   other authored pages, and writing a generated one after it would replace
   it. */
const shippedArcade = shippedGames.filter(g => g.group === "arcade");
const authoredArcade = existsSync(join(SRC, "pages/arcade.html"));
if (!authoredArcade) {
  write("arcade/index.html", render(
    { title: "Arcade · sayer", desc: `${shippedArcade.length} arcade remakes, rewritten in JavaScript.`, path: "/arcade/" },
    arcadePage(shippedArcade),
    { navGames: true }));
}

const mathsTools = shippedTools.filter(t => t.group === "maths");
if (mathsTools.length) {
  write("maths/index.html", render({
    title: "Maths · sayer",
    desc: `${mathsTools.length} maths tools for A-level and Further Maths: matrices, complex numbers, distributions, calculus and numerical methods.`,
    path: "/maths/"
  }, mathsPage(mathsTools), { navApps: true, scripts: CAT_CSS, bodyattrs: ' class="lib"' }));
  console.log(`maths   : ${mathsTools.length} tools in the section`);
}

const utilTools = shippedTools.filter(t => t.group === "utility");
if (utilTools.length) {
  write("utilities/index.html", render({
    title: "Utilities · sayer",
    desc: `${utilTools.length} small tools that each answer one question: hashes, encodings, converters, generators and timers.`,
    path: "/utilities/"
  }, utilitiesPage(utilTools), { navApps: true, scripts: CAT_CSS, bodyattrs: ' class="lib"' }));
  console.log(`utils   : ${utilTools.length} tools on their own page`);
}

/* The chaos section: twenty pages that are all the same invitation, start it
   and watch what it does. They were scattered between Games and Tools, which
   is the split that says the least about them. */
if (chaos.length) {
  write("chaos/index.html", render({
    title: "Chaos \u00b7 sayer",
    desc: `${chaos.length} things that run on their own: fractals, slime, flocks, fluid, erosion, life.`,
    path: "/chaos/"
  }, chaosPage(chaos), { navApps: true, scripts: CAT_CSS, bodyattrs: ' class="lib"' }));
  console.log(`chaos   : ${chaos.length} pages in the section`);
}

/* the front of Apps, written last because it counts every section above */
write("apps/index.html", render({
  title: "Apps \u00b7 sayer",
  desc: `${shippedGames.length} games and ${shippedTools.length} tools.`,
  path: "/apps/"
}, appsPage(catalogue, shippedGames, shippedTools, {
  chaos: chaos.length, maths: mathsTools.length, util: utilTools.length,
  dos: shippedGames.filter(g => g.group === "dos").length
}), { navApps: true, scripts: CAT_CSS, bodyattrs: ' class="lib"' }));

/* ---------- projects ----------
   /projects/ used to be built by a Python script of its own, from the live
   GitHub API, with its own copy of the site's nav pasted into it. That is why
   the nav on that page sat eighteen pixels off every other page's: two copies
   of one piece of markup, and only one of them was ever corrected. It is a
   normal page now, wrapped in src/templates/base.html like everything else,
   so there is one nav on the site and one shell.

   Nothing here asks GitHub for anything. tools/fetch-projects.mjs pulled each
   public repository at a pinned commit and wrote projects/ at the repository
   root: a tree.json per project, a blob of every text file, and a manifest
   with the star count, the licence and the date of the snapshot. This reads
   that. With the API down, or with no network at all, the pages still build
   and still say the same numbers, because the numbers were recorded when the
   code was fetched rather than looked up while the page was written.

   The README is rendered here rather than in the browser, so a project page
   reads correctly before any script runs and to anything that does not run
   scripts at all. The file tree and the file view need the browser, and say
   so if it will not. */
const PROJECT_ENTRIES = [];
{
  const pdata = JSON.parse(readFileSync(join(SRC, "data/projects.json"), "utf8"));
  const PROOT = join(ROOT, "projects");
  const pman = existsSync(join(PROOT, "manifest.json"))
    ? JSON.parse(readFileSync(join(PROOT, "manifest.json"), "utf8")) : { repos: {} };

  /* The other half of a project page: the thing you can run, as opposed to
     the code you can read. tools/fetch-downloads.mjs builds or fetches one
     artefact per project and writes downloads/manifest.json, which carries
     the size, the sha256, the platform and the copy that has to go with it.
     An artefact that did not build is not in there, and the page then shows
     nothing rather than a button that 404s: see the report at the end of the
     build for which, and why. The oversize ones are marked unavailable until
     they have actually been put in the bucket. */
  const DLROOT = join(ROOT, "downloads");
  const dlman = existsSync(join(DLROOT, "manifest.json"))
    ? JSON.parse(readFileSync(join(DLROOT, "manifest.json"), "utf8")) : { items: {}, notProduced: [] };
  const downloadOf = id => {
    const d = dlman.items && dlman.items[id];
    return d && d.available ? d : null;
  };

  /* the two browser libraries, run here as well, so the README on the page
     and the README in the file view come out of the same parser */
  const shim = (file) => {
    const w = {};
    new Function("window", readFileSync(join(ROOT, "assets/js", file), "utf8"))(w);
    return w;
  };
  const Md = shim("md.js").Markdown;
  const Hl = shim("hl.js").Hl;

  const pslug = n => String(n).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const bytes = n => n < 1024 ? `${n} B`
    : n < 1048576 ? `${(n / 1024).toFixed(0)} kB` : `${(n / 1048576).toFixed(1)} MB`;
  const when = iso => {
    if (!iso) { return ""; }
    const d = new Date(iso + "T00:00:00Z");
    return isNaN(d) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  };
  /* a restrained set, so a page of six languages still reads as one palette */
  const TINT = {
    Rust: "#d8b48a", Java: "#9fb6d4", "C#": "#b6a4d0", Python: "#cfc79a",
    Shell: "#a8c4a4", JavaScript: "#d8cf9a", TypeScript: "#c8bcd8", HTML: "#d0a89a",
    CSS: "#9ab8c8", JSON: "#a5b0b8", YAML: "#a8b9a0", TOML: "#c4b09a",
    Markdown: "#b0b0b6", XML: "#c0a8b8", Go: "#9ac8cc", SVG: "#b9c0a0",
    Text: "#8a8a90", Other: "#75757b"
  };
  const tile = (label, value) =>
    `      <div class="stat glass"><span>${esc(label)}</span><b>${esc(String(value))}</b></div>\n`;

  const STAR = `<svg class="ic" width="18" height="18" aria-hidden="true" focusable="false"><use href="#ic-star"></use></svg>`;
  const ic = (name, size) =>
    `<svg class="ic" width="${size}" height="${size}" aria-hidden="true" focusable="false"><use href="#ic-${name}"></use></svg>`;

  /* The download block. One button, the facts under it, the line that has to
     be read before clicking, and the steps folded away. Everything in it is
     read from downloads/manifest.json rather than written here, so the file
     being served and the sentence describing it cannot drift apart.

     The disclaimer is not inside the disclosure: a warning nobody opens is
     not a warning. The steps are, because four to six of them under every
     button would bury the page. */
  function downloadBlock(d) {
    if (!d) { return ""; }
    const steps = d.install.map(([head, body, cmd]) =>
      `          <div class="dl-step">
            <span class="dl-h">${esc(head)}</span>
            <p>${esc(body)}</p>` +
      (cmd ? `\n            <pre class="dl-cmd"><code>${esc(cmd)}</code></pre>` : "") +
      `\n          </div>`).join("\n");
    return `    <div class="dl">
      <div class="dl-row">
        <a class="btn btn-primary dl-btn" href="${esc(d.href)}" download>${ic("download", 17)}${esc(d.label)}</a>
        <div class="dl-facts">
          <span class="dl-meta">${esc(d.kind)} &middot; ${esc(d.file)} &middot; ${bytes(d.bytes)} &middot; ${esc(d.version)}</span>
          <span class="dl-hash">sha256 ${esc(d.sha256)}</span>
        </div>
      </div>
      <p class="dl-what">${esc(d.what)}</p>
      <p class="dl-warn">${ic("info", 15)}<span>${esc(d.disclaimer)}</span></p>
      <details class="dl-how">
        <summary>How to install${ic("chevron-down", 14)}</summary>
        <div class="dl-how-in">
${steps}
        </div>
      </details>
    </div>\n`;
  }

  function langBar(langs, total) {
    if (!langs || !langs.length) { return ""; }
    const top = langs.slice(0, 8);
    const bars = top.map(([k, v]) =>
      `<i style="width:${(v * 100 / total).toFixed(2)}%;background:${TINT[k] || TINT.Other}"></i>`).join("");
    const key = top.map(([k, v]) =>
      `<span style="--tint:${TINT[k] || TINT.Other}"><b>${esc(k)}</b> ${(v * 100 / total).toFixed(1)}%</span>`).join("");
    return `    <div class="rp-lang-wrap">
      <div class="rp-langs">${bars}</div>
      <div class="rp-key">${key}</div>
    </div>\n`;
  }

  /* the README, rendered against the tree it came from: a relative link
     becomes a link into the file browser, and no image is ever fetched */
  function readme(id, tree) {
    if (!tree || !tree.readme) { return ""; }
    const f = tree.files.find(x => x[0] === tree.readme);
    if (!f || f[2] !== "t") { return ""; }
    const blob = readFileSync(join(PROOT, id, tree.parts[f[3]]));
    const text = blob.subarray(f[4], f[4] + f[1]).toString("utf8");
    const have = new Set(tree.files.map(x => x[0]));
    return Md.render(text, {
      images: false,
      link: u => /^(https?:|mailto:|#)/i.test(u) ? u
        : (have.has(u.replace(/^\.\//, "").replace(/^\//, "").split("#")[0])
            ? "#" + u.replace(/^\.\//, "").replace(/^\//, "").split("#")[0] : null),
      code: (src, lang) => Hl.render(src, (lang && Hl.of("x." + lang)) || lang || "")
    });
  }

  function repoPage(p, id, m, tree, dl) {
    const tiles =
      (m.licence ? tile("Licence", m.licence) : "") +
      tile("Stars", m.stars) +
      tile("Files", m.files.toLocaleString("en-GB")) +
      tile("Code", bytes(m.textBytes)) +
      (m.licence ? "" : tile("Snapshot", m.date || "-"));

    const tags = [];
    const lead = (tree.langs && tree.langs[0] && tree.langs[0][0]) || p.lang;
    if (lead) { tags.push(`<span class="tag">${esc(lead)}</span>`); }
    if (p.status) { tags.push(`<span class="tag pj-status">${esc(p.status)}</span>`); }

    const commitUrl = `${m.url}/tree/${m.commit}`;
    return `    <header class="page-head">
      <a class="back-btn" href="/projects/">${ICON_USE("chevron-left")}Projects</a>
      <h1>${esc(p.name)}</h1>
      <p class="lede">${esc(p.blurb)}</p>
      <div class="pj-tags" style="justify-content:flex-start;margin-top:14px">${tags.join("")}</div>
      <div class="pj-actions">
        ${p.site ? `<a class="btn btn-primary" href="${esc(p.site)}" target="_blank" rel="noopener">Open ${esc(p.site.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>` : ""}
        <a class="btn${p.site ? "" : " btn-primary"}" href="${esc(m.url)}" target="_blank" rel="noopener">${STAR}Star on GitHub</a>
        <span class="pj-snap">Code below:
          <a href="${esc(commitUrl)}" target="_blank" rel="noopener">${esc(m.branch)} at ${esc(m.commit.slice(0, 7))}</a>,
          ${esc(when(m.date))}${m.binaryFiles
            ? `. ${m.binaryFiles.toLocaleString("en-GB")} binary ${m.binaryFiles === 1 ? "file" : "files"} listed, not shown` : ""}</span>
      </div>
    </header>

${downloadBlock(dl)}
    <div class="stats pj-stats">
${tiles}    </div>

${langBar(tree.langs, tree.totals.textBytes)}
    <div class="rp" id="rp" data-repo="${esc(id)}" data-commit="${esc(m.commit)}" data-files="shut">
      <button class="rp-toggle" id="rpFiles" type="button" aria-controls="rpTree">Files</button>
      <aside class="rp-side">
        <div class="rp-find">
          <input id="rpFind" type="search" placeholder="Find a file" aria-label="Find a file by name"
                 autocomplete="off" spellcheck="false" />
        </div>
        <div class="rp-tree" id="rpTree" role="tree" tabindex="0" aria-label="Files in ${esc(p.name)}"></div>
      </aside>
      <div class="rp-main">
        <div class="rp-bar">
          <nav class="rp-crumb" id="rpCrumb" aria-label="Where you are"><b>${esc(tree.readme || p.name)}</b></nav>
          <span class="rp-meta" id="rpMeta"></span>
        </div>
        <div class="rp-view" id="rpView">
          <article class="md-body rp-md">
${readme(id, tree)}
          </article>
        </div>
      </div>
    </div>

    <noscript><p class="pj-note">The file tree needs scripts to walk it. The
      README above is the whole page without them, and the repository itself is
      <a href="${esc(m.url)}" target="_blank" rel="noopener">on GitHub</a>.</p></noscript>`;
  }

  function plainPage(p, dl) {
    const tags = [];
    if (p.lang) { tags.push(`<span class="tag">${esc(p.lang)}</span>`); }
    if (p.status) { tags.push(`<span class="tag pj-status">${esc(p.status)}</span>`); }
    return `    <header class="page-head">
      <a class="back-btn" href="/projects/">${ICON_USE("chevron-left")}Projects</a>
      <h1>${esc(p.name)}</h1>
      <p class="lede">${esc(p.blurb)}</p>
      <div class="pj-tags" style="justify-content:flex-start;margin-top:14px">${tags.join("")}</div>
` + (p.theme ? "" : `
      <p class="pj-note">There is no public repository for this one yet, so
        there is no code to read here. When there is, it will be on this page
        the way the others are.</p>`) + `
    </header>

${p.theme ? themeBlock(p.theme) : downloadBlock(dl)}`;
  }

  /* A Kettu theme is installed from a link, not a file: Kettu fetches the JSON
     itself and keeps refetching it, so an edit here reaches the phone on its
     next restart. The link is the primary action, the files are there for
     anyone who wants them by hand. */
  function themeBlock(t) {
    const steps = [
      ["Copy the link", "Press Copy link above."],
      ["Add it in Kettu", "Settings, Themes, the + button, paste the link, then tap the theme to turn it on."],
      ["Restart Discord", "Some colours only change after a full restart of the app."]
    ].map(([head, body]) => `          <div class="dl-step">
            <span class="dl-h">${esc(head)}</span>
            <p>${esc(body)}</p>
          </div>`).join("\n");
    return `    <div class="dl th">
      <div class="th-row">
        <img class="th-prev" src="${esc(t.preview)}" width="90" height="200" alt="">
        <div class="th-main">
          <div class="th-link"><code>${esc(t.url)}</code></div>
          <div class="dl-row th-btns">
            <button class="btn btn-primary dl-btn" type="button" data-copy="${esc(t.url)}">${ic("copy", 17)}<span>Copy link</span></button>
            <a class="btn" href="${esc(t.json)}" download>${ic("download", 17)}JSON</a>
            <a class="btn" href="${esc(t.bg)}" download>${ic("download", 17)}Background</a>
          </div>
        </div>
      </div>
      <p class="dl-what">${esc(t.what)}</p>
      <details class="dl-how" open>
        <summary>How to install${ic("chevron-down", 14)}</summary>
        <div class="dl-how-in">
${steps}
        </div>
      </details>
    </div>
    <script>
      document.querySelectorAll("[data-copy]").forEach(b => b.addEventListener("click", async () => {
        const label = b.querySelector("span");
        try { await navigator.clipboard.writeText(b.dataset.copy); label.textContent = "Copied"; }
        catch (e) { label.textContent = "Select the link and copy it"; }
        setTimeout(() => { label.textContent = "Copy link"; }, 1800);
      }));
    </script>\n`;
  }

  const PJ_CSS = `<style>
      .pj-tags { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 7px; flex: 0 1 auto; }
      .pj-status { color: var(--text-3); }
      .pj-note { color: var(--text-3); font-size: 13.5px; margin-top: 22px; max-width: 68ch; line-height: 1.6; }
      .pj-note a { color: var(--text-2); }
      .pj-actions { display: flex; gap: 16px; flex-wrap: wrap; align-items: center; margin-top: 22px; }
      .pj-actions .btn { display: inline-flex; align-items: center; gap: 8px; }
      .pj-snap { font-size: 12.5px; color: var(--text-3); line-height: 1.5; max-width: 42ch; }
      .pj-snap a { color: var(--text-2); }
      /* these tiles carry metadata, not headline figures: a licence string and
         a date do not want to be set at the size of a score */
      .pj-stats { gap: 10px; margin-top: 26px; }
      .pj-stats .stat b { font-size: 1.05rem; letter-spacing: -0.015em; }
      .rp-lang-wrap { margin-top: 22px; }

      /* The download. One frame: the glass panel is the frame, and nothing
         inside it draws a second edge. The button is the page's one primary
         action, so it is the only white thing on it. */
      .dl { margin-top: 26px; padding: 20px 22px 6px;
            border-radius: var(--r-lg); background-color: var(--mat);
            border: 1px solid var(--mat-edge); }
      .dl-row { display: flex; flex-wrap: wrap; align-items: center; gap: 18px; }
      .dl-btn { flex: 0 0 auto; }
      .dl-facts { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
      .dl-meta { font-size: 12.5px; color: var(--text-2); }
      .dl-hash { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; color: var(--text-3);
                 overflow-wrap: anywhere; }
      .dl-what { margin: 14px 0 0; font-size: 13.5px; color: var(--text-2);
                 line-height: 1.6; max-width: 68ch; }
      /* The warning is never folded away and never the same grey as the rest:
         somebody about to format a partition should not have to open anything
         to be told so. */
      .dl-warn { display: flex; gap: 9px; margin: 10px 0 0; font-size: 13px;
                 color: var(--text-2); line-height: 1.6; max-width: 68ch; }
      .dl-warn .ic { flex: 0 0 auto; margin-top: 3px; color: var(--text-3); }
      .dl-how { margin-top: 6px; }
      .dl-how summary { display: inline-flex; align-items: center; gap: 8px;
                        cursor: pointer; padding: 12px 2px; font-size: 13px;
                        color: var(--text-2); transition: color .22s var(--ease); }
      .dl-how summary:hover { color: var(--text); }
      .dl-how summary .ic { transition: transform .22s var(--ease); color: var(--text-3); }
      .dl-how[open] summary .ic { transform: rotate(180deg); }
      .dl-how-in { display: grid; gap: 16px; padding: 4px 0 18px; max-width: 72ch; }
      .dl-step .dl-h { display: block; font-size: 12px; letter-spacing: .04em;
                       text-transform: uppercase; color: var(--text-3); margin-bottom: 5px; }
      .dl-step p { margin: 0; font-size: 13.5px; color: var(--text-2); line-height: 1.65; }
      .dl-cmd { margin: 9px 0 0; padding: 10px 12px; overflow-x: auto;
                border-radius: 9px; background-color: rgba(0,0,0,.28);
                border: 1px solid var(--mat-edge); }
      .dl-cmd code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--text);
                     white-space: pre; }
      .pj-dl { display: inline-flex; align-items: center; gap: 5px; color: var(--text-2); }
      .pj-dl .ic { color: var(--text-3); }
      .th-row { display: flex; gap: 20px; align-items: center; }
      .th-prev { flex: 0 0 auto; width: 90px; height: 200px; border-radius: 14px;
                 border: 1px solid var(--mat-edge); object-fit: cover; }
      .th-main { display: grid; gap: 14px; min-width: 0; flex: 1 1 auto; }
      .th-link { padding: 10px 12px; border-radius: 9px; background-color: rgba(0,0,0,.28);
                 border: 1px solid var(--mat-edge); overflow-x: auto; }
      .th-link code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px;
                      color: var(--text); white-space: nowrap; user-select: all; }
      .th-btns { gap: 10px; }
      @media (max-width: 560px) {
        .dl { padding: 16px 16px 4px; }
        .th-row { flex-direction: column; align-items: stretch; }
        .th-prev { align-self: center; }
        .th-btns .btn { flex: 1 1 auto; justify-content: center; }
        .dl-btn { width: 100%; justify-content: center; }
      }
    </style>`;

  /* one row of the experience list: what it is, what I did, the stack, one
     real result, and where it lives */
  /* each row says what it is written in and where it lives: the heading goes
     to the project's own page when there is one, and the address under the
     blurb goes to the thing itself */
  function xpRow(p, href) {
    const away = /^https?:/.test(href);
    const name = href
      ? `<a href="${esc(href)}"${away ? ' target="_blank" rel="noopener"' : ""}>${esc(p.name)}</a>`
      : esc(p.name);
    /* live is the default, so only the exception gets a tag */
    const tags = [p.lang, p.status && p.status !== "live" && p.status !== "archived" ? p.status : ""].filter(Boolean)
      .map(t => `<span class="tag">${esc(t)}</span>`).join("");
    const where = p.site || (away ? href : "");
    const site = where
      ? `\n          <a class="xp-site" href="${esc(where)}" target="_blank" rel="noopener">${esc(where.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>`
      : "";
    const fact = (k, v) => v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : "";
    return `        <article class="xp card3d glass" data-3d data-tilt="8">
          <div class="xp-top"><h2>${name}</h2><div class="pj-tags">${tags}</div></div>
          <p class="xp-what">${esc(p.blurb).replace(/fx-/g, "fx&#8209;")}</p>${site}
        </article>`;
  }
  const XP_CSS = `
    <style>
      .xp-list { display: grid; gap: 14px; }
      @media (min-width: 1000px) { .xp-list { grid-template-columns: 1fr 1fr; } }
      .xp { padding: 22px 24px; border-radius: var(--r-lg); display: grid; gap: 10px; align-content: start; }
      .xp-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      .xp-top h2 { margin: 0; font-size: 1.25rem; font-weight: 600; letter-spacing: -.025em; }
      .xp-top h2 a { color: var(--text); text-decoration: none; }
      .xp-top h2 a:hover { text-decoration: underline; text-underline-offset: 3px; }
      .xp-what { margin: 0; font-size: 15px; line-height: 1.55; }
      .xp-site { justify-self: start; font-size: 13.5px; color: var(--text); text-decoration: none; }
      .xp-site:hover { text-decoration: underline; text-underline-offset: 3px; }
      .xp-h { margin: 0 0 14px; font-size: 1.05rem; font-weight: 600; letter-spacing: -.015em; }
      .xp-facts { margin: 4px 0 0; display: grid; gap: 7px; }
      .xp-facts div { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 12px; }
      .xp-facts dt { font-size: 12px; font-weight: 600; letter-spacing: .02em; padding-top: 2px; }
      .xp-facts dd { margin: 0; font-size: 14px; line-height: 1.55; }
      @media (max-width: 560px) { .xp { padding: 18px; } .xp-facts div { grid-template-columns: minmax(0, 1fr); gap: 1px; } }
    </style>`;
  const cards = [];
  const madeLangs = new Set();
  let repoPages = 0;

  const rows = [], archived = [];
  for (const p of pdata.featured) {
    const id = pslug(p.name);
    const m = pman.repos[id];
    /* an entry with nothing public behind it (a server, a bot, a live game)
       gets a row on the list and no page: its link goes out, or nowhere */
    const own = !!(p.repo || p.theme);
    const href = own ? `/projects/${id}/` : (p.href || "");
    (p.status === "archived" ? archived : rows).push(xpRow(p, href));
    if (!own) { continue; }
    const treeFile = join(PROOT, id, "tree.json");
    const tree = m && existsSync(treeFile) ? JSON.parse(readFileSync(treeFile, "utf8")) : null;

    /* the entry's own language first: GitHub's count calls a Rust server
       "JSON" when its test data outweighs its code */
    const lang = p.lang || (tree && tree.langs && tree.langs[0] && tree.langs[0][0]) || "";
    if (lang) { madeLangs.add(lang); }
    const tags = [];
    if (lang) { tags.push(`<span class="tag">${esc(lang)}</span>`); }
    if (p.status) { tags.push(`<span class="tag pj-status">${esc(p.status)}</span>`); }
    if (m && m.stars) { tags.push(`<span class="tag">${m.stars}&#9733;</span>`); }
    /* A card is one link, so the download cannot be a second link inside it
       without nesting an anchor in an anchor. It is a marker instead: the
       platform and the size, so the row of cards says which of these you can
       actually run, and the button itself is a click away on the page. */
    const dl = downloadOf(id);
    if (dl) {
      tags.push(`<span class="tag pj-dl">${ic("download", 13)}${esc(dl.platform)} ${bytes(dl.bytes)}</span>`);
    }
    cards.push(`        <a class="card3d glass pj" data-3d data-tilt="12" href="/projects/${id}/">
          <div class="card-top"><h3>${esc(p.name)}</h3><div class="pj-tags">${tags.join("")}</div></div>
          <p>${esc(p.blurb)}</p>
        </a>`);

    const desc = tree
      ? `${p.blurb} The whole repository, ${m.files.toLocaleString("en-GB")} files at ${m.commit.slice(0, 7)}, readable here.`
      : p.blurb;
    const body = tree ? repoPage(p, id, m, tree, dl) : plainPage(p, dl);
    write(`projects/${id}/index.html`, render(
      { title: `${p.name} · sayer`, ogtitle: p.name, desc: desc.slice(0, 300), path: `/projects/${id}/` },
      body,
      {
        og: "/projects/",
        navProjects: true,
        scripts: PJ_CSS + (tree
          ? '\n<link rel="stylesheet" href="/assets/css/md.css" />' +
            '\n<link rel="stylesheet" href="/assets/css/repo.css" />' +
            '\n<script src="/assets/js/hl.js" defer></script>' +
            '\n<script src="/assets/js/md.js" defer></script>' +
            '\n<script src="/assets/js/repo.js" defer></script>'
          : "")
      }));
    if (tree) { repoPages++; }
    PROJECT_ENTRIES.push({
      url: `/projects/${id}/`, title: p.name, desc: p.blurb, kind: "site",
      short: p.blurb.length <= SHORT_MAX ? p.blurb : "Full source",
      tag: "project", tags: ["page", "project"], pin: 99
    });
  }

  const langList = [...madeLangs].sort().join(", ");
  write("projects/index.html", render(
    {
      title: "Projects · sayer", ogtitle: "Projects",
      desc: "Things I have made.",
      path: "/projects/"
    },
    `    <header class="page-head">
      <h1>Projects</h1>
    </header>

    <section>
      <div class="xp-list">
${rows.join("\n")}
      </div>
    </section>` + (archived.length ? `

    <section>
      <h2 class="xp-h">Archived</h2>
      <div class="xp-list">
${archived.join("\n")}
      </div>
    </section>` : ""),
    { navProjects: true, scripts: PJ_CSS + XP_CSS }));

  PROJECT_ENTRIES.push({
    url: "/projects/", title: "Projects", kind: "site", tag: "page", tags: ["page"], pin: 99,
    short: "Things I have made",
    desc: "Things I have made."
  });
  console.log(`projects: ${pdata.featured.length} pages, ${repoPages} with the code in them` +
    (repoPages ? "" : " (run tools/fetch-projects.mjs)"));

  /* Said out loud, because a missing button is otherwise invisible: a page
     that shows nothing looks exactly like a page that was never meant to
     have one. */
  const shown = pdata.featured.map(p => pslug(p.name)).filter(id => downloadOf(id));
  const held = Object.entries(dlman.items || {}).filter(([, d]) => !d.available).map(([id]) => id);
  const gone = (dlman.notProduced || []).map(x => x.id);
  console.log(`downloads: ${shown.length} button${shown.length === 1 ? "" : "s"}` +
    (shown.length ? ` (${shown.join(", ")})` : " (run tools/fetch-downloads.mjs)") +
    (held.length ? `; ${held.join(", ")} built but not uploaded yet` : "") +
    (gone.length ? `; ${gone.join(", ")} did not build` : ""));
}

/* ---------- search index ----------
   The palette needs one flat list of everything, so it is emitted here rather
   than hand-kept: whatever ships is what is searchable. */
{
  const entries = [];
  for (const kind of ["games", "tools"]) {
    for (const it of manifest[kind]) {
      if (!catalogue.includes(it)) { continue; }
      const tags = (it.tags || []).filter(t => t !== "game" && t !== "tool");
      entries.push({
        url: "/" + it.url.replace(/\.html$/, "") + "/",
        title: it.title, desc: it.desc, kind,
        /* the one word shown beside the title, on the field's labels, in the
           palette and on the phone's tiles: the first tag, else the group,
           else the kind. Most arcade remakes carry only "game", and next to
           forty others under Arcade that word said nothing; "arcade" does. */
        tag: tags[0] || it.group || kind.slice(0, -1), tags: it.tags || [], pin: PIN[it.url] || 99,
        /* the palette filters by one kind at a time, so a page listed in both
           has to say so rather than pick a side */
        kinds: it.also ? [kind, it.also] : [kind],
        /* which tiles the row belongs to. It used to be kept in a side map so
           search.json stayed exactly what the palette expects; SayerOS reads
           the same file as its application list and takes a page's icon from
           its first tile, and a side map is not in the file. The palette
           ignores fields it does not know. */
        tiles: tilesOf(it),
        /* the hand-written line under the name, from the manifest: the field
           the homepage's hover, the catalogue's pills and the palette all
           read, so there is one sentence per page and not three */
        short: it.short || "",
        /* the six the games index opens with and the three the tools index
           does: SayerOS puts these on the desktop on a first boot, so what
           the site leads with and what the desktop leads with are one list */
        lead: FEATURED_GAMES.indexOf(it.url) >= 0 || FEATURED_TOOLS.indexOf(it.url) >= 0,
        /* SayerOS lists it; the site does not. The palette and the phone's
           list both read this file, so they read this field too. */
        osOnly: osOnly(it)
      });
    }
  }
  entries.push({ url: "/games/", title: "All games", desc: `Every game on the site, ${shippedGames.length} of them.`, short: `Every game on the site, ${shippedGames.length} of them`, kind: "site", tag: "page", tags: ["page"], pin: 99 });
  entries.push({ url: "/tools/", title: "All tools", desc: `Every tool on the site, ${shippedTools.length} of them.`, short: `Every tool on the site, ${shippedTools.length} of them`, kind: "site", tag: "page", tags: ["page"], pin: 99 });
  if (authoredArcade) {
    /* the authored page describes itself; the palette reads that line */
    const ar = readFileSync(join(SRC, "pages/arcade.html"), "utf8").match(/^<!--\s*([\s\S]*?)-->/);
    const dm = ar && /^desc:\s*(.+)$/m.exec(ar[1]);
    entries.push({ url: "/arcade/", title: "Arcade", desc: dm ? dm[1].trim() : "DOS games in DOSBox.", short: "DOS games", kind: "site", tag: "page", tags: ["page"], pin: 99 });
  } else {
    entries.push({ url: "/arcade/", title: "Arcade", desc: `${shippedArcade.length} arcade remakes in JavaScript.`, short: "Arcade remakes", kind: "site", tag: "page", tags: ["page"], pin: 99 });
  }
  entries.push({ url: "/apps/", title: "Apps", desc: "Every game and tool, by section.", short: "Every game and tool", kind: "site", tag: "page", tags: ["page"], pin: 99 });
  if (existsSync(join(SRC, "pages/jukebox.html"))) {
    entries.push({ url: "/jukebox/", title: "Jukebox", desc: "Background music for the games, with credits.", short: "Background music for the games", kind: "site", tag: "page", tags: ["page", "music"], pin: 99 });
  }
  /* The listening room. Not games, not tools, in neither count and in neither
     index, but they are destinations, and the palette, the homepage's own
     index and SayerOS's application list are how anybody gets anywhere here.
     noindex because the music on all three is other people's. */
  for (const it of LISTENING) {
    entries.push({ url: `/${it.url}/`, title: it.title, desc: it.desc, short: it.short,
      kind: "site", tag: "page", tags: ["page", "music"], pin: 99, noindex: true,
      /* the same tiles a game or tool row carries, so the desktop's launcher
         and the phone's homepage both file these under Sound rather than
         giving three of them a section of their own */
      tiles: tilesOf({ tags: ["page", "music"] }),
      /* not a game and not a tool, but a window with a transport in it is an
         application; sayer.js reads this field and nothing else does */
      app: true });
  }
  entries.push({ url: "/about/", title: "About", desc: "Who makes this site.", short: "Who makes this site", kind: "site", tag: "page", tags: ["page"], pin: 99 });
  /* the projects and one page per project. They were built by a script of
     their own until now, which ran after this one, so none of them has ever
     been in the palette or the sitemap. */
  for (const e of PROJECT_ENTRIES) { entries.push(e); }
  /* the section index is a real destination, so it belongs in the palette
     alongside the tools it holds */
  if (manifest.tools.some(t => t.group === "maths")) {
    entries.push({ url: "/maths/", title: "Maths", kind: "site", tag: "page", tags: ["page"], pin: 8, short: "All maths tools",
      desc: `Matrices, complex numbers, distributions, calculus and numerical methods.` });
  }
  if (chaos.length) {
    entries.push({ url: "/chaos/", title: "Chaos", kind: "site", tag: "page", tags: ["page", "simulation", "generative"], pin: 7, short: "Simulations and generative art",
      desc: `${chaos.length} simulations: fractals, slime, flocks, fluid, erosion, life.` });
  }
  if (utilTools.length) {
    entries.push({ url: "/utilities/", title: "Utilities", kind: "site", tag: "page", tags: ["page"], pin: 9, short: "Single-purpose tools",
      desc: `${utilTools.length} small tools: hashes, encodings, converters, generators and timers.` });
  }
  writeFileSync(join(DIST, "search.json"), JSON.stringify(entries));
  console.log(`search  : ${entries.length} entries`);

  /* ---------- what this build is ----------
     SayerOS's Settings has an About panel, and until now there was nothing on
     the site that said which build it was looking at. One small file: the
     commit, when it was written, and the three counts. git is asked for the
     commit and the build carries on without it, because the build has never
     needed anything installed and is not going to start. */
  {
    let commit = "";
    try {
      commit = execSync("git rev-parse --short HEAD", { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] })
        .toString().trim();
    } catch (e) { commit = ""; }
    const osApps = [...manifest.games, ...manifest.tools].filter(it => osOnly(it) && catalogue.includes(it));
    writeFileSync(join(DIST, "build.json"), JSON.stringify({
      commit, built: new Date().toISOString(),
      pages: entries.length, games: shippedGames.length, tools: shippedTools.length,
      apps: osApps.length, appList: osApps.map(it => it.title)
    }));
    console.log(`build   : ${commit || "no commit"}, ${osApps.length} system apps`);
  }

  /* The homepage draws these inline and SayerOS needs the same set for its
     launcher, its bar and its window title bars, so an app looks the same
     wherever the site shows it. One file rather than a second hand-kept copy
     of the paths. */
  writeFileSync(join(DIST, "tiles.json"),
    JSON.stringify(TILES.map(t => ({ id: t.id, label: t.label, icon: t.icon }))));

  /* The homepage draws its system from the links it already contains, so it is
     also the page that works with no JS and reads correctly to a screen reader.
     One list, generated here, rather than a second one kept by hand. */
  const home = join(DIST, "index.html");
  const tilesFor = it => it.tiles || tilesOf(it);
  /* The homepage's own index, its tile counts and its headline total are the
     site talking about itself, so an app that only exists inside SayerOS is
     not in any of the three. It is still in /search.json above, which is
     where the desktop reads its application list from. */
  const siteEntries = entries.filter(e => !e.osOnly);
  /* The line under a name, on the field's hover and on every pill in the
     catalogue: written by hand in the manifest, one "short" per row, so the
     homepage and the indexes cannot say two different things about a page.
     An empty one is a decision, not an omission: Chess, Doom, Minesweeper
     and Connect Four are their own explanation. Both are counted here so a
     new page arriving with neither is visible in the log. */
  const noShort = siteEntries.filter(it => !shortOf(it)).map(it => it.url);
  console.log(`shorts  : ${siteEntries.length - noShort.length} lines` +
    (noShort.length ? `, none on ${noShort.join(", ")}` : ""));
  const overShort = siteEntries.filter(it => shortOf(it).length > SHORT_MAX).map(it => it.url);
  if (overShort.length) { console.log(`shorts  : over ${SHORT_MAX} characters: ${overShort.join(", ")}`); }
  const rows = siteEntries.map(it =>
    `      <a href="${it.url}" data-kind="${it.kind}" data-tag="${esc(it.tag)}"` +
    ` data-tags="${esc((it.tags || []).join(" "))}" data-pin="${it.pin}"` +
    ` data-tiles="${tilesFor(it).join(" ")}"` +
    (shortOf(it) ? ` data-short="${esc(shortOf(it))}"` : "") + `>` +
    `<b>${esc(it.title)}</b><span>${esc(it.desc)}</span></a>`).join("\n");
  const before = readFileSync(home, "utf8");
  let after = before.replace(/<!-- INDEX:START -->[\s\S]*?<!-- INDEX:END -->/,
    `<!-- INDEX:START -->\n${rows}\n<!-- INDEX:END -->`);
  if (after === before) { throw new Error("index markers not found in the homepage"); }

  /* The tiles, with their counts taken from the rows just written: a tile
     says 41 because 41 rows carry its id, so the number on the tile and the
     number the list shows once it is tapped cannot disagree. The site's own
     index pages sit in Everything only, which is where a list of lists
     belongs. */
  const tiles = TILES.map(t => {
    const n = siteEntries.filter(e => tilesFor(e).includes(t.id)).length;
    return `        <button class="orr-tile" type="button" data-tile="${t.id}">` +
      `${ICON(t.icon)}<b>${esc(t.label)}</b><i>${n}</i></button>`;
  }).join("\n");
  const tiled = after.replace(/<!-- TILES:START -->[\s\S]*?<!-- TILES:END -->/,
    `<!-- TILES:START -->\n${tiles}\n<!-- TILES:END -->`);
  if (tiled === after) { throw new Error("tile markers not found in the homepage"); }
  after = tiled;
  /* One rule per tile, into the page's own stylesheet: with data-orr-tile on
     <html> naming the open section, the rows not filed under it are hidden
     and its name is written into the heading, all in CSS. So a deep link to
     /#maths paints as Maths with its rows from the first frame, before any
     script has run, and orrery.js only ever moves the attribute. Everything
     hides nothing. The markers are CSS comments because they sit inside a
     <style> element: an HTML comment there is parsed as CSS, and it ate the
     selector of whichever rule followed it. */
  const tileCss = TILES.map(t =>
    `      html[data-orr-tile="${t.id}"] #orrSecName::before { content: "${t.label.replace(/"/g, '\\"')}"; }` +
    (t.id === "all" ? "" :
      `\n      html[data-orr-tile="${t.id}"] .orr-list a:not([data-tiles~="${t.id}"]) { display: none; }`)
  ).join("\n");
  const styled = after.replace(/\/\* TILECSS:START \*\/[\s\S]*?\/\* TILECSS:END \*\//,
    `/* TILECSS:START */\n${tileCss}\n      /* TILECSS:END */`);
  if (styled === after) { throw new Error("tile css markers not found in the homepage"); }
  after = styled;
  const unfiled = siteEntries.filter(e => e.kind !== "site" && tilesFor(e).length < 2).map(e => e.title);
  console.log(`tiles   : ${TILES.length} on the phone homepage` +
    (unfiled.length ? `, ${unfiled.length} in Everything only (give them a tag): ${unfiled.join(", ")}` : ""));
  /* {{total}} is the length of this very list, substituted here rather than in
     renderPage because the list does not exist yet at that point. The headline
     figure and the filter's own count are then the same number by
     construction: they cannot drift apart, and neither is ever typed by hand.
     ({{count}} still means games + tools, which is a different question and a
     different number.) */
  after = after.replaceAll("{{total}}", String(siteEntries.length));
  /* The homepage carries its stylesheet and its two scripts inline, and by
     now about a third of that is the reasoning. The same rule as assets/:
     the source keeps its comments, what ships is minified, and here too it
     is optional, the readable copy ships when esbuild is not installed.
     Only this page: the games and tools are not touched by the build. Every
     <style> block and every <script> without a src or a type goes through,
     which leaves the JSON-LD alone. Measured: 18.0 KB of brotli to 14.4. */
  if (esbuild) {
    const min = (code, loader) => esbuild.transformSync(code, { loader, minify: true, target: "es2017" }).code.trim();
    after = after.replace(/<style>([\s\S]*?)<\/style>/g, (m, css) => `<style>${min(css, "css")}</style>`);
    after = after.replace(/<script>([\s\S]*?)<\/script>/g, (m, js) => `<script>${min(js, "js")}</script>`);
  }
  writeFileSync(home, after);

  /* ---------- sitemap ----------
     Generated rather than hand-kept, so lastmod is true and a page that stops
     shipping stops being advertised. /asmr and /breakcore are not in here
     because they are not built by this script; they carry their own noindex. */
  const today = new Date().toISOString().slice(0, 10);
  /* an app that only exists inside the desktop is not a destination on this
     site, so it is not advertised as one */
  /* and a page that asks not to be indexed is not advertised either: the two
     mixes and the ASMR library carry robots noindex in their own heads */
  const locs = ["/"].concat(entries.filter(e => !e.osOnly && !e.noindex).map(e => e.url));
  const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    locs.map(u => `  <url><loc>https://sayer.dev${u}</loc>` +
      `<lastmod>${today}</lastmod>` +
      `<priority>${u === "/" ? "1.0" : u.split("/").length <= 3 ? "0.8" : "0.7"}</priority></url>`)
      .join("\n") +
    "\n</urlset>\n";
  writeFileSync(join(DIST, "sitemap.xml"), sitemap);
  console.log(`sitemap : ${locs.length} urls`);
}


/* ---------- themes ----------
   Discord themes for Kettu, served at /themes/ so the link handed to the app
   comes back as application/json from this site rather than from GitHub. */
if (existsSync(join(SRC, "themes"))) {
  cpSync(join(SRC, "themes"), join(DIST, "themes"), { recursive: true });
  console.log(`themes  : ${readdirSync(join(SRC, "themes")).length} file(s) at /themes/`);
}


/* ---------- static passthrough ----------
   Anything in src/static lands at the site root untouched: search engine
   verification files and the like, which have to be served byte for byte at a
   path the engine chose. */
if (existsSync(join(SRC, "static"))) {
  const files = readdirSync(join(SRC, "static"));
  for (const f of files) { cpSync(join(SRC, "static", f), join(DIST, f), { recursive: true }); }
  if (files.length) { console.log(`static  : ${files.length} file(s) at the root`); }
}

/* ---------- the cue sheets ----------
   /radio/ carries both mixes as stations and names the track that is playing,
   which means it needs their cue sheets. Each mix publishes one beside its
   audio, written by ~/Music/personal-mix/site/build.py from the render's own
   cuesheet.json and committed under src/standalone/<mix>/, so there is one
   copy of it and the page reads the same file the radio does.

   It used to be lifted out of the page with a regular expression, because the
   page carried the table inside it. The page reads it at runtime now, so a
   recut of either mix changes two json files and the parts and nothing else,
   and this is a copy rather than an extraction. The length the mix believes it
   is goes out with it: /radio/ compares that against the file it is actually
   playing and ignores the sheet if they disagree. */
for (const mix of ["breakcore", "personal"]) {
  const src = join(SRC, `standalone/${mix}/cues.json`);
  if (!existsSync(src)) {
    console.log(`cues    : ${mix} has published no cue sheet, /radio/ will show that mix unnamed`);
    continue;
  }
  const sheet = JSON.parse(readFileSync(src, "utf8"));
  mkdirSync(join(DIST, mix), { recursive: true });
  cpSync(src, join(DIST, mix, "cues.json"));
  console.log(`cues    : ${sheet.cues.length} ${mix} tracks for /radio/, over ${Math.round(sheet.total / 60)} minutes`);
}

/* ---------- IndexNow ----------
   Bing, Yandex and Seznam take a push instead of waiting to crawl. The key
   file has to be served from the site root to prove ownership, so it is
   copied out of src/data on every build. No account anywhere. */
if (existsSync(join(SRC, "data/indexnow-key.txt"))) {
  const key = readFileSync(join(SRC, "data/indexnow-key.txt"), "utf8").trim();
  writeFileSync(join(DIST, key + ".txt"), key);
  console.log(`indexnow: key ${key.slice(0, 8)}... published`);
}

/* Cloudflare Pages looks for 404.html at the ROOT to serve as the custom
   not-found page with a real 404 status. Without it, every dead link (a cut game, a typo)
   quietly returns the homepage with a 200, which is worse than
   an error because nothing tells you the link is broken. */
/* Since 21 Dec 2026 the root is a plain page of links (src/home-plain.html).
   The generated homepage above is still built first, because the tiles and
   search index come out of it, then this replaces it. */
/* The generated homepage lives on at /site/ (the glass S on the plain page links there). */
const oldHome = readFileSync(join(DIST, "index.html"), "utf8")
  .replaceAll('href="https://sayer.dev/"', 'href="https://sayer.dev/site/"')
  .replaceAll('content="https://sayer.dev/"', 'content="https://sayer.dev/site/"');
mkdirSync(join(DIST, "site"), { recursive: true });
writeFileSync(join(DIST, "site/index.html"), oldHome);
cpSync(join(ROOT, "src/home-plain.html"), join(DIST, "index.html"));

if (existsSync(join(DIST, "404/index.html"))) {
  cpSync(join(DIST, "404/index.html"), join(DIST, "404.html"));
}

console.log(`keys    : ${Object.entries(keyModes).map(([k, v]) => `${v} ${k}`).join(", ")}`);
console.log(`pages   : ${pages.length} authored + 2 generated`);
console.log(`shipped : ${shipped} of ${manifest.games.length + manifest.tools.length} (${shippedGames.length} games, ${shippedTools.length} tools)`);
{
  const apps = [...manifest.games, ...manifest.tools].filter(osOnly).filter(it => catalogue.includes(it));
  if (apps.length) {
    console.log(`osonly  : ${apps.length} SayerOS apps built and searchable, off the indexes, the rail and the sitemap: ` +
      apps.map(it => it.url.replace(/\.html$/, "")).join(", "));
  }
}
if (descDrift.length) {
  console.log(`desc    : ${descDrift.length} taken from the page, not the manifest ` +
    `(run tools/sync-manifest-desc.mjs to write them back): ${descDrift.join(", ")}`);
}
console.log(`cut     : ${manifest.cut.length} pages not copied`);
