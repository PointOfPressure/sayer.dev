/* Type Lab: the Font file tab. Reads a font with opentype.js, converts it,
   cuts it down with HarfBuzz, and writes the CSS to use it. */
import * as S from "./sfnt.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const size = (n) => (n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + " kB" : (n / 1048576).toFixed(2) + " MB");

const FEAT = {
  aalt: "All alternates", abvm: "Above-base marks", blwm: "Below-base marks", c2sc: "Capitals to small caps", calt: "Contextual alternates",
  case: "Case-sensitive forms", ccmp: "Glyph composition", clig: "Contextual ligatures", cpsp: "Capital spacing", curs: "Cursive positioning",
  dlig: "Discretionary ligatures", dnom: "Denominators", fina: "Final forms", frac: "Fractions", hist: "Historical forms",
  init: "Initial forms", isol: "Isolated forms", kern: "Kerning", liga: "Standard ligatures", lnum: "Lining figures",
  locl: "Localised forms", mark: "Mark positioning", medi: "Medial forms", mkmk: "Mark to mark", numr: "Numerators",
  onum: "Oldstyle figures", ordn: "Ordinals", pnum: "Proportional figures", rlig: "Required ligatures", rvrn: "Variation alternates",
  salt: "Stylistic alternates", sinf: "Scientific inferiors", smcp: "Small caps", subs: "Subscript", sups: "Superscript",
  swsh: "Swash", titl: "Titling", hlig: "Historical ligatures", ital: "Italics", mgrk: "Mathematical Greek", rand: "Randomise", tnum: "Tabular figures", zero: "Slashed zero", pcap: "Petite caps", unic: "Unicase",
  ss: "Stylistic set", cv: "Character variant"
};
const featName = (t) => FEAT[t] || (/^ss\d\d$/.test(t) ? "Stylistic set " + Number(t.slice(2)) : /^cv\d\d$/.test(t) ? "Character variant " + Number(t.slice(2)) : "");
/* applied by the browser on its own, so not worth a switch */
const AUTO = new Set(["ccmp", "locl", "mark", "mkmk", "rlig", "rvrn", "abvm", "blwm", "curs", "init", "medi", "fina", "isol", "aalt", "dist", "abvs", "blws", "pres", "psts", "akhn", "rphf", "half", "pref", "blwf", "pstf", "cjct", "nukt", "vatu", "rkrf", "ljmo", "vjmo", "tjmo"]);
const ON = new Set(["liga", "clig", "calt", "kern"]);

const SCRIPT = {
  DFLT: "Default", latn: "Latin", cyrl: "Cyrillic", grek: "Greek", arab: "Arabic", hebr: "Hebrew", deva: "Devanagari", dev2: "Devanagari",
  beng: "Bengali", bng2: "Bengali", thai: "Thai", hani: "Han", kana: "Kana", hang: "Hangul", armn: "Armenian", geor: "Georgian",
  taml: "Tamil", tml2: "Tamil", telu: "Telugu", tel2: "Telugu", knda: "Kannada", knd2: "Kannada", mlym: "Malayalam", mlm2: "Malayalam",
  gujr: "Gujarati", gjr2: "Gujarati", guru: "Gurmukhi", gur2: "Gurmukhi", ethi: "Ethiopic", khmr: "Khmer", lao: "Lao", mymr: "Myanmar",
  sinh: "Sinhala", tibt: "Tibetan", math: "Maths", copt: "Coptic", runr: "Runic", ogam: "Ogham", brai: "Braille",
  cans: "Canadian Syllabics", cher: "Cherokee", nko: "N’Ko", tfng: "Tifinagh", syrc: "Syriac", thaa: "Thaana", mong: "Mongolian",
  orya: "Oriya", ory2: "Oriya", yi: "Yi", bopo: "Bopomofo", glag: "Glagolitic", goth: "Gothic", lisu: "Lisu", vai: "Vai"
};

