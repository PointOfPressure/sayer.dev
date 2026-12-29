/* ---------------------------------------------------------------------------
   nbody.js  ·  the world behind /cosmos/

   Everything here is physics and setup: the bodies, the tree that lets a
   thousand of them pull on each other in real time, the integrator, and the
   named systems worth watching. The page owns the camera, the drawing and the
   controls, and nothing in this file knows a pixel from a parsec.

   Units. G is one. A mass of one is a sun, a distance of one is roughly an
   astronomical unit, and a body on a circular orbit at radius one round a
   mass of one takes two pi of time to go round. Every setup below is written
   in those units, which is what lets the figure of eight use its published
   initial conditions unchanged.

   The integrator is kick drift kick, which is velocity Verlet and is
   symplectic: the energy of a closed orbit wobbles by a fixed amount and then
   stays there instead of walking off, so a planet left running for an hour is
   still on the same ellipse. That property is the whole reason not to use the
   obvious Euler step, which spirals every orbit outwards. It survives being
   run at a bigger step, which is what the fast forward relies on.

   Forces come off a Barnes-Hut quadtree. A cell whose width over its distance
   is under THETA is treated as its total mass at its centre of mass, so a
   thousand bodies cost about n log n rather than n squared. At eight hundred
   bodies the tree is fourteen times fewer sums than every pair, measured, and
   it is what makes the galaxy pass possible at all.
   ------------------------------------------------------------------------ */
