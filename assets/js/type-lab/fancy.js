/* Type Lab: Unicode letter styles.

   No npm package had tables worth taking: the ones there were either random
   picks of look-alike characters or unlicensed. The mathematical styles do
   not need a table anyway. Unicode lays each one out as A to Z then a to z
   from a known start, and only the letters that were already encoded
   elsewhere (the Letterlike Symbols block, before 1D400 existed) are holes
   that point somewhere else. */

const A = 65, a = 97, D0 = 48;

/* start of capital A, small a, digit 0 (or null), and the holes */
const MATH = {
  bold: [0x1D400, 0x1D41A, 0x1D7CE, {}],
  italic: [0x1D434, 0x1D44E, null, { h: 0x210E }],
  boldItalic: [0x1D468, 0x1D482, null, {}],
  script: [0x1D49C, 0x1D4B6, null, { B: 0x212C, E: 0x2130, F: 0x2131, H: 0x210B, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211B, e: 0x212F, g: 0x210A, o: 0x2134 }],
  boldScript: [0x1D4D0, 0x1D4EA, null, {}],
  fraktur: [0x1D504, 0x1D51E, null, { C: 0x212D, H: 0x210C, I: 0x2111, R: 0x211C, Z: 0x2128 }],
  boldFraktur: [0x1D56C, 0x1D586, null, {}],
  double: [0x1D538, 0x1D552, 0x1D7D8, { C: 0x2102, H: 0x210D, N: 0x2115, P: 0x2119, Q: 0x211A, R: 0x211D, Z: 0x2124 }],
  sans: [0x1D5A0, 0x1D5BA, 0x1D7E2, {}],
  sansBold: [0x1D5D4, 0x1D5EE, 0x1D7EC, {}],
  sansItalic: [0x1D608, 0x1D622, null, {}],
  sansBoldItalic: [0x1D63C, 0x1D656, null, {}],
  mono: [0x1D670, 0x1D68A, 0x1D7F6, {}]
};

function mathStyle(key) {
  const [cap, small, dig, holes] = MATH[key];
  return (s) => Array.from(s, (ch) => {
    if (holes[ch]) { return String.fromCodePoint(holes[ch]); }
    const c = ch.charCodeAt(0);
    if (c >= A && c < A + 26) { return String.fromCodePoint(cap + c - A); }
    if (c >= a && c < a + 26) { return String.fromCodePoint(small + c - a); }
    if (dig && c >= D0 && c < D0 + 10) { return String.fromCodePoint(dig + c - D0); }
    return ch;
  }).join("");
}

function table(map) {
  return (s) => Array.from(s, (ch) => (map[ch] !== undefined ? map[ch] : ch)).join("");
}
function pairs(from, to) {
  const m = {}, f = Array.from(from), t = Array.from(to);
  f.forEach((ch, i) => { if (t[i] && t[i] !== "_") { m[ch] = t[i]; } });
  return m;
}

const circled = (s) => Array.from(s, (ch) => {
  const c = ch.charCodeAt(0);
  if (c >= A && c < A + 26) { return String.fromCodePoint(0x24B6 + c - A); }
  if (c >= a && c < a + 26) { return String.fromCodePoint(0x24D0 + c - a); }
  if (c >= 49 && c <= 57) { return String.fromCodePoint(0x2460 + c - 49); }
  if (ch === "0") { return "⓪"; }
  return ch;
}).join("");

const circledDark = (s) => Array.from(s, (ch) => {
  const c = ch.toUpperCase().charCodeAt(0);
  if (c >= A && c < A + 26) { return String.fromCodePoint(0x1F150 + c - A); }
  if (ch >= "1" && ch <= "9") { return String.fromCodePoint(0x2776 + ch.charCodeAt(0) - 49); }
  if (ch === "0") { return "⓿"; }
  return ch;
}).join("");

const squared = (base) => (s) => Array.from(s, (ch) => {
  const c = ch.toUpperCase().charCodeAt(0);
  if (c >= A && c < A + 26) { return String.fromCodePoint(base + c - A); }
  return ch;
}).join("");

const fullwidth = (s) => Array.from(s, (ch) => {
  const c = ch.charCodeAt(0);
  if (c === 32) { return "　"; }
  if (c >= 33 && c <= 126) { return String.fromCodePoint(c + 0xFEE0); }
  return ch;
}).join("");

