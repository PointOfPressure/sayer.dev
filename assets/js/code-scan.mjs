/* The scan panel on QR Code and Barcode Generator: reads codes from the
   camera, an opened image, a dropped one or a pasted one. ZXing-C++ does the
   reading (assets/js/vendor/zxing, zxing-wasm, MIT); this file is only the
   panel round it. A page puts <div class="t-panel" data-code-scan></div>
   where the panel goes and loads this as a module. Each code read is also
   sent as a "codescan" event on that element, detail { text, format }. */
import { prepareZXingModule, readBarcodes, formatToLabel } from "/assets/js/vendor/zxing/reader/index.js";

prepareZXingModule({
  overrides: { locateFile: (path, prefix) => path.endsWith(".wasm") ? "/assets/js/vendor/zxing/" + path : prefix + path }
});

const host = document.querySelector("[data-code-scan]");
const OPTS = { tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 16 };
/* the camera is read a little smaller than it films: plenty for a code that
   fills a fair part of the picture, and quick enough to keep up */
const CAM_W = 960;

if (host) {
  host.classList.add("cs");
  host.innerHTML =
    '<span class="t-label">Scan</span>' +
    '<div class="t-row">' +
      '<button class="btn btn-primary" type="button" data-cs="cam">Use camera</button>' +
      '<button class="btn" type="button" data-cs="pick">Open image</button>' +
      '<input type="file" accept="image/*" data-cs="file" hidden />' +
      '<span class="cs-hint">or drop or paste one here</span>' +
    "</div>" +
    '<p class="t-err cs-err" data-cs="err"></p>' +
    '<div class="cs-view" data-cs="view" hidden><canvas data-cs="canvas"></canvas></div>' +
    '<div class="cs-list" data-cs="list"></div>';
  const style = document.createElement("style");
  style.textContent = `
    .cs-hint { font-size: 14px; }
    .cs-err:empty { display: none; }
    .cs-err { margin: 12px 0 0; }
    .cs.over { box-shadow: inset 0 0 0 2px rgba(255,255,255,.5); }
    .cs-view { margin-top: 14px; border-radius: 16px; overflow: hidden; background: #000; display: flex; justify-content: center; }
    .cs-view canvas { display: block; max-width: 100%; max-height: min(62vh, 460px); height: auto; }
    .cs-list { display: grid; gap: 8px; }
    .cs-list:not(:empty) { margin-top: 14px; }
    .cs-hit { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px 10px 14px; border-radius: 14px; background: rgba(255,255,255,.06); }
    .cs-fmt { flex: none; padding: 3px 10px; border-radius: 999px; background: rgba(255,255,255,.12); font-size: 12.5px; font-weight: 600; }
    .cs-text { flex: 1 1 200px; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13.5px; overflow-wrap: anywhere; white-space: pre-wrap; }
    .cs-acts { display: flex; gap: 6px; flex: none; }
    .cs-acts a { text-decoration: none; }
    .cs-new { animation: cs-in .5s var(--ease); }
    @keyframes cs-in { from { background: rgba(255,255,255,.18); } }
  `;
  document.head.appendChild(style);

  const $ = k => host.querySelector('[data-cs="' + k + '"]');
  const camBtn = $("cam"), fileIn = $("file"), errEl = $("err"), view = $("view"), canvas = $("canvas"), list = $("list");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const seen = new Map();
  let stream = null, video = null, boxes = [], boxesAt = 0;

  const say = msg => { errEl.textContent = msg || ""; };
  const label = f => { try { return formatToLabel(f) || f; } catch (e) { return f; } };

  /* one row per distinct code; seeing it again brings it back to the top */
  function add(r) {
    /* a page that wants the codes themselves listens for this on the panel */
    host.dispatchEvent(new CustomEvent("codescan", { detail: { text: r.text, format: r.format } }));
    const k = r.format + "\u0000" + r.text;
    let row = seen.get(k);
    if (!row) {
      row = document.createElement("div");
      row.className = "cs-hit";
      const fmt = document.createElement("span"); fmt.className = "cs-fmt"; fmt.textContent = label(r.format);
      const text = document.createElement("span"); text.className = "cs-text"; text.textContent = r.text || "(no text)";
      const acts = document.createElement("span"); acts.className = "cs-acts";
      const copy = document.createElement("button"); copy.type = "button"; copy.className = "t-copy"; copy.textContent = "Copy";
      window.Tool ? window.Tool.copy(copy, r.text) : copy.addEventListener("click", () => navigator.clipboard.writeText(r.text));
      acts.appendChild(copy);
      if (/^https?:\/\/\S+$/i.test(r.text.trim())) {
        const a = document.createElement("a"); a.className = "t-copy"; a.textContent = "Open";
        a.href = r.text.trim(); a.target = "_blank"; a.rel = "noopener noreferrer";
        acts.appendChild(a);
      }
      row.append(fmt, text, acts);
      seen.set(k, row);
    } else if (row === list.firstChild) { return; }
    row.classList.remove("cs-new"); void row.offsetWidth; row.classList.add("cs-new");
    list.prepend(row);
  }

  function drawBoxes(rs, s) {
    ctx.lineWidth = Math.max(3, canvas.width / 220);
    ctx.strokeStyle = "#30d158";
    for (const r of rs) {
      const p = r.position;
      ctx.beginPath();
      [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].forEach((pt, i) => ctx[i ? "lineTo" : "moveTo"](pt.x * s, pt.y * s));
      ctx.closePath(); ctx.stroke();
    }
  }

  /* ---------- a still image ---------- */
  async function still(blob) {
    stop();
    say("");
    let img;
    try { img = await createImageBitmap(blob); } catch (e) { say("That file is not an image it can open."); return; }
    const s = Math.min(1, 1600 / Math.max(img.width, img.height));
    canvas.width = Math.round(img.width * s); canvas.height = Math.round(img.height * s);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    view.hidden = false;
    let rs = [];
    try { rs = (await readBarcodes(blob, OPTS)).filter(r => r.isValid); }
    catch (e) { say("The reader failed to load. Reload the page and try again."); return; }
    drawBoxes(rs, s);
    if (!rs.length) { say("No code found in that image."); return; }
    rs.reverse().forEach(add);
  }

  $("pick").addEventListener("click", () => fileIn.click());
  fileIn.addEventListener("change", () => { if (fileIn.files[0]) { still(fileIn.files[0]); } fileIn.value = ""; });
  host.addEventListener("dragover", e => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); host.classList.add("over"); } });
  host.addEventListener("dragleave", e => { if (!host.contains(e.relatedTarget)) { host.classList.remove("over"); } });
  host.addEventListener("drop", e => {
    e.preventDefault(); host.classList.remove("over");
    const f = [...e.dataTransfer.files].find(f => f.type.startsWith("image/"));
    if (f) { still(f); }
  });
  /* a paste anywhere on the page, unless it is going into a field */
  document.addEventListener("paste", e => {
    if (e.target.closest && e.target.closest("input, textarea, [contenteditable]")) { return; }
    const item = [...(e.clipboardData ? e.clipboardData.items : [])].find(i => i.type.startsWith("image/"));
    if (item) { e.preventDefault(); still(item.getAsFile()); }
  });

  /* ---------- the camera ---------- */
  async function start() {
    say("");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say("This browser has no camera access here."); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false
      });
    } catch (e) {
      stream = null;
      say(e && e.name === "NotAllowedError" ? "The camera is blocked. Allow it in the site settings, then try again."
        : e && e.name === "NotFoundError" ? "No camera found." : "The camera would not start.");
      return;
    }
    video = document.createElement("video");
    video.muted = true; video.playsInline = true; video.setAttribute("playsinline", "");
    video.srcObject = stream;
    try { await video.play(); } catch (e) {}
    camBtn.textContent = "Stop camera";
    view.hidden = false;
    paint();
    read();
  }

  function stop() {
    if (!stream) { return; }
    stream.getTracks().forEach(t => t.stop());
    stream = null; video = null; boxes = [];
    view.hidden = true;
    camBtn.textContent = "Use camera";
  }

  function paint() {
    if (!stream || !video) { return; }
    const w = video.videoWidth, h = video.videoHeight;
    if (w) {
      const s = Math.min(1, CAM_W / w);
      const cw = Math.round(w * s), ch = Math.round(h * s);
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      ctx.drawImage(video, 0, 0, cw, ch);
      if (performance.now() - boxesAt < 600) { drawBoxes(boxes, 1); }
    }
    requestAnimationFrame(paint);
  }

  /* one frame at a time: the next is taken only once the last is read */
  async function read() {
    if (!stream) { return; }
    if (canvas.width && video && video.videoWidth) {
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const rs = (await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), { ...OPTS, tryRotate: false, tryDownscale: false, maxNumberOfSymbols: 4 }))
          .filter(r => r.isValid);
        if (rs.length) { boxes = rs; boxesAt = performance.now(); rs.forEach(add); }
      } catch (e) { stop(); say("The reader failed to load. Reload the page and try again."); return; }
    }
    setTimeout(read, 90);
  }

  camBtn.addEventListener("click", () => { stream ? stop() : start(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { stop(); } });
  window.addEventListener("pagehide", stop);
}
