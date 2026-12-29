/* The mark: the letter turned into a solid, posed, shaded and written out.
   Nothing here is drawn by eye. The outline comes from tools/mark/outline.mjs,
   it is extruded and bevelled, turned by the pose numbers below, projected
   through a camera that stands off to one side of a fixed room, and every face
   is handed to that room in tools/mark/glass.mjs for its colour. Change a pose
   number, run this again, and the drawing follows.

   The room does not turn with the letter. That is the whole reason the thing
   reads as glass rather than as grey stone: the panel is somewhere particular,
   so a wall that swings past it blazes and the wall next to it stays smoky, and
   the gap between those two is what an eye reads as a transparent solid.

   Usage: node tools/mark/build.mjs [out.svg] */

import fs from "fs";
import { FACE, outline } from "./outline.mjs";
import { v, env, reflect, shade, srgb, setAbsorb, setKey, aimKey, LKEY } from "./glass.mjs";

/* ---------------- the knobs ---------------- */
export const POSE = {
  /* turned about the upright. Positive swings the right of the letter away, so
     the walls left showing are its left ones, which are the walls the key
     panel is on. */
  yawDeg: -29,
  /* tipped back: the top of the letter goes away from the eye */
  pitchDeg: 10,
  /* the eye, in cap heights, and how far above the mark it stands */
  camDist: 4.35,
  camElevDeg: 7,

  /* the solid, in cap heights */
  depth: 0.235,
  bevel: 0.024,

  /* how smoky the body is: the exponent on Beer's law through it */
  absorb: 7.8,

  /* the drawing */
  box: 64,
  radius: 14,
  margin: 3.8,

  /* how finely the outline is walked, how eagerly neighbouring faces of nearly
     the same colour run together into one path, and how far each run is pushed
     past its neighbour so no hairline of background shows at the joins */
  samples: 84,
  capSamples: 5,
  mergeTol: 0.026,
  mergeMax: 14,
  overlap: 0.42,

  /* How much of what is behind a face shows through it. Glass is not opaque,
     and the one thing no amount of shading will fake is being able to see the
     far side of a solid through its near side. The faces that point away from
     the eye are kept, drawn first, and the ones that point at it are laid over
     them at this opacity, so the inside of the letter reads through its front.
     Faces turned away are also dimmer, for the light they lose crossing the
     body on the way out. */
  solidity: 0.80,
  farDim: 0.5,
  farTol: 0.105,
};

const rad = d => d * Math.PI / 180;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

