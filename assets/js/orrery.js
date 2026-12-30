/* orrery: the site as one system, not a picture of one.

   Every destination the site has is a body in here. The field is the index:
   pointing at a body names it, clicking it goes there, and typing anywhere
   pulls the matches out to the front and sinks everything else back.

   The structure is the point. One large solid at the centre, then seven orbits
   at seven radii carrying bodies of seven different sizes. Inner orbits run
   faster than outer ones by the same law a real system uses, so no two periods
   divide into each other and the pattern never comes back round. The six
   featured things ride the innermost orbit, largest; the site's own pages the
   next; the games the middle three; the tools the outer two, small and dim.
   Nothing is placed by hand: the orbits are computed from the list of <a>
   elements already in the page.

   The material is the 404's. The centre is raymarched the way that page does
   it, same analytic room, same double refraction at 1.47, same Beer's law,
   same per-channel exit nudge, and writes depth so the orbiting bodies pass in
   front of and behind it. The bodies are polygons carrying the same shader,
   and each silhouette hands that shader the analytic form of itself, so the
   face the light leaves through is the real one. Below about twenty five
   pixels they fall back to meeting a bounding sphere, which is cheaper and,
   at a size where one facet is one pixel, steadier.

   No three.js. It was vendored here first and then removed: what it was
   brought in for was MeshPhysicalMaterial's transmission, and that samples the
   framebuffer, so against a black page there is nothing behind the glass to
   carry and the solids come out as dark polished stone. See the end of the file. */

/* The page's boot script adds this module the moment the stylesheet is in,
   and a script added that way runs as soon as it arrives, which can be while
   the rest of the page is still being parsed. The context and the shaders
   need only the canvas, which is the first thing in the body, so that work
   starts here and overlaps the parse; the controls and the list are looked
   up once the document is done. */
const domReady = document.readyState !== "loading" ? Promise.resolve()
  : new Promise(r => document.addEventListener("DOMContentLoaded", r, { once: true }));
if (!document.getElementById("orrCanvas")) { await domReady; }
/* The words go on screen before the machine is asked for anything. Creating
   the context is the one call in this file that holds the main thread, 407ms
   measured on a cold GPU process, and issued straight away it landed ahead
   of the first paint, so the page was black for the whole of it. A frame
   callback runs just before the first frame is painted and a timeout queued
   from inside it runs just after, so this resolves once the heading and the
   copy are on screen and the context is created behind them. */
await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const cv = document.getElementById("orrCanvas");
/* prefers-reduced-motion is not consulted anywhere in this file, on purpose.
   His own desktop reports it because GNOME has animations off, and so do a
   lot of machines that have never been asked. The field turning is the page,
   not a decoration on it, so it arrives, turns and glides the same whatever
   the query says. It used to skip the arrival and take the inertia off a
   drag under the query, and that read as the spin being broken. */

/* Variants, named on <html data-orr> or in ?orr=, comma separated. The
   lite set is the homepage now: reviewed on /orreytest/ on 7 Sep against the
   full picture and told apart by nobody, at 41 to 48% less drawing. ?orr=full
   is the old picture, kept for comparison. */
const VAR = new Set((document.documentElement.dataset.orr ||
  new URLSearchParams(location.search).get("orr") || "").split(",").map(v => v.trim()).filter(Boolean));
if (!VAR.size) { VAR.add("lite"); }
if (VAR.has("lite")) { for (const v of ["march", "glow1", "nodisp", "dpr15", "onebounce", "exact"]) { VAR.add(v); } }

/* Giving up, at any point before the first frame: the page's boot script
   laid the desktop out for a system that is now not coming, and the layout
   has to go with it, or the list stays held out of sight with nothing over
   it. Taking the class off is what turns the page back into the plain index. */
function fail(msg) {
  document.documentElement.classList.remove("orr-desk", "orr-gl");
  throw new Error("orrery: " + msg);
}

/* ---------------- the list ----------------
   The page already contains every link, generated from search.json, because
   that is what makes it work with no JS and read correctly to a screen reader.
   Reading the field out of the DOM means there is one list, not two. */
function fromDom() {
  const out = [];
  document.querySelectorAll("#orrIndex a[data-kind]").forEach(a => {
    out.push({
      url: a.getAttribute("href"),
      title: (a.querySelector("b") || a).textContent.trim(),
      desc: (a.querySelector("span") || { textContent: "" }).textContent.trim(),
      kind: a.dataset.kind,
      short: a.dataset.short || "",
      tag: a.dataset.tag || "",
      tags: (a.dataset.tags || "").split(" ").filter(Boolean),
      pin: parseInt(a.dataset.pin, 10) || 99
    });
  });
  return out;
}

if (!cv) { fail("nothing to draw on"); }

/* ---------------- context ---------------- */
/* No multisampling on the canvas itself. Everything is drawn into an
   offscreen target and the canvas only ever receives one full screen
   triangle, the composite, which has no edge for multisampling to soften;
   with it on, the browser still kept a four sample backbuffer at twice the
   display's resolution and resolved it every frame for an identical picture.
   The antialiasing this field has is the target being drawn at up to twice
   the display's resolution and scaled down, see dprCeil. */
const gl = cv.getContext("webgl2", {
  antialias: false, alpha: false, depth: true, stencil: false,
  powerPreference: "high-performance", preserveDrawingBuffer: false
});
if (!gl) { fail("no webgl2"); }

/* ---------------- small vector helpers ---------------- */
function vlen(a) { return Math.hypot(a[0], a[1], a[2]); }
function vnorm(a) { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function vadd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function vdot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function vcross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
/* turn v about the unit axis k, which is how an orbit gets its inclination */
function vturn(v, k, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const kv = vcross(k, v), kd = vdot(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * kd,
          v[1] * c + kv[1] * s + k[1] * kd,
          v[2] * c + kv[2] * s + k[2] * kd];
}

/* ---------------- geometry ----------------
   Thirty silhouettes, each a triangle soup of positions and normals. They are
   packed nose to tail into one buffer, so the whole vocabulary is a single
   upload and each silhouette is one instanced draw out of a slice of it.

   Every shape is normalised to a bounding radius of one, so one instance
   attribute sets a body's size and the shader knows what space the solid's own
   analytic form is written in. */
function faceTri(o, a, b, c) {
  const n = vnorm(vcross(vsub(b, a), vsub(c, a)));
  o.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  o.n.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
}
function softTri(o, a, b, c, na, nb, nc) {
  o.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  o.n.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
}

const PHI = (1 + Math.sqrt(5)) / 2;

const ICO_V = [
  [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
  [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
  [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]
].map(vnorm);
const ICO_F = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
];

/* A dodecahedron is the icosahedron turned inside out: one face per vertex,
   one vertex per face. Deriving it beats keeping a second table of twenty
   points and twelve pentagons that has to be right. */
function dualOf(verts, faces) {
  const centre = faces.map(f => vnorm(f.reduce((s, i) => vadd(s, verts[i]), [0, 0, 0])));
  const out = [];
  verts.forEach((v, vi) => {
    const ring = [];
    faces.forEach((f, fi) => { if (f.indexOf(vi) >= 0) { ring.push(fi); } });
    const up = vnorm(v);
    const ref = vnorm(vcross(up, Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const bi = vcross(up, ref);
    const ang = fi => Math.atan2(vdot(centre[fi], bi), vdot(centre[fi], ref));
    ring.sort((a, b) => ang(a) - ang(b));
    out.push(ring);
  });
  return { v: centre, f: out };
}

function polyGeo(verts, faces) {
  const o = { p: [], n: [] };
  for (const f of faces) {
    for (let i = 2; i < f.length; i++) { faceTri(o, verts[f[0]], verts[f[i - 1]], verts[f[i]]); }
  }
  return o;
}

function boxGeo() {
  const o = { p: [], n: [] };
  const v = [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
             [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]];
  const q = [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]];
  for (const f of q) { faceTri(o, v[f[0]], v[f[1]], v[f[2]]); faceTri(o, v[f[0]], v[f[2]], v[f[3]]); }
  return o;
}

function sphereGeo(seg, rings) {
  const o = { p: [], n: [] };
  const at = (p, t) => [Math.sin(p) * Math.cos(t), Math.cos(p), Math.sin(p) * Math.sin(t)];
  for (let i = 0; i < rings; i++) {
    const p0 = i / rings * Math.PI, p1 = (i + 1) / rings * Math.PI;
    for (let j = 0; j < seg; j++) {
      const t0 = j / seg * Math.PI * 2, t1 = (j + 1) / seg * Math.PI * 2;
      const a = at(p0, t0), b = at(p1, t0), c = at(p1, t1), d = at(p0, t1);
      if (i > 0) { softTri(o, a, b, d, a, b, d); }
      if (i < rings - 1) { softTri(o, b, c, d, b, c, d); }
    }
  }
  return o;
}

/* one generator for the cylinder, the cone and the barrel: a ring swept from
   one radius to another, optionally capped */
function radialGeo(r0, r1, h, seg, cap, flat) {
  const o = { p: [], n: [] };
  const y0 = -h / 2, y1 = h / 2, dr = r0 - r1;
  const sideN = a => vnorm([Math.cos(a) * h, dr, Math.sin(a) * h]);
  for (let i = 0; i < seg; i++) {
    const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, am = (a0 + a1) / 2;
    const n0 = flat ? sideN(am) : sideN(a0), n1 = flat ? sideN(am) : sideN(a1);
    const b0 = [Math.cos(a0) * r0, y0, Math.sin(a0) * r0];
    const b1 = [Math.cos(a1) * r0, y0, Math.sin(a1) * r0];
    const t0 = [Math.cos(a0) * r1, y1, Math.sin(a0) * r1];
    const t1 = [Math.cos(a1) * r1, y1, Math.sin(a1) * r1];
    if (r0 > 0.0001 && r1 > 0.0001) {
      softTri(o, b0, b1, t1, n0, n1, n1);
      softTri(o, b0, t1, t0, n0, n1, n0);
    } else if (r1 <= 0.0001) {
      softTri(o, b0, b1, t0, n0, n1, n0);
    } else {
      softTri(o, b0, t1, t0, n0, n1, n0);
    }
    if (cap && r0 > 0.0001) { faceTri(o, [0, y0, 0], b1, b0); }
    if (cap && r1 > 0.0001) { faceTri(o, [0, y1, 0], t0, t1); }
  }
  return o;
}

function capsuleGeo(r, h, seg, rings) {
  const o = { p: [], n: [] };
  const hh = h / 2;
  const at = (p, t) => [Math.sin(p) * Math.cos(t), Math.cos(p), Math.sin(p) * Math.sin(t)];
  const put = (u, top) => [u[0] * r, u[1] * r + (top ? hh : -hh), u[2] * r];
  for (let i = 0; i < seg; i++) {
    const t0 = i / seg * Math.PI * 2, t1 = (i + 1) / seg * Math.PI * 2;
    const b0 = [Math.cos(t0) * r, -hh, Math.sin(t0) * r];
    const b1 = [Math.cos(t1) * r, -hh, Math.sin(t1) * r];
    const u0 = [Math.cos(t0) * r, hh, Math.sin(t0) * r];
    const u1 = [Math.cos(t1) * r, hh, Math.sin(t1) * r];
    const n0 = [Math.cos(t0), 0, Math.sin(t0)], n1 = [Math.cos(t1), 0, Math.sin(t1)];
    softTri(o, b0, b1, u1, n0, n1, n1);
    softTri(o, b0, u1, u0, n0, n1, n0);
    for (let j = 0; j < rings; j++) {
      const p0 = j / rings * Math.PI / 2, p1 = (j + 1) / rings * Math.PI / 2;
      const a = at(p0, t0), b = at(p1, t0), c = at(p1, t1), d = at(p0, t1);
      softTri(o, put(a, true), put(b, true), put(d, true), a, b, d);
      softTri(o, put(b, true), put(c, true), put(d, true), b, c, d);
      const A = [a[0], -a[1], a[2]], B = [b[0], -b[1], b[2]];
      const C = [c[0], -c[1], c[2]], D = [d[0], -d[1], d[2]];
      softTri(o, put(A, false), put(D, false), put(B, false), A, D, B);
      softTri(o, put(B, false), put(D, false), put(C, false), B, D, C);
    }
  }
  return o;
}

function torusGeo(R, r, seg, ring) {
  const o = { p: [], n: [] };
  const at = (u, v) => {
    const cu = Math.cos(u), su = Math.sin(u), cvv = Math.cos(v), sv = Math.sin(v);
    return { p: [(R + r * cvv) * cu, r * sv, (R + r * cvv) * su], n: [cvv * cu, sv, cvv * su] };
  };
  for (let i = 0; i < seg; i++) {
    const u0 = i / seg * Math.PI * 2, u1 = (i + 1) / seg * Math.PI * 2;
    for (let j = 0; j < ring; j++) {
      const v0 = j / ring * Math.PI * 2, v1 = (j + 1) / ring * Math.PI * 2;
      const a = at(u0, v0), b = at(u1, v0), c = at(u1, v1), d = at(u0, v1);
      softTri(o, a.p, b.p, d.p, a.n, b.n, d.n);
      softTri(o, b.p, c.p, d.p, b.n, c.n, d.n);
    }
  }
  return o;
}

/* A (2,3) torus knot. The frame is built from the tangent and the sum of two
   nearby points on the curve rather than from a running transport, so it
   closes on itself with no seam where the tube comes back round. */
function knotGeo(p, q, tube, seg, ring) {
  const o = { p: [], n: [] };
  const curve = u => {
    const cu = Math.cos(u), su = Math.sin(u), qp = q / p * u, cs = Math.cos(qp);
    return [(2 + cs) * 0.5 * cu, (2 + cs) * 0.5 * su, Math.sin(qp) * 0.5];
  };
  const grid = [];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg * p * Math.PI * 2;
    const P1 = curve(u), P2 = curve(u + 0.01);
    const T = vnorm(vsub(P2, P1));
    const B = vnorm(vcross(T, vadd(P2, P1)));
    const Nv = vnorm(vcross(B, T));
    const row = [];
    for (let j = 0; j <= ring; j++) {
      const v = j / ring * Math.PI * 2, cx = -Math.cos(v), cy = Math.sin(v);
      const nn = vnorm([cx * Nv[0] + cy * B[0], cx * Nv[1] + cy * B[1], cx * Nv[2] + cy * B[2]]);
      row.push({ p: [P1[0] + tube * nn[0], P1[1] + tube * nn[1], P1[2] + tube * nn[2]], n: nn });
    }
    grid.push(row);
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < ring; j++) {
      const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
      softTri(o, a.p, b.p, d.p, a.n, b.n, d.n);
      softTri(o, b.p, c.p, d.p, b.n, c.n, d.n);
    }
  }
  return o;
}

/* ---------------- convex solids from their corners ----------------
   Most of the flat faced family is written as a list of corners and nothing
   else: the faces are found from the points. Every three corners name a
   plane, and a plane with every other corner on one side of it is a face.
   The corners on that face are then walked round its centre so the polygon
   comes out in order. For a few dozen corners this is nothing, and it means
   an archimedean solid is one line of coordinates rather than a face table
   that has to be right by hand. */
function hullFaces(pts) {
  const faces = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        let nn = vcross(vsub(pts[j], pts[i]), vsub(pts[k], pts[i]));
        if (vlen(nn) < 1e-9) { continue; }
        nn = vnorm(nn);
        let d = vdot(nn, pts[i]);
        let above = 0, below = 0;
        for (let m = 0; m < n; m++) {
          const e = vdot(nn, pts[m]) - d;
          if (e > 1e-6) { above++; } else if (e < -1e-6) { below++; }
          if (above && below) { break; }
        }
        if (above && below) { continue; }
        if (above) { nn = [-nn[0], -nn[1], -nn[2]]; d = -d; }
        if (faces.some(f => vdot(f.n, nn) > 0.99999 && Math.abs(f.d - d) < 1e-6)) { continue; }
        faces.push({ n: nn, d });
      }
    }
  }
  const out = [];
  for (const f of faces) {
    const on = [];
    for (let m = 0; m < n; m++) { if (Math.abs(vdot(f.n, pts[m]) - f.d) < 1e-6) { on.push(m); } }
    const c = vnorm(on.reduce((a, m) => vadd(a, pts[m]), [0, 0, 0]));
    const ref = vnorm(vcross(f.n, Math.abs(f.n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const bi = vcross(f.n, ref);
    const cen = on.reduce((a, m) => vadd(a, pts[m]), [0, 0, 0]).map(v => v / on.length);
    const ang = m => Math.atan2(vdot(vsub(pts[m], cen), bi), vdot(vsub(pts[m], cen), ref));
    on.sort((a, b) => ang(a) - ang(b));
    out.push(on);
  }
  return { v: pts, f: out };
}

/* the other way round: a solid named by its face planes, corners found where
   three planes meet and every other plane agrees the point is inside. This is
   how a chamfer is written, because a chamfer is a plane and not a corner. */
function cutCorners(planes) {
  const pts = [];
  const n = planes.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        const a = planes[i], b = planes[j], c = planes[k];
        const det = vdot(a, vcross(b, c));
        if (Math.abs(det) < 1e-9) { continue; }
        const p = [
          (a[3] * (b[1] * c[2] - b[2] * c[1]) - b[3] * (a[1] * c[2] - a[2] * c[1]) + c[3] * (a[1] * b[2] - a[2] * b[1])) / det,
          (a[0] * (b[3] * c[2] - b[2] * c[3]) - b[0] * (a[3] * c[2] - a[2] * c[3]) + c[0] * (a[3] * b[2] - a[2] * b[3])) / det,
          (a[0] * (b[1] * c[3] - b[3] * c[1]) - b[0] * (a[1] * c[3] - a[3] * c[1]) + c[0] * (a[1] * b[3] - a[3] * b[1])) / det
        ];
        if (planes.some(q => q[0] * p[0] + q[1] * p[1] + q[2] * p[2] > q[3] + 1e-6)) { continue; }
        if (pts.some(q => vlen(vsub(q, p)) < 1e-6)) { continue; }
        pts.push(p);
      }
    }
  }
  return pts;
}
function planeGeo(planes) { const d = hullFaces(cutCorners(planes)); return polyGeo(d.v, d.f); }
function pointGeo(pts) { const d = hullFaces(pts); return polyGeo(d.v, d.f); }

