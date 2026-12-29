/* Type Lab: the text effects.

   Every effect draws onto a transparent canvas through the browser's own text
   drawing, so any font the page can load works, including one dropped in or
   one installed on the machine. The ones that work as shapes and strokes can
   also write the same picture as SVG, from real glyph outlines read by
   opentype.js; the ones built from pixel maths (bevels, flames, the glitch)
   cannot, and say so by having no svg().

   Sizes inside an effect are fractions of the font size, so the preview and
   the 2x export are the same picture at two resolutions. */

/* ---------- small helpers ---------- */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function hexRgb(h) {
  h = h.replace("#", "");
  if (h.length === 3) { h = h.split("").map((c) => c + c).join(""); }
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgbHex = (c) => "#" + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => rgbHex(hexRgb(a).map((v, i) => lerp(v, hexRgb(b)[i], t)));
const shade = (h, t) => (t >= 0 ? mix(h, "#ffffff", t) : mix(h, "#000000", -t));
const rgba = (h, a) => { const c = hexRgb(h); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; };

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/* value noise with a few octaves: enough to make flames lick and sway */
function noise2(seed) {
  const r = rng(seed), p = new Float32Array(256 * 256);
  for (let i = 0; i < p.length; i++) { p[i] = r(); }
  const at = (x, y) => p[(y & 255) * 256 + (x & 255)];
  const one = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(at(xi, yi), at(xi + 1, yi), u), lerp(at(xi, yi + 1), at(xi + 1, yi + 1), u), v);
  };
  return (x, y) => one(x, y) * 0.55 + one(x * 2.1 + 17, y * 2.1 + 3) * 0.3 + one(x * 4.3 + 5, y * 4.3 + 41) * 0.15;
}

/* a colour ramp as a 256 entry table */
function ramp(stops) {
  const out = new Uint8ClampedArray(256 * 4);
  const s = stops.map(([t, c, a]) => [t, hexRgb(c), a === undefined ? 1 : a]);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < s.length - 2 && t > s[k + 1][0]) { k++; }
    const [t0, c0, a0] = s[k], [t1, c1, a1] = s[k + 1];
    const f = clamp((t - t0) / ((t1 - t0) || 1), 0, 1);
    out[i * 4] = lerp(c0[0], c1[0], f); out[i * 4 + 1] = lerp(c0[1], c1[1], f);
    out[i * 4 + 2] = lerp(c0[2], c1[2], f); out[i * 4 + 3] = 255 * lerp(a0, a1, f);
  }
  return out;
}

/* three box passes come close enough to a gaussian, in linear time */
function blur(src, w, h, r) {
  r = Math.max(1, Math.round(r));
  const a = Float32Array.from(src), b = new Float32Array(src.length), n = 2 * r + 1;
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      const o = y * w; let acc = 0;
      for (let x = -r; x <= r; x++) { acc += a[o + clamp(x, 0, w - 1)]; }
      for (let x = 0; x < w; x++) {
        b[o + x] = acc / n;
        acc += a[o + Math.min(x + r + 1, w - 1)] - a[o + Math.max(x - r, 0)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) { acc += b[clamp(y, 0, h - 1) * w + x]; }
      for (let y = 0; y < h; y++) {
        a[y * w + x] = acc / n;
        acc += b[Math.min(y + r + 1, h - 1) * w + x] - b[Math.max(y - r, 0) * w + x];
      }
    }
  }
  return a;
}

function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}
const ctx2d = (c) => c.getContext("2d", { willReadFrequently: true });

/* ---------- layout ---------- */
export const fontCss = (family, size) => `${size}px "${family}"`;

export function layout(text, family, size, align, lh = 1.12) {
  const c = ctx2d(canvas(4, 4));
  c.font = fontCss(family, size);
  const lines = [];
  let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
  const H = c.measureText("H");
  const capH = H.actualBoundingBoxAscent || size * 0.7;
  text.split("\n").forEach((s, i) => {
    const y = i * size * lh;
    const m = c.measureText(s);
    const x = align === "left" ? 0 : align === "right" ? -m.width : -m.width / 2;
    if (s.trim()) {
      l = Math.min(l, x - m.actualBoundingBoxLeft); r = Math.max(r, x + m.actualBoundingBoxRight);
      t = Math.min(t, y - Math.max(m.actualBoundingBoxAscent, capH)); b = Math.max(b, y + Math.max(m.actualBoundingBoxDescent, 0));
    }
    lines.push({ s, x, y, w: m.width });
  });
  if (!isFinite(l)) { l = 0; r = size * 0.5; t = -capH; b = 0; }
  return { lines, ink: { l, r, t, b }, size, family, capH, font: c.font };
}

/* the text placed on a canvas of its own, with the helpers every effect uses */
function placed(L, ox, oy, W, H) {
  const lines = L.lines.map((ln) => ({ ...ln, x: ln.x + ox, y: ln.y + oy }));
  const T = {
    lines, size: L.size, capH: L.capH, W, H, font: L.font,
    ink: { l: L.ink.l + ox, r: L.ink.r + ox, t: L.ink.t + oy, b: L.ink.b + oy },
    fill(c, dx = 0, dy = 0) {
      c.font = L.font; c.textAlign = "left"; c.textBaseline = "alphabetic";
      for (const ln of lines) { if (ln.s) { c.fillText(ln.s, ln.x + dx, ln.y + dy); } }
    },
    stroke(c, w, dx = 0, dy = 0) {
      c.font = L.font; c.textAlign = "left"; c.textBaseline = "alphabetic";
      c.lineWidth = w; c.lineJoin = "round"; c.lineCap = "round"; c.miterLimit = 2;
      for (const ln of lines) { if (ln.s) { c.strokeText(ln.s, ln.x + dx, ln.y + dy); } }
    },
    /* the gradient box of a line: cap height down to the baseline */
    band(ln) { return [ln.y - L.capH, ln.y]; },
    mask(grow = 0) {
      const m = canvas(W, H), c = m.getContext("2d");
      c.fillStyle = c.strokeStyle = "#fff"; T.fill(c);
      if (grow > 0) { T.stroke(c, grow * 2); }
      return m;
    }
  };
  return T;
}

/* A glow and nothing else. The shape is drawn small, blurred here and drawn
   back up. ctx.filter would be simpler and Safari does not have it, and
   Safari also caps shadowBlur, so a wide shadow-only glow came out as a
   faint box there. blurPx means what shadowBlur means: twice the sigma. */
function glow(c, T, hex, alpha, blurPx, draw) {
  if (blurPx <= 48) {
    /* small enough for shadowBlur everywhere, and far quicker: the shape is
       drawn off the canvas and only its shadow is moved back into view */
    const off = T.W + T.H + blurPx * 4 + 400;
    c.save();
    c.shadowColor = rgba(hex, alpha); c.shadowBlur = blurPx; c.shadowOffsetX = off; c.shadowOffsetY = 0;
    c.translate(-off, 0); c.fillStyle = c.strokeStyle = "#000";
    draw(c);
    c.restore();
    return;
  }
  const k = Math.max(1, blurPx / 6);
  const w = Math.ceil(T.W / k), h = Math.ceil(T.H / k);
  const m = canvas(w, h), mc = ctx2d(m);
  const t = c.getTransform();
  mc.setTransform(t.a / k, t.b / k, t.c / k, t.d / k, t.e / k, t.f / k);
  mc.fillStyle = mc.strokeStyle = "#fff";
  draw(mc);
  const id = mc.getImageData(0, 0, w, h), d = id.data;
  const A = new Float32Array(w * h);
  for (let i = 0; i < A.length; i++) { A[i] = d[i * 4 + 3] / 255; }
  const B = blur(A, w, h, Math.max(1, blurPx / 2 / k));
  const [r, g, bl] = hexRgb(hex);
  for (let i = 0; i < B.length; i++) {
    d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = bl; d[i * 4 + 3] = Math.min(255, B[i] * 255 * alpha);
  }
  mc.putImageData(id, 0, 0);
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high";
  c.drawImage(m, 0, 0, w * k, h * k);
  c.restore();
}

