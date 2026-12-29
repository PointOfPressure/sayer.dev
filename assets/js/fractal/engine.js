/* Fractal engine.

   WHAT THIS IS, HONESTLY
   The maths here is not mine. Rendering the Mandelbrot set past the precision
   of a double is a solved problem, and the solution is perturbation theory:
   iterate one high-precision "reference" orbit on the CPU, then compute every
   pixel as a small offset from it in ordinary single precision. The offset is
   tiny, so single precision is plenty, and the GPU can do millions of them at
   once. That idea is K. I. Martin's, from 2013. The refinement that removes
   its one weakness, the glitches where a pixel's orbit strays too far from the
   reference, is Zhuoran's "rebasing", written up by Claude Heiland-Allen at
   mathr.co.uk in 2021 and 2022, and it is four lines: when the pixel's orbit
   passes closer to zero than the offset does, restart the reference index.

   This is not the state of the art and is not trying to be. Heiland-Allen's
   Fraktaler 3 does all of this and adds bivariate linear approximation and
   arbitrary precision, and it runs in a browser too, compiled to WebAssembly.
   What none of the existing ones are is an embeddable backend: they are whole
   applications carrying their own interface, so there was nothing here to
   call. What is lifted is the algorithm, which is published; the code is
   written from scratch against the descriptions.

   WHAT THAT BUYS
   The old viewer was a double-precision loop on the main thread, so it ran out
   of digits at 1e-13 and blocked the page while it drew. This one holds the
   view centre and the reference orbit in double-double (see dd.js) and stops
   at 1e-26, ten trillion times deeper. The stop is where the pair of doubles
   still resolves a thousandth of a pixel rather than where it finally fails,
   so the picture is sharp right up to the limit instead of quietly turning to
   porridge on the way. It draws in tiles on the GPU, so the page never blocks.

   Julia sets do not get perturbation. Rebasing depends on the reference orbit
   starting at zero, which is true for the Mandelbrot set and not for a Julia
   set, and the alternatives reintroduce exactly the glitches rebasing was
   invented to remove. Julia instead iterates in double-float, a pair of
   float32s, straight on the GPU: about 1e-12 of depth, no glitches, and a
   clean stop rather than a mush. That is a deliberate trade and the zoom is
   capped where it stops being honest.

   WHAT IS NOT HERE
   Two things a dedicated desktop renderer would have. Bivariate linear
   approximation, which skips runs of iterations wholesale and is the main
   remaining speed-up past about 1e-30, is not implemented; it is a large piece
   of work whose payoff starts below where this stops. And the reference is
   always the centre of the view, with no search for a better one. If the
   centre escapes early while something in frame needs tens of thousands of
   iterations, those pixels lose accuracy. In practice a deep zoom is aimed at
   the boundary and the centre's orbit is long, so it does not come up, but it
   is a real limit rather than an impossible case.                            */
