/* Tex: KaTeX typesetting for the maths tools, plus the number formatting that
   makes the output read like working rather than a calculator display: exact
   fractions where a value is one, surds where a quadratic gives one. */
var Tex = (function () {
  "use strict";

  function html(tex, display) {
    return katex.renderToString(tex, { displayMode: !!display, throwOnError: false, output: "html" });
  }

  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = a % b; a = b; b = t; } return a; }

  /* a decimal to at most dp places, with a proper minus sign */
  function dec(v, dp) {
    var r = Number(v.toFixed(dp === undefined ? 4 : dp));
    if (Object.is(r, -0)) { r = 0; }
    return String(r);
  }

  /* p/q with q up to maxDen when v is one, else null */
  function ratio(v, maxDen) {
    maxDen = maxDen || 1000;
    if (!isFinite(v)) { return null; }
    for (var q = 1; q <= maxDen; q++) {
      var p = Math.round(v * q);
      if (Math.abs(v - p / q) < 1e-9 * Math.max(1, Math.abs(v))) { return [p, q]; }
    }
    return null;
  }

  function frac(p, q) {
    if (q === 1) { return String(p); }
    return (p < 0 ? "-" : "") + "\\frac{" + Math.abs(p) + "}{" + q + "}";
  }

  /* a square root of a fraction, k root m over q, when v is one */
  function root(v) {
    if (Math.abs(v) < 1e-12) { return null; }
    var r = ratio(v * v, 100);
    if (!r || r[0] > 1e6) { return null; }
    var s = surd(r[0] * r[1]), k = s[0], m = s[1], q = r[1], g = gcd(k, q);
    if (m === 1) { return null; }
    k /= g; q /= g;
    var t = (k === 1 ? "" : k) + "\\sqrt{" + m + "}";
    return (v < 0 ? "-" : "") + (q === 1 ? t : "\\frac{" + t + "}{" + q + "}");
  }

  /* exact fraction or surd if there is one, else the decimal */
  function num(v, dp) {
    var r = ratio(v);
    if (r) { return frac(r[0], r[1]); }
    return root(v) || dec(v, dp);
  }

  function isExact(v) { return !!ratio(v) || !!root(v); }

  /* a + bi, each part exact where it can be */
  function complex(re, im, dp) {
    if (Math.abs(im) < 1e-9) { return num(re, dp); }
    var b = Math.abs(im), bi = Math.abs(b - 1) < 1e-12 ? "i" : num(b, dp) + "i";
    if (Math.abs(re) < 1e-9) { return (im < 0 ? "-" : "") + bi; }
    return num(re, dp) + (im < 0 ? " - " : " + ") + bi;
  }

  /* n = k^2 m with m square free */
  function surd(n) {
    var k = 1, m = n;
    for (var f = 2; f * f <= m; f++) {
      while (m % (f * f) === 0) { m /= f * f; k *= f; }
    }
    return [k, m];
  }

  /* the quadratic formula answer for integer a, b, c, or null when the roots
     are rational (fractions already say it) or the coefficients are not
     whole numbers */
  function quadratic(a, b, c) {
    if (![a, b, c].every(function (v) { return Number.isInteger(v); }) || !a) { return null; }
    var D = b * b - 4 * a * c;
    if (D >= 0 && Number.isInteger(Math.sqrt(D))) { return null; }
    var s = surd(Math.abs(D)), k = s[0], m = s[1];
    var g = gcd(gcd(b, k), 2 * a);
    var p = -b / g, q = k / g, r = 2 * a / g;
    if (r < 0) { p = -p; r = -r; }
    var rad = (q === 1 ? "" : q) + (D < 0 ? "i" : "") + (m === 1 ? "" : "\\sqrt{" + m + "}");
    var top = (p === 0 ? "" : p + " ") + "\\pm " + rad;
    return r === 1 ? top : "\\frac{" + top + "}{" + r + "}";
  }

  /* a polynomial, highest power first, as TeX */
  function poly(cs, v) {
    v = v || "x";
    var n = cs.length - 1, out = "";
    cs.forEach(function (c, i) {
      if (Math.abs(c) < 1e-14) { return; }
      var p = n - i, mag = Math.abs(c);
      var coeff = mag === 1 && p ? "" : num(mag);
      var term = coeff + (p ? v + (p > 1 ? "^{" + p + "}" : "") : "");
      out += out ? (c < 0 ? " - " : " + ") + term : (c < 0 ? "-" : "") + term;
    });
    return out || "0";
  }

  /* a linear combination like 2x - y + 3z */
  function linear(cs, names) {
    var out = "";
    cs.forEach(function (c, i) {
      if (Math.abs(c) < 1e-14) { return; }
      var mag = Math.abs(c), term = (mag === 1 ? "" : num(mag)) + names[i];
      out += out ? (c < 0 ? " - " : " + ") + term : (c < 0 ? "-" : "") + term;
    });
    return out || "0";
  }

  return { html: html, num: num, dec: dec, ratio: ratio, isExact: isExact, complex: complex,
           quadratic: quadratic, poly: poly, linear: linear };
})();
