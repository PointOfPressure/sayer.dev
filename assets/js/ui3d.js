/* Physical tilt for the big cards.
   Only large blocks get this. A button that tilts reads as a gimmick, and a
   small block cannot carry the perspective distortion.

   Not here:
     - no scale on press. Shrinking on click looks cheap.
     - no lift. Tilting and rising at once reads like the card is mounted on a
       bendy tripod; the tilt alone is the depth cue.

   Motion is spring-driven so the tilt eases toward the cursor instead of
   snapping to it. This runs even under prefers-reduced-motion: the tilt is a
   direct response to pointer position, not an autoplaying animation, and
   without the easing it feels instant and mechanical. */
(function () {
  "use strict";

  /* spring: x'' = -k(x - target) - c*x'. c >= 2*sqrt(k) so it never overshoots */
  function Spring(value, k, c) {
    this.v = value; this.t = value; this.vel = 0; this.k = k; this.c = c;
  }
  Spring.prototype.step = function (dt) {
    this.vel += (-this.k * (this.v - this.t) - this.c * this.vel) * dt;
    this.v += this.vel * dt;
    return this.v;
  };
  Spring.prototype.settled = function () {
    return Math.abs(this.vel) < 0.01 && Math.abs(this.v - this.t) < 0.01;
  };

  var slabs = [];

  function makeSlab(el) {
    var tiltMax = parseFloat(el.dataset.tilt || "12");
    /* k=105, c=21 is just past critical: enough travel time to read as easing,
       still with no overshoot at the end */
    var s = {
      el: el,
      rx: new Spring(0, 105, 21),
      ry: new Spring(0, 105, 21),
      gl: new Spring(0, 520, 46),
      hover: false,
      dirty: true
    };

    /* the glow is placed on the card as it sits flat: measured through the
       tilt, the box is skewed and the light drifted off the pointer */
    var flat = null;
    function pointAt(e) {
      if (!flat) {
        var t = el.style.transform; el.style.transform = "none";
        flat = el.getBoundingClientRect(); el.style.transform = t;
      }
      var r = flat;
      var px = (e.clientX - r.left) / r.width;
      var py = (e.clientY - r.top) / r.height;
      el.style.setProperty("--mx", (px * 100).toFixed(1) + "%");
      el.style.setProperty("--my", (py * 100).toFixed(1) + "%");
      s.ry.t = (px - 0.5) * 2 * tiltMax;
      s.rx.t = -(py - 0.5) * 2 * tiltMax;
      s.dirty = true;
      kick();
    }

    el.addEventListener("pointerenter", function (e) {
      s.hover = true;
      /* lift it above its siblings: cards later in the DOM would otherwise
         paint over a tilted earlier one and clip its raised corner */
      el.style.zIndex = "5";
      s.gl.t = 1; pointAt(e);
    });
    el.addEventListener("pointermove", pointAt);
    el.addEventListener("pointerleave", function () {
      s.hover = false; flat = null;
      s.gl.t = 0; s.rx.t = 0; s.ry.t = 0; s.dirty = true;
      kick();
    });

    window.addEventListener("scroll", function () { flat = null; }, { passive: true });
    slabs.push(s);
  }

  /* Cards that tilt without the page asking: the library's tiles, the
     homepage's sections, the cards on /me/. The small ones turn less, so
     the perspective never pulls a little tile out of shape. A mouse only:
     on a touch screen there is no pointer to lean towards. */
  var AUTO = [[".tile-lg, .orr-tiles > a, .me-card", "8"], [".tile:not(.tile-lg)", "5"]];
  function autoTilt(root) {
    if (!window.matchMedia || !matchMedia("(hover: hover) and (pointer: fine)").matches) { return; }
    AUTO.forEach(function (a) {
      var els = (root || document).querySelectorAll(a[0]);
      for (var i = 0; i < els.length; i++) {
        if (!els[i].hasAttribute("data-3d")) { els[i].setAttribute("data-3d", ""); els[i].setAttribute("data-tilt", a[1]); }
      }
    });
  }
  function attach(root) {
    autoTilt(root);
    var els = (root || document).querySelectorAll("[data-3d]");
    for (var i = 0; i < els.length; i++) {
      if (!els[i].dataset.slabbed) { els[i].dataset.slabbed = "1"; makeSlab(els[i]); }
    }
    /* a new card starts dirty, so it settles into place */
    if (els.length) { kick(); }
  }

  /* The loop runs only while a card is moving. It used to run at the
     display's rate on every page for the life of the tab, doing nothing on
     the pages that have no cards at all, which is most of them: the
     homepage, every tool. A frame callback with no work in it still wakes
     the thread and the compositor sixty times a second. */
  var last = performance.now(), ticking = false;
  function kick() {
    if (ticking) { return; }
    ticking = true; last = performance.now();
    requestAnimationFrame(loop);
  }
  function loop(now) {
    ticking = false;
    var dt = Math.min((now - last) / 1000, 0.033); last = now;
    var moving = false;
    for (var i = 0; i < slabs.length; i++) {
      var s = slabs[i];
      if (!s.dirty) { continue; }
      moving = true;
      var rx = s.rx.step(dt), ry = s.ry.step(dt), gl = s.gl.step(dt);
      s.el.style.transform =
        "perspective(760px) rotateX(" + rx.toFixed(3) + "deg) rotateY(" + ry.toFixed(3) + "deg)";
      s.el.style.setProperty("--glow", gl.toFixed(3));
      s.el.style.setProperty("--edge-x", (ry / 12).toFixed(3));
      s.el.style.setProperty("--edge-y", (-rx / 12).toFixed(3));
      /* drop back into the normal stack once it LOOKS flat. Waiting for the
         spring to formally settle leaves it raised long after it appears level. */
      if (!s.hover && Math.abs(rx) < 0.4 && Math.abs(ry) < 0.4 && s.el.style.zIndex) {
        s.el.style.zIndex = "";
      }
      if (s.rx.settled() && s.ry.settled() && s.gl.settled()) { s.dirty = false; }
    }
    if (moving) { kick(); }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { attach(); });
  } else { attach(); }
  window.attachSlabs = attach;
})();
