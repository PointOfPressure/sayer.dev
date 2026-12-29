/* g3d: a small WebGL2 renderer for the 3D games.
   Polygons with a depth buffer, not raymarching: a tower defence has several
   hundred objects on screen and marching them per-pixel is what made earlier
   glass experiments crawl on integrated graphics.

   Everything is instanced. A model here is a dozen small parts, and an enemy
   wave is sixty of those, so the naive one-draw-per-part loop spends all its
   time in uniform calls rather than in the GPU. Parts are batched by mesh and
   issued as a single drawArraysInstanced, which turns ~700 draws into ~20.

   No matrix library: what is needed is ~80 lines and a dependency isn't worth
   it. Rotation is full XYZ. The old Y-only version is why every model had to
   be a vertical stack of discs. */
window.G3D = (function () {
  "use strict";

  /* ---------- vec/mat helpers (column-major, GL convention) ---------- */
  function sub(a,b){ return [a[0]-b[0],a[1]-b[1],a[2]-b[2]]; }
  function dot(a,b){ return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]; }
  function cross(a,b){ return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]; }
  function norm(a){ var l=Math.hypot(a[0],a[1],a[2])||1; return [a[0]/l,a[1]/l,a[2]/l]; }

  var M = {
    ident: function () { return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]); },
    mul: function (a, b) {
      var o = new Float32Array(16);
      for (var c = 0; c < 4; c++) {
        for (var r = 0; r < 4; r++) {
          o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3];
        }
      }
      return o;
    },
    persp: function (fovy, aspect, near, far) {
      var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
      return new Float32Array([
        f/aspect,0,0,0,  0,f,0,0,  0,0,(far+near)*nf,-1,  0,0,2*far*near*nf,0
      ]);
    },
    lookAt: function (eye, at, up) {
      var z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
      return new Float32Array([
        x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0,
        -dot(x,eye), -dot(y,eye), -dot(z,eye), 1
      ]);
    }
  };

  /* Rotation order is Y then X then Z. Yaw first reads as "which way is it
     facing", which is what nearly every call site actually wants. */
  function rotMat(rx, ry, rz) {
    var cx=Math.cos(rx), sx=Math.sin(rx), cy=Math.cos(ry), sy=Math.sin(ry),
        cz=Math.cos(rz), sz=Math.sin(rz);
    return [
      cy*cz + sy*sx*sz,  cx*sz,  -sy*cz + cy*sx*sz,
      -cy*sz + sy*sx*cz, cx*cz,   sy*sz + cy*sx*cz,
      sy*cx,             -sx,     cy*cx
    ];
  }

  /* ---------- geometry ---------- */
  function mesh(pos, nrm) { return { pos: pos, nrm: nrm, count: pos.length / 3, id: ++meshId }; }
  var meshId = 0;

  function tri(a, b, c, o, n) {
    n = n || norm(cross(sub(b, a), sub(c, a)));
    o.p.push(a[0],a[1],a[2], b[0],b[1],b[2], c[0],c[1],c[2]);
    o.n.push(n[0],n[1],n[2], n[0],n[1],n[2], n[0],n[1],n[2]);
  }
  function quad(a, b, c, d, o) { tri(a,b,c,o); tri(a,c,d,o); }

  function box(w, h, d) {
    var x = w/2, y = h/2, z = d/2, o = { p: [], n: [] };
    var v = [[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z],[-x,-y,-z],[x,-y,-z],[x,y,-z],[-x,y,-z]];
    quad(v[0],v[1],v[2],v[3],o); quad(v[5],v[4],v[7],v[6],o);
    quad(v[4],v[0],v[3],v[7],o); quad(v[1],v[5],v[6],v[2],o);
    quad(v[3],v[2],v[6],v[7],o); quad(v[4],v[5],v[1],v[0],o);
    return mesh(new Float32Array(o.p), new Float32Array(o.n));
  }

  /* Radial solid: cylinder when r0==r1, cone when r1==0.
     Per-vertex radial normals, tilted by the slant, so curved surfaces shade
     smoothly instead of showing facets. Low `seg` gives a faceted crystal on
     purpose, which is what the enemy shapes use. */
  function radial(r0, r1, h, seg, flat) {
    seg = seg || 20;
    var o = { p: [], n: [] }, y0 = -h/2, y1 = h/2;
    var dr = r0 - r1;
    function sideN(a) { return norm([Math.cos(a)*h, dr, Math.sin(a)*h]); }
    function push(pt, nr) { o.p.push(pt[0],pt[1],pt[2]); o.n.push(nr[0],nr[1],nr[2]); }
    for (var i = 0; i < seg; i++) {
      var a0 = i/seg*Math.PI*2, a1 = (i+1)/seg*Math.PI*2, am = (a0+a1)/2;
      var n0 = flat ? sideN(am) : sideN(a0), n1 = flat ? sideN(am) : sideN(a1);
      var b0 = [Math.cos(a0)*r0, y0, Math.sin(a0)*r0];
      var b1 = [Math.cos(a1)*r0, y0, Math.sin(a1)*r0];
      var t0 = [Math.cos(a0)*r1, y1, Math.sin(a0)*r1];
      var t1 = [Math.cos(a1)*r1, y1, Math.sin(a1)*r1];
      if (r1 > 0.0001) {
        push(b0,n0); push(t0,n0); push(t1,n1);
        push(b0,n0); push(t1,n1); push(b1,n1);
      } else {
        push(b0,n0); push([0,y1,0],norm([n0[0]+n1[0],n0[1]+n1[1],n0[2]+n1[2]])); push(b1,n1);
      }
      push([0,y0,0],[0,-1,0]); push(b1,[0,-1,0]); push(b0,[0,-1,0]);
      if (r1 > 0.0001) { push([0,y1,0],[0,1,0]); push(t0,[0,1,0]); push(t1,[0,1,0]); }
    }
    return mesh(new Float32Array(o.p), new Float32Array(o.n));
  }

  /* n-sided prism/frustum with hard facet normals: hex bunkers, crystal shafts. */
  function prism(n, r0, r1, h) { return radial(r0, r1, h, n, true); }

  /* Double cone: the crystal silhouette most of the enemy shapes are cut from. */
  function bipyramid(n, r, h) {
    var o = { p: [], n: [] };
    for (var i = 0; i < n; i++) {
      var a0 = i/n*Math.PI*2, a1 = (i+1)/n*Math.PI*2;
      var p0 = [Math.cos(a0)*r, 0, Math.sin(a0)*r];
      var p1 = [Math.cos(a1)*r, 0, Math.sin(a1)*r];
      tri(p0, [0,h/2,0], p1, o);
      tri(p1, [0,-h/2,0], p0, o);
    }
    return mesh(new Float32Array(o.p), new Float32Array(o.n));
  }

  function sphere(r, seg) {
    seg = seg || 20;
    var o = { p: [], n: [] }, rings = Math.max(4, seg >> 1);
    function at(p, t) { return [Math.sin(p)*Math.cos(t), Math.cos(p), Math.sin(p)*Math.sin(t)]; }
    function push(u) { o.p.push(u[0]*r,u[1]*r,u[2]*r); o.n.push(u[0],u[1],u[2]); }
    for (var i = 0; i < rings; i++) {
      var p0 = i/rings*Math.PI, p1 = (i+1)/rings*Math.PI;
      for (var j = 0; j < seg; j++) {
        var t0 = j/seg*Math.PI*2, t1 = (j+1)/seg*Math.PI*2;
        var a = at(p0,t0), b = at(p1,t0), c = at(p1,t1), d = at(p0,t1);
        push(a); push(b); push(c);
        push(a); push(c); push(d);
      }
    }
    return mesh(new Float32Array(o.p), new Float32Array(o.n));
  }

  function torus(R, r, seg, ring) {
    seg = seg || 24; ring = ring || 10;
    var o = { p: [], n: [] };
    function at(u, v) {
      var cu=Math.cos(u), su=Math.sin(u), cv=Math.cos(v), sv=Math.sin(v);
      return { p:[(R+r*cv)*cu, r*sv, (R+r*cv)*su], n:[cv*cu, sv, cv*su] };
    }
    function push(q) { o.p.push(q.p[0],q.p[1],q.p[2]); o.n.push(q.n[0],q.n[1],q.n[2]); }
    for (var i = 0; i < seg; i++) {
      var u0 = i/seg*Math.PI*2, u1 = (i+1)/seg*Math.PI*2;
      for (var j = 0; j < ring; j++) {
        var v0 = j/ring*Math.PI*2, v1 = (j+1)/ring*Math.PI*2;
        var a=at(u0,v0), b=at(u1,v0), c=at(u1,v1), d=at(u0,v1);
        push(a); push(b); push(c); push(a); push(c); push(d);
      }
    }
    return mesh(new Float32Array(o.p), new Float32Array(o.n));
  }

  /* Platonic solids, hard-faceted. These are the vocabulary the enemies are
     built from. A tumbling octahedron reads as a creature in a way a sphere
     never does. */
  function fromFaces(verts, faces, r) {
    var o = { p: [], n: [] };
    faces.forEach(function (f) {
      var a = scale3(verts[f[0]], r), b = scale3(verts[f[1]], r), c = scale3(verts[f[2]], r);
      tri(a, b, c, o);
      for (var k = 3; k < f.length; k++) { tri(a, scale3(verts[f[k-1]], r), scale3(verts[f[k]], r), o); }
    });
    return mesh(new Float32Array(o.p), new Float32Array(o.n));
  }
  function scale3(v, s) { return [v[0]*s, v[1]*s, v[2]*s]; }

  function tetra(r) {
    var v = [[1,1,1],[-1,-1,1],[-1,1,-1],[1,-1,-1]].map(function (p) { return norm(p); });
    return fromFaces(v, [[0,1,2],[0,3,1],[0,2,3],[1,3,2]], r);
  }
  function octa(r) {
    var v = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    return fromFaces(v, [[0,2,4],[2,1,4],[1,3,4],[3,0,4],[2,0,5],[1,2,5],[3,1,5],[0,3,5]], r);
  }
  function icosa(r) {
    var t = (1 + Math.sqrt(5)) / 2;
    var v = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],
             [t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(function (p) { return norm(p); });
    var f = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],
             [10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],
             [2,4,11],[6,2,10],[8,6,7],[9,8,1]];
    return fromFaces(v, f, r);
  }
  function dodeca(r) {
    /* Built as a icosahedron dual would be overkill; a 12-face solid reads the
       same at this size as a truncated crystal, so use a stretched icosa. */
    return icosa(r);
  }

  /* Icosphere. A UV sphere bunches its triangles at the poles, which is
     exactly where the eye lands on a small object sitting on a plinth, so it
     reads as faceted no matter how many segments you throw at it. Subdividing
     an icosahedron spreads the error evenly and looks smooth at a quarter of
     the triangles. */
  function icosphere(r, sub) {
    sub = sub === undefined ? 2 : sub;
    var t = (1 + Math.sqrt(5)) / 2;
    var v = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],
             [t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(norm);
    var f = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],
             [10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],
             [2,4,11],[6,2,10],[8,6,7],[9,8,1]].map(function (x) {
      return [v[x[0]], v[x[1]], v[x[2]]];
    });
    for (var s = 0; s < sub; s++) {
      var out = [];
      for (var i = 0; i < f.length; i++) {
        var a = f[i][0], b = f[i][1], c = f[i][2];
        var ab = norm([a[0]+b[0], a[1]+b[1], a[2]+b[2]]);
        var bc = norm([b[0]+c[0], b[1]+c[1], b[2]+c[2]]);
        var ca = norm([c[0]+a[0], c[1]+a[1], c[2]+a[2]]);
        out.push([a,ab,ca], [b,bc,ab], [c,ca,bc], [ab,bc,ca]);
      }
      f = out;
    }
    var o = { p: [], n: [] };
    for (var k = 0; k < f.length; k++) {
      for (var j = 0; j < 3; j++) {
        var u = f[k][j];
        o.p.push(u[0]*r, u[1]*r, u[2]*r);
        o.n.push(u[0], u[1], u[2]);   /* on a sphere the normal IS the position */
      }
    }
    return mesh(new Float32Array(o.p), new Float32Array(o.n));
  }

  /* Rounded box. Nothing manufactured has a knife edge, and a chamfer is the
     single cheapest thing that makes a solid read as machined glass rather
     than as a placeholder cube: it gives the edge somewhere to catch a
     highlight. Built by pushing a subdivided cube's surface out from an inset
     box, which curves edges and corners and leaves the faces flat, with
     correct smooth normals falling out of the construction. */
  function roundBox(w, h, d, rad, seg) {
    seg = seg || 4;
    var hx = w/2, hy = h/2, hz = d/2;
    rad = Math.min(rad, hx, hy, hz);
    var ix = hx - rad, iy = hy - rad, iz = hz - rad;
    function at(p) {
      var qx = Math.max(-ix, Math.min(ix, p[0]));
      var qy = Math.max(-iy, Math.min(iy, p[1]));
      var qz = Math.max(-iz, Math.min(iz, p[2]));
      var dx = p[0]-qx, dy = p[1]-qy, dz = p[2]-qz;
      var l = Math.hypot(dx, dy, dz);
      if (l < 1e-9) { return { p: p, n: [0,1,0] }; }
      var n = [dx/l, dy/l, dz/l];
      return { p: [qx + n[0]*rad, qy + n[1]*rad, qz + n[2]*rad], n: n };
    }
    var o = { p: [], n: [] };
    var AX = [[0,1,2],[1,2,0],[2,0,1]];   /* which axis is the face normal */
    var EXT = [hx, hy, hz];
    function push(q) { o.p.push(q.p[0],q.p[1],q.p[2]); o.n.push(q.n[0],q.n[1],q.n[2]); }
    for (var a = 0; a < 3; a++) {
      var na = AX[a][0], ua = AX[a][1], va = AX[a][2];
      for (var sgn = -1; sgn <= 1; sgn += 2) {
        for (var i = 0; i < seg; i++) {
          for (var j = 0; j < seg; j++) {
            var c = [];
            [[i,j],[i+1,j],[i+1,j+1],[i,j+1]].forEach(function (g) {
              var p = [0,0,0];
              p[na] = EXT[na] * sgn;
              p[ua] = (g[0]/seg * 2 - 1) * EXT[ua];
              p[va] = (g[1]/seg * 2 - 1) * EXT[va];
              c.push(at(p));
            });
            if (sgn > 0) { push(c[0]); push(c[1]); push(c[2]); push(c[0]); push(c[2]); push(c[3]); }
            else         { push(c[0]); push(c[2]); push(c[1]); push(c[0]); push(c[3]); push(c[2]); }
          }
        }
      }
    }
    return mesh(new Float32Array(o.p), new Float32Array(o.n));
  }

  /* Flat pieces that live on the ground plane: path tiles, decals, shadows. */
  function plate(w, d) {
    var o = { p: [], n: [] }, x = w/2, z = d/2;
    quad([-x,0,z],[x,0,z],[x,0,-z],[-x,0,-z], o);
    return mesh(new Float32Array(o.p), new Float32Array(o.n));
  }
  function disc(r, seg) {
    seg = seg || 24;
    var o = { p: [], n: [] };
    for (var i = 0; i < seg; i++) {
      var a0 = i/seg*Math.PI*2, a1 = (i+1)/seg*Math.PI*2;
      tri([0,0,0], [Math.cos(a1)*r,0,Math.sin(a1)*r], [Math.cos(a0)*r,0,Math.sin(a0)*r], o, [0,1,0]);
    }
    return mesh(new Float32Array(o.p), new Float32Array(o.n));
  }

  /* Arrowhead: anything that wants to read as "moving fast in +Z". */
  function wedge(w, h, d) {
    var o = { p: [], n: [] }, x = w/2, y = h/2, z = d/2;
    var tip = [0,0,z], bl = [-x,-y,-z], br = [x,-y,-z], tl = [-x,y,-z], tr = [x,y,-z];
    tri(tip, br, tr, o); tri(tip, tr, tl, o); tri(tip, tl, bl, o); tri(tip, bl, br, o);
    quad(bl, tl, tr, br, o);
    return mesh(new Float32Array(o.p), new Float32Array(o.n));
  }

  /* ---------- shaders ---------- */
  var VS =
    "#version 300 es\n" +
    "layout(location=0) in vec3 aPos;\n" +
    "layout(location=1) in vec3 aNrm;\n" +
    "layout(location=2) in vec4 aM0;\n" +
    "layout(location=3) in vec4 aM1;\n" +
    "layout(location=4) in vec4 aM2;\n" +
    "layout(location=5) in vec4 aM3;\n" +
    "layout(location=6) in vec3 aN0;\n" +
    "layout(location=7) in vec3 aN1;\n" +
    "layout(location=8) in vec3 aN2;\n" +
    "layout(location=9) in vec4 aCol;\n" +   /* rgb + alpha */
    "layout(location=10) in vec2 aFx;\n" +   /* glow, metal */
    "uniform mat4 uVP;\n" +
    "out vec3 vN; out vec3 vW; out vec4 vCol; out vec2 vFx;\n" +
    "void main(){\n" +
    "  mat4 m = mat4(aM0,aM1,aM2,aM3);\n" +
    "  vec4 w = m*vec4(aPos,1.0);\n" +
    "  vW = w.xyz;\n" +
    "  vN = mat3(aN0,aN1,aN2)*aNrm;\n" +
    "  vCol = aCol; vFx = aFx;\n" +
    "  gl_Position = uVP*w;\n" +
    "}\n";

  /* One key light, one cool fill, a fresnel rim and a tight spec. The rim is
     what ties these solids to the glass identity used everywhere else on the
     site; without it they read as matte plastic. */
  var FS =
    "#version 300 es\n" +
    "precision highp float;\n" +
    "in vec3 vN; in vec3 vW; in vec4 vCol; in vec2 vFx;\n" +
    "out vec4 o;\n" +
    "uniform vec3 uEye; uniform vec3 uFog; uniform float uFogNear, uFogFar;\n" +
    "void main(){\n" +
    "  vec3 n = normalize(vN);\n" +
    "  vec3 v = normalize(uEye - vW);\n" +
    "  if (dot(n,v) < 0.0) n = -n;\n" +           /* both sides lit: no black holes */
    "  vec3 L1 = normalize(vec3(0.40,0.92,0.30));\n" +
    "  vec3 L2 = normalize(vec3(-0.65,0.30,-0.55));\n" +
    /* Wrapped (half-lambert) diffuse, squared. A raw max(dot(n,L),0) puts a
       hard terminator across every curved surface, and on a small object that
       hard line is most of what reads as "faceted", far more than the
       triangle count does. Wrapping removes the line without flattening the
       form. */
    "  float w1 = dot(n,L1)*0.5 + 0.5;\n" +
    "  float w2 = dot(n,L2)*0.5 + 0.5;\n" +
    "  float d = w1*w1*0.92 + w2*w2*0.30;\n" +
    /* Hemisphere ambient: cool from above, near-black from the board below.
       A single flat ambient constant is the other half of the flat look. */
    "  vec3 amb = mix(vec3(0.055,0.050,0.070), vec3(0.230,0.265,0.350), n.y*0.5+0.5);\n" +
    "  vec3 h1 = normalize(L1+v), h2 = normalize(L2+v);\n" +
    "  float sh = mix(30.0,120.0,vFx.y);\n" +
    "  float spec = pow(max(dot(n,h1),0.0), sh)*mix(0.40,1.15,vFx.y)\n" +
    "             + pow(max(dot(n,h2),0.0), sh*0.6)*mix(0.14,0.40,vFx.y);\n" +
    "  float fres = pow(1.0-max(dot(n,v),0.0), 3.2);\n" +
    "  vec3 c = vCol.rgb*(d + amb) + vec3(spec) + vec3(0.80,0.88,1.0)*fres*0.58 + vCol.rgb*vFx.x;\n" +
    "  float fog = clamp((length(uEye-vW)-uFogNear)/(uFogFar-uFogNear), 0.0, 1.0);\n" +
    "  c = mix(c, uFog, fog*0.92);\n" +
    "  o = vec4(c, vCol.a);\n" +
    "}\n";

  /* Ground is one quad with the grid drawn analytically. Doing it as geometry
     would be a few thousand thin boxes and it would shimmer at distance;
     fwidth-based line width keeps it crisp at every zoom. */
  var GVS =
    "#version 300 es\n" +
    "layout(location=0) in vec3 aPos;\n" +
    "uniform mat4 uVP; uniform vec2 uOrigin; uniform vec2 uSize;\n" +
    "out vec2 vG; out vec3 vW;\n" +
    "void main(){\n" +
    "  vec3 w = vec3(aPos.x*uSize.x + uOrigin.x, 0.0, aPos.z*uSize.y + uOrigin.y);\n" +
    "  vW = w; vG = w.xz;\n" +
    "  gl_Position = uVP*vec4(w,1.0);\n" +
    "}\n";
  var GFS =
    "#version 300 es\n" +
    "precision highp float;\n" +
    "in vec2 vG; in vec3 vW; out vec4 o;\n" +
    "uniform vec3 uEye; uniform vec3 uFog; uniform float uFogNear, uFogFar;\n" +
    "uniform vec3 uBase; uniform vec3 uLine; uniform vec2 uExtent; uniform float uCell;\n" +
    "void main(){\n" +
    "  vec2 g = vG/uCell;\n" +
    "  vec2 f = abs(fract(g-0.5)-0.5)/fwidth(g);\n" +
    "  float line = 1.0 - min(min(f.x,f.y), 1.0);\n" +
    "  vec2 e = abs(vG)/uExtent;\n" +
    "  float inside = step(max(e.x,e.y), 1.0);\n" +
    "  float edge = smoothstep(1.0, 0.55, max(e.x,e.y));\n" +
    "  vec3 c = mix(uBase*0.35, uBase, edge) + uLine*line*mix(0.25,1.0,edge);\n" +
    "  float fog = clamp((length(uEye-vW)-uFogNear)/(uFogFar-uFogNear), 0.0, 1.0);\n" +
    "  c = mix(c, uFog, fog*0.92);\n" +
    "  o = vec4(c, (0.55+0.45*inside)*(1.0-fog*0.55));\n" +
    "}\n";

  /* ---------- textured face discs ----------
     The only bitmaps on this site are the five portraits the tower defence
     cutscenes use, and they are meant to read as physical tokens in the scene
     rather than as an HTML strip pasted over it. That needs exactly one thing
     the renderer did not have: a sampler.

     No per-vertex UVs. The mesh is a unit disc in the XY plane, so the texture
     coordinate falls out of the object-space position, which keeps the vertex
     format identical to every other mesh and means nothing else has to change. */
  var FVS =
    "#version 300 es\n" +
    "layout(location=0) in vec3 aPos;\n" +
    "uniform mat4 uVP; uniform mat4 uM; uniform mat3 uN;\n" +
    "out vec2 vUV; out vec3 vN; out vec3 vW;\n" +
    "void main(){\n" +
    "  vUV = vec2(aPos.x + 0.5, 0.5 - aPos.y);\n" +
    "  vec4 w = uM*vec4(aPos,1.0);\n" +
    "  vW = w.xyz; vN = uN*vec3(0.0,0.0,1.0);\n" +
    "  gl_Position = uVP*w;\n" +
    "}\n";
  var FFS =
    "#version 300 es\n" +
    "precision highp float;\n" +
    "in vec2 vUV; in vec3 vN; in vec3 vW;\n" +
    "out vec4 o;\n" +
    "uniform sampler2D uTex;\n" +
    "uniform vec3 uEye; uniform vec3 uTint; uniform vec3 uRim;\n" +
    "uniform float uAlpha, uGlow, uSat, uHasTex;\n" +
    "void main(){\n" +
    "  vec2 d = vUV - vec2(0.5);\n" +
    "  float r = length(d);\n" +
    "  if (r > 0.5) { discard; }\n" +          /* a square texture cut to a coin */
    "  vec3 c = uHasTex > 0.5 ? texture(uTex, vUV).rgb : vec3(0.10,0.11,0.14);\n" +
    "  float g = dot(c, vec3(0.299,0.587,0.114));\n" +
    "  c = mix(vec3(g), c, uSat);\n" +
    "  vec3 n = normalize(vN);\n" +
    "  vec3 v = normalize(uEye - vW);\n" +
    "  float fres = pow(1.0 - max(dot(n,v),0.0), 3.0);\n" +
    /* A hairline of light around the cut edge: without it the disc reads as a
       photo floating in space rather than as a solid with a rim. */
    "  float edge = smoothstep(0.5, 0.44, r);\n" +
    "  float lip  = smoothstep(0.44, 0.5, r) * smoothstep(0.5, 0.47, r);\n" +
    "  c = c*uTint*(1.0 + uGlow) + vec3(0.80,0.88,1.0)*fres*0.35 + uRim*lip*2.2;\n" +
    "  o = vec4(c, uAlpha*max(edge, lip));\n" +
    "}\n";

  function compile(gl, vs, fs) {
    function sh(t, src) {
      var s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s), src); }
      return s;
    }
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(p)); return null; }
    return p;
  }

  /* 32 floats per instance: mat4, mat3 normal basis, rgba, glow+metal. */
  var STRIDE = 16 + 9 + 4 + 2;

  function create(canvas, opts) {
    opts = opts || {};
    var gl = canvas.getContext("webgl2", {
      alpha: !!opts.alpha, antialias: true, depth: true,
      premultipliedAlpha: false, powerPreference: "high-performance"
    });
    if (!gl) { return null; }

    var prog = compile(gl, VS, FS);
    var gprog = compile(gl, GVS, GFS);
    if (!prog || !gprog) { return null; }

    var U = {};
    ["uVP","uEye","uFog","uFogNear","uFogFar"].forEach(function (k) { U[k] = gl.getUniformLocation(prog, k); });
    var GU = {};
    ["uVP","uEye","uFog","uFogNear","uFogFar","uBase","uLine","uOrigin","uSize","uExtent","uCell"]
      .forEach(function (k) { GU[k] = gl.getUniformLocation(gprog, k); });

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    /* Meshes come from several generators with differing winding, and a
       wrongly-culled face is a silent hole. The scenes are small enough that
       drawing both sides costs nothing measurable, and the shader flips the
       normal to face the camera so back faces still light correctly. */
    gl.disable(gl.CULL_FACE);

    /* The ground is drawn non-instanced, so it gets a plain VAO with position
       only. Reusing an instanced batch's VAO here is what killed the context:
       drawArrays with divisor-1 attributes enabled reads instance 0 out of a
       buffer that the ground never fills. */
    var groundQuad = plate(1, 1), groundVAO = null;
    function groundSetup() {
      if (groundVAO) { return groundVAO; }
      groundVAO = gl.createVertexArray();
      gl.bindVertexArray(groundVAO);
      var pb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, pb);
      gl.bufferData(gl.ARRAY_BUFFER, groundQuad.pos, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      return groundVAO;
    }

    var eye = [0, 12, 14], VP = M.ident();
    var fog = [0, 0, 0], fogNear = 22, fogFar = 62;

    /* Face discs: one program, one XY-plane disc, built on first use so a page
       that never shows a cutscene never pays for it. */
    var fprog = null, FU = {}, faceVAO = null, faceMesh = null;
    var fm = new Float32Array(16), fn = new Float32Array(9);
    function faceSetup() {
      if (faceVAO) { return; }
      fprog = compile(gl, FVS, FFS);
      if (!fprog) { return; }
      ["uVP","uM","uN","uEye","uTint","uRim","uAlpha","uGlow","uSat","uHasTex","uTex"]
        .forEach(function (k) { FU[k] = gl.getUniformLocation(fprog, k); });
      var o = { p: [], n: [] }, seg = 40;
      for (var i = 0; i < seg; i++) {
        var a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
        tri([0,0,0], [Math.cos(a0)*0.5, Math.sin(a0)*0.5, 0],
            [Math.cos(a1)*0.5, Math.sin(a1)*0.5, 0], o, [0,0,1]);
      }
      faceMesh = mesh(new Float32Array(o.p), new Float32Array(o.n));
      faceVAO = gl.createVertexArray();
      gl.bindVertexArray(faceVAO);
      var pb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, pb);
      gl.bufferData(gl.ARRAY_BUFFER, faceMesh.pos, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    }

    /* One batch per mesh, grown on demand. Opaque and transparent are kept
       apart so the transparent pass can run with depth writes off. */
    var batches = Object.create(null), order = [];
    function batchFor(m) {
      var b = batches[m.id];
      if (!b) {
        b = batches[m.id] = { mesh: m, n: 0, cap: 64, data: new Float32Array(64 * STRIDE),
                              tn: 0, tcap: 32, tdata: new Float32Array(32 * STRIDE),
                              vao: null, buf: null };
        order.push(b);
      }
      return b;
    }

    function ensure(b, transparent) {
      if (transparent) {
        if (b.tn < b.tcap) { return; }
        b.tcap *= 2;
        var t = new Float32Array(b.tcap * STRIDE); t.set(b.tdata); b.tdata = t;
      } else {
        if (b.n < b.cap) { return; }
        b.cap *= 2;
        var d = new Float32Array(b.cap * STRIDE); d.set(b.data); b.data = d;
      }
    }

    function setupVAO(b) {
      if (b.vao) { return; }
      var m = b.mesh;
      b.vao = gl.createVertexArray();
      gl.bindVertexArray(b.vao);
      var pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb);
      gl.bufferData(gl.ARRAY_BUFFER, m.pos, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      var nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb);
      gl.bufferData(gl.ARRAY_BUFFER, m.nrm, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

      b.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
      /* Allocate up front. An attribute with divisor 1 pointing at a zero-byte
         buffer reads out of bounds on the first draw, which most drivers
         answer by losing the context rather than by drawing nothing. */
      gl.bufferData(gl.ARRAY_BUFFER, b.cap * STRIDE * 4, gl.DYNAMIC_DRAW);
      b.bytes = b.cap * STRIDE * 4;
      var s = STRIDE * 4;
      /* mat4 (4 slots) */
      for (var i = 0; i < 4; i++) {
        gl.enableVertexAttribArray(2 + i);
        gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, s, i * 16);
        gl.vertexAttribDivisor(2 + i, 1);
      }
      /* mat3 normal basis (3 slots) */
      for (var j = 0; j < 3; j++) {
        gl.enableVertexAttribArray(6 + j);
        gl.vertexAttribPointer(6 + j, 3, gl.FLOAT, false, s, 64 + j * 12);
        gl.vertexAttribDivisor(6 + j, 1);
      }
      gl.enableVertexAttribArray(9);
      gl.vertexAttribPointer(9, 4, gl.FLOAT, false, s, 100);
      gl.vertexAttribDivisor(9, 1);
      gl.enableVertexAttribArray(10);
      gl.vertexAttribPointer(10, 2, gl.FLOAT, false, s, 116);
      gl.vertexAttribDivisor(10, 1);
      gl.bindVertexArray(null);
    }

    /* Writing straight into the instance array avoids allocating a matrix per
       part per frame. At ~700 parts that is the difference between a steady
       60 and a sawtooth from the collector. */
    function write(arr, off, pos, rot, scl, col, alpha, glow, metal) {
      var sx, sy, sz;
      if (typeof scl === "number") { sx = sy = sz = scl; }
      else { sx = scl[0]; sy = scl[1]; sz = scl[2]; }
      var R;
      if (!rot) { R = [1,0,0, 0,1,0, 0,0,1]; }
      else if (typeof rot === "number") { R = rotMat(0, rot, 0); }
      else { R = rotMat(rot[0], rot[1], rot[2]); }

      arr[off   ] = R[0]*sx; arr[off+1 ] = R[1]*sx; arr[off+2 ] = R[2]*sx; arr[off+3 ] = 0;
      arr[off+4 ] = R[3]*sy; arr[off+5 ] = R[4]*sy; arr[off+6 ] = R[5]*sy; arr[off+7 ] = 0;
      arr[off+8 ] = R[6]*sz; arr[off+9 ] = R[7]*sz; arr[off+10] = R[8]*sz; arr[off+11] = 0;
      arr[off+12] = pos[0];  arr[off+13] = pos[1];  arr[off+14] = pos[2];  arr[off+15] = 1;
      /* Normal basis is the rotation with the reciprocal scale, which is the
         inverse-transpose for a TRS matrix and costs three divides. */
      var ix = 1/sx, iy = 1/sy, iz = 1/sz;
      arr[off+16] = R[0]*ix; arr[off+17] = R[1]*ix; arr[off+18] = R[2]*ix;
      arr[off+19] = R[3]*iy; arr[off+20] = R[4]*iy; arr[off+21] = R[5]*iy;
      arr[off+22] = R[6]*iz; arr[off+23] = R[7]*iz; arr[off+24] = R[8]*iz;
      arr[off+25] = col[0]; arr[off+26] = col[1]; arr[off+27] = col[2];
      arr[off+28] = alpha;
      arr[off+29] = glow;
      arr[off+30] = metal;
      arr[off+31] = 0;
    }

    function screenRay(clientX, clientY) {
      var r = canvas.getBoundingClientRect();
      var nx = ((clientX - r.left) / r.width) * 2 - 1;
      var ny = 1 - ((clientY - r.top) / r.height) * 2;
      var inv = invert(VP);
      if (!inv) { return null; }
      var p0 = apply(inv, [nx, ny, -1]), p1 = apply(inv, [nx, ny, 1]);
      return { o: p0, d: sub(p1, p0) };
    }

    var api = {
      gl: gl,
      mat4: M,

      resize: function () {
        var r = canvas.getBoundingClientRect();
        var dpr = Math.min(window.devicePixelRatio || 1, opts.maxDpr || 1.6);
        var w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h);
        }
        return w / h;
      },

      /* `aspect` is explicit when the whole canvas is not the whole picture.
         the tower shop renders a dozen little scenes into one context by
         moving the viewport, and each of those has its own shape. */
      camera: function (from, to, fov, aspect) {
        eye = from;
        var a = aspect || (canvas.width / canvas.height) || 1;
        VP = M.mul(M.persp((fov || 40) * Math.PI / 180, a, 0.35, 260),
                   M.lookAt(from, to || [0,0,0], [0,1,0]));
      },

      /* Draw into a sub-rectangle of the canvas, in CSS pixels from the
         top-left, so callers can lay slots out with the DOM and not think
         about GL's bottom-left origin or the device pixel ratio. */
      viewport: function (x, y, w, h) {
        if (x === undefined) {
          gl.disable(gl.SCISSOR_TEST);
          gl.viewport(0, 0, canvas.width, canvas.height);
          return;
        }
        var sx = canvas.width / (canvas.getBoundingClientRect().width || 1);
        var sy = canvas.height / (canvas.getBoundingClientRect().height || 1);
        var px = Math.round(x * sx), pw = Math.round(w * sx);
        var ph = Math.round(h * sy);
        var py = Math.round(canvas.height - (y + h) * sy);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(px, py, pw, ph);
        gl.viewport(px, py, pw, ph);
      },

      fog: function (col, near, far) { fog = col; fogNear = near; fogFar = far; },

      clear: function (r, g, b, a) {
        gl.clearColor(r || 0, g || 0, b || 0, a === undefined ? 1 : a);
        gl.depthMask(true);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      },

      begin: function () {
        for (var i = 0; i < order.length; i++) { order[i].n = 0; order[i].tn = 0; }
      },

      /* add(mesh, pos, rot, scale, col, glow, alpha, metal)
         rot: number (yaw) | [rx,ry,rz] | null.  col: [r,g,b] 0..1. */
      add: function (m, pos, rot, scl, col, glow, alpha, metal) {
        var b = batchFor(m);
        var a = alpha === undefined ? 1 : alpha;
        if (a >= 0.999) {
          ensure(b, false);
          write(b.data, b.n * STRIDE, pos, rot, scl === undefined ? 1 : scl,
                col || [0.8,0.82,0.88], 1, glow || 0, metal || 0);
          b.n++;
        } else {
          ensure(b, true);
          write(b.tdata, b.tn * STRIDE, pos, rot, scl === undefined ? 1 : scl,
                col || [0.8,0.82,0.88], a, glow || 0, metal || 0);
          b.tn++;
        }
      },

      ground: function (o) {
        o = o || {};
        gl.useProgram(gprog);
        gl.uniformMatrix4fv(GU.uVP, false, VP);
        gl.uniform3fv(GU.uEye, new Float32Array(eye));
        gl.uniform3fv(GU.uFog, new Float32Array(fog));
        gl.uniform1f(GU.uFogNear, fogNear);
        gl.uniform1f(GU.uFogFar, fogFar);
        gl.uniform3fv(GU.uBase, new Float32Array(o.base || [0.045,0.05,0.062]));
        gl.uniform3fv(GU.uLine, new Float32Array(o.line || [0.10,0.12,0.15]));
        gl.uniform2fv(GU.uOrigin, new Float32Array(o.origin || [0,0]));
        gl.uniform2fv(GU.uSize, new Float32Array(o.size || [120,120]));
        gl.uniform2fv(GU.uExtent, new Float32Array(o.extent || [16,12]));
        gl.uniform1f(GU.uCell, o.cell || 1);
        gl.bindVertexArray(groundSetup());
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLES, 0, groundQuad.count);
        gl.depthMask(true);
        gl.bindVertexArray(null);
      },

      flush: function () {
        gl.useProgram(prog);
        gl.uniformMatrix4fv(U.uVP, false, VP);
        gl.uniform3fv(U.uEye, new Float32Array(eye));
        gl.uniform3fv(U.uFog, new Float32Array(fog));
        gl.uniform1f(U.uFogNear, fogNear);
        gl.uniform1f(U.uFogFar, fogFar);

        /* Reallocating every batch's store twice a frame is thousands of
           allocations a second; sub-updating an already-large-enough store is
           not. bufferData is only reached when a batch has actually grown. */
        function upload(b, arr, n) {
          setupVAO(b);
          gl.bindVertexArray(b.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
          var view = arr.subarray(0, n * STRIDE);
          if (view.byteLength > b.bytes) {
            gl.bufferData(gl.ARRAY_BUFFER, view, gl.DYNAMIC_DRAW);
            b.bytes = view.byteLength;
          } else {
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, view);
          }
          gl.drawArraysInstanced(gl.TRIANGLES, 0, b.mesh.count, n);
        }

        var i, b;
        for (i = 0; i < order.length; i++) {
          b = order[i];
          if (b.n) { upload(b, b.data, b.n); }
        }
        /* Transparent parts last, without depth writes, so glass shells and
           phase-outs never punch a hole in what is behind them. */
        gl.depthMask(false);
        for (i = 0; i < order.length; i++) {
          b = order[i];
          if (b.tn) { upload(b, b.tdata, b.tn); }
        }
        gl.depthMask(true);
        gl.bindVertexArray(null);
      },

      /* Screen ray against a list of upright cylinders, nearest first, before
         falling back to the ground. Picking the ground plane alone is wrong by
         however tall the thing is: at a 50-degree camera a point 0.7 units up
         projects more than half a cell behind its own footprint, and at the
         lowest allowed tilt nearly two cells, so clicking a tower's body
         selects the tile behind it. Which is worse the better the angle looks.
         `list` items are { x, z, r, h, ref }. */
      pickObjects: function (clientX, clientY, list) {
        var ray = screenRay(clientX, clientY);
        if (!ray) { return null; }
        var best = null, bestT = Infinity;
        for (var i = 0; i < list.length; i++) {
          var o = list[i];
          var ox = ray.o[0] - o.x, oz = ray.o[2] - o.z;
          var a = ray.d[0]*ray.d[0] + ray.d[2]*ray.d[2];
          if (a < 1e-9) { continue; }
          var b = 2*(ox*ray.d[0] + oz*ray.d[2]);
          var c = ox*ox + oz*oz - o.r*o.r;
          var disc = b*b - 4*a*c;
          if (disc < 0) { continue; }
          var sq = Math.sqrt(disc);
          var t = (-b - sq) / (2*a);
          if (t < 0) { t = (-b + sq) / (2*a); }
          if (t < 0 || t >= bestT) { continue; }
          var y = ray.o[1] + ray.d[1]*t;
          if (y < -0.05 || y > o.h) { continue; }
          bestT = t; best = o;
        }
        return best;
      },

      /* The correct version of the two above: one ray, tested against the
         upright cylinders AND against a horizontal plane, returning whichever
         is actually nearer to the eye.

         `pickObjects` alone is wrong in the other direction: a ray that clears
         a tile in front of a tower carries on and still passes through the
         tower's cylinder behind it, so clicking empty ground selected the
         tower. Only comparing the two distances gets both cases right.

         `planeY` is the height of the surface you want to hit, not zero: build
         pads stand slightly proud of the board, and picking the board under
         them puts the cursor a fraction of a cell off at every camera angle.

         Returns null, or { obj, point, t }. obj is null for a plane hit. */
      raycast: function (clientX, clientY, list, planeY) {
        var ray = screenRay(clientX, clientY);
        if (!ray) { return null; }
        var best = null, bestT = Infinity, i;
        if (list) {
          for (i = 0; i < list.length; i++) {
            var o = list[i];
            var ox = ray.o[0] - o.x, oz = ray.o[2] - o.z;
            var a = ray.d[0]*ray.d[0] + ray.d[2]*ray.d[2];
            if (a < 1e-9) { continue; }
            var b = 2*(ox*ray.d[0] + oz*ray.d[2]);
            var c = ox*ox + oz*oz - o.r*o.r;
            var disc = b*b - 4*a*c;
            if (disc < 0) { continue; }
            var sq = Math.sqrt(disc);
            /* Clip the ray against the infinite cylinder and against the
               height slab and keep the overlap. Testing the two wall roots
               alone silently misses every short solid: a ray coming down at
               fifty degrees enters a build pad's infinite cylinder metres
               above the pad and leaves it metres below, so neither root is
               ever inside a slab 0.16 units tall, and nothing is ever
               clickable. The caps are half the solid at this camera angle. */
            var t0 = (-b - sq) / (2*a), t1 = (-b + sq) / (2*a);
            var y0 = o.y0 === undefined ? -0.05 : o.y0;
            var s0, s1;
            if (Math.abs(ray.d[1]) < 1e-9) {
              if (ray.o[1] < y0 || ray.o[1] > o.h) { continue; }
              s0 = -Infinity; s1 = Infinity;
            } else {
              s0 = (y0 - ray.o[1]) / ray.d[1];
              s1 = (o.h - ray.o[1]) / ray.d[1];
              if (s0 > s1) { var sw = s0; s0 = s1; s1 = sw; }
            }
            var tIn = Math.max(t0, s0), tOut = Math.min(t1, s1);
            if (tOut < 0 || tIn > tOut) { continue; }
            var t = Math.max(tIn, 0);
            if (t < bestT) { bestT = t; best = o; }
          }
        }
        var tp = Infinity;
        if (Math.abs(ray.d[1]) > 1e-6) {
          tp = ((planeY || 0) - ray.o[1]) / ray.d[1];
          if (tp < 0) { tp = Infinity; }
        }
        if (best && bestT <= tp) {
          return { obj: best, t: bestT,
                   point: [ray.o[0] + ray.d[0]*bestT, ray.o[1] + ray.d[1]*bestT, ray.o[2] + ray.d[2]*bestT] };
        }
        if (tp < Infinity) {
          return { obj: null, t: tp,
                   point: [ray.o[0] + ray.d[0]*tp, planeY || 0, ray.o[2] + ray.d[2]*tp] };
        }
        return null;
      },

      /* screen ray -> y=0 ground plane, for click-to-place */
      pick: function (clientX, clientY) {
        var ray = screenRay(clientX, clientY);
        if (!ray || Math.abs(ray.d[1]) < 1e-6) { return null; }
        var t = -ray.o[1] / ray.d[1];
        return [ray.o[0] + ray.d[0] * t, 0, ray.o[2] + ray.d[2] * t];
      },

      /* Upload an already-loaded <img> once and keep the handle. Returns null
         if the image is not decoded yet, so callers can simply try again next
         frame rather than tracking load events. */
      texture: function (img) {
        if (!img || !img.complete || !img.naturalWidth) { return null; }
        var t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);
        return t;
      },

      /* Draw one textured disc, immediately rather than batched: a scene has
         at most five of these and they are the last thing drawn.
         opts: { tint:[r,g,b], alpha, glow, sat } */
      face: function (tex, pos, rot, scl, opts) {
        faceSetup();
        if (!fprog) { return; }
        opts = opts || {};
        var R = !rot ? [1,0,0, 0,1,0, 0,0,1]
              : (typeof rot === "number" ? rotMat(0, rot, 0) : rotMat(rot[0], rot[1], rot[2]));
        var s = typeof scl === "number" ? [scl, scl, scl] : scl;
        fm[0]=R[0]*s[0]; fm[1]=R[1]*s[0]; fm[2]=R[2]*s[0]; fm[3]=0;
        fm[4]=R[3]*s[1]; fm[5]=R[4]*s[1]; fm[6]=R[5]*s[1]; fm[7]=0;
        fm[8]=R[6]*s[2]; fm[9]=R[7]*s[2]; fm[10]=R[8]*s[2]; fm[11]=0;
        fm[12]=pos[0]; fm[13]=pos[1]; fm[14]=pos[2]; fm[15]=1;
        fn[0]=R[0]; fn[1]=R[1]; fn[2]=R[2];
        fn[3]=R[3]; fn[4]=R[4]; fn[5]=R[5];
        fn[6]=R[6]; fn[7]=R[7]; fn[8]=R[8];
        gl.useProgram(fprog);
        gl.uniformMatrix4fv(FU.uVP, false, VP);
        gl.uniformMatrix4fv(FU.uM, false, fm);
        gl.uniformMatrix3fv(FU.uN, false, fn);
        gl.uniform3fv(FU.uEye, new Float32Array(eye));
        gl.uniform3fv(FU.uTint, new Float32Array(opts.tint || [1, 1, 1]));
        gl.uniform3fv(FU.uRim, new Float32Array(opts.rim || opts.tint || [1, 1, 1]));
        gl.uniform1f(FU.uAlpha, opts.alpha === undefined ? 1 : opts.alpha);
        gl.uniform1f(FU.uGlow, opts.glow || 0);
        gl.uniform1f(FU.uSat, opts.sat === undefined ? 1 : opts.sat);
        gl.uniform1f(FU.uHasTex, tex ? 1 : 0);
        if (tex) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.uniform1i(FU.uTex, 0);
        }
        gl.bindVertexArray(faceVAO);
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLES, 0, faceMesh.count);
        gl.depthMask(true);
        gl.bindVertexArray(null);
      },

      /* world -> screen, for pinning HTML labels to things in the scene */
      project: function (p) {
        var x=p[0], y=p[1], z=p[2];
        var w = VP[3]*x + VP[7]*y + VP[11]*z + VP[15];
        if (w <= 0.0001) { return null; }
        var r = canvas.getBoundingClientRect();
        return [
          ((VP[0]*x + VP[4]*y + VP[8]*z  + VP[12]) / w * 0.5 + 0.5) * r.width,
          (0.5 - (VP[1]*x + VP[5]*y + VP[9]*z  + VP[13]) / w * 0.5) * r.height
        ];
      }
    };
    return api;
  }

  function apply(m, v) {
    var x=v[0],y=v[1],z=v[2];
    var w = m[3]*x+m[7]*y+m[11]*z+m[15] || 1;
    return [(m[0]*x+m[4]*y+m[8]*z+m[12])/w, (m[1]*x+m[5]*y+m[9]*z+m[13])/w, (m[2]*x+m[6]*y+m[10]*z+m[14])/w];
  }
  function invert(m) {
    var i = new Float32Array(16), a = m;
    var b00=a[0]*a[5]-a[1]*a[4], b01=a[0]*a[6]-a[2]*a[4], b02=a[0]*a[7]-a[3]*a[4],
        b03=a[1]*a[6]-a[2]*a[5], b04=a[1]*a[7]-a[3]*a[5], b05=a[2]*a[7]-a[3]*a[6],
        b06=a[8]*a[13]-a[9]*a[12], b07=a[8]*a[14]-a[10]*a[12], b08=a[8]*a[15]-a[11]*a[12],
        b09=a[9]*a[14]-a[10]*a[13], b10=a[9]*a[15]-a[11]*a[13], b11=a[10]*a[15]-a[11]*a[14];
    var det = b00*b11-b01*b10+b02*b09+b03*b08-b04*b07+b05*b06;
    if (!det) { return null; }
    det = 1/det;
    i[0]=(a[5]*b11-a[6]*b10+a[7]*b09)*det;  i[1]=(a[2]*b10-a[1]*b11-a[3]*b09)*det;
    i[2]=(a[13]*b05-a[14]*b04+a[15]*b03)*det; i[3]=(a[10]*b04-a[9]*b05-a[11]*b03)*det;
    i[4]=(a[6]*b08-a[4]*b11-a[7]*b07)*det;  i[5]=(a[0]*b11-a[2]*b08+a[3]*b07)*det;
    i[6]=(a[14]*b02-a[12]*b05-a[15]*b01)*det; i[7]=(a[8]*b05-a[10]*b02+a[11]*b01)*det;
    i[8]=(a[4]*b10-a[5]*b08+a[7]*b06)*det;  i[9]=(a[1]*b08-a[0]*b10-a[3]*b06)*det;
    i[10]=(a[12]*b04-a[13]*b02+a[15]*b00)*det; i[11]=(a[9]*b02-a[8]*b04-a[11]*b00)*det;
    i[12]=(a[5]*b07-a[4]*b09-a[6]*b06)*det; i[13]=(a[0]*b09-a[1]*b07+a[2]*b06)*det;
    i[14]=(a[13]*b01-a[12]*b03-a[14]*b00)*det; i[15]=(a[8]*b03-a[9]*b01+a[10]*b00)*det;
    return i;
  }

  return {
    create: create, mat4: M, rotMat: rotMat,
    box: box, roundBox: roundBox, radial: radial, prism: prism, bipyramid: bipyramid,
    sphere: sphere, icosphere: icosphere, torus: torus,
    tetra: tetra, octa: octa, icosa: icosa, dodeca: dodeca,
    plate: plate, disc: disc, wedge: wedge
  };
})();
