/* Fifty expressions with the answer each one ought to give, across all four
   of the calculator's modes, run against the same engine the page runs.

     node tools/calc-test.mjs

   The engine is a classic script with no imports, exactly so this file can
   load it without a browser. RPN is a stack rather than an expression, so the
   nine RPN cases are written as the keys pressed and folded through the same
   decimal arithmetic the page's stack uses. */
import { readFileSync } from "fs";
import { dirname, join } from "path";

const HERE = dirname(new URL(import.meta.url).pathname);
const src = readFileSync(join(HERE, "..", "assets/js/calc-engine.js"), "utf8");
(0, eval)(src);
const Calc = globalThis.Calc;
const D = Calc.dec;

/* [mode label, expression, expected, options] */
const CASES = [
  /* ---- Standard: the arithmetic anyone would check first ---- */
  ["Standard", "0.1+0.2", "0.3", {}],
  ["Standard", "0.1+0.2-0.3", "0", {}],
  ["Standard", "1.1*3", "3.3", {}],
  ["Standard", "2+3*4", "14", {}],
  ["Standard", "(2+3)*4", "20", {}],
  ["Standard", "10/4", "2.5", {}],
  ["Standard", "1/3", "0.33333333333333333", {}],
  ["Standard", "2.675*100", "267.5", {}],
  ["Standard", "1e20+1-1e20", "1", {}],
  ["Standard", "9007199254740993+0", "9007199254740993", {}],
  ["Standard", "-7/2", "-3.5", {}],
  ["Standard", "7 mod 3", "1", {}],
  ["Standard", "-7 mod 3", "-1", {}],
  ["Standard", "5-8", "-3", {}],
  ["Standard", "0.3-0.1", "0.2", {}],

  /* ---- percent, the way every other calculator does it ---- */
  ["Standard", "200+10%", "220", {}],
  ["Standard", "200-10%", "180", {}],
  ["Standard", "200*10%", "20", {}],
  ["Standard", "50%", "0.5", {}],
  ["Standard", "12.5%*80", "10", {}],

  /* ---- Scientific ---- */
  ["Scientific", "2^10", "1024", {}],
  ["Scientific", "2^3^2", "512", {}],
  ["Scientific", "-2^2", "-4", {}],
  ["Scientific", "(-2)^2", "4", {}],
  ["Scientific", "sqrt(16)", "4", {}],
  ["Scientific", "sqrt(2)", "1.4142135623730951", {}],
  ["Scientific", "sin(30)", "0.5", { angle: "deg" }],
  ["Scientific", "cos(90)", "0", { angle: "deg" }],
  ["Scientific", "tan(45)", "1", { angle: "deg" }],
  ["Scientific", "sin(100)", "1", { angle: "grad" }],
  ["Scientific", "asin(0.5)", "30", { angle: "deg" }],
  ["Scientific", "atan(1)", "0.7853981633974483", { angle: "rad" }],
  ["Scientific", "log(1000)", "3", {}],
  ["Scientific", "ln(e)", "1", {}],
  ["Scientific", "log2(1024)", "10", {}],
  ["Scientific", "10!", "3628800", {}],
  ["Scientific", "20!", "2432902008176640000", {}],
  ["Scientific", "2pi", "6.2831853071795865", {}],
  ["Scientific", "3(4+1)", "15", {}],
  ["Scientific", "ncr(49,6)", "13983816", {}],
  ["Scientific", "gcd(1071,462)", "21", {}],
  ["Scientific", "2^100", "1.2676506002282294e+30", {}],

  /* ---- Programmer: 64 bit two's complement ---- */
  ["Programmer", "FF and 0F", "F", { mode: "programmer", base: 16 }],
  ["Programmer", "F0 or 0F", "FF", { mode: "programmer", base: 16 }],
  ["Programmer", "FF xor 0F", "F0", { mode: "programmer", base: 16 }],
  ["Programmer", "not 0", "FFFFFFFFFFFFFFFF", { mode: "programmer", base: 16 }],
  ["Programmer", "1 lsh 10", "1024", { mode: "programmer", base: 10 }],
  ["Programmer", "255 rsh 4", "15", { mode: "programmer", base: 10 }],
  ["Programmer", "1 lsh 1000", "100000000", { mode: "programmer", base: 2 }],
  ["Programmer", "777 and 070", "70", { mode: "programmer", base: 8 }],
  ["Programmer", "7/2", "3", { mode: "programmer", base: 10 }],
  ["Programmer", "1 lsh 7", "80", { mode: "programmer", base: 16, bits: 8 }],
  ["Programmer", "not 0", "FFFF", { mode: "programmer", base: 16, bits: 16 }],
  ["Programmer", "100 mod 7", "2", { mode: "programmer", base: 10 }]
];