function lineGradient(c, T, ln, stops, top = 0, bottom = 0) {
  const [y0, y1] = T.band(ln);
  const g = c.createLinearGradient(0, y0 - top * T.size, 0, y1 + bottom * T.size);
  for (const [t, col] of stops) { g.addColorStop(t, col); }
  return g;
}
function fillLines(c, T, stopsFor, dx = 0, dy = 0, top = 0, bottom = 0) {
  c.font = T.font; c.textAlign = "left"; c.textBaseline = "alphabetic";
  for (const ln of T.lines) {
    if (!ln.s) { continue; }
    c.fillStyle = lineGradient(c, T, ln, stopsFor, top, bottom);
    c.fillText(ln.s, ln.x + dx, ln.y + dy);
  }
}

/* For a pixel inside the text, the line it belongs to and how far down that
   line's cap height it sits (0 at the cap line, 1 at the baseline). */
function rowPos(T) {
  const out = new Float32Array(T.H);
  for (let y = 0; y < T.H; y++) {
    let best = null, bd = Infinity;
    for (const ln of T.lines) {
      const [a, b] = T.band(ln), d = y < a ? a - y : y > b ? y - b : 0;
      if (d < bd) { bd = d; best = ln; }
    }
    const [a, b] = best ? T.band(best) : [0, 1];
    out[y] = (y - a) / ((b - a) || 1);
  }
  return out;
}

/* A bevelled metal surface. The alpha mask is blurred into a height field,
   its slope is the surface normal, and each pixel's colour is the
   environment ramp read at its height on the letter, pushed up or down by
   which way it faces, then lit from the top left with a hard specular. */
function metal(T, env, o) {
  const W = T.W, H = T.H;
  const m = T.mask(o.grow || 0), mc = ctx2d(m);
  const id = mc.getImageData(0, 0, W, H), d = id.data;
  const A = new Float32Array(W * H);
  for (let i = 0; i < A.length; i++) { A[i] = d[i * 4 + 3] / 255; }
  const r = Math.max(1.5, T.size * o.bevel);
  const Hf = blur(A, W, H, r / 2);
  const pos = rowPos(T);
  const k = o.depth * r * 1.6;
  let lx = -0.55, ly = -0.75, lz = 0.65;
  const ll = Math.hypot(lx, ly, lz); lx /= ll; ly /= ll; lz /= ll;
  const hx = lx, hy = ly, hz = lz + 1, hl = Math.hypot(hx, hy, hz);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (A[i] <= 0) { d[i * 4 + 3] = 0; continue; }
      /* a plateau's height near 1 is flat; the edge ramps */
      const gx = (Hf[i + 1] - Hf[i - 1]) * k, gy = (Hf[i + W] - Hf[i - W]) * k;
      let nx = -gx, ny = -gy, nz = 1; const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
      const t = clamp(pos[y] + ny * o.reflect, 0, 1);
      const e = Math.round(t * 255) * 4;
      const dif = Math.max(0, nx * lx + ny * ly + nz * lz);
      const sp = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hl), o.hard) * o.spec;
      const lit = o.amb + dif * (1 - o.amb);
      d[i * 4] = env[e] * lit + 255 * sp;
      d[i * 4 + 1] = env[e + 1] * lit + 255 * sp;
      d[i * 4 + 2] = env[e + 2] * lit + 255 * sp;
      d[i * 4 + 3] = A[i] * 255;
    }
  }
  mc.putImageData(id, 0, 0);
  return m;
}

/* a four pointed glint, for the metals */
function glint(c, x, y, r) {
  c.save();
  const g = c.createRadialGradient(x, y, 0, x, y, r * 0.45);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 0.45, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#fff";
  for (const [ax, ay] of [[1, 0], [0, 1]]) {
    c.beginPath();
    c.moveTo(x - ax * r, y - ay * r);
    c.quadraticCurveTo(x, y, x + ay * r * 0.06, y + ax * r * 0.06);
    c.quadraticCurveTo(x, y, x + ax * r, y + ay * r);
    c.quadraticCurveTo(x, y, x - ay * r * 0.06, y - ax * r * 0.06);
    c.quadraticCurveTo(x, y, x - ax * r, y - ay * r);
    c.fill();
  }
  c.restore();
}
/* glints go on the brightest top left edges of the text, found in its mask */
function glints(c, T, count, seed) {
  if (count <= 0) { return; }
  const m = T.mask(), id = ctx2d(m).getImageData(0, 0, T.W, T.H).data;
  const cand = [];
  const step = Math.max(2, Math.round(T.size / 40));
  for (let y = step; y < T.H - step; y += step) {
    for (let x = step; x < T.W - step; x += step) {
      const i = (y * T.W + x) * 4;
      if (id[i + 3] > 200 && id[i + 3 - 4 * step] < 40 && id[i + 3 - 4 * step * T.W] < 40) { cand.push([x, y]); }
    }
  }
  const r = rng(seed);
  for (let n = 0; n < count && cand.length; n++) {
    const k = Math.floor(r() * cand.length), [x, y] = cand.splice(k, 1)[0];
    glint(c, x, y, T.size * (0.16 + r() * 0.1));
  }
}

function dropShadow(c, T, colour, blurPx, dx, dy, draw) {
  c.save(); c.shadowColor = colour; c.shadowBlur = blurPx; c.shadowOffsetX = dx; c.shadowOffsetY = dy;
  draw(); c.restore();
}

/* ---------- the effects ----------
   Each has: name, font (the one it suggests), params (the controls),
   pad(L, p) (room it needs round the ink, in pixels at that size),
   draw(c, T, p, seed), and optionally svg(S, p). */

const pct = (v) => v / 100;

