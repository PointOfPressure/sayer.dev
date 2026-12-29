/* Shared game runtime.
   Every rewritten game sits on this: DPI-correct canvas, a fixed-step loop,
   persistent best scores, and one overlay for start / pause / game over.
   Games supply rules; the shell supplies everything around them, which is
   what keeps every page looking like one site. */
window.Shell = (function () {
  "use strict";

  /* ---- icons ----
     Markup for one symbol from assets/img/icons.svg, which build.mjs inlines
     into every page. Shell.icon("play") gives the <svg>; data-icon="play" on
     any element is filled in at load (site.js) or by Shell.icons(root). */
  function icon(name, cls) {
    return '<svg class="ic' + (cls ? " " + cls : "") + '" aria-hidden="true" focusable="false">' +
           '<use href="#ic-' + name + '"></use></svg>';
  }
  function icons(root) {
    var els = (root || document).querySelectorAll("[data-icon]");
    for (var i = 0; i < els.length; i++) {
      var el = els[i], name = el.getAttribute("data-icon");
      if (!name || el.querySelector(".ic")) { continue; }
      if (el.textContent.trim()) { el.insertAdjacentHTML("afterbegin", icon(name)); }
      else { el.innerHTML = icon(name); }
    }
  }

  /* Canvas backed at the resolution it is actually DISPLAYED at, not at the
     game's nominal size. This used to size the backing store from (w, h) while
     CSS stretched the element to fill up to 640px, so a 560-wide game shown in
     a 640-wide box was upscaled by the browser, and on a 1x screen that is a
     0.87x backing store. That softness was visible on every canvas game.
     Games still draw in their own w x h coordinates; only the transform
     changes. */
  function canvas(el, w, h, onResize) {
    var ctx = el.getContext("2d");
    /* the fullscreen sizing rule in site.css wants the ratio as a number */
    el.style.setProperty("--ar", (w / h).toFixed(5));
    function fit() {
      var r = el.getBoundingClientRect();
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var cw = r.width || w, chh = r.height || h;
      el.style.aspectRatio = w + " / " + h;
      var bw = Math.max(1, Math.round(cw * dpr));
      var bh = Math.max(1, Math.round(chh * dpr));
      /* The observer below hands over the box in device pixels where the
         engine can say (Chromium, Firefox), which is exact where CSS px times
         DPR rounds: at 1.25x or 1.5x a rounded backing store is a fraction
         of a pixel off the box and the whole picture is resampled for it. */
      var dev = el.__shellDev, real = window.devicePixelRatio || 1;
      /* trusted only when it is the box times the ratio give or take the
         rounding: an emulated ratio (devtools, a test runner) reports the
         device box in the screen's own pixels, and that would halve it */
      if (dev && Math.abs(dev.cw - cw) < 1 && Math.abs(dev.ch - chh) < 1 &&
          Math.abs(dev.w - cw * real) <= 1.5 && Math.abs(dev.h - chh * real) <= 1.5) {
        var k = dpr / real;
        bw = Math.max(1, Math.round(dev.w * k)); bh = Math.max(1, Math.round(dev.h * k));
      }
      if (el.width !== bw || el.height !== bh) {
        /* Resizing the backing store blanks it. A game that draws every
           frame never notices; a board that draws on its own events (chess,
           2048, minesweeper, every board game here) went black the moment it
           entered fullscreen and stayed black until the next click. So the
           last picture is kept and put back, scaled, and the game's next
           draw replaces it sharp. */
        var keep = null;
        if (el.width > 0 && el.height > 0 && typeof onResize !== "function") {
          try {
            keep = document.createElement("canvas");
            keep.width = el.width; keep.height = el.height;
            keep.getContext("2d").drawImage(el, 0, 0);
          } catch (e) { keep = null; }
        }
        el.width = bw; el.height = bh;
        if (keep) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.imageSmoothingEnabled = true;
          try { ctx.drawImage(keep, 0, 0, bw, bh); } catch (e) {}
          ctx.restore();
        }
      }
      ctx.setTransform(bw / w, 0, 0, bh / h, 0, 0);
      ctx.imageSmoothingEnabled = false;
    }
    fit();
    /* The first fit runs before layout has settled on some pages, so take a
       second look once the box is real. */
    requestAnimationFrame(function () { fit(); if (typeof onResize === "function") { onResize(ctx); } });
    /* Several games call this again from their own reset(), so the global
       listeners have to be per-element rather than per-call. Otherwise a
       difficulty change quietly adds another resize handler every time. */
    if (el.__shellBound) {
      el.__shellFit = fit;
      el.__shellResize = onResize;
      return { ctx: ctx, w: w, h: h, fit: fit };
    }
    el.__shellBound = 1;
    el.__shellFit = fit;
    el.__shellResize = onResize;
    /* Resizing resets the backing store, which blanks the canvas. Games redraw
       every frame so they never notice; tools that only paint on interaction
       stay blank until you touch them. Hence the repaint hook. */
    function refit() {
      el.__shellFit();
      if (typeof el.__shellResize === "function") { el.__shellResize(ctx); }
    }
    window.addEventListener("resize", refit);
    document.addEventListener("fullscreenchange", function () {
      /* Fullscreen changes the box, and the box is now what decides the
         backing store, so it has to re-measure twice, because the first
         event fires before the new layout exists. */
      refit();
      requestAnimationFrame(refit);
    });
    /* Neither of those is the box actually changing. Under
       prefers-reduced-motion, which the owner's own browser reports, the
       site's blanket 0.01ms transition means the canvas is still on its way
       to its fullscreen width when both of them have run, and the last fit
       measured the stage, 3840 wide, for a board that settled at 2160: every
       board game was drawn at 1.78 times its size and resampled down. The
       observer fires when the box has settled, whenever that is, and where
       the engine offers the device pixel box it takes that too. */
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(function (entries) {
        var en = entries[entries.length - 1];
        var d = en.devicePixelContentBoxSize && en.devicePixelContentBoxSize[0];
        var c = en.contentBoxSize && (en.contentBoxSize[0] || en.contentBoxSize);
        el.__shellDev = d && c ? { w: d.inlineSize, h: d.blockSize, cw: c.inlineSize, ch: c.blockSize } : null;
        refit();
      });
      try { ro.observe(el, { box: "device-pixel-content-box" }); }
      catch (e) { ro.observe(el); }
    }
    return { ctx: ctx, w: w, h: h, fit: fit };
  }

  /* ---- Landscape on a phone held upright ----

     Fullscreen on a phone means the picture turns to landscape and the pad sits
     beside it, not a portrait screen with the same board a bit bigger. Android
     Chrome will turn the screen itself, but only from native fullscreen and only
     when asked (screen.orientation.lock); iPhone has neither element fullscreen
     nor the lock, and a portrait-locked tablet refuses too. Where the screen
     will not turn, the picture does: the stage's children move into a frame
     that is 100dvh wide by 100dvw tall and rotated a quarter turn, so the game
     lays itself out landscape and the phone is turned to read it.

     The rotation is applied to a frame inside the stage rather than to the
     stage itself because the fullscreen element cannot be rotated at all: the
     browser's own stylesheet pins it with transform:none !important, so on the
     one native engine that also refuses the lock (iPad Safari) a transform on
     the stage would do nothing. A frame inside it works on both paths alike.

     The frame breaks pointer input in every game on the site unless something
     is done about it. Each of them maps a pointer with the same two reads,
     getBoundingClientRect() on the canvas and clientX/clientY off the event,
     and under a quarter turn the rect is the axis-aligned box of the turned
     element while the event is still where the finger was on the glass: the
     two no longer describe the same frame, and a tap on the top left square
     registers somewhere down the left edge. Editing ninety pages to know about
     the turn was the alternative. Instead the two reads are corrected here, for
     anything inside the frame, while the frame is up: rects come back as they
     would be with no rotation, and events are rewritten into that same
     un-rotated frame on their way through capture. The game sees a landscape
     canvas and a pointer that lands on it, which is all it ever looked at.
     Rects of things outside the frame, and every rect once it is down, are the
     browser's own; the override calls straight through. */
  var TOUCH_MQ = "(hover: none) and (pointer: coarse)";
  function coarse() { return !!(window.matchMedia && window.matchMedia(TOUCH_MQ).matches); }
  function upright() { return window.innerHeight > window.innerWidth; }

  /* the frame that is turned right now, or null; there is never more than one */
  var turned = null;
  var rectOf = Element.prototype.getBoundingClientRect;

  function getter(proto, name) {
    var d = proto && Object.getOwnPropertyDescriptor(proto, name);
    return d && d.get ? d.get : null;
  }
  /* Read the native coordinate, never the property: a data property pinned on
     the event below would otherwise be read back and turned a second time if
     the same object ever came through twice. */
  var readMouse = { x: getter(window.MouseEvent && MouseEvent.prototype, "clientX"),
                    y: getter(window.MouseEvent && MouseEvent.prototype, "clientY") };
  var readTouch = { x: getter(window.Touch && Touch.prototype, "clientX"),
                    y: getter(window.Touch && Touch.prototype, "clientY") };
  function coord(o, r, name) { return r ? r.call(o) : o[name]; }

  function centreOf(el) {
    var r = rectOf.call(el);
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  /* A screen point, and where it would be if the frame were not turned. The
     frame is rotated 90deg clockwise about its own centre, which the rotation
     leaves where it was, so undoing it is a quarter turn back about that same
     point. Right on the glass is down in the frame; down on the glass is left. */
  function unturn(x, y, c) { return { x: c.x + (y - c.y), y: c.y - (x - c.x) }; }

  function makeRect(x, y, w, h) {
    if (typeof DOMRect === "function") { return new DOMRect(x, y, w, h); }
    return { x: x, y: y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h };
  }

  Element.prototype.getBoundingClientRect = function () {
    var r = rectOf.call(this);
    if (!turned || !turned.contains(this)) { return r; }
    /* the turned box is w by h on the glass, so it was h by w in the frame,
       and its centre is the one point the turn did not move */
    var m = unturn(r.left + r.width / 2, r.top + r.height / 2, centreOf(turned));
    return makeRect(m.x - r.height / 2, m.y - r.width / 2, r.height, r.width);
  };

  function pin(o, name, v) {
    try { Object.defineProperty(o, name, { value: v, configurable: true, enumerable: true }); } catch (e) {}
  }
  function remap(e) {
    if (!turned) { return; }
    var t = e.target;
    if (!t || !turned.contains(t)) { return; }
    var c = centreOf(turned), sx = window.scrollX || 0, sy = window.scrollY || 0;
    if (e.touches) {
      /* one Touch can sit in two of the three lists; turn it once */
      var lists = [e.touches, e.targetTouches, e.changedTouches], seen = [];
      for (var i = 0; i < lists.length; i++) {
        var L = lists[i];
        for (var j = 0; L && j < L.length; j++) {
          var tc = L[j];
          if (seen.indexOf(tc) >= 0) { continue; }
          seen.push(tc);
          var p = unturn(coord(tc, readTouch.x, "clientX"), coord(tc, readTouch.y, "clientY"), c);
          pin(tc, "clientX", p.x); pin(tc, "clientY", p.y);
          pin(tc, "pageX", p.x + sx); pin(tc, "pageY", p.y + sy);
        }
      }
      return;
    }
    if (typeof e.clientX !== "number") { return; }
    var q = unturn(coord(e, readMouse.x, "clientX"), coord(e, readMouse.y, "clientY"), c);
    pin(e, "clientX", q.x); pin(e, "clientY", q.y);
    pin(e, "x", q.x); pin(e, "y", q.y);
    pin(e, "pageX", q.x + sx); pin(e, "pageY", q.y + sy);
  }
  ["pointerdown", "pointermove", "pointerup", "pointercancel",
   "mousedown", "mousemove", "mouseup", "click", "dblclick", "contextmenu", "wheel",
   "touchstart", "touchmove", "touchend", "touchcancel"].forEach(function (type) {
    window.addEventListener(type, remap, true);
  });

  /* Fullscreen for every game, from one place. `host` is the element that goes
     fullscreen, normally the stage. Returns a handle so a game can add its own
     control; most just get the floating button. */
  function fullscreen(host, opts) {
    opts = opts || {};
    if (!host) { return null; }
    var row = bar(host);
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "g-ib g-fs";
    btn.title = "Fullscreen (F)";
    btn.setAttribute("aria-label", "Toggle fullscreen");
    btn.innerHTML = icon("fullscreen");
    row.right.appendChild(btn);

    /* iPhone has no element fullscreen at all: WebKit only ever grants it to a
       <video>, so requestFullscreen and webkitRequestFullscreen are both
       undefined on the stage and the old code's `if (req)` quietly did
       nothing -- the button was dead on every iOS device. So there are two
       modes. Native when the browser has it, and failing that a CSS one that
       pins the stage over the viewport, which is what the API would have done
       anyway. `cssMode` tracks the second, and on() answers for both so games
       reading isOn() cannot tell them apart. */
    var nativeReq = host.requestFullscreen || host.webkitRequestFullscreen;
    /* Inside a SayerOS window the window is the screen: the CSS mode pins the
       stage over the frame's own viewport, which is the window's client
       area, and a page that waits for fullscreen before it starts gets it
       there. Only under html.os-frame, which exists only in a window. */
    var inWindow = document.documentElement.classList.contains("os-frame");
    if (inWindow) { nativeReq = null; }
    var cssMode = false;
    var maxBtn = null;
    var rot = null;          /* the .g-rot frame while the picture is turned */
    var strays = null;       /* catches children added to the host while it is */
    var lockPending = false, lockedByUs = false;
    var pushed = false, keptScroll = 0;

    function nativeOn() {
      return (document.fullscreenElement || document.webkitFullscreenElement) === host;
    }
    function on() { return nativeOn() || cssMode; }

    /* The fullscreen sizing rule needs the picture's ratio as a number, which
       CSS cannot read off a canvas for itself. Shell.canvas writes it for the
       canvases it owns; this covers the rest, the WebGL pictures mostly, from
       whatever shape they were last drawn at. */
    function ratios() {
      var cs = host.querySelectorAll("canvas");
      for (var i = 0; i < cs.length; i++) {
        if (cs[i].__shellBound || !cs[i].width || !cs[i].height) { continue; }
        cs[i].style.setProperty("--ar", (cs[i].width / cs[i].height).toFixed(5));
      }
    }

    function refocus(had) {
      if (had && had.focus && document.activeElement !== had && document.contains(had)) {
        try { had.focus({ preventScroll: true }); } catch (e) {}
      }
    }
    /* Moving a node out of the document and back drops focus, and Doom's
       canvas is focused, so it is put back. */
    function turn() {
      if (rot) { return; }
      rot = document.createElement("div");
      rot.className = "g-rot";
      var had = document.activeElement;
      while (host.firstChild) { rot.appendChild(host.firstChild); }
      host.appendChild(rot);
      host.classList.add("g-full-rot");
      turned = rot;
      refocus(had);
      /* the pad arrives after the class does, and chess appends its promotion
         panel to the stage mid-game; anything that lands beside the frame goes
         into it */
      if (window.MutationObserver) {
        strays = new MutationObserver(gather);
        strays.observe(host, { childList: true });
      }
      fitAll();
      window.dispatchEvent(new Event("resize"));
    }
    function gather() {
      if (!rot) { return; }
      var kids = Array.prototype.slice.call(host.childNodes);
      for (var i = 0; i < kids.length; i++) { if (kids[i] !== rot) { rot.appendChild(kids[i]); } }
    }
    function restore() {
      if (!rot) { return; }
      if (strays) { strays.disconnect(); strays = null; }
      var had = document.activeElement;
      while (rot.firstChild) { host.appendChild(rot.firstChild); }
      if (rot.parentNode) { rot.parentNode.removeChild(rot); }
      if (turned === rot) { turned = null; }
      rot = null;
      host.classList.remove("g-full-rot");
      refocus(had);
      fitAll();
      window.dispatchEvent(new Event("resize"));
    }

    function canLock() {
      return !!(window.screen && screen.orientation && typeof screen.orientation.lock === "function");
    }
    function lockLandscape() {
      try {
        var p = screen.orientation.lock("landscape");
        return (p && typeof p.then === "function") ? p : Promise.resolve();
      } catch (e) { return Promise.reject(e); }
    }
    function unlock() {
      if (!lockedByUs) { return; }
      lockedByUs = false;
      try { screen.orientation.unlock(); } catch (e) {}
    }

    /* a g-bleed picture has no shape to keep: it is redrawn for whatever box
       it gets, so on an upright phone it fills the upright screen instead */
    function wantsTurn() {
      /* g-turn marks a bleed stage whose own side panel needs a landscape screen */
      if (opts.turn === false || (host.classList.contains("g-bleed") && !host.classList.contains("g-turn"))) { return false; }
      return on() && coarse() && upright();
    }

    /* Decides between the screen turning and the picture turning. Runs on
       every change of state and on every resize, so a phone physically turned
       to landscape while the frame is up gets the frame taken down again, and
       one turned back gets it put up. Only the touch case: a portrait monitor
       on a desk is portrait on purpose. */
    function orient() {
      if (!wantsTurn()) { restore(); return; }
      if (rot || lockPending) { return; }
      if (nativeOn() && canLock()) {
        lockPending = true;
        lockLandscape().then(function () {
          lockPending = false; lockedByUs = true;
          /* Granted is not the same as turned: the resize that follows a
             real turn takes the frame down by itself, and if it never comes,
             which is what a system-wide rotation lock looks like from here,
             the picture turns instead. */
          setTimeout(function () { if (wantsTurn() && !rot) { turn(); } }, 700);
        }, function () {
          lockPending = false;
          if (wantsTurn()) { turn(); }
        });
        return;
      }
      turn();
    }

    /* ---- the picture's size, by rule ----
       A canvas is sharp when its backing store is its displayed size times
       the device pixel ratio, or, for pixel art, when the displayed size is a
       whole multiple of the backing store and the scaling is nearest
       neighbour. Shell.canvas keeps the first rule for the canvases it owns;
       a page whose canvas the shell does not own says which rule it wants
       with one attribute, and the shell sizes it in fullscreen:

         data-fit="sharp"    backing = box x DPR, the shell owns the store and
                             the transform, the page draws in its width and
                             height attributes as before
         data-fit="integer"  the page owns a fixed backing store (Doom's
                             640x400); the shell shows it at the largest whole
                             multiple of device pixels that fits, nearest
                             neighbour, centred on a whole pixel; smaller than
                             1:1 it is contained and smoothed instead
         data-fit="fixed"    a fixed backing store shown contained at its own
                             ratio, smoothed, which is what the stage's CSS
                             does once it knows the ratio

       Only while fullscreen is up, and everything set is taken off again on
       the way out, so nothing outside fullscreen changes. */
    function frameOf() { return host.querySelector(":scope > .g-rot") || host; }
    function band(name) {
      var v = parseFloat(getComputedStyle(host).getPropertyValue(name));
      return isFinite(v) ? v : 0;
    }
    function fitOne(c) {
      var mode = c.getAttribute("data-fit");
      if (mode === "sharp") {
        if (!c.__shellBound) { canvas(c, c.width || 1, c.height || 1); }
        else { c.__shellFit(); }
        return;
      }
      if (!on()) {
        if (c.__shellFitStyle != null) {
          c.style.cssText = c.__shellFitStyle;
          c.__shellFitStyle = null;
        }
        return;
      }
      if (c.__shellFitStyle == null) { c.__shellFitStyle = c.style.cssText; }
      var bw = c.width, bh = c.height;
      if (!bw || !bh) { return; }
      var f = frameOf(), dpr = window.devicePixelRatio || 1;
      var boxW = f.clientWidth, boxH = f.clientHeight;
      var padL = 0, padR = 0;
      if (host.classList.contains("has-tpad")) { padL = band("--tpad-l"); padR = band("--tpad-r"); }
      if (hud) { padR += hud.offsetWidth; }
      var gapW = Math.max(1, boxW - padL - padR);
      var w, h, nn = false;
      if (mode === "integer") {
        var k = Math.floor(Math.min(gapW * dpr / bw, boxH * dpr / bh));
        if (k >= 1) { w = k * bw / dpr; h = k * bh / dpr; nn = true; }
      }
      if (!nn) {
        var sc = Math.min(gapW / bw, boxH / bh);
        w = bw * sc; h = bh * sc;
      }
      /* centred in the gap, on a whole device pixel, or nearest neighbour
         shows a seam where the half pixel falls */
      var x = Math.round((padL + (gapW - w) / 2) * dpr) / dpr;
      var y = Math.round(((boxH - h) / 2) * dpr) / dpr;
      var st = c.style;
      st.position = "absolute"; st.left = x + "px"; st.top = y + "px";
      st.width = w + "px"; st.height = h + "px";
      st.maxWidth = st.maxHeight = "none"; st.margin = "0"; st.objectFit = "fill";
      st.imageRendering = nn ? "pixelated" : "auto";
    }
    function fitAll() {
      var cs = host.querySelectorAll("canvas[data-fit]");
      for (var i = 0; i < cs.length; i++) { fitOne(cs[i]); }
    }

    /* The box settling is the moment to size by, not the events that lead
       up to it. The events fire before the new layout exists, and under
       prefers-reduced-motion the site's 0.01ms transition means the layout
       is still not there a frame later. So the stage is watched, and when
       its box changes while fullscreen is up, or as it comes down, the page
       hears the resize it already listens for, once the box is real. */
    var lastBox = null, leaving = 0, pending = false;
    function settled() {
      pending = false;
      fitAll();
      window.dispatchEvent(new Event("resize"));
    }
    if (window.ResizeObserver) {
      new ResizeObserver(function (entries) {
        var r = entries[entries.length - 1].contentRect;
        var box = Math.round(r.width) + "x" + Math.round(r.height);
        var first = lastBox === null;
        lastBox = box;
        if (first || (!on() && performance.now() > leaving)) { return; }
        if (!pending) { pending = true; requestAnimationFrame(settled); }
      }).observe(host);
    }
    /* the pad's bands arrive as a class on the stage after the box has
       settled, and a picture sized to the gap between them has to follow */
    var lastCls = host.className;
    if (window.MutationObserver) {
      new MutationObserver(function () {
        /* the same classes written again are not a change, and a page that
           writes a class on every resize must not be answered with another */
        if (host.className === lastCls) { return; }
        lastCls = host.className;
        if (on() && !pending) { pending = true; requestAnimationFrame(settled); }
      }).observe(host, { attributes: true, attributeFilter: ["class"] });
    }

    function sync() {
      var isOn = on();
      if (!isOn) { leaving = performance.now() + 1500; }
      host.classList.toggle("g-full", isOn);
      host.classList.toggle("g-full-css", cssMode);
      /* the page behind a CSS-fullscreen stage must not scroll under it */
      document.documentElement.classList.toggle("g-full-lock", cssMode);
      btn.innerHTML = icon(isOn ? "exit-fullscreen" : "fullscreen");
      btn.title = isOn ? "Exit fullscreen (F)" : "Fullscreen (F)";
      if (maxBtn) {
        maxBtn.innerHTML = icon(cssMode ? "exit-window" : "fill-window");
        maxBtn.title = cssMode ? "Back to the page" : "Fill the window";
      }
      /* the row lives under the stage, and only the fullscreen element is
         painted, so it moves in for the duration and back out after */
      row.follow(isOn);
      if (isOn) { ratios(); hudOn(); } else { hudOff(); }
      orient();
      if (!isOn) { unlock(); }
      fitAll();
      if (opts.onChange) { opts.onChange(isOn); }
      /* a canvas sized from its box needs to hear that the box just changed */
      window.dispatchEvent(new Event("resize"));
    }

    /* The CSS mode gets a history entry of its own, so the back gesture
       closes it the way it closes native fullscreen on Android, instead of
       leaving the page with the game still running behind. Leaving by the
       button or Escape pops that entry again so nothing is left behind for
       the next back press to swallow. Scroll is put back by hand: locking the
       page keeps it in most engines, but not in all of them. */
    function cssEnter() {
      keptScroll = window.scrollY || window.pageYOffset || 0;
      cssMode = true;
      try { history.pushState({ gFull: 1 }, ""); pushed = true; } catch (e) { pushed = false; }
      sync();
    }
    function cssExit(fromHistory) {
      if (!cssMode) { return; }
      cssMode = false;
      sync();
      window.scrollTo(0, keptScroll);
      var ours = pushed;
      pushed = false;
      if (ours && !fromHistory && history.state && history.state.gFull) {
        try { history.back(); } catch (e) {}
      }
    }
    window.addEventListener("popstate", function () { if (cssMode) { cssExit(true); } });

    function toggle() {
      if (cssMode) { cssExit(false); return; }
      if (!on()) { measureNat(); }
      if (nativeOn()) {
        var ex = document.exitFullscreen || document.webkitExitFullscreen;
        if (ex) { try { ex.call(document); } catch (e) {} }
        return;
      }
      if (nativeReq) {
        try {
          var r = nativeReq.call(host);
          /* Android Chrome can also refuse (a rejected promise rather than a
             missing method), so the fallback catches that too. */
          if (r && r.catch) { r.catch(function () { cssEnter(); }); }
          return;
        } catch (e) { /* fall through to CSS */ }
      }
      cssEnter();
    }
    btn.addEventListener("click", toggle);
    /* Fill the window: the CSS mode on purpose, with the browser's own bar
       kept. Only where real fullscreen exists, because where it does not the
       fullscreen button already does exactly this. */
    if (nativeReq) {
      maxBtn = document.createElement("button");
      maxBtn.type = "button";
      maxBtn.className = "g-ib g-max";
      maxBtn.title = "Fill the window";
      maxBtn.setAttribute("aria-label", "Fill the window");
      maxBtn.innerHTML = icon("fill-window");
      row.right.insertBefore(maxBtn, btn);
      maxBtn.addEventListener("click", function () {
        if (cssMode) { cssExit(false); return; }
        if (nativeOn()) {
          var ex = document.exitFullscreen || document.webkitExitFullscreen;
          if (ex) { try { ex.call(document); } catch (e) {} }
        }
        measureNat(); cssEnter();
      });
    }
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    window.addEventListener("resize", function () { if (on()) { orient(); } });
    window.addEventListener("orientationchange", function () {
      setTimeout(function () { if (on()) { orient(); } }, 60);
    });
    /* Native fullscreen has its own Escape. The CSS one has to bring its own,
       and only while it is actually up, so games that use Escape themselves
       are untouched the rest of the time. */
    window.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && cssMode) { cssExit(false); }
    });
    /* Games that read bare letters (hangman, anything with typing) pass
       hotkey:false, because F is one of their moves. */
    if (opts.hotkey !== false) {
      window.addEventListener("keydown", function (e) {
        if (e.key !== "f" && e.key !== "F") { return; }
        if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) { return; }
        if (e.metaKey || e.ctrlKey || e.altKey) { return; }
        toggle();
      });
    }
    /* ---------- the HUD, in fullscreen ----------
       A picture narrower than the screen, a square board on a 16:9 screen,
       left two empty bands of black either side, which read as a small TV
       stood in the middle of a big one. Where the band is wide enough the
       picture moves left and the page's own readouts and controls stand in a
       column on the right: the title, the score chips, the controls row. They
       are the page's elements moved in, not copies, so every button keeps its
       handler, and each goes back where it came from on the way out.

       A page made of elements rather than one big canvas (cards, a word grid,
       a terminal) is zoomed to the screen as well, so it is laid out at its
       page size and drawn at the screen's resolution instead of sitting at
       its page size in the middle of the black. */
    var hud = null, hudMoved = [], natW = 0, natH = 0, isDom = false;
    function measureNat() {
      natW = host.offsetWidth; natH = host.offsetHeight;
      var area = natW * natH, big = 0, cs = host.querySelectorAll("canvas");
      for (var i = 0; i < cs.length; i++) {
        var r = cs[i].getBoundingClientRect();
        big = Math.max(big, r.width * r.height);
      }
      /* a page that lays itself out to the fullscreen frame says so and is
         left at its own size */
      isDom = area > 0 && big < 0.5 * area && !host.hasAttribute("data-fit-self");
    }
    function pictureRatio() {
      if (isDom) { return natW / Math.max(1, natH); }
      var cs = host.querySelectorAll("canvas"), best = null, ba = 0;
      for (var i = 0; i < cs.length; i++) {
        var a = cs[i].width * cs[i].height;
        if (a > ba) { ba = a; best = cs[i]; }
      }
      if (!best) { return 16 / 9; }
      var ar = parseFloat(best.style.getPropertyValue("--ar"));
      return isFinite(ar) && ar > 0 ? ar : best.width / best.height;
    }
    function hudOn() {
      if (hud || inWindow || (coarse() && upright())) { return; }
      var vw = host.clientWidth, vh = host.clientHeight;
      var hw = Math.max(300, Math.min(420, Math.round(vw * 0.22)));
      var free = vw - Math.min(vw, vh * pictureRatio());
      var parts = [document.querySelector("main .g-stats"), document.querySelector("main .g-controls")]
        .filter(function (el) { return el && !host.contains(el); });
      var k = 1;
      if (isDom && natW && natH) {
        k = Math.min((vw - (free >= hw && parts.length ? hw : 0)) / natW, vh / natH, 3);
        if (k > 1.04) { host.style.zoom = k; host.classList.add("g-zoomed"); } else { k = 1; }
      }
      if (free < hw || !parts.length) { return; }
      hud = document.createElement("aside");
      hud.className = "g-hud";
      hud.style.width = hw + "px";
      if (k !== 1) { hud.style.zoom = 1 / k; }
      host.style.setProperty("--hud-w", (hw / k) + "px");
      var h1 = document.querySelector("main h1");
      if (h1) {
        var t = document.createElement("div");
        t.className = "g-hud-t";
        t.textContent = h1.textContent.trim();
        hud.appendChild(t);
      }
      parts.forEach(function (el) {
        var mark = document.createComment("hud");
        el.parentNode.insertBefore(mark, el);
        hudMoved.push([el, mark]);
        hud.appendChild(el);
      });
      host.appendChild(hud);
      host.classList.add("has-hud");
    }
    function hudOff() {
      hudMoved.forEach(function (m) { m[1].parentNode.insertBefore(m[0], m[1]); m[1].remove(); });
      hudMoved = [];
      if (hud) { hud.remove(); hud = null; }
      host.classList.remove("has-hud", "g-zoomed");
      host.style.zoom = "";
      host.style.removeProperty("--hud-w");
    }

    /* ---------- the menu, in fullscreen ----------
       In fullscreen the picture is the whole screen and the rows of controls
       under it are not there to be used. What the page offers goes behind
       one caret in the same row as the sound and fullscreen buttons, drawn
       from the same reading and the same menu SayerOS drops from a window's
       title (assets/js/os-menu.js): each box the page named a submenu to the
       side, options ticked, sliders as rows. Three plain switches or fewer
       sit in the row as one segmented control instead. It lives in the row,
       so it can never sit on top of the fullscreen button.

       Nothing of this exists until fullscreen goes up, it is taken away on
       the way out, and inside a SayerOS window it is never built at all,
       because the window's own title carries the menu. */
    var mini = null, miniPop = null, miniRead = null, miniSeg = null;
    function miniOff() {
      if (miniPop) { miniPop.close(); miniPop = null; }
      if (mini) { mini.remove(); mini = null; }
      if (miniSeg) { miniSeg.remove(); miniSeg = null; }
    }
    function miniRefresh() {
      var M = window.OsMenu;
      var main = document.querySelector("main.shell") || document.body;
      var boxes = M.takenBoxes(host, main);
      /* not the bar: it is on screen beside the caret already, and reading it
         put the same buttons in the row twice */
      miniRead = M.harvest({ main: main, stage: host, boxes: boxes, bar: null });
    }
    function miniItem(i) {
      for (var g = 0; g < miniRead.groups.length; g++) {
        var items = miniRead.groups[g].items;
        for (var k = 0; k < items.length; k++) { if (items[k].i === i) { return items[k]; } }
      }
      return null;
    }
    function miniPress(i) { var el = miniRead.els[i]; if (el && el.click) { el.click(); } }
    function miniSet(i, v) {
      var el = miniRead.els[i];
      if (!el) { return; }
      var k = el.type ? String(el.type).toLowerCase() : "";
      if (k === "checkbox") { el.checked = !!v; }
      else if (k === "radio") {
        var rs = document.querySelectorAll('input[type="radio"][name="' + el.name + '"]');
        for (var r = 0; r < rs.length; r++) { if (rs[r].value === v) { rs[r].checked = true; fire(rs[r]); } }
        return;
      } else { el.value = v; }
      fire(el);
    }
    function miniOpen() {
      if (miniPop) { miniPop.close(); miniPop = null; return; }
      var M = window.OsMenu;
      miniRefresh();
      var items = M.menuItems(miniRead.groups);
      if (!items.length) { return; }
      mini.classList.add("on");
      var p = M.popup({
        host: frameOf(), anchor: mini, items: items, icon: icon, align: "right", cls: "gm",
        onPress: miniPress, onSet: miniSet,
        itemAt: function (i) { miniRefresh(); return miniItem(i); },
        onClose: function () { mini.classList.remove("on"); if (miniPop === p) { miniPop = null; } }
      });
      miniPop = p;
    }
    function fire(el) {
      try { el.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) {}
      try { el.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
    }
    function miniOn() {
      if (mini || miniSeg || !window.OsMenu) { return; }
      miniRefresh();
      if (!miniRead.groups.length) { return; }
      var sh = window.OsMenu.shape(miniRead.groups);
      if (sh.inline.length) {
        miniSeg = document.createElement("span");
        miniSeg.className = "gm-seg";
        miniSeg.innerHTML = window.OsMenu.segHtml(sh.inline, { icon: icon });
        miniSeg.addEventListener("click", function (e) {
          var b = e.target.closest("[data-one]");
          if (b) { e.stopPropagation(); miniPress(+b.getAttribute("data-one")); }
        });
        row.right.insertBefore(miniSeg, row.right.firstChild);
        return;
      }
      if (!sh.menu.length) { return; }
      mini = document.createElement("button");
      mini.type = "button";
      mini.className = "g-ib gm-open";
      mini.title = "Menu";
      mini.setAttribute("aria-label", "Menu");
      mini.setAttribute("aria-haspopup", "true");
      mini.innerHTML = icon("chevron-down");
      mini.addEventListener("click", function (e) { e.stopPropagation(); miniOpen(); });
      row.right.insertBefore(mini, row.right.firstChild);
    }
    function miniSync() {
      if (!on() || inWindow || hud) { miniOff(); return; }
      if (window.OsMenu) { miniOn(); return; }
      var sc = document.createElement("script");
      sc.src = "/assets/js/os-menu.js";
      sc.onload = function () { if (on()) { miniOn(); } };
      document.head.appendChild(sc);
    }
    document.addEventListener("fullscreenchange", function () { setTimeout(miniSync, 40); });
    var wasToggle = toggle;
    toggle = function () { wasToggle(); setTimeout(miniSync, 60); };

    return { toggle: function () { toggle(); }, isOn: on, button: btn, fit: fitAll, menu: miniSync };
  }

  /* A pause control that is a button, not just a key nobody discovers.
     `get`/`set` let the game keep owning its own paused flag. */
  function pauseButton(host, get, set) {
    if (!host) { return null; }
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn g-pause";
    host.appendChild(btn);
    function sync() {
      var p = get();
      btn.innerHTML = icon(p ? "play" : "pause") + "<span>" + (p ? "Resume" : "Pause") + "</span>";
    }
    function toggle() { set(!get()); sync(); }
    btn.addEventListener("click", toggle);
    /* P only. Escape is the browser's own gesture for leaving fullscreen, and
       binding it here meant exiting fullscreen also left you paused. */
    window.addEventListener("keydown", function (e) {
      if (e.key !== "p" && e.key !== "P") { return; }
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) { return; }
      toggle();
    });
    sync();
    return { sync: sync, toggle: toggle, button: btn };
  }

  /* Fixed-step update with a rendering pass; dt never spikes after a tab
     switch, which is what makes games explode on resume. */
  function loop(step, draw) {
    var last = performance.now(), acc = 0, STEP = 1 / 60, running = true;
    function frame(now) {
      if (!running) { return; }
      acc += Math.min((now - last) / 1000, 0.25);
      last = now;
      while (acc >= STEP) { step(STEP); acc -= STEP; }
      draw();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return {
      stop: function () { running = false; },
      start: function () { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
    };
  }

  function best(key, value) {
    var k = "sayer:best:" + key;
    try {
      var cur = parseFloat(localStorage.getItem(k) || "0") || 0;
      if (value === undefined) { return cur; }
      if (value > cur) { localStorage.setItem(k, String(value)); return value; }
      return cur;
    } catch (e) { return value || 0; }
  }

  /* One overlay shape for every game: title, line of copy, one button. */
  function overlay(host) {
    var el = document.createElement("div");
    el.className = "g-overlay";
    /* hidden from the accessibility tree until a game fills it in, or every
       page ships a nameless button and an empty dialog */
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = '<div class="g-overlay-in">' +
      '<h2 class="g-ov-title"></h2>' +
      '<p class="g-ov-desc"></p>' +
      '<button class="btn btn-primary g-ov-btn" type="button"></button>' +
      '</div>';
    host.appendChild(el);
    var title = el.querySelector(".g-ov-title");
    var desc = el.querySelector(".g-ov-desc");
    var btn = el.querySelector(".g-ov-btn");
    var onGo = null;
    btn.addEventListener("click", function () { if (onGo) { onGo(); } });
    var timer = null;
    return {
      /* `delay` exists because losing used to paste a panel over the board the
         same frame you died, so you never saw what killed you. Death calls
         should pass ~800ms and let the last moment play. */
      show: function (t, d, label, go, delay) {
        clearTimeout(timer);
        var run = function () {
          title.textContent = t; desc.textContent = d || "";
          btn.textContent = label || "Play";
          onGo = go; el.classList.add("on");
          el.setAttribute("aria-hidden", "false");
          btn.focus();
        };
        if (delay) { timer = setTimeout(run, delay); } else { run(); }
      },
      hide: function () {
        clearTimeout(timer);
        el.classList.remove("on");
        el.setAttribute("aria-hidden", "true");
      }
    };
  }

  /* Held-key state plus one-shot presses, with the page-scrolling keys
     swallowed so arrow keys don't move the document under the game. */
  function keys(map) {
    var down = Object.create(null);
    var BLOCK = { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, " ": 1 };

    /* Shift changes what a key calls itself. Hold W, then press Shift to run,
       and the keyup arrives as "W" while "w" is what went down, so "w" is never
       cleared and the player walks on for ever. Both cases are released. */
    function release(k) {
      if (k === undefined) { return; }
      down[k] = false;
      if (k.length === 1) {
        down[k.toLowerCase()] = false;
        down[k.toUpperCase()] = false;
      }
    }

    /* Nothing sends a keyup for a key that was held when the page stopped
       listening. Escape dropping pointer lock is the everyday way in: hold
       forward, press Escape, and the game is left believing forward is still
       down with no event coming to say otherwise. */
    function clearAll() { for (var k in down) { down[k] = false; } }

    window.addEventListener("keydown", function (e) {
      if (BLOCK[e.key]) { e.preventDefault(); }
      if (!down[e.key] && map && map[e.key]) { map[e.key](); }
      down[e.key] = true;
    });
    window.addEventListener("keyup", function (e) { release(e.key); });
    window.addEventListener("blur", clearAll);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) { clearAll(); }
    });
    document.addEventListener("pointerlockchange", function () {
      if (!document.pointerLockElement) { clearAll(); }
    });
    return down;
  }

  function stat(host, label) {
    var d = document.createElement("div");
    d.className = "g-stat";
    d.innerHTML = '<span>' + label + '</span><b>0</b>';
    host.appendChild(d);
    var b = d.querySelector("b");
    return function (v) { b.textContent = v; };
  }

  /* ---- the control row ----
     One row under every stage: what the computer is doing on the left
     (thinking, a sequence that can be skipped) and the shell's own buttons on
     the right (mute, fullscreen). Pages append their own to row.right. In
     fullscreen the row moves into the stage, because only the fullscreen
     element is painted, and sits in a corner the picture does not use; on a
     phone with a pad it goes to the left band above the D-pad. It is made
     once per stage, by whichever of Shell.fullscreen, think or sequence asks
     first. */
  function bar(host) {
    if (host.__shellBar) { return host.__shellBar; }
    var el = document.createElement("div");
    el.className = "g-bar";
    var left = document.createElement("div"); left.className = "g-bar-l";
    var right = document.createElement("div"); right.className = "g-bar-r";
    el.appendChild(left); el.appendChild(right);
    /* a slot marks where the row lives in flow, so it can come back from the
       stage after fullscreen; after the pad's wrapper when there is one */
    var slot = document.createElement("div");
    slot.className = "g-bar-slot";
    var anchor = host;
    if (host.parentNode && host.parentNode.classList && host.parentNode.classList.contains("tpad-play")) { anchor = host.parentNode; }
    /* Under the stage with a pointer. Above it on a touch screen: a board
       taller than the screen put the row below the fold, so the one control
       that makes a phone's board bigger had to be scrolled for, and on the
       pages with a pad the sticky pad sat on top of it. */
    var above = coarse();
    if (above) { slot.className += " g-bar-slot-top"; }
    if (anchor.parentNode) { anchor.parentNode.insertBefore(slot, above ? anchor : anchor.nextSibling); }
    slot.appendChild(el);
    /* the row is as wide as the frame it sits under, so its buttons line up
       with the frame's edge rather than the shell's */
    function size() {
      if (host.classList.contains("g-full")) { return; }
      var w = Math.round(rectOf.call(host).width);
      slot.style.width = w ? w + "px" : "";
    }
    if (window.ResizeObserver) { new ResizeObserver(size).observe(host); }
    window.addEventListener("resize", size);
    requestAnimationFrame(size);
    /* In fullscreen the row lies over the frame, and a picture that does not
       fill the frame leaves a band at each side. The row belongs in a band:
       pinned to the corner it covered the tray on backgammon and the corner
       of the rack on pool. Which band, and whether either is wide enough, is
       measured, because only the page knows how wide its picture came out.
       With a pad up the bands are the pad's and the corner is already the
       clear spot, so that case is left alone. */
    function picture(frame) {
      var c = frame.querySelector("canvas");
      if (c) { return c; }
      var best = null, area = 0, kids = frame.children;
      for (var i = 0; i < kids.length; i++) {
        var k = kids[i];
        if (k === el || k.id === "tpad" || k.classList.contains("g-bar")) { continue; }
        var r = k.getBoundingClientRect(), a = r.width * r.height;
        if (a > area) { area = a; best = k; }
      }
      return best;
    }
    function place() {
      el.classList.remove("g-bar-col");
      el.style.left = el.style.top = el.style.right = "";
      if (!host.classList.contains("g-full") || host.classList.contains("has-tpad")) { return; }
      var frame = host.querySelector(":scope > .g-rot") || host;
      var pic = picture(frame);
      if (!pic) { return; }
      var f = frame.getBoundingClientRect(), p = pic.getBoundingClientRect();
      var pad = 10, gapR = f.right - p.right, gapL = p.left - f.left;
      /* the row first, and if neither band takes it lying down, the same
         buttons in a column, which any band wider than one button will hold */
      for (var pass = 0; pass < 2; pass++) {
        if (pass) { el.classList.add("g-bar-col"); }
        var w = el.offsetWidth, h = el.offsetHeight;
        if (!w) { break; }
        var x = gapR >= w + pad * 2 ? p.right - f.left + (gapR - w) / 2
              : gapL >= w + pad * 2 ? (gapL - w) / 2 : null;
        if (x === null) { continue; }
        el.style.left = Math.round(x) + "px";
        el.style.top = Math.round(pass ? (f.height - h) / 2 : pad) + "px";
        return;
      }
      el.classList.remove("g-bar-col");
    }
    window.addEventListener("resize", function () { requestAnimationFrame(place); });
    var api = {
      el: el, left: left, right: right, host: host,
      place: place,
      follow: function (full) {
        if (full) {
          var into = host.querySelector(":scope > .g-rot") || host;
          if (el.parentNode !== into) { into.appendChild(el); }
        } else if (el.parentNode !== slot) { slot.appendChild(el); }
        requestAnimationFrame(place);
        setTimeout(place, 120);
      }
    };
    host.__shellBar = api;
    mountMute(api);
    return api;
  }
  function stageOf() {
    return document.querySelector(".g-stage.g-full") || document.getElementById("stage") ||
           document.querySelector(".g-stage");
  }

  /* The mute control, once the page has said it makes a noise (Sfx.use or
     the first Sfx.play). Site wide: sfx.js keeps the flag in localStorage and
     announces changes, and the button only reflects it. */
  function mountMute(api) {
    if (api.mute || !window.Sfx) { return; }
    if (!window.Sfx.used()) {
      window.addEventListener("sayer:sfx", function () { mountMute(api); }, { once: true });
      return;
    }
    var b = document.createElement("button");
    b.type = "button";
    b.className = "g-ib g-mute";
    function sync() {
      var m = window.Sfx.muted();
      b.innerHTML = icon(m ? "sound-off" : "sound-on");
      b.title = m ? "Sound off" : "Sound on";
      b.setAttribute("aria-label", m ? "Turn sound on" : "Turn sound off");
      b.setAttribute("aria-pressed", m ? "true" : "false");
    }
    b.addEventListener("click", function () { window.Sfx.toggle(); sync(); });
    window.addEventListener("sayer:mute", sync);
    sync();
    api.right.insertBefore(b, api.right.firstChild);
    api.mute = b;
  }

  /* ---- pacing ----
     Nothing the computer does should land the instant you move. think()
     shows a Thinking state in the row, runs the search, and holds the reply
     until a beat has passed; sequence() plays a list of events one at a time
     with a skip on tap or key; tween() moves a thing from here to there; and
     wait() is a pause that a skip cuts short. */
  var draining = false;   /* a skipped sequence is running its remaining steps flat out */
  var busyCount = 0;
  function busy() { return busyCount > 0; }

  function pill(api, cls, html) {
    var p = document.createElement("span");
    p.className = cls;
    p.innerHTML = html;
    api.left.appendChild(p);
    return p;
  }

  function think(fn, opts) {
    opts = opts || {};
    var min = opts.min == null ? 500 : opts.min;
    var max = opts.max == null ? Math.max(min, min + 400) : Math.max(min, opts.max);
    var hold = min + Math.random() * (max - min);
    var host = opts.host || stageOf();
    var api = host ? bar(host) : null;
    var p = api ? pill(api, "g-think", icon("think") + "<span>" + (opts.label || "Thinking") + "</span>") : null;
    var start = performance.now();
    busyCount++;
    return new Promise(function (resolve, reject) {
      function done(ok, v) {
        busyCount--;
        if (p && p.parentNode) { p.parentNode.removeChild(p); }
        (ok ? resolve : reject)(v);
      }
      /* a frame's grace, so the state paints before a heavy search blocks
         the thread */
      setTimeout(function () {
        var out;
        try { out = fn(); } catch (e) { done(false, e); return; }
        Promise.resolve(out).then(function (v) {
          var left = draining ? 0 : hold - (performance.now() - start);
          setTimeout(function () { done(true, v); }, Math.max(0, left));
        }, function (e) { done(false, e); });
      }, 30);
    });
  }

  /* steps: functions, each returning nothing, a number of ms to hold, or a
     promise to wait for. Each is called with `skipped`, so a step can draw
     its end state at once when the viewer has skipped ahead. */
  function sequence(steps, opts) {
    opts = opts || {};
    var gap = opts.gap == null ? 350 : opts.gap;
    var host = opts.host || stageOf();
    var api = host && opts.skippable !== false ? bar(host) : null;
    var skipped = false, i = 0, p = null, off = [];
    busyCount++;
    return new Promise(function (resolve) {
      function unhook() { off.forEach(function (f) { f(); }); off = []; if (p && p.parentNode) { p.parentNode.removeChild(p); } }
      function finish() { busyCount--; if (skipped) { draining = false; } unhook(); resolve({ skipped: skipped }); }
      function skip() {
        if (skipped) { return; }
        skipped = true; draining = true;
        fastForward();
        if (p) { p.classList.add("g-skip-on"); }
      }
      function next() {
        if (i >= steps.length) { finish(); return; }
        var s = steps[i++], r = null;
        try { r = typeof s === "function" ? s(skipped) : s; } catch (e) { r = null; }
        var hold = typeof r === "number" ? r : 0;
        var after = function () { if (skipped) { next(); } else { setTimeout(next, hold + gap); } };
        if (r && typeof r.then === "function") { r.then(after, after); }
        else if (skipped) { next(); }
        else { setTimeout(after, 0); }
      }
      if (api) {
        p = pill(api, "g-skip", icon("forward") + "<span>Skip</span>");
        p.setAttribute("role", "button");
        p.tabIndex = 0;
        var onTap = function (e) { if (e.type === "keydown" && (e.key === "Shift" || e.key === "Control" || e.key === "Alt" || e.key === "Meta")) { return; } skip(); };
        p.addEventListener("click", skip);
        host.addEventListener("pointerdown", onTap, true);
        window.addEventListener("keydown", onTap, true);
        off.push(function () { host.removeEventListener("pointerdown", onTap, true); });
        off.push(function () { window.removeEventListener("keydown", onTap, true); });
      }
      next();
    });
  }

  var EASE = {
    linear: function (t) { return t; },
    "in": function (t) { return t * t; },
    out: function (t) { return 1 - (1 - t) * (1 - t); },
    inOut: function (t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; },
    back: function (t) { var c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
    bounce: function (t) {
      var n = 7.5625, d = 2.75;
      if (t < 1 / d) { return n * t * t; }
      if (t < 2 / d) { return n * (t -= 1.5 / d) * t + 0.75; }
      if (t < 2.5 / d) { return n * (t -= 2.25 / d) * t + 0.9375; }
      return n * (t -= 2.625 / d) * t + 0.984375;
    }
  };
  var live = [];
  function fastForward() { live.slice().forEach(function (r) { r.finish(); }); }
  /* onFrame(eased, raw) every frame, ending on exactly 1. Runs under
     prefers-reduced-motion too: the owner's desktop reports it on every page
     and the motion is what makes a move readable, so it is never skipped for
     that reason, only for a skip. */
  function tween(ms, easing, onFrame) {
    if (typeof easing === "function" && onFrame === undefined) { onFrame = easing; easing = "out"; }
    var fn = typeof easing === "function" ? easing : (EASE[easing] || EASE.out);
    return new Promise(function (resolve) {
      var t0 = performance.now(), rec = null;
      function finish() {
        var k = live.indexOf(rec);
        if (k >= 0) { live.splice(k, 1); }
        try { onFrame(1, 1); } catch (e) {}
        resolve();
      }
      rec = { finish: finish };
      if (draining || !(ms > 0)) { finish(); return; }
      live.push(rec);
      function frame(now) {
        if (live.indexOf(rec) < 0) { return; }
        var t = Math.min(1, (now - t0) / ms);
        if (t >= 1) { finish(); return; }
        try { onFrame(fn(t), t); } catch (e) {}
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }
  function wait(ms) {
    return new Promise(function (resolve) {
      if (draining || !(ms > 0)) { resolve(); return; }
      var rec = { finish: function () { var k = live.indexOf(rec); if (k >= 0) { live.splice(k, 1); } clearTimeout(t); resolve(); } };
      var t = setTimeout(rec.finish, ms);
      live.push(rec);
    });
  }

  /* ---- WASD and arrows both work ----
     Every page that reads one set hears the other as well, from here, so no
     game is edited for it. The build reads each page's script and writes
     data-keys on <body>: "arrows" when the page only knows the arrow keys,
     so W A S D are mirrored onto them; "wasd" for the reverse; "both" when
     it already handles both, and nothing is mirrored; a page can also set
     keys: in its header to override. Mirrored events carry the same key,
     code and keyCode the real key would, bubble from the same target, and
     are marked so they are never mirrored again. Typing into a field is
     left alone. */
  var KEYCODES = { ArrowUp: [38, "ArrowUp"], ArrowDown: [40, "ArrowDown"], ArrowLeft: [37, "ArrowLeft"], ArrowRight: [39, "ArrowRight"],
                   w: [87, "KeyW"], a: [65, "KeyA"], s: [83, "KeyS"], d: [68, "KeyD"] };
  var TO_ARROW = { w: "ArrowUp", a: "ArrowLeft", s: "ArrowDown", d: "ArrowRight" };
  var TO_WASD = { ArrowUp: "w", ArrowLeft: "a", ArrowDown: "s", ArrowRight: "d" };
  var keysMode = null;
  function mirror(e) {
    if (e.__mirror) { return; }
    if (keysMode === null) { keysMode = (document.body && document.body.getAttribute("data-keys")) || "none"; }
    if (keysMode !== "arrows" && keysMode !== "wasd") { return; }
    if (e.ctrlKey || e.metaKey || e.altKey) { return; }
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) { return; }
    var to = keysMode === "arrows" ? (e.key.length === 1 ? TO_ARROW[e.key.toLowerCase()] : null) : TO_WASD[e.key];
    if (!to) { return; }
    if (keysMode === "wasd") { e.preventDefault(); }   /* the arrow would scroll the page */
    var d = KEYCODES[to];
    var ev = new KeyboardEvent(e.type, { key: to, code: d[1], keyCode: d[0], which: d[0], bubbles: true,
                                         cancelable: true, repeat: e.repeat, shiftKey: e.shiftKey });
    try {
      Object.defineProperty(ev, "keyCode", { get: function () { return d[0]; } });
      Object.defineProperty(ev, "which", { get: function () { return d[0]; } });
    } catch (x) {}
    ev.__mirror = true;
    (t || document).dispatchEvent(ev);
  }
  window.addEventListener("keydown", mirror, true);
  window.addEventListener("keyup", mirror, true);

  /* ---- saving a file ----
     Every page here that makes something the visitor might keep used to end
     with an <a download>, which hands the file to the browser and out of the
     site. Inside a SayerOS window that is the wrong place for it: the desktop
     has a filesystem of its own now, Files is looking at it, and a picture
     that goes to the downloads folder cannot be opened by the viewer sitting
     next to it. So one call decides. In a window the file is written into
     assets/js/os-fs.js and the shell is told; anywhere else the download
     happens exactly as it did before, so a page reached the ordinary way is
     unchanged.

     os-fs.js is fetched only when a page actually saves something, and only
     inside a window, so no page pays for it by carrying it. */
  var fsLoading = null;
  function loadFS() {
    if (window.OSFS) { return Promise.resolve(window.OSFS); }
    if (fsLoading) { return fsLoading; }
    fsLoading = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "/assets/js/os-fs.js";
      s.onload = function () { window.OSFS ? resolve(window.OSFS) : reject(new Error("os-fs.js loaded nothing")); };
      s.onerror = function () { reject(new Error("os-fs.js would not load")); };
      document.head.appendChild(s);
    });
    return fsLoading;
  }
  function plainDownload(blob, name) {
    var a = document.createElement("a");
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function inFrame() {
    try { return window.top !== window; } catch (e) { return true; }
  }
  /* Resolves { saved: true, path } when it went into the filesystem, or
     { saved: false, downloaded: true } when the browser took it. Nothing
     that calls this has to know which, and nothing that calls it has to
     wait for it either. */
  function saveFile(data, name, folder) {
    var blob = data instanceof Blob ? data : new Blob([data == null ? "" : data]);
    var nm = String(name || "file").replace(/[\\/]+/g, " ").trim() || "file";
    if (!inFrame()) {
      plainDownload(blob, nm);
      return Promise.resolve({ saved: false, downloaded: true, name: nm });
    }
    return loadFS().then(function (fs) {
      return fs.saveFile(blob, nm, folder);
    }, function () {
      plainDownload(blob, nm);
      return { saved: false, downloaded: true, name: nm };
    });
  }

  return { canvas: canvas, loop: loop, best: best, overlay: overlay, keys: keys, stat: stat,
           fullscreen: fullscreen, pauseButton: pauseButton,
           icon: icon, icons: icons, bar: bar, saveFile: saveFile,
           think: think, sequence: sequence, tween: tween, wait: wait, busy: busy, ease: EASE };
})();

