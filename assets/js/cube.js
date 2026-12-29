/* Glass cube engine, shared by every prototype.
   Raymarched rounded-box SDF with real refraction. Rays enter the solid,
   cross it, and refract again on exit. R/G/B use different indices, so the
   spectrum separates instead of being painted on.

   Beyond a plain glass shader:
     backdrop: the page behind is rasterised to a texture and refracted in
               screen space, so the cube warps your own content
     pointer:  the studio lights track the cursor
     faces:    each face is a destination, and can be clicked

   Configure with window.CUBE_OPTS before loading. WebGL2, no libraries. */
function GlassCube(canvas, OPTS) {
  "use strict";

  OPTS = OPTS || {};
  var FACES = OPTS.faces || [
    { big: "SAYER", small: "" }, { big: "SAYER", small: "" },
    null, null,
    { big: "46", small: "GAMES" }, { big: "52", small: "TOOLS" }
  ];
  var USE_BACKDROP = OPTS.backdrop !== false;
  var USE_POINTER  = OPTS.pointer  !== false;

  if (!canvas) { return null; }
  var gl = canvas.getContext("webgl2", {
    alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: "high-performance"
  });
  if (!gl) { document.documentElement.classList.add("no-webgl"); return null; }
  document.documentElement.classList.add("has-webgl");

  /* ---------------- face label texture ---------------- */
  function buildLabelTexture() {
    var TILE = 512, c = document.createElement("canvas");
    c.width = TILE * 3; c.height = TILE * 2;
    var x = c.getContext("2d");
    x.clearRect(0, 0, c.width, c.height);
    var SANS = "ui-sans-serif, -apple-system, 'Segoe UI', system-ui, sans-serif";
    for (var i = 0; i < 6; i++) {
      var f = FACES[i]; if (!f) { continue; }
      var cx = (i % 3) * TILE + TILE / 2, cy = ((i / 3) | 0) * TILE + TILE / 2;
      x.textAlign = "center"; x.textBaseline = "middle";
      if (f.small) {
        x.fillStyle = "rgba(255,255,255,0.46)";
        x.font = "600 " + (TILE * 0.20) + "px " + SANS;
        x.fillText(f.big, cx, cy - TILE * 0.035);
        x.font = "500 " + (TILE * 0.056) + "px " + SANS;
        x.letterSpacing = "0.3em";
        x.fillStyle = "rgba(255,255,255,0.34)";
        x.fillText(f.small, cx, cy + TILE * 0.11);
        x.letterSpacing = "0px";
      } else {
        x.fillStyle = "#ffffff";
        x.font = "650 " + (TILE * 0.175) + "px " + SANS;
        x.letterSpacing = "0.08em";
        x.fillText(f.big, cx, cy);
        x.letterSpacing = "0px";
      }
    }
    return c;
  }

  /* ---------------- backdrop: rasterise the page behind ----------------
     Any element tagged [data-refract] is drawn into a viewport-sized canvas
     at its real position, using its real font. The shader then samples this
     through the glass, so what you see bent is your own page. */
  var bdCanvas = document.createElement("canvas");
  var bdCtx = bdCanvas.getContext("2d");

  function drawBackdrop() {
    var vw = window.innerWidth, vh = window.innerHeight;
    var s = 0.5;                                  /* half-res is plenty once refracted */
    bdCanvas.width = Math.max(2, Math.round(vw * s));
    bdCanvas.height = Math.max(2, Math.round(vh * s));
    bdCtx.setTransform(1, 0, 0, 1, 0, 0);
    bdCtx.clearRect(0, 0, bdCanvas.width, bdCanvas.height);
    bdCtx.scale(s, s);

    var nodes = document.querySelectorAll("[data-refract]");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i], r = el.getBoundingClientRect();
      if (r.bottom < -200 || r.top > vh + 200) { continue; }
      var cs = getComputedStyle(el);
      var txt = (el.textContent || "").trim();
      if (!txt) { continue; }
      bdCtx.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
      bdCtx.fillStyle = cs.color;
      bdCtx.textBaseline = "top";
      bdCtx.textAlign = "left";
      /* naive wrap at the element's own width, good enough once it's bent */
      var maxW = r.width, words = txt.split(/\s+/), line = "", y = r.top;
      var lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) * 1.3);
      for (var w = 0; w < words.length; w++) {
        var test = line ? line + " " + words[w] : words[w];
        if (bdCtx.measureText(test).width > maxW && line) {
          bdCtx.fillText(line, r.left, y); y += lh; line = words[w];
        } else { line = test; }
      }
      if (line) { bdCtx.fillText(line, r.left, y); }
    }
    if (bdTex) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, bdTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bdCanvas);
    }
  }

  var VERT = "#version 300 es\n" +
    "in vec2 p; out vec2 v_uv;\n" +
    "void main(){ v_uv = p; gl_Position = vec4(p,0.,1.); }\n";

  var FRAG = "#version 300 es\n" +