/* every signed permutation of a triple, which is how the cubic family is
   usually written down */
function signedPerms(t, evenOnly) {
  const out = [];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const pm of perms) {
    for (let sgn = 0; sgn < 8; sgn++) {
      const p = [t[pm[0]] * (sgn & 1 ? -1 : 1), t[pm[1]] * (sgn & 2 ? -1 : 1), t[pm[2]] * (sgn & 4 ? -1 : 1)];
      if (evenOnly) {
        let neg = 0;
        for (let i = 0; i < 3; i++) { if (p[i] < 0) { neg++; } }
        if (neg & 1) { continue; }
      }
      if (!out.some(q => vlen(vsub(q, p)) < 1e-9)) { out.push(p); }
    }
  }
  return out;
}

/* a ring of points about y, at a radius and a height, turned by a phase */
function ringPts(n, r, y, ph) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = ph + i / n * Math.PI * 2;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  return out;
}

/* a cut stone: a flat table, a ring of crown facets down to the girdle, and a
   ring of pavilion facets meeting under it, the lower ring turned half a step
   from the upper so no two facets line up across the girdle. The plane form
   is used because a facet is a plane. */
function gemPlanes(n, tableY, crownTilt, pavTilt) {
  const pl = [[0, 1, 0, tableY]];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, b = a + Math.PI / n;
    const cs = Math.sin(crownTilt), cc = Math.cos(crownTilt);
    const ps = Math.sin(pavTilt), pc = Math.cos(pavTilt);
    pl.push([Math.cos(a) * cs, cc, Math.sin(a) * cs, 0.62]);
    pl.push([Math.cos(b) * ps, -pc, Math.sin(b) * ps, 0.60]);
  }
  return pl;
}

/* a cube with its twelve edges planed off, and a tetrahedron with its six */
function chamferedCube(c) {
  const pl = [];
  for (const p of signedPerms([1, 0, 0])) { pl.push([p[0], p[1], p[2], 1]); }
  for (const p of signedPerms([1, 1, 0])) { pl.push([p[0] / Math.SQRT2, p[1] / Math.SQRT2, p[2] / Math.SQRT2, (2 - c) / Math.SQRT2]); }
  return pl;
}
function chamferedTetra(c) {
  const v = [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]];
  const pl = [];
  for (const p of v) { const q = vnorm([-p[0], -p[1], -p[2]]); pl.push([q[0], q[1], q[2], 1 / Math.sqrt(3)]); }
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      /* the plane that shaves the edge between corners i and j lies at right
         angles to their sum */
      const m = vnorm(vadd(v[i], v[j]));
      pl.push([m[0], m[1], m[2], vdot(m, v[i]) - c]);
    }
  }
  return pl;
}

/* two balls of the same radius, centred either side of the middle, and the
   lens is what they have in common. c is how far each centre sits off it */
function lensGeo(R, c, seg, rings) {
  const o = { p: [], n: [] };
  const psi0 = Math.acos(c / R);
  const at = (ps, th) => [Math.sin(ps) * Math.cos(th), Math.cos(ps), Math.sin(ps) * Math.sin(th)];
  for (let i = 0; i < rings; i++) {
    const p0 = i / rings * psi0, p1 = (i + 1) / rings * psi0;
    for (let j = 0; j < seg; j++) {
      const t0 = j / seg * Math.PI * 2, t1 = (j + 1) / seg * Math.PI * 2;
      const a = at(p0, t0), b = at(p1, t0), cc = at(p1, t1), d = at(p0, t1);
      const up = u => [u[0] * R, u[1] * R - c, u[2] * R];
      const dn = u => [u[0] * R, -(u[1] * R - c), u[2] * R];
      const fl = u => [u[0], -u[1], u[2]];
      if (i > 0) { softTri(o, up(a), up(b), up(d), a, b, d); softTri(o, dn(a), dn(d), dn(b), fl(a), fl(d), fl(b)); }
      softTri(o, up(b), up(cc), up(d), b, cc, d); softTri(o, dn(b), dn(d), dn(cc), fl(b), fl(d), fl(cc));
    }
  }
  return o;
}

/* two cones base to base, faceted the way the single cone is */
function biconeGeo(r, hh, seg) {
  const o = { p: [], n: [] };
  for (let i = 0; i < seg; i++) {
    const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
    const b0 = [Math.cos(a0) * r, 0, Math.sin(a0) * r], b1 = [Math.cos(a1) * r, 0, Math.sin(a1) * r];
    faceTri(o, b0, b1, [0, hh, 0]);
    faceTri(o, b1, b0, [0, -hh, 0]);
  }
  return o;
}

/* two solids drawn as one: the mesh is both meshes, and the shader is told
   where one solid's planes end and the other's begin */
function unionGeo(a, b) { return { p: a.p.concat(b.p), n: a.n.concat(b.n), split: a.p.length }; }

/* Every shape is scaled so its furthest point sits exactly on the unit sphere.
   `bulk` puts back the visual weight that normalising takes off: a tetrahedron
   with a bounding radius of one reads far smaller than a sphere with the same
   one, and `thick` is how much of that bounding sphere is actually solid,
   which is nearly all of it for a die and almost none of it for a ring. It is
   used only by the small far bodies, which still meet the sphere.

   `solid` is the same shape written analytically, in the units it is generated
   at, which is what the shader solves the exit face against. Every dimension in
   it is shared with the generator call above it so the two cannot drift apart.
   The kinds are: 0 face planes, 1 ball, 2 cylinder, 3 cone (x the base height,
   y the apex, z the slope, w the top: at the apex or above it for a cone,
   below it for a frustum), 4 capsule, 5 tube with no recoverable axis,
   6 tube bent into a ring, 7 lens (two balls' overlap), 8 bicone, 9 the union
   of two flat faced solids, split at plane z. */
const CONE = { r: 0.86, hh: 0.85 };
const FRUS = { r: 0.80, rt: 0.42, hh: 0.62 };
const CYL = { r: 0.72, hh: 0.75 };
const PUCK = { r: 0.95, hh: 0.28 };
const CAPS = { r: 0.56, hh: 0.51 };
const ROD = { r: 0.30, hh: 0.86 };
const RING = { R: 0.74, rt: 0.30 };
const HOOP = { R: 0.86, rt: 0.145 };
const DONUT = { R: 0.52, rt: 0.40 };
const KNOT = { rt: 0.235 };
const LENS = { R: 1.10, c: 0.62 };
const BICONE = { r: 0.62, hh: 1.0 };
const TETRA_V = [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]];
const TETRA_F = [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]];

const SHAPES = [
  { make: () => polyGeo(ICO_V, ICO_F), bulk: 1.00, thick: 0.92, solid: { k: 0 } },
  { make: () => polyGeo([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
      [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]]),
    bulk: 1.06, thick: 0.72, solid: { k: 0 } },
  { make: () => { const d = dualOf(ICO_V, ICO_F); return polyGeo(d.v, d.f); },
    bulk: 1.00, thick: 0.94, solid: { k: 0 } },
  { make: () => polyGeo([[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]].map(vnorm),
      [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]]), bulk: 1.22, thick: 0.55, solid: { k: 0 } },
  { make: () => knotGeo(2, 3, KNOT.rt, 96, 12), bulk: 1.18, thick: 0.24,
    solid: { k: 5, w: KNOT.rt } },
  { make: () => radialGeo(CONE.r, 0.001, CONE.hh * 2, 22, true, true), bulk: 1.08, thick: 0.60,
    solid: { k: 3, x: -CONE.hh, y: CONE.hh, z: CONE.r / (2 * CONE.hh), w: CONE.hh * 2 } },
  { make: boxGeo, bulk: 1.00, thick: 0.90, solid: { k: 0 } },
  { make: () => radialGeo(CYL.r, CYL.r, CYL.hh * 2, 26, true, false), bulk: 1.02, thick: 0.78,
    solid: { k: 2, x: CYL.r, y: CYL.hh } },
  { make: () => capsuleGeo(CAPS.r, CAPS.hh * 2, 20, 6), bulk: 1.06, thick: 0.72,
    solid: { k: 4, x: CAPS.r, y: CAPS.hh } },
  { make: () => torusGeo(RING.R, RING.rt, 40, 16), bulk: 1.12, thick: 0.30,
    solid: { k: 6, x: RING.R, w: RING.rt } },
  { make: () => sphereGeo(30, 20), bulk: 0.94, thick: 1.00, solid: { k: 1 } },
  /* 11 the cut stones: cuboctahedron, truncated octahedron, rhombic
     dodecahedron, chamfered cube, chamfered tetrahedron */
  { make: () => pointGeo(signedPerms([1, 1, 0])), bulk: 1.04, thick: 0.86, solid: { k: 0 } },
  { make: () => pointGeo(signedPerms([0, 1, 2])), bulk: 1.02, thick: 0.90, solid: { k: 0 } },
  { make: () => pointGeo(signedPerms([1, 1, 1]).concat(signedPerms([2, 0, 0]))),
    bulk: 1.04, thick: 0.84, solid: { k: 0 } },
  { make: () => planeGeo(chamferedCube(0.55)), bulk: 1.02, thick: 0.90, solid: { k: 0 } },
  { make: () => planeGeo(chamferedTetra(0.42)), bulk: 1.14, thick: 0.66, solid: { k: 0 } },
  /* 16 the prisms, straight and twisted: hexagonal and triangular prisms, a
     square and a hexagonal antiprism */
  { make: () => pointGeo(ringPts(6, 1, 0.62, 0).concat(ringPts(6, 1, -0.62, 0))),
    bulk: 1.04, thick: 0.80, solid: { k: 0 } },
  { make: () => pointGeo(ringPts(3, 1, 0.58, Math.PI / 2).concat(ringPts(3, 1, -0.58, Math.PI / 2))),
    bulk: 1.16, thick: 0.56, solid: { k: 0 } },
  { make: () => pointGeo(ringPts(4, 1, 0.66, 0).concat(ringPts(4, 1, -0.66, Math.PI / 4))),
    bulk: 1.08, thick: 0.72, solid: { k: 0 } },
  { make: () => pointGeo(ringPts(6, 1, 0.50, 0).concat(ringPts(6, 1, -0.50, Math.PI / 6))),
    bulk: 1.04, thick: 0.80, solid: { k: 0 } },
  /* 20 the gems: an eight sided brilliant, a hexagonal bipyramid, a truncated
     tetrahedron, a bicone */
  { make: () => planeGeo(gemPlanes(8, 0.42, 0.62, 0.72)), bulk: 1.06, thick: 0.78, solid: { k: 0 } },
  { make: () => pointGeo(ringPts(6, 0.78, 0, 0).concat([[0, 1, 0], [0, -1, 0]])),
    bulk: 1.12, thick: 0.62, solid: { k: 0 } },
  { make: () => pointGeo(signedPerms([1, 1, 3], true)), bulk: 1.06, thick: 0.78, solid: { k: 0 } },
  { make: () => biconeGeo(BICONE.r, BICONE.hh, 20), bulk: 1.12, thick: 0.56,
    solid: { k: 8, x: BICONE.r, y: BICONE.hh, z: BICONE.r / BICONE.hh } },
  /* 24 the turned family: frustum, puck, rod, lens */
  { make: () => radialGeo(FRUS.r, FRUS.rt, FRUS.hh * 2, 22, true, true), bulk: 1.06, thick: 0.72,
    solid: { k: 3, x: -FRUS.hh, y: FRUS.hh + FRUS.hh * 2 * FRUS.rt / (FRUS.r - FRUS.rt),
             z: (FRUS.r - FRUS.rt) / (2 * FRUS.hh), w: FRUS.hh } },
  { make: () => radialGeo(PUCK.r, PUCK.r, PUCK.hh * 2, 30, true, false), bulk: 1.06, thick: 0.62,
    solid: { k: 2, x: PUCK.r, y: PUCK.hh } },
  { make: () => capsuleGeo(ROD.r, ROD.hh * 2, 18, 6), bulk: 1.12, thick: 0.48,
    solid: { k: 4, x: ROD.r, y: ROD.hh } },
  { make: () => lensGeo(LENS.R, LENS.c, 30, 8), bulk: 1.08, thick: 0.72,
    solid: { k: 7, x: LENS.R, y: LENS.c } },
  /* 28 the rings: a thin hoop and a fat one */
  { make: () => torusGeo(HOOP.R, HOOP.rt, 44, 12), bulk: 1.14, thick: 0.18,
    solid: { k: 6, x: HOOP.R, w: HOOP.rt } },
  { make: () => torusGeo(DONUT.R, DONUT.rt, 36, 18), bulk: 1.08, thick: 0.52,
    solid: { k: 6, x: DONUT.R, w: DONUT.rt } },
  /* 30 the compounds: two tetrahedra through each other, and an octahedron
     whose points come out through the faces of a cube */
  { make: () => unionGeo(polyGeo(TETRA_V, TETRA_F),
      polyGeo(TETRA_V.map(v => [-v[0], -v[1], -v[2]]), TETRA_F)),
    bulk: 1.16, thick: 0.62, solid: { k: 9, z: 4 } },
  { make: () => unionGeo(boxGeo(), pointGeo(signedPerms([1.55, 0, 0]))),
    bulk: 1.04, thick: 0.86, solid: { k: 9, z: 6 } }
];

/* A flat faced solid is the crossing of its face planes, so the exit face is
   whichever plane the ray reaches first. The planes are read back off the
   triangles that were just generated rather than kept in a second table that
   could disagree with them. */
function planesOf(pos) {
  const out = [];
  for (let i = 0; i + 8 < pos.length; i += 9) {
    const a = [pos[i], pos[i + 1], pos[i + 2]];
    const b = [pos[i + 3], pos[i + 4], pos[i + 5]];
    const c = [pos[i + 6], pos[i + 7], pos[i + 8]];
    const n = vnorm(vcross(vsub(b, a), vsub(c, a)));
    const d = vdot(a, n);
    let seen = false;
    for (const p of out) {
      if (p[0] * n[0] + p[1] * n[1] + p[2] * n[2] > 0.9995 && Math.abs(p[3] - d) < 0.002) {
        seen = true; break;
      }
    }
    if (!seen) { out.push([n[0], n[1], n[2], d]); }
  }
  return out;
}
const MAX_PLANES = 20;

/* ---------------- the room ----------------
   One broad panel above and slightly in front, a dim one behind, a floor line
   and a rim. Same room the 404 stands in, opened up a little: one narrow panel
   lights a single object because it always catches it somewhere, and ninety
   three bodies at ninety three orientations mostly miss a narrow one. */
const ENV = `
const vec3 LKEY = vec3(0.0918, 0.9181, 0.3856);
float env(vec3 rd){
  float k  = dot(rd, LKEY);
  float ka = dot(rd, vec3(-0.9728, 0.0, 0.2316));
  float kb = dot(rd, vec3(0.2126, -0.3964, 0.8931));
  float panel = smoothstep(0.56, 0.07, abs(ka)) * smoothstep(0.40, 0.02, abs(kb))
              * smoothstep(0.0, 0.26, k);
  float back  = smoothstep(0.52, 0.03, abs(dot(rd, vec3(0.4400, 0.1000, -0.8920))))
              * smoothstep(-0.10, 0.55, rd.y);
  float sky   = smoothstep(-0.04, 0.88, rd.y);
  float horiz = smoothstep(0.09, 0.0, abs(rd.y + 0.02));
  float rim   = smoothstep(0.52, 0.99, dot(rd, vec3(-0.82, 0.19, -0.54)));
  /* The floor is dark, not absent. A solid the size of the centre is thin
     enough that the room passes through it nearly straight and it never asks
     what is underneath; a hundred pixel solid is a lens and sends most of its
     rays down there, so with nothing below the horizon it comes out as black
     stone with a lit rim however good its facets are. This is the same room the
     404 stands in and that page's floor is not empty either. */
  float flr   = smoothstep(0.02, -0.62, rd.y);
  /* the fill stays well under the panel: what makes a solid read as glass is
     the gap between a blazing facet and a quiet one, and an even wash closes
     that gap and turns everything to pewter */
  return 0.020 + panel * 2.25 + back * 0.22 + sky * 0.175 + horiz * 0.20
       + rim * 0.10 + flr * 0.048;
}`;

