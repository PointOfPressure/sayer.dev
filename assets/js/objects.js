/* Glass objects, one modelled solid per thing on the site.
   Same material as the cube (same studio, same 1.36/1.50/1.66 dispersion), but
   each item is modelled: the radio is a radio, the cryptex is a barrel
   of lettered rings. All signed-distance geometry built from primitives in the
   shader. No mesh files, no loader, no dependencies.

   Idles with a slow turn; spins up when hovered, and coasts back down.
   Offscreen canvases stop rendering entirely, which is what keeps six
   raymarchers on one page affordable. */
/* Shader compilation blocks the main thread. Bringing four cards into view at
   once compiled four programs in a single frame, which is the stutter. This
   drains them one per frame instead. */
var __initQ = [], __initBusy = false;
function __enqueueInit(fn) {
  __initQ.push(fn);
  if (__initBusy) { return; }
  __initBusy = true;
  (function pump() {
    var f = __initQ.shift();
    if (f) { f(); }
    if (__initQ.length) { requestAnimationFrame(pump); } else { __initBusy = false; }
  })();
}

function GlassObject(canvas, opts) {
  "use strict";
  opts = opts || {};

  /* Defer context, compile and link until the card is near the
     viewport. Creating six contexts up front is the rest of the load stall. */
  if (!opts._now && window.IntersectionObserver) {
    var handle = {}, started = false;
    var io = new IntersectionObserver(function (es) {
      if (started || !es[0].isIntersecting) { return; }
      started = true; io.disconnect();
      __enqueueInit(function () {
        opts._now = true;
        var real = GlassObject(canvas, opts);
        if (real) { handle.setSpeed = real.setSpeed; }
      });
    }, { rootMargin: "300px" });
    io.observe(canvas);
    return handle;
  }

  var MODEL = opts.model | 0;

  var gl = canvas.getContext("webgl2", {
    alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: "high-performance"
  });
  if (!gl) { document.documentElement.classList.add("no-webgl"); return null; }
  document.documentElement.classList.add("has-webgl");

  var VERT = "#version 300 es\nin vec2 p; out vec2 v_uv;\n" +
             "void main(){ v_uv = p; gl_Position = vec4(p,0.,1.); }\n";

  /* Each canvas compiles ONLY its own model. Compiling all six into every
     context is what made the page take ten seconds to appear. */
  /* Each canvas compiles ONLY its own model. Compiling all six into every
     context is what made the page take ten seconds to appear. */
  var MODEL_SRC = [
    'float mRadio(vec3 p){\n  float d = sdBox(p, vec3(0.78,0.50,0.30), 0.10);\n  vec3 sp = p - vec3(-0.30,0.02,0.0);\n  float grille = 1e9;\n  for(int i=0;i<3;i++){ float rr = 0.10 + float(i)*0.09;\n    grille = min(grille, sdTorus(sp.xzy, vec2(rr,0.022))); }\n  d = min(d, max(grille, abs(p.z)-0.34));\n  d = min(d, sdCyl((p-vec3(0.40,0.05,0.30)).xzy, 0.05, 0.15));\n  d = min(d, sdCyl((p-vec3(0.40,-0.28,0.30)).xzy, 0.04, 0.07));\n  d = min(d, sdCap(p, vec3(0.55,0.45,0.0), vec3(0.86,1.25,-0.05), 0.028));\n  d = min(d, sdSph(p-vec3(0.88,1.28,-0.05), 0.055));\n  d = min(d, sdBox(p-vec3(-0.45,-0.58,0.0), vec3(0.10,0.09,0.22), 0.03));\n  d = min(d, sdBox(p-vec3( 0.45,-0.58,0.0), vec3(0.10,0.09,0.22), 0.03));\n  return d;\n}\n',
    'float mCryptex(vec3 p){\n  vec3 q = p.yxz;\n  float d = sdCyl(q, 0.72, 0.20);\n  for(int i=0;i<4;i++){\n    float y = -0.48 + float(i)*0.32;\n    vec3 r = q - vec3(0.0,y,0.0);\n    float ring = sdCyl(r, 0.13, 0.42);\n    float bore = sdCyl(r, 0.20, 0.19);\n    d = min(d, max(ring, -bore));\n  }\n  d = min(d, sdCyl(q-vec3(0.0, 0.80,0.0), 0.06, 0.30));\n  d = min(d, sdCyl(q-vec3(0.0,-0.80,0.0), 0.06, 0.30));\n  return d;\n}\n',
    'float mTower(vec3 p){\n  float d = sdBox(p-vec3(0.,-0.62,0.), vec3(0.52,0.16,0.52), 0.05);\n  d = min(d, sdCyl(p-vec3(0.,-0.10,0.), 0.42, 0.36));\n  d = min(d, sdCyl(p-vec3(0., 0.36,0.), 0.10, 0.48));\n  for(int i=0;i<4;i++){\n    float a = float(i)*1.5708 + 0.785;\n    vec3 b = p - vec3(cos(a)*0.38, 0.54, sin(a)*0.38);\n    d = min(d, sdBox(b, vec3(0.09,0.12,0.09), 0.02));\n  }\n  d = min(d, sdCap(p, vec3(0.,0.46,0.), vec3(0.,1.05,0.), 0.10));\n  d = min(d, sdSph(p-vec3(0.,1.12,0.), 0.075));\n  return d;\n}\n',
    'float mSynth(vec3 p){\n  float d = sdBox(p, vec3(0.82,0.16,0.44), 0.06);\n  vec3 k = p - vec3(0.0, 0.14, 0.20);\n  vec3 kr = k; kr.x = mod(k.x + 0.70, 0.20) - 0.10;\n  float keys = sdBox(kr, vec3(0.075,0.045,0.22), 0.012);\n  keys = max(keys, abs(k.x)-0.70);\n  d = min(d, keys);\n  d = min(d, sdCyl(p-vec3(-0.50,0.20,-0.24), 0.07, 0.10));\n  d = min(d, sdCyl(p-vec3(-0.26,0.20,-0.24), 0.07, 0.10));\n  d = min(d, sdBox(p-vec3(0.34,0.19,-0.24), vec3(0.30,0.035,0.10), 0.02));\n  return d;\n}\n',
    'float mMenger(vec3 p){\n  float d = sdBox(p, vec3(0.82), 0.0);\n  float s = 1.0;\n  for(int m=0;m<3;m++){\n    vec3 a = mod(p*s, 2.0) - 1.0;\n    s *= 3.0;\n    vec3 r = abs(1.0 - 3.0*abs(a));\n    float c = (min(min(max(r.x,r.y), max(r.y,r.z)), max(r.z,r.x)) - 1.0)/s;\n    d = max(d, c);\n  }\n  return d;\n}\n',
    'float mPad(vec3 p){\n  float d = sdBox(p, vec3(0.62,0.30,0.24), 0.16);\n  d = smin(d, sdBox(p-vec3(-0.72,-0.16,0.0), vec3(0.16,0.26,0.20), 0.14), 0.12);\n  d = smin(d, sdBox(p-vec3( 0.72,-0.16,0.0), vec3(0.16,0.26,0.20), 0.14), 0.12);\n  d = min(d, sdCyl(p-vec3(-0.26,0.10,0.26), 0.07, 0.13));\n  d = min(d, sdSph(p-vec3(-0.26,0.10,0.34), 0.11));\n  d = min(d, sdCyl(p-vec3( 0.26,-0.10,0.26), 0.07, 0.13));\n  d = min(d, sdSph(p-vec3( 0.26,-0.10,0.34), 0.11));\n  d = min(d, sdBox(p-vec3(-0.30,-0.14,0.28), vec3(0.16,0.045,0.03), 0.01));\n  d = min(d, sdBox(p-vec3(-0.30,-0.14,0.28), vec3(0.045,0.16,0.03), 0.01));\n  for(int i=0;i<4;i++){\n    float a = float(i)*1.5708;\n    d = min(d, sdSph(p-vec3(0.30+cos(a)*0.13, 0.12+sin(a)*0.13, 0.28), 0.055));\n  }\n  return d;\n}\n',
  ];
  var MODEL_FN = ['mRadio', 'mCryptex', 'mTower', 'mSynth', 'mMenger', 'mPad'];

  var FRAG = "#version 300 es\n" +
"precision highp float;\n" +
"in vec2 v_uv; out vec4 outColor;\n" +
"uniform vec2 uRes; uniform float uTime; uniform vec3 uRot;\n" +
"uniform vec2 uTilt; uniform float uScale;\n" +

"mat3 rotX(float a){ float s=sin(a),c=cos(a); return mat3(1.,0.,0., 0.,c,-s, 0.,s,c); }\n" +
"mat3 rotY(float a){ float s=sin(a),c=cos(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }\n" +
"mat3 rotZ(float a){ float s=sin(a),c=cos(a); return mat3(c,-s,0., s,c,0., 0.,0.,1.); }\n" +

/* ---- primitives ---- */
"float sdBox(vec3 p, vec3 b, float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }\n" +
"float sdCyl(vec3 p, float h, float r){ vec2 d=abs(vec2(length(p.xz),p.y))-vec2(r,h); return min(max(d.x,d.y),0.)+length(max(d,0.)); }\n" +
"float sdTorus(vec3 p, vec2 t){ vec2 q=vec2(length(p.xz)-t.x,p.y); return length(q)-t.y; }\n" +
"float sdCap(vec3 p, vec3 a, vec3 b, float r){ vec3 pa=p-a, ba=b-a;\n" +
"  float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); return length(pa-ba*h)-r; }\n" +
"float sdSph(vec3 p, float r){ return length(p)-r; }\n" +
"float smin(float a, float b, float k){ float h=clamp(0.5+0.5*(b-a)/k,0.,1.); return mix(b,a,h)-k*h*(1.-h); }\n" +

MODEL_SRC[MODEL] +
"mat3 gRot;\n" +
"float map(vec3 p){ return " + MODEL_FN[MODEL] + "(gRot*(p/uScale))*uScale; }\n" +
"vec3 calcNormal(vec3 p){\n" +
"  vec2 e = vec2(1.,-1.)*0.0015;\n" +
"  return normalize( e.xyy*map(p+e.xyy) + e.yyx*map(p+e.yyx) +\n" +
"                    e.yxy*map(p+e.yxy) + e.xxx*map(p+e.xxx) );\n" +
"}\n" +

"vec3 env(vec3 rd){\n" +
"  vec3 col = vec3(0.004,0.004,0.006);\n" +
"  float key  = pow(max(dot(rd, normalize(vec3( 0.42, 0.70,-0.55))),0.0), 18.0);\n" +
"  float cyan = pow(max(dot(rd, normalize(vec3(-0.70, 0.26, 0.62))),0.0), 12.0);\n" +
"  float mag  = pow(max(dot(rd, normalize(vec3( 0.62,-0.40, 0.66))),0.0), 12.0);\n" +
"  float amb  = pow(max(dot(rd, normalize(vec3( 0.88, 0.16, 0.42))),0.0), 16.0);\n" +
"  col += vec3(1.00,0.99,0.97) * key  * 2.60;\n" +
"  col += vec3(0.12,0.86,1.00) * cyan * 2.40;\n" +
"  col += vec3(1.00,0.16,0.72) * mag  * 2.10;\n" +
"  col += vec3(1.00,0.62,0.18) * amb  * 1.00;\n" +
"  return col;\n" +
"}\n" +

"float marchIn(vec3 ro, vec3 rd){\n" +
"  float t = 0.015;\n" +
"  for(int i=0;i<26;i++){\n" +
"    float d = map(ro+rd*t);\n" +
"    if(d > -0.0012) break;\n" +
"    t -= d*0.8; if(t>5.0) break;\n" +
"  }\n" +
"  return t;\n" +
"}\n" +
"vec3 chan(vec3 pos, vec3 rd, vec3 n, float ior){\n" +
"  vec3 ri = refract(rd,n,1.0/ior);\n" +
"  if(dot(ri,ri)<0.0001) return vec3(0.0);\n" +
"  float t = marchIn(pos+ri*0.015, ri);\n" +
"  vec3 p2 = pos+ri*(t+0.015);\n" +
"  vec3 n2 = -calcNormal(p2);\n" +
"  vec3 o = refract(ri,n2,ior);\n" +
"  if(dot(o,o)<0.0001) o = reflect(ri,n2);\n" +
"  return env(o);\n" +
"}\n" +

"void main(){\n" +
"  vec2 uv = v_uv; uv.x *= uRes.x/uRes.y;\n" +
"  gRot = rotZ(uRot.z) * rotX(uRot.y + uTilt.y) * rotY(uRot.x + uTilt.x);\n" +
"  vec3 ro = vec3(0.0,0.0,3.55);\n" +
"  vec3 rd = normalize(vec3(uv*0.70,-1.0));\n" +
"  float R = 2.05*uScale;\n" +
"  float b = dot(ro,rd), c = dot(ro,ro)-R*R;\n" +
"  if(b*b-c < 0.0){ outColor = vec4(0.0); return; }\n" +
"  float t=0.0; bool hit=false;\n" +
"  for(int i=0;i<78;i++){\n" +
"    float d = map(ro+rd*t);\n" +
"    if(d<0.0012){ hit=true; break; }\n" +
"    t += d*0.92; if(t>7.0) break;\n" +
"  }\n" +
"  if(!hit){ outColor = vec4(0.0); return; }\n" +
"  vec3 pos = ro+rd*t;\n" +
"  vec3 n = calcNormal(pos);\n" +
"  float fres = pow(1.0-max(dot(-rd,n),0.0), 4.2);\n" +
"  vec3 cr=chan(pos,rd,n,1.36), cg=chan(pos,rd,n,1.50), cb=chan(pos,rd,n,1.66);\n" +
"  vec3 refr = vec3(cr.r,cg.g,cb.b);\n" +
"  vec3 refl = env(reflect(rd,n));\n" +
"  float ir = pow(fres,0.75);\n" +
"  vec3 sheen = 0.5+0.5*cos(6.28318*(vec3(0.,0.33,0.67)+ir*1.5+uTime*0.05));\n" +
"  vec3 col = mix(refr,refl,clamp(fres,0.0,1.0));\n" +
"  col += sheen*ir*0.24;\n" +
"  col += vec3(1.0)*pow(fres,6.5)*0.80;\n" +
"  vec3 h1 = normalize(normalize(vec3(0.45,0.72,-0.52))-rd);\n" +
"  col += vec3(1.0)*pow(max(dot(n,h1),0.0),190.0)*1.3;\n" +
"  col = col/(1.0+col);\n" +
"  col = pow(max(col,0.0), vec3(0.4545));\n" +
"  float lum = dot(col, vec3(0.2126,0.7152,0.0722));\n" +
"  float a = clamp(lum*1.15 + pow(fres,4.0)*0.5, 0.0, 1.0);\n" +
"  outColor = vec4(col,a);\n" +
"}\n";

  function sh(t,s){ var o=gl.createShader(t); gl.shaderSource(o,s); gl.compileShader(o);
    if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)){ console.error(gl.getShaderInfoLog(o)); return null; } return o; }
  var vs=sh(gl.VERTEX_SHADER,VERT), fs=sh(gl.FRAGMENT_SHADER,FRAG);
  if(!vs||!fs){ return null; }
  var prog=gl.createProgram(); gl.attachShader(prog,vs); gl.attachShader(prog,fs); gl.linkProgram(prog);
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS)){ console.error(gl.getProgramInfoLog(prog)); return null; }
  gl.useProgram(prog);

  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW);
  var a=gl.getAttribLocation(prog,"p"); gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);

  var uRes=gl.getUniformLocation(prog,"uRes"), uTime=gl.getUniformLocation(prog,"uTime");
  var uRot=gl.getUniformLocation(prog,"uRot");
  var uTilt=gl.getUniformLocation(prog,"uTilt"), uScale=gl.getUniformLocation(prog,"uScale");
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  var CAP = opts.cap || 520;   /* 300 was the pixelation */
  function resize(){
    var r = canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio||1, 1.4);
    var w = Math.round(r.width*dpr), h = Math.round(r.height*dpr);
    var m = Math.max(w,h);
    if(m > CAP){ w = Math.round(w*CAP/m); h = Math.round(h*CAP/m); }
    if(canvas.width!==w||canvas.height!==h){ canvas.width=w; canvas.height=h; gl.viewport(0,0,w,h); }
  }

  /* each object tumbles on its own axis mix, so no two look synchronised */
  var rot = { x: opts.startX || 0.6, y: -0.30, z: 0.0 };
  var axis = opts.axis || { x: 1, y: 0.35, z: 0.15 };
  var scale = opts.scale || 1.0;
  var tilt = { x: 0, y: 0 }, tiltT = { x: 0, y: 0 };
  var speed = 0.22, speedT = 0.22;
  var host = opts.host || canvas;
  host.addEventListener("pointerenter", function(){ speedT = 1.9; });
  host.addEventListener("pointerleave", function(){ speedT = 0.22; tiltT.x = 0; tiltT.y = 0; });
  /* the object leans with the card, so it reads as sitting inside it rather
     than being a flat picture printed on the face */
  host.addEventListener("pointermove", function (e) {
    var r = host.getBoundingClientRect();
    tiltT.x = ((e.clientX - r.left) / r.width  - 0.5) * 0.85;
    tiltT.y = ((e.clientY - r.top)  / r.height - 0.5) * 0.85;
  });

  var visible = true;
  if (window.IntersectionObserver) {
    new IntersectionObserver(function(es){ visible = es[0].isIntersecting; },
      { rootMargin: "80px" }).observe(canvas);
  }

  var t0 = performance.now(), last = t0, reported = false;
  function frame(now){
    var dt = Math.min((now-last)/1000, 0.05); last = now;
    if (visible) {
      resize();
      speed += (speedT - speed) * 0.06;
      rot.x += dt * speed * axis.x;
      rot.y += dt * speed * axis.y;
      rot.z += dt * speed * axis.z;
      tilt.x += (tiltT.x - tilt.x) * 0.08;
      tilt.y += (tiltT.y - tilt.y) * 0.08;
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, (now-t0)/1000);
      gl.uniform3f(uRot, rot.x, rot.y, rot.z);
      gl.uniform2f(uTilt, tilt.x, tilt.y);
      gl.uniform1f(uScale, scale);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!reported) {
        reported = true;
        if (typeof opts.onReady === "function") { opts.onReady(); }
      }
    }
    requestAnimationFrame(frame);
  }
  resize();
  requestAnimationFrame(frame);
  return { setSpeed: function(s){ speedT = s; } };
}
window.GlassObject = GlassObject;