export const EFFECTS = {
  neon: {
    name: "Neon", font: "pacifico",
    params: [
      { k: "colour", type: "color", label: "Colour", v: "#ff2bd6" },
      { k: "glow", type: "range", label: "Glow", v: 60 },
      { k: "tube", type: "range", label: "Tube", v: 40 },
      { k: "mode", type: "choice", label: "Letters", v: "solid", opts: [["solid", "Solid"], ["tube", "Tube"]] }
    ],
    pad: (L, p) => { const g = L.size * (0.3 + pct(p.glow) * 1.0); return { l: g, r: g, t: g, b: g }; },
    draw(c, T, p) {
      const s = T.size, g = pct(p.glow), tube = s * (0.012 + pct(p.tube) * 0.05);
      const solid = p.mode === "solid";
      const shapeDraw = (cc) => (solid ? (T.fill(cc), T.stroke(cc, tube)) : T.stroke(cc, tube));
      glow(c, T, p.colour, 0.55, s * (0.25 + g * 0.9), shapeDraw);
      glow(c, T, p.colour, 0.85, s * (0.08 + g * 0.25), shapeDraw);
      glow(c, T, p.colour, 1, s * 0.03, shapeDraw);
      c.strokeStyle = shade(p.colour, 0.25);
      c.fillStyle = shade(p.colour, 0.72);
      if (solid) {
        T.stroke(c, tube);
        T.fill(c);
        /* the hot core: lighter in the middle of each stroke */
        const core = canvas(T.W, T.H), cc = core.getContext("2d");
        cc.fillStyle = "#fff"; T.fill(cc);
        cc.globalCompositeOperation = "destination-out"; cc.strokeStyle = "#000"; T.stroke(cc, tube * 2.4);
        c.save(); c.globalAlpha = 0.85; c.shadowColor = "#fff"; c.shadowBlur = tube * 2; c.drawImage(core, 0, 0); c.restore();
      } else {
        T.stroke(c, tube);
        c.strokeStyle = shade(p.colour, 0.85); T.stroke(c, tube * 0.42);
      }
    },
    svg(S, p) {
      const s = S.size, g = pct(p.glow), tube = s * (0.012 + pct(p.tube) * 0.05), solid = p.mode === "solid";
      const f = (id, b) => `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${(b / 2).toFixed(2)}"/></filter>`;
      const shape = (attrs) => `<path d="${S.d}" ${solid ? `fill="currentColor" ` : 'fill="none" '}stroke="currentColor" stroke-width="${tube.toFixed(2)}" stroke-linejoin="round" stroke-linecap="round" ${attrs}/>`;
      return {
        defs: f("g1", s * (0.25 + g * 0.9)) + f("g2", s * (0.08 + g * 0.25)) + f("g3", s * 0.03) + f("g4", tube * 2),
        body:
          `<g color="${p.colour}">${shape('filter="url(#g1)" opacity=".55"')}${shape('filter="url(#g2)" opacity=".85"')}${shape('filter="url(#g3)"')}</g>` +
          (solid
            ? `<path d="${S.d}" fill="${shade(p.colour, 0.72)}" stroke="${shade(p.colour, 0.25)}" stroke-width="${tube.toFixed(2)}" stroke-linejoin="round"/>`
            : `<path d="${S.d}" fill="none" stroke="${shade(p.colour, 0.25)}" stroke-width="${tube.toFixed(2)}" stroke-linejoin="round" stroke-linecap="round"/>` +
              `<path d="${S.d}" fill="none" stroke="${shade(p.colour, 0.85)}" stroke-width="${(tube * 0.42).toFixed(2)}" stroke-linejoin="round" stroke-linecap="round"/>`)
      };
    }
  },

  chrome: {
    name: "Chrome", font: "archivo-black",
    params: [
      { k: "tint", type: "choice", label: "Reflection", v: "horizon", opts: [["horizon", "Horizon"], ["silver", "Silver"], ["ice", "Ice"]] },
      { k: "bevel", type: "range", label: "Bevel", v: 55 },
      { k: "edge", type: "color", label: "Edge", v: "#10131a" },
      { k: "shine", type: "range", label: "Glints", v: 40 }
    ],
    pad: (L) => { const g = L.size * 0.2; return { l: g, r: g, t: g, b: g }; },
    draw(c, T, p, seed) {
      const s = T.size;
      const ENV = {
        horizon: [[0, "#14305f"], [0.3, "#5f9be0"], [0.47, "#e9f4ff"], [0.5, "#ffffff"], [0.52, "#2a1c14"], [0.62, "#6a4426"], [0.84, "#d9a56a"], [1, "#fff1d8"]],
        silver: [[0, "#5d636d"], [0.3, "#d8dde4"], [0.48, "#ffffff"], [0.52, "#2b2f36"], [0.7, "#7c838d"], [1, "#f2f4f7"]],
        ice: [[0, "#0d3a63"], [0.35, "#8fd8ff"], [0.49, "#ffffff"], [0.52, "#0b2440"], [0.75, "#2f7fb8"], [1, "#d9f4ff"]]
      }[p.tint];
      const env = ramp(ENV);
      const ow = s * 0.05;
      dropShadow(c, T, "rgba(0,0,0,.55)", s * 0.12, 0, s * 0.04, () => { c.strokeStyle = c.fillStyle = p.edge; T.stroke(c, ow * 2.2); T.fill(c); });
      c.strokeStyle = "#e9eef5"; T.stroke(c, ow * 1.15);
      c.strokeStyle = p.edge; T.stroke(c, ow * 0.7);
      const surf = metal(T, env, { bevel: 0.02 + pct(p.bevel) * 0.07, depth: 1.1, reflect: 0.55, amb: 0.75, spec: 0.55, hard: 30 });
      c.drawImage(surf, 0, 0);
      glints(c, T, Math.round(pct(p.shine) * 5), seed);
    }
  },

  fire: {
    name: "Fire", font: "anton",
    params: [
      { k: "height", type: "range", label: "Flames", v: 55 },
      { k: "lick", type: "range", label: "Turbulence", v: 50 },
      { k: "pal", type: "choice", label: "Colour", v: "fire", opts: [["fire", "Fire"], ["blue", "Gas"], ["green", "Toxic"], ["violet", "Violet"]] },
      { k: "seed", type: "seed", label: "Flames" }
    ],
    pad: (L, p) => { const s = L.size; return { l: s * 0.3, r: s * 0.3, t: s * (0.15 + (0.25 + pct(p.height) * 1.05) * 1.35), b: s * 0.15 }; },
    draw(c, T, p, seed) {
      const s = T.size;
      const PAL = {
        fire: { ramp: [[0, "#3a0500", 0], [0.12, "#7a0d00", 0.55], [0.3, "#d42a00"], [0.5, "#ff6a00"], [0.72, "#ffad1f"], [0.9, "#ffe27a"], [1, "#fff8e0"]],
                text: [[0, "#ff7a00"], [0.5, "#ffc23a"], [1, "#fff6c8"]], rim: "#5a0f00" },
        blue: { ramp: [[0, "#020b3a", 0], [0.12, "#06207a", 0.55], [0.3, "#0d47d4"], [0.5, "#2a8cff"], [0.72, "#6fd0ff"], [0.9, "#c8f3ff"], [1, "#ffffff"]],
                text: [[0, "#2a8cff"], [0.5, "#8fe0ff"], [1, "#ffffff"]], rim: "#041a5c" },
        green: { ramp: [[0, "#022b05", 0], [0.12, "#06540d", 0.55], [0.3, "#16a31c"], [0.5, "#45e02e"], [0.72, "#a8ff4a"], [0.9, "#e6ffa8"], [1, "#fbffe8"]],
                 text: [[0, "#3fd62a"], [0.5, "#b4ff5c"], [1, "#f6ffd6"]], rim: "#0b3d06" },
        violet: { ramp: [[0, "#1d0236", 0], [0.12, "#43087a", 0.55], [0.3, "#8a1fd4"], [0.5, "#c04dff"], [0.72, "#ff7af0"], [0.9, "#ffd0f6"], [1, "#fff4fc"]],
                  text: [[0, "#b04dff"], [0.5, "#ff9af2"], [1, "#fff0fb"]], rim: "#2a0650" }
      }[p.pal];
      /* The flame field, at reduced resolution: softer, and quick. Each
         point's heat is how far it sits above the text, against how much
         fuel that column has. Fuel is noise along the line, so flames rise
         as tongues that narrow to a point where the fuel runs out, and the
         columns are swayed by more noise as they climb. */
      const f = Math.max(2, Math.round(s / 70)), fw = Math.ceil(T.W / f), fh = Math.ceil(T.H / f);
      const small = canvas(fw, fh), sc = ctx2d(small);
      sc.scale(1 / f, 1 / f); sc.fillStyle = "#fff"; T.fill(sc);
      const src = sc.getImageData(0, 0, fw, fh).data;
      const INF = 1e9, D = new Float32Array(fw * fh);
      for (let y = fh - 1; y >= 0; y--) {
        for (let x = 0; x < fw; x++) {
          const i = y * fw + x, a = src[i * 4 + 3];
          D[i] = a > 127 ? 0 : y === fh - 1 ? INF : D[i + fw] + 1;
        }
      }
      const cells = s / f, n = noise2(seed), n2 = noise2(seed + 7), n3 = noise2(seed + 13);
      const L = cells * (0.25 + pct(p.height) * 1.05);
      const fa = (1.4 + pct(p.lick) * 2.6) / cells;
      const amp = cells * (0.05 + pct(p.lick) * 0.22);
      const F = new Float32Array(fw * fh);
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          const i = y * fw + x;
          if (D[i] === 0) { F[i] = 1; continue; }
          const xs = x + (n2(x * fa * 0.45, y * fa * 0.7) - 0.5) * 2 * amp;
          const xi = clamp(Math.round(xs), 0, fw - 1), d = D[y * fw + xi];
          if (d >= INF) { continue; }
          const fuel = Math.pow(n(xs * fa, y * fa * 0.1), 1.15) * 1.55;
          let v = 1 - d / (L * fuel + 0.001);
          if (v <= 0) { continue; }
          v *= 0.82 + 0.36 * (n3(x * fa * 2.2, y * fa * 1.3) - 0.5);
          F[i] = clamp(v, 0, 1);
        }
      }
      const pal = ramp(PAL.ramp);
      const Fs = blur(F, fw, fh, Math.max(1, cells * 0.025));
      const img = sc.createImageData(fw, fh), d = img.data;
      for (let i = 0; i < F.length; i++) {
        const t = clamp(Math.max(Fs[i], F[i] * 0.6), 0, 1), e = Math.round(Math.pow(t, 0.85) * 255) * 4;
        d[i * 4] = pal[e]; d[i * 4 + 1] = pal[e + 1]; d[i * 4 + 2] = pal[e + 2];
        d[i * 4 + 3] = pal[e + 3] * smooth(0.02, 0.3, t);
      }
      sc.setTransform(1, 0, 0, 1, 0, 0); sc.clearRect(0, 0, fw, fh); sc.putImageData(img, 0, 0);
      c.save(); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high";
      c.shadowColor = rgba(PAL.ramp[3][1], 0.7); c.shadowBlur = s * 0.25;
      c.drawImage(small, 0, 0, fw * f, fh * f);
      c.shadowColor = "transparent"; c.shadowBlur = 0;
      /* a second, brighter pass laid over with screen: the heart of the flame */
      c.globalCompositeOperation = "screen"; c.globalAlpha = 0.45; c.drawImage(small, 0, 0, fw * f, fh * f);
      c.restore();
      /* the letters themselves, white hot at the foot */
      glow(c, T, PAL.text[1][1], 0.9, s * 0.12, (cc) => T.fill(cc));
      c.strokeStyle = PAL.rim; T.stroke(c, s * 0.03);
      fillLines(c, T, PAL.text.map(([t, col]) => [t, col]), 0, 0, 0.05, 0.05);
      /* flames licking back over the tops of the letters */
      const over = canvas(T.W, T.H), oc = over.getContext("2d");
      for (const ln of T.lines) {
        const [a, b] = T.band(ln), g = oc.createLinearGradient(0, a, 0, a + (b - a) * 0.6);
        g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)");
        oc.fillStyle = g; oc.fillRect(0, a - s * 0.3, T.W, (b - a) * 0.6 + s * 0.3);
      }
      oc.globalCompositeOperation = "source-in";
      oc.drawImage(small, 0, -s * 0.05, fw * f, fh * f);
      oc.globalCompositeOperation = "destination-in"; oc.fillStyle = "#fff"; T.fill(oc);
      c.save(); c.globalAlpha = 0.6; c.drawImage(over, 0, 0); c.restore();
    }
  },

  gold: {
    name: "Gold", font: "playfair-display",
    params: [
      { k: "colour", type: "color", label: "Metal", v: "#d9a521" },
      { k: "bevel", type: "range", label: "Bevel", v: 50 },
      { k: "shine", type: "range", label: "Shine", v: 55 },
      { k: "glints", type: "range", label: "Glints", v: 30 }
    ],
    pad: (L) => { const g = L.size * 0.22; return { l: g, r: g, t: g, b: g * 1.2 }; },
    draw(c, T, p, seed) {
      const s = T.size, b = p.colour;
      const env = ramp([[0, shade(b, 0.55)], [0.22, shade(b, 0.15)], [0.45, shade(b, -0.42)], [0.6, shade(b, 0.05)],
        [0.78, shade(b, 0.45)], [1, shade(b, -0.25)]]);
      const edge = shade(b, -0.72);
      dropShadow(c, T, "rgba(0,0,0,.6)", s * 0.1, 0, s * 0.05, () => { c.fillStyle = c.strokeStyle = edge; T.stroke(c, s * 0.05); T.fill(c); });
      c.strokeStyle = shade(b, 0.2); T.stroke(c, s * 0.03);
      c.strokeStyle = edge; T.stroke(c, s * 0.012);
      const surf = metal(T, env, { bevel: 0.015 + pct(p.bevel) * 0.06, depth: 1.3, reflect: 0.45, amb: 0.55, spec: 0.25 + pct(p.shine) * 0.75, hard: 18 });
      c.drawImage(surf, 0, 0);
      glints(c, T, Math.round(pct(p.glints) * 5), seed);
    }
  },

  outline: {
    name: "Outline", font: "luckiest-guy",
    params: [
      { k: "fill", type: "color", label: "Fill", v: "#ffffff" },
      { k: "line", type: "color", label: "Line", v: "#ff3b6b" },
      { k: "width", type: "range", label: "Width", v: 40 },
      { k: "style", type: "choice", label: "Style", v: "double", opts: [["single", "Single"], ["double", "Double"], ["hollow", "Hollow"]] }
    ],
    pad: (L, p) => { const w = L.size * (0.01 + pct(p.width) * 0.05) * 3 + L.size * 0.06; return { l: w, r: w, t: w, b: w }; },
    rings(p, s) {
      const w = s * (0.01 + pct(p.width) * 0.05);
      if (p.style === "single") { return { rings: [[p.line, w * 2]], fill: p.fill }; }
      if (p.style === "hollow") { return { rings: [[p.line, w]], fill: null }; }
      return { rings: [[p.line, w * 5.2], [p.fill, w * 3.4], [p.line, w * 1.6]], fill: p.fill };
    },
    draw(c, T, p) {
      const { rings, fill } = this.rings(p, T.size);
      if (fill) { dropShadow(c, T, "rgba(0,0,0,.35)", T.size * 0.06, 0, T.size * 0.03, () => { c.strokeStyle = rings[0][0]; T.stroke(c, rings[0][1]); }); }
      for (const [col, w] of rings) { c.strokeStyle = col; T.stroke(c, w); }
      if (fill) { c.fillStyle = fill; T.fill(c); }
    },
    svg(S, p) {
      const { rings, fill } = this.rings(p, S.size);
      let body = "";
      for (const [col, w] of rings) { body += `<path d="${S.d}" fill="none" stroke="${col}" stroke-width="${w.toFixed(2)}" stroke-linejoin="round" stroke-linecap="round"/>`; }
      if (fill) { body += `<path d="${S.d}" fill="${fill}"/>`; }
      return { defs: "", body };
    }
  },

  extrude: {
    name: "3D extrude", font: "bungee",
    params: [
      { k: "face", type: "color", label: "Face", v: "#ffd23f" },
      { k: "side", type: "color", label: "Side", v: "#e8452c" },
      { k: "depth", type: "range", label: "Depth", v: 50 },
      { k: "angle", type: "range", label: "Angle", v: 50, min: 0, max: 100 }
    ],
    geo(p, s) {
      const depth = s * (0.04 + pct(p.depth) * 0.26);
      const a = (pct(p.angle) * 360 - 135) * Math.PI / 180;
      return { depth, dx: Math.cos(a), dy: Math.sin(a) };
    },
    pad(L, p) {
      const { depth, dx, dy } = this.geo(p, L.size), m = L.size * 0.08;
      return { l: m + Math.max(0, -dx * depth), r: m + Math.max(0, dx * depth), t: m + Math.max(0, -dy * depth), b: m + Math.max(0, dy * depth) + L.size * 0.06 };
    },
    draw(c, T, p) {
      const s = T.size, { depth, dx, dy } = this.geo(p, s);
      const n = Math.max(1, Math.round(depth));
      const edge = shade(p.side, -0.75);
      /* a soft shadow at the far end, then the side, darker as it goes back */
      dropShadow(c, T, "rgba(0,0,0,.55)", s * 0.1, 0, 0, () => { c.fillStyle = edge; T.fill(c, dx * depth, dy * depth); });
      c.strokeStyle = edge;
      for (let i = n; i >= 1; i--) {
        const t = i / n;
        c.fillStyle = shade(p.side, -0.15 - 0.45 * t);
        T.fill(c, dx * i, dy * i);
      }
      /* a lit edge where the face meets the side */
      c.fillStyle = shade(p.side, 0.1); T.fill(c, dx * 1.5, dy * 1.5);
      c.strokeStyle = edge; T.stroke(c, s * 0.012, dx * n, dy * n);
      fillLines(c, T, [[0, shade(p.face, 0.35)], [0.55, p.face], [1, shade(p.face, -0.12)]]);
      c.strokeStyle = shade(p.face, -0.45); T.stroke(c, s * 0.008);
    },
    svg(S, p) {
      const s = S.size, { depth, dx, dy } = this.geo(p, s);
      const n = Math.max(1, Math.round(depth)), edge = shade(p.side, -0.75);
      let body = `<g filter="url(#sh)"><use href="#t" fill="${edge}" transform="translate(${(dx * depth).toFixed(2)} ${(dy * depth).toFixed(2)})"/></g>`;
      for (let i = n; i >= 1; i--) {
        body += `<use href="#t" fill="${shade(p.side, -0.15 - 0.45 * (i / n))}" transform="translate(${(dx * i).toFixed(2)} ${(dy * i).toFixed(2)})"/>`;
      }
      body += `<use href="#t" fill="${shade(p.side, 0.1)}" transform="translate(${(dx * 1.5).toFixed(2)} ${(dy * 1.5).toFixed(2)})"/>`;
      body += S.lines.map((ln, i) => `<path d="${ln.d}" fill="url(#fg${i})" stroke="${shade(p.face, -0.45)}" stroke-width="${(s * 0.008).toFixed(2)}" stroke-linejoin="round"/>`).join("");
      const defs = `<path id="t" d="${S.d}"/><filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${(s * 0.05).toFixed(2)}"/></filter>` +
        S.grads("fg", [[0, shade(p.face, 0.35)], [0.55, p.face], [1, shade(p.face, -0.12)]]);
      return { defs, body };
    }
  },

  retro: {
    name: "Retro 80s", font: "orbitron",
    params: [
      { k: "pal", type: "choice", label: "Palette", v: "sunset", opts: [["sunset", "Sunset"], ["chrome", "Chrome"], ["miami", "Miami"]] },
      { k: "glow", type: "range", label: "Glow", v: 55 },
      { k: "slant", type: "range", label: "Slant", v: 45 },
      { k: "stripes", type: "choice", label: "Stripes", v: "on", opts: [["on", "On"], ["off", "Off"]] }
    ],
    PALS: {
      sunset: { fill: [[0, "#fff4a3"], [0.35, "#ffb63b"], [0.68, "#ff4f7b"], [1, "#b81f9d"]], glow: "#ff2fb4", rim: "#ffffff", dark: "#1c0532" },
      chrome: { fill: [[0, "#0c1c56"], [0.42, "#7fd0ff"], [0.5, "#ffffff"], [0.53, "#ff52d9"], [1, "#3a0a5c"]], glow: "#22d3ff", rim: "#e9fbff", dark: "#0b0726" },
      miami: { fill: [[0, "#7dfff2"], [0.5, "#34b6ff"], [1, "#ff5ec4"]], glow: "#ff5ec4", rim: "#ffffff", dark: "#120a2e" }
    },
    k: (p) => Math.tan(pct(p.slant) * 18 * Math.PI / 180),
    pad(L, p) {
      const g = L.size * (0.15 + pct(p.glow) * 0.7), sk = this.k(p) * (L.ink.b - L.ink.t) / 2;
      return { l: g + sk, r: g + sk, t: g, b: g };
    },
    stripes(T) {
      const out = [];
      for (const ln of T.lines) {
        if (!ln.s) { continue; }
        const [a, b] = T.band(ln), h = b - a;
        for (let i = 0; i < 5; i++) {
          const y = a + h * (0.5 + i * 0.105), gh = T.size * 0.008 * (i + 1.2);
          out.push([y, gh]);
        }
      }
      return out;
    },
    draw(c, T, p) {
      const s = T.size, P = this.PALS[p.pal], k = this.k(p), cy = (T.ink.t + T.ink.b) / 2;
      const sk = (cc) => cc.setTransform(1, 0, -k, 1, k * cy, 0);
      const g = pct(p.glow), ow = s * 0.045;
      sk(c);
      glow(c, T, P.glow, 0.7, s * (0.12 + g * 0.6), (cc) => T.stroke(cc, ow));
      glow(c, T, P.glow, 1, s * (0.03 + g * 0.08), (cc) => T.stroke(cc, ow));
      c.strokeStyle = c.fillStyle = P.dark; T.stroke(c, ow * 2); T.fill(c);
      const lay = canvas(T.W, T.H), lc = lay.getContext("2d");
      sk(lc); fillLines(lc, T, P.fill);
      if (p.stripes === "on") {
        lc.globalCompositeOperation = "destination-out"; lc.setTransform(1, 0, 0, 1, 0, 0);
        for (const [y, gh] of this.stripes(T)) { lc.fillRect(0, y, T.W, gh); }
      }
      c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(lay, 0, 0);
      sk(c); c.strokeStyle = P.rim; T.stroke(c, s * 0.012);
      c.setTransform(1, 0, 0, 1, 0, 0);
    },
    svg(S, p) {
      const s = S.size, P = this.PALS[p.pal], k = this.k(p), cy = (S.ink.t + S.ink.b) / 2, g = pct(p.glow), ow = s * 0.045;
      const tf = `matrix(1 0 ${(-k).toFixed(4)} 1 ${(k * cy).toFixed(2)} 0)`;
      const f = (id, b) => `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${(b / 2).toFixed(2)}"/></filter>`;
      let mask = "";
      if (p.stripes === "on") {
        mask = `<mask id="st" maskUnits="userSpaceOnUse" x="0" y="0" width="${S.W}" height="${S.H}"><rect width="${S.W}" height="${S.H}" fill="#fff"/>` +
          this.stripes(S).map(([y, gh]) => `<rect x="0" y="${y.toFixed(2)}" width="${S.W}" height="${gh.toFixed(2)}" fill="#000"/>`).join("") + `</mask>`;
      }
      const defs = f("g1", s * (0.12 + g * 0.6)) + f("g2", s * (0.03 + g * 0.08)) + S.grads("rg", P.fill) + mask;
      const st = (col, w, extra = "") => `<path d="${S.d}" fill="none" stroke="${col}" stroke-width="${w.toFixed(2)}" stroke-linejoin="round" stroke-linecap="round" ${extra}/>`;
      const fills = S.lines.map((ln, i) => `<path d="${ln.d}" fill="url(#rg${i})" transform="${tf}"/>`).join("");
      const body = `<g transform="${tf}">${st(P.glow, ow, 'filter="url(#g1)" opacity=".7"')}${st(P.glow, ow, 'filter="url(#g2)"')}` +
        `${st(P.dark, ow * 2)}<path d="${S.d}" fill="${P.dark}"/></g>` +
        `<g${mask ? ' mask="url(#st)"' : ""}>${fills}</g><g transform="${tf}">${st(P.rim, s * 0.012)}</g>`;
      return { defs, body };
    }
  },

  comic: {
    name: "Comic", font: "bangers",
    params: [
      { k: "fill", type: "color", label: "Fill", v: "#ffd400" },
      { k: "dots", type: "color", label: "Dots", v: "#ff5a1f" },
      { k: "line", type: "range", label: "Outline", v: 50 },
      { k: "depth", type: "range", label: "Shadow", v: 45 }
    ],
    geo: (p, s) => ({ ow: s * (0.015 + pct(p.line) * 0.05), dep: s * pct(p.depth) * 0.12, gap: s * 0.062 }),
    pad(L, p) {
      const { ow, dep } = this.geo(p, L.size), m = ow * 1.2 + L.size * 0.05;
      return { l: m, r: m + dep * 0.71, t: m, b: m + dep * 0.71 };
    },
    dots(T, gap) {
      /* a 45 degree halftone, dots growing toward each line's baseline */
      const out = [], step = gap, h = step * 0.5;
      for (const ln of T.lines) {
        if (!ln.s) { continue; }
        const [a, b] = T.band(ln);
        const y0 = a - T.size * 0.25, y1 = b + T.size * 0.3;
        let row = 0;
        for (let y = y0; y < y1; y += h, row++) {
          const t = clamp((y - a) / (b - a), 0, 1.1);
          const r = step * (0.12 + 0.36 * t);
          for (let x = T.ink.l - step + (row % 2) * step / 2; x < T.ink.r + step; x += step) { out.push([x, y, r]); }
        }
      }
      return out;
    },
    draw(c, T, p) {
      const s = T.size, { ow, dep, gap } = this.geo(p, s);
      const n = Math.max(0, Math.round(dep / 0.71 / 1));
      c.fillStyle = c.strokeStyle = "#000";
      for (let i = n; i >= 1; i--) { const d = i * 0.71; T.stroke(c, ow * 2, d, d); T.fill(c, d, d); }
      T.stroke(c, ow * 2);
      c.fillStyle = p.fill; T.fill(c);
      const lay = canvas(T.W, T.H), lc = lay.getContext("2d");
      lc.fillStyle = p.dots;
      for (const [x, y, r] of this.dots(T, gap)) { lc.beginPath(); lc.arc(x, y, r, 0, Math.PI * 2); lc.fill(); }
      lc.globalCompositeOperation = "destination-in"; lc.fillStyle = "#fff"; T.fill(lc);
      c.drawImage(lay, 0, 0);
      /* a white flick of highlight inside the top left of each letter */
      const hi = canvas(T.W, T.H), hc = hi.getContext("2d");
      hc.fillStyle = "#fff"; T.fill(hc);
      hc.globalCompositeOperation = "destination-out"; T.fill(hc, s * 0.022, s * 0.03);
      hc.globalCompositeOperation = "destination-in"; T.fill(hc);
      c.save(); c.globalAlpha = 0.9; c.drawImage(hi, 0, 0); c.restore();
    },
    svg(S, p) {
      const s = S.size, { ow, dep, gap } = this.geo(p, s);
      const n = Math.max(0, Math.round(dep / 0.71));
      let body = "";
      for (let i = n; i >= 1; i--) { const d = (i * 0.71).toFixed(2); body += `<use href="#t" transform="translate(${d} ${d})"/>`; }
      body = `<g fill="#000" stroke="#000" stroke-width="${(ow * 2).toFixed(2)}" stroke-linejoin="round">${body}<use href="#t"/></g>`;
      body += `<use href="#t" fill="${p.fill}"/>`;
      body += `<g clip-path="url(#cl)" fill="${p.dots}">` + this.dots(S, gap).map(([x, y, r]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}"/>`).join("") + "</g>";
      return { defs: `<path id="t" d="${S.d}"/><clipPath id="cl"><path d="${S.d}"/></clipPath>`, body };
    }
  },

  pixel: {
    name: "Pixel", font: "archivo-black",
    params: [
      { k: "cell", type: "range", label: "Pixel size", v: 40 },
      { k: "top", type: "color", label: "Top", v: "#7cf5ff" },
      { k: "bottom", type: "color", label: "Bottom", v: "#3b5bff" },
      { k: "edge", type: "color", label: "Outline", v: "#120a3a" }
    ],
    pad: (L, p) => { const c = L.size * (0.03 + pct(p.cell) * 0.07); return { l: c * 3, r: c * 4, t: c * 3, b: c * 4 }; },
    /* The cell grid: the text drawn small, each pixel on or off, then the
       outline and shadow worked out cell by cell. Shared by PNG and SVG. */
    grid(T, p) {
      const cs = T.size * (0.03 + pct(p.cell) * 0.07);
      const gw = Math.ceil(T.W / cs), gh = Math.ceil(T.H / cs);
      const m = canvas(gw, gh), mc = ctx2d(m);
      mc.scale(1 / cs, 1 / cs); mc.fillStyle = "#fff"; T.fill(mc);
      const a = mc.getImageData(0, 0, gw, gh).data;
      const on = new Uint8Array(gw * gh);
      for (let i = 0; i < on.length; i++) { on[i] = a[i * 4 + 3] > 110 ? 1 : 0; }
      const at = (x, y) => (x < 0 || y < 0 || x >= gw || y >= gh ? 0 : on[y * gw + x]);
      const cells = [];
      const bands = 4, rows = new Float32Array(gh);
      const pos = rowPos(T);
      for (let y = 0; y < gh; y++) { rows[y] = pos[Math.min(T.H - 1, Math.floor((y + 0.5) * cs))]; }
      const ramp = (t) => mix(p.top, p.bottom, Math.round(clamp(t, 0, 1) * (bands - 1)) / (bands - 1));
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          if (at(x, y)) {
            const lit = !at(x, y - 1);
            cells.push([x, y, lit ? shade(ramp(rows[y]), 0.55) : ramp(rows[y])]);
          } else {
            let edge = false;
            for (let j = -1; j <= 1 && !edge; j++) { for (let i = -1; i <= 1; i++) { if (at(x + i, y + j)) { edge = true; break; } } }
            if (edge) { cells.push([x, y, p.edge]); }
            else if (at(x - 2, y - 2) || at(x - 1, y - 2) || at(x - 2, y - 1)) { cells.push([x, y, shade(p.edge, 0.12)]); }
          }
        }
      }
      return { cs, cells };
    },
    draw(c, T, p) {
      const { cs, cells } = this.grid(T, p);
      for (const [x, y, col] of cells) {
        c.fillStyle = col;
        const x0 = Math.round(x * cs), y0 = Math.round(y * cs);
        c.fillRect(x0, y0, Math.round((x + 1) * cs) - x0, Math.round((y + 1) * cs) - y0);
      }
    },
    svgRaster: true
  },

  glitch: {
    name: "Glitch", font: "jetbrains-mono",
    params: [
      { k: "colour", type: "color", label: "Colour", v: "#f5f5f7" },
      { k: "amount", type: "range", label: "Intensity", v: 35 },
      { k: "split", type: "range", label: "Channel split", v: 45 },
      { k: "seed", type: "seed", label: "Pattern" }
    ],
    pad: (L, p) => { const g = L.size * (0.12 + pct(p.amount) * 0.3); return { l: g, r: g, t: L.size * 0.12, b: L.size * 0.12 }; },
    draw(c, T, p, seed) {
      const W = T.W, H = T.H, s = T.size, k = pct(p.amount), r = rng(seed);
      const src = canvas(W, H), scx = ctx2d(src);
      scx.fillStyle = p.colour; T.fill(scx);
      const sd = scx.getImageData(0, 0, W, H).data;
      /* bands of rows, some slipped sideways, each with its own channel split */
      const bands = [];
      for (let y = 0; y < H;) {
        const bh = Math.max(2, Math.round(s * (0.045 + r() * 0.17)));
        const shift = r() < 0.28 ? Math.round((r() * 2 - 1) * k * s * 0.32) : 0;
        const ch = Math.round(s * (0.006 + pct(p.split) * 0.05) * (0.4 + r() * 0.9));
        bands.push([y, Math.min(H, y + bh), shift, ch]); y += bh;
      }
      const out = scx.createImageData(W, H), od = out.data;
      const cl = (v) => (v < 0 ? 0 : v >= W ? W - 1 : v);
      for (const [y0, y1, shift, ch] of bands) {
        for (let y = y0; y < y1; y++) {
          for (let x = 0; x < W; x++) {
            const o = (y * W + x) * 4, row = y * W;
            const ir = (row + cl(x - shift - ch)) * 4, ig = (row + cl(x - shift)) * 4, ib = (row + cl(x - shift + ch)) * 4;
            const ar = sd[ir + 3], ag = sd[ig + 3], ab = sd[ib + 3];
            const a = Math.max(ar, ag, ab);
            if (!a) { continue; }
            od[o] = sd[ir] * ar / a; od[o + 1] = sd[ig + 1] * ag / a; od[o + 2] = sd[ib + 2] * ab / a;
            od[o + 3] = a;
          }
        }
      }
      scx.putImageData(out, 0, 0);
      c.drawImage(src, 0, 0);
      /* slivers of the text copied out of place, and blocks of channel colour */
      const blocks = Math.floor(k * 8);
      const COLS = ["#ff2a4f", "#21f0ff", "#ffffff", p.colour];
      for (let b = 0; b < blocks; b++) {
        const bw = s * (0.15 + r() * 0.6), bh = s * (0.03 + r() * 0.08);
        const bx = T.ink.l + r() * (T.ink.r - T.ink.l), by = T.ink.t + r() * (T.ink.b - T.ink.t);
        if (r() < 0.55) {
          c.drawImage(src, bx, by, bw, bh, bx + (r() * 2 - 1) * s * 0.4 * k, by, bw, bh);
        } else {
          c.fillStyle = rgba(COLS[Math.floor(r() * COLS.length)], 0.35 + r() * 0.5);
          c.fillRect(bx, by, bw * 0.5, bh * 0.6);
        }
      }
    }
  }
};