/* the Unicode blocks a font is most likely to touch */
const BLOCKS = [
  [0x0000, 0x007F, "Basic Latin"], [0x0080, 0x00FF, "Latin-1 Supplement"], [0x0100, 0x017F, "Latin Extended-A"], [0x0180, 0x024F, "Latin Extended-B"],
  [0x0250, 0x02AF, "IPA Extensions"], [0x02B0, 0x02FF, "Spacing Modifier Letters"], [0x0300, 0x036F, "Combining Diacritical Marks"],
  [0x0370, 0x03FF, "Greek and Coptic"], [0x0400, 0x04FF, "Cyrillic"], [0x0500, 0x052F, "Cyrillic Supplement"], [0x0530, 0x058F, "Armenian"],
  [0x0590, 0x05FF, "Hebrew"], [0x0600, 0x06FF, "Arabic"], [0x0700, 0x074F, "Syriac"], [0x0750, 0x077F, "Arabic Supplement"], [0x0780, 0x07BF, "Thaana"],
  [0x0900, 0x097F, "Devanagari"], [0x0980, 0x09FF, "Bengali"], [0x0A00, 0x0A7F, "Gurmukhi"], [0x0A80, 0x0AFF, "Gujarati"], [0x0B00, 0x0B7F, "Oriya"],
  [0x0B80, 0x0BFF, "Tamil"], [0x0C00, 0x0C7F, "Telugu"], [0x0C80, 0x0CFF, "Kannada"], [0x0D00, 0x0D7F, "Malayalam"], [0x0D80, 0x0DFF, "Sinhala"],
  [0x0E00, 0x0E7F, "Thai"], [0x0E80, 0x0EFF, "Lao"], [0x0F00, 0x0FFF, "Tibetan"], [0x1000, 0x109F, "Myanmar"], [0x10A0, 0x10FF, "Georgian"],
  [0x1100, 0x11FF, "Hangul Jamo"], [0x1200, 0x137F, "Ethiopic"], [0x13A0, 0x13FF, "Cherokee"], [0x1400, 0x167F, "Canadian Syllabics"],
  [0x16A0, 0x16FF, "Runic"], [0x1780, 0x17FF, "Khmer"], [0x1800, 0x18AF, "Mongolian"], [0x1AB0, 0x1AFF, "Combining Marks Extended"],
  [0x1D00, 0x1D7F, "Phonetic Extensions"], [0x1D80, 0x1DBF, "Phonetic Extensions Supplement"], [0x1DC0, 0x1DFF, "Combining Marks Supplement"],
  [0x1E00, 0x1EFF, "Latin Extended Additional"], [0x1F00, 0x1FFF, "Greek Extended"], [0x2000, 0x206F, "General Punctuation"],
  [0x2070, 0x209F, "Superscripts and Subscripts"], [0x20A0, 0x20CF, "Currency Symbols"], [0x20D0, 0x20FF, "Combining Marks for Symbols"],
  [0x2100, 0x214F, "Letterlike Symbols"], [0x2150, 0x218F, "Number Forms"], [0x2190, 0x21FF, "Arrows"], [0x2200, 0x22FF, "Mathematical Operators"],
  [0x2300, 0x23FF, "Miscellaneous Technical"], [0x2400, 0x243F, "Control Pictures"], [0x2460, 0x24FF, "Enclosed Alphanumerics"],
  [0x2500, 0x257F, "Box Drawing"], [0x2580, 0x259F, "Block Elements"], [0x25A0, 0x25FF, "Geometric Shapes"], [0x2600, 0x26FF, "Miscellaneous Symbols"],
  [0x2700, 0x27BF, "Dingbats"], [0x27C0, 0x27EF, "Misc. Mathematical Symbols-A"], [0x27F0, 0x27FF, "Supplemental Arrows-A"], [0x2800, 0x28FF, "Braille"],
  [0x2900, 0x297F, "Supplemental Arrows-B"], [0x2980, 0x29FF, "Misc. Mathematical Symbols-B"], [0x2A00, 0x2AFF, "Supplemental Maths Operators"],
  [0x2B00, 0x2BFF, "Misc. Symbols and Arrows"], [0x2C60, 0x2C7F, "Latin Extended-C"], [0x2C80, 0x2CFF, "Coptic"], [0x2D00, 0x2D2F, "Georgian Supplement"],
  [0x2DE0, 0x2DFF, "Cyrillic Extended-A"], [0x2E00, 0x2E7F, "Supplemental Punctuation"], [0x2E80, 0x2FDF, "CJK Radicals"],
  [0x3000, 0x303F, "CJK Symbols and Punctuation"], [0x3040, 0x309F, "Hiragana"], [0x30A0, 0x30FF, "Katakana"], [0x3100, 0x312F, "Bopomofo"],
  [0x3130, 0x318F, "Hangul Compatibility Jamo"], [0x3200, 0x33FF, "Enclosed CJK and Compatibility"], [0x3400, 0x4DBF, "CJK Extension A"],
  [0x4DC0, 0x4DFF, "Yijing Hexagrams"], [0x4E00, 0x9FFF, "CJK Unified Ideographs"], [0xA640, 0xA69F, "Cyrillic Extended-B"],
  [0xA700, 0xA71F, "Modifier Tone Letters"], [0xA720, 0xA7FF, "Latin Extended-D"], [0xAB30, 0xAB6F, "Latin Extended-E"], [0xAC00, 0xD7AF, "Hangul Syllables"],
  [0xE000, 0xF8FF, "Private Use Area"], [0xF900, 0xFAFF, "CJK Compatibility Ideographs"], [0xFB00, 0xFB4F, "Alphabetic Presentation Forms"],
  [0xFB50, 0xFDFF, "Arabic Presentation Forms-A"], [0xFE00, 0xFE0F, "Variation Selectors"], [0xFE20, 0xFE2F, "Combining Half Marks"],
  [0xFE30, 0xFE4F, "CJK Compatibility Forms"], [0xFE70, 0xFEFF, "Arabic Presentation Forms-B"], [0xFF00, 0xFFEF, "Halfwidth and Fullwidth Forms"],
  [0xFFF0, 0xFFFF, "Specials"], [0x1D400, 0x1D7FF, "Mathematical Alphanumerics"], [0x1F000, 0x1F02F, "Mahjong Tiles"],
  [0x1F100, 0x1F1FF, "Enclosed Alphanumeric Supplement"], [0x1F300, 0x1F5FF, "Pictographs"], [0x1F600, 0x1F64F, "Emoticons"],
  [0x1F680, 0x1F6FF, "Transport and Map Symbols"], [0x1F900, 0x1F9FF, "Supplemental Pictographs"], [0x20000, 0x2A6DF, "CJK Extension B"]
];

