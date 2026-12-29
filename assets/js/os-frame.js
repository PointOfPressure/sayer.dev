/* The page's half of SayerOS.

   Loaded only on a page opened with ?os=1, which only the shell does. In a
   window the page is the application and the window is its chrome, so the
   page stops drawing chrome of its own: the header, the intro, the readout
   boxes and the control row all go (site.css, html.os-frame), and what they
   said is handed up here for the shell to draw in the shell's own hand. The
   page keeps everything that is the application: its stage, its own controls,
   its keyboard.

   Every game on this site is built on the same four parts, .g-head, .g-stat,
   .g-stage and .g-bar, so this is one file rather than a change per page. */
(function () {
  "use strict";

  var ORIGIN = location.origin;
  function post(m) { try { parent.postMessage(m, ORIGIN); } catch (e) {} }

  /* which kind of page this is, so the stylesheet can give a stage the whole
     window and a form a margin to breathe in */
  /* Not every game calls its stage .g-stage: the fractal viewer's is
     .fr-stage and the console's .cs-stage. build.mjs already treats anything
     ending -stage as the stage when it lines the suggestions rail up, so the
     same rule holds here. */
  /* A page's real surface is usually its .g-stage, or something else whose
     class ends -stage, because that is how every page here is built. Where it
     is neither, guessing is worse than being told: data-os-stage on the
     element the application really is says so, and the window gives that
     element the whole frame. The terminal's own window is one, the sorting
     page's picture is another. */
  /* a page may say data-os-tool to be read as a form whatever its classes
     say: the barcode generator's preview is named a stage and is a field */
  var stage = document.querySelector("[data-os-tool]") ? null :
              (document.querySelector("[data-os-stage]") ||
               document.querySelector('.g-stage, [class*="-stage"]'));
  if (stage) {
    stage.classList.add("os-stage");
    /* A named surface is usually nested a box or two down inside the page's
       own wrapper, and a box cannot fill a window its parent does not. Every
       box between it and main.shell is made a lane it can grow through. */
    if (stage.hasAttribute("data-os-stage")) {
      var up = stage.parentNode, main = document.querySelector("main.shell");
      while (up && up !== main && up.nodeType === 1) { up.classList.add("os-lane"); up = up.parentNode; }
    }
  }
  document.documentElement.classList.add(stage ? "os-game" : "os-tool");

  /* ---------- stopped, not unloaded ----------

     A minimised window used to give its page back, and the page came back a
     new one: a board with moves on it was an empty board again. So the shell
     keeps the page and sends {os:"pause"} instead, and this is the half that
     makes that free.

     The gate is on requestAnimationFrame rather than on any one page's own
     loop, because that is the one thing every animated page here has in
     common: Shell.loop asks for the next frame at the end of every frame, so
     holding the request holds the loop, and a page running its own raw rAF
     is held by exactly the same hand. Held callbacks are kept in order and
     handed to the real rAF on resume, and Shell.loop clamps its own dt at
     0.25s, so nothing explodes on the far side of a long pause.

     Audio is the other thing that keeps running in a hidden frame: every
     AudioContext the page makes is registered here and suspended, and any
     media element that was playing is paused and started again on resume.

     What is not stopped: setTimeout and setInterval, which are cheap, and
     the page's own state, which is the whole point. */
  var paused = false, held = [], nextId = 1, ids = {};
  var rafReal = window.requestAnimationFrame.bind(window);
  var cafReal = window.cancelAnimationFrame ? window.cancelAnimationFrame.bind(window) : function () {};
  var served = 0;

  window.requestAnimationFrame = function (cb) {
    if (!paused) { served++; return rafReal(cb); }
    var id = -(nextId++);
    ids[id] = cb;
    held.push(id);
    return id;
  };
  window.cancelAnimationFrame = function (id) {
    if (id < 0) { delete ids[id]; return; }
    return cafReal(id);
  };

  var ctxs = [], sleeping = [], playing = [];
  var AC = window.AudioContext || window.webkitAudioContext;
  if (AC) {
    var Wrapped = function () {
      var c = arguments.length ? new AC(arguments[0]) : new AC();
      ctxs.push(c);
      if (paused) { try { c.suspend(); } catch (e) {} }
      return c;
    };
    Wrapped.prototype = AC.prototype;
    window.AudioContext = Wrapped;
    if (window.webkitAudioContext) { window.webkitAudioContext = Wrapped; }
  }

  function pause() {
    if (paused) { return; }
    paused = true;
    document.documentElement.classList.add("os-paused");
    for (var i = 0; i < ctxs.length; i++) {
      if (ctxs[i].state === "running") {
        sleeping.push(ctxs[i]);
        try { ctxs[i].suspend(); } catch (e) {}
      }
    }
    var m = document.querySelectorAll("video, audio");
    for (var j = 0; j < m.length; j++) {
      if (!m[j].paused) { playing.push(m[j]); try { m[j].pause(); } catch (e) {} }
    }
  }

  function resume() {
    if (!paused) { return; }
    paused = false;
    document.documentElement.classList.remove("os-paused");
    while (sleeping.length) { try { sleeping.pop().resume(); } catch (e) {} }
    while (playing.length) { try { playing.pop().play(); } catch (e) {} }
    var go = held;
    held = [];
    for (var i = 0; i < go.length; i++) {
      var cb = ids[go[i]];
      delete ids[go[i]];
      if (cb) { served++; rafReal(cb); }
    }
  }

  /* what a measurement reads from the shell: whether this page is stopped,
     and how many frames it has been given since it loaded */
  window.OSFrame = { pause: pause, resume: resume,
                     get paused() { return paused; },
                     get served() { return served; },
                     get held() { return held.length; } };

  /* ---------- what the title bar shows ---------- */
  function stats() {
    var out = [];
    var els = document.querySelectorAll(".g-stats .g-stat");
    for (var i = 0; i < els.length; i++) {
      var s = els[i].querySelector("span"), b = els[i].querySelector("b");
      if (!b) { continue; }
      out.push({ label: (s ? s.textContent : "").trim(), value: b.textContent.trim() });
    }
    return out;
  }

  /* ---------- the page's controls, as a model the shell can draw ----------

     In a window the page draws no chrome of its own. Everything it offers,
     the row under its stage, the switches in its bar, the panels of sliders a
     tool lays out beside its readout, is read off the page and handed up as
     a model: groups of items, each item with its kind, its label and its
     value. The shell draws that model behind the caret beside the window's
     title and hands every change back down, so the stage below has the whole
     window.

     The reading itself is assets/js/os-menu.js, which the game shell reads
     with too in fullscreen, so the two skins never disagree about what a
     page offers. This file decides which boxes are taken off the page, marks
     them, and keeps the elements behind the items so a press finds its
     control again. */
  var ctlEls = [];
  var mute = null;
  function M() { return window.OsMenu; }
  function clean(t) { return String(t || "").replace(/\s+/g, " ").trim(); }

  function takenBoxes() {
    var main = document.querySelector("main.shell") || document.body;
    return M().takenBoxes(stage, main);
  }
  function markTaken(boxes) {
    var was = document.querySelectorAll(".os-taken");
    for (var i = 0; i < was.length; i++) { was[i].classList.remove("os-taken"); }
    for (var j = 0; j < boxes.length; j++) {
      boxes[j].classList.add("os-taken");
      if (boxes[j].tagName === "DETAILS" && !boxes[j].__osBound) {
        boxes[j].__osBound = 1;
        boxes[j].addEventListener("toggle", function () {
          this.classList.toggle("os-open", this.open);
        });
      }
    }
  }

  /* The one thing this must never do is empty the window. A small tool is
     nothing but its form: a password generator is a field and two buttons,
     and taking those into the menu leaves a black rectangle. So the page is
     measured once with the boxes taken, and if what is left of it does not
     cover a sixth of the window, the window gives them back and the tool
     keeps its own face. Decided once, at the size the window first has. */
  var takeOk = null, undone = false, born = Date.now();
  function keepsEnough(boxes) {
    /* a page with a stage always has its stage to show; the guard is for a
       form, which is nothing but the boxes */
    if (stage) { return true; }
    if (takeOk === true) { return true; }
    /* a no is not final while the page is still laying itself out */
    if (takeOk === false && Date.now() - born > 3000) { return false; }
    markTaken(boxes);
    var main = document.querySelector("main.shell") || document.body;
    var area = 0, kids = main.children;
    for (var i = 0; i < kids.length; i++) {
      var e = kids[i];
      if (e.tagName === "SCRIPT" || e.tagName === "STYLE") { continue; }
      var st = window.getComputedStyle(e);
      if (st.display === "none" || st.visibility === "hidden") { continue; }
      var r = e.getBoundingClientRect();
      area += Math.max(0, r.width) * Math.max(0, r.height);
    }
    var room = Math.max(1, window.innerWidth * window.innerHeight);
    takeOk = area / room >= 0.16;
    if (!takeOk) { markTaken([]); }
    return takeOk;
  }

  function shellRows(boxes) {
    return boxes.filter(function (b) {
      return b.classList.contains("g-controls") || b.classList.contains("g-keys");
    });
  }

  function model() {
    var main = document.querySelector("main.shell") || document.body;
    var mine = takenBoxes();
    if (undone) { mine = shellRows(mine); }
    if (!keepsEnough(mine)) { mine = shellRows(mine); }
    markTaken(mine);
    var got = M().harvest({ main: main, stage: stage, boxes: mine,
                            bar: document.querySelector(".g-bar") });
    ctlEls = got.els;
    mute = got.mute;
    return got.groups;
  }

  /* ---------- the help behind the (i) ----------
     Everything the page says in words. In a window none of it is drawn on
     the page: an application does not print its own manual across the middle
     of itself. It is handed up instead and the shell puts it behind one
     control, controls first because that is what the bubble is for. */
  function help() {
    var notes = [], keys = [], said = [];
    var main = document.querySelector("main.shell") || document.body;
    var lead = document.querySelector(".g-head p, .page-head .lede");
    var intro = lead ? clean(lead.textContent) : "";
    var ks = main.querySelectorAll(".g-keys");
    for (var i = 0; i < ks.length; i++) {
      var t = clean(ks[i].textContent);
      if (t) { keys.push(t); }
    }
    /* Prose is a paragraph, and it is also the line a page writes in a div
       under its picture to say what you are looking at. The names pages use
       for those are all of a kind, so this is the shape of the name rather
       than a list of pages: a note, a hint, a legend, a caption, a credit, a
       blurb, a line to read. */
    /* A list is not prose by being a list: the crossword's clues are a list
       and they are the crossword. What is prose is what the page itself calls
       credits, notes, sources or where a thing came from, which is where the
       code runner keeps a thousand words about what it carries and under
       what licence. The page's own name for the box is the signal. */
    /* the marks from the last reading come off before the page is read
       again: a box named `-keys` that carries os-prose no longer ends in
       -keys, and read with the mark on it was dropped on every second pass */
    var was = document.querySelectorAll(".os-prose");
    for (var w2 = 0; w2 < was.length; w2++) { was[w2].classList.remove("os-prose"); }
    var ps = main.querySelectorAll('p, dl, table, h1, h2, .note, [class$="-note"], [class*="-note "],' +
      ' [class$="-credits"], [class$="-notes"], [class$="-sources"], [class$="-licence"],' +
      ' [class$="-license"], [class$="-about"],' +
      ' [class$="-hint"], [class*="-hint "], [class$="-legend"], [class$="-caption"],' +
      ' [class$="-credit"], [class$="-blurb"], [class$="-read"], [class$="-lede"],' +
      ' [class$="-keys"], [class$="-src"], [class$="-about"]');
    for (var j = 0; j < ps.length; j++) {
      var e = ps[j];
      if (stage && stage.contains(e)) { continue; }
      if (e.closest(".g-head, .page-head, .g-keys, .rail, footer.shell, .jukebox, [data-jukebox]")) { continue; }
      /* Words a tool writes are not words about a tool. "0 of 366 owned",
         "Drop a file here", "No decks yet" are what the application is
         saying right now; a paragraph explaining what the thing is runs on.
         Ninety characters is the line between the two, and only prose that
         stands on its own counts: a line inside a box with a control in it
         is that control's caption and stays with it. */
      if (!stage) {
        var own = e.parentNode;
        /* A sentence written on a drop target is an instruction, not the
           tool: the target keeps its own edge and says what it is by being
           one. Everything else on a page with no stage is only prose if it
           runs on and stands on its own. */
        var onDrop = own && own.querySelector && own.querySelector('input[type="file"]');
        if (!onDrop) {
          var byControl = own && own.querySelector && own.querySelector("button, select, input, textarea");
          if (clean(e.textContent).length < 90 || byControl) { continue; }
        }
      }
      var s2 = clean(e.textContent);
      said.push(e);
      if (s2 && s2 !== intro && notes.indexOf(s2) < 0 && s2.length > 12) { notes.push(s2); }
    }
    /* what was taken into the bubble is marked where it stands, so the
       stylesheet hides exactly the words the bubble is now carrying and
       nothing else */
    /* A start gate: a box over the stage with one thing to press and a few
       sentences saying what you are about to play. In a window the sentences
       are in this bubble and the gate is the one control. Found by that
       shape rather than by which page it is on, because every board here has
       one and so does every DOS game. */
    if (stage) {
      var boxes = stage.querySelectorAll("div, section, form");
      for (var b2 = 0; b2 < boxes.length; b2++) {
        var g2 = boxes[b2];
        var press = g2.querySelectorAll("button, a[href]").length;
        if (press < 1 || press > 3) { continue; }
        if (g2.querySelectorAll("div, section, form").length > 4) { continue; }
        var txt = clean(g2.textContent);
        if (txt.length < 24 || txt.length > 600) { continue; }
        var kids = g2.querySelectorAll("h1, h2, h3, p, span, small, div");
        var gated = 0;
        for (var k3 = 0; k3 < kids.length; k3++) {
          var kd = kids[k3];
          if (kd.querySelector("button, a[href], canvas, img, input")) { continue; }
          /* the words on the gate's own button are the button */
          if (kd.closest("button, a[href]")) { continue; }
          var kt = clean(kd.textContent);
          if (!kt || kt.length < 3) { continue; }
          said.push(kd);
          if (kt.length > 12 && notes.indexOf(kt) < 0) { notes.push(kt); }
          gated++;
        }
        if (gated) { break; }
      }
    }

    for (var p2 = 0; p2 < said.length; p2++) { said[p2].classList.add("os-prose"); }
    for (var k2 = 0; k2 < ks.length; k2++) { ks[k2].classList.add("os-prose"); }
    return { intro: intro, notes: notes.slice(0, 6), keys: keys.slice(0, 3) };
  }

  /* ---------- how big a window this app wants ----------

     Three kinds of page, and the shell opens each at the size that shows the
     whole of it, large:

       picture   a stage with a canvas that has a shape of its own, a board
                 or a fixed store. `ar` is that shape and `extra` the height
                 of whatever the page still draws under the stage. The window
                 is built round the picture.
       fill      a stage that takes whatever room it is given: a terminal, a
                 viewer, a simulation drawn at the size of its box. The shell
                 chooses a generous window.
       form      no stage. `w` is the width the form lays out at with nothing
                 holding it in, `h` its height at the width it has now, and
                 the shell asks again once it has given it that width.

     `scroll` is how far the document would scroll at the size the window
     has now, so the shell can grow the window rather than leave a bar.
     `full` says the page only means anything at the size of the screen, and
     the shell opens it maximised. */
  var natural = 0, lastNat = 0;
  function picOf() {
    if (!stage) { return null; }
    var cs = stage.querySelectorAll("canvas");
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (c.closest(".g-overlay") || c.getAttribute("aria-hidden") === "true") { continue; }
      if (!c.width || !c.height) { continue; }
      var r = c.getBoundingClientRect();
      if (r.height < 40 && r.width > r.height * 4) { continue; }   /* a strip is chrome */
      return c;
    }
    return null;
  }
  /* a picture has a shape of its own; a view is drawn at the size of its box.
     The game shell's canvases carry their ratio; a page's own canvas that is
     exactly its stage's size is a view; a fixed store says so */
  function picKind(pic) {
    if (stage.classList.contains("g-bleed") || pic.getAttribute("data-fit") === "sharp") { return "fill"; }
    if (ratioOf(pic) || pic.getAttribute("data-fit")) { return "picture"; }
    var r = pic.getBoundingClientRect(), s = stage.getBoundingClientRect();
    if (Math.abs(r.width - s.width) < 3 && Math.abs(r.height - s.height) < 3) { return "fill"; }
    return "picture";
  }
  function extraHeight() {
    var main = document.querySelector("main.shell") || document.body;
    var h = 0, kids = main.children;
    for (var i = 0; i < kids.length; i++) {
      var e = kids[i];
      if (e === stage || e.contains(stage)) { continue; }
      if (e.tagName === "SCRIPT" || e.tagName === "STYLE") { continue; }
      if (!e.getClientRects().length) { continue; }
      var st = window.getComputedStyle(e);
      if (st.position === "fixed" || st.position === "absolute") { continue; }
      h += e.getBoundingClientRect().height;
    }
    return Math.round(h);
  }
  function fit() {
    var de = document.documentElement;
    var scroll = Math.max(0, de.scrollHeight - de.clientHeight);
    var full = !!document.querySelector("[data-fullscreen-only]") ||
               !!(stage && stage.classList.contains("g-full"));
    var want = null;
    var say = document.querySelector("[data-os-size]");
    if (say) {
      var m = /^\s*(\d+)\s*[x×]\s*(\d+)\s*$/.exec(say.getAttribute("data-os-size") || "");
      if (m) { want = { w: +m[1], h: +m[2] }; }
    }
    if (stage) {
      var pic = picOf();
      var ar = 0;
      if (pic && picKind(pic) === "picture") {
        ar = ratioOf(pic) || (pic.width / pic.height);
      }
      /* a strip of a canvas with the whole application under it is not the
         shape of the window */
      var ex = extraHeight();
      var sr = stage.getBoundingClientRect();
      if (ar && ex > sr.height) { ar = 0; }
      if (ar) {
        var out = { kind: "picture", ar: ar, extra: ex, scroll: scroll, full: full, want: want };
        /* a page's own store scales to twice itself and no further */
        if (!ratioOf(pic) && !pic.getAttribute("data-fit")) { out.cap = { w: pic.width * 2, h: pic.height * 2 }; }
        /* pixel art goes up in whole multiples, so the shell can size the
           window to land on one */
        if (pic.getAttribute("data-fit") === "integer") { out.store = { w: pic.width, h: pic.height }; }
        return out;
      }
      return { kind: "fill", extra: ex, scroll: scroll, full: full, want: want,
               fits: de.scrollHeight <= de.clientHeight + 1 };
    }
    /* A form has no stage to take an aspect from, so what it wants is its own
       content size. The width is the width it would lay out at if nothing
       held it in: max-content, read and put back inside one frame, so the
       layout is recalculated but never painted. */
    var mn = document.querySelector("main.shell") || document.body;
    /* measured again while the page is young: a grid a script fills is
       empty at the first reading, and a reading is four layouts, so after a
       few seconds the answer is kept */
    var young = Date.now() - born < 6000 && Date.now() - lastNat > 250;
    if (natural === 0 || young) {
      lastNat = Date.now();
      var was = mn.style.width;
      /* nothing measured here may be mid transition: see site.css, the
         0.01ms the site gives everything under reduced motion */
      mn.style.setProperty("transition-duration", "0s", "important");
      /* the width of the form in one column: measured with the sheet in
         one, or three columns of panels come back as three panels wide */
      mn.style.setProperty("--os-cols", "1");
      mn.style.width = "max-content";
      natural = Math.min(1600, Math.ceil(mn.scrollWidth) + 36);
      mn.style.width = was;
      /* the width a form is given is the narrowest at which it stands whole
         in a window five sixths of the screen's height: tried at the
         widths the tool sheet lays out at, in one frame, never painted */
      var target = Math.round(screenH() * 0.86) - 48;
      var tries = [Math.max(natural, 480), 760, 1000, 1240, 1600];
      var pick = null;
      for (var t = 0; t < tries.length; t++) {
        if (t && tries[t] <= tries[t - 1]) { continue; }
        mn.style.width = tries[t] + "px";
        colsFor(tries[t]);
        var hh = Math.ceil(mn.scrollHeight);
        if (!pick || hh < pick.h) { pick = { w: tries[t], h: hh }; }
        if (hh <= target) { break; }
      }
      mn.style.width = was;
      natural = pick ? pick.w : natural;
      colsFor(window.innerWidth);
    }
    return { kind: "form", w: natural, h: contentHeight(), scroll: scroll,
             full: full, want: want, fits: de.scrollHeight <= de.clientHeight + 1 };
  }
  /* the desktop's height, which the shell has and this frame can read
     because both are the same origin */
  function screenH() {
    try { if (parent && parent !== window && parent.innerHeight) { return parent.innerHeight; } } catch (e) {}
    return window.innerHeight;
  }
  /* a form's real height: the bottom of what it draws, not the viewport it
     happens to have, so a short tool asks for a short window */
  function contentHeight() {
    var main = document.querySelector("main.shell") || document.body;
    var r = main.getBoundingClientRect();
    var h = r.bottom + (window.scrollY || 0);
    var cs = window.getComputedStyle(main);
    h += parseFloat(cs.marginBottom) || 0;
    return Math.ceil(Math.max(h, 0));
  }
  /* how many columns the tool sheet lays its panels out in at this width;
     the stylesheet reads it, and it is set again on every resize */
  function colsFor(w) {
    if (stage) { return; }
    var main = document.querySelector("main.shell") || document.body;
    if (document.querySelector("[data-os-cols]")) { return; }
    var n = w >= 2200 ? 4 : w >= 1180 ? 3 : w >= 720 ? 2 : 1;
    /* never more columns than the sheet has panels: a sheet that is one
       grid of clocks in one column would be that grid squeezed into a
       column a third as wide */
    var sheet = main.querySelector(":scope > .t-wrap");
    if (sheet) { n = Math.max(1, Math.min(n, sheet.children.length)); }
    if (main.style.getPropertyValue("--os-cols") === String(n)) { return; }
    main.style.setProperty("--os-cols", String(n));
    /* a panel that changed column changed width, and a canvas in it that
       sizes itself on resize has to hear one */
    if (!colsTold) {
      colsTold = requestAnimationFrame(function () {
        colsTold = 0;
        try { window.dispatchEvent(new Event("resize")); } catch (e) {}
      });
    }
  }
  var colsTold = 0;

  /* ---------- what harvesting left behind ----------

     A panel is a frame round something. Take what was in it into the window's
     bar and the frame is still there, an empty rounded box with a heading on
     it: the Big O page kept GROWTH CLASSES at the top of its window with
     nothing under it. So anything that has nothing left in it goes.

     Two rules, because the two kinds of page are different. Where there is a
     stage the stage is the application, so anything beside it that holds no
     control and no surface is not part of it and goes: that is how the DOS
     pages' key tables leave. Where there is no stage the page is the
     application and only what this file emptied goes, which is a box that
     holds something taken and nothing else. */
  var SURF = "canvas, img, video, iframe, pre, svg:not(.ic)";
  var CTL = "button, select, input, textarea";
  function contentful(el) {
    if (el.matches && (el.matches(SURF) || el.matches(CTL))) { return true; }
    if (el.querySelector(SURF)) { return true; }
    var c = el.querySelectorAll(CTL);
    for (var i = 0; i < c.length; i++) {
      if (!c[i].closest(".os-taken") && c[i].getClientRects().length) { return true; }
    }
    return false;
  }
  /* every visible child is words that are now in the bubble */
  function allProse(el) {
    var kids = el.children, n = 0;
    for (var i = 0; i < kids.length; i++) {
      if (!kids[i].getClientRects().length) { continue; }
      if (kids[i].classList.contains("os-prose") || kids[i].classList.contains("os-empty")) { n++; continue; }
      return false;
    }
    return n > 0;
  }
  /* what is left that a hand can reach */
  function liveControls() {
    var main = document.querySelector("main.shell") || document.body;
    var c = main.querySelectorAll(CTL + ", a[href], canvas");
    for (var i = 0; i < c.length; i++) {
      if (c[i].closest(".os-taken, .os-empty, .os-prose, .rail, .g-head, .page-head")) { continue; }
      if (c[i].getClientRects().length) { return true; }
    }
    return false;
  }

  function stripEmpties() {
    var main = document.querySelector("main.shell") || document.body;
    var was = document.querySelectorAll(".os-empty");
    for (var i = 0; i < was.length; i++) { was[i].classList.remove("os-empty"); }
    var game = !!stage;
    (function walk(node, depth) {
      var kids = node.children;
      for (var k = 0; k < kids.length; k++) {
        var el = kids[k];
        if (el.tagName === "SCRIPT" || el.tagName === "STYLE") { continue; }
        if (el === stage || (stage && el.contains(stage))) { if (el !== stage) { walk(el, depth + 1); } continue; }
        if (el.classList.contains("os-taken") || el.classList.contains("os-prose")) { continue; }
        /* whatever else the page calls a stage is part of the picture: the
           cryptex has six rings and one of them is the one this file picked */
        if (el.matches && el.matches('.g-stage, [class*="-stage"], [data-os-stage]')) { continue; }
        if (!el.getClientRects().length) { continue; }
        if (contentful(el)) { if (depth < 6) { walk(el, depth + 1); } continue; }
        /* Only two things go: a box this file emptied, and, where there is a
           stage, a box that is nothing but words the bubble now carries. */
        if (el.querySelector(".os-taken") || (game && allProse(el))) { el.classList.add("os-empty"); }
        else if (depth < 6) { walk(el, depth + 1); }
      }
    })(main, 0);
  }

  /* ---------- a picture fills the window it is in ----------

     A board drawn at a fixed size sits at that size in a window however big
     the window is, which is a chess set in the corner of a desk. So the
     picture is placed here: the largest it can be inside the client area,
     centred, never past it, and the page is told through the same resize the
     game shell already listens for, so its backing store follows.

     Three kinds, and the page says which without being asked twice. A canvas
     the game shell owns carries its own aspect ratio in its style, and that
     is what it is drawn at, smoothly, at whatever size fits. A canvas the
     page owns and marked data-fit="integer" is pixel art with a fixed store:
     it goes up in whole multiples of a device pixel, nearest neighbour, or
     it is contained and smoothed when it cannot manage even one. Anything
     else is contained at its own ratio.

     Only inside a window. Nothing here runs on the page's own address. */
  function ratioOf(c) {
    var a = String(c.style.aspectRatio || "").split("/");
    if (a.length === 2) {
      var w = parseFloat(a[0]), h = parseFloat(a[1]);
      if (w > 0 && h > 0) { return w / h; }
    }
    var v = parseFloat(c.style.getPropertyValue("--ar"));
    return v > 0 ? v : 0;
  }

  function fitPictures() {
    if (!stage) { return; }
    /* a picture the page marked g-bleed has no shape to keep: the stylesheet
       gives it the whole stage and the page sizes its store to that box on
       the resize it is sent, so nothing here may pin it to the strip it
       happened to be while the page's rows were still on the screen */
    if (stage.classList.contains("g-bleed")) { return; }
    var cs = stage.querySelectorAll("canvas");
    var boxW = stage.clientWidth, boxH = stage.clientHeight;
    if (!boxW || !boxH) { return; }
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (c.closest(".g-overlay")) { continue; }
      if (c.getAttribute("data-fit") === "sharp") { continue; }
      var bw = c.width, bh = c.height;
      if (!bw || !bh) { continue; }
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var ar = ratioOf(c);
      var w = 0, h = 0, nn = false;
      if (ar) {
        /* the shell's own canvas: its shape is in its style and its store
           follows whatever box it is given */
        w = Math.min(boxW, boxH * ar);
        h = w / ar;
      } else if (c.getAttribute("data-fit") === "integer") {
        var k = Math.floor(Math.min(boxW * dpr / bw, boxH * dpr / bh));
        if (k >= 1) { w = k * bw / dpr; h = k * bh / dpr; nn = true; }
      }
      if (!w) {
        /* a page's own canvas with no ratio and no fit rule is scaled up to
           twice its store and no further: a barcode six times its size is a
           blur with a button on it, a board that redraws follows its box */
        var sc = Math.min(boxW / bw, boxH / bh);
        if (!c.getAttribute("data-fit") && sc > 2) { sc = 2; }
        w = bw * sc; h = bh * sc;
      }
      var x = Math.round((boxW - w) / 2 * dpr) / dpr;
      var y = Math.round((boxH - h) / 2 * dpr) / dpr;
      var st = c.style;
      var next = Math.round(w) + "," + Math.round(h) + "," + Math.round(x) + "," + Math.round(y);
      if (c.__osBox === next) { continue; }
      c.__osBox = next;
      st.position = "absolute";
      st.left = x + "px"; st.top = y + "px";
      st.width = w + "px"; st.height = h + "px";
      st.maxWidth = "none"; st.maxHeight = "none"; st.margin = "0";
      st.imageRendering = nn ? "pixelated" : "";
      /* the page hears the one event it already listens for, once the box is
         real, and puts its own backing store right */
      try { window.dispatchEvent(new Event("resize")); } catch (e) {}
    }
  }

  /* ---------- the island ----------

     Some pages are workbenches: a canvas you build on, with panels of
     readouts and controls beside it. In a window those panels take half the
     room and the bench is what you came for. So a page may name one box
     data-os-island, and in a window that box stops being a column beside the
     stage and becomes a small panel floating over it: folded to its title
     until you want it, one section at a time when you do, dragged wherever
     it is least in the way, and remembered there per page.

     It is built here rather than in the shell because it is the page's own
     elements: a truth table and a report cannot be rebuilt from a model of
     controls, and moving them into another document is not a thing a frame
     can do. */
  var K_ISLAND = "sayer:os:island";
  function islandPos(save) {
    var all = {};
    try { all = JSON.parse(localStorage.getItem(K_ISLAND) || "{}") || {}; } catch (e) {}
    if (save) {
      all[location.pathname] = save;
      try { localStorage.setItem(K_ISLAND, JSON.stringify(all)); } catch (e) {}
      return save;
    }
    return all[location.pathname] || null;
  }

  function island() {
    var box = document.querySelector("[data-os-island]");
    if (!box || box.__osIsland) { return; }
    box.__osIsland = 1;
    box.classList.add("os-island", "folded");

    var bar = document.createElement("div");
    bar.className = "os-island-bar";
    bar.innerHTML = '<span class="os-island-grip" aria-hidden="true"></span>' +
      '<b>' + clean(document.title).replace(/\s*·\s*sayer\s*$/i, "") + "</b>" +
      '<button class="os-island-fold" type="button" aria-label="Fold or unfold"></button>';
    box.insertBefore(bar, box.firstChild);

    /* each of the page's own sections becomes one row that opens */
    var secs = [];
    for (var i = 0; i < box.children.length; i++) {
      var c = box.children[i];
      if (c === bar) { continue; }
      if (c.nodeType !== 1) { continue; }
      secs.push(c);
    }
    var tabs = document.createElement("div");
    tabs.className = "os-island-tabs";
    secs.forEach(function (sec, n) {
      sec.classList.add("os-island-sec");
      var h = sec.querySelector("h2, h3, legend, .t-h");
      var name = h ? clean(h.textContent) : "Panel " + (n + 1);
      var b = document.createElement("button");
      b.type = "button";
      b.className = "os-island-tab";
      b.textContent = name;
      b.addEventListener("click", function () {
        var open = sec.classList.contains("open");
        secs.forEach(function (o) { o.classList.remove("open"); });
        tabs.querySelectorAll(".os-island-tab").forEach(function (t) { t.classList.remove("on"); });
        if (!open) { sec.classList.add("open"); b.classList.add("on"); box.classList.remove("folded"); }
        else { box.classList.add("folded"); }
      });
      tabs.appendChild(b);
    });
    box.insertBefore(tabs, secs[0] || null);

    bar.querySelector(".os-island-fold").addEventListener("click", function () {
      box.classList.toggle("folded");
      if (box.classList.contains("folded")) {
        secs.forEach(function (o) { o.classList.remove("open"); });
        tabs.querySelectorAll(".os-island-tab").forEach(function (t) { t.classList.remove("on"); });
      }
    });

    var at = islandPos();
    if (at) { box.style.left = at.x + "px"; box.style.top = at.y + "px"; }

    /* dragged by its bar, and never off the window */
    var d = null;
    bar.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button")) { return; }
      e.preventDefault();
      var r = box.getBoundingClientRect();
      d = { ox: e.clientX - r.left, oy: e.clientY - r.top, id: e.pointerId };
      try { bar.setPointerCapture(e.pointerId); } catch (x) {}
    });
    bar.addEventListener("pointermove", function (e) {
      if (!d) { return; }
      var w = box.offsetWidth, h = box.offsetHeight;
      var x = Math.max(6, Math.min(window.innerWidth - w - 6, e.clientX - d.ox));
      var y = Math.max(6, Math.min(window.innerHeight - h - 6, e.clientY - d.oy));
      box.style.left = Math.round(x) + "px";
      box.style.top = Math.round(y) + "px";
    });
    var done = function () {
      if (!d) { return; }
      try { bar.releasePointerCapture(d.id); } catch (x) {}
      d = null;
      islandPos({ x: parseInt(box.style.left, 10) || 12, y: parseInt(box.style.top, 10) || 12 });
    };
    bar.addEventListener("pointerup", done);
    bar.addEventListener("pointercancel", done);
  }

  /* ---------- nothing scrolls that does not have to ----------
     A tool in a window showed a scrollbar down its side with nothing under
     it to reach. The chrome is gone in this mode either way; this says
     whether there is anything to scroll at all, and the stylesheet locks the
     page when there is not. */
  function fits() {
    var d = document.documentElement;
    d.classList.toggle("os-fits", d.scrollHeight <= d.clientHeight + 1);
  }

  function sendAll() {
    if (!window.OsMenu) { return; }
    /* A window is not scrolled to start with. Something inside a page often
       is: an overlay button taking focus scrolls itself into view, and the
       top of the board went under the title bar because of it. */
    if (window.scrollY) { window.scrollTo(0, 0); }
    var g = model();
    stripEmpties();
    /* The last guard, and the only one that cannot be argued with: if what is
       left of the page has nothing on it a hand can reach, the window has
       taken the application rather than its settings. Everything goes back
       and the model is read again. */
    if (!undone && !liveControls()) {
      undone = true;
      takeOk = null;
      g = model();
      stripEmpties();
    }
    fits();
    post({ os: "ready", title: document.title, path: location.pathname,
           help: help(), stats: stats(), groups: g, mute: mute, fit: fit() });
  }

  /* ---------- keeping the two in step ----------
     A score changes, a mute button mounts once the page first makes a noise,
     a skip appears while a sequence runs. One observer over both rows, and a
     frame's grace so a burst of changes is one message. */
  var queued = 0, lastNudge = 0;
  function nudge() {
    if (queued) { return; }
    /* a page that changes something every frame, a clock, a counter, is
       read five times a second and no more */
    var wait = Math.max(0, 200 - (Date.now() - lastNudge));
    queued = setTimeout(function () {
      queued = 0;
      lastNudge = Date.now();
      seal();
      var g = model();
      var h = help();
      stripEmpties();
      fits();
      post({ os: "chrome", stats: stats(), groups: g, mute: mute, help: h, fit: fit() });
    }, wait);
  }
  function watch() {
    if (!window.MutationObserver) { return; }
    var o = new MutationObserver(nudge);
    var opts = { childList: true, subtree: true, characterData: true,
                 attributes: true, attributeFilter: ["class", "title", "aria-pressed"] };
    var host = document.querySelector(".g-stats");
    if (host) { o.observe(host, opts); }
    /* the row is built by game.js after this file runs, and moves between a
       slot and the stage on fullscreen, so the whole page is watched for it
       rather than the row itself */
    o.observe(document.body, { childList: true, subtree: true });
  }

  /* ---------- the shell pressing one of the page's own controls ---------- */
  window.addEventListener("message", function (e) {
    if (e.origin !== ORIGIN) { return; }
    var d = e.data;
    if (!d) { return; }
    /* the shell has just given the window the size this page asked for, and
       a form's height is not the same at a different width */
    if (d.os === "remeasure") { requestAnimationFrame(function () { requestAnimationFrame(sendAll); }); return; }
    if (d.os === "pause") { pause(); return; }
    if (d.os === "resume") { resume(); return; }
    if (d.os === "press") {
      var el = ctlEls[d.i];
      if (!el) { return; }
      /* a disclosure the bar has taken over: the summary cannot be clicked,
         because the disclosure is not drawn, so it is opened outright */
      if (el.tagName === "SUMMARY" && el.parentNode && el.parentNode.tagName === "DETAILS") {
        el.parentNode.open = !el.parentNode.open;
        el.parentNode.classList.toggle("os-open", el.parentNode.open);
        nudge();
        return;
      }
      if (el.click) { el.click(); }
      return;
    }
    /* the shell moved a slider, picked an option, ticked a box. The value is
       written and the page told the two ways a page is ever told, because
       some listen for input and some for change. */
    if (d.os === "set") {
      var t = ctlEls[d.i];
      if (!t) { return; }
      var k = t.type ? String(t.type).toLowerCase() : "";
      if (k === "checkbox") { t.checked = !!d.v; }
      else if (k === "radio") {
        var rs = document.querySelectorAll('input[type="radio"][name="' + t.name + '"]');
        for (var r = 0; r < rs.length; r++) {
          if (rs[r].value === d.v) { rs[r].checked = true; fire(rs[r]); }
        }
        nudge();
        return;
      } else { t.value = d.v; }
      fire(t);
      nudge();
    }
  });

  function fire(el) {
    try { el.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) {}
    try { el.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
  }

  /* ---------- the OS owns the music ----------
     The radio is the desktop's music. A game in a window does not also
     start its own: the jukebox is hidden by the stylesheet and anything it
     or a page's own player tries to play off /music/ is stopped here. The
     synth every game makes its noises with is untouched, because it is a
     synth and not a file. The radio page is exempt, for the obvious reason. */
  var RADIO = location.pathname === "/radio/";
  function hushMusic(e) {
    if (RADIO) { return; }
    var m = e.target;
    if (!m || !m.pause) { return; }
    var src = String(m.currentSrc || m.src || "");
    if (src.indexOf("/music/") < 0 && !(m.closest && m.closest(".jukebox, [data-jukebox]"))) { return; }
    try { m.pause(); m.autoplay = false; } catch (err) {}
  }
  document.addEventListener("play", hushMusic, true);
  document.addEventListener("playing", hushMusic, true);

  /* ---------- a window never walks out of its app ----------
     A page in a window is a link away from /games/, and that page is a link
     away from SayerOS itself. So inside a window a link to another app opens
     that app in its own window, a link anywhere else on this site does
     nothing (the rail and the footer that carried most of them are already
     gone), and a link off the site opens a tab. The same for a history push
     that would change which page this frame is showing: pages use
     replaceState to keep a view in the address bar, which is fine, and
     nothing here stops that. */
  function samePage(u) { return u.pathname === location.pathname; }
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) { return; }
    var a = e.target.closest ? e.target.closest("a[href]") : null;
    if (!a) { return; }
    var href = a.getAttribute("href") || "";
    if (!href || href.charAt(0) === "#") { return; }
    var u;
    try { u = new URL(a.href, location.href); } catch (err) { return; }
    if (u.origin !== ORIGIN) { a.target = "_blank"; a.rel = "noopener"; return; }
    if (samePage(u)) { return; }
    e.preventDefault();
    post({ os: "nav", path: u.pathname });
  }, true);
  ["pushState", "replaceState"].forEach(function (name) {
    var real = history[name];
    if (typeof real !== "function") { return; }
    history[name] = function (a, b, url) {
      if (url) {
        var u;
        try { u = new URL(url, location.href); } catch (err) { u = null; }
        if (u && (u.origin !== ORIGIN || !samePage(u))) {
          post({ os: "nav", path: u.pathname });
          return;
        }
      }
      return real.apply(history, arguments);
    };
  });

  /* The site's chrome is hidden in a window, and hidden is not the same as
     gone: a tab still walked into the nav, and Enter on a link there left
     the app. Anything the mode hides is made inert, and where inert is not
     understood every link and control inside it loses its tab stop. */
  var HIDDEN = ".nav-wrap, footer.shell, .rail, .g-head, .page-head, .g-bar-slot";
  /* The rows the window has taken over are hidden by the stylesheet, not
     made inert: the shell presses the real control through this file, so it
     has to stay a working control. All it loses is its tab stop, because
     tabbing into something nobody can see is how a keyboard gets lost. */
  var TAKEN = ".os-taken, .jukebox, [data-jukebox]";
  function seal() {
    var zones = document.querySelectorAll(HIDDEN);
    var i, j, kids;
    for (i = 0; i < zones.length; i++) {
      if ("inert" in zones[i]) { zones[i].inert = true; }
      kids = zones[i].querySelectorAll("a[href], button, input, select, textarea, [tabindex]");
      for (j = 0; j < kids.length; j++) { kids[j].setAttribute("tabindex", "-1"); }
    }
    var taken = document.querySelectorAll(TAKEN);
    for (i = 0; i < taken.length; i++) {
      kids = taken[i].querySelectorAll("a[href], button, input, select, textarea, [tabindex]");
      for (j = 0; j < kids.length; j++) { kids[j].setAttribute("tabindex", "-1"); }
    }
  }

  /* ---------- the desktop's own keys, from inside a window ----------
     A key pressed in a frame is heard by that frame and by nothing above it,
     so a window switcher bound in the shell never fires while a window has
     the keyboard, which is most of the time. These four are handed up and
     the shell answers them exactly as it answers its own. */
  function upKey(e, dir) {
    var k = e.key;
    var mine = (e.altKey && k === "Tab") || k === "Meta" || k === "OS" || k === "Alt" ||
               (e.metaKey && /^Arrow(Left|Right|Up|Down)$/.test(k));
    if (!mine) { return; }
    if (dir === "down" && (k === "Tab" || /^Arrow/.test(k))) { e.preventDefault(); }
    post({ os: "key", d: dir, key: k, altKey: !!e.altKey, metaKey: !!e.metaKey, shiftKey: !!e.shiftKey });
  }
  window.addEventListener("keydown", function (e) { upKey(e, "down"); }, true);
  window.addEventListener("keyup", function (e) { upKey(e, "up"); }, true);

  /* Ctrl K in a window opens the shell's navigator, not the page's own copy
     of the site index. A page that owns its keyboard outright keeps the key,
     the way the site palette leaves it alone, and ctrl alt space is still
     the way out of those. */
  window.addEventListener("keydown", function (e) {
    if (!(e.ctrlKey || e.metaKey) || (e.key !== "k" && e.key !== "K")) { return; }
    var t = document.activeElement;
    if (t && t.closest && t.closest("[data-raw-keys]")) { return; }
    e.preventDefault();
    e.stopPropagation();
    post({ os: "launcher" });
  }, true);

  function start() {
    island();
    fitPictures();
    if (window.ResizeObserver && stage) {
      var told = 0;
      new ResizeObserver(function () {
        requestAnimationFrame(function () {
          fitPictures();
          /* whatever the page sizes from, it hears the one event it listens
             for once the stage's box has changed */
          if (told) { return; }
          told = requestAnimationFrame(function () {
            told = 0;
            try { window.dispatchEvent(new Event("resize")); } catch (e) {}
          });
        });
      }).observe(stage);
    }
    setTimeout(fitPictures, 400);
    setTimeout(fitPictures, 1400);
    seal();
    sendAll();
    watch();
    window.addEventListener("resize", function () { fits(); colsFor(window.innerWidth); });
    colsFor(window.innerWidth);
    /* a canvas sized on the first frame, a core that loads, a board that
       lays out: the shape is worth asking for again once */
    setTimeout(sendAll, 400);
    setTimeout(sendAll, 1400);
  }
  /* the reading of the page is os-menu.js, shared with the game shell's
     fullscreen skin, so it is fetched once here before anything is read */
  function begin() {
    if (window.OsMenu) { start(); return; }
    var sc = document.createElement("script");
    sc.src = "/assets/js/os-menu.js";
    sc.onload = start;
    sc.onerror = start;
    document.head.appendChild(sc);
  }
  function ready() {
    if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", begin); }
    else { begin(); }
  }
  ready();
  window.addEventListener("load", function () { if (window.OsMenu) { sendAll(); } });
})();
