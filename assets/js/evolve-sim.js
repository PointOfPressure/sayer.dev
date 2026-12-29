/* The physics of /evolve/, in one file that the page and its workers both load.

   The page draws with it and the workers score with it, and there is one copy
   of it, so what you watch and what runs ahead cannot come apart. Inside a
   worker the file also installs the message handler at the bottom.

   The state of a creature is a set of flat typed arrays sized to a capacity
   and reused, so a worker scoring two thousand generations allocates nothing
   after its first creature. The genome crosses to a worker as one
   Float64Array laid out by pack() below, and the same pack() feeds a Sim on
   the page, so both threads build a creature from the same bytes.

   Every expression in the solver is the one the page had before this file
   existed, in the same order, because a seed and a count are a promise: the
   same run has to come out to the same animal, and doubles only keep that
   promise when every operation is the same operation. Where something is
   worked out once instead of once a pass, it is a value the old code
   recomputed identically each time, never a rearrangement. */
(function (root) {
  "use strict";

  /* ---------- physics constants ----------
     These are not arbitrary. Every one of them was picked by running forty
     generations headlessly and reading the numbers back, then looking at the
     result. The two that matter most:

     DAMP, at 0.97, took away the resonance strategy: at 0.994 creatures kept
     every joule a muscle gave them and evolution found bodies buzzing at the
     frequency cap instead of walking. KMAX caps stiffness at 0.6 because a
     position based solver resolves a pinned foot against a stiff spring by
     throwing the body upwards once per pass, and 1 over six passes is a
     catapult. */
  var DT = 1 / 60;                  /* the controller's rate, and the rate the tape runs at */
  var SUB = 2;                      /* solver substeps per controller frame */
  var SDT = DT / SUB;
  var ITER = 3;                     /* relaxation passes per substep */
  var GRAV = -14;                   /* world units per second squared, y is up */
  var DAMP = 0.97;                  /* per controller frame */
  var SDAMP = Math.pow(DAMP, 1 / SUB);
  var SPRINGD = 0.16;               /* the dashpot on every spring */
  var SENSE = 0.18;                 /* one pole on every sensor, a 93 ms time constant */
  var RSLEW = 0.075;                /* how far a rest length may move in a frame */
  var MAXSTEP = 0.12;               /* hard clamp on per frame travel */
  var SMAXSTEP = MAXSTEP / SUB;
  var SETTLE = 36;                  /* steps of gravity only, before the muscles wake */
  var RUN = 480;                    /* 8 seconds of muscle time */
  var TOTAL = SETTLE + RUN;
  var SKIN = 1e-4;                  /* a node this close to the surface is resting on it */
  var CBAND = 0.006;                /* a foot this close counts as loaded */
  var PENMAX = 0.05;                /* deeper than this and it went through a wall */
  var BOX = 8;                      /* the boxcar the coherence gate reads through */
  var COH_FULL = 0.62, COH_NONE = 0.30;
  var KMAX = 0.6;
  var WMAX = 0.18, EMAX = 0.44;
  var RFRAC = 0.55, RFLOOR = 0.03;
  var PAD = 1.2;                    /* flat ground either side of the start */

  /* the limits the genome operators on the page read; KMAX is here because
     the harness can sweep it and the page's operators have to see the sweep */
  var C = { DT: DT, SUB: SUB, ITER: ITER, SETTLE: SETTLE, RUN: RUN, TOTAL: TOTAL, BOX: BOX,
            NMIN: 4, NMAX: 9, FMIN: 0.3, FMAX: 1.8, AMAX: 0.32, KMIN: 0.15, KMAX: KMAX,
            RMIN: 0.22, RMAX: 1.0, XCLAMP: 1.0, YLO: -0.4, YHI: 1.3, MMIN: 0.35, MMAX: 2.4,
            FRMIN: 0.02, FRMAX: 0.95, WMAX: WMAX, EMAX: EMAX, PAD: PAD };

  /* ---------- the ground ----------
     Every world is one height function of the distance from the start, used
     in both directions, so the two halves are exact mirror images and a left
     walker is worth exactly what a right walker is worth. Every world is flat
     for the first PAD units, so everybody settles on level ground. */
  var WORLDS = [
    { key: "flat", name: "Flat", zoom: 2.4,
      blurb: "Level ground the whole way, which has one answer and finds it." },
    { key: "hills", name: "Hills", zoom: 4.5,
      blurb: "Ground that rolls, so a stride tuned to one slope meets another." },
    { key: "steps", name: "Steps", zoom: 4.5,
      blurb: "A staircase that keeps going up, one step at a time." },
    { key: "gaps", name: "Gaps", zoom: 4.5,
      blurb: "Trenches across the ground, and nothing to do but get over them." },
    { key: "climb", name: "Climb", zoom: 4.5,
      blurb: "A steady slope upwards, for as long as they can keep going." }
  ];
  var wi = 0;                       /* which world, an index into WORLDS */
  var reflex = true;                /* whether the muscles read their sensors */

  /* height and slope of world w at u units past the pad, as two module level
     results rather than an array, because the solver asks a few hundred
     thousand times a creature and a switch on an integer is what a JIT turns
     into a jump table */
  var GH = 0, GS = 0;
  function hs(w, u) {
    var i, f, d, dep, a;
    switch (w) {
      case 1:
        GH = 0.32 * (1 - Math.cos(u * 0.28)) + 0.08 * (1 - Math.cos(u * 0.80));
        GS = 0.0896 * Math.sin(u * 0.28) + 0.064 * Math.sin(u * 0.80);
        return;
      case 2:
        i = Math.floor(u / 2.2); f = u - i * 2.2;
        GH = 0.20 * i + (f < 0.6 ? 0.20 * f / 0.6 : 0.20);
        GS = f < 0.6 ? 0.3333 : 0;
        return;
      case 3:
        f = u - Math.floor(u / 4.2) * 4.2; d = f - 1.3;
        a = d < 0 ? -d : d;
        if (a >= 0.35) { GH = 0; GS = 0; return; }
        dep = (0.35 - a) * 6;
        GH = dep > 2.0 ? -2.0 : -dep;
        GS = dep >= 2.0 ? 0 : (d < 0 ? -6 : 6);
        return;
      case 4:
        GH = u < 0.9 ? 0.08 * u * u / 1.8 : 0.08 * (u - 0.45);
        GS = u < 0.9 ? 0.08 * u / 0.9 : 0.08;
        return;
      default:
        GH = 0; GS = 0;
    }
  }
  function h(w, u) {
    var i, f, d, dep, a;
    switch (w) {
      case 1: return 0.32 * (1 - Math.cos(u * 0.28)) + 0.08 * (1 - Math.cos(u * 0.80));
      case 2: i = Math.floor(u / 2.2); f = u - i * 2.2;
              return 0.20 * i + (f < 0.6 ? 0.20 * f / 0.6 : 0.20);
      case 3: f = u - Math.floor(u / 4.2) * 4.2; d = f - 1.3;
              a = d < 0 ? -d : d;
              if (a >= 0.35) { return 0; }
              dep = (0.35 - a) * 6;
              return dep > 2.0 ? -2.0 : -dep;
      case 4: return u < 0.9 ? 0.08 * u * u / 1.8 : 0.08 * (u - 0.45);
      default: return 0;
    }
  }
  /* height under x on the world in play */
  function groundY(x) {
    if (wi === 0) { return 0; }
    var u = (x < 0 ? -x : x) - PAD;
    return u <= 0 ? 0 : h(wi, u);
  }
  function groundSlope(x) {
    var u = (x < 0 ? -x : x) - PAD;
    if (u <= 0) { return 0; }
    hs(wi, u);
    return x < 0 ? -GS : GS;
  }
  /* height and slope together into GH and GS, signed for the side of the start */
  function groundAt(x) {
    if (wi === 0) { GH = 0; GS = 0; return; }
    var neg = x < 0, u = (neg ? -x : x) - PAD;
    if (u <= 0) { GH = 0; GS = 0; return; }
    hs(wi, u);
    if (neg) { GS = -GS; }
  }
  function useWorld(key) {
    for (var i = 0; i < WORLDS.length; i++) {
      if (WORLDS[i].key === key) { wi = i; return true; }
    }
    return false;
  }

  /* ---------- the flat genome ----------
     n, ns, then n nodes of x y m fr, then ns springs of a b r k m f amp p w0
     w1 w2. Integers ride as doubles, which is exact. */
  var NODE_F = 4, SPR_F = 11;
  function packSize(g) { return 2 + g.nodes.length * NODE_F + g.springs.length * SPR_F; }
  function pack(g, out, off) {
    var i, n = g.nodes.length, ns = g.springs.length, o = off;
    out[o++] = n; out[o++] = ns;
    for (i = 0; i < n; i++) {
      var nd = g.nodes[i];
      out[o++] = nd.x; out[o++] = nd.y; out[o++] = nd.m; out[o++] = nd.fr;
    }
    for (i = 0; i < ns; i++) {
      var s = g.springs[i];
      out[o++] = s.a; out[o++] = s.b; out[o++] = s.r; out[o++] = s.k; out[o++] = s.m;
      out[o++] = s.f; out[o++] = s.amp; out[o++] = s.p; out[o++] = s.w0; out[o++] = s.w1; out[o++] = s.w2;
    }
    return o;
  }

  /* ---------- a creature ----------
     Verlet: the position last step is the velocity. Springs are relaxed by
     projecting the two ends toward the rest length a few times over, weighted
     by inverse mass. Contact is resolved along the surface normal: the push is
     perpendicular to the hill, the bounce comes out of the perpendicular part
     of the velocity and friction out of the part along it. */
  function Sim(g) {
    this.cap = 0; this.scap = 0;
    this.n = 0; this.ns = 0;
    this.g = null;
    this.grow(C.NMAX, 24);
    if (g) { this.set(g); }
  }
  Sim.prototype.grow = function (n, ns) {
    if (n > this.cap) {
      this.cap = n;
      this.gx = new Float64Array(n); this.gy = new Float64Array(n);
      this.gm = new Float64Array(n); this.gfr = new Float64Array(n);
      this.x = new Float64Array(n); this.y = new Float64Array(n);
      this.px = new Float64Array(n); this.py = new Float64Array(n);
      this.w = new Float64Array(n); this.fk = new Float64Array(n);
      this.hit = new Uint8Array(n); this.hf = new Float64Array(n);
      this.rx = new Float64Array(n * BOX); this.ry = new Float64Array(n * BOX);
      this.sx = new Float64Array(n); this.sy = new Float64Array(n);
      this.lbx = new Float64Array(n); this.lby = new Float64Array(n);
      this.lsx = new Float64Array(n); this.lsy = new Float64Array(n);
    }
    if (ns > this.scap) {
      this.scap = ns;
      this.sa = new Int32Array(ns); this.sb = new Int32Array(ns);
      this.sr = new Float64Array(ns); this.sk = new Float64Array(ns);
      this.sm = new Uint8Array(ns); this.sf = new Float64Array(ns);
      this.samp = new Float64Array(ns); this.sph = new Float64Array(ns);
      this.w0 = new Float64Array(ns); this.w1 = new Float64Array(ns); this.w2 = new Float64Array(ns);
      this.rest = new Float64Array(ns); this.drive = new Float64Array(ns);
      this.qa = new Float64Array(ns); this.qb = new Float64Array(ns);
    }
  };
  /* from the flat layout, which is the only way in: set() below packs a
     genome object and comes through here, so the page and a worker build the
     same creature from the same numbers */
  Sim.prototype.load = function (arr, off) {
    var o = off, n = arr[o++] | 0, ns = arr[o++] | 0, i;
    this.grow(n, ns);
    this.n = n; this.ns = ns;
    for (i = 0; i < n; i++) {
      this.gx[i] = arr[o++]; this.gy[i] = arr[o++]; this.gm[i] = arr[o++]; this.gfr[i] = arr[o++];
    }
    for (i = 0; i < ns; i++) {
      this.sa[i] = arr[o++]; this.sb[i] = arr[o++]; this.sr[i] = arr[o++]; this.sk[i] = arr[o++];
      this.sm[i] = arr[o++]; this.sf[i] = arr[o++]; this.samp[i] = arr[o++]; this.sph[i] = arr[o++];
      this.w0[i] = arr[o++]; this.w1[i] = arr[o++]; this.w2[i] = arr[o++];
    }
    this.reset();
    return o;
  };
  var scratch = new Float64Array(2 + 9 * NODE_F + 40 * SPR_F);
  Sim.prototype.set = function (g) {
    this.g = g;
    var need = packSize(g);
    if (need > scratch.length) { scratch = new Float64Array(need); }
    pack(g, scratch, 0);
    this.load(scratch, 0);
  };
  Sim.prototype.reset = function () {
    var n = this.n, ns = this.ns, i, minY = 1e9, sx = 0;
    var gx = this.gx, gy = this.gy, x = this.x, y = this.y;
    for (i = 0; i < n; i++) { if (gy[i] < minY) { minY = gy[i]; } sx += gx[i]; }
    sx /= n;
    for (i = 0; i < n; i++) {
      x[i] = gx[i] - sx;
      y[i] = gy[i] - minY + 0.02;
      this.px[i] = x[i]; this.py[i] = y[i];
      this.w[i] = 1 / this.gm[i];
      this.fk[i] = Math.pow(1 - this.gfr[i], 1 / SUB);
      this.hit[i] = 0; this.hf[i] = 0;
      this.sx[i] = 0; this.sy[i] = 0;
      this.lbx[i] = 0; this.lby[i] = 0; this.lsx[i] = 0; this.lsy[i] = 0;
    }
    for (i = 0; i < n * BOX; i++) { this.rx[i] = 0; this.ry[i] = 0; }
    /* the share of a correction each end takes is fixed for the run, because
       masses are. The old code divided by the pair's total every pass; this is
       that same quotient, taken once. */
    for (i = 0; i < ns; i++) {
      this.rest[i] = this.sr[i]; this.drive[i] = 0;
      var wt = this.w[this.sa[i]] + this.w[this.sb[i]];
      this.qa[i] = this.w[this.sa[i]] / wt; this.qb[i] = this.w[this.sb[i]] / wt;
    }
    this.tf = 0; this.pf = 0;
    this.rc = 0; this.smOn = 0; this.rawP = 0; this.smP = 0;
    this.t = 0; this.steps = 0; this.startX = 0; this.live = false; this.dead = false;
    /* which way it is going, as far as it knows; zero until it has committed */
    this.dir = 0;
  };
  Sim.prototype.centre = function () {
    var s = 0, n = this.n, x = this.x;
    for (var i = 0; i < n; i++) { s += x[i]; }
    return s / n;
  };
  Sim.prototype.top = function () {
    var lo = 1e9, hi = -1e9, y = this.y;
    for (var i = 0; i < this.n; i++) {
      if (y[i] < lo) { lo = y[i]; }
      if (y[i] > hi) { hi = y[i]; }
    }
    return hi - lo;
  };
  Sim.prototype.low = function () {
    var lo = 1e9, y = this.y;
    for (var i = 0; i < this.n; i++) { if (y[i] < lo) { lo = y[i]; } }
    return lo;
  };
  Sim.prototype.width = function () {
    var lo = 1e9, hi = -1e9, x = this.x;
    for (var i = 0; i < this.n; i++) {
      if (x[i] < lo) { lo = x[i]; }
      if (x[i] > hi) { hi = x[i]; }
    }
    return hi - lo;
  };
  Sim.prototype.mid = function () {
    var lo = 1e9, hi = -1e9, x = this.x;
    for (var i = 0; i < this.n; i++) {
      if (x[i] < lo) { lo = x[i]; }
      if (x[i] > hi) { hi = x[i]; }
    }
    return (lo + hi) / 2;
  };
  /* which way the body is leaning, front to back along the way it travels */
  Sim.prototype.tilt = function () {
    var d = this.dir; if (!d) { return 0; }
    var n = this.n, x = this.x, lo = 1e9, hi = -1e9, iL = 0, iH = 0, i;
    for (i = 0; i < n; i++) {
      var xx = x[i] * d;
      if (xx < lo) { lo = xx; iL = i; }
      if (xx > hi) { hi = xx; iH = i; }
    }
    var span = hi - lo; if (span < 0.25) { span = 0.25; }
    var v = (this.y[iH] - this.y[iL]) / span;
    return v < -1 ? -1 : (v > 1 ? 1 : v);
  };
  /* whether the ground a stride ahead is higher or lower than the ground here */
  Sim.prototype.probe = function () {
    var d = this.dir; if (!d) { return 0; }
    var c = this.centre();
    var v = (groundY(c + d * 0.9) - groundY(c)) * 2;
    return v < -1 ? -1 : (v > 1 ? 1 : v);
  };

  /* ---- the controller, once a frame ----
     Sensors are read from the frame before, filtered, and only then allowed
     near a rest length. The rest length itself is then rate limited. */
  Sim.prototype.drive1 = function () {
    var n = this.n, ns = this.ns, i;
    var live = this.live, t = this.t;
    var hf = this.hf, hit = this.hit, drive = this.drive, rest = this.rest;
    var sm = this.sm, samp = this.samp, sf = this.sf, sph = this.sph, sr = this.sr;
    var w0 = this.w0, w1 = this.w1, w2 = this.w2, sa = this.sa, sb = this.sb;
    if (live) {
      var dx = this.centre() - this.startX;
      if (dx > 0.12) { this.dir = 1; } else if (dx < -0.12) { this.dir = -1; }
    }
    for (i = 0; i < n; i++) { hf[i] += (hit[i] - hf[i]) * SENSE; }
    var tRaw = 0, pRaw = 0;
    if (live && reflex) { tRaw = this.tilt(); pRaw = this.probe(); }
    this.tf += (tRaw - this.tf) * SENSE;
    this.pf += (pRaw - this.pf) * SENSE;
    var tf = this.tf, pf = this.pf;

    for (i = 0; i < ns; i++) {
      var want = 0;
      if (sm[i] && live) {
        want = samp[i] * Math.sin(t * sf[i] * 6.283185307 + sph[i]);
        if (reflex) {
          var rf = w0[i] * (hf[sa[i]] + hf[sb[i]] - 1) + w1[i] * tf + w2[i] * pf;
          var lim = RFRAC * samp[i] + RFLOOR;
          if (rf > lim) { rf = lim; } else if (rf < -lim) { rf = -lim; }
          want += rf;
        }
        if (want > EMAX) { want = EMAX; } else if (want < -EMAX) { want = -EMAX; }
      }
      var dd = want - drive[i];
      if (dd > RSLEW) { dd = RSLEW; } else if (dd < -RSLEW) { dd = -RSLEW; }
      drive[i] += dd;
      rest[i] = sr[i] * (1 + drive[i]);
    }
  };

  /* ---- one physics substep ---- */
  Sim.prototype.sub = function () {
    var n = this.n, ns = this.ns, i, j;
    var x = this.x, y = this.y, px = this.px, py = this.py;
    var sa = this.sa, sb = this.sb, sk = this.sk, rest = this.rest, qa = this.qa, qb = this.qb;
    var gdt = GRAV * SDT * SDT;
    for (i = 0; i < n; i++) {
      var vx = (x[i] - px[i]) * SDAMP;
      var vy = (y[i] - py[i]) * SDAMP;
      if (vx > SMAXSTEP) { vx = SMAXSTEP; } else if (vx < -SMAXSTEP) { vx = -SMAXSTEP; }
      if (vy > SMAXSTEP) { vy = SMAXSTEP; } else if (vy < -SMAXSTEP) { vy = -SMAXSTEP; }
      px[i] = x[i]; py[i] = y[i];
      x[i] += vx; y[i] += vy + gdt;
    }

    for (j = 0; j < ITER; j++) {
      for (i = 0; i < ns; i++) {
        var a = sa[i], b = sb[i];
        var ddx = x[b] - x[a], ddy = y[b] - y[a];
        var d = Math.sqrt(ddx * ddx + ddy * ddy);
        if (d < 1e-6) { continue; }
        var diff = (d - rest[i]) / d * sk[i];
        var ca = qa[i] * diff, cb = qb[i] * diff;
        x[a] += ddx * ca; y[a] += ddy * ca;
        x[b] -= ddx * cb; y[b] -= ddy * cb;
      }
      /* the ground is just another constraint, and it has to be inside the
         loop or the springs spend every pass dragging feet back underneath
         it; resampled where the node actually is */
      for (i = 0; i < n; i++) {
        groundAt(x[i]);
        if (y[i] < GH) {
          var invj = GS === 0 ? 1 : 1 / Math.sqrt(1 + GS * GS);
          var pen = (GH - y[i]) * invj;
          x[i] += -GS * invj * pen; y[i] += invj * pen;
        }
      }
    }

    /* the dashpot: a share of the closing speed taken out along the spring's
       own axis, which is what stops a muscle ringing */
    for (i = 0; i < ns; i++) {
      var s1 = sa[i], s2 = sb[i];
      var ex = x[s2] - x[s1], ey = y[s2] - y[s1];
      var el = Math.sqrt(ex * ex + ey * ey);
      if (el < 1e-6) { continue; }
      var ux = ex / el, uy = ey / el;
      var rvx = (x[s2] - px[s2]) - (x[s1] - px[s1]);
      var rvy = (y[s2] - py[s2]) - (y[s1] - py[s1]);
      var vn = (rvx * ux + rvy * uy) * SPRINGD;
      var ka = qa[i] * vn, kb = qb[i] * vn;
      px[s1] -= ux * ka; py[s1] -= uy * ka;
      px[s2] += ux * kb; py[s2] += uy * kb;
    }

    var fk = this.fk, hit = this.hit;
    for (i = 0; i < n; i++) {
      groundAt(x[i]);
      var gyi = GH, gsi = GS, xi = x[i];
      /* a node this far under the ground went through something, and it is
         walked back along the path it took this step to the last point that
         was above ground, so it catches on the edge of a trench rather than
         being fired up its wall */
      if (y[i] < gyi - PENMAX) {
        var ax = px[i], ay = py[i], bx0 = x[i], by0 = y[i], q, mx, my;
        for (q = 0; q < 10; q++) {
          mx = (ax + bx0) * 0.5; my = (ay + by0) * 0.5;
          if (my >= groundY(mx)) { ax = mx; ay = my; } else { bx0 = mx; by0 = my; }
        }
        x[i] = ax; y[i] = ay;
        groundAt(ax);
        gyi = GH; gsi = GS; xi = ax;
      }
      if (y[i] <= gyi + SKIN) {
        var inv2 = gsi === 0 ? 1 : 1 / Math.sqrt(1 + gsi * gsi);
        var nx = -gsi * inv2, ny = inv2;
        var p2 = (gyi - y[i]) * ny;
        if (p2 > 0) {
          x[i] += nx * p2; y[i] += ny * p2;
          /* that push moved the node sideways, so one more pass takes the
             leftover out on anything but a cliff */
          groundAt(x[i]);
          var gy3 = GH;
          xi = x[i]; gyi = gy3;
          if (y[i] < gy3) {
            var inv3 = GS === 0 ? 1 : 1 / Math.sqrt(1 + GS * GS);
            nx = -GS * inv3; ny = inv3;
            x[i] += nx * (gy3 - y[i]) * ny;
            y[i] += ny * (gy3 - y[i]) * ny;
          }
        }
        /* friction, by rewriting where the node was: the part of the
           velocity going into the hill is dropped, the part along it is what
           friction eats, per substep */
        var wx = x[i] - px[i], wy = y[i] - py[i];
        var vn2 = wx * nx + wy * ny;
        var tx = wx - vn2 * nx, ty = wy - vn2 * ny;
        var keep = fk[i];
        px[i] = x[i] - tx * keep;
        py[i] = y[i] - ty * keep;
      }
      hit[i] = y[i] <= (x[i] === xi ? gyi : groundY(x[i])) + CBAND ? 1 : 0;
      if (!isFinite(x[i]) || !isFinite(y[i]) ||
          Math.abs(x[i]) > 400 || y[i] < -60) { this.dead = true; }
    }
  };

  /* one frame: the controller once, the solver SUB times, then the tape */
  Sim.prototype.step = function () {
    this.drive1();
    for (var k = 0; k < SUB; k++) { this.sub(); }
    this.steps++;
    if (!this.live && this.steps >= SETTLE) { this.live = true; this.startX = this.centre(); }
    if (this.live) { this.t += DT; this.record(); }
  };

  /* each node's path in the body's own frame, raw and through the boxcar,
     kept as two running totals */
  Sim.prototype.record = function () {
    var n = this.n, i, cx = 0, cy = 0, x = this.x, y = this.y;
    var rx = this.rx, ry = this.ry, sx = this.sx, sy = this.sy;
    var lbx = this.lbx, lby = this.lby, lsx = this.lsx, lsy = this.lsy;
    for (i = 0; i < n; i++) { cx += x[i]; cy += y[i]; }
    cx /= n; cy /= n;
    var slot = (this.rc % BOX) * n, full = this.rc >= BOX, dx, dy;
    for (i = 0; i < n; i++) {
      var bx = x[i] - cx, by = y[i] - cy;
      if (this.rc > 0) {
        dx = bx - lbx[i]; dy = by - lby[i];
        this.rawP += Math.sqrt(dx * dx + dy * dy);
      }
      lbx[i] = bx; lby[i] = by;
      if (full) { sx[i] -= rx[slot + i]; sy[i] -= ry[slot + i]; }
      rx[slot + i] = bx; ry[slot + i] = by;
      sx[i] += bx; sy[i] += by;
    }
    this.rc++;
    if (this.rc >= BOX) {
      for (i = 0; i < n; i++) {
        var mxi = sx[i] / BOX, myi = sy[i] / BOX;
        if (this.smOn) {
          dx = mxi - lsx[i]; dy = myi - lsy[i];
          this.smP += Math.sqrt(dx * dx + dy * dy);
        }
        lsx[i] = mxi; lsy[i] = myi;
      }
      this.smOn = 1;
    }
  };
  Sim.prototype.coherence = function () {
    return this.rawP > 1e-6 ? this.smP / this.rawP : 1;
  };
  Sim.prototype.travelled = function () { return this.live ? this.centre() - this.startX : 0; };
  /* what the tape reads: the distance covered, gated on whether the body was
     moving or vibrating */
  Sim.prototype.score = function () {
    var d = this.travelled();
    if (!isFinite(d)) { return 0; }
    var gate = (this.coherence() - COH_NONE) / (COH_FULL - COH_NONE);
    if (gate > 1) { gate = 1; } else if (gate < 0) { gate = 0; }
    return d * gate;
  };
  Sim.prototype.done = function () { return this.steps >= TOTAL || this.dead; };
  /* the whole trial, start to finish, into out[k] as distance and out[k+1]
     as the gated score. The only early exit is a body that has left the
     world: a creature lying still can still be driven off again by its own
     rhythm, so nothing shorter is exact. */
  Sim.prototype.trial = function (out, k) {
    while (this.steps < TOTAL && !this.dead) { this.step(); }
    var d = this.dead ? 0 : this.travelled();
    var f = this.dead ? 0 : this.score();
    out[k] = isFinite(d) ? d : 0;
    out[k + 1] = isFinite(f) ? f : 0;
  };

  /* the constants above, settable, so the harness can sweep them without a
     rebuild between every run */
  function tune(o) {
    if (o.SUB !== undefined) { SUB = o.SUB; SDT = DT / SUB; SDAMP = Math.pow(DAMP, 1 / SUB); SMAXSTEP = MAXSTEP / SUB; C.SUB = SUB; }
    if (o.ITER !== undefined) { ITER = o.ITER; C.ITER = ITER; }
    if (o.DAMP !== undefined) { DAMP = o.DAMP; SDAMP = Math.pow(DAMP, 1 / SUB); }
    if (o.SPRINGD !== undefined) { SPRINGD = o.SPRINGD; }
    if (o.SENSE !== undefined) { SENSE = o.SENSE; }
    if (o.RSLEW !== undefined) { RSLEW = o.RSLEW; }
    if (o.RFRAC !== undefined) { RFRAC = o.RFRAC; }
    if (o.RFLOOR !== undefined) { RFLOOR = o.RFLOOR; }
    if (o.KMAX !== undefined) { KMAX = o.KMAX; C.KMAX = KMAX; }
    if (o.COH_FULL !== undefined) { COH_FULL = o.COH_FULL; }
    if (o.COH_NONE !== undefined) { COH_NONE = o.COH_NONE; }
  }

  var ES = {
    C: C, WORLDS: WORLDS, Sim: Sim, pack: pack, packSize: packSize,
    groundY: groundY, groundSlope: groundSlope, useWorld: useWorld,
    worldIndex: function () { return wi; },
    setWorld: function (i) { wi = i | 0; },
    setReflex: function (v) { reflex = !!v; },
    reflex: function () { return reflex; },
    tune: tune
  };
  root.EvolveSim = ES;

  /* ---------- inside a worker ----------
     One creature at a time out of the buffer it was sent, into one Sim that
     is never replaced. The buffer goes back with the results so the page can
     fill it again: nothing is allocated per generation on either side. */
  if (typeof importScripts === "function" && typeof root.document === "undefined") {
    var sim = new Sim(null);
    root.onmessage = function (e) {
      var m = e.data;
      if (m.tune) { tune(m.tune); return; }
      wi = m.wi | 0; reflex = !!m.reflex;
      var buf = m.buf, count = m.count, out = m.out, off = 0, t0 = performance.now();
      for (var k = 0; k < count; k++) {
        off = sim.load(buf, off);
        sim.trial(out, k * 2);
      }
      root.postMessage({ id: m.id, slot: m.slot, buf: buf, out: out, ms: performance.now() - t0 },
                       [buf.buffer, out.buffer]);
    };
  }
})(typeof self !== "undefined" ? self : this);