const BASIC = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("");
const LATIN1 = BASIC + Array.from({ length: 96 }, (_, i) => String.fromCharCode(0xA0 + i)).join("");

let cur = null; /* { name, bytes, sfnt, font, kind, family } */
let faceN = 0, sub = null;

/* opentype.js 2 keeps names per platform and getEnglishName only finds some
   of them: Ubuntu has its names under windows alone. English first, then any. */
function name(font, key) {
  try { const v = font.getEnglishName(key); if (v) { return v; } } catch (e) {}
  const all = font.names || {};
  for (const p of ["windows", "macintosh", "unicode"]) {
    const t = all[p] && all[p][key];
    if (t) { return t.en || t["en-US"] || t["en-GB"] || Object.values(t)[0] || ""; }
  }
  const t = all[key];
  return t ? (t.en || Object.values(t)[0] || "") : "";
}
function glyphTop(font, ch) {
  const g = font.charToGlyph(ch);
  if (!g || !g.unicode) { return 0; }
  const b = g.getBoundingBox();
  return isFinite(b.y2) ? Math.round(b.y2) : 0;
}

export function init() {
  const drop = $("fileDrop"), input = $("fileIn");
  drop.addEventListener("click", () => input.click());
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault(); drop.classList.remove("over");
    if (e.dataTransfer.files.length) { open(e.dataTransfer.files[0]); }
  });
  input.addEventListener("change", () => { if (input.files[0]) { open(input.files[0]); } input.value = ""; });

  document.querySelectorAll("[data-conv]").forEach((b) => b.addEventListener("click", () => convert(b.dataset.conv, cur.sfnt, cur.base, $("convStatus"), b)));
  document.querySelectorAll("[data-sub]").forEach((b) => b.addEventListener("click", () => convert(b.dataset.sub, sub, cur.base + "-subset", $("subStatus"), b)));
  document.querySelectorAll("[data-preset]").forEach((b) => b.addEventListener("click", () => { $("subChars").value = b.dataset.preset === "basic" ? BASIC : LATIN1; }));
  $("subChars").value = BASIC;
  $("subGo").addEventListener("click", makeSubset);
  $("testSize").addEventListener("input", tester);
  $("glyphMore").addEventListener("click", () => glyphPage());
  window.Tool.copy($("cssCopy"), () => $("cssOut").textContent);
}

