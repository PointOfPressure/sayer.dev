// Line skins. Each skin turns a line into glowing segments through emit(x0, y0, x1, y1,
// halfWidth, glow, hot, alpha, r, g, b, glowStrength), so the same code draws in the
// WebGL game and in the 2D locker preview.

export const SKINS = [
  { id: "solid", name: "Solid", how: "free" },
  { id: "stripes", name: "Stripes", how: "free", two: true },
  { id: "dashed", name: "Dashed", price: 150, two: true },
  { id: "twin", name: "Twin rail", price: 300, two: true },
  { id: "pulse", name: "Pulse", price: 450, two: true },
  { id: "fade", name: "Two-tone", price: 600, two: true },
  { id: "tube", name: "Neon tube", price: 800, two: true },
  { id: "circuit", name: "Circuit", ach: "regular", two: true },
  { id: "comet", name: "Comet", ach: "survive", two: true },
  { id: "glitch", name: "Glitch", ach: "ten", two: true },
  { id: "gold", name: "Gold", ach: "hundred" },
  { id: "rainbow", name: "Rainbow", ach: "rainbow" },
];
export const skinById = id => SKINS.find(s => s.id === id) || SKINS[0];

const cache = new Map();
export function rgb(h, l) {
  h = ((Math.round(h) % 360) + 360) % 360; l = Math.round(l);
  const k = h * 101 + l;
  let c = cache.get(k);
  if (!c) {
    const L = l / 100, a = Math.min(L, 1 - L), f = n => { const t = (n + h / 30) % 12; return L - a * Math.max(-1, Math.min(t - 3, 9 - t, 1)); };
    c = [f(0), f(8), f(4)]; cache.set(k, c);
  }
  return c;
}

// Walk a path back from h for len units; fn(ax, ay, bx, by, along, legDx, legDy, flags) per piece.
// flags marks ends that meet another piece of the same straight leg (1 = start, 2 = end): those
// are drawn flat so neighbouring pieces don't overlap. Corners and the two ends stay round.
// Parts of a line outside the cull box (the screen, plus a margin) are skipped.
let cull = null;
// minPiece: zoomed far out, smooth skins don't need 4-unit pieces; this keeps each piece at
// least a few pixels long, so a huge line doesn't become tens of thousands of draws
let minPiece = 0, coarseOn = false;
export function setCull(x0, y0, x1, y1, mp = 0) { cull = x0 === undefined ? null : [x0, y0, x1, y1]; minPiece = x0 === undefined ? 0 : mp; }
const outside = (ax, ay, bx, by) => cull && (Math.max(ax, bx) < cull[0] || Math.min(ax, bx) > cull[2] || Math.max(ay, by) < cull[1] || Math.min(ay, by) > cull[3]);

export function walk(pts, h, len, fn, piece = 0) {
  let prev = h, left = len, along = 0;
  for (let i = pts.length - 1; i >= 0 && left > 0; i--) {
    const q = pts[i], d = Math.abs(prev.x - q.x) + Math.abs(prev.y - q.y);
    if (d <= 0) continue;
    const use = Math.min(d, left), ux = (q.x - prev.x) / d, uy = (q.y - prev.y) / d;
    if (outside(prev.x, prev.y, prev.x + ux * use, prev.y + uy * use)) { along += use; left -= use; prev = q; continue; }
    if (piece) {
      if (piece < minPiece) piece = minPiece;
      for (let t = 0; t < use; t += piece) {
        const t2 = Math.min(use, t + piece);
        if (cull && outside(prev.x + ux * t, prev.y + uy * t, prev.x + ux * t2, prev.y + uy * t2)) continue;
        fn(prev.x + ux * t, prev.y + uy * t, prev.x + ux * t2, prev.y + uy * t2, along + t, ux, uy, (t > 0 ? 1 : 0) | (t2 < use ? 2 : 0));
      }
    } else fn(prev.x, prev.y, prev.x + ux * use, prev.y + uy * use, along, ux, uy, 0);
    along += use; left -= use; prev = q;
  }
}

