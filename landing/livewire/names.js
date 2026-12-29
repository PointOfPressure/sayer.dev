// Bot names: a third from the hand-picked list in sim.js, the rest made up the ways players name
// themselves (a first name, often lowercase, sometimes with a number; two words run together; a pet
// name). The parts come from faker's lists (names-data.js, made by tools/names.mjs).
import { FIRST, ADJ, ANIMALS } from "./names-data.js";

const cap = s => s[0].toUpperCase() + s.slice(1);
export function madeName(r = Math.random) {
  const pick = a => a[(r() * a.length) | 0], n = r();
  if (n < 0.5) {
    const f = pick(FIRST), k = r(), t = r();
    let s = k < 0.6 ? f.toLowerCase() : k < 0.94 ? f : f.toUpperCase();
    if (t < 0.12) s += (r() * 100) | 0;
    else if (t < 0.17) s += 2007 + ((r() * 10) | 0);
    else if (t < 0.2) s += "_" + ((r() * 1000) | 0);
    else if (t < 0.24) s = s.toLowerCase() + pick(["yt", "x", "xd", "_", "lol", "gg", "z"]);
    return s.slice(0, 16);
  }
  if (n < 0.8) {
    const a = pick(ADJ), b = pick(ANIMALS), k = r();
    return (k < 0.45 ? a + " " + b : k < 0.8 ? a + b : cap(a) + cap(b)).slice(0, 16);
  }
  if (n < 0.95) return pick(ANIMALS) + (r() < 0.3 ? (r() * 100) | 0 : "");
  return pick(ADJ);
}