async function open(file) {
  const err = $("fileErr");
  err.hidden = true;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sfnt = await S.toSfnt(bytes);
    const ot = await S.opentype();
    const font = ot.parse(sfnt.buffer.slice(sfnt.byteOffset, sfnt.byteOffset + sfnt.byteLength));
    const family = "tl-file-" + (++faceN);
    const face = new FontFace(family, sfnt);
    await face.load(); document.fonts.add(face);
    cur = { name: file.name, base: file.name.replace(/\.(ttf|otf|woff2?)$/i, ""), bytes, sfnt, font, kind: S.kind(bytes), cff: S.kind(sfnt) === "otf", family };
  } catch (e) {
    err.textContent = e && e.message && !/^[a-z]/.test(e.message) ? e.message : "That file could not be read as a font.";
    err.hidden = false;
    return;
  }
  sub = null; $("subOut").hidden = true; $("subStatus").textContent = ""; $("convStatus").textContent = "";
  $("fileBody").hidden = false;
  info(); features(); coverage(); glyphs(); tester(); css();
  $("convSfnt").textContent = "Save as " + (cur.cff ? "OTF" : "TTF");
  $("subSfnt").textContent = cur.cff ? "OTF" : "TTF";
}

function row(k, v, html) { return `<div><dt>${esc(k)}</dt><dd>${html ? v : esc(v)}</dd></div>`; }

