/* palette: jump to anything on the site from any page.
   Ctrl K to open (Cmd K too, for whoever is on a Mac), / as a shortcut when
   you are not already typing, arrows to move, enter to open.

   Drop-in: one script tag, no markup, no dependencies. It injects its own
   styles from the site's material tokens, so it inherits the palette rather
   than restating it. Index comes from window.PALETTE_INDEX if a page wants to
   set it inline, otherwise it is fetched once, when the page goes idle or the
   search button is first pointed at, whichever is sooner. Waiting for the
   first open made the first open wait on two fetches. */
window.Palette = (function () {
  "use strict";

  var SRC = "/search.json";
  /* Every page inlines only the icons it draws, so the palette, which can
     offer any of them, fetches the whole set once alongside the index. */
  var ICON_SRC = "/assets/img/pages.svg";
  var RECENT_KEY = "sayer:palette:recent";
  /* With nothing typed the panel is a shortlist: recent pages and the pinned
     few. Once there is a query it is a search, and a search that stops at
     eight is hiding pages from someone who asked for them, so it shows
     everything that matched and the panel scrolls. */
  var MAX_ROWS = 8;
  var MAX_HITS = 200;
  var SCOPES = ["all", "games", "tools"];

  var items = null, loading = null;
  var root = null, input = null, listEl = null, scopeEl = null, emptyEl = null;
  var open = false, sel = 0, scope = 0, rows = [];

  var reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var closing = 0;
  var vv = window.visualViewport;
  var phone = window.matchMedia ? window.matchMedia("(hover:none),(max-width:620px)") : null;
  var onPhone = false;

  /* ---------- data ---------- */

  function load() {
    if (items) { return Promise.resolve(items); }
    if (window.PALETTE_INDEX) { items = window.PALETTE_INDEX; return Promise.resolve(items); }
    if (!loading) {
      loading = fetch(SRC).then(function (r) { return r.json(); }).then(function (j) {
        items = j;
        return items;
      }).catch(function () { items = []; return items; });
    }
    return loading;
  }

  /* the sprite goes in once, and the rows point at it by page slug */
  var sprite = null;
  function loadIcons() {
    if (sprite || document.getElementById("palIcons")) { return; }
    sprite = true;
    fetch(ICON_SRC).then(function (r) { return r.text(); }).then(function (t) {
      if (document.getElementById("palIcons")) { return; }
      var d = document.createElement("div");
      d.id = "palIcons";
      d.style.display = "none";
      d.setAttribute("aria-hidden", "true");
      d.innerHTML = t;
      document.body.appendChild(d);
    }).catch(function () {});
  }
  function iconFor(url) {
    var slug = String(url || "").replace(/^\/|\/$/g, "");
    return slug ? '<svg class="pal-pi" viewBox="0 0 24 24" aria-hidden="true"><use href="#pi-' +
      slug + '"></use></svg>' : "";
  }

  function recents() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch (e) { return []; }
  }
  function remember(url) {
    try {
      var r = recents().filter(function (u) { return u !== url; });
      r.unshift(url);
      localStorage.setItem(RECENT_KEY, JSON.stringify(r.slice(0, 6)));
    } catch (e) {}
  }

  /* ---------- matching ----------
     Three tiers, best first: the title starts with what you typed, a word in
     the title starts with it, or the letters appear in order somewhere. The
     third tier is what makes "spinv" find Space Invaders, and it is also the
     one that needs a penalty for gaps, or every long description wins. */
  function score(q, text, weight) {
    if (!q) { return 0; }
    var t = text.toLowerCase(), i = t.indexOf(q);
    if (i === 0) { return 1000 * weight; }
    if (i > 0) { return (t[i - 1] === " " || t[i - 1] === "-" ? 700 : 380) * weight - i; }
    /* subsequence */
    var qi = 0, gap = 0, last = -1, hit = 0;
    for (var k = 0; k < t.length && qi < q.length; k++) {
      if (t[k] === q[qi]) {
        if (last >= 0) { gap += k - last - 1; }
        last = k; qi++; hit++;
      }
    }
    if (qi < q.length) { return -1; }
    return Math.max(1, (220 - gap * 4) * weight - hit);
  }

  function rank(q) {
    var out = [], kind = SCOPES[scope];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      /* kinds, not kind: the fractal viewer is listed under both games and
         tools, and scoping to either should still find it */
      if (kind !== "all" &&
          (it.kinds ? it.kinds.indexOf(kind) < 0 : it.kind !== kind)) { continue; }
      if (!q) { out.push({ it: it, s: 0 }); continue; }
      var s = Math.max(
        score(q, it.title, 3),
        score(q, (it.tags || []).join(" "), 1.2),
        score(q, it.desc || "", 0.6)
      );
      if (s > 0) { out.push({ it: it, s: s }); }
    }
    if (q) {
      out.sort(function (a, b) { return b.s - a.s || a.it.title.length - b.it.title.length; });
      /* Everything that matched is shown, so the weak end of the list has to
         be worth showing: "chess" matched fifty eight pages through the
         subsequence tier, which is not a search result, it is the catalogue.
         Anything under a quarter of the best score goes. */
      if (out.length) {
        var floor = out[0].s * 0.22;
        out = out.filter(function (r) { return r.s >= floor; });
      }
    } else {
      /* nothing typed yet: your own recent pages, then the shortlist */
      var rec = recents();
      out.sort(function (a, b) {
        var ai = rec.indexOf(a.it.url), bi = rec.indexOf(b.it.url);
        if (ai < 0) { ai = 99 + (a.it.pin || 99); }
        if (bi < 0) { bi = 99 + (b.it.pin || 99); }
        return ai - bi;
      });
    }
    return out.slice(0, q ? MAX_HITS : MAX_ROWS).map(function (r) { return r.it; });
  }

  /* ---------- markup ---------- */

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /* Bold the letters that actually matched, so a fuzzy hit explains itself. */
  function mark(text, q) {
    if (!q) { return esc(text); }
    var t = text.toLowerCase(), i = t.indexOf(q);
    if (i >= 0) {
      return esc(text.slice(0, i)) + "<b>" + esc(text.slice(i, i + q.length)) + "</b>" + esc(text.slice(i + q.length));
    }
    var out = "", qi = 0;
    for (var k = 0; k < text.length; k++) {
      if (qi < q.length && t[k] === q[qi]) { out += "<b>" + esc(text[k]) + "</b>"; qi++; }
      else { out += esc(text[k]); }
    }
    return out;
  }

  function css() {
    return [
      ".pal-scrim{position:fixed;inset:0;z-index:200;display:flex;align-items:flex-start;",
      /* No backdrop-filter on the scrim or the panel. Two blurs over a page
         that is still animating underneath were repainted on every keystroke
         and every frame, and they were the whole of the lag. */
      "justify-content:center;padding:14vh 20px 20px;background:rgba(0,0,0,.58);}",
      ".pal-scrim[hidden]{display:none;}",
      ".pal{width:min(100%,620px);border-radius:26px;overflow:hidden;",
      /* tinted, and the page shows through it, but no blur: a blur is a
         repaint of everything behind it on every keystroke */
      "background-color:rgba(12,12,14,.9);border:1px solid rgba(255,255,255,.10);",
      "box-shadow:0 30px 90px rgba(0,0,0,.6);}",
      ".pal-top{display:flex;align-items:center;gap:12px;padding:16px 20px;",
      "border-bottom:1px solid rgba(255,255,255,.09);}",
      ".pal-ic{flex:none;color:#ededf0;display:block;}",
      ".pal-in{flex:1;min-width:0;border:0;outline:none;background:transparent;color:#f5f5f7;",
      "font:inherit;font-size:16.5px;letter-spacing:-.01em;}",
      ".pal-in::placeholder{color:#dcdce1;}",
      ".pal-scope{flex:none;cursor:pointer;user-select:none;-webkit-user-select:none;font-size:12.5px;font-weight:550;",
      "color:#ededf0;padding:5px 12px;border-radius:999px;background-color:rgba(255,255,255,.08);}",
      ".pal-list{max-height:min(52vh,420px);overflow-y:auto;overscroll-behavior:contain;padding:8px;}",
      ".pal-row{display:flex;align-items:center;gap:14px;padding:11px 13px;border-radius:16px;",
      "cursor:pointer;text-decoration:none;color:inherit;border:1px solid transparent;}",
      ".pal-row .pal-txt{min-width:0;flex:1;}",
      ".pal-pi{flex:none;width:21px;height:21px;color:#dcdce1;",
      "stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;overflow:visible;}",
      ".pal-row.on .pal-pi{color:#f5f5f7;}",
      ".pal-row h4{margin:0;font-size:14.5px;font-weight:550;letter-spacing:-.02em;color:#dcdce1;",
      "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".pal-row h4 b{color:#f5f5f7;font-weight:600;}",
      ".pal-row p{margin:2px 0 0;font-size:12.5px;line-height:1.45;color:#dcdce1;",
      "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".pal-row .pal-tag{display:none;}",
      ".pal-row .pal-go{flex:none;font-size:13px;color:#ededf0;opacity:0;}",
      ".pal-row.on{background-color:rgba(255,255,255,.09);}",
      ".pal-row.on h4{color:#f5f5f7;}",
      ".pal-row.on .pal-go{opacity:1;}",
      ".pal-empty{padding:26px 20px 30px;text-align:center;color:#ededf0;font-size:14px;}",
      ".pal-foot{display:none;}",
      ".pal-foot kbd{font:inherit;font-size:10.5px;padding:2px 6px;border-radius:6px;color:#ededf0;",
      "background-color:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.09);}",
      /* A phone: the panel sits at the top under the notch, full width, with
         the list running down to the keyboard (draw() sizes it from the visual
         viewport). The key hints are for a keyboard and go. */
      "@media (hover:none),(max-width:620px){",
      ".pal-scrim{padding:calc(8px + env(safe-area-inset-top)) calc(8px + env(safe-area-inset-right)) 8px calc(8px + env(safe-area-inset-left));}",
      /* nearly solid on a phone: the page under it is a column of big type at
         that size, and it read through the rows */
      ".pal{width:100%;border-radius:20px;background-color:rgba(12,12,14,.97);}",
      ".pal-top{padding:12px 16px;}",
      ".pal-list{max-height:60vh;padding:6px;}",
      ".pal-row{min-height:48px;box-sizing:border-box;padding:10px 12px;}",
      ".pal-row h4{font-size:15.5px;color:#f5f5f7;}",
      ".pal-row .pal-go{display:none;}",
      ".pal-foot{display:none;}}",
      "html.pal-lock,html.pal-lock body{overflow:hidden;}",
      "@supports (corner-shape:squircle){.pal{corner-shape:squircle;border-radius:36px;}",
      ".pal-row{corner-shape:squircle;border-radius:22px;}}",
      /* in and out on the same curve; .out is set for the length of the exit
         and the scrim is hidden when it ends */
      ".pal{animation:palIn .22s cubic-bezier(.32,.72,.24,1);}" +
      ".pal-scrim{animation:palFade .16s ease-out;}" +
      /* the way out has keyframes of its own: the same name run in reverse
         is not a new animation to the browser, and it jumped to the end */
      ".pal-scrim.out{animation:palFadeOut .18s ease-in forwards;pointer-events:none;}" +
      ".pal-scrim.out .pal{animation:palOut .18s ease-in forwards;}" +
      "@keyframes palOut{to{transform:translateY(-6px) scale(.985);opacity:0}}" +
      "@keyframes palFadeOut{to{opacity:0}}" +
      "@keyframes palIn{from{transform:translateY(-8px) scale(.985);opacity:0}}" +
      "@keyframes palFade{from{opacity:0}}",
      ".pal-row,.pal-scope{transition:" + (reduced ? "none" : "background-color .12s ease-out,border-color .12s ease-out") + ";}"
    ].join("");
  }

  function build() {
    var style = document.createElement("style");
    style.textContent = css();
    document.head.appendChild(style);

    root = document.createElement("div");
    root.className = "pal-scrim";
    root.hidden = true;
    root.innerHTML =
      '<div class="pal" role="dialog" aria-modal="true" aria-label="Jump to a page">' +
        '<div class="pal-top">' +
          '<svg class="pal-ic" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">' +
            '<circle cx="7" cy="7" r="4.6"></circle><path d="M10.4 10.4 14 14"></path></svg>' +
          '<input class="pal-in" type="text" placeholder="Search" autocomplete="off" spellcheck="false" aria-label="Search">' +
          '<span class="pal-scope" id="palScope">all</span>' +
        '</div>' +
        '<div class="pal-list" id="palList" role="listbox"></div>' +
        '<div class="pal-empty" id="palEmpty" hidden>Nothing matches that.</div>' +
        '<div class="pal-foot">' +
          '<span><kbd>&uarr;</kbd><kbd>&darr;</kbd> move</span>' +
          '<span><kbd>&crarr;</kbd> open</span>' +
          '<span><kbd>tab</kbd> games / tools</span>' +
          '<span><kbd>esc</kbd> close</span>' +
        '</div>' +
      '</div>';
    document.body.appendChild(root);

    input = root.querySelector(".pal-in");
    listEl = root.querySelector("#palList");
    scopeEl = root.querySelector("#palScope");
    emptyEl = root.querySelector("#palEmpty");

    input.addEventListener("input", function () { sel = 0; draw(); });
    input.addEventListener("keydown", onKey);
    root.addEventListener("mousedown", function (e) { if (e.target === root) { close(); } });
    /* tab cycles the scope; a phone has no tab key, so the pill does it too */
    scopeEl.addEventListener("mousedown", function (e) { e.preventDefault(); });
    scopeEl.addEventListener("click", function () {
      scope = (scope + 1) % SCOPES.length; sel = 0; draw();
    });
    /* one listener each for the whole list, not two per row per keystroke */
    listEl.addEventListener("mousemove", function (e) {
      var el = e.target.closest ? e.target.closest(".pal-row") : null;
      if (!el) { return; }
      var i = +el.getAttribute("data-i");
      if (i !== sel) { sel = i; paint(); }
    });
    listEl.addEventListener("click", function (e) {
      var el = e.target.closest ? e.target.closest(".pal-row") : null;
      if (el) { e.preventDefault(); go(+el.getAttribute("data-i")); }
    });
    /* the keyboard coming up on a phone shrinks the visual viewport, not the
       layout one, so the list is sized from it or it runs under the keys */
    if (vv) { vv.addEventListener("resize", function () { onPhone = !!(phone && phone.matches); fit(); }); }
  }

  /* The list's height is worked out on open and when the viewport moves,
     never per keystroke: its top and the viewport's height are both layout
     reads, and taken straight after the list was rebuilt they forced a full
     style and layout pass on every letter typed. */
  function fit() {
    if (!open || !listEl) { return; }
    if (!onPhone) { listEl.style.maxHeight = ""; return; }
    var h = (vv ? vv.height : window.innerHeight) - listEl.getBoundingClientRect().top - 8;
    listEl.style.maxHeight = Math.max(120, Math.round(h)) + "px";
  }

  function draw() {
    var q = input.value.trim().toLowerCase();
    rows = items ? rank(q) : [];
    scopeEl.textContent = SCOPES[scope];
    if (sel >= rows.length) { sel = Math.max(0, rows.length - 1); }

    listEl.innerHTML = rows.map(function (it, i) {
      return '<a class="pal-row' + (i === sel ? " on" : "") + '" href="' + esc(it.url) + '" role="option" data-i="' + i + '"' +
             (i === sel ? ' aria-selected="true"' : '') + '>' +
             iconFor(it.url) +
             '<span class="pal-txt"><h4>' + mark(it.title, q) + '</h4></span>' +
             (it.tag ? '<span class="pal-tag">' + esc(it.tag) + '</span>' : '') +
             '<span class="pal-go">&crarr;</span></a>';
    }).join("");

    /* still loading is not "nothing matches" */
    emptyEl.hidden = rows.length > 0 || !items;
    listEl.hidden = rows.length === 0;
  }

  /* selection only, without rebuilding the list under the cursor */
  function paint() {
    Array.prototype.forEach.call(listEl.children, function (el, i) {
      el.classList.toggle("on", i === sel);
      if (i === sel) { el.setAttribute("aria-selected", "true"); } else { el.removeAttribute("aria-selected"); }
    });
    var el = listEl.children[sel];
    if (el && el.scrollIntoView) { el.scrollIntoView({ block: "nearest" }); }
  }

  function go(i) {
    var it = rows[i];
    if (!it) { return; }
    remember(it.url);
    window.location.href = it.url;
  }

  function onKey(e) {
    if (!rows.length && e.key !== "Escape" && e.key !== "Tab") { if (e.key === "Enter") { e.preventDefault(); } return; }
    if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
      e.preventDefault(); sel = (sel + 1) % Math.max(1, rows.length); paint();
    } else if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) {
      e.preventDefault(); sel = (sel - 1 + rows.length) % Math.max(1, rows.length); paint();
    } else if (e.key === "Enter") {
      e.preventDefault(); go(sel);
    } else if (e.key === "Escape") {
      e.preventDefault(); close();
    } else if (e.key === "Tab") {
      e.preventDefault();
      scope = (scope + (e.shiftKey ? SCOPES.length - 1 : 1)) % SCOPES.length;
      sel = 0; draw();
    }
  }

  function show() {
    if (open) { return; }
    /* Not inside a SayerOS window. This palette is a list of every page on
       the site and it opens one with location.href, which no click handler
       can intercept, so from a window it was a way to replace the running
       app with the whole site, chrome and all, inside a title bar that still
       named the old one. The shell has its own navigator on the same key and
       os-frame.js hands the key up to it. Outside a window nothing changes. */
    var hc = document.documentElement.classList;
    /* ...and on the desktop itself (os-full, os-phone) the shell owns ctrl K:
       both listeners sit on document, so a stopPropagation in the shell never
       reached this one, and the site's palette opened over the navigator. */
    if (hc.contains("os-frame") || hc.contains("os-full") || hc.contains("os-phone")) { return; }
    if (!root) { build(); }
    loadIcons();
    /* Open now and fill in when the index lands. The focus has to happen in
       the tap itself: iOS only raises the keyboard for a focus made inside
       the gesture, and one made after a fetch got the panel with no keys. */
    open = true; sel = 0;
    clearTimeout(closing); root.classList.remove("out");
    root.hidden = false;
    document.documentElement.classList.add("pal-lock");
    input.value = "";
    input.focus();
    onPhone = !!(phone && phone.matches);
    draw();
    fit();
    if (!items) { load().then(function () { if (open) { draw(); fit(); } }); }
  }

  function close() {
    if (!open) { return; }
    open = false;
    document.documentElement.classList.remove("pal-lock");
    root.classList.add("out");
    clearTimeout(closing);
    closing = setTimeout(function () { if (!open) { root.hidden = true; } root.classList.remove("out"); }, 190);
  }

  function typing(el) {
    if (!el) { return false; }
    var t = (el.tagName || "").toLowerCase();
    return t === "input" || t === "textarea" || t === "select" || el.isContentEditable;
  }

  /* Some pages own their keyboard outright: the terminal reads ctrl K as kill
     to end of line and needs a plain slash to type a path. Anything inside
     [data-raw-keys] keeps every key, including the one that opens this. */
  function rawKeys(el) {
    return !!(el && el.closest && el.closest("[data-raw-keys]"));
  }

  /* A page that filters as you type owns the printable keys, including the
     slash, but not ctrl K. The orrery homepage is one of these. */
  function typeKeys(el) {
    return !!(el && el.closest && el.closest("[data-type-keys]"));
  }

  document.addEventListener("keydown", function (e) {
    /* ctrl for the linux and windows majority, meta so a mac does not feel broken */
    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
      if (!open && (rawKeys(e.target) || rawKeys(document.activeElement))) { return; }
      e.preventDefault();
      if (open) { close(); } else { show(); }
      return;
    }
    if (open) { return; }
    if (e.key === "/" && !typing(e.target) && !rawKeys(e.target) && !rawKeys(document.activeElement) &&
        !typeKeys(e.target) && !typeKeys(document.activeElement) &&
        !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); show();
    }
  });

  /* anything marked [data-palette] opens it: the nav button, a link in a
     footer, whatever a page wants. */
  document.addEventListener("click", function (e) {
    var el = e.target.closest ? e.target.closest("[data-palette]") : null;
    if (el) { e.preventDefault(); show(); }
  });

  /* fetch both early so the first open is as quick as the rest */
  function warm() { load(); loadIcons(); }
  document.addEventListener("pointerover", function (e) {
    if (e.target.closest && e.target.closest("[data-palette]")) { warm(); }
  }, { passive: true });
  document.addEventListener("touchstart", function (e) {
    if (e.target.closest && e.target.closest("[data-palette]")) { warm(); }
  }, { passive: true });
  if (window.requestIdleCallback) { requestIdleCallback(warm, { timeout: 4000 }); }
  else { setTimeout(warm, 2500); }

  return { open: show, close: close, toggle: function () { if (open) { close(); } else { show(); } } };
})();