/* ---------- canvas render ---------- */
const MAX_AREA = 16e6; /* WebKit refuses a canvas over 16.7 million pixels */

export function render(o, scale) {
  const fx = EFFECTS[o.fx];
  let size = o.size * scale;
  let L, pad, W, H, m;
  for (let tries = 0; tries < 4; tries++) {
    L = layout(o.text, o.family, size, o.align);
    pad = fx.pad(L, o.p);
    m = size * (o.bg.type === "none" ? 0.04 : 0.32);
    W = Math.ceil(L.ink.r - L.ink.l + pad.l + pad.r + 2 * m);
    H = Math.ceil(L.ink.b - L.ink.t + pad.t + pad.b + 2 * m);
    if (W * H <= MAX_AREA) { break; }
    size *= Math.sqrt(MAX_AREA / (W * H)) * 0.97;
  }
  const ox = -L.ink.l + pad.l + m, oy = -L.ink.t + pad.t + m;
  const T = placed(L, ox, oy, W, H);
  const lay = canvas(W, H), lc = lay.getContext("2d");
  fx.draw(lc, T, o.p, o.seed);
  const out = canvas(W, H), c = out.getContext("2d");
  paintBg(c, o.bg, W, H);
  c.drawImage(lay, 0, 0);
  out.dataset.scale = String(size / o.size);
  return out;
}

