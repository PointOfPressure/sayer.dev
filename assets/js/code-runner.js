/* The shell of /code-runner/: the editor, the file strip, the console, the
   pane, the runtimes in their workers, projects, share links and zips.

   The languages themselves are the table the page defines (window.CR_LANGS);
   this file never names one. Two kinds of run come out of that table: a
   worker run, where the language's own run() executes in
   assets/js/code-runner-worker.js and prints back here; and a page run, for
   HTML, CSS and the JavaScript family when the code wants a document, where
   the project is compiled (in the worker, for TypeScript and CoffeeScript)
   and then loaded into the pane's sandboxed frame.

   The pane is one iframe with sandbox="allow-scripts" and a Content Security
   Policy that permits scripts and styles inline, the libraries from this
   site, and no connection anywhere: no fetch, no XHR, no WebSocket, no image
   from elsewhere. In gallery mode it draws what a worker run sends up, a PNG
   from matplotlib, an SVG or PPM a program printed, a turtle path; in page
   mode it is the program's document. Nothing a program does in there can
   reach this page except by postMessage, which carries console text. */
(function () {
  "use strict";

  var LANGS = window.CR_LANGS || [];
  var JSLIBS = window.CR_JSLIBS || { dir: "", list: [] };
  var byId = {};
  LANGS.forEach(function (l) { byId[l.id] = l; });
  var LIB_URL = {};
  JSLIBS.list.forEach(function (l) { LIB_URL[l.id] = "/runtimes/" + JSLIBS.dir + "/" + l.id + ".mjs"; });
  var LIB_ABS = {};
  Object.keys(LIB_URL).forEach(function (k) { LIB_ABS[k] = location.origin + LIB_URL[k]; });

  /* ---- storage ---- */
  function lsGet(k) { try { return localStorage.getItem("code-runner:" + k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem("code-runner:" + k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem("code-runner:" + k); } catch (e) {} }
  function jsonGet(k, fallback) { try { var v = lsGet(k); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }

  /* ---- elements ---- */
  var $ = function (id) { return document.getElementById(id); };
  var langSel = $("lang"), exampleSel = $("exampleSel"), targetSel = $("target"), targetWrap = $("targetWrap");
  var meta = $("meta"), code = $("code"), gutter = $("gutter"), filesEl = $("files");
  var runBtn = $("run"), stopBtn = $("stop"), shareBtn = $("share"), saveBtn = $("saveBtn"), paneToggle = $("paneToggle");
  var stdinEl = $("stdin"), argsEl = $("args"), limitEl = $("limit"), ioNote = $("ioNote");
  var status = $("status"), out = $("out"), barWrap = $("barWrap"), bar = $("bar"), barText = $("barText");
  var panePanel = $("panePanel"), paneHost = $("pane"), paneNote = $("paneNote");
  var stTime = $("stTime"), stMem = $("stMem"), stOut = $("stOut"), stExit = $("stExit");
  var inOS = document.documentElement.classList.contains("os-frame");

  LANGS.forEach(function (l) {
    var o = document.createElement("option");
    o.value = l.id; o.textContent = l.name;
    langSel.appendChild(o);
  });

  function fmtMB(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " kB"; }
  function fmtBytes(n) { return n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " kB" : (n / 1048576).toFixed(1) + " MB"; }
  function fmtMs(ms) { return ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : Math.round(ms) + " ms"; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---- the project ----
     A list of files and which one is open. The main file is the one the
     language names (main.py, index.html); if it is missing the first file is
     main. Every edit is kept per language, and named copies live under
     Projects. */
  var proj = { files: [], active: 0 };
  var current = null;     /* the runtime in charge, see boot() */
  var runningLang = null;

  function mainName(lang) { return lang.main || ("main." + lang.ext); }
  function starter(lang) {
    var fs = [{ name: mainName(lang), text: lang.hello }];
    (lang.starter || []).forEach(function (f) { fs.push(clone(f)); });
    return fs;
  }
  function mainFile(lang) {
    var want = mainName(lang);
    for (var i = 0; i < proj.files.length; i++) { if (proj.files[i].name === want) { return proj.files[i]; } }
    return proj.files[0];
  }
  function fileByName(name) {
    for (var i = 0; i < proj.files.length; i++) { if (proj.files[i].name === name) { return proj.files[i]; } }
    return null;
  }
  function saveProj() {
    if (!current) { return; }
    lsSet("proj:" + current.lang.id, JSON.stringify({ files: proj.files, active: proj.active, at: Date.now() }));
  }
  function loadProj(lang) {
    var p = jsonGet("proj:" + lang.id, null);
    if (p && p.files && p.files.length) { return { files: p.files, active: Math.min(p.active || 0, p.files.length - 1) }; }
    /* the page's older self kept one file per language */
    var old = lsGet("code:" + lang.id);
    if (old !== null) { lsDel("code:" + lang.id); return { files: [{ name: mainName(lang), text: old }].concat((lang.starter || []).map(clone)), active: 0 }; }
    return { files: starter(lang), active: 0 };
  }
  function setProject(files, active) {
    proj.files = files.map(function (f) { return { name: String(f.name), text: String(f.text) }; });
    proj.active = Math.max(0, Math.min(active || 0, proj.files.length - 1));
    renderFiles();
    openFile(proj.active, true);
    saveProj();
  }

  /* ---- the file strip ---- */
  var views = {};   /* scroll and caret per file name, so switching back lands where you were */
  function renderFiles() {
    filesEl.textContent = "";
    var lang = current ? current.lang : null;
    var main = lang ? mainFile(lang) : null;
    proj.files.forEach(function (f, i) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "cr-tab" + (f === main ? " main" : "") + (f.bad ? " bad" : "");
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", i === proj.active ? "true" : "false");
      b.title = f === main ? f.name + " (main)" : f.name;
      var s = document.createElement("span"); s.textContent = f.name; b.appendChild(s);
      if (proj.files.length > 1 && i === proj.active) {
        var x = document.createElement("i"); x.className = "cr-tab-x"; x.innerHTML = Tool.icon("close"); x.title = "Delete " + f.name;
        x.addEventListener("click", function (e) { e.stopPropagation(); deleteFile(i); });
        b.appendChild(x);
      }
      b.addEventListener("click", function () { openFile(i); });
      b.addEventListener("dblclick", function () { renameFile(i); });
      filesEl.appendChild(b);
    });
    var add = document.createElement("button");
    add.type = "button"; add.className = "cr-tab cr-tab-add"; add.title = "New file (Alt+N)"; add.setAttribute("aria-label", "New file");
    add.innerHTML = Tool.icon("plus");
    add.addEventListener("click", function () { newFile(); });
    filesEl.appendChild(add);
    var ren = document.createElement("button");
    ren.type = "button"; ren.className = "cr-tab cr-tab-menu"; ren.title = "Rename this file"; ren.setAttribute("aria-label", "Rename file");
    ren.innerHTML = Tool.icon("pencil");
    ren.addEventListener("click", function () { renameFile(proj.active); });
    filesEl.appendChild(ren);
  }
  function stash() {
    var f = proj.files[proj.active];
    if (!f) { return; }
    f.text = code.value;
    views[f.name] = { top: code.scrollTop, left: code.scrollLeft, s: code.selectionStart, e: code.selectionEnd };
  }
  function openFile(i, fresh) {
    if (!fresh) { stash(); }
    proj.active = Math.max(0, Math.min(i, proj.files.length - 1));
    var f = proj.files[proj.active];
    code.value = f ? f.text : "";
    renumber();
    var v = views[f && f.name];
    if (v) { code.scrollTop = v.top; code.scrollLeft = v.left; try { code.setSelectionRange(v.s, v.e); } catch (e) {} }
    else { code.scrollTop = 0; }
    markLine(f && f.badLine ? f.badLine : 0);
    var tabs = filesEl.querySelectorAll(".cr-tab[role=tab]");
    for (var k = 0; k < tabs.length; k++) { tabs[k].setAttribute("aria-selected", k === proj.active ? "true" : "false"); }
    renderFiles();
    saveProj();
  }
  function validName(name) {
    name = String(name || "").trim().replace(/^\/+/, "").replace(/\\/g, "/");
    if (!name || /\.\.|[<>:"|?*\x00-\x1f]/.test(name) || name.length > 80) { return null; }
    return name;
  }
  function newFile(name, text) {
    stash();
    var lang = current ? current.lang : LANGS[0];
    var guess = "other." + lang.ext;
    var n = 2;
    while (fileByName(guess)) { guess = "other" + n++ + "." + lang.ext; }
    name = validName(name !== undefined ? name : prompt("File name", guess));
    if (!name) { return; }
    if (fileByName(name)) { openFile(proj.files.indexOf(fileByName(name))); return; }
    proj.files.push({ name: name, text: text || "" });
    renderFiles();
    openFile(proj.files.length - 1);
    code.focus();
  }
  function renameFile(i) {
    stash();
    var f = proj.files[i];
    if (!f) { return; }
    var name = validName(prompt("Rename " + f.name + " to", f.name));
    if (!name || name === f.name) { return; }
    if (fileByName(name)) { note(name + " already exists."); return; }
    f.name = name;
    renderFiles();
    saveProj();
  }
  function deleteFile(i) {
    var f = proj.files[i];
    if (!f || proj.files.length < 2) { return; }
    if (!confirm("Delete " + f.name + "?")) { return; }
    proj.files.splice(i, 1);
    delete views[f.name];
    openFile(Math.min(i, proj.files.length - 1), true);
  }

  /* ---- console ----
     Writes arrive one per print and are folded into the DOM once a frame, so
     a program printing ten thousand lines does not cost ten thousand
     layouts. The panel follows the bottom unless the reader has scrolled up
     to look at something. An error that names a file and a line is a link
     to it. */
  var pending = [], flushQueued = false, outBytes = 0, stdoutText = "";
  var OUT_CAP = 2 * 1024 * 1024;
  var firstErr = null;
  function write(stream, text) {
    outBytes += text.length;
    if (stream === "stdout" && stdoutText.length < 1048576) { stdoutText += text; }
    if (stream === "stderr" && !firstErr) { firstErr = locate(text); }
    pending.push({ s: stream, t: text });
    if (!flushQueued) { flushQueued = true; requestAnimationFrame(flush); }
  }
  function flush() {
    flushQueued = false;
    var follow = out.scrollTop + out.clientHeight >= out.scrollHeight - 24;
    var frag = document.createDocumentFragment();
    var last = out.lastChild;
    pending.forEach(function (p) {
      if (p.s === "table") { frag.appendChild(p.t); last = null; return; }
      var cls = p.s === "stderr" ? "e" : p.s === "note" ? "n" : "";
      if (p.s === "stderr") {
        var loc = locate(p.t);
        if (loc) {
          var a = document.createElement("span");
          a.className = "e j"; a.textContent = p.t; a.title = "Go to " + loc.file + " line " + loc.line;
          a.addEventListener("click", function () { jumpTo(loc); });
          frag.appendChild(a); last = null;
          return;
        }
      }
      if (last && last.nodeType === 1 && last.tagName === "SPAN" && last.className === cls && !last.parentNode) {
        last.appendChild(document.createTextNode(p.t));
        return;
      }
      var span = document.createElement("span");
      if (cls) { span.className = cls; }
      span.textContent = p.t;
      frag.appendChild(span);
      last = span;
    });
    pending = [];
    out.appendChild(frag);
    if (follow) { out.scrollTop = out.scrollHeight; }
    stOut.textContent = fmtBytes(outBytes);
  }
  function note(text) { write("note", text + "\n"); }
  function table(columns, rows) {
    var wrap = document.createElement("div");
    wrap.className = "tbl";
    var t = document.createElement("table"), tr = document.createElement("tr");
    columns.forEach(function (c) { var th = document.createElement("th"); th.textContent = c; tr.appendChild(th); });
    t.appendChild(tr);
    rows.slice(0, 500).forEach(function (r) {
      var row = document.createElement("tr");
      r.forEach(function (v) { var td = document.createElement("td"); td.textContent = v === null ? "NULL" : String(v); row.appendChild(td); });
      t.appendChild(row);
    });
    wrap.appendChild(t);
    if (rows.length > 500) { var more = document.createElement("div"); more.className = "n"; more.textContent = rows.length + " rows, showing 500"; wrap.appendChild(more); }
    pending.push({ s: "table", t: wrap });
    if (!flushQueued) { flushQueued = true; requestAnimationFrame(flush); }
  }
  function clearOut() { out.textContent = ""; pending = []; outBytes = 0; stdoutText = ""; firstErr = null; stOut.textContent = "0 B"; }
  $("clear").addEventListener("click", clearOut);
  Tool.copy($("copyOut"), function () { return out.innerText; });

  function setStatus(text, cls) { status.textContent = text; status.className = "cr-status" + (cls ? " " + cls : ""); }

  /* ---- errors back to a file and a line ----
     Every runtime names the file it was given and a line in its own way;
     these are the ways. The first match in a message wins. */
  var LOCS = [
    /File "([^"]+)", line (\d+)/,                          /* python */
    /([\w./-]+\.tsx?)\((\d+),(\d+)\)/,                       /* typescript diagnostics */
    /([\w./-]+\.(?:js|mjs|ts|coffee|html)):(\d+)(?::(\d+))?/, /* js stacks, once blob and data urls are named */
    /([\w./-]+\.[ch]):(\d+):(\d+)/,                          /* clang */
    /([\w./-]+\.lua):(\d+):/,                                /* lua */
    /([\w./-]+\.rb):(\d+)/,                                  /* ruby */
    /in ([\w./-]+\.php)(?::(\d+))? on line (\d+)/,           /* php, with the file */
    /at ([\w./-]+\.p[lm]) line (\d+)/,                       /* perl */
    /([\w./-]+\.wat):(\d+):(\d+)/,                           /* wabt */
    /on line (\d+)/,                                         /* php without a file */
    /\bline (\d+)\b/i                                        /* anything else that says line */
  ];
  function locate(text) {
    for (var i = 0; i < LOCS.length; i++) {
      var m = LOCS[i].exec(text);
      if (!m) { continue; }
      var file, line;
      if (i === 6) { file = m[1]; line = +m[3]; }
      else if (m.length >= 3 && isNaN(+m[1])) { file = m[1]; line = +m[2]; }
      else { file = null; line = +m[1]; }
      if (!(line > 0)) { continue; }
      if (file) {
        file = file.replace(/^\/+/, "").replace(/^home\/(pyodide|web_user)\//, "");
        var f = fileByName(file) || fileByName(file.replace(/\.js$/, ".ts")) || fileByName(file.replace(/\.js$/, ".coffee"));
        if (!f) { if (/^(main|eval|<stdin>|\[string)/.test(file) || i >= 9) { f = current ? mainFile(current.lang) : null; } else { continue; } }
        return { file: f.name, line: line };
      }
      var mf = current ? mainFile(current.lang) : null;
      return mf ? { file: mf.name, line: line } : null;
    }
    return null;
  }
  function jumpTo(loc) {
    var f = fileByName(loc.file);
    if (!f) { return; }
    var i = proj.files.indexOf(f);
    if (i !== proj.active) { openFile(i); }
    var lines = code.value.split("\n"), at = 0;
    for (var k = 0; k < Math.min(loc.line - 1, lines.length); k++) { at += lines[k].length + 1; }
    var end = at + (lines[loc.line - 1] || "").length;
    code.focus();
    try { code.setSelectionRange(at, end); } catch (e) {}
    var lh = parseFloat(getComputedStyle(code).lineHeight) || 21;
    code.scrollTop = Math.max(0, (loc.line - 4) * lh);
    gutter.scrollTop = code.scrollTop;
    markLine(loc.line);
  }
  function markLine(n) {
    var spans = gutter.children;
    for (var i = 0; i < spans.length; i++) { spans[i].className = (i + 1 === n) ? "bad" : ""; }
  }
  function markError() {
    proj.files.forEach(function (f) { f.bad = false; f.badLine = 0; });
    if (!firstErr) { renderFiles(); return; }
    var f = fileByName(firstErr.file);
    if (f) { f.bad = true; f.badLine = firstErr.line; }
    renderFiles();
    if (f === proj.files[proj.active]) { markLine(firstErr.line); }
  }

  /* ---- the pane ----
     One sandboxed frame. Gallery mode collects pictures; page mode is the
     program. The frame is made lazily and replaced for every page run. */
  var frame = null, frameMode = null, frameRun = null, paneShown = false, paneUsed = false;
  var BOOT = function () {
    /* This function's source is the frame's first script. It runs before
       anything the program wrote, with the config the page put in CFG. */
    var CFG = window.__CR_CFG;
    var P = window.parent;
    function send(m) { try { P.postMessage(m, "*"); } catch (e) {} }
    var names = CFG.names || {};
    function nameOf(u) {
      if (names[u]) { return names[u]; }
      var best = "", k;
      for (k in names) { if (u.indexOf(k) === 0 && k.length > best.length) { best = k; } }
      return best ? names[best] : u;
    }
    function fix(s) {
      return String(s).replace(/data:text\/javascript;base64,[A-Za-z0-9+/=]+/g, nameOf).replace(/about:srcdoc/g, "index.html");
    }
    function join(a) {
      return Array.prototype.map.call(a, function (x) {
        if (typeof x === "string") { return x; }
        if (x instanceof Error) { return fix(x.stack || x.message); }
        if (x && typeof x === "object") { try { return JSON.stringify(x); } catch (e) { return String(x); } }
        return String(x);
      }).join(" ");
    }
    ["log", "info", "debug"].forEach(function (k) { console[k] = function () { send({ cr: "out", stream: "stdout", text: join(arguments) + "\n" }); }; });
    ["warn", "error"].forEach(function (k) { console[k] = function () { send({ cr: "out", stream: "stderr", text: join(arguments) + "\n" }); }; });
    console.clear = function () { send({ cr: "clear" }); };
    window.addEventListener("error", function (e) {
      var t = e.error && e.error.stack ? fix(e.error.stack) : fix(e.message) + (e.lineno ? " (" + fix(e.filename || "index.html") + ":" + e.lineno + ":" + e.colno + ")" : "");
      send({ cr: "out", stream: "stderr", text: t + "\n" });
    });
    window.addEventListener("unhandledrejection", function (e) {
      var r = e.reason;
      send({ cr: "out", stream: "stderr", text: fix(r && r.stack || r && r.message || r) + "\n" });
    });
    var at = 0, stdin = CFG.stdin || "";
    window.stdin = stdin; window.args = CFG.args || [];
    window.readline = function () {
      if (at >= stdin.length) { return null; }
      var i = stdin.indexOf("\n", at), l = i < 0 ? stdin.slice(at) : stdin.slice(at, i);
      at = i < 0 ? stdin.length : i + 1;
      return l;
    };
    function mem() { try { return performance.memory ? performance.memory.usedJSHeapSize : null; } catch (e) { return null; } }
    function done(c) { send({ cr: "done", code: c, mem: mem() }); }

    /* gallery: pictures posted from the page, newest at the bottom */
    var speedDelay = 6;
    function item(m) {
      var host = document.body;
      var box = document.createElement("div");
      box.className = "it";
      if (m.kind === "img") {
        var im = document.createElement("img");
        im.src = m.src; im.alt = m.alt || "";
        box.appendChild(im);
      } else if (m.kind === "svg") {
        box.innerHTML = m.text;
        var s = box.querySelector("svg");
        if (s) { s.removeAttribute("height"); if (!s.getAttribute("viewBox") && s.getAttribute("width")) { s.setAttribute("viewBox", "0 0 " + parseFloat(s.getAttribute("width")) + " " + parseFloat(m.h || s.getAttribute("height") || 300)); } s.style.maxWidth = "100%"; s.style.height = "auto"; }
      } else if (m.kind === "turtle") {
        return turtle(m.ops);
      }
      host.appendChild(box);
      window.scrollTo(0, document.body.scrollHeight);
    }
    var tState = null;
    function turtle(ops) {
      if (!tState) {
        var w = 600, h = 450;
        var svgNS = "http://www.w3.org/2000/svg";
        var svg = document.createElementNS(svgNS, "svg");
        svg.setAttribute("viewBox", (-w / 2) + " " + (-h / 2) + " " + w + " " + h);
        svg.style.width = "100%"; svg.style.maxWidth = w + "px"; svg.style.height = "auto"; svg.style.display = "block"; svg.style.margin = "0 auto";
        var bg = document.createElementNS(svgNS, "rect");
        bg.setAttribute("x", -w / 2); bg.setAttribute("y", -h / 2); bg.setAttribute("width", w); bg.setAttribute("height", h); bg.setAttribute("fill", "#000");
        var g = document.createElementNS(svgNS, "g");
        g.setAttribute("transform", "scale(1,-1)");
        svg.appendChild(bg); svg.appendChild(g);
        var box = document.createElement("div"); box.className = "it"; box.appendChild(svg);
        document.body.appendChild(box);
        tState = { svg: svg, g: g, bg: bg, w: w, h: h, queue: [], running: false, speed: 6, ns: svgNS };
      }
      var st = tState;
      for (var i = 0; i < ops.length; i++) { st.queue.push(ops[i]); }
      if (!st.running) { st.running = true; requestAnimationFrame(step); }
    }
    function draw(op) {
      var st = tState, ns = st.ns, e;
      switch (op[0]) {
        case "l":
          e = document.createElementNS(ns, "line");
          e.setAttribute("x1", op[1]); e.setAttribute("y1", op[2]); e.setAttribute("x2", op[3]); e.setAttribute("y2", op[4]);
          e.setAttribute("stroke", op[5]); e.setAttribute("stroke-width", op[6]); e.setAttribute("stroke-linecap", "round");
          st.g.appendChild(e); break;
        case "p":
          e = document.createElementNS(ns, "polygon");
          e.setAttribute("points", op[1].map(function (p) { return p[0] + "," + p[1]; }).join(" "));
          e.setAttribute("fill", op[2]); st.g.appendChild(e); break;
        case "d":
          e = document.createElementNS(ns, "circle");
          e.setAttribute("cx", op[1]); e.setAttribute("cy", op[2]); e.setAttribute("r", op[3] / 2); e.setAttribute("fill", op[4]);
          st.g.appendChild(e); break;
        case "t":
          e = document.createElementNS(ns, "text");
          e.setAttribute("x", op[1]); e.setAttribute("y", -op[2]); e.setAttribute("fill", op[4]); e.setAttribute("font-size", op[5] * 1.6);
          e.setAttribute("font-family", "system-ui, sans-serif");
          e.setAttribute("text-anchor", op[6] === "center" ? "middle" : op[6] === "right" ? "end" : "start");
          e.setAttribute("transform", "scale(1,-1)"); e.textContent = op[3]; st.g.appendChild(e); break;
        case "bg": st.bg.setAttribute("fill", op[1]); break;
        case "size":
          st.w = op[1]; st.h = op[2];
          st.svg.setAttribute("viewBox", (-st.w / 2) + " " + (-st.h / 2) + " " + st.w + " " + st.h); st.svg.style.maxWidth = st.w + "px";
          st.bg.setAttribute("x", -st.w / 2); st.bg.setAttribute("y", -st.h / 2); st.bg.setAttribute("width", st.w); st.bg.setAttribute("height", st.h); break;
        case "speed": st.speed = op[1]; break;
        case "clear": while (st.g.firstChild) { st.g.removeChild(st.g.firstChild); } break;
      }
    }
    /* Motion is never withheld: the path draws itself at the turtle's speed,
       a handful of segments a frame, and never takes longer than a few
       seconds however long the path is. speed(0) is instant, as in the
       standard. */
    function step() {
      var st = tState;
      var per = st.speed === 0 ? st.queue.length : Math.max(1, Math.ceil(st.queue.length / 180), Math.round(st.speed * st.speed / 6) || 1);
      for (var i = 0; i < per && st.queue.length; i++) { draw(st.queue.shift()); }
      if (st.queue.length) { requestAnimationFrame(step); } else { st.running = false; }
    }

    window.addEventListener("message", function (e) {
      if (e.source !== P) { return; }
      var m = e.data;
      if (!m || !m.cr) { return; }
      if (m.cr === "item") { item(m); }
      else if (m.cr === "clear") { document.body.textContent = ""; tState = null; }
    });

    if (CFG.mode === "js") {
      document.addEventListener("DOMContentLoaded", function () {
        import(CFG.main).then(function () { done(0); }, function (e) {
          send({ cr: "out", stream: "stderr", text: fix(e && e.stack || e && e.message || e) + "\n" });
          done(1);
        });
      });
    } else if (CFG.mode === "html") {
      window.addEventListener("load", function () { done(0); });
    } else {
      send({ cr: "gallery" });
    }
  };

  var CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob: " + location.origin + "/runtimes/; " +
            "style-src 'unsafe-inline' data: blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; " +
            "connect-src 'none'; worker-src blob: data:; frame-src 'none'; form-action 'none'; base-uri 'none'";
  var FRAME_CSS = "html,body{margin:0;background:#000;color:#f5f5f7;font:14px/1.5 system-ui,sans-serif;min-height:100%}" +
                  "body.gal{padding:10px;display:grid;gap:10px;align-content:start}" +
                  ".it{max-width:100%}.it img,.it svg{display:block;max-width:100%;height:auto;margin:0 auto}";
  function bootScript(cfg) {
    return "<script>window.__CR_CFG=" + JSON.stringify(cfg).replace(/<\//g, "<\\/") + ";(" + BOOT.toString() + ")();<\/script>";
  }
  function head(cfg, imap) {
    return '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + CSP + '">' +
      (imap ? '<script type="importmap">' + JSON.stringify({ imports: imap }).replace(/<\//g, "<\\/") + "<\/script>" : "") +
      bootScript(cfg) + "<style>" + FRAME_CSS + "</style>";
  }
  function makeFrame(doc, mode) {
    if (frame) { frame.remove(); }
    frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("title", "Pane");
    frame.srcdoc = doc;
    paneHost.appendChild(frame);
    frameMode = mode;
    paneUsed = true;
    showPane(true);
    return frame;
  }
  function gallery() {
    if (frame && frameMode === "gallery") { return frame; }
    var doc = "<!doctype html><html><head>" + head({ mode: "gallery" }) + '</head><body class="gal"></body></html>';
    return makeFrame(doc, "gallery");
  }
  var galleryQueue = [], galleryReady = false;
  function toPane(m) {
    var f = gallery();
    if (!galleryReady) { galleryQueue.push(m); return; }
    f.contentWindow.postMessage(m, "*");
  }
  function showPane(on) {
    paneShown = on;
    panePanel.hidden = !on;
    paneToggle.setAttribute("aria-pressed", on ? "true" : "false");
    lsSet("paneOn", on ? "1" : "0");
    if (inOS) { requestAnimationFrame(function () { window.dispatchEvent(new Event("resize")); }); }
  }
  function clearPane() {
    if (frame && frameMode === "gallery") { frame.contentWindow.postMessage({ cr: "clear" }, "*"); }
    else if (frame) { frame.remove(); frame = null; frameMode = null; galleryReady = false; }
    paneNote.textContent = "";
  }
  paneToggle.addEventListener("click", function () { showPane(!paneShown); });
  $("paneHide").addEventListener("click", function () { showPane(false); });
  $("paneClear").addEventListener("click", clearPane);

  window.addEventListener("message", function (e) {
    if (!frame || e.source !== frame.contentWindow) { return; }
    var m = e.data;
    if (!m || !m.cr) { return; }
    if (m.cr === "out") { write(m.stream, m.text); if (outBytes > OUT_CAP) { stop("The program printed more than 2 MB, so it was stopped."); } }
    else if (m.cr === "clear") { clearOut(); }
    else if (m.cr === "gallery") { galleryReady = true; galleryQueue.forEach(function (q) { frame.contentWindow.postMessage(q, "*"); }); galleryQueue = []; }
    else if (m.cr === "done" && frameRun) { var r = frameRun; frameRun = null; r(m); }
  });

  /* what a worker run sends up */
  function paneItem(kind, data) {
    if (kind === "png") {
      var blob = new Blob([data], { type: "image/png" });
      var rd = new FileReader();
      rd.onload = function () { toPane({ cr: "item", kind: "img", src: rd.result, alt: "Figure" }); };
      rd.readAsDataURL(blob);
    } else if (kind === "dataurl") {
      toPane({ cr: "item", kind: "img", src: data, alt: "Plot" });
    } else if (kind === "svg") {
      toPane({ cr: "item", kind: "svg", text: data });
    } else if (kind === "turtle") {
      var ops = typeof data === "string" ? JSON.parse(data) : data;
      toPane({ cr: "item", kind: "turtle", ops: ops });
    } else if (kind === "ppm") {
      var url = ppmToDataUrl(data);
      if (url) { toPane({ cr: "item", kind: "img", src: url, alt: "Image" }); }
    }
    paneNote.textContent = "";
  }
  /* A P3 image as text: the header, then one number per sample. Comments
     are allowed after the magic. */
  function ppmToDataUrl(text) {
    var body = text.replace(/#[^\n]*/g, " ");
    var m = /^\s*P3\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(body);
    if (!m) { return null; }
    var w = +m[1], h = +m[2], max = +m[3] || 255;
    if (!(w > 0 && h > 0 && w * h <= 4000000)) { return null; }
    var nums = body.slice(m[0].length).split(/\s+/);
    var c = document.createElement("canvas"); c.width = w; c.height = h;
    var g = c.getContext("2d"), img = g.createImageData(w, h), d = img.data;
    var n = w * h, k = 0;
    for (var i = 0; i < n; i++) {
      d[i * 4] = (+nums[k++] || 0) * 255 / max; d[i * 4 + 1] = (+nums[k++] || 0) * 255 / max; d[i * 4 + 2] = (+nums[k++] || 0) * 255 / max; d[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c.toDataURL("image/png");
  }
  /* what a text-only language printed that is really a picture */
  function sniff() {
    var found = 0;
    var svgs = stdoutText.match(/<svg[\s>][\s\S]*?<\/svg>/gi) || [];
    svgs.slice(0, 20).forEach(function (s) { paneItem("svg", s); found++; });
    var pos = 0, re = /(^|\n)P3\s/g, mm;
    while ((mm = re.exec(stdoutText)) && found < 20) {
      var url = ppmToDataUrl(stdoutText.slice(mm.index + mm[1].length));
      if (url) { toPane({ cr: "item", kind: "img", src: url, alt: "PPM image" }); found++; }
      pos = mm.index + 3;
    }
    return found;
  }

  /* ---- the runtime in charge ----
     One runtime is loaded at a time. Switching language throws the worker
     away; it is cheap to get back because the browser has cached the files. */
  var runTimer = null, tick = null;
  var runStart = 0;

  function progress(m) {
    if (!current) { return; }
    current.loaded[m.file] = m.loaded;
    var sum = 0;
    for (var k in current.loaded) { sum += current.loaded[k]; }
    var total = current.lang.size || 1;
    var frac = Math.min(1, sum / total);
    bar.style.width = (frac * 100).toFixed(1) + "%";
    barText.textContent = "Downloading " + current.lang.name + ", " + fmtMB(Math.min(sum, total)) + " of " + fmtMB(total);
  }

  /* The main-thread copy of the worker's env, for a runtime that brings its
     own worker (webR) and therefore runs its adapter here. */
  function mainEnv(lang) {
    var base = "/runtimes/" + lang.dir + "/";
    function getBytes(name, keep) {
      return fetch(base + name).then(function (res) {
        if (!res.ok) { throw new Error(name + " did not download (" + res.status + ")"); }
        var total = +res.headers.get("content-length") || 0, loaded = 0, last = 0;
        var reader = res.body.getReader();
        var counted = new ReadableStream({
          pull: function (ctrl) {
            return reader.read().then(function (r) {
              if (r.done) { ctrl.close(); progress({ file: name, loaded: loaded, total: total }); return; }
              loaded += r.value.byteLength;
              var now = Date.now();
              if (now - last > 80) { last = now; progress({ file: name, loaded: loaded, total: total }); }
              ctrl.enqueue(r.value);
            });
          }
        });
        var stream = /\.gz$/.test(name) ? counted.pipeThrough(new DecompressionStream("gzip")) : counted;
        return new Response(stream).arrayBuffer().then(function (b) { return keep ? new Uint8Array(b) : null; });
      });
    }
    var env = {
      base: base, libs: LIB_URL, data: lang.data ? lang.data() : null,
      out: function (t) { write("stdout", String(t)); },
      err: function (t) { write("stderr", String(t)); },
      note: note,
      table: table,
      pane: paneItem,
      status: function (t) { barText.textContent = t; },
      fetch: function (n) { return getBytes(n, true); },
      warm: function (names) { var p = Promise.resolve(); names.forEach(function (n) { p = p.then(function () { return getBytes(n, false); }); }); return p; },
      text: function (n) { return fetch(base + n).then(function (r) { return r.text(); }); },
      module: function (n) { return import(base + n); },
      files: [], main: "", stdin: "", args: [],
      readLine: function () { return null; }
    };
    return env;
  }

  function discard() {
    if (!current) { return; }
    if (current.worker) { current.worker.terminate(); }
    if (current.state && current.state.stop) { try { current.state.stop(); } catch (e) {} }
    current = null;
  }

  /* Boot the chosen runtime: a worker of the right kind, the functions
     posted in, and a promise for when it says it is ready. */
  function boot(lang, quiet) {
    discard();
    var c = { lang: lang, worker: null, busy: false, loaded: {}, state: {} };
    current = c;
    if (!lang.worker) {
      /* HTML and CSS: nothing to load, the pane is the runtime */
      c.ready = Promise.resolve();
      barWrap.hidden = true;
      if (!quiet) { setStatus(lang.name + " is ready"); }
      return c;
    }
    barWrap.hidden = false;
    bar.style.width = "0%";
    barText.textContent = lang.size ? "Downloading " + lang.name + ", 0 of " + fmtMB(lang.size) : "Starting " + lang.name;
    /* quiet is the reboot after a Stop or a one-shot run: the status line
       keeps saying what happened, and the bar only shows if there is a wait */
    if (!quiet) { setStatus("Loading " + lang.name); }
    var ready = function () { barWrap.hidden = true; barText.textContent = ""; if (!quiet) { setStatus(lang.name + " is ready"); } };

    if (lang.worker === "own") {
      var env = mainEnv(lang);
      c.env = env;
      c.ready = Promise.resolve().then(function () { return lang.load(env, c.state); }).then(function () {
        if (current !== c) { return; }
        ready();
      }, function (e) {
        if (current !== c) { return; }
        barWrap.hidden = true;
        setStatus("Could not load " + lang.name, "bad");
        write("stderr", String(e && e.message || e) + "\n");
        c.failed = true;
      });
      c.run = function (job) {
        env.files = job.files; env.main = job.main; env.stdin = job.stdin; env.args = job.args;
        var t0 = performance.now();
        return Promise.resolve().then(function () { return lang.run(env, c.state, job.code); })
          .then(function (code) { return { code: typeof code === "number" ? code : 0, ms: performance.now() - t0, mem: null }; });
      };
      return c;
    }

    var w = new Worker("/assets/js/code-runner-worker.js", { type: lang.worker === "module" ? "module" : "classic" });
    c.worker = w;
    var settle;
    c.ready = new Promise(function (resolve) { settle = resolve; });
    w.onmessage = function (ev) {
      if (current !== c) { return; }
      var m = ev.data;
      switch (m.type) {
        case "ready":
          w.postMessage({ type: "load", base: lang.dir ? "/runtimes/" + lang.dir + "/" : "/", libs: LIB_URL,
                          data: lang.data ? lang.data() : null,
                          load: lang.load ? lang.load.toString() : null, run: lang.run ? lang.run.toString() : null,
                          compile: lang.compile ? lang.compile.toString() : null, memory: lang.memory ? lang.memory.toString() : null });
          break;
        case "progress": progress(m); break;
        case "status": barText.textContent = m.text; break;
        case "loaded":
          ready();
          settle();
          break;
        case "failed":
          barWrap.hidden = true;
          c.failed = true;
          setStatus("Could not load " + lang.name, "bad");
          write("stderr", m.text + "\n");
          settle();
          break;
        case "out":
          write(m.stream, m.text);
          if (outBytes > OUT_CAP) { stop("The program printed more than 2 MB, so it was stopped."); }
          break;
        case "note": note(m.text); break;
        /* the limit is for the program, not for a download or a library's
           first import: held while the runtime says so, restarted after */
        case "hold": if (c.busy && runTimer) { clearTimeout(runTimer); runTimer = null; } break;
        case "release": if (c.busy && !runTimer && c.onLimit) { runTimer = setTimeout(c.onLimit, c.limitMs); } break;
        case "table": table(m.columns, m.rows); break;
        case "pane": paneItem(m.kind, m.data); break;
        case "done": if (c.onDone) { c.onDone(m); } break;
        case "compiled": if (c.onDone) { c.onDone(m); } break;
      }
    };
    w.onerror = function (e) {
      if (current !== c) { return; }
      write("stderr", (e.message || "The worker failed") + "\n");
      if (c.onDone) { c.onDone({ code: 1, ms: performance.now() - runStart }); }
      else { c.failed = true; barWrap.hidden = true; setStatus("Could not load " + lang.name, "bad"); settle(); }
    };
    c.run = function (job) {
      return new Promise(function (resolve) {
        c.onDone = function (m) { c.onDone = null; resolve(m); };
        w.postMessage({ type: job.compile ? "compile" : "run", code: job.code, files: job.files, main: job.main, stdin: job.stdin, args: job.args });
      });
    };
    return c;
  }

  function parseArgs(s) {
    var re = /"([^"]*)"|'([^']*)'|(\S+)/g, m, r = [];
    while ((m = re.exec(s))) { r.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]); }
    return r;
  }

  var stopped = false;
  function stop(why) {
    if (!current || !current.busy) { return; }
    stopped = true;
    var lang = current.lang;
    clearTimeout(runTimer); clearInterval(tick);
    var c = current;
    var ms = performance.now() - runStart;
    if (c.pageRun) {
      /* a page run is stopped by taking the page away */
      if (frame && frameMode === "page") { frame.remove(); frame = null; frameMode = null; }
      frameRun = null;
      c.busy = false;
      note(why || "Stopped after " + (ms / 1000).toFixed(1) + " s.");
      setStatus("Stopped", "bad");
      stExit.textContent = "stopped";
      finishRun();
      return;
    }
    discard();
    note(why || "Stopped after " + (ms / 1000).toFixed(1) + " s.");
    setStatus("Stopped", "bad");
    stExit.textContent = "stopped";
    finishRun();
    /* the runtime went with the worker; bring it back quietly so the next
       Run does not start with a download bar */
    if (c.onDone) { c.onDone = null; }
    boot(lang, true);
  }

  function finishRun() {
    runBtn.disabled = false;
    runBtn.classList.remove("cr-running");
    stopBtn.disabled = true;
    clearInterval(tick);
    stTime.textContent = fmtMs(performance.now() - runStart);
  }

  /* where a program of the JavaScript family runs: the page when it reaches
     for a document, a worker otherwise, unless the visitor chose */
  var DOMISH = /\b(document|window|requestAnimationFrame|HTMLElement|localStorage|navigator|CanvasRenderingContext2D|WebGLRenderer|createCanvas)\b/;
  function targetFor(lang, files) {
    if (lang.frame) { return "page"; }
    if (lang.family !== "js") { return "worker"; }
    var pick = targetSel.value;
    if (pick === "page" || pick === "worker") { return pick; }
    var all = files.map(function (f) { return f.text; }).join("\n");
    if (DOMISH.test(all)) { return "page"; }
    if (/from\s+["'](d3|three|p5|chart\.js)["']/.test(all) || /import\s*\(\s*["'](d3|three|p5|chart\.js)["']/.test(all)) { return "page"; }
    return "worker";
  }
  function libsUsed(files) {
    var all = files.map(function (f) { return f.text; }).join("\n"), used = [];
    JSLIBS.list.forEach(function (l) {
      var re = new RegExp("(from\\s*|import\\s*\\(?\\s*)[\"']" + l.id.replace(".", "\\.") + "(/[^\"']*)?[\"']");
      if (re.test(all) || (l.umd && all.indexOf(JSLIBS.dir + "/" + l.umd) >= 0)) { used.push(l); }
    });
    return used;
  }

  /* The project as a page: an import map that names the libraries and every
     JavaScript file of the project, and index.html with its own files
     folded in. Static imports between project files resolve through the
     map, so "./util.js" becomes "util.js" and the map says what that is. */
  function b64(s) {
    var bytes = new TextEncoder().encode(s), bin = "";
    for (var i = 0; i < bytes.length; i++) { bin += String.fromCharCode(bytes[i]); }
    return btoa(bin);
  }
  function normPath(from, spec) {
    var dir = from.indexOf("/") >= 0 ? from.slice(0, from.lastIndexOf("/") + 1) : "";
    var parts = (spec.charAt(0) === "/" ? spec.slice(1) : dir + spec).split("/"), o = [];
    parts.forEach(function (p) { if (p === "..") { o.pop(); } else if (p !== "." && p !== "") { o.push(p); } });
    return o.join("/");
  }
  function rewriteImports(name, text, has) {
    var fix = function (spec) {
      if (!/^(\.\.?\/|\/)/.test(spec)) { return spec; }
      var n = normPath(name, spec);
      if (!has(n) && has(n + ".js")) { n += ".js"; }
      return has(n) ? n : spec;
    };
    return text.replace(/((?:^|[^\w$.])(?:import|export)\s*(?:[\w*{}\s,$]*?\s*from\s*)?)(["'])([^"'\n]+)\2/g,
      function (m, headTxt, q, spec) { return headTxt + q + fix(spec) + q; })
      .replace(/(\bimport\s*\(\s*)(["'])([^"'\n]+)\2/g, function (m, headTxt, q, spec) { return headTxt + q + fix(spec) + q; });
  }
  function buildPage(files, main, mode, job) {
    var byName = {};
    files.forEach(function (f) { byName[f.name] = f.text; });
    var has = function (n) { return byName[n] !== undefined; };
    var imap = {}, names = {};
    Object.keys(LIB_ABS).forEach(function (k) { imap[k] = LIB_ABS[k]; imap[k + "/"] = LIB_ABS[k].replace(/[^/]+$/, ""); });
    files.forEach(function (f) {
      if (!/\.(m?js)$/.test(f.name)) { return; }
      var u = "data:text/javascript;base64," + b64(rewriteImports(f.name, f.text, has));
      imap[f.name] = u; names[u] = f.name;
    });
    var cfg = { mode: mode, main: main, names: names, stdin: job.stdin, args: job.args };
    if (mode === "js") {
      return "<!doctype html><html><head>" + head(cfg, imap) + "</head><body></body></html>";
    }
    /* html: the document with its files folded in */
    var doc = byName[main] || "";
    var esc = function (s) { return s.replace(/<\/(script|style)/gi, "<\\/$1"); };
    var srcOf = function (v) { return normPath(main, String(v || "").trim()); };
    doc = doc.replace(/<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, function (m, a, src, b) {
      var n = srcOf(src);
      if (!has(n)) { return m; }
      var attrs = (a + " " + b);
      if (/type\s*=\s*["']module["']/i.test(attrs)) { return '<script type="module">import "' + n + '";<\/script>'; }
      return "<script>" + esc(byName[n]) + "<\/script>";
    });
    doc = doc.replace(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi, function (m, href) {
      var n = srcOf(href);
      if (!has(n) || !/rel\s*=\s*["']?stylesheet/i.test(m)) { return m; }
      return "<style>" + esc(byName[n]) + "</style>";
    });
    doc = doc.replace(/(<script\b[^>]*type\s*=\s*["']module["'][^>]*>)([\s\S]*?)(<\/script>)/gi, function (m, open, body, close) {
      return open + rewriteImports(main, body, has) + close;
    });
    doc = doc.replace(/(<img\b[^>]*\bsrc\s*=\s*["'])([^"']+\.svg)(["'])/gi, function (m, a, src, b) {
      var n = srcOf(src);
      return has(n) ? a + "data:image/svg+xml;base64," + b64(byName[n]) + b : m;
    });
    var inject = head(cfg, imap);
    if (/<head[^>]*>/i.test(doc)) { doc = doc.replace(/<head[^>]*>/i, function (m) { return m + inject; }); }
    else if (/<html[^>]*>/i.test(doc)) { doc = doc.replace(/<html[^>]*>/i, function (m) { return m + "<head>" + inject + "</head>"; }); }
    else { doc = inject + doc; }
    return doc;
  }

  async function run() {
    if (!current || current.busy) { return; }
    stash();
    var lang = current.lang;
    saveProj();
    clearOut();
    stopped = false;
    runBtn.disabled = true;
    stopBtn.disabled = false;
    stExit.textContent = "running";
    stMem.textContent = "n/a";
    proj.files.forEach(function (f) { f.bad = false; f.badLine = 0; });
    markLine(0);
    renderFiles();
    var c = current;
    c.busy = true;
    setStatus("Loading " + lang.name);
    await c.ready;
    if (current !== c) { return; }
    if (c.failed) { c.busy = false; finishRun(); stExit.textContent = "none"; return; }
    var files = proj.files.map(function (f) { return { name: f.name, text: f.text }; });
    var main = mainFile(lang).name;
    var job = { files: files, main: main, code: mainFile(lang).text, stdin: stdinEl.value, args: parseArgs(argsEl.value) };
    var target = targetFor(lang, files);
    c.pageRun = target === "page";
    setStatus(c.pageRun ? "Running in the page" : "Running");
    runBtn.classList.add("cr-running");
    runStart = performance.now();
    stTime.textContent = "0 ms";
    tick = setInterval(function () { stTime.textContent = fmtMs(performance.now() - runStart); }, 100);
    var used = libsUsed(files);
    if (used.length && (lang.family === "js" || lang.frame)) {
      note(used.map(function (l) { return l.name + " " + l.version + " (" + fmtMB(l.size) + ")"; }).join(", ") + " loaded");
    }
    var limit = Math.max(1, Math.min(600, +limitEl.value || 20));
    lsSet("limit", String(limit));
    if (!c.pageRun) {
      c.limitMs = limit * 1000;
      c.onLimit = function () { stop("Stopped: the program was still running after " + limit + " s. The limit is under Input, arguments and the time limit."); };
      runTimer = setTimeout(c.onLimit, c.limitMs);
    }
    /* the worker's sniff for pictures printed as text happens after the run;
       the gallery is cleared here so a second run does not pile up */
    if (frame && frameMode === "gallery") { clearPane(); }
    var result;
    try {
      if (c.pageRun) {
        var pageFiles = files, pageMain = main;
        if (lang.compile && !lang.frame) {
          job.compile = true;
          var compiled = await c.run(job);
          if (current !== c || stopped) { return; }
          if (compiled.type !== "compiled") { result = compiled; }
          else { pageFiles = compiled.files; pageMain = compiled.main; }
        }
        if (!result) {
          /* CSS is styled onto index.html, whichever file is main */
          if (lang.entry && files.some(function (f) { return f.name === lang.entry; })) { pageMain = lang.entry; }
          var doc = buildPage(pageFiles, pageMain, lang.frame ? "html" : "js", job);
          result = await new Promise(function (resolve) {
            frameRun = resolve;
            makeFrame(doc, "page");
            paneNote.textContent = lang.frame ? "The page, sandboxed, no network" : "Running as a page: the frame stays live until the next run";
          });
        }
      } else {
        result = await c.run(job);
      }
    } catch (e) { if (current !== c) { return; } write("stderr", String(e && e.message || e) + "\n"); result = { code: 1 }; }
    if (current !== c || stopped) { return; }
    clearTimeout(runTimer); runTimer = null;
    c.busy = false;
    var ms = result && result.ms !== undefined ? result.ms : performance.now() - runStart;
    var exit = result && typeof result.code === "number" ? result.code : (typeof result === "number" ? result : 0);
    flush();
    if (!c.pageRun && !lang.frame) {
      var drew = sniff();
      if (drew) { paneNote.textContent = drew + (drew === 1 ? " picture" : " pictures") + " found in the output"; }
    }
    if (result && result.mem) { stMem.textContent = fmtMB(result.mem); }
    else if (!c.pageRun && performance.memory) { stMem.textContent = "n/a in the worker"; }
    else if (c.pageRun && performance.memory) { stMem.textContent = fmtMB(performance.memory.usedJSHeapSize); }
    stExit.textContent = String(exit);
    setStatus((exit === 0 ? "Finished" : "Exited with status " + exit) + " in " + fmtMs(ms) + (c.pageRun ? ", page still live" : ""), exit === 0 ? "ok" : "bad");
    finishRun();
    if (barWrap.hidden) { barText.textContent = ""; }
    stTime.textContent = fmtMs(ms);
    markError();
    if (lang.fresh) {
      /* one interpreter per run: the next one is booted now, so it is ready
         by the time Run is pressed again */
      boot(lang, true);
    }
  }

  runBtn.addEventListener("click", run);
  stopBtn.addEventListener("click", function () { stop(); });
  document.addEventListener("keydown", function (e) {
    var mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === "Enter") { e.preventDefault(); if (current && current.busy) { return; } run(); }
    else if (mod && e.key === ".") { e.preventDefault(); stop(); }
    else if (mod && (e.key === "s" || e.key === "S")) { e.preventDefault(); saveProject(); }
    else if (e.altKey && e.key === "ArrowRight") { e.preventDefault(); openFile((proj.active + 1) % proj.files.length); code.focus(); }
    else if (e.altKey && e.key === "ArrowLeft") { e.preventDefault(); openFile((proj.active + proj.files.length - 1) % proj.files.length); code.focus(); }
    else if (e.altKey && (e.key === "n" || e.key === "N")) { e.preventDefault(); newFile(); }
    else if (e.key === "Escape" && paneShown && document.activeElement !== code) { showPane(false); }
  });

  /* ---- editor ---- */
  function renumber() {
    var n = code.value.split("\n").length;
    var have = gutter.children.length;
    if (have < n) { var frag = document.createDocumentFragment(); for (var i = have; i < n; i++) { var s = document.createElement("span"); s.textContent = i + 1; frag.appendChild(s); } gutter.appendChild(frag); }
    while (gutter.children.length > n) { gutter.removeChild(gutter.lastChild); }
    gutter.scrollTop = code.scrollTop;
  }
  code.addEventListener("scroll", function () { gutter.scrollTop = code.scrollTop; });
  var saveSoon = Tool.debounce(function () { stash(); saveProj(); }, 300);
  code.addEventListener("input", function () {
    renumber();
    var f = proj.files[proj.active];
    if (f) { f.text = code.value; }
    saveSoon();
  });
  code.addEventListener("keydown", function (e) {
    var ind = current ? current.lang.indent : 2;
    var pad = new Array(ind + 1).join(" ");
    var s = code.selectionStart, t = code.selectionEnd, v = code.value;
    if (e.key === "Tab") {
      e.preventDefault();
      var ls = v.lastIndexOf("\n", s - 1) + 1;
      if (s !== t && v.slice(s, t).indexOf("\n") >= 0) {
        /* a selection spanning lines: shift the whole block */
        var le = v.indexOf("\n", t); if (le < 0) { le = v.length; }
        var block = v.slice(ls, le);
        var lines = block.split("\n").map(function (l) {
          return e.shiftKey ? l.replace(new RegExp("^ {1," + ind + "}"), "") : (l.length ? pad + l : l);
        });
        var nb = lines.join("\n");
        code.setRangeText(nb, ls, le, "select");
      } else if (e.shiftKey) {
        var headTxt = v.slice(ls, s);
        var m = headTxt.match(new RegExp(" {1," + ind + "}$"));
        if (m) { code.setRangeText("", s - m[0].length, s, "end"); }
        else { var lead = v.slice(ls).match(new RegExp("^ {1," + ind + "}")); if (lead) { code.setRangeText("", ls, ls + lead[0].length, "end"); code.selectionStart = code.selectionEnd = Math.max(ls, s - lead[0].length); } }
      } else {
        code.setRangeText(pad, s, t, "end");
      }
      code.dispatchEvent(new Event("input"));
    } else if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      var lineStart = v.lastIndexOf("\n", s - 1) + 1;
      var indent = (v.slice(lineStart, s).match(/^[ \t]*/) || [""])[0];
      var before = v.slice(lineStart, s).replace(/\s+$/, "");
      var extra = /[:{(\[>]$|\bthen$|\bdo$|\belse$|\bbegin$/i.test(before) && current && /python|c$|javascript|typescript|coffeescript|php|ruby|lua|perl|r$|basic|html|css/.test(current.lang.id) ? pad : "";
      code.setRangeText("\n" + indent + extra, s, t, "end");
      code.dispatchEvent(new Event("input"));
    }
  });

  /* ---- share links ----
     The project travels in the hash, deflated and base64url'd, so a few
     hundred lines are a link that still fits in a message. Version 2 carries
     every file, the Input and the arguments; the old one-file links still
     open. A link is capped where messaging apps start cutting it. */
  var HASH_CAP = 12000;
  function b64url(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) { s += String.fromCharCode(bytes[i]); }
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function unb64url(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) { s += "="; }
    var bin = atob(s), b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) { b[i] = bin.charCodeAt(i); }
    return b;
  }
  async function deflate(bytes) {
    if (typeof CompressionStream !== "function") { return null; }
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  }
  async function inflate(bytes) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  }
  async function encodeShare(langId) {
    var payload = { f: proj.files.map(function (f) { return [f.name, f.text]; }), a: proj.active };
    if (stdinEl.value) { payload.i = stdinEl.value; }
    if (argsEl.value) { payload.g = argsEl.value; }
    var bytes = new TextEncoder().encode(JSON.stringify(payload));
    var z = await deflate(bytes);
    return z ? langId + ":p:" + b64url(z) : langId + ":q:" + b64url(bytes);
  }
  async function decodeShare(hash) {
    var m = /^#?([a-z]+):([zupq]):([A-Za-z0-9_-]+)$/.exec(hash);
    if (!m || !byId[m[1]]) { return null; }
    var bytes = unb64url(m[3]);
    if (m[2] === "z" || m[2] === "p") {
      if (typeof DecompressionStream !== "function") { return null; }
      bytes = await inflate(bytes);
    }
    var text = new TextDecoder().decode(bytes);
    if (m[2] === "z" || m[2] === "u") {
      var lang = byId[m[1]];
      return { lang: m[1], files: [{ name: mainName(lang), text: text }].concat((lang.starter || []).map(clone)), active: 0 };
    }
    var p = JSON.parse(text);
    return { lang: m[1], files: p.f.map(function (x) { return { name: x[0], text: x[1] }; }), active: p.a || 0, stdin: p.i, args: p.g };
  }
  shareBtn.addEventListener("click", function () {
    if (!current) { return; }
    stash();
    encodeShare(current.lang.id).then(function (h) {
      if (h.length > HASH_CAP) {
        note("This project is " + fmtBytes(h.length) + " as a link and a link holds " + fmtBytes(HASH_CAP) + ". Export a zip instead, under Projects.");
        setStatus("Too big for a link", "bad");
        return;
      }
      var url = location.origin + location.pathname + "#" + h;
      history.replaceState(null, "", "#" + h);
      var done = function () {
        var old = shareBtn.textContent;
        shareBtn.textContent = "Link copied";
        setTimeout(function () { shareBtn.textContent = old; }, 1400);
      };
      if (navigator.clipboard) { navigator.clipboard.writeText(url).then(done, done); } else { done(); }
    });
  });

  /* ---- projects: named, and as zips ----
     The zip is written by hand, stored not deflated, the same shape as the
     one SayerOS's filesystem writes (assets/js/os-fs.js): that writer is
     bound to its IndexedDB tree and offers no way in for a list of files,
     so the sixty lines are here again rather than the tree being touched. */
  var projName = $("projName"), projList = $("projList");
  function savedList() { return jsonGet("saved", []); }
  function renderSaved() {
    var list = savedList();
    projList.textContent = "";
    if (!list.length) { var o = document.createElement("option"); o.value = ""; o.textContent = "No saved projects yet"; projList.appendChild(o); return; }
    list.forEach(function (p, i) {
      var o = document.createElement("option");
      o.value = String(i);
      o.textContent = p.name + " (" + (byId[p.lang] ? byId[p.lang].name : p.lang) + ", " + p.files.length + (p.files.length === 1 ? " file)" : " files)");
      projList.appendChild(o);
    });
  }
  function saveProject() {
    if (!current) { return; }
    stash();
    var name = (projName.value || "").trim() || prompt("Project name", mainFile(current.lang).name.replace(/\.[^.]+$/, ""));
    if (!name) { return; }
    projName.value = name;
    var list = savedList().filter(function (p) { return p.name !== name; });
    list.unshift({ name: name, lang: current.lang.id, files: proj.files.map(function (f) { return { name: f.name, text: f.text }; }),
                   stdin: stdinEl.value, args: argsEl.value, at: Date.now() });
    lsSet("saved", JSON.stringify(list.slice(0, 40)));
    renderSaved();
    projList.value = "0";
    note("Saved as " + name + ".");
  }
  $("projSave").addEventListener("click", saveProject);
  saveBtn.addEventListener("click", saveProject);
  $("projLoad").addEventListener("click", function () {
    var p = savedList()[+projList.value];
    if (!p) { return; }
    projName.value = p.name;
    stdinEl.value = p.stdin || ""; argsEl.value = p.args || "";
    lsSet("stdin", stdinEl.value); lsSet("args", argsEl.value);
    choose(p.lang, p.files, 0);
    note("Loaded " + p.name + ".");
  });
  $("projDelete").addEventListener("click", function () {
    var list = savedList(), i = +projList.value;
    if (!list[i] || !confirm("Delete the saved project " + list[i].name + "?")) { return; }
    list.splice(i, 1);
    lsSet("saved", JSON.stringify(list));
    renderSaved();
  });
  $("projNew").addEventListener("click", function () {
    if (!current || !confirm("Start again with the example for " + current.lang.name + "? The files here are replaced.")) { return; }
    setProject(starter(current.lang), 0);
    projName.value = "";
  });

  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) { c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); } t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) { c = CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zipOf(entries) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    var d = new Date();
    var dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    var dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    entries.forEach(function (e) {
      var name = enc.encode(e.name), data = e.data instanceof Uint8Array ? e.data : enc.encode(e.data);
      var crc = crc32(data);
      var lh = new Uint8Array(30 + name.length), lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true);
      lv.setUint16(10, dosTime, true); lv.setUint16(12, dosDate, true); lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true);
      lh.set(name, 30);
      var ch = new Uint8Array(46 + name.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true); cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true);
      ch.set(name, 46);
      parts.push(lh, data); central.push(ch);
      offset += lh.length + data.length;
    });
    var cdSize = central.reduce(function (n, c) { return n + c.length; }, 0);
    var end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [end]), { type: "application/zip" });
  }
  /* read from the central directory; deflated entries come in through
     DecompressionStream */
  async function unzip(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf), eocd = -1;
    for (var i = u8.length - 22; i >= 0 && i > u8.length - 22 - 65536; i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) { throw new Error("That is not a zip."); }
    var count = dv.getUint16(eocd + 10, true), at = dv.getUint32(eocd + 16, true), out = [];
    var dec = new TextDecoder();
    for (var k = 0; k < count; k++) {
      if (dv.getUint32(at, true) !== 0x02014b50) { break; }
      var method = dv.getUint16(at + 10, true), csize = dv.getUint32(at + 20, true), usize = dv.getUint32(at + 24, true);
      var nlen = dv.getUint16(at + 28, true), xlen = dv.getUint16(at + 30, true), clen = dv.getUint16(at + 32, true);
      var lho = dv.getUint32(at + 42, true);
      var name = dec.decode(u8.subarray(at + 46, at + 46 + nlen));
      var lnlen = dv.getUint16(lho + 26, true), lxlen = dv.getUint16(lho + 28, true);
      var start = lho + 30 + lnlen + lxlen;
      var data = u8.slice(start, start + csize);
      if (method === 8) { data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()); }
      else if (method !== 0) { throw new Error(name + " uses a compression this page cannot read."); }
      if (!/\/$/.test(name)) { out.push({ name: name, data: data, size: usize }); }
      at += 46 + nlen + xlen + clen;
    }
    return out;
  }
  $("zipOut").addEventListener("click", function () {
    if (!current) { return; }
    stash();
    var entries = proj.files.map(function (f) { return { name: f.name, data: f.text }; });
    var metaJson = { lang: current.lang.id, main: mainFile(current.lang).name, stdin: stdinEl.value, args: argsEl.value, name: projName.value || "" };
    entries.push({ name: "code-runner.json", data: JSON.stringify(metaJson, null, 2) });
    var blob = zipOf(entries);
    var name = ((projName.value || "").trim() || mainFile(current.lang).name.replace(/\.[^.]+$/, "") || "project") + ".zip";
    var saver = (window.Shell && window.Shell.saveFile) || (window.OSFS && window.OSFS.saveFile);
    if (saver) {
      Promise.resolve(saver(blob, name, "/Documents/Code")).then(function (r) {
        note(r && r.saved ? "Saved to Files as " + r.path + "." : "Exported " + name + ", " + fmtBytes(blob.size) + ".");
      }, function () { note("Exported " + name + "."); });
    } else {
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      note("Exported " + name + ", " + fmtBytes(blob.size) + ".");
    }
  });
  var zipFile = $("zipFile");
  $("zipIn").addEventListener("click", function () { zipFile.value = ""; zipFile.click(); });
  zipFile.addEventListener("change", function () {
    var f = zipFile.files && zipFile.files[0];
    if (!f) { return; }
    f.arrayBuffer().then(unzip).then(function (entries) {
      var dec = new TextDecoder();
      var metaEntry = entries.filter(function (e) { return /(^|\/)code-runner\.json$/.test(e.name); })[0];
      var m = null;
      if (metaEntry) { try { m = JSON.parse(dec.decode(metaEntry.data)); } catch (e) {} }
      var prefix = metaEntry && metaEntry.name.indexOf("/") >= 0 ? metaEntry.name.slice(0, metaEntry.name.lastIndexOf("/") + 1) : "";
      var files = [];
      entries.forEach(function (e) {
        if (e === metaEntry || e.size > 512 * 1024) { return; }
        var name = prefix && e.name.indexOf(prefix) === 0 ? e.name.slice(prefix.length) : e.name;
        if (/(^|\/)\./.test(name) || /^__MACOSX/.test(name)) { return; }
        var text = dec.decode(e.data);
        if (/�/.test(text.slice(0, 2000))) { return; }
        files.push({ name: name, text: text });
      });
      if (!files.length) { note("Nothing in that zip could be opened as text."); return; }
      var langId = m && byId[m.lang] ? m.lang : guessLang(files);
      if (m) { stdinEl.value = m.stdin || ""; argsEl.value = m.args || ""; projName.value = m.name || ""; lsSet("stdin", stdinEl.value); lsSet("args", argsEl.value); }
      var mainIdx = 0;
      if (m && m.main) { files.forEach(function (x, i) { if (x.name === m.main) { mainIdx = i; } }); }
      choose(langId, files, mainIdx);
      note("Imported " + files.length + (files.length === 1 ? " file" : " files") + " from " + f.name + ".");
    }, function (e) { note("Could not read " + f.name + ": " + (e && e.message || e)); });
  });
  function guessLang(files) {
    var best = null, score = {};
    files.forEach(function (f) {
      var ext = (f.name.match(/\.([^.]+)$/) || [])[1];
      LANGS.forEach(function (l) { if (l.ext === ext || (l.id === "javascript" && ext === "mjs")) { score[l.id] = (score[l.id] || 0) + 1; } });
    });
    Object.keys(score).forEach(function (k) { if (!best || score[k] > score[best]) { best = k; } });
    return best || (current ? current.lang.id : "javascript");
  }

  /* ---- libraries ---- */
  var STDLIB = {
    javascript: "Everything the browser's engine has: Math, Intl, JSON, Map and Set, typed arrays, BigInt, Promise, fetch is blocked (nothing leaves the tab). In the page: the DOM, canvas 2D and WebGL, SVG, Web Audio, requestAnimationFrame.",
    typescript: "Type checked against lib.es2022 and lib.dom, then run as JavaScript with the same libraries; the six libraries below are declared as any.",
    coffeescript: "Compiled to JavaScript; the same libraries as JavaScript.",
    html: "The page's own platform: CSS, the DOM, canvas, SVG, Web Audio. <script type=\"module\"> may import the six libraries by name; p5 also as <script src=\"/runtimes/" + JSLIBS.dir + "/p5.js\"> for global mode.",
    css: "Everything the browser's CSS engine has, on a document you edit.",
    python: "The whole standard library except tkinter and anything that opens a socket. On this site, fetched on first import:",
    lua: "The standard library: string, table, math, io (reading Input), os.time and os.clock, coroutine, utf8.",
    ruby: "The standard library: json, set, date, time, securerandom, matrix, prime, bigdecimal, stringio, and the core classes.",
    php: "The core extensions of php-wasm: standard, json, mbstring, ctype, date, pcre, spl, tokenizer, dom, xml, simplexml, sqlite3 and pdo_sqlite.",
    sql: "SQLite with json1, fts5, rtree and the math functions.",
    r: "base, stats, utils, graphics and grDevices, methods, datasets, grid, splines, tools. Plots go to the pane. install.packages() cannot reach a repository from here.",
    perl: "The core modules of Perl 5.30: strict, warnings, List::Util, Data::Dumper, POSIX, Time::HiRes, JSON::PP, File::Spec, Storable. No XS beyond what WebPerl builds in.",
    prolog: "Tau Prolog's lists, format, charsio, random and statistics libraries, loaded for you.",
    scheme: "R7RS small, with BiwaScheme's srfi-1 lists, srfi-13 strings and hashtables.",
    lisp: "The subset of Common Lisp JSCL compiles: format, loop, defstruct, conditions, sequences, strings, hash tables, packages.",
    clojure: "clojure.core, clojure.string, clojure.set, clojure.walk, clojure.edn and clojure.pprint as SCI provides them.",
    c: "The wasi-libc that wasm-clang ships: stdio, stdlib, string, math, time, ctype, and libc++ headers. No threads, no sockets.",
    wat: "The imports the page provides: env.print, env.print_i32, env.print_f64, and WASI fd_write and proc_exit.",
    forth: "WAForth's core and core extension words, upper case.",
    basic: "QBasic's PRINT, INPUT is not wired, FOR and WHILE, SUB and FUNCTION, DIM, string functions, RND and TIMER."
  };
  var PYLIBS = [
    ["numpy", "2.4.6", 2918760, "import numpy as np\nprint(np.linspace(0, 1, 5))"],
    ["pandas", "3.0.2", 4177814 + 300000, "import pandas as pd\nprint(pd.DataFrame({'a': [1, 2], 'b': [3, 4]}).describe())"],
    ["matplotlib", "3.10.8", 6877000 + 2400000, "import matplotlib.pyplot as plt\nplt.plot([1, 4, 9, 16]); plt.show()"],
    ["scipy", "1.18.0", 13880000, "from scipy import integrate\nprint(integrate.quad(lambda x: x ** 2, 0, 1))"],
    ["sympy", "1.14.0", 4120000 + 430000, "from sympy import symbols, expand\nx = symbols('x'); print(expand((x + 1) ** 4))"],
    ["pillow", "12.2.0", 1027000, "from PIL import Image\nim = Image.new('RGB', (200, 100), (245, 245, 247)); im.show()"],
    ["networkx", "3.6.1", 1060000 + 720000, "import networkx as nx\nG = nx.petersen_graph(); print(nx.diameter(G))"],
    ["turtle", "this page's own", 0, "import turtle\nturtle.forward(100); turtle.left(120); turtle.forward(100)"],
    ["requests", "a shim", 0, "import requests\nrequests.get('https://example.com')  # explains why it cannot"]
  ];
  function renderLibs(lang) {
    var host = $("libsIn");
    host.textContent = "";
    var p = document.createElement("p"); p.className = "cr-lib-std"; p.textContent = STDLIB[lang.id] || lang.io;
    host.appendChild(p);
    var list = null;
    if (lang.id === "python") {
      list = PYLIBS.map(function (l) { return { name: l[0], version: l[1], size: l[2], example: l[3] }; });
    } else if (lang.family === "js" || lang.id === "html") {
      list = JSLIBS.list.map(function (l) { return { name: l.name, version: l.version, size: l.size, example: lang.id === "html" ? '<script type="module">\n' + l.example + '\n</script>' : l.example }; });
    }
    if (!list) { return; }
    var ul = document.createElement("div"); ul.className = "cr-lib-list";
    list.forEach(function (l) {
      var d = document.createElement("div"); d.className = "cr-lib";
      var b = document.createElement("b"); b.textContent = l.name + " " + l.version;
      var sz = document.createElement("span"); sz.className = "sz";
      sz.textContent = l.size ? fmtMB(l.size) + (l.name === "pandas" || l.name === "matplotlib" || l.name === "sympy" || l.name === "networkx" ? " with what it needs" : "") : "built in";
      var c = document.createElement("code"); c.textContent = l.example;
      var btn = document.createElement("button"); btn.type = "button"; btn.className = "btn"; btn.textContent = "Insert";
      btn.addEventListener("click", function () {
        var s = code.selectionStart;
        code.setRangeText(l.example + "\n", s, s, "end");
        code.dispatchEvent(new Event("input"));
        code.focus();
      });
      d.appendChild(b); d.appendChild(btn); d.appendChild(sz); d.appendChild(c);
      ul.appendChild(d);
    });
    host.appendChild(ul);
  }

  /* ---- choosing a language ---- */
  function describe(lang) {
    var parts = [lang.version];
    if (lang.size) { parts.push(fmtMB(lang.size) + " download, kept by the browser"); }
    parts.push(lang.multi || "");
    meta.textContent = parts.filter(Boolean).join(" · ");
    ioNote.textContent = lang.io || "";
    targetWrap.hidden = lang.family !== "js";
    exampleSel.textContent = "";
    var o0 = document.createElement("option"); o0.value = ""; o0.textContent = "Examples"; exampleSel.appendChild(o0);
    var o1 = document.createElement("option"); o1.value = "hello"; o1.textContent = "Hello"; exampleSel.appendChild(o1);
    (lang.examples || []).forEach(function (ex, i) {
      var o = document.createElement("option"); o.value = String(i); o.textContent = ex.name; exampleSel.appendChild(o);
    });
    renderLibs(lang);
  }
  function choose(id, files, active) {
    var lang = byId[id] || LANGS[0];
    langSel.value = lang.id;
    lsSet("lang", lang.id);
    if (current) { stash(); saveProj(); }
    clearOut();
    if (frame) { frame.remove(); frame = null; frameMode = null; galleryReady = false; }
    if (!lang.frame && !paneUsed) { showPane(false); }
    if (lang.frame) { showPane(true); }
    boot(lang);
    describe(lang);
    ruffButtons(lang);
    var p = files ? { files: files, active: active || 0 } : loadProj(lang);
    views = {};
    setProject(p.files, p.active);
    stExit.textContent = "none"; stTime.textContent = "0 ms"; stMem.textContent = "n/a";
  }
  langSel.addEventListener("change", function () { choose(langSel.value); });

  /* ---- Ruff, for Python ----
     Format and Check work on the open file. The 10 MB of WebAssembly is
     fetched the first time either is pressed, not with the page. */
  var ruffBtns = [$("ruffFormat"), $("ruffCheck")], ruffFixBtn = $("ruffFix");
  var ruffWs = null, ruffFixes = [];
  function ruffButtons(lang) {
    ruffBtns.forEach(function (b) { b.hidden = lang.id !== "python"; });
    ruffFixBtn.hidden = true; ruffFixes = [];
  }
  function loadRuff() {
    if (ruffWs) { return ruffWs; }
    setStatus("Fetching Ruff");
    ruffWs = import("/assets/js/vendor/ruff/ruff_wasm.js").then(function (m) {
      return m.default({ module_or_path: "/assets/js/vendor/ruff/ruff_wasm_bg.wasm" }).then(function () {
        var s = m.Workspace.defaultSettings();
        /* the defaults plus warnings, likely bugs and import order */
        s["lint"] = Object.assign({}, s["lint"], { select: ["E4", "E7", "E9", "F", "W", "B", "I"] });
        return new m.Workspace(s, m.PositionEncoding.Utf16);
      });
    });
    ruffWs.catch(function () { ruffWs = null; });
    return ruffWs;
  }
  function ruffFile() {
    var f = proj.files[proj.active];
    return f && /\.py$/i.test(f.name) ? f : null;
  }
  /* replaces the editor text as one edit, so Ctrl+Z takes it back */
  function replaceCode(text) {
    if (text === code.value) { return; }
    code.focus(); code.select();
    if (!document.execCommand("insertText", false, text)) {
      code.value = text; code.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  /* a syntax error comes back as a byte range; the line is what helps */
  function ruffFail(e) {
    var msg = String(e && e.message || e).split("\n")[0], f = ruffFile();
    var m = /\s*at byte range (\d+)\.\.\d+\s*$/.exec(msg);
    if (m && f) {
      var upto = new TextEncoder().encode(code.value).slice(0, +m[1]);
      msg = 'File "' + f.name + '", line ' + new TextDecoder().decode(upto).split("\n").length + ": " + msg.slice(0, m.index);
    }
    clearOut(); ruffFixBtn.hidden = true;
    setStatus("Ruff could not read it", "bad");
    write("stderr", msg + "\n");
    flush(); markError();
  }
  function ruffFormat() {
    var f = ruffFile();
    if (!f) { setStatus("Format works on .py files"); return; }
    loadRuff().then(function (ws) {
      var before = code.value, after = ws.format(before);
      replaceCode(after);
      setStatus(after === before ? "Already formatted" : "Formatted " + f.name, "ok");
    }).catch(ruffFail);
  }
  function ruffCheck() {
    var f = ruffFile();
    if (!f) { setStatus("Check works on .py files"); return; }
    loadRuff().then(function (ws) {
      var diags = ws.check(code.value);
      clearOut();
      ruffFixes = diags.filter(function (d) { return d.fix && d.fix.edits.length; });
      diags.forEach(function (d) {
        write("stderr", 'File "' + f.name + '", line ' + d.start_location.row + ", column " + d.start_location.column + ": " +
          (d.code === "invalid-syntax" ? "Syntax error: " : d.code ? d.code + " " : "") + d.message + (d.fix ? " (Fix mends this)" : "") + "\n");
      });
      if (!diags.length) { note("Ruff found nothing wrong in " + f.name + "."); }
      flush(); markError();
      ruffFixBtn.hidden = !ruffFixes.length;
      setStatus(diags.length ? diags.length + (diags.length === 1 ? " problem" : " problems") +
        (ruffFixes.length ? ", " + ruffFixes.length + " fixable" : "") : "Nothing wrong", diags.length ? "bad" : "ok");
    }).catch(ruffFail);
  }
  /* every fix's edits, applied from the end of the file backwards so the
     earlier positions still hold; an edit overlapping one already taken waits
     for the next check */
  function ruffFix() {
    var text = code.value, starts = [0];
    for (var i = 0; i < text.length; i++) { if (text.charCodeAt(i) === 10) { starts.push(i + 1); } }
    function at(loc) { return (starts[loc.row - 1] !== undefined ? starts[loc.row - 1] : text.length) + loc.column - 1; }
    var edits = [];
    ruffFixes.forEach(function (d) {
      d.fix.edits.forEach(function (e) { edits.push({ a: at(e.location), b: at(e.end_location), t: e.content || "" }); });
    });
    edits.sort(function (x, y) { return y.a - x.a || y.b - x.b; });
    var floor = Infinity;
    edits.forEach(function (e) {
      if (e.b > floor) { return; }
      text = text.slice(0, e.a) + e.t + text.slice(e.b); floor = e.a;
    });
    replaceCode(text);
    ruffCheck();
  }
  $("ruffFormat").addEventListener("click", ruffFormat);
  $("ruffCheck").addEventListener("click", ruffCheck);
  ruffFixBtn.addEventListener("click", ruffFix);
  document.addEventListener("keydown", function (e) {
    if (e.shiftKey && e.altKey && (e.key === "F" || e.key === "f" || e.code === "KeyF") && !$("ruffFormat").hidden) {
      e.preventDefault(); ruffFormat();
    }
  });
  exampleSel.addEventListener("change", function () {
    if (!current || exampleSel.value === "") { return; }
    var lang = current.lang;
    var files = exampleSel.value === "hello" ? starter(lang) : clone(lang.examples[+exampleSel.value].files);
    setProject(files, 0);
    exampleSel.value = "";
    code.focus();
  });
  targetSel.addEventListener("change", function () { lsSet("target", targetSel.value); });
  stdinEl.addEventListener("input", function () { lsSet("stdin", stdinEl.value); });
  argsEl.addEventListener("input", function () { lsSet("args", argsEl.value); });

  /* ---- credits ---- */
  (function () {
    var host = $("credits");
    var p = document.createElement("p");
    p.textContent = "Every runtime and library is open source, pinned to a version. In order:";
    host.appendChild(p);
    var ul = document.createElement("ul");
    LANGS.forEach(function (l) {
      if (!l.dir) { return; }
      var li = document.createElement("li");
      li.appendChild(document.createTextNode(l.name + ": " + l.version + ". "));
      if (l.link) {
        var a = document.createElement("a"); a.href = l.link; a.target = "_blank"; a.rel = "noopener"; a.textContent = l.licence.split(",")[0];
        li.appendChild(a);
        li.appendChild(document.createTextNode(l.licence.slice(l.licence.split(",")[0].length) + (l.licenceFile ? ", " : ".")));
        if (l.licenceFile) {
          var lic = document.createElement("a"); lic.href = "/runtimes/" + l.dir + "/" + l.licenceFile; lic.textContent = "licence text";
          li.appendChild(lic); li.appendChild(document.createTextNode("."));
        }
      } else {
        li.appendChild(document.createTextNode(l.licence));
      }
      ul.appendChild(li);
    });
    var lj = document.createElement("li");
    lj.appendChild(document.createTextNode("JavaScript libraries: " + JSLIBS.list.map(function (l) { return l.name + " " + l.version; }).join(", ") + ", each under its own MIT licence, "));
    var la = document.createElement("a"); la.href = "/runtimes/" + JSLIBS.dir + "/LICENSE.lodash"; la.textContent = "licence texts"; lj.appendChild(la);
    lj.appendChild(document.createTextNode(" beside each file. Python wheels: the builds Pyodide publishes for this release, under their own licences (BSD for numpy, pandas, scipy, sympy, networkx; the matplotlib licence; the HPND licence for pillow)."));
    ul.appendChild(lj);
    host.appendChild(ul);
  })();

  /* ---- start ---- */
  stdinEl.value = lsGet("stdin") || "";
  argsEl.value = lsGet("args") || "";
  var savedLimit = +lsGet("limit");
  if (savedLimit >= 1) { limitEl.value = savedLimit; }
  targetSel.value = lsGet("target") || "auto";
  renderSaved();
  paneUsed = lsGet("paneOn") === "1";
  showPane(paneUsed);
  var wanted = lsGet("lang") || "javascript";
  if (location.hash.length > 1) {
    decodeShare(location.hash).then(function (s) {
      if (s) {
        if (s.stdin !== undefined) { stdinEl.value = s.stdin || ""; }
        if (s.args !== undefined) { argsEl.value = s.args || ""; }
        choose(s.lang, s.files, s.active);
        note("Opened from a link. It is kept here now, so edits stay.");
      } else { choose(wanted); }
    }, function () { choose(wanted); });
  } else {
    choose(wanted);
  }
})();