const seeded = (a, b) => { const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); };
const lerpHue = (a, b, t) => { let d = ((b - a + 540) % 360) - 180; return a + d * t; };

// The visible legs of a line, head first: [ax, ay, bx, by, along, ux, uy].
function legsOf(L) {
  const out = [];
  walk(L.pts, L.h, L.len, (ax, ay, bx, by, al, ux, uy) => out.push([ax, ay, bx, by, al, ux, uy]));
  return out;
}

// Patterns are pinned to the world, not to the head, so they sit still on the trail as the
// line grows instead of crawling along it. The phase is x + y, which runs continuously
// along any path made of straight legs.
// For each leg, cut it wherever the phase hits period * m + an offset, then call
// fn(ax, ay, bx, by, phaseMid, ux, uy, flags) per piece.
function phased(L, period, offsets, fn) {
  for (const g of legsOf(L)) {
    const n = Math.abs(g[2] - g[0]) + Math.abs(g[3] - g[1]), p0 = g[0] + g[1], sg = g[5] + g[6], cuts = [];
    for (const o of offsets) {
      // first t > 0 where p0 + sg * t ≡ o (mod period)
      let t = (((sg > 0 ? o - p0 : p0 - o) % period) + period) % period;
      if (t < 1e-6) t += period;
      for (; t < n - 1e-6; t += period) cuts.push(t);
    }
    cuts.sort((a, b) => a - b); cuts.unshift(0); cuts.push(n);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const t0 = cuts[i], t1 = cuts[i + 1];
      if (t1 - t0 < 1e-6) continue;
      fn(g[0] + g[5] * t0, g[1] + g[6] * t0, g[0] + g[5] * t1, g[1] + g[6] * t1, p0 + sg * (t0 + t1) / 2, g[5], g[6], (i > 0 ? 1 : 0) | (i + 2 < cuts.length ? 2 : 0), p0 + sg * t0, p0 + sg * t1);
    }
  }
}
const pmod = (p, m) => ((p % m) + m) % m;