/* ---------------- the orbiting bodies ---------------- */
const GLASS_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec4 aIPS;   /* xyz centre, w scale */
layout(location = 3) in vec4 aIQ;    /* orientation */
layout(location = 4) in float aIB;   /* how bright this one is allowed to be */
layout(location = 5) in float aIX;   /* how much of its real exit face it gets */
uniform mat4 uProj;
uniform float uCamZ;
out vec3 vP;
out vec3 vN;
out vec3 vOP;
flat out vec4 vQ;
flat out float vS;
flat out float vB;
flat out float vX;
vec3 qrot(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main(){
  vec3 wp = qrot(aIQ, aPos * aIPS.w) + aIPS.xyz;
  vec3 vp = vec3(wp.xy, wp.z - uCamZ);
  gl_Position = uProj * vec4(vp, 1.0);
  vP = vp;
  vN = qrot(aIQ, aNrm);
  vOP = aPos;
  vQ = aIQ; vS = aIPS.w; vB = aIB; vX = aIX;
}`;

const GLASS_FS = `#version 300 es
precision highp float;
in vec3 vP;
in vec3 vN;
in vec3 vOP;
flat in vec4 vQ;
flat in float vS;
flat in float vB;
flat in float vX;
uniform float uThick;
uniform float uDisp;    /* whether the exit ray is split per channel */
uniform float uAbs;
uniform int uKind;
uniform int uNP;
uniform float uBounce;  /* whether a ray past the critical angle is carried on to the next face */
uniform vec4 uPl[20];   /* face planes, object space: normal and distance */
uniform vec4 uGeo;      /* the solid's own numbers, object space */
out vec4 outColor;
${ENV}
vec3 qrot(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 qinv(vec4 q, vec3 v){ return qrot(vec4(-q.xyz, q.w), v); }

/* ---------------- where the light leaves ----------------
   The exit face is most of the material. Standing a bounding sphere in for it
   costs two dot products, but a sphere of glass is a lens: every ray leaves it
   in much the same direction, so a twenty sided solid lit from one panel comes
   out as a dark disc with a glint on the rim, whatever its facets are doing.
   Each silhouette therefore carries its own analytic form, in the object space
   the geometry was normalised into, and the exit is solved against that. All of
   these are closed form; none of them is a march. */

float outBall(vec3 o, vec3 rd, float r, out vec3 ne){
  float b = dot(o, rd);
  float disc = b * b - (dot(o, o) - r * r);
  float t = disc > 0.0 ? max(0.0, -b + sqrt(disc)) : 0.0;
  ne = normalize(o + rd * t);
  return t;
}

/* a flat faced solid is the crossing of its face planes, so the ray leaves
   through whichever plane it reaches first that it is running towards */
float outPlanes(vec3 o, vec3 rd, out vec3 ne){
  float t = 1e9;
  ne = -rd;
  for (int i = 0; i < 20; i++) {
    if (i >= uNP) { break; }
    vec3 pn = uPl[i].xyz;
    float dn = dot(rd, pn);
    if (dn <= 1e-5) { continue; }
    float ts = (uPl[i].w - dot(o, pn)) / dn;
    if (ts > 1e-4 && ts < t) { t = ts; ne = pn; }
  }
  return t;
}

float outCyl(vec3 o, vec3 rd, float r, float hh, out vec3 ne){
  float a = dot(rd.xz, rd.xz);
  float b = dot(o.xz, rd.xz);
  float c = dot(o.xz, o.xz) - r * r;
  float ts = 8.0;
  if (a > 1e-6) { ts = (-b + sqrt(max(b * b - a * c, 0.0))) / a; }
  float tc = 8.0;
  if (abs(rd.y) > 1e-6) { tc = ((rd.y > 0.0 ? hh : -hh) - o.y) / rd.y; }
  if (ts <= tc) {
    vec3 p = o + rd * ts;
    ne = normalize(vec3(p.x, 0.0, p.z));
    return ts;
  }
  ne = vec3(0.0, rd.y > 0.0 ? 1.0 : -1.0, 0.0);
  return tc;
}

/* a capsule is a cylinder between two balls, so the exit is the side wall while
   the crossing lands inside the straight part and the nearer ball after that */
float outCaps(vec3 o, vec3 rd, float r, float hh, out vec3 ne){
  float a = dot(rd.xz, rd.xz);
  float b = dot(o.xz, rd.xz);
  float c = dot(o.xz, o.xz) - r * r;
  float ts = 8.0;
  if (a > 1e-6) { ts = (-b + sqrt(max(b * b - a * c, 0.0))) / a; }
  float ys = o.y + rd.y * min(ts, 8.0);
  if (ts < 7.9 && abs(ys) <= hh) {
    vec3 p = o + rd * ts;
    ne = normalize(vec3(p.x, 0.0, p.z));
    return ts;
  }
  vec3 cc = vec3(0.0, ys > 0.0 ? hh : -hh, 0.0);
  vec3 m = o - cc;
  float b2 = dot(m, rd);
  float t = -b2 + sqrt(max(b2 * b2 - dot(m, m) + r * r, 0.0));
  ne = normalize(o + rd * t - cc);
  return t;
}

/* the cone stands on its base with the apex at the top, so the surface is
   x squared plus z squared equal to k squared times the height left above the
   point, and the far root of that is the exit unless the base gets there
   first. A frustum is the same cone with a lid at yt, below the apex. */
float outCone(vec3 o, vec3 rd, float yb, float hh, float k, float yt, out vec3 ne){
  float g = hh - o.y, gd = -rd.y, kk = k * k;
  float a = dot(rd.xz, rd.xz) - kk * gd * gd;
  float b = dot(o.xz, rd.xz) - kk * g * gd;
  float c = dot(o.xz, o.xz) - kk * g * g;
  float tl = 1e9;
  if (abs(a) > 1e-6) {
    float disc = b * b - a * c;
    if (disc > 0.0) {
      float sq = sqrt(disc);
      float r0 = (-b - sq) / a, r1 = (-b + sq) / a;
      float lo = min(r0, r1), hi = max(r0, r1);
      /* the equation is a double cone, so a root above the apex is the mirror
         half of it and not part of this solid */
      if (lo > 1e-4 && g + lo * gd > 0.0) { tl = lo; }
      else if (hi > 1e-4 && g + hi * gd > 0.0) { tl = hi; }
    }
  } else if (abs(b) > 1e-9) {
    float rr = -0.5 * c / b;
    if (rr > 1e-4 && g + rr * gd > 0.0) { tl = rr; }
  }
  float tb = 1e9;
  if (rd.y < -1e-6) { tb = (yb - o.y) / rd.y; }
  float tt = 1e9;
  if (rd.y > 1e-6) { tt = (yt - o.y) / rd.y; }
  if (tl <= tb && tl <= tt) {
    vec3 p = o + rd * tl;
    ne = normalize(vec3(p.x, kk * (hh - p.y), p.z));
    return tl;
  }
  if (tt < tb) { ne = vec3(0.0, 1.0, 0.0); return tt; }
  ne = vec3(0.0, -1.0, 0.0);
  return tb;
}

/* two cones base to base: each half's own far root, valid only on its own
   side of the middle, and the nearer of the two is where the ray leaves */
float outBicone(vec3 o, vec3 rd, float hh, float k, out vec3 ne){
  float kk = k * k, t = 1e9;
  ne = -rd;
  for (int h = 0; h < 2; h++) {
    float sg = h == 0 ? 1.0 : -1.0;
    float oy = o.y * sg, ry = rd.y * sg;
    float g = hh - oy, gd = -ry;
    float a = dot(rd.xz, rd.xz) - kk * gd * gd;
    float b = dot(o.xz, rd.xz) - kk * g * gd;
    float c = dot(o.xz, o.xz) - kk * g * g;
    float tl = 1e9;
    if (abs(a) > 1e-6) {
      float disc = b * b - a * c;
      if (disc > 0.0) {
        float sq = sqrt(disc);
        float r0 = (-b - sq) / a, r1 = (-b + sq) / a;
        float lo = min(r0, r1), hi = max(r0, r1);
        float ylo = oy + lo * ry, yhi = oy + hi * ry;
        if (lo > 1e-4 && ylo >= -1e-4 && ylo <= hh) { tl = lo; }
        else if (hi > 1e-4 && yhi >= -1e-4 && yhi <= hh) { tl = hi; }
      }
    } else if (abs(b) > 1e-9) {
      float rr = -0.5 * c / b;
      float yr = oy + rr * ry;
      if (rr > 1e-4 && yr >= -1e-4 && yr <= hh) { tl = rr; }
    }
    if (tl < t) {
      t = tl;
      vec3 p = o + rd * tl;
      ne = normalize(vec3(p.x, sg * kk * (hh - p.y * sg), p.z));
    }
  }
  return t;
}

/* a lens is what two balls have in common, so the ray leaves through
   whichever it runs out of first */
float outLens(vec3 o, vec3 rd, float R, float c, out vec3 ne){
  vec3 na, nb;
  float ta = outBall(o - vec3(0.0, -c, 0.0), rd, R, na);
  float tb = outBall(o - vec3(0.0, c, 0.0), rd, R, nb);
  if (ta <= tb) { ne = na; return ta; }
  ne = nb;
  return tb;
}

/* where a ray enters and leaves one flat faced solid, read off a run of its
   planes: in through the last plane it crosses facing it, out through the
   first it crosses facing away */
void slabPlanes(vec3 o, vec3 rd, int from, int to, out float tin, out float tout, out vec3 ne){
  tin = -1e9; tout = 1e9; ne = -rd;
  for (int i = 0; i < 20; i++) {
    if (i < from) { continue; }
    if (i >= to) { break; }
    vec3 pn = uPl[i].xyz;
    float dn = dot(rd, pn);
    float h = uPl[i].w - dot(o, pn);
    if (abs(dn) < 1e-6) { if (h < -1e-4) { tin = 1e9; tout = -1e9; } continue; }
    float ts = h / dn;
    if (dn > 0.0) { if (ts < tout) { tout = ts; ne = pn; } }
    else if (ts > tin) { tin = ts; }
  }
}

/* two solids through each other: the ray leaves the one it is in, and if it
   is then inside the other, or runs into it before any gap, carries on to
   that one's far side. Two convex solids can hand a ray between them at most
   once each way. */
float outUnion(vec3 o, vec3 rd, int split, out vec3 ne){
  float ia, oa, ib, ob;
  vec3 na, nb;
  slabPlanes(o, rd, 0, split, ia, oa, na);
  slabPlanes(o, rd, split, uNP, ib, ob, nb);
  bool inA = ia <= 1e-3 && oa > 1e-4;
  bool inB = ib <= 1e-3 && ob > 1e-4;
  float t = 0.0;
  ne = -rd;
  if (inA) { t = oa; ne = na; }
  if (ib <= t + 1e-3 && ob > t) { t = ob; ne = nb; }
  if (!inA && ia <= t + 1e-3 && oa > t) { t = oa; ne = na; }
  if (t <= 1e-4) { return outBall(o, rd, 1.0, ne); }
  return t;
}

/* A tube is locally a cylinder of the tube's own radius, and the surface normal
   points straight out from the core curve, so the core point is exactly the
   entry point pulled back along that normal. For the ring the core is a circle
   and its tangent is known, which makes the fit a cylinder and leaves only the
   ring's own curvature over one chord. For the knot the curve direction is not
   recoverable from a point, so the fit is a bead of the same radius: right in
   the section plane, short for a ray running along the tube. Either is a long
   way better than meeting a sphere seven times too wide. */
float outTube(vec3 o, vec3 nIn, vec3 rd, float rt, bool ring, out vec3 ne){
  vec3 cc = o - nIn * rt;
  vec3 ax = vec3(0.0);
  if (ring) {
    vec3 t = vec3(-cc.z, 0.0, cc.x);
    float l = length(t);
    if (l > 1e-5) { ax = t / l; }
  }
  vec3 d = rd - ax * dot(rd, ax);
  vec3 m = (o - cc) - ax * dot(o - cc, ax);
  float a = dot(d, d), b = dot(m, d), c = dot(m, m) - rt * rt;
  float t = a > 1e-6 ? (-b + sqrt(max(b * b - a * c, 0.0))) / a : 2.0 * rt;
  vec3 p = o + rd * t;
  vec3 nn = (p - cc) - ax * dot(p - cc, ax);
  ne = normalize(dot(nn, nn) > 1e-12 ? nn : rd);
  return t;
}

float exitAt(vec3 o, vec3 nIn, vec3 rd, out vec3 ne){
  if (uKind == 0) {
    float t = outPlanes(o, rd, ne);
    if (t < 8.0) { return t; }
  } else if (uKind == 2) {
    return outCyl(o, rd, uGeo.x, uGeo.y, ne);
  } else if (uKind == 3) {
    return outCone(o, rd, uGeo.x, uGeo.y, uGeo.z, uGeo.w, ne);
  } else if (uKind == 7) {
    return outLens(o, rd, uGeo.x, uGeo.y, ne);
  } else if (uKind == 8) {
    return outBicone(o, rd, uGeo.y, uGeo.z, ne);
  } else if (uKind == 9) {
    return outUnion(o, rd, int(uGeo.z + 0.5), ne);
  } else if (uKind == 4) {
    return outCaps(o, rd, uGeo.x, uGeo.y, ne);
  } else if (uKind == 5) {
    return outTube(o, nIn, rd, uGeo.w, false, ne);
  } else if (uKind == 6) {
    return outTube(o, nIn, rd, uGeo.w, true, ne);
  }
  return outBall(o, rd, 1.0, ne);
}

void main(){
  vec3 n  = normalize(vN);
  vec3 rd = normalize(vP);
  /* a back face only ever shows when we are looking through the solid, and it
     is the far wall of the glass, so it faces us */
  if (dot(n, rd) > 0.0) { n = -n; }
  float f = 0.045 + 0.955 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0);

  float ior = 1.47;
  /* the whole path inside is walked in object space, where the solid's own form
     lives. A rotation does not change an angle, so refracting there and turning
     the result back out at the end is the same arithmetic with fewer
     transforms. */
  vec3 nO  = qinv(vQ, n);
  vec3 rdO = qinv(vQ, rd);
  vec3 rin = refract(rdO, nO, 1.0 / ior);

  /* the cheap exit: the bounding sphere the geometry was normalised to, cut
     back by how much of it the solid actually fills */
  vec3 neS;
  float tS = outBall(vOP, rin, 1.0, neS) * uThick;
  neS = normalize(vOP + rin * tS);
  vec3 routS = refract(rin, -neS, ior);
  if (dot(routS, routS) < 0.001) { routS = reflect(rin, -neS); }

  float tE = tS;
  vec3 neE = neS, routE = routS;
  if (vX > 0.003) {
    vec3 nx;
    tE = exitAt(vOP, nO, rin, nx);
    routE = refract(rin, -nx, ior);
    /* A ray that came in out of air cannot beat the critical angle at a face
       parallel to the one it entered, so where it does, the exit facet is
       steeply turned from the entry one. That is most of an icosahedron, and
       carrying the ray on to the next face rather than stopping there is what
       makes cut glass hand light back to the eye instead of swallowing it. */
    if (uBounce > 0.5 && dot(routE, routE) < 0.001) {
      vec3 rb = reflect(rin, nx);
      vec3 p2 = vOP + rin * tE + rb * 0.002;
      vec3 n2;
      tE += exitAt(p2, nx, rb, n2);
      routE = refract(rb, -n2, ior);
      if (dot(routE, routE) < 0.001) { routE = reflect(rb, n2); }
      nx = n2;
    }
    neE = nx;
  }

  float ti = mix(tS, tE, vX);
  vec3 nm = mix(neS, neE, vX);
  vec3 rm = mix(routS, routE, vX);
  vec3 ne = qrot(vQ, dot(nm, nm) > 0.02 ? normalize(nm) : neE);
  vec3 rout = qrot(vQ, dot(rm, rm) > 0.02 ? normalize(rm) : routE);
  rout = normalize(rout);

  /* one path at the middle index, then the exit ray nudged per channel: the
     hairline of colour real glass shows at this thickness, without paying for
     three full paths */
  /* Three lookups where there could be one, for a hairline of colour. It is
     worth its cost on a machine that has the cost to spare and is the first
     thing to go on one that does not: the branch is on a uniform, so a whole
     draw takes the same side of it and no lane diverges. */
  vec3 tr;
  if (uDisp > 0.5) {
    vec3 sprd = normalize(cross(rout, ne)) * 0.018;
    tr = vec3(env(normalize(rout - sprd)), env(rout), env(normalize(rout + sprd)));
  } else {
    tr = vec3(env(rout));
  }
  /* What the far face lets out, rather than all of it. The steeper the ray meets
     that face the more of it turns back inside, and a facet is at its steepest
     exactly where the solid is focusing a bundle at the panel, which is the one
     place the term runs away. Leaving it out is what makes a large facet blow to
     a flat white shape with no form left in it. */
  tr *= 1.0 - (0.045 + 0.955 * pow(1.0 - abs(dot(ne, rout)), 5.0));
  /* Beer's law, but only leaning on how large the body is rather than tracking
     it exactly. Taken literally the innermost bodies are six times the volume
     of the outermost and come out six times darker, which inverts the whole
     hierarchy: the largest, nearest, most important solids end up the dullest
     things on the screen. uAbs carries the viewport scale back out, so vS *
     uAbs is the body's size in the units the ring table is written in. */
  float bulk = 0.55 + 0.42 * vS * uAbs;
  tr *= exp(-vec3(0.88, 0.80, 0.71) * (ti * bulk * 0.46));
  float lum = dot(tr, vec3(0.299, 0.587, 0.114));
  tr = mix(vec3(lum), tr, 0.27) * 3.20;
  /* A ceiling on what the glass hands out. Two faces of a twenty sided solid can
     line up and focus the whole panel through one facet, and with nothing on the
     top end that facet goes to flat white as one shape and every bit of form in
     it is lost. The knee is high and steep, so what is under it is left alone to
     within a percent and only the runaway is bent, which keeps the gradient
     across a blazing facet instead of clipping it away. */
  float L = dot(tr, vec3(0.299, 0.587, 0.114));
  tr /= pow(1.0 + pow(L / 1.32, 2.6), 1.0 / 2.6);

  /* what comes off the front face, weighted properly against what came
     through, is most of what makes glass read as glass */
  vec3 col = mix(tr, vec3(env(reflect(rd, n))), f);
  float sp = max(dot(reflect(-LKEY, n), -rd), 0.0);
  /* two lobes: the tight one is the glint on an edge, the broad one is the
     sheen that keeps a large flat facet from reading as cut paper */
  col += vec3(pow(sp, 120.0)) * 1.20 + vec3(pow(sp, 11.0)) * 0.115;
  col += vec3(smoothstep(0.45, 0.99, n.y)) * 0.13;

  outColor = vec4(col * vB, 1.0);
}`;

/* ---------------- the body at the centre ----------------
   A ball with three great circle channels cut into it, two of them turning
   about its axis, so there is always a fresh lip sweeping through the light.
   The same reason the 404's ring has a section that twists. It is raymarched
   rather than tessellated because at this size a facet reads as a facet, and
   it writes gl_FragDepth so the orbits pass in front of it and behind it. */
const CORE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uFocal;
uniform float uAspect;
uniform vec3 uCoreC;     /* centre, in view space */
uniform float uCoreR;
uniform mat3 uCoreRot;   /* view space to object space */
uniform float uTw;
uniform float uTurn;     /* how far round the letter is */
uniform vec2 uDepth;     /* the projection's z row, for gl_FragDepth */
uniform float uAbs;
uniform float uGain;
uniform vec2 uMarch;     /* how many steps the outer and inner marches may take */
out vec4 outColor;
${ENV}

float smin(float a, float b, float k){
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float smax(float a, float b, float k){ return -smin(-a, -b, k); }

/* one band: a flat hoop of glass lying in the plane whose normal is n, R
   across, 2w tall, 2t thick, corners rounded by r */
float band(vec3 p, vec3 n, float R, float w, float t, float r){
  float a = dot(p, n);
  vec2 q = abs(vec2(length(p - n * a) - R, a)) - vec2(t, w);
  return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

/* The letter at the middle: the site's glass S, the one its old icon showed.
   Same skeleton as tools/mark/outline.mjs (two bowls and the line tangent to
   both) in thousandths of the cap height, thin across the top and bottom and
   thick down the sides. An S is the same letter upside down, so half of it is
   measured and the other half is that half turned round. x is the distance to
   its edge, y half the stroke's width there. */
vec2 halfS(vec2 p){
  const vec2 U = vec2(36.0, 222.0), J = vec2(-90.1, 79.9);
  vec2 v = p - U;
  float t = mod(atan(v.y, v.x) + 0.384, 6.2831853);
  vec2 best;
  if (t <= 4.371) {
    float w = mix(88.0, 122.0, pow(abs(v.x) / max(length(v), 1.0), 1.35));
    best = vec2(abs(length(v) - 190.0) - w, w);
    /* near the cut, the cut is the nearest edge */
    if (t < 1.2) { best.x = max(best.x, dot(v - vec2(0.9272, -0.3746) * 190.0, vec2(-0.3746, -0.9272))); }
  } else {                                       /* past the end of the stroke, which is cut square */
    vec2 r = vec2(0.9272, -0.3746), q = v - r * 190.0;
    vec2 e = vec2(dot(q, vec2(-0.3746, -0.9272)), abs(dot(q, r)) - 116.0);
    best = vec2(length(max(e, vec2(0.0))) + min(max(e.x, e.y), 0.0), 116.0);
  }
  vec2 pj = p - J; float h = clamp(dot(pj, -J) / dot(J, J), 0.0, 1.0), ws = mix(108.0, 118.0, h);
  float ds = length(pj + J * h) - ws;
  return ds < best.x ? vec2(ds, ws) : best;
}
/* it stands upright and turns on the spot, once in nine seconds, and goes
   round with the field when that is dragged. A flat face
   with a wide bevel and deep sides, as it was cut for the icon. */
float sdS(vec3 r){
  /* as big as the hoops allow: its corners sweep a ball of 0.745 and the
     tightest hoop is 0.793 inside, so it is caged and never touches */
  float away = length(r) - 0.76;
  if (away > 0.08) { return away; }
  float a = -uTurn, b = 0.10 * sin(uTw * 0.63 + 1.0);
  r.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * r.xz;
  r.yz = mat2(cos(b), -sin(b), sin(b), cos(b)) * r.yz;
  const float K = 0.00142;
  vec2 p = vec2(r.x / 1.05, r.y) / K;
  vec2 A = halfS(p), B = halfS(-p), s = A.x < B.x ? A : B;
  float in01 = clamp(-s.x / s.y, 0.0, 1.0), dome = 0.115 + 0.045 * smoothstep(0.0, 0.42, in01);
  vec2 e = vec2(s.x * K, abs(r.z) - dome) + 0.012;
  return (length(max(e, vec2(0.0))) + min(max(e.x, e.y), 0.0) - 0.012) * 0.72;
}

/* Three hoops about the letter, which is what an armillary is and what the word
   orrery is doing on this page at all.

   It is hoops rather than a ball because a solid ball of glass is a lens: every
   ray leaves it in much the same direction, so however well it is lit it comes
   out as one flat grey disc. A hoop is thin, the room passes through it nearly
   straight, and the same material runs from blazing to black across a single
   silhouette. The two oblique hoops turn about the axis at a rate that does not
   divide into the rate the whole thing turns at. */
float sdCore(vec3 q){
  float c = cos(uTw), s = sin(uTw);
  vec3 nb = normalize(vec3(0.86 * c, 0.51, 0.86 * s));
  vec3 nc = normalize(vec3(-0.86 * s, -0.51, 0.86 * c));
  /* the main hoop swells and thins twice on the way round, and the wave runs,
     so there is always a fresh edge arriving in the light. Same reason the
     404's ring has a section that twists. */
  float ae = atan(q.z, q.x);
  float we = 0.150 + 0.058 * sin(2.0 * ae - uTw * 3.1);
  float d = band(q, vec3(0.0, 1.0, 0.0), 0.875, we, 0.052, 0.030);
  d = smin(d, band(q, nb, 0.900, 0.104, 0.040, 0.022), 0.05);
  d = smin(d, band(q, nc, 0.900, 0.104, 0.040, 0.022), 0.05);
  return d;
}

/* view space, so one call answers both the march and the normal */
float mapV(vec3 v){ vec3 r = (v - uCoreC) / uCoreR; return min(sdCore(uCoreRot * r), sdS(r)) * uCoreR; }

vec3 nrm(vec3 p){
  vec2 k = vec2(1.0, -1.0);
  float e = 0.0014 * uCoreR;
  return normalize(k.xyy * mapV(p + k.xyy * e) + k.yyx * mapV(p + k.yyx * e) +
                   k.yxy * mapV(p + k.yxy * e) + k.xxx * mapV(p + k.xxx * e));
}

/* the letter's own light, so it stands out from the hoops */
vec3 litS(vec3 n, vec3 rd){
  float lamp = max(dot(n, normalize(vec3(-0.50, 0.62, 0.60))), 0.0);
  return vec3(0.20, 0.215, 0.24) * lamp + 0.9 * pow(lamp, 18.0) + vec3(0.56, 0.59, 0.65) * smoothstep(0.12, 0.75, 1.0 - max(dot(n, -rd), 0.0));
}

/* inside the solid the field is negative, so the sign flips to find the exit */
float marchIn(vec3 ro, vec3 rd){
  float t = 0.02 * uCoreR;
  for (int i = 0; i < 40; i++) {
    if (float(i) >= uMarch.y) { break; }
    float d = -mapV(ro + rd * t);
    if (d < 0.0016 * uCoreR) { break; }
    t += max(d * 0.85, 0.012 * uCoreR);
    if (t > 4.0 * uCoreR) { break; }
  }
  return t;
}

void main(){
  vec2 ndc = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec3 rd = normalize(vec3(ndc.x * uAspect / uFocal, ndc.y / uFocal, -1.0));

  /* nothing outside the bounding sphere is worth a march, which is what keeps
     a full screen pass cheap: only the body pays */
  vec3 oc = -uCoreC;
  float b = dot(oc, rd);
  float h = b * b - (dot(oc, oc) - uCoreR * uCoreR);
  if (h <= 0.0) { discard; }
  h = sqrt(h);
  float t0 = max(-b - h, 0.01), t1 = -b + h;

  /* one pixel, in world units, at the near face: the silhouette is feathered
     over exactly that much or it comes out as a staircase */
  float pw = 2.0 * t0 / (uRes.y * uFocal);

  float t = t0, hit = -1.0, dmin = 1e9, tmin = t0;
  for (int i = 0; i < 120; i++) {
    if (float(i) >= uMarch.x) { break; }
    float d = mapV(vec3(0.0) + rd * t);
    if (d < dmin) { dmin = d; tmin = t; }
    if (d < 0.0012 * uCoreR) { hit = t; break; }
    t += max(d * 0.72, 0.0020 * uCoreR);
    if (t > t1) { break; }
  }
  float cov = 1.0;
  if (hit < 0.0) {
    cov = 1.0 - clamp(dmin / (pw * 1.1), 0.0, 1.0);
    if (cov <= 0.002) { discard; }
    hit = tmin;
  }

  vec3 p = rd * hit;
  vec3 n = nrm(p);
  float f = 0.045 + 0.955 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0);

  float ior = 1.47;
  vec3 rin = refract(rd, n, 1.0 / ior);
  vec3 pin = p + rin * 0.018 * uCoreR;
  float ti = marchIn(pin, rin);
  vec3 pe = pin + rin * ti;
  vec3 ne = -nrm(pe);
  vec3 rout = refract(rin, ne, ior);
  if (dot(rout, rout) < 0.001) { rout = reflect(rin, ne); }
  rout = normalize(rout);

  vec3 sprd = normalize(cross(rout, ne)) * 0.0075;
  vec3 tr = vec3(env(normalize(rout - sprd)), env(rout), env(normalize(rout + sprd)));
  /* Beer's law on the path in object units, so the look does not change with
     how large the body is drawn */
  tr *= exp(-vec3(0.88, 0.80, 0.71) * (ti / uCoreR * uAbs));
  float lum = dot(tr, vec3(0.299, 0.587, 0.114));
  tr = mix(vec3(lum), tr, 0.20) * 2.30;

  vec3 col = mix(tr, vec3(env(reflect(rd, n))), f);
  col += vec3(pow(max(dot(reflect(-LKEY, n), -rd), 0.0), 190.0)) * 1.35;
  col += vec3(smoothstep(0.55, 0.99, n.y)) * 0.07;

  /* the letter is lit for itself as well: a lamp from the front left and a
     bright rim, or it is a dark thing in a bright cage */
  vec3 ro = (p - uCoreC) / uCoreR;
  float isS = step(sdS(ro), sdCore(uCoreRot * ro));
  col += isS * litS(n, rd);
  /* the hoops are glass, so the letter carries on behind them */
  if (isS < 0.5) {
    float ts = 0.0, ds = 1.0;
    for (int i = 0; i < 48; i++) {
      ds = sdS(ro + rd * ts);
      if (ds < 0.003 || ts > 2.2) { break; }
      ts += max(ds, 0.004);
    }
    if (ds < 0.003) {
      vec3 q = ro + rd * ts; vec2 k = vec2(1.0, -1.0); const float e = 0.003;
      vec3 ns = normalize(k.xyy * sdS(q + k.xyy * e) + k.yyx * sdS(q + k.yyx * e) + k.yxy * sdS(q + k.yxy * e) + k.xxx * sdS(q + k.xxx * e));
      col = col * 0.85 + (1.0 - f) * 0.40 * (litS(ns, rd) + env(reflect(rd, ns)) * 0.12 + vec3(0.07, 0.075, 0.085));
    }
  }

  float zc = uDepth.x * p.z + uDepth.y;
  gl_FragDepth = (zc / -p.z) * 0.5 + 0.5;
  outColor = vec4(col * cov * uGain, 1.0);
}`;

/* ---------------- the orbits themselves ----------------
   A hairline round the inner three orbits. Without them the inner system is a
   handful of solids that happen to be in a line; with them it is a mechanism,
   which is the whole difference between a system and a scatter. Drawn as a
   strip expanded in screen space rather than with GL lines, because line width
   above one pixel is not something a browser reliably honours. */
const TRACE_VS = `#version 300 es
precision highp float;
uniform mat4 uProj;
uniform float uCamZ;
uniform vec3 uU;
uniform vec3 uV;
uniform vec3 uO;
uniform float uA;
uniform float uSegs;
uniform vec2 uPx;    /* one device pixel, in clip units */
uniform float uW;    /* half width, in device pixels */
out float vT;
out float vFade;
vec4 at(float th){
  vec3 w = uO + (cos(th) * uU + sin(th) * uV) * uA;
  return uProj * vec4(w.xy, w.z - uCamZ, 1.0);
}
void main(){
  int id = gl_VertexID;
  float seg = float(id >> 1);
  float side = (id & 1) == 0 ? -1.0 : 1.0;
  float k = 6.2831853 / uSegs;
  vec4 c0 = at(seg * k);
  vec4 c1 = at((seg + 1.0) * k);
  vec2 s0 = c0.xy / c0.w, s1 = c1.xy / c1.w;
  vec2 dir = (s1 - s0) / uPx;
  dir = length(dir) > 1e-5 ? normalize(dir) : vec2(1.0, 0.0);
  vec2 nn = vec2(-dir.y, dir.x);
  gl_Position = vec4(c0.xy + nn * uPx * uW * side * c0.w, c0.z, c0.w);
  vT = side;
  /* the near half of an orbit is nearer, so it is brighter, which is the only
     thing that tells you which way round it goes */
  vFade = mix(0.22, 1.0, smoothstep(uCamZ + uA * 0.8, uCamZ - uA * 0.9, c0.w));
}`;

const TRACE_FS = `#version 300 es
precision highp float;
in float vT;
in float vFade;
uniform float uCol;
out vec4 outColor;
void main(){
  float a = 1.0 - vT * vT;
  outColor = vec4(vec3(uCol * vFade * a * a), 1.0);
}`;

const QUAD_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/* Only what is already bright is allowed to bleed, or the glow turns the whole
   field into fog instead of putting a halo on the lit edges. */
const DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uCut;
out vec4 outColor;
void main(){
  vec3 c = texture(uSrc, vUv + vec2(-uTexel.x, -uTexel.y)).rgb
         + texture(uSrc, vUv + vec2( uTexel.x, -uTexel.y)).rgb
         + texture(uSrc, vUv + vec2(-uTexel.x,  uTexel.y)).rgb
         + texture(uSrc, vUv + vec2( uTexel.x,  uTexel.y)).rgb;
  c *= 0.25;
  outColor = vec4(max(c - uCut, 0.0), 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
uniform vec2 uDir;
out vec4 outColor;
void main(){
  vec3 c = texture(uSrc, vUv).rgb * 0.2270270270;
  c += (texture(uSrc, vUv + uDir * 1.3846153846).rgb
     +  texture(uSrc, vUv - uDir * 1.3846153846).rgb) * 0.3162162162;
  c += (texture(uSrc, vUv + uDir * 3.2307692308).rgb
     +  texture(uSrc, vUv - uDir * 3.2307692308).rgb) * 0.0702702703;
  outColor = vec4(c, 1.0);
}`;

const COMP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uNear;
uniform sampler2D uFar;
uniform vec2 uGlow;
out vec4 outColor;
void main(){
  vec3 c = texture(uScene, vUv).rgb;
  /* A halo belongs outside a solid, not inside it. Added flat, both octaves land
     back on any body wider than their own reach: a lit facet three hundred
     pixels across takes its own glow, goes to white and loses the form the
     material just went to the trouble of describing. So both are weighted by how
     bright the pixel already is, which leaves them doing their work against
     black. The wide octave reaches four times as far and is held back hardest;
     the tight one is nearly untouched, because at twenty pixels it is a halo on
     an edge and that is what a halo is for. */
  float sl = dot(c, vec3(0.299, 0.587, 0.114));
  c += texture(uNear, vUv).rgb * uGlow.x / (1.0 + 1.15 * max(sl, 0.0));
  c += texture(uFar,  vUv).rgb * uGlow.y / (1.0 + 2.60 * max(sl, 0.0));
  /* the corners are the far side of the system, so they are allowed to fall
     away: it is the cheapest depth cue there is */
  vec2 d = vUv - 0.5;
  c *= 1.0 - 0.30 * pow(min(1.0, length(d) * 1.42), 2.4);
  c = c / (1.0 + c * 0.26);
  c = pow(max(c, 0.0), vec3(0.88));
  /* a near black gradient bands on any decent screen without this */
  float dth = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.545);
  outColor = vec4(c + (dth - 0.5) / 255.0, 1.0);
}`;

/* ---------------- building the programs ----------------
   Linking these six is the single largest cost before the first frame: 266ms
   on a 1660 SUPER, and it used to be paid on the main thread, inside the
   first frame, with the whole page waiting behind it. Nothing here asks the
   driver a question until it has to. Compile and link are issued for all six
   at once, and with KHR_parallel_shader_compile the driver does the work on
   its own threads while this file reads the list and builds the geometry;
   the first frame is drawn when the driver says it is done, polled once a
   frame, and never blocks on it. Without the extension the same code asks
   for the link status once, at the point it would otherwise have drawn, and
   is no worse off than it was. Uniform locations are looked up only after
   that, because asking for one forces the link to finish. */
function shader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  return s;
}
function program(vsSrc, fsSrc) {
  const vs = shader(gl.VERTEX_SHADER, vsSrc), fs = shader(gl.FRAGMENT_SHADER, fsSrc);
  const p = gl.createProgram();
  gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
  return { p, vs, fs };
}
function uniforms(p, names) {
  const u = {};
  for (const n of names) { u[n] = gl.getUniformLocation(p, n); }
  return u;
}

const builds = [
  program(GLASS_VS, GLASS_FS), program(QUAD_VS, CORE_FS), program(TRACE_VS, TRACE_FS),
  program(QUAD_VS, DOWN_FS), program(QUAD_VS, BLUR_FS), program(QUAD_VS, COMP_FS)
];
const [pGlass, pCore, pTrace, pDown, pBlur, pComp] = builds.map(b => b.p);
let uGlass, uCore, uTrace, uDown, uBlur, uComp;

/* A fence behind the links. Every question put to the GPU process waits for
   it to reach that point in the stream, and the first one after getContext
   waits for the context itself to finish being made, 85 to 150ms on a 1660
   SUPER, held on the main thread. clientWaitSync with no timeout does not
   wait: it answers from a cache the browser keeps up to date in the
   background. So nothing below asks the driver anything until this says the
   stream has been drained, polled once a frame, and the thread stays free
   for the page in the meantime. A driver that never signals is not allowed
   to hold the field forever: sixty frames and it goes ahead regardless. */
const drained = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
function contextUp() {
  return new Promise(res => {
    let n = 0;
    const poll = () => {
      const r = drained ? gl.clientWaitSync(drained, 0, 0) : gl.ALREADY_SIGNALED;
      if (r !== gl.TIMEOUT_EXPIRED || ++n > 60) { if (drained) { gl.deleteSync(drained); } res(); return; }
      requestAnimationFrame(poll);
    };
    poll();
  });
}

/* true once every program has finished linking, whether or not it worked;
   asking about completion is free, asking about success is what waits. The
   extension is looked up at the first poll rather than before the links are
   issued, because getExtension is a round trip too. */
let parallel = null, parallelAsked = false;
function programsDone() {
  if (!parallelAsked) { parallelAsked = true; parallel = gl.getExtension("KHR_parallel_shader_compile"); }
  if (!parallel) { return true; }
  for (const b of builds) {
    if (!gl.getProgramParameter(b.p, parallel.COMPLETION_STATUS_KHR)) { return false; }
  }
  return true;
}
function finishPrograms() {
  for (const b of builds) {
    if (!gl.getProgramParameter(b.p, gl.LINK_STATUS)) {
      for (const sh of [b.vs, b.fs]) {
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(sh)); }
      }
      console.error(gl.getProgramInfoLog(b.p));
      fail("shaders did not build");
    }
    gl.deleteShader(b.vs); gl.deleteShader(b.fs);
  }
  uGlass = uniforms(pGlass, ["uProj", "uCamZ", "uThick", "uDisp", "uAbs",
                             "uKind", "uNP", "uPl[0]", "uGeo", "uBounce"]);
  uCore = uniforms(pCore, ["uRes", "uFocal", "uAspect", "uCoreC", "uCoreR",
                           "uCoreRot", "uTw", "uTurn", "uDepth", "uAbs", "uGain", "uMarch"]);
  uTrace = uniforms(pTrace, ["uProj", "uCamZ", "uU", "uV", "uO", "uA",
                             "uSegs", "uPx", "uW", "uCol"]);
  uDown = uniforms(pDown, ["uSrc", "uTexel", "uCut"]);
  uBlur = uniforms(pBlur, ["uSrc", "uDir"]);
  uComp = uniforms(pComp, ["uScene", "uNear", "uFar", "uGlow"]);
}

