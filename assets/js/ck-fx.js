/* Clicker: the effects layer.
   One canvas over the whole shell carrying every transient: the number that
   leaves your cursor, the ring off the disc, the sparks. A fast player makes
   a hundred of these a second, and as DOM nodes that cost lands on the same
   thread as the game.

   Everything integrates on the frame loop rather than in CSS, because
   site.css collapses transitions to 0.01ms under prefers-reduced-motion and
   this site's owner browses with that on. Reduced motion shortens travel and
   drops particle counts here; it never removes the feedback. */
CK.Fx = (function () {
  "use strict";
  var cv = null, ctx = null, W = 0, H = 0, dpr = 1;
  var pops = [], rings = [], sparks = [], flashes = [];
  var REDUCED = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';

  function fit() {
    if (!cv) { return; }
    var r = cv.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    var bw = Math.max(1, Math.round(W * dpr)), bh = Math.max(1, Math.round(H * dpr));
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function init(canvas) {
    cv = canvas;
    ctx = cv.getContext("2d");
    fit();
    window.addEventListener("resize", fit);
    document.addEventListener("fullscreenchange", function () {
      fit(); requestAnimationFrame(fit);
    });
    return { fit: fit };
  }

  function on() { return CK.Game.state.opts.fx !== 0; }

  /* Coordinates come in as page coordinates; the canvas is the shell. */
  function local(x, y) {
    var r = cv.getBoundingClientRect();
    return { x: x - r.left, y: y - r.top };
  }

  function pop(x, y, text, opt) {
    if (!on() || !cv) { return; }
    opt = opt || {};
    var p = local(x, y);
    pops.push({
      x: p.x, y: p.y, text: text, life: 0,
      max: opt.max || (REDUCED ? 0.7 : 1.15),
      rise: (opt.rise || 46) * (REDUCED ? 0.5 : 1),
      drift: (Math.random() - 0.5) * 26,
      size: opt.size || 15, weight: opt.weight || 600,
      dim: opt.dim ? 1 : 0
    });
    if (pops.length > 90) { pops.splice(0, pops.length - 90); }
  }

  function ring(x, y, opt) {
    if (!on() || !cv) { return; }
    opt = opt || {};
    var p = local(x, y);
    rings.push({
      x: p.x, y: p.y, life: 0, max: opt.max || (REDUCED ? 0.35 : 0.6),
      from: opt.from || 6, to: (opt.to || 70) * (REDUCED ? 0.6 : 1),
      width: opt.width || 1, alpha: opt.alpha === undefined ? 0.5 : opt.alpha
    });
    if (rings.length > 30) { rings.shift(); }
    /* and a soft light where it started, gone in a fifth of a second */
    flashes.push({ x: p.x, y: p.y, life: 0, max: 0.22, r: (opt.to || 70) * 0.55, a: Math.min(0.5, (opt.alpha || 0.5) * 0.6) });
    if (flashes.length > 12) { flashes.shift(); }
  }

  function burst(x, y, n, opt) {
    if (!on() || !cv) { return; }
    opt = opt || {};
    n = REDUCED ? Math.ceil(n / 3) : n;
    var p = local(x, y);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = (opt.speed || 140) * (0.35 + Math.random() * 0.9);
      sparks.push({
        x: p.x, y: p.y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (opt.lift || 30),
        life: 0, max: opt.max || (REDUCED ? 0.4 : 0.8),
        r: opt.r || 1.6
      });
    }
    if (sparks.length > 400) { sparks.splice(0, sparks.length - 400); }
  }

  function frame(dt) {
    if (!ctx) { return; }
    if (W === 0 || H === 0) { fit(); }
    ctx.clearRect(0, 0, W, H);
    var i, o, t;

    /* light adds: the flashes, rings and sparks are drawn with "lighter",
       so where they cross they glow rather than paint over each other */
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (i = flashes.length - 1; i >= 0; i--) {
      o = flashes[i]; o.life += dt; t = o.life / o.max;
      if (t >= 1) { flashes.splice(i, 1); continue; }
      var gr = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, o.r * (0.7 + 0.5 * t));
      gr.addColorStop(0, "rgba(255,255,255," + (o.a * (1 - t)).toFixed(3) + ")");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(o.x, o.y, o.r * (0.7 + 0.5 * t), 0, Math.PI * 2); ctx.fill();
    }
    for (i = rings.length - 1; i >= 0; i--) {
      o = rings[i]; o.life += dt;
      t = o.life / o.max;
      if (t >= 1) { rings.splice(i, 1); continue; }
      var e = 1 - Math.pow(1 - t, 3), rr = o.from + (o.to - o.from) * e;
      /* a ring thins as it opens, and has a faint wide halo under it */
      ctx.lineWidth = (o.width + 1.5) * (1 - t * 0.7) + 4;
      ctx.strokeStyle = "rgba(255,255,255," + (o.alpha * 0.12 * (1 - t)).toFixed(3) + ")";
      ctx.beginPath(); ctx.arc(o.x, o.y, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = (o.width + 1) * (1 - t * 0.7);
      ctx.strokeStyle = "rgba(255,255,255," + (o.alpha * (1 - t)).toFixed(3) + ")";
      ctx.beginPath(); ctx.arc(o.x, o.y, rr, 0, Math.PI * 2); ctx.stroke();
    }

    ctx.lineCap = "round";
    for (i = sparks.length - 1; i >= 0; i--) {
      o = sparks[i]; o.life += dt;
      t = o.life / o.max;
      if (t >= 1) { sparks.splice(i, 1); continue; }
      o.vy += 420 * dt;
      o.vx *= 1 - 1.6 * dt;
      o.x += o.vx * dt; o.y += o.vy * dt;
      /* a streak along its own path, not a dot */
      ctx.lineWidth = o.r * 1.3 * (1 - t * 0.6);
      ctx.strokeStyle = "rgba(255,255,255," + (0.9 * (1 - t)).toFixed(3) + ")";
      ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(o.x - o.vx * 0.035, o.y - o.vy * 0.035); ctx.stroke();
    }
    ctx.restore();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (i = pops.length - 1; i >= 0; i--) {
      o = pops[i]; o.life += dt;
      t = o.life / o.max;
      if (t >= 1) { pops.splice(i, 1); continue; }
      var ease = 1 - Math.pow(1 - t, 2.2);
      var a = t < 0.12 ? t / 0.12 : 1 - Math.pow((t - 0.12) / 0.88, 2);
      var sc = t < 0.14 ? 0.6 + 0.55 * (t / 0.14) : t < 0.24 ? 1.15 - 0.15 * ((t - 0.14) / 0.1) : 1;
      ctx.font = o.weight + " " + (o.size * sc).toFixed(1) + "px " + FONT;
      ctx.fillStyle = (o.dim ? "rgba(220,220,225," : "rgba(255,255,255,") +
                      Math.max(0, a).toFixed(3) + ")";
      ctx.fillText(o.text, o.x + o.drift * ease, o.y - o.rise * ease);
    }
  }

  function clear() { pops.length = 0; rings.length = 0; sparks.length = 0; flashes.length = 0; }

  return { init: init, fit: fit, pop: pop, ring: ring, burst: burst,
           frame: frame, clear: clear, reduced: REDUCED };
})();
