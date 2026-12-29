/* Type Lab: the page. Effects, Fancy text and Compare live here; the Font
   file tab is its own module, fetched the first time the tab opens. Fonts
   and their loading are in fonts.js. */
import { EFFECTS, render, svgOf, svgPixel } from "./effects.js";
import { STYLES, zalgo } from "./fancy.js";
import * as F from "./fonts.js";

const $ = (id) => document.getElementById(id);
const fine = window.matchMedia("(hover: hover) and (pointer: fine)");

/* ---------- tabs ---------- */
const TABS = ["fx", "fancy", "file", "cmp"];
const HASH = { fx: "", fancy: "fancy", file: "font-file", cmp: "compare" };
const opened = new Set();
function show(name, push) {
  for (const t of TABS) {
    const on = t === name;
    $("tab-" + t).setAttribute("aria-selected", on ? "true" : "false");
    $("tab-" + t).tabIndex = on ? 0 : -1;
    $("pane-" + t).hidden = !on;
  }
  if (name !== "fx") { sheet(false); }
  if (push) { history.replaceState(null, "", HASH[name] ? "#" + HASH[name] : location.pathname + location.search); }
  if (!opened.has(name)) {
    opened.add(name);
    if (name === "fancy") { fancy(); }
    if (name === "cmp") { compare(); }
    if (name === "file") { import("./fontfile.js").then((m) => m.init()); }
  }
  if (name === "fx") { schedule(); list && list.paint(); }
  if (name === "cmp" && cmp) { cmp.paint(); }
}
for (const t of TABS) {
  $("tab-" + t).addEventListener("click", () => show(t, true));
  $("tab-" + t).addEventListener("keydown", (e) => {
    const i = TABS.indexOf(t), d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) { return; }
    const n = TABS[(i + d + TABS.length) % TABS.length];
    show(n, true); $("tab-" + n).focus();
  });
}

/* ---------- Effects state ---------- */
const st = {
  text: $("fxText").value, font: "pacifico", weight: 400, italic: false, size: 140, align: "center", fx: "neon",
  p: {}, bg: { type: "none", a: "#14051f", b: "#3a0d4f", angle: 160 }, seed: 1,
  fontTouched: false, weightTouched: false
};
for (const [k, fx] of Object.entries(EFFECTS)) {
  st.p[k] = {};
  for (const c of fx.params) { if (c.type !== "seed") { st.p[k][c.k] = c.v; } }
}
st.weight = F.defaultWeight(F.font(st.font), st.fx);

/* what the canvas shows: the committed font, or the one being looked at */
let peek = null;
const shown = () => peek || { f: F.font(st.font), w: st.weight, i: st.italic };
const rowWeight = (f) => (f.id === st.font ? st.weight : F.defaultWeight(f, st.fx));

/* ---------- the canvas ---------- */
const opts = (face) => ({
  text: st.text.replace(/\s+$/, "") || " ", family: F.familyOf(face.f, face.w, face.i), size: st.size,
  align: st.align, fx: st.fx, p: st.p[st.fx], bg: st.bg, seed: st.seed
});

let busy = false, again = false, raf = 0, lastCost = 0, lastEnd = 0, slowT = 0;
function schedule() {
  if (raf) { return; }
  raf = requestAnimationFrame(() => { raf = 0; draw(); });
}
/* One hover draws at once. Moving through the list quickly: when the last
   picture took a while and was only just drawn, wait until as long again
   has passed, so a slow effect draws the font the movement stops on rather
   than every font passed over. */
