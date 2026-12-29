/* The noise machine's audio, all of it, inside one AudioWorklet processor.

   Why one processor rather than a graph of oscillators and buffers. This page
   is meant to be left running for eight hours in a dark room. A rain bed built
   the obvious way, one AudioBufferSourceNode per drop, would create and throw
   away about nine hundred thousand nodes in a night; a bed built out of looping
   buffers reveals its loop to anyone still awake. Everything here is generated
   sample by sample from a fixed set of pre-allocated voices, so a night costs
   exactly the same as a minute: no allocation on the audio thread, no garbage,
   no seam to click at, and nothing that can repeat because nothing is stored.

   Every slow modulation in the file is an Ornstein-Uhlenbeck process, which is
   an AR(1) with a known stationary variance rather than a random walk. That is
   the difference between a fan that is still a fan at 6 a.m. and one that has
   wandered off. Each is clamped as well, so the worst case is bounded, not
   merely unlikely. Phases wrap, counters are frame counts rather than seconds,
   and nothing in here accumulates.

   The file is a classic script with no imports, so the test harness can load it
   in node with three stubs and run eight hours of audio through it in a minute.

   Colours. All five sloped colours come out of one filter: a ladder of ten
   first order sections, each a real zero above a real pole, whose analogue
   corner frequencies were fitted numerically (.nm-scratch/design.mjs) against a
   -3 dB per octave line. Pink is the ladder; brown is the ladder twice; blue is
   the ladder with its poles and zeros exchanged, which is its exact reciprocal;
   violet is that twice. A Voss-McCartney generator was the other candidate and
   was not used: its accuracy is limited by how many octaves of tree you are
   willing to sum, its top octave is always wrong, and the counter that drives
   it is periodic, which is precisely the property this page cannot have. The
   ladder has no period at all, is flat to within a fraction of a decibel of the
   target line, and costs ten multiply-adds a sample.

   Grey is the odd one and is described where it is built. */