function info() {
  const f = cur.font, os2 = f.tables.os2 || {};
  const lic = name(f, "license"), licUrl = name(f, "licenseURL"), des = name(f, "designer"), desUrl = name(f, "designerURL");
  const link = (u) => (/^https?:\/\//i.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a>` : esc(u));
  const xh = os2.sxHeight || glyphTop(f, "x"), ch = os2.sCapHeight || glyphTop(f, "H");
  const fmt = { ttf: "TrueType (TTF)", otf: "OpenType with CFF outlines (OTF)", woff: "WOFF", woff2: "WOFF2" }[cur.kind];
  const axes = f.tables.fvar ? f.tables.fvar.axes.map((a) => `${a.tag} ${a.minValue} to ${a.maxValue}`).join(", ") : "";
  let h = "";
  h += row("Family", name(f, "preferredFamily") || name(f, "fontFamily"));
  h += row("Style", name(f, "preferredSubfamily") || name(f, "fontSubfamily"));
  h += row("Version", name(f, "version").replace(/^Version\s*/i, ""));
  if (des) { h += row("Designer", esc(des) + (desUrl ? " · " + link(desUrl) : ""), true); }
  if (name(f, "manufacturer")) { h += row("Foundry", name(f, "manufacturer")); }
  if (lic) { h += row("Licence", lic.length > 420 ? lic.slice(0, 420) + "…" : lic); }
  if (licUrl) { h += row("Licence URL", link(licUrl), true); }
  h += row("Format", fmt + (cur.kind === "woff" || cur.kind === "woff2" ? ", " + (cur.cff ? "CFF" : "TrueType") + " outlines inside" : ""));
  h += row("File size", size(cur.bytes.length) + (cur.bytes.length !== cur.sfnt.length ? " (" + size(cur.sfnt.length) + " unpacked)" : ""));
  h += row("Glyphs", f.numGlyphs.toLocaleString("en-GB"));
  h += row("Characters", Object.keys(f.tables.cmap ? f.tables.cmap.glyphIndexMap : {}).length.toLocaleString("en-GB"));
  h += row("Units per em", f.unitsPerEm);
  h += row("Ascender", f.ascender);
  h += row("Descender", f.descender);
  h += row("x-height", xh || "not set");
  h += row("Cap height", ch || "not set");
  if (os2.usWeightClass) { h += row("Weight", os2.usWeightClass); }
  if (axes) { h += row("Variable axes", axes); }
  $("fileInfo").innerHTML = h;
}

function tags(table) {
  if (!table) { return { feats: [], scripts: [] }; }
  return {
    feats: (table.features || []).map((x) => x.tag),
    scripts: (table.scripts || []).map((x) => x.tag)
  };
}
function features() {
  const f = cur.font, a = tags(f.tables.gsub), b = tags(f.tables.gpos);
  /* tags are four letters; DejaVu and a few others carry a " RQD" marker that is not a feature */
  const all = [...new Set([...a.feats, ...b.feats])].filter((t) => /^[a-z0-9]{4}$/i.test(t)).sort();
  if (f.tables.kern && !all.includes("kern")) { all.push("kern"); }
  cur.features = all;
  $("fileFeat").innerHTML = all.length
    ? all.map((t) => `<span class="tl-chip"><b>${esc(t)}</b>${esc(featName(t))}</span>`).join("")
    : '<span class="tl-chip">None</span>';
  const scr = [...new Set([...a.scripts, ...b.scripts])].filter((s) => s !== "DFLT").map((s) => SCRIPT[s.trim()] || s.trim());
  cur.scripts = [...new Set(scr)];
  const testFeat = $("testFeat");
  const tog = all.filter((t) => !AUTO.has(t));
  testFeat.innerHTML = tog.length
    ? tog.map((t) => `<button class="btn" type="button" data-f="${esc(t)}" aria-pressed="${ON.has(t)}" title="${esc(featName(t))}">${esc(t)}</button>`).join("")
    : '<span class="tl-chip">This font has no features to switch</span>';
  testFeat.querySelectorAll("[data-f]").forEach((btn) => btn.addEventListener("click", () => {
    btn.setAttribute("aria-pressed", btn.getAttribute("aria-pressed") === "true" ? "false" : "true"); tester();
  }));
}

function coverage() {
  const map = cur.font.tables.cmap ? cur.font.tables.cmap.glyphIndexMap : {};
  const counts = new Map();
  let other = 0;
  for (const k of Object.keys(map)) {
    const c = Number(k);
    const b = BLOCKS.find(([s, e]) => c >= s && c <= e);
    if (b) { counts.set(b[2], (counts.get(b[2]) || 0) + 1); } else { other++; }
  }
  let h = "";
  if (cur.scripts.length) { h += `<span class="tl-chip"><b>Scripts</b>${esc(cur.scripts.join(", "))}</span>`; }
  for (const [s, , n] of BLOCKS) { if (counts.has(n)) { h += `<span class="tl-chip"><b>${counts.get(n)}</b>${esc(n)}</span>`; } void s; }
  if (other) { h += `<span class="tl-chip"><b>${other}</b>Other blocks</span>`; }
  $("fileBlocks").innerHTML = h || '<span class="tl-chip">No character map</span>';
}

/* ---------- glyphs ---------- */
let gShown = 0, observer = null;
const PAGE = 300;
function glyphs() {
  const grid = $("glyphGrid");
  grid.innerHTML = ""; gShown = 0;
  if (observer) { observer.disconnect(); }
  observer = new IntersectionObserver((es) => {
    for (const e of es) { if (e.isIntersecting) { drawCell(e.target); observer.unobserve(e.target); } }
  }, { root: grid, rootMargin: "200px" });
  $("glyphTitle").textContent = "Glyphs · " + cur.font.numGlyphs.toLocaleString("en-GB");
  glyphPage();
  const first = cur.font.charToGlyphIndex("A") || cur.font.charToGlyphIndex("a") || 1;
  pick(Math.min(first, cur.font.numGlyphs - 1));
}
function glyphPage() {
  const grid = $("glyphGrid"), f = cur.font, end = Math.min(f.numGlyphs, gShown + PAGE);
  for (let i = gShown; i < end; i++) {
    const b = document.createElement("button");
    b.type = "button"; b.dataset.g = String(i);
    b.setAttribute("aria-pressed", "false");
    b.setAttribute("aria-label", "Glyph " + i);
    b.addEventListener("click", () => pick(i));
    grid.appendChild(b); observer.observe(b);
  }
  gShown = end;
  $("glyphMoreRow").hidden = gShown >= f.numGlyphs;
  $("glyphMore").textContent = "Show " + Math.min(PAGE, f.numGlyphs - gShown) + " more";
}
function drawCell(b) {
  const f = cur.font, g = f.glyphs.get(Number(b.dataset.g));
  const c = document.createElement("canvas"), px = 112;
  c.width = c.height = px;
  const x = c.getContext("2d");
  const k = px * 0.62 / (f.ascender - f.descender);
  const base = px * 0.19 + f.ascender * k;
  const adv = (g.advanceWidth || f.unitsPerEm * 0.5) * k;
  const p = g.getPath((px - adv) / 2, base, f.unitsPerEm * k);
  p.fill = "#ffffff"; p.stroke = null; p.draw(x);
  b.appendChild(c);
  if (g.unicode !== undefined) { b.title = (g.name ? g.name + " · " : "") + "U+" + g.unicode.toString(16).toUpperCase().padStart(4, "0"); }
}
function pick(i) {
  const f = cur.font, g = f.glyphs.get(i);
  document.querySelectorAll("#glyphGrid [aria-pressed='true']").forEach((b) => b.setAttribute("aria-pressed", "false"));
  const btn = document.querySelector(`#glyphGrid [data-g="${i}"]`);
  if (btn) { btn.setAttribute("aria-pressed", "true"); }
  const c = $("glyphBig"), x = c.getContext("2d");
  /* drawn at the size it shows, so the labels stay readable on a phone */
  const dpr = Math.min(2, window.devicePixelRatio || 1), cw = c.clientWidth || 600;
  const W = c.width = Math.round(cw * dpr), H = c.height = Math.round(W * 0.75), u = dpr;
  x.fillStyle = "#000"; x.fillRect(0, 0, W, H);
  const os2 = f.tables.os2 || {};
  const xh = os2.sxHeight || glyphTop(f, "x"), ch = os2.sCapHeight || glyphTop(f, "H");
  const bb = g.getBoundingBox();
  const top = Math.max(f.ascender, isFinite(bb.y2) ? bb.y2 : 0), bot = Math.min(f.descender, isFinite(bb.y1) ? bb.y1 : 0);
  const adv = g.advanceWidth || 0;
  const k = Math.min((H * 0.78) / (top - bot), (W * 0.7) / Math.max(adv, isFinite(bb.x2) ? bb.x2 - Math.min(0, bb.x1) : 1, f.unitsPerEm * 0.3));
  const base = H * 0.11 + top * k, ox = (W - adv * k) / 2;
  const hl = (v, label) => {
    const y = Math.round(base - v * k) + 0.5;
    x.strokeStyle = "rgba(255,255,255,.28)"; x.lineWidth = u; x.beginPath(); x.moveTo(0, y); x.lineTo(W, y); x.stroke();
    x.fillStyle = "#fff"; x.font = `500 ${12.5 * u}px -apple-system, system-ui, sans-serif`; x.textBaseline = "bottom";
    x.fillText(label + "  " + Math.round(v), 9 * u, y - 3 * u);
  };
  hl(0, "Baseline"); hl(f.ascender, "Ascender"); hl(f.descender, "Descender");
  if (xh) { hl(xh, "x-height"); }
  if (ch && Math.abs(ch - f.ascender) > f.unitsPerEm * 0.02) { hl(ch, "Cap height"); }
  x.setLineDash([4 * u, 4 * u]); x.strokeStyle = "rgba(255,255,255,.45)";
  for (const v of [0, adv]) { const vx = Math.round(ox + v * k) + 0.5; x.beginPath(); x.moveTo(vx, 0); x.lineTo(vx, H); x.stroke(); }
  x.setLineDash([]);
  const p = g.getPath(ox, base, f.unitsPerEm * k);
  p.fill = "#ffffff"; p.stroke = null; p.draw(x);
  const uni = (g.unicodes && g.unicodes.length ? g.unicodes : g.unicode !== undefined ? [g.unicode] : [])
    .map((u) => "U+" + u.toString(16).toUpperCase().padStart(4, "0") + " " + String.fromCodePoint(u)).join(", ");
  $("glyphInfo").innerHTML = row("Glyph", "#" + i) + row("Name", g.name || "none") + row("Unicode", uni || "none") +
    row("Advance", Math.round(adv)) + (isFinite(bb.x1) ? row("Bounds", `${Math.round(bb.x1)}, ${Math.round(bb.y1)} to ${Math.round(bb.x2)}, ${Math.round(bb.y2)}`) : "");
}

/* ---------- tester ---------- */
function tester() {
  const t = $("tester");
  t.style.fontFamily = `"${cur.family}", system-ui`;
  t.style.fontSize = $("testSize").value + "px";
  const set = [...document.querySelectorAll("#testFeat [data-f]")].map((b) => `"${b.dataset.f}" ${b.getAttribute("aria-pressed") === "true" ? 1 : 0}`);
  t.style.fontFeatureSettings = set.length ? set.join(", ") : "normal";
  t.style.fontKerning = "normal";
}

/* ---------- convert and subset ---------- */
async function convert(to, sfnt, base, status, btn) {
  const old = btn.textContent;
  if (btn.dataset.busy) { return; } btn.dataset.busy = "1"; btn.textContent = "Working";
  try {
    let out, ext;
    if (to === "woff2") { out = await S.woff2(sfnt); ext = "woff2"; }
    else if (to === "woff") { out = await S.woff(sfnt); ext = "woff"; }
    else { out = sfnt; ext = S.kind(sfnt) === "otf" ? "otf" : "ttf"; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([out], { type: "font/" + ext })); a.download = base + "." + ext; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    status.textContent = `${base}.${ext}, ${size(out.length)}.`;
  } catch (e) {
    console.error(e);
    status.textContent = "That conversion failed: " + (e && e.message ? e.message : "unknown error") + ".";
  }
  delete btn.dataset.busy; btn.textContent = old;
}

async function makeSubset() {
  const btn = $("subGo"), status = $("subStatus");
  const cps = [...new Set(Array.from($("subChars").value.replace(/[\r\n\t]/g, "")).map((c) => c.codePointAt(0)))];
  if (!cps.includes(32)) { cps.push(32); }
  if (btn.dataset.busy) { return; } btn.dataset.busy = "1"; btn.textContent = "Working"; status.textContent = "";
  try {
    sub = await S.subset(cur.sfnt, cps);
    const w2 = await S.woff2(sub);
    const fam = "tl-sub-" + (++faceN), face = new FontFace(fam, sub);
    await face.load(); document.fonts.add(face);
    const cell = (v, l) => `<div class="tl-cell"><b>${v}</b><span>${l}</span></div>`;
    $("subSizes").innerHTML = cell(size(cur.bytes.length), "before, as opened") + cell(size(sub.length), "after, " + (cur.cff ? "OTF" : "TTF")) +
      cell(size(w2.length), "after, WOFF2") + cell(Math.round((1 - w2.length / cur.bytes.length) * 100) + "%", "smaller as WOFF2");
    const proof = $("subProof");
    proof.style.fontFamily = `"${fam}"`;
    proof.textContent = cps.map((c) => String.fromCodePoint(c)).join("").trim().slice(0, 200);
    $("subOut").hidden = false;
  } catch (e) {
    console.error(e);
    status.textContent = "The subset failed: " + (e && e.message ? e.message : "unknown error") + ".";
  }
  delete btn.dataset.busy; btn.textContent = "Make subset";
}

function css() {
  const f = cur.font, os2 = f.tables.os2 || {};
  const fam = (name(f, "preferredFamily") || name(f, "fontFamily") || "My Font").replace(/"/g, "");
  const style = (os2.fsSelection & 1) || /italic|oblique/i.test(name(f, "fontSubfamily")) ? "italic" : "normal";
  const wAxis = f.tables.fvar && f.tables.fvar.axes.find((a) => a.tag === "wght");
  const weight = wAxis ? `${wAxis.minValue} ${wAxis.maxValue}` : String(os2.usWeightClass || 400);
  $("cssOut").textContent = `@font-face {
  font-family: "${fam}";
  src: url("${cur.base}.woff2") format("woff2");
  font-weight: ${weight};
  font-style: ${style};
  font-display: swap;
}`;
}