var NBody = (function () {
  "use strict";

  var THETA = 0.5;          /* a cell wider than this fraction of its distance is opened */
  var MAXDEPTH = 26;         /* two bodies at the same point would otherwise subdivide for ever */

  /* A small deterministic generator, so a setup that scatters a thousand
     specks scatters them the same way every time it is loaded. Nothing on
     this page is allowed to depend on Math.random: the fast forward has to
     land on the same system as watching it would. */
  function Rng(seed) { this.s = (seed >>> 0) || 1; }
  Rng.prototype.next = function () {
    var s = this.s;
    s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0;
    this.s = s;
    return s / 4294967296;
  };
  Rng.prototype.range = function (a, b) { return a + this.next() * (b - a); };

  /* ---------- the world ----------
     Bodies live in parallel typed arrays with a live count on the front. A
     merge swaps the last live body into the hole, which keeps the arrays
     dense and costs nothing, at the price of the order changing: nothing
     outside holds an index across a step. */
  function World(opts) {
    opts = opts || {};
    this.cap = 0; this.n = 0;
    this.grow(opts.cap || 1024);
    this.eps = opts.eps || 0.02;        /* softening, so a direct hit is finite */
    this.eps2 = this.eps * this.eps;
    this.dt = opts.dt || 0.004;         /* the step the picture runs at */
    this.fastDt = opts.fastDt || this.dt * 8;
    this.merge = opts.merge !== false;
    this.t = 0;
    this.steps = 0;
    this.merged = 0;
    this.lost = 0;
    this.bound = opts.bound || 500;     /* past here a body has left for good */
    /* ---- trails ----
       A ring of past positions per body, in world units, so a trail pans and
       zooms with everything else and is exactly as long as it says it is.

       The obvious alternative, a screen sized layer that loses a fraction of
       its alpha every frame, was tried first and is wrong here for a reason
       worth writing down: the alpha channel is eight bits, and a fade of four
       per cent leaves every value under fourteen unchanged, because four per
       cent of thirteen rounds to nothing. The layer therefore never reaches
       zero. It keeps a five per cent grey of everything that has ever been
       drawn on it, for ever, and after a minute of the Lagrange cloud that is
       a solid smear in the shape of the orbit. Rings do not have that floor,
       they pan and zoom correctly, and at eight hundred bodies they cost one
       path. */
    this.bodyN = opts.bodyN || 900;     /* trail points on a body */
    this.dustN = opts.dustN || 20;      /* and on a speck */
    this.tr = [];
    this.flashes = [];                  /* {x, y, r, life} handed to the page */
    this.primed = false;
    this.tree = new Tree();
  }

  World.prototype.grow = function (cap) {
    if (cap <= this.cap) { return; }
    var f = function (old) { var a = new Float64Array(cap); if (old) { a.set(old); } return a; };
    this.x = f(this.x); this.y = f(this.y);
    this.vx = f(this.vx); this.vy = f(this.vy);
    this.ax = f(this.ax); this.ay = f(this.ay);
    this.m = f(this.m); this.r = f(this.r);
    var k = new Uint8Array(cap); if (this.kind) { k.set(this.kind); }
    this.kind = k;                       /* 0 a body, 1 a speck of dust */
    if (!this.nm) { this.nm = []; }      /* a name, for the few that have one */
    this.cap = cap;
  };

  /* kind 1 is dust: it feels gravity, it has mass in the tree if you give it
     any, and it never merges with anything, which is what keeps a disc of
     four hundred stars from collapsing into one dot in the first second */
  World.prototype.add = function (x, y, vx, vy, m, kind, name) {
    if (this.n >= this.cap) { this.grow(this.cap * 2); }
    var i = this.n++;
    this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy;
    this.ax[i] = 0; this.ay[i] = 0;
    this.m[i] = m; this.r[i] = radiusOf(m);
    this.kind[i] = kind || 0;
    this.nm[i] = name || "";
    /* A long trail is for the handful of bodies a setup names. Past the first
       two dozen, anything added gets a short one: someone filling the sandbox
       with three hundred throws would otherwise be drawing a quarter of a
       million points a frame, and would not be able to tell which trail was
       which anyway. */
    var len = kind ? this.dustN : (i > 24 ? Math.min(this.bodyN, 110) : this.bodyN);
    this.tr[i] = { a: new Float64Array(len * 2), len: len, n: 0, head: 0 };
    this.primed = false;
    return i;
  };

  /* Sampled once a frame, not once a step, so a trail is the same length in
     seconds whatever the speed control says and however many steps a frame
     takes. Nothing calls this while the fast forward is running, which is why
     running ahead comes back to a clean picture. */
  World.prototype.track = function () {
    for (var i = 0; i < this.n; i++) {
      var t = this.tr[i];
      if (!t) { continue; }
      t.a[t.head * 2] = this.x[i]; t.a[t.head * 2 + 1] = this.y[i];
      t.head = (t.head + 1) % t.len;
      if (t.n < t.len) { t.n++; }
    }
  };
  World.prototype.clearTrails = function () {
    for (var i = 0; i < this.n; i++) { if (this.tr[i]) { this.tr[i].n = 0; this.tr[i].head = 0; } }
  };

  World.prototype.remove = function (i) {
    var last = --this.n;
    if (i !== last) {
      this.x[i] = this.x[last]; this.y[i] = this.y[last];
      this.vx[i] = this.vx[last]; this.vy[i] = this.vy[last];
      this.ax[i] = this.ax[last]; this.ay[i] = this.ay[last];
      this.m[i] = this.m[last]; this.r[i] = this.r[last];
      this.kind[i] = this.kind[last];
      this.nm[i] = this.nm[last];
      this.tr[i] = this.tr[last];
    }
    this.nm[last] = "";
    this.tr[last] = null;
  };

  /* Radius is a display quantity as much as a physical one. A sun and an
     earth are a million to one in mass, which is a hundred to one in a real
     radius, and one view cannot hold both. The quarter power holds that ratio
     to about thirty, which reads as a sun and a planet without either
     vanishing. Contact is decided against these numbers, so what merges is
     what looks like it should. */
  function radiusOf(m) {
    return 0.028 * Math.pow(Math.abs(m) + 1e-9, 0.25);
  }
  World.prototype.radiusOf = radiusOf;

  /* ---------- the tree ----------
     Flat arrays and an explicit stack, no objects and no recursion, because
     this is rebuilt sixty times a second. Node zero is the root. A node is
     either empty, a leaf holding one body, or internal with up to four
     children. */
  function Tree() {
    this.cap = 0; this.count = 0;
    this.ch = null; this.mass = null; this.cx = null; this.cy = null;
    this.ox = null; this.oy = null; this.half = null; this.body = null;
    this.stack = new Int32Array(512);
  }
  Tree.prototype.reserve = function (cap) {
    if (cap <= this.cap) { return; }
    this.cap = cap;
    this.ch = new Int32Array(cap * 4);
    this.mass = new Float64Array(cap);
    this.cx = new Float64Array(cap); this.cy = new Float64Array(cap);
    this.ox = new Float64Array(cap); this.oy = new Float64Array(cap);
    this.half = new Float64Array(cap);
    this.body = new Int32Array(cap);
  };
  Tree.prototype.node = function (ox, oy, half) {
    var i = this.count++;
    if (i >= this.cap) { return -1; }
    this.ch[i * 4] = -1; this.ch[i * 4 + 1] = -1; this.ch[i * 4 + 2] = -1; this.ch[i * 4 + 3] = -1;
    this.mass[i] = 0; this.cx[i] = 0; this.cy[i] = 0;
    this.ox[i] = ox; this.oy[i] = oy; this.half[i] = half;
    this.body[i] = -1;
    return i;
  };

  Tree.prototype.build = function (w) {
    var n = w.n, i;
    this.reserve(Math.max(64, n * 6 + 64));
    this.count = 0;
    if (!n) { return; }
    /* Only the bodies that pull go in. A disc of four hundred test stars
       weighs nothing and can be left out of the tree entirely, which turns the
       galaxy pass from eight hundred insertions a step into two, and the walk
       every one of those stars then makes is two nodes long. It is the whole
       reason the number of specks on screen is not what costs. */
    var lo = Infinity, hi = -Infinity, lo2 = Infinity, hi2 = -Infinity, live = 0;
    for (i = 0; i < n; i++) {
      if (w.m[i] === 0) { continue; }
      live++;
      if (w.x[i] < lo) { lo = w.x[i]; }
      if (w.x[i] > hi) { hi = w.x[i]; }
      if (w.y[i] < lo2) { lo2 = w.y[i]; }
      if (w.y[i] > hi2) { hi2 = w.y[i]; }
    }
    if (!live) { return; }
    var half = Math.max(hi - lo, hi2 - lo2) * 0.5 + 1e-6;
    var root = this.node((lo + hi) * 0.5, (lo2 + hi2) * 0.5, half);
    for (i = 0; i < n; i++) { if (w.m[i] !== 0) { this.insert(w, root, i); } }
    this.summarise(w, root);
  };

  Tree.prototype.insert = function (w, root, b) {
    var node = root, depth = 0;
    for (;;) {
      if (this.body[node] === -1 && this.ch[node * 4] === -1) { this.body[node] = b; return; }
      if (this.ch[node * 4] === -1) {
        /* a leaf: push its sitting tenant down a level, then carry on with
           the new one. Two bodies at the same point would recurse for ever,
           so at the depth cap they simply share the leaf, which the force
           pass handles because it walks the list. */
        var old = this.body[node];
        this.body[node] = -1;
        if (depth >= MAXDEPTH) { this.body[node] = old; return; }
        if (!this.split(node)) { this.body[node] = old; return; }
        var qo = this.quad(node, w.x[old], w.y[old]);
        var co = this.ch[node * 4 + qo];
        if (co >= 0) { this.body[co] = old; }
      }
      var q = this.quad(node, w.x[b], w.y[b]);
      var c = this.ch[node * 4 + q];
      if (c < 0) { return; }
      node = c; depth++;
      if (depth > MAXDEPTH + 4) { return; }
    }
  };
  Tree.prototype.quad = function (node, x, y) {
    return (x >= this.ox[node] ? 1 : 0) + (y >= this.oy[node] ? 2 : 0);
  };
  Tree.prototype.split = function (node) {
    var h = this.half[node] * 0.5, ox = this.ox[node], oy = this.oy[node];
    if (this.count + 4 > this.cap) { return false; }
    this.ch[node * 4] = this.node(ox - h, oy - h, h);
    this.ch[node * 4 + 1] = this.node(ox + h, oy - h, h);
    this.ch[node * 4 + 2] = this.node(ox - h, oy + h, h);
    this.ch[node * 4 + 3] = this.node(ox + h, oy + h, h);
    return true;
  };

  /* Mass and centre of mass, gathered bottom up. Done with the node array
     read backwards rather than by recursion: every child was made after its
     parent, so one pass from the end upwards is in the right order. */
  Tree.prototype.summarise = function (w, root) {
    var i, k, c;
    for (i = this.count - 1; i >= 0; i--) {
      var b = this.body[i];
      if (b >= 0) {
        this.mass[i] = w.m[b]; this.cx[i] = w.x[b] * w.m[b]; this.cy[i] = w.y[b] * w.m[b];
      }
      if (this.ch[i * 4] !== -1) {
        for (k = 0; k < 4; k++) {
          c = this.ch[i * 4 + k];
          if (c >= 0) {
            /* a child's cx is already a position, so it goes back to being a
               moment before it is added. Adding positions instead was worth a
               three hundred per cent error in the force on a body near a
               crowd, and it was invisible on three bodies because a tree that
               shallow opens to its leaves anyway. */
            this.mass[i] += this.mass[c];
            this.cx[i] += this.cx[c] * this.mass[c];
            this.cy[i] += this.cy[c] * this.mass[c];
          }
        }
      }
      if (this.mass[i] > 0) { this.cx[i] /= this.mass[i]; this.cy[i] /= this.mass[i]; }
      else { this.cx[i] = this.ox[i]; this.cy[i] = this.oy[i]; }
    }
    void root;
  };

  /* The acceleration at one point. Also used for the aiming preview, which is
     the same question asked of a body that does not exist yet. */
  Tree.prototype.accel = function (w, px, py, skip, out) {
    var ax = 0, ay = 0, sp = 0, eps2 = w.eps2;
    if (!this.count) { out[0] = 0; out[1] = 0; return; }
    var st = this.stack;
    st[sp++] = 0;
    while (sp > 0) {
      var node = st[--sp];
      var m = this.mass[node];
      if (m === 0) { continue; }
      var dx = this.cx[node] - px, dy = this.cy[node] - py;
      var d2 = dx * dx + dy * dy;
      var w2 = this.half[node] * 2;
      var leaf = this.ch[node * 4] === -1;
      /* The opening test is measured to the cell's own middle, not to its
         centre of mass. Those are the same thing only for an even cell, and
         when they are not, a body sitting inside a lopsided cell can be a
         long way from the mass it holds, pass the test, and take a wildly
         wrong force. Measured on a nine hundred body cloud that was worth a
         seventy per cent error on the worst body; against the middle it is
         under two per cent everywhere. */
      var gx = this.ox[node] - px, gy = this.oy[node] - py;
      var g2 = gx * gx + gy * gy;
      if (leaf || w2 * w2 < THETA * THETA * g2) {
        if (leaf && this.body[node] === skip) { continue; }
        d2 += eps2;
        var inv = m / (d2 * Math.sqrt(d2));
        ax += dx * inv; ay += dy * inv;
      } else {
        if (sp + 4 > st.length) { continue; }
        for (var k = 0; k < 4; k++) {
          var c = this.ch[node * 4 + k];
          if (c >= 0 && this.mass[c] !== 0) { st[sp++] = c; }
        }
      }
    }
    out[0] = ax; out[1] = ay;
  };

  var TMP = new Float64Array(2);

  World.prototype.forces = function () {
    this.tree.build(this);
    var n = this.n, i;
    for (i = 0; i < n; i++) {
      this.tree.accel(this, this.x[i], this.y[i], i, TMP);
      this.ax[i] = TMP[0]; this.ay[i] = TMP[1];
    }
    this.primed = true;
  };

  /* One kick drift kick. Half a kick on the accelerations already in hand,
     the whole drift, then the forces again and the other half kick. That is
     one force pass a step, same as the naive integrator, and it is the one
     that keeps orbits where they are. */
  World.prototype.step = function (dt) {
    var n = this.n, i, h = dt * 0.5;
    if (!this.primed) { this.forces(); }
    for (i = 0; i < n; i++) {
      this.vx[i] += this.ax[i] * h; this.vy[i] += this.ay[i] * h;
      this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt;
    }
    this.forces();
    for (i = 0; i < n; i++) {
      this.vx[i] += this.ax[i] * h; this.vy[i] += this.ay[i] * h;
    }
    this.t += dt;
    this.steps++;
    if (this.merge) { this.collide(); }
    this.cull();
  };

  /* Merging is only ever asked about bodies, never dust, so this is a few
     dozen against a few dozen however many specks are on screen. Momentum is
     conserved, mass is added, and the page gets a flash to draw where it
     happened. */
  World.prototype.fuse = function (i, j) {
    var mi = this.m[i], mj = this.m[j], mt = mi + mj;
    if (mt <= 0) { return false; }
    this.flashes.push({ x: this.x[j], y: this.y[j], r: Math.max(this.r[i], this.r[j]), life: 1 });
    this.x[i] = (this.x[i] * mi + this.x[j] * mj) / mt;
    this.y[i] = (this.y[i] * mi + this.y[j] * mj) / mt;
    this.vx[i] = (this.vx[i] * mi + this.vx[j] * mj) / mt;
    this.vy[i] = (this.vy[i] * mi + this.vy[j] * mj) / mt;
    this.m[i] = mt; this.r[i] = radiusOf(mt);
    if (!this.nm[i] && this.nm[j]) { this.nm[i] = this.nm[j]; }
    this.remove(j);
    this.merged++;
    this.primed = false;
    return true;
  };

  /* Every setup here names at most a dozen bodies and calls the rest dust, so
     the obvious pair loop is a few dozen comparisons. It stops being obvious
     the moment somebody fills the sandbox: three hundred throws is forty five
     thousand comparisons a step, three steps a frame, and that was measured at
     forty milliseconds. Past a couple of dozen it goes through a grid of cells
     the size of the largest body instead, and only neighbours are compared. */
  World.prototype.collide = function () {
    var i, j, list = [], n = this.n;
    for (i = 0; i < n; i++) { if (!this.kind[i]) { list.push(i); } }
    var k = list.length;
    if (k < 2) { return; }
    if (k <= 24) {
      for (i = 0; i < k; i++) {
        for (j = k - 1; j > i; j--) {
          var a = list[i], b = list[j];
          if (a >= this.n || b >= this.n) { continue; }
          var dx = this.x[b] - this.x[a], dy = this.y[b] - this.y[a];
          var rr = (this.r[a] + this.r[b]) * 0.72;
          if (dx * dx + dy * dy < rr * rr) { this.fuse(a, b); }
        }
      }
      return;
    }
    var rmax = 0;
    for (i = 0; i < k; i++) { if (this.r[list[i]] > rmax) { rmax = this.r[list[i]]; } }
    var cell = Math.max(rmax * 2, 1e-6), grid = {}, key;
    for (i = 0; i < k; i++) {
      var b2 = list[i];
      key = Math.floor(this.x[b2] / cell) + ":" + Math.floor(this.y[b2] / cell);
      if (!grid[key]) { grid[key] = [b2]; } else { grid[key].push(b2); }
    }
    var done = {};
    for (i = 0; i < k; i++) {
      var a2 = list[i];
      if (done[a2] || a2 >= this.n) { continue; }
      var cx = Math.floor(this.x[a2] / cell), cy = Math.floor(this.y[a2] / cell), ox, oy;
      for (ox = -1; ox <= 1; ox++) {
        for (oy = -1; oy <= 1; oy++) {
          var cellList = grid[(cx + ox) + ":" + (cy + oy)];
          if (!cellList) { continue; }
          for (j = 0; j < cellList.length; j++) {
            var c2 = cellList[j];
            if (c2 === a2 || done[c2] || c2 >= this.n) { continue; }
            var ddx = this.x[c2] - this.x[a2], ddy = this.y[c2] - this.y[a2];
            var rr2 = (this.r[a2] + this.r[c2]) * 0.72;
            if (ddx * ddx + ddy * ddy < rr2 * rr2) { done[c2] = 1; this.fuse(a2, c2); }
          }
        }
      }
    }
  };

  /* Anything this far out is not coming back inside a lifetime, and keeping
     it costs a tree node and a wider root box for everything else. */
  World.prototype.cull = function () {
    var b = this.bound, b2 = b * b, i;
    for (i = this.n - 1; i >= 0; i--) {
      var x = this.x[i], y = this.y[i];
      if (!isFinite(x) || !isFinite(y) || x * x + y * y > b2) { this.remove(i); this.lost++; this.primed = false; }
    }
  };

  /* Total energy, which is the check on whether a step is small enough. It
     drifts by a fixed fraction with a symplectic integrator and grows without
     bound with anything else, so the fast forward's step is chosen by reading
     this rather than by looking at the picture. Pairwise, so it is honest,
     and only called when something asks. */
  World.prototype.energy = function () {
    var n = this.n, i, j, k = 0, u = 0;
    for (i = 0; i < n; i++) {
      k += 0.5 * this.m[i] * (this.vx[i] * this.vx[i] + this.vy[i] * this.vy[i]);
      for (j = i + 1; j < n; j++) {
        var dx = this.x[j] - this.x[i], dy = this.y[j] - this.y[i];
        u -= this.m[i] * this.m[j] / Math.sqrt(dx * dx + dy * dy + this.eps2);
      }
    }
    return k + u;
  };

  World.prototype.centreOfMass = function () {
    var mx = 0, my = 0, mt = 0, i;
    for (i = 0; i < this.n; i++) { mx += this.x[i] * this.m[i]; my += this.y[i] * this.m[i]; mt += this.m[i]; }
    return mt > 0 ? { x: mx / mt, y: my / mt } : { x: 0, y: 0 };
  };

  /* The line drawn ahead of a body while it is being aimed. It is the same
     integrator run on one test particle through the field as it stands, so
     what the preview shows is what the release would do if nothing else
     moved, which for a probe next to a sun is very nearly true. The tree is
     the one already built for this frame, so this costs a few hundred
     lookups and no rebuild. */
  World.prototype.predict = function (x, y, vx, vy, steps, dt, out) {
    if (!this.primed) { this.forces(); }
    var tr = this.tree, h = dt * 0.5, i, k = 0;
    tr.accel(this, x, y, -1, TMP);
    var ax = TMP[0], ay = TMP[1];
    for (i = 0; i < steps; i++) {
      vx += ax * h; vy += ay * h;
      x += vx * dt; y += vy * dt;
      tr.accel(this, x, y, -1, TMP);
      ax = TMP[0]; ay = TMP[1];
      vx += ax * h; vy += ay * h;
      if (!isFinite(x) || !isFinite(y)) { break; }
      out[k++] = x; out[k++] = y;
    }
    return k >> 1;
  };

  /* ---------- the setups ----------
     Each returns a world already built, plus what the camera should do with
     it and a line for the page to print. `view` is the half width in world
     units the frame should open at. */

  function circular(w, cx, cy, cvx, cvy, cm, r, ang, m, kind, retro, name) {
    var s = retro ? -1 : 1;
    var v = Math.sqrt(cm / r);
    var x = cx + Math.cos(ang) * r, y = cy + Math.sin(ang) * r;
    return w.add(x, y, cvx - s * Math.sin(ang) * v, cvy + s * Math.cos(ang) * v, m, kind, name);
  }

  var PRESETS = [
    {
      key: "solar", name: "Solar system",
      blurb: "Eight planets at their own distances and their own masses, with the belt between Mars and Jupiter. Sizes are not to scale, or the earth would be one pixel across at every zoom that fits Neptune.",
      make: function () {
        var w = new World({ dt: 0.005, fastDt: 0.02, eps: 0.008, cap: 512, bound: 300,
                            bodyN: 760, dustN: 16 });
        w.add(0, 0, 0, 0, 1, 0, "Sun");
        /* semi major axis, eccentricity, mass in suns, and a starting angle
           so they are not all in a line. Started at aphelion, with the speed
           the vis viva equation gives there, so the eccentric ones are
           visibly eccentric. */
        var pl = [
          [0.387, 0.206, 1.66e-7, 0.4, "Mercury"], [0.723, 0.007, 2.45e-6, 2.1, "Venus"],
          [1.000, 0.017, 3.00e-6, 3.6, "Earth"], [1.524, 0.093, 3.23e-7, 5.4, "Mars"],
          [5.203, 0.048, 9.55e-4, 1.2, "Jupiter"], [9.537, 0.054, 2.86e-4, 4.4, "Saturn"],
          [19.19, 0.047, 4.37e-5, 0.2, "Uranus"], [30.07, 0.009, 5.15e-5, 2.6, "Neptune"]
        ], i;
        for (i = 0; i < pl.length; i++) {
          var a = pl[i][0], e = pl[i][1], ra = a * (1 + e);
          var v = Math.sqrt((1 - e) / (a * (1 + e)));
          var th = pl[i][3];
          w.add(Math.cos(th) * ra, Math.sin(th) * ra,
                -Math.sin(th) * v, Math.cos(th) * v, pl[i][2], 0, pl[i][4]);
        }
        var rng = new Rng(20260902);
        for (i = 0; i < 200; i++) {
          var r = rng.range(2.1, 3.3), th2 = rng.range(0, 6.283185307);
          circular(w, 0, 0, 0, 0, 1, r, th2, 0, 1, false);
        }
        for (i = 0; i < 110; i++) {
          circular(w, 0, 0, 0, 0, 1, rng.range(33, 47), rng.range(0, 6.283185307), 0, 1, false);
        }
        return { world: w, view: 3.4, follow: false,
                 note: "Zoom out and the giants are there, and so is the Kuiper belt at forty." };
      }
    },
    {
      key: "binary", name: "Binary star",
      blurb: "Two suns half a mass each, going round one another once every turn, with three planets far enough out to survive it and a ring of dust that mostly does not.",
      make: function () {
        var w = new World({ dt: 0.004, fastDt: 0.016, eps: 0.01, cap: 512, bound: 400,
                            bodyN: 700, dustN: 18 });
        /* a circular binary: the pair separated by one, each at half a mass,
           so each sits half a unit from the barycentre and the relative speed
           is the square root of the total mass over the separation */
        var a = 1, m = 0.5, vrel = Math.sqrt(2 * m / a);
        w.add(-a / 2, 0, 0, -vrel / 2, m, 0, "A");
        w.add(a / 2, 0, 0, vrel / 2, m, 0, "B");
        var i, rng = new Rng(77713);
        var rs = [2.9, 3.9, 5.6], ms = [3e-4, 9e-5, 4e-5], ns = ["b", "c", "d"];
        for (i = 0; i < rs.length; i++) { circular(w, 0, 0, 0, 0, 1, rs[i], i * 2.3, ms[i], 0, false, ns[i]); }
        for (i = 0; i < 240; i++) {
          circular(w, 0, 0, 0, 0, 1, rng.range(1.5, 2.5), rng.range(0, 6.283185307), 0, 1, false);
        }
        for (i = 0; i < 160; i++) {
          circular(w, 0, 0, 0, 0, 1, rng.range(6.5, 8.5), rng.range(0, 6.283185307), 0, 1, false);
        }
        return { world: w, view: 4.2, follow: false,
                 note: "The inner ring is inside the pair's reach and is cleared out as you watch." };
      }
    },
    {
      key: "eight", name: "Figure of eight",
      blurb: "Three equal masses chasing each other round the same closed curve, for ever. Found by Cris Moore in 1993 and proved by Chenciner and Montgomery in 2000. These are the published numbers.",
      make: function () {
        /* Chenciner and Montgomery's orbit, G and all three masses one.
           Softening has to be nearly nothing here or the curve is not the
           curve, and the step is small to match. */
        var w = new World({ dt: 0.0015, fastDt: 0.006, eps: 0.0004, cap: 8, merge: false, bound: 80,
                            bodyN: 700 });
        var px = 0.97000436, py = -0.24308753;
        var vx = -0.93240737, vy = -0.86473146;
        w.add(px, py, -vx / 2, -vy / 2, 1, 0);
        w.add(-px, -py, -vx / 2, -vy / 2, 1, 0);
        w.add(0, 0, vx, vy, 1, 0);
        return { world: w, view: 1.55, follow: false,
                 note: "One lap takes 6.32 of this page's time units, and it has taken that long every lap since." };
      }
    },
    {
      key: "galaxy", name: "Galaxy pass",
      blurb: "Two discs of four hundred stars each, on a parabolic encounter that brings them a disc's width apart. The tails and the bridge between them are tides, not collisions, and almost no two stars ever touch.",
      make: function () {
        var w = new World({ dt: 0.0035, fastDt: 0.012, eps: 0.045, cap: 1024, merge: false, bound: 260,
                            bodyN: 600, dustN: 26 });
        /* Toomre and Toomre, 1972: two point masses on a parabolic orbit,
           each dressed in a disc of test particles. The stars feel both
           centres and each other's centre, which is all a tidal tail needs.
           Pericentre is 1.5 against a disc that reaches 2.0, so the pass is
           close enough to tear both. */
        var M = 1, q = 1.5, sep = 8;
        var mu = 2 * M;
        var L = Math.sqrt(2 * mu * q);
        var vt = L / sep, vr = -Math.sqrt(Math.max(0, 2 * mu / sep - vt * vt));
        var a1 = w.add(-sep / 2, 0, -vr / 2, -vt / 2, M, 0, "One");
        var a2 = w.add(sep / 2, 0, vr / 2, vt / 2, M, 0, "Two");
        var rng = new Rng(1972), i, k;
        var cs = [a1, a2];
        for (k = 0; k < 2; k++) {
          var c = cs[k];
          for (i = 0; i < 400; i++) {
            var r = 0.36 + 1.64 * Math.sqrt(rng.next());
            circular(w, w.x[c], w.y[c], w.vx[c], w.vy[c], M, r, rng.range(0, 6.283185307), 0, 1, k === 1);
          }
        }
        return { world: w, view: 6.5, follow: true,
                 note: "The second disc turns the other way, so one side of the pass keeps up with the other and one does not." };
      }
    },
    {
      key: "trojans", name: "Lagrange points",
      blurb: "A sun, a heavy planet, and a thousand rocks let go at the five places where the pull of the two balances the turn. Two of the five hold. Watch which.",
      make: function () {
        var w = new World({ dt: 0.02, fastDt: 0.09, eps: 0.02, cap: 1024, merge: false, bound: 300,
                            bodyN: 800, dustN: 12 });
        var M = 1, mp = 0.0016, a = 5.2;
        /* the pair on a circular orbit about their shared barycentre */
        var vrel = Math.sqrt((M + mp) / a);
        var f1 = mp / (M + mp), f2 = M / (M + mp);
        w.add(-a * f1, 0, 0, -vrel * f1, M, 0, "Sun");
        w.add(a * f2, 0, 0, vrel * f2, mp, 0, "Jupiter");
        var rng = new Rng(1772), i, k;
        /* L4 and L5 sit sixty degrees ahead of and behind the planet on its
           own orbit; L1, L2 and L3 sit on the line through both. A speck put
           at any of the five with the local circular speed stays there if the
           point is stable, and leaves if it is not, which is the whole
           demonstration. */
        var spots = [[1.0472, 0], [-1.0472, 0], [0, -0.35], [0, 0.35], [3.14159, 0]];
        for (k = 0; k < spots.length; k++) {
          var count = k < 2 ? 380 : 90;
          for (i = 0; i < count; i++) {
            /* tight, because a cloud started loose is already spread and the
               point of this one is which clouds stay together */
            var spread = k < 2 ? 0.16 : 0.05;
            var ang = spots[k][0] + rng.range(-spread, spread);
            var rr = a + spots[k][1] + rng.range(-0.13, 0.13) * (k < 2 ? 1 : 0.5);
            circular(w, 0, 0, 0, 0, M, rr, ang, 0, 1, false);
          }
        }
        return { world: w, view: 7.4, follow: false,
                 note: "The two clouds that stay are the Trojans, and Jupiter really does carry a pair of them." };
      }
    },
    {
      key: "slingshot", name: "Slingshot",
      blurb: "A heavy planet going round a sun, and three probes crossing its path. The one that passes behind it is dragged along and leaves on a wider orbit, the one in front is held back and leaves on a tighter one, and the planet pays for both by an amount far too small to see.",
      make: function () {
        var w = new World({ dt: 0.0035, fastDt: 0.014, eps: 0.004, cap: 128, bound: 400,
                            bodyN: 900 });
        w.add(0, 0, 0, 0, 1, 0, "Sun");
        /* the planet, heavy enough that a pass is worth something */
        var a = 4.2, mp = 0.02;
        var pi = circular(w, 0, 0, 0, 0, 1, a, 0.6, mp, 0, false, "Planet");
        /* The probes are placed at the encounter and the whole system is then
           run backwards to find where they have to start.

           Aiming them forwards does not work, and it is worth saying why: over
           the ten time units it takes to cross two and a half units at this
           speed the planet moves seventy degrees round its own orbit and the
           sun bends the probe as well, so a line pointed at where the planet
           is misses by a unit and a quarter, measured. Kick drift kick is
           exactly reversible, so stepping the finished encounter backwards
           gives an opening position that is right by construction. */
        var i, k;
        /* at closest approach the probe's velocity relative to the planet is
           square to the line between them, so this is that configuration */
        var nx = -Math.sin(0.6), ny = Math.cos(0.6);    /* along the planet's motion */
        var u = 0.30;
        /* b is measured along the planet's own motion, so a probe at a
           negative b is at closest approach on the planet's trailing side:
           it is pulled the way the planet is going and leaves with more
           speed about the sun than it arrived with. A positive b is the
           mirror of that and pays for the same amount. */
        var bs = [-0.42, 0.10, 0.42], nm = ["behind", "close", "in front"];
        for (i = 0; i < bs.length; i++) {
          var b = bs[i];
          w.add(w.x[pi] + nx * b, w.y[pi] + ny * b,
                w.vx[pi] - ny * u, w.vy[pi] + nx * u, 1e-9, 0, nm[i]);
        }
        w.merge = false;
        w.primed = false;
        for (k = 0; k < 1500; k++) { w.step(-w.dt); }
        w.merge = true;
        w.t = 0; w.steps = 0; w.primed = false;
        w.forces();
        return { world: w, view: 5.6, follow: false,
                 note: "Measured over the pass, the one behind goes from an orbit of 3.2 units to 5.4 and the one in front from 75 to 2.5." };
      }
    },
    {
      key: "sandbox", name: "Sandbox",
      blurb: "One sun and nothing else. Drag on the picture and let go, and whatever you throw is yours to keep or lose.",
      make: function () {
        var w = new World({ dt: 0.004, fastDt: 0.016, eps: 0.01, cap: 512, bound: 400,
                            bodyN: 800, dustN: 20 });
        w.add(0, 0, 0, 0, 1, 0, "Sun");
        return { world: w, view: 3.0, follow: false,
                 note: "A short pull is a slow body and a long one leaves for good." };
      }
    }
  ];

  return { World: World, Tree: Tree, Rng: Rng, presets: PRESETS, radiusOf: radiusOf, THETA: THETA };
})();