function paintBg(c, bg, W, H) {
  if (bg.type === "colour") { c.fillStyle = bg.a; c.fillRect(0, 0, W, H); }
  if (bg.type === "gradient") {
    const a = (bg.angle || 0) * Math.PI / 180, cx = W / 2, cy = H / 2;
    const r = Math.abs(W / 2 * Math.sin(a)) + Math.abs(H / 2 * Math.cos(a));
    /* CSS angles: 0 points up, 90 right, 180 down */
    const g = c.createLinearGradient(cx - Math.sin(a) * r, cy + Math.cos(a) * r, cx + Math.sin(a) * r, cy - Math.cos(a) * r);
    g.addColorStop(0, bg.a); g.addColorStop(1, bg.b);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  }
}

/* ---------- SVG ----------
   The same layout worked out from the font file itself. Lines are placed by
   opentype.js; when its own shaping trips on a lookup it does not support,
   the glyphs are placed one by one with pair kerning instead. */
function linePath(font, s, x, y, size) {
  try {
    return font.getPath(s, x, y, size, { kerning: true });
  } catch (e) {
    const P = new (font.getPath("", 0, 0, size).constructor)();
    const k = size / font.unitsPerEm;
    let pen = x, prev = null;
    for (const ch of s) {
      const g = font.charToGlyph(ch);
      if (prev) {
        let kv = 0;
        try { kv = font.getKerningValue(prev, g); } catch (e2) { /* none */ }
        if (Number.isFinite(kv)) { pen += kv * k; }
      }
      P.extend(g.getPath(pen, y, size));
      pen += (g.advanceWidth || 0) * k; prev = g;
    }
    return P;
  }
}
/* opentype.js 2.0's own toPathData writes NaN for some points whose
   commands are perfectly good, so the path is written out here */