const SMALL = Object.assign(pairs("abcdefghijklmnopqrstuvwxyz", "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ"),
  pairs("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ"));

const SUP = Object.assign(
  pairs("abcdefghijklmnopqrstuvwxyz", "ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖ_ʳˢᵗᵘᵛʷˣʸᶻ"),
  pairs("ABDEGHIJKLMNOPRTUVW", "ᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ"),
  pairs("CFSXYZ", "ᶜᶠˢˣʸᶻ"),
  pairs("0123456789+-=()", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾")
);

const FLIP = Object.assign(
  pairs("abcdefghijklmnopqrstuvwxyz", "ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz"),
  pairs("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "∀ꓭƆꓷƎℲ⅁HIſꓘ˥WNOԀΌꓤS⊥∩ΛMX⅄Z"),
  pairs("0123456789", "0ƖᄅƐㄣϛ9ㄥ86"),
  { ".": "˙", ",": "'", "'": ",", "\"": "„", "?": "¿", "!": "¡", "(": ")", ")": "(", "[": "]", "]": "[",
    "{": "}", "}": "{", "<": ">", ">": "<", "&": "⅋", "_": "‾", ";": "؛", "‿": "⁀" }
);
const upsideDown = (s) => s.split("\n").reverse().map((line) => Array.from(line).reverse().map((ch) => FLIP[ch] || ch).join("")).join("\n");

const combine = (mark) => (s) => Array.from(s, (ch) => (ch === "\n" ? ch : ch + mark)).join("");

/* combining marks above and below; the ones through the middle make it
   unreadable, so they are left out */
const UP = Array.from({ length: 0x36F - 0x300 + 1 }, (_, i) => 0x300 + i)
  .filter((c) => (c >= 0x300 && c <= 0x315) || (c >= 0x33D && c <= 0x344) || c === 0x346 || (c >= 0x34A && c <= 0x34C) || (c >= 0x350 && c <= 0x352) || c === 0x357 || c === 0x35B || (c >= 0x363 && c <= 0x36F));
const DOWN = [0x316, 0x317, 0x318, 0x319, 0x31C, 0x31D, 0x31E, 0x31F, 0x320, 0x323, 0x324, 0x325, 0x326, 0x329, 0x32A, 0x32B, 0x32C, 0x32D, 0x32E, 0x32F, 0x330, 0x331, 0x332, 0x333, 0x339, 0x33A, 0x33B, 0x33C, 0x345, 0x347, 0x348, 0x349, 0x34D, 0x34E, 0x353, 0x354, 0x355, 0x356, 0x359, 0x35A];

export function zalgo(s, strength, seed = 7) {
  let r = seed;
  const rand = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; };
  const k = strength / 100;
  return Array.from(s, (ch) => {
    if (/\s/.test(ch)) { return ch; }
    let out = ch;
    const up = Math.round(rand() * k * 5), down = Math.round(rand() * k * 4);
    for (let i = 0; i < up; i++) { out += String.fromCodePoint(UP[Math.floor(rand() * UP.length)]); }
    for (let i = 0; i < down; i++) { out += String.fromCodePoint(DOWN[Math.floor(rand() * DOWN.length)]); }
    return out;
  }).join("");
}

export const STYLES = [
  ["Bold", mathStyle("bold")],
  ["Italic", mathStyle("italic")],
  ["Bold italic", mathStyle("boldItalic")],
  ["Script", mathStyle("script")],
  ["Bold script", mathStyle("boldScript")],
  ["Fraktur", mathStyle("fraktur")],
  ["Bold fraktur", mathStyle("boldFraktur")],
  ["Double-struck", mathStyle("double")],
  ["Monospace", mathStyle("mono")],
  ["Sans", mathStyle("sans")],
  ["Sans bold", mathStyle("sansBold")],
  ["Sans italic", mathStyle("sansItalic")],
  ["Sans bold italic", mathStyle("sansBoldItalic")],
  ["Circled", circled],
  ["Circled, filled", circledDark],
  ["Squared", squared(0x1F130)],
  ["Squared, filled", squared(0x1F170)],
  ["Fullwidth", fullwidth],
  ["Small caps", table(SMALL)],
  ["Superscript", table(SUP)],
  ["Upside down", upsideDown],
  ["Strikethrough", combine("̶")],
  ["Underline", combine("̲")]
];