// L: { pts, h, len, hue, hue2, skin, alpha, E, id }  w: line width
export function drawSkin(L, w, T, glow, emit) {
  const hw = w / 2, E = L.E || 0, A = L.alpha ?? 1;
  const hot = E > 10 ? Math.min(1, (E - 10) / 50) : 0;
  const gs = glow ? 0.62 + 0.2 * E / 100 : 0, gw = glow ? w * 0.9 + 1.4 : 0;
  const c = rgb(L.hue, 60), skin = L.skin || "solid", h2 = L.hue2 ?? L.hue + 140, c2 = rgb(h2, 62);
  const solid = (col = c, a = A) => walk(L.pts, L.h, L.len, (ax, ay, bx, by) => emit(ax, ay, bx, by, hw, gw, hot, a, col[0], col[1], col[2], gs));
  // smooth colour along the line: colAt(along) at both ends of every short piece
  const smooth = (colAt, piece = 4, width = hw, alphaAt = null) => walk(L.pts, L.h, L.len, (ax, ay, bx, by, al, ux, uy, fl) => {
    const al2 = al + Math.abs(bx - ax) + Math.abs(by - ay);
    let k0 = colAt(al), k1 = colAt(al2);
    let a = A;
    if (alphaAt) {
      // fold a changing alpha into the colours so it fades smoothly too
      const a0 = alphaAt(al), a1 = alphaAt(al2), m = Math.max(a0, a1, 1e-3);
      k0 = [k0[0] * a0 / m, k0[1] * a0 / m, k0[2] * a0 / m]; k1 = [k1[0] * a1 / m, k1[1] * a1 / m, k1[2] * a1 / m]; a = A * m;
    }
    emit(ax, ay, bx, by, typeof width === "function" ? width(al) : width, gw, hot, a, k0[0], k0[1], k0[2], gs, k1[0], k1[1], k1[2], fl);
  }, piece);

  // zoomed far out (pieces of 6+ units), patterns are smaller than a few pixels: draw them plain.
  // A 73k striped line was 18,000 pieces a frame at full zoom-out.
  // (with a margin either side: the camera eases through the threshold as a line grows, and right on
  // it patterned skins flipped between pattern and plain every frame, 29 Oct)
  const coarse = coarseOn = minPiece >= (coarseOn ? 5.4 : 6.6);
  if (coarse && (skin === "stripes" || skin === "dashed" || skin === "circuit" || skin === "glitch" || skin === "twin" || skin === "tube")) { solid(); return; }
  switch (skin) {
    case "stripes": {
      // 8-unit bands with a short soft edge, so colours meet cleanly even on a corner
      const at = p => {
        const q = pmod(p, 16), k = Math.min(1, Math.max(0, q - 7.5)) - Math.min(1, Math.max(0, q - 15.5)) + Math.min(1, Math.max(0, 0.5 - q));
        return [c[0] + (c2[0] - c[0]) * k, c[1] + (c2[1] - c[1]) * k, c[2] + (c2[2] - c[2]) * k];
      };
      phased(L, 8, [-0.5, 0.5], (ax, ay, bx, by, pm, ux, uy, fl, pa, pb) => {
        const k0 = at(pa), k1 = at(pb);
        emit(ax, ay, bx, by, hw, gw, hot, A, k0[0], k0[1], k0[2], gs, k1[0], k1[1], k1[2], fl);
      });
      break;
    }
    case "dashed":
      solid();
      { const d2 = rgb(h2, 78); phased(L, 7, [0], (ax, ay, bx, by, pm) => { if (Math.floor(pmod(pm, 14) / 7) === 0) emit(ax, ay, bx, by, Math.max(0.45, w * 0.26), 0, 0, A, d2[0], d2[1], d2[2], 0); }); }
      break;
    case "twin": case "tube": {
      // two rails offset to each side, mitred at corners so they bend cleanly
      const off = skin === "tube" ? w * 0.42 : w * 0.38, rw = skin === "tube" ? Math.max(0.4, w * 0.17) : Math.max(0.4, w * 0.21);
      const rc = skin === "tube" ? rgb(L.hue, 72) : c, rc2 = skin === "tube" ? rc : c2;
      const legs = legsOf(L);
      const corner = (i, end) => {
        // offset direction at a leg end: its own normal, plus the neighbour's at a turn
        const g = legs[i], nx = -g[6], ny = g[5], j = end ? i + 1 : i - 1, o = legs[j];
        if (!o || Math.abs(o[5] * g[5] + o[6] * g[6]) > 0.5) return [nx, ny];
        return [nx - o[6], ny + o[5]];
      };
      legs.forEach((g, i) => {
        const [sx, sy] = corner(i, false), [ex, ey] = corner(i, true);
        emit(g[0] + sx * off, g[1] + sy * off, g[2] + ex * off, g[3] + ey * off, rw, gw * 0.7, hot, A, rc[0], rc[1], rc[2], gs);
        emit(g[0] - sx * off, g[1] - sy * off, g[2] - ex * off, g[3] - ey * off, rw, gw * 0.7, hot, A, rc2[0], rc2[1], rc2[2], gs);
        if (skin === "tube") emit(g[0], g[1], g[2], g[3], hw * 0.8, 0, 0, A * 0.35, c2[0], c2[1], c2[2], 0);
      });
      break;
    }
    case "pulse": {
      const at = al => { const b = Math.max(0, Math.sin(al * 0.12 - T * 8)); return rgb(lerpHue(L.hue, h2, b), 56 + 18 * b); };
      smooth(at, 5);
      break;
    }
    case "fade":
      smooth(al => rgb(lerpHue(L.hue, h2, Math.min(1, al / L.len)), 60), 16);
      break;
    case "circuit": {
      // a dim trace with bright pads; every other pad sends a little trace off to the side,
      // bending once and ending in a via
      solid(rgb(L.hue, 52));
      const pad = rgb(h2, 78), tr = rgb(h2, 62), P = 22;
      phased(L, P, [0], (ax, ay, bx, by, pm, ux, uy, fl, pa) => {
        if (!(fl & 1)) return;   // pads sit where the phase crosses a multiple of P (piece starts)
        const i = Math.round(pa / P), side = (i & 1) ? 1 : -1, nx = -uy * side, ny = ux * side;
        emit(ax - ux * w * 0.45, ay - uy * w * 0.45, ax + ux * w * 0.45, ay + uy * w * 0.45, w * 0.42, glow ? 1.4 : 0, 0, A, pad[0], pad[1], pad[2], 0.7);
        if (i % 2 === 0) return;
        const o = w * 1.9, kx = ax + nx * o, ky = ay + ny * o, ex = kx + ux * w * 1.3, ey = ky + uy * w * 1.3, tw = Math.max(0.3, w * 0.13);
        emit(ax + nx * w * 0.5, ay + ny * w * 0.5, kx, ky, tw, 0, 0, A * 0.9, tr[0], tr[1], tr[2], 0);
        emit(kx, ky, ex, ey, tw, 0, 0, A * 0.9, tr[0], tr[1], tr[2], 0);
        emit(ex, ey, ex, ey, Math.max(0.5, w * 0.26), glow ? 0.9 : 0, 0, A, pad[0], pad[1], pad[2], 0.6);
      });
      break;
    }
    case "comet":
      // the tail dims but never disappears: every part of a line can kill, so it must stay visible
      smooth(al => rgb(lerpHue(L.hue, h2, al / L.len), 60), 10, al => hw * (1 - 0.3 * al / L.len), al => 1 - 0.5 * al / L.len);
      break;
    case "glitch": {
      const tick = Math.floor(T * 10);
      phased(L, 7, [0], (ax, ay, bx, by, pm, ux, uy, fl) => {
        const i = Math.floor(pm / 7), r = seeded(tick + (L.id || 0), i);
        const j = r < 0.18 ? (seeded(i, tick) - 0.5) * w * 2.2 : 0;
        const col = r > 0.86 ? c2 : c;
        emit(ax - uy * j, ay + ux * j, bx - uy * j, by + ux * j, hw, gw, hot, A, col[0], col[1], col[2], gs, col[0], col[1], col[2], j ? 0 : fl);
      });
      break;
    }
    case "gold": {
      const g = rgb(44, 52), shine = rgb(48, 86);
      smooth(al => {
        const p = ((al - T * 140) % 170 + 170) % 170, k = p < 16 ? Math.sin(p / 16 * Math.PI) : 0;
        return [g[0] + (shine[0] - g[0]) * k, g[1] + (shine[1] - g[1]) * k, g[2] + (shine[2] - g[2]) * k];
      }, 3);
      break;
    }
    case "rainbow":
      smooth(al => rgb(T * 90 - al * 1.6, 60), 8);
      break;
    case "void": {
      // black: a dim rim in their colour, then the core darkened to black on top (flag 4 = dark pass)
      const rim = rgb(L.hue, 22);
      solid(rim);
      // stops short of the head so the head stays clear
      const cut = w * 1.6;
      walk(L.pts, L.h, L.len, (ax, ay, bx, by, al) => {
        const n = Math.abs(bx - ax) + Math.abs(by - ay);
        if (al + n <= cut) return;
        if (al < cut) { const f = (cut - al) / n; ax += (bx - ax) * f; ay += (by - ay) * f; }
        emit(ax, ay, bx, by, hw * 0.72, 0, hot, A, 0, 0, 0, 0, 0, 0, 0, 4);
      });
      break;
    }
    default:
      solid();
  }

  // big lines get powerline's pale dashed stripe down the middle
  if (L.len > 4000 && skin !== "stripes" && !coarse) {
    const a = Math.min(1, (L.len - 4000) / 500) * 0.8 * A, K = w / 4 * 1.5, pale = rgb(L.hue, 90);
    phased(L, 33 * K, [0, 15 * K], (ax, ay, bx, by, pm) => { if (pmod(pm, 33 * K) < 15 * K) emit(ax, ay, bx, by, Math.max(0.4, (w - 2) / 2), 0, 0, a, pale[0], pale[1], pale[2], 0); });
  }
}
