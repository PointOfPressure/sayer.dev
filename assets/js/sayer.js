/* SayerOS: the whole site as one machine.

   There is no application list in this file. /search.json is the list: the
   build writes it from the manifest, so a page deployed tomorrow is an app
   tomorrow with nothing registered anywhere, and the shell says which ones
   are new since you were last here.

   An app is one of the site's own pages in a same-origin frame opened with
   ?os=1. In that mode the page stops drawing chrome (site.css, html.os-frame)
   and hands what its chrome said up to this file through os-frame.js: its
   title, its readouts, its control row, its intro and the shape it wants.
   The window draws all of that, in the shell's hand, so a window is an
   application rather than a web page in a box. One page per frame, because a
   hundred and forty WebGL contexts, audio graphs and keyboard handlers do not
   share a document.

   What is kept in this browser, under sayer:os: the size and position of each
   app's window, the last session, the apps seen on the last boot, and the one
   setting. Nothing else, and never anything a game saved for itself. */
(function () {
  "use strict";

  /* Which page this is, decided before anything is painted. This file is a
     head script, so it runs before the body is parsed and the class is on
     <html> in time for the first frame: os-full is the takeover, where the
     desktop is the viewport and the site around it is gone, and os-phone is
     the plain list a phone gets instead. The homepage does the same thing
     with orr-desk and orr-home, and the phone test is the same test; keep
     the three in step.

     The owner's words for it: fullscreen by default, no extra website around
     it, that page is the app. */
  /* One SayerOS. A page inside a window is a link away from /games/, and
     from there a click away from this page, and a desktop inside a desktop
     is a toy rather than a machine. The frame layer stops the link; this
     stops everything else that could ever get here. */
  if (window.top !== window) {
    document.addEventListener("DOMContentLoaded", function () {
      document.body.innerHTML =
        '<p style="margin:0;padding:24px;font:inherit;color:#a1a1a6">SayerOS is already running.</p>';
    });
    return;
  }

  (function () {
    var h = document.documentElement;
    var touch = (navigator.maxTouchPoints || 0) > 0;
    var handheld = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && touch);
    var phone = window.matchMedia("(max-width: 620px), (hover: none) and (pointer: coarse)").matches ||
      (touch && handheld);
    h.classList.add(phone ? "os-phone" : "os-full");
  })();

  var K_GEOM = "sayer:os:geom";
  var K_SESSION = "sayer:os:session";
  var K_SEEN = "sayer:os:seen";
  var K_ICONS = "sayer:os:icons";
  var K_GROUP = "sayer:os:group";
  var K_RECENT = "sayer:os:recent";

  /* No limit on windows. There was one, five, measured on a software
     rasteriser where eight WebGL pages ran at 12.6 fps; the owner's ruling is
     that nothing blocks, so the shell says one line at eight and opens the
     ninth. */
  var WARN_AT = 8;
  /* The size an app opens at when it says nothing usable about itself, or
     when what it says is wrong. Keyed by slug; a value under 1 is a share of
     the desktop, over 1 is pixels. `max` opens it maximised. */
  var SIZE_OF = {
    /* the two that only mean anything at the size of the screen: the
       window is their screen */
    brine: { max: true },
    windows: { max: true },
    /* a reference of ten encodings of one string: a panel that does not
       split, so the width of the screen is the width it wants */
    encode: { max: true }
  };
  /* the natural size each app last reported, so its second opening is the
     right shape from the first frame rather than after the page has loaded */
  var K_NAT = "sayer:os:natural";
  /* The title bar's proportion is Zorin's, which is what the owner runs: a
     headerbar that is a real band rather than a macOS hairline or a Windows
     strip, and rounded on its top two corners only, so the application below
     it is a full rectangle with nothing clipped off it. */
  var TB = 42;                    /* the title bar, matching sayer.css */
  var MIN_W = 300, MIN_H = 200;
  var SNAP = 26;                  /* how near an edge counts as a snap */
  /* the strip of desktop between the window layer and the bar, --gap in
     sayer.css. A maximised window has it: flush to the bar is flush. */
  var GAP = 12;
  /* how long a window may sit minimised before its page is given back.
     Under this it keeps everything, paused; over it the machine gets the
     memory back and the window says so when it returns. Ten minutes is the
     span over which a minimised board is still the board you were playing. */
  var COLD_MS = 10 * 60 * 1000;
  var K_SFX = "sayer:os:sfx";
  var K_ANIM = "sayer:os:anim";
  /* "both" or "icon", the key and the two values Settings will read and
     write when it lands (docs/SAYEROS-APPS.md) */
  var K_NAMES = "sayer:os:barlabels";
  var K_ICONSIZE = "sayer:os:iconsize";
  var K_RADIO = "sayer:os:radio";

  var desk, wins, tasks, snapEl, launcher, lin, llist, lcount, lempty, groupsEl, iconsEl;
  var menu, toast, empty, clockEl, plain, radioEl;
  var notesEl, notesList, switchEl, lockEl, lockClock;
  var apps = [], tiles = [], open = [], zTop = 10, active = null;
  var full = null, toastTimer = 0, drag = null;
  var metaDown = false, metaAlone = false;

  /* ---------- small helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function read(key, fallback) {
    try { var v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
    catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  /* Three sounds in the whole shell and no more: a window opening, a window
     closing, and the shell saying something. Nothing on a window's own
     controls, which is where they were worst. Each is one of the site's own
     short ones played at half gain: select is 50ms, tock 60ms, tick 35ms, so
     none of them is long enough to be in the way. The site's mute silences
     them like everything else; this switch is only about the shell, so
     turning the desktop quiet does not mute the game inside it. */
  var SHELL_SFX = { open: ["select", 0.5], close: ["tock", 0.45], notice: ["tick", 0.5] };
  var sfxOn = read(K_SFX, true) !== false;
  function sfx(name) {
    var s = SHELL_SFX[name];
    if (!s || !sfxOn || !window.Sfx) { return; }
    try { window.Sfx.play(s[0], { gain: s[1] }); } catch (e) {}
  }

  /* every icon in the shell is one size in one place, from the site's own
     inlined set, so no two controls are the same glyph at different weights */
  function icon(name, px) {
    if (!name) { return ""; }
    var s = px || 16;
    return '<svg class="ic" width="' + s + '" height="' + s + '" aria-hidden="true"' +
           ' focusable="false"><use href="#ic-' + name + '"></use></svg>';
  }
  /* Every page has a drawing of its own now, one symbol per page in the set
     the build writes to /assets/img/pages.svg, fetched once at boot into a
     hidden div so a <use> can reach it. A page with no drawing falls back to
     the mark of the section it is filed under, which is what every app wore
     before the set existed.

     fill and stroke are attributes on the svg, not CSS: a selector does not
     cross the boundary into a <use>, and an inherited fill would beat the
     presentation attribute on the one solid shape some of these icons carry. */
  var SVG_OPEN = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor"' +
    ' stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  function pageSym(app) {
    var slug = String(app.url || "").replace(/\//g, "");
    return slug && document.getElementById("pi-" + slug) ? slug : "";
  }
  /* Which of the site's sections an app is filed under. An app filed under
     nothing but "all" belongs to no section: that is the browse-the-lot row,
     not a shelf. The desktop's own applications are filed that way, and
     falling back to it gave the navigator two sections both called
     Everything. They get a section of their own instead. */
  function tileOf(app) {
    var ids = app.tiles || [];
    for (var i = 0; i < tiles.length; i++) {
      if (tiles[i].id !== "all" && ids.indexOf(tiles[i].id) >= 0) { return tiles[i]; }
    }
    return null;
  }
  function appIcon(app, px) {
    var s = px || 16;
    var sym = pageSym(app);
    if (sym) {
      return SVG_OPEN + ' width="' + s + '" height="' + s + '">' +
             '<use href="#pi-' + sym + '"></use></svg>';
    }
    var t = tileOf(app);
    if (!t) { return ""; }
    return SVG_OPEN + ' width="' + s + '" height="' + s + '">' + t.icon + "</svg>";
  }
  function slugOf(url) { return url.replace(/^\/|\/$/g, "") || "home"; }

  /* ---------- motion ----------

     One curve, cubic ease out, and nothing else: no overshoot, no bounce, no
     scale, no blur. A thing fades in and slides a few pixels from whatever
     opened it, and fades out where it stands. Everything is transform and
     opacity, so every frame of it is the compositor's work and none of it is
     the layout engine's, which is what makes it the same on a low end card
     as on this one.

     Durations are 120 to 180ms. Off, in the settings menu, they are nought,
     and the same code runs with every movement landing on its first frame.

     On the game shell's own tween rather than a CSS transition, because the
     site's rule is that anything carrying meaning plays even where
     prefers-reduced-motion is set, and Shell.tween is the one timer in this
     repo that keeps running under it. */
  var FAST = 120, MED = 150, SLOW = 180;
  var SHIFT = 10;                 /* how far a panel travels, in pixels */
  var animOn = read(K_ANIM, true) !== false;
  /* His browser says reduce, because GNOME's animations are off. A panel
     fading in over the desktop's icons is a frame with the icons showing
     through it, which is the flicker he photographed; under reduce every
     panel, menu and window lands in one clean frame, and the only fade left
     is a window closing, which he asked for by name. */
  var reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function ease(t) { return 1 - Math.pow(1 - t, 3); }
  function move(ms, frame) {
    if (!animOn || !(ms > 0) || !(window.Shell && window.Shell.tween)) {
      frame(1, 1);
      return Promise.resolve();
    }
    return window.Shell.tween(ms, ease, frame);
  }
  /* a panel: one clean frame, always. The fade a panel used to arrive with
     was the flicker, whatever the motion setting, because its ground was
     never opaque on its first frame. */
  function still(frame) { frame(1, 1); return Promise.resolve(); }
  /* how far, and which way, one box sits from another, capped so nothing
     ever travels far enough to be a journey */
  function offset(el, src, cap) {
    var r = el.getBoundingClientRect();
    var s = src ? src.getBoundingClientRect() : null;
    if (!r.width || !s || !s.width) { return { x: 0, y: 0 }; }
    var dx = (s.left + s.width / 2) - (r.left + r.width / 2);
    var dy = (s.top + s.height / 2) - (r.top + r.height / 2);
    var d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1) { return { x: 0, y: 0 }; }
    var k = Math.min(1, cap / d);
    return { x: dx * k, y: dy * k };
  }
  /* a panel arriving: it fades, and slides the last few pixels in from the
     button that opened it. Leaving, it fades where it stands. */
  function outOf(panel, btn, going) {
    return still(function () { panel.style.opacity = ""; panel.style.transform = ""; });
  }
  /* A window arriving fades and slides a little way in from the thing that
     opened it: the bar item that now carries it, the desktop icon that was
     double clicked, the row in the navigator. A window leaving is a plain
     fade, no travel and no change of size, because a window shrinking into
     the bar as it closes is a flourish about nothing. */
  function fromEl(el, src, going, ms) {
    if (!el.getBoundingClientRect().width) { return Promise.resolve(); }
    if (!going) {
      return move(FAST, function (k) { el.style.opacity = String(1 - k); });
    }
    if (reduced) { return still(function () { el.style.opacity = ""; el.style.transform = ""; }); }
    var o = offset(el, src, 18);
    return move(ms || MED, function (k) {
      var t = 1 - k;
      el.style.opacity = String(k);
      el.style.transform = "translate(" + (o.x * t).toFixed(1) + "px," + (o.y * t).toFixed(1) + "px)";
    }).then(function () { el.style.opacity = ""; el.style.transform = ""; });
  }

  function say(html, ms) {
    toast.innerHTML = html;
    toast.style.opacity = "";
    toast.style.transform = "translateX(-50%)";
    toast.hidden = false;
    sfx("notice");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, ms || 3600);
  }

  /* ---------- notices ----------
     The shell says one line at a time and that line goes away. What it said
     stays here, so an app that saved a file at the moment you were looking at
     something else has still told you. Ten is as far back as a desktop needs
     to remember. */
  var notes = [], notesSeen = 0;
  function notify(html) {
    notes.unshift({ html: html, at: new Date() });
    notes = notes.slice(0, 10);
    notesSeen++;
    paintNotes();
    say(html);
  }
  function paintNotes() {
    if (!notesEl) { return; }
    notesEl.hidden = !notes.length;
    notesEl.querySelector("i").textContent = notesSeen ? String(notesSeen) : "";
    notesEl.classList.toggle("unread", notesSeen > 0);
  }
  function showNotes() {
    if (!notesList.hidden) { hideNotes(); return; }
    notesList.innerHTML = notes.map(function (n) {
      return '<div class="os-nt"><span>' +
        String(n.at.getHours()).padStart(2, "0") + ":" + String(n.at.getMinutes()).padStart(2, "0") +
        "</span><p>" + n.html + "</p></div>";
    }).join("") || '<div class="os-nt"><p>Nothing has happened.</p></div>';
    notesList.hidden = false;
    notesSeen = 0;
    paintNotes();
  }
  function hideNotes() {
    if (notesList.hidden) { return; }
    notesList.hidden = true;
  }

  /* ---------- the desktop's own box ---------- */
  function layer() { return { w: wins.clientWidth, h: wins.clientHeight }; }

  /* ---------- windows ---------- */
  function byFrame(source) {
    for (var i = 0; i < open.length; i++) {
      if (open[i].frame && open[i].frame.contentWindow === source) { return open[i]; }
    }
    return null;
  }
  function byUrl(url) {
    for (var i = 0; i < open.length; i++) { if (open[i].app.url === url) { return open[i]; } }
    return null;
  }

  function geoms() { return read(K_GEOM, {}) || {}; }
  function rememberGeom(w) {
    if (w.max) { return; }             /* a maximised window has no size of its own */
    var g = geoms();
    g[slugOf(w.app.url)] = { x: Math.round(w.x), y: Math.round(w.y), w: Math.round(w.w), h: Math.round(w.h) };
    save(K_GEOM, g);
  }

  function place(w, want) {
    var L = layer();
    if (want) {
      w.x = want.x; w.y = want.y; w.w = want.w; w.h = want.h;
      w.locked = true;
    } else {
      var g = geoms()[slugOf(w.app.url)];
      /* what this app was left at last time wins over what it asks for */
      if (g) { w.x = g.x; w.y = g.y; w.w = g.w; w.h = g.h; w.locked = true; }
      else {
        /* until the app says what shape it is: the shape it said last time,
           or one that suits its kind */
        var d = defaultBox(w);
        w.w = d.w; w.h = d.h;
        centre(w);
      }
    }
    clamp(w);
    apply(w);
  }

  /* in the middle of the desktop, each further window a step down and
     across so a stack of them reads as a stack, and never off the edge */
  function centre(w) {
    var L = layer();
    var step = Math.max(0, open.length - 1) % 6;
    w.x = Math.round((L.w - w.w) / 2) + step * 28;
    w.y = Math.round((L.h - w.h) / 2) + step * 24;
    w.x = Math.max(0, Math.min(w.x, L.w - w.w));
    w.y = Math.max(0, Math.min(w.y, L.h - w.h));
  }
  function naturals() { return read(K_NAT, {}) || {}; }
  function defaultBox(w) {
    var L = layer(), slug = slugOf(w.app.url);
    var s = SIZE_OF[slug] || naturals()[slug];
    if (s && s.w && s.h) { return clampBox(absBox(s, L), L); }
    /* a game is a picture and wants room; a tool is a form and wants less */
    if (w.app.kind === "games") { return clampBox({ w: Math.round(L.w * 0.6), h: Math.round(L.h * 0.8) }, L); }
    return clampBox({ w: 720, h: 520 }, L);
  }
  function absBox(s, L) {
    return { w: s.w <= 1 ? s.w * L.w : s.w, h: s.h <= 1 ? s.h * L.h : s.h };
  }
  function clampBox(b, L) {
    return { w: Math.round(Math.max(MIN_W, Math.min(L.w - 16, b.w))),
             h: Math.round(Math.max(MIN_H, Math.min(L.h - 8, b.h))) };
  }

  /* The shape the app asked for, and the rule he set for it: every app opens
     at the size that shows it whole and large, like a desktop application
     and not a scrollable page.

     os-frame.js says which of three kinds the page is (docs/SAYEROS-LANE.md):
     a picture, with its aspect; a fill, which takes whatever it is given; or
     a form, with the width it lays out at and its height. A per app table
     here overrides all of it, and a page may say data-os-size for itself. A
     page that only means anything at the size of the screen opens
     maximised. Three readings at most: the first shape, one remeasure at the
     width it was given, and one growth to swallow a scroll. After that the
     shape is settled and the app may do what it likes; the moment a hand
     moves or sizes the window it is locked. */
  function boxFor(w, f) {
    var L = layer(), slug = slugOf(w.app.url);
    var maxW = L.w - 16, maxH = L.h - 8;
    var s = SIZE_OF[slug] || f.want;
    if (s && s.w && s.h) { return clampBox(absBox(s, L), L); }
    /* a picture read while the page was still laying it out, a strip nine
       times wider than it is tall, is not a shape to build a window round */
    if (f.kind === "picture" && (f.ar > 4 || f.ar < 0.25)) { f = { kind: "fill", extra: f.extra, scroll: f.scroll }; }
    if (f.kind === "picture" && f.ar > 0) {
      /* built round the picture: as tall as five sixths of the desktop, or
         as wide as the desktop allows, whichever the shape reaches first,
         and no bigger than a picture that has said how big it can be */
      var ex = Math.max(0, f.extra || 0);
      /* a page with a tall bench under its picture (the L-system's rules)
         still gets a picture worth looking at; the window takes the height
         it needs and is clamped to the desktop */
      var hs = Math.max(320, Math.round(L.h * 0.86) - TB - 2 - ex);
      var ws = hs * f.ar;
      if (ws > maxW) { ws = maxW; hs = ws / f.ar; }
      /* a fixed store shown in whole multiples: the largest multiple the
         desktop holds, so Doom is two by two on a 1080p screen and not one
         with a band round it */
      if (f.store && f.store.w && f.store.h) {
        var k = Math.floor(Math.min((maxH - TB - 2 - ex) / f.store.h, (maxW - 2) / f.store.w));
        /* the window's two hairlines sit outside the client area the
           multiple has to fit in */
        if (k >= 1) { ws = k * f.store.w + 2; hs = k * f.store.h; }
      }
      if (f.cap && f.cap.w && ws > f.cap.w) { ws = f.cap.w; hs = ws / f.ar; }
      if (ws < 560) { ws = 560; }
      return clampBox({ w: ws, h: hs + ex + TB + 2 }, L);
    }
    if (f.kind === "fill") {
      return clampBox({ w: Math.max(920, Math.round(L.w * 0.64)), h: Math.max(620, Math.round(L.h * 0.82)) }, L);
    }
    /* a form: its own width, and its height at that width, plus the bar and
       the window's two hairlines */
    return clampBox({ w: Math.max(460, Math.min(1300, f.w || 720)),
                      h: Math.max(220, (f.h || 480) + TB + 2) }, L);
  }

  function fitTo(w, f) {
    if (!f || w.locked || w.max) { return; }
    var slug = slugOf(w.app.url);
    if (f.full || (SIZE_OF[slug] && SIZE_OF[slug].max)) {
      if (!w.fits) { w.fits = 1; maximise(w, true, true); reveal(w); }
      return;
    }
    /* the first reading gives the shape; for eight seconds after that the
       page may correct it, once for a picture that arrived late or a form
       that found a better width, and as often as it likes for a height that
       would still scroll. Then the shape is settled. */
    var age = now() - w.born;
    if (w.fits && age > 8000) { return; }
    var L = layer(), to;
    if (!w.fits) {
      w.fits = 1;
      w.kind = f.kind;
      w.ar = f.ar || 0;
      var bx = boxFor(w, f);
      to = { w: bx.w, h: bx.h };
      /* A form taller than the desktop at the width it measured for itself
         may lay out side by side at a wider one, but only its own media
         query knows, and that query reads the frame's width, which is the
         window's. So a form that does not fit is opened at 1000 wide and
         asked again: if it came down by a sixth it stays, and if it did not
         it goes back to the width it asked for. */
      if (f.kind === "form" && bx.w < 1000 && (f.h || 0) + TB + 2 > L.h - 8) {
        w.tall = f.h;
        to.w = Math.min(1000, L.w - 16);
      }
      var nat = naturals();
      nat[slug] = { w: to.w, h: to.h };
      save(K_NAT, nat);
    } else {
      var rekind = !w.rekinded && f.kind === "picture" &&
        (w.kind !== f.kind || (w.ar && f.ar && (f.ar / w.ar > 1.5 || w.ar / f.ar > 1.5)));
      var rewidth = !w.rekinded && f.kind === "form" && f.w && Math.abs(f.w - w.w) > 60;
      /* the wide try: kept when it helped, undone when it did not */
      if (w.tall && f.kind === "form" && f.h) {
        var helped = f.h < w.tall * 0.85;
        w.tall = 0;
        /* a page laid out side by side at this width will keep measuring a
           narrower one for itself, so the width is settled here */
        if (helped) { rewidth = false; w.rekinded = true; }
        else if (f.w && f.w < w.w - 60) { rewidth = true; }
      }
      if (rekind || rewidth) {
        w.rekinded = true;
        w.kind = f.kind;
        w.ar = f.ar || 0;
        var bx2 = boxFor(w, f);
        to = { w: bx2.w, h: bx2.h };
        var nat2 = naturals();
        nat2[slug] = { w: bx2.w, h: bx2.h };
        save(K_NAT, nat2);
      } else {
        /* only the height: a form measured again at its real width, or a
           page that would still scroll */
        var hh = w.h;
        if (f.kind === "form" && f.h) { hh = Math.max(220, f.h + TB + 2); }
        if (f.scroll > 0) { hh = Math.max(hh, w.h + f.scroll); }
        hh = Math.min(L.h - 8, Math.round(hh));
        if (Math.abs(hh - w.h) < 1) { reveal(w); return; }
        /* a page whose height follows the window's would chase itself
           upwards for ever; six corrections is more than any form needs */
        w.corr = (w.corr || 0) + 1;
        if (w.corr > 6) { reveal(w); return; }
        to = { w: w.w, h: hh };
      }
    }
    /* it grows about its own middle, and then comes back on screen */
    var was = { x: w.x, y: w.y, w: w.w, h: w.h };
    to.x = Math.round(was.x + (was.w - to.w) / 2);
    to.y = Math.round(was.y + (was.h - to.h) / 2);
    to.x = Math.max(0, Math.min(L.w - to.w, to.x));
    to.y = Math.max(0, Math.min(L.h - to.h, to.y));
    reshape(w, to);
    rememberGeom(w);
    saveSession();
    reveal(w);
    /* and ask again, once the page has laid out at the new size */
    if (w.frame && !w.locked) {
      try { w.frame.contentWindow.postMessage({ os: "remeasure" }, location.origin); } catch (e) {}
    }
  }

  /* A window is not shown until it has its shape, or until it is plain the
     page is not going to say: what he saw was a window opening at one size
     and jumping to another as the page arrived. One frame, the right size. */
  function reveal(w) {
    if (w.shown) { return; }
    w.shown = true;
    clearTimeout(w.revealTimer);
    var src = w.src;
    w.src = null;
    w.el.style.opacity = "";
    w.opening = true;
    fromEl(w.el, src, true, MED).then(function () { w.opening = false; });
  }
  function now() { return Date.now(); }

  /* The whole desktop, down to the bar. The window layer stops a gap short
     of the bar so a floating window never touches it; a maximised one is not
     floating, so it takes that gap too and there is no strip of black
     between the application and the bar. */
  function maxBox() {
    var L = layer();
    return { x: 0, y: 0, w: L.w, h: L.h + GAP };
  }

  function clamp(w) {
    if (w.max) { return; }
    var L = layer();
    w.w = Math.max(MIN_W, Math.min(w.w, L.w));
    w.h = Math.max(MIN_H, Math.min(w.h, L.h));
    /* the title bar always stays reachable, whatever the desktop was resized
       to underneath it */
    w.x = Math.max(80 - w.w, Math.min(w.x, L.w - 80));
    w.y = Math.max(0, Math.min(w.y, L.h - TB));
  }

  /* The only place a window's box is written. Position and size live on the
     window record and nothing else touches the element's geometry; a drag
     rides on dx and dy, which come out as a transform, and letting go folds
     them into x and y. Both happen in this one call, so the frame that
     commits a drag is one style write and one paint rather than a transform
     cleared, a layout, and a second paint of the same box. */
  function apply(w) {
    if (w.max) {
      var m = maxBox();
      w.x = m.x; w.y = m.y; w.w = m.w; w.h = m.h;
    }
    var st = w.el.style;
    st.left = Math.round(w.x) + "px";
    st.top = Math.round(w.y) + "px";
    st.width = Math.round(w.w) + "px";
    st.height = Math.round(w.h) + "px";
    st.transform = (w.dx || w.dy)
      ? "translate(" + Math.round(w.dx) + "px," + Math.round(w.dy) + "px)" : "";
  }

  /* A window changing shape happens, it is not performed. Maximising,
     restoring, snapping and the shape an app asks for when it has finished
     loading are all one write of the box and one layout pass. The scale
     tween that used to play here was the last thing in the shell that
     changed a window's size on screen over time, and a window stretching is
     exactly the sort of flourish this desktop is not for. */
  function reshape(w, to) {
    w.x = to.x; w.y = to.y; w.w = to.w; w.h = to.h;
    apply(w);
    return Promise.resolve();
  }

  function focus(w, keys) {
    if (active && active !== w) { active.el.classList.remove("on"); }
    active = w;
    if (!w) { paintTasks(); return; }
    w.el.classList.add("on");
    touchMru(w);
    w.z = ++zTop;
    w.el.style.zIndex = String(w.z);
    if (w.min) { restore(w); }
    if (keys !== false && w.frame) {
      try { w.frame.contentWindow.focus(); } catch (e) {}
    }
    paintTasks();
  }

  /* the way back to the shell from a page that has the keyboard */
  function toShell() {
    try { desk.focus({ preventScroll: true }); } catch (e) { desk.focus(); }
  }

  function frameFor(w) {
    var f = document.createElement("iframe");
    f.src = w.app.url + "?os=1";
    f.title = w.app.title;
    f.setAttribute("allow", "fullscreen; autoplay; gamepad; clipboard-write");
    /* a window minimised before its page finished loading: the pause was
       posted at a frame that had nothing listening yet, so it is said again
       the moment there is */
    f.addEventListener("load", function () { if (w.min && !w.keep) { tell(w, { os: "pause" }); } });
    return f;
  }

  var winSeq = 0;
  var launchedFrom = null;      /* the control the next window grows out of */
  function openApp(app, want, quiet) {
    /* The index is the only list of what exists. A page that has been cut
       leaves its address behind in a pin, a recent or a saved session, and
       opening it put the games index in a window because that is where its
       address redirects to. Nothing opens that the index does not name. */
    if (!app || !appAt(app.url)) {
      say("That app is not here any more.");
      return null;
    }
    var had = byUrl(app.url);
    if (had) { focus(had); return had; }
    if (open.length + 1 >= WARN_AT) {
      say("<b>" + (open.length + 1) + " windows</b> open. Nothing stops you, but the machine may slow down.");
    }
    var el = document.createElement("div");
    el.className = "os-win";
    /* the title bar is the menu bar: the app's drawing, its name and one
       caret on the left, at most two readouts, then the (i) and the window's
       own three on the right. Nothing else ever sits in it, except one small
       segmented control when the app has three switches or fewer in all. */
    el.innerHTML =
      '<div class="os-tb">' +
        '<button class="os-tt" type="button" aria-haspopup="true" title="' + esc(app.title) + '">' +
          appIcon(app, 15) + '<b>' + esc(app.title) + '</b>' +
          '<span class="os-caret" hidden>' + icon("chevron-down", 11) + '</span>' +
        '</button>' +
        '<div class="os-ctl" hidden></div>' +
        '<div class="os-stats"></div>' +
        '<div class="os-tbg">' +
          '<button class="os-tbb os-i" type="button" data-a="info" title="About this app" aria-label="About this app" hidden>' + icon("info", 14) + '</button>' +
          '<button class="os-tbb" type="button" data-a="min" title="Minimise" aria-label="Minimise">' + icon("minus", 14) + '</button>' +
          '<button class="os-tbb" type="button" data-a="max" title="Maximise" aria-label="Maximise">' + icon("fullscreen", 14) + '</button>' +
          '<button class="os-tbb" type="button" data-a="close" title="Close" aria-label="Close">' + icon("close", 14) + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="os-body"></div>' +
      '<div class="os-fsx"><button type="button" data-a="max" aria-label="Exit fullscreen">' + icon("exit-fullscreen", 14) +
        '<span>Exit fullscreen</span></button></div>' +
      '<div class="os-info" hidden></div>' +
      '<div class="os-cold" hidden></div>' +
      ["n", "s", "w", "e", "nw", "ne", "sw", "se"]
        .map(function (d) { return '<div class="os-h" data-d="' + d + '"></div>'; }).join("");

    var w = { app: app, el: el, frame: null, x: 0, y: 0, w: 0, h: 0,
              min: false, max: false, prev: null, z: 0,
              fits: 0, locked: false, born: Date.now(), shown: false, revealTimer: 0,
              minAt: 0, cold: false, coldTimer: 0, coldNoteTimer: 0,
              id: "w" + (++winSeq), fps: 0, fpsAt: 0, fpsWas: 0, dx: 0, dy: 0,
              groups: [], stats: [], shownStats: 0, help: null, mute: null };
    w.frame = frameFor(w);
    el.querySelector(".os-body").appendChild(w.frame);
    open.push(w);
    /* not painted until it has its shape, see reveal() */
    el.style.opacity = "0";
    wins.appendChild(el);
    place(w, want);
    wire(w);
    focus(w);
    if (!quiet) { sfx("open"); }
    paintTasks();
    saveSession();
    /* out of the control that opened it, or failing that out of its own new
       slot in the bar, which is where it will go when it is minimised */
    w.src = launchedFrom || tasks.children[open.length - 1];
    launchedFrom = null;
    /* a window placed by hand, or by the session, already has its shape */
    if (want || w.locked) { reveal(w); }
    else { w.revealTimer = setTimeout(function () { reveal(w); }, 1600); }
    return w;
  }

  /* Close does only close. It used to hand the focus to the last window
     opened, through focus(), which raised that window and, if it happened to
     be minimised, restored it: that was "pressing x then shows the next one
     along". Now the window that is already on top keeps the name and nothing
     opens, raises or moves; the one going fades where it stands. */
  function close(w) {
    if (fsWin === w) { fullWin(w, false); }
    if (pop && pop.win === w) { closePop(); }
    clearTimeout(w.revealTimer);
    rememberGeom(w);
    clearTimeout(w.coldTimer);
    clearTimeout(w.coldNoteTimer);
    var i = open.indexOf(w);
    if (i >= 0) { open.splice(i, 1); }
    if (active === w) {
      active = null;
      var top = null;
      for (var k = 0; k < open.length; k++) {
        if (!open[k].min && (!top || open[k].z > top.z)) { top = open[k]; }
      }
      if (top) { active = top; top.el.classList.add("on"); touchMru(top); }
      toShell();
    }
    if (radio === w) {
      radio = null;
      radioState = { station: "", title: "", playing: false };
      paintRadio();
    }
    sfx("close");
    paintTasks();
    saveSession();
    /* it leaves the way it came, and only then is the element removed:
       removing it is what unloads the page, and a closed window costing
       nothing is the whole reason there is a limit on open ones */
    w.el.style.pointerEvents = "none";
    fromEl(w.el, null, false)
      .then(function () { w.el.remove(); });
  }

  /* Minimised is stopped, not unloaded. Hiding a window is not enough on its
     own: a same-origin frame in a hidden subtree still runs its
     requestAnimationFrame callbacks in Chromium, counted at 60 a second with
     the window hidden, which is a WebGL page still stepping its simulation
     into a picture nobody can see. That is why this used to unload the page,
     and unloading it lost the game you were in the middle of.
     So both halves now: the window goes to visibility:hidden with
     content-visibility:hidden, which takes it off the compositor, and the
     frame is sent {os:"pause"}, which os-frame.js answers by holding every
     rAF callback, suspending the page's audio contexts and pausing its media
     until {os:"resume"}. The page keeps its state and costs nothing.
     Past COLD_MS minimised the page is given back after all, because a
     desktop is not a place to leave five loaded WebGL applications
     overnight, and the window says so when it comes back. */
  function toBar(w, going) {
    var btn = tasks.children[open.indexOf(w)];
    if (!w.el.getBoundingClientRect().width) { return Promise.resolve(); }
    if (reduced) { return still(function () { w.el.style.opacity = going ? "0" : ""; w.el.style.transform = ""; }); }
    var o = offset(w.el, btn, 18);
    return move(going ? FAST : MED, function (k) {
      var t = going ? k : 1 - k;
      w.el.style.opacity = String(1 - t);
      w.el.style.transform = "translate(" + (o.x * t).toFixed(1) + "px," + (o.y * t).toFixed(1) + "px)";
    }).then(function () {
      if (!going) { w.el.style.opacity = ""; w.el.style.transform = ""; }
    });
  }

  function tell(w, m) {
    if (!w.frame || !w.frame.contentWindow) { return; }
    try { w.frame.contentWindow.postMessage(m, location.origin); } catch (e) {}
  }

  function minimise(w) {
    if (w.min) { return; }
    if (pop && pop.win === w) { closePop(); }
    w.el.classList.remove("on");
    w.min = true;
    w.minAt = now();
    /* a page that said keepalive is playing something: it is hidden, not
       stopped, and it is never given back */
    if (!w.keep) { tell(w, { os: "pause" }); }
    toBar(w, true).then(function () {
      if (!w.min) { w.el.style.opacity = ""; return; }   /* restored again before it landed */
      w.el.classList.add("mini");
      w.el.style.opacity = "";
    });
    clearTimeout(w.coldTimer);
    if (!w.keep) { w.coldTimer = setTimeout(function () { goCold(w); }, COLD_MS); }
    if (active === w) { active = null; }
    var next = null;
    for (var i = open.length - 1; i >= 0; i--) { if (!open[i].min) { next = open[i]; break; } }
    if (next) { focus(next, false); } else { toShell(); }
    paintTasks();
    saveSession();
  }

  /* long enough minimised that the page is worth more as memory than as
     state. The frame goes; the window, its place and its slot stay. */
  function dropFrame(w) {
    if (!w.frame) { return; }
    w.frame.remove();
    w.frame = null;
  }
  function goCold(w) {
    if (!w.min || !w.frame || w.keep) { return; }
    dropFrame(w);
    w.cold = true;
  }

  function restore(w) {
    if (!w.min) { return; }
    w.min = false;
    clearTimeout(w.coldTimer);
    w.el.classList.remove("mini");
    if (!w.frame) {
      w.frame = frameFor(w);
      w.el.querySelector(".os-body").appendChild(w.frame);
      w.fits = 0; w.corr = 0; w.rekinded = false; w.born = now();
      if (w.cold) { coldNote(w); }
      w.cold = false;
    } else {
      tell(w, { os: "resume" });
    }
    paintTasks();
    toBar(w, false);
    saveSession();
  }

  /* one line, once, when a window comes back to a page that had to be
     reloaded rather than woken */
  function coldNote(w) {
    var n = w.el.querySelector(".os-cold");
    n.textContent = "Reloaded: it had been minimised over ten minutes.";
    n.hidden = false;
    clearTimeout(w.coldNoteTimer);
    w.coldNoteTimer = setTimeout(function () { n.hidden = true; }, 6000);
  }

  /* the button and the class follow the flag, wherever the flag was set */
  function markMax(w) {
    w.el.classList.toggle("max", !!w.max);
    var b = w.el.querySelector('[data-a="max"]');
    b.innerHTML = icon(w.max ? "exit-fullscreen" : "fullscreen", 14);
    b.title = w.max ? "Restore" : "Maximise";
    b.setAttribute("aria-label", w.max ? "Restore" : "Maximise");
  }

  function maximise(w, on, quiet) {
    var want = on === undefined ? !w.max : on;
    if (want === w.max) { return; }
    var to;
    if (want) {
      w.prev = { x: w.x, y: w.y, w: w.w, h: w.h };
      w.max = true;
      to = maxBox();
    } else {
      w.max = false;
      to = w.prev ? { x: w.prev.x, y: w.prev.y, w: w.prev.w, h: w.prev.h }
                  : { x: w.x, y: w.y, w: w.w, h: w.h };
      var L = layer();
      to.w = Math.max(MIN_W, Math.min(to.w, L.w));
      to.h = Math.max(MIN_H, Math.min(to.h, L.h));
      to.x = Math.max(80 - to.w, Math.min(to.x, L.w - 80));
      to.y = Math.max(0, Math.min(to.y, L.h - TB));
    }
    markMax(w);
    if (quiet) { w.x = to.x; w.y = to.y; w.w = to.w; w.h = to.h; apply(w); }
    else { reshape(w, to); }
    saveSession();
  }

  /* Fullscreen, which is not maximise. Dragging a window to the top
     maximises it inside the desktop, bar and all. The button in the title
     takes the whole screen: the window goes over the bar with no title, and
     the browser goes fullscreen with it if it was not already, so it is the
     same thing fullscreen is on a game's own page. Escape, F, or the pill
     that shows at the top edge bring it back. */
  var fsWin = null;
  function fullWin(w, on) {
    var want = on === undefined ? fsWin !== w : on;
    if (!want && fsWin !== w) { return; }
    if (want && fsWin && fsWin !== w) { fullWin(fsWin, false); }
    fsWin = want ? w : null;
    w.el.classList.toggle("os-fs", want);
    desk.classList.toggle("has-fs", want);
    var b = w.el.querySelector('[data-a="max"]');
    b.innerHTML = icon(want ? "exit-fullscreen" : "fullscreen", 14);
    b.title = want ? "Exit fullscreen (F)" : "Fullscreen (F)";
    if (want) {
      focus(w);
      if (full && !full.isOn()) { w.fsBrowser = true; full.toggle(); }
    } else if (w.fsBrowser) {
      w.fsBrowser = false;
      if (full && full.isOn()) { full.toggle(); }
    }
  }

  function snapTo(w, side) {
    var L = layer();
    if (!w.max) { w.prev = { x: w.x, y: w.y, w: w.w, h: w.h }; }
    w.max = false;
    markMax(w);
    reshape(w, { x: side === "left" ? 0 : L.w - Math.round(L.w / 2), y: 0,
                 w: Math.round(L.w / 2), h: L.h });
    rememberGeom(w);
    saveSession();
  }

  /* ---------- the window's chrome, drawn from what the page said ----------

     The title bar is the menu bar, and the menu is one caret. On the left
     the app's drawing, its name and the caret; on the right the (i) and the
     window's three buttons; between them at most two of the page's
     readouts. The caret, and the title itself, drop one menu under the title
     built from the page's own controls: each box the page named is a
     submenu opening to the side, a list of options is a submenu of them
     with the current one ticked, a row of buttons with one lit is a set of
     radio rows, a tick box is a check row, a slider or a field is a row with
     the control in it, an action is a row. The one exception is an app with
     three plain switches or fewer and no boxes: those sit beside the title
     as one segmented control instead of a caret.

     Every press and every value goes back down the channel the model came
     up, and the page telling the shell it has changed something refreshes an
     open menu in place rather than rebuilding it under the pointer. The
     model, the reading and the drawing are assets/js/os-menu.js. */
  var M = window.OsMenu;

  function press(w, i) { if (w.frame && i !== null) { tell(w, { os: "press", i: parseInt(i, 10) }); } }
  function setVal(w, i, v) { if (w.frame && i !== null) { tell(w, { os: "set", i: parseInt(i, 10), v: v }); } }

  /* the live item behind an index: the page's model, the sound switch, or
     one of the readouts the bar had no room for */
  var STAT_I = 10000;
  function liveItem(w, i) {
    if (w.mute && i === w.mute.i) { return { kind: "toggle", label: "Sound", on: !w.mute.on, i: i }; }
    if (i >= STAT_I) {
      var s = (w.stats || [])[i - STAT_I];
      return s ? { kind: "pill", label: s.label, value: s.value, i: i } : null;
    }
    for (var g = 0; g < (w.groups || []).length; g++) {
      var items = w.groups[g].items;
      for (var k = 0; k < items.length; k++) { if (items[k].i === i) { return items[k]; } }
    }
    return null;
  }
  /* what the menu carries beyond the page's controls: the readouts that did
     not fit the bar, and the page's sound switch */
  function extrasOf(w) {
    var out = [];
    var st = w.stats || [];
    for (var i = w.shownStats; i < st.length; i++) {
      out.push({ kind: "pill", label: st[i].label, value: st[i].value, i: STAT_I + i });
    }
    if (w.mute) { out.push({ kind: "toggle", label: "Sound", on: !w.mute.on, i: w.mute.i }); }
    return out;
  }
  function menuFor(w) { return M.menuItems(w.groups || [], extrasOf(w)); }

  function paintBar(w) {
    var sh = M.shape(w.groups || []);
    var host = w.el.querySelector(".os-ctl");
    host.innerHTML = M.segHtml(sh.inline, { icon: icon });
    host.hidden = !sh.inline.length;
    fitStats(w);
    var has = sh.menu.length > 0 || extrasOf(w).length > 0;
    w.el.querySelector(".os-caret").hidden = !has;
    w.el.querySelector(".os-tt").classList.toggle("has", has);
    if (pop && pop.win === w && !has) { closePop(); }
  }

  /* The title strip's own budget. The app's name and the window's controls
     never give; the readouts do, because a score is worth less than a
     control you can press. Two at most, labels first, then the lot into the
     menu. */
  function fits(host) {
    var need = 0, kids = host.children;
    for (var i = 0; i < kids.length; i++) {
      need += kids[i].getBoundingClientRect().width + (i ? 14 : 0);
    }
    return need <= host.clientWidth + 1;
  }
  function fitStats(w) {
    var host = w.el.querySelector(".os-stats");
    var st = w.stats || [];
    w.shownStats = 0;
    host.classList.remove("bare");
    if (!st.length) { host.innerHTML = ""; return; }
    var n = Math.min(2, st.length);
    var draw = function (k) {
      host.innerHTML = st.slice(0, k).map(function (s) {
        return '<span class="os-stat"><i>' + esc(s.label) + '</i><b>' + esc(s.value) + '</b></span>';
      }).join("");
    };
    draw(n);
    if (fits(host)) { w.shownStats = n; return; }
    host.classList.add("bare");                 /* values only, no labels */
    if (fits(host)) { w.shownStats = n; return; }
    if (n === 2) {
      draw(1);
      if (fits(host)) { w.shownStats = 1; return; }
    }
    host.innerHTML = "";                        /* the menu carries them */
    host.classList.remove("bare");
  }

  function paintChrome(w, d) {
    if (d.stats) { w.stats = d.stats; }
    /* The (i) is always there. A page with nothing to say about itself still
       has controls, and what they are is the thing the bubble is for. */
    if (d.help) { w.help = d.help; }
    w.el.querySelector('[data-a="info"]').hidden = false;
    if (d.mute !== undefined) { w.mute = d.mute || null; }
    if (d.groups) { w.groups = d.groups; }
    paintBar(w);
    if (pop && pop.win === w) { refreshPop(); }
  }

  /* ---------- the (i), which is a bubble and not a bar ----------
     Anchored to the control that opened it, with a caret at it, sized to
     what it has to say and no wider than a comfortable line. Ordered as
     help: what the controls do first, because that is what it is for, then
     the one line saying what this is, then anything longer the page had to
     say. Nothing the page wrote is dropped, only reflowed. */
  function helpHtml(w) {
    var h = w.help || {}, out = "";
    var lines = [];
    for (var g = 0; g < (w.groups || []).length; g++) {
      var grp = w.groups[g], names = [];
      for (var k = 0; k < grp.items.length; k++) {
        var it = grp.items[k];
        if (it.kind === "pill" || !it.label) { continue; }
        names.push(esc(it.label));
      }
      if (names.length) { lines.push((grp.label ? "<b>" + esc(grp.label) + "</b> " : "") + names.join(", ")); }
    }
    if (h.intro) { out += '<div class="os-ih">What this is</div><p>' + esc(h.intro) + "</p>"; }
    if (lines.length) {
      out += '<div class="os-ih">In the menu</div><ul class="os-il"><li>' +
             lines.join("</li><li>") + "</li></ul>";
    }
    if (h.keys && h.keys.length) {
      out += '<div class="os-ih">Keys</div><p>' + h.keys.map(esc).join("</p><p>") + "</p>";
    }
    if (h.notes && h.notes.length) {
      out += '<div class="os-ih">Notes</div><p>' + h.notes.map(esc).join("</p><p>") + "</p>";
    }
    return out || "<p>" + esc(w.app.desc || "Nothing to say about this one.") + "</p>";
  }

  function showNote(w, on) {
    var p = w.el.querySelector(".os-info");
    if (on === undefined) { on = p.hidden; }
    if (on === !p.hidden) { return; }
    var btn = w.el.querySelector('[data-a="info"]');
    btn.classList.toggle("on", on);
    if (!on) { p.hidden = true; return; }
    p.innerHTML = helpHtml(w);
    p.style.opacity = ""; p.style.transform = "";
    p.hidden = false;
    /* under the control, its right edge lined up with the control's, pulled
       back inside the window if that would hang it over the edge */
    var wr = w.el.getBoundingClientRect(), br = btn.getBoundingClientRect();
    p.style.left = "auto";
    var right = Math.max(8, Math.round(wr.right - br.right - 6));
    p.style.right = right + "px";
    p.style.setProperty("--caret", Math.round(br.width / 2 + 6) + "px");
  }

  /* ---------- the menu under the title ----------
     One at a time, on the desktop rather than in the window so it can hang
     past the window's edge, drawn by os-menu.js's popup with the shell's
     icons. It lands in one frame and leaves in one frame. */
  var pop = null;

  function closePop() {
    if (!pop) { return; }
    var p = pop.p;
    pop = null;
    p.close();
  }
  function refreshPop() { if (pop) { pop.p.refresh(); } }
  function openMenu(w) {
    if (pop && pop.win === w) { closePop(); return; }
    closePop();
    var items = menuFor(w);
    if (!items.length) { return; }
    var btn = w.el.querySelector(".os-tt");
    btn.classList.add("on");
    var p = M.popup({
      host: desk, anchor: btn, items: items, icon: icon, align: "left",
      onPress: function (i) { press(w, i); },
      onSet: function (i, v) {
        if (w.mute && i === w.mute.i) { press(w, i); return; }
        setVal(w, i, v);
      },
      itemAt: function (i) { return liveItem(w, i); },
      onClose: function () {
        btn.classList.remove("on");
        if (pop && pop.p === p) { pop = null; }
        /* the keyboard goes back to the app the menu was about */
        if (w.frame && !w.min) { try { w.frame.contentWindow.focus(); } catch (e) {} }
      }
    });
    pop = { p: p, win: w, btn: btn };
  }

  /* ---------- dragging and sizing ---------- */
  function wire(w) {
    var tb = w.el.querySelector(".os-tb");

    w.el.addEventListener("pointerdown", function () { focus(w); }, true);

    /* A press on the bar starts a drag at once. A press on the title does
       not: the title is also the menu, and a drag begun on the press captures
       the pointer, which sends the click that follows to the bar instead of
       the title. So on the title the drag starts once the pointer has gone
       somewhere, and a press that stays put is a click. */
    function startDrag(e) {
      var r0 = wins.getBoundingClientRect();
      if (w.max) {
        /* Pulling a maximised window off the top is how every desktop
           unmaximises one. The drag starts maximised and nothing happens
           until the pointer has actually gone somewhere; then the window
           comes back to the size it remembers, placed so the point of the
           title bar under the pointer is still under the pointer. */
        begin(e, { w: w, mode: "unmax", sx: e.clientX, sy: e.clientY,
                   rx: (e.clientX - r0.left - w.x) / Math.max(1, w.w),
                   oy: Math.max(6, Math.min(TB - 6, e.clientY - r0.top - w.y)) }, tb);
        return;
      }
      begin(e, { w: w, mode: "move",
                 ox: e.clientX - r0.left - w.x, oy: e.clientY - r0.top - w.y }, tb);
    }
    var pend = null;
    tb.addEventListener("pointerdown", function (e) {
      if (e.target.closest(".os-tbb")) { return; }
      if (e.button !== 0) { return; }
      focus(w);
      if (e.target.closest(".os-tt")) {
        pend = { x: e.clientX, y: e.clientY, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId };
        return;
      }
      e.preventDefault();
      startDrag(e);
    });
    tb.addEventListener("pointermove", function (e) {
      if (!pend) { return; }
      if (Math.abs(e.clientX - pend.x) < 4 && Math.abs(e.clientY - pend.y) < 4) { return; }
      var p = pend;
      pend = null;
      startDrag(p);
      onMove(e);
    });
    tb.addEventListener("pointerup", function () { pend = null; });
    tb.addEventListener("pointercancel", function () { pend = null; });
    tb.addEventListener("contextmenu", function (e) {
      if (e.target.closest(".os-tbb")) { return; }
      e.preventDefault();
      focus(w);
      showCtx(e.clientX, e.clientY, windowMenu(w));
    });
    tb.addEventListener("dblclick", function (e) {
      if (e.target.closest(".os-tbb")) { return; }
      maximise(w);
    });

    tb.addEventListener("click", function (e) {
      var t = e.target.closest(".os-tt");
      if (t) {
        /* a click, not the end of a drag */
        if (!w.dragged) { openMenu(w); }
        return;
      }
      var b = e.target.closest(".os-tbb");
      if (!b) { return; }
      var a = b.getAttribute("data-a");
      if (a === "close") { close(w); }
      else if (a === "min") { minimise(w); }
      else if (a === "info") { showNote(w); }
      else { fullWin(w); }
    });

    /* the inline control: each button is one of the page's own */
    w.el.querySelector(".os-ctl").addEventListener("click", function (e) {
      var b = e.target.closest(".os-cb");
      if (!b) { return; }
      var one = b.getAttribute("data-one");
      if (one !== null) { press(w, one); }
    });

    var hs = w.el.querySelectorAll(".os-h");
    for (var i = 0; i < hs.length; i++) {
      hs[i].addEventListener("pointerdown", function (e) {
        if (e.button !== 0) { return; }
        /* a maximised window has no size of its own to drag. The handles are
           gone in CSS too; this is the half that stops a stray pointer down
           on the screen edge from restoring it under the cursor. */
        if (w.max) { return; }
        e.preventDefault();
        focus(w);
        begin(e, { w: w, mode: "size", dir: this.getAttribute("data-d"),
                   x0: e.clientX, y0: e.clientY,
                   ax: w.x, ay: w.y, aw: w.w, ah: w.h }, this);
      });
    }
  }

  function begin(e, state, el) {
    drag = state;
    drag.el = el;
    drag.dist = 0;
    drag.w.locked = true;         /* once you have moved it, it is yours */
    /* where the window's box is while it is being dragged. The move is a
       transform from here, written straight from the pointermove with no
       smoothing and no tween in the way, so the window is under the pointer
       on the frame the pointer moved and the shell lays nothing out until
       the pointer is let go. */
    drag.bx = drag.w.x; drag.by = drag.w.y;
    drag.w.el.classList.add("drag");
    desk.classList.add("busy");
    try { el.setPointerCapture(e.pointerId); } catch (err) {}
    drag.pid = e.pointerId;
  }

  function onMove(e) {
    if (!drag) { return; }
    var w = drag.w, L = layer();
    if (drag.mode === "unmax") {
      if (Math.abs(e.clientX - drag.sx) < 5 && Math.abs(e.clientY - drag.sy) < 5) { return; }
      maximise(w, false, true);
      drag.mode = "move";
      drag.ox = Math.round(drag.rx * w.w);
      var r1 = wins.getBoundingClientRect();
      w.x = e.clientX - r1.left - drag.ox;
      w.y = e.clientY - r1.top - drag.oy;
      w.dx = 0; w.dy = 0;
      clamp(w); apply(w);
      drag.bx = w.x; drag.by = w.y;
      rememberGeom(w);
    }
    if (drag.mode === "move") {
      /* against the layer's own box, not the viewport, so a scroll under a
         drag does not take the window with it */
      var r = wins.getBoundingClientRect();
      var nx = e.clientX - r.left - drag.ox, ny = e.clientY - r.top - drag.oy;
      drag.dist += Math.abs(nx - w.x) + Math.abs(ny - w.y);
      w.x = nx; w.y = ny;
      clamp(w);
      /* the box stays where it was and the difference is the transform: the
         left and top written here are the same string as last frame, so the
         only thing that changes is one composited property */
      w.dx = w.x - drag.bx; w.dy = w.y - drag.by;
      var wx = w.x, wy = w.y;
      w.x = drag.bx; w.y = drag.by;
      apply(w);
      w.x = wx; w.y = wy;
      /* where it would land: the two halves, and the top for maximised */
      var px = e.clientX - r.left, py = e.clientY - r.top;
      var side = px <= SNAP ? "left" : px >= L.w - SNAP ? "right" : py <= SNAP ? "max" : null;
      drag.side = side;
      if (side) {
        snapEl.hidden = false;
        snapEl.style.left = (side === "right" ? L.w / 2 : 0) + "px";
        snapEl.style.top = "0px";
        snapEl.style.width = (side === "max" ? L.w : L.w / 2) + "px";
        snapEl.style.height = L.h + "px";
      } else { snapEl.hidden = true; }
      return;
    }
    var dx = e.clientX - drag.x0, dy = e.clientY - drag.y0, d = drag.dir;
    var x = drag.ax, y = drag.ay, ww = drag.aw, hh = drag.ah;
    if (d.indexOf("e") >= 0) { ww = drag.aw + dx; }
    if (d.indexOf("s") >= 0) { hh = drag.ah + dy; }
    if (d.indexOf("w") >= 0) { ww = drag.aw - dx; x = drag.ax + dx; }
    if (d.indexOf("n") >= 0) { hh = drag.ah - dy; y = drag.ay + dy; }
    if (ww < MIN_W) { if (d.indexOf("w") >= 0) { x -= MIN_W - ww; } ww = MIN_W; }
    if (hh < MIN_H) { if (d.indexOf("n") >= 0) { y -= MIN_H - hh; } hh = MIN_H; }
    w.x = x; w.y = y; w.w = ww; w.h = hh;
    clamp(w);
    apply(w);
  }

  function onUp() {
    if (!drag) { return; }
    var w = drag.w, side = drag.side;
    try { drag.el.releasePointerCapture(drag.pid); } catch (err) {}
    /* the transform the drag was written in becomes the window's box, in the
       same write that clears it */
    if (drag.mode === "move") { w.dx = 0; w.dy = 0; apply(w); }
    w.el.classList.remove("drag");
    /* the click that follows a pointer up is not a click if the pointer went
       anywhere; a press that never moved leaves the window where it was and
       unlocks it again, so a stray press does not stop it taking its shape */
    w.dragged = drag.dist > 4 || drag.mode === "size";
    if (!w.dragged && drag.mode === "move" && !w.fits) { w.locked = false; }
    setTimeout(function () { w.dragged = false; }, 0);
    drag = null;
    desk.classList.remove("busy");
    if (!side) { snapEl.hidden = true; }
    if (side) {
      /* the region was already drawn under the pointer; it stays a beat
         longer so you see where it went before the window is there */
      var land = function () { if (side === "max") { maximise(w, true); } else { snapTo(w, side); } };
      snapEl.hidden = false;
      setTimeout(function () { snapEl.hidden = true; land(); }, 110);
    } else { rememberGeom(w); saveSession(); }
  }

  /* ---------- the bar ---------- */
  /* icons only unless someone asks for the names: a bar of names fills up at
     three windows */
  var namesOn = read(K_NAMES, "icon") !== "icon";
  function paintTasks() {
    tasks.innerHTML = open.map(function (w, i) {
      return '<button class="os-b os-task' + (w === active ? " on" : "") + (w.min ? " min" : "") +
             '" type="button" data-i="' + i + '" title="' + esc(w.app.title) + '">' +
             appIcon(w.app, 15) + '<b>' + esc(w.app.title) + '</b></button>';
    }).join("") + (open.length > 1 ? '<button class="os-b os-task os-closeall" type="button" data-closeall ' +
      'title="Close all windows" aria-label="Close all windows"><svg viewBox="0 0 24 24" width="15" height="15" ' +
      'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">' +
      '<path d="M7 7l10 10M17 7L7 17"/></svg><b>Close all</b></button>' : "");
    paintEmpty();
  }
  function paintEmpty() { empty.hidden = open.length > 0; }

  function clock() {
    var d = new Date();
    clockEl.textContent = String(d.getHours()).padStart(2, "0") + ":" +
                          String(d.getMinutes()).padStart(2, "0");
  }

  /* ---------- the desktop's own icons ----------
     The apps the site itself leads with, which is build.mjs's two featured
     lists, marked `lead` on the row. Double click opens one, dragging puts
     it somewhere else in the grid and it stays there, and the navigator's
     pin adds or takes one away. */
  /* An icon sits where it was put. What is kept is a cell per app, a column
     and a row on a coarse grid, not a place in a list: dropping one in the
     middle of the desktop used to reorder the list and the whole grid
     repacked itself against the left edge. The grid is the same 96 by 100
     the icons were always drawn on, so a drop lands on a tidy column whether
     or not the pointer was tidy. */
  /* three sizes, because a 4K desktop wants bigger icons than a laptop and
     the grid is what a place is measured in */
  var SIZES = { small: [80, 84], medium: [96, 100], large: [120, 128] };
  var iconSize = (function () { var v = read(K_ICONSIZE, "medium"); return SIZES[v] ? v : "medium"; })();
  var CELL_W = SIZES[iconSize][0], CELL_H = SIZES[iconSize][1], PAD = 16;
  function setIconSize(v) {
    if (!SIZES[v] || v === iconSize) { return; }
    iconSize = v;
    save(K_ICONSIZE, v);
    CELL_W = SIZES[v][0]; CELL_H = SIZES[v][1];
    desk.classList.remove("ic-small", "ic-medium", "ic-large");
    desk.classList.add("ic-" + v);
    paintIcons();
  }
  var iconPos = null, iconSel = {}, iconDrag = null, band = null;
  function selCount() { var n = 0; for (var k in iconSel) { n++; } return n; }
  function clearSel() { iconSel = {}; paintIconSel(); }

  function gridSize() {
    var L = layer();
    return { cols: Math.max(1, Math.floor((L.w - PAD * 2) / CELL_W)),
             rows: Math.max(1, Math.floor((L.h - PAD * 2) / CELL_H)) };
  }
  /* the first cell nothing is in, walking down each column in turn */
  function freeCell(taken, from) {
    var g = gridSize();
    var n = g.cols * g.rows;
    for (var k = 0; k < n; k++) {
      var i = ((from || 0) + k) % n;
      var c = Math.floor(i / g.rows), r = i % g.rows;
      if (!taken[c + "," + r]) { return { c: c, r: r }; }
    }
    return { c: 0, r: 0 };
  }
  function iconMap() {
    if (iconPos) { return iconPos; }
    var saved = read(K_ICONS, null);
    iconPos = {};
    var taken = {};
    var put = function (u) {
      if (!appAt(u) || iconPos[u]) { return; }
      var cell = freeCell(taken);
      iconPos[u] = cell;
      taken[cell.c + "," + cell.r] = 1;
    };
    if (saved && saved.length !== undefined) {
      /* what was kept before this: an ordered list, packed down columns.
         Read once and turned into places, and it is places from then on. */
      saved.forEach(put);
    } else if (saved && typeof saved === "object") {
      for (var u in saved) {
        if (!appAt(u)) { continue; }
        var c = saved[u];
        if (!c || typeof c.c !== "number") { continue; }
        iconPos[u] = { c: c.c, r: c.r };
        taken[c.c + "," + c.r] = 1;
      }
    } else {
      /* the radio first, because it is the desktop's own music and the only
         app the shell itself talks to */
      if (appAt("/radio/")) { put("/radio/"); }
      apps.filter(function (a) { return a.lead; }).forEach(function (a) { put(a.url); });
    }
    return iconPos;
  }
  function iconList() { return Object.keys(iconMap()); }
  function tidyIcons() {
    var l = iconList().sort(function (a, b) {
      var x = appAt(a), y = appAt(b);
      return x && y ? x.title.localeCompare(y.title) : 0;
    });
    var g = gridSize(), p = {};
    l.forEach(function (u, i) { p[u] = { c: Math.floor(i / g.rows), r: i % g.rows }; });
    iconPos = p; saveIcons(); paintIcons();
  }
  /* the desktop the shell made for itself is written down the first time, so
     it is a desktop that was arranged rather than one that is recomputed */
  function seedIcons() { if (read(K_ICONS, null) === null) { saveIcons(); } }
  function iconSet() {
    var m = {}, p = iconMap();
    for (var u in p) { m[u] = 1; }
    return m;
  }
  function takenCells(except) {
    var p = iconMap(), t = {};
    for (var u in p) { if (u !== except) { t[p[u].c + "," + p[u].r] = u; } }
    return t;
  }
  function saveIcons() { save(K_ICONS, iconMap()); }
  function toggleIcon(app) {
    if (!app) { return; }
    var p = iconMap();
    if (p[app.url]) { delete p[app.url]; }
    else { p[app.url] = freeCell(takenCells()); }
    saveIcons();
    paintIcons();
  }
  /* the selection only. Rebuilding the grid to paint it destroyed the
     element between the two clicks of a double click, and the browser never
     sent one, so nothing opened. */
  function paintIconSel() {
    var els = iconsEl.querySelectorAll(".os-icon");
    for (var i = 0; i < els.length; i++) {
      els[i].classList.toggle("on", !!iconSel[els[i].getAttribute("data-u")]);
    }
  }
  function paintIcons() {
    var p = iconMap(), g = gridSize();
    var out = [];
    for (var u in p) {
      var a = appAt(u);
      if (!a) { continue; }
      var c = Math.min(p[u].c, g.cols - 1), r = Math.min(p[u].r, g.rows - 1);
      out.push('<button class="os-icon' + (iconSel[u] ? " on" : "") + '" type="button" data-u="' +
        esc(u) + '" style="left:' + (PAD + c * CELL_W) + "px;top:" + (PAD + r * CELL_H) + 'px">' +
        appIcon(a, 26) + "<b>" + esc(a.title) + "</b></button>");
    }
    iconsEl.innerHTML = out.join("");
  }

  function wireIcons() {
    iconsEl.addEventListener("dblclick", function (e) {
      var b = e.target.closest(".os-icon");
      if (!b) { return; }
      var a = appAt(b.getAttribute("data-u"));
      if (a) { launchedFrom = b; remember(a.url); openApp(a); }
    });
    iconsEl.addEventListener("pointerdown", function (e) {
      var b = e.target.closest(".os-icon");
      if (!b || e.button !== 0) { return; }
      var u = b.getAttribute("data-u");
      /* ctrl adds to what is already picked; a plain press on something
         outside the picked set starts a new one; a plain press on something
         inside it keeps the set, so the whole lot can be dragged */
      if (e.ctrlKey || e.metaKey) {
        if (iconSel[u]) { delete iconSel[u]; } else { iconSel[u] = 1; }
      } else if (!iconSel[u]) {
        iconSel = {}; iconSel[u] = 1;
      }
      paintIconSel();
      toShell();
      var host = iconsEl.getBoundingClientRect();
      var moving = [];
      for (var k in iconSel) {
        var el = iconsEl.querySelector('.os-icon[data-u="' + k + '"]');
        if (!el) { continue; }
        var r = el.getBoundingClientRect();
        moving.push({ u: k, el: el, dx: r.left - host.left - e.clientX + host.left,
                      ox: e.clientX - r.left, oy: e.clientY - r.top,
                      x0: r.left - host.left, y0: r.top - host.top });
      }
      iconDrag = { u: u, moved: 0, host: host, pid: e.pointerId,
                   sx: e.clientX, sy: e.clientY, moving: moving,
                   ox: e.clientX - b.getBoundingClientRect().left,
                   oy: e.clientY - b.getBoundingClientRect().top };
      /* the pointer is captured once a drag has actually started, not on the
         way down: capturing it here retargets the click and the double click
         at this container, and opening an icon stopped working */
    });
    iconsEl.addEventListener("pointermove", function (e) {
      if (!iconDrag) { return; }
      iconDrag.moved += 1;
      if (iconDrag.moved < 3) { return; }
      if (iconDrag.moved === 3) {
        try { iconsEl.setPointerCapture(iconDrag.pid); } catch (err) {}
      }
      var dx = e.clientX - iconDrag.sx, dy = e.clientY - iconDrag.sy;
      for (var i = 0; i < iconDrag.moving.length; i++) {
        var m = iconDrag.moving[i];
        m.el.classList.add("lift");
        m.el.style.left = Math.round(m.x0 + dx) + "px";
        m.el.style.top = Math.round(m.y0 + dy) + "px";
      }
    });
    iconsEl.addEventListener("pointerup", function (e) {
      if (!iconDrag) { return; }
      var d = iconDrag;
      iconDrag = null;
      try { iconsEl.releasePointerCapture(d.pid); } catch (err) {}
      if (d.moved < 3) { return; }
      /* Where they were let go, each snapped to the nearest cell of the grid.
         If something is already in a cell the icon takes the nearest free one
         instead, so a drop never puts two on top of each other and never
         moves a third out of the way. */
      var g = gridSize(), p = iconMap();
      var taken = {};
      for (var u2 in p) {
        var held = false;
        for (var q = 0; q < d.moving.length; q++) { if (d.moving[q].u === u2) { held = true; } }
        if (!held) { taken[p[u2].c + "," + p[u2].r] = u2; }
      }
      for (var i = 0; i < d.moving.length; i++) {
        var m = d.moving[i];
        var x = m.x0 + (e.clientX - d.sx) - PAD, y = m.y0 + (e.clientY - d.sy) - PAD;
        var c = Math.max(0, Math.min(g.cols - 1, Math.round(x / CELL_W)));
        var r = Math.max(0, Math.min(g.rows - 1, Math.round(y / CELL_H)));
        var cell = taken[c + "," + r] ? freeCell(taken, c * g.rows + r) : { c: c, r: r };
        p[m.u] = cell;
        taken[cell.c + "," + cell.r] = m.u;
      }
      saveIcons();
      paintIcons();
    });
  }

  /* ---------- the launcher, which is a navigator ----------
     Not a search box with a hundred and forty rows under it. The first level
     is the site's own sections, the same ones the homepage puts on its
     tiles, with Recent in front of them; the second is that section's apps,
     one line each. Typing is a mode you enter rather than the face of the
     menu: the sections dim, and what you get is every match on the site.
     Which section you were last in is remembered. */
  var lrows = [], lsel = 0, group = "", groups = [];

  function recents() { return read(K_RECENT, []) || []; }
  function remember(url) {
    var r = recents().filter(function (u) { return u !== url; });
    r.unshift(url);
    save(K_RECENT, r.slice(0, 10));
  }

  function buildGroups() {
    groups = [];
    var rec = recents().map(appAt).filter(Boolean);
    /* Recent is the front panel once it is a panel. One tile in a pane that
       holds twenty is not a section, it is an empty room with a chair. */
    if (rec.length >= 3) { groups.push({ id: "recent", label: "Recent", apps: rec.slice(0, 12) }); }
    for (var t = 0; t < tiles.length; t++) {
      var tile = tiles[t];
      if (tile.id === "all") { continue; }
      var of = apps.filter(function (a) { return tileOf(a) === tile; });
      if (of.length) { groups.push({ id: tile.id, label: tile.label, apps: of }); }
    }
    /* the desktop's own applications, which belong to no shelf of the site */
    var sys = apps.filter(function (a) { return !tileOf(a); });
    if (sys.length) { groups.push({ id: "system", label: "System", apps: sys }); }
    /* every app files under exactly one section, so the section that holds
       all of them holds none of them by that rule; it is the browse-the-lot
       row and it is built from the list rather than from the filing */
    groups.push({ id: "all", label: "Everything",
                  apps: apps.slice().sort(function (a, b) { return a.title.localeCompare(b.title); }) });
    if (!groups.length) { return; }
    var want = read(K_GROUP, "");
    group = groups.some(function (g) { return g.id === want; }) ? want : groups[0].id;
    groupsEl.innerHTML = groups.map(function (g) {
      return '<button class="os-g' + (g.id === group ? " on" : "") + '" type="button" data-g="' +
        g.id + '">' + esc(g.label) + "<i>" + g.apps.length + "</i></button>";
    }).join("");
  }

  function groupAt(id) {
    for (var i = 0; i < groups.length; i++) { if (groups[i].id === id) { return groups[i]; } }
    return groups[0];
  }

  /* Browsing is a panel of the section's apps, each an icon and a name, the
     way a Start menu shows them. Searching is a list with the line that says
     what the thing is, because that is what tells two near matches apart.
     Both carry the pin that puts an app on the desktop. */
  function pinHtml(i, on) {
    return '<button class="os-pin' + (on ? " on" : "") + '" type="button" data-p="' + i +
      '" title="' + (on ? "Take off the desktop" : "Put on the desktop") + '" aria-label="' +
      (on ? "Take off the desktop" : "Put on the desktop") + '">' + icon("grid", 13) + "</button>";
  }
  function tileHtml(a, i, on) {
    return '<div class="os-rw' + (on ? " pinned" : "") +
      '"><button class="os-row" type="button" data-i="' + i +
      '" title="' + esc(a.desc || "") + '">' + appIcon(a, 22) + "<b>" + esc(a.title) + "</b>" +
      "</button>" + pinHtml(i, on) + "</div>";
  }
  function rowHtml(a, i, on) {
    return '<div class="os-rw' + (on ? " pinned" : "") +
      '"><button class="os-row" type="button" data-i="' + i + '">' +
      appIcon(a, 17) + '<span><b>' + esc(a.title) + '</b><i>' + esc(a.desc || "") + '</i></span>' +
      "</button>" + pinHtml(i, on) + "</div>";
  }

  /* the palette's own three tiers, shortened: the title starts with what you
     typed, a word in it does, or the letters appear in order */
  function score(q, text) {
    var t = text.toLowerCase(), i = t.indexOf(q);
    if (i === 0) { return 1000; }
    if (i > 0) { return (t[i - 1] === " " || t[i - 1] === "-" ? 700 : 380) - i; }
    var qi = 0, gap = 0, last = -1;
    for (var k = 0; k < t.length && qi < q.length; k++) {
      if (t[k] === q[qi]) { if (last >= 0) { gap += k - last - 1; } last = k; qi++; }
    }
    return qi < q.length ? -1 : Math.max(1, 220 - gap * 4);
  }
  function hit(q, a) {
    return Math.max(score(q, a.title), score(q, (a.tags || []).join(" ")) - 300,
                    score(q, a.desc || "") - 500);
  }

  function paintList() {
    var q = lin.value.trim().toLowerCase();
    var on = iconSet();
    launcher.classList.toggle("searching", !!q);
    if (q) {
      lrows = apps.map(function (a) { return { a: a, s: hit(q, a) }; })
        .filter(function (r) { return r.s > 0; })
        .sort(function (x, y) { return y.s - x.s || x.a.title.length - y.a.title.length; })
        .map(function (r) { return r.a; });
    } else {
      var g = groupAt(group);
      lrows = g ? g.apps : [];
    }
    llist.classList.toggle("grid", !q);
    var draw = q ? rowHtml : tileHtml;
    llist.innerHTML = lrows.map(function (a, i) { return draw(a, i, !!on[a.url]); }).join("");
    lcount.textContent = String(lrows.length);
    lempty.hidden = lrows.length > 0;
    lsel = lrows.length ? 0 : -1;
    paintSel();
    llist.scrollTop = 0;
  }

  function paintGroups() {
    var els = groupsEl.querySelectorAll(".os-g");
    for (var i = 0; i < els.length; i++) {
      els[i].classList.toggle("on", els[i].getAttribute("data-g") === group);
    }
  }
  function setGroup(id) {
    group = id;
    save(K_GROUP, id);
    paintGroups();
    if (!lin.value.trim()) { paintList(); }
  }
  function stepGroup(dir) {
    var i = 0;
    for (var k = 0; k < groups.length; k++) { if (groups[k].id === group) { i = k; } }
    setGroup(groups[(i + dir + groups.length) % groups.length].id);
  }

  function paintSel() {
    var rows = llist.querySelectorAll(".os-row");
    for (var i = 0; i < rows.length; i++) { rows[i].classList.toggle("on", i === lsel); }
    if (rows[lsel]) { rows[lsel].scrollIntoView({ block: "nearest" }); }
  }
  /* how many tiles fit across, so up and down move a row rather than one */
  function cols() {
    var rw = llist.querySelectorAll(".os-rw");
    if (!llist.classList.contains("grid") || rw.length < 2) { return 1; }
    var top = rw[0].getBoundingClientRect().top, n = 0;
    for (var i = 0; i < rw.length; i++) {
      if (Math.abs(rw[i].getBoundingClientRect().top - top) > 4) { break; }
      n++;
    }
    return Math.max(1, n);
  }
  function step(dir) {
    if (!lrows.length) { return; }
    lsel = (lsel + dir + lrows.length) % lrows.length;
    paintSel();
  }
  function launch(i) {
    var a = lrows[i];
    if (!a) { return; }
    hideLauncher();
    remember(a.url);
    openApp(a);
  }

  function buildLauncher() {
    buildGroups();
    groupsEl.addEventListener("click", function (e) {
      var b = e.target.closest(".os-g");
      if (b) { lin.value = ""; setGroup(b.getAttribute("data-g")); }
    });
    llist.addEventListener("click", function (e) {
      var pin = e.target.closest(".os-pin");
      if (pin) {
        e.stopPropagation();
        toggleIcon(lrows[parseInt(pin.getAttribute("data-p"), 10)]);
        paintList();
        return;
      }
      var b = e.target.closest(".os-row");
      if (b) { launchedFrom = b; launch(parseInt(b.getAttribute("data-i"), 10)); }
    });
  }

  /* The navigator opens once, in one movement. Everything it is going to
     draw is built while it is still hidden, so there is no frame where an
     empty panel is on the screen being measured; the reveal and the movement
     start on the same frame; nothing is read back between the write and the
     paint; and the field takes the keyboard after the movement rather than
     during it, because focusing a field scrolls whatever holds it. */
  /* The navigator opens in one frame and closes in one frame. It used to
     fade, and a fading panel is a frame with the desktop's icons showing
     through it. Everything it is going to draw is built while it is still
     hidden, and the field takes the keyboard once it is on the screen. */
  function showLauncher() {
    if (!launcher.hidden) { return; }
    hideMenu();
    buildGroups();
    lin.value = "";
    paintList();
    launcher.style.opacity = "";
    launcher.querySelector(".os-panel").style.transform = "";
    launcher.hidden = false;
    try { lin.focus({ preventScroll: true }); } catch (e) { lin.focus(); }
  }
  function hideLauncher() {
    if (launcher.hidden) { return; }
    launcher.hidden = true;
    toShell();
  }

  function showMenu() {
    if (!menu.hidden) { return; }
    menu.style.opacity = ""; menu.style.transform = "";
    menu.hidden = false;
    paintMenu();
  }
  function hideMenu() {
    if (menu.hidden) { return; }
    menu.hidden = true;
  }
  /* The switches live in Settings now, which is an application. What is left
     here is what an application cannot do: restart the desktop, leave it, and
     lock it. */
  function paintMenu() {}

  /* ---------- the context menu ----------
     One component, drawn where the pointer is, in the site's material, with
     the same arrival as every other panel: out of the point you pressed.
     Every place an operating system offers one has one: a running app in the
     bar, a window's title bar, an icon on the desktop, and the desktop. */
  var ctx = null, ctxSel = 0, ctxItems = [];

  function hideCtx() {
    if (!ctx) { return; }
    var el = ctx;
    ctx = null;
    el.remove();
  }

  function showCtx(x, y, items) {
    hideCtx();
    ctxItems = items.filter(Boolean);
    ctxSel = -1;
    var el = document.createElement("div");
    el.className = "os-ctx";
    el.innerHTML = ctxItems.map(function (it, i) {
      if (it.head) {
        return '<div class="os-ctxh">' + appIcon(it.head, 15) + "<b>" + esc(it.head.title) + "</b></div>";
      }
      return it.sep ? '<hr class="os-ctx-sep">'
        : '<button class="os-ctxi" type="button" data-i="' + i + '">' + esc(it.label) + "</button>";
    }).join("");
    desk.appendChild(el);
    var r = el.getBoundingClientRect(), d = desk.getBoundingClientRect();
    var left = Math.min(x - d.left, d.width - r.width - 8);
    var top = Math.min(y - d.top, d.height - r.height - 8);
    el.style.left = Math.max(8, Math.round(left)) + "px";
    el.style.top = Math.max(8, Math.round(top)) + "px";
    ctx = el;
    ctxSel = -1;
    el.addEventListener("click", function (e) {
      var b = e.target.closest(".os-ctxi");
      if (!b) { return; }
      var it = ctxItems[parseInt(b.getAttribute("data-i"), 10)];
      hideCtx();
      if (it && it.run) { it.run(); }
    });
    toShell();
  }

  function ctxStep(dir) {
    if (!ctx) { return; }
    var bs = ctx.querySelectorAll(".os-ctxi");
    if (!bs.length) { return; }
    ctxSel = (ctxSel + dir + bs.length) % bs.length;
    for (var i = 0; i < bs.length; i++) { bs[i].classList.toggle("on", i === ctxSel); }
  }
  function ctxPick() {
    if (!ctx) { return; }
    var b = ctx.querySelectorAll(".os-ctxi")[ctxSel];
    if (b) { b.click(); }
  }

  function windowMenu(w) {
    var on = !!iconSet()[w.app.url];
    return [
      { head: w.app },
      { label: w.min ? "Restore" : "Minimise", run: function () { if (w.min) { focus(w); } else { minimise(w); } } },
      { label: w.max ? "Restore size" : "Maximise", run: function () { maximise(w); } },
      { sep: true },
      { label: on ? "Take off the desktop" : "Put on the desktop",
        run: function () { toggleIcon(w.app); } },
      { label: "Open in its own tab", run: function () { window.open(w.app.url, "_blank", "noopener"); } },
      { sep: true },
      { label: "Close", run: function () { close(w); } }
    ];
  }
  function iconMenu(app) {
    var n = selCount();
    if (n > 1) {
      var picked = Object.keys(iconSel);
      return [
        { label: "Open all " + n, run: function () {
            picked.forEach(function (u) { var a = appAt(u); if (a) { remember(u); openApp(a); } }); } },
        { sep: true },
        { label: "Take all " + n + " off the desktop", run: function () {
            picked.forEach(function (u) { var a = appAt(u); if (a) { toggleIcon(a); } });
            clearSel(); } }
      ];
    }
    return [
      { head: app },
      { label: "Open", run: function () { remember(app.url); openApp(app); } },
      { label: "Open in its own tab", run: function () { window.open(app.url, "_blank", "noopener"); } },
      { sep: true },
      { label: "Take off the desktop", run: function () { toggleIcon(app); } }
    ];
  }
  function closeAll() { while (open.length) { close(open[open.length - 1]); } }
  function deskMenu() {
    return [
      { label: "Apps", run: function () { showLauncher(); } },
      { label: "Tidy the icons", run: tidyIcons },
    ].concat(open.length ? [{ label: "Close all windows", run: closeAll }] : []).concat([
      { sep: true },
      { label: "Settings", run: function () { showMenu(); } }
    ]);
  }

  /* ---------- the radio, which is the desktop's music ----------

     The station plays in its own window like anything else; what is in the
     bar is a handle on it. The protocol is fixed and small: the radio's page
     says {os:"keepalive"} once, which is what makes it the one app the shell
     never stops when it is minimised, and posts {radio:"state", station,
     title, playing} whenever any of the three changes. The shell posts
     {radio:"toggle"}, {radio:"next"} and {radio:"prev"} back. Nothing else
     passes between them. */
  var radioOn = read(K_RADIO, true) !== false;
  var radio = null;              /* the window the radio is in */
  var radioState = { station: "", title: "", playing: false };

  /* The radio is in the bar from the moment the desktop is up, whether or
     not its window is open. Pressing play with no window starts one, put
     away and kept alive, so the music is the desktop's rather than a window
     you have to keep on the screen. */
  function paintRadio() {
    if (!radioEl) { return; }
    radioEl.hidden = !radioOn;
    if (radioEl.hidden) { return; }
    var name = radioState.station || "Radio";
    radioEl.querySelector(".os-rname b").textContent = name;
    radioEl.querySelector(".os-rname").title = radioState.title || name;
    var t = radioEl.querySelector('[data-r="toggle"]');
    t.innerHTML = icon(radioState.playing ? "pause" : "play", 14);
    t.setAttribute("aria-label", radioState.playing ? "Pause the radio" : "Play the radio");
  }
  function toRadio(m) {
    if (radio) { tell(radio, m); return; }
    /* no window yet: start one, out of the way, and hand the press on once
       the page has said it is there */
    var a = appAt("/radio/");
    if (!a) { say("The radio is not in this build."); return; }
    var w = openApp(a, null, true);
    if (!w) { return; }
    radio = w;
    pendingRadio = m;
    minimise(w);
  }
  var pendingRadio = null;

  /* ---------- what the desktop's own applications ask of it ----------

     Six of the site's pages are written to be windows and nothing else: a
     file browser, notes, an image viewer, a screenshot tool, a task manager
     and Settings. Three of them need a half of the shell that only the shell
     can have, because a frame cannot open another window, cannot see the
     windows around it and cannot paint the desktop. The contract is in
     docs/SAYEROS-APPS.md and this is its shell side, five messages wide.

     Nothing here is special cased to those six: any page in a window may ask,
     and the answers are the same. */

  /* 1. open. One app opening another on a file. The path rides on the hash,
     which is what those pages read, and an app already open is handed the
     new path and brought to the front rather than opened twice. */
  function openWith(app, path) {
    var a = appAt("/" + String(app || "").replace(/^\/|\/$/g, "") + "/");
    if (!a) { say("There is no app called <b>" + esc(String(app)) + "</b>."); return; }
    var hash = path ? "#" + encodeURI(String(path)) : "";
    var had = byUrl(a.url);
    if (had) {
      if (had.frame && hash) {
        try {
          var u = had.frame.contentWindow.location;
          if (u.hash !== hash) { u.hash = hash; }
        } catch (e) {}
      }
      focus(had);
      return;
    }
    remember(a.url);
    var w = openApp(a);
    if (w && w.frame && hash) { w.frame.src = a.url + "?os=1" + hash; }
  }

  /* 2. saved. A file appearing in Files with no sign that it happened is a
     file you have to go and look for. */
  function saidSaved(d) {
    var name = esc(String(d.name || d.path || "a file"));
    var where = d.folder ? " in <b>" + esc(String(d.folder)) + "</b>" : "";
    notify("Saved <b>" + name + "</b>" + where + ".");
  }

  /* 3. screenshot. A frame cannot paint the document around it, so this is
     entirely the shell's to draw, and the only way a browser will hand a page
     a picture of itself is to ask for the tab. That needs the visitor's
     permission and their gesture; the press inside the app is the gesture,
     and if the answer is no the app is told so in words rather than left
     waiting. */
  function shoot(w, d) {
    var target = d.target === "window" ? "window" : "desktop";
    var back = function (m) { tell(w, m); };
    var md = navigator.mediaDevices;
    if (!md || !md.getDisplayMedia) {
      back({ os: "screenshot", ok: false, target: target,
             error: "This browser will not hand a page a picture of itself." });
      return;
    }
    var box = null, title = "";
    if (target === "window") {
      var pick = null;
      for (var i = open.length - 1; i >= 0; i--) { if (!open[i].min) { pick = open[i]; break; } }
      if (pick === w) {
        for (var j = open.length - 1; j >= 0; j--) { if (!open[j].min && open[j] !== w) { pick = open[j]; break; } }
      }
      if (!pick) { back({ os: "screenshot", ok: false, target: target, error: "No window to photograph." }); return; }
      box = pick.el.getBoundingClientRect();
      title = pick.app.title;
    }
    grab(md, box, title, target, back);
  }

  /* The picture, two ways. The first is to ask the browser for the tab, which
     is the only way to get the real thing, pixel for pixel, and needs the
     visitor's permission. Where that is not on offer at all, the shell draws
     itself instead: the desktop and its chrome go through an SVG
     foreignObject with the site's own stylesheets inlined, and each window's
     frame hands up a picture of its own canvas to go in the hole, because a
     canvas is the one thing a frame can photograph about itself. A page that
     draws with elements rather than a canvas comes out as its own ground,
     which is honest, and it is said in the answer which way it went. */
  function grab(md, box, title, target, back) {
    md.getDisplayMedia({ video: { displaySurface: "browser" }, audio: false, preferCurrentTab: true })
      .then(function (stream) {
        var v = document.createElement("video");
        v.srcObject = stream;
        v.muted = true;
        return v.play().then(function () { return new Promise(function (go) { setTimeout(function () { go(v); }, 120); }); });
      })
      .then(function (v) {
        var sw = v.videoWidth, sh = v.videoHeight;
        var scale = sw / Math.max(1, window.innerWidth);
        var cx = 0, cy = 0, cw = sw, ch = sh;
        if (box) {
          cx = Math.max(0, Math.round(box.left * scale));
          cy = Math.max(0, Math.round(box.top * scale));
          cw = Math.min(sw - cx, Math.round(box.width * scale));
          ch = Math.min(sh - cy, Math.round(box.height * scale));
        }
        var c = document.createElement("canvas");
        c.width = Math.max(1, cw); c.height = Math.max(1, ch);
        c.getContext("2d").drawImage(v, cx, cy, cw, ch, 0, 0, c.width, c.height);
        v.srcObject.getTracks().forEach(function (t) { t.stop(); });
        var url = c.toDataURL("image/png");
        back({ os: "screenshot", ok: true, dataUrl: url, width: c.width, height: c.height,
               target: target, title: title });
      })
      .catch(function () {
        /* Refused, or not on offer at all. The shell draws itself instead,
           and there is no question of privacy in that: it is a picture of the
           page the visitor is already looking at, drawn out of that page,
           rather than a capture of a screen that might have anything on it. */
        drawSelf(box, title, target, back);
      });
  }

  function sheetText() {
    var out = "";
    for (var i = 0; i < document.styleSheets.length; i++) {
      var sh = document.styleSheets[i];
      try {
        for (var j = 0; j < sh.cssRules.length; j++) { out += sh.cssRules[j].cssText + "\n"; }
      } catch (e) {}
    }
    return out;
  }

  function drawSelf(box, title, target, back) {
    var r = desk.getBoundingClientRect();
    var W = Math.max(1, Math.round(r.width)), H = Math.max(1, Math.round(r.height));
    var clone = desk.cloneNode(true);
    /* each window's own picture, taken by the frame that owns it */
    var frames = clone.querySelectorAll(".os-body iframe");
    var live = desk.querySelectorAll(".os-body iframe");
    for (var i = 0; i < frames.length; i++) {
      var img = document.createElement("div");
      img.setAttribute("style", "position:absolute;inset:0;background:#0b0b0d");
      try {
        var c = live[i].contentDocument.querySelector("canvas");
        if (c) {
          var pic = document.createElement("img");
          pic.setAttribute("src", c.toDataURL("image/png"));
          pic.setAttribute("style", "position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#0b0b0d");
          img = pic;
        }
      } catch (e) {}
      frames[i].parentNode.replaceChild(img, frames[i]);
    }
    /* Serialised as XML, not as HTML: an SVG image is parsed by the XML
       parser and one unclosed tag in the markup is a picture that never
       loads. The stylesheets ride inside a CDATA section for the same
       reason, and the icon set is copied in because a use href points at a
       symbol in a document this picture cannot see. */
    var wrap = document.createElement("div");
    wrap.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
    wrap.setAttribute("style", "width:" + W + "px;height:" + H + "px;background:#000");
    var st = document.createElement("style");
    st.textContent = "/*<![CDATA[*/" + sheetText() + "/*]]>*/";
    wrap.appendChild(st);
    var sprite = document.querySelector("body > svg[aria-hidden], body > div[aria-hidden] > svg");
    if (sprite) { wrap.appendChild(sprite.cloneNode(true)); }
    wrap.appendChild(clone);
    var body;
    try { body = new XMLSerializer().serializeToString(wrap); }
    catch (e) { back({ os: "screenshot", ok: false, target: target, error: "The desktop could not be written down." }); return; }
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '">' +
      '<foreignObject width="100%" height="100%">' + body + "</foreignObject></svg>";
    var im = new Image();
    im.onload = function () {
      var cv = document.createElement("canvas");
      var cx = 0, cy = 0, cw = W, ch = H;
      if (box) {
        cx = Math.max(0, Math.round(box.left - r.left)); cy = Math.max(0, Math.round(box.top - r.top));
        cw = Math.min(W - cx, Math.round(box.width)); ch = Math.min(H - cy, Math.round(box.height));
      }
      cv.width = Math.max(1, cw); cv.height = Math.max(1, ch);
      var g = cv.getContext("2d");
      g.fillStyle = "#000";
      g.fillRect(0, 0, cv.width, cv.height);
      g.drawImage(im, cx, cy, cw, ch, 0, 0, cv.width, cv.height);
      back({ os: "screenshot", ok: true, dataUrl: cv.toDataURL("image/png"),
             width: cv.width, height: cv.height, target: target, title: title, drawn: true });
    };
    im.onerror = function () {
      back({ os: "screenshot", ok: false, target: target,
             error: "The picture could not be drawn in this browser." });
    };
    im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  /* 4. tasks. What is running, at what rate, and the two things a task
     manager is for. The rate is honest: OSFrame.served counts the animation
     frames a frame has actually been given, and this is two readings a second
     apart rather than a guess. */
  function fpsOf(w) {
    var f = null;
    try { f = w.frame && w.frame.contentWindow && w.frame.contentWindow.OSFrame; } catch (e) { f = null; }
    if (!f) { w.fpsWas = 0; w.fpsAt = 0; return 0; }
    var n = f.served, t = now();
    if (w.fpsAt && t > w.fpsAt) { w.fps = Math.max(0, Math.round((n - w.fpsWas) / ((t - w.fpsAt) / 1000))); }
    w.fpsWas = n; w.fpsAt = t;
    return w.fps;
  }
  function taskList() {
    return open.map(function (w) {
      var r = { id: w.id, app: w.app.url, title: w.app.title,
                minimised: !!w.min, loaded: !!w.frame, fps: w.min ? 0 : fpsOf(w) };
      try {
        var p = w.frame && w.frame.contentWindow && w.frame.contentWindow.location.pathname;
        if (p && p !== w.app.url) { r.path = p; }
      } catch (e) {}
      return r;
    });
  }
  function byId(id) {
    for (var i = 0; i < open.length; i++) { if (open[i].id === id) { return open[i]; } }
    return null;
  }

  /* 5. settings. Settings is an app now, so the switches that were in the
     hamburger are read and written through this rather than drawn there. One
     key per switch, each named after the store it already lives in, and every
     answer is the whole truth rather than the change that was asked for. */
  function settingValues() {
    return {
      sound: window.Sfx ? !window.Sfx.muted() : true,
      shellSfx: !!sfxOn,
      anim: !!animOn,
      barLabels: namesOn ? "both" : "icon",
      iconSize: iconSize,
      radio: radioOn
    };
  }
  function settingSet(k, v) {
    if (k === "sound") { if (window.Sfx) { window.Sfx.mute(!v); } return "Sound " + (v ? "on" : "off") + "."; }
    if (k === "shellSfx") { sfxOn = !!v; save(K_SFX, sfxOn); return "Shell sounds " + (v ? "on" : "off") + "."; }
    if (k === "anim") {
      animOn = !!v; save(K_ANIM, animOn); desk.classList.toggle("still", !animOn);
      return "Animation " + (v ? "on" : "off") + ".";
    }
    if (k === "barLabels") {
      namesOn = v !== "icon"; save(K_NAMES, namesOn ? "both" : "icon");
      desk.classList.toggle("named", namesOn); paintTasks(); paintRadio();
      return namesOn ? "The bar shows names." : "The bar shows icons only.";
    }
    if (k === "iconSize") { setIconSize(v); return "Icons " + iconSize + "."; }
    if (k === "radio") {
      radioOn = !!v; save(K_RADIO, radioOn); paintRadio();
      return radioOn ? "The radio is in the bar." : "The radio is out of the bar.";
    }
    return "";
  }
  function settingDo(a) {
    if (a === "arrangeIcons") { tidyIcons(); return "The icons are in order."; }
    if (a === "resetLayout") {
      while (open.length) { close(open[0]); }
      try { localStorage.removeItem(K_GEOM); localStorage.removeItem(K_SESSION); } catch (e) {}
      return "Windows and their places cleared.";
    }
    if (a === "resetIcons") {
      try { localStorage.removeItem(K_ICONS); } catch (e) {}
      iconPos = null; paintIcons(); saveIcons();
      return "The desktop is back to the apps the site leads with.";
    }
    if (a === "resetAll") {
      while (open.length) { close(open[0]); }
      try {
        var kill = [];
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k && k.indexOf("sayer:os:") === 0) { kill.push(k); }
        }
        kill.forEach(function (k) { localStorage.removeItem(k); });
      } catch (e) {}
      return "Every setting the desktop keeps is cleared.";
    }
    return "";
  }

  /* ---------- what stays between visits ---------- */
  function saveSession() {
    save(K_SESSION, open.map(function (w) {
      return { url: w.app.url, x: Math.round(w.x), y: Math.round(w.y),
               w: Math.round(w.w), h: Math.round(w.h),
               min: w.min, max: w.max, prev: w.prev };
    }));
  }

  function restoreSession() {
    var s = read(K_SESSION, []);
    if (!s || !s.length) { return; }
    for (var i = 0; i < s.length; i++) {
      var app = appAt(s[i].url);
      if (!app) { continue; }
      var w = openApp(app, s[i].max ? null : { x: s[i].x, y: s[i].y, w: s[i].w, h: s[i].h }, true);
      if (!w) { continue; }
      w.prev = s[i].prev || null;
      if (s[i].max) { maximise(w, true, true); }
      /* A window that was minimised when the tab closed has no state left to
         keep: the page went with the tab. So it comes back the way it went,
         a slot in the bar with nothing loaded behind it, and this boot pays
         for the windows that are actually on screen. */
      if (s[i].min) { minimise(w); dropFrame(w); }
    }
  }

  /* what the browser is still carrying from a build that had more pages in
     it than this one does */
  function prune() {
    var ok = {};
    apps.forEach(function (a) { ok[a.url] = 1; });
    var r = recents();
    var r2 = r.filter(function (u) { return ok[u]; });
    if (r2.length !== r.length) { save(K_RECENT, r2); }
    var p = read(K_ICONS, null);
    if (p && typeof p === "object" && p.length === undefined) {
      var np = {}, cut = false;
      for (var u in p) { if (ok[u]) { np[u] = p[u]; } else { cut = true; } }
      if (cut) { save(K_ICONS, np); }
    } else if (p && p.length !== undefined) {
      var l2 = p.filter(function (u) { return ok[u]; });
      if (l2.length !== p.length) { save(K_ICONS, l2); }
    }
    var sess = read(K_SESSION, []);
    if (sess && sess.length) {
      var s2 = sess.filter(function (x) { return ok[x.url]; });
      if (s2.length !== sess.length) { save(K_SESSION, s2); }
    }
  }

  function appAt(url) {
    for (var i = 0; i < apps.length; i++) { if (apps[i].url === url) { return apps[i]; } }
    return null;
  }

  /* What arrived since the last boot. The list is search.json, so this is
     the whole of what it takes for a page deployed today to announce itself:
     the urls seen last time, against the urls there are now. */
  function whatIsNew() {
    var seen = read(K_SEEN, null);
    var now = apps.map(function (a) { return a.url; });
    save(K_SEEN, now);
    if (!seen) { return; }              /* a first boot has no news */
    var was = {};
    seen.forEach(function (u) { was[u] = 1; });
    var fresh = apps.filter(function (a) { return !was[a.url]; });
    if (!fresh.length) { return; }
    say("<b>" + fresh.length + " new</b> since your last visit: " +
        fresh.slice(0, 3).map(function (a) { return esc(a.title); }).join(", ") +
        (fresh.length > 3 ? " and " + (fresh.length - 3) + " more" : ""), 7000);
  }

  /* ---------- power ----------
     Three things a desktop can do to itself. Restart reloads the page, and
     the session comes back because the session is written down. Shut down
     closes everything and leaves for the site, which is the way out that is
     not the browser's back button. Lock is a black screen with the time on
     it, which any key lifts: it is the desktop being a desktop rather than
     any kind of security. */
  function restart() { saveSession(); location.reload(); }
  function shutDown() {
    saveSession();
    while (open.length) { close(open[0]); }
    (reduced ? still : move.bind(null, FAST))(function (k) { desk.style.opacity = String(1 - k); })
      .then(function () { location.href = "/"; });
  }
  var locked = false;
  function lock(on) {
    if (on === locked) { return; }
    locked = on;
    lockEl.hidden = !on;
    if (!on) { toShell(); return; }
    lockTick();
    (reduced ? still : move.bind(null, MED))(function (k) { lockEl.style.opacity = String(k); })
      .then(function () { lockEl.style.opacity = ""; });
    try { lockEl.focus(); } catch (e) {}
  }
  function lockTick() {
    if (!lockClock) { return; }
    var d = new Date();
    lockClock.textContent = String(d.getHours()).padStart(2, "0") + ":" +
                            String(d.getMinutes()).padStart(2, "0");
  }

  /* ---------- alt and tab ----------
     The order is most recently used, which is the only order that makes one
     press mean "the thing I was just in". The list shows while alt is held
     and the pick lands when it is let go. A window manager underneath this
     one may take the key before the page ever sees it; nothing here can help
     that, and ctrl alt space still comes back to the shell. */
  var mru = [], swOpen = false, swSel = 0;
  function touchMru(w) {
    var i = mru.indexOf(w);
    if (i >= 0) { mru.splice(i, 1); }
    mru.unshift(w);
  }
  function swList() {
    var out = mru.filter(function (w) { return open.indexOf(w) >= 0; });
    open.forEach(function (w) { if (out.indexOf(w) < 0) { out.push(w); } });
    return out;
  }
  function swShow(step) {
    var list = swList();
    if (list.length < 2) { return; }
    if (!swOpen) { swOpen = true; swSel = 0; }
    swSel = (swSel + step + list.length) % list.length;
    switchEl.hidden = false;
    switchEl.innerHTML = list.map(function (w, i) {
      return '<div class="os-sw' + (i === swSel ? " on" : "") + '">' + appIcon(w.app, 26) +
             "<b>" + esc(w.app.title) + "</b></div>";
    }).join("");
  }
  function swPick() {
    if (!swOpen) { return; }
    var list = swList();
    swOpen = false;
    switchEl.hidden = true;
    var w = list[swSel];
    if (w) { focus(w); }
  }

  /* the four the shell answers itself, whether they were pressed out here or
     inside a window */
  function shellKeyDown(k, e) {
    if (locked) { if (e && e.preventDefault) { e.preventDefault(); } lock(false); return true; }
    if (k.altKey && k.key === "Tab") {
      if (e && e.preventDefault) { e.preventDefault(); }
      swShow(k.shiftKey ? -1 : 1);
      return true;
    }
    if (k.key === "Meta" || k.key === "OS") { metaDown = true; metaAlone = true; return true; }
    if (k.metaKey && /^Arrow(Left|Right|Up|Down)$/.test(k.key)) {
      metaAlone = false;
      var w = active;
      if (!w) { return true; }
      if (e && e.preventDefault) { e.preventDefault(); }
      if (k.key === "ArrowLeft") { snapTo(w, "left"); }
      else if (k.key === "ArrowRight") { snapTo(w, "right"); }
      else if (k.key === "ArrowUp") { maximise(w, true); }
      else if (w.max) { maximise(w, false); } else { minimise(w); }
      return true;
    }
    if (metaDown) { metaAlone = false; }
    return false;
  }
  function shellKeyUp(k) {
    if (k.key === "Alt") { swPick(); return; }
    if (k.key === "Meta" || k.key === "OS") {
      var alone = metaAlone;
      metaDown = false; metaAlone = false;
      if (alone) { if (launcher.hidden) { showLauncher(); } else { hideLauncher(); } }
    }
  }

  /* ---------- the phone ---------- */
  function isPhone() { return document.documentElement.classList.contains("os-phone"); }

  function buildPlain() {
    var html = '<p class="os-quiet">No desktop on a phone. The same apps, as links.</p>';
    var shelves = tiles.filter(function (x) { return x.id !== "all"; })
      .concat([{ id: "system", label: "System" }]);
    for (var t = 0; t < shelves.length; t++) {
      var tile = shelves[t];
      var of = apps.filter(function (a) {
        var f = tileOf(a);
        return tile.id === "system" ? !f : f === tile;
      });
      if (!of.length) { continue; }
      html += "<h2>" + esc(tile.label) + "</h2><div class=\"os-grid\">" +
        of.map(function (a) {
          return '<a href="' + esc(a.url) + '">' + appIcon(a, 17) + "<b>" + esc(a.title) + "</b></a>";
        }).join("") + "</div>";
    }
    plain.innerHTML = html;
    plain.hidden = false;
  }

  /* ---------- boot ---------- */
  function boot() {
    desk = $("osDesk"); wins = $("osWins"); tasks = $("osTasks");
    snapEl = $("osSnap"); launcher = $("osLauncher");
    groupsEl = $("osGroups"); iconsEl = $("osIcons");
    lin = $("osIn"); llist = $("osList"); lcount = $("osCount"); lempty = $("osEmptyList");
    menu = $("osMenu"); toast = $("osToast"); empty = $("osIdle"); clockEl = $("osClock");
    radioEl = $("osRadio");
    notesEl = $("osNotes"); notesList = $("osNotesList");
    switchEl = $("osSwitch"); lockEl = $("osLock"); lockClock = $("osLockClock");
    plain = $("osPlain");

    Promise.all([
      fetch("/search.json").then(function (r) { return r.json(); }).catch(function () { return []; }),
      fetch("/tiles.json").then(function (r) { return r.json(); }).catch(function () { return []; }),
      fetch("/assets/img/pages.svg").then(function (r) { return r.text(); }).catch(function () { return ""; })
    ]).then(function (got) {
      if (got[2]) {
        var host = document.createElement("div");
        host.style.display = "none";
        host.setAttribute("aria-hidden", "true");
        host.innerHTML = got[2];
        document.body.appendChild(host);
      }
      /* Games and tools are apps. The index pages are not: /games/ inside a
         window is a list of links out of the window, and one of them is this
         page. search.json marks them kind "site", so this one line is the
         whole of that fix at the list end.

         `app` is the way back in for the three that are neither: the two
         mixes and the ASMR library. A page with a transport, a waveform and
         three hours of audio behind it is what a desktop wants a window for,
         and without this the shell has no way to reach one: a link to it from
         inside a window answers "that link is not an app". */
      apps = (got[0] || []).filter(function (a) {
        return (a.kind === "games" || a.kind === "tools" || a.app) && a.url !== "/sayer/";
      });
      tiles = got[1] || [];
      if (!apps.length) {
        say("The application list did not load. Reload the page.", 9000);
        return;
      }
      if (isPhone()) { buildPlain(); return; }
      run();
    });
  }

  function run() {
    desk.classList.toggle("still", !animOn);
    desk.classList.toggle("named", namesOn);
    desk.classList.add("ic-" + iconSize);
    paintRadio();
    prune();
    seedIcons();
    buildLauncher();
    paintIcons();
    wireIcons();
    paintTasks();

    /* fullscreen through the site's own path, so a maximised window fills
       the screen the way a game does on its own page. The button it makes
       lives under the stage; this desktop has a bar of its own. */
    if (window.Shell) {
      full = window.Shell.fullscreen(desk, { hotkey: false });
      if (full && full.button) { full.button.remove(); }
    }
    /* F is fullscreen for the window in front, or the desktop when there is
       none; Escape and the pill at the top edge come back out. Keys typed
       into a window go to its page, so this is the shell's F only. */
    document.addEventListener("keydown", function (e) {
      var t = e.target;
      if (e.ctrlKey || e.metaKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) { return; }
      if (e.key === "Escape" && fsWin) { e.preventDefault(); fullWin(fsWin, false); return; }
      if (e.key !== "f" && e.key !== "F") { return; }
      e.preventDefault();
      if (active && !active.min) { fullWin(active); } else if (full) { full.toggle(); }
    });
    desk.addEventListener("click", function (e) {
      if (fsWin && e.target.closest && e.target.closest(".os-fsx button")) { fullWin(fsWin, false); }
    });

    restoreSession();
    bootIn();
    whatIsNew();
    paintEmpty();

    /* a deep link opens with that app up: /sayer/#app=fractals */
    fromHash();
    window.addEventListener("hashchange", fromHash);

    clock();
    setInterval(function () { clock(); lockTick(); }, 20000);

    /* the shell's keys, which reach here only when no window has the
       keyboard. A window that has it gets everything, ctrl K included. */
    desk.addEventListener("keydown", function (e) {
      if (ctx) {
        if (e.key === "ArrowDown") { e.preventDefault(); ctxStep(1); }
        else if (e.key === "ArrowUp") { e.preventDefault(); ctxStep(-1); }
        else if (e.key === "Enter") { e.preventDefault(); ctxPick(); }
        else if (e.key === "Escape") { e.preventDefault(); hideCtx(); }
        return;
      }
      /* Escape closes the navigator from anywhere in the shell, not only
         from inside its own search field: it is open over everything, so it
         is what Escape is about wherever the focus happens to be. */
      if (!launcher.hidden) {
        if (e.key === "Escape" && e.target !== lin) { e.preventDefault(); hideLauncher(); }
        return;                                /* the field below owns the rest */
      }
      /* an icon you picked, taken off the desktop */
      if ((e.key === "Delete" || e.key === "Backspace") && selCount()) {
        e.preventDefault();
        var picked = Object.keys(iconSel);
        iconSel = {};
        picked.forEach(function (u) { var a = appAt(u); if (a) { toggleIcon(a); } });
        return;
      }
      /* what is picked on the desktop, opened */
      if (e.key === "Enter" && selCount() && (e.target === desk || e.target === wins)) {
        e.preventDefault();
        Object.keys(iconSel).forEach(function (u) {
          var a = appAt(u);
          if (a) { launchedFrom = iconsEl.querySelector('.os-icon[data-u="' + u + '"]'); remember(u); openApp(a); }
        });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault(); e.stopPropagation(); showLauncher(); return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) { return; }
      if (e.key === "Escape") { hideMenu(); hideNotes(); return; }
      /* [ and ] walk to the previous and next page in site.js, which from a
         desktop means walking off it. The shell keeps them. */
      if (e.key === "[" || e.key === "]") { e.stopPropagation(); return; }
      /* a bar button has its own use for a key, so the bare shortcut only
         counts with the desktop itself focused */
      if (e.target !== desk && e.target !== wins) { return; }
      if (e.key === "/") { e.preventDefault(); showLauncher(); }
    });

    /* The keys the desktop keeps for itself, wherever the focus is. A key
       pressed inside a window is heard by that window's document and by
       nothing above it, so os-frame.js catches these four and hands them up;
       both paths land here. */
    window.addEventListener("keydown", function (e) { shellKeyDown(e, e); }, true);
    window.addEventListener("keyup", function (e) { shellKeyUp(e); }, true);
    window.addEventListener("blur", function () { swOpen = false; switchEl.hidden = true; metaDown = false; });

    lin.addEventListener("input", paintList);
    lin.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") { e.preventDefault(); step(cols()); }
      else if (e.key === "ArrowUp") { e.preventDefault(); step(-cols()); }
      else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      else if (e.key === "Tab") { e.preventDefault(); stepGroup(e.shiftKey ? -1 : 1); }
      else if (e.key === "Enter") { e.preventDefault(); launch(lsel); }
      else if (e.key === "Escape") {
        e.preventDefault();
        /* typing is a mode: the first escape leaves it, the second closes */
        if (lin.value) { lin.value = ""; paintList(); } else { hideLauncher(); }
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault(); e.stopPropagation(); hideLauncher();
      }
    });
    launcher.addEventListener("pointerdown", function (e) {
      if (e.target === launcher) { hideLauncher(); }
    });

    $("osLaunchBtn").addEventListener("click", function () {
      if (launcher.hidden) { showLauncher(); } else { hideLauncher(); }
    });
    /* The navigator stops at the bar rather than covering it, so the bar
       still works while it is open. Anything pressed there is a decision
       about a window or about the shell, and either way it is an answer to
       the question the navigator was asking, so the navigator goes. The
       Apps button is its own toggle and handles itself. */
    $("osBar").addEventListener("pointerdown", function (e) {
      if (e.target.closest("#osLaunchBtn")) { return; }
      hideLauncher();
    }, true);
    /* The site's own fullscreen, on the desktop rather than on a stage. It
       used to maximise the focused window on the way, which conflated two
       different things: this one is about the browser's chrome, maximise is
       about a window's size inside the desktop. */
    $("osFs").addEventListener("click", function () {
      if (full) { full.toggle(); }
    });
    $("osSet").addEventListener("click", function (e) {
      e.stopPropagation();
      if (menu.hidden) { showMenu(); } else { hideMenu(); }
    });
    desk.addEventListener("pointerdown", function (e) {
      if (!menu.hidden && !menu.contains(e.target) &&
          !e.target.closest("#osSet") && !e.target.closest("#osHome")) { hideMenu(); }
      if (!notesList.hidden && !notesList.contains(e.target) && !e.target.closest("#osNotes")) { hideNotes(); }
      if (ctx && !ctx.contains(e.target)) { hideCtx(); }
      if (pop && !e.target.closest(".os-pop") && !e.target.closest(".os-tt")) { closePop(); }
      var inf = e.target.closest(".os-win");
      for (var i = 0; i < open.length; i++) {
        var p = open[i].el.querySelector(".os-info");
        if (!p.hidden && (inf !== open[i].el || (!p.contains(e.target) &&
            !e.target.closest('[data-a="info"]')))) { showNote(open[i], false); }
      }
    }, true);
    /* the desktop's own menu, and no browser menu anywhere the shell has one
       of its own */
    desk.addEventListener("contextmenu", function (e) {
      if (e.target.closest(".os-launcher, .os-menu, .os-ctx, .os-body")) { return; }
      if (!e.defaultPrevented) { e.preventDefault(); }
    });

    tasks.addEventListener("click", function (e) {
      if (e.target.closest("[data-closeall]")) { e.stopPropagation(); closeAll(); }
    }, true);
    tasks.addEventListener("contextmenu", function (e) {
      var b = e.target.closest(".os-task");
      if (!b) { return; }
      e.preventDefault();
      var w = open[parseInt(b.getAttribute("data-i"), 10)];
      if (w) { showCtx(e.clientX, e.clientY, windowMenu(w)); }
    });
    iconsEl.addEventListener("contextmenu", function (e) {
      var b = e.target.closest(".os-icon");
      if (!b) { return; }
      e.preventDefault();
      var a = appAt(b.getAttribute("data-u"));
      if (!a) { return; }
      if (!iconSel[a.url]) { iconSel = {}; iconSel[a.url] = 1; }
      paintIconSel();
      showCtx(e.clientX, e.clientY, iconMenu(a));
    });
    wins.addEventListener("contextmenu", function (e) {
      if (e.target !== wins && e.target !== iconsEl) { return; }
      e.preventDefault();
      showCtx(e.clientX, e.clientY, deskMenu());
    });
    radioEl.addEventListener("click", function (e) {
      var b = e.target.closest(".os-rb");
      if (!b) { return; }
      var a = b.getAttribute("data-r");
      if (a === "show") {
        if (radio) { focus(radio); }
        else { var ra = appAt("/radio/"); if (ra) { remember(ra.url); openApp(ra); } }
      } else { toRadio({ radio: a }); }
    });
    tasks.addEventListener("click", function (e) {
      var b = e.target.closest(".os-task");
      if (!b) { return; }
      var w = open[parseInt(b.getAttribute("data-i"), 10)];
      if (!w) { return; }
      if (w === active && !w.min) { minimise(w); } else { focus(w); }
    });

    $("osSettings").addEventListener("click", function () {
      hideMenu();
      var a = appAt("/settings/");
      if (a) { launchedFrom = $("osSet"); remember(a.url); openApp(a); }
      else { say("Settings is not in this build."); }
    });
    $("osRestart").addEventListener("click", function () { hideMenu(); restart(); });
    $("osOff").addEventListener("click", function () { hideMenu(); shutDown(); });
    $("osLockBtn").addEventListener("click", function () { hideMenu(); lock(true); });
    $("osHome").addEventListener("click", function (e) {
      e.stopPropagation();
      if (menu.hidden) { showMenu(); } else { hideMenu(); }
    });
    notesEl.addEventListener("click", function (e) { e.stopPropagation(); showNotes(); });
    lockEl.addEventListener("pointerdown", function () { lock(false); });

    /* ---------- a box drawn on the desktop ----------
       Press on the black and drag, and what the rectangle covers is picked,
       the way it is on his own desktop. Nothing anywhere in the shell selects
       text any more (sayer.css), so this is the only thing a drag out here
       can mean. */
    wins.addEventListener("pointerdown", function (e) {
      if (e.target !== wins && e.target !== iconsEl) { return; }
      if (e.button !== 0) { return; }
      toShell();
      if (!e.ctrlKey && !e.metaKey) { clearSel(); }
      var host = wins.getBoundingClientRect();
      band = { x0: e.clientX - host.left, y0: e.clientY - host.top, host: host,
               keep: e.ctrlKey || e.metaKey ? Object.keys(iconSel) : [],
               pid: e.pointerId, moved: 0, el: null };
      try { wins.setPointerCapture(e.pointerId); } catch (err) {}
    });
    wins.addEventListener("pointermove", function (e) {
      if (!band) { return; }
      band.moved++;
      if (band.moved < 3) { return; }
      if (!band.el) {
        band.el = document.createElement("div");
        band.el.className = "os-band";
        wins.appendChild(band.el);
      }
      var x = e.clientX - band.host.left, y = e.clientY - band.host.top;
      var l = Math.min(x, band.x0), t = Math.min(y, band.y0);
      var wd = Math.abs(x - band.x0), ht = Math.abs(y - band.y0);
      band.el.style.left = Math.round(l) + "px";
      band.el.style.top = Math.round(t) + "px";
      band.el.style.width = Math.round(wd) + "px";
      band.el.style.height = Math.round(ht) + "px";
      var box = { l: l, t: t, r: l + wd, b: t + ht };
      iconSel = {};
      band.keep.forEach(function (u) { iconSel[u] = 1; });
      var els = iconsEl.querySelectorAll(".os-icon");
      for (var i = 0; i < els.length; i++) {
        var r = els[i].getBoundingClientRect();
        var il = r.left - band.host.left, it = r.top - band.host.top;
        if (il < box.r && il + r.width > box.l && it < box.b && it + r.height > box.t) {
          iconSel[els[i].getAttribute("data-u")] = 1;
        }
      }
      paintIconSel();
    });
    var endBand = function () {
      if (!band) { return; }
      try { wins.releasePointerCapture(band.pid); } catch (err) {}
      if (band.el) { band.el.remove(); }
      band = null;
    };
    wins.addEventListener("pointerup", endBand);
    wins.addEventListener("pointercancel", endBand);

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);

    /* the desktop changes size on fullscreen and on a window resize; a
       maximised window follows it and the rest are pulled back into view */
    var relayout = function () {
      for (var i = 0; i < open.length; i++) {
        clamp(open[i]);
        apply(open[i]);
        fitStats(open[i]);
      }
    };
    if (window.ResizeObserver) {
      new ResizeObserver(function () { relayout(); paintIcons(); }).observe(wins);
    }
    window.addEventListener("resize", relayout);

    window.addEventListener("message", onMessage);
    window.addEventListener("beforeunload", saveSession);

    toShell();
  }

  /* the cold open: the bar rises into place from off the bottom of the
     screen, which is where it came from. Nothing else moves, because
     nothing else has anywhere to move from. It plays with animations
     turned off, since it is the shell saying it is here. */
  function bootIn() {
    var bar = $("osBar");
    if (reduced) { return; }
    bar.style.opacity = "0";
    move(SLOW, function (k) {
      bar.style.opacity = String(k);
      bar.style.transform = "translateY(" + ((1 - k) * 16).toFixed(1) + "px)";
    }).then(function () { bar.style.opacity = ""; bar.style.transform = ""; });
  }

  function fromHash() {
    var m = /(?:^|[#&])app=([a-z0-9-]+)/i.exec(location.hash || "");
    if (!m) { return; }
    var app = appAt("/" + m[1].toLowerCase() + "/");
    if (app) { remember(app.url); openApp(app); }
    else { say("No app called <b>" + esc(m[1]) + "</b>."); }
  }

  /* every message a window sends: what its chrome should say, once the page
     is up and again whenever it changes, a click the shell could not see,
     and the escape hatch */
  function onMessage(e) {
    if (e.origin !== location.origin) { return; }
    var d = e.data;
    if (!d || typeof d !== "object") { return; }
    var w = byFrame(e.source);
    if (!w) { return; }
    if (d.radio === "state") {
      radio = w;
      w.keep = true;
      radioState = { station: String(d.station || ""), title: String(d.title || ""),
                     playing: !!d.playing };
      paintRadio();
      return;
    }
    if (!d.os) { return; }
    if (d.os === "ready" || d.os === "chrome") {
      if (d.title) {
        var t = String(d.title).replace(/\s*·\s*sayer\s*$/i, "").trim();
        if (t) {
          w.el.querySelector(".os-tt > b").textContent = t;
          if (w.frame) { w.frame.title = t; }
        }
      }
      paintChrome(w, d);
      if (d.fit) { fitTo(w, d.fit); }
    } else if (d.os === "launcher") {
      /* the key was pressed inside a window, where the shell never sees it;
         the frame handed it up rather than opening the site's own palette */
      showLauncher();
    } else if (d.os === "nav") {
      /* a link inside a window that points at another app opens that app in
         its own window; a link at anything else on the site was already made
         inert in the frame, so nothing here can walk out of the desktop */
      var to = appAt(String(d.path || ""));
      if (to) { remember(to.url); openApp(to); }
      else { say("That link is not an app."); }
    } else if (d.os === "escape") {
      /* an Escape the page inside did not use: out of fullscreen */
      if (fsWin) { fullWin(fsWin, false); }
    } else if (d.os === "key") {
      if (d.d === "down") { shellKeyDown(d, null); } else { shellKeyUp(d); }
    } else if (d.os === "open") {
      openWith(d.app, d.path);
    } else if (d.os === "saved") {
      saidSaved(d);
    } else if (d.os === "screenshot") {
      shoot(w, d);
    } else if (d.os === "tasks") {
      tell(w, { os: "tasks", list: taskList() });
    } else if (d.os === "close") {
      var kill = byId(d.id);
      if (kill) { close(kill); }
    } else if (d.os === "raise") {
      var up = byId(d.id);
      if (up) { focus(up); }
    } else if (d.os === "settings") {
      var said = "";
      if (d.set) { for (var sk in d.set) { said = settingSet(sk, d.set[sk]) || said; } }
      if (d.do) { said = settingDo(d.do) || said; }
      paintMenu();
      tell(w, { os: "settings", values: settingValues(), said: said });
      if (said) { notify(said); }
    } else if (d.os === "keepalive") {
      /* this page asked to be left running: it is playing something, and a
         desktop that stops the music when you put the window away is not a
         desktop. It is never paused and never given back while minimised. */
      w.keep = true;
      if (w.app.url === "/radio/") {
        radio = w;
        paintRadio();
        if (pendingRadio) { var m = pendingRadio; pendingRadio = null; tell(w, m); }
      }
      clearTimeout(w.coldTimer);
    } else if (d.os === "focus") {
      focus(w, false);
    } else if (d.os === "shell") {
      toShell();
      say("Back in the shell. <b>Ctrl K</b> for the apps.", 2600);
    }
  }

  /* There was a watchdog here that watched the shell's frame rate and gave
     up the window glass when it could not pay for it. There is no glass any
     more: no backdrop filter anywhere in the shell, on a window, a panel or
     the navigator's own ground, so there is nothing left for it to drop and
     nothing for the measurement to be about. */

  /* what a measurement reads: how many frames the shell's own document is
     given per second, which is the number that says whether this is still a
     desktop */
  window.SayerOS = {
    open: function () { return open.length; },
    /* what a measurement needs to see: which windows are minimised, whether
       each one still holds its page, and what that page's own frame counter
       says while it is stopped */
    windows: function () {
      return open.map(function (w) {
        var f = null;
        try { f = w.frame && w.frame.contentWindow && w.frame.contentWindow.OSFrame; } catch (e) {}
        return { url: w.app.url, min: w.min, max: w.max, loaded: !!w.frame, keep: !!w.keep,
                 paused: f ? !!f.paused : null, served: f ? f.served : null };
      });
    },
    measure: function (ms) {
      return new Promise(function (done) {
        var n = 0, t0 = performance.now();
        (function tick() {
          n++;
          if (performance.now() - t0 < ms) { requestAnimationFrame(tick); }
          else {
            done({ shell: +(n / ((performance.now() - t0) / 1000)).toFixed(1),
                   windows: open.length });
          }
        })();
      });
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else { boot(); }
})();