(function () {
  "use strict";

  var RQ = 128;                     /* the render quantum, fixed by the spec */

  /* ---------------- the kit ---------------- */

  /* xorshift32. Math.random cannot be seeded, and a seeded generator is what
     lets a preset link sound the same on two machines for the first few
     seconds and lets a test be repeated. */
  function Rng(seed) { this.s = (seed >>> 0) || 0x9e3779b9; }
  Rng.prototype.u = function () {
    var x = this.s;
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    this.s = x;
    return x * 2.3283064365386963e-10;
  };
  Rng.prototype.bi = function () { return this.u() * 2 - 1; };
  Rng.prototype.range = function (a, b) { return a + (b - a) * this.u(); };
  /* frequencies are always drawn on a log scale: uniform in Hz puts nearly
     every draw in the top octave and the bed loses its bottom */
  Rng.prototype.logRange = function (a, b) { return a * Math.pow(b / a, this.u()); };
  /* unit variance, hard bounded at three sigma. Three uniforms rather than a
     Box-Muller pair because the bound is the point: a Gaussian source has no
     worst case, and the headroom the whole page runs at would have to be set
     for a peak that never quite arrives. */
  Rng.prototype.white = function () { return this.u() * 2 - 1 + (this.u() * 2 - 1) + (this.u() * 2 - 1); };

  /* One first order section: a real zero over a real pole, bilinear with both
     corners pre-warped so each lands on the frequency it was designed for
     whatever rate the browser hands out. Without the pre-warp the whole ladder
     slides when a machine reports 44100 instead of 48000, and the slope slides
     with it. */
  function secCoeffs(fz, fp, fs, out) {
    var kz = 1 / Math.tan(Math.PI * Math.min(fz, fs * 0.49) / fs);
    var kp = 1 / Math.tan(Math.PI * Math.min(fp, fs * 0.49) / fs);
    var d = 1 + kp;
    out[0] = (1 + kz) / d; out[1] = (1 - kz) / d; out[2] = (1 - kp) / d;
  }

  function Ladder(pairs, fs, invert) {
    var n = pairs.length, c = [0, 0, 0];
    this.n = n;
    this.b0 = new Float64Array(n); this.b1 = new Float64Array(n); this.a1 = new Float64Array(n);
    this.x1 = new Float64Array(n); this.y1 = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      var fp = invert ? pairs[i][1] : pairs[i][0];
      var fz = invert ? pairs[i][0] : pairs[i][1];
      secCoeffs(fz, fp, fs, c);
      this.b0[i] = c[0]; this.b1[i] = c[1]; this.a1[i] = c[2];
    }
  }
  Ladder.prototype.p = function (x) {
    var b0 = this.b0, b1 = this.b1, a1 = this.a1, x1 = this.x1, y1 = this.y1;
    for (var i = 0, n = this.n; i < n; i++) {
      var y = b0[i] * x + b1[i] * x1[i] - a1[i] * y1[i];
      x1[i] = x; y1[i] = y; x = y;
    }
    return x;
  };
  /* gain at one frequency, so a colour can be trimmed to a known level rather
     than to a number somebody typed */
  Ladder.prototype.magAt = function (f, fs) {
    var w = 2 * Math.PI * f / fs, cw = Math.cos(w), sw = Math.sin(w), m = 1;
    for (var i = 0; i < this.n; i++) {
      var nr = this.b0[i] + this.b1[i] * cw, ni = -this.b1[i] * sw;
      var dr = 1 + this.a1[i] * cw, di = -this.a1[i] * sw;
      m *= Math.sqrt(nr * nr + ni * ni) / Math.sqrt(dr * dr + di * di);
    }
    return m;
  };

  /* Topology preserving state variable filter (Zavalishin). Used for every
     filter inside a bed because its cutoff can be moved every block without a
     click and without going unstable, which a direct form biquad will not
     survive when a wave is opening a lowpass from 600 Hz to 5 kHz in a second. */
  function Svf() {
    this.k = 1; this.a1 = 0; this.a2 = 0; this.a3 = 0;
    this.ic1 = 0; this.ic2 = 0;
    this.lp = 0; this.bp = 0; this.hp = 0;
  }
  Svf.prototype.set = function (fc, q, fs) {
    var f = fc < 6 ? 6 : (fc > fs * 0.47 ? fs * 0.47 : fc);
    var g = Math.tan(Math.PI * f / fs);
    var k = 1 / q;
    this.k = k;
    this.a1 = 1 / (1 + g * (g + k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
    return this;
  };
  Svf.prototype.p = function (v0) {
    var v3 = v0 - this.ic2;
    var v1 = this.a1 * this.ic1 + this.a2 * v3;
    var v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.lp = v2; this.bp = v1; this.hp = v0 - this.k * v1 - v2;
    return v2;
  };

  /* Ornstein-Uhlenbeck: mean reverting, stationary variance exactly sigma
     squared, clamped at three and a bit sigma so the worst case is a number
     rather than a hope. Stepped once a block; the value it produces is ramped
     across the block by whatever uses it. */
  function Ou(tau, sigma, rng, dt) {
    this.a = Math.exp(-dt / tau);
    this.s = sigma * Math.sqrt(1 - this.a * this.a);
    this.rng = rng; this.v = 0; this.lim = 3.3 * sigma;
  }
  Ou.prototype.next = function () {
    var v = this.a * this.v + this.s * this.rng.white();
    this.v = v > this.lim ? this.lim : (v < -this.lim ? -this.lim : v);
    return this.v;
  };

  function db2g(d) { return Math.pow(10, d / 20); }

  /* An exponential gap in samples for a Poisson arrival process, capped so a
     draw from the far tail cannot leave a bed silent for a minute. */
  function gapFor(rate, rng, fs) {
    var g = -Math.log(1 - rng.u() * 0.9999) / rate;
    if (g > 6 / rate) { g = 6 / rate; }
    var s = Math.floor(g * fs);
    return s < 1 ? 1 : s;
  }

  /* The peak of d1^n - d2^n, the envelope every event in the file uses. It is
     the value at the sample where the two exponentials have the same slope. */
  function envPeak(d1, d2) {
    if (!(d2 < d1) || d1 >= 1 || d2 <= 0) { return 1; }
    var l1 = Math.log(d1), l2 = Math.log(d2);
    var ns = Math.log(l1 / l2) / (l2 - l1);
    var pk = Math.exp(l1 * ns) - Math.exp(l2 * ns);
    return pk > 1e-4 ? pk : 1;
  }

  /* A pool of short bandpassed noise events: drops, crackles, rail joints.
     Fixed size, no allocation, and the envelope is the difference of two
     exponentials so every voice starts at exactly zero. That is what keeps a
     bed free of clicks: an event that begins at its peak is a step, and a step
     through a bandpass is still a tick you can hear on headphones at 3 a.m. */
  function Voices(n) {
    this.n = n;
    this.on = new Uint8Array(n);
    this.act = new Int32Array(n); this.nact = 0;
    this.e1 = new Float64Array(n); this.e2 = new Float64Array(n);
    this.d1 = new Float64Array(n); this.d2 = new Float64Array(n);
    this.amp = new Float64Array(n);
    this.gl = new Float64Array(n); this.gr = new Float64Array(n);
    this.k = new Float64Array(n);
    this.A1 = new Float64Array(n); this.A2 = new Float64Array(n); this.A3 = new Float64Array(n);
    this.ic1 = new Float64Array(n); this.ic2 = new Float64Array(n);
    this.rr = 0;
  }
  /* fc centre, q, decay and attack in seconds, amp, pan -1..1 */
  Voices.prototype.fire = function (fs, fc, q, dec, att, amp, pan) {
    var i = -1;
    for (var t = 0; t < this.n; t++) { if (!this.on[t]) { i = t; break; } }
    if (i < 0) { i = this.rr; this.rr = (this.rr + 1) % this.n; }   /* steal the oldest */
    var f = fc < 20 ? 20 : (fc > fs * 0.45 ? fs * 0.45 : fc);
    var g = Math.tan(Math.PI * f / fs), k = 1 / q;
    this.k[i] = k;
    this.A1[i] = 1 / (1 + g * (g + k));
    this.A2[i] = g * this.A1[i];
    this.A3[i] = g * this.A2[i];
    this.ic1[i] = 0; this.ic2[i] = 0;
    this.e1[i] = 1; this.e2[i] = 1;
    this.d1[i] = Math.exp(-1 / (dec * fs));
    this.d2[i] = Math.exp(-1 / (Math.max(att, 3e-5) * fs));
    /* The difference of two exponentials peaks below one, at the sample where
       their slopes match, so normalise by that: amp then means the peak of the
       event and keeps its meaning when the attack or the decay changes. */
    this.amp[i] = amp / envPeak(this.d1[i], this.d2[i]);
    var p = pan < -1 ? -1 : (pan > 1 ? 1 : pan);
    this.gl[i] = Math.cos((p + 1) * 0.25 * Math.PI);
    this.gr[i] = Math.sin((p + 1) * 0.25 * Math.PI);
    this.on[i] = 1;
    return i;
  };
  Voices.prototype.gather = function () {
    var m = 0;
    for (var i = 0; i < this.n; i++) { if (this.on[i]) { this.act[m++] = i; } }
    this.nact = m;
    return m;
  };
  /* adds into L and R, with the bed gain ramped across the block */
  Voices.prototype.render = function (L, R, n, rng, g0, gInc) {
    if (this.gather() === 0) { return; }
    var act = this.act, na = this.nact;
    var on = this.on, e1 = this.e1, e2 = this.e2, d1 = this.d1, d2 = this.d2;
    var amp = this.amp, gl = this.gl, gr = this.gr, k = this.k;
    var A1 = this.A1, A2 = this.A2, A3 = this.A3, ic1 = this.ic1, ic2 = this.ic2;
    var g = g0;
    for (var i = 0; i < n; i++, g += gInc) {
      var w = rng.white(), sl = 0, sr = 0;
      for (var a = 0; a < na; a++) {
        var v = act[a];
        var v3 = w - ic2[v];
        var v1 = A1[v] * ic1[v] + A2[v] * v3;
        var v2 = ic2[v] + A2[v] * ic1[v] + A3[v] * v3;
        ic1[v] = 2 * v1 - ic1[v];
        ic2[v] = 2 * v2 - ic2[v];
        var ea = e1[v] * d1[v], eb = e2[v] * d2[v];
        e1[v] = ea; e2[v] = eb;
        var s = v1 * k[v] * (ea - eb) * amp[v];
        sl += s * gl[v]; sr += s * gr[v];
      }
      L[i] += sl * g; R[i] += sr * g;
    }
    /* retire spent voices once a block, not once a sample */
    for (var b = 0; b < na; b++) {
      var q = act[b];
      if (e1[q] < 2.2e-4) { on[q] = 0; ic1[q] = 0; ic2[q] = 0; e1[q] = 0; e2[q] = 0; }
    }
  };

  /* A queue of impacts waiting to happen, so one event can schedule a group:
     a bogie is two axles a tenth of a second apart and the carriage has two
     bogies. Fixed size, counted down a block at a time. */
  function Pending(n) {
    this.n = n;
    this.on = new Uint8Array(n);
    this.left = new Float64Array(n);
    this.fc = new Float64Array(n); this.q = new Float64Array(n);
    this.dec = new Float64Array(n); this.att = new Float64Array(n);
    this.amp = new Float64Array(n); this.pan = new Float64Array(n);
  }
  Pending.prototype.push = function (delay, fc, q, dec, att, amp, pan) {
    for (var i = 0; i < this.n; i++) {
      if (this.on[i]) { continue; }
      this.on[i] = 1; this.left[i] = delay;
      this.fc[i] = fc; this.q[i] = q; this.dec[i] = dec; this.att[i] = att;
      this.amp[i] = amp; this.pan[i] = pan;
      return;
    }
  };
  Pending.prototype.tick = function (n, voices, fs) {
    for (var i = 0; i < this.n; i++) {
      if (!this.on[i]) { continue; }
      this.left[i] -= n;
      if (this.left[i] <= 0) {
        this.on[i] = 0;
        voices.fire(fs, this.fc[i], this.q[i], this.dec[i], this.att[i], this.amp[i], this.pan[i]);
      }
    }
  };

  /* ---------------- the colours ---------------- */

  /* Ten first order sections whose analogue corners were fitted against a -3 dB
     per octave line, one table per sample rate. One table for all rates was
     tried and could not do better than about half a decibel: the bilinear
     transform compresses the top of the band by a different amount at each
     rate and the fit leans on that compression. Forty numbers buys every rate
     a ladder inside a hundredth of a decibel. Each entry is [pole, zero] in Hz;
     the zero above the pole falls, the pair exchanged rises. */
  var LADDERS = {
    44100: [[11.006, 22.467], [35.097, 49.767], [67.053, 83.258], [100.201, 140.29], [237.014, 424.953], [739.209, 1115.5], [1446.312, 1946.272], [2976.325, 4250.128], [5195.481, 6837.502], [10431.442, 12906.834]],
    48000: [[14.495, 31.476], [20.788, 22.099], [57.001, 69.957], [79.179, 119.018], [203.485, 340.305], [524.845, 780.524], [1246.214, 1916.534], [2140.538, 2492.792], [4059.994, 6858.12], [10977.861, 13790.08]],
    88200: [[4.015, 5.8], [9.313, 15.926], [23.801, 35.892], [57.53, 90.437], [136.763, 208.533], [332.287, 534.173], [848.096, 1301.947], [1960.625, 3013.095], [4854.602, 7903.998], [12811.47, 19978.548]],
    96000: [[3.78, 5.858], [9.415, 16.416], [25.29, 37.838], [59.726, 92.688], [134.332, 195.83], [315.519, 540.465], [925.739, 1516.531], [2375.353, 3404.936], [4572.774, 6653.862], [11156.5, 19524.838]]
  };

  /* Grey. The point of grey noise is that it sounds flat rather than measures
     flat, so it is white shaped by the inverse of the ear's own sensitivity.
     A-weighting is the 40 phon equal loudness contour upside down and it has an
     exact rational form with four zeros at DC and poles at 20.599, 20.599,
     107.653, 737.862, 12194 and 12194 Hz. Turning that expression over gives
     exactly the shaping wanted, and it is unusable as it stands: four poles at
     DC means the gain runs away below 20 Hz, where the true contour asks for
     about +50 dB that no speaker in a bedroom is going to produce and that
     would eat the page's whole headroom. Replacing the four DC poles with four
     poles at 32 Hz levels the boost off at +28 dB and leaves everything above
     60 Hz untouched; dividing by two poles at 19 kHz stops the +12 dB per
     octave the improper numerator would otherwise run away with at the top.
     What is left is six real zeros over six real poles, which is six of the
     same sections the ladder is built from, and it tracks the inverse contour
     to within 1.7 dB from 100 Hz to 12.5 kHz. */
  var GREY = [[32, 20.598997], [32, 20.598997], [32, 107.65265], [32, 737.86223], [19000, 12194.217], [19000, 12194.217]];

  var COLOURS = ["white", "pink", "brown", "blue", "violet", "grey"];
  /* Trims, in dB, so that changing colour at three in the morning is a change
     of colour and not a change of volume. Measured rather than guessed:
     .nm-scratch/colours.mjs renders forty seconds of each and solves for these.

     What they are matched on took two goes. A weighted loudness, the obvious
     choice, is a 40 phon pure tone contour and it penalises the bottom of a
     broadband noise by a great deal more than the ear does: matching brown to
     white on an A weighted number asks for another nineteen decibels of brown
     and puts its peaks above full scale. K weighting, the curve behind LUFS and
     the one broadcast uses for exactly this question, is far gentler down
     there. These trims sit halfway between K weighted equal loudness and equal
     RMS, which leaves brown about six decibels quieter than white, keeps every
     colour's peak below -4.8 dBFS, and is the compromise that survives both a
     level meter and an ear. */
  var TRIM = [-24.50, 1.82, 13.93, -55.57, -87.75, -4.13];

  function chainFor(k, fs) {
    var pairs = LADDERS[fs] || LADDERS[48000];
    if (k === 0) { return null; }
    if (k === 1) { return new Ladder(pairs, fs, false); }
    if (k === 2) { return new Ladder(pairs.concat(pairs), fs, false); }
    if (k === 3) { return new Ladder(pairs, fs, true); }
    if (k === 4) { return new Ladder(pairs.concat(pairs), fs, true); }
    return new Ladder(GREY, fs, false);
  }

  /* The five sloped colours are one ladder used four ways: once for pink,
     twice for brown, exchanged for blue, exchanged twice for violet. The two
     channels are generated from separate streams through separate chains, so
     the noise is fully decorrelated and sits around the head rather than
     between the ears, which is the difference between something you can sleep
     under and something that is tiring after ten minutes.

     A colour change is a crossfade, and the crossfade is held as six weights
     rather than as a pair and a position. It was a pair, and a second colour
     pressed while the first change was still running threw the half finished
     mixture away and started again from the colour it had been leaving: the
     output stepped in one sample, which put 6.2 dB of high frequency energy
     into brown noise that has almost none of its own (tools/nm/clicks.mjs).
     With weights there is no pair to throw away. Every weight walks towards
     its target at the same rate, any number of changes can overlap, and
     nothing anywhere in it is ever discontinuous. */
  function Colour(fs, seed) {
    this.fs = fs;
    this.rl = new Rng(seed ^ 0x51ed270b);
    this.rr = new Rng(seed ^ 0x2545f491);
    this.cl = []; this.cr = [];
    this.trim = new Float64Array(6);
    for (var k = 0; k < 6; k++) {
      this.cl.push(chainFor(k, fs)); this.cr.push(chainFor(k, fs));
      this.trim[k] = Math.pow(10, TRIM[k] / 20);
    }
    this.k = 1;
    this.w = new Float64Array(6); this.tw = new Float64Array(6);
    this.nw = new Float64Array(6);
    this.a0 = new Float64Array(6); this.aInc = new Float64Array(6);
    this.act = new Int32Array(6);
    this.w[1] = 1; this.tw[1] = 1;
    this.step = RQ / (0.12 * fs);
  }
  Colour.prototype.clear = function (k) {
    var a = this.cl[k], b = this.cr[k];
    if (a) { a.x1.fill(0); a.y1.fill(0); }
    if (b) { b.x1.fill(0); b.y1.fill(0); }
  };
  /* straight to a colour with no crossfade, for a measurement or a first
     build; select() is the one that fades and is what a press of a button
     calls */
  Colour.prototype.set = function (k) {
    if (k < 0 || k > 5) { return; }
    this.k = k;
    this.w.fill(0); this.tw.fill(0);
    this.w[k] = 1; this.tw[k] = 1;
    this.clear(k);
  };
  Colour.prototype.select = function (k) {
    if (k === this.k || k < 0 || k > 5) { return; }
    this.k = k;
    this.tw.fill(0); this.tw[k] = 1;
    /* a chain at nothing has been sitting still, possibly holding a large low
       frequency value from the last time brown was on; start it from rest and
       let the fade cover the few milliseconds it takes to fill. A chain that
       is still on its way down is left alone, because it is still running. */
    if (this.w[k] <= 1e-9) { this.clear(k); }
  };
  Colour.prototype.render = function (L, R, n, g0, gInc) {
    var rl = this.rl, rr = this.rr;
    var w = this.w, tw = this.tw, nw = this.nw, st = this.step;
    var a0 = this.a0, aInc = this.aInc, act = this.act, na = 0, i;
    for (i = 0; i < 6; i++) {
      var d = tw[i] - w[i];
      nw[i] = w[i] + (d > st ? st : (d < -st ? -st : d));
      if (w[i] > 1e-9 || nw[i] > 1e-9) {
        a0[i] = w[i] * this.trim[i];
        aInc[i] = (nw[i] - w[i]) * this.trim[i] / n;
        act[na++] = i;
      }
    }
    var g = g0;
    for (var s = 0; s < n; s++, g += gInc) {
      var wl = rl.white(), wr = rr.white(), yl = 0, yr = 0;
      for (var a = 0; a < na; a++) {
        var k = act[a];
        var cl = this.cl[k], cr = this.cr[k];
        var amp = a0[k] + aInc[k] * s;
        yl += (cl ? cl.p(wl) : wl) * amp;
        yr += (cr ? cr.p(wr) : wr) * amp;
      }
      L[s] += yl * g; R[s] += yr * g;
    }
    for (a = 0; a < na; a++) { w[act[a]] = nw[act[a]]; }
  };

  /* ---------------- the beds ----------------
     Every one is built from the same handful of parts: filtered noise for the
     body, an Ornstein-Uhlenbeck process for anything that breathes, and a pool
     of short bandpassed events for anything that happens. None of them has a
     beginning or an end, none of them develops, and none of them can repeat,
     because there is nothing stored to repeat. */

  /* Rain on glass. Fine, bright, and individual: you can hear separate drops.
     A continuous band of hiss between 1.1 and 8 kHz is the shower itself, and
     about sixty impacts a second land on top of it, each a burst of noise
     through a fairly sharp bandpass with a decay of a few milliseconds. Seven
     in a hundred are a fatter, lower, longer one, which is the drop that ran
     down and joined another before it landed. */
  function RainGlass(fs, rng) {
    var dt = RQ / fs;
    this.fs = fs; this.rng = rng;
    this.hL = new Svf().set(1150, 0.62, fs); this.lL = new Svf().set(8200, 0.6, fs);
    this.hR = new Svf().set(1150, 0.62, fs); this.lR = new Svf().set(8200, 0.6, fs);
    this.oL = new Ou(3.6, 1.1, rng, dt); this.oR = new Ou(4.7, 1.1, rng, dt);
    this.oRate = new Ou(13, 0.2, rng, dt);
    this.v = new Voices(48);
    this.gap = 1; this.mL = 1; this.mR = 1;
  }
  RainGlass.prototype.render = function (L, R, n, g0, gInc) {
    var fs = this.fs, rng = this.rng, v = this.v;
    var tL = db2g(this.oL.next()), tR = db2g(this.oR.next());
    var dL = (tL - this.mL) / n, dR = (tR - this.mR) / n;
    var mL = this.mL, mR = this.mR;
    var rate = 62 * Math.exp(this.oRate.next());
    this.gap -= n;
    while (this.gap <= 0) {
      var big = rng.u() < 0.07;
      v.fire(fs,
        big ? rng.logRange(850, 2100) : rng.logRange(1700, 6800),
        big ? rng.range(4, 9) : rng.range(6, 16),
        big ? rng.range(0.016, 0.042) : rng.range(0.003, 0.014),
        0.0004,
        (big ? 2.1 : 1) * rng.range(0.22, 1),
        rng.bi() * 0.85);
      this.gap += gapFor(rate, rng, fs);
    }
    var hL = this.hL, lL = this.lL, hR = this.hR, lR = this.lR;
    var g = g0;
    for (var i = 0; i < n; i++, g += gInc, mL += dL, mR += dR) {
      hL.p(rng.white()); lL.p(hL.hp);
      hR.p(rng.white()); lR.p(hR.hp);
      L[i] += lL.lp * 0.5 * mL * g;
      R[i] += lR.lp * 0.5 * mR * g;
    }
    this.mL = tL; this.mR = tR;
    v.render(L, R, n, rng, g0 * 0.34, gInc * 0.34);
  };

  /* Rain on a roof. The same rain heard through something that resonates: the
     band sits an octave and a half lower, there are two and a half times as
     many impacts, each one softer and longer with a two millisecond rise
     rather than an instant one, so the ear reads thuds rather than ticks and
     they merge. Underneath is the sheet of water the roof is carrying, which
     is a slow low band on its own. */
  function RainRoof(fs, rng) {
    var dt = RQ / fs;
    this.fs = fs; this.rng = rng;
    this.hL = new Svf().set(330, 0.62, fs); this.lL = new Svf().set(3400, 0.6, fs);
    this.hR = new Svf().set(330, 0.62, fs); this.lR = new Svf().set(3400, 0.6, fs);
    this.bL = new Svf().set(250, 0.7, fs); this.bR = new Svf().set(250, 0.7, fs);
    this.oL = new Ou(4.4, 1.0, rng, dt); this.oR = new Ou(5.9, 1.0, rng, dt);
    this.oRate = new Ou(17, 0.24, rng, dt);
    this.v = new Voices(64);
    this.gap = 1; this.mL = 1; this.mR = 1;
  }
  RainRoof.prototype.render = function (L, R, n, g0, gInc) {
    var fs = this.fs, rng = this.rng, v = this.v;
    var tL = db2g(this.oL.next()), tR = db2g(this.oR.next());
    var dL = (tL - this.mL) / n, dR = (tR - this.mR) / n;
    var mL = this.mL, mR = this.mR;
    var rate = 155 * Math.exp(this.oRate.next());
    this.gap -= n;
    while (this.gap <= 0) {
      var big = rng.u() < 0.05;
      v.fire(fs,
        big ? rng.logRange(160, 420) : rng.logRange(300, 2400),
        big ? rng.range(2.5, 5) : rng.range(2.5, 7),
        big ? rng.range(0.05, 0.13) : rng.range(0.008, 0.045),
        big ? 0.004 : 0.0016,
        (big ? 1.7 : 1) * rng.range(0.2, 1),
        rng.bi() * 0.9);
      this.gap += gapFor(rate, rng, fs);
    }
    var hL = this.hL, lL = this.lL, hR = this.hR, lR = this.lR, bL = this.bL, bR = this.bR;
    var g = g0;
    for (var i = 0; i < n; i++, g += gInc, mL += dL, mR += dR) {
      var wl = rng.white(), wr = rng.white();
      hL.p(wl); lL.p(hL.hp); bL.p(wl);
      hR.p(wr); lR.p(hR.hp); bR.p(wr);
      L[i] += (lL.lp * 0.42 + bL.lp * 0.5) * mL * g;
      R[i] += (lR.lp * 0.42 + bR.lp * 0.5) * mR * g;
    }
    this.mL = tL; this.mR = tR;
    v.render(L, R, n, rng, g0 * 0.2, gInc * 0.2);
  };

  /* Wind. One number does all the work: a gust, made by adding three
     mean-reverting processes with time constants of two and a half seconds,
     eight seconds and twenty-four. Because their periods are not periods at
     all, the gusting never comes round again. The gust opens the lowpass on the
     body, moves a resonance between 170 and 800 Hz, and above about two thirds
     of full it starts to feed a very narrow band up around a kilohertz, which
     is the whistle at the edge of something. That last term is squared, so the
     whistle appears in gusts and is not there the rest of the time. */
  function Wind(fs, rng) {
    var dt = RQ / fs;
    this.fs = fs; this.rng = rng;
    this.o1 = new Ou(2.6, 1, rng, dt); this.o2 = new Ou(8, 1, rng, dt); this.o3 = new Ou(24, 1, rng, dt);
    this.oPan = new Ou(14, 0.5, rng, dt);
    this.lL = new Svf(); this.lR = new Svf();
    this.hL = new Svf().set(55, 0.7, fs); this.hR = new Svf().set(55, 0.7, fs);
    this.moan = new Svf(); this.whis = new Svf();
    this.gCur = 0.4; this.mCur = 0; this.wCur = 0; this.pCur = 0;
  }
  Wind.prototype.render = function (L, R, n, g0, gInc) {
    var fs = this.fs, rng = this.rng;
    var gust = 0.42 + 0.17 * this.o1.next() + 0.14 * this.o2.next() + 0.11 * this.o3.next();
    if (gust < 0) { gust = 0; } else if (gust > 1) { gust = 1; }
    this.lL.set(360 + 1000 * gust, 0.7, fs);
    this.lR.set(360 + 1000 * gust, 0.7, fs);
    this.moan.set(170 + 640 * gust, 2.6, fs);
    this.whis.set(920 + 1750 * gust, 13, fs);
    var body = 0.3 + 0.95 * gust;
    var mo = 0.5 * gust + 0.06;
    var over = gust - 0.56;
    var wh = over > 0 ? 2.9 * over * over : 0;
    var pan = this.oPan.next() * 0.6;
    var dB = (body - this.gCur) / n, dM = (mo - this.mCur) / n, dW = (wh - this.wCur) / n, dP = (pan - this.pCur) / n;
    var b = this.gCur, m = this.mCur, w = this.wCur, p = this.pCur;
    var lL = this.lL, lR = this.lR, hL = this.hL, hR = this.hR, mo2 = this.moan, wh2 = this.whis;
    var g = g0;
    for (var i = 0; i < n; i++, g += gInc, b += dB, m += dM, w += dW, p += dP) {
      hL.p(rng.white()); lL.p(hL.hp);
      hR.p(rng.white()); lR.p(hR.hp);
      var mid = rng.white();
      mo2.p(mid); wh2.p(mid);
      var extra = mo2.bp * mo2.k * m * 1.5 + wh2.bp * wh2.k * w * 2.2;
      var pl = 0.5 - p * 0.34, pr = 0.5 + p * 0.34;
      L[i] += (lL.lp * b * 0.62 + extra * pl) * g;
      R[i] += (lR.lp * b * 0.62 + extra * pr) * g;
    }
    this.gCur = body; this.mCur = mo; this.wCur = wh; this.pCur = pan;
  };

  /* A pool of bubbles. A bubble under water is a sine whose frequency rises as
     it collapses, which is why running water is a pitched sound and rain is
     not, and it is the one thing that separates a river from a band of noise.
     Same two-exponential envelope as the impact pool, so it starts at zero. */
  function Bubbles(n) {
    this.n = n;
    this.on = new Uint8Array(n);
    this.act = new Int32Array(n); this.nact = 0;
    this.ph = new Float64Array(n); this.dph = new Float64Array(n); this.rise = new Float64Array(n);
    this.e1 = new Float64Array(n); this.e2 = new Float64Array(n);
    this.d1 = new Float64Array(n); this.d2 = new Float64Array(n);
    this.amp = new Float64Array(n); this.gl = new Float64Array(n); this.gr = new Float64Array(n);
    this.rr = 0;
  }
  Bubbles.prototype.fire = function (fs, f0, up, dec, amp, pan) {
    var i = -1;
    for (var t = 0; t < this.n; t++) { if (!this.on[t]) { i = t; break; } }
    if (i < 0) { i = this.rr; this.rr = (this.rr + 1) % this.n; }
    this.ph[i] = 0;
    this.dph[i] = 2 * Math.PI * f0 / fs;
    this.rise[i] = Math.pow(up, 1 / (dec * fs));
    this.e1[i] = 1; this.e2[i] = 1;
    this.d1[i] = Math.exp(-1 / (dec * fs));
    this.d2[i] = Math.exp(-1 / (0.0012 * fs));
    this.amp[i] = amp / envPeak(this.d1[i], this.d2[i]);
    this.gl[i] = Math.cos((pan + 1) * 0.25 * Math.PI);
    this.gr[i] = Math.sin((pan + 1) * 0.25 * Math.PI);
    this.on[i] = 1;
  };
  Bubbles.prototype.render = function (L, R, n, g0, gInc) {
    var m = 0, i;
    for (i = 0; i < this.n; i++) { if (this.on[i]) { this.act[m++] = i; } }
    if (m === 0) { return; }
    var act = this.act, ph = this.ph, dph = this.dph, rise = this.rise;
    var e1 = this.e1, e2 = this.e2, d1 = this.d1, d2 = this.d2, amp = this.amp;
    var gl = this.gl, gr = this.gr;
    var g = g0;
    for (i = 0; i < n; i++, g += gInc) {
      var sl = 0, sr = 0;
      for (var a = 0; a < m; a++) {
        var v = act[a];
        var p = ph[v] + dph[v];
        if (p > 6.283185307179586) { p -= 6.283185307179586; }
        ph[v] = p; dph[v] *= rise[v];
        var ea = e1[v] * d1[v], eb = e2[v] * d2[v];
        e1[v] = ea; e2[v] = eb;
        var s = Math.sin(p) * (ea - eb) * amp[v];
        sl += s * gl[v]; sr += s * gr[v];
      }
      L[i] += sl * g; R[i] += sr * g;
    }
    for (var b = 0; b < m; b++) {
      var q = act[b];
      if (e1[q] < 2.2e-4) { this.on[q] = 0; e1[q] = 0; e2[q] = 0; }
    }
  };

  /* A river. A broad band of moving water with about thirty bubbles a second
     over it, which at that rate stop being individual pings and become the
     sound of water going over something. One in twenty is a slow low one, the
     gulp of a deeper pocket. */
  function River(fs, rng) {
    var dt = RQ / fs;
    this.fs = fs; this.rng = rng;
    this.hL = new Svf().set(230, 0.7, fs); this.hR = new Svf().set(230, 0.7, fs);
    this.lL = new Svf(); this.lR = new Svf();
    this.sL = new Svf().set(3200, 0.7, fs); this.sR = new Svf().set(3200, 0.7, fs);
    this.o1 = new Ou(5, 1, rng, dt); this.o2 = new Ou(9, 1, rng, dt);
    this.oRate = new Ou(12, 0.18, rng, dt);
    this.b = new Bubbles(40);
    this.gap = 1; this.mCur = 1;
  }
  River.prototype.render = function (L, R, n, g0, gInc) {
    var fs = this.fs, rng = this.rng;
    var flow = this.o1.next();
    this.lL.set(1500 + 420 * flow, 0.7, fs);
    this.lR.set(1500 + 420 * flow, 0.7, fs);
    var lvl = db2g(0.9 * this.o2.next());
    var d = (lvl - this.mCur) / n, m = this.mCur;
    var rate = 31 * Math.exp(this.oRate.next());
    this.gap -= n;
    while (this.gap <= 0) {
      var deep = rng.u() < 0.05;
      this.b.fire(fs,
        deep ? rng.logRange(150, 380) : rng.logRange(380, 2200),
        deep ? rng.range(1.15, 1.4) : rng.range(1.2, 1.6),
        deep ? rng.range(0.05, 0.13) : rng.range(0.008, 0.035),
        (deep ? 1.5 : 1) * rng.range(0.2, 1),
        rng.bi() * 0.9);
      this.gap += gapFor(rate, rng, fs);
    }
    var hL = this.hL, hR = this.hR, lL = this.lL, lR = this.lR, sL = this.sL, sR = this.sR;
    var g = g0;
    for (var i = 0; i < n; i++, g += gInc, m += d) {
      var wl = rng.white(), wr = rng.white();
      hL.p(wl); lL.p(hL.hp); sL.p(wl);
      hR.p(wr); lR.p(hR.hp); sR.p(wr);
      L[i] += (lL.lp * 0.6 + sL.hp * 0.13) * m * g;
      R[i] += (lR.lp * 0.6 + sR.hp * 0.13) * m * g;
    }
    this.mCur = lvl;
    this.b.render(L, R, n, g0 * 0.16, gInc * 0.16);
  };

  /* Surf. Each wave is one envelope: a swell that takes four tenths of it, a
     break where the lowpass opens from six hundred hertz to five kilohertz in
     under a second, and a long backwash. Periods are drawn around nine and a
     half seconds with a quarter of that as jitter, so two waves are never the
     same length, and a slow process on top gathers them into sets and lulls the
     way real ones arrive.

     The tide is real: the phase advances by one full turn every twelve hours
     and twenty-five minutes, the semi-diurnal period, and the page seeds it
     from the clock, so the sea is bigger at some hours than others and it is
     still moving when you come back tomorrow. It runs plus or minus three and a
     half decibels of wave height and about a sixth of the period. Nothing in
     the bed is fast enough for that to be noticed while you listen and it is
     the reason an hour of it does not sit still. */
  function Surf(fs, rng) {
    var dt = RQ / fs;
    this.fs = fs; this.rng = rng; this.dt = dt;
    this.tide = rng.u();
    this.set = new Ou(85, 1, rng, dt);
    this.oWash = new Ou(7, 1.1, rng, dt);
    this.wash1 = new Svf().set(900, 0.7, fs); this.wash2 = new Svf().set(900, 0.7, fs);
    this.washH1 = new Svf().set(140, 0.7, fs); this.washH2 = new Svf().set(140, 0.7, fs);
    this.mCur = 1;
    var N = 5;
    this.N = N;
    this.on = new Uint8Array(N);
    this.t = new Float64Array(N); this.dur = new Float64Array(N);
    this.amp = new Float64Array(N); this.pan = new Float64Array(N);
    this.env = new Float64Array(N); this.sub = new Float64Array(N);
    this.lp = []; this.hp = []; this.sb = [];
    for (var i = 0; i < N; i++) { this.lp.push(new Svf()); this.hp.push(new Svf().set(95, 0.7, fs)); this.sb.push(new Svf().set(115, 0.8, fs)); }
    this.sh = new Float64Array(2);
    this.envT = new Float64Array(N);
    this.dE = new Float64Array(N);
    this.next = Math.floor(2 * fs);
  }
  /* the shape of one wave, phase 0 to 1 */
  Surf.prototype.shape = function (p, out) {
    var e, b;
    if (p < 0.42) {
      var u = p / 0.42;
      e = u * u * (3 - 2 * u) * 0.5;
      b = 540 + 420 * u;
    } else if (p < 0.55) {
      var u2 = (p - 0.42) / 0.13;
      e = 0.5 + 0.5 * u2 * u2 * (3 - 2 * u2);
      b = 960 + 4400 * u2 * u2;
    } else {
      var u3 = (p - 0.55) / 0.45;
      e = Math.exp(-3.2 * u3);
      b = 1500 + 3860 * Math.exp(-4.5 * u3);
    }
    out[0] = e; out[1] = b;
  };
  Surf.prototype.render = function (L, R, n, g0, gInc) {
    var fs = this.fs, rng = this.rng, N = this.N, i, j;
    this.tide += this.dt / 44700;
    if (this.tide >= 1) { this.tide -= 1; }
    var t = Math.cos(2 * Math.PI * this.tide);
    var height = db2g(3 * t);
    var setv = this.set.next();
    this.next -= n;
    if (this.next <= 0) {
      var slot = -1;
      for (i = 0; i < N; i++) { if (!this.on[i]) { slot = i; break; } }
      if (slot >= 0) {
        var dur = (9.5 * (1 - 0.16 * t) + 2.5 * setv) * (1 + 0.22 * rng.bi());
        if (dur < 4.5) { dur = 4.5; }
        this.on[slot] = 1;
        this.t[slot] = 0;
        this.dur[slot] = dur * fs;
        /* the set process is clamped where it feeds wave height, separately
           from where it feeds the period. Left alone, a big tide, a big set and
           a big wave all landing together put one wave nine decibels over
           nominal and it was the only thing on the page that came near full
           scale. */
        var sv = setv < -1.6 ? -1.6 : (setv > 1.6 ? 1.6 : setv);
        this.amp[slot] = height * rng.range(0.6, 1.15) * (1 + 0.18 * sv);
        this.pan[slot] = rng.bi() * 0.5;
        this.lp[slot].ic1 = 0; this.lp[slot].ic2 = 0;
        this.hp[slot].ic1 = 0; this.hp[slot].ic2 = 0;
        this.sb[slot].ic1 = 0; this.sb[slot].ic2 = 0;
      }
      this.next = Math.floor((6.2 * (1 - 0.14 * t) + 0.9 * setv) * fs * (1 + 0.24 * rng.bi()));
      if (this.next < fs * 2.4) { this.next = Math.floor(fs * 2.4); }
    }
    /* the wash that is always there, so it never falls silent between waves */
    var wl = db2g(this.oWash.next()) * height;
    var dW = (wl - this.mCur) / n, mw = this.mCur;
    var sh = this.sh, envT = this.envT, dE = this.dE, e = this.env;
    for (i = 0; i < N; i++) {
      if (!this.on[i]) { envT[i] = 0; dE[i] = (0 - e[i]) / n; continue; }
      var p = this.t[i] / this.dur[i];
      if (p >= 1) { this.on[i] = 0; envT[i] = 0; dE[i] = (0 - e[i]) / n; continue; }
      this.shape(p, sh);
      envT[i] = sh[0] * this.amp[i];
      dE[i] = (envT[i] - e[i]) / n;
      this.lp[i].set(sh[1], 0.72, fs);
    }
    var w1 = this.wash1, w2 = this.wash2, h1 = this.washH1, h2 = this.washH2;
    var g = g0;
    for (var s = 0; s < n; s++, g += gInc, mw += dW) {
      var a = rng.white(), b = rng.white();
      h1.p(a); w1.p(h1.hp);
      h2.p(b); w2.p(h2.hp);
      var ol = w1.lp * 0.34 * mw, or_ = w2.lp * 0.34 * mw;
      for (j = 0; j < N; j++) {
        var ev = e[j] + dE[j];
        e[j] = ev;
        if (ev < 1e-6 && !this.on[j]) { continue; }
        var x = rng.white();
        this.hp[j].p(x);
        this.lp[j].p(this.hp[j].hp);
        this.sb[j].p(x);
        var y = (this.lp[j].lp + this.sb[j].lp * 0.55) * ev;
        var pn = this.pan[j];
        ol += y * (0.5 - pn * 0.34); or_ += y * (0.5 + pn * 0.34);
      }
      L[s] += ol * g; R[s] += or_ * g;
    }
    for (j = 0; j < N; j++) { if (this.on[j]) { this.t[j] += n; } }
    this.mCur = wl;
  };

  /* A fire. A low roar under four hundred hertz, a mid hiss, and crackles.
     The crackles are the part that has to be right: real ones do not arrive on
     their own, they arrive in bursts, so this is a cluster process rather than
     a plain Poisson one. A parent event about once a second spawns between one
     and about six children spread over the next few hundred milliseconds, each
     a two to six millisecond burst through a sharp bandpass somewhere between
     one and seven kilohertz. One in fourteen is a pop instead: lower, longer,
     three times the size, a sap pocket going. */
  function Fire(fs, rng) {
    var dt = RQ / fs;
    this.fs = fs; this.rng = rng;
    this.rL = new Svf().set(340, 0.7, fs); this.rR = new Svf().set(340, 0.7, fs);
    this.rhL = new Svf().set(45, 0.7, fs); this.rhR = new Svf().set(45, 0.7, fs);
    this.hL = new Svf().set(900, 0.6, fs); this.hR = new Svf().set(900, 0.6, fs);
    this.hlL = new Svf().set(3600, 0.6, fs); this.hlR = new Svf().set(3600, 0.6, fs);
    this.oR1 = new Ou(1.4, 2.2, rng, dt); this.oR2 = new Ou(1.9, 2.2, rng, dt);
    this.oH = new Ou(2.6, 1.6, rng, dt);
    this.v = new Voices(40);
    this.pend = new Pending(12);
    this.gap = 1; this.mA = 1; this.mB = 1; this.mH = 1;
  }
  Fire.prototype.render = function (L, R, n, g0, gInc) {
    var fs = this.fs, rng = this.rng;
    var tA = db2g(this.oR1.next()), tB = db2g(this.oR2.next()), tH = db2g(this.oH.next());
    var dA = (tA - this.mA) / n, dB = (tB - this.mB) / n, dH = (tH - this.mH) / n;
    var mA = this.mA, mB = this.mB, mH = this.mH;
    this.gap -= n;
    while (this.gap <= 0) {
      var kids = 1 + Math.floor(rng.u() * rng.u() * 6);
      var spread = rng.range(0.05, 0.42) * fs;
      for (var c = 0; c < kids; c++) {
        var pop = rng.u() < 0.07;
        this.pend.push(rng.u() * spread,
          pop ? rng.logRange(200, 660) : rng.logRange(950, 6800),
          pop ? rng.range(4, 9) : rng.range(8, 26),
          pop ? rng.range(0.02, 0.06) : rng.range(0.0015, 0.006),
          0.00008,
          (pop ? 3 : 1) * rng.range(0.25, 1),
          rng.bi() * 0.9);
      }
      this.gap += gapFor(1.1, rng, fs);
    }
    this.pend.tick(n, this.v, fs);
    var rL = this.rL, rR = this.rR, rhL = this.rhL, rhR = this.rhR;
    var hL = this.hL, hR = this.hR, hlL = this.hlL, hlR = this.hlR;
    var g = g0;
    for (var i = 0; i < n; i++, g += gInc, mA += dA, mB += dB, mH += dH) {
      var wl = rng.white(), wr = rng.white();
      rhL.p(wl); rL.p(rhL.hp);
      rhR.p(wr); rR.p(rhR.hp);
      hL.p(wl); hlL.p(hL.hp);
      hR.p(wr); hlR.p(hR.hp);
      L[i] += (rL.lp * 0.78 * mA + hlL.lp * 0.2 * mH) * g;
      R[i] += (rR.lp * 0.78 * mB + hlR.lp * 0.2 * mH) * g;
    }
    this.mA = tA; this.mB = tB; this.mH = tH;
    this.v.render(L, R, n, rng, g0 * 0.22, gInc * 0.22);
  };

  /* A fan. The one bed with a pitch in it, and the only way to make that
     bearable for eight hours is to refuse to use an oscillator. The blade pass
     frequency and its first two harmonics are very narrow bandpasses on noise
     instead, Q of sixty, forty-eight and forty: that gives the whirr its pitch
     while leaving it made of noise, so it never becomes a tone sitting in the
     room. The blade rate itself wanders by four parts in a thousand on a nine
     second time constant, which is a real fan hunting slightly, and it is what
     stops the ear locking on to it. Under all of it, moving air, and a small
     fifty hertz mains buzz from the motor. */
  function Fan(fs, rng) {
    var dt = RQ / fs;
    this.fs = fs; this.rng = rng;
    this.lL = new Svf().set(1500, 0.65, fs); this.lR = new Svf().set(1500, 0.65, fs);
    this.hL = new Svf().set(95, 0.7, fs); this.hR = new Svf().set(95, 0.7, fs);
    this.body = new Svf().set(330, 0.8, fs);
    this.b1 = new Svf(); this.b2 = new Svf(); this.b3 = new Svf();
    this.mot = new Svf().set(50, 26, fs);
    this.oSpeed = new Ou(9, 1, rng, dt);
    this.oLvl = new Ou(22, 0.6, rng, dt);
    this.mCur = 1;
    this.set(118);
  }
  Fan.prototype.set = function (f) {
    this.b1.set(f, 60, this.fs);
    this.b2.set(f * 2, 48, this.fs);
    this.b3.set(f * 3, 40, this.fs);
  };
  Fan.prototype.render = function (L, R, n, g0, gInc) {
    var fs = this.fs, rng = this.rng;
    this.set(118 * (1 + 0.004 * this.oSpeed.next()));
    var lvl = db2g(this.oLvl.next());
    var d = (lvl - this.mCur) / n, m = this.mCur;
    var lL = this.lL, lR = this.lR, hL = this.hL, hR = this.hR;
    var bd = this.body, b1 = this.b1, b2 = this.b2, b3 = this.b3, mo = this.mot;
    var g = g0;
    for (var i = 0; i < n; i++, g += gInc, m += d) {
      var wl = rng.white(), wr = rng.white(), wm = rng.white();
      hL.p(wl); lL.p(hL.hp);
      hR.p(wr); lR.p(hR.hp);
      bd.p(wm); b1.p(wm); b2.p(wm); b3.p(wm); mo.p(wm);
      var tone = b1.bp * 0.10 + b2.bp * 0.045 + b3.bp * 0.022 + mo.bp * 0.012;
      L[i] += (lL.lp * 0.5 + bd.bp * bd.k * 0.3 + tone * 0.94) * m * g;
      R[i] += (lR.lp * 0.5 + bd.bp * bd.k * 0.3 + tone * 1.06) * m * g;
    }
    this.mCur = lvl;
  };

  /* A train carriage. Rolling noise under about two hundred and fifty hertz,
     the air conditioning above nine hundred, a sway at an eighth of a hertz
     crossed with another at a twelfth so the roll never repeats, and the
     clatter. British jointed track is about eighteen metres a length, so at
     twenty-five metres a second a joint arrives every three quarters of a
     second, and each arrival is four impacts, not one: two axles a tenth of a
     second apart, then the second bogie six tenths behind them. Every impact
     is jittered by a few per cent in time and a third in size, and the speed
     itself wanders over minutes, which is the difference between a carriage
     and a metronome. */
  function Train(fs, rng) {
    var dt = RQ / fs;
    this.fs = fs; this.rng = rng;
    this.lL = new Svf().set(240, 0.7, fs); this.lR = new Svf().set(240, 0.7, fs);
    this.hL = new Svf().set(30, 0.7, fs); this.hR = new Svf().set(30, 0.7, fs);
    this.bo = new Svf().set(88, 1.4, fs);
    this.aL = new Svf().set(900, 0.6, fs); this.aR = new Svf().set(900, 0.6, fs);
    this.alL = new Svf().set(3200, 0.6, fs); this.alR = new Svf().set(3200, 0.6, fs);
    this.oSpeed = new Ou(200, 0.06, rng, dt);
    this.oLvl = new Ou(3.4, 0.8, rng, dt);
    this.p1 = 0; this.p2 = 0;
    this.v = new Voices(24);
    this.pend = new Pending(16);
    this.gap = Math.floor(fs * 0.4);
    this.mCur = 1; this.sCur = 1;
  }
  Train.prototype.render = function (L, R, n, g0, gInc) {
    var fs = this.fs, rng = this.rng, dt = n / fs;
    var speed = 25 * (1 + this.oSpeed.next());
    this.p1 += 0.128 * dt; if (this.p1 >= 1) { this.p1 -= 1; }
    this.p2 += 0.081 * dt; if (this.p2 >= 1) { this.p2 -= 1; }
    var sway = db2g(1.6 * Math.sin(2 * Math.PI * this.p1) + 1.1 * Math.sin(2 * Math.PI * this.p2));
    var lvl = sway * db2g(this.oLvl.next());
    var d = (lvl - this.mCur) / n, m = this.mCur;
    var joint = 18.3 / speed;
    this.gap -= n;
    while (this.gap <= 0) {
      var axle = 2.6 / speed, bogie = 15.7 / speed;
      var base = rng.range(0.55, 1);
      for (var b = 0; b < 2; b++) {
        for (var a = 0; a < 2; a++) {
          var when = (b * bogie + a * axle) * (1 + 0.03 * rng.bi()) * fs;
          var amp = base * rng.range(0.7, 1.3) * (b ? 0.85 : 1);
          var pan = (b ? 0.45 : -0.45) + rng.bi() * 0.12;
          this.pend.push(when, rng.logRange(55, 150), rng.range(2.5, 4.5), rng.range(0.05, 0.09), 0.0012, amp, pan);
          this.pend.push(when + 0.0015 * fs, rng.logRange(1100, 2700), rng.range(4, 8), rng.range(0.004, 0.009), 0.0002, amp * 0.3, pan);
        }
      }
      this.gap += Math.floor(joint * fs * (1 + 0.02 * rng.bi()));
    }
    this.pend.tick(n, this.v, fs);
    var lL = this.lL, lR = this.lR, hL = this.hL, hR = this.hR, bo = this.bo;
    var aL = this.aL, aR = this.aR, alL = this.alL, alR = this.alR;
    var g = g0;
    for (var i = 0; i < n; i++, g += gInc, m += d) {
      var wl = rng.white(), wr = rng.white(), wm = rng.white();
      hL.p(wl); lL.p(hL.hp);
      hR.p(wr); lR.p(hR.hp);
      bo.p(wm);
      aL.p(wl); alL.p(aL.hp);
      aR.p(wr); alR.p(aR.hp);
      L[i] += (lL.lp * 0.72 + bo.bp * bo.k * 0.36 + alL.lp * 0.1) * m * g;
      R[i] += (lR.lp * 0.72 + bo.bp * bo.k * 0.36 + alR.lp * 0.1) * m * g;
    }
    this.mCur = lvl;
    this.v.render(L, R, n, rng, g0 * 0.5, gInc * 0.5);
  };

  /* A distant motorway. Mostly a floor: everything above about eight hundred
     hertz has been taken out by two miles of air and a hill. Over it, single
     vehicles pass, a swell five to thirteen seconds long with the band centre
     riding up and back down again as it comes and goes, and a pan that moves
     only a little because at that distance nothing goes past you, it goes past
     over there. About one in twenty is a lorry: longer, lower, twice the size. */
  function Motorway(fs, rng) {
    var dt = RQ / fs;
    this.fs = fs; this.rng = rng;
    this.lL = new Svf().set(800, 0.65, fs); this.lR = new Svf().set(800, 0.65, fs);
    this.hL = new Svf().set(55, 0.7, fs); this.hR = new Svf().set(55, 0.7, fs);
    this.bo = new Svf().set(210, 0.9, fs);
    this.oLvl = new Ou(12, 0.8, rng, dt);
    var N = 8;
    this.N = N;
    this.on = new Uint8Array(N);
    this.t = new Float64Array(N); this.dur = new Float64Array(N);
    this.amp = new Float64Array(N); this.dir = new Float64Array(N);
    this.f0 = new Float64Array(N); this.f1 = new Float64Array(N);
    this.env = new Float64Array(N); this.envT = new Float64Array(N); this.dE = new Float64Array(N);
    this.pnc = new Float64Array(N); this.pnT = new Float64Array(N); this.dP = new Float64Array(N);
    this.bp = []; this.lp = [];
    for (var i = 0; i < N; i++) { this.bp.push(new Svf()); this.lp.push(new Svf()); }
    this.gap = Math.floor(fs * 1.5);
    this.mCur = 1;
  }
  Motorway.prototype.render = function (L, R, n, g0, gInc) {
    var fs = this.fs, rng = this.rng, N = this.N, i, j;
    var lvl = db2g(this.oLvl.next());
    var d = (lvl - this.mCur) / n, m = this.mCur;
    this.gap -= n;
    while (this.gap <= 0) {
      var slot = -1;
      for (i = 0; i < N; i++) { if (!this.on[i]) { slot = i; break; } }
      if (slot >= 0) {
        var lorry = rng.u() < 0.14;
        this.on[slot] = 1; this.t[slot] = 0;
        this.dur[slot] = (lorry ? rng.range(9, 16) : rng.range(5, 13)) * fs;
        this.amp[slot] = (lorry ? 2.1 : 1) * rng.range(0.45, 1);
        this.dir[slot] = rng.u() < 0.5 ? -1 : 1;
        this.f0[slot] = lorry ? rng.range(150, 230) : rng.range(300, 430);
        this.f1[slot] = this.f0[slot] * rng.range(1.5, 1.9);
        this.bp[slot].ic1 = 0; this.bp[slot].ic2 = 0;
        this.lp[slot].ic1 = 0; this.lp[slot].ic2 = 0;
      }
      this.gap += gapFor(0.42, rng, fs);
    }
    for (i = 0; i < N; i++) {
      if (!this.on[i]) { this.envT[i] = 0; this.dE[i] = (0 - this.env[i]) / n; this.dP[i] = 0; continue; }
      var p = this.t[i] / this.dur[i];
      if (p >= 1) { this.on[i] = 0; this.envT[i] = 0; this.dE[i] = (0 - this.env[i]) / n; this.dP[i] = 0; continue; }
      var u = (p - 0.5) * 3.05;
      var bell = Math.exp(-u * u);
      this.envT[i] = bell * this.amp[i];
      this.dE[i] = (this.envT[i] - this.env[i]) / n;
      this.bp[i].set(this.f0[i] + (this.f1[i] - this.f0[i]) * bell, 0.9, fs);
      this.lp[i].set(1400 + 2200 * bell, 0.7, fs);
      this.pnT[i] = this.dir[i] * Math.tanh((p - 0.5) * 4.2) * 0.38;
      this.dP[i] = (this.pnT[i] - this.pnc[i]) / n;
    }
    var lL = this.lL, lR = this.lR, hL = this.hL, hR = this.hR, bo = this.bo;
    var env = this.env, pnc = this.pnc, dE = this.dE, dP = this.dP;
    var g = g0;
    for (var s = 0; s < n; s++, g += gInc, m += d) {
      var wl = rng.white(), wr = rng.white(), wm = rng.white();
      hL.p(wl); lL.p(hL.hp);
      hR.p(wr); lR.p(hR.hp);
      bo.p(wm);
      var ol = (lL.lp * 0.62 + bo.bp * bo.k * 0.3) * m;
      var or_ = (lR.lp * 0.62 + bo.bp * bo.k * 0.3) * m;
      for (j = 0; j < N; j++) {
        var e = env[j] + dE[j];
        env[j] = e;
        pnc[j] += dP[j];
        if (e < 1e-6 && !this.on[j]) { continue; }
        var x = rng.white();
        this.bp[j].p(x);
        this.lp[j].p(this.bp[j].bp * this.bp[j].k + x * 0.28);
        var y = this.lp[j].lp * e;
        var pn = pnc[j];
        ol += y * (0.5 - pn * 0.34); or_ += y * (0.5 + pn * 0.34);
      }
      L[s] += ol * g; R[s] += or_ * g;
    }
    for (j = 0; j < N; j++) { if (this.on[j]) { this.t[j] += n; } }
    this.mCur = lvl;
  };

  /* A room with rain outside. The rain is the glass engine at half the rate,
     and then the whole thing goes through the window: a twelve decibel per
     octave lowpass at about six hundred hertz, which is what a pane and a
     cavity do to it. Under that, the room itself, a very low broadband floor
     with two modes in it at forty-seven and seventy-one hertz, which is roughly
     a small bedroom. Every forty seconds or so a gust throws the rain at the
     glass: the level lifts three decibels and the window opens towards eleven
     hundred hertz for a few seconds, then it settles. That is the only thing on
     the page that could be called an event, and it is still an
     Ornstein-Uhlenbeck decay rather than a shape somebody drew. */
  function RoomRain(fs, rng) {
    var dt = RQ / fs;
    this.fs = fs; this.rng = rng;
    this.hL = new Svf().set(700, 0.62, fs); this.hR = new Svf().set(700, 0.62, fs);
    this.wL = new Svf(); this.wR = new Svf();
    this.roomL = new Svf().set(200, 0.7, fs); this.roomR = new Svf().set(200, 0.7, fs);
    this.m1 = new Svf().set(47, 22, fs); this.m2 = new Svf().set(71, 18, fs);
    this.oL = new Ou(6, 0.8, rng, dt);
    this.v = new Voices(40);
    this.sl = new Float64Array(RQ); this.sr = new Float64Array(RQ);
    this.gap = 1; this.gust = 0; this.gustGap = Math.floor(fs * 12);
    this.mCur = 1; this.fCur = 620;
  }
  RoomRain.prototype.render = function (L, R, n, g0, gInc) {
    var fs = this.fs, rng = this.rng, i;
    /* gusts arrive, then decay on their own */
    this.gustGap -= n;
    if (this.gustGap <= 0) { this.gust = Math.min(1.4, this.gust + rng.range(0.5, 1.1)); this.gustGap += gapFor(1 / 38, rng, fs); }
    this.gust *= Math.exp(-(n / fs) / 5.5);
    var lvl = db2g(this.oL.next() + 3 * this.gust);
    var cut = 620 + 520 * this.gust;
    this.wL.set(cut, 0.62, fs); this.wR.set(cut, 0.62, fs);
    var d = (lvl - this.mCur) / n, m = this.mCur;
    var rate = 30 * (1 + 0.6 * this.gust);
    this.gap -= n;
    while (this.gap <= 0) {
      this.v.fire(fs, rng.logRange(900, 4200), rng.range(5, 13), rng.range(0.004, 0.016), 0.0005, rng.range(0.2, 1), rng.bi() * 0.8);
      this.gap += gapFor(rate, rng, fs);
    }
    var sl = this.sl, sr = this.sr;
    for (i = 0; i < n; i++) { sl[i] = 0; sr[i] = 0; }
    this.v.render(sl, sr, n, rng, 0.34, 0);
    var hL = this.hL, hR = this.hR, wL = this.wL, wR = this.wR;
    var rL = this.roomL, rR = this.roomR, m1 = this.m1, m2 = this.m2;
    var g = g0;
    for (i = 0; i < n; i++, g += gInc, m += d) {
      hL.p(rng.white()); hR.p(rng.white());
      var a = sl[i] + hL.hp * 0.5, b = sr[i] + hR.hp * 0.5;
      wL.p(a); wR.p(b);
      var wm = rng.white();
      rL.p(rng.white()); rR.p(rng.white()); m1.p(wm); m2.p(wm);
      var room = m1.bp * m1.k * 0.5 + m2.bp * m2.k * 0.4;
      L[i] += (wL.lp * m * 1.35 + rL.lp * 0.42 + room * 0.3) * g;
      R[i] += (wR.lp * m * 1.35 + rR.lp * 0.42 + room * 0.3) * g;
    }
    this.mCur = lvl;
  };

  var BEDS = ["rain-glass", "rain-roof", "wind", "river", "surf", "fire", "fan", "train", "motorway", "room-rain"];
  function makeBed(i, fs, rng) {
    switch (i) {
      case 0: return new RainGlass(fs, rng);
      case 1: return new RainRoof(fs, rng);
      case 2: return new Wind(fs, rng);
      case 3: return new River(fs, rng);
      case 4: return new Surf(fs, rng);
      case 5: return new Fire(fs, rng);
      case 6: return new Fan(fs, rng);
      case 7: return new Train(fs, rng);
      case 8: return new Motorway(fs, rng);
      default: return new RoomRain(fs, rng);
    }
  }
  /* Per bed trims in dB, so every bed at full sits at the same K weighted
     loudness, -25 dBFS, and a mix stays where it was put instead of one bed
     swallowing the rest. Measured by .nm-scratch/beds.mjs over seventy seconds
     each, and over two hundred and twenty for surf and the motorway because
     one wave or one lorry is not a sample. */
  var MTRIM = 0.153;
  var BTRIM = [-16.89, -10.37, -4.19, -11.88, -9.40, -6.21, -9.60, -2.56, -11.40, -2.21];


  /* ---------------- slow music ----------------

     The one thing on the page with notes in it, because music is the sound
     with the best evidence for sleep: the 2022 Cochrane review of listening to
     music for insomnia found sleep quality improved across thirteen trials,
     and those trials used slow, quiet, steady music with no words and nothing
     sudden. That is the brief here. Five chords of D major and its relatives,
     voiced low and wide, each held about twenty four seconds and crossfaded
     over ten, chosen at random so the progression never comes round again.
     Each note is two sines a few cents apart, so it beats slowly against
     itself, with a swell of its own. Over the top, now and then, one soft note
     from the chord, struck slowly. All of it goes through a small reverb.

     Nothing here has a tempo and nothing starts faster than a second and a
     half, so there is nothing to wait for and nothing to be woken by. */
  var CHORDS = [
    [38, 45, 52, 54, 61],       /* D maj9 */
    [35, 42, 50, 57, 61],       /* B min9 */
    [31, 38, 47, 54, 57],       /* G maj9 */
    [40, 47, 50, 55, 66],       /* E min9 */
    [33, 40, 49, 54, 59],       /* A 6/9 */
    [36, 43, 52, 55, 62]        /* C maj9, borrowed, for the colour */
  ];
  var TAB = 4096, SINE = new Float64Array(TAB + 1);
  for (var ti = 0; ti <= TAB; ti++) { SINE[ti] = Math.sin(2 * Math.PI * ti / TAB); }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  /* a small Schroeder reverb: four combs into two allpasses a channel, the
     right side's delays a few samples longer so the tail is wide */
  function Verb(fs) {
    var k = fs / 44100, C = [1116, 1188, 1277, 1356], A = [556, 441];
    this.c = []; this.ci = []; this.cs = []; this.a = []; this.ai = [];
    for (var ch = 0; ch < 2; ch++) {
      for (var i = 0; i < 4; i++) { this.c.push(new Float64Array(Math.round((C[i] + ch * 23) * k * 1.6))); this.ci.push(0); this.cs.push(0); }
      for (i = 0; i < 2; i++) { this.a.push(new Float64Array(Math.round((A[i] + ch * 23) * k))); this.ai.push(0); }
    }
    this.fb = 0.86; this.damp = 0.45;
  }
  Verb.prototype.p = function (x, ch) {
    var out = 0, fb = this.fb, d = this.damp, i, j;
    for (i = 0; i < 4; i++) {
      j = ch * 4 + i;
      var b = this.c[j], p = this.ci[j], y = b[p];
      this.cs[j] = y * (1 - d) + this.cs[j] * d;
      b[p] = x + this.cs[j] * fb;
      this.ci[j] = p + 1 === b.length ? 0 : p + 1;
      out += y;
    }
    out *= 0.25;
    for (i = 0; i < 2; i++) {
      j = ch * 2 + i;
      var ab = this.a[j], q = this.ai[j], v = ab[q];
      ab[q] = out + v * 0.5;
      out = v - out * 0.5;
      this.ai[j] = q + 1 === ab.length ? 0 : q + 1;
    }
    return out;
  };

  function Music(fs, rng) {
    this.fs = fs; this.rng = rng;
    this.hold = Math.round(24 * fs); this.xf = Math.round(10 * fs);
    /* two chord slots, the one sounding and the one coming in */
    this.ph = new Float64Array(20); this.inc = new Float64Array(20);
    this.amp = new Float64Array(20); this.pan = new Float64Array(20);
    this.sw = [];
    for (var i = 0; i < 10; i++) { this.sw.push(new Ou(7, 0.35, rng, RQ / fs)); }
    this.cur = 0; this.slot = 0; this.t = 0;
    this.setSlot(0, (rng.u() * CHORDS.length) | 0);
    this.setSlot(1, this.next(this.chord[0]));
    /* the struck notes: three voices, each a sine with a slow attack */
    this.bp = new Float64Array(3); this.bi = new Float64Array(3);
    this.be = new Float64Array(3); this.ba = new Float64Array(3); this.bk = new Float64Array(3); this.bpan = new Float64Array(3);
    this.bwait = Math.round(rng.range(4, 9) * fs);
    this.verb = new Verb(fs);
    this.atk = 1 / (1.6 * fs);
    this.rel = Math.exp(-1 / (5.5 * fs));
  }
  Music.prototype.next = function (not) {
    var c; do { c = (this.rng.u() * CHORDS.length) | 0; } while (c === not);
    return c;
  };
  Music.prototype.setSlot = function (s, c) {
    if (!this.chord) { this.chord = [0, 0]; }
    this.chord[s] = c;
    for (var i = 0; i < 5; i++) {
      var m = CHORDS[c][i], f = mtof(m);
      for (var d = 0; d < 2; d++) {
        var v = s * 10 + i * 2 + d;
        /* a cent and a bit either way: the pair beats once every few seconds,
           which reads as the note breathing; three cents was a tremolo */
        this.inc[v] = f * Math.pow(2, (d ? 1.2 : -1.2) / 1200) / this.fs * TAB;
        this.ph[v] = this.rng.u() * TAB;
        /* the low notes carry the chord, the top ones only colour it */
        this.amp[v] = (i === 0 ? 0.7 : i === 1 ? 0.7 : 0.55 - i * 0.06) * 0.5;
        this.pan[v] = 0.5 + (i - 2) * 0.12 * (d ? 1 : -1);
      }
    }
  };
  Music.prototype.render = function (L, R, n, g0, gInc) {
    var sw = this.sw, fs = this.fs;
    var swell = this.swell || (this.swell = new Float64Array(10));
    for (var k = 0; k < 10; k++) { swell[k] = 0.75 + 0.25 * Math.max(-1, Math.min(1, sw[k].next())); }
    var g = g0;
    for (var s = 0; s < n; s++) {
      /* the crossfade between the slots: raised cosine over ten seconds */
      var t = this.t, a0 = 1, a1 = 0;
      if (t > this.hold) {
        var x = (t - this.hold) / this.xf;
        if (x >= 1) {
          this.t = 0; t = 0; this.cur ^= 1;
          this.setSlot(this.cur ^ 1, this.next(this.chord[this.cur]));
          x = 0;
        }
        a1 = 0.5 - 0.5 * Math.cos(Math.PI * x); a0 = 1 - a1;
      }
      this.t = t + 1;
      var l = 0, r = 0;
      for (var v = 0; v < 20; v++) {
        var slot = v < 10 ? 0 : 1, w = (slot === this.cur ? a0 : a1);
        if (w < 1e-4) { this.ph[v] += this.inc[v]; if (this.ph[v] >= TAB) { this.ph[v] -= TAB; } continue; }
        var p = this.ph[v], ip = p | 0, fr = p - ip;
        var y = SINE[ip] + (SINE[ip + 1] - SINE[ip]) * fr;
        p += this.inc[v]; if (p >= TAB) { p -= TAB; } this.ph[v] = p;
        var a = y * this.amp[v] * w * swell[slot * 5 + ((v % 10) >> 1)];
        l += a * (1 - this.pan[v]); r += a * this.pan[v];
      }
      /* a struck note, every five to fourteen seconds, from the sounding chord */
      if (--this.bwait <= 0) {
        var bv = 0; for (var q = 1; q < 3; q++) { if (this.be[q] < this.be[bv]) { bv = q; } }
        var c = CHORDS[this.chord[this.cur]], nm = c[2 + ((this.rng.u() * 3) | 0)] + 12;
        this.bi[bv] = mtof(nm) / fs * TAB; this.bp[bv] = 0; this.be[bv] = 0; this.ba[bv] = 1; this.bk[bv] = 0;
        this.bpan[bv] = this.rng.range(0.3, 0.7);
        this.bwait = Math.round(this.rng.range(5, 14) * fs);
      }
      for (q = 0; q < 3; q++) {
        if (this.bk[q] === 0) { this.be[q] += this.atk; if (this.be[q] >= 1) { this.be[q] = 1; this.bk[q] = 1; } }
        else { this.be[q] *= this.rel; }
        if (this.be[q] < 1e-5) { continue; }
        var bp = this.bp[q], bip = bp | 0, bfr = bp - bip;
        var by = (SINE[bip] + (SINE[bip + 1] - SINE[bip]) * bfr) * this.be[q] * this.be[q] * 0.22;
        bp += this.bi[q]; if (bp >= TAB) { bp -= TAB; } this.bp[q] = bp;
        l += by * (1 - this.bpan[q]); r += by * this.bpan[q];
      }
      var wl = this.verb.p(l, 0), wr = this.verb.p(r, 1);
      L[s] += (l * 0.55 + wl * 0.9) * g;
      R[s] += (r * 0.55 + wr * 0.9) * g;
      g += gInc;
    }
  };

  /* ---------------- the processor ---------------- */

  function NoiseProcessor(opts) {
    var o = (opts && opts.processorOptions) || {};
    var fs = (typeof sampleRate === "number" && sampleRate) || o.sampleRate || 48000;
    this.fs = fs;
    var seed = (o.seed >>> 0) || 0x1a2b3c4d;
    this.rng = new Rng(seed);
    this.colour = new Colour(fs, seed);
    this.beds = [];
    this.bedRng = [];
    for (var i = 0; i < BEDS.length; i++) {
      var r = new Rng((seed + 0x9e3779b9 * (i + 1)) >>> 0);
      this.bedRng.push(r);
      this.beds.push(makeBed(i, fs, r));
    }
    this.nGain = 0.6; this.nCur = 0;
    this.music = new Music(fs, new Rng((seed ^ 0x51ed27f3) >>> 0));
    this.mGain = 0; this.mCur = 0;
    this.bGain = new Float64Array(BEDS.length);
    this.bCur = new Float64Array(BEDS.length);
    this.btrim = new Float64Array(BEDS.length);
    for (i = 0; i < BEDS.length; i++) { this.btrim[i] = Math.pow(10, BTRIM[i] / 20); }
    /* One pole smoothing on every gain, then a linear ramp inside the block:
       a level moved on a slider is never a step. Nine milliseconds was the
       first figure and it was too quick to be a fade: a bed brought up out of
       nothing reached within three decibels of its settled level in between
       four and twelve milliseconds, which is a thing appearing rather than a
       thing arriving. Forty five puts that at about sixty milliseconds, which
       is still immediate to a hand on a slider. */
    this.smooth = 1 - Math.exp(-(RQ / fs) / 0.045);
    this.frames = 0;
    this.peak = 0; this.sum = 0; this.count = 0;
    this.reportEvery = Math.floor(fs / 8 / RQ) * RQ;
    this.sinceReport = 0;
    this.running = true;
    /* An offline render has nowhere to put a message before the first block is
       already gone, so the whole state can come in through the options as
       well. This is the door the measurement harness uses. */
    if (o.colour !== undefined) { this.colour.set(o.colour | 0); }
    if (o.level !== undefined) { this.nGain = +o.level || 0; }
    if (o.tide !== undefined) { this.beds[4].tide = +o.tide || 0; }
    if (o.music !== undefined) { this.mGain = +o.music || 0; this.mCur = this.mGain; }
    if (o.beds) { for (i = 0; i < this.bGain.length && i < o.beds.length; i++) { this.bGain[i] = +o.beds[i] || 0; } }
    /* and the smoothing must not fade them in over the first nine
       milliseconds of a measurement */
    this.nCur = this.nGain;
    for (i = 0; i < this.bGain.length; i++) { this.bCur[i] = this.bGain[i]; }
  }

  NoiseProcessor.prototype.handle = function (msg) {
    if (!msg) { return; }
    if (msg.t === "colour") { this.colour.select(msg.v | 0); return; }
    if (msg.t === "level") { this.nGain = +msg.v || 0; return; }
    if (msg.t === "bed") { this.bGain[msg.i | 0] = +msg.v || 0; return; }
    if (msg.t === "beds") { for (var i = 0; i < this.bGain.length && i < msg.v.length; i++) { this.bGain[i] = +msg.v[i] || 0; } return; }
    if (msg.t === "music") { this.mGain = +msg.v || 0; return; }
    if (msg.t === "tide") { this.beds[4].tide = +msg.v || 0; return; }
    if (msg.t === "stop") { this.running = false; return; }
  };

  NoiseProcessor.prototype.run = function (L, R, n) {
    var i;
    for (i = 0; i < n; i++) { L[i] = 0; R[i] = 0; }
    var sm = this.smooth;
    var nt = this.nCur + (this.nGain - this.nCur) * sm;
    if (this.nCur > 1e-6 || nt > 1e-6) { this.colour.render(L, R, n, this.nCur, (nt - this.nCur) / n); }
    this.nCur = nt;
    var bg = this.bGain, bc = this.bCur, bt = this.btrim;
    for (i = 0; i < this.beds.length; i++) {
      var t = bc[i] + (bg[i] - bc[i]) * sm;
      if (bc[i] > 1e-6 || t > 1e-6) { this.beds[i].render(L, R, n, bc[i] * bt[i], (t - bc[i]) * bt[i] / n); }
      bc[i] = t;
    }
    var mt = this.mCur + (this.mGain - this.mCur) * sm;
    if (this.mCur > 1e-6 || mt > 1e-6) { this.music.render(L, R, n, this.mCur * MTRIM, (mt - this.mCur) * MTRIM / n); }
    this.mCur = mt;
    this.frames += n;
  };

  NoiseProcessor.prototype.process = function (inputs, outputs) {
    var out = outputs[0];
    if (!out || !out.length) { return this.running; }
    var L = out[0], R = out.length > 1 ? out[1] : out[0];
    var n = L.length;
    if (R === L) {
      /* a mono destination: render into the one channel and let the second
         stream go unused rather than summing two decorrelated ones, which
         would be 3 dB louder and not the same noise */
      this.run(L, this.mono || (this.mono = new Float64Array(RQ)), n);
    } else {
      this.run(L, R, n);
    }
    /* peak and rms for the meter, sent eight times a second; the analyser node
       cannot give a true peak and this is the number a man setting a level
       overnight wants */
    var pk = this.peak, sum = this.sum;
    for (var i = 0; i < n; i++) {
      var a = L[i] < 0 ? -L[i] : L[i], b = R[i] < 0 ? -R[i] : R[i];
      if (a > pk) { pk = a; }
      if (b > pk) { pk = b; }
      sum += L[i] * L[i] + R[i] * R[i];
    }
    this.peak = pk; this.sum = sum; this.count += n * 2;
    this.sinceReport += n;
    if (this.sinceReport >= this.reportEvery) {
      this.port.postMessage({ t: "m", peak: this.peak, rms: Math.sqrt(this.sum / this.count), frames: this.frames });
      this.peak = 0; this.sum = 0; this.count = 0; this.sinceReport = 0;
    }
    return this.running;
  };

  /* Exported for the test harness, which loads this file in node with three
     stubs and runs eight hours of audio through it in under a minute. */
  var API = {
    Rng: Rng, Ladder: Ladder, Svf: Svf, Ou: Ou, Voices: Voices, Colour: Colour,
    LADDERS: LADDERS, GREY: GREY, COLOURS: COLOURS, BEDS: BEDS, TRIM: TRIM, BTRIM: BTRIM,
    makeBed: makeBed, Music: Music, NoiseProcessor: NoiseProcessor, RQ: RQ
  };
  if (typeof globalThis !== "undefined") { globalThis.NoiseDsp = API; }

  /* The only class in the file, because AudioWorkletProcessor is one and the
     spec gives no other way to extend it. Everything it does lives on
     NoiseProcessor, which is a plain constructor the harness can drive without
     a browser. */
  if (typeof registerProcessor === "function") {
    var SayerNoise = class extends AudioWorkletProcessor {
      constructor(opts) {
        super();
        NoiseProcessor.call(this, opts);
        var self = this;
        this.port.onmessage = function (e) { self.handle(e.data); };
      }
    };
    SayerNoise.prototype.handle = NoiseProcessor.prototype.handle;
    SayerNoise.prototype.run = NoiseProcessor.prototype.run;
    SayerNoise.prototype.process = NoiseProcessor.prototype.process;
    registerProcessor("sayer-noise", SayerNoise);
  }
})();
