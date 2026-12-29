/* The code browser on a project page.

   The whole repository is already on this origin when the page loads: the
   build fetched it at a pinned commit and wrote two files per project, a
   tree.json listing every path and a blob of every text file's bytes end to
   end. Nothing here talks to GitHub. The only thing that leaves the page is
   the link the visitor clicks.

   A file is one HTTP range request into the blob, so opening a 2 kB file
   costs 2 kB and not the 7 MB the repository is. Where the server will not
   do ranges (a plain python -m http.server, which is what this is tested
   under locally) the answer comes back 200 with the whole blob, and that is
   kept and sliced here instead. Either way it is fetched once.

   Deep links are /projects/<name>/#path/to/file, and the back button walks
   them, because that is what a link to a line of somebody's code is for. */
(function () {
  "use strict";

  var root = document.getElementById("rp");
  if (!root || typeof Hl === "undefined") { return; }

  var ID = root.getAttribute("data-repo");
  var COMMIT = root.getAttribute("data-commit") || "";
  var BASE = "/projects/" + ID + "/";
  var V = COMMIT.slice(0, 8);

  var elTree = document.getElementById("rpTree");
  var elView = document.getElementById("rpView");
  var elCrumb = document.getElementById("rpCrumb");
  var elMeta = document.getElementById("rpMeta");
  var elFind = document.getElementById("rpFind");
  var elToggle = document.getElementById("rpFiles");
  var intro = elView ? elView.innerHTML : "";

  var tree = null;          /* the parsed tree.json */
  var byPath = {};          /* path -> [path, size, kind, part, offset] */
  var nodes = null;         /* the nested directory structure */
  var open = {};            /* directory path -> true when expanded */
  var rows = [];            /* what is on screen, in order, for the keyboard */
  var cur = -1;             /* which of those has the keyboard */
  var here = "";            /* the file being shown */
  var parts = {};           /* part name -> the whole blob, once one is kept */
  var LINES = 2200;         /* lines drawn before the page offers the rest */
  /* Highlighting is a scan of every character, and two files in these
     repositories are minified JSON: 337 kB on a single line. Past these two
     figures the file is shown as it is, plainly, rather than making the tab
     wait on colouring nobody asked for. The page says which. */
  var HL_BYTES = 240 * 1024;
  var HL_LINE = 12000;

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function size(n) {
    if (n < 1024) { return n + " B"; }
    if (n < 1048576) { return (n / 1024).toFixed(n < 10240 ? 1 : 0) + " kB"; }
    return (n / 1048576).toFixed(1) + " MB";
  }

  /* ---------- the tree ---------- */

  function build(files) {
    var rootNode = { name: "", path: "", dirs: {}, files: [] };
    files.forEach(function (f) {
      var bits = f[0].split("/");
      var at = rootNode;
      for (var i = 0; i < bits.length - 1; i++) {
        var p = bits.slice(0, i + 1).join("/");
        if (!at.dirs[bits[i]]) { at.dirs[bits[i]] = { name: bits[i], path: p, dirs: {}, files: [] }; }
        at = at.dirs[bits[i]];
      }
      at.files.push(f);
      byPath[f[0]] = f;
    });
    return rootNode;
  }

  /* directories first, then files, each alphabetical: the order a person
     expects, and the same order every time */
  function children(node) {
    var dirs = Object.keys(node.dirs).sort().map(function (k) { return node.dirs[k]; });
    var files = node.files.slice().sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
    return { dirs: dirs, files: files };
  }

  function rowHtml(kind, path, name, depth, extra) {
    var pad = 12 + depth * 13;
    return '<button class="rp-row ' + kind + (extra || "") + '" type="button" role="treeitem"' +
      ' data-path="' + esc(path) + '" style="padding-left:' + pad + 'px"' +
      (kind === "dir" ? ' aria-expanded="' + (open[path] ? "true" : "false") + '"' : "") +
      '><span class="' + (kind === "dir" ? "rp-tw" : "rp-dot") + '"></span>' +
      '<span class="rp-nm">' + esc(name) + "</span>" +
      (kind === "dir" ? "" : '<span class="rp-sz">' + size(byPath[path][1]) + "</span>") +
      "</button>";
  }

  function draw() {
    var html = [];
    (function walk(node, depth) {
      var kids = children(node);
      kids.dirs.forEach(function (d) {
        html.push(rowHtml("dir", d.path, d.name, depth));
        if (open[d.path]) { walk(d, depth + 1); }
      });
      kids.files.forEach(function (f) {
        html.push(rowHtml("file", f[0], f[0].split("/").pop(), depth,
          (f[2] === "t" ? "" : " bin") + (f[0] === here ? " on" : "")));
      });
    })(nodes, 0);
    elTree.innerHTML = html.join("");
    rows = [].slice.call(elTree.querySelectorAll(".rp-row"));
    mark();
  }

  /* the filter is a flat list of whatever matches, path and all, because a
     tree of one file per folder tells you nothing */
  function drawFound(q) {
    var needle = q.toLowerCase();
    var hits = tree.files.filter(function (f) { return f[0].toLowerCase().indexOf(needle) >= 0; });
    if (!hits.length) {
      elTree.innerHTML = '<p class="rp-empty">No file here has that in its name.</p>';
      rows = []; cur = -1; return;
    }
    elTree.innerHTML = hits.slice(0, 400).map(function (f) {
      return '<button class="rp-row file' + (f[2] === "t" ? "" : " bin") + (f[0] === here ? " on" : "") +
        '" type="button" role="treeitem" data-path="' + esc(f[0]) + '" style="padding-left:12px">' +
        '<span class="rp-dot"></span><span class="rp-nm">' + esc(f[0]) + "</span>" +
        '<span class="rp-sz">' + size(f[1]) + "</span></button>";
    }).join("") + (hits.length > 400
      ? '<p class="rp-empty">' + (hits.length - 400) + " more match, so narrow it.</p>" : "");
    rows = [].slice.call(elTree.querySelectorAll(".rp-row"));
    cur = -1;
    mark();
  }

  function mark() {
    rows.forEach(function (r, i) { r.classList.toggle("cur", i === cur); });
  }

  function expandTo(path) {
    var bits = path.split("/");
    for (var i = 0; i < bits.length - 1; i++) { open[bits.slice(0, i + 1).join("/")] = true; }
  }

  /* ---------- reading a file out of the blob ---------- */

  async function bytes(part, off, len) {
    if (!len) { return new Uint8Array(0); }
    var name = tree.parts[part];
    if (parts[name]) { return parts[name].subarray(off, off + len); }
    var url = BASE + name + (V ? "?v=" + V : "");
    var res = await fetch(url, { headers: { Range: "bytes=" + off + "-" + (off + len - 1) } });
    if (!res.ok && res.status !== 206) { throw new Error("the blob answered " + res.status); }
    var buf = new Uint8Array(await res.arrayBuffer());
    if (res.status === 206) { return buf; }
    /* the whole thing came back, so keep it rather than asking again */
    parts[name] = buf;
    return buf.subarray(off, off + len);
  }

  var DEC = new TextDecoder("utf-8");

  function crumb(path) {
    if (!path) {
      elCrumb.innerHTML = '<b>' + esc(tree.readme || "This project") + "</b>";
      return;
    }
    var bits = path.split("/");
    var html = ['<button type="button" data-to="">' + esc(ID) + "</button>"];
    bits.forEach(function (b, i) {
      html.push('<i>/</i>');
      if (i === bits.length - 1) { html.push("<b>" + esc(b) + "</b>"); }
      else { html.push('<button type="button" data-to="' + esc(bits.slice(0, i + 1).join("/")) + '">' + esc(b) + "</button>"); }
    });
    elCrumb.innerHTML = html.join("");
  }

  function codeHtml(text, lang, from, to) {
    var lines = text.split("\n");
    /* a file that ends with a newline is not a file with a blank last line */
    if (lines.length > 1 && lines[lines.length - 1] === "") { lines.pop(); }
    var colour = text.length <= HL_BYTES;
    var end = Math.min(to, lines.length);
    var out = '<ol class="rp-code" start="' + (from + 1) + '">';
    for (var i = from; i < end; i++) {
      var l = lines[i];
      out += "<li><code>" +
        ((colour && l.length <= HL_LINE ? Hl.render(l, lang) : esc(l)) || "&nbsp;") +
        "</code></li>";
    }
    out += "</ol>";
    if (end < lines.length) {
      out += '<button class="rp-more" type="button" data-from="' + end + '">Show the remaining ' +
        (lines.length - end).toLocaleString("en-GB") + " lines</button>";
    }
    return out;
  }

  async function show(path, push) {
    var f = byPath[path];
    if (!f) { return; }
    here = path;
    if (push !== false && location.hash.slice(1) !== path) {
      location.hash = path;
      return;                       /* the hashchange handler draws it */
    }
    expandTo(path);
    if (!elFind.value) { draw(); }
    else { [].forEach.call(elTree.querySelectorAll(".rp-row"), function (r) {
      r.classList.toggle("on", r.getAttribute("data-path") === path); }); }
    crumb(path);
    root.setAttribute("data-files", "shut");

    var lang = Hl.of(path);
    elMeta.innerHTML = esc(size(f[1])) + (Hl.label(lang) ? " &middot; " + esc(Hl.label(lang)) : "") +
      (f[2] === "t" && f[1] > HL_BYTES ? " &middot; shown plain" : "");

    if (f[2] === "b") {
      elView.innerHTML = '<p class="rp-note">This one is binary, so it is listed and not served. ' +
        "It is <b>" + esc(size(f[1])) + "</b> of bytes that would say nothing on a page. " +
        "It is in the repository on GitHub if you need it.</p>";
      return;
    }
    if (f[2] === "l") {
      elView.innerHTML = '<p class="rp-note">This one is <b>' + esc(size(f[1])) +
        "</b>, past what this site will serve as a single file, so it is listed and not served.</p>";
      return;
    }

    elView.innerHTML = '<p class="rp-note">Reading it&hellip;</p>';
    var text;
    try { text = DEC.decode(await bytes(f[3], f[4], f[1])); }
    catch (e) {
      elView.innerHTML = '<p class="rp-note">That file did not come back: <b>' + esc(e.message) +
        "</b>. A reload usually settles it.</p>";
      return;
    }
    if (here !== path) { return; }   /* something else was clicked while it loaded */

    /* a README is rendered rather than shown as source: it is the one file
       in a repository written to be read rather than run */
    if (/\.(md|markdown)$/i.test(path)) {
      elView.__text = null;
      elView.innerHTML = '<article class="md-body rp-md">' + markdown(text) + "</article>";
      elView.scrollTop = 0;
      return;
    }
    elView.__text = text; elView.__lang = lang;
    elView.innerHTML = codeHtml(text, lang, 0, LINES);
    elView.scrollTop = 0;
  }

  /* A README's links and images point at paths inside the repository, and
     this page has the repository, so a relative link becomes a link into
     this browser. An image is never fetched: the badges point at somebody
     else's server and the screenshots at files that are not served. */
  function markdown(text) {
    if (typeof Markdown !== "object") { return "<pre>" + esc(text) + "</pre>"; }
    return Markdown.render(text, {
      images: false,
      link: function (u) {
        if (/^(https?:|mailto:|#)/i.test(u)) { return u; }
        var p = u.replace(/^\.\//, "").replace(/^\//, "").split("#")[0];
        return byPath[p] ? "#" + p : null;
      },
      code: function (src, lang) { return Hl.render(src, lang && Hl.of("x." + lang) || lang || ""); }
    });
  }

  function showRoot() {
    here = "";
    elMeta.innerHTML = "";
    crumb("");
    elView.innerHTML = intro;
    [].forEach.call(elTree.querySelectorAll(".rp-row.on"), function (r) { r.classList.remove("on"); });
  }

  /* ---------- events ---------- */

  elTree.addEventListener("click", function (e) {
    var row = e.target.closest(".rp-row");
    if (!row) { return; }
    var path = row.getAttribute("data-path");
    if (row.classList.contains("dir")) {
      open[path] = !open[path];
      draw();
      /* the keyboard stays on the folder that was just opened or shut, not
         on whatever row happens to be at that index afterwards */
      cur = rows.indexOf(elTree.querySelector('.rp-row[data-path="' + path.replace(/"/g, '\\"') + '"]'));
      mark();
      return;
    }
    show(path);
  });

  /* up and down walk what is on screen, enter opens, left closes a folder or
     steps out of it, right opens one. The list itself holds the focus, so a
     reader with a keyboard is never tabbing through 1749 buttons. */
  elTree.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) { return; }
    var k = e.key;
    if (k !== "ArrowDown" && k !== "ArrowUp" && k !== "Enter" && k !== " " &&
        k !== "ArrowLeft" && k !== "ArrowRight" && k !== "Home" && k !== "End") { return; }
    e.preventDefault();
    if (!rows.length) { return; }
    if (k === "ArrowDown") { cur = Math.min(rows.length - 1, cur + 1); }
    else if (k === "ArrowUp") { cur = Math.max(0, cur - 1); }
    else if (k === "Home") { cur = 0; }
    else if (k === "End") { cur = rows.length - 1; }
    else if (cur >= 0) {
      var row = rows[cur], path = row.getAttribute("data-path");
      var isDir = row.classList.contains("dir");
      if (k === "Enter" || k === " ") { row.click(); return; }
      if (k === "ArrowRight" && isDir && !open[path]) { row.click(); return; }
      if (k === "ArrowLeft") {
        if (isDir && open[path]) { row.click(); return; }
        var up = path.indexOf("/") > 0 ? path.slice(0, path.lastIndexOf("/")) : "";
        var target = up && elTree.querySelector('.rp-row[data-path="' + up.replace(/"/g, '\\"') + '"]');
        if (target) { cur = rows.indexOf(target); }
      }
    }
    mark();
    if (rows[cur]) { rows[cur].scrollIntoView({ block: "nearest" }); }
  });

  elCrumb.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-to]");
    if (!b) { return; }
    var to = b.getAttribute("data-to");
    if (to) { open[to] = true; }
    location.hash = "";
  });

  elView.addEventListener("click", function (e) {
    var more = e.target.closest(".rp-more");
    if (!more || !elView.__text) { return; }
    var from = parseInt(more.getAttribute("data-from"), 10) || 0;
    more.outerHTML = codeHtml(elView.__text, elView.__lang, from, from + LINES * 4);
  });

  var findTimer = null;
  elFind.addEventListener("input", function () {
    clearTimeout(findTimer);
    findTimer = setTimeout(function () {
      var q = elFind.value.trim();
      if (q) { drawFound(q); } else { draw(); }
    }, 90);
  });
  elFind.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown" && rows.length) { e.preventDefault(); cur = 0; mark(); elTree.focus(); }
    if (e.key === "Escape" && elFind.value) { e.preventDefault(); elFind.value = ""; draw(); }
  });

  if (elToggle) {
    elToggle.addEventListener("click", function () {
      root.setAttribute("data-files", root.getAttribute("data-files") === "open" ? "shut" : "open");
    });
  }

  function fromHash() {
    var want = decodeURIComponent(location.hash.slice(1));
    if (want && byPath[want]) { show(want, false); }
    else { showRoot(); }
  }
  window.addEventListener("hashchange", fromHash);

  /* ---------- start ---------- */

  fetch(BASE + "tree.json" + (V ? "?v=" + V : "")).then(function (r) {
    if (!r.ok) { throw new Error(r.status); }
    return r.json();
  }).then(function (t) {
    tree = t;
    nodes = build(t.files);
    /* the top level only: a tree that arrives with 1749 rows unfolded is a
       wall, not a tree */
    draw();
    fromHash();
  }).catch(function (e) {
    elTree.innerHTML = '<p class="rp-empty">The file list did not load (' + esc(String(e.message || e)) + ").</p>";
  });
})();