"precision highp float;\n" +
"in vec2 v_uv; out vec4 outColor;\n" +
"uniform vec2  uRes;\n" +
"uniform float uTime;\n" +
"uniform vec2  uRot;\n" +
"uniform vec2  uPointer;\n" +
"uniform vec4  uStage;\n" +      /* canvas rect in viewport-normalised units */
"uniform float uUseBackdrop;\n" +
"uniform float uZoom;\n" +
"uniform sampler2D uLabels;\n" +
"uniform sampler2D uBackdrop;\n" +

"const vec3  BOX    = vec3(0.84);\n" +
"const float RADIUS = 0.085;\n" +

"mat3 rotY(float a){ float s=sin(a),c=cos(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }\n" +
"mat3 rotX(float a){ float s=sin(a),c=cos(a); return mat3(1.,0.,0., 0.,c,-s, 0.,s,c); }\n" +

"float sdRoundBox(vec3 p, vec3 b, float r){\n" +
"  vec3 q = abs(p) - b + r;\n" +
"  return length(max(q,0.0)) + min(max(q.x,max(q.y,q.z)),0.0) - r;\n" +
"}\n" +
"mat3 gRot;\n" +
"float map(vec3 p){ return sdRoundBox(gRot*p, BOX, RADIUS); }\n" +
"vec3 calcNormal(vec3 p){\n" +
"  vec2 e = vec2(1.0,-1.0)*0.0012;\n" +
"  return normalize( e.xyy*map(p+e.xyy) + e.yyx*map(p+e.yyx) +\n" +
"                    e.yxy*map(p+e.yxy) + e.xxx*map(p+e.xxx) );\n" +
"}\n" +

/* Saturated studio lights. Narrow and intense: broad ones illuminate whole
   faces and the cube turns to milk. These also swing with the cursor. */
"vec3 env(vec3 rd){\n" +
"  vec3 pl = vec3(uPointer.x*0.55, uPointer.y*0.45, 0.0);\n" +
"  vec3 col = vec3(0.004,0.004,0.006);\n" +
"  float key  = pow(max(dot(rd, normalize(vec3( 0.42, 0.70,-0.55)+pl)),0.0), 20.0);\n" +
"  float cyan = pow(max(dot(rd, normalize(vec3(-0.70, 0.26, 0.62)+pl)),0.0), 13.0);\n" +
"  float mag  = pow(max(dot(rd, normalize(vec3( 0.62,-0.40, 0.66)+pl)),0.0), 13.0);\n" +
"  float lime = pow(max(dot(rd, normalize(vec3(-0.30,-0.72,-0.60)+pl)),0.0), 12.0);\n" +
"  float amb  = pow(max(dot(rd, normalize(vec3( 0.88, 0.16, 0.42)+pl)),0.0), 16.0);\n" +
"  col += vec3(1.00,0.99,0.97) * key  * 0.30;\n" +
"  col += vec3(0.12,0.86,1.00) * cyan * 0.0;\n" +
"  col += vec3(1.00,0.16,0.72) * mag  * 0.0;\n" +
"  col += vec3(0.40,1.00,0.42) * lime * 0.0;\n" +
"  col += vec3(1.00,0.62,0.18) * amb  * 0.0;\n" +
"  return col;\n" +
"}\n" +

