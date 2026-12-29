/* The site's own right-click menu.

   Over a link it offers the link, over a picture the picture, over a game's
   board or a canvas nothing at all (a right click there does nothing useful
   and the browser's menu over a game read as a fault), and anywhere else the
   page: back, forward, reload, search, the page's address, and on a game its
   fullscreen. Text fields keep the browser's own menu, because that is where
   paste and spelling live; so does anything a page already handles itself
   (a flag in minesweeper), and shift with a right click always gives the
   browser's menu.

   The same file holds the shortcuts that open the page's source or save it,
   which do nothing here. That stops the casual look, not a determined one:
   anything a browser runs, a browser can be made to show. */
(function () {
  "use strict";
  if (document.documentElement.classList.contains("os-frame")) { return; }
  var menu = null, items = [], at = -1;

  function close() {
    if (!menu) { return; }
    var m = menu; menu = null; items = []; at = -1;
    m.classList.add("out");
    setTimeout(function () { if (m.parentNode) { m.parentNode.removeChild(m); } }, 140);
  }
  function copy(text) {
    try { navigator.clipboard.writeText(text); } catch (e) {}
  }
  function row(label, fn, key) {
    return { label: label, fn: fn, key: key || "" };
  }
  function build(rows, x, y) {
    close();
    var m = document.createElement("div");
    m.className = "ctx";
    m.setAttribute("role", "menu");
    rows.forEach(function (r) {
      if (r === "-") { var s = document.createElement("div"); s.className = "ctx-sep"; m.appendChild(s); return; }
      var b = document.createElement("button");
      b.type = "button"; b.className = "ctx-i"; b.setAttribute("role", "menuitem");
      b.innerHTML = '<span></span><kbd></kbd>';
      b.firstChild.textContent = r.label; b.lastChild.textContent = r.key;
      b.addEventListener("click", function () { close(); r.fn(); });
      b.addEventListener("pointerenter", function () { focusAt(items.indexOf(b)); });
      m.appendChild(b); items.push(b);
    });
    document.body.appendChild(m);
    var w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(x, window.innerWidth - w - 8)) + "px";
    m.style.top = Math.max(8, Math.min(y, window.innerHeight - h - 8)) + "px";
    m.style.transformOrigin = (x + w > window.innerWidth - 8 ? "right" : "left") + " " + (y + h > window.innerHeight - 8 ? "bottom" : "top");
    menu = m;
  }
  function focusAt(i) {
    if (!items.length) { return; }
    at = (i + items.length) % items.length;
    items.forEach(function (b, k) { b.classList.toggle("on", k === at); });
    items[at].focus({ preventScroll: true });
  }

  document.addEventListener("contextmenu", function (e) {
    if (e.shiftKey || e.defaultPrevented) { close(); return; }
    var t = e.target;
    if (!t || !t.closest) { return; }
    if (t.closest("input, textarea, select, [contenteditable], .sel-ok")) { close(); return; }
    e.preventDefault();
    var a = t.closest("a[href]"), img = t.closest("img");
    var sel = String(window.getSelection ? window.getSelection() : "").trim();
    var rows = [];
    if (a) {
      var href = a.href;
      rows.push(row("Open", function () { location.href = href; }));
      rows.push(row("Open in a new tab", function () { window.open(href, "_blank", "noopener"); }));
      rows.push(row("Copy the link", function () { copy(href); }));
    } else if (img && img.currentSrc) {
      var src = img.currentSrc;
      rows.push(row("Open the picture", function () { window.open(src, "_blank", "noopener"); }));
      rows.push(row("Copy the picture's link", function () { copy(src); }));
    } else if (t.closest("canvas, .g-stage, .orr-canvas")) {
      /* a board, a picture, a game: nothing to offer, and nothing shown */
      close(); return;
    }
    if (sel) { if (rows.length) { rows.push("-"); } rows.push(row("Copy", function () { copy(sel); }, "ctrl C")); }
    if (rows.length) { rows.push("-"); }
    rows.push(row("Back", function () { history.back(); }));
    rows.push(row("Forward", function () { history.forward(); }));
    rows.push(row("Reload", function () { location.reload(); }));
    rows.push("-");
    if (window.Palette && window.Palette.open) { rows.push(row("Search the site", function () { window.Palette.open(); }, "ctrl K")); }
    if (window.SiteFS && window.SiteFS.can()) {
      rows.push(row(window.SiteFS.on() ? "Exit fullscreen" : "Fullscreen", function () { window.SiteFS.toggle(); }, "F"));
    }
    rows.push(row("Copy this page's link", function () { copy(location.origin + location.pathname); }));
    build(rows, e.clientX, e.clientY);
  });
  document.addEventListener("pointerdown", function (e) { if (menu && !menu.contains(e.target)) { close(); } }, true);
  window.addEventListener("blur", close);
  window.addEventListener("resize", close);
  window.addEventListener("scroll", close, { passive: true });
  document.addEventListener("keydown", function (e) {
    if (menu) {
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key === "ArrowDown") { e.preventDefault(); focusAt(at + 1); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); focusAt(at - 1); return; }
    }
    /* view source, save page, and the developer tools' own keys */
    var k = (e.key || "").toLowerCase(), c = e.ctrlKey || e.metaKey;
    if (k === "f12" || (c && (k === "u" || k === "s")) ||
        (c && e.shiftKey && (k === "i" || k === "j" || k === "c")) ||
        (e.metaKey && e.altKey && (k === "i" || k === "j" || k === "u"))) {
      e.preventDefault();
    }
  }, true);
  /* a drag of a picture or a link out of the page is not a way to take it either */
  document.addEventListener("dragstart", function (e) {
    if (e.target && e.target.closest && e.target.closest("img, a") && !e.target.closest("[draggable=true]")) { e.preventDefault(); }
  });
})();
