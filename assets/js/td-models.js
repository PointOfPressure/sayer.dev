/* td-models: the 3D vocabulary for noom's TD.

   Every tower and every enemy is modelled from primitives rather than being a
   coloured blob with a number over it. Two rules hold the look together:

   towers  are architecture: a dark smoked-glass plinth, a machined body, and
           one hot accent element in the tower's own colour that moves. The
           plinth is shared so a board full of different towers still reads as
           one army.
   enemies are abstract solids, never creatures: tumbling crystals, caged
           cores, gyroscopes, shells that come apart. Silhouette carries the
           threat. You should be able to name the type from its outline at the
           far end of the board with the colour turned off.

   Models are draw functions, not data, because half of what makes them read is
   state: a shield shell that separates as it breaks, a boss whose rings speed
   up between phases, a phantom that goes translucent mid-phase. */
window.TDModels = (function () {
  "use strict";

  var G = window.G3D;

  /* ---------- shared meshes, built once ---------- */
  var K = {};
  function meshes() {
    if (K.box) { return K; }
    K.box    = G.box(1, 1, 1);
    /* Chamfered variants for anything that is meant to read as machined. The
       edge highlight a chamfer catches is most of the difference between
       "glass component" and "placeholder cube". */
    K.rbox   = G.roundBox(1, 1, 1, 0.17, 3);
    K.rboxS  = G.roundBox(1, 1, 1, 0.32, 4);
    K.plate  = G.plate(1, 1);
    K.disc   = G.disc(0.5, 32);
    K.sph    = G.icosphere(0.5, 2);
    K.sphLo  = G.icosphere(0.5, 1);
    K.cyl    = G.radial(0.5, 0.5, 1, 26);
    K.cyl6   = G.prism(6, 0.5, 0.5, 1);
    K.cyl8   = G.prism(8, 0.5, 0.5, 1);
    K.cyl3   = G.prism(3, 0.5, 0.5, 1);
    K.cone   = G.radial(0.5, 0, 1, 26);
    K.cone6  = G.prism(6, 0.5, 0, 1);
    K.taper  = G.radial(0.5, 0.26, 1, 26);
    K.dome   = G.radial(0.5, 0.34, 1, 26);
    K.tetra  = G.tetra(0.5);
    K.octa   = G.octa(0.5);
    K.icosa  = G.icosa(0.5);
    K.bipy6  = G.bipyramid(6, 0.5, 1);
    K.bipy4  = G.bipyramid(4, 0.5, 1);
    K.bipy8  = G.bipyramid(8, 0.5, 1);
    /* ringT is on nearly every object (plinths, level pips, range circles,
       every effect ring), so its segment count is the biggest single lever on
       vertex cost. It also silhouettes against black constantly, which is
       where segmentation shows worst, so it gets the resolution back. */
    K.ring   = G.torus(0.5, 0.075, 36, 8);
    K.ringT  = G.torus(0.5, 0.032, 40, 6);
    K.ringF  = G.torus(0.5, 0.14, 32, 9);
    K.wedge  = G.wedge(1, 1, 1);
    return K;
  }

  /* ---------- colour ---------- */
  var cache = Object.create(null);
  function rgb(hex) {
    var c = cache[hex];
    if (c) { return c; }
    var s = String(hex || "#ffffff").replace("#", "");
    if (s.length === 3) { s = s[0]+s[0]+s[1]+s[1]+s[2]+s[2]; }
    c = cache[hex] = [
      parseInt(s.slice(0,2),16)/255, parseInt(s.slice(2,4),16)/255, parseInt(s.slice(4,6),16)/255
    ];
    return c;
  }
  function mix(a, b, t) { return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t]; }
  function dim(c, k) { return [c[0]*k, c[1]*k, c[2]*k]; }

  /* Dark enough to stay "midnight black", light enough that the modelling
     actually reads at board distance. Below roughly 0.14 the shading gradient
     collapses and every tower becomes the same silhouette-free blob. */
  var SHELL = [0.245, 0.265, 0.315];   /* smoked glass body */
  var METAL = [0.460, 0.495, 0.570];   /* machined trim */
  var DARK  = [0.070, 0.078, 0.098];

  /* ---------- construction helpers ---------- */

  /* Every tower stands on this. Level shows as stacked trim rings rather than
     a number, so a maxed board reads as a maxed board from across the room. */
  function plinth(R, x, z, col, level, sel) {
    var M = meshes();
    R.add(M.cyl6, [x, 0.10, z], 0.52, [1.62, 0.20, 1.62], DARK, 0, 1, 0.35);
    R.add(M.cyl6, [x, 0.24, z], 0.52, [1.36, 0.14, 1.36], SHELL, 0, 1, 0.72);
    /* The identity ring is dim on purpose: at 20 towers a board of bright
       hoops reads as 20 selected towers and the models underneath disappear.
       Selection is the only thing that gets to be loud. */
    R.add(M.ringT, [x, 0.325, z], 0, [1.34, 1, 1.34], col, sel ? 1.6 : 0.28, 1, 0.4);
    for (var i = 0; i < Math.min(level - 1, 4); i++) {
      R.add(M.ringT, [x, 0.36 + i * 0.055, z], 0, [1.02 - i * 0.11, 1, 1.02 - i * 0.11],
            col, 0.45, 1, 0.4);
    }
  }

  /* A build pad. This is the only place a tower can stand, so it has to read
     as a socket from across the board: a dark hex slab, a rim in the pad's
     state colour, and a lit centre when it is empty and affordable. High
     ground is the same slab lifted, with a visible column under it, because
     "+0.6 range" has to be something you can see rather than something you
     have to be told. */
  var PAD_LIFT = 0.30;
  function pad(R, p, state, tm) {
    var M = meshes();
    var lift = p.high ? PAD_LIFT : 0;
    var col = state === "ok"   ? [0.42, 0.85, 0.58]
            : state === "hint" ? [0.30, 0.52, 0.40]
            : state === "poor" ? [0.85, 0.62, 0.30]
            : state === "sel"  ? [0.90, 0.94, 1.00]
            : [0.30, 0.34, 0.44];
    if (p.high) {
      R.add(M.cyl6, [p.x, lift * 0.5, p.z], 0.52, [1.16, lift, 1.16], DARK, 0, 1, 0.4);
    }
    R.add(M.cyl6, [p.x, lift + 0.035, p.z], 0.52, [1.52, 0.07, 1.52],
          p.tower ? DARK : [0.115, 0.128, 0.158], 0, 1, 0.45);
    var quiet = state === "idle" || state === "hint";
    R.add(M.ringT, [p.x, lift + 0.075, p.z], 0, [1.30, 1, 1.30], col,
          quiet ? 0.24 : 0.9, quiet ? 0.75 : 1, 0.4);
    if (!p.tower) {
      var b = 0.5 + 0.5 * Math.sin(tm * 1.4 + p.id);
      R.add(M.ringT, [p.x, lift + 0.08, p.z], 0, [0.44 + b * 0.10, 1, 0.44 + b * 0.10],
            col, quiet ? 0.40 : 1.2, quiet ? 0.55 : 0.9, 0.3);
    }
  }

  /* Tower models draw at absolute world positions, and a tower on high ground
     has to sit on top of its pad rather than inside it. Rather than thread a
     y-offset through fifteen model functions, hand them a renderer that adds
     one. Shared and mutated rather than allocated per tower per frame. */
  var liftProxy = { dy: 0, R: null, add: function (m, pos, rot, scl, col, glow, alpha, metal) {
    liftProxy.R.add(m, [pos[0], pos[1] + liftProxy.dy, pos[2]], rot, scl, col, glow, alpha, metal);
  } };
  function lift(R, dy) { liftProxy.R = R; liftProxy.dy = dy; return dy ? liftProxy : R; }

  /* Barrel pointing along +Z of the tower's own yaw. */
  function barrel(R, x, y, z, yaw, len, rad, off, col, glow) {
    var M = meshes();
    var s = Math.sin(yaw), c = Math.cos(yaw);
    R.add(M.cyl, [x + s * (off + len / 2), y, z + c * (off + len / 2)],
          [Math.PI / 2, yaw, 0], [rad, len, rad], col || METAL, glow || 0, 1, 0.8);
  }

  function orbit(R, mesh, x, y, z, rad, ang, s, col, glow, alpha, spin) {
    R.add(mesh, [x + Math.cos(ang) * rad, y, z + Math.sin(ang) * rad],
          spin || [0, -ang, 0], s, col, glow, alpha === undefined ? 1 : alpha, 0.5);
  }

  /* ================= TOWERS =================
     Each entry draws one tower at (x,z). `t` carries live state:
       t.aim   turret yaw in radians
       t.level 1..5
       t.pulse 0..1 recoil, decays after each shot
       t.sel   selected
     `col` is the tower's accent colour, already converted. */

  var TOWER = {

    /* SENTINEL: twin autocannon on a swivel. The workhorse silhouette. */
    gun: function (R, x, z, t, col, tm) {
      var M = meshes(), y = 0.44, k = 1 - t.pulse * 0.22;
      R.add(M.cyl8, [x, y, z], t.aim, [0.62, 0.34, 0.62], SHELL, 0, 1, 0.75);
      R.add(M.rbox, [x, y + 0.22, z], t.aim, [0.44, 0.20, 0.52], METAL, 0, 1, 0.85);
      barrel(R, x, y + 0.24, z, t.aim, 0.62 * k, 0.075, 0.14, METAL, 0);
      barrel(R, x + Math.cos(t.aim) * 0.13, y + 0.24, z - Math.sin(t.aim) * 0.13,
             t.aim, 0.62 * k, 0.075, 0.14, METAL, 0);
      R.add(M.rbox, [x, y + 0.40, z], t.aim, [0.10, 0.10, 0.10], col, 0.6 + t.pulse * 2.2, 1, 0.3);
    },

    /* APEX: a single long rail with a floating lens that tracks. */
    snipe: function (R, x, z, t, col, tm) {
      var M = meshes(), y = 0.44;
      R.add(M.cyl, [x, y, z], t.aim, [0.46, 0.26, 0.46], SHELL, 0, 1, 0.8);
      R.add(M.rbox, [x, y + 0.18, z], t.aim, [0.20, 0.14, 0.62], METAL, 0, 1, 0.9);
      barrel(R, x, y + 0.20, z, t.aim, 1.05 - t.pulse * 0.3, 0.045, 0.20, METAL, 0);
      var ly = y + 0.52 + Math.sin(tm * 1.6) * 0.03;
      R.add(M.octa, [x, ly, z], [tm * 0.5, tm * 0.8, 0], 0.20, col, 0.9 + t.pulse * 1.5, 1, 0.2);
      R.add(M.ringT, [x, ly, z], [Math.PI / 2, tm * 1.2, 0], [0.44, 1, 0.44], col, 0.6, 0.5, 0.2);
    },

    /* CRYO: an open freeze core: three plates around a cold centre. */
    slow: function (R, x, z, t, col, tm) {
      var M = meshes(), y = 0.48;
      R.add(M.cyl3, [x, y - 0.10, z], tm * 0.3, [0.52, 0.30, 0.52], SHELL, 0, 1, 0.7);
      for (var i = 0; i < 3; i++) {
        var a = tm * 0.55 + i * Math.PI * 2 / 3;
        R.add(M.rbox, [x + Math.cos(a) * 0.30, y + 0.20, z + Math.sin(a) * 0.30],
              [0, -a, 0.30], [0.07, 0.44, 0.20], mix(SHELL, col, 0.25), 0.25, 1, 0.6);
      }
      var p = 0.20 + Math.sin(tm * 2.2) * 0.022;
      R.add(M.icosa, [x, y + 0.26, z], [tm * 0.4, -tm * 0.7, 0], p, col, 1.1, 1, 0.2);
    },

    /* BURST: a squat mortar drum with a shell visibly seated in the throat. */
    bomb: function (R, x, z, t, col, tm) {
      var M = meshes(), y = 0.44;
      R.add(M.cyl8, [x, y, z], t.aim, [0.66, 0.30, 0.66], SHELL, 0, 1, 0.7);
      R.add(M.taper, [x, y + 0.34, z], [0.34, t.aim, 0], [0.46, 0.52, 0.46], METAL, 0, 1, 0.85);
      R.add(M.sphLo, [x + Math.sin(t.aim) * 0.10, y + 0.60 + t.pulse * 0.24, z + Math.cos(t.aim) * 0.10],
            0, 0.22, col, 0.5 + t.pulse * 2, 1, 0.35);
    },

    /* BEAM: a focusing tube with three lens rings; the rings crowd the
       muzzle while it is firing. */
    laser: function (R, x, z, t, col, tm) {
      var M = meshes(), y = 0.46;
      R.add(M.cyl, [x, y, z], t.aim, [0.44, 0.28, 0.44], SHELL, 0, 1, 0.8);
      barrel(R, x, y + 0.16, z, t.aim, 0.80, 0.10, 0.10, METAL, 0);
      var s = Math.sin(t.aim), c = Math.cos(t.aim);
      for (var i = 0; i < 3; i++) {
        var d = 0.26 + i * 0.24 + t.pulse * 0.14;
        R.add(M.ringT, [x + s * d, y + 0.16, z + c * d], [Math.PI / 2, t.aim, 0],
              [0.36 - i * 0.05, 1, 0.36 - i * 0.05], col, 0.7 + t.pulse * 1.4, 1, 0.3);
      }
      if (t.pulse > 0.05) {
        R.add(M.cyl, [x + s * 0.9, y + 0.16, z + c * 0.9], [Math.PI / 2, t.aim, 0],
              [0.05, 0.5, 0.05], col, 2.4, t.pulse, 0);
      }
    },

    /* RAMPART: the heaviest thing on the board. Braced legs and an elevated
       tube, because the tower that throws enemies back down the lane has to
       look like it is lobbing something rather than shooting it. */
    bastion: function (R, x, z, t, col, tm) {
      var M = meshes(), y = 0.46;
      for (var i = 0; i < 4; i++) {
        var a = i * Math.PI / 2 + 0.78;
        R.add(M.rbox, [x + Math.cos(a) * 0.44, y - 0.14, z + Math.sin(a) * 0.44],
              [0, -a, 0.42], [0.12, 0.40, 0.14], METAL, 0, 1, 0.85);
      }
      R.add(M.cyl8, [x, y + 0.10, z], t.aim, [0.60, 0.34, 0.60], SHELL, 0, 1, 0.7);
      R.add(M.taper, [x, y + 0.52, z], [0.55 - t.pulse * 0.3, t.aim, 0], [0.36, 0.90, 0.36], METAL, 0, 1, 0.9);
      R.add(M.ring, [x, y + 0.16, z], [0, t.aim, 0], [1.10, 1, 1.10], col, 0.45, 1, 0.35);
    },


    /* EMP: a coil pair with a charge bead climbing between them. */
    emp: function (R, x, z, t, col, tm) {
      var M = meshes(), y = 0.44;
      R.add(M.cyl, [x, y, z], 0, [0.44, 0.24, 0.44], SHELL, 0, 1, 0.75);
      R.add(M.cyl, [x - 0.20, y + 0.34, z], 0, [0.14, 0.52, 0.14], METAL, 0, 1, 0.9);
      R.add(M.cyl, [x + 0.20, y + 0.34, z], 0, [0.14, 0.52, 0.14], METAL, 0, 1, 0.9);
      for (var i = 0; i < 3; i++) {
        var f = ((tm * 0.9 + i / 3) % 1);
        R.add(M.ringT, [x, y + 0.12 + f * 0.50, z], [Math.PI / 2, 0, Math.PI / 2],
              [0.44, 1, 0.44], col, 1.2, 1 - f * 0.6, 0.2);
      }
      R.add(M.sphLo, [x, y + 0.68, z], 0, 0.15 + t.pulse * 0.12, col, 1.0 + t.pulse * 2, 1, 0.2);
    },

    /* CHAIN: a fork: two prongs with an arc bead jumping the gap. */
    chain: function (R, x, z, t, col, tm) {
      var M = meshes(), y = 0.44;
      R.add(M.cyl, [x, y, z], t.aim, [0.42, 0.26, 0.42], SHELL, 0, 1, 0.8);
      var s = Math.sin(t.aim), c = Math.cos(t.aim);
      for (var k = -1; k <= 1; k += 2) {
        R.add(M.cone, [x + c * 0.16 * k + s * 0.14, y + 0.44, z - s * 0.16 * k + c * 0.14],
              [0.22, t.aim, 0], [0.11, 0.60, 0.11], METAL, 0, 1, 0.9);
      }
      var j = Math.abs(Math.sin(tm * 7 + t.aim));
      R.add(M.octa, [x + s * 0.20, y + 0.70 + j * 0.06, z + c * 0.20], [tm * 3, tm * 4, 0],
            0.13, col, 1.4 + t.pulse * 2, 1, 0.2);
    },



    /* AMP: a floating prism in an open frame; the frame never turns, the
       prism always does. */
    amp: function (R, x, z, t, col, tm) {
      var M = meshes();
      R.add(M.cyl, [x, 0.36, z], 0, [0.40, 0.22, 0.40], SHELL, 0, 1, 0.75);
      for (var i = 0; i < 3; i++) {
        var a = i * Math.PI * 2 / 3;
        R.add(M.rbox, [x + Math.cos(a) * 0.26, 0.62, z + Math.sin(a) * 0.26],
              [0, -a, 0], [0.055, 0.56, 0.055], METAL, 0, 1, 0.9);
      }
      R.add(M.bipy6, [x, 0.72 + Math.sin(tm * 1.7) * 0.04, z], [0, tm * 1.1, 0.2],
            [0.24, 0.44, 0.24], col, 1.0, 1, 0.2);
    },


    /* BEACON: an economy pylon: a slow-turning coin stack, no weapon. */
    beacon: function (R, x, z, t, col, tm) {
      var M = meshes();
      R.add(M.cyl6, [x, 0.36, z], 0.4, [0.50, 0.22, 0.50], SHELL, 0, 1, 0.7);
      for (var i = 0; i < 3; i++) {
        R.add(M.cyl8, [x, 0.52 + i * 0.16 + Math.sin(tm * 1.2 + i) * 0.018, z],
              tm * (0.5 + i * 0.25), [0.42 - i * 0.06, 0.07, 0.42 - i * 0.06], col,
              0.55 + i * 0.2, 1, 0.35);
      }
      R.add(M.octa, [x, 1.02 + Math.sin(tm * 1.5) * 0.04, z], [tm * 0.7, tm, 0], 0.13, col, 1.2, 1, 0.2);
    },



    /* FLAK: a four-barrel cluster that spins up while firing. */
    flak: function (R, x, z, t, col, tm) {
      var M = meshes(), y = 0.44;
      R.add(M.cyl8, [x, y, z], t.aim, [0.56, 0.28, 0.56], SHELL, 0, 1, 0.75);
      var roll = tm * (2 + t.pulse * 22);
      for (var i = 0; i < 4; i++) {
        var a = roll + i * Math.PI / 2;
        var ox = Math.cos(a) * 0.13, oy = Math.sin(a) * 0.13;
        var s = Math.sin(t.aim), c = Math.cos(t.aim);
        R.add(M.cyl, [x + c * ox + s * 0.34, y + 0.24 + oy, z - s * ox + c * 0.34],
              [Math.PI / 2, t.aim, 0], [0.055, 0.52, 0.055], METAL, 0, 1, 0.85);
      }
      R.add(M.ringT, [x + Math.sin(t.aim) * 0.14, y + 0.24, z + Math.cos(t.aim) * 0.14],
            [Math.PI / 2, t.aim, 0], [0.42, 1, 0.42], col, 0.7 + t.pulse * 2, 1, 0.3);
    },


    /* NOVA: the ultimate. A caged sun that visibly winds up to its pulse. */
    nova: function (R, x, z, t, col, tm) {
      var M = meshes(), ch = t.charge || 0;
      R.add(M.cyl8, [x, 0.28, z], 0, [0.92, 0.34, 0.92], SHELL, 0, 1, 0.7);
      R.add(M.sph, [x, 0.78, z], 0, 0.26 + ch * 0.14, col, 0.8 + ch * 3.2, 1, 0.15);
      for (var i = 0; i < 3; i++) {
        R.add(M.ring, [x, 0.78, z],
              [Math.PI / 2 * (i === 0 ? 1 : 0) + i * 0.9, tm * (0.8 + i * 0.5 + ch * 3), i * 0.7],
              [0.90 + i * 0.10, 1, 0.90 + i * 0.10], col, 0.5 + ch, 1, 0.3);
      }
      for (var j = 0; j < 4; j++) {
        var a = j * Math.PI / 2 + 0.4;
        R.add(M.cone, [x + Math.cos(a) * 0.52, 0.44, z + Math.sin(a) * 0.52],
              [0, -a, 0], [0.10, 0.34, 0.10], METAL, 0, 1, 0.9);
      }
    },

    /* PYRENAD: a flame projector: stubby, wide-mouthed, with a pilot light. */
    inferno: function (R, x, z, t, col, tm) {
      var M = meshes(), y = 0.44;
      R.add(M.cyl, [x, y, z], t.aim, [0.48, 0.26, 0.48], SHELL, 0, 1, 0.75);
      R.add(M.cyl, [x - 0.22, y + 0.30, z], [0, 0, 0.2], [0.16, 0.46, 0.16], METAL, 0, 1, 0.9);
      var s = Math.sin(t.aim), c = Math.cos(t.aim);
      R.add(M.taper, [x + s * 0.34, y + 0.22, z + c * 0.34], [Math.PI / 2, t.aim, 0],
            [0.30, 0.52, 0.30], METAL, 0, 1, 0.85);
      R.add(M.cone, [x + s * 0.62, y + 0.22, z + c * 0.62], [-Math.PI / 2, t.aim, 0],
            [0.20 + t.pulse * 0.2, 0.42 + t.pulse * 0.5, 0.20 + t.pulse * 0.2],
            col, 1.4 + t.pulse * 2, 0.75, 0.1);
    },




    /* VOID LENS: a black aperture inside a floating ring; nothing touches. */
    void_lens: function (R, x, z, t, col, tm) {
      var M = meshes(), y = 0.56;
      R.add(M.cyl6, [x, 0.30, z], 0.5, [0.48, 0.26, 0.48], SHELL, 0, 1, 0.7);
      R.add(M.ringF, [x, y + 0.24, z], [Math.PI / 2, t.aim, 0], [1.0, 1, 1.0],
            mix(SHELL, col, 0.3), 0.25, 1, 0.6);
      R.add(M.disc, [x, y + 0.24, z], [Math.PI / 2, t.aim, 0], [0.66, 1, 0.66], DARK, 0, 1, 0);
      R.add(M.ringT, [x, y + 0.24, z], [Math.PI / 2, t.aim + tm * 2, 0],
            [0.52 + t.pulse * 0.3, 1, 0.52 + t.pulse * 0.3], col, 1.3 + t.pulse * 2, 1, 0.25);
    },



  };

  /* ================= ENEMIES =================
     `e` carries: hp/maxHp, shield/maxShield, size, phased, _shifted, angle
     (facing), t (age). All draw at (x, y, z) with y already lifted. */

  var ENEMY = {

    /* RUNNER family: light, fast, tumbling. */
    basic: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.octa, [x, y, z], [tm * 1.1, tm * 1.5, tm * 0.7], s * 0.86, c, 0.16, e.alpha, 0.3);
      R.add(M.octa, [x, y, z], [tm * -0.9, tm * 1.1, 0], s * 0.40, c, 1.1, e.alpha, 0.1);
    },
    fast: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.wedge, [x, y, z], [0, e.ang, tm * 5], [s * 0.62, s * 0.62, s * 1.5], c, 0.22, e.alpha, 0.35);
      R.add(M.tetra, [x - Math.sin(e.ang) * s * 0.7, y, z - Math.cos(e.ang) * s * 0.7],
            [0, e.ang, tm * -6], s * 0.34, c, 1.2, (e.alpha === undefined ? 1 : e.alpha) * 0.7, 0.1);
    },
    scout: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.tetra, [x, y, z], [tm * 3.2, tm * 4.1, tm * 2.4], s * 0.80, c, 0.9, e.alpha, 0.2);
      R.add(M.ringT, [x, y, z], [Math.PI / 2, tm * 6, 0], [s * 1.5, 1, s * 1.5], c, 0.8, 0.5, 0.2);
    },

    /* ARMORED family: mass, plates, shells. */
    tank: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.rbox, [x, y, z], [0, e.ang, 0], s * 1.05, dim(c, 0.55), 0.05, e.alpha, 0.55);
      for (var i = 0; i < 4; i++) {
        var a = e.ang + i * Math.PI / 2 + tm * 0.25;
        R.add(M.rbox, [x + Math.cos(a) * s * 0.78, y, z + Math.sin(a) * s * 0.78],
              [0, -a, 0], [s * 0.16, s * 0.86, s * 0.60], c, 0.2, e.alpha, 0.7);
      }
      R.add(M.octa, [x, y, z], [tm * 0.8, tm, 0], s * 0.42, c, 1.0, e.alpha, 0.1);
    },
    shielded: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.octa, [x, y, z], [tm * 0.7, tm * 1.0, 0], s * 0.72, c, 0.5, e.alpha, 0.25);
      /* The cage IS the shield: it separates and thins as the shield breaks. */
      var f = e.maxShield ? Math.max(0, e.shield / e.maxShield) : 0;
      if (f > 0.01) {
        R.add(M.icosa, [x, y, z], [tm * -0.5, tm * 0.8, 0.4],
              s * (1.20 + (1 - f) * 0.55), mix(c, [1, 1, 1], 0.4), 0.7, 0.16 + f * 0.34, 0.2);
        R.add(M.ringT, [x, y, z], [Math.PI / 2, tm * 1.4, 0],
              [s * (1.3 + (1 - f) * 0.5), 1, s * (1.3 + (1 - f) * 0.5)],
              mix(c, [1, 1, 1], 0.5), 0.9, f, 0.2);
      }
    },
    bastion_e: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.cyl6, [x, y, z], e.ang + tm * 0.15, [s * 1.10, s * 1.05, s * 1.10],
            dim(c, 0.6), 0.06, e.alpha, 0.6);
      for (var i = 0; i < 6; i++) {
        var a = e.ang + i * Math.PI / 3 - tm * 0.3;
        R.add(M.rbox, [x + Math.cos(a) * s * 0.92, y, z + Math.sin(a) * s * 0.92],
              [0, -a, 0], [s * 0.12, s * 0.72, s * 0.44], c, 0.35, e.alpha, 0.75);
      }
      R.add(M.bipy6, [x, y, z], [0, tm * 0.9, 0], [s * 0.44, s * 1.5, s * 0.44], c, 0.9, e.alpha, 0.15);
    },
    warden: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.cyl6, [x, y, z], tm * 0.4, [s * 0.80, s * 1.0, s * 0.80], c, 0.25, e.alpha, 0.5);
      var f = e.maxShield ? Math.max(0, e.shield / e.maxShield) : 0;
      for (var i = 0; i < 3; i++) {
        R.add(M.ringT, [x, y - s * 0.3 + i * s * 0.3, z], [0, tm * (1 + i * 0.5), 0],
              [s * (1.5 - Math.abs(i - 1) * 0.3), 1, s * (1.5 - Math.abs(i - 1) * 0.3)],
              mix(c, [1, 1, 1], 0.4), 0.8, 0.25 + f * 0.6, 0.2);
      }
    },

    /* SWARM family: things that come apart. */
    splitter: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      /* A cube already coming apart: the closer to death, the wider the gap. */
      var g = (1 - e.hp / e.maxHp) * 0.35 + Math.sin(tm * 1.6) * 0.03;
      for (var i = 0; i < 4; i++) {
        var a = i * Math.PI / 2 + Math.PI / 4;
        R.add(M.rbox, [x + Math.cos(a) * s * (0.34 + g), y, z + Math.sin(a) * s * (0.34 + g)],
              [0, tm * 0.5, 0], s * 0.50, c, 0.25, e.alpha, 0.4);
      }
      R.add(M.sphLo, [x, y, z], 0, s * 0.30, c, 1.2, e.alpha, 0.1);
    },
    hive: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.icosa, [x, y, z], [tm * 0.3, tm * 0.45, 0], s * 0.86, dim(c, 0.7), 0.15, e.alpha, 0.4);
      for (var i = 0; i < 6; i++) {
        var a = tm * 1.1 + i * Math.PI / 3;
        var r = s * (1.15 + Math.sin(tm * 1.3 + i) * 0.12);
        R.add(M.rbox, [x + Math.cos(a) * r, y + Math.sin(tm * 0.9 + i * 2) * s * 0.4, z + Math.sin(a) * r],
              [tm, -a, 0], s * 0.20, c, 0.9, e.alpha, 0.2);
      }
    },
    swarmlord: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.ringF, [x, y, z], [0, tm * 0.5, 0], [s * 1.5, s * 1.3, s * 1.5], dim(c, 0.75), 0.2, e.alpha, 0.45);
      R.add(M.bipy8, [x, y, z], [0, -tm * 0.8, 0], [s * 0.62, s * 1.5, s * 0.62], c, 0.8, e.alpha, 0.2);
      for (var i = 0; i < 5; i++) {
        var a = -tm * 1.4 + i * Math.PI * 2 / 5;
        R.add(M.tetra, [x + Math.cos(a) * s * 1.7, y + Math.sin(tm + i) * s * 0.3, z + Math.sin(a) * s * 1.7],
              [tm * 2, -a, 0], s * 0.26, c, 1.1, e.alpha, 0.15);
      }
    },
    swarm: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.tetra, [x, y, z], [tm * 5, tm * 6, 0], s * 0.9, c, 1.0, e.alpha, 0.15);
    },

    /* SUPPORT family. */
    regen: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      var open = 0.5 + 0.5 * Math.sin(tm * 1.3);
      R.add(M.torus === undefined ? M.ring : M.ring, [x, y, z], [Math.PI / 2, tm * 0.7, 0],
            [s * 1.35, 1, s * 1.35], dim(c, 0.8), 0.2, e.alpha, 0.4);
      for (var i = 0; i < 4; i++) {
        var a = i * Math.PI / 2 + tm * 0.4;
        R.add(M.rbox, [x + Math.cos(a) * s * 0.55, y + open * s * 0.3, z + Math.sin(a) * s * 0.55],
              [open * 0.7, -a, 0], [s * 0.34, s * 0.09, s * 0.60], c, 0.35, e.alpha, 0.4);
      }
      R.add(M.sph, [x, y, z], 0, s * (0.34 + open * 0.10), c, 0.7 + open * 1.2, e.alpha, 0.1);
    },
    void: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.cone, [x, y, z], [Math.PI, tm * 0.9, 0], [s * 0.92, s * 1.2, s * 0.92], c, 0.3, e.alpha, 0.3);
      R.add(M.sph, [x, y - s * 0.1, z], 0, s * 0.42, DARK, 0, e.alpha, 0.8);
      R.add(M.ringT, [x, y + s * 0.5, z], [0, -tm * 1.6, 0], [s * 1.4, 1, s * 1.4], c, 1.0, 0.7, 0.2);
    },

    /* STEALTH family: alpha does the talking. */
    phantom: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      var a = e.phased ? 0.16 : (e.alpha === undefined ? 1 : e.alpha);
      R.add(M.octa, [x, y, z], [tm * 1.4, tm * 1.9, 0], s * 0.90, c, e.phased ? 0.2 : 0.5, a, 0.2);
      R.add(M.icosa, [x, y, z], [tm * -1.0, tm * 0.6, 0], s * 1.25, c, 0.8, a * 0.35, 0.2);
    },
    ghost: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      var d = Math.sin(tm * 1.1) * s * 0.28;
      var a = (e.alpha === undefined ? 1 : e.alpha) * 0.62;
      R.add(M.icosa, [x, y + d, z], [tm * 0.6, tm * 0.9, 0], s * 0.82, c, 0.5, a, 0.2);
      R.add(M.icosa, [x, y - d, z], [tm * -0.6, tm * 1.2, 0], s * 0.82, c, 0.5, a, 0.2);
      R.add(M.sphLo, [x, y, z], 0, s * 0.24, c, 1.4, e.alpha, 0.1);
    },

    /* ECONOMY family. */
    leecher: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.cyl8, [x, y, z], [Math.PI / 2, tm * 3.5, 0], [s * 1.0, s * 0.24, s * 1.0], c, 0.4, e.alpha, 0.55);
      R.add(M.ringT, [x, y, z], [Math.PI / 2, tm * 3.5, 0], [s * 1.25, 1, s * 1.25], c, 1.1, e.alpha, 0.3);
    },
    charger: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.wedge, [x, y, z], [0, e.ang, 0], [s * 0.90, s * 0.55, s * 1.5], c, 0.3, e.alpha, 0.4);
      for (var k = -1; k <= 1; k += 2) {
        R.add(M.rbox, [x + Math.cos(e.ang) * s * 0.55 * k, y + s * 0.2, z - Math.sin(e.ang) * s * 0.55 * k],
              [0, e.ang, 0.5 * k], [s * 0.07, s * 0.5, s * 0.34], c, 0.9, e.alpha, 0.2);
      }
    },

    /* ELITE / BOSS: gyroscopes. Ring speed is the tell for phase. */
    elite: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.bipy6, [x, y, z], [0, tm * 0.7, 0], [s * 0.80, s * 1.5, s * 0.80], c, 0.35, e.alpha, 0.3);
      R.add(M.ring, [x, y, z], [Math.PI / 2, tm * 1.2, 0], [s * 1.3, 1, s * 1.3], c, 0.6, e.alpha, 0.3);
      for (var i = 0; i < 3; i++) {
        var a = -tm * 0.9 + i * Math.PI * 2 / 3;
        R.add(M.tetra, [x + Math.cos(a) * s * 1.2, y, z + Math.sin(a) * s * 1.2],
              [tm * 2, -a, 0], s * 0.24, c, 1.0, e.alpha, 0.15);
      }
    },
    boss: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      var rage = 1 + (1 - e.hp / e.maxHp) * 2.2;
      R.add(M.icosa, [x, y, z], [tm * 0.3, tm * 0.4, 0], s * 0.86, dim(c, 0.7), 0.2, e.alpha, 0.45);
      R.add(M.ring, [x, y, z], [Math.PI / 2, tm * 0.9 * rage, 0], [s * 1.45, 1, s * 1.45], c, 0.7, e.alpha, 0.3);
      R.add(M.ring, [x, y, z], [0, tm * -0.7 * rage, 0], [s * 1.30, 1, s * 1.30], c, 0.55, e.alpha, 0.3);
      R.add(M.ring, [x, y, z], [0.9, tm * 1.3 * rage, 0.6], [s * 1.60, 1, s * 1.60], c, 0.45, e.alpha, 0.3);
      for (var i = 0; i < 6; i++) {
        var a = i * Math.PI / 3 + tm * 0.5;
        R.add(M.cone, [x + Math.cos(a) * s * 0.86, y, z + Math.sin(a) * s * 0.86],
              [0, -a, Math.PI / 2], [s * 0.16, s * 0.5, s * 0.16], c, 0.8, e.alpha, 0.2);
      }
    },
    finalboss: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      var ph = e.currentPhase || 1, rage = 1 + (ph - 1) * 0.9;
      R.add(M.icosa, [x, y, z], [tm * 0.25, tm * 0.35, 0], s * 1.0, DARK, 0, e.alpha, 0.7);
      R.add(M.icosa, [x, y, z], [tm * -0.4, tm * 0.6, 0], s * 0.66, c, 1.2, e.alpha, 0.15);
      for (var r = 0; r < 4; r++) {
        R.add(M.ring, [x, y, z], [r * 0.78, tm * (0.8 + r * 0.4) * rage, r * 0.5],
              [s * (1.4 + r * 0.22), 1, s * (1.4 + r * 0.22)], c, 0.5 + r * 0.12, e.alpha, 0.3);
      }
      for (var i = 0; i < 8; i++) {
        var a = i * Math.PI / 4 + tm * 0.4 * rage;
        R.add(M.bipy4, [x + Math.cos(a) * s * 1.15, y + Math.sin(tm + i) * s * 0.2, z + Math.sin(a) * s * 1.15],
              [tm * 1.5, -a, 0], [s * 0.14, s * 0.5, s * 0.14], c, 1.0, e.alpha, 0.2);
      }
    },

    /* W2 industrial fillers: same family shapes, colder and boxier. */
    drone: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.rbox, [x, y, z], [0, e.ang + tm * 0.6, 0], [s * 0.86, s * 0.5, s * 0.86], c, 0.15, e.alpha, 0.5);
      R.add(M.ringT, [x, y, z], [Math.PI / 2, tm * 2.4, 0], [s * 1.2, 1, s * 1.2], c, 0.9, e.alpha, 0.25);
    },
    crawler: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.wedge, [x, y, z], [0, e.ang, Math.sin(tm * 8) * 0.4], [s * 0.8, s * 0.44, s * 1.3], c, 0.25, e.alpha, 0.4);
      R.add(M.tetra, [x, y + s * 0.3, z], [tm * 3, tm * 2, 0], s * 0.3, c, 1.0, e.alpha, 0.15);
    },
    probe: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.octa, [x, y, z], [tm * 4, tm * 5, 0], s * 0.7, c, 1.0, e.alpha, 0.2);
    },

    /* W3 mutants: irregular, off-axis, wrong. */
    irradiated: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.tetra, [x, y, z], [tm * 2.2, tm * 2.8, tm * 1.4], s * 0.86, c, 0.6, e.alpha, 0.2);
      for (var i = 0; i < 3; i++) {
        var a = tm * 3 + i * 2.1;
        R.add(M.sphLo, [x + Math.cos(a) * s * 0.9, y + Math.sin(tm * 4 + i) * s * 0.4, z + Math.sin(a) * s * 0.9],
              0, s * 0.13, c, 1.4, 0.7, 0.1);
      }
    },
    husk: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.bipy4, [x, y, z], [0.2, tm * 0.8, 0.15], [s * 0.7, s * 1.2, s * 0.7], c, 0.2, e.alpha, 0.35);
      R.add(M.ringT, [x, y - s * 0.3, z], [0, tm * 1.2, 0], [s * 1.0, 1, s * 1.0], c, 0.7, e.alpha, 0.2);
    },
    skitter: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.tetra, [x, y, z], [tm * 6, tm * 7, tm * 5], s * 0.78, c, 0.9, e.alpha, 0.2);
    },
    stalker: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.wedge, [x, y, z], [0, e.ang, tm * 3], [s * 0.5, s * 0.5, s * 1.6], c, 0.5, e.alpha, 0.3);
    },
    flesh_hulk: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      /* Merged lumps rather than one solid: mass that grew wrong. */
      var rage = e._berserkActive ? 1.6 : 1;
      R.add(M.sph, [x, y, z], [tm * 0.3, tm * 0.4, 0], s * 1.0, dim(c, 0.8), 0.1, e.alpha, 0.35);
      for (var i = 0; i < 5; i++) {
        var a = i * 1.3 + tm * 0.35 * rage, r = s * 0.62;
        R.add(M.sphLo, [x + Math.cos(a) * r, y + Math.cos(i * 2.1) * s * 0.45, z + Math.sin(a) * r],
              0, s * (0.32 + (i % 2) * 0.12), c, 0.25 * rage, e.alpha, 0.3);
      }
      if (e._berserkActive) {
        R.add(M.ringT, [x, y, z], [Math.PI / 2, tm * 4, 0], [s * 1.7, 1, s * 1.7], c, 1.6, 0.7, 0.2);
      }
    },
    mutagen_spawn: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      for (var i = 0; i < 3; i++) {
        var a = i * Math.PI * 2 / 3 + tm * 0.9;
        R.add(M.rbox, [x + Math.cos(a) * s * 0.36, y + (i - 1) * s * 0.24, z + Math.sin(a) * s * 0.36],
              [tm * 0.5, -a, 0.3], s * 0.58, c, 0.3, e.alpha, 0.35);
      }
      R.add(M.sphLo, [x, y, z], 0, s * 0.28, c, 1.2, e.alpha, 0.1);
    },
    toxic_carrier: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.sph, [x, y, z], 0, s * 0.60, c, 0.8, e.alpha, 0.15);
      for (var i = 0; i < 4; i++) {
        R.add(M.ringT, [x, y, z], [i * 0.8, tm * (0.8 + i * 0.3), i * 0.6],
              [s * 1.1, 1, s * 1.1], dim(c, 0.9), 0.35, e.alpha, 0.3);
      }
      var drip = (tm * 1.2 + (e.id || 0)) % 1;
      R.add(M.sphLo, [x, y - drip * s * 1.2, z], 0, s * 0.1 * (1 - drip), c, 1.1, 1 - drip, 0.1);
    },
    behemoth: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      /* A layered ziggurat: mass expressed as stacked plates, not a big ball. */
      for (var i = 0; i < 4; i++) {
        R.add(M.cyl6, [x, y - s * 0.5 + i * s * 0.42, z], tm * 0.2 + i * 0.4,
              [s * (1.5 - i * 0.28), s * 0.34, s * (1.5 - i * 0.28)],
              i % 2 ? dim(c, 0.6) : dim(c, 0.85), 0.12, e.alpha, 0.5);
      }
      R.add(M.bipy6, [x, y + s * 1.2, z], [0, -tm * 1.1, 0], [s * 0.5, s * 1.2, s * 0.5], c, 1.1, e.alpha, 0.2);
      for (var j = 0; j < 6; j++) {
        var a = j * Math.PI / 3 - tm * 0.6;
        R.add(M.cone, [x + Math.cos(a) * s * 1.6, y, z + Math.sin(a) * s * 1.6],
              [0, -a, Math.PI / 2], [s * 0.14, s * 0.44, s * 0.14], c, 0.9, e.alpha, 0.2);
      }
    },

    /* W4 horrors: the shapes should be actively unpleasant to parse. */
    shambler: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      /* A column of slabs that never quite line up. */
      for (var i = 0; i < 5; i++) {
        var a = tm * 0.3 + i * 1.7;
        R.add(M.rbox, [x + Math.sin(a) * s * 0.22, y - s * 0.6 + i * s * 0.34, z + Math.cos(a * 0.7) * s * 0.22],
              [0, a, Math.sin(a) * 0.3], [s * (0.9 - i * 0.1), s * 0.2, s * (0.7 - i * 0.06)],
              dim(c, 0.9), 0.15, e.alpha, 0.35);
      }
      R.add(M.sphLo, [x, y + s * 0.8, z], 0, s * 0.22, c, 1.4, e.alpha, 0.1);
    },
    eldritch_tendril: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      /* A reaching spiral: each segment smaller and further out. */
      for (var i = 0; i < 7; i++) {
        var a = tm * 1.2 + i * 0.72, r = s * (0.15 + i * 0.16);
        R.add(M.rbox, [x + Math.cos(a) * r, y + Math.sin(i * 0.9 + tm) * s * 0.3, z + Math.sin(a) * r],
              [0, -a, i * 0.3], s * (0.42 - i * 0.045), c, 0.2 + i * 0.14, e.alpha, 0.25);
      }
    },
    void_screamer: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      /* An open maw: a torus with radiating spikes, pulsing like a shout. */
      var p = 1 + Math.sin(tm * 3.4) * 0.14;
      R.add(M.ringF, [x, y, z], [Math.PI / 2, e.ang, 0], [s * 1.1 * p, s * 1.1, s * 1.1 * p], c, 0.5, e.alpha, 0.3);
      R.add(M.disc, [x, y, z], [Math.PI / 2, e.ang, 0], [s * 0.9, 1, s * 0.9], DARK, 0, e.alpha, 0);
      for (var i = 0; i < 8; i++) {
        var a = i * Math.PI / 4 + tm * 0.8;
        R.add(M.cone, [x + Math.cos(a) * s * 1.05 * p, y + Math.sin(a) * s * 0.4, z],
              [0, 0, -a + Math.PI / 2], [s * 0.09, s * 0.42 * p, s * 0.09], c, 1.0, e.alpha, 0.2);
      }
    },
    mind_flayer: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.cone, [x, y + s * 0.2, z], [Math.PI, tm * 0.6, 0], [s * 0.9, s * 1.0, s * 0.9], c, 0.35, e.alpha, 0.25);
      for (var i = 0; i < 4; i++) {
        var a = i * Math.PI / 2 + tm * 0.5;
        var sw = Math.sin(tm * 2 + i) * 0.35;
        R.add(M.cyl, [x + Math.cos(a) * s * 0.32, y - s * 0.5, z + Math.sin(a) * s * 0.32],
              [sw, -a, 0], [s * 0.07, s * 0.9, s * 0.07], dim(c, 0.85), 0.3, e.alpha, 0.3);
      }
      R.add(M.sph, [x, y + s * 0.5, z], 0, s * 0.26, c, 1.5, e.alpha, 0.1);
    },
    primordial_horror: function (R, x, y, z, s, c, e, tm) {
      var M = meshes();
      R.add(M.icosa, [x, y, z], [tm * 0.2, tm * 0.3, 0], s * 1.1, DARK, 0, e.alpha, 0.75);
      R.add(M.icosa, [x, y, z], [tm * -0.35, tm * 0.5, 0], s * 0.7, c, 1.0, e.alpha, 0.15);
      for (var r = 0; r < 3; r++) {
        R.add(M.ring, [x, y, z], [r * 1.0, tm * (0.5 + r * 0.35), r * 0.7],
              [s * (1.5 + r * 0.3), 1, s * (1.5 + r * 0.3)], c, 0.45, e.alpha, 0.3);
      }
      for (var i = 0; i < 10; i++) {
        var a = i * Math.PI / 5 + tm * 0.3;
        var yy = Math.sin(i * 1.7 + tm * 0.6) * s * 0.7;
        R.add(M.bipy4, [x + Math.cos(a) * s * 1.25, y + yy, z + Math.sin(a) * s * 1.25],
              [tm, -a, 1.2], [s * 0.11, s * 0.55, s * 0.11], c, 0.9, e.alpha, 0.2);
      }
    }
  };

  /* Every enemy type in EDEFS maps to a shape. Anything that slips through
     (an elite variant, a future type) gets the octahedron rather than nothing. */
  function enemyDraw(type) { return ENEMY[type] || ENEMY.basic; }
  function towerDraw(type) { return TOWER[type] || TOWER.gun; }

  return {
    meshes: meshes, rgb: rgb, mix: mix, dim: dim,
    SHELL: SHELL, METAL: METAL, DARK: DARK,
    plinth: plinth, barrel: barrel, pad: pad, lift: lift, PAD_LIFT: PAD_LIFT,
    tower: towerDraw, enemy: enemyDraw,
    TOWER: TOWER, ENEMY: ENEMY
  };
})();
