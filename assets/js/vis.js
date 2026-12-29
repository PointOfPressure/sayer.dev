/* Audio geometry for the breakcore mix and for Brine.
   No clouds, no glitch - one line and one ring, drawn precisely.
   The spectrum is folded so both halves mirror, which reads as designed
   rather than noisy, and everything is smoothed around its own seam. */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;

  function Vis(lineCanvas, ringCanvas) {
    this.lc = lineCanvas;
    this.rc = ringCanvas;
    this.N = 96;                       // sample points per half
    this.cur = new Float32Array(this.N);
    this.tgt = new Float32Array(this.N);
    this.smooth = new Float32Array(this.N);
    this.level = 0; this.bass = 0; this.hit = 0; this.peak = 0.25; this.floor = 0;
    this.rot = 0;
    this.t0 = performance.now();
  }

  /* pull a log-spaced, smoothed half-spectrum out of the FFT */
  Vis.prototype.feed = function (freq) {
    var N = this.N, n = freq.length, i;
    var lo = 1;
    for (i = 0; i < N; i++) {
      var hi = Math.max(lo + 1, Math.round(Math.pow((i + 1) / N, 2.0) * n * 0.62));
      var mx = 0;
      for (var k = lo; k < hi && k < n; k++) if (freq[k] > mx) mx = freq[k];
      lo = hi;
      this.tgt[i] = Math.pow(mx / 255, 0.72);
    }
    // circular-ish smoothing so the outline has no kinks
    for (i = 0; i < N; i++) {
      var a = this.tgt[i === 0 ? 0 : i - 1], b = this.tgt[i],
          c = this.tgt[i === N - 1 ? N - 1 : i + 1];
      this.smooth[i] = (a + b * 2 + c) / 4;
    }
    // auto-gain: the loudest band should always reach near full travel, so the
    // shape reads the same on a quiet ambient intro and on a wall of amens
    var pk = 0, fl = 1;
    for (i = 0; i < N; i++) {
      if (this.smooth[i] > pk) pk = this.smooth[i];
      if (this.smooth[i] < fl) fl = this.smooth[i];
    }
    this.peak = pk > this.peak ? pk : this.peak * 0.994 + pk * 0.006;
    this.floor = fl < this.floor ? fl : this.floor * 0.99 + fl * 0.01;
    // stretch between the quietest and loudest band, otherwise dense broadband
    // material flattens into a dome with no shape to it
    var span = Math.max(0.06, this.peak - this.floor);
    for (i = 0; i < N; i++) {
      var t = Math.max(0, Math.min(1, (this.smooth[i] - this.floor) / span));
      var d = t - this.cur[i];
      this.cur[i] += d > 0 ? d * 0.55 : d * 0.14;   // fast attack, slow release
    }
    var bs = 0, lv = 0;
    for (i = 1; i < 8; i++) bs += freq[i];
    for (i = 1; i < 200 && i < n; i++) lv += freq[i];
    bs /= (7 * 255); lv /= (199 * 255);
    this.bass += (bs - this.bass) * 0.30;
    this.level += (lv - this.level) * 0.20;
    if (bs > this.bass * 1.25 && bs > 0.32) this.hit = 1;
    this.hit *= 0.88;
  };

  /* Paused, the line used to decay to dead flat, which reads as a broken
     widget rather than a stopped one. It settles onto a low resting profile
     instead: low frequencies meet in the middle, so it rests as a soft hill. */
  Vis.prototype.idle = function () {
    for (var i = 0; i < this.N; i++) {
      var rest = 0.20 * Math.pow(1 - i / this.N, 1.5);
      var v = this.cur[i] * 0.94;
      this.cur[i] = v > rest ? v : rest;
    }
    this.peak = Math.max(0.10, this.peak * 0.99); this.floor *= 0.98;
    this.bass *= 0.94; this.level *= 0.94; this.hit *= 0.9;
  };

  function fit(c) {
    var d = Math.min(2, global.devicePixelRatio || 1);
    var w = Math.max(1, Math.round(c.clientWidth * d));
    var h = Math.max(1, Math.round(c.clientHeight * d));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return d;
  }

  /* smooth closed/open path through points */
  function through(g, pts, closed) {
    var n = pts.length, i;
    if (!n) return;
    g.beginPath();
    if (closed) {
      var mx = (pts[n - 1][0] + pts[0][0]) / 2, my = (pts[n - 1][1] + pts[0][1]) / 2;
      g.moveTo(mx, my);
      for (i = 0; i < n; i++) {
        var nx = pts[(i + 1) % n], p = pts[i];
        g.quadraticCurveTo(p[0], p[1], (p[0] + nx[0]) / 2, (p[1] + nx[1]) / 2);
      }
      g.closePath();
    } else {
      g.moveTo(pts[0][0], pts[0][1]);
      for (i = 1; i < n - 1; i++) {
        g.quadraticCurveTo(pts[i][0], pts[i][1],
          (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
      }
      g.lineTo(pts[n - 1][0], pts[n - 1][1]);
    }
  }

  /* inline: one mirrored line across the foot of the player card */
  Vis.prototype.drawLine = function () {
    var c = this.lc; if (!c || !c.clientWidth) return;
    var d = fit(c), g = c.getContext('2d'), W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    var N = this.N, pts = [], i, mid = H, amp = H * 0.92;   // sits flush on the foot of the card
    // mirrored: high frequencies meet in the middle
    for (i = 0; i < N * 2; i++) {
      var k = i < N ? (N - 1 - i) : (i - N);
      var v = this.cur[k];
      var x = (i / (N * 2 - 1)) * W;
      pts.push([x, mid - v * amp]);
    }
    g.lineJoin = 'round'; g.lineCap = 'round';
    // a wash under the curve, so it reads as a mass with an edge rather than
    // as a thread laid over whatever is behind the card
    through(g, pts, false);
    g.lineTo(W, mid); g.lineTo(0, mid); g.closePath();
    var grad = g.createLinearGradient(0, mid - amp, 0, mid);
    grad.addColorStop(0, 'rgba(255,255,255,' + (0.16 + this.level * 0.16).toFixed(3) + ')');
    grad.addColorStop(1, 'rgba(255,255,255,0.012)');
    g.fillStyle = grad; g.fill();

    g.strokeStyle = 'rgba(245,245,247,' + (0.58 + this.level * 0.36).toFixed(3) + ')';
    g.lineWidth = 1.6 * d;
    through(g, pts, false);
    g.stroke();
  };

  /* immersive: one ring, mirrored, breathing */
  Vis.prototype.drawRing = function () {
    var c = this.rc; if (!c || !c.clientWidth) return;
    var d = fit(c), g = c.getContext('2d'), W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    var cx = W / 2, cy = H / 2;
    var base = Math.min(W, H) * 0.208 * (1 + this.bass * 0.05);
    var amp = Math.min(W, H) * 0.105;
    var N = this.N, M = N * 2, pts = [], i;

    this.rot += 0.0009 + this.level * 0.0016;

    for (i = 0; i < M; i++) {
      var k = i < N ? i : (M - 1 - i);        // mirror across the vertical axis
      var v = this.cur[k];
      var ang = (i / M) * TAU + this.rot - Math.PI / 2;
      var r = base + v * amp;
      pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
    }

    g.lineJoin = 'round';

    // soft halo, only when it's loud enough to earn it
    if (this.level > 0.008) {
      g.save();
      g.shadowColor = 'rgba(255,255,255,0.55)';
      g.shadowBlur = (14 + this.level * 34) * d;
      g.strokeStyle = 'rgba(255,255,255,' + (0.10 + this.level * 0.22).toFixed(3) + ')';
      g.lineWidth = 1.2 * d;
      through(g, pts, true); g.stroke();
      g.restore();
    }

    // the ring itself
    g.strokeStyle = 'rgba(248,248,250,0.92)';
    g.lineWidth = 1.5 * d;
    through(g, pts, true);
    g.stroke();

    // a still inner circle for the geometry to read against
    g.strokeStyle = 'rgba(255,255,255,0.13)';
    g.lineWidth = 1 * d;
    g.beginPath(); g.arc(cx, cy, base * 0.66, 0, TAU); g.stroke();

    // hit ripple
    if (this.hit > 0.02) {
      g.strokeStyle = 'rgba(255,255,255,' + (this.hit * 0.28).toFixed(3) + ')';
      g.lineWidth = 1 * d;
      g.beginPath();
      g.arc(cx, cy, base * (1.25 + (1 - this.hit) * 0.9), 0, TAU);
      g.stroke();
    }
  };

  Vis.prototype.draw = function (immersive) {
    this.drawLine();
    if (immersive) this.drawRing();
  };

  global.BCVis = Vis;
})(window);
