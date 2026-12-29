// Heads. Every head is drawn through cap(...) like the skins, so the game, the locker and the
// mockup sheet share one look. D: { pts, h, len, hue, alpha, E }, w: line width, K: size scale.
import { walk, rgb } from "./skins.js";

// The default: a white droplet that runs along the path. Its spine is rounded through
// corners like water in a bent tube, so at a turn it flows round instead of pivoting.
function droplet(cap, D, w, K, glow, a) {
  const L = Math.min(D.len, 7.5 * K);
  // the path from the head back L units
  const P = [{ x: D.h.x, y: D.h.y }];
  walk(D.pts, D.h, L, (ax, ay, bx, by) => P.push({ x: bx, y: by }));
  // round each corner with a curve (radius about one line width)
  const S = [P[0]];
  for (let i = 1; i < P.length - 1; i++) {
    const p = P[i], q0 = P[i - 1], q1 = P[i + 1];
    const d0 = Math.hypot(q0.x - p.x, q0.y - p.y), d1 = Math.hypot(q1.x - p.x, q1.y - p.y);
    const r = Math.min(w * 1.3, d0 * 0.5, d1 * 0.5);
    if (r < 0.05) { S.push(p); continue; }
    const A = { x: p.x + (q0.x - p.x) / d0 * r, y: p.y + (q0.y - p.y) / d0 * r }, B = { x: p.x + (q1.x - p.x) / d1 * r, y: p.y + (q1.y - p.y) / d1 * r };
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, u = 1 - t;
      S.push({ x: u * u * A.x + 2 * u * t * p.x + t * t * B.x, y: u * u * A.y + 2 * u * t * p.y + t * t * B.y });
    }
  }
  if (P.length > 1) S.push(P[P.length - 1]);
  // fat rounded front tapering to a thin tail, in short pieces along the smoothed spine
  let along = 0;
  for (let i = 0; i + 1 < S.length; i++) {
    const p = S[i], q = S[i + 1], d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < 1e-4) continue;
    const n = Math.max(1, Math.ceil(d / 0.6));
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n, m = Math.min(1, (along + d * (t0 + t1) / 2) / L);
      const r = w * (1.0 - 0.6 * Math.pow(m, 1.6));
      cap(p.x + (q.x - p.x) * t0, p.y + (q.y - p.y) * t0, p.x + (q.x - p.x) * t1, p.y + (q.y - p.y) * t1, r, glow ? 1.1 : 0, 0, a * (1 - 0.35 * m), 1, 1, 1, glow ? 0.75 : 0);
    }
    along += d;
  }
  if (S.length < 2) cap(D.h.x, D.h.y, D.h.x, D.h.y, w, glow ? 1.1 : 0, 0, a, 1, 1, 1, glow ? 0.75 : 0);
}

function arrow(cap, D, w, K, glow, a, ux, uy) {
  const h = D.h, s = w * 2.2, nx = -uy, ny = ux;
  const tip = [h.x + ux * s * 0.7, h.y + uy * s * 0.7], l = [h.x - ux * s * 0.6 + nx * s * 0.8, h.y - uy * s * 0.6 + ny * s * 0.8], r = [h.x - ux * s * 0.6 - nx * s * 0.8, h.y - uy * s * 0.6 - ny * s * 0.8];
  cap(tip[0], tip[1], l[0], l[1], w * 0.32, glow ? 1.2 : 0, 0, a, 1, 1, 1, 0.8);
  cap(tip[0], tip[1], r[0], r[1], w * 0.32, glow ? 1.2 : 0, 0, a, 1, 1, 1, 0.8);
}

function spark(cap, D, w, K, glow, a, ux, uy, T) {
  // two prongs sticking forward with a live arc jumping between their tips
  const h = D.h, nx = -uy, ny = ux, p = w * 0.85, f = w * 1.5, c = rgb(D.hue, 82);
  for (const k of [-1, 1]) cap(h.x + nx * p * k, h.y + ny * p * k, h.x + ux * f + nx * p * k, h.y + uy * f + ny * p * k, w * 0.3, glow ? 0.8 : 0, 0, a, 1, 1, 1, 0.6);
  cap(h.x + nx * p, h.y + ny * p, h.x - nx * p, h.y - ny * p, w * 0.3, 0, 0, a, 1, 1, 1, 0);
  const tick = Math.floor(T * 20), rr = i => { const x = Math.sin(tick * 7.1 + i * 12.9) * 43758.5; return x - Math.floor(x) - 0.5; };
  let px = h.x + ux * f + nx * p, py = h.y + uy * f + ny * p;
  for (let i = 1; i <= 4; i++) {
    const g = i / 4, along = f + (i < 4 ? rr(i) * w * 0.9 + w * 0.3 : 0);
    const qx = h.x + ux * along + nx * p * (1 - 2 * g), qy = h.y + uy * along + ny * p * (1 - 2 * g);
    cap(px, py, qx, qy, w * 0.13, glow ? 1.6 : 0, 0.9, a, c[0], c[1], c[2], 0.9); px = qx; py = qy;
  }
}