function schedulePeek() {
  clearTimeout(slowT);
  const gap = performance.now() - lastEnd;
  if (lastCost > 40 && gap < lastCost * 1.5) { slowT = setTimeout(schedule, Math.min(260, lastCost * 1.5 - gap)); } else { schedule(); }
}
async function draw() {
  if ($("pane-fx").hidden) { return; }
  if (busy) { again = true; return; }
  const face = shown();
  if (!face.f) { return; }
  if (!F.isReady(face.f, face.w, face.i)) {
    /* not loaded yet: keep the last picture, draw again once it arrives */
    F.load(face.f, face.w, face.i, false).then(() => {
      const now = shown();
      if (now.f === face.f && now.w === face.w && now.i === face.i) { schedule(); }
    }, () => {
      if (!peek) { status("That font could not be loaded."); }
    });
    return;
  }
  busy = true;
  const t0 = performance.now();
  try {
    const scale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const c = render(opts(face), scale);
    c.style.width = Math.round(c.width / scale) + "px";
    c.setAttribute("role", "img"); c.setAttribute("aria-label", st.text);
    $("stage").replaceChildren(c);
  } catch (e) {
    console.error(e);
  }
  lastEnd = performance.now(); lastCost = lastEnd - t0;
  $("stage").dataset.cost = String(Math.round(lastCost));
  $("stage").dataset.face = F.faceKey(face.f, face.w, face.i);
  busy = false;
  if (again) { again = false; schedule(); }
}

let stT = 0;
function status(msg) {
  $("fxStatus").textContent = msg;
  clearTimeout(stT); stT = setTimeout(() => { $("fxStatus").textContent = ""; }, 3500);
}
const fileName = (ext) => (st.text.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "type-lab") + "." + ext;
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const committed = () => ({ f: F.font(st.font), w: st.weight, i: st.italic });
async function png() {
  const face = committed();
  await F.load(face.f, face.w, face.i, false);
  const c = render(opts(face), 2);
  return new Promise((ok) => c.toBlob(ok, "image/png"));
}

$("savePng").addEventListener("click", async (e) => {
  const b = e.currentTarget, old = b.textContent;
  if (b.dataset.busy) { return; } b.dataset.busy = "1"; b.textContent = "Working";
  try { download(await png(), fileName("png")); } catch (err) { status("That image could not be made."); }
  delete b.dataset.busy; b.textContent = old;
});
$("copyPng").addEventListener("click", () => {
  if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) { status("This browser cannot copy images. Save the PNG instead."); return; }
  /* Safari wants the ClipboardItem made inside the click, with the blob still a promise */
  navigator.clipboard.write([new ClipboardItem({ "image/png": png() })])
    .then(() => status("Copied."), () => status("The copy was refused. Save the PNG instead."));
});

/* the font file behind a face, for SVG: unpacked from WOFF2 and read by opentype.js */
const parsed = new Map();
async function fontObject(face) {
  const key = F.faceKey(face.f, face.w, face.i);
  if (!parsed.has(key)) {
    parsed.set(key, (async () => {
      const S = await import("./sfnt.js");
      const sfnt = await S.toSfnt(await F.bytesOf(face.f, face.w, face.i));
      const ot = await S.opentype();
      return ot.parse(sfnt.buffer.slice(sfnt.byteOffset, sfnt.byteOffset + sfnt.byteLength));
    })());
    parsed.get(key).catch(() => parsed.delete(key));
  }
  return parsed.get(key);
}
$("saveSvg").addEventListener("click", async (e) => {
  const b = e.currentTarget, old = b.textContent;
  if (b.dataset.busy) { return; } b.dataset.busy = "1"; b.textContent = "Working";
  try {
    const face = committed();
    await F.load(face.f, face.w, face.i, false);
    const svg = st.fx === "pixel" ? svgPixel(opts(face)) : svgOf(opts(face), await fontObject(face));
    download(new Blob([svg], { type: "image/svg+xml" }), fileName("svg"));
  } catch (err) {
    console.error(err);
    status("This font could not be read as outlines, so there is no SVG for it.");
  }
  delete b.dataset.busy; b.textContent = old;
});

/* ---------- effect controls ---------- */
function pills(host, cur, on) {
  host.querySelectorAll("[data-v]").forEach((b) => {
    b.setAttribute("aria-pressed", b.dataset.v === cur ? "true" : "false");
    b.onclick = () => {
      host.querySelectorAll("[data-v]").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
      on(b.dataset.v);
    };
  });
}