/* ---------------- the list, once the document has it ---------------- */
await domReady;
await contextUp();
const labelHost = document.getElementById("orrLabels");
const input = document.getElementById("orrQ");
const countEl = document.getElementById("orrCount");
const hintEl = document.querySelector(".orr-hint");
const findEl = document.getElementById("orrFind");
const listBtn = document.getElementById("orrListBtn");

let data = fromDom();
if (!data.length) {
  /* a page that did not get the generated list still works, at the cost of one
     request to the site's own index */
  try { data = await fetch("/search.json").then(r => r.json()); } catch (e) { data = []; }
}
if (!data.length) { fail("nothing to draw"); }

/* ---------------- the system ----------------
   Seven orbits. `w` is how many bodies the orbit wants relative to the others,
   so the counts follow whatever the site's index happens to hold that day;
   for the ninety three it holds now they come out 6, 4, 11, 13, 17, 20, 22.
   `a` is the radius, `s` the size of a body on it, `inc` the inclination of
   its plane, `jit` how far an individual body is allowed to stray from that
   plane, and `trace` how bright its hairline is, zero for none. */
const CORE_R = 5.2;
/* The centre isn't one of the orbiting bodies, so it gets its own screen
   projection (computed in place()) and its own branch in pick(). It's the
   one thing on the field that was never a match and never went away, and
   what it points at is the thing the whole field is: every page here, open
   at once, in windows. It used to point at the About page, which is still
   two clicks away in the nav and was never worth the middle of the system. */