"vec3 faceLabel(vec3 pLocal, vec3 nLocal){\n" +
"  vec3 an = abs(nLocal); vec2 uv; float idx;\n" +
"  if(an.x >= an.y && an.x >= an.z){\n" +
"    idx = nLocal.x > 0.0 ? 0.0 : 1.0;\n" +
"    uv  = vec2(-sign(nLocal.x)*pLocal.z, pLocal.y);\n" +
"  } else if(an.y >= an.z){\n" +
"    idx = nLocal.y > 0.0 ? 2.0 : 3.0;\n" +
"    uv  = vec2(pLocal.x, -sign(nLocal.y)*pLocal.z);\n" +
"  } else {\n" +
"    idx = nLocal.z > 0.0 ? 4.0 : 5.0;\n" +
"    uv  = vec2(sign(nLocal.z)*pLocal.x, pLocal.y);\n" +
"  }\n" +
"  uv = uv/(BOX.x*1.55) * 0.5 + 0.5;\n" +
"  if(uv.x<0.0||uv.x>1.0||uv.y<0.0||uv.y>1.0) return vec3(0.0);\n" +
/* fade off the rounded edges so lettering never snaps between faces */
"  float dom  = max(an.x, max(an.y, an.z));\n" +
"  float fade = smoothstep(0.62, 0.95, dom);\n" +
"  vec2 m = smoothstep(vec2(0.0), vec2(0.09), uv) * smoothstep(vec2(1.0), vec2(0.91), uv);\n" +
"  fade *= m.x * m.y;\n" +
"  if(fade <= 0.001) return vec3(0.0);\n" +
"  vec2 t = (vec2(mod(idx,3.0), floor(idx/3.0)) + uv) / vec2(3.0,2.0);\n" +
"  vec4 s = texture(uLabels, t);\n" +
"  return s.rgb * s.a * fade;\n" +
"}\n" +

"float marchInside(vec3 ro, vec3 rd){\n" +
"  float t = 0.02;\n" +
"  for(int i=0;i<48;i++){\n" +
"    float d = map(ro + rd*t);\n" +
"    if(d > -0.0006) break;\n" +
"    t -= d*0.85;\n" +
"    if(t > 6.0) break;\n" +
"  }\n" +
"  return t;\n" +
"}\n" +

/* One dispersion channel. If a backdrop exists, the exit ray is turned into
   a screen-space offset and used to sample the real page. That displacement
   is the refraction you see. Otherwise it falls back to the studio. */
"vec3 channel(vec3 pos, vec3 rd, vec3 n, float ior, vec2 sUV, float chan){\n" +
"  vec3 ri = refract(rd, n, 1.0/ior);\n" +
"  if(dot(ri,ri) < 0.0001) return vec3(0.0);\n" +
"  float t  = marchInside(pos + ri*0.02, ri);\n" +
"  vec3 p2  = pos + ri*(t+0.02);\n" +
"  vec3 n2  = -calcNormal(p2);\n" +
"  vec3 ro2 = refract(ri, n2, ior);\n" +
"  if(dot(ro2,ro2) < 0.0001) ro2 = reflect(ri, n2);\n" +
"  vec3 e = env(ro2);\n" +
"  float lab = dot(faceLabel(gRot*p2, normalize(gRot*n2)), vec3(0.333));\n" +
"  vec3 outc = e + lab*0.20;\n" +
"  if(uUseBackdrop > 0.5){\n" +
/* screen-space refraction of the actual page */
"    vec2 off = ro2.xy * 0.34 * (1.0 + chan*0.10);\n" +
"    vec2 buv = clamp(sUV + off, vec2(0.0), vec2(1.0));\n" +
"    vec3 page = texture(uBackdrop, buv).rgb * texture(uBackdrop, buv).a;\n" +
"    outc += page * 1.15;\n" +
"  }\n" +
"  return outc;\n" +
"}\n" +

"void main(){\n" +
"  vec2 uv = v_uv; uv.x *= uRes.x/uRes.y;\n" +
"  gRot = rotX(uRot.y) * rotY(uRot.x);\n" +
/* where this fragment sits in the viewport, for sampling the page behind */
"  vec2 cUV = v_uv*0.5 + 0.5;\n" +
"  vec2 sUV = uStage.xy + cUV*uStage.zw;\n" +

"  vec3 ro = vec3(0.0, 0.0, 4.05/uZoom);\n" +
"  vec3 rd = normalize(vec3(uv*0.62, -1.0));\n" +

"  float b = dot(ro,rd), c = dot(ro,ro) - 2.25;\n" +
"  if(b*b - c < 0.0){ outColor = vec4(0.0); return; }\n" +

"  float t = 0.0; bool hit = false;\n" +
"  for(int i=0;i<96;i++){\n" +
"    vec3 p = ro + rd*t;\n" +
"    float d = map(p);\n" +
"    if(d < 0.0009){ hit = true; break; }\n" +
"    t += d;\n" +
"    if(t > 8.0) break;\n" +
"  }\n" +
"  if(!hit){ outColor = vec4(0.0); return; }\n" +