/* ---------- Settings ----------
   The choices a game is set up with (match length, level, who moves first,
   which variant) are one Settings button in the controls row, not a row of
   pills beside the moves. Each choice is the page's own element moved into
   the panel, so its handler and its lit state are untouched. In fullscreen
   the HUD shows the panel open (site.css), and inside a SayerOS window
   nothing moves, because the window's title menu reads them in place. */
(function () {
  "use strict";
  function fold() {
    if (document.documentElement.classList.contains("os-frame")) { return; }
    var ctl = document.querySelector("main .g-controls");
    if (!ctl || ctl.querySelector(".g-set")) { return; }
    var picks = [];
    function take(el) {
      for (var i = 0; i < picks.length; i++) { if (picks[i].contains(el) || el.contains(picks[i])) { return; } }
      picks.push(el);
    }
    var groups = ctl.querySelectorAll('[role="group"], [role="radiogroup"]');
    for (var i = 0; i < groups.length; i++) {
      if (groups[i].querySelectorAll("button, input").length < 2) { continue; }
      /* a group in a wrapper of its own, with its name beside it, goes with
         the wrapper, or the name is left behind in the row */
      var gp = groups[i].parentElement;
      take(gp && gp !== ctl && ctl.contains(gp) &&
           gp.querySelectorAll('[role="group"], [role="radiogroup"]').length === 1 ? gp : groups[i]);
    }
    /* sliders stay out: they are played with while the thing runs, not set once */
    var sels = ctl.querySelectorAll("select, input[type=checkbox]");
    for (var k = 0; k < sels.length; k++) {
      var s = sels[k], box = s.closest("label") || s;
      /* a select whose wrapper holds only it and its label goes as the pair */
      var par = box.parentElement;
      if (par && par !== ctl && par.children.length <= 2 && !par.querySelector("button")) { box = par; }
      take(box);
      var prev = box.previousElementSibling;
      if (box === s && prev && prev.tagName === "LABEL" && !prev.querySelector("input, select")) { take(prev); }
    }
    if (!picks.length) { return; }
    picks.sort(function (a, b) { return a.compareDocumentPosition(b) & 4 ? -1 : 1; });
    var wrap = document.createElement("div");
    wrap.className = "g-set";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn g-set-btn";
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML = (window.Shell ? Shell.icon("settings") : "") + "<span>Settings</span>";
    var pop = document.createElement("div");
    pop.className = "g-set-pop";
    pop.id = "gSetPop";
    pop.hidden = true;
    btn.setAttribute("aria-controls", pop.id);
    picks[0].parentNode.insertBefore(wrap, picks[0]);
    picks.forEach(function (el) {
      var row = document.createElement("div");
      row.className = "g-set-row";
      /* a group says what it is in aria-label; a select brings its own label */
      var name = el.getAttribute("aria-label"), own = false;
      /* a child with words and no controls in it is the group's own name */
      for (var c = el.firstElementChild; c; c = c.nextElementSibling) {
        if (!/^(BUTTON|INPUT|SELECT|OPTION|OPTGROUP|TEXTAREA)$/.test(c.tagName) && c.textContent.trim() &&
            !c.querySelector("button, input, select, textarea")) { own = true; c.classList.add("g-set-n"); break; }
      }
      if (name && !own) {
        var n = document.createElement("span");
        n.className = "g-set-n";
        n.textContent = name;
        row.appendChild(n);
      }
      row.appendChild(el);
      pop.appendChild(row);
    });
    wrap.appendChild(btn);
    wrap.appendChild(pop);
    function shut() {
      if (pop.hidden) { return; }
      pop.classList.add("out");
      btn.setAttribute("aria-expanded", "false");
      setTimeout(function () { if (btn.getAttribute("aria-expanded") === "false") { pop.hidden = true; } pop.classList.remove("out"); }, 150);
    }
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (!pop.hidden && btn.getAttribute("aria-expanded") === "true") { shut(); return; }
      pop.classList.remove("out"); pop.hidden = false;
      /* it drops toward the middle of the page, whichever side the button is on */
      var r = btn.getBoundingClientRect();
      wrap.classList.toggle("g-set-l", r.left + r.width / 2 < window.innerWidth / 2);
      btn.setAttribute("aria-expanded", "true");
    });
    document.addEventListener("click", function (e) { if (!wrap.contains(e.target)) { shut(); } });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { shut(); } });
  }
  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", fold); } else { fold(); }
})();