const coreItem = {
  title: "SayerOS", tag: "system", url: "/sayer/", short: "Every page, open at once, in windows",
  sx: 0, sy: 0, spx: 0, z: 0, vis: false, front: -1, lift: 0, hov: 0
};
const CAMD = 34;
const KEP = 3.4;      /* period follows a to the three halves, as it should */

const RINGS = [
  { w: 6,  a: 10.4, s: 1.82, inc: 0.000, node: 0.0, jit: 0.000, trace: 0.115, gain: 1.16 },
  { w: 4,  a: 12.9, s: 1.30, inc: 0.055, node: 1.9, jit: 0.015, trace: 0.082, gain: 1.10 },
  { w: 8,  a: 15.6, s: 0.95, inc: 0.105, node: 3.7, jit: 0.035, trace: 0.050, gain: 1.04 },
  { w: 12, a: 17.6, s: 0.70, inc: 0.190, node: 5.6, jit: 0.075, trace: 0.022, gain: 0.98 },
  { w: 17, a: 19.3, s: 0.52, inc: 0.400, node: 1.1, jit: 0.180, trace: 0,     gain: 0.94 },
  { w: 21, a: 20.9, s: 0.40, inc: 0.550, node: 2.9, jit: 0.240, trace: 0,     gain: 0.90 },
  { w: 25, a: 22.4, s: 0.30, inc: 0.720, node: 4.8, jit: 0.300, trace: 0,     gain: 0.86 }
];

/* Which silhouettes each orbit draws from, and in what order. An orbit's
   bodies are dealt round its list in turn rather than drawn from it at
   random, so two neighbours on the same orbit never share a form, and each
   list is one family, so an orbit still reads as one kind of thing: the six
   featured pieces are the showpieces with the most to refract, the site's
   own pages are the chamfered stones, the games are the polyhedra, the
   prisms and the gems, and the tools are the turned and ringed shapes, which
   are the ones that still read at the size the outer orbits draw them. No
   plain spheres: a grey ball at this size reads as a planet, and this is not
   that. */
const POOL = [
  [20, 2, 30, 12, 4, 0],
  [14, 11, 13, 15],
  [0, 31, 2, 22, 1, 21, 11, 3, 12],
  [16, 18, 20, 17, 19, 14, 23, 22, 29, 15, 21],
  [5, 24, 29, 27, 7, 8, 25, 13, 23, 1, 9, 26],
  [9, 8, 28, 25, 24, 29, 7, 27, 26, 5, 20, 2],
  [7, 6, 8, 9, 5, 28, 24, 25, 26, 27, 1, 0, 2]
];

/* a small deterministic generator, so every body's size, phase, spin axis and
   shape come out the same on every load */
function seed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 16777619); }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Order decides which orbit a thing lands on: the six featured things
   innermost and largest, then the site's own pages, then the games, then the
   tools. So where a body sits tells you what kind of thing it is. */
const featured = data.filter(d => (d.pin || 99) < 90).sort((a, b) => a.pin - b.pin);
const rest = data.filter(d => (d.pin || 99) >= 90);
const order = featured
  .concat(rest.filter(d => d.kind === "site"))
  .concat(rest.filter(d => d.kind === "games"))
  .concat(rest.filter(d => d.kind !== "site" && d.kind !== "games"));

const N = order.length;
const totW = RINGS.reduce((s, r) => s + r.w, 0);
const counts = RINGS.map(r => Math.max(1, Math.round(r.w / totW * N)));
/* the rounding has to be paid for somewhere, and the outer orbits are the ones
   with room for one more */
let short = N - counts.reduce((s, c) => s + c, 0);
for (let g = 0; short !== 0 && g < 200; g++) {
  const i = short > 0 ? RINGS.length - 1 - (g % 3) : RINGS.length - 1 - (g % 3);
  if (short > 0) { counts[i]++; short--; }
  else if (counts[i] > 1) { counts[i]--; short++; }
}

const items = [];
let cursor = 0;
for (let k = 0; k < RINGS.length; k++) {
  const ring = RINGS[k];
  const n = Math.min(counts[k], N - cursor);
  const axis = [Math.cos(ring.node), 0, Math.sin(ring.node)];
  ring.u = vturn([1, 0, 0], axis, ring.inc);
  ring.v = vturn([0, 0, 1], axis, ring.inc);
  for (let j = 0; j < n; j++) {
    const it = order[cursor++];
    const rnd = seed(it.url);
    const pool = POOL[k];
    /* dealt round the list from a start the orbit picks for itself; the one
       place two neighbours could still match is where the ring closes, and
       there the last body takes the form after the one it would have had */
    let si = (j + k * 5) % pool.length;
    if (j === n - 1 && n > 1 && si === (k * 5) % pool.length) { si = (si + 1) % pool.length; }
    const shape = pool[si];
    /* one draw of the generator, so every body keeps the size, phase and spin
       its address always gave it */
    rnd();
    /* an individual body strays from its orbit's plane, and its radius with
       it, so the outer orbits shear apart instead of turning as one piece */
    const inc = ring.inc + (rnd() * 2 - 1) * ring.jit;
    const node = ring.node + (rnd() * 2 - 1) * ring.jit * 2.4;
    const ax = [Math.cos(node), 0, Math.sin(node)];
    const a = ring.a * (1 + (rnd() * 2 - 1) * ring.jit * 0.55);
    const sp = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1];
    const spl = vlen(sp) || 1;
    items.push({
      ...it,
      ring: k, shape,
      u: vturn([1, 0, 0], ax, inc),
      v: vturn([0, 0, 1], ax, inc),
      a,
      omega: KEP / Math.pow(a, 1.5),
      phase: (j / n) * Math.PI * 2 + k * 1.31,
      size: ring.s * (0.90 + rnd() * 0.22) * SHAPES[shape].bulk,
      /* how much of a narrow screen's size boost this one takes. The boost is
         there so the outermost specks stay legible on a phone; the innermost
         bodies are already the largest things on the screen and taking it too
         is what closes the band around the centre up. */
      bw: k / (RINGS.length - 1),
      gain: ring.gain,
      spinAxis: [sp[0] / spl, sp[1] / spl, sp[2] / spl],
      spinRate: (0.10 + rnd() * 0.22) * (rnd() < 0.5 ? -1 : 1),
      ease: 7.5 + rnd() * 5,
      lift: 0, dimv: 0, hov: 0, exact: 0,
      sx: 0, sy: 0, spx: 0, z: 0, vis: false, score: 0, hit: true, front: -1
    });
  }
}
const A_MAX = RINGS[RINGS.length - 1].a;

/* sorted by silhouette, so each one's instances are a contiguous run and its
   draw is a single call into a slice of one buffer */
items.sort((a, b) => a.shape - b.shape);
items.forEach((it, i) => { it.slot = i; });

/* ---------------- buffers ---------------- */
const packs = [];
let geoBuf = null;
{
  const pos = [], nrm = [];
  for (let s = 0; s < SHAPES.length; s++) {
    const mine = items.filter(it => it.shape === s);
    if (!mine.length) { packs.push(null); continue; }
    const g = SHAPES[s].make();
    let maxR = 0;
    for (let i = 0; i < g.p.length; i += 3) {
      const r = Math.hypot(g.p[i], g.p[i + 1], g.p[i + 2]);
      if (r > maxR) { maxR = r; }
    }
    const inv = 1 / (maxR || 1);
    const start = pos.length / 3;
    const own = [];
    for (let i = 0; i < g.p.length; i++) { own.push(g.p[i] * inv); }
    for (const v of own) { pos.push(v); }
    for (let i = 0; i < g.n.length; i++) { nrm.push(g.n[i]); }
    /* the analytic form in the same space the vertices just landed in: every
       length in it is one of the generator's own, divided by the same number */
    const sd = SHAPES[s].solid;
    const geo = [(sd.x || 0) * inv, (sd.y || 0) * inv, sd.z || 0, (sd.w || 0) * inv];
    let planes = [];
    if (sd.k === 0) { planes = planesOf(own); }
    else if (sd.k === 9) {
      /* the first solid's planes, then the second's, and the split index,
         handed on in z, is where the shader stops reading one and starts
         the other */
      const a = planesOf(own.slice(0, g.split)), b = planesOf(own.slice(g.split));
      planes = a.concat(b);
      geo[2] = a.length;
    }
    if (planes.length > MAX_PLANES) { fail("too many faces"); }
    const flat = new Float32Array(Math.max(4, planes.length * 4));
    planes.forEach((p, i) => { flat.set(p, i * 4); });
    packs.push({
      start, count: g.p.length / 3,
      first: mine[0].slot, instances: mine.length, thick: SHAPES[s].thick,
      kind: sd.k, np: planes.length, planes: flat, geo
    });
  }
  const geo = new Float32Array(pos.length * 2);
  for (let i = 0, v = 0; i < pos.length; i += 3, v += 6) {
    geo[v] = pos[i]; geo[v + 1] = pos[i + 1]; geo[v + 2] = pos[i + 2];
    geo[v + 3] = nrm[i]; geo[v + 4] = nrm[i + 1]; geo[v + 5] = nrm[i + 2];
  }
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, geo, gl.STATIC_DRAW);
  geoBuf = buf;
}

/* centre, scale, orientation, brightness, and how much of its real exit face */
const STRIDE = 10;
const inst = new Float32Array(items.length * STRIDE);
const instBuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);

/* One vertex array per silhouette, with the instance attributes already
   pointed at that silhouette's run. WebGL2 has no base instance, so the
   alternative is re-pointing three attributes before every draw, every frame. */
for (const pk of packs) {
  if (!pk) { continue; }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, geoBuf);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  const base = pk.first * STRIDE * 4;
  const st = STRIDE * 4;
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, st, base);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, st, base + 16);
  gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, st, base + 32);
  gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 1, gl.FLOAT, false, st, base + 36);
  gl.vertexAttribDivisor(2, 1); gl.vertexAttribDivisor(3, 1);
  gl.vertexAttribDivisor(4, 1); gl.vertexAttribDivisor(5, 1);
  pk.vao = vao;
}
gl.bindVertexArray(null);

const emptyVao = gl.createVertexArray();

/* ---------------- what the machine looks like ----------------
   This block sits after the geometry on purpose. Every call in it is a
   question to the GPU process, and the first question asked after the
   context is created waits for that context to finish being set up, 100ms
   on a 1660 SUPER with the GPU process already warm. Asked straight after
   getContext, as it used to be, that was 100ms of the main thread held for
   nothing; asked here, after the list has been read and eleven shapes
   generated, the answer is usually already waiting.

   Every pixel of the scene pass is a refraction solved in the fragment, so a
   frame costs very close to its own pixel count: measured on the software
   rasteriser, cutting the canvas by 7.1x cut the frame by 6.1x. That makes the
   opening guess at resolution the one decision that matters on a weak device,
   and it has to be made before the first frame, because the device that starts
   too high is exactly the one that cannot afford the frames it would take to
   find out. Only the cases with real evidence start careful; a plain desktop
   opens where it always did, and the meter corrects either way within about a
   frame. */
const dbgInfo = gl.getExtension("WEBGL_debug_renderer_info");
const rendName = String((dbgInfo && gl.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL)) ||
                        gl.getParameter(gl.RENDERER) || "");
const softGl = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(rendName);
const coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
const devMem = navigator.deviceMemory || 0;
const devCpu = navigator.hardwareConcurrency || 0;
const tiny = (devMem > 0 && devMem <= 2) || (devCpu > 0 && devCpu <= 2);

/* Half float targets are what let a highlight sit above 1.0 long enough to
   bleed into the glow. Without the extension the chain still runs, on eight
   bit targets, and the glow is simply softer. A machine at the bottom of the
   range takes that softer glow on purpose: the scene target is the largest
   surface in the frame and half float is twice the bandwidth to fill it. */
const HDR = !softGl && !tiny &&
            !!(gl.getExtension("EXT_color_buffer_float") ||
               gl.getExtension("EXT_color_buffer_half_float"));

/* ---------------- render targets ---------------- */
const FMT = HDR ? gl.RGBA16F : gl.RGBA8;
const TYPE = HDR ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