/* ---------------- the solid ---------------- */
function buildSolid(P) {
  const outer = outline(FACE, P.samples, P.capSamples, 0);
  const inner = outline(FACE, P.samples, P.capSamples, P.bevel * FACE.cap);
  const M = outer.pts.length;
  if (inner.pts.length !== M) throw new Error("contours disagree");

  const bb = outer.pts.reduce((a, p) => [Math.min(a[0], p[0]), Math.min(a[1], p[1]),
                                         Math.max(a[2], p[0]), Math.max(a[3], p[1])],
                              [1e9, 1e9, -1e9, -1e9]);
  const cxg = (bb[0] + bb[2]) / 2, cyg = (bb[1] + bb[3]) / 2;
  const k = 1 / (bb[3] - bb[1]);          /* cap height becomes one */
  const to = p => [(p[0] - cxg) * k, (p[1] - cyg) * k];
  const O = outer.pts.map(to), I = inner.pts.map(to);

  let area = 0;
  for (let i = 0; i < M; i++) {
    const a = O[i], b = O[(i + 1) % M];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const ccw = area > 0;

  /* the stroke's own thickness at each point of the contour: the path a ray
     takes across the letter when it goes in through one wall and out the other */
  const th = new Array(M);
  const n = P.samples, cs = P.capSamples;
  for (let i = 0; i < M; i++) {
    let ci;
    if (i < n) ci = i;
    else if (i < n + cs - 1) ci = n - 1;
    else if (i < 2 * n + cs - 1) ci = n - 1 - (i - (n + cs - 1));
    else ci = 0;
    th[i] = 2 * outer.mid[clamp(ci, 0, n - 1)].h * k;
  }

  const D = P.depth, b = P.bevel;
  const ring = (pts2, z) => pts2.map(p => [p[0], p[1], z]);
  return {
    M, ccw, th, D, b, O, I,
    frontFace: ring(I, b), frontSil: ring(O, 0),
    backSil: ring(O, -D), backFace: ring(I, -D - b),
  };
}

/* ---------------- the pose, and the camera that looks at it ---------------- */
function poser(P) {
  const cy = Math.cos(rad(P.yawDeg)), sy = Math.sin(rad(P.yawDeg));
  const cp = Math.cos(rad(-P.pitchDeg)), sp = Math.sin(rad(-P.pitchDeg));
  return p => {
    const x = p[0] * cy + p[2] * sy, z1 = -p[0] * sy + p[2] * cy;
    return [x, p[1] * cp - z1 * sp, p[1] * sp + z1 * cp];
  };
}

function camera(P) {
  const se = Math.sin(rad(P.camElevDeg)), ce = Math.cos(rad(P.camElevDeg));
  const eye = [0, P.camDist * se, P.camDist * ce];
  const fwd = v.norm(v.mul(eye, -1));
  const right = [1, 0, 0];
  const up = v.cross(right, fwd);
  return { eye, fwd, right, up };
}

function projector(P, cam, pts) {
  const raw = pts.map(p => {
    const d = v.sub(p, cam.eye), z = v.dot(d, cam.fwd);
    return [v.dot(d, cam.right) / z, v.dot(d, cam.up) / z];
  });
  const bb = raw.reduce((a, p) => [Math.min(a[0], p[0]), Math.min(a[1], p[1]),
                                   Math.max(a[2], p[0]), Math.max(a[3], p[1])],
                        [1e9, 1e9, -1e9, -1e9]);
  const s = (P.box - 2 * P.margin) / Math.max(bb[2] - bb[0], bb[3] - bb[1]);
  const ox = P.box / 2 - s * (bb[0] + bb[2]) / 2;
  const oy = P.box / 2 + s * (bb[1] + bb[3]) / 2;
  return {
    ...cam,
    to: p => {
      const d = v.sub(p, cam.eye), z = v.dot(d, cam.fwd);
      return [ox + s * v.dot(d, cam.right) / z, oy - s * v.dot(d, cam.up) / z];
    },
    depth: p => v.dot(v.sub(p, cam.eye), cam.fwd),
  };
}

/* ---------------- faces ---------------- */
function edgeNormal2(O, i, j, ccw) {
  const dx = O[j][0] - O[i][0], dy = O[j][1] - O[i][1];
  const m = Math.hypot(dx, dy) || 1;
  return ccw ? [dy / m, -dx / m] : [-dy / m, dx / m];
}

function build(P) {
  setAbsorb(P.absorb);
  const sol = buildSolid(P);
  const pose = poser(P);
  const posed = o => o.map(pose);
  const FF = posed(sol.frontFace), FS = posed(sol.frontSil),
        BS = posed(sol.backSil), BF = posed(sol.backFace);
  const view = projector(P, camera(P), [...FF, ...FS, ...BS, ...BF]);

  const N2 = [];
  for (let i = 0; i < sol.M; i++) {
    const e = edgeNormal2(sol.O, i, (i + 1) % sol.M, sol.ccw);
    N2.push({
      wall: v.norm(pose([e[0], e[1], 0])),
      front: v.norm(pose([e[0] / Math.SQRT2, e[1] / Math.SQRT2, 1 / Math.SQRT2])),
      back: v.norm(pose([e[0] / Math.SQRT2, e[1] / Math.SQRT2, -1 / Math.SQRT2])),
    });
  }
  const nFront = v.norm(pose([0, 0, 1])), nBack = v.mul(nFront, -1);
  /* point the strip light along the way the front of the letter throws the
     eye's ray back, so its reflection lands across the face */
  aimKey(reflect(v.norm(v.sub([0, 0, 0], view.eye)), nFront));
  /* how far a ray crosses the body behind a wall: the stroke's own width, and
     never further than the solid is deep */
  const wallThick = i => Math.min(sol.th[i], sol.D + 2 * sol.b) * 0.92;

  const ringFaces = (A, B, normalAt, thickAt, kind, exit) => {
    const out = [];
    for (let i = 0; i < sol.M; i++) {
      const j = (i + 1) % sol.M;
      const q = [A[i], A[j], B[j], B[i]];
      const c = [0, 1, 2].map(a => (q[0][a] + q[1][a] + q[2][a] + q[3][a]) / 4);
      const n = normalAt(i);
      const rd = v.norm(v.sub(c, view.eye));
      const far = v.dot(n, rd) >= -0.004;
      /* Everything the eye can see is looked at from more or less in front, so
         a ray that goes in anywhere on the front half of the solid carries on
         backwards and leaves through the back of it. That is the one thing that
         makes the drawing read as glass rather than as dark stone: the face it
         goes in by turns all the way round the letter while the face it comes
         out by does not, so the direction it finally leaves in swings right
         across the room. A bevel pointed one way blazes and the bevel next to
         it stays smoky, and the eye reads the gap between them as glass. */
      out.push({ i, q, c, n, rd, far, exitN: far ? v.mul(exit, -1) : exit,
                 thick: thickAt(i), kind: far ? kind + "-far" : kind,
                 dep: view.depth(c) });
    }
    return out;
  };

  const faces = [];
  faces.push(...ringFaces(FF, FS, i => N2[i].front, () => sol.D * 0.86, "chamfer", nBack));
  faces.push(...ringFaces(FS, BS, i => N2[i].wall, i => Math.min(sol.D * 0.62, wallThick(i)), "wall", nBack));
  faces.push(...ringFaces(BS, BF, i => N2[i].back, () => sol.D * 0.86, "backchamfer", nFront));
  for (const f of faces) {
    f.col = shade(f.far ? v.mul(f.n, -1) : f.n, f.rd, f.exitN, f.thick,
                  f.far ? P.farDim : 1);
  }

  const flat = (loop, n, exitN) => {
    const c = [0, 1, 2].map(a => loop.reduce((s, p) => s + p[a], 0) / loop.length);
    return { loop, n, exitN, c, thick: sol.D + 2 * sol.b, dep: view.depth(c),
             rd: v.norm(v.sub(c, view.eye)) };
  };
  return { P, sol, view, faces, FF, FS, BS, BF, nFront, nBack, N2,
           front: flat(FF, nFront, nBack), back: flat(BF, nBack, nFront) };
}

/* ---------------- writing it out ---------------- */
const f2 = x => {
  const s = x.toFixed(2);
  return (s.indexOf(".") < 0 ? s : s.replace(/\.?0+$/, "")) || "0";
};
const dpath = pts => "M" + pts.map(p => `${f2(p[0])} ${f2(p[1])}`).join("L") + "Z";
const colDist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/* Run neighbouring quads of a ring together while their colours agree, and push
   each run a fraction of a quad past its neighbours at both ends so the joins
   overlap. Butted edges leave a hairline of black between them once a rasteriser
   has antialiased both sides of the join, and at sixteen pixels that hairline is
   most of the drawing. */
function strips(faces, P, view, M) {
  const byKind = new Map();
  for (const f of faces) {
    if (!byKind.has(f.kind)) byKind.set(f.kind, new Map());
    byKind.get(f.kind).set(f.i, f);
  }
  const out = [];
  const d = P.overlap;
  for (const [kind, map] of byKind) {
    const idx = [...map.keys()].sort((a, b) => a - b);
    let run = [];
    const flush = () => {
      if (!run.length) return;
      const col = [0, 1, 2].map(a => run.reduce((s, f) => s + f.col[a], 0) / run.length);
      const dep = run.reduce((s, f) => s + f.dep, 0) / run.length;
      const first = run[0], last = run[run.length - 1];
      const before = map.get((first.i - 1 + M) % M), after = map.get((last.i + 1) % M);
      /* the two ends, stretched into whatever sits next to them */
      const a0 = before ? lerp(first.q[0], before.q[0], d) : first.q[0];
      const b0 = before ? lerp(first.q[3], before.q[3], d) : first.q[3];
      const a1 = after ? lerp(last.q[1], after.q[1], d) : last.q[1];
      const b1 = after ? lerp(last.q[2], after.q[2], d) : last.q[2];
      const A = [a0, ...run.slice(1).map(f => f.q[0]), a1];
      const B = [b0, ...run.slice(1).map(f => f.q[3]), b1];
      out.push({ kind, col, dep, pts: A.concat(B.reverse()).map(view.to) });
      run = [];
    };
    for (const i of idx) {
      const f = map.get(i);
      const tol = kind.endsWith("-far") ? P.farTol : P.mergeTol;
      if (run.length && (i !== run[run.length - 1].i + 1 || run.length >= P.mergeMax
          || colDist(f.col, run[run.length - 1].col) > tol)) flush();
      run.push(f);
    }
    flush();
  }
  return out;
}

/* The front of the letter is one flat facet, and a single colour would make it
   read as painted card. It is not one colour in fact: the eye is close enough
   that the direction it looks through the glass swings across the face, so the
   room swings with it and the strip light draws a band. Sample the real shading
   all over the face, find the direction along which it changes most, and lay
   that out as a gradient with enough stops to keep the band a band. */
function faceGradient(face, view, id, stopCount = 9) {
  const c = face.c, N = face.loop.length, samples = [];
  for (let k = 0; k < 26; k++) {
    const p = face.loop[Math.round(k * N / 26) % N];
    for (const t of [0.12, 0.42, 0.72, 0.96]) {
      const q = lerp(c, p, t);
      samples.push({ s: view.to(q), col: shade(face.n, v.norm(v.sub(q, view.eye)), face.exitN, face.thick) });
    }
  }
  const lum = q => 0.299 * q[0] + 0.587 * q[1] + 0.114 * q[2];
  const n = samples.length;
  let mx = 0, my = 0;
  for (const q of samples) { mx += q.s[0] / n; my += q.s[1] / n; }

  /* A least squares line finds a ramp but is blind to a band in the middle, so
     try a fan of directions and keep the one whose bins differ most. */
  let best = null;
  for (let a = 0; a < 24; a++) {
    const th = a * Math.PI / 24, ax = Math.cos(th), ay = Math.sin(th);
    let lo = 1e9, hi = -1e9;
    const t = samples.map(q => {
      const u = (q.s[0] - mx) * ax + (q.s[1] - my) * ay;
      lo = Math.min(lo, u); hi = Math.max(hi, u); return u;
    });
    const nb = stopCount, sum = new Array(nb).fill(0), cnt = new Array(nb).fill(0);
    samples.forEach((q, i) => {
      const b = Math.min(nb - 1, Math.max(0, Math.floor((t[i] - lo) / (hi - lo + 1e-9) * nb)));
      sum[b] += lum(q.col); cnt[b]++;
    });
    let m = 0, mm = 0, used = 0;
    for (let b = 0; b < nb; b++) if (cnt[b]) { m += sum[b] / cnt[b]; used++; }
    m /= used || 1;
    for (let b = 0; b < nb; b++) if (cnt[b]) { const d = sum[b] / cnt[b] - m; mm += d * d; }
    if (!best || mm > best.mm) best = { mm, ax, ay, lo, hi };
  }
  const { ax, ay, lo, hi } = best;
  /* the stops are the real shading read off along that line */
  const stops = [];
  for (let i = 0; i < stopCount; i++) {
    const u = i / (stopCount - 1), t = lo + (hi - lo) * u;
    const px = mx + ax * t, py = my + ay * t;
    /* back on to the plane of the face: the projection is affine at fixed
       depth, so three projected points give the way back */
    const o = view.to(c);
    const e1 = v.norm(v.cross(face.n, [0, 0, 1])), e2 = v.cross(face.n, e1);
    const s1 = view.to(v.add(c, e1)), s2 = view.to(v.add(c, e2));
    const j11 = s1[0] - o[0], j21 = s1[1] - o[1], j12 = s2[0] - o[0], j22 = s2[1] - o[1];
    const det = j11 * j22 - j12 * j21;
    const dx = px - o[0], dy = py - o[1];
    const a1 = (dx * j22 - dy * j12) / det, a2 = (dy * j11 - dx * j21) / det;
    const q = v.add(c, v.add(v.mul(e1, a1), v.mul(e2, a2)));
    stops.push({ o: u, c: shade(face.n, v.norm(v.sub(q, view.eye)), face.exitN, face.thick) });
  }
  /* drop a stop whose colour its neighbours already imply */
  const keep = [stops[0]];
  for (let i = 1; i < stops.length - 1; i++) {
    const a = keep[keep.length - 1], b = stops[i + 1];
    const w = (stops[i].o - a.o) / (b.o - a.o);
    const pred = [0, 1, 2].map(k2 => a.c[k2] + (b.c[k2] - a.c[k2]) * w);
    if (colDist(pred, stops[i].c) > 0.012) keep.push(stops[i]);
  }
  keep.push(stops[stops.length - 1]);
  return { id, p0: [mx + ax * lo, my + ay * lo], p1: [mx + ax * hi, my + ay * hi], stops: keep };
}

/* The streak the strip light lays across the front of the letter.
   A gradient can only run one way, and the face has two things going on at
   once: it gets steadily brighter down the letter, and somewhere across it the
   softbox crosses. The first is the face's own gradient. The second is this,
   the difference the strip light makes, laid over the top on the axis it
   actually varies along, so a band stays a band. */
function keyStreak(face, view, id) {
  const c = face.c, N = face.loop.length, samples = [];
  for (let k = 0; k < 26; k++) {
    const p = face.loop[Math.round(k * N / 26) % N];
    for (const t of [0.1, 0.4, 0.7, 0.95]) {
      const q = lerp(c, p, t);
      const rd = v.norm(v.sub(q, view.eye));
      setKey(true); const full = shade(face.n, rd, face.exitN, face.thick);
      setKey(false); const base = shade(face.n, rd, face.exitN, face.thick);
      setKey(true);
      samples.push({ s: view.to(q), full, d: full.map((x, i) => x - base[i]) });
    }
  }
  const lum = q => 0.299 * q[0] + 0.587 * q[1] + 0.114 * q[2];
  const peak = Math.max(...samples.map(q => lum(q.d)));
  if (peak < 0.02) return null;

  let mx = 0, my = 0;
  for (const q of samples) { mx += q.s[0] / samples.length; my += q.s[1] / samples.length; }
  /* the axis the difference varies along, which is not the axis the face does */
  let best = null;
  for (let a = 0; a < 36; a++) {
    const th = a * Math.PI / 36, ax = Math.cos(th), ay = Math.sin(th);
    let lo = 1e9, hi = -1e9;
    const t = samples.map(q => {
      const u = (q.s[0] - mx) * ax + (q.s[1] - my) * ay;
      lo = Math.min(lo, u); hi = Math.max(hi, u); return u;
    });
    const nb = 11, sum = new Array(nb).fill(0), cnt = new Array(nb).fill(0);
    samples.forEach((q, i) => {
      const b2 = Math.min(nb - 1, Math.max(0, Math.floor((t[i] - lo) / (hi - lo + 1e-9) * nb)));
      sum[b2] += lum(q.d); cnt[b2]++;
    });
    let m = 0, used = 0;
    for (let b2 = 0; b2 < nb; b2++) if (cnt[b2]) { m += sum[b2] / cnt[b2]; used++; }
    m /= used || 1;
    let mm = 0;
    for (let b2 = 0; b2 < nb; b2++) if (cnt[b2]) { const dd = sum[b2] / cnt[b2] - m; mm += dd * dd; }
    if (!best || mm > best.mm) best = { mm, ax, ay, lo, hi };
  }
  const { ax, ay, lo, hi } = best;
  const nStop = 13, stops = [];
  for (let i = 0; i < nStop; i++) {
    const u = i / (nStop - 1), t = lo + (hi - lo) * u;
    /* every sample within a slice of the axis, averaged */
    let wf = [0, 0, 0], wd = 0, w = 0;
    for (const q of samples) {
      const uu = (q.s[0] - mx) * ax + (q.s[1] - my) * ay;
      const g = Math.exp(-Math.pow((uu - t) / ((hi - lo) / (nStop - 1) * 1.1), 2));
      w += g; wd += lum(q.d) * g;
      wf = wf.map((x, k2) => x + q.full[k2] * g);
    }
    stops.push({ o: u, c: wf.map(x => x / (w || 1)), a: Math.min(1, (wd / (w || 1)) / peak) });
  }
  /* trim the stops that add nothing */
  const keep = [stops[0]];
  for (let i = 1; i < nStop - 1; i++) {
    const a2 = keep[keep.length - 1], b2 = stops[i + 1];
    const wgt = (stops[i].o - a2.o) / (b2.o - a2.o);
    if (Math.abs(a2.a + (b2.a - a2.a) * wgt - stops[i].a) > 0.05
        || colDist(lerp(a2.c, b2.c, wgt), stops[i].c) > 0.03) keep.push(stops[i]);
  }
  keep.push(stops[nStop - 1]);
  return { id, p0: [mx + ax * lo, my + ay * lo], p1: [mx + ax * hi, my + ay * hi], stops: keep };
}

function render(P) {
  const B = build(P);
  const { view, sol } = B;
  const st = strips(B.faces, P, view, sol.M);

  const items = st.map(s => ({ z: s.dep, kind: s.kind, s }));
  items.push({ z: B.front.dep, kind: "front", f: B.front });
  /* the back of the letter faces away, so it is never seen head on; what shows
     of it shows through the body, as the two faint lines below */
  if (v.dot(B.back.n, B.back.rd) < 0) items.push({ z: B.back.dep, kind: "back", f: B.back });
  items.sort((a, b) => b.z - a.z);          /* farthest first */

  const defs = [], body = [];
  defs.push(`<radialGradient id="p"><stop offset="0" stop-color="#93abbe" stop-opacity=".22"/><stop offset=".5" stop-color="#5c7285" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>`);

  const grad = g => `<linearGradient id="${g.id}" gradientUnits="userSpaceOnUse" x1="${f2(g.p0[0])}" y1="${f2(g.p0[1])}" x2="${f2(g.p1[0])}" y2="${f2(g.p1[1])}">` +
    g.stops.map(s => `<stop offset="${f2(s.o * 100)}%" stop-color="${srgb(s.c)}"/>`).join("") + `</linearGradient>`;
  setKey(false);
  defs.push(grad(faceGradient(B.front, view, "gf")), grad(faceGradient(B.back, view, "gb")));
  setKey(true);
  const streak = keyStreak(B.front, view, "gs");
  if (streak) defs.push(`<linearGradient id="gs" gradientUnits="userSpaceOnUse" x1="${f2(streak.p0[0])}" y1="${f2(streak.p0[1])}" x2="${f2(streak.p1[0])}" y2="${f2(streak.p1[1])}">` +
    streak.stops.map(s2 => `<stop offset="${f2(s2.o * 100)}%" stop-color="${srgb(s2.c)}" stop-opacity="${s2.a.toFixed(2)}"/>`).join("") + `</linearGradient>`);

  const frontPath = dpath(B.FF.map(view.to));
  defs.push(`<clipPath id="c"><path d="${frontPath}"/></clipPath>`);

  for (const it of items) {
    if (it.kind === "front") {
      body.push(`<path fill="url(#gf)" fill-opacity="${P.solidity}" d="${frontPath}"/>`);
      if (streak) body.push(`<g clip-path="url(#c)"><rect width="${P.box}" height="${P.box}" fill="url(#gs)"/></g>`);
      /* the far edges of the solid, faint, through the body of it */
      body.push(`<g clip-path="url(#c)" fill="none" stroke="#b9d2e4" stroke-linejoin="round" stroke-width=".5">` +
        `<path d="${dpath(B.BS.map(view.to))}" opacity=".17"/>` +
        `<path d="${dpath(B.BF.map(view.to))}" opacity=".1"/></g>`);
    } else if (it.kind === "back") {
      body.push(`<path fill="url(#gb)" d="${dpath(B.BF.map(view.to))}"/>`);
    } else {
      const o = it.kind.endsWith("-far") ? "" : ` fill-opacity="${P.solidity}"`;
      body.push(`<path fill="${srgb(it.s.col)}"${o} d="${dpath(it.s.pts)}"/>`);
    }
  }

  /* The rim and the glint, last and on their own.
     The rim rides the crease where the bevel meets the wall. That crease is
     where the surface turns away from the eye fastest, and a real piece of
     glass hands back most of its light exactly there. The glint is the same
     crease again, kept only where it is also pointed at the key panel. */
  const rimSegs = [], glintSegs = [], innerSegs = [];
  for (let i = 0; i < sol.M; i++) {
    const j = (i + 1) % sol.M;
    const nw = B.N2[i].wall, nc = B.N2[i].front;
    const a = B.FS[i], b = B.FS[j];
    const c = [0, 1, 2].map(k => (a[k] + b[k]) / 2);
    const rd = v.norm(v.sub(c, view.eye));
    if (v.dot(nc, rd) >= 0) continue;                 /* the far side of it */
    const cosI = Math.max(0, -v.dot(nw, rd));
    /* Three things make an edge of glass bright, and the crease has all of
       them: it turns away from the eye, so Fresnel is at its largest there; it
       is a facet in its own right, so it holds the key; and it is the one place
       on the solid where the surface changes direction abruptly, so whatever it
       is pointed at it is pointed at something different from its neighbours. */
    const rim = 0.06 + 0.40 * Math.pow(1 - cosI, 2.1)
              + 0.74 * Math.pow(Math.max(0, v.dot(nc, LKEY)), 1.6);
    const gl = Math.pow(Math.max(0, v.dot(reflect(v.mul(LKEY, -1), nc), v.mul(rd, -1))), 4.0);
    const s0 = view.to(a), s1 = view.to(b);
    if (rim > 0.05) rimSegs.push({ s0, s1, a: Math.min(0.95, rim) });
    if (gl > 0.16) glintSegs.push({ s0, s1, a: Math.min(1, gl) });
    /* the inner lip of the bevel, the second of the two lines a cut edge shows */
    const ia = view.to(B.FF[i]), ib = view.to(B.FF[j]);
    if (rim > 0.16) innerSegs.push({ s0: ia, s1: ib, a: Math.min(0.5, rim * 0.42) });
  }
  const runs = (segs, tol) => {
    const out = []; let cur = null;
    for (const sg of segs) {
      const end = cur && cur.pts[cur.pts.length - 1];
      if (cur && Math.abs(cur.a - sg.a) < tol && end[0] === sg.s0[0] && end[1] === sg.s0[1] && cur.pts.length < 24) {
        cur.pts.push(sg.s1); cur.n++; cur.sum += sg.a; cur.a = cur.sum / cur.n;
      } else { cur = { pts: [sg.s0, sg.s1], a: sg.a, sum: sg.a, n: 1 }; out.push(cur); }
    }
    return out;
  };
  const line = (r, w, col) => `<path d="M${r.pts.map(p => `${f2(p[0])} ${f2(p[1])}`).join("L")}" stroke="${col}" stroke-width="${w}" opacity="${r.a.toFixed(2)}"/>`;
  const rimPaths = runs(rimSegs, 0.085).map(r => line(r, ".72", "#dbebf8")).join("");
  const innerPaths = runs(innerSegs, 0.08).map(r => line(r, ".42", "#bdd3e6")).join("");
  const glintPaths = runs(glintSegs, 0.16).map(r => line(r, ".5", "#fff")).join("");

  const groundY = Math.max(...B.FS.concat(B.BS).map(p => view.to(p)[1]));

  const svg =
`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${P.box} ${P.box}">
<defs>${defs.join("")}</defs>
<rect width="${P.box}" height="${P.box}" rx="${P.radius}" fill="#000"/>
<ellipse cx="${f2(P.box / 2)}" cy="${f2(Math.min(P.box - 3, groundY + 1))}" rx="${f2(P.box * 0.35)}" ry="${f2(P.box * 0.05)}" fill="url(#p)"/>
${body.join("\n")}
<g fill="none" stroke-linecap="round" stroke-linejoin="round">${innerPaths}${rimPaths}${glintPaths}</g>
</svg>
`;
  return { svg, faceCount: B.faces.length + 2, pathCount: (svg.match(/<path/g) || []).length };
}

const out = process.argv[2] || "assets/img/favicon.svg";
const r = render(POSE);
fs.writeFileSync(out, r.svg);
console.log(`${out}  faces=${r.faceCount}  paths=${r.pathCount}  bytes=${Buffer.byteLength(r.svg)}`);
