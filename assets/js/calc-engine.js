/* The calculator's arithmetic, its parser and its formatting. No DOM in here,
   so the same code runs in the page and in node under tools/calc-test.mjs.

   Why decimal rather than double. A calculator that answers 0.1 + 0.2 with
   0.30000000000000004 is not wrong about arithmetic, it is wrong about what it
   is for: nobody types 0.1 meaning the nearest double to a tenth. So every
   number here is a BigInt of digits and a power of ten, exact for everything
   written down and everything +, -, * do to it, and rounded to 34 significant
   digits where division and the transcendental functions cannot be exact. A
   double is used for sin, log and the rest, because a correctly rounded
   decimal elementary function library is a different project, and the result
   comes straight back into decimal at the seventeen digits a double is worth.

   Programmer mode is a second kernel over the same parser: the values are
   BigInts held in two's complement at the chosen word length, and the
   operators that only make sense on integers are added to the grammar.

   Precedence, low to high: or, xor, and, shifts, + -, * / mod, unary, power
   (right associative), postfix (percent, factorial). Implicit multiplication
   is inserted where a number or a bracket meets a name or a bracket, so 2pi
   and 3(4+1) mean what they look like. */
(function () {
  "use strict";

  function CalcError(msg) { this.name = "CalcError"; this.message = msg; }
  CalcError.prototype = Object.create(Error.prototype);
  CalcError.prototype.constructor = CalcError;
  function fail(m) { throw new CalcError(m); }

  /* ================= decimal ================= */

  var P = 34;                       /* working significant digits */

  function Dec(d, e) { this.d = d; this.e = e; }

  function digits(b) {
    if (b < 0n) { b = -b; }
    return b === 0n ? 1 : b.toString().length;
  }
  function norm(d, e) {
    if (d === 0n) { return new Dec(0n, 0); }
    while (d % 10n === 0n) { d /= 10n; e++; }
    return new Dec(d, e);
  }
  /* round half away from zero to p significant digits */
  function rnd(d, e, p) {
    p = p || P;
    var n = digits(d);
    if (n <= p) { return norm(d, e); }
    var drop = n - p;
    var pow = 10n ** BigInt(drop);
    var neg = d < 0n, a = neg ? -d : d;
    var q = a / pow, r = a % pow;
    if (r * 2n >= pow) { q += 1n; }
    return norm(neg ? -q : q, e + drop);
  }
  function mag(x) { return x.e + digits(x.d); }   /* decimal exponent, roughly */

  var NUM_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  function decFromString(s) {
    s = String(s).trim();
    if (!NUM_RE.test(s)) { fail("That is not a number"); }
    var sign = 1n, i = 0;
    if (s[0] === "+" || s[0] === "-") { if (s[0] === "-") { sign = -1n; } i = 1; }
    var body = s.slice(i), exp = 0;
    var ei = body.search(/[eE]/);
    if (ei >= 0) { exp = parseInt(body.slice(ei + 1), 10); body = body.slice(0, ei); }
    var dot = body.indexOf(".");
    if (dot >= 0) { exp -= body.length - dot - 1; body = body.slice(0, dot) + body.slice(dot + 1); }
    if (body === "") { body = "0"; }
    return norm(sign * BigInt(body), exp);
  }
  /* An answer that is a short decimal, to within a unit in the last place of
     the double it came back as, is that short decimal: sin 30 comes back as
     0.49999999999999994 and the answer is a half. Twelve digits is the cut,
     because past it the test cannot tell a clean answer from the rounding of
     a dirty one: sin 30 in radians is -0.9880316240928618, whose fifteen
     digit rounding is within one ulp of it and is not the answer. So sqrt 2
     keeps all seventeen digits it is worth. */
  function snap(v) {
    if (!isFinite(v) || v === 0) { return v; }
    var ulp = Math.abs(v) * 2.3e-16;
    for (var k = 1; k <= 12; k++) {
      var r = Number(v.toPrecision(k));
      if (r === v) { return v; }
      if (Math.abs(r - v) <= ulp) { return r; }
    }
    return v;
  }

  function decFromNumber(v) {
    if (typeof v !== "number" || !isFinite(v)) {
      fail(v !== v ? "Not a number" : "Result is too large");
    }
    /* String(double) is the shortest decimal that reads back as this double,
       which is exactly the seventeen-or-fewer digits it is worth */
    return decFromString(String(v));
  }
  function decToNumber(x) { return Number(decToString(x)); }
  var ZERO = new Dec(0n, 0), ONE = new Dec(1n, 0);
  function isZero(x) { return x.d === 0n; }
  function dNeg(x) { return new Dec(-x.d, x.e); }
  function dAbs(x) { return x.d < 0n ? new Dec(-x.d, x.e) : x; }

  function dAdd(a, b) {
    if (isZero(a)) { return b; }
    if (isZero(b)) { return a; }
    /* one of them can be too small to survive the rounding, and aligning them
       would mean a BigInt of six hundred digits to throw all but 34 away */
    if (mag(a) - mag(b) > P + 3) { return rnd(a.d, a.e); }
    if (mag(b) - mag(a) > P + 3) { return rnd(b.d, b.e); }
    var e = Math.min(a.e, b.e);
    var d = a.d * 10n ** BigInt(a.e - e) + b.d * 10n ** BigInt(b.e - e);
    return rnd(d, e);
  }
  function dSub(a, b) { return dAdd(a, dNeg(b)); }
  function dMul(a, b) { return rnd(a.d * b.d, a.e + b.e); }
  function dDiv(a, b) {
    if (isZero(b)) { fail("Cannot divide by zero"); }
    if (isZero(a)) { return ZERO; }
    var k = (P + 5) - (digits(a.d) - digits(b.d));
    if (k < 0) { k = 0; }
    var q = (a.d * 10n ** BigInt(k)) / b.d;
    return rnd(q, a.e - b.e - k);
  }
  function dCmp(a, b) {
    var t = dSub(a, b);
    return t.d < 0n ? -1 : (t.d > 0n ? 1 : 0);
  }
  /* truncate towards zero to a whole number */
  function dTrunc(x) {
    if (x.e >= 0) { return x; }
    var pow = 10n ** BigInt(-x.e);
    var neg = x.d < 0n, a = neg ? -x.d : x.d;
    var q = a / pow;
    return norm(neg ? -q : q, 0);
  }
  function dFloor(x) {
    var t = dTrunc(x);
    return (x.d < 0n && dCmp(t, x) !== 0) ? dSub(t, ONE) : t;
  }
  function dCeil(x) {
    var t = dTrunc(x);
    return (x.d > 0n && dCmp(t, x) !== 0) ? dAdd(t, ONE) : t;
  }
  function dRound(x) { return dFloor(dAdd(x, new Dec(5n, -1))); }
  function dMod(a, b) {
    if (isZero(b)) { fail("Cannot divide by zero"); }
    return dSub(a, dMul(dTrunc(dDiv(a, b)), b));
  }
  function isInt(x) { return x.e >= 0 || dCmp(dTrunc(x), x) === 0; }
  function toInt(x) {
    var t = dTrunc(x);
    return t.e >= 0 ? t.d * 10n ** BigInt(t.e) : t.d;
  }
  function dPowInt(a, n) {
    var neg = n < 0n;
    if (neg) { n = -n; }
    var r = ONE, base = a;
    while (n > 0n) {
      if (n & 1n) { r = dMul(r, base); }
      base = dMul(base, base);
      n >>= 1n;
    }
    return neg ? dDiv(ONE, r) : r;
  }

  /* the canonical decimal string: plain where it is short, exponential where
     it is not. This is what a copy puts on the clipboard. */
  function decToString(x) {
    if (isZero(x)) { return "0"; }
    var neg = x.d < 0n, s = (neg ? -x.d : x.d).toString(), e = x.e;
    var pt = s.length + e;                 /* digits before the point */
    var out;
    if (e >= 0 && pt <= 21) { out = s + "0".repeat(e); }
    else if (pt > 0 && pt <= 21 && e < 0) { out = s.slice(0, pt) + "." + s.slice(pt); }
    else if (pt <= 0 && pt > -7) { out = "0." + "0".repeat(-pt) + s; }
    else {
      var mant = s.length > 1 ? s[0] + "." + s.slice(1) : s;
      var ex = pt - 1;
      out = mant + "e" + (ex >= 0 ? "+" : "") + ex;
    }
    return neg ? "-" + out : out;
  }

  /* ================= tokens ================= */

  var WORD_OPS = { and: 1, or: 1, xor: 1, nor: 1, nand: 1, not: 1, mod: 1, lsh: 1, rsh: 1, rol: 1, ror: 1 };

  function tokenize(str, prog, base) {
    var toks = [], i = 0, n = str.length;
    var digitsFor = base === 16 ? /[0-9a-fA-F]/ : base === 8 ? /[0-7]/ : base === 2 ? /[01]/ : /[0-9]/;
    while (i < n) {
      var c = str[i];
      if (/\s/.test(c) || c === "," || c === "_") {
        /* a comma is a thousands separator in a pasted number, and an argument
           separator between two of them; only the second sort survives */
        if (c === "," && toks.length && !prog) { toks.push({ t: "comma" }); }
        i++; continue;
      }
      if (prog) {
        if (/[0-9a-zA-Z]/.test(c)) {
          var s0 = i;
          while (i < n && /[0-9a-zA-Z]/.test(str[i])) { i++; }
          var w = str.slice(s0, i), lw = w.toLowerCase();
          if (WORD_OPS[lw]) { toks.push({ t: "word", v: lw }); continue; }
          var all = true;
          for (var q = 0; q < w.length; q++) { if (!digitsFor.test(w[q])) { all = false; break; } }
          if (!all) { fail('"' + w + '" is not a number in this base'); }
          toks.push({ t: "num", v: BigInt((base === 16 ? "0x" : base === 8 ? "0o" : base === 2 ? "0b" : "") + w) });
          continue;
        }
      } else {
        if (/[0-9.]/.test(c)) {
          var st = i;
          while (i < n && /[0-9.]/.test(str[i])) { i++; }
          if (str[i] === "e" || str[i] === "E") {
            var save = i; i++;
            if (str[i] === "+" || str[i] === "-") { i++; }
            if (/[0-9]/.test(str[i])) { while (i < n && /[0-9]/.test(str[i])) { i++; } } else { i = save; }
          }
          toks.push({ t: "num", v: decFromString(str.slice(st, i)) });
          continue;
        }
        if (/[a-zA-Z_]/.test(c)) {
          var s2 = i;
          while (i < n && /[a-zA-Z0-9_]/.test(str[i])) { i++; }
          var name = str.slice(s2, i).toLowerCase();
          toks.push(WORD_OPS[name] ? { t: "word", v: name } : { t: "name", v: name });
          continue;
        }
      }
      if (c === "(" || c === ")") { toks.push({ t: c === "(" ? "lp" : "rp" }); i++; continue; }
      if (c === "<" && str[i + 1] === "<") { toks.push({ t: "word", v: "lsh" }); i += 2; continue; }
      if (c === ">" && str[i + 1] === ">") { toks.push({ t: "word", v: "rsh" }); i += 2; continue; }
      if ("+-*/^%!&|~".indexOf(c) >= 0) { toks.push({ t: "op", v: c }); i++; continue; }
      if (c === "×") { toks.push({ t: "op", v: "*" }); i++; continue; }
      if (c === "÷") { toks.push({ t: "op", v: "/" }); i++; continue; }
      if (c === "−") { toks.push({ t: "op", v: "-" }); i++; continue; }
      fail('"' + c + '" does not belong here');
    }
    return toks;
  }

  /* 2pi, 3(4+1), (1+2)(3+4) */
  function implicit(toks) {
    var out = [];
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i];
      if (out.length) {
        var p = out[out.length - 1];
        var left = p.t === "num" || p.t === "rp" || (p.t === "op" && (p.v === "%" || p.v === "!"));
        var right = t.t === "num" || t.t === "lp" || t.t === "name";
        if (left && right && !(p.t === "num" && t.t === "num")) { out.push({ t: "op", v: "*" }); }
        else if (p.t === "name" && (t.t === "lp")) { /* a call, not a product */ }
      }
      out.push(t);
    }
    return out;
  }

  /* ================= grammar ================= */

  function parse(toks) {
    var pos = 0;
    function peek() { return toks[pos]; }
    function word(v) { var t = peek(); return t && t.t === "word" && t.v === v; }
    function op(v) { var t = peek(); return t && t.t === "op" && t.v === v; }
    function take() { return toks[pos++]; }
    function want(k, what) {
      var t = take();
      if (!t || t.t !== k) { fail(what); }
      return t;
    }

    function bitOr() {
      var v = bitXor();
      while (word("or") || op("|") || word("nor")) {
        var o = take();
        v = { t: "bin", op: o.t === "op" ? "or" : o.v, a: v, b: bitXor() };
      }
      return v;
    }
    function bitXor() {
      var v = bitAnd();
      while (word("xor")) { take(); v = { t: "bin", op: "xor", a: v, b: bitAnd() }; }
      return v;
    }
    function bitAnd() {
      var v = shift();
      while (word("and") || op("&") || word("nand")) {
        var o = take();
        v = { t: "bin", op: o.t === "op" ? "and" : o.v, a: v, b: shift() };
      }
      return v;
    }
    function shift() {
      var v = add();
      while (word("lsh") || word("rsh") || word("rol") || word("ror")) {
        var o = take();
        v = { t: "bin", op: o.v, a: v, b: add() };
      }
      return v;
    }
    function add() {
      var v = mul();
      while (op("+") || op("-")) {
        var o = take().v;
        v = { t: "bin", op: o, a: v, b: mul() };
      }
      return v;
    }
    function mul() {
      var v = unary();
      while (op("*") || op("/") || word("mod")) {
        var t = take();
        v = { t: "bin", op: t.t === "word" ? "mod" : t.v, a: v, b: unary() };
      }
      return v;
    }
    function unary() {
      if (op("-")) { take(); return { t: "un", op: "-", a: unary() }; }
      if (op("+")) { take(); return unary(); }
      if (word("not") || op("~")) { take(); return { t: "un", op: "not", a: unary() }; }
      return power();
    }
    function power() {
      var v = postfix();
      if (op("^")) { take(); return { t: "bin", op: "^", a: v, b: unary() }; }
      return v;
    }
    function postfix() {
      var v = primary();
      for (;;) {
        if (op("%")) { take(); v = { t: "post", op: "%", a: v }; continue; }
        if (op("!")) { take(); v = { t: "post", op: "!", a: v }; continue; }
        break;
      }
      return v;
    }
    function primary() {
      var t = peek();
      if (!t) { fail("The expression stops early"); }
      if (t.t === "num") { take(); return { t: "num", v: t.v }; }
      if (t.t === "lp") {
        take();
        var v = bitOr();
        want("rp", "A bracket is not closed");
        return v;
      }
      if (t.t === "name") {
        take();
        if (peek() && peek().t === "lp") {
          take();
          var args = [];
          if (!(peek() && peek().t === "rp")) {
            args.push(bitOr());
            while (peek() && peek().t === "comma") { take(); args.push(bitOr()); }
          }
          want("rp", "A bracket is not closed");
          return { t: "call", name: t.v, args: args };
        }
        return { t: "name", v: t.v };
      }
      fail("Something is missing here");
    }

    var root = bitOr();
    if (pos < toks.length) { fail("There is more here than an expression"); }
    return root;
  }

  /* ================= the decimal kernel ================= */

  var PI = decFromString("3.14159265358979323846264338327950288");
  var E = decFromString("2.71828182845904523536028747135266250");
  var HUNDRED = new Dec(1n, 2);

  var CONSTS = { pi: PI, "π": PI, e: E, tau: dMul(PI, new Dec(2n, 0)),
                 phi: decFromString("1.61803398874989484820458683436563812") };

  function viaNumber(f) {
    return function (a) { return decFromNumber(snap(f(decToNumber(a)))); };
  }
  var TRIG = { sin: Math.sin, cos: Math.cos, tan: Math.tan };
  var ATRIG = { asin: Math.asin, acos: Math.acos, atan: Math.atan };
  var PLAIN = {
    sqrt: Math.sqrt, cbrt: Math.cbrt, exp: Math.exp,
    ln: Math.log, log: Math.log10, log2: Math.log2,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh
  };

  var QSIN = [ZERO, ONE, ZERO, new Dec(-1n, 0)];
  /* which multiple of a right angle this is, or -1 if it is not one. Only in
     degrees and grads: in radians a right angle is not a number anybody typed. */
  function quadrant(x, angle) {
    if (angle === "rad") { return -1; }
    var right = angle === "grad" ? new Dec(1n, 2) : new Dec(9n, 1);
    var t = dDiv(x, right);
    if (!isInt(t)) { return -1; }
    var n = toInt(t) % 4n;
    if (n < 0n) { n += 4n; }
    return Number(n);
  }

  function toRad(x, angle) {
    if (angle === "rad") { return decToNumber(x); }
    var v = decToNumber(x);
    return angle === "grad" ? v * Math.PI / 200 : v * Math.PI / 180;
  }
  function fromRad(v, angle) {
    if (angle === "rad") { return v; }
    return angle === "grad" ? v * 200 / Math.PI : v * 180 / Math.PI;
  }

  function factorial(x) {
    if (!isInt(x) || x.d < 0n) { fail("A factorial needs a whole number that is not negative"); }
    var n = toInt(x);
    if (n > 3000n) { fail("That factorial is too large"); }
    var r = 1n;
    for (var i = 2n; i <= n; i++) { r *= i; }
    return rnd(r, 0);
  }

  function decKernel(opts) {
    var angle = opts.angle || "deg";
    return {
      lit: function (v) { return v; },
      add: dAdd, sub: dSub, mul: dMul, div: dDiv, mod: dMod,
      neg: dNeg,
      pow: function (a, b) {
        if (isInt(b) && dCmp(dAbs(b), new Dec(4096n, 0)) <= 0) { return dPowInt(a, toInt(b)); }
        var base = decToNumber(a), ex = decToNumber(b);
        if (base < 0 && !Number.isInteger(ex)) { fail("That root of a negative number is not real"); }
        return decFromNumber(snap(Math.pow(base, ex)));
      },
      not: function () { fail("Bitwise work belongs in Programmer"); },
      bit: function () { fail("Bitwise work belongs in Programmer"); },
      pct: function (x) { return dDiv(x, HUNDRED); },
      fact: factorial,
      cmpZero: function (x) { return isZero(x); },
      konst: function (name) {
        if (!CONSTS.hasOwnProperty(name)) { fail('"' + name + '" is not something this knows'); }
        return CONSTS[name];
      },
      call: function (name, args) {
        var a = args[0];
        if (TRIG[name]) {
          if (args.length !== 1) { fail(name + " takes one number"); }
          var q = quadrant(a, angle);
          if (q >= 0) {
            /* a right angle in degrees or grads is exactly a right angle, so
               cos 90 is nought rather than the six times ten to the minus
               seventeen a radian conversion leaves behind */
            if (name === "sin") { return QSIN[q]; }
            if (name === "cos") { return QSIN[(q + 1) % 4]; }
            if (q % 2) { fail("That angle has no tangent"); }
            return QSIN[q];
          }
          return decFromNumber(snap(TRIG[name](toRad(a, angle))));
        }
        if (ATRIG[name]) {
          if (args.length !== 1) { fail(name + " takes one number"); }
          var v = ATRIG[name](decToNumber(a));
          if (v !== v) { fail("That is outside what " + name + " can answer"); }
          return decFromNumber(snap(fromRad(v, angle)));
        }
        if (PLAIN[name]) {
          if (args.length !== 1) { fail(name + " takes one number"); }
          if (name === "sqrt" && a.d < 0n) { fail("The square root of a negative number is not real"); }
          if ((name === "ln" || name === "log" || name === "log2") && a.d <= 0n) {
            fail("A logarithm needs a number above zero");
          }
          /* exact where the answer is a whole number, because sqrt(16) ought
             to be 4 and not 4.000000000000001 */
          var out = PLAIN[name](decToNumber(a));
          if (out !== out) { fail("That is outside what " + name + " can answer"); }
          return decFromNumber(snap(out));
        }
        switch (name) {
          case "abs": return dAbs(a);
          case "floor": return dFloor(a);
          case "ceil": return dCeil(a);
          case "round": return dRound(a);
          case "trunc": return dTrunc(a);
          case "sign": return a.d < 0n ? dNeg(ONE) : (isZero(a) ? ZERO : ONE);
          case "fact": return factorial(a);
          case "min": case "max": {
            if (!args.length) { fail(name + " needs at least one number"); }
            var m = args[0];
            for (var i = 1; i < args.length; i++) {
              var c = dCmp(args[i], m);
              if (name === "min" ? c < 0 : c > 0) { m = args[i]; }
            }
            return m;
          }
          case "hypot": {
            var s = 0;
            for (var j = 0; j < args.length; j++) { var t = decToNumber(args[j]); s += t * t; }
            return decFromNumber(snap(Math.sqrt(s)));
          }
          case "atan2": {
            if (args.length !== 2) { fail("atan2 takes two numbers"); }
            return decFromNumber(snap(fromRad(Math.atan2(decToNumber(args[0]), decToNumber(args[1])), angle)));
          }
          case "root": {
            if (args.length !== 2) { fail("root takes a number and a degree"); }
            var xb = decToNumber(args[0]), nb = decToNumber(args[1]);
            if (nb === 0) { fail("A root of degree zero has no value"); }
            if (xb < 0 && Math.abs(nb % 2) !== 1) { fail("That root of a negative number is not real"); }
            var r = Math.sign(xb) * Math.pow(Math.abs(xb), 1 / nb);
            return decFromNumber(snap(r));
          }
          case "gcd": case "lcm": {
            if (args.length !== 2) { fail(name + " takes two whole numbers"); }
            if (!isInt(args[0]) || !isInt(args[1])) { fail(name + " takes two whole numbers"); }
            var x = toInt(args[0]), y = toInt(args[1]);
            if (x < 0n) { x = -x; }
            if (y < 0n) { y = -y; }
            var g0 = x, g1 = y;
            while (g1) { var tt = g1; g1 = g0 % g1; g0 = tt; }
            if (name === "gcd") { return rnd(g0, 0); }
            return g0 === 0n ? ZERO : rnd(x / g0 * y, 0);
          }
          case "ncr": case "npr": {
            if (args.length !== 2 || !isInt(args[0]) || !isInt(args[1])) { fail(name + " takes two whole numbers"); }
            var nn = toInt(args[0]), kk = toInt(args[1]);
            if (nn < 0n || kk < 0n || kk > nn) { fail(name + " needs 0 <= r <= n"); }
            if (nn > 2000n) { fail("Those numbers are too large"); }
            var acc = 1n;
            for (var q2 = 0n; q2 < kk; q2++) { acc = acc * (nn - q2); }
            if (name === "ncr") { for (var q3 = 2n; q3 <= kk; q3++) { acc /= q3; } }
            return rnd(acc, 0);
          }
        }
        fail('"' + name + '" is not a function this knows');
      }
    };
  }

  /* ================= the programmer kernel ================= */

  function progKernel(opts) {
    var bits = opts.bits || 64;
    var span = BigInt(bits);
    var full = (1n << span) - 1n;
    function wrap(v) {
      v &= full;
      return (v >> (span - 1n)) ? v - (1n << span) : v;
    }
    function shiftCount(b) {
      var c = b < 0n ? -b : b;
      return c % span;
    }
    return {
      lit: function (v) { return wrap(v); },
      add: function (a, b) { return wrap(a + b); },
      sub: function (a, b) { return wrap(a - b); },
      mul: function (a, b) { return wrap(a * b); },
      div: function (a, b) { if (b === 0n) { fail("Cannot divide by zero"); } return wrap(a / b); },
      mod: function (a, b) { if (b === 0n) { fail("Cannot divide by zero"); } return wrap(a % b); },
      neg: function (a) { return wrap(-a); },
      pow: function (a, b) {
        if (b < 0n) { fail("A negative power is not a whole number"); }
        if (b > 4096n) { fail("That power is too large"); }
        var r = 1n;
        for (var i = 0n; i < b; i++) { r = wrap(r * a); }
        return r;
      },
      not: function (a) { return wrap(~a); },
      bit: function (op, a, b) {
        switch (op) {
          case "and": return wrap(a & b);
          case "or": return wrap(a | b);
          case "xor": return wrap(a ^ b);
          case "nand": return wrap(~(a & b));
          case "nor": return wrap(~(a | b));
          case "lsh": return wrap(a << shiftCount(b));
          case "rsh": return wrap(a >> shiftCount(b));
          case "rol": {
            var s = shiftCount(b), u = a & full;
            return wrap((u << s) | (u >> (span - s)));
          }
          case "ror": {
            var s2 = shiftCount(b), u2 = a & full;
            return wrap((u2 >> s2) | (u2 << (span - s2)));
          }
        }
        fail("Unknown bitwise operation");
      },
      pct: function (a) { return wrap(a / 100n); },
      fact: function (a) {
        if (a < 0n) { fail("A factorial needs a whole number that is not negative"); }
        if (a > 64n) { fail("That factorial does not fit the word"); }
        var r = 1n;
        for (var i = 2n; i <= a; i++) { r *= i; }
        return wrap(r);
      },
      cmpZero: function (a) { return a === 0n; },
      konst: function (name) { fail('"' + name + '" is not a whole number'); },
      call: function (name, args) {
        var a = args[0];
        switch (name) {
          case "abs": return wrap(a < 0n ? -a : a);
          case "min": case "max": {
            var m = args[0];
            for (var i = 1; i < args.length; i++) {
              if (name === "min" ? args[i] < m : args[i] > m) { m = args[i]; }
            }
            return m;
          }
          case "sign": return a < 0n ? -1n : (a === 0n ? 0n : 1n);
          case "gcd": {
            var x = a < 0n ? -a : a, y = args[1] < 0n ? -args[1] : args[1];
            while (y) { var t = y; y = x % y; x = t; }
            return wrap(x);
          }
        }
        fail('"' + name + '" is not available in Programmer');
      }
    };
  }

  /* ================= evaluation =================
     Percent is the one operator whose meaning depends on where it sits, and it
     has to behave the way every other calculator behaves or it is wrong:
     100 + 5% is 105, not 100.05. So an additive node looks at its right hand
     side, and if that is a percent it reads it as a share of the left. */

  function isPct(n) { return n && n.t === "post" && n.op === "%"; }

  function evaluate(node, K) {
    switch (node.t) {
      case "num": return K.lit(node.v);
      case "name": return K.konst(node.v);
      case "call": {
        var args = [];
        for (var i = 0; i < node.args.length; i++) { args.push(evaluate(node.args[i], K)); }
        return K.call(node.name, args);
      }
      case "un":
        if (node.op === "-") { return K.neg(evaluate(node.a, K)); }
        return K.not(evaluate(node.a, K));
      case "post":
        if (node.op === "%") { return K.pct(evaluate(node.a, K)); }
        return K.fact(evaluate(node.a, K));
      case "bin": {
        var op = node.op;
        if (op === "+" || op === "-") {
          var a = evaluate(node.a, K);
          var b = isPct(node.b)
            ? K.pct(K.mul(a, evaluate(node.b.a, K)))
            : evaluate(node.b, K);
          return op === "+" ? K.add(a, b) : K.sub(a, b);
        }
        var x = evaluate(node.a, K), y = evaluate(node.b, K);
        switch (op) {
          case "*": return K.mul(x, y);
          case "/": return K.div(x, y);
          case "mod": return K.mod(x, y);
          case "^": return K.pow(x, y);
          default: return K.bit(op, x, y);
        }
      }
    }
    fail("This expression cannot be worked out");
  }

  /* ================= formatting ================= */

  function group(intPart, every, sep) {
    var out = "", n = 0;
    for (var i = intPart.length - 1; i >= 0; i--) {
      out = intPart[i] + out;
      if (++n % every === 0 && i > 0) { out = sep + out; }
    }
    return out;
  }

  /* the number as a person reads it: at most `sig` significant digits, grouped
     in threes, and in scientific notation when it will not fit */
  function formatDec(x, sig, grouped) {
    sig = sig || 17;
    var r = rnd(x.d, x.e, sig);
    if (isZero(r)) { return "0"; }
    var neg = r.d < 0n, s = (neg ? -r.d : r.d).toString(), e = r.e;
    var pt = s.length + e, out;
    /* a long number written out in full is only honest if every digit of it
       is real: 20 factorial is nineteen digits and all of them are its own,
       while two to the hundredth rounded to seventeen would be thirty digits
       of which thirteen were invented by the rounding */
    var exact = digits(x.d) <= sig;
    var wide = (pt > sig && !(exact && pt <= 21)) || pt < -(sig - 1);
    if (wide) {
      var mant = s.length > 1 ? s[0] + "." + s.slice(1) : s;
      out = mant + "e" + (pt - 1 >= 0 ? "+" : "") + (pt - 1);
    } else if (e >= 0) {
      out = s + "0".repeat(e);
      if (grouped) { out = group(out, 3, ","); }
    } else if (pt > 0) {
      var ip = s.slice(0, pt), fp = s.slice(pt);
      out = (grouped ? group(ip, 3, ",") : ip) + "." + fp;
    } else {
      out = "0." + "0".repeat(-pt) + s;
    }
    return neg ? "-" + out : out;
  }

  function formatInt(v, base, bits, grouped) {
    var span = BigInt(bits || 64);
    var u = v < 0n ? v + (1n << span) : v;
    var s = u.toString(base);
    if (base === 10) {
      s = v.toString(10);
      return grouped ? (v < 0n ? "-" + group(s.slice(1), 3, ",") : group(s, 3, ",")) : s;
    }
    s = s.toUpperCase();
    if (!grouped) { return s; }
    return group(s, base === 2 ? 4 : base === 16 ? 4 : 3, " ");
  }

  /* ================= the front door ================= */

  function run(src, opts) {
    opts = opts || {};
    var prog = opts.mode === "programmer";
    var toks = implicit(tokenize(String(src), prog, prog ? (opts.base || 10) : 10));
    if (!toks.length) { fail("Nothing to work out"); }
    var K = prog ? progKernel(opts) : decKernel(opts);
    return evaluate(parse(toks), K);
  }

  /* live evaluation while somebody is still typing: an expression that stops
     on an operator or leaves a bracket open is not an error yet, it is
     unfinished, so it is closed off and answered provisionally */
  function partial(src, opts) {
    var s = String(src);
    try { return { ok: true, value: run(s, opts), whole: true }; }
    catch (e) {
      var t = s, was;
      do {
        was = t;
        t = t.replace(/\s*(?:[+\-*\/^&|~]|\bmod\b|\band\b|\bor\b|\bxor\b|\bnor\b|\bnand\b|\blsh\b|\brsh\b|\brol\b|\bror\b|\()\s*$/i, "");
      } while (t !== was);
      var open = 0;
      for (var i = 0; i < t.length; i++) {
        if (t[i] === "(") { open++; }
        else if (t[i] === ")") { open--; }
      }
      if (open > 0) { t += ")".repeat(open); }
      if (!t.trim()) { return { ok: false, error: e.message, whole: true }; }
      try { return { ok: true, value: run(t, opts), whole: false }; }
      catch (e2) { return { ok: false, error: e.message, whole: true }; }
    }
  }

  var API = {
    CalcError: CalcError,
    run: run, partial: partial, parse: parse, tokenize: tokenize, implicit: implicit,
    formatDec: formatDec, formatInt: formatInt,
    dec: {
      Dec: Dec, fromString: decFromString, fromNumber: decFromNumber,
      toString: decToString, toNumber: decToNumber,
      add: dAdd, sub: dSub, mul: dMul, div: dDiv, mod: dMod, neg: dNeg, abs: dAbs,
      pow: function (a, b) { return decKernel({}).pow(a, b); },
      cmp: dCmp, isZero: isZero, zero: ZERO, one: ONE, round: rnd
    },
    /* one text answer for a source expression, which is what the test file and
       anything else outside the page asks for */
    text: function (src, opts) {
      opts = opts || {};
      var v = run(src, opts);
      return opts.mode === "programmer"
        ? formatInt(v, opts.base || 10, opts.bits || 64, false)
        : formatDec(v, opts.sig || 17, false);
    }
  };

  if (typeof globalThis !== "undefined") { globalThis.Calc = API; }
  if (typeof module !== "undefined" && module.exports) { module.exports = API; }
})();
