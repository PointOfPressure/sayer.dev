/* Expressions in x: tokenizer, recursive-descent parser, tree evaluator,
   symbolic differentiation, simplification and a precedence-aware printer.

   This began inside the graphing calculator and moved out when the numerical
   methods page needed the same thing. One copy, one set of tests: the graphing
   calculator suite in ~/sayer-audit/ck/graphing.mjs checks the derivatives
   against a central difference of the original function, so anything that
   breaks in here shows up there.

   No eval and no Function constructor: an expression becomes a tree, and the
   tree is walked.                                                            */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; }
  else { root.MathsExpr = api; }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var FUNCS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan,
    asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp,
    ln: Math.log, log: Math.log10, floor: Math.floor, ceil: Math.ceil, sign: Math.sign
  };
  var CONSTS = { pi: Math.PI, e: Math.E };

  function tokenize(src) {
    var tokens = [], i = 0;
    while (i < src.length) {
      var c = src[i];
      if (c === " " || c === "\t") { i++; continue; }
      if (/[0-9.]/.test(c)) {
        var start = i;
        while (i < src.length && /[0-9.]/.test(src[i])) { i++; }
        tokens.push({ t: "num", v: parseFloat(src.slice(start, i)) });
        continue;
      }
      if (/[a-zA-Z]/.test(c)) {
        var s2 = i;
        while (i < src.length && /[a-zA-Z]/.test(src[i])) { i++; }
        tokens.push({ t: "ident", v: src.slice(s2, i) });
        continue;
      }
      if ("+-*/^(),".indexOf(c) !== -1) { tokens.push({ t: c }); i++; continue; }
      throw new Error("unexpected character '" + c + "'");
    }
    tokens.push({ t: "end" });
    return tokens;
  }

  function parse(src) {
    var tokens = tokenize(src), pos = 0;
    function peek() { return tokens[pos]; }
    function next() { return tokens[pos++]; }
    function expect(t) { if (peek().t !== t) { throw new Error("expected '" + t + "'"); } return next(); }
    /* a primary may follow a primary with nothing between them, which is what
       makes 2x and 3sin(x) mean what everyone expects */
    function startsPrimary() {
      var t = peek().t;
      return t === "num" || t === "ident" || t === "(";
    }
    function parseExpr() {
      var node = parseTerm();
      while (peek().t === "+" || peek().t === "-") {
        var op = next().t;
        node = { type: "bin", op: op, l: node, r: parseTerm() };
      }
      return node;
    }
    function parseTerm() {
      var node = parseUnary();
      for (;;) {
        if (peek().t === "*" || peek().t === "/") {
          var op = next().t;
          node = { type: "bin", op: op, l: node, r: parseUnary() };
        } else if (startsPrimary()) {
          node = { type: "bin", op: "*", l: node, r: parseUnary() };
        } else { return node; }
      }
    }
    function parseUnary() {
      if (peek().t === "-") { next(); return { type: "neg", a: parseUnary() }; }
      if (peek().t === "+") { next(); return parseUnary(); }
      return parsePower();
    }
    function parsePower() {
      var node = parsePrimary();
      if (peek().t === "^") { next(); return { type: "bin", op: "^", l: node, r: parseUnary() }; }
      return node;
    }
    function parsePrimary() {
      var tk = peek();
      if (tk.t === "num") { next(); return { type: "num", v: tk.v }; }
      if (tk.t === "(") { next(); var n = parseExpr(); expect(")"); return n; }
      if (tk.t === "ident") {
        next();
        var name = tk.v.toLowerCase();
        if (peek().t === "(") {
          next(); var arg = parseExpr(); expect(")");
          if (!FUNCS[name]) { throw new Error("unknown function '" + name + "'"); }
          return { type: "call", name: name, a: arg };
        }
        if (name === "x") { return { type: "var" }; }
        if (CONSTS[name] !== undefined) { return { type: "num", v: CONSTS[name] }; }
        throw new Error("unknown name '" + name + "'");
      }
      throw new Error("unexpected token");
    }
    var ast = parseExpr();
    if (peek().t !== "end") { throw new Error("unexpected trailing input"); }
    return ast;
  }

  function evalAst(node, x) {
    switch (node.type) {
      case "num": return node.v;
      case "var": return x;
      case "neg": return -evalAst(node.a, x);
      case "call": return FUNCS[node.name](evalAst(node.a, x));
      case "bin":
        var l = evalAst(node.l, x), r = evalAst(node.r, x);
        if (node.op === "+") { return l + r; }
        if (node.op === "-") { return l - r; }
        if (node.op === "*") { return l * r; }
        if (node.op === "/") { return l / r; }
        if (node.op === "^") { return Math.pow(l, r); }
    }
    throw new Error("bad node");
  }

  /* a closure that never throws, because the callers plot with it */
  function fn(ast) {
    return function (x) {
      var v;
      try { v = evalAst(ast, x); } catch (e) { return NaN; }
      return typeof v === "number" ? v : NaN;
    };
  }

  var NUM = function (v) { return { type: "num", v: v }; };
  function isNum(n, v) { return n.type === "num" && (v === undefined || n.v === v); }

  /* Differentiation produces a lot of x*1 and 0+..., and an unsimplified
     derivative is unreadable even when it is right. */
  function simp(n) {
    if (n.type === "neg") {
      var a = simp(n.a);
      if (isNum(a)) { return NUM(-a.v); }
      if (a.type === "neg") { return a.a; }
      return { type: "neg", a: a };
    }
    if (n.type === "call") {
      var ca = simp(n.a);
      if (isNum(ca)) { return NUM(FUNCS[n.name](ca.v)); }
      return { type: "call", name: n.name, a: ca };
    }
    if (n.type !== "bin") { return n; }

    var l = simp(n.l), r = simp(n.r), op = n.op;
    if (isNum(l) && isNum(r)) {
      var v = op === "+" ? l.v + r.v : op === "-" ? l.v - r.v :
              op === "*" ? l.v * r.v : op === "/" ? l.v / r.v : Math.pow(l.v, r.v);
      if (isFinite(v)) { return NUM(v); }
    }
    if (op === "+") {
      if (isNum(l, 0)) { return r; }
      if (isNum(r, 0)) { return l; }
    }
    if (op === "-") {
      if (isNum(r, 0)) { return l; }
      if (isNum(l, 0)) { return { type: "neg", a: r }; }
    }
    if (op === "*") {
      if (isNum(l, 0) || isNum(r, 0)) { return NUM(0); }
      if (isNum(l, 1)) { return r; }
      if (isNum(r, 1)) { return l; }
      if (isNum(l, -1)) { return { type: "neg", a: r }; }
      if (isNum(r, -1)) { return { type: "neg", a: l }; }
    }
    if (op === "/") {
      if (isNum(l, 0)) { return NUM(0); }
      if (isNum(r, 1)) { return l; }
    }
    if (op === "^") {
      if (isNum(r, 1)) { return l; }
      if (isNum(r, 0)) { return NUM(1); }
      if (isNum(l, 1)) { return NUM(1); }
    }
    return { type: "bin", op: op, l: l, r: r };
  }

  /* One rule per node type. The awkward one is ^: with a constant exponent it
     is the power rule, and otherwise it needs the general form. */
  function deriv(n) {
    switch (n.type) {
      case "num": return NUM(0);
      case "var": return NUM(1);
      case "neg": return { type: "neg", a: deriv(n.a) };
      case "bin": {
        var l = n.l, r = n.r, dl = deriv(l), dr = deriv(r);
        if (n.op === "+" || n.op === "-") { return { type: "bin", op: n.op, l: dl, r: dr }; }
        if (n.op === "*") {
          return { type: "bin", op: "+",
            l: { type: "bin", op: "*", l: dl, r: r },
            r: { type: "bin", op: "*", l: l, r: dr } };
        }
        if (n.op === "/") {
          return { type: "bin", op: "/",
            l: { type: "bin", op: "-",
                 l: { type: "bin", op: "*", l: dl, r: r },
                 r: { type: "bin", op: "*", l: l, r: dr } },
            r: { type: "bin", op: "^", l: r, r: NUM(2) } };
        }
        if (n.op === "^") {
          if (r.type === "num") {
            return { type: "bin", op: "*",
              l: { type: "bin", op: "*", l: NUM(r.v),
                   r: { type: "bin", op: "^", l: l, r: NUM(r.v - 1) } },
              r: dl };
          }
          return { type: "bin", op: "*",
            l: { type: "bin", op: "^", l: l, r: r },
            r: { type: "bin", op: "+",
                 l: { type: "bin", op: "*", l: dr, r: { type: "call", name: "ln", a: l } },
                 r: { type: "bin", op: "/", l: { type: "bin", op: "*", l: r, r: dl }, r: l } } };
        }
        break;
      }
      case "call": {
        var a = n.a, da = deriv(a), inner;
        switch (n.name) {
          case "sin": inner = { type: "call", name: "cos", a: a }; break;
          case "cos": inner = { type: "neg", a: { type: "call", name: "sin", a: a } }; break;
          case "tan": inner = { type: "bin", op: "/", l: NUM(1),
                        r: { type: "bin", op: "^", l: { type: "call", name: "cos", a: a }, r: NUM(2) } }; break;
          case "exp": inner = { type: "call", name: "exp", a: a }; break;
          case "ln": inner = { type: "bin", op: "/", l: NUM(1), r: a }; break;
          case "log": inner = { type: "bin", op: "/", l: NUM(1),
                        r: { type: "bin", op: "*", l: a, r: NUM(Math.LN10) } }; break;
          case "sqrt": inner = { type: "bin", op: "/", l: NUM(1),
                         r: { type: "bin", op: "*", l: NUM(2), r: { type: "call", name: "sqrt", a: a } } }; break;
          case "abs": inner = { type: "call", name: "sign", a: a }; break;
          case "asin": inner = { type: "bin", op: "/", l: NUM(1),
                         r: { type: "call", name: "sqrt",
                              a: { type: "bin", op: "-", l: NUM(1), r: { type: "bin", op: "^", l: a, r: NUM(2) } } } }; break;
          case "acos": inner = { type: "neg", a: { type: "bin", op: "/", l: NUM(1),
                         r: { type: "call", name: "sqrt",
                              a: { type: "bin", op: "-", l: NUM(1), r: { type: "bin", op: "^", l: a, r: NUM(2) } } } } }; break;
          case "atan": inner = { type: "bin", op: "/", l: NUM(1),
                         r: { type: "bin", op: "+", l: NUM(1), r: { type: "bin", op: "^", l: a, r: NUM(2) } } }; break;
          /* flat almost everywhere, undefined on the steps; zero is the honest
             answer for a plot and for finding turning points */
          case "floor": case "ceil": case "sign": return NUM(0);
          default: throw new Error("no derivative for " + n.name);
        }
        return { type: "bin", op: "*", l: inner, r: da };
      }
    }
    throw new Error("bad node");
  }

  var PREC = { "+": 1, "-": 1, "*": 2, "/": 2, "^": 4 };
  function fmtNum(v) {
    if (Math.abs(v - Math.PI) < 1e-12) { return "pi"; }
    if (Math.abs(v - Math.E) < 1e-12) { return "e"; }
    if (Number.isInteger(v)) { return String(v); }
    return String(Number(v.toPrecision(6)));
  }
  /* precedence aware, so the output is correct and free of bracket soup */
  function str(n, prec) {
    prec = prec || 0;
    var s;
    switch (n.type) {
      case "num": return fmtNum(n.v);
      case "var": return "x";
      case "neg":
        s = "-" + str(n.a, 3);
        return prec > 2 ? "(" + s + ")" : s;
      case "call": return n.name + "(" + str(n.a, 0) + ")";
      case "bin": {
        var p = PREC[n.op];
        /* ^ is right associative, the rest left, which decides the brackets */
        var ls = str(n.l, n.op === "^" ? p + 1 : p);
        var rs = str(n.r, n.op === "^" ? p : p + 1);
        var op = n.op === "*" ? " * " : n.op === "^" ? "^" : " " + n.op + " ";
        s = ls + op + rs;
        return prec > p ? "(" + s + ")" : s;
      }
    }
    return "?";
  }

  return {
    FUNCS: FUNCS, CONSTS: CONSTS,
    tokenize: tokenize, parse: parse, evalAst: evalAst, fn: fn,
    simp: simp, deriv: deriv, str: str
  };
});
