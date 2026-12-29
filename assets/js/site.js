/* sayer site runtime.
   Reveals the page once its glass objects have drawn, and boots any
   [data-model] canvases. Pages without objects reveal immediately. */
(function () {
  "use strict";

  var loadEl = document.getElementById("load");
  var mark = document.getElementById("loadMark");
  var pageEl = document.querySelector(".page");
  var finished = false;

  function finish() {
    if (finished) { return; }
    finished = true;
    if (pageEl) { pageEl.classList.add("ready"); }
    if (!loadEl) { return; }
    /* finish the sweep before fading, so it never cuts out half lit */
    if (mark) { mark.style.backgroundPositionX = "0%"; }
    setTimeout(function () {
      loadEl.classList.add("done");
      setTimeout(function () { if (loadEl.parentNode) { loadEl.remove(); } }, 500);
    }, 140);
  }

  /* Per-object framing and tumble axis. The models have very different
     proportions, so one shared scale leaves half of them looking tiny. */
  var CFG = [
    { scale: 1.30, axis: { x: 1.00, y: 0.28, z: 0.10 } },  /* radio   */
    { scale: 1.15, axis: { x: 0.55, y: 0.85, z: 0.30 } },  /* cryptex */
    { scale: 1.20, axis: { x: 0.90, y: 0.20, z: 0.35 } },  /* tower   */
    { scale: 1.35, axis: { x: 0.70, y: 0.60, z: 0.25 } },  /* synth   */
    { scale: 1.05, axis: { x: 0.65, y: 0.75, z: 0.55 } },  /* menger  */
    { scale: 1.30, axis: { x: 0.85, y: 0.45, z: 0.20 } }   /* gamepad */
  ];

  function boot() {
    var cs = document.querySelectorAll("canvas[data-model]");
    if (!cs.length || typeof window.GlassObject !== "function") { finish(); return; }

    var total = cs.length, done = 0;
    function ready() {
      done++;
      if (mark) { mark.style.backgroundPositionX = (100 - Math.round((done / total) * 100)) + "%"; }
      if (done >= total) { finish(); }
    }
    for (var i = 0; i < cs.length; i++) {
      var m = parseInt(cs[i].dataset.model, 10) || 0;
      var c = CFG[m] || CFG[0];
      window.GlassObject(cs[i], {
        model: m,
        host: cs[i].closest(".obj") || cs[i],
        startX: i * 0.9,
        scale: c.scale,
        axis: c.axis,
        onReady: ready
      });
    }
    /* never strand a visitor if a context fails or a card never scrolls in */
    setTimeout(finish, 6000);
  }

  /* Visual labels that were never wired to a control. `.t-label` sits as a
     sibling of the field it names, so it looks like a label and announces
     nothing: a screen reader reaches the select and says "combo box". One pass
     at load associates them, which fixes every tool page from one place. */
  function wireLabels() {
    var CTRL = /^(INPUT|SELECT|TEXTAREA)$/;
    var labels = document.querySelectorAll("label:not([for])");
    var made = 0;
    for (var i = 0; i < labels.length; i++) {
      var lab = labels[i];
      if (lab.querySelector("input, select, textarea")) { continue; }
      var next = lab.nextElementSibling, ctrl = null;
      if (next && CTRL.test(next.tagName)) { ctrl = next; }
      else if (next) { ctrl = next.querySelector("input, select, textarea"); }
      if (!ctrl || ctrl.type === "hidden") { continue; }
      if (ctrl.getAttribute("aria-label") || ctrl.closest("label")) { continue; }
      if (ctrl.id && document.querySelector('label[for="' + ctrl.id + '"]')) { continue; }
      if (!ctrl.id) { ctrl.id = "f" + (++made) + Math.random().toString(36).slice(2, 6); }
      lab.htmlFor = ctrl.id;
    }
  }

  /* The nav's More menu, which is now the menu at every width rather than a
     phone fallback: a click toggle, closed on an outside click, on Escape, on
     picking one of its own links, and on the focus leaving it. Arrows walk
     the items, Enter and Space open it onto the first one, and Escape puts
     the focus back on the button, so the whole thing is reachable without a
     pointer. The links stay links, so a screen reader reads them as the four
     destinations they are rather than as an application menu. */
  function wireNavMore() {
    var btn = document.querySelector(".nav-more");
    var menu = document.getElementById("navMoreMenu");
    if (!btn || !menu) { return; }
    var items = [].slice.call(menu.querySelectorAll("a"));

    function close(focus) {
      if (menu.hidden) { return; }
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      if (focus) { btn.focus(); }
    }
    function open(at) {
      menu.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      if (typeof at === "number" && items[at]) { items[at].focus(); }
    }
    function step(by) {
      var i = items.indexOf(document.activeElement);
      var next = i < 0 ? (by > 0 ? 0 : items.length - 1)
                       : (i + by + items.length) % items.length;
      if (items[next]) { items[next].focus(); }
    }

    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (menu.hidden) { open(); } else { close(); }
    });
    btn.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "Down") { e.preventDefault(); open(0); }
      else if (e.key === "ArrowUp" || e.key === "Up") { e.preventDefault(); open(items.length - 1); }
    });
    menu.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "Down") { e.preventDefault(); step(1); }
      else if (e.key === "ArrowUp" || e.key === "Up") { e.preventDefault(); step(-1); }
      else if (e.key === "Home") { e.preventDefault(); items[0].focus(); }
      else if (e.key === "End") { e.preventDefault(); items[items.length - 1].focus(); }
      else if (e.key === "Tab") { close(false); }
    });
    /* picking a link closes it, which matters for anything that navigates
       without unloading the page */
    menu.addEventListener("click", function (e) { if (e.target.closest("a")) { close(false); } });
    document.addEventListener("click", function (e) {
      if (!menu.hidden && e.target !== btn && !menu.contains(e.target)) { close(false); }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !menu.hidden) { close(true); }
    });
    /* the focus moving out of the pair, by any route, shuts it */
    document.addEventListener("focusin", function (e) {
      if (!menu.hidden && e.target !== btn && !menu.contains(e.target)) { close(false); }
    });
  }

  /* [ and ] walk to the previous and next page. The build writes the two
     targets as <link rel=prev|next> in the head, so this reads them rather
     than knowing the catalogue. Nothing fires while typing, and nothing
     fires with a modifier held, so a browser's own bracket shortcuts and a
     game that ever wants the keys with ctrl are untouched. */
  function wirePrevNext() {
    var prev = document.querySelector('link[rel="prev"]');
    var next = document.querySelector('link[rel="next"]');
    if (!prev && !next) { return; }
    document.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) { return; }
      var t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) { return; }
      if (e.key === "[" && prev) { location.href = prev.href; }
      else if (e.key === "]" && next) { location.href = next.href; }
    });
  }

  /* data-icon="name" on any element becomes the symbol of that name from the
     inlined icon set (assets/img/icons.svg). An element with text keeps it
     and gets the icon in front; an empty one is the icon. */
  function wireIcons() {
    var els = document.querySelectorAll("[data-icon]");
    for (var i = 0; i < els.length; i++) {
      var el = els[i], name = el.getAttribute("data-icon");
      if (!name || el.querySelector(".ic")) { continue; }
      var svg = '<svg class="ic" width="18" height="18" aria-hidden="true" focusable="false"><use href="#ic-' + name + '"></use></svg>';
      if (el.textContent.trim()) { el.insertAdjacentHTML("afterbegin", svg); }
      else { el.innerHTML = svg; }
    }
  }

  /* The end of the page. html.at-end is set while the page is scrolled to
     its very bottom (or is too short to scroll at all): the footer opens to
     full width and the dock of previous, More like this and next fades up
     above it. The footer's closed width is measured so it opens over exactly
     the distance it has. */
  function wireEnd() {
    var root = document.documentElement, foot = document.querySelector(".foot");
    var btn = document.querySelector(".more-btn"), pop = document.getElementById("morePop");
    var queued = false, scrolled = false;
    /* A page too short to scroll keeps the small capsule, unless the bar
       carries the way on (previous, More like this, next), which only shows
       open: then it opens once the page has settled. Hover opens it on a
       desktop, and a tap on it does on a touch screen, where there is no
       hover. */
    window.addEventListener("load", function () {
      setTimeout(function () {
        if (foot && foot.querySelector(".endnav") && root.scrollHeight <= window.innerHeight + 4) { foot.classList.add("open"); }
        /* a reload at the bottom: the browser puts the scroll back without a
           scroll of the person's own, so it counts as arriving there */
        if (window.scrollY > 0) { scrolled = true; check(); }
      }, 1500);
    });
    if (foot) {
      foot.addEventListener("click", function (e) {
        if (foot.classList.contains("open") || (e.target.closest && e.target.closest("a, button"))) { return; }
        foot.classList.add("open");
      });
    }
    function check() {
      queued = false;
      var end = window.innerHeight + window.scrollY >= root.scrollHeight - 4;
      /* only a page that scrolls has an end to reach */
      root.classList.toggle("at-end", end && root.scrollHeight > window.innerHeight + 4);
      /* latched by scrolling to the end, not by a page that was briefly too
         short to scroll while it loaded */
      /* and only where the bar has something to show when open: the way on
         (previous, More like this, next). Elsewhere it stays small, and
         opens on hover or a tap. */
      if (end && foot && scrolled && window.scrollY > 0 && foot.querySelector(".endnav")) { foot.classList.add("open"); }
      if (!end && pop && !pop.hidden && !document.querySelector(".endnav:focus-within")) { shut(); }
    }
    function later() { if (!queued) { queued = true; requestAnimationFrame(check); } }
    /* closed it reads "Sayer · 2026 · no frameworks" round the middle of the
       open bar: the caps come in by --ff and the two texts slide to meet the
       dot, all as transforms of the open layout */
    function measure() {
      if (!foot) { return; }
      var me = foot.querySelector(".foot-me"), nf = foot.querySelector(".foot-nf"), dot = foot.querySelector(".foot-dot");
      if (!me || !nf || !dot) { return; }
      var W = foot.offsetWidth, H = foot.offsetHeight, pad = 20, gap = 9;
      var wm = me.offsetWidth, wn = nf.offsetWidth, wd = dot.offsetWidth;
      var c = W / 2, closed = wm + wn + wd + 2 * gap + 2 * pad;
      var ff = Math.max(0, (W - closed) / 2), mid = Math.max(1, W - H);
      foot.style.setProperty("--cap", H + "px");
      foot.style.setProperty("--ff", ff + "px");
      foot.style.setProperty("--fsx", Math.max(0.01, (mid - 2 * ff) / mid).toFixed(4));
      /* the line, "Sayer · 2026 · no frameworks", centred as a whole: the two
         halves are not the same width, so centring the dot put it off */
      var left = c - (wm + wn + wd + 2 * gap) / 2;
      foot.style.setProperty("--fl", (left - me.offsetLeft) + "px");
      foot.style.setProperty("--fd", (left + wm + gap + wd / 2 - c) + "px");
      foot.style.setProperty("--fr", (left + wm + gap + wd + gap - nf.offsetLeft) + "px");
      /* open, the bar is as wide as its name, its links and its note, not the page */
      var en = foot.querySelector(".endnav");
      if (en) {
        /* 16px from each end of the bar to its text, 12px from text to the pill */
        var P = 16, G = 12, need = 2 * P + wm + G + en.offsetWidth + G + wn;
        var of = Math.max(0, (W - need) / 2);
        foot.style.setProperty("--of", of + "px");
        foot.style.setProperty("--osx", Math.max(0.01, (mid - 2 * of) / mid).toFixed(4));
        foot.style.setProperty("--oml", (of + P - me.offsetLeft) + "px");
        foot.style.setProperty("--onf", (W - of - P - wn - nf.offsetLeft) + "px");
      }
    }
    /* it fades out the way it came in, then hides */
    function shut() {
      if (!pop || pop.hidden || pop.classList.contains("out")) { return; }
      btn.setAttribute("aria-expanded", "false");
      pop.classList.add("out");
      setTimeout(function () { if (btn.getAttribute("aria-expanded") === "false") { pop.hidden = true; } pop.classList.remove("out"); }, 170);
    }
    window.addEventListener("scroll", function () { scrolled = true; later(); }, { passive: true });
    window.addEventListener("resize", function () { measure(); later(); });
    if (window.ResizeObserver) { new ResizeObserver(later).observe(document.body); }
    measure(); check();
    if (document.fonts && document.fonts.ready) { document.fonts.ready.then(measure); }
    if (!btn || !pop) { return; }
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (!pop.hidden && !pop.classList.contains("out")) { shut(); return; }
      pop.classList.remove("out"); pop.hidden = false;
      btn.setAttribute("aria-expanded", "true");
    });
    document.addEventListener("click", function (e) { if (!pop.hidden && !pop.contains(e.target)) { shut(); } });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { shut(); } });
  }

  /* The bar folds while you read down a page and comes back the moment you
     scroll up, the way Safari's does on an iPhone: folded it is the wordmark
     and the search, and the links come back on the way up, on hover, on
     focus, or on a tap. It needs some travel in one direction before it
     changes, or a trackpad's jitter flickers it. Near the top of the page it
     is always open. */
  function wireNavFold() {
    var nav = document.querySelector(".nav");
    if (!nav || !nav.querySelector(".nav-links")) { return; }
    var links = nav.querySelector(".nav-links");
    var last = window.scrollY, run = 0, queued = false;
    /* on an app page the app is the page: the bar stays folded, top included,
       and opens only on hover, focus or a tap */
    var appPage = !!document.querySelector(".app-stage");
    function fold(on) { nav.classList.toggle("nav-min", on); }
    /* the distances the fold moves things, from the open bar as laid out:
       --f each cap and the wordmark, --s the middle's scale, --fs the search,
       which also loses the key hint beside its glyph */
    function measure() {
      var W = nav.offsetWidth, H = nav.offsetHeight, kbd = nav.querySelector(".nav-search kbd");
      var gap = parseFloat(getComputedStyle(nav).columnGap) || 0;
      var L = links.offsetWidth + gap, K = kbd && kbd.offsetWidth ? kbd.offsetWidth + 8 : 0;
      var f = (L + K) / 2, mid = Math.max(1, W - H);
      nav.style.setProperty("--cap", H + "px");
      nav.style.setProperty("--f", f + "px");
      nav.style.setProperty("--s", Math.max(0.01, (mid - 2 * f) / mid).toFixed(4));
      nav.style.setProperty("--fs", ((K - L) / 2) + "px");
      /* folded it comes down to 36px tall, Safari's compact bar */
      nav.style.setProperty("--nav-s", Math.min(1, 36 / Math.max(1, H)).toFixed(4));
    }
    measure();
    if (document.fonts && document.fonts.ready) { document.fonts.ready.then(measure); }
    window.addEventListener("resize", measure);
    if (window.scrollY >= 8 || appPage) { fold(true); }
    window.addEventListener("scroll", function () {
      if (queued) { return; }
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        /* open only at the very top, like the footer at the very bottom;
           anywhere else it stays folded, scrolling up included */
        var y = window.scrollY;
        last = y;
        if (y < 8 && !appPage) { run = 0; fold(false); return; }
        if (nav.matches(":hover") || nav.querySelector(":focus-visible")) { return; }
        fold(true);
      });
    }, { passive: true });
    /* a real mouse only: a tap on an iPhone fires a mouse enter first, which
       opened the bar and let the same tap follow the link underneath */
    nav.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") { fold(false); } });
    nav.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse" && (window.scrollY >= 8 || appPage)) { fold(true); } });
    /* keyboard focus only, for the same reason: a tap focuses the link too */
    nav.addEventListener("focusin", function (e) {
      var t = e.target;
      try { if (t.matches(":focus-visible")) { fold(false); } } catch (err) { fold(false); }
    });
    /* folded, a tap opens it rather than following the link under the finger;
       the search still opens straight away */
    nav.addEventListener("click", function (e) {
      if (!nav.classList.contains("nav-min")) { return; }
      if (e.target.closest && e.target.closest(".nav-search")) { return; }
      e.preventDefault(); e.stopPropagation(); fold(false);
    }, true);
  }

  /* any [data-info] button opens the panel it names: the (i) on a game or
     tool page, which holds the page's keys, credits and rules. It is a
     popover: a click anywhere else, or Escape, puts it away. */
  function wireInfo() {
    function setOpen(b, on) {
      var p = document.getElementById(b.getAttribute("data-info"));
      if (!p) { return; }
      b.setAttribute("aria-expanded", on ? "true" : "false");
      if (on) { p.classList.remove("out"); p.hidden = false; return; }
      if (p.hidden) { return; }
      p.classList.add("out");
      setTimeout(function () { if (b.getAttribute("aria-expanded") === "false") { p.hidden = true; } p.classList.remove("out"); }, 160);
    }
    function openOne() { return document.querySelector('[data-info][aria-expanded="true"]'); }
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-info]");
      var cur = openOne();
      if (b) { setOpen(b, b.getAttribute("aria-expanded") !== "true"); return; }
      if (cur) {
        var p = document.getElementById(cur.getAttribute("data-info"));
        if (p && !p.contains(e.target)) { setOpen(cur, false); }
      }
    });
    document.addEventListener("keydown", function (e) {
      var cur = openOne();
      if (e.key === "Escape" && cur) { setOpen(cur, false); }
    });
  }

  /* where the pointer is on the button under it, for the light in .btn::after */
  function wireLight() {
    document.addEventListener("pointermove", function (e) {
      if (e.pointerType !== "mouse") { return; }
      var b = e.target.closest && e.target.closest(".btn");
      if (!b) { return; }
      var r = b.getBoundingClientRect();
      b.style.setProperty("--mx", (e.clientX - r.left) + "px");
      b.style.setProperty("--my", (e.clientY - r.top) + "px");
    }, { passive: true });
  }

  /* SiteInfo.put(el, first): move an element a page writes at runtime (a note
     on the scene that is up, a line of keys) into the (i), making the (i)
     beside the title if the build did not, because the page had nothing to
     fold into one then. */
  var INFO_I = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">' +
    '<circle cx="13.9" cy="6.3" r="1.6" fill="currentColor"/>' +
    '<path d="M10.4 10.5h2.9l-2.2 7.2c-.25.85.3 1.2 1.05.75l1.45-.9" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function infoPop() {
    var pop = document.getElementById("pageInfo");
    if (pop) { return pop; }
    var h1 = document.querySelector("main h1");
    if (!h1) { return null; }
    var row = h1.parentNode.classList.contains("h-row") ? h1.parentNode : null;
    if (!row) { row = document.createElement("div"); row.className = "h-row"; h1.parentNode.insertBefore(row, h1); row.appendChild(h1); }
    var b = document.createElement("button");
    b.type = "button"; b.className = "info-btn"; b.setAttribute("data-info", "pageInfo");
    b.setAttribute("aria-expanded", "false"); b.setAttribute("aria-controls", "pageInfo");
    b.setAttribute("aria-label", "About this page"); b.innerHTML = INFO_I;
    pop = document.createElement("div"); pop.className = "info-pop"; pop.id = "pageInfo"; pop.hidden = true;
    row.appendChild(b); row.appendChild(pop);
    return pop;
  }
  window.SiteInfo = {
    put: function (el, first) {
      var pop = el && infoPop();
      if (!pop) { return false; }
      if (first) { pop.insertBefore(el, pop.firstChild); } else { pop.appendChild(el); }
      return true;
    }
  };

  /* A line of keys a page writes at runtime is help like any other, and help
     is in the (i): the build folds the ones written in the page, this takes
     the rest. */
  function foldKeys() {
    var ks = document.querySelectorAll("main .g-keys");
    for (var i = 0; i < ks.length; i++) {
      if (!ks[i].closest(".info-pop, .g-stage, .g-hud, [class*='-stage']")) { window.SiteInfo.put(ks[i]); }
    }
  }

  /* Fullscreen is offered on every page. A page with a stage has its own
     control (the .g-fs button game.js makes, or one of the few written by
     hand) and that one is used, so its picture fills the screen. Everywhere
     else the whole page goes fullscreen: from a button beside the title, F,
     or the right-click menu. iPhone has no fullscreen for pages, and a
     SayerOS window is already the screen, so neither gets the offer. */
  var OWN_FS = ".g-fs, .ck-tab-fs, #fsBtn, .wn-go";
  function fsOn() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function fsCan() {
    var el = document.documentElement;
    return !!(el.requestFullscreen || el.webkitRequestFullscreen) && !el.classList.contains("os-frame");
  }
  function fsToggle() {
    var own = document.querySelector(OWN_FS);
    if (own) { own.click(); return; }
    if (fsOn()) { var ex = document.exitFullscreen || document.webkitExitFullscreen; if (ex) { ex.call(document); } return; }
    /* a tool page fills the screen with the tool alone; anything else, the page */
    var el = document.querySelector("main .t-wrap") || document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
    try { var r = req.call(el); if (r && r.catch) { r.catch(function () {}); } } catch (e) {}
  }
  window.SiteFS = { can: fsCan, on: fsOn, toggle: fsToggle };
  function wireFullscreen() {
    if (!fsCan()) { return; }
    /* pages make their own control as they start, so look once they have */
    function place() {
      if (document.querySelector(OWN_FS)) { return; }
      var h1 = document.querySelector("main .g-head h1");
      if (!h1) { return; }
      var rowEl = h1.parentNode.classList.contains("h-row") ? h1.parentNode : null;
      if (!rowEl) {
        rowEl = document.createElement("div"); rowEl.className = "h-row";
        h1.parentNode.insertBefore(rowEl, h1); rowEl.appendChild(h1);
      }
      var b = document.createElement("button");
      b.type = "button"; b.className = "info-btn page-fs";
      b.setAttribute("aria-label", "Fullscreen"); b.title = "Fullscreen (F)";
      function draw() {
        var on = fsOn();
        b.innerHTML = '<svg class="ic" aria-hidden="true" focusable="false"><use href="#ic-' + (on ? "exit-fullscreen" : "fullscreen") + '"></use></svg>';
        b.title = on ? "Exit fullscreen (F)" : "Fullscreen (F)";
      }
      draw();
      b.addEventListener("click", fsToggle);
      document.addEventListener("fullscreenchange", draw);
      document.addEventListener("webkitfullscreenchange", draw);
      var info = rowEl.querySelector(".info-btn:not(.page-fs)");
      rowEl.insertBefore(b, info ? info.nextSibling : null);
      /* a tool can also fill the window with the browser's bar kept */
      var wrap = document.querySelector("main .t-wrap");
      if (wrap) {
        var m = document.createElement("button");
        m.type = "button"; m.className = "info-btn page-fs page-max";
        function drawMax() {
          var on = wrap.classList.contains("t-max");
          m.innerHTML = '<svg class="ic" aria-hidden="true" focusable="false"><use href="#ic-' + (on ? "exit-window" : "fill-window") + '"></use></svg>';
          m.title = on ? "Back to the page" : "Fill the window";
          m.setAttribute("aria-label", m.title);
        }
        function setMax(on) {
          wrap.classList.toggle("t-max", on);
          document.documentElement.classList.toggle("t-max-on", on);
          var tip = document.querySelector(".t-max-tip");
          if (tip) { tip.remove(); }
          if (on) {
            tip = document.createElement("div"); tip.className = "t-max-tip"; tip.textContent = "Esc to go back";
            wrap.appendChild(tip); setTimeout(function () { tip.remove(); }, 2700);
          }
          drawMax();
          window.dispatchEvent(new Event("resize"));
          document.dispatchEvent(new Event("toolfull"));
        }
        m.addEventListener("click", function () { setMax(!wrap.classList.contains("t-max")); });
        document.addEventListener("keydown", function (e) {
          if (e.key === "Escape" && wrap.classList.contains("t-max")) { setMax(false); }
        });
        drawMax();
        rowEl.insertBefore(m, b);
      }
      document.addEventListener("keydown", function (e) {
        if ((e.key !== "f" && e.key !== "F") || e.metaKey || e.ctrlKey || e.altKey) { return; }
        var t = e.target;
        if (t && t.closest && t.closest("input, textarea, select, [contenteditable]")) { return; }
        e.preventDefault(); fsToggle();
      });
    }
    if (document.readyState === "complete") { setTimeout(place, 0); }
    else { window.addEventListener("load", function () { setTimeout(place, 0); }); }
  }

  /* the fullscreen buttons wake on movement and on entering fullscreen, and
     go again after a still moment */
  function wireWake() {
    var t = 0;
    /* the flag sits on <html>: game.js refits a stage whenever the stage's
       own classes change, and a refit on every mouse move made a zooming
       picture jump */
    var root = document.documentElement;
    function wake() {
      if (!document.querySelector(".g-full")) { return; }
      if (!root.classList.contains("g-awake")) { root.classList.add("g-awake"); }
      clearTimeout(t);
      t = setTimeout(function () { root.classList.remove("g-awake"); }, 2500);
    }
    document.addEventListener("pointermove", wake, { passive: true });
    document.addEventListener("fullscreenchange", function () { setTimeout(wake, 60); });
    document.addEventListener("webkitfullscreenchange", function () { setTimeout(wake, 60); });
  }


  /* The browser's address bubble, bottom left, is the one piece of chrome on
     every hover that is not ours. While the mouse rests on a link its address
     comes off, which stops the bubble, and a pill of ours says where it goes.
     The address goes back on any press, before the click, the middle click
     or the menu reads it, and when the pointer leaves. Keyboard focus never
     takes it off, so nothing a keyboard or a screen reader relies on moves. */
  function wireLinkPeek() {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) { return; }
    var pill = document.createElement("div");
    pill.className = "lpeek"; pill.setAttribute("aria-hidden", "true");
    document.body.appendChild(pill);
    var cur = null, t = 0;
    function label(a) {
      var b = a.querySelector("b, strong, h2, h3");
      var s = (a.getAttribute("aria-label") || (b && b.textContent) || a.textContent || "").replace(/\s+/g, " ").trim();
      return s.length > 48 ? s.slice(0, 47) + "…" : s;
    }
    function restore() {
      if (!cur) { return; }
      if (cur.hasAttribute("data-lpeek")) { cur.setAttribute("href", cur.getAttribute("data-lpeek")); cur.removeAttribute("data-lpeek"); }
      cur = null; clearTimeout(t); pill.classList.remove("on");
    }
    document.addEventListener("pointerover", function (e) {
      if (e.pointerType !== "mouse") { return; }
      var a = e.target.closest ? e.target.closest("a[href], a[data-lpeek]") : null;
      if (a === cur) { return; }
      restore();
      if (!a || a.hasAttribute("download")) { return; }
      var href = a.getAttribute("href") || "";
      if (!href || href.charAt(0) === "#" || /^(javascript|mailto|tel):/i.test(href)) { return; }
      var u;
      try { u = new URL(a.href, location.href); } catch (err) { return; }
      var inside = u.origin === location.origin;
      cur = a;
      a.setAttribute("data-lpeek", href); a.removeAttribute("href");
      pill.textContent = "";
      var name = label(a), where = inside ? u.pathname + u.hash : u.host;
      var b = document.createElement("b"); b.textContent = name || where; pill.appendChild(b);
      if (name && name !== where) { var w = document.createElement("span"); w.textContent = where; pill.appendChild(w); }
      pill.classList.toggle("ext", !inside);
      clearTimeout(t); t = setTimeout(function () { pill.classList.add("on"); }, 120);
    });
    document.addEventListener("pointerout", function (e) {
      if (!cur || (e.relatedTarget && cur.contains(e.relatedTarget))) { return; }
      restore();
    });
    document.addEventListener("pointerdown", restore, true);
    window.addEventListener("blur", restore);
    window.addEventListener("pagehide", restore);
  }

  function start() { wireLight(); foldKeys(); wireLabels(); wireNavMore(); wireNavFold(); wireInfo(); wirePrevNext(); wireIcons(); wireEnd(); wireFullscreen(); wireWake(); wireLinkPeek(); boot(); }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else { start(); }
})();