function effectList() {
  const host = $("fxList");
  host.innerHTML = Object.entries(EFFECTS).map(([k, fx]) => `<button class="btn" type="button" data-v="${k}">${fx.name}</button>`).join("");
  pills(host, st.fx, (v) => {
    st.fx = v;
    if (!st.fontTouched) { st.font = EFFECTS[v].font; }
    if (!st.weightTouched) { st.weight = F.defaultWeight(F.font(st.font), v); }
    params(); fontChanged(); schedule();
    /* row samples follow the weight each effect would use */
    list.refresh();
  });
}

function params() {
  const fx = EFFECTS[st.fx], p = st.p[st.fx], host = $("fxParams");
  host.innerHTML = "";
  for (const c of fx.params) {
    const d = document.createElement("div"), id = "fxp-" + c.k;
    if (c.type === "color") {
      d.innerHTML = `<label class="t-label" for="${id}">${c.label}</label><input class="tl-col" type="color" id="${id}" value="${p[c.k]}">`;
      d.querySelector("input").addEventListener("input", (e) => { p[c.k] = e.target.value; schedule(); });
    } else if (c.type === "range") {
      d.innerHTML = `<label class="t-label" for="${id}">${c.label}</label><input class="t-field" type="range" id="${id}" min="${c.min ?? 0}" max="${c.max ?? 100}" value="${p[c.k]}">`;
      d.querySelector("input").addEventListener("input", (e) => { p[c.k] = Number(e.target.value); schedule(); });
    } else if (c.type === "choice") {
      d.innerHTML = `<span class="t-label">${c.label}</span><div class="tl-pills" role="group" aria-label="${c.label}">` +
        c.opts.map(([v, n]) => `<button class="btn" type="button" data-v="${v}">${n}</button>`).join("") + "</div>";
      pills(d.querySelector(".tl-pills"), p[c.k], (v) => { p[c.k] = v; schedule(); });
    } else if (c.type === "seed") {
      d.innerHTML = `<span class="t-label">${c.label}</span><button class="btn" type="button" id="${id}">Shuffle</button>`;
      d.querySelector("button").addEventListener("click", () => { st.seed = 1 + Math.floor(Math.random() * 1e9); schedule(); });
    }
    host.appendChild(d);
  }
  $("saveSvg").hidden = !(fx.svg || st.fx === "pixel");
  /* the site's colour picker upgrades inputs it finds; these are new */
  if (window.rescanPickers) { window.rescanPickers(); }
}

$("fxText").addEventListener("input", (e) => {
  st.text = e.target.value; schedule();
  if (rowMode === "text") { list.refresh(); }
});
$("fxSize").addEventListener("input", (e) => { st.size = Number(e.target.value); schedule(); });
pills($("fxAlign"), st.align, (v) => { st.align = v; schedule(); });
pills($("bgType"), st.bg.type, (v) => {
  st.bg.type = v;
  $("bgCtls").hidden = v === "none";
  $("bgBWrap").hidden = $("bgAngWrap").hidden = v !== "gradient";
  schedule();
});
$("bgA").addEventListener("input", (e) => { st.bg.a = e.target.value; schedule(); });
$("bgB").addEventListener("input", (e) => { st.bg.b = e.target.value; schedule(); });
$("bgAng").addEventListener("input", (e) => { st.bg.angle = Number(e.target.value); schedule(); });

/* ---------- the font browser ---------- */
let cat = "logo", rowMode = "name", list = null;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const sampleText = (f) => (rowMode === "text" ? (st.text.split("\n").find((l) => l.trim()) || f.family).slice(0, 60) : f.family);
const rowLabel = (f) => (rowMode === "text" ? f.family + " · " : "") + (f.pick ? "Pick · " : "") + f.kind +
  (f.weights && f.weights.length > 1 && !F.cdnDown ? " · " + f.weights.length + " weights" : "");

/* rows wait a moment in view before loading, so a fast scroll past a few
   hundred fonts does not fetch every one of them */