window.Fractal = (function () {
  "use strict";

  var MAX_ITER = 200000;
  var DEPTH_LIMIT = { mandelbrot: 1e-26, julia: 1e-12 };
  var BAILOUT = 65536;                    /* radius^2; large keeps bands smooth */

  /* ===================== palettes ===================== */

  var PALETTES = {
    ultra: {
      name: "Ultra",
      inside: [4, 6, 12],
      stops: [[0, 7, 100], [32, 107, 203], [237, 255, 255], [255, 170, 0], [0, 2, 0]]
    },
    ember: {
      name: "Ember",
      inside: [10, 6, 6],
      stops: [[8, 4, 10], [120, 16, 22], [232, 92, 24], [255, 214, 140], [255, 255, 250],
              [150, 60, 30], [8, 4, 10]]
    },
    ice: {
      name: "Ice",
      inside: [6, 9, 16],
      stops: [[4, 10, 32], [16, 76, 140], [96, 190, 226], [236, 252, 255], [140, 170, 210],
              [20, 34, 74], [4, 10, 32]]
    },
    mono: {
      name: "Mono",
      inside: [0, 0, 0],
      stops: [[6, 6, 8], [70, 72, 80], [160, 164, 172], [246, 247, 250], [130, 134, 142],
              [28, 29, 34], [6, 6, 8]]
    },
    bloom: {
      name: "Bloom",
      inside: [10, 4, 14],
      stops: [[16, 4, 40], [104, 22, 132], [226, 74, 140], [255, 176, 120], [255, 246, 214],
              [90, 130, 180], [16, 4, 40]]
    },
    verdant: {
      name: "Verdant",
      inside: [4, 10, 8],
      stops: [[3, 14, 12], [16, 78, 54], [92, 176, 96], [226, 244, 178], [255, 252, 226],
              [58, 96, 70], [3, 14, 12]]
    }
  };

  var LUT_N = 1024;
  var lutCache = Object.create(null);
  function lutBytes(key) {
    if (lutCache[key]) { return lutCache[key]; }
    var pal = PALETTES[key] || PALETTES.ultra;
    var stops = pal.stops, n = stops.length - 1;
    var out = new Uint8Array(LUT_N * 4);
    for (var i = 0; i < LUT_N; i++) {
      var t = i / LUT_N * n;
      var a = Math.min(n - 1, Math.floor(t)), f = t - a;
      /* smoothstep between stops, so the bands do not show a crease where two
         straight ramps meet */
      var s = f * f * (3 - 2 * f);
      for (var c = 0; c < 3; c++) {
        out[i * 4 + c] = Math.round(stops[a][c] + (stops[a + 1][c] - stops[a][c]) * s);
      }
      out[i * 4 + 3] = 255;
    }
    lutCache[key] = out;
    return out;
  }

  /* ===================== reference orbit ===================== */

  /* Z(0) = 0, Z(n+1) = Z(n)^2 + C, in double-double, stopping when it escapes.
     Each entry goes to the GPU as two float32s per component: the low word is
     what stops a long orbit drifting a visible fraction of a pixel, since the
     error in Z feeds straight into every pixel that uses it. */
  function Orbit() {
    this.data = new Float32Array(0);
    this.len = 0;
    this.cx = null;
    this.cy = null;
    this.escaped = false;
  }

  Orbit.prototype.build = function (cx, cy, maxIter) {
    var same = this.cx && this.cx[0] === cx[0] && this.cx[1] === cx[1] &&
               this.cy[0] === cy[0] && this.cy[1] === cy[1];
    /* the orbit is a prefix of itself, so a deeper iteration count only ever
       extends it, and panning is the only thing that throws it away */
    if (same && (this.len >= maxIter + 1 || this.escaped)) { return; }

    if (this.data.length < (maxIter + 1) * 4) {
      this.data = new Float32Array((maxIter + 1) * 4);
    }
    var d = this.data;
    var zx = [0, 0], zy = [0, 0];
    var x2 = [0, 0], y2 = [0, 0], t = [0, 0], nx = [0, 0], ny = [0, 0];
    var D = window.DD;

    D.toF32(zx, d, 0);
    D.toF32(zy, d, 2);
    var n = 1;
    this.escaped = false;
    for (var i = 0; i < maxIter; i++) {
      D.mul(zx, zx, x2);
      D.mul(zy, zy, y2);
      D.sub(x2, y2, t);
      D.add(t, cx, nx);
      D.mul(zx, zy, t);
      D.mulD(t, 2, t);
      D.add(t, cy, ny);
      zx[0] = nx[0]; zx[1] = nx[1];
      zy[0] = ny[0]; zy[1] = ny[1];
      D.toF32(zx, d, n * 4);
      D.toF32(zy, d, n * 4 + 2);
      n++;
      /* Carried to the same bailout the pixels use, not to |Z| > 2. Stopping
         at 2 leaves the reference short of where a pixel sitting on top of it
         would still be iterating, which forces a rebase that has nothing to
         do with the pixel and costs precision for no reason. It is only two
         or three more steps: past 2 the orbit squares itself each time. */
      if (zx[0] * zx[0] + zy[0] * zy[0] > BAILOUT) { this.escaped = true; break; }
    }
    this.len = n;
    this.cx = [cx[0], cx[1]];
    this.cy = [cy[0], cy[1]];
  };

  /* ===================== shaders ===================== */

  var VS = [
    "#version 300 es",
    "in vec2 aPos;",
    "void main() { gl_Position = vec4(aPos, 0.0, 1.0); }"
  ].join("\n");

  var COMMON = [
    "#version 300 es",
    "precision highp float;",
    "precision highp int;",
    "precision highp sampler2D;",
    "uniform vec2 uRes;",
    "uniform float uScale;",
    "uniform int uMaxIter;",
    "uniform float uBailout;",
    "uniform float uLogB;",
    "out vec4 outColor;",
    /* r carries the smooth iteration count, g flags a point that never
       escaped. Colour is applied later, at present time, which is why the
       palette can change without recomputing anything. */
    "void emit(int n, float zz, bool esc) {",
    "  if (!esc) { outColor = vec4(0.0, 1.0, 0.0, 1.0); return; }",
    "  outColor = vec4(float(n) - log2(0.5 * log(zz) / uLogB), 0.0, 0.0, 1.0);",
    "}"
  ].join("\n");

  var FS_MANDEL = COMMON + "\n" + [
    "uniform sampler2D uOrbit;",
    "uniform int uOrbitW;",
    "uniform int uRefLen;",
    "vec4 refAt(int m) {",
    "  int row = m / uOrbitW;",
    "  return texelFetch(uOrbit, ivec2(m - row * uOrbitW, row), 0);",
    "}",
    "void main() {",
    "  vec2 dc = ((gl_FragCoord.xy - 0.5 * uRes) / uRes.y) * uScale;",
    "  vec2 dz = vec2(0.0);",
    "  int m = 0;",
    "  int n = 0;",
    "  float zz = 0.0;",
    "  bool esc = false;",
    "  for (int k = 0; k < uMaxIter; k++) {",
    "    vec4 R = refAt(m);",
    "    vec2 Zh = vec2(R.x, R.z);",
    "    vec2 Zl = vec2(R.y, R.w);",
         /* dz <- 2*Z*dz + dz^2 + dc, with Z split so its own rounding error
            does not accumulate across a long orbit */
    "    float ax = 2.0 * ((Zh.x * dz.x - Zh.y * dz.y) + (Zl.x * dz.x - Zl.y * dz.y))",
    "             + (dz.x * dz.x - dz.y * dz.y) + dc.x;",
    "    float ay = 2.0 * ((Zh.x * dz.y + Zh.y * dz.x) + (Zl.x * dz.y + Zl.y * dz.x)",
    "             + dz.x * dz.y) + dc.y;",
    "    dz = vec2(ax, ay);",
    "    m++;",
    "    n = k + 1;",
    "    R = refAt(m);",
         /* the reference is added head first so the cancellation happens where
            it is exact, then the tail puts back what the head could not hold */
    "    vec2 z = vec2(R.x + dz.x, R.z + dz.y) + vec2(R.y, R.w);",
    "    zz = dot(z, z);",
    "    if (zz > uBailout) { esc = true; break; }",
         /* rebasing. If this pixel is now nearer zero than its own offset is,
            or the reference has run out, the offset from Z(0) = 0 is simply z
            itself, so start the reference again. No glitch to detect, no
            second reference orbit to compute. */
    "    if (zz < dot(dz, dz) || m >= uRefLen - 1) { dz = z; m = 0; }",
    "  }",
    "  emit(n, zz, esc);",
    "}"
  ].join("\n");

  var FS_JULIA = COMMON + "\n" + [
    "uniform vec2 uCx;",       /* view centre, as a float32 pair */
    "uniform vec2 uCy;",
    "uniform vec2 uJx;",       /* the parameter c, same */
    "uniform vec2 uJy;",
    /* double-float: two float32s held unevaluated, ~48 bits of mantissa.
       Dekker's algorithm, the single-precision case. */
    "vec2 dfAdd(vec2 a, vec2 b) {",
    "  float s = a.x + b.x;",
    "  float v = s - a.x;",
    "  float e = (a.x - (s - v)) + (b.x - v) + a.y + b.y;",
    "  float t = s + e;",
    "  return vec2(t, e - (t - s));",
    "}",
    "vec2 dfMul(vec2 a, vec2 b) {",
    "  float p = a.x * b.x;",
    "  float t = 4097.0 * a.x;",
    "  float ah = t - (t - a.x);",
    "  float al = a.x - ah;",
    "  t = 4097.0 * b.x;",
    "  float bh = t - (t - b.x);",
    "  float bl = b.x - bh;",
    "  float e = ((ah * bh - p) + ah * bl + al * bh) + al * bl + a.x * b.y + a.y * b.x;",
    "  float s = p + e;",
    "  return vec2(s, e - (s - p));",
    "}",
    "void main() {",
    "  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;",
    "  vec2 zx = dfAdd(uCx, vec2(p.x * uScale, 0.0));",
    "  vec2 zy = dfAdd(uCy, vec2(p.y * uScale, 0.0));",
    "  int n = 0;",
    "  float zz = 0.0;",
    "  bool esc = false;",
    "  for (int k = 0; k < uMaxIter; k++) {",
    "    vec2 x2 = dfMul(zx, zx);",
    "    vec2 y2 = dfMul(zy, zy);",
    "    vec2 xy = dfMul(zx, zy);",
    "    vec2 nx = dfAdd(dfAdd(x2, -y2), uJx);",
    "    vec2 ny = dfAdd(vec2(xy.x * 2.0, xy.y * 2.0), uJy);",
    "    zx = nx; zy = ny;",
    "    n = k + 1;",
    "    zz = zx.x * zx.x + zy.x * zy.x;",
    "    if (zz > uBailout) { esc = true; break; }",
    "  }",
    "  emit(n, zz, esc);",
    "}"
  ].join("\n");

  var FS_PRESENT = [
    "#version 300 es",
    "precision highp float;",
    "precision highp sampler2D;",
    "uniform sampler2D uHi;",
    "uniform sampler2D uLo;",
    "uniform sampler2D uLut;",
    "uniform vec2 uOut;",
    "uniform float uAspect;",
    "uniform int uSS;",
    "uniform float uDoneIdx;",
    "uniform vec2 uTile;",
    "uniform float uCols;",
    "uniform vec3 uXform;",
    "uniform float uDensity;",
    "uniform float uShift;",
    "uniform vec3 uInside;",
    "out vec4 outColor;",
    "vec3 shade(vec2 v) {",
    "  if (v.y > 0.5) { return uInside; }",
         /* Straight in the iteration count, so one band is always the same
            number of iterations wide and the structure reads the same at any
            depth. How wide is set outside, from the iteration budget. */
    "  return texture(uLut, vec2(v.x * uDensity + uShift, 0.5)).rgb;",
    "}",
    "void main() {",
    "  vec3 c;",
         /* which tile of the sharp pass this pixel belongs to, in the order
            they are drawn, so one number says whether it is ready yet */
    "  float tile = floor((uOut.y - gl_FragCoord.y) / uTile.y) * uCols",
    "             + floor(gl_FragCoord.x / uTile.x);",
    "  if (tile < uDoneIdx) {",
    "    vec3 acc = vec3(0.0);",
    "    float cnt = 0.0;",
    "    ivec2 base = ivec2(gl_FragCoord.xy) * uSS;",
    "    for (int j = 0; j < 3; j++) { if (j >= uSS) break;",
    "      for (int i = 0; i < 3; i++) { if (i >= uSS) break;",
    "        acc += shade(texelFetch(uHi, base + ivec2(i, j), 0).rg); cnt += 1.0;",
    "      } }",
    "    c = acc / cnt;",
    "  } else {",
         /* the coarse pass, sampled through the transform that maps where it
            was drawn onto where the view has since moved to. This is what
            makes a drag continuous instead of a flicker. */
    "    vec2 p = (gl_FragCoord.xy - 0.5 * uOut) / uOut.y;",
    "    vec2 q = p * uXform.x + uXform.yz;",
    "    vec2 uv = (q + vec2(uAspect, 1.0) * 0.5) / vec2(uAspect, 1.0);",
         /* past the edge of what the coarse pass covers, show the inside
            colour rather than the clamped edge texel smeared sideways: an
            honest gap reads as not yet drawn, a smear reads as broken */
    "    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {",
    "      c = uInside;",
    "    } else {",
    "      c = shade(texture(uLo, uv).rg);",
    "    }",
    "  }",
    "  outColor = vec4(c, 1.0);",
    "}"
  ].join("\n");

  /* ===================== GL plumbing ===================== */

  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || "shader failed to compile");
    }
    return s;
  }

  function program(gl, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "aPos");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || "program failed to link");
    }
    var u = {};
    var n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) {
      var info = gl.getActiveUniform(p, i);
      u[info.name] = gl.getUniformLocation(p, info.name);
    }
    return { id: p, u: u };
  }

  function texture(gl, filter) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /* A field is one float target plus the framebuffer that writes to it. Two
     channels: the smooth iteration count, and whether the point escaped. */
  function Field(gl) {
    this.gl = gl;
    this.tex = texture(gl, gl.NEAREST);
    this.fb = gl.createFramebuffer();
    this.w = 0; this.h = 0;
  }
  Field.prototype.size = function (w, h) {
    if (this.w === w && this.h === h) { return true; }
    var gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, w, h, 0, gl.RG, gl.FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    /* a fresh field reads as all-interior, so the first frame is the inside
       colour rather than whatever happened to be in that memory */
    if (ok) { gl.clearColor(0, 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.w = w; this.h = h;
    return ok;
  };

  /* ===================== the viewer ===================== */

  function Viewer(canvas, opts) {
    opts = opts || {};
    this.canvas = canvas;
    this.onStats = opts.onStats || function () {};
    this.onDeep = opts.onDeep || function () {};

    this.mode = "mandelbrot";
    this.jx = -0.8;
    this.jy = 0.156;
    this.palette = "ultra";
    this.density = 0.045;
    this.shift = 0;
    this.iterScale = 1;
    this.ss = 1;

    this.view = { x: [-0.6, 0], y: [0, 0], scale: 2.6 };
    this.orbit = new Orbit();

    this.loView = null;
    this.loPending = null;
    this.loRow = 0;
    this.hiView = null;
    this.hiTile = 0;
    this.strip = 8;
    this.anim = null;
    /* how many tiles go in one frame. It starts low so the first frame after
       a cold load is never the slow one, then doubles until the frame budget
       says stop, and survives view changes, so the ramp happens once. */
    this.perFrame = 16;
    this.dirty = true;
    this.running = false;
    this.lastFrame = 0;
    this.exporting = false;

    this.gl = null;
    this.cpu = null;
    if (glUsable()) {
      this.initGL();
      if (!this.gl) { this.failed = this.shaderError || "the graphics driver refused the renderer"; }
    } else {
      this.cpu = new CPUFallback(canvas, this);
    }

    this.bindInput();
    this.resize();
    /* the first measurement can land before the stylesheet has settled the
       box, so take a second one once a frame has actually been laid out */
    var self = this;
    requestAnimationFrame(function () { self.resize(); });
    this.kick();
  }

  var GL_OPTS = {
    alpha: false, depth: false, stencil: false, antialias: false,
    preserveDrawingBuffer: false, powerPreference: "high-performance"
  };

  /* A canvas that has handed out a WebGL context can never hand out a 2D one,
     so the whole GL path is tried on a throwaway canvas first, shaders and
     all. Only once that works does the real canvas get touched, which leaves
     the 2D fallback genuinely available on hardware that cannot do this. */
  var probed = null;
  function glUsable() {
    if (probed !== null) { return probed; }
    probed = false;
    try {
      var t = document.createElement("canvas");
      t.width = t.height = 2;
      var g = t.getContext("webgl2", GL_OPTS);
      if (!g || !g.getExtension("EXT_color_buffer_float")) { return probed; }
      program(g, FS_MANDEL);
      program(g, FS_JULIA);
      program(g, FS_PRESENT);
      var f = new Field(g);
      if (!f.size(8, 8)) { return probed; }
      probed = true;
      var lose = g.getExtension("WEBGL_lose_context");
      if (lose) { lose.loseContext(); }
    } catch (e) { probed = false; }
    return probed;
  }

  Viewer.prototype.initGL = function (silent) {
    var self = this;
    if (!glUsable()) { return; }
    var gl = null;
    try { gl = this.canvas.getContext("webgl2", GL_OPTS); } catch (e) { gl = null; }
    if (!gl) { return; }
    /* extensions are per context, so the probe having found it is not enough */
    if (!gl.getExtension("EXT_color_buffer_float")) { return; }

    try {
      this.progMandel = program(gl, FS_MANDEL);
      this.progJulia = program(gl, FS_JULIA);
      this.progPresent = program(gl, FS_PRESENT);
    } catch (e) {
      this.shaderError = e.message;
      return;
    }

    var quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    /* one oversized triangle rather than two, so there is no diagonal seam */
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.gl = gl;
    this.vao = vao;
    this.hi = new Field(gl);
    /* the coarse pass is double buffered: the finished one stays on screen,
       transformed to follow the view, while its replacement is drawn a strip
       at a time behind it. Nothing half-drawn is ever shown. */
    this.loA = new Field(gl);
    this.loB = new Field(gl);
    this.orbitTex = texture(gl, gl.NEAREST);
    this.lutTex = texture(gl, gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    this.uploadLut();
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.orbitW = Math.min(2048, this.maxTex);

    if (!silent) {
      this.canvas.addEventListener("webglcontextlost", function (e) {
        e.preventDefault();
        self.gl = null;
        self.running = false;
      });
      this.canvas.addEventListener("webglcontextrestored", function () {
        self.initGL(true);
        if (self.gl) {
          self.orbit.cx = null;
          self.resize();
          self.invalidate();
          self.kick();
        }
      });
    }
  };

  Viewer.prototype.uploadLut = function () {
    var gl = this.gl;
    if (!gl) { return; }
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, LUT_N, 1, 0, gl.RGBA,
      gl.UNSIGNED_BYTE, lutBytes(this.palette));
  };

  /* ---------- sizing ---------- */

  Viewer.prototype.resize = function () {
    var r = this.canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(64, Math.round((r.width || 640) * dpr));
    var h = Math.max(64, Math.round((r.height || 400) * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (this.cpu) { this.cpu.resize(w, h); this.invalidate(); return; }
    if (!this.gl) { return; }

    /* Supersampling is aimed at a constant four samples per CSS pixel, so a
       1x screen gets it and a 2x screen already has it and does not pay twice.
       Capped by memory as well: the field is eight bytes a texel and there are
       two of them at this size. */
    var ss = Math.max(1, Math.min(2, Math.round(2 / dpr)));
    while (ss > 1 && (w * h * ss * ss > 12000000 ||
                      w * ss > this.maxTex || h * ss > this.maxTex)) { ss--; }
    this.ss = ss;

    var ok = this.hi.size(w * ss, h * ss);
    /* The coarse pass is sized by pixel count rather than by a fixed divisor,
       and never by the iteration count, because changing its size throws its
       contents away and that is the one thing on screen during a drag. */
    /* The coarse pass is a fixed pixel budget rather than a fraction of the
       window, so it costs the same to draw whatever size the window is, and
       it is the thing that has to stay fast: it is what is on screen while a
       drag is in progress. It covers more ground than the window does, so
       dragging pulls in something already drawn instead of a black band, and
       the budget is spent over that larger area rather than on top of it. */
    this.loOver = 1.4;
    var ar = w / h;
    var lh = Math.max(8, Math.round(Math.sqrt(110000 / ar)));
    var lw = Math.max(8, Math.round(lh * ar));
    ok = this.loA.size(lw, lh) && this.loB.size(lw, lh) && ok;
    this.loA.over = this.loB.over = this.loOver;
    /* No falling back to the 2D path from here: this canvas has already handed
       out a WebGL context and can never hand out a 2D one. The probe is what
       keeps that decision reversible, and it has already been made. */
    if (!ok) {
      this.gl = null;
      this.failed = "video memory would not take a buffer that size";
      return;
    }
    this.loView = null;
    this.invalidate();
  };

  /* ---------- view maths ---------- */

  Viewer.prototype.autoIter = function () {
    var decades = Math.max(0, Math.log(2.6 / this.view.scale) / Math.LN10);
    var base = 220 * Math.pow(decades + 1, 1.28);
    return Math.max(80, Math.min(MAX_ITER, Math.round(base * this.iterScale)));
  };

  Viewer.prototype.depthLimit = function () { return DEPTH_LIMIT[this.mode]; };

  /* Bands per iteration. A fixed width looks right at the top and turns into
     moire twenty decades down, where every point escapes late and within a
     narrow range, so the width grows with the square root of the budget. The
     slider is a multiplier on that rather than the raw number. */
  Viewer.prototype.cycle = function () {
    return this.density * Math.sqrt(240 / Math.max(40, this.autoIter()));
  };

  Viewer.prototype.zoomAt = function (ox, oy, f) {
    this.anim = null;
    var lim = this.depthLimit();
    var s = this.view.scale * f;
    if (s < lim) { f = lim / this.view.scale; s = lim; }
    if (s > 6) { f = 6 / this.view.scale; s = 6; }
    if (f === 1) { return; }
    window.DD.addD(this.view.x, ox * this.view.scale * (1 - f), this.view.x);
    window.DD.addD(this.view.y, oy * this.view.scale * (1 - f), this.view.y);
    this.view.scale = s;
    this.invalidate();
  };

  Viewer.prototype.panPixels = function (dx, dy) {
    this.anim = null;
    var r = this.canvas.getBoundingClientRect();
    var k = this.view.scale / (r.height || 1);
    window.DD.addD(this.view.x, -dx * k, this.view.x);
    window.DD.addD(this.view.y, dy * k, this.view.y);
    this.invalidate();
  };

  /* pointer position to a view offset, normalised by height, y upwards */
  Viewer.prototype.offsetOf = function (clientX, clientY) {
    var r = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - r.left - r.width * 0.5) / r.height,
      y: (r.height * 0.5 - (clientY - r.top)) / r.height
    };
  };

  Viewer.prototype.setView = function (x, y, scale) {
    this.anim = null;
    this.view.x = [x[0], x[1]];
    this.view.y = [y[0], y[1]];
    this.view.scale = Math.max(this.depthLimit(), Math.min(6, scale));
    this.invalidate();
  };

  Viewer.prototype.reset = function (instant) {
    var x = this.mode === "julia" ? [0, 0] : [-0.6, 0];
    if (instant) { return this.setView(x, [0, 0], 2.6); }
    this.animateTo(x, [0, 0], 2.6);
  };

  /* Zoom about a point on screen, but as a flight rather than a jump. */
  Viewer.prototype.flyZoom = function (ox, oy, f) {
    var s = Math.max(this.depthLimit(), Math.min(6, this.view.scale * f));
    var k = this.view.scale * (1 - s / this.view.scale);
    var tx = [0, 0], ty = [0, 0];
    window.DD.addD(this.view.x, ox * k, tx);
    window.DD.addD(this.view.y, oy * k, ty);
    this.animateTo(tx, ty, s);
  };

  /* Flying to a place rather than cutting to it. The coarse pass is already
     drawn through a transform that follows the view, so every intermediate
     frame has something true on it, which is the only reason this is worth
     doing: an animation over a blank screen is just a delay.

     The centre moves in step with the scale rather than with the clock, so the
     place asked for stays under the same point on screen as it comes in,
     instead of swinging past and coming back. Long trips get longer, because
     twenty-two decades crossed at the speed of one reads as a cut. */
  Viewer.prototype.animateTo = function (x, y, scale) {
    var D = window.DD;
    var to = {
      x: [x[0], x[1] || 0], y: [y[0], y[1] || 0],
      scale: Math.max(this.depthLimit(), Math.min(6, scale))
    };
    var from = { x: this.view.x.slice(), y: this.view.y.slice(), scale: this.view.scale };
    var decades = Math.abs(Math.log(to.scale / from.scale)) / Math.LN10;
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || decades < 0.03) { return this.setView(to.x, to.y, to.scale); }

    var dx = [0, 0], dy = [0, 0];
    D.sub(from.x, to.x, dx);
    D.sub(from.y, to.y, dy);
    this.anim = {
      to: to, dx: dx, dy: dy,
      lf: Math.log(from.scale), lt: Math.log(to.scale),
      span: from.scale - to.scale,
      t0: performance.now(),
      ms: Math.max(420, Math.min(2600, 420 + 150 * decades))
    };
    this.kick();
  };

  /* Advanced from inside the render loop rather than from a timer of its own.
     A separate timer moved the view on before the frame drawing the previous
     one had run, so the coarse pass restarted every time and never once
     finished, and the whole flight was one stretched pixel. */
  Viewer.prototype.stepAnim = function (now) {
    var a = this.anim, D = window.DD;
    var u = Math.min(1, (now - a.t0) / a.ms);
    var e = u * u * (3 - 2 * u);
    var s = Math.exp(a.lf + (a.lt - a.lf) * e);
    var r = Math.abs(a.span) > 1e-300 ? (s - a.to.scale) / a.span : 1 - e;
    var t = [0, 0];
    D.mulD(a.dx, r, t); D.add(a.to.x, t, this.view.x);
    D.mulD(a.dy, r, t); D.add(a.to.y, t, this.view.y);
    this.view.scale = u >= 1 ? a.to.scale : s;
    this.loPending = null;
    this.loRow = 0;
    this.hiView = null;
    this.hiTile = 0;
    if (u >= 1) { this.anim = null; }
  };

  Viewer.prototype.set = function (k, v) {
    this[k] = v;
    /* Colour is applied at present time on the GPU, so changing it costs
       nothing there. The fallback bakes it in as it goes, so it has to draw
       again. */
    if (k === "palette") { this.uploadLut(); }
    if (k === "palette" || k === "density" || k === "shift") {
      if (this.cpu) { this.invalidate(); } else { this.kick(); }
      return;
    }
    if (k === "mode") {
      this.view.scale = Math.max(this.depthLimit(), this.view.scale);
    }
    this.invalidate();
  };

  /* The finished coarse pass deliberately survives this. It is what the
     present step stretches to cover the new view until its replacement is
     ready, which is the difference between a drag that flows and one that
     blinks black between every frame. */
  Viewer.prototype.invalidate = function () {
    this.loPending = null;
    this.loRow = 0;
    this.hiView = null;
    this.hiTile = 0;
    if (this.cpu) { this.cpu.row = 0; }
    this.kick();
  };

  Viewer.prototype.kick = function () {
    if (this.running || this.exporting) { return; }
    this.running = true;
    var self = this;
    this.lastFrame = 0;
    requestAnimationFrame(function (t) { self.frame(t); });
  };

  /* ---------- the frame ---------- */

  Viewer.prototype.frame = function (now) {
    var self = this;
    this.running = false;
    if (this.exporting) { return; }
    if (this.cpu) {
      var more = this.cpu.step();
      this.report();
      if (more) { this.kick(); }
      return;
    }
    var gl = this.gl;
    if (!gl) { return; }

    /* Strip height tracks how long the last frame took, so a slow GPU or a
       hundred thousand iterations both end up drawing something every frame
       rather than locking up and being killed by the browser. */
    /* A band, not a target. With a single threshold, a renderer slow enough
       that even one tile overruns it shrinks to one tile and stays there
       forever, and then pays for a full-screen present pass hundreds of times
       over to draw one screen. Between 20 and 50 ms it leaves the batch alone. */
    if (this.lastFrame) {
      var dt = now - this.lastFrame;
      if (dt > 50) {
        this.strip = Math.max(1, Math.round(this.strip * 0.6));
        this.perFrame = Math.max(1, Math.round(this.perFrame * 0.6));
      } else if (dt < 20) {
        this.strip = Math.min(512, Math.round(this.strip * 1.4) + 1);
        this.perFrame = Math.min(16384, this.perFrame * 2);
      }
    }
    this.lastFrame = now;

    if (this.anim) { this.stepAnim(now); }

    var maxIter = this.autoIter();
    var work = false;

    if (this.mode === "mandelbrot") {
      this.orbit.build(this.view.x, this.view.y, maxIter);
      if (this.orbit.uploaded !== this.orbit.len || this.orbit.dirtyFor !== this.orbit.cx) {
        this.uploadOrbit();
      }
    }

    /* Coarse first and to completion, because it is what gets a whole picture
       on screen soonest; the sharp pass only starts once there is one. Both
       are drawn a strip at a time. A single draw call covering the frame is
       what locks a tab up and gets the context killed, and at a hundred
       thousand iterations even the coarse pass is big enough to do it. */
    if (this.loRow < this.loB.h) {
      if (!this.loPending) {
        this.loPending = { x: this.view.x.slice(), y: this.view.y.slice(), scale: this.view.scale };
      }
      var lrows = Math.max(1, Math.round(this.strip / 2));
      var ly1 = this.loB.h - this.loRow;
      var ly0 = Math.max(0, ly1 - lrows);
      this.drawField(this.loB, ly0, ly1, maxIter);
      this.loRow += (ly1 - ly0);
      if (this.loRow >= this.loB.h) {
        var swap = this.loA; this.loA = this.loB; this.loB = swap;
        this.loView = this.loPending;
        this.loPending = null;
      }
      work = true;
    } else {
      if (!this.hiView) {
        this.hiView = { x: this.view.x.slice(), y: this.view.y.slice(), scale: this.view.scale };
        this.hiTile = 0;
      }
      var g = this.grid(this.canvas.width, this.canvas.height);
      if (this.hiTile < g.total) {
        this.beginField(this.hi, maxIter);
        var n = Math.min(this.perFrame, g.total - this.hiTile);
        for (var i = 0; i < n; i++) { this.drawTile(g, this.hiTile + i); }
        this.hiTile += n;
        this.endField();
        work = true;
      }
    }

    this.present();
    gl.flush();
    this.report();
    if (work || this.anim || this.loRow < this.loB.h ||
        this.hiTile < this.grid(this.canvas.width, this.canvas.height).total) { this.kick(); }
  };

  /* Tile index to a scissor rectangle in field pixels. Tiles run left to right
     from the top, which is the order the wipe reads in. */
  Viewer.prototype.drawTile = function (g, i) {
    var ss = this.ss;
    var col = i % g.cols, row = (i - i % g.cols) / g.cols;
    var x0 = col * g.tw;
    var top = row * g.th;
    var bottom = Math.min(top + g.th, this.hi.h / ss);
    this.drawRect(x0 * ss, Math.round((this.hi.h / ss - bottom) * ss),
      Math.min(g.tw * ss, this.hi.w - x0 * ss), Math.round((bottom - top) * ss));
  };

  Viewer.prototype.uploadOrbit = function () {
    var gl = this.gl, o = this.orbit;
    var w = this.orbitW;
    var rows = Math.max(1, Math.ceil(o.len / w));
    if (!this.orbitBuf || this.orbitBuf.length < w * rows * 4) {
      this.orbitBuf = new Float32Array(w * rows * 4);
    }
    this.orbitBuf.set(o.data.subarray(0, o.len * 4));
    gl.bindTexture(gl.TEXTURE_2D, this.orbitTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, rows, 0, gl.RGBA, gl.FLOAT,
      this.orbitBuf.subarray(0, w * rows * 4));
    o.uploaded = o.len;
    o.dirtyFor = o.cx;
  };

  /* Set the field up once, then draw it a rectangle at a time. Splitting it
     this way is the whole reason a hundred thousand iterations does not hang
     the tab: no single draw call is ever bigger than one tile. */
  Viewer.prototype.beginField = function (field, maxIter) {
    var gl = this.gl;
    var julia = this.mode === "julia";
    var pr = julia ? this.progJulia : this.progMandel;
    gl.useProgram(pr.id);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, field.fb);
    gl.viewport(0, 0, field.w, field.h);
    gl.uniform2f(pr.u.uRes, field.w, field.h);
    gl.uniform1f(pr.u.uScale, this.view.scale * (field.over || 1));
    gl.uniform1i(pr.u.uMaxIter, maxIter);
    gl.uniform1f(pr.u.uBailout, BAILOUT);
    gl.uniform1f(pr.u.uLogB, Math.log(Math.sqrt(BAILOUT)));

    if (julia) {
      var f = new Float32Array(2);
      window.DD.toF32(this.view.x, f, 0); gl.uniform2f(pr.u.uCx, f[0], f[1]);
      window.DD.toF32(this.view.y, f, 0); gl.uniform2f(pr.u.uCy, f[0], f[1]);
      window.DD.toF32([this.jx, 0], f, 0); gl.uniform2f(pr.u.uJx, f[0], f[1]);
      window.DD.toF32([this.jy, 0], f, 0); gl.uniform2f(pr.u.uJy, f[0], f[1]);
    } else {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.orbitTex);
      gl.uniform1i(pr.u.uOrbit, 0);
      gl.uniform1i(pr.u.uOrbitW, this.orbitW);
      gl.uniform1i(pr.u.uRefLen, this.orbit.len);
    }

    gl.enable(gl.SCISSOR_TEST);
  };

  Viewer.prototype.drawRect = function (x, y, w, h) {
    if (w <= 0 || h <= 0) { return; }
    this.gl.scissor(x, y, w, h);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  };

  Viewer.prototype.endField = function () {
    this.gl.disable(this.gl.SCISSOR_TEST);
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
  };

  Viewer.prototype.drawField = function (field, y0, y1, maxIter) {
    this.beginField(field, maxIter);
    this.drawRect(0, y0, field.w, y1 - y0);
    this.endField();
  };

  Viewer.prototype.present = function (target, ow, oh) {
    var gl = this.gl;
    var pr = this.progPresent;
    var W = ow || this.canvas.width, H = oh || this.canvas.height;
    gl.useProgram(pr.id);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target || null);
    gl.viewport(0, 0, W, H);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.hi.tex);
    gl.uniform1i(pr.u.uHi, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.loA.tex);
    gl.uniform1i(pr.u.uLo, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.uniform1i(pr.u.uLut, 2);
    gl.uniform2f(pr.u.uOut, W, H);
    gl.uniform1f(pr.u.uAspect, this.loA.w / this.loA.h);
    gl.uniform1i(pr.u.uSS, this.ss);
    gl.uniform1f(pr.u.uDensity, this.cycle());
    gl.uniform1f(pr.u.uShift, this.shift);
    var inside = (PALETTES[this.palette] || PALETTES.ultra).inside;
    gl.uniform3f(pr.u.uInside, inside[0] / 255, inside[1] / 255, inside[2] / 255);

    /* The sharp pass is only trusted for the tiles already drawn at this exact
       view; anything else falls through to the coarse pass, transformed. */
    var same = this.hiView && this.sameView(this.hiView, this.view);
    var g = this.grid(W, H);
    gl.uniform1f(pr.u.uDoneIdx, same ? this.hiTile : 0);
    gl.uniform2f(pr.u.uTile, g.tw, g.th);
    gl.uniform1f(pr.u.uCols, g.cols);

    var lv = this.loView;
    if (lv) {
      /* the coarse pass covers loOver times the height of the window, so its
         world height is that much larger than the view it was drawn for */
      var ls = lv.scale * (this.loOver || 1);
      var dx = [0, 0], dy = [0, 0];
      window.DD.sub(this.view.x, lv.x, dx);
      window.DD.sub(this.view.y, lv.y, dy);
      gl.uniform3f(pr.u.uXform, this.view.scale / ls,
        window.DD.num(dx) / ls, window.DD.num(dy) / ls);
    } else {
      gl.uniform3f(pr.u.uXform, 1, 0, 0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  /* Tiles are small and fixed; how many go per frame is what adapts. A tile is
     the smallest thing the browser has to wait for, so it is sized in the
     pixels actually computed rather than the pixels shown: at two samples per
     pixel the same rectangle on screen is four times the work, and sizing it
     by what is on screen is how a weak GPU ends up with a ten second frame. */
  Viewer.prototype.grid = function (W, H) {
    var ss = this.ss || 1;
    var tw = Math.min(W, Math.max(16, Math.round(64 / ss)));
    var th = Math.min(H, Math.max(8, Math.round(32 / ss)));
    var cols = Math.ceil(W / tw);
    return { tw: tw, th: th, cols: cols, rows: Math.ceil(H / th),
             total: cols * Math.ceil(H / th) };
  };

  Viewer.prototype.sameView = function (a, b) {
    return a.scale === b.scale && a.x[0] === b.x[0] && a.x[1] === b.x[1] &&
           a.y[0] === b.y[0] && a.y[1] === b.y[1];
  };

  Viewer.prototype.report = function () {
    var D = window.DD;
    this.onStats({
      zoom: 2.6 / this.view.scale,
      iter: this.autoIter(),
      x: D.str(this.view.x, this.digits()),
      y: D.str(this.view.y, this.digits()),
      scale: this.view.scale,
      atLimit: this.view.scale <= this.depthLimit() * 1.000001,
      progress: this.cpu ? this.cpu.progress() : this.progress()
    });
  };

  /* One number for both passes, weighted so the bar does not sit at zero for
     the whole of the coarse pass and then jump. */
  Viewer.prototype.progress = function () {
    if (this.loRow < this.loB.h) { return this.loB.h ? (this.loRow / this.loB.h) * 0.3 : 0; }
    var total = this.grid(this.canvas.width, this.canvas.height).total;
    return 0.3 + 0.7 * (total ? Math.min(1, this.hiTile / total) : 1);
  };

  /* Only print digits the view can actually distinguish, and two spare. */
  Viewer.prototype.digits = function () {
    var px = this.view.scale / Math.max(1, this.canvas.height);
    return Math.max(4, Math.min(34, Math.ceil(-Math.log(px) / Math.LN10) + 2));
  };

  /* ---------- input ---------- */

  Viewer.prototype.bindInput = function () {
    var self = this, c = this.canvas;
    var pts = Object.create(null), count = 0;
    var pinch = null, moved = 0;

    c.addEventListener("pointerdown", function (e) {
      c.focus({ preventScroll: true });
      self.lastPointer = e.pointerType;
      if (count >= 2) { return; }
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      count++;
      moved = 0;
      try { c.setPointerCapture(e.pointerId); } catch (err) {}
      if (count === 2) { pinch = pinchState(pts); }
    });

    c.addEventListener("pointermove", function (e) {
      var p = pts[e.pointerId];
      if (!p) { return; }
      var dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (count === 2 && pinch) {
        var now = pinchState(pts);
        if (now.d > 0 && pinch.d > 0) {
          var o = self.offsetOf(now.cx, now.cy);
          self.zoomAt(o.x, o.y, pinch.d / now.d);
          self.panPixels(now.cx - pinch.cx, now.cy - pinch.cy);
        }
        pinch = pinchState(pts);
      } else if (count === 1) {
        self.panPixels(dx, dy);
      }
    });

    function release(e) {
      if (!pts[e.pointerId]) { return; }
      delete pts[e.pointerId];
      count = Math.max(0, count - 1);
      pinch = count === 2 ? pinchState(pts) : null;
    }
    c.addEventListener("pointerup", release);
    c.addEventListener("pointercancel", release);

    c.addEventListener("wheel", function (e) {
      e.preventDefault();
      var o = self.offsetOf(e.clientX, e.clientY);
      /* deltaMode 1 is lines, which is what Firefox sends for a real wheel */
      var d = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      self.zoomAt(o.x, o.y, Math.exp(Math.max(-4, Math.min(4, d * 0.0022))));
    }, { passive: false });

    c.addEventListener("dblclick", function (e) {
      e.preventDefault();
      var o = self.offsetOf(e.clientX, e.clientY);
      self.flyZoom(o.x, o.y, e.shiftKey || e.altKey ? 2.5 : 0.4);
    });

    /* Right click zooms out, which is the convention every fractal program
       uses. A long press on a phone raises the same event and must not, or
       holding still while the picture renders throws the view away. */
    c.addEventListener("contextmenu", function (e) {
      e.preventDefault();
      if (self.lastPointer === "touch" || self.lastPointer === "pen") { return; }
      var o = self.offsetOf(e.clientX, e.clientY);
      self.flyZoom(o.x, o.y, 2.5);
    });

    c.addEventListener("keydown", function (e) {
      var step = e.shiftKey ? 0.25 : 0.08;
      var r = c.getBoundingClientRect();
      var k = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (k) {
        e.preventDefault();
        self.panPixels(k[0] * r.height * step, k[1] * r.height * step);
        return;
      }
      if (e.key === "+" || e.key === "=") { e.preventDefault(); self.flyZoom(0, 0, 0.6); }
      else if (e.key === "-" || e.key === "_") { e.preventDefault(); self.flyZoom(0, 0, 1 / 0.6); }
      else if (e.key === "r" || e.key === "R") { e.preventDefault(); self.reset(); }
    });

    window.addEventListener("resize", function () { self.resize(); });
    document.addEventListener("fullscreenchange", function () {
      self.resize();
      requestAnimationFrame(function () { self.resize(); });
    });
  };

  function pinchState(pts) {
    var k = Object.keys(pts);
    if (k.length < 2) { return null; }
    var a = pts[k[0]], b = pts[k[1]];
    return {
      d: Math.hypot(a.x - b.x, a.y - b.y),
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2
    };
  }

  /* ---------- image export ---------- */

  /* Rendered in strips like everything else rather than in one go, because a
     four megapixel shader run at a hundred thousand iterations is exactly the
     shape of thing a browser kills for taking too long. */
  Viewer.prototype.exportImage = function (width, onProgress) {
    var self = this;
    if (this.cpu) { return this.cpu.exportImage(width); }
    var gl = this.gl;
    if (!gl) { return Promise.reject(new Error("no renderer")); }

    var ar = this.canvas.width / this.canvas.height;
    var W = Math.max(320, Math.min(this.maxTex, Math.round(width)));
    var H = Math.round(W / ar);
    var ss = (W * H <= 2400000) ? 2 : 1;
    while (ss > 1 && (W * ss > this.maxTex || H * ss > this.maxTex)) { ss--; }

    var savedSS = this.ss, savedHi = { w: this.hi.w, h: this.hi.h };
    var savedTile = this.hiTile, savedView = this.hiView;
    this.exporting = true;
    this.ss = ss;
    if (!this.hi.size(W * ss, H * ss)) {
      this.exporting = false;
      this.ss = savedSS;
      this.hi.size(savedHi.w, savedHi.h);
      return Promise.reject(new Error("that size will not fit in video memory"));
    }
    var maxIter = this.autoIter();
    if (this.mode === "mandelbrot") { this.orbit.build(this.view.x, this.view.y, maxIter); this.uploadOrbit(); }

    var g = this.grid(W, H);
    var done = 0;
    return new Promise(function (resolve, reject) {
      function chunk() {
        try {
          self.beginField(self.hi, maxIter);
          var n = Math.min(Math.max(1, self.perFrame), g.total - done);
          for (var i = 0; i < n; i++) { self.drawTile(g, done + i); }
          self.endField();
          done += n;
          if (onProgress) { onProgress(done / g.total); }
          if (done < g.total) { requestAnimationFrame(chunk); return; }

          var out = texture(gl, gl.NEAREST);
          gl.bindTexture(gl.TEXTURE_2D, out);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          var fb = gl.createFramebuffer();
          gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
          self.hiView = { x: self.view.x.slice(), y: self.view.y.slice(), scale: self.view.scale };
          self.hiTile = g.total;
          self.present(fb, W, H);
          gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
          var px = new Uint8Array(W * H * 4);
          gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.deleteFramebuffer(fb);
          gl.deleteTexture(out);

          var cv = document.createElement("canvas");
          cv.width = W; cv.height = H;
          var img = cv.getContext("2d").createImageData(W, H);
          /* GL hands back rows bottom first */
          for (var y = 0; y < H; y++) {
            img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
          }
          cv.getContext("2d").putImageData(img, 0, 0);
          finish();
          resolve(cv);
        } catch (err) { finish(); reject(err); }
      }
      function finish() {
        self.exporting = false;
        self.ss = savedSS;
        self.hi.size(savedHi.w, savedHi.h);
        self.hiTile = savedTile;
        self.hiView = savedView;
        self.invalidate();
      }
      requestAnimationFrame(chunk);
    });
  };

  /* ===================== fallback ===================== */

  /* No WebGL2, or no float render targets. Plain doubles on the main thread,
     sliced so it never blocks, at the precision the old viewer had. */
  function CPUFallback(canvas, viewer) {
    this.v = viewer;
    this.ctx = canvas.getContext("2d");
    this.w = 0; this.h = 0;
    this.pass = 0;
    this.row = 0;
    this.limited = true;
  }

  CPUFallback.prototype.resize = function (w, h) {
    this.w = Math.max(1, Math.round(w / 2));
    this.h = Math.max(1, Math.round(h / 2));
    this.img = this.ctx.createImageData(this.w, this.h);
    this.buf = document.createElement("canvas");
    this.buf.width = this.w; this.buf.height = this.h;
    this.row = 0;
  };

  CPUFallback.prototype.progress = function () { return this.h ? this.row / this.h : 1; };

  CPUFallback.prototype.step = function () {
    var v = this.v;
    if (this.row >= this.h) { return false; }

    var t0 = performance.now();
    var maxI = Math.min(4000, v.autoIter());
    var cx = window.DD.num(v.view.x), cy = window.DD.num(v.view.y);
    var s = v.view.scale, W = this.w, H = this.h;
    var d = this.img.data;
    var pal = lutBytes(v.palette);
    var inside = (PALETTES[v.palette] || PALETTES.ultra).inside;
    var julia = v.mode === "julia";
    var logB = Math.log(Math.sqrt(BAILOUT));
    var cyc = v.cycle();

    while (this.row < H && performance.now() - t0 < 12) {
      var py = this.row;
      var yi = cy + (H * 0.5 - py) / H * s;
      for (var px = 0; px < W; px++) {
        var xi = cx + (px - W * 0.5) / H * s;
        var zx, zy, ax, ay;
        if (julia) { zx = xi; zy = yi; ax = v.jx; ay = v.jy; }
        else { zx = 0; zy = 0; ax = xi; ay = yi; }
        var i = 0, zx2 = zx * zx, zy2 = zy * zy;
        while (i < maxI && zx2 + zy2 <= BAILOUT) {
          zy = 2 * zx * zy + ay;
          zx = zx2 - zy2 + ax;
          zx2 = zx * zx; zy2 = zy * zy;
          i++;
        }
        var o = (py * W + px) * 4;
        if (i >= maxI) {
          d[o] = inside[0]; d[o + 1] = inside[1]; d[o + 2] = inside[2];
        } else {
          var mu = i - Math.log2(0.5 * Math.log(zx2 + zy2) / logB);
          var t = mu * cyc + v.shift;
          var k = (Math.floor((t - Math.floor(t)) * LUT_N) % LUT_N) * 4;
          d[o] = pal[k]; d[o + 1] = pal[k + 1]; d[o + 2] = pal[k + 2];
        }
        d[o + 3] = 255;
      }
      this.row++;
    }
    this.buf.getContext("2d").putImageData(this.img, 0, 0);
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.drawImage(this.buf, 0, 0, this.ctx.canvas.width, this.ctx.canvas.height);
    return this.row < H;
  };

  CPUFallback.prototype.exportImage = function () {
    var cv = document.createElement("canvas");
    cv.width = this.ctx.canvas.width; cv.height = this.ctx.canvas.height;
    cv.getContext("2d").drawImage(this.ctx.canvas, 0, 0);
    return Promise.resolve(cv);
  };

  return {
    Viewer: Viewer,
    palettes: PALETTES,
    depthLimit: DEPTH_LIMIT,
    maxIter: MAX_ITER
  };
})();