"  vec3 pos = ro + rd*t;\n" +
"  vec3 n   = calcNormal(pos);\n" +
"  float fres = pow(1.0 - max(dot(-rd,n),0.0), 4.5);\n" +

"  vec3 cr = channel(pos, rd, n, 1.36, sUV, -1.0);\n" +
"  vec3 cg = channel(pos, rd, n, 1.50, sUV,  0.0);\n" +
"  vec3 cb = channel(pos, rd, n, 1.66, sUV,  1.0);\n" +
"  vec3 refr = vec3(cr.r, cg.g, cb.b);\n" +

"  vec3 refl = env(reflect(rd,n));\n" +
"  float ir = pow(fres, 0.75);\n" +
"  vec3 sheen = 0.5 + 0.5*cos(6.28318*(vec3(0.00,0.33,0.67) + ir*1.5 + uTime*0.05));\n" +

"  vec3 col = mix(refr, refl, clamp(fres,0.0,1.0));\n" +
"  col += sheen * ir * 0.26;\n" +
"  col += vec3(1.0) * pow(fres, 7.0) * 0.75;\n" +
"  col += faceLabel(gRot*pos, normalize(gRot*n)) * 0.62;\n" +

"  vec3 h1 = normalize(normalize(vec3(0.45,0.72,-0.52)) - rd);\n" +
"  vec3 h2 = normalize(normalize(vec3(-0.66,0.34,0.62)) - rd);\n" +
"  col += vec3(1.0) * pow(max(dot(n,h1),0.0), 220.0) * 1.5;\n" +
"  col += vec3(0.8,0.9,1.0) * pow(max(dot(n,h2),0.0), 160.0) * 0.9;\n" +

"  col = col/(1.0+col);\n" +
"  col = pow(max(col,0.0), vec3(0.4545));\n" +