function diode(cap, D, w, K, glow, a, ux, uy) {
  const h = D.h, nx = -uy, ny = ux, s = w * 1.6;
  const b0 = [h.x - ux * s, h.y - uy * s];
  // triangle pointing forward, then the bar
  cap(b0[0] + nx * s, b0[1] + ny * s, h.x, h.y, w * 0.26, glow ? 1 : 0, 0, a, 1, 1, 1, 0.7);
  cap(b0[0] - nx * s, b0[1] - ny * s, h.x, h.y, w * 0.26, glow ? 1 : 0, 0, a, 1, 1, 1, 0.7);
  cap(b0[0] + nx * s, b0[1] + ny * s, b0[0] - nx * s, b0[1] - ny * s, w * 0.26, glow ? 1 : 0, 0, a, 1, 1, 1, 0.7);
  cap(h.x + nx * s, h.y + ny * s, h.x - nx * s, h.y - ny * s, w * 0.34, glow ? 1.2 : 0, 0, a, 1, 1, 1, 0.8);
}

function orb(cap, D, w, K, glow, a, ux, uy, T) {
  const h = D.h, c = rgb(D.hue, 75), R = w * 1.25;
  cap(h.x, h.y, h.x, h.y, R, glow ? 2.2 : 0, 0.6, a, c[0], c[1], c[2], 0.9);
  for (let i = 0; i < 3; i++) {
    const t = T * 3 + i * 2.094, x = h.x + Math.cos(t) * R * 0.55, y = h.y + Math.sin(t) * R * 0.55;
    cap(x, y, x, y, w * 0.28, 0, 0, a, 1, 1, 1, 0);
  }
}

function visor(cap, D, w, K, glow, a, ux, uy) {
  // an outlined helmet with one bright slit across it
  const h = D.h, nx = -uy, ny = ux, c = rgb(D.hue, 72), r = w * 0.95, bk = w * 1.4;
  for (const k of [-1, 1]) cap(h.x - ux * bk + nx * r * k, h.y - uy * bk + ny * r * k, h.x + nx * r * k * 0.7, h.y + ny * r * k * 0.7, w * 0.2, 0, 0, a, 0.85, 0.9, 0.95, 0);
  cap(h.x + nx * r * 0.7, h.y + ny * r * 0.7, h.x + ux * r * 0.5, h.y + uy * r * 0.5, w * 0.2, 0, 0, a, 0.85, 0.9, 0.95, 0);
  cap(h.x - nx * r * 0.7, h.y - ny * r * 0.7, h.x + ux * r * 0.5, h.y + uy * r * 0.5, w * 0.2, 0, 0, a, 0.85, 0.9, 0.95, 0);
  cap(h.x - ux * w * 0.35 + nx * r * 0.75, h.y - uy * w * 0.35 + ny * r * 0.75, h.x - ux * w * 0.35 - nx * r * 0.75, h.y - uy * w * 0.35 - ny * r * 0.75, w * 0.24, glow ? 1.5 : 0, 0.8, a, c[0], c[1], c[2], 0.9);
}

function cube(cap, D, w, K, glow, a, ux, uy, T) {
  const h = D.h, s = w * 1.05, an = T * 1.6, cs = Math.cos(an) * s, sn = Math.sin(an) * s;
  const p = [[cs, sn], [-sn, cs], [-cs, -sn], [sn, -cs]].map(([x, y]) => [h.x + x, h.y + y]);
  for (let i = 0; i < 4; i++) { const q = p[(i + 1) % 4]; cap(p[i][0], p[i][1], q[0], q[1], w * 0.24, glow ? 1.1 : 0, 0, a, 1, 1, 1, 0.8); }
}

export const HEADS = { droplet, arrow, spark, diode, orb, visor, cube };
// what the locker sells: free, coins, or an achievement
export const HEAD_LIST = [
  { id: "droplet", name: "Droplet", how: "free" },
  { id: "arrow", name: "Arrowhead", price: 200 },
  { id: "diode", name: "Diode", price: 350 },
  { id: "cube", name: "Pixel cube", price: 450 },
  { id: "visor", name: "Visor", price: 700 },
  { id: "spark", name: "Spark plug", ach: "overcharge" },
  { id: "orb", name: "Plasma orb", ach: "len5k" },
];
export const headById = id => HEAD_LIST.find(h => h.id === id) || HEAD_LIST[0];

// Draw a head. Direction comes from the last bit of the path.
export function drawHeadShape(kind, cap, D, w, K, T, glow) {
  const a = D.alpha ?? 1, p = D.pts[D.pts.length - 1] || D.h;
  let ux = D.h.x - p.x, uy = D.h.y - p.y; const n = Math.abs(ux) + Math.abs(uy) || 1; ux /= n; uy /= n;
  (HEADS[kind] || droplet)(cap, D, w, K, glow, a, ux, uy, T);
}
