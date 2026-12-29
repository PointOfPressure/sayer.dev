/* Double-double arithmetic: a number held as an unevaluated sum of two
   doubles, giving about 32 significant digits instead of 16.

   This exists because of one hard wall. A double carries ~16 digits, and a
   Mandelbrot zoom runs out of them at around 1e-13, at which point adjacent
   pixels stop having distinct coordinates and the picture goes blocky. That
   is the wall the old viewer hit and advertised. Holding the view centre and
   the reference orbit as a pair of doubles moves the wall out to about 1e-28.

   Everything here is the standard Dekker and Knuth error-free transformation,
   as used by the QD library. The only local choice is that results are written
   into a caller-supplied [hi, lo] array, so the orbit loop never allocates,
   and that every routine reads all of its inputs into locals before writing
   any output, so in-place calls like mul(v, TEN, v) are safe.

   The one requirement is that the runtime does not reassociate floating point
   or keep extra precision in registers. JavaScript guarantees both.          */
window.DD = (function () {
  "use strict";

  var SPLIT = 134217729;                  /* 2^27 + 1 */

  function make(h, l) { return [h, l || 0]; }

  /* a + b where |a| >= |b|, exactly, as a head and a remainder */
  function quick(a, b, o) {
    var s = a + b;
    o[0] = s; o[1] = b - (s - a);
  }

  function add(a, b, o) {
    var ah = a[0], al = a[1], bh = b[0], bl = b[1];
    var s = ah + bh, v = s - ah;
    var se = (ah - (s - v)) + (bh - v);
    var t = al + bl, w = t - al;
    var te = (al - (t - w)) + (bl - w);
    se += t;
    var s2 = s + se, e2 = se - (s2 - s);
    e2 += te;
    var s3 = s2 + e2;
    o[0] = s3; o[1] = e2 - (s3 - s2);
  }

  function sub(a, b, o) {
    var ah = a[0], al = a[1], bh = -b[0], bl = -b[1];
    var s = ah + bh, v = s - ah;
    var se = (ah - (s - v)) + (bh - v);
    var t = al + bl, w = t - al;
    var te = (al - (t - w)) + (bl - w);
    se += t;
    var s2 = s + se, e2 = se - (s2 - s);
    e2 += te;
    var s3 = s2 + e2;
    o[0] = s3; o[1] = e2 - (s3 - s2);
  }

  function mul(a, b, o) {
    var ah = a[0], al = a[1], bh = b[0], bl = b[1];
    var p = ah * bh;
    var t = SPLIT * ah, ax = t - (t - ah), ay = ah - ax;
    t = SPLIT * bh;
    var bx = t - (t - bh), by = bh - bx;
    var e = ((ax * bx - p) + ax * by + ay * bx) + ay * by;
    e += ah * bl + al * bh;
    var s = p + e;
    o[0] = s; o[1] = e - (s - p);
  }

  /* dd times an ordinary double, which is the common case and worth the
     separate path: it skips two multiplies and a split */
  function mulD(a, x, o) {
    var ah = a[0], al = a[1];
    var p = ah * x;
    var t = SPLIT * ah, ax = t - (t - ah), ay = ah - ax;
    t = SPLIT * x;
    var bx = t - (t - x), by = x - bx;
    var e = ((ax * bx - p) + ax * by + ay * bx) + ay * by;
    e += al * x;
    var s = p + e;
    o[0] = s; o[1] = e - (s - p);
  }

  function addD(a, x, o) {
    var ah = a[0], al = a[1];
    var s = ah + x, v = s - ah;
    var e = (ah - (s - v)) + (x - v);
    e += al;
    var s2 = s + e;
    o[0] = s2; o[1] = e - (s2 - s);
  }

  var d1 = [0, 0], d2 = [0, 0], d3 = [0, 0];

  /* Long division by Newton correction: a first quotient in double precision,
     then two rounds of subtracting what it actually accounted for. */
  function div(a, b, o) {
    var bh = b[0];
    var q1 = a[0] / bh;
    mulD(b, q1, d1);
    sub(a, d1, d2);
    var q2 = d2[0] / bh;
    mulD(b, q2, d1);
    sub(d2, d1, d3);
    var q3 = d3[0] / bh;
    quick(q1, q2, d1);
    d1[1] += q3;
    quick(d1[0], d1[1], o);
  }

  function num(a) { return a[0] + a[1]; }
  function copy(a, o) { o[0] = a[0]; o[1] = a[1]; return o; }
  function neg(a, o) { o[0] = -a[0]; o[1] = -a[1]; return o; }

  var TEN = [10, 0];
  var powers = [[1, 0]];
  function pow10(k) {
    while (powers.length <= k) {
      var p = [0, 0];
      mul(powers[powers.length - 1], TEN, p);
      powers.push(p);
    }
    return powers[k];
  }

  /* Decimal string with `digits` significant figures. Needed because a deep
     coordinate has to survive a URL: printing only the head of the pair would
     throw away exactly the digits that took the work to find. */
  function str(a, digits) {
    digits = digits || 32;
    var h = a[0];
    if (!isFinite(h)) { return String(h); }
    if (h === 0) { return "0"; }
    var negv = h < 0;
    var v = negv ? [-h, -a[1]] : [h, a[1]];

    var e = Math.floor(Math.log10(v[0]));
    if (e > 0) { div(v, pow10(e), v); } else if (e < 0) { mul(v, pow10(-e), v); }
    /* log10 of a float is allowed to be a hair out either way */
    if (v[0] >= 10) { div(v, TEN, v); e++; }
    if (v[0] < 1) { mul(v, TEN, v); e--; }

    var out = "";
    for (var i = 0; i < digits; i++) {
      var d = Math.floor(v[0]);
      if (d < 0) { d = 0; }
      if (d > 9) { d = 9; }
      out += d;
      addD(v, -d, v);
      mul(v, TEN, v);
    }
    out = out.replace(/0+$/, "");
    if (!out) { out = "0"; }

    var s;
    if (e >= 0 && e < digits) {
      var head = out.length > e + 1 ? out.slice(0, e + 1) : out + zeros(e + 1 - out.length);
      var tail = out.length > e + 1 ? out.slice(e + 1) : "";
      s = tail ? head + "." + tail : head;
    } else if (e < 0 && e > -7) {
      s = "0." + zeros(-e - 1) + out;
    } else {
      s = (out.length > 1 ? out[0] + "." + out.slice(1) : out) + "e" + e;
    }
    return (negv ? "-" : "") + s;
  }

  function zeros(n) { return n > 0 ? new Array(n + 1).join("0") : ""; }

  function parse(s) {
    var m = /^\s*([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?\s*$/.exec(String(s));
    if (!m || (!m[2] && !m[3])) { return [NaN, 0]; }
    var digs = (m[2] || "") + (m[3] || "");
    var exp = (m[4] ? parseInt(m[4], 10) : 0) - (m[3] ? m[3].length : 0);
    var v = [0, 0];
    for (var i = 0; i < digs.length; i++) {
      mul(v, TEN, v);
      addD(v, +digs[i], v);
    }
    if (exp > 0) { mul(v, pow10(exp), v); } else if (exp < 0) { div(v, pow10(-exp), v); }
    if (m[1] === "-") { v[0] = -v[0]; v[1] = -v[1]; }
    return v;
  }

  /* The pair a GPU wants: two float32s that sum to the value. The low part is
     what stops a 100k-iteration orbit drifting a visible fraction of a pixel. */
  function toF32(a, out, i) {
    var hi = Math.fround(a[0]);
    out[i] = hi;
    out[i + 1] = Math.fround((a[0] - hi) + a[1]);
  }

  return {
    make: make, add: add, sub: sub, mul: mul, mulD: mulD, addD: addD, div: div,
    num: num, copy: copy, neg: neg, str: str, parse: parse, pow10: pow10,
    toF32: toF32
  };
})();
