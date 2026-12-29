/* The letter, before it is a solid.
   A capital S in the grotesque manner is two circles and the line that is
   tangent to both of them: the upper bowl, the lower bowl, and the spine that
   crosses between them. The bowls are offset sideways from each other, which is
   what tips the spine off horizontal and gives the letter its diagonal.
   Nothing here is a font. The centreline is solved from the two circles and the
   weight is a function of which way the stroke is running, thin where it runs
   flat across the top and bottom, thick where it runs upright down the sides
   and across the spine. That is the whole of a grotesque S.
   Units: cap height 1000, y up, x right. */

export const FACE = {
  cap: 1000,
  cx: 350,
  /* the two bowls. ox pushes the upper bowl right and the lower bowl left,
     which is the only reason the spine is a diagonal and not a flat bar */
  ox: 36,
  uy: 722,
  ly: 278,
  r: 190,
  /* the bowls are drawn as circles, because that is the only way the spine can
     be solved as a true tangent, and then the whole letter is stretched
     sideways. An affine stretch takes a tangent line to a tangent line, so the
     spine stays tangent to the widened bowls and the letter simply gets the
     width a grotesque S wants. */
  xs: 1.05,
  /* where the strokes stop. Measured round the upper bowl from three o'clock,
     going the way the stroke is drawn. The lower terminal is this one turned
     through half a turn, because an S is the same letter upside down. */
  termDeg: -22,
  /* weight. wThick is the spine and the outsides of the bowls, wThin is the
     flat of the top and the bottom. stressDeg leans the thick axis over so the
     heaviest part sits on the spine rather than dead on the vertical. */
  wThick: 190,
  wThin: 116,
  stressDeg: 22,
  stressPow: 1.35,
};

const TAU = Math.PI * 2;
const rad = d => d * Math.PI / 180;

/* Solve for the tangent join.
   Leaving the upper bowl anticlockwise at angle a, the stroke runs off along
   the tangent; it has to arrive at the lower bowl tangentially too, and the
   only angle that does that satisfies D . u = 2r, where D is the vector from
   one centre to the other and u is the unit radius at the join. */
function joinAngles(f) {
  const U = [f.cx + f.ox, f.uy], L = [f.cx - f.ox, f.ly];
  const D = [L[0] - U[0], L[1] - U[1]];
  const R = Math.hypot(D[0], D[1]);
  const c = 2 * f.r / R;
  if (c > 1) throw new Error("bowls overlap: no tangent spine (raise ox or lower r)");
  const phi = Math.atan2(D[1], D[0]);
  /* two roots; the one that leaves the bowl on its lower left is the letter */
  let a = phi + Math.acos(c);
  const norm = x => ((x % TAU) + TAU) % TAU;
  if (!(norm(a) > Math.PI && norm(a) < 1.5 * Math.PI)) a = phi - Math.acos(c);
  return { U, L, thA: norm(a), thB: norm(a) - Math.PI };
}

/* The centreline, as a list of points with unit tangents, at even arc length.
   Three pieces: bowl, spine, bowl. */
export function centreline(f, n) {
  const { U, L, thA, thB } = joinAngles(f);
  const t0 = rad(f.termDeg);                       /* upper terminal */
  const norm = x => ((x % TAU) + TAU) % TAU;
  const sweep = norm(thA - t0);                    /* anticlockwise, upper bowl */
  const A = [U[0] + f.r * Math.cos(thA), U[1] + f.r * Math.sin(thA)];
  const B = [L[0] + f.r * Math.cos(thB), L[1] + f.r * Math.sin(thB)];
  const spineLen = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const arcLen = f.r * sweep;
  const total = arcLen * 2 + spineLen;

  const stretch = (p, t) => {
    const tx = t[0] * f.xs, ty = t[1], m = Math.hypot(tx, ty);
    return { p: [p[0] * f.xs, p[1]], t: [tx / m, ty / m] };
  };
  const at = s => {
    if (s <= arcLen) {
      const th = t0 + s / f.r;
      return stretch([U[0] + f.r * Math.cos(th), U[1] + f.r * Math.sin(th)],
                     [-Math.sin(th), Math.cos(th)]);
    }
    if (s <= arcLen + spineLen) {
      const u = (s - arcLen) / spineLen;
      return stretch([A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u],
                     [(B[0] - A[0]) / spineLen, (B[1] - A[1]) / spineLen]);
    }
    /* the lower bowl is the upper one turned half a turn about the letter's
       centre, walked the other way round */
    const th = thB - (s - arcLen - spineLen) / f.r;
    return stretch([L[0] + f.r * Math.cos(th), L[1] + f.r * Math.sin(th)],
                   [Math.sin(th), -Math.cos(th)]);
  };

  const pts = [];
  for (let i = 0; i < n; i++) pts.push(at(total * i / (n - 1)));
  return { pts, total, at };
}

/* Half the stroke width at a point, given the way the stroke is running.
   The normal turns as the stroke turns; when the normal lies along the stress
   axis the stroke is at its heaviest, when it lies across it the stroke is at
   its lightest. */
export function halfWidth(f, tangent) {
  const N = [-tangent[1], tangent[0]];
  const sx = Math.cos(rad(f.stressDeg)), sy = Math.sin(rad(f.stressDeg));
  const k = Math.pow(Math.abs(N[0] * sx + N[1] * sy), f.stressPow);
  return (f.wThin + (f.wThick - f.wThin) * k) / 2;
}

/* The closed outline, walked once. inset shrinks it on every side at once,
   including at the two cut ends, which is what the front face of a bevelled
   solid is. The sample structure does not change with inset, so outline(0) and
   outline(b) agree point for point and the chamfer between them is a strip of
   quads with no bookkeeping. */
export function outline(f, n, capN, inset) {
  const cl = centreline(f, n);
  const s0 = inset, s1 = cl.total - inset;
  const left = [], right = [], mid = [];
  for (let i = 0; i < n; i++) {
    const s = s0 + (s1 - s0) * i / (n - 1);
    const { p, t } = cl.at(s);
    const h = Math.max(6, halfWidth(f, t) - inset);
    const N = [-t[1], t[0]];
    left.push([p[0] + N[0] * h, p[1] + N[1] * h]);
    right.push([p[0] - N[0] * h, p[1] - N[1] * h]);
    mid.push({ p, t, h });
  }
  /* the two cut ends, sampled so that inset copies keep matching indices */
  const cap = (a, b) => {
    const out = [];
    for (let i = 1; i < capN; i++) {
      const u = i / capN;
      out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
    }
    return out;
  };
  const pts = [];
  for (let i = 0; i < n; i++) pts.push(left[i]);
  pts.push(...cap(left[n - 1], right[n - 1]));
  for (let i = n - 1; i >= 0; i--) pts.push(right[i]);
  pts.push(...cap(right[0], left[0]));
  return { pts, mid };
}