const inView = new Set();
function seen(el, on) {
  if (!on) { inView.delete(el); return; }
  inView.add(el);
  setTimeout(() => { if (inView.has(el)) { want(el); } }, 110);
}
function want(el) {
  const f = F.font(el.dataset.id);
  if (!f) { return; }
  const w = Number(el.dataset.w), key = el.dataset.key;
  if (F.isReady(f, w, false)) { setFace(el, f, w); return; }
  F.load(f, w, false, true, () => el.isConnected && inView.has(el) && el.dataset.key === key)
    .then(() => { if (el.dataset.key === key) { setFace(el, f, w); } }, () => {});
}
function setFace(el, f, w) { el.querySelector("b").style.fontFamily = `"${F.familyOf(f, w, false)}", var(--font, system-ui)`; }

function makeRow(f) {
  const el = document.createElement("div");
  el.className = "tl-frow"; el.setAttribute("role", "option");
  el.innerHTML = "<span></span><b></b>";
  fillRow(el, f);
  return el;
}
function fillRow(el, f) {
  const w = rowWeight(f);
  el.dataset.id = f.id; el.dataset.w = String(w); el.dataset.key = F.faceKey(f, w, false);
  el.querySelector("span").textContent = rowLabel(f);
  const b = el.querySelector("b");
  b.textContent = sampleText(f);
  b.style.fontFamily = F.isReady(f, w, false) ? `"${F.familyOf(f, w, false)}", system-ui` : "";
  if (inView.has(el)) { want(el); }
}

function refilter(keepScroll) {
  const items = F.filter(cat, $("fpSearch").value);
  list.set(items);
  if (!keepScroll) { $("fpList").scrollTop = 0; }
  list.setActive(items.findIndex((f) => f.id === st.font), false);
  $("fpCount").textContent = items.length.toLocaleString("en-GB") + (items.length === 1 ? " font" : " fonts");
}

function setPeek(f) {
  if (!f) { peek = null; schedule(); return; }
  peek = { f, w: rowWeight(f), i: f.id === st.font ? st.italic : false };
  schedulePeek();
}
function commit(f) {
  if (!f) { return; }
  if (f.id !== st.font) { st.weightTouched = false; }
  st.font = f.id; st.fontTouched = true;
  st.weight = st.weightTouched ? F.fitWeight(f, st.weight) : F.defaultWeight(f, st.fx);
  if (!f.italic) { st.italic = false; }
  peek = null;
  fontChanged(); schedule();
}
function fontChanged() {
  const f = F.font(st.font);
  $("fontNow").textContent = f.family + (f.weights && f.weights.length > 1 ? " " + st.weight : "") + (st.italic ? " italic" : "");
  $("fontOpen").textContent = $("fontNow").textContent;
  /* weights the font has, and italic if it has one */
  /* with the CDN gone a Pick has only the weight bundled with the site */
  const ws = f.weights && f.weights.length > 1 && !F.cdnDown ? f.weights : [];
  const ital = f.italic && !F.cdnDown;
  $("fpWeightWrap").hidden = !ws.length && !ital;
  $("fpWeights").innerHTML = ws.map((w) => `<button class="btn" type="button" data-v="${w}" aria-pressed="${w === st.weight}">${w}</button>`).join("") +
    (ital ? `<button class="btn" type="button" data-italic aria-pressed="${st.italic}">Italic</button>` : "");
  if (list) {
    const i = list.items.indexOf(f);
    list.setActive(i, false);
    list.refresh();
  }
}
$("fpWeights").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) { return; }
  if (b.hasAttribute("data-italic")) { st.italic = !st.italic; } else { st.weight = Number(b.dataset.v); st.weightTouched = true; }
  fontChanged(); schedule();
});