function pathData(p) {
  const n = (v) => String(Math.round(v * 100) / 100);
  let d = "";
  for (const c of p.commands) {
    if (c.type === "M" || c.type === "L") { d += c.type + n(c.x) + " " + n(c.y); }
    else if (c.type === "Q") { d += "Q" + n(c.x1) + " " + n(c.y1) + " " + n(c.x) + " " + n(c.y); }
    else if (c.type === "C") { d += "C" + n(c.x1) + " " + n(c.y1) + " " + n(c.x2) + " " + n(c.y2) + " " + n(c.x) + " " + n(c.y); }
    else if (c.type === "Z") { d += "Z"; }
  }
  return d;
}
function advance(font, s, size) {
  try { const w = font.getAdvanceWidth(s, size, { kerning: true }); if (Number.isFinite(w)) { return w; } } catch (e) { /* added up by hand below */ }
  const k = size / font.unitsPerEm; let w = 0;
  for (const ch of s) { w += (font.charToGlyph(ch).advanceWidth || 0) * k; }
  return w;
}

export function svgOf(o, font) {
  const fx = EFFECTS[o.fx], size = o.size, lh = 1.12;
  const H0 = font.charToGlyph("H").getBoundingBox();
  const capH = (H0.y2 || font.ascender * 0.7) * size / font.unitsPerEm;
  const lines = [];
  let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
  o.text.split("\n").forEach((s, i) => {
    const y = i * size * lh, w = advance(font, s, size);
    const x = o.align === "left" ? 0 : o.align === "right" ? -w : -w / 2;
    const path = linePath(font, s, x, y, size), bb = path.getBoundingBox();
    if (s.trim() && isFinite(bb.x1)) {
      l = Math.min(l, bb.x1); r = Math.max(r, bb.x2); t = Math.min(t, Math.min(bb.y1, y - capH)); b = Math.max(b, Math.max(bb.y2, y));
    }
    lines.push({ s, x, y, path });
  });
  if (!isFinite(l)) { l = 0; r = size; t = -capH; b = 0; }
  const L = { ink: { l, r, t, b }, size, capH };
  const pad = fx.pad(L, o.p), m = size * (o.bg.type === "none" ? 0.04 : 0.32);
  const W = Math.ceil(r - l + pad.l + pad.r + 2 * m), H = Math.ceil(b - t + pad.t + pad.b + 2 * m);
  const ox = -l + pad.l + m, oy = -t + pad.t + m;
  const S = {
    size, capH, W, H,
    ink: { l: l + ox, r: r + ox, t: t + oy, b: b + oy },
    lines: lines.map((ln) => {
      const p = linePath(font, ln.s, ln.x + ox, ln.y + oy, size);
      return { s: ln.s, y: ln.y + oy, d: pathData(p) };
    }),
    band: (ln) => [ln.y - capH, ln.y]
  };
  S.d = S.lines.map((x) => x.d).join("");
  S.lines = S.lines.filter((x) => x.s.trim());
  S.grads = (id, stops) => S.lines.map((ln, i) => {
    const [a, bb] = S.band(ln);
    return `<linearGradient id="${id}${i}" gradientUnits="userSpaceOnUse" x1="0" y1="${a.toFixed(2)}" x2="0" y2="${bb.toFixed(2)}">` +
      stops.map(([tt, col]) => `<stop offset="${tt}" stop-color="${col}"/>`).join("") + "</linearGradient>";
  }).join("");
  const { defs, body } = fx.svg(S, o.p);
  return finishSvg(W, H, o.bg, defs, body);
}