/* opacity from light alone: no light, no cube, so the page shows straight through */
"  float lum = dot(col, vec3(0.2126,0.7152,0.0722));\n" +
"  float a = clamp(lum*1.05 + pow(fres,5.0)*0.45, 0.0, 1.0);\n" +
"  outColor = vec4(col, a);\n" +
"}\n";

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
    return s;
  }
  var vs = compile(gl.VERTEX_SHADER, VERT), fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) { document.documentElement.classList.add("no-webgl"); return null; }
  var prog = gl.createProgram();
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(prog));
    document.documentElement.classList.add("no-webgl"); return null;
  }
  gl.useProgram(prog);

  var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  var vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
  var aLoc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(aLoc);
  gl.vertexAttribPointer(aLoc, 2, gl.FLOAT, false, 0, 0);

  function mkTex(unit) {
    var tx = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tx;
  }
  var labTex = mkTex(0);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, labTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buildLabelTexture());

  var bdTex = mkTex(1);
  gl.uniform1i(gl.getUniformLocation(prog, "uLabels"), 0);
  gl.uniform1i(gl.getUniformLocation(prog, "uBackdrop"), 1);

  var U = {};
  ["uRes","uTime","uRot","uPointer","uStage","uUseBackdrop","uZoom"].forEach(function (k) {
    U[k] = gl.getUniformLocation(prog, k);
  });

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  var scale = 1.0, MAXPX = 820;
  function resize() {
    var r = canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var w = Math.max(1, Math.round(r.width * dpr * scale));
    var h = Math.max(1, Math.round(r.height * dpr * scale));
    var m = Math.max(w, h);
    if (m > MAXPX) { w = Math.round(w * MAXPX / m); h = Math.round(h * MAXPX / m); }
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h);
    }
  }

  /* ---------------- interaction ---------------- */
  var rot = { x: 0.6, y: -0.34 }, vel = { x: 0, y: 0 };
  var dragging = false, last = null, moved = 0;
  var ptr = { x: 0, y: 0 }, ptrT = { x: 0, y: 0 };
  var zoom = 1, zoomT = 1;

  canvas.addEventListener("pointerdown", function (e) {
    dragging = true; moved = 0; last = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
  });
  window.addEventListener("pointermove", function (e) {
    if (USE_POINTER) {
      ptrT.x = (e.clientX / window.innerWidth) * 2 - 1;
      ptrT.y = -((e.clientY / window.innerHeight) * 2 - 1);
    }
    if (!dragging || !last) { return; }
    var dx = (e.clientX - last.x) / 140, dy = (e.clientY - last.y) / 140;
    rot.x += dx; rot.y += dy; vel.x = dx; vel.y = dy;
    moved += Math.abs(dx) + Math.abs(dy);
    last = { x: e.clientX, y: e.clientY };
  }, { passive: true });
  window.addEventListener("pointerup", function () {
    if (dragging && moved < 0.02 && typeof OPTS.onFaceClick === "function") {
      OPTS.onFaceClick(frontFaceIndex());
    }
    dragging = false; last = null;
  });

  /* Which face is currently pointing at the camera? Used for click-to-navigate. */
  function frontFaceIndex() {
    var cx = Math.cos(rot.x), sx = Math.sin(rot.x);
    var cy = Math.cos(rot.y), sy = Math.sin(rot.y);
    /* camera looks down -Z; test each axis against it through the rotation */
    var axes = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    var best = 0, bestD = -2;
    for (var i = 0; i < 6; i++) {
      var v = axes[i];
      /* apply rotY then rotX (matching gRot = rotX*rotY, inverse-transposed) */
      var x1 =  cx*v[0] + sx*v[2];
      var z1 = -sx*v[0] + cx*v[2];
      var y2 =  cy*v[1] - sy*z1;
      var z2 =  sy*v[1] + cy*z1;
      var d = z2;
      if (d > bestD) { bestD = d; best = i; }
      void x1; void y2;
    }
    return best;
  }

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var tLast = performance.now(), t0 = tLast, acc = 0, frames = 0;
  var bdDirty = true;
  window.addEventListener("resize", function () { bdDirty = true; });
  window.addEventListener("scroll", function () { bdDirty = true; }, { passive: true });
  var bdTick = 0;

  function frame(now) {
    resize();
    var dt = Math.min((now - tLast) / 1000, 0.05); tLast = now;

    if (USE_BACKDROP && (bdDirty || (++bdTick % 20 === 0))) { drawBackdrop(); bdDirty = false; }

    if (!dragging) {
      rot.x += vel.x; rot.y += vel.y;
      vel.x *= 0.94; vel.y *= 0.94;
      if (!reduce && OPTS.spin !== false) { rot.x += dt * 0.26; }
      rot.y += (-0.34 - rot.y) * 0.012;
    }
    ptr.x += (ptrT.x - ptr.x) * 0.07;
    ptr.y += (ptrT.y - ptr.y) * 0.07;
    zoom += (zoomT - zoom) * 0.09;

    var r = canvas.getBoundingClientRect();
    gl.uniform2f(U.uRes, canvas.width, canvas.height);
    gl.uniform1f(U.uTime, (now - t0) / 1000);
    gl.uniform2f(U.uRot, rot.x, rot.y);
    gl.uniform2f(U.uPointer, ptr.x, ptr.y);
    gl.uniform4f(U.uStage,
      r.left / window.innerWidth,
      1.0 - (r.bottom / window.innerHeight),
      r.width / window.innerWidth,
      r.height / window.innerHeight);
    gl.uniform1f(U.uUseBackdrop, USE_BACKDROP ? 1 : 0);
    gl.uniform1f(U.uZoom, zoom);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    acc += dt; frames++;
    if (acc > 1.4) {
      if (frames / acc < 38 && scale > 0.62) { scale -= 0.16; }
      acc = 0; frames = 0;
    }
    requestAnimationFrame(frame);
  }
  resize();
  if (USE_BACKDROP) { drawBackdrop(); }
  requestAnimationFrame(frame);

  return {
    frontFace: frontFaceIndex,
    setZoom: function (z) { zoomT = z; },
    setRot: function (x, y) { rot.x = x; rot.y = y; },
    getRot: function () { return { x: rot.x, y: rot.y }; },
    refresh: function () { bdDirty = true; },
    faces: FACES
  };
}

/* Auto-init: #cube uses window.CUBE_OPTS. Extra objects are created by hand. */
window.GlassCube = GlassCube;
window.addEventListener("DOMContentLoaded", function () {
  var el = document.getElementById("cube");
  if (el && !el.dataset.manual) { window.glassCube = GlassCube(el, window.CUBE_OPTS || {}); }
});
