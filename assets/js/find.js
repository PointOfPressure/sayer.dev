/* Ctrl F, the site's own.

   A capsule drops in under the bar; what is typed is found across the page
   and lit with the CSS Custom Highlight API, which paints over text without
   touching it, so nothing on the page moves, splits or loses its handlers.
   Enter goes to the next, Shift and Enter the one before, Escape puts it
   away and takes the highlights with it. A browser without the API keeps its
   own find bar: this only takes the key where it can do the whole job. */
(function () {
  "use strict";
  if (document.documentElement.classList.contains("os-frame")) { return; }
  if (!(window.CSS && CSS.highlights && window.Highlight)) { return; }
  var bar = null, input = null, countEl = null, ranges = [], at = -1, timer = 0, closing = 0;
  var SKIP = "script, style, noscript, svg, .find, .pal-scrim, .ctx, [hidden], [aria-hidden='true']";

  function build() {
    bar = document.createElement("div");
    bar.className = "find"; bar.hidden = true;
    bar.innerHTML =
      '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">' +
      '<circle cx="7" cy="7" r="4.6"/><path d="M10.4 10.4 14 14"/></svg>' +
      '<input type="text" aria-label="Find on this page" placeholder="Find on this page" spellcheck="false" autocomplete="off">' +
      '<span class="find-n" aria-live="polite"></span>' +
      '<button type="button" data-f="prev" aria-label="Previous match"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg></button>' +
      '<button type="button" data-f="next" aria-label="Next match"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>' +
      '<button type="button" data-f="close" aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M7 7l10 10M17 7L7 17"/></svg></button>';
    document.body.appendChild(bar);
    input = bar.querySelector("input"); countEl = bar.querySelector(".find-n");
    input.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(search, 70); });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); go(at + (e.shiftKey ? -1 : 1)); }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    });
    bar.addEventListener("click", function (e) {
      var b = e.target.closest("[data-f]");
      if (!b) { return; }
      var f = b.getAttribute("data-f");
      if (f === "close") { close(); } else { go(at + (f === "next" ? 1 : -1)); input.focus(); }
    });
  }

  function search() {
    var q = input.value.trim().toLowerCase();
    ranges = []; at = -1;
    if (q) {
      var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode: function (n) {
          var p = n.parentElement;
          if (!p || !n.nodeValue.trim() || p.closest(SKIP)) { return NodeFilter.FILTER_REJECT; }
          return p.getClientRects().length ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        }
      });
      var n;
      while ((n = w.nextNode()) && ranges.length < 1500) {
        var t = n.nodeValue.toLowerCase(), i = t.indexOf(q);
        while (i >= 0) {
          var r = new Range(); r.setStart(n, i); r.setEnd(n, i + q.length); ranges.push(r);
          i = t.indexOf(q, i + q.length);
        }
      }
    }
    if (ranges.length) {
      /* the first match below where the page is now, rather than the top */
      at = 0;
      for (var k = 0; k < ranges.length; k++) { if (ranges[k].getBoundingClientRect().top >= 0) { at = k; break; } }
    }
    paint(true);
  }
  function paint(move) {
    CSS.highlights.set("find", new Highlight(...ranges));
    if (at >= 0) { CSS.highlights.set("find-now", new Highlight(ranges[at])); } else { CSS.highlights.delete("find-now"); }
    countEl.textContent = !input.value.trim() ? "" : ranges.length ? (at + 1) + " of " + ranges.length : "None";
    bar.classList.toggle("none", !!input.value.trim() && !ranges.length);
    if (move && at >= 0) {
      var el = ranges[at].startContainer.parentElement, r = ranges[at].getBoundingClientRect();
      if (r.top < 90 || r.bottom > window.innerHeight - 40) { el.scrollIntoView({ block: "center", behavior: "smooth" }); }
    }
  }
  function go(i) {
    if (!ranges.length) { return; }
    at = (i + ranges.length) % ranges.length;
    paint(true);
  }
  function open() {
    if (!bar) { build(); }
    clearTimeout(closing); bar.classList.remove("out"); bar.hidden = false;
    var sel = String(window.getSelection ? window.getSelection() : "").trim();
    if (sel && sel.length < 60 && sel.indexOf("\n") < 0) { input.value = sel; }
    input.focus(); input.select();
    if (input.value) { search(); }
  }
  function close() {
    if (!bar || bar.hidden) { return; }
    CSS.highlights.delete("find"); CSS.highlights.delete("find-now");
    bar.classList.add("out");
    closing = setTimeout(function () { bar.hidden = true; bar.classList.remove("out"); }, 170);
  }
  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "f" || e.key === "F")) {
      e.preventDefault(); e.stopPropagation(); open();
    } else if (e.key === "Escape" && bar && !bar.hidden && document.activeElement !== input) { close(); }
  }, true);
  window.SiteFind = { open: open, close: close };
})();
