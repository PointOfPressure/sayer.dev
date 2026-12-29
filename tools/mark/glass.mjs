/* The material, lifted off the homepage.
   assets/js/orrery.js lights its solids with an analytic room rather than a
   texture: one broad bright panel, a dim back panel, a sky term, a horizon line
   and a dark floor, summed from the ray direction alone. Everything below is
   that same room and that same glass, evaluated once per face in JavaScript
   instead of once per pixel on the GPU, so the mark is made of the material the
   site is made of rather than something drawn to look like it. */

export const v = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const m = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / m, a[1] / m, a[2] / m]; },
};

const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
/* the GLSL form, including the descending case where edge0 is above edge1 */
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/* the key panel is up and to the left, the fill is low and to the right and
   much weaker: the gap between a blazing facet and a quiet one is the whole of
   what makes a solid read as glass, so the fill stays well under the key */
export const LKEY = v.norm([-0.46, 0.83, 0.31]);
export const LFILL = v.norm([0.86, 0.10, 0.40]);
/* The two behind it. A solid this shallow is nearly a slab, so a ray that goes
   in the front comes out the back going the way it went in, and everything the
   body hands to the eye is whatever stands behind the mark. With nothing back
   there the letter can only be a dark shape with a lit edge, which is stone.
   The homepage room has both of these already: a dim panel behind and a rim
   round the far left. They carry far more of the picture here than they do
   there, so they are turned up. */
export const LBACK = v.norm([-0.50, 0.30, -0.81]);
export const LRIM  = v.norm([-0.84, 0.26, -0.48]);