function browser() {
  list = new F.VList($("fpList"), {
    rowHeight: 64, idPrefix: "fr-",
    make: (f) => makeRow(f),
    update: (el, f) => fillRow(el, f),
    seen
  });
  F.protect(() => new Set([F.faceKey(F.font(st.font), st.weight, st.italic), ...(peek ? [F.faceKey(peek.f, peek.w, peek.i)] : [])]));
  $("fpCats").innerHTML = F.FX_CATS.map(([v, n]) => `<button class="btn" type="button" data-v="${v}">${n}</button>`).join("");
  pills($("fpCats"), cat, (v) => { cat = v; refilter(); });
  let t = 0;
  $("fpSearch").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => refilter(), 90); });
  $("fpSearch").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); $("fpList").focus(); move(list.active < 0 ? 0 : 1, list.active < 0); }
    if (e.key === "Enter" && list.items.length) { e.preventDefault(); commit(list.items[Math.max(0, list.active)]); }
  });
  pills($("fpMode"), rowMode, (v) => { rowMode = v; list.refresh(); });
  const host = $("fpList");
  host.addEventListener("pointerover", (e) => {
    if (!fine.matches) { return; }
    const r = e.target.closest(".tl-frow");
    if (r) { setPeek(F.font(r.dataset.id)); }
  });
  host.addEventListener("pointerleave", () => { if (fine.matches && peek) { setPeek(null); } });
  host.addEventListener("click", (e) => {
    const r = e.target.closest(".tl-frow");
    if (!r) { return; }
    list.setActive(Number(r.dataset.i), false);
    commit(F.font(r.dataset.id));
  });
  host.addEventListener("keydown", (e) => {
    const n = list.items.length;
    if (!n) { return; }
    const page = Math.max(1, Math.floor(host.clientHeight / list.h) - 1);
    const d = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page }[e.key];
    if (d) { e.preventDefault(); move(d); return; }
    if (e.key === "Home") { e.preventDefault(); move(-n); }
    if (e.key === "End") { e.preventDefault(); move(n); }
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (list.active >= 0) { commit(list.items[list.active]); } }
    if (e.key === "Escape") { setPeek(null); list.setActive(list.items.findIndex((f) => f.id === st.font), true); }
  });
  host.addEventListener("blur", () => { if (peek) { setPeek(null); } });
  $("fpRandom").addEventListener("click", () => {
    if (!list.items.length) { return; }
    const i = Math.floor(Math.random() * list.items.length);
    list.setActive(i, true);
    const y = i * list.h - (host.clientHeight - list.h) / 2;
    host.scrollTop = Math.max(0, y);
    commit(list.items[i]);
  });
  refilter();
}
function move(d, abs) {
  const n = list.items.length;
  const i = abs ? 0 : Math.max(0, Math.min(n - 1, (list.active < 0 ? 0 : list.active) + d));
  list.setActive(i, true);
  $("fpList").setAttribute("aria-activedescendant", "fr-" + i);
  setPeek(list.items[i]);
}

/* on a phone the browser is a sheet over the bottom of the screen, with the
   picture still in view above it */
const narrow = window.matchMedia("(max-width: 760px)");
function sheet(open) {
  const p = $("fontPanel");
  if (!narrow.matches) { p.classList.remove("open"); return; }
  p.classList.toggle("open", open);
  document.documentElement.classList.toggle("tl-sheet-on", open);
  if (open) {
    $("pane-fx").querySelector(".tl-view").scrollIntoView({ block: "start", behavior: "instant" });
    list.paint();
  } else { peek = null; }
}
$("fontOpen").addEventListener("click", () => sheet(true));
$("fontDone").addEventListener("click", () => sheet(false));
narrow.addEventListener("change", () => sheet(false));

/* your own font, from a file */
let ownN = 0;
$("ownBtn").addEventListener("click", () => $("ownFont").click());
$("ownFont").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) { return; }
  const bytes = await file.arrayBuffer();
  const f = F.addYours({ id: "own-" + (++ownN), family: file.name.replace(/\.(ttf|otf|woff2?)$/i, ""), kind: "Yours", weights: [400], bytes, cdn: false });
  try { await F.load(f, 400, false, false); } catch (err) {
    F.dropYours(f.id); status("That file is not a font this browser can use."); return;
  }
  if (!["all", "picks", "logo"].includes(cat)) { cat = "logo"; pills($("fpCats"), cat, (v) => { cat = v; refilter(); }); }
  refilter(); commit(f);
});