/* pixel art is squares, so its SVG is squares: the same grid the canvas
   drew, one rect per run of a colour */
export function svgPixel(o) {
  const fx = EFFECTS.pixel;
  const L = layout(o.text, o.family, o.size, o.align);
  const pad = fx.pad(L, o.p), m = o.size * (o.bg.type === "none" ? 0.04 : 0.32);
  const W = Math.ceil(L.ink.r - L.ink.l + pad.l + pad.r + 2 * m), H = Math.ceil(L.ink.b - L.ink.t + pad.t + pad.b + 2 * m);
  const T = placed(L, -L.ink.l + pad.l + m, -L.ink.t + pad.t + m, W, H);
  const { cs, cells } = fx.grid(T, o.p);
  const byRow = new Map();
  for (const [x, y, col] of cells) { const k = y; if (!byRow.has(k)) { byRow.set(k, []); } byRow.get(k).push([x, col]); }
  let body = "";
  for (const [y, row] of byRow) {
    row.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < row.length;) {
      let j = i;
      while (j + 1 < row.length && row[j + 1][0] === row[j][0] + 1 && row[j + 1][1] === row[i][1]) { j++; }
      body += `<rect x="${(row[i][0] * cs).toFixed(2)}" y="${(y * cs).toFixed(2)}" width="${((j - i + 1) * cs).toFixed(2)}" height="${cs.toFixed(2)}" fill="${row[i][1]}"/>`;
      i = j + 1;
    }
  }
  return finishSvg(W, H, o.bg, "", `<g shape-rendering="crispEdges">${body}</g>`);
}

function finishSvg(W, H, bg, defs, body) {
  let back = "";
  if (bg.type === "colour") { back = `<rect width="${W}" height="${H}" fill="${bg.a}"/>`; }
  if (bg.type === "gradient") {
    const a = (bg.angle || 0) * Math.PI / 180, cx = W / 2, cy = H / 2;
    const r = Math.abs(W / 2 * Math.sin(a)) + Math.abs(H / 2 * Math.cos(a));
    defs += `<linearGradient id="bg" gradientUnits="userSpaceOnUse" x1="${(cx - Math.sin(a) * r).toFixed(1)}" y1="${(cy + Math.cos(a) * r).toFixed(1)}" x2="${(cx + Math.sin(a) * r).toFixed(1)}" y2="${(cy - Math.cos(a) * r).toFixed(1)}"><stop offset="0" stop-color="${bg.a}"/><stop offset="1" stop-color="${bg.b}"/></linearGradient>`;
    back = `<rect width="${W}" height="${H}" fill="url(#bg)"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    (defs ? `<defs>${defs}</defs>` : "") + back + body + "</svg>\n";
}