function frame(L) {
  const a = v.norm(v.cross(L, Math.abs(L[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  return [a, v.norm(v.cross(L, a))];
}
let [KA, KB] = frame(LKEY);
const [FA, FB] = frame(LFILL);
const [BA, BB] = frame(LBACK);

/* Aim the strip. A softbox is a long narrow thing and it matters which way
   round it lies: turned one way its reflection crosses the front of the letter,
   turned the other it misses the object altogether. Rather than leave that to a
   cross product with the vertical, point its length at whatever direction the
   front face of the letter throws the eye's ray back in, which is the one
   direction that guarantees the highlight lands on the letter. */
export function aimKey(dir) {
  const along = v.sub(dir, v.mul(LKEY, v.dot(dir, LKEY)));
  if (v.len(along) < 1e-4) return;
  KA = v.norm(along);
  KB = v.norm(v.cross(LKEY, KA));
}

/* the room. One number, because the panels are white and the only colour in
   the picture comes from the glass absorbing its way through the body. */
/* The key is a long narrow strip rather than the homepage's broad panel, and it
   is far brighter. Both follow from the same fact: a flat face of glass hands
   back only about a twentieth of what falls on it, so the only way a flat face
   shows a highlight at all is for the thing it is reflecting to be many times
   brighter than the room around it, and the only way that highlight is a streak
   rather than a wash is for the thing to be narrow. That is a softbox, and it
   is what every photograph of a piece of dark glass is lit by. */
export function env(rd) {
  const k = v.dot(rd, LKEY);
  const panel = smoothstep(1.15, 0.25, Math.abs(v.dot(rd, KA)))
              * smoothstep(0.075, 0.010, Math.abs(v.dot(rd, KB)))
              * smoothstep(0.0, 0.26, k);
  const kf = v.dot(rd, LFILL);
  const fill = smoothstep(0.62, 0.08, Math.abs(v.dot(rd, FA)))
             * smoothstep(0.46, 0.04, Math.abs(v.dot(rd, FB)))
             * smoothstep(0.0, 0.34, kf);
  const back = smoothstep(0.40, 0.04, Math.abs(v.dot(rd, BA)))
             * smoothstep(0.28, 0.02, Math.abs(v.dot(rd, BB)))
             * smoothstep(-0.24, 0.40, rd[1]);
  const rim = smoothstep(0.80, 0.995, v.dot(rd, LRIM));
  const sky = smoothstep(-0.04, 0.88, rd[1]);
  const horiz = smoothstep(0.09, 0.0, Math.abs(rd[1] + 0.02));
  const flr = smoothstep(0.02, -0.62, rd[1]);
  /* Everything but the strip is kept low on purpose. What an eye reads as a
     transparent solid is not an average brightness, it is the distance between
     the facet that is blazing and the facet beside it that is not; an even wash
     over the whole object closes that distance and turns the glass to pewter.
     Same reasoning as the homepage room, applied harder, because this mark has
     to survive at sixteen pixels on a black page. */
  return 0.018 + (KEY_ON ? panel * 12.0 : 0) + back * 1.62 + rim * 1.18
       + fill * 0.09 + sky * 0.115 + horiz * 0.10 + flr * 0.030;
}

export function reflect(i, n) { return v.sub(i, v.mul(n, 2 * v.dot(n, i))); }

export function refract(i, n, eta) {
  const d = v.dot(n, i);
  const k = 1 - eta * eta * (1 - d * d);
  if (k < 0) return null;
  return v.sub(v.mul(i, eta), v.mul(n, eta * d + Math.sqrt(k)));
}

export const IOR = 1.47;
/* how much of the body a ray crosses before it leaves, in cap heights */
const ABSORB = [0.88, 0.80, 0.71];
let ABS_K = 6.5;
export function setAbsorb(k) { ABS_K = k; }
/* The strip light can be switched out. What is left is the body of the glass
   with the room behind it and nothing in front, which is the colour the front
   face would be if the softbox were off; the difference between the two is the
   streak, and it is drawn as its own path on top rather than baked into a
   gradient that cannot hold a band. */
let KEY_ON = true;
export function setKey(b) { KEY_ON = b; }

/* One face of the solid, shaded.
   n     face normal, after the pose
   rd    the ray from the eye to the face, unit
   exitN the normal of the face the ray is taken to leave by. For the front of
         the letter that is the back of the letter, which is parallel to it, so
         the two bendings cancel and the ray comes out the way it went in; for a
         side wall it is the front face, and the ray comes out turned.
   thick the path through the glass, in cap heights */
export function shade(n, rd, exitN, thick, k = 1) {
  const cosI = Math.max(0, -v.dot(n, rd));
  const F = 0.045 + 0.955 * Math.pow(1 - cosI, 5);

  /* what comes through */
  let rout = rd;
  const rin = refract(rd, n, 1 / IOR);
  if (rin) {
    const back = refract(rin, v.mul(exitN, -1), IOR);
    rout = back ? v.norm(back) : v.norm(reflect(rin, exitN));
  }
  let tr = [env(rout), env(rout), env(rout)];
  /* the far face keeps most of a grazing ray to itself; leaving that out is
     what blows a large facet to flat white with no form left in it */
  const cosO = Math.abs(v.dot(exitN, rout));
  const Fo = 0.045 + 0.955 * Math.pow(1 - cosO, 5);
  tr = tr.map(c => c * (1 - Fo));
  /* Beer's law through the body: red goes first, so a thick part cools */
  tr = tr.map((c, i) => c * Math.exp(-ABSORB[i] * thick * ABS_K));
  const lum = 0.299 * tr[0] + 0.587 * tr[1] + 0.114 * tr[2];
  tr = tr.map(c => (lum + (c - lum) * 0.42) * 3.20);
  const L = 0.299 * tr[0] + 0.587 * tr[1] + 0.114 * tr[2];
  const knee = Math.pow(1 + Math.pow(L / 1.32, 2.6), 1 / 2.6);
  tr = tr.map(c => c / knee);

  /* what comes off the front of it, weighted against what came through */
  const e = env(reflect(rd, n));
  let col = tr.map(c => c + (e - c) * F);

  /* two lobes on the key, one on the fill: the tight one is the glint on an
     edge, the broad one keeps a large flat facet from reading as cut paper */
  const spK = Math.max(0, v.dot(reflect(v.mul(LKEY, -1), n), v.mul(rd, -1)));
  const spF = Math.max(0, v.dot(reflect(v.mul(LFILL, -1), n), v.mul(rd, -1)));
  const s = (KEY_ON ? Math.pow(spK, 150) * 0.40 + Math.pow(spK, 9) * 0.07 : 0)
          + Math.pow(spF, 40) * 0.03;
  col = col.map(c => c + s);
  /* a little extra on anything looking straight up, as in the shader */
  const up = smoothstep(0.45, 0.99, n[1]) * 0.05;
  col = col.map(c => (c + up) * k);
  /* the same ceiling the shader puts on the glass, put on the whole face this
     time. A strip light this bright would otherwise take a bevel to flat white
     as one shape and every bit of form in it would be lost; the knee is high
     and steep, so what is under it is left alone and only the runaway is bent */
  const LF = 0.299 * col[0] + 0.587 * col[1] + 0.114 * col[2];
  const kn = Math.pow(1 + Math.pow(LF / 0.92, 3.0), 1 / 3.0);
  /* and the last touch of the site's own colour: the page is black and its
     white is a cool one, so the glass is graded the same way rather than left
     dead neutral */
  const TINT = [0.955, 0.990, 1.055];
  return col.map((c, i) => c * TINT[i] / kn);
}

export function srgb(c) {
  const g = x => Math.round(255 * Math.pow(clamp(x, 0, 1), 1 / 2.2));
  const h = x => g(x).toString(16).padStart(2, "0");
  return "#" + h(c[0]) + h(c[1]) + h(c[2]);
}