/* the CDN gone: say so once, and carry on with the Picks */
F.onCdnDown(() => {
  const msg = "The font library cannot be reached, so only the Picks are listed.";
  $("fpMsg").textContent = msg; $("fpMsg").hidden = false;
  if ($("cmpMsg")) { $("cmpMsg").textContent = msg; $("cmpMsg").hidden = false; }
  const f = F.font(st.font);
  if (f && f.cdn && !f.pick) { st.font = EFFECTS[st.fx].font; st.weight = F.defaultWeight(F.font(st.font), st.fx); st.italic = false; peek = null; }
  else if (f && f.pick && st.weight !== f.pick) { st.weight = f.pick; st.italic = false; }
  refilter(); fontChanged(); schedule();
  if (cmp) { cmpFilter(); }
});

/* ---------- Fancy text ---------- */
function rowsHtml(list) {
  return list.map(([name], i) => `<button class="tl-row" type="button" data-i="${i}"><span>${name}</span><b></b></button>`).join("");
}
function fillRows(host, list) {
  if (host.children.length !== list.length) { host.innerHTML = rowsHtml(list); }
  list.forEach(([, text], i) => { host.children[i].querySelector("b").textContent = text; });
}
function copyRow(e) {
  const b = e.target.closest(".tl-row");
  if (!b) { return; }
  const text = b.querySelector("b").textContent;
  const done = () => { b.classList.add("done"); setTimeout(() => b.classList.remove("done"), 1200); };
  if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(done, done); }
  else {
    const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (err) { /* nothing to do */ }
    ta.remove(); done();
  }
}
function fancy() {
  const run = () => {
    const s = $("fancyIn").value;
    fillRows($("fancyOut"), STYLES.map(([n, f]) => [n, f(s)]));
    fillRows($("zalgoOut"), [["Zalgo", zalgo(s, Number($("zalgoAmt").value))]]);
  };
  $("fancyIn").addEventListener("input", run);
  $("zalgoAmt").addEventListener("input", run);
  $("fancyOut").addEventListener("click", copyRow);
  $("zalgoOut").addEventListener("click", copyRow);
  run();
}

