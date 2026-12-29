/* The arcade's shell round js-dos.

   Every page under /games/ that runs a DOS game is the same page with a
   different bundle: a veil with a Play button, a stage that js-dos fills,
   the site's fullscreen, and a line of controls underneath. This is the
   part they share. The page supplies the elements and the bundle's name;
   this loads the emulator from /dos/js-dos/, which tools/fetch-dos.mjs
   wrote, and nothing from anywhere else.

   js-dos is kept inside a shadow root. Its stylesheet opens with a Tailwind
   preflight (every element gets border-box and a zero border, headings lose
   their size, buttons their background), and loaded into the page it would
   restyle the site round it; inside a shadow root it styles js-dos and
   nothing else. js-dos does not mind: it renders into whatever element it
   is given, reads the keyboard from window, and loads its emulator script
   into document.head from the pathPrefix it is told.

   The keyboard is the one thing shared with the page, and js-dos takes all
   of it: every keydown on window goes to DOS with its default prevented,
   whether the game is in front of you or you are typing into the search
   palette. So keys reach js-dos only while the stage holds focus or the
   mouse is locked to it, and while it does, the site's own shortcuts ([ and
   ] to walk the catalogue, / for the palette) stand down. F stays the
   site's fullscreen key, as on every game here, and never reaches DOS.

     Arcade.boot({
       stage: el,            the frame, goes fullscreen, holds focus
       host: el,             inside the stage, js-dos mounts in its shadow
       veil: el,             the cover with the Play button
       play: button, bar: el, note: el,
       bundle: "/dos/wolf3d.jsdos",
       aspect: "4/3",        what shape the picture is kept at
       mouse: true           the game turns with the mouse, lock it
     });                                                                    */
