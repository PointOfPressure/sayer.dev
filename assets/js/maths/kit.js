/* The engine behind /maths/.

   Every page in that section is a thin interface over this file, so the
   arithmetic lives in one place and gets tested in one place, headlessly, by
   ~/sayer-audit/ck/maths.mjs. Nothing here touches the DOM.

   Written against OCR MEI A-Level Maths and Further Maths, which decides some
   of the conventions: quartiles by the median-of-halves method, sample
   standard deviation divided by n-1, and the ambiguous case of the sine rule
   returning both triangles rather than quietly picking one.                  */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; }
  else { root.MathsKit = api; }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var EPS = 1e-12;
  function round(v, dp) {
    var m = Math.pow(10, dp === undefined ? 10 : dp);
    return Math.round(v * m) / m;
  }
  /* -0 prints as "-0", which looks like a mistake in an answer */
  function tidy(v) { return Object.is(v, -0) ? 0 : v; }

  /* ================= complex numbers ================= */
  function C(re, im) { return { re: re || 0, im: im || 0 }; }
  var Complex = {
    of: C,
    add: function (a, b) { return C(a.re + b.re, a.im + b.im); },
    sub: function (a, b) { return C(a.re - b.re, a.im - b.im); },
    mul: function (a, b) { return C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re); },
    div: function (a, b) {
      var d = b.re * b.re + b.im * b.im;
      if (Math.abs(d) < EPS) { return C(NaN, NaN); }
      return C((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
    },
    conj: function (a) { return C(a.re, -a.im); },
    abs: function (a) { return Math.hypot(a.re, a.im); },
    arg: function (a) { return Math.atan2(a.im, a.re); },
    /* de Moivre, which is how Further Maths does it and what makes the roots
       of unity fall out below */
    pow: function (a, n) {
      var r = Math.pow(Complex.abs(a), n), t = Complex.arg(a) * n;
      return C(r * Math.cos(t), r * Math.sin(t));
    },
    roots: function (a, n) {
      var r = Math.pow(Complex.abs(a), 1 / n), t = Complex.arg(a), out = [];
      for (var k = 0; k < n; k++) {
        var th = (t + 2 * Math.PI * k) / n;
        out.push(C(r * Math.cos(th), r * Math.sin(th)));
      }
      return out;
    },
    exp: function (a) {
      var e = Math.exp(a.re);
      return C(e * Math.cos(a.im), e * Math.sin(a.im));
    },
    sqrt: function (a) { return Complex.roots(a, 2)[0]; },
    /* a + bi, with the cases that would otherwise read badly: 3 + -2i,
       0 + 1i, 2 + 0i */
    str: function (a, dp) {
      var re = tidy(round(a.re, dp === undefined ? 6 : dp));
      var im = tidy(round(a.im, dp === undefined ? 6 : dp));
      if (!isFinite(re) || !isFinite(im)) { return "undefined"; }
      if (Math.abs(im) < 1e-10) { return String(re); }
      var ims = Math.abs(im) === 1 ? "i" : Math.abs(im) + "i";
      if (Math.abs(re) < 1e-10) { return (im < 0 ? "-" : "") + ims; }
      return re + (im < 0 ? " - " : " + ") + ims;
    },
    polar: function (a, dp) {
      var r = round(Complex.abs(a), dp === undefined ? 6 : dp);
      var t = round(Complex.arg(a), dp === undefined ? 6 : dp);
      return r + "(cos " + t + " + i sin " + t + ")";
    }
  };

  /* ================= polynomials ================= */
  /* Durand-Kerner: every root at once, complex ones included, without needing
     a different formula per degree. Coefficients are highest power first. */
  function polyRoots(coeffs) {
    var c = coeffs.slice();
    while (c.length && Math.abs(c[0]) < EPS) { c.shift(); }
    var n = c.length - 1;
    if (n < 1) { return []; }
    var lead = c[0];
    var mon = c.map(function (v) { return v / lead; });

    function at(z) {
      var r = C(1, 0), acc = C(0, 0);
      for (var i = 0; i < mon.length; i++) {
        acc = Complex.add(Complex.mul(acc, z), C(mon[i], 0));
      }
      return acc;
    }

    /* spread the starting guesses around a circle so they do not collide */
    var zs = [], start = C(0.4, 0.9);
    for (var i = 0; i < n; i++) { zs.push(Complex.pow(start, i)); }

    for (var iter = 0; iter < 500; iter++) {
      var moved = 0;
      for (var k = 0; k < n; k++) {
        var denom = C(1, 0);
        for (var j = 0; j < n; j++) {
          if (j !== k) { denom = Complex.mul(denom, Complex.sub(zs[k], zs[j])); }
        }
        if (Complex.abs(denom) < 1e-300) { continue; }
        var delta = Complex.div(at(zs[k]), denom);
        zs[k] = Complex.sub(zs[k], delta);
        moved = Math.max(moved, Complex.abs(delta));
      }
      if (moved < 1e-14) { break; }
    }

    /* a root that is real to within rounding should say so */
    return zs.map(function (z) {
      var re = round(z.re, 10), im = round(z.im, 10);
      if (Math.abs(im) < 1e-8) { return C(re, 0); }
      return C(re, im);
    }).sort(function (a, b) { return a.re - b.re || a.im - b.im; });
  }

  function polyEval(coeffs, x) {
    return coeffs.reduce(function (acc, c) { return acc * x + c; }, 0);
  }
  /* synthetic division by (x - r), returning quotient and remainder */
  function polyDivide(coeffs, r) {
    var out = [coeffs[0]];
    for (var i = 1; i < coeffs.length; i++) {
      out.push(coeffs[i] + out[i - 1] * r);
    }
    return { quotient: out.slice(0, -1), remainder: out[out.length - 1] };
  }

  /* ================= matrices ================= */
  var Matrix = {
    dims: function (m) { return [m.length, m[0] ? m[0].length : 0]; },
    identity: function (n) {
      var out = [];
      for (var i = 0; i < n; i++) {
        out.push([]);
        for (var j = 0; j < n; j++) { out[i].push(i === j ? 1 : 0); }
      }
      return out;
    },
    add: function (a, b) {
      return a.map(function (row, i) { return row.map(function (v, j) { return v + b[i][j]; }); });
    },
    sub: function (a, b) {
      return a.map(function (row, i) { return row.map(function (v, j) { return v - b[i][j]; }); });
    },
    scale: function (a, k) {
      return a.map(function (row) { return row.map(function (v) { return v * k; }); });
    },
    transpose: function (a) {
      return a[0].map(function (_, j) { return a.map(function (row) { return row[j]; }); });
    },
    mul: function (a, b) {
      if (a[0].length !== b.length) { throw new Error("shapes do not multiply"); }
      return a.map(function (row) {
        return b[0].map(function (_, j) {
          return row.reduce(function (s, v, k) { return s + v * b[k][j]; }, 0);
        });
      });
    },
    trace: function (a) { return a.reduce(function (s, row, i) { return s + row[i]; }, 0); },

    /* determinant by elimination rather than cofactors: same answer, and it
       does not blow up past 4x4 */
    det: function (a) {
      var n = a.length, m = a.map(function (r) { return r.slice(); }), sign = 1, d = 1;
      for (var i = 0; i < n; i++) {
        var piv = i;
        for (var r = i; r < n; r++) { if (Math.abs(m[r][i]) > Math.abs(m[piv][i])) { piv = r; } }
        if (Math.abs(m[piv][i]) < EPS) { return 0; }
        if (piv !== i) { var t = m[i]; m[i] = m[piv]; m[piv] = t; sign = -sign; }
        d *= m[i][i];
        for (var k = i + 1; k < n; k++) {
          var f = m[k][i] / m[i][i];
          for (var c = i; c < n; c++) { m[k][c] -= f * m[i][c]; }
        }
      }
      return round(sign * d, 10);
    },

    /* Gauss-Jordan against an identity block */
    inverse: function (a) {
      var n = a.length;
      var m = a.map(function (row, i) { return row.concat(Matrix.identity(n)[i]); });
      for (var i = 0; i < n; i++) {
        var piv = i;
        for (var r = i; r < n; r++) { if (Math.abs(m[r][i]) > Math.abs(m[piv][i])) { piv = r; } }
        if (Math.abs(m[piv][i]) < EPS) { return null; }      /* singular */
        var t = m[i]; m[i] = m[piv]; m[piv] = t;
        var p = m[i][i];
        for (var c = 0; c < 2 * n; c++) { m[i][c] /= p; }
        for (var k = 0; k < n; k++) {
          if (k === i) { continue; }
          var f = m[k][i];
          for (var c2 = 0; c2 < 2 * n; c2++) { m[k][c2] -= f * m[i][c2]; }
        }
      }
      return m.map(function (row) {
        return row.slice(n).map(function (v) { return tidy(round(v, 10)); });
      });
    },

    rank: function (a) {
      var m = a.map(function (r) { return r.slice(); });
      var rows = m.length, cols = m[0].length, rank = 0;
      for (var c = 0; c < cols && rank < rows; c++) {
        var piv = -1;
        for (var r = rank; r < rows; r++) {
          if (Math.abs(m[r][c]) > 1e-10 && (piv === -1 || Math.abs(m[r][c]) > Math.abs(m[piv][c]))) { piv = r; }
        }
        if (piv === -1) { continue; }
        var t = m[rank]; m[rank] = m[piv]; m[piv] = t;
        for (var k = 0; k < rows; k++) {
          if (k === rank) { continue; }
          var f = m[k][c] / m[rank][c];
          for (var j = c; j < cols; j++) { m[k][j] -= f * m[rank][j]; }
        }
        rank++;
      }
      return rank;
    },

    /* characteristic polynomial by Faddeev-LeVerrier, then its roots, which
       keeps complex eigenvalues instead of losing them */
    charPoly: function (a) {
      var n = a.length, M = Matrix.identity(n), coeffs = [1];
      for (var k = 1; k <= n; k++) {
        M = Matrix.mul(a, M);
        var c = -Matrix.trace(M) / k;
        coeffs.push(c);
        for (var i = 0; i < n; i++) { M[i][i] += c; }
      }
      return coeffs.map(function (v) { return round(v, 10); });
    },
    eigenvalues: function (a) { return polyRoots(Matrix.charPoly(a)); },

    /* the eigenvector for a real eigenvalue, by finding the null space of
       (A - lambda I) */
    eigenvector: function (a, lambda) {
      var n = a.length;
      var m = a.map(function (row, i) {
        return row.map(function (v, j) { return v - (i === j ? lambda : 0); });
      });
      var piv = [], rank = 0;
      for (var c = 0; c < n && rank < n; c++) {
        var best = -1;
        for (var r = rank; r < n; r++) {
          if (Math.abs(m[r][c]) > 1e-8 && (best === -1 || Math.abs(m[r][c]) > Math.abs(m[best][c]))) { best = r; }
        }
        if (best === -1) { continue; }
        var t = m[rank]; m[rank] = m[best]; m[best] = t;
        var p = m[rank][c];
        for (var j = 0; j < n; j++) { m[rank][j] /= p; }
        for (var k = 0; k < n; k++) {
          if (k === rank) { continue; }
          var f = m[k][c];
          for (var j2 = 0; j2 < n; j2++) { m[k][j2] -= f * m[rank][j2]; }
        }
        piv.push(c); rank++;
      }
      var free = [];
      for (var c2 = 0; c2 < n; c2++) { if (piv.indexOf(c2) === -1) { free.push(c2); } }
      if (!free.length) { return null; }
      var v = new Array(n).fill(0);
      v[free[0]] = 1;
      for (var i2 = 0; i2 < piv.length; i2++) { v[piv[i2]] = -m[i2][free[0]]; }
      var norm = Math.hypot.apply(null, v);
      return v.map(function (x) { return tidy(round(x / norm, 8)); });
    },

    /* Ax = b, reported honestly: unique, none, or infinitely many */
    solve: function (a, b) {
      var n = a.length;
      var aug = a.map(function (row, i) { return row.concat([b[i]]); });
      var rankA = Matrix.rank(a), rankAug = Matrix.rank(aug);
      if (rankA < rankAug) { return { kind: "none" }; }
      if (rankA < n) { return { kind: "infinite", rank: rankA }; }

      /* Eliminate on the augmented matrix rather than multiplying by the
         inverse. The inverse rounds each entry before it is used, and for a
         system whose answer is exactly 2 that came back as 1.9999999998. */
      var m = aug.map(function (r) { return r.slice(); });
      for (var i = 0; i < n; i++) {
        var piv = i;
        for (var r = i; r < n; r++) { if (Math.abs(m[r][i]) > Math.abs(m[piv][i])) { piv = r; } }
        var t = m[i]; m[i] = m[piv]; m[piv] = t;
        for (var k = i + 1; k < n; k++) {
          var f = m[k][i] / m[i][i];
          for (var c = i; c <= n; c++) { m[k][c] -= f * m[i][c]; }
        }
      }
      var x = new Array(n);
      for (var i2 = n - 1; i2 >= 0; i2--) {
        var s = m[i2][n];
        for (var j = i2 + 1; j < n; j++) { s -= m[i2][j] * x[j]; }
        x[i2] = tidy(round(s / m[i2][i2], 10));
      }
      return { kind: "unique", x: x };
    }
  };

  /* ================= vectors ================= */
  var Vector = {
    add: function (a, b) { return a.map(function (v, i) { return v + b[i]; }); },
    sub: function (a, b) { return a.map(function (v, i) { return v - b[i]; }); },
    scale: function (a, k) { return a.map(function (v) { return v * k; }); },
    dot: function (a, b) { return a.reduce(function (s, v, i) { return s + v * b[i]; }, 0); },
    mag: function (a) { return Math.hypot.apply(null, a); },
    unit: function (a) {
      var m = Vector.mag(a);
      return m < EPS ? null : a.map(function (v) { return v / m; });
    },
    cross: function (a, b) {
      return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    },
    angle: function (a, b) {
      var d = Vector.mag(a) * Vector.mag(b);
      if (d < EPS) { return NaN; }
      return Math.acos(Math.max(-1, Math.min(1, Vector.dot(a, b) / d)));
    },
    /* the component of a along b, which is the one the mechanics questions want */
    projection: function (a, b) {
      var m2 = Vector.dot(b, b);
      if (m2 < EPS) { return null; }
      return Vector.scale(b, Vector.dot(a, b) / m2);
    },
    scalarTriple: function (a, b, c) { return Vector.dot(a, Vector.cross(b, c)); }
  };

  /* ================= statistics ================= */
  function sorted(xs) { return xs.slice().sort(function (a, b) { return a - b; }); }
  function median(xs) {
    var s = sorted(xs), n = s.length;
    if (!n) { return NaN; }
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }

  var Stats = {
    mean: function (xs) { return xs.reduce(function (a, b) { return a + b; }, 0) / xs.length; },
    median: median,
    mode: function (xs) {
      var counts = {}, best = [], top = 0;
      xs.forEach(function (x) {
        counts[x] = (counts[x] || 0) + 1;
        if (counts[x] > top) { top = counts[x]; }
      });
      Object.keys(counts).forEach(function (k) { if (counts[k] === top) { best.push(Number(k)); } });
      return { values: best.sort(function (a, b) { return a - b; }), count: top };
    },
    /* median of each half, excluding the middle value when n is odd. This is
       the method the A-level formula books use; other conventions exist and
       give different answers, which is why it is named here. */
    quartiles: function (xs) {
      var s = sorted(xs), n = s.length;
      var half = Math.floor(n / 2);
      var lower = s.slice(0, half);
      var upper = n % 2 ? s.slice(half + 1) : s.slice(half);
      return { q1: median(lower), q2: median(s), q3: median(upper) };
    },
    variance: function (xs, population) {
      var m = Stats.mean(xs);
      var ss = xs.reduce(function (s, x) { return s + (x - m) * (x - m); }, 0);
      return ss / (population ? xs.length : xs.length - 1);
    },
    sd: function (xs, population) { return Math.sqrt(Stats.variance(xs, population)); },
    summary: function (xs) {
      var q = Stats.quartiles(xs), s = sorted(xs);
      var iqr = q.q3 - q.q1;
      return {
        n: xs.length, min: s[0], max: s[s.length - 1],
        mean: Stats.mean(xs), median: q.q2,
        q1: q.q1, q3: q.q3, iqr: iqr,
        sd: Stats.sd(xs), sdPop: Stats.sd(xs, true),
        outliers: s.filter(function (x) { return x < q.q1 - 1.5 * iqr || x > q.q3 + 1.5 * iqr; })
      };
    },
    /* product moment correlation coefficient and the least squares line */
    regression: function (xs, ys) {
      var n = xs.length, mx = Stats.mean(xs), my = Stats.mean(ys);
      var sxy = 0, sxx = 0, syy = 0;
      for (var i = 0; i < n; i++) {
        sxy += (xs[i] - mx) * (ys[i] - my);
        sxx += (xs[i] - mx) * (xs[i] - mx);
        syy += (ys[i] - my) * (ys[i] - my);
      }
      var b = sxy / sxx;
      return { gradient: b, intercept: my - b * mx, r: sxy / Math.sqrt(sxx * syy) };
    }
  };

  /* ---- distributions ---- */
  function logGamma(z) {
    var g = [676.5203681218851, -1259.1392167224028, 771.32342877765313,
             -176.61502916214059, 12.507343278686905, -0.13857109526572012,
             9.9843695780195716e-6, 1.5056327351493116e-7];
    if (z < 0.5) { return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z); }
    z -= 1;
    var x = 0.99999999999980993;
    for (var i = 0; i < g.length; i++) { x += g[i] / (z + i + 1); }
    var t = z + g.length - 0.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
  }
  function nCr(n, r) {
    if (r < 0 || r > n) { return 0; }
    return Math.round(Math.exp(logGamma(n + 1) - logGamma(r + 1) - logGamma(n - r + 1)));
  }
  /* Abramowitz and Stegun 7.1.26 is only good to 1e-7; this series and
     continued fraction pair is accurate to machine precision, which matters
     when a tail probability is the answer */
  function erf(x) {
    var s = x < 0 ? -1 : 1;
    x = Math.abs(x);
    if (x < 2.2) {
      var sum = 0, term = x;
      for (var n = 0; n < 200; n++) {
        sum += term / (2 * n + 1);
        term *= -x * x / (n + 1);
        if (Math.abs(term) < 1e-18) { break; }
      }
      return s * 2 / Math.sqrt(Math.PI) * sum;
    }
    /* continued fraction for the complement, far out in the tail */
    var f = 0;
    for (var k = 60; k >= 1; k--) { f = k / 2 / (x + f); }
    return s * (1 - Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + f));
  }

  var Dist = {
    nCr: nCr,
    normalPdf: function (x, mu, sd) {
      var z = (x - (mu || 0)) / (sd === undefined ? 1 : sd);
      return Math.exp(-z * z / 2) / ((sd === undefined ? 1 : sd) * Math.sqrt(2 * Math.PI));
    },
    normalCdf: function (x, mu, sd) {
      var z = (x - (mu || 0)) / ((sd === undefined ? 1 : sd) * Math.SQRT2);
      return 0.5 * (1 + erf(z));
    },
    /* inverse by bisection on the cdf: slower than a rational approximation
       and exact to the last place, which is the right trade for a lookup */
    normalInv: function (p, mu, sd) {
      mu = mu || 0; sd = sd === undefined ? 1 : sd;
      if (p <= 0 || p >= 1) { return NaN; }
      var lo = -40, hi = 40;
      for (var i = 0; i < 300; i++) {
        var mid = (lo + hi) / 2;
        if (Dist.normalCdf(mid, 0, 1) < p) { lo = mid; } else { hi = mid; }
      }
      return mu + sd * (lo + hi) / 2;
    },
    binomialPmf: function (k, n, p) {
      if (k < 0 || k > n) { return 0; }
      return nCr(n, k) * Math.pow(p, k) * Math.pow(1 - p, n - k);
    },
    binomialCdf: function (k, n, p) {
      var s = 0;
      for (var i = 0; i <= Math.min(k, n); i++) { s += Dist.binomialPmf(i, n, p); }
      return Math.min(1, s);
    },
    poissonPmf: function (k, lambda) {
      if (k < 0) { return 0; }
      return Math.exp(-lambda + k * Math.log(lambda) - logGamma(k + 1));
    },
    poissonCdf: function (k, lambda) {
      var s = 0;
      for (var i = 0; i <= k; i++) { s += Dist.poissonPmf(i, lambda); }
      return Math.min(1, s);
    }
  };

  /* ================= sequences and series ================= */
  var Seq = {
    arithmetic: function (a, d, n) {
      return { nth: a + (n - 1) * d, sum: n / 2 * (2 * a + (n - 1) * d) };
    },
    geometric: function (a, r, n) {
      var nth = a * Math.pow(r, n - 1);
      var sum = Math.abs(r - 1) < EPS ? a * n : a * (Math.pow(r, n) - 1) / (r - 1);
      return { nth: nth, sum: sum, sumToInfinity: Math.abs(r) < 1 ? a / (1 - r) : null };
    },
    /* (a + bx)^n, returned term by term so the working is visible */
    binomial: function (n, a, b) {
      var terms = [];
      for (var k = 0; k <= n; k++) {
        terms.push({ k: k, coefficient: nCr(n, k) * Math.pow(a, n - k) * Math.pow(b, k), power: k });
      }
      return terms;
    }
  };

  /* ================= numerical methods ================= */
  var Numeric = {
    /* each of these returns the iteration table, because in MEI the table is
       the answer and the final value is just its last row */
    bisection: function (f, a, b, steps) {
      var rows = [];
      if (f(a) * f(b) > 0) { return { error: "f(a) and f(b) have the same sign", rows: rows }; }
      for (var i = 0; i < (steps || 20); i++) {
        var m = (a + b) / 2, fm = f(m);
        rows.push({ n: i + 1, a: a, b: b, mid: m, f: fm });
        if (f(a) * fm <= 0) { b = m; } else { a = m; }
      }
      return { root: (a + b) / 2, rows: rows };
    },
    newton: function (f, df, x0, steps) {
      var rows = [], x = x0;
      for (var i = 0; i < (steps || 12); i++) {
        var fx = f(x), d = df(x);
        if (!isFinite(fx) || !isFinite(d) || Math.abs(d) < 1e-14) {
          return { error: "the derivative vanished", rows: rows };
        }
        var next = x - fx / d;
        rows.push({ n: i + 1, x: x, f: fx, df: d, next: next });
        if (Math.abs(next - x) < 1e-14) { x = next; break; }
        x = next;
      }
      return { root: x, rows: rows };
    },
    fixedPoint: function (g, x0, steps) {
      var rows = [], x = x0;
      for (var i = 0; i < (steps || 20); i++) {
        var next = g(x);
        if (!isFinite(next)) { return { error: "the iteration diverged", rows: rows }; }
        rows.push({ n: i + 1, x: x, next: next });
        if (Math.abs(next - x) < 1e-14) { x = next; break; }
        x = next;
      }
      return { root: x, rows: rows };
    },
    trapezium: function (f, a, b, n) {
      var h = (b - a) / n, s = (f(a) + f(b)) / 2;
      for (var i = 1; i < n; i++) { s += f(a + i * h); }
      return s * h;
    },
    simpson: function (f, a, b, n) {
      if (n % 2) { n++; }                       /* Simpson needs an even count */
      var h = (b - a) / n, s = f(a) + f(b);
      for (var i = 1; i < n; i++) { s += f(a + i * h) * (i % 2 ? 4 : 2); }
      return s * h / 3;
    }
  };

  /* ================= triangles ================= */
  var DEG = 180 / Math.PI;
  var Triangle = {
    /* Every case a question can give you. SSA is the ambiguous one and returns
       both triangles when both exist, rather than picking the acute answer and
       hoping. */
    solve: function (given) {
      var a = given.a, b = given.b, c = given.c;      /* sides */
      var A = given.A, B = given.B, C = given.C;      /* angles, degrees */
      function finish(a, b, c, A, B, C) {
        var s = (a + b + c) / 2;
        return {
          a: round(a, 8), b: round(b, 8), c: round(c, 8),
          A: round(A, 8), B: round(B, 8), C: round(C, 8),
          area: round(Math.sqrt(Math.max(0, s * (s - a) * (s - b) * (s - c))), 8),
          perimeter: round(a + b + c, 8)
        };
      }
      var sin = function (d) { return Math.sin(d / DEG); };
      var asin = function (v) { return Math.asin(v) * DEG; };
      var acos = function (v) { return Math.acos(Math.max(-1, Math.min(1, v))) * DEG; };

      if (a && b && c) {                                    /* SSS */
        if (a + b <= c || a + c <= b || b + c <= a) { return { error: "those sides cannot close" }; }
        A = acos((b * b + c * c - a * a) / (2 * b * c));
        B = acos((a * a + c * c - b * b) / (2 * a * c));
        return { solutions: [finish(a, b, c, A, B, 180 - A - B)] };
      }
      if (a && b && C) {                                    /* SAS */
        c = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(C / DEG));
        A = acos((b * b + c * c - a * a) / (2 * b * c));
        return { solutions: [finish(a, b, c, A, 180 - A - C, C)] };
      }
      if (A && B && (a || b || c)) {                        /* ASA or AAS */
        C = 180 - A - B;
        if (C <= 0) { return { error: "those angles do not leave a third" }; }
        var k = a ? a / sin(A) : b ? b / sin(B) : c / sin(C);
        return { solutions: [finish(k * sin(A), k * sin(B), k * sin(C), A, B, C)] };
      }
      if (a && b && A) {                                    /* SSA, ambiguous */
        var sinB = b * sin(A) / a;
        if (sinB > 1) { return { error: "no triangle has those measurements" }; }
        var B1 = asin(sinB), B2 = 180 - B1;
        var out = [];
        [B1, B2].forEach(function (Bx, i) {
          if (i === 1 && Math.abs(B2 - B1) < 1e-9) { return; }
          var Cx = 180 - A - Bx;
          if (Cx <= 1e-9) { return; }
          var cx = a * sin(Cx) / sin(A);
          out.push(finish(a, b, cx, A, Bx, Cx));
        });
        return { solutions: out, ambiguous: out.length > 1 };
      }
      return { error: "not enough to work with" };
    }
  };

  return {
    round: round, tidy: tidy,
    Complex: Complex, polyRoots: polyRoots, polyEval: polyEval, polyDivide: polyDivide,
    Matrix: Matrix, Vector: Vector,
    Stats: Stats, Dist: Dist, Seq: Seq, Numeric: Numeric, Triangle: Triangle
  };
});
