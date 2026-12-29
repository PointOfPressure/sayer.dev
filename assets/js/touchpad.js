/* On-screen controls for the games that need a keyboard.

   Nine games here, Doom included, are driven entirely by keydown and keyup,
   which on a phone means they cannot be played at all. Rewriting each one to
   understand touch would be nine sets of input code to keep in step, so this
   does the other thing: it draws a pad and dispatches the same key events the
   game already listens for. The games are untouched and do not know.

   Synthetic KeyboardEvents are not trusted events, but nothing here checks
   isTrusted, including the WebAssembly build of Doom, which was the case worth
   proving before writing the rest.

   It only appears where there is no mouse, so a desktop sees nothing.

     Touchpad.mount({
       target: canvas,                                  where keys are sent
       stage: el,                        what it sits under, default #stage
       dpad: { up: "w", down: "s", left: "a", right: "d" },
       buttons: [{ label: "FIRE", key: "Control" }]
     });                                                                      */
window.Touchpad = (function () {
  "use strict";

  /* keyCode still matters: plenty of the older games here switch on it, and
     SDL reads it too */
  var CODES = {
    "ArrowUp": [38, "ArrowUp"], "ArrowDown": [40, "ArrowDown"],
    "ArrowLeft": [37, "ArrowLeft"], "ArrowRight": [39, "ArrowRight"],
    " ": [32, "Space"], "Enter": [13, "Enter"], "Escape": [27, "Escape"],
    "Shift": [16, "ShiftLeft"], "Control": [17, "ControlLeft"], "Tab": [9, "Tab"]
  };
  function describe(key) {
    if (CODES[key]) { return { keyCode: CODES[key][0], code: CODES[key][1] }; }
    if (key.length === 1) {
      var c = key.toUpperCase().charCodeAt(0);
      return { keyCode: c, code: /[0-9]/.test(key) ? "Digit" + key : "Key" + key.toUpperCase() };
    }
    return { keyCode: 0, code: key };
  }

  function send(target, type, key) {
    var d = describe(key);
    var ev = new KeyboardEvent(type, {
      key: key, code: d.code, keyCode: d.keyCode, which: d.keyCode,
      bubbles: true, cancelable: true
    });
    /* keyCode and which are getters on the prototype, so a browser that
       ignores them in the constructor needs them pinned on afterwards */
    try {
      Object.defineProperty(ev, "keyCode", { get: function () { return d.keyCode; } });
      Object.defineProperty(ev, "which", { get: function () { return d.keyCode; } });
    } catch (e) { /* already correct */ }
    (target || document).dispatchEvent(ev);
  }

  function isTouch() {
    return window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  }

  /* game.js puts .g-full on the stage for both of its fullscreen paths, the
     native one and the CSS stand-in it falls back to on iOS. Watching the
     class catches both from here without game.js having to know the pad
     exists; a fullscreenchange listener would have missed the CSS path
     entirely, since nothing native happens on it.

     The move itself is the point. Only the fullscreen element and what is
     inside it gets painted, so a pad that stays outside the stage is not
     merely behind the game, it is gone, and the game it is meant to drive is
     the one you cannot leave without finding a key you do not have. */
  function followFullscreen(stage, slot, pad) {
    if (!window.MutationObserver) { return; }
    var obs = new MutationObserver(function () {
      var full = stage.classList.contains("g-full");
      /* contains, not parentNode: on a phone held upright game.js has moved
         the stage's children into a turned frame, and the pad goes in with
         them, or into the frame directly if it is already up */
      var inside = stage.contains(pad);
      if (full && !inside) { (stage.querySelector(":scope > .g-rot") || stage).appendChild(pad); }
      else if (!full && inside) { slot.appendChild(pad); }
    });
    obs.observe(stage, { attributes: true, attributeFilter: ["class"] });
  }

  function mount(opts) {
    if (!isTouch()) { return null; }
    if (document.getElementById("tpad")) { return null; }

    var target = opts.target || document;
    var held = {};

    var wrap = document.createElement("div");
    wrap.id = "tpad";
    wrap.setAttribute("aria-hidden", "true");

    function bind(el, key) {
      function down(e) {
        e.preventDefault();
        if (held[key]) { return; }
        held[key] = true;
        el.classList.add("on");
        send(target, "keydown", key);
      }
      function up(e) {
        e.preventDefault();
        if (!held[key]) { return; }
        held[key] = false;
        el.classList.remove("on");
        send(target, "keyup", key);
      }
      el.addEventListener("touchstart", down, { passive: false });
      el.addEventListener("touchend", up, { passive: false });
      el.addEventListener("touchcancel", up, { passive: false });
      /* a finger sliding off the button must release it, or the game keeps
         walking after you let go */
      el.addEventListener("touchmove", function (e) {
        var t = e.touches[0];
        if (!t) { return; }
        var r = el.getBoundingClientRect();
        var inside = t.clientX >= r.left && t.clientX <= r.right &&
                     t.clientY >= r.top && t.clientY <= r.bottom;
        if (!inside && held[key]) { up(e); }
      }, { passive: false });
    }

    if (opts.dpad) {
      var pad = document.createElement("div");
      pad.className = "tpad-dpad";
      ["up", "left", "right", "down"].forEach(function (dir) {
          var key = opts.dpad[dir];
          if (!key) { return; }
          var b = document.createElement("button");
          b.type = "button";
          b.className = "tpad-key tpad-" + dir;
          b.setAttribute("aria-label", dir);
          /* the site's own arrows, from the inlined icon set */
          b.innerHTML = '<svg class="ic" width="18" height="18" aria-hidden="true" focusable="false"><use href="#ic-chevron-' + dir + '"></use></svg>';
          bind(b, key);
          pad.appendChild(b);
        });
      wrap.appendChild(pad);
    }

    if (opts.buttons && opts.buttons.length) {
      var col = document.createElement("div");
      col.className = "tpad-buttons";
      opts.buttons.forEach(function (spec) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "tpad-key tpad-btn";
        b.textContent = spec.label;
        bind(b, spec.key);
        col.appendChild(b);
      });
      wrap.appendChild(col);
    }

    /* Where the pad is put decides whether it can ever be in the way. Under
       the stage, with the two of them inside one wrapper, the wrapper is the
       range a sticky pad is allowed to travel: it holds the bottom of the
       screen while the game is on screen and then leaves with it, so the
       difficulty row and the help text below can never end up underneath.
       Appended to <body>, which is where this used to go, its range was the
       whole document and it sat on top of whatever was scrolled past it. */
    var stage = opts.stage || document.getElementById("stage");
    if (stage && stage.parentNode) {
      var slot = document.createElement("div");
      slot.className = "tpad-play";
      stage.parentNode.insertBefore(slot, stage);
      slot.appendChild(stage);
      slot.appendChild(wrap);
      /* the stage carries the fact that it has a pad, so the CSS can move the
         game's own overlay out of the pad's way in fullscreen */
      stage.classList.add("has-tpad");
      /* and whether there is a button column, since a page with only a D-pad
         does not need a band kept clear for one */
      if (opts.buttons && opts.buttons.length) { stage.classList.add("has-tpad-btns"); }
      followFullscreen(stage, slot, wrap);
      /* Land on the game rather than the top of the page. Sticky keeps the pad
         on screen wherever you are, but at the top of a long page the only way
         it can do that is by hanging over the board, and on tetris and
         donkey-kong the board is where the overlay puts its Play button: at
         390x844 the first thing a phone saw was an arrow key sitting on Play.
         One scroll down settles the pad into flow under the stage and the
         collision is gone, so make that scroll. Downwards only, and only from
         a standing start, so a browser restoring where someone had got to
         wins. Deferring it a frame was tried and changed nothing: in landscape
         the resting position is decided by the overlay calling focus() on its
         own button, which happens after this either way. */
      if (!window.scrollY) {
        var below = slot.getBoundingClientRect().bottom - window.innerHeight;
        /* but not so far that the stage slides under the sticky nav. On tetris
           the unclamped scroll put the top of the board at y=13, and the bar
           covers 8 to 48, so the fullscreen button in the stage's top right
           corner was behind it: tapping fullscreen opened the nav's search
           instead, which is what "fullscreen does not work" looks like from
           the outside. */
        var nav = document.querySelector(".nav");
        var floor = nav ? nav.getBoundingClientRect().bottom + 8 : 0;
        var room = slot.getBoundingClientRect().top - floor;
        if (below > room) { below = room; }
        if (below > 0) { window.scrollBy(0, below); }
      }
    } else {
      /* no stage to sit under, so keep the old bar rather than a sticky pad
         with the whole page to slide over */
      wrap.className = "tpad-loose";
      document.body.appendChild(wrap);
    }
    return wrap;
  }

  return { mount: mount, send: send, isTouch: isTouch };
})();