function makeTarget(depth) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const t = { tex, fbo, w: 0, h: 0, rb: null };
  if (depth) { t.rb = gl.createRenderbuffer(); }
  return t;
}
function sizeTarget(t, w, h) {
  if (t.w === w && t.h === h) { return; }
  t.w = w; t.h = h;
  gl.bindTexture(gl.TEXTURE_2D, t.tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, FMT, w, h, 0, gl.RGBA, TYPE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
  if (t.rb) {
    gl.bindRenderbuffer(gl.RENDERBUFFER, t.rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.rb);
  }
}
const tScene = makeTarget(true);
const tNearA = makeTarget(false), tNearB = makeTarget(false);
const tFarA = makeTarget(false), tFarB = makeTarget(false);

/* ---------------- matching ----------------
   The same three tiers the palette uses: the title starts with what you typed,
   a word in it starts with it, or the letters appear in order with a penalty
   for the gaps. Anything else and "e" would rank every long description. */
/* The palette shows eight rows, so its weakest tier never surfaces. The field
   shows every match at once, and at that width a subsequence found across a
   whole description is noise: "cipher" would light up Chess and Connect Four.
   Anything below this floor is a match only in the sense that the letters
   happen to appear in order somewhere, so it is not one. */
const FLOOR = 140;

function score(q, text, weight) {
  if (!q || !text) { return 0; }
  const t = text.toLowerCase(), i = t.indexOf(q);
  if (i === 0) { return 1000 * weight; }
  if (i > 0) { return (t[i - 1] === " " || t[i - 1] === "-" ? 700 : 380) * weight - i; }
  let qi = 0, gap = 0, last = -1, hit = 0;
  for (let k = 0; k < t.length && qi < q.length; k++) {
    if (t[k] === q[qi]) {
      if (last >= 0) { gap += k - last - 1; }
      last = k; qi++; hit++;
    }
  }
  if (qi < q.length) { return -1; }
  return Math.max(1, (220 - gap * 4) * weight - hit);
}

const FRONT_MAX = 16;      /* how many matches are pulled out to the front */
let query = "";
let matched = 0;
let frontCount = 0;

function applyQuery() {
  const q = query.trim().toLowerCase();
  const hits = [];
  for (const it of items) {
    if (!q) { it.score = 0; it.hit = true; it.front = -1; continue; }
    const s = Math.max(
      score(q, it.title, 3),
      score(q, it.tags.join(" "), 1.2),
      score(q, it.desc, 0.6)
    );
    it.score = s;
    it.hit = s >= FLOOR;
    it.front = -1;
    if (it.hit) { hits.push(it); }
  }
  if (q) {
    hits.sort((a, b) => b.score - a.score || a.title.length - b.title.length);
    hits.slice(0, FRONT_MAX).forEach((it, i) => { it.front = i; });
  }
  matched = q ? hits.length : items.length;
  /* the hint that teaches esc-to-clear is gone by the time a filter can fail,
     since it is hidden on the first keystroke along with the rest of the
     drag/point instructions it shares a line with, so the one moment that
     needs a way out gets its own, right where the eye already is */
  countEl.textContent = !q ? String(items.length)
    : matched === 0 ? `0 of ${items.length} · esc to clear`
    : `${matched} of ${items.length}`;
  frontCount = Math.min(matched, FRONT_MAX);
  wake();
}

/* ---------------- labels ---------------- */
const LABELS = 12;
const labels = [];
for (let i = 0; i < LABELS; i++) {
  const el = document.createElement("div");
  el.className = "orr-lab";
  el.innerHTML = "<b></b><i></i><span></span>";
  labelHost.appendChild(el);
  labels.push({ el, b: el.querySelector("b"), i: el.querySelector("i"), s: el.querySelector("span"),
                item: null, sub: "", w: 0, h: 0, lead: false });
}

/* ---------------- state ---------------- */
let yaw = 0.42, elev = 0.30, yawV = 0, elevV = 0;
let restElev = 0.30;
let clock = 34, drift = 1, filt = 0;
/* the system is already turning when the page arrives, and the camera settles
   into place rather than flying in: this is the whole of the entrance */
let arrive = 0;
let hover = null, held = null;
let dragging = false, moved = 0, downT = 0, lastX = 0, lastY = 0, pid = -1;
let lastAct = now();
let running = false, raf = 0, prev = 0;
let W = 1, H = 1, PW = 1, PH = 1, halfH = 1, focal = 1, aspect = 1;
let fit = 1, rimK = 1, sizeBoost = 1, narrow = 0;
let originX = 0, originY = 0;
let camD = CAMD;
/* rendering above the display's own resolution is what keeps a 350 pixel
   silhouette from showing a staircase: the browser's own downsample is the
   cheapest antialiasing available to an offscreen target */
const dprNative = window.devicePixelRatio || 1;
/* the most this machine will ever be asked for, whatever rung it settles on */
const dprCeil = VAR.has("dpr15") ? Math.min(dprNative <= 1.25 ? 2 : Math.min(dprNative, 1.75), 1.5)
  : dprNative <= 1.25 ? 2 : Math.min(dprNative, 1.75);
/* ---------------- how much of itself the scene draws ----------------
   One frame of GPU time, measured on a 1660 SUPER at 3200x2000 with timer
   queries: the centre's raymarch 2.04ms, all ninety three bodies 1.35ms, the
   composite 0.39ms, the glow 0.30ms, the hairlines 0.01ms. Two things follow.
   Nearly all of it is fill, so resolution moves everything at once and no other
   lever is close: shortening the march from 120 steps to 28 saves 23%, because
   sphere tracing already leaves early, and the whole material is worth 40% of a
   third of the frame.
   But resolution is also the most visible thing on the page. So it is the wrong
   thing to sell first, however well it sells. This ladder holds the display's
   own resolution for three rungs and sells the material instead, and only goes
   soft when there is nothing else left to sell. The version before it had the
   soft rung and nothing else, which is how a laptop that could have drawn
   1920x1080 sharp ended up at 960x540 being told that was its best. */
const LEVELS = [
  { dpr: 2.00, march: [120, 34], exact: 1, disp: 1, glow: [0.54, 0.80] },
  { dpr: 1.40, march: [120, 34], exact: 1, disp: 1, glow: [0.54, 0.80] },
  { dpr: 1.00, march: [96, 28],  exact: 1, disp: 1, glow: [0.54, 0.80] },
  { dpr: 1.00, march: [64, 20],  exact: 1, disp: 0, glow: [0.54, 0.00] },
  { dpr: 1.00, march: [40, 14],  exact: 0, disp: 0, glow: [0.54, 0.00] },
  { dpr: 0.85, march: [40, 14],  exact: 0, disp: 0, glow: [0.40, 0.00] },
  { dpr: 0.70, march: [32, 12],  exact: 0, disp: 0, glow: [0.00, 0.00] },
  { dpr: 0.55, march: [28, 10],  exact: 0, disp: 0, glow: [0.00, 0.00] }
];
/* the preview variants trim the top rungs and nothing below them: fewer
   march steps, one glow octave, no dispersion. None of these is on the
   homepage; see the note on VAR at the top. */
for (const L of LEVELS.slice(0, 3)) {
  if (VAR.has("march")) { L.march = [Math.min(L.march[0], 72), Math.min(L.march[1], 24)]; }
  if (VAR.has("glow1")) { L.glow = [L.glow[0], 0]; }
  if (VAR.has("nodisp")) { L.disp = 0; }
}
/* what each rung costs relative to the top one, so that the rung which fits a
   measured frame can be chosen outright instead of stepped towards */
const MATC = [1.00, 1.00, 0.97, 0.85, 0.75, 0.70, 0.62, 0.60];
/* What a frame is allowed to cost at each rung, which is deliberately not one
   number. The rungs are not worth the same: giving up the display's own
   resolution is the most visible thing this ladder can do, so the three that
   hold it are allowed to run slower before they are given up. Thirty five
   frames a second on a background that drifts is worth more than sixty on a
   soft one, and a single budget cannot say so. It sent a laptop with headroom
   to spare to 0.85 and sixty, when it could have had the whole panel at
   thirty six. */
const BUDGET = [1 / 55, 1 / 55, 1 / 34, 1 / 34, 1 / 34, 1 / 45, 1 / 45, 1 / 45];
const dprOf = (i) => Math.min(dprCeil, LEVELS[i].dpr);
const costOf = (i) => dprOf(i) * dprOf(i) * MATC[i];

/* where a machine opens, before it has drawn anything to be judged on */
const tierLevel = softGl ? 6 : tiny ? 5 : coarse ? 3 : 0;
/* The opening frames are drawn at a middle rung, because nothing can react to a
   frame until it has been drawn and on a weak machine the first full size frame
   is the worst one there will ever be: four and a half seconds, measured. They
   land under the canvas fade, which runs for 1.1s from the first frame, so on a
   machine that can afford the top rung there is nothing to see. */
const PROBE_LEVEL = 4;
const PROBE_N = 3;
let probing = tierLevel < PROBE_LEVEL;
let probeMin = 1e9;
let level = probing ? PROBE_LEVEL : tierLevel;
/* the best rung already proved too slow: nothing above it is offered twice, so
   the ladder cannot trade frames up and down forever */
let bestLevel = 0;
let seen = 0, samples = 0, accT = 0, minDt = 1, good = 0, badRun = 0;

let dprCap = dprOf(level);
let glowNear = LEVELS[level].glow[0], glowFar = LEVELS[level].glow[1];
let matExact = !!LEVELS[level].exact;   /* solve the real exit face, or stand a sphere in */
let matDisp = !!LEVELS[level].disp;     /* split the exit ray per channel */
let marchOut = LEVELS[level].march[0], marchIn2 = LEVELS[level].march[1];

/* the projected radius, in css pixels, either side of which a body takes its
   exit face from the solid itself or from the bounding sphere */
const EXACT_LO = VAR.has("exact") ? 22 : 13, EXACT_HI = VAR.has("exact") ? 40 : 24;

const FOV = 40 * Math.PI / 180;
const proj = new Float32Array(16);
const coreRot = new Float32Array(9);
const TRACE_SEGS = 180;

function now() { return window.performance ? performance.now() : Date.now(); }

function smooth(a, b, t) {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

/* ---------------- how far out each orbit sits ----------------
   The outer orbits have to come in, on a phone because they would otherwise be
   off the sides entirely, and everywhere because the near half of a wide orbit
   swings below the bottom of the frame. Pulling every radius in by the same
   factor takes the gaps out of the inner band as well, where there was no room
   to spare and the bodies are largest, and that is what makes a phone read as
   crowded. So the squeeze is put where the room is short: none of it at the
   inner edge, all of it at the rim. */
function boostOf(it) { return 1 + (sizeBoost - 1) * it.bw; }

function radial(a) {
  const u = Math.min(1, Math.max(0, (a - CORE_R) / (A_MAX - CORE_R)));
  const k = rimK + (1 - rimK) * Math.pow(1 - u, 1.6);
  return (CORE_R + (a - CORE_R) * k) * fit;
}

/* How far down the frame a body's centre may reach, in clip units, and the
   projected radius at which it starts to matter. A speck leaving the bottom of
   the picture reads as a field that carries on past the frame, which is the
   right reading. A solid thirty pixels across leaving it reads as a crop, and it
   is on screen long enough for a still to catch it there. So the fit holds the
   bodies that are large where they cross and lets the small ones go. */
const LOW = -0.98;
const CROP_PX = 15;
/* how flat an orbit may be pressed. Below this it stops reading as a shell and
   the outer bodies collapse into a band, which is a worse picture than the one
   this is fixing, so past here the frame does not get the rest of what it asks
   for and a body is allowed out of the bottom now and then. */
const VSQ_MIN = 0.45;
const RIM_STEPS = 72;

/* Two separate things push a body out of the bottom of the frame, so there are
   two numbers and each is fixed by the one it belongs to.

   The camera looks down on the system, so the near half of even a flat orbit is
   thrown downward, and the wider the orbit the further down it goes. That is
   settled by the radius, which is what rimK is.

   On top of that an outer orbit is steeply inclined, and a body on the low part
   of one hangs a long way under the plane. No radius fixes that: pulling the
   orbit in brings the body nearer the camera, where it grows as fast as it
   rises. That is settled by flattening the shell, per orbit, so the orbits that
   are already flat keep their full height and only the ones that overflow give
   any up. On a tall screen nothing overflows and nothing is flattened.

   Both fall out of the same arithmetic: a body's height and depth are linear in
   the cosine and sine of its phase, so a whole pass is a walk round one circle,
   and yaw is taken at its worst because the camera drifts through all of it. */
const vsq = RINGS.map(() => 1);

function fitFrame() {
  const base = 1 - narrow * 0.30;
  const cp = Math.cos(restElev), sp = Math.sin(restElev);
  const gy = focal * cp + LOW * sp;
  const gq = focal * sp - LOW * cp;
  const room = originY * focal - LOW * CAMD;
  const pxK = focal * H * 0.5;

  /* the flat case: one radius answers it for every orbit at once */
  const lim = room / gq;
  const nearest = Math.max(1, CAMD - lim * cp);
  let k = base;
  for (const it of items) {
    const u = Math.min(1, Math.max(0, (it.a - CORE_R) / (A_MAX - CORE_R)));
    const g = Math.pow(1 - u, 1.6);
    if (g > 0.995 || it.a <= CORE_R) { continue; }
    if (it.size * fit * boostOf(it) * pxK / nearest < CROP_PX) { continue; }
    const aa = Math.min(it.a, A_MAX);
    const need = ((lim / fit - CORE_R) / (aa - CORE_R) - g) / (1 - g);
    if (need < k) { k = need; }
  }
  rimK = Math.max(0.55, Math.min(base, k));

  /* what is left over is the height a body owes to its own inclination */
  for (let r = 0; r < vsq.length; r++) { vsq[r] = 1; }
  for (const it of items) {
    const aEff = radial(it.a);
    const rad = it.size * fit * boostOf(it);
    for (let i = 0; i < RIM_STEPS; i++) {
      const th = i / RIM_STEPS * Math.PI * 2;
      const c = Math.cos(th), s = Math.sin(th);
      const p = it.u[1] * c + it.v[1] * s;
      if (p > -1e-4) { continue; }
      const q = Math.hypot(it.u[0] * c + it.v[0] * s, it.u[2] * c + it.v[2] * s);
      const dep = Math.max(1, CAMD - aEff * q * cp);
      if (rad * pxK / dep < CROP_PX) { continue; }
      const z = aEff * q * gq - room;
      if (z >= 0) { continue; }
      const v = Math.max(VSQ_MIN, z / (aEff * p * gy));
      if (v < vsq[it.ring]) { vsq[it.ring] = v; }
    }
  }
  /* an inner orbit never stands up taller than the one outside it */
  for (let r = vsq.length - 2; r >= 0; r--) { vsq[r] = Math.max(vsq[r], vsq[r + 1]); }
}

/* ---------------- layout ----------------
   The field is the page, so there is no column to lay it out against. What the
   viewport decides is how large the central body reads, how far the outer orbits
   reach, and how much larger than life the smallest bodies are drawn. */
function layout() {
  /* The viewport is the fallback, not one pixel. A canvas that is display:none
     measures zero, and a zero that becomes a one is a drawing buffer one pixel
     across stretched over the whole window by the compositor, which is a flat
     grey sheet and not an error anything reports. */
  W = cv.clientWidth || window.innerWidth || 1;
  H = cv.clientHeight || window.innerHeight || 1;
  PW = Math.max(1, Math.round(W * dprCap));
  PH = Math.max(1, Math.round(H * dprCap));
  if (cv.width !== PW || cv.height !== PH) { cv.width = PW; cv.height = PH; }

  aspect = W / H;
  focal = 1 / Math.tan(FOV / 2);
  halfH = CAMD * Math.tan(FOV / 2);

  const near = 0.1, far = 260;
  proj.fill(0);
  proj[0] = focal / aspect; proj[5] = focal;
  proj[10] = (far + near) / (near - far); proj[11] = -1;
  proj[14] = 2 * far * near / (near - far);

  /* how big the central body is, in pixels, and everything else follows it */
  const coreTarget = Math.min(H * 0.196, W * 0.222);
  fit = coreTarget * CAMD / (CORE_R * focal * (H * 0.5));

  narrow = 1 - smooth(560, 1180, Math.min(W, H * 1.7));
  sizeBoost = 1 + narrow * 0.46;
  restElev = 0.335 + narrow * 0.14;

  /* the system sits a little right of centre and a little high, which leaves
     the quiet corner for the words */
  const ax = W >= 900 ? 0.525 : 0.50;
  const ay = W >= 900 ? 0.425 : 0.395;
  originX = (ax - 0.5) * 2 * halfH * aspect;
  originY = (0.5 - ay) * 2 * halfH;

  fitFrame();
  measureLabelTop();

  /* Which bodies solve their real exit face. It is settled per body from the
     size that body reads at, not per frame from the size it happens to be, so
     nothing changes material as it comes round. Below the floor a facet is
     about a pixel across and the sphere is both cheaper and steadier; above the
     ceiling the difference between a real facet and a sphere is the difference
     between glass and a dark stone. */
  for (const it of items) {
    const px = it.size * fit * boostOf(it) * focal / CAMD * (H * 0.5);
    /* the exit face is the whole of the fragment's expense: a flat faced solid
       walks up to twenty planes for it, and twice over where the first exit is
       past the critical angle */
    it.exact = matExact ? smooth(EXACT_LO, EXACT_HI, px) : 0;
  }

  const q = Math.max(1, Math.round(PW / 4)), qh = Math.max(1, Math.round(PH / 4));
  const e = Math.max(1, Math.round(PW / 16)), eh = Math.max(1, Math.round(PH / 16));
  sizeTarget(tScene, PW, PH);
  sizeTarget(tNearA, q, qh); sizeTarget(tNearB, q, qh);
  sizeTarget(tFarA, e, eh); sizeTarget(tFarB, e, eh);
}

/* ---------------- motion ---------------- */
function step(dt, t) {
  /* Left alone it glides to a stop and the loop shuts down, driven off wall
     clock so a slow machine parks at the same moment a fast one does. */
  const idle = (t - lastAct) / 1000;
  if (idle < 22) {
    drift += (1 - drift) * Math.min(1, dt * 5);
  } else {
    const f = Math.min(1, (idle - 22) / 5);
    drift = Math.min(drift, 1 - f * f * (3 - 2 * f));
  }

  clock += dt * drift;
  if (arrive < 1) { arrive = Math.min(1, arrive + dt / 2.1); }
  filt += ((query ? 1 : 0) - filt) * (1 - Math.exp(-6.5 * dt));

  yawV *= Math.exp(-2.1 * dt);
  elevV *= Math.exp(-2.4 * dt);
  yaw += (yawV + 0.012 * drift) * dt;
  elev += elevV * dt;
  elev = Math.max(0.02, Math.min(0.92, elev));
  /* The elevation is the visitor's to set. This used to be pulled back in
     proportion to drift, which is at its strongest while they are still using
     it, so a vertical drag sagged back the moment it was let go and the field
     read as though it only turned sideways. It holds where it is put now, and
     eases back to the composed angle only once it has been left alone. */
  const settleBack = Math.min(1, Math.max(0, (idle - 6) / 6));
  if (!dragging) { elev += (restElev - elev) * Math.min(1, dt * 0.30) * settleBack; }

  for (const it of items) {
    const wantLift = it.front >= 0 ? 1 : 0;
    const wantDim = query ? (it.hit ? 0 : 1) : 0;
    const wantHov = it === hover || it === held ? 1 : 0;
    const k = 1 - Math.exp(-it.ease * dt);
    it.lift += (wantLift - it.lift) * k;
    it.dimv += (wantDim - it.dimv) * k;
    it.hov += (wantHov - it.hov) * Math.min(1, dt * 14);
  }
  const wantCoreHov = coreItem === hover || coreItem === held ? 1 : 0;
  coreItem.hov += (wantCoreHov - coreItem.hov) * Math.min(1, dt * 14);
}

/* the pose everything lands on when motion is off or the loop has parked */
function settle() {
  filt = query ? 1 : 0;
  for (const it of items) {
    it.lift = it.front >= 0 ? 1 : 0;
    it.dimv = query ? (it.hit ? 0 : 1) : 0;
    it.hov = it === hover || it === held ? 1 : 0;
  }
  coreItem.hov = coreItem === hover || coreItem === held ? 1 : 0;
}

function atRest() {
  if (drift > 0 || arrive < 1) { return false; }
  if (Math.abs(filt - (query ? 1 : 0)) > 0.004) { return false; }
  if (Math.abs(yawV) > 0.004 || Math.abs(elevV) > 0.004) { return false; }
  for (const it of items) {
    const wl = it.front >= 0 ? 1 : 0;
    const wd = query ? (it.hit ? 0 : 1) : 0;
    const wh = it === hover || it === held ? 1 : 0;
    if (Math.abs(it.lift - wl) > 0.003 || Math.abs(it.dimv - wd) > 0.003 ||
        Math.abs(it.hov - wh) > 0.01) { return false; }
  }
  const wch = coreItem === hover || coreItem === held ? 1 : 0;
  if (Math.abs(coreItem.hov - wch) > 0.01) { return false; }
  return true;
}

/* ---------------- placing ---------------- */
let elevView = 0.30;

/* the camera arrives a little further out and a little higher, and comes down
   to its resting angle over two seconds. No swoop, no reveal, just a settle. */
function camera() {
  const e = 1 - Math.pow(1 - arrive, 3);
  elevView = elev + (1 - e) * 0.13;
  camD = CAMD * (1 + (1 - e) * 0.115);
}

function place() {
  camera();
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(elevView), sp = Math.sin(elevView);
  /* one match comes forward large and alone; a dozen ring up in front */
  const liftSize = (1.05 + 1.55 / Math.max(1, frontCount)) * fit * sizeBoost;
  const liftZ = camD - (13.5 + 4.5 * Math.min(1, frontCount / 8)) * Math.max(0.55, fit);
  const liftK = (camD - liftZ) / camD;
  const rim = radial(A_MAX);
  const dNear = camD - rim * 0.92;
  const dFar = camD + rim * 1.02;

  for (const it of items) {
    /* the orbit: a circle in its own inclined plane, turning at the rate its
       radius says it should */
    const th = it.phase + clock * it.omega;
    const ct = Math.cos(th), st = Math.sin(th);
    const aEff = radial(it.a);
    const ox = (it.u[0] * ct + it.v[0] * st) * aEff;
    const oy = (it.u[1] * ct + it.v[1] * st) * aEff * vsq[it.ring];
    const oz = (it.u[2] * ct + it.v[2] * st) * aEff;

    /* the drag: yaw then elevation, in that order, so a sideways drag always
       turns the system about its own axis rather than about a tilted one */
    const x2 = ox * cy + oz * sy;
    let z2 = -ox * sy + oz * cy;
    const y2 = oy * cp - z2 * sp;
    z2 = oy * sp + z2 * cp;

    let px = x2, py = y2, pz = z2;
    let s = it.size * fit * boostOf(it) * (1 + it.hov * 0.52 - it.dimv * 0.30);

    if (it.lift > 0.001) {
      /* A match comes forward where it already is, rather than being reassigned
         a slot on a golden angle spiral. The spiral was the whole of what made
         a filter feel like it had left the field: five matches were lifted out
         of their orbits and dealt into a flat row at one depth, so the answer
         arrived as a set of pictures rather than as the system with the rest
         turned down. Holding the direction and moving only the depth means the
         body grows towards you out of the place it was already in.
         Screen position goes as wx / (camD - wz), so scaling the world offset
         by the same ratio the depth changed by leaves it exactly where it was. */
      const ratio = (camD - liftZ) / Math.max(1, camD - pz);
      /* it still has to be somewhere you can see: one hiding behind the centre
         is not a filter, so the target is held inside the frame at that depth */
      /* the limit is for the body's edge, not its centre: a lifted solid is
         liftSize across, and clamping the middle of it to the frame put half of
         it outside */
      const pad = liftSize * 1.25;
      const hh = Math.max(0.1, halfH * liftK - pad);
      const hw = Math.max(0.1, halfH * liftK * aspect - pad);
      const wxT = Math.max(-hw, Math.min(hw, (px + originX) * ratio));
      const wyT = Math.max(-hh, Math.min(hh, (py + originY) * ratio));
      const tx = wxT - originX;
      const ty = wyT - originY;
      const u = it.lift * it.lift * (3 - 2 * it.lift);
      px += (tx - px) * u; py += (ty - py) * u; pz += (liftZ - pz) * u;
      /* a matched body comes forward at a size of its own, so filtering for a
         tool does not hand you a speck where a game would be a boulder */
      s += (liftSize * (1 + it.hov * 0.12) - s) * u;
    }

    const wx = px + originX, wy = py + originY, wz = pz;
    const d = Math.hypot(wx, wy, camD - wz);
    /* depth: far bodies are much dimmer, which is the only thing that turns
       ninety three solids into a volume rather than into confetti */
    const depth = 0.09 + 0.91 * Math.pow(smooth(dFar, dNear, d), 1.5);
    /* a match is the one thing on the screen, so it is allowed to be the
       brightest thing on it */
    const bright = (1 - it.dimv * 0.90) * depth * it.gain *
                   (1 + it.hov * 2.10 + it.lift * 0.62);

    /* on screen, which is needed for the label, the pointer and the culling */
    const ndcX = d > 0.01 ? (wx * focal / aspect) / (camD - wz) : 9;
    const ndcY = d > 0.01 ? (wy * focal) / (camD - wz) : 9;
    const onScreen = camD - wz > 0.6 && Math.abs(ndcX) < 1.5 && Math.abs(ndcY) < 1.5;
    it.sx = (ndcX * 0.5 + 0.5) * W;
    it.sy = (0.5 - ndcY * 0.5) * H;
    it.spx = s * focal / Math.max(0.5, camD - wz) * (H * 0.5);
    it.vis = onScreen;
    it.z = wz;

    const ang = (it.phase + clock * it.spinRate) * 0.5;
    const sn = Math.sin(ang);
    const o = it.slot * STRIDE;
    inst[o] = wx; inst[o + 1] = wy; inst[o + 2] = wz;
    /* nothing off screen is worth a fragment, so it is collapsed to a point
       rather than drawn and thrown away */
    inst[o + 3] = onScreen ? s : 0;
    inst[o + 4] = it.spinAxis[0] * sn;
    inst[o + 5] = it.spinAxis[1] * sn;
    inst[o + 6] = it.spinAxis[2] * sn;
    inst[o + 7] = Math.cos(ang);
    inst[o + 8] = bright;
    /* a match comes forward several times its own size, so it earns the real
       exit face on the way in whatever orbit it came off */
    inst[o + 9] = Math.max(it.exact, it.lift);
  }

  /* the centre's own screen position, by the same projection as every body,
     so pointing at it and naming it costs nothing pick() and paintLabels()
     don't already do */
  {
    const wz = 0;
    const d = Math.hypot(originX, originY, camD - wz);
    const ndcX = d > 0.01 ? (originX * focal / aspect) / (camD - wz) : 9;
    const ndcY = d > 0.01 ? (originY * focal) / (camD - wz) : 9;
    coreItem.sx = (ndcX * 0.5 + 0.5) * W;
    coreItem.sy = (0.5 - ndcY * 0.5) * H;
    coreItem.spx = CORE_R * fit * focal / Math.max(0.5, camD - wz) * (H * 0.5);
    coreItem.vis = camD - wz > 0.6 && Math.abs(ndcX) < 1.5 && Math.abs(ndcY) < 1.5;
    coreItem.z = wz;
  }

  /* the central body's own pose: it turns on a tilted axis at a rate that does
     not divide into the rate its channels turn at */
  const spin = clock * 0.031;
  const tilt = 0.075;
  buildCoreRot(yaw, elevView, tilt, spin);
}

/* view space to object space for the centre, handed to the shader as the
   transpose it already is once uploaded column major */
function buildCoreRot(yw, el, tz, sp) {
  const cy = Math.cos(yw), sy = Math.sin(yw);
  const cp = Math.cos(el), spp = Math.sin(el);
  const cz = Math.cos(tz), sz = Math.sin(tz);
  const cs = Math.cos(sp), ss = Math.sin(sp);
  /* Rx(el) * Ry(yw) * Rz(tz) * Ry(sp), written out because a general matrix
     stack for four fixed rotations is more code than the product */
  const a = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const b = [1, 0, 0, 0, cp, -spp, 0, spp, cp];
  const c = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
  const dd = [cs, 0, ss, 0, 1, 0, -ss, 0, cs];
  const m = mul3(mul3(mul3(b, a), c), dd);
  for (let i = 0; i < 9; i++) { coreRot[i] = m[i]; }
}
function mul3(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return o;
}

/* ---------------- drawing ---------------- */
function quad() { gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3); }

function blit(target, prog, setup) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
  gl.viewport(0, 0, target ? target.w : PW, target ? target.h : PH);
  gl.useProgram(prog);
  setup();
  quad();
}