/* RPN: the keys pressed, and what the stack's top should read afterwards.
   Numbers push, an operator takes the two under it. */
const RPN = [
  [["3", "4", "+"], "7"],
  [["0.1", "0.2", "+"], "0.3"],
  [["5", "1", "2", "+", "4", "*", "+", "3", "-"], "14"],
  [["2", "10", "^"], "1024"],
  [["9", "sqrt"], "3"],
  [["7", "2", "/"], "3.5"],
  [["1", "3", "/"], "0.33333333333333333"],
  [["6", "neg"], "-6"],
  [["100", "3", "%"], "3"]
];

function rpn(keys) {
  const st = [];
  const pop = () => { if (!st.length) { throw new Error("stack is empty"); } return st.pop(); };
  for (const k of keys) {
    if (/^-?[\d.]/.test(k)) { st.push(D.fromString(k)); continue; }
    if (k === "neg") { st.push(D.neg(pop())); continue; }
    if (k === "sqrt") { st.push(D.fromNumber(Math.sqrt(D.toNumber(pop())))); continue; }
    const b = pop(), a = pop();
    if (k === "+") { st.push(D.add(a, b)); }
    else if (k === "-") { st.push(D.sub(a, b)); }
    else if (k === "*") { st.push(D.mul(a, b)); }
    else if (k === "/") { st.push(D.div(a, b)); }
    else if (k === "^") { st.push(D.pow(a, b)); }
    else if (k === "%") { st.push(D.div(D.mul(a, b), D.fromString("100"))); }
    else { throw new Error("unknown key " + k); }
  }
  return Calc.formatDec(st[st.length - 1], 17, false);
}

let pass = 0, fail = 0;
const wide = 26;
for (const [mode, expr, want, opts] of CASES) {
  let got;
  try { got = Calc.text(expr, opts); }
  catch (e) { got = "error: " + e.message; }
  const ok = got === want;
  ok ? pass++ : fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${mode.padEnd(11)} ${expr.padEnd(wide)} = ${got}${ok ? "" : "   want " + want}`);
}
for (const [keys, want] of RPN) {
  let got;
  try { got = rpn(keys); }
  catch (e) { got = "error: " + e.message; }
  const ok = got === want;
  ok ? pass++ : fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${"RPN".padEnd(11)} ${keys.join(" ").padEnd(wide)} = ${got}${ok ? "" : "   want " + want}`);
}

/* the errors have to be said plainly, and each one has to be the right one */
const ERRORS = [
  ["1/0", {}, "Cannot divide by zero"],
  ["0/0", {}, "Cannot divide by zero"],
  ["sqrt(-4)", {}, "The square root of a negative number is not real"],
  ["ln(0)", {}, "A logarithm needs a number above zero"],
  ["tan(90)", { angle: "deg" }, "That angle has no tangent"],
  ["2+", {}, "The expression stops early"],
  ["(2+3", {}, "A bracket is not closed"],
  ["fish(2)", {}, '"fish" is not a function this knows'],
  ["1 and 2", {}, "Bitwise work belongs in Programmer"],
  ["1/0", { mode: "programmer", base: 10 }, "Cannot divide by zero"]
];
for (const [expr, opts, want] of ERRORS) {
  let got = "no error";
  try { Calc.text(expr, opts); } catch (e) { got = e.message; }
  const ok = got === want;
  ok ? pass++ : fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${"Errors".padEnd(11)} ${expr.padEnd(wide)} = ${got}${ok ? "" : "   want " + want}`);
}

console.log(`\n${pass} passed, ${fail} failed, ${pass + fail} checks`);
process.exit(fail ? 1 : 0);