window.Arcade = (function () {
  "use strict";

  var JSDOS = "/dos/js-dos/";
  var loading = null;

  /* the css goes into each shadow root; the script is one for the page */
  function loadScript() {
    if (loading) { return loading; }
    loading = new Promise(function (resolve, reject) {
      if (window.Dos) { return resolve(); }
      var s = document.createElement("script");
      s.src = JSDOS + "js-dos.js";
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("The emulator did not download.")); };
      document.head.appendChild(s);
    });
    return loading;
  }

  /* What of js-dos's own chrome is put away. kiosk hides the sidebar, but
     with the mouse captured it keeps a sensitivity slider down the left
     edge and a spacer beside it, and over the picture a "click to capture
     mouse" card in its own type; the page says those things in the site's
     own voice, so here they go. The root is sized to the host rather than
     to its content, so the picture is letterboxed inside the frame by
     js-dos's own resize and nothing overflows. */
  var OVERRIDES =
    ".jsdos-rso { position: absolute; inset: 0; height: 100%; background: #000; }" +
    ".jsdos-rso .sidebar-slider, .jsdos-rso .w-2.flex-shrink-0 { display: none !important; }" +
    ".jsdos-rso .window { background: #000 !important; }" +
    ".jsdos-rso .background-image { display: none !important; }" +
    ".jsdos-rso div.pointer-events-none.bg-black\\/70 { display: none !important; }" +
    ".jsdos-rso canvas { image-rendering: pixelated; }" +
    ".jsdos-rso .emulator-mouse-overlay { z-index: 5; }";

  function boot(o) {
    var stage = o.stage, host = o.host, veil = o.veil;
    var play = o.play, bar = o.bar, note = o.note, aim = o.aim;
    var started = false, running = false, ci = null;
    var coarse = !!(window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches);
    var canLock = !!o.mouse && !coarse && !!host.requestPointerLock;
    var aimTimer = null;

    host.tabIndex = -1;
    stage.setAttribute("data-raw-keys", "");

    function say(title, text) {
      if (o.veilTitle && title) { o.veilTitle.textContent = title; }
      if (o.veilText && text) { o.veilText.textContent = text; }
    }
    function fail(msg) {
      say("That did not work", msg);
      if (play) { play.hidden = true; }
      if (bar) { bar.hidden = true; }
      if (note) { note.hidden = true; }
      veil.hidden = false;
    }

    /* ---- focus: who gets the keyboard ----
       Focus lives on the host. Clicking anywhere on the stage puts it
       there, the Play button hands it over, and a locked pointer counts as
       focus because the browser is already treating the page that way. */
    function locked() {
      var el = document.pointerLockElement;
      return !!el && (el === host || stage.contains(el));
    }
    function focused() {
      if (!running) { return false; }
      if (locked()) { return true; }
      var a = document.activeElement;
      return !!a && stage.contains(a);
    }
    stage.addEventListener("pointerdown", function () {
      if (running) { try { host.focus({ preventScroll: true }); } catch (e) {} }
    });

    /* fullscreen from the same call every other game makes; the floating
       button and the F key come with it. Called before the gate below is
       hung on window, because listeners run in the order they were added
       and the gate stops F from going any further than the site's own
       handler. */
    if (window.Shell) { Shell.fullscreen(stage, { onChange: function () { syncAim(); } }); }

    /* Added before js-dos is loaded, so on window it runs before js-dos's
       own listener: what stops here js-dos never sees. The capture-phase
       one runs before the site's handlers on document, and preventDefault
       is what they check, so [ ] and / stay with the game. */
    function gate(e) {
      if (!focused()) { e.stopImmediatePropagation(); return; }
      if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.stopImmediatePropagation();
      }
    }
    window.addEventListener("keydown", gate);
    window.addEventListener("keyup", gate);
    window.addEventListener("keydown", function (e) {
      if (!focused()) { return; }
      if (e.key === "[" || e.key === "]" || e.key === "/") { e.preventDefault(); }
    }, true);

    /* ---- the mouse ----
       Mirrors doom.html: one chip says which state the pointer is in, and
       goes quiet once the player has seen it. js-dos asks for the lock
       itself on the first click over the picture. */
    function syncAim() {
      if (!aim) { return; }
      clearTimeout(aimTimer);
      if (!running || !canLock) { aim.hidden = true; return; }
      if (locked()) {
        aim.textContent = "Esc gives the mouse back";
        aim.hidden = false;
        aimTimer = setTimeout(function () { aim.hidden = true; }, 2600);
      } else {
        aim.textContent = "Click to aim";
        aim.hidden = false;
      }
    }
    document.addEventListener("pointerlockchange", syncAim);
    document.addEventListener("pointerlockerror", syncAim);

    function mount() {
      var root = host.shadowRoot || host.attachShadow({ mode: "open" });
      root.innerHTML = "";
      var css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = JSDOS + "js-dos.css";
      var own = document.createElement("style");
      own.textContent = OVERRIDES;
      var el = document.createElement("div");
      el.style.cssText = "position:absolute;inset:0;";
      root.appendChild(css);
      root.appendChild(own);
      root.appendChild(el);
      return el;
    }

    function start() {
      if (started) { return; }
      started = true;
      if (play) { play.hidden = true; }
      if (bar) { bar.hidden = false; }
      if (note) { note.textContent = "Downloading"; }
      var el = mount();
      loadScript().then(function () {
        if (note) { note.textContent = "Starting"; }
        window.Dos(el, {
          url: o.bundle,
          pathPrefix: JSDOS + "emulators/",
          kiosk: true,
          noCloud: true,
          autoStart: true,
          workerThread: true,
          backend: "dosbox",
          backendLocked: true,
          imageRendering: "pixelated",
          renderAspect: o.aspect || "4/3",
          renderBackend: "webgl",
          theme: "black",
          lang: "en",
          onEvent: function (event, arg) {
            if (event === "ci-ready") {
              ci = arg;
              running = true;
              veil.hidden = true;
              try { host.focus({ preventScroll: true }); } catch (e) {}
              syncAim();
              try {
                ci.events().onExit(function () {
                  running = false;
                  ci = null;
                  syncAim();
                  say(null, "The game closed. Play again when you like.");
                  if (play) { play.hidden = false; play.textContent = "Play again"; }
                  if (bar) { bar.hidden = true; }
                  if (note) { note.hidden = true; }
                  started = false;
                  veil.hidden = false;
                });
              } catch (e) {}
              if (typeof o.onReady === "function") { o.onReady(ci); }
            }
          }
        });
      }).catch(function (e) { fail(e.message || String(e)); });
    }

    if (play) { play.addEventListener("click", start); }

    return { start: start, ci: function () { return ci; }, focused: focused };
  }

  return { boot: boot };
})();