function frame() {
  place();
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst);

  gl.bindFramebuffer(gl.FRAMEBUFFER, tScene.fbo);
  gl.viewport(0, 0, tScene.w, tScene.h);
  gl.clearColor(0, 0, 0, 1);
  gl.clearDepth(1);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.depthMask(true);
  gl.disable(gl.BLEND);
  /* no face culling: for a ring or a knot the near wall of the glass can be a
     back face, and throwing it away puts a hole in the solid */
  gl.disable(gl.CULL_FACE);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  /* The centre first. It writes its own depth, so a body in front of it
     still wins and a body behind it still loses, exactly as when it was
     drawn last; what changes is that the fragments of a body behind it are
     now thrown out by the depth test before their shader runs, where before
     they were shaded in full and then painted over. The pass is also boxed
     to the centre's own projection with the scissor: its shader discards
     every pixel outside the bounding sphere anyway, so the box loses nothing
     and saves launching a fragment for the other ninety per cent of the
     target. */
  gl.useProgram(pCore);
  gl.uniform2f(uCore.uRes, tScene.w, tScene.h);
  gl.uniform1f(uCore.uFocal, focal);
  gl.uniform1f(uCore.uAspect, aspect);
  gl.uniform3f(uCore.uCoreC, originX, originY, -camD);
  gl.uniform1f(uCore.uCoreR, CORE_R * fit);
  gl.uniformMatrix3fv(uCore.uCoreRot, false, coreRot);
  gl.uniform1f(uCore.uTw, clock * 0.052);
  gl.uniform1f(uCore.uTurn, (yaw - 0.42 + clock * 0.70) % (Math.PI * 2));
  gl.uniform2f(uCore.uDepth, proj[10], proj[14]);
  gl.uniform1f(uCore.uAbs, 0.95);
  /* The centre is not a match either, so it recedes with everything else. The
     gain carries a little more than it used to because the glow no longer floods
     a lit interior, and the centre was living off some of that flood. */
  gl.uniform1f(uCore.uGain, 1.30 * (1 - 0.74 * filt) * (1 + coreItem.hov * 0.30));
  gl.uniform2f(uCore.uMarch, marchOut, marchIn2);
  coreBox(CORE_R * fit);
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(scis[0], scis[1], scis[2], scis[3]);
  quad();
  gl.disable(gl.SCISSOR_TEST);

  /* the orbiting bodies */
  gl.useProgram(pGlass);
  gl.uniformMatrix4fv(uGlass.uProj, false, proj);
  gl.uniform1f(uGlass.uCamZ, camD);
  gl.uniform1f(uGlass.uAbs, 1 / Math.max(0.25, fit * sizeBoost));
  gl.uniform1f(uGlass.uDisp, matDisp ? 1 : 0);
  gl.uniform1f(uGlass.uBounce, VAR.has("onebounce") ? 0 : 1);
  for (const pk of packs) {
    if (!pk) { continue; }
    gl.uniform1f(uGlass.uThick, pk.thick);
    gl.uniform1i(uGlass.uKind, pk.kind);
    gl.uniform1i(uGlass.uNP, pk.np);
    gl.uniform4f(uGlass.uGeo, pk.geo[0], pk.geo[1], pk.geo[2], pk.geo[3]);
    if (pk.np) { gl.uniform4fv(uGlass["uPl[0]"], pk.planes); }
    gl.bindVertexArray(pk.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, pk.start, pk.count, pk.instances);
  }

  /* the hairlines, last, so they are occluded by everything solid and never
     write depth of their own */
  gl.depthMask(false);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.useProgram(pTrace);
  gl.uniformMatrix4fv(uTrace.uProj, false, proj);
  gl.uniform1f(uTrace.uCamZ, camD);
  gl.uniform1f(uTrace.uSegs, TRACE_SEGS);
  gl.uniform2f(uTrace.uPx, 2 / tScene.w, 2 / tScene.h);
  gl.uniform1f(uTrace.uW, Math.max(0.75, 0.9 * dprCap));
  gl.uniform3f(uTrace.uO, originX, originY, 0);
  gl.bindVertexArray(emptyVao);
  const tcy = Math.cos(yaw), tsy = Math.sin(yaw);
  const tcp = Math.cos(elevView), tsp = Math.sin(elevView);
  for (let r = 0; r < RINGS.length; r++) {
    const ring = RINGS[r];
    if (!ring.trace) { continue; }
    /* the same flattening its bodies got, or the hairline stops running
       underneath them */
    const su = [ring.u[0], ring.u[1] * vsq[r], ring.u[2]];
    const sv = [ring.v[0], ring.v[1] * vsq[r], ring.v[2]];
    const u = rotV(su, tcy, tsy, tcp, tsp);
    const v = rotV(sv, tcy, tsy, tcp, tsp);
    gl.uniform3f(uTrace.uU, u[0], u[1], u[2]);
    gl.uniform3f(uTrace.uV, v[0], v[1], v[2]);
    gl.uniform1f(uTrace.uA, radial(ring.a));
    gl.uniform1f(uTrace.uCol, ring.trace * (1 - 0.55 * filt));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, (TRACE_SEGS + 1) * 2);
  }
  gl.disable(gl.BLEND);
  gl.depthMask(true);

  /* the glow: what the 404 gets from the miss distance of a ray that never hit
     anything, this gets from two blurred octaves of the frame itself */
  gl.disable(gl.DEPTH_TEST);
  gl.activeTexture(gl.TEXTURE0);

  blit(tNearA, pDown, () => {
    gl.bindTexture(gl.TEXTURE_2D, tScene.tex);
    gl.uniform1i(uDown.uSrc, 0);
    gl.uniform2f(uDown.uTexel, 1 / tScene.w, 1 / tScene.h);
    gl.uniform1f(uDown.uCut, 0.34);
  });
  blit(tNearB, pBlur, () => {
    gl.bindTexture(gl.TEXTURE_2D, tNearA.tex);
    gl.uniform1i(uBlur.uSrc, 0);
    gl.uniform2f(uBlur.uDir, 1 / tNearA.w, 0);
  });
  blit(tNearA, pBlur, () => {
    gl.bindTexture(gl.TEXTURE_2D, tNearB.tex);
    gl.uniform1i(uBlur.uSrc, 0);
    gl.uniform2f(uBlur.uDir, 0, 1 / tNearB.h);
  });

  /* the wide octave is not drawn on a rung that gives it no weight: it is
     multiplied by nought in the composite, so its three passes bought
     nothing there */
  if (glowFar > 0) {
    blit(tFarA, pDown, () => {
      gl.bindTexture(gl.TEXTURE_2D, tNearA.tex);
      gl.uniform1i(uDown.uSrc, 0);
      gl.uniform2f(uDown.uTexel, 1 / tNearA.w, 1 / tNearA.h);
      gl.uniform1f(uDown.uCut, 0.0);
    });
    blit(tFarB, pBlur, () => {
      gl.bindTexture(gl.TEXTURE_2D, tFarA.tex);
      gl.uniform1i(uBlur.uSrc, 0);
      gl.uniform2f(uBlur.uDir, 1 / tFarA.w, 0);
    });
    blit(tFarA, pBlur, () => {
      gl.bindTexture(gl.TEXTURE_2D, tFarB.tex);
      gl.uniform1i(uBlur.uSrc, 0);
      gl.uniform2f(uBlur.uDir, 0, 1 / tFarB.h);
    });
  }

  blit(null, pComp, () => {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tScene.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tNearA.tex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tFarA.tex);
    gl.uniform1i(uComp.uScene, 0);
    gl.uniform1i(uComp.uNear, 1);
    gl.uniform1i(uComp.uFar, 2);
    gl.uniform2f(uComp.uGlow, glowNear, glowFar);
    gl.activeTexture(gl.TEXTURE0);
  });
  gl.bindVertexArray(null);

  paintLabels();
  if (!revealed) {
    revealed = true;
    /* A frame later, deliberately. The class that shows the canvas and the
       class that fades it in were landing in the same style recalculation, so
       the browser never saw an opacity of nought to start the transition from
       and the one second arrival never happened once. */
    requestAnimationFrame(() => cv.classList.add("up"));
  }
}

/* The centre's footprint on the target, in device pixels, from the eight
   corners of the box round its bounding sphere: the box's projection holds
   the sphere's, and the sphere is the most the shader will ever keep. Two
   pixels of margin for the feather, and the whole target when the camera is
   inside the box, which it never is. */
const scis = [0, 0, 1, 1];
function coreBox(R) {
  let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
  for (let i = 0; i < 8; i++) {
    const x = originX + (i & 1 ? R : -R), y = originY + (i & 2 ? R : -R);
    const z = camD + (i & 4 ? R : -R);
    if (z < 0.1) { scis[0] = 0; scis[1] = 0; scis[2] = tScene.w; scis[3] = tScene.h; return; }
    const px = x * focal / aspect / z, py = y * focal / z;
    if (px < x0) { x0 = px; } if (px > x1) { x1 = px; }
    if (py < y0) { y0 = py; } if (py > y1) { y1 = py; }
  }
  const sx0 = Math.max(0, Math.floor((x0 * 0.5 + 0.5) * tScene.w) - 2);
  const sx1 = Math.min(tScene.w, Math.ceil((x1 * 0.5 + 0.5) * tScene.w) + 2);
  const sy0 = Math.max(0, Math.floor((y0 * 0.5 + 0.5) * tScene.h) - 2);
  const sy1 = Math.min(tScene.h, Math.ceil((y1 * 0.5 + 0.5) * tScene.h) + 2);
  scis[0] = sx0; scis[1] = sy0; scis[2] = Math.max(0, sx1 - sx0); scis[3] = Math.max(0, sy1 - sy0);
}

function rotV(p, cy, sy, cp, sp) {
  const x2 = p[0] * cy + p[2] * sy;
  let z2 = -p[0] * sy + p[2] * cy;
  const y2 = p[1] * cp - z2 * sp;
  z2 = p[1] * sp + z2 * cp;
  return [x2, y2, z2];
}

/* Names sit above their body. When a query pulls a dozen of them into one
   patch of screen the boxes land on top of each other, so the ones lower down
   are pushed further down until they clear, each by the measured height of
   the one above, since the one under the pointer is two lines tall and the
   rest are one. Sorted by y first, or the pass would shuffle them about
   between frames. */