/* ---------- Compare: the same catalogue, every font in one list ---------- */
let cmp = null, cmpCat = "all";
const cmpH = () => Math.round(Number($("cmpSize").value) * 1.3 + 40);
const cmpInView = new Set();
function cmpMake(f) {
  const el = document.createElement("button");
  el.type = "button"; el.className = "tl-crow";
  el.innerHTML = "<span></span><i></i>";
  cmpFill(el, f);
  return el;
}
function cmpFill(el, f) {
  const w = F.regular(f);
  el.dataset.id = f.id; el.dataset.w = String(w); el.dataset.key = F.faceKey(f, w, false);
  el.querySelector("span").textContent = f.family + " · " + (f.pick ? "Pick · " : "") + f.kind;
  const i = el.querySelector("i");
  i.textContent = $("cmpText").value || f.family;
  i.style.fontSize = $("cmpSize").value + "px";
  i.style.color = $("cmpCol").value;
  i.style.fontFamily = F.isReady(f, w, false) ? `"${F.familyOf(f, w, false)}", system-ui` : "";
  if (cmpInView.has(el)) { cmpWant(el); }
}
function cmpWant(el) {
  const f = F.font(el.dataset.id), w = Number(el.dataset.w), key = el.dataset.key;
  if (!f) { return; }
  const set = () => { el.querySelector("i").style.fontFamily = `"${F.familyOf(f, w, false)}", system-ui`; };
  if (F.isReady(f, w, false)) { set(); return; }
  F.load(f, w, false, true, () => el.isConnected && cmpInView.has(el) && el.dataset.key === key).then(() => { if (el.dataset.key === key) { set(); } }, () => {});
}
function cmpFilter() {
  const items = F.filter(cmpCat, $("cmpSearch").value);
  cmp.set(items); $("cmpList").scrollTop = 0;
  $("cmpCount").textContent = items.length.toLocaleString("en-GB") + (items.length === 1 ? " font" : " fonts");
}
function compare() {
  cmp = new F.VList($("cmpList"), {
    rowHeight: cmpH(),
    make: (f) => cmpMake(f),
    update: (el, f) => cmpFill(el, f),
    seen: (el, on) => {
      if (!on) { cmpInView.delete(el); return; }
      cmpInView.add(el);
      setTimeout(() => { if (cmpInView.has(el)) { cmpWant(el); } }, 110);
    }
  });
  $("cmpCats").innerHTML = F.CATS.map(([v, n]) => `<button class="btn" type="button" data-v="${v}">${n}</button>`).join("");
  pills($("cmpCats"), cmpCat, (v) => { cmpCat = v; cmpFilter(); });
  let t = 0;
  $("cmpSearch").addEventListener("input", () => { clearTimeout(t); t = setTimeout(cmpFilter, 90); });
  $("cmpText").addEventListener("input", () => cmp.refresh());
  $("cmpCol").addEventListener("input", () => cmp.refresh());
  $("cmpSize").addEventListener("input", () => cmp.setRowHeight(cmpH()));
  $("cmpList").addEventListener("click", (e) => {
    const b = e.target.closest(".tl-crow");
    if (b) { useFrom(F.font(b.dataset.id)); }
  });
  $("localList").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-local]");
    if (!b) { return; }
    const fd = localFonts[Number(b.dataset.local)], id = "local-" + fd.postscriptName;
    const f = F.font(id) || F.addYours({ id, family: fd.fullName, kind: "Installed", weights: [400], local: fd.postscriptName, data: fd, cdn: false });
    useFrom(f);
  });
  if ("queryLocalFonts" in window) { $("localRow").hidden = false; }
  cmpFilter();
}
function useFrom(f) {
  if (!f) { return; }
  commit(f);
  if (!F.filter(cat, $("fpSearch").value).includes(f)) {
    cat = F.filter("logo", "").includes(f) ? "logo" : "all"; $("fpSearch").value = "";
    pills($("fpCats"), cat, (v) => { cat = v; refilter(); });
  }
  refilter();
  const i = list.items.indexOf(f);
  if (i >= 0) { list.setActive(i, true); $("fpList").scrollTop = Math.max(0, i * list.h - 120); }
  show("fx", true);
  window.scrollTo({ top: 0 });
}
let localFonts = [];
$("localBtn").addEventListener("click", async () => {
  let got;
  try { got = await window.queryLocalFonts(); } catch (e) { return; }
  /* one row per family: the regular face where there is one */
  const fam = new Map();
  for (const fd of got) {
    const cur = fam.get(fd.family);
    if (!cur || /^(regular|book|roman|normal)$/i.test(fd.style)) { fam.set(fd.family, fd); }
  }
  localFonts = [...fam.values()].sort((x, y) => x.family.localeCompare(y.family));
  const host = $("localList");
  host.innerHTML = "";
  localFonts.forEach((fd, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "tl-crow tl-static"; b.dataset.local = String(i);
    b.innerHTML = "<span></span><i></i>";
    b.querySelector("span").textContent = fd.family;
    const it = b.querySelector("i");
    it.textContent = $("cmpText").value || fd.family;
    it.style.fontFamily = `"${fd.family.replace(/"/g, "")}", system-ui`;
    it.style.fontSize = $("cmpSize").value + "px"; it.style.color = $("cmpCol").value;
    host.appendChild(b);
  });
  $("localTitle").textContent = localFonts.length + " installed families";
  $("localPanel").hidden = false;
});

/* ---------- start ---------- */
effectList();
params();
browser();
fontChanged();
$("fxSize").value = st.size;
const start = Object.keys(HASH).find((k) => HASH[k] && location.hash === "#" + HASH[k]) || "fx";
show(start, false);
F.loadCatalogue().then(() => {
  $("fpSearch").placeholder = $("cmpSearch").placeholder = "Search " + F.all.length.toLocaleString("en-GB") + " fonts";
  refilter(true);
  if (cmp) { cmpFilter(); }
}, () => {
  $("fpMsg").textContent = "The full font list did not load, so only the Picks are listed.";
  $("fpMsg").hidden = false;
});
window.addEventListener("resize", schedule);
/* for the tests: what the canvas is showing and how long it took */
window.__tl = { st, F, get list() { return list; }, get cmp() { return cmp; } };