/* how far down a name may start, measured from the bar rather than assumed */
let labelTop = 92;
function measureLabelTop() {
  const bar = document.querySelector(".nav");
  const r = bar && bar.getBoundingClientRect();
  labelTop = r && r.height ? Math.round(r.bottom + 18) : 92;
}
function paintLabels() {
  const show = [];
  if (hover) { show.push(hover); }
  if (frontCount > 0 && frontCount <= LABELS) {
    for (const it of items) {
      if (it.front >= 0 && it !== hover && it.lift > 0.45 && it.vis) { show.push(it); }
    }
  }
  show.sort((a, b) => (a.sy - a.spx) - (b.sy - b.spx));

  const placed = [];
  let used = 0;
  for (const it of show) {
    if (used >= LABELS) { break; }
    /* the one item Enter would actually open earns its own word for it,
       rather than leaning on the pill's slightly larger padding to say so */
    const isLead = !hover && it.front === 0;
    const tag = isLead ? `${it.tag} · enter` : it.tag;
    const lead = it === hover || isLead;
    /* the second line, a few words on what the thing is, for the one under
       the pointer or the one a tap named: a dozen matches each carrying a
       sentence would be a paragraph over the field */
    const sub = it === hover || it === held ? it.short || "" : "";
    const L = labels[used++];
    let changed = false;
    if (L.item !== it || L.i.textContent !== tag || L.sub !== sub) {
      L.b.textContent = it.title;
      L.i.textContent = tag;
      L.s.textContent = sub;
      L.item = it; L.sub = sub;
      changed = true;
    }
    if (L.lead !== lead) { L.el.classList.toggle("lead", lead); L.lead = lead; changed = true; }
    /* The box is measured only when its words or its size class change, and
       placed by its own half size in whole device pixels. translate(-50%)
       put a box an odd number of pixels wide on a half pixel, and text on a
       half pixel is resampled soft on every display but a 2x one. */
    if (changed || !L.w) { L.w = L.el.offsetWidth; L.h = L.el.offsetHeight; }

    /* clear of the bar, not of the window: 20px put a name behind the nav,
       which is the one part of the page guaranteed to be sitting there */
    let y = Math.max(labelTop + L.h / 2 - 16, it.sy - it.spx - 6 - L.h / 2);
    const halfW = L.w / 2 + 6;
    for (const p of placed) {
      const gap = (p.h + L.h) / 2 + 2;
      if (Math.abs(p.y - y) < gap && Math.abs(p.x - it.sx) < halfW + p.w) { y = p.y + gap; }
    }
    placed.push({ x: it.sx, y: y, w: halfW, h: L.h });

    const lx = Math.round((it.sx - L.w / 2) * dprNative) / dprNative;
    const ly = Math.round((Math.min(H - 24, y) - L.h / 2) * dprNative) / dprNative;
    L.el.style.transform = `translate3d(${lx}px, ${ly}px, 0)`;
    L.el.classList.add("on");
  }
  for (let i = used; i < LABELS; i++) {
    if (labels[i].item) { labels[i].el.classList.remove("on"); labels[i].item = null; }
  }
}

let revealed = false;

/* the canvas is full screen, so it earns its frames off the ladder above
   rather than by dropping below the display's own rate */
const FRAME_OK = 1 / 55;   /* what a frame ought to cost */
const FRAME_BAD = 0.120;   /* one frame this slow needs no second opinion */
const GRACE = 3;           /* the first frames carry shader linking, not cost */

function applyLevel(i) {
  i = Math.max(bestLevel, Math.min(LEVELS.length - 1, i));
  if (i === level) { return false; }
  level = i;
  const L = LEVELS[i];
  dprCap = dprOf(i);
  marchOut = L.march[0]; marchIn2 = L.march[1];
  matExact = !!L.exact; matDisp = !!L.disp;
  glowNear = L.glow[0]; glowFar = L.glow[1];
  layout();               /* reads matExact back out for every body's exit face */
  seen = 0; samples = 0; accT = 0; minDt = 1; good = 0;
  return true;
}

/* The rung that would have met the budget is known from the frame that missed
   it, because each rung's cost relative to the others is known. So this is one
   correction rather than a ladder walked a step at a time: the code before it
   needed forty five samples per step and three steps to arrive, which on a
   device drawing a frame a second was minutes of standing still. */
function fitLevel(measured) {
  const unit = measured / costOf(level);   /* what one unit of cost costs here */
  let i = level;
  while (i < LEVELS.length - 1 && unit * costOf(i) > BUDGET[i]) { i++; }
  if (i > level) { bestLevel = Math.max(bestLevel, level + 1); }
  return applyLevel(i);
}

/* how long the page has been up, so the field is only ever given up early:
   swapping it out under someone who has been turning it for a minute would be
   a stranger thing to do than being slow */
const bootAt = now();
let stoodDown = false;

function standDown() {
  if (stoodDown) { return; }
  stoodDown = true;
  running = false;
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  document.documentElement.classList.remove("orr-desk", "orr-gl");
  /* the stylesheet hides the canvas, the veil and the names without the class,
     and turns the hidden index back into the page's own list */
  const lose = gl.getExtension("WEBGL_lose_context");
  if (lose) { lose.loseContext(); }
}

function meter(dt) {
  /* A hidden tab does not draw, and the first delta after it comes back spans
     however long it was away. That is not the machine being slow, and without
     this it could be read as the machine being slow enough to give up on. */
  if (document.hidden) { return; }
  /* The first frame links programs and uploads the geometry, so it says nothing
     about the machine and is always let through. The next few are still warming
     caches, but warming does not take a second: a frame that slow during the
     grace is the device telling us plainly, and waiting politely through two
     more of them is most of the stall this whole path exists to remove. */
  const n = seen++;
  if (n === 0) { return; }

  if (probing) {
    /* The cheapest of the opening frames, not the first of them. Linking a
       program is deferred to the draw that needs it, so the frame that pays for
       it is not reliably the one we skipped, and reading a single frame here
       had a 1660 SUPER settle at 888x499 because it happened to sample the
       266ms link. */
    if (dt > 0.004 && dt < probeMin) { probeMin = dt; }
    if (n < PROBE_N) { return; }
    probing = false;
    if (probeMin <= 0.040) {
      /* It held the display's rate at the probe rung. That is all it says: a
         frame costing two milliseconds and one costing twelve both come back as
         a single refresh, so there is no headroom to read here and no point
         extrapolating from it. The tier gets what it asked for and the rest of
         this function takes it back off if that was too generous. */
      applyLevel(tierLevel);
      return;
    }
    fitLevel(probeMin);
    return;
  }

  if (n < GRACE && dt < 0.8) { return; }
  /* One slow frame is a stall: a screenshot, a window being dragged, a
     garbage collection, an extension waking up. Acting on it dropped a 1660
     SUPER from the top rung to the bottom one for the rest of the session on
     the strength of one 200ms hiccup, and the rung above bestLevel is never
     offered again. Two in a row is the machine, and is acted on at once. */
  if (dt > FRAME_BAD) {
    if (++badRun >= 2) { badRun = 0; if (fitLevel(Math.min(dt, 0.5))) { return; } }
  } else { badRun = 0; }
  if (dt < minDt && dt > 0.004) { minDt = dt; }
  accT += dt; samples++;
  if (accT < 0.5 && samples < 45) { return; }
  const avg = accT / samples;
  accT = 0; samples = 0;
  /* minDt stands in for the display's own rate, so that a browser parked at
     30Hz is not mistaken for a slow one and stripped for no gain. It can only
     stand in so far: a best ever frame of 100ms is not a refresh rate, it is us,
     and trusting it verbatim is what let a machine sit at ten frames a second
     deciding it was keeping up, because every frame was equally bad.
     The slack above it has to clear a real 30Hz cap and nothing beyond: at 40ms
     and 1.7 it cleared 68ms as well, which is fifteen frames a second being
     told it was fine. 34ms and 1.25 clears the cap by a whisker and calls
     anything under about 48fps on a 60Hz panel what it is. */
  const refresh = Math.min(minDt, 0.034);
  if (avg > Math.max(BUDGET[level], refresh * 1.25)) {
    good = 0;
    /* Nothing left on the ladder and still four frames a second: this machine
       is not going to draw the field, and the honest thing is to stop asking it
       to. The page has a second form and always has - without WebGL it is a
       heading, a sentence and every link on the site, which the stylesheet
       calls the other homepage rather than a fallback. */
    if (!fitLevel(avg) && level >= LEVELS.length - 1 &&
        avg > 0.28 && now() - bootAt < 25000) { standDown(); }
  } else if (avg <= minDt * 1.12 && minDt <= 0.020 && level > bestLevel) {
    /* Holding the display's own rate with nothing dropped, twice over, and
       actually quick rather than merely consistent: a slow machine is steady
       too, and without the second test it reads its own flat 15fps as proof it
       has room and climbs back into the rung it just left. */
    if (++good >= 2) { applyLevel(level - 1); }
  } else { good = 0; }
}

function loop(t) {
  if (!running) { return; }
  raf = requestAnimationFrame(loop);
  let raw = (t - prev) / 1000;
  prev = t;
  if (!(raw > 0)) { raw = 0.016; }
  step(raw > 0.05 ? 0.05 : raw, t);
  meter(raw);
  frame();
  if (atRest()) { running = false; cancelAnimationFrame(raf); raf = 0; }
}

/* nothing draws until the programs have linked; the loop is the only thing
   that draws, and it is always one frame per refresh however many events
   asked for one. The version before this drew a frame synchronously per
   event under reduced motion, and a mouse reports at up to a thousand hertz,
   so on a weak GPU the queue outran the drawing and the tab locked. */
let ready = false;
function start() {
  if (running || !ready || document.hidden) { return; }
  running = true;
  prev = now();
  raf = requestAnimationFrame(loop);
}
function stop() { running = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } }

function wake() {
  lastAct = now();
  start();
}

/* activity, without asking for a frame: the idle clock and the loop. A pointer
   crossing the page is not by itself a reason to redraw. */
function touch() {
  lastAct = now();
  start();
}

/* ---------------- pointing ----------------
   Picking is done against the projected centres rather than with a ray cast:
   every position was already projected for the labels, so naming what is under
   the cursor costs one pass over ninety three numbers and lets a small body be
   caught from slightly outside its own silhouette. */
function pick(cx, cy) {
  let best = null, bestD = 1e9;
  for (const it of items) {
    /* a body too small to see is not something you can point at: it is still
       reachable by typing, which is the promise, but naming a speck you cannot
       find leaves you looking at a label attached to nothing */
    if (!it.vis || it.dimv > 0.7 || it.spx < 4.5) { continue; }
    const dx = cx - it.sx, dy = cy - it.sy;
    const d = Math.hypot(dx, dy);
    const reach = Math.max(12, it.spx * 1.4);
    if (d > reach) { continue; }
    /* nearer to the camera wins a tie, which is what a real hit test would do */
    const rank = d - it.z * 1.4 - it.lift * 40;
    if (rank < bestD) { bestD = rank; best = it; }
  }
  if (coreItem.vis && coreItem.spx >= 4.5) {
    const dx = cx - coreItem.sx, dy = cy - coreItem.sy;
    const d = Math.hypot(dx, dy);
    const reach = Math.max(12, coreItem.spx * 1.4);
    if (d <= reach) {
      const rank = d - coreItem.z * 1.4;
      if (rank < bestD) { bestD = rank; best = coreItem; }
    }
  }
  return best;
}

function setHover(it) {
  if (hover === it) { return; }
  hover = it;
  cv.style.cursor = dragging ? "grabbing" : (it ? "pointer" : "grab");
  wake();
}

function go(it) {
  if (!it) { return; }
  window.location.href = it.url;
}

cv.addEventListener("pointerdown", e => {
  const r = cv.getBoundingClientRect();
  dragging = true; moved = 0; downT = now(); pid = e.pointerId;
  lastX = e.clientX; lastY = e.clientY;
  cv.classList.add("grab");
  if (e.pointerType !== "mouse") { setHover(pick(e.clientX - r.left, e.clientY - r.top)); }
  try { cv.setPointerCapture(e.pointerId); } catch (err) { /* not fatal */ }
  wake();
});

window.addEventListener("pointermove", e => {
  const r = cv.getBoundingClientRect();
  const cx = e.clientX - r.left, cy = e.clientY - r.top;
  if (dragging && e.pointerId === pid) {
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy);
    yawV += dx * 0.0062;
    elevV += dy * 0.0044;
    hideHint();
    wake();
    return;
  }
  /* setHover wakes when the answer changed, and only then. Waking here as well
     meant every mouse move redrew the scene to arrive at the same picture. */
  if (e.pointerType === "mouse") { setHover(pick(cx, cy)); }
  touch();
}, { passive: true });

function endDrag(e) {
  if (!dragging) { return; }
  dragging = false;
  cv.classList.remove("grab");
  cv.style.cursor = hover ? "pointer" : "grab";
  const quick = now() - downT < 600 && moved < 8;
  if (quick && e) {
    const r = cv.getBoundingClientRect();
    const it = pick(e.clientX - r.left, e.clientY - r.top);
    if (it) {
      /* on a touch screen there is no hover, so the first tap names it and the
         second one opens it */
      if (e.pointerType === "mouse" || held === it) { go(it); }
      else { held = it; setHover(it); }
    } else { held = null; setHover(null); }
  }
  wake();
}
window.addEventListener("pointerup", endDrag);
window.addEventListener("pointercancel", () => { dragging = false; cv.classList.remove("grab"); });

/* ---------------- typing ----------------
   Plain printable keys belong to the field. Anything with ctrl, meta or alt is
   left alone, so the site palette keeps ctrl K, and the listener is on the
   capture phase so the palette never sees the letters either. */
function typingIn(el) {
  if (!el || el === input) { return false; }
  const t = (el.tagName || "").toLowerCase();
  return t === "input" || t === "textarea" || t === "select" || el.isContentEditable;
}

document.addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey) { return; }
  if (e.key === "Escape") {
    if (input.value) { input.value = ""; query = ""; applyQuery(); }
    input.blur();
    held = null;
    e.preventDefault();
    return;
  }
  if (typingIn(e.target) || typingIn(document.activeElement)) { return; }
  /* The pill wears a slash, so the slash has to do what the pill says: open the
     filter. Typing it in as a character would leave you looking at no matches
     for a character no title on the site contains. */
  if (e.key === "/") {
    e.preventDefault();
    e.stopPropagation();
    input.focus({ preventScroll: true });
    hideHint();
    return;
  }
  if (e.key.length === 1 || e.key === "Backspace") {
    e.preventDefault();
    e.stopPropagation();
    input.focus({ preventScroll: true });
    if (e.key === "Backspace") { input.value = input.value.slice(0, -1); }
    else { input.value += e.key; }
    query = input.value;
    applyQuery();
    hideHint();
  }
}, true);

/* the pill's own padding isn't part of the input's box, so a tap there would
   land on nothing without this */
findEl.addEventListener("pointerdown", (e) => { if (e.target === findEl) { input.focus(); } });

/* the only click/tap path to the semantic list once the field is up: a real
   link inside it is what :focus-within is actually watching for */
listBtn.addEventListener("click", () => {
  const first = document.querySelector("#orrIndex a");
  if (first) { first.focus(); }
});

function hideHint() {
  if (hintEl && !hintEl.dataset.gone) { hintEl.dataset.gone = "1"; hintEl.style.opacity = "0"; }
}
if (hintEl) { hintEl.style.transition = "opacity .5s var(--ease)"; }

/* Phones get the plain index instead. The orrery is a full screen of WebGL a
   thumb has to scroll past before it reaches anything it came for, and on a
   390px screen the labels are too small to aim at anyway. This page was
   already built to work without it, so not adding the class is the whole
   change: heading, filter, list. It also saves a phone the GPU and the
   battery. Checked against the pointer, not just the width, so a narrow
   desktop window keeps the orb. The inline script in the page makes the
   same test, earlier, to pick what paints first; keep the two the same. */
/* What counts as a phone. Neither witness is enough alone: on a real iPhone
   the media queries answered "desktop" on the first frame, and on a desktop
   with a touch device of any kind maxTouchPoints is above zero, which took
   the orb off his PC. So: a narrow or coarse pointer viewport is a phone, and
   touch points count only on a device whose agent string or platform says it
   is handheld (iPad in desktop mode reports a Mac platform with touch). */
const isPhone = () => {
  const touch = (navigator.maxTouchPoints || 0) > 0;
  const handheld = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && touch);
  return window.matchMedia("(max-width: 620px), (hover: none) and (pointer: coarse)").matches ||
    (touch && handheld);
};

/* ---------------- the field's controls and lifecycle ----------------
   Desktop only: on a phone the canvas is never shown, and a keystroke in the
   filter, a focus or a rotation waking the loop drew whole frames into a
   canvas with no size. The phone wires the same input to its own list
   filter below. */
{
  input.addEventListener("input", () => { query = input.value; applyQuery(); hideHint(); });
  input.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      const lead = items.find(it => it.front === 0);
      if (lead) { go(lead); }
    }
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { stop(); } else { wake(); } });
  window.addEventListener("blur", stop);
  window.addEventListener("focus", wake);
  window.addEventListener("resize", () => {
    /* if the first answer was wrong, the resize that follows the phone's
       zoom is the second chance: hand the page to the list for good */
    if (isPhone() && (navigator.maxTouchPoints || 0) > 0) { stop(); document.documentElement.classList.remove("orr-gl"); location.reload(); return; }
    layout(); wake();
  });
}

/* ---------------- the first frame ----------------
   The phone never loads this file: the page's boot script gives a phone its
   own forty lines, inline, and gives a desktop this. So by the time this
   runs the desktop layout is already in place from that script, and what
   follows is the first frame and the class that shows it. */
/* the desktop layout is already in place from the page's boot script; what
   follows is the first frame, and the class that shows it */
layout();
elev = restElev;
applyQuery();

/* the programs were asked to link before the list was read; by now the
   driver has usually finished, and if not this waits a frame at a time
   rather than stalling the thread on it */
await new Promise(res => {
  const poll = () => { if (programsDone()) { res(); } else { requestAnimationFrame(poll); } };
  poll();
});
finishPrograms();
ready = true;
document.documentElement.classList.add("orr-gl");
/* Measure it now, not before. The canvas is display:none until that class
   lands, so the layout further up had nothing to measure and sized the buffer
   at one pixel. The first frames went into that one pixel and the compositor
   spread it across the window: the grey sheet the homepage opened with, for as
   long as it took the quality meter to change a rung and call layout again. */
layout();
frame();
wake();

/* What the dependency cost, for the record. three.js was vendored here at
   r180, tree shaken to 493 KB raw and 124 KB gzipped, which was on its own
   larger than the rest of the site's JavaScript together. It bought instancing,
   eleven geometry generators and a physically based material. The material was
   the reason to take it, and it was the part that did not work: its
   transmission samples the framebuffer, and behind this field the framebuffer
   is black, so the glass had nothing to carry and the transmitted term had to
   be written by hand anyway. The bundle also exports no render target, so the
   glow that does most of the work above was not reachable through it.
   What replaced it is the geometry above and about eighty lines of buffer
   setup. That is not worth 124 KB on a site whose whole claim is that nothing
   third party loads, so it is gone. */
