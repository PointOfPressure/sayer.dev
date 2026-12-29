/* td-game: noom's TD simulation. No DOM, no rendering, no audio.

   The page renders this and nothing else, so what you see is what is actually
   being computed. Everything the player can do is a method on the world object
   returned by create(); everything the world wants to say back goes out as an
   `fx` event, which the page drains once a frame.

   Three things here are load-bearing and worth knowing before reading on:

   1. Towers stand on PADS. A board has ten to fourteen of them and nothing can
      be built anywhere else. That single constraint is what turns placement
      from a formality into the main decision of a level: an economy tower is
      not "one more building", it is a firing position you gave up.
   2. The next wave is rolled the moment the current one ends, not when the
      player commits. Without that there is nothing truthful to preview, since
      composition, modifiers and ordering all use Math.random.
   3. Damage is never zero. The hardest resistance in the game is 0.30 and it
      always emits a visible tick. An enemy exactly one tower can hurt is a tax
      test, not a decision.

   Units are CELLS. Source speeds are px/sec on a 40px grid and are divided by
   PX on the way in, so nothing downstream has to think about it. */
window.TDGame = (function () {
  "use strict";

  var PX = 40;
  var COLS = 16, ROWS = 12;

  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  var ELITE_NAMES = ['VECTOR-7', 'AXIS-NULL', 'FRAGMENT-X', 'SIGNAL-PRIME', 'DELTA-CORE',
                     'ECHO-BREACH', 'PRESSURE-SIGMA', 'VOID-ANCHOR', 'SHARD-ONE', 'ARC-TERMINUS'];

  /* ---------------- path ---------------- */

  function cellToWorld(col, row) { return { x: col - COLS / 2 + 0.5, z: row - ROWS / 2 + 0.5 }; }

  function makePath(wp) {
    var pts = wp.map(function (p) { return cellToWorld(p[0], p[1]); });
    var segs = [], total = 0, i;
    for (i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 1e-6) { continue; }
      segs.push({ a: a, b: b, len: len, at: total, ang: Math.atan2(b.x - a.x, b.z - a.z) });
      total += len;
    }
    /* A waypoint list gives corners, not coverage, so walk it to find every
       cell the lane actually runs through: those are the road, and they are
       the cells pads are measured against. */
    var cells = {}, order = [];
    for (var s = 0; s < segs.length; s++) {
      var g = segs[s], n = Math.ceil(g.len * 4);
      for (var k = 0; k <= n; k++) {
        var t = k / n;
        var wx = g.a.x + (g.b.x - g.a.x) * t, wz = g.a.z + (g.b.z - g.a.z) * t;
        var c = Math.round(wx + COLS / 2 - 0.5), r = Math.round(wz + ROWS / 2 - 0.5);
        var key = c + "," + r;
        if (!cells[key] && c >= 0 && c < COLS && r >= 0 && r < ROWS) {
          cells[key] = true;
          order.push({ col: c, row: r, at: g.at + g.len * t });
        }
      }
    }
    return {
      segs: segs, len: total, cells: cells, cellList: order,
      at: function (d) {
        if (d <= 0) {
          var f = segs[0];
          return { x: f.a.x + Math.sin(f.ang) * d, z: f.a.z + Math.cos(f.ang) * d, ang: f.ang };
        }
        for (var i2 = 0; i2 < segs.length; i2++) {
          var g2 = segs[i2];
          if (d <= g2.at + g2.len || i2 === segs.length - 1) {
            var t2 = Math.min(1, (d - g2.at) / g2.len);
            return { x: g2.a.x + (g2.b.x - g2.a.x) * t2, z: g2.a.z + (g2.b.z - g2.a.z) * t2, ang: g2.ang };
          }
        }
        return { x: 0, z: 0, ang: 0 };
      }
    };
  }

  /* ---------------- pads ----------------
     Placed by walking the lane in travel order and dropping a pad beside it
     wherever one fits, with a hard minimum spacing so two pads never cover the
     same corner. Deterministic: the same board always produces the same pads,
     which matters because a level is authored against its own pad layout.

     Hand-placed high ground goes down first so the spacing rule cannot evict
     it. A high pad costs the same and gives +0.6 range and +12% damage, which
     is enough that players fight over three cells of a twelve-pad board. */
  var PAD_OFFSETS = [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1],
                     [-2,0],[2,0],[0,-2],[0,2],[-2,-1],[2,1],[1,-2],[-1,2]];

  function makePads(board, path) {
    var pads = [], seen = {};
    function tryAdd(c, r, high) {
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) { return false; }
      var key = c + "," + r;
      if (path.cells[key] || seen[key]) { return false; }
      for (var i = 0; i < pads.length; i++) {
        if (Math.hypot(pads[i].col - c, pads[i].row - r) < 2.05) { return false; }
      }
      var p = cellToWorld(c, r);
      var pad = { col: c, row: r, x: p.x, z: p.z, high: !!high, tower: null, id: pads.length };
      pads.push(pad); seen[key] = 1;
      return true;
    }
    (board.high || []).forEach(function (h) { tryAdd(h[0], h[1], true); });
    var list = path.cellList, want = board.pads || 12;
    /* Walk the lane at a stride first. Taking the first cell that fits fills
       the pads nearest the entry and leaves the last third of the lane with
       nowhere to build, which is the difference between a board and a corner
       of one. Later passes close whatever the stride skipped. */
    var stride = Math.max(1, Math.floor(list.length / Math.max(1, want)));
    for (var pass = 0; pass < 3 && pads.length < want; pass++) {
      var step = pass === 0 ? stride : 1;
      for (var i = 0; i < list.length && pads.length < want; i += step) {
        for (var o = 0; o < PAD_OFFSETS.length; o++) {
          if (tryAdd(list[i].col + PAD_OFFSETS[o][0], list[i].row + PAD_OFFSETS[o][1], false)) { break; }
        }
      }
    }
    pads.forEach(function (p, i) { p.id = i; });
    return pads;
  }

  /* ---------------- world ---------------- */

  function create(cfg) {
    var T = window.TD;
    cfg = cfg || {};

    var mode = cfg.mode || "campaign";
    var level = null, li = 0;
    if (mode === "campaign") {
      li = Math.max(0, T.levelIndex(cfg.level || "l1"));
      level = T.LEVELS[li];
    } else {
      /* Skirmish and endless are the same machine with a synthetic level:
         a board the player picks, every tower from wave one, and a pool built
         from the world that board belongs to. */
      level = synthLevel(mode, cfg);
      li = level.li;
    }
    var board = T.BOARDS[level.board] || T.BOARDS.crossroads;

    function synthLevel(m, c) {
      var boardKey = c.board || "crossroads";
      var host = null, hostI = 0;
      for (var i = 0; i < T.LEVELS.length; i++) {
        if (T.LEVELS[i].board === boardKey) { host = T.LEVELS[i]; hostI = i; }
      }
      host = host || T.LEVELS[0];
      var pool = host.pool.slice();
      /* Skirmish and endless are not teaching anything, so they take the whole
         world's roster rather than the level's slice of it. */
      for (var j = 0; j < T.LEVELS.length; j++) {
        if (T.LEVELS[j].world !== host.world) { continue; }
        T.LEVELS[j].pool.forEach(function (p) {
          for (var k = 0; k < pool.length; k++) { if (pool[k][0] === p[0]) { return; } }
          pool.push(p);
        });
      }
      return {
        id: m + ":" + boardKey, world: host.world, board: boardKey,
        waves: m === "endless" ? Infinity : 20,
        name: m === "endless" ? "ENDLESS" : "SKIRMISH",
        idea: T.BOARDS[boardKey] ? T.BOARDS[boardKey].blurb : "",
        unlocks: [], gold: 320, lives: m === "endless" ? 15 : 20,
        pool: pool, beats: [], boss: host.boss, bossName: host.bossName,
        li: hostI, synth: true
      };
    }

    var path = makePath(board.wp);

    var w = {
      COLS: COLS, ROWS: ROWS,
      mode: mode, level: level, levelIndex: li, world: level.world,
      boardKey: level.board, board: board,
      path: path, pads: makePads(board, path),
      hazards: (board.hazards || []).map(function (h) {
        return { col: h.col, row: h.row, w: h.w, h: h.h, effect: h.effect, val: h.val, label: h.label };
      }),
      gold: level.gold, lives: level.lives, maxLives: level.lives,
      wave: 0, totalWaves: level.waves,
      kills: 0, leaked: 0, score: 0, streak: 0,
      phase: "build",
      towers: [], enemies: [], shots: [], fx: [], fields: [],
      pending: [], spawnT: 0, waveMod: null, nextWave: null,
      buildT: 0, buildMax: 0, autoWave: false,
      speed: 1, paused: false,
      time: 0, waveTime: 0, hitstop: 0,
      setpiece: null, setpieceDone: {},
      seen: {},                       /* enemy types the player has met */
      shop: [],                       /* tower keys currently buyable */
      ab: {}, log: []
    };

    Object.keys(T.ABILITIES).forEach(function (k) {
      w.ab[k] = { key: k, cd: 0, cdMax: T.ABILITIES[k].cd, def: T.ABILITIES[k] };
    });

    /* Skirmish and endless hand you everything; campaign drips one tower every
       level or two, so a tower shows up beside the thing it answers. */
    function rebuildShop() {
      var out = [];
      if (w.mode !== "campaign") { out = T.TKEYS.slice(); }
      else {
        for (var i = 0; i <= li; i++) {
          T.LEVELS[i].unlocks.forEach(function (k) { if (out.indexOf(k) === -1) { out.push(k); } });
          if (i < li) {
            T.LEVELS[i].beats.forEach(function (b) {
              if (b.unlock && out.indexOf(b.unlock) === -1) { out.push(b.unlock); }
            });
          } else {
            T.LEVELS[i].beats.forEach(function (b) {
              if (b.unlock && b.w <= w.wave && out.indexOf(b.unlock) === -1) { out.push(b.unlock); }
            });
          }
        }
      }
      out.sort(function (a, b) { return T.TKEYS.indexOf(a) - T.TKEYS.indexOf(b); });
      w.shop = out;
      return out;
    }
    w.rebuildShop = rebuildShop;

    function say(msg, kind) {
      w.log.push({ msg: msg, kind: kind || "info" });
      if (w.log.length > 30) { w.log.shift(); }
    }
    w.say = say;

    function emit(type, o) { o = o || {}; o.type = type; w.fx.push(o); }
    w.emit = emit;

    function hazardAt(col, row) {
      for (var i = 0; i < w.hazards.length; i++) {
        var z = w.hazards[i];
        if (col >= z.col && col < z.col + z.w && row >= z.row && row < z.row + z.h) { return z; }
      }
      return null;
    }
    w.hazardAt = hazardAt;

    function padAt(col, row) {
      for (var i = 0; i < w.pads.length; i++) {
        if (w.pads[i].col === col && w.pads[i].row === row) { return w.pads[i]; }
      }
      return null;
    }
    w.padAt = padAt;

    /* ---------------- towers ---------------- */

    function towerCost(type) { return T.TDEFS[type].cost; }
    w.towerCost = towerCost;

    function makeTower(pad, type) {
      var d = T.TDEFS[type];
      return {
        type: type, def: d, pad: pad, col: pad.col, row: pad.row, x: pad.x, z: pad.z,
        high: pad.high,
        level: 1, branch: null, title: null,
        dmg: d.dmg, rate: d.rate, range: d.range, splash: d.splash || 0,
        slow: d.slow || 0, slowDur: d.slowDur || 0, pspd: (d.pspd || 300) / PX,
        knock: d.knock || 0, stun: d.stun || 0, breakPhase: !!d.breakPhase,
        armorPierce: d.armorPierce || 0, armorPen: 0, shieldPen: 0, pierce: d.pierce || 0,
        chainJumps: d.chainJumps || 0, chainDmg: d.chainDmg || 0, chainRange: d.chainRange || 2.4,
        markBonus: d.markBonus || 0, burstDmg: 0, permReveal: false,
        auraSlow: d.auraSlow || 0, auraRange: d.auraRange || 0,
        ampBoost: d.ampBoost || 0, ampRange: d.ampRange || 0, rateBoost: 0, dmgAura: 0,
        frostDmg: 0, frostDmgAura: 0, slowDmgBonus: d.slowDmgBonus || 0,
        antiFast: d.antiFast || 0, antiScout: d.antiScout || 0,
        burnDps: d.burnDps || 0, burnDur: d.burnDur || 0,
        goldPerWave: d.goldPerWave || 0, killGold: d.killGold || 0,
        novaInterval: d.novaInterval || 0, novaT: d.novaInterval || 0,
        penalty: d.penalty || {},
        targetMode: T.TARGET_DEFAULTS[type] || "first",
        cd: 0, charge: 0, aim: 0, pulse: 0,
        synMult: 1, rateMult: 1, dmgMult: 1, rangeMult: 1,
        kills: 0, damage: 0, spent: d.cost,
        integrity: 1, phasedOut: 0, silenced: 0, turned: 0, down: false
      };
    }

    /* Terrain and pad height fold in once per rebuild rather than per shot: a
       tower cannot move, so they cannot change under it. */
    function applyTerrain(t) {
      t.rangeMult = 1;
      t.zoneDmg = 1;
      t.zoneRate = 1;
      if (t.high) { t.rangeMult *= 1 + 0.6 / Math.max(1, t.range); t.zoneDmg *= 1.12; }
      var h = hazardAt(t.col, t.row);
      t.hazard = h ? h.effect : null;
      t.hazardVal = h ? h.val : 0;
    }

    /* Synergies, auras and adjacency depend on which towers exist, so they are
       recomputed on every build, sell and upgrade rather than every frame. */
    function recompute() {
      var i, j, t, o;
      for (i = 0; i < w.towers.length; i++) {
        t = w.towers[i];
        t.synMult = 1; t.synNames = [];
        applyTerrain(t);
      }
      for (var s = 0; s < T.SYNERGIES.length; s++) {
        var syn = T.SYNERGIES[s];
        for (i = 0; i < w.towers.length; i++) {
          if (w.towers[i].type !== syn.a && w.towers[i].type !== syn.b) { continue; }
          for (j = i + 1; j < w.towers.length; j++) {
            if (w.towers[j].type !== syn.a && w.towers[j].type !== syn.b) { continue; }
            if (w.towers[i].type === w.towers[j].type) { continue; }
            if (Math.hypot(w.towers[i].col - w.towers[j].col, w.towers[i].row - w.towers[j].row) > syn.r) { continue; }
            w.towers[i].synMult += syn.bonus; w.towers[i].synNames.push(syn.label);
            w.towers[j].synMult += syn.bonus; w.towers[j].synNames.push(syn.label);
          }
        }
      }
      for (i = 0; i < w.towers.length; i++) {
        t = w.towers[i];
        var rateMult = 1, dmgMult = 1;
        for (j = 0; j < w.towers.length; j++) {
          o = w.towers[j];
          if (o === t) { continue; }
          var d = Math.hypot(t.col - o.col, t.row - o.row);
          if (o.ampBoost && d <= o.ampRange) {
            dmgMult += o.ampBoost;
            if (o.rateBoost) { rateMult += o.rateBoost; }
          }
          if (o.dmgAura && d <= o.range) { dmgMult += o.dmgAura; }
        }
        t.rateMult = rateMult * t.zoneRate;
        t.dmgMult = dmgMult * t.zoneDmg;
      }
    }
    w.recompute = recompute;

    w.place = function (pad, type) {
      if (w.phase === "over" || w.phase === "won") { return "the run is over"; }
      if (!pad) { return "build on a pad"; }
      if (pad.tower) { return "that pad is taken"; }
      var d = T.TDEFS[type];
      if (!d) { return "no such tower"; }
      if (w.shop.indexOf(type) === -1) { return d.label + " is not unlocked yet"; }
      if (d.limit) {
        var n = 0;
        for (var i = 0; i < w.towers.length; i++) { if (w.towers[i].type === type) { n++; } }
        if (n >= d.limit) { return d.label + ": one per board"; }
      }
      if (w.gold < d.cost) { return "need " + d.cost + "g"; }
      w.gold -= d.cost;
      var t = makeTower(pad, type);
      pad.tower = t;
      w.towers.push(t);
      recompute();
      emit("build", { x: t.x, z: t.z, col: d.color });
      return null;
    };

    /* Half back, always. Enough that a wrong call is recoverable, not enough
       that rebuilding the board every wave is free. */
    w.sellValue = function (t) { return Math.round(t.spent * 0.5); };
    w.sell = function (t) {
      var back = w.sellValue(t);
      w.gold += back;
      if (t.pad) { t.pad.tower = null; }
      w.towers.splice(w.towers.indexOf(t), 1);
      recompute();
      emit("sell", { x: t.x, z: t.z });
      say("sold " + t.def.label + " for " + back + "g");
      return null;
    };

    /* L1 to L2 is a flat bump. L3 is the fork and there is no going back. L4
       and L5 apply the shared mastery numbers plus the branch again, so the two
       sides of a tower diverge instead of converging. */
    w.upgradeCost = function (t) {
      var base = t.def.cost;
      if (t.level === 1) { return Math.round(base * 0.75); }
      if (t.level === 2) { return Math.round(base * 1.15); }
      if (t.level === 3) { return Math.round(base * T.MASTERY_TIERS.l4.costMul); }
      if (t.level === 4) { return Math.round(base * T.MASTERY_TIERS.l5.costMul); }
      return 0;
    };
    w.maxLevel = 5;

    w.upgrade = function (t) {
      if (t.level >= 5) { return "fully mastered"; }
      if (t.level === 2) { return "choose a path"; }
      var c = w.upgradeCost(t);
      if (w.gold < c) { return "need " + c + "g"; }
      w.gold -= c; t.spent += c;
      if (t.level === 1) {
        t.level = 2;
        t.dmg = Math.round(t.dmg * 1.38); t.rate *= 1.12; t.range += 0.25;
        if (t.splash) { t.splash += 0.15; }
      } else {
        var tier = T.MASTERY_TIERS["l" + (t.level + 1)];
        t.level++;
        applyMods(t, tier);
        applyMods(t, T.MUTATIONS[t.type][t.branch], tier.branchMul);
        var names = T.MASTERY_NAMES[t.type];
        t.title = names && names[t.branch] ? names[t.branch][t.level - 4] : t.title;
      }
      emit("upgrade", { x: t.x, z: t.z, col: t.def.color, big: t.level >= 5 });
      recompute();
      return null;
    };

    w.branch = function (t, br) {
      if (t.level !== 2) { return "not ready"; }
      var mut = T.MUTATIONS[t.type];
      if (!mut || !mut[br]) { return "no such path"; }
      var c = w.upgradeCost(t);
      if (w.gold < c) { return "need " + c + "g"; }
      w.gold -= c; t.spent += c; t.level = 3; t.branch = br;
      applyMods(t, mut[br]);
      t.title = mut[br].label;
      emit("upgrade", { x: t.x, z: t.z, col: t.def.color, big: true });
      recompute();
      return null;
    };

    /* `mul` scales an increment: 0.6 of "+32% damage" is +19%, 0.6 of a set
       value is 60% of the way from what it is now to what it would be. */
    function applyMods(t, src, mul) {
      if (!src) { return; }
      var m = mul === undefined ? 1 : mul;
      var D = T.MOD_OPS;
      for (var i = 0; i < D.length; i++) {
        var d = D[i], v = src[d.key];
        if (v === undefined) { continue; }
        switch (d.op) {
          case "mul":
            t[d.prop] *= 1 + (v - 1) * m;
            if (d.round) { t[d.prop] = Math.round(t[d.prop]); }
            break;
          case "add":    t[d.prop] = (t[d.prop] || 0) + v * m; break;
          case "addDef": t[d.prop] = (t[d.prop] || 0) + v * m; break;
          case "set":
            t[d.prop] = m >= 1 ? v : (t[d.prop] || 0) + (v - (t[d.prop] || 0)) * m;
            break;
          case "flag":   if (m > 0.5) { t[d.prop] = true; } break;
        }
        if (d.pairKey && src[d.pairKey] !== undefined) { t[d.pairProp] = src[d.pairKey]; }
      }
    }

    w.repairCost = function (t) { return Math.ceil((1 - t.integrity) * 90); };
    w.repair = function (t) {
      var c = w.repairCost(t);
      if (c <= 0) { return "nothing to repair"; }
      if (w.gold < c) { return "need " + c + "g"; }
      w.gold -= c; t.integrity = 1;
      emit("repair", { x: t.x, z: t.z, col: t.def.color });
      return null;
    };

    /* ---------------- enemies ---------------- */

    /* Health scales twice: once per level, so a later board opens harder than
       an earlier one ended, and once per wave inside it. Gold does not carry
       between levels, so both curves are measured against a purse the level
       itself hands out. */
    /* Flatter than it looks it should be. Gold does not carry between levels,
       so the player rebuilds from the level's own purse every time: if enemy
       health climbs faster than that purse, level three is unwinnable with a
       level-three budget no matter how well it is played. Difficulty in the
       later worlds comes from what is in the wave, not from the multiplier. */
    function levelScale() { return 1 + w.levelIndex * 0.22; }

    function makeEnemy(type, delay, waveNum) {
      var d = T.EDEFS[type];
      if (!d) { d = T.EDEFS.basic; type = "basic"; }
      var n = waveNum;
      var scale, spdMult;
      if (w.mode === "endless") {
        scale = 1 + (n - 1) * 0.16 + Math.pow(Math.max(0, n - 18), 1.7) * 0.03;
        spdMult = Math.min(1.9, 1 + (n - 1) * 0.012);
      } else {
        scale = levelScale() * (1 + (n - 1) * 0.10);
        spdMult = Math.min(1.75, 1 + w.levelIndex * 0.030 + (n - 1) * 0.008);
      }
      var e = {
        type: type, def: d, name: d.name, color: d.color, size: d.size,
        liveDmg: d.liveDmg || 1, heavyArmor: d.heavyArmor || 0,
        hp: Math.round(d.hp * scale), maxHp: 0,
        spd: d.spd * spdMult / PX, baseSpd: d.spd * spdMult / PX,
        /* Rewards scale with the level, not just the wave. Without this a
           later world pays World 1 money for World 4 health and the player
           simply cannot afford a board that answers what is arriving. */
        reward: Math.round(d.reward * (w.mode === "endless" ? Math.sqrt(scale) : levelScale())
                           * (1 + (n - 1) * 0.02)),
        dist: -0.4, delay: delay,
        slow: 1, slowTimer: 0, stunT: 0, dead: false,
        x: 0, y: 0, z: 0, ang: 0, t: rand(0, 20), alpha: 1,
        shield: d.shield ? Math.round(d.shield * Math.sqrt(scale)) : 0, maxShield: 0,
        regenRate: d.regenRate || 0,
        burnTimer: 0, burnDps: 0, marked: 0, markBonus: 0, resisted: 0,
        ghostArmor: d.ghostArmor || 0, shieldBlock: d.shieldBlock || 0,
        phaseInterval: d.phaseInterval || 0, phaseDur: d.phaseDur || 0,
        phased: false, phaseTimer: 0, revealed: false,
        charger: !!d.charger, chargeT: rand(0, 2), dash: 0,
        leechGold: d.leechGold || 0,
        spawnInterval: d.spawnInterval || 0, spawnTimer: 0,
        swarmSpawn: d.swarmSpawn || 0, swarmInterval: d.swarmInterval || 0, swarmTimer: 0,
        bossPhases: d.bossPhases || 0, currentPhase: 1, phaseSpawns: !!d.phaseSpawns,
        splitOnDeath: d.splitOnDeath || 0, splitType: d.splitType || null,
        splitScale: d.splitScale || 0.6,
        zigzag: !!d.zigzag, zigzagAmp: (d.zigzagAmp || 6) / PX, zigPhase: rand(0, 6.28),
        radTrail: !!d.radTrail, radTrailDmg: d.radTrailDmg || 0, radTrailT: 0,
        berserk: !!d.berserk, berserkSpd: d.berserkSpd || 1.5,
        berserkHpPct: d.berserkHpPct || 0.5, berserkOn: false,
        deathCloud: !!d.deathCloud, deathCloudDmg: d.deathCloudDmg || 0,
        deathCloudRange: d.deathCloudRange || 2.4,
        radStorm: !!d.radStorm, radStormInterval: d.radStormInterval || 12,
        radStormT: d.radStormInterval || 12,
        fearAura: d.fearAura || 0, fearAuraRange: d.fearAuraRange || 0, feared: false,
        tendrilGrab: !!d.tendrilGrab, tendrilRange: d.tendrilRange || 0,
        tendrilPull: (d.tendrilPull || 0) / PX, tendrilT: 3,
        silenceOnDeath: !!d.silenceOnDeath, silenceRange: d.silenceRange || 0,
        silenceDur: d.silenceDur || 0,
        mindControl: !!d.mindControl, mindCtrlRange: d.mindCtrlRange || 0,
        mindCtrlDur: d.mindCtrlDur || 0, mindCtrlT: 5,
        phaseShift: !!d.phaseShift, phaseShiftPct: d.phaseShiftPct || 0.3,
        phaseShiftDur: d.phaseShiftDur || 2, shifted: false, shiftT: rand(4, 8),
        title: null, isBoss: false
      };
      e.maxHp = e.hp;
      e.maxShield = e.shield;
      if (type === "elite") { e.title = pick(ELITE_NAMES); }
      return e;
    }
    w.makeEnemy = makeEnemy;

    function isBossType(e) {
      return e.isBoss || e.type === "boss" || e.type === "finalboss" ||
             e.type === "behemoth" || e.type === "primordial_horror" || e.type === "swarmlord";
    }
    w.isBossType = isBossType;

    /* ---------------- wave director ----------------
       A level names a pool and a handful of beats. The pool gives the shape of
       every wave; the beats overwrite specific ones, which is what makes a
       level read as written rather than rolled. The last wave is always the
       level's boss. */

    function beatsFor(n) {
      var out = [];
      for (var i = 0; i < level.beats.length; i++) {
        if (level.beats[i].w === n) { out.push(level.beats[i]); }
      }
      return out;
    }
    w.beatsFor = beatsFor;

    function buildWave(n) {
      var types = [], list = [];
      var beats = beatsFor(n);
      var isLast = w.mode !== "endless" && n >= w.totalWaves;
      var isMid = w.mode !== "endless" && level.waves >= 10 && n === Math.floor(level.waves / 2);

      function add(tp, count) {
        for (var i = 0; i < Math.max(0, Math.round(count)); i++) { types.push(tp); }
      }

      /* Base composition. Density rises with the wave, and cheap types get
         more bodies than expensive ones so a "0.3 weight" heavy does not
         arrive twelve at a time. */
      var density = 3 + n * 1.05;
      if (w.mode === "endless") { density = 4 + n * 1.35; }
      for (var p = 0; p < level.pool.length; p++) {
        var tp = level.pool[p][0], wt = level.pool[p][1];
        var d = T.EDEFS[tp];
        /* Bodies per weight, by weight class: a 360hp horror arriving as often
           as an 80hp grunt is not a harder wave, it is a different game. */
        var bulk = d.hp <= 40 ? 1.8 : d.hp <= 120 ? 1.15 : d.hp <= 250 ? 0.72
                 : d.hp <= 450 ? 0.48 : 0.26;
        add(tp, density * wt * bulk * 0.55);
      }

      beats.forEach(function (b) {
        (b.add || []).forEach(function (pair) { add(pair[0], pair[1]); });
      });

      /* Halfway through a level, an elite shows up with a name. Bosses always
         land last so the wave has a shape: pressure, then the thing. */
      if (isMid) { add("elite", 1); }
      if (w.mode === "endless" && n % 5 === 0) { add(n % 10 === 0 ? "boss" : "elite", 1 + Math.floor(n / 15)); }

      var gap = Math.max(0.20, 0.85 - n * 0.028);
      if (w.mode === "endless") { gap = Math.max(0.14, 0.7 - n * 0.012); }

      shuffle(types);
      /* Slowest units first would let the fast ones pile into them; a stable
         mix keeps the lane populated rather than lumpy. */
      var t = 0;
      types.forEach(function (tp) {
        list.push(makeEnemy(tp, t, n));
        t += gap * (T.EDEFS[tp].hp > 400 ? 1.5 : 1);
      });

      var mod = null;
      if (n >= 3 && n % 4 === 3 && w.mode !== "endless") { mod = pick(T.WAVE_MODS); }
      if (w.mode === "endless" && n % 3 === 0) { mod = pick(T.WAVE_MODS); }
      if (mod) {
        list.forEach(function (e) { mod.apply(e); e.maxHp = Math.max(e.maxHp, e.hp); });
        if (mod.id === "swarming") {
          var extra = list.slice(0, Math.min(20, list.length)).map(function (e) {
            var c = makeEnemy(e.type, e.delay + gap * 0.5, n);
            mod.apply(c); c.maxHp = c.hp;
            return c;
          });
          list = list.concat(extra);
        }
      }

      if (isLast) {
        var bt = level.boss || "boss";
        var bv = makeEnemy(bt, t + 1.6, n);
        bv.hp = Math.round(bv.hp * 2.2); bv.maxHp = bv.hp;
        bv.shield = Math.round(bv.shield * 1.6); bv.maxShield = bv.shield;
        bv.spd *= 0.8;
        bv.size *= 1.5;
        bv.isBoss = true;
        bv.title = level.bossName || T.EDEFS[bt].name;
        bv.reward = Math.round(bv.reward * 2.5);
        list.push(bv);
      }

      list.sort(function (a, b) { return a.delay - b.delay; });
      return { list: list, mod: mod, boss: isLast };
    }

    function summarise(list) {
      var by = {}, order = [];
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        var k = e.isBoss ? "@boss" : e.type;
        if (!by[k]) {
          by[k] = { type: e.type, name: e.isBoss ? (e.title || e.name) : e.name,
                    n: 0, boss: !!e.isBoss || isBossType(e), col: e.color,
                    counter: e.def.counter || "" };
          order.push(by[k]);
        }
        by[k].n++;
      }
      order.sort(function (a, b) { return (b.boss ? 1e6 : 0) + b.n - ((a.boss ? 1e6 : 0) + a.n); });
      return order;
    }

    /* Rolled the instant the previous wave ends. The preview is then a fact
       rather than a forecast: this exact list is the list that spawns. */
    function rollNext() {
      var n = w.wave + 1;
      if (w.mode !== "endless" && n > w.totalWaves) { w.nextWave = null; return null; }
      var built = buildWave(n);
      var threat = null;
      for (var i = 0; i < T.THREATS.length; i++) {
        if (built.list.some(T.THREATS[i].test)) { threat = T.THREATS[i].say; break; }
      }
      var beats = beatsFor(n), note = null, unlock = null;
      beats.forEach(function (b) { if (b.say) { note = b.say; } if (b.unlock) { unlock = b.unlock; } });
      w.nextWave = {
        n: n, list: built.list, mod: built.mod, boss: built.boss,
        summary: summarise(built.list), threat: threat, note: note, unlock: unlock,
        count: built.list.length
      };
      return w.nextWave;
    }
    w.rollNext = rollNext;

    /* Calling the wave early converts confidence into money: two gold per
       second you did not use. It is the only mechanic in the genre that prices
       being sure of yourself. */
    w.earlyBonus = function () { return Math.max(0, Math.round(w.buildT * 2)); };

    w.startWave = function () {
      if (w.phase !== "build") { return "a wave is already running"; }
      if (!w.nextWave) { rollNext(); }
      if (!w.nextWave) { return "no waves left"; }
      var bonus = w.earlyBonus();
      if (bonus > 0) {
        w.gold += bonus;
        say("called early, +" + bonus + "g", "good");
        emit("early", { n: bonus });
      }
      w.wave = w.nextWave.n;
      w.phase = "wave";
      w.waveTime = 0;
      w.buildT = 0;
      w.pending = w.nextWave.list;
      w.waveMod = w.nextWave.mod;
      w.livesAtStart = w.lives;
      var nx = w.nextWave;
      w.nextWave = null;
      w.spawnT = 0;
      if (nx.unlock) { rebuildShop(); }
      emit("wave", { n: w.wave, boss: nx.boss, mod: nx.mod, count: nx.count,
                     unlock: nx.unlock, note: nx.note });
      if (nx.mod) { say(nx.mod.label + ": " + nx.mod.note, "warn"); }
      var sp = window.TD.SETPIECES && window.TD.SETPIECES[level.id + ":" + w.wave];
      w.setpiece = (sp && !w.setpieceDone[level.id + ":" + w.wave]) ? { def: sp, fired: false } : null;
      return null;
    };

    /* ---------------- abilities ---------------- */

    w.castAt = function (id, x, z) {
      var a = w.ab[id];
      if (!a) { return "no such ability"; }
      if (a.cd > 0) { return a.def.label + " recharging"; }
      if (w.phase !== "wave") { return "only during a wave"; }
      a.cd = a.cdMax;
      var def = a.def;
      if (id === "strike") {
        emit("strike", { x: x, z: z, r: def.radius, col: def.col });
        emit("shake", { mag: 0.9 });
        w.hitstop = Math.max(w.hitstop, 0.09);
        for (var i = w.enemies.length - 1; i >= 0; i--) {
          var e = w.enemies[i];
          if (e.dead || e.delay > 0) { continue; }
          var d = Math.hypot(e.x - x, e.z - z);
          if (d > def.radius) { continue; }
          var falloff = 1 - 0.45 * (d / def.radius);
          if (!isBossType(e)) { e.dist = Math.max(0, e.dist - def.knock); }
          dealDmg(e, Math.round(def.dmg * falloff), 0, 0, true, null);
        }
      } else if (id === "hold") {
        w.fields.push({ x: x, z: z, r: def.radius, t: def.dur, dur: def.dur, slow: def.slow });
        emit("hold", { x: x, z: z, r: def.radius, col: def.col, dur: def.dur });
      }
      return null;
    };

    /* ---------------- damage ---------------- */

    function dealDmg(e, dmg, slow, slowDur, isSplash, tw) {
      if (e.dead) { return 0; }
      if (dmg > 0) {
        /* Resistance, never immunity, and it always leaves a mark on screen.
           A player without the counter tower should learn what the counter is,
           not watch their board appear to be broken. */
        if (e.ghostArmor && !isSplash) { dmg = Math.max(1, Math.round(dmg * e.ghostArmor)); e.resisted = 0.4; }
        if (e.shifted) { dmg = Math.max(1, Math.round(dmg * 0.30)); e.resisted = 0.4; }
        if (e.phased && !isSplash) { dmg = Math.max(1, Math.round(dmg * 0.35)); e.resisted = 0.4; }
        if (e.marked > 0) { dmg = Math.round(dmg * (1 + 0.35 + (e.markBonus || 0))); }
        if (e.shieldBlock > 0 && e.shield > 0) { dmg = Math.round(dmg * (1 - e.shieldBlock)); }
        if (e.heavyArmor && !isSplash) {
          var armour = e.heavyArmor;
          if (tw) {
            if (tw.armorPierce) { armour = armour + (1 - armour) * tw.armorPierce; }
            if (tw.armorPen) { armour = armour + (1 - armour) * tw.armorPen; }
          }
          dmg = Math.round(dmg * armour);
        }
        if (e.shield > 0) {
          var abs = Math.min(e.shield, dmg);
          e.shield -= abs; dmg -= abs;
          if (abs > 0) { emit("shield", { x: e.x, y: e.y, z: e.z }); }
        }
        if (dmg > 0) {
          e.hp -= dmg;
          if (tw) { tw.damage += dmg; }
          emit("hit", { x: e.x, y: e.y, z: e.z, dmg: dmg,
                        col: tw ? tw.def.color : "#ffffff",
                        splash: isSplash, resist: e.resisted > 0 });
          /* Path position is a scalar, so shoving something back down the lane
             is one subtraction. It is the only feedback that stays legible at
             volume: a health bar moving is arithmetic, a wall of enemies losing
             ground is a picture. Bosses stand firm. */
          if (tw && tw.knock && !isBossType(e)) {
            e.dist = Math.max(0, e.dist - tw.knock * (e.heavyArmor ? 0.5 : 1));
            if (tw.knock > 0.25) { emit("push", { x: e.x, y: e.y, z: e.z, col: e.color }); }
          }
          if (tw && tw.stun && !isBossType(e)) { e.stunT = Math.max(e.stunT, tw.stun); }
          if (slow && slow < e.slow) { e.slow = slow; e.slowTimer = slowDur || 1.5; }
        }
      }
      if (e.hp <= 0 && !e.dead) { kill(e, tw); return 1; }
      return 0;
    }
    w.dealDmg = dealDmg;

    function kill(e, tw) {
      e.dead = true;
      var g = e.reward;
      for (var i = 0; i < w.towers.length; i++) {
        var b = w.towers[i];
        if (!b.killGold) { continue; }
        if (Math.hypot(b.x - e.x, b.z - e.z) <= b.range * b.rangeMult) { g += b.killGold; }
      }
      w.gold += g;
      w.kills++;
      w.score += e.reward * 2 + (isBossType(e) ? 500 : 0);
      if (tw) { tw.kills++; }
      emit("death", { x: e.x, y: e.y, z: e.z, col: e.color, size: e.size, boss: isBossType(e) });
      if (isBossType(e)) { w.hitstop = Math.max(w.hitstop, 0.16); emit("shake", { mag: 1.0 }); }
      else if (e.size >= 0.7) { w.hitstop = Math.max(w.hitstop, 0.045); }

      if (e.type === "splitter") { spawnChildren(e, "basic", 2, 0.35, 0.7); }
      if (e.type === "void") { spawnChildren(e, "scout", 2, 0.35, 1); }
      if (e.splitOnDeath > 0) {
        spawnChildren(e, e.splitType || "basic", e.splitOnDeath, 0.45, e.splitScale);
      }
      if (e.type === "swarmlord") { spawnChildren(e, "swarm", 6, 0.3, 1); }
      if (e.deathCloud) {
        emit("cloud", { x: e.x, z: e.z, r: e.deathCloudRange, col: e.color });
        w.enemies.forEach(function (o) {
          if (o !== e && !o.dead && Math.hypot(o.x - e.x, o.z - e.z) <= e.deathCloudRange) {
            dealDmg(o, e.deathCloudDmg, 0, 0, true, null);
          }
        });
      }
      if (e.silenceOnDeath) {
        var n = 0;
        w.towers.forEach(function (t) {
          if (Math.hypot(t.x - e.x, t.z - e.z) <= e.silenceRange) { t.silenced = e.silenceDur; n++; }
        });
        if (n) { emit("silence", { x: e.x, z: e.z, r: e.silenceRange }); say(n + " towers silenced", "warn"); }
      }
      if (isBossType(e)) { say((e.title || e.name) + " destroyed", "good"); }
    }

    function spawnChildren(e, type, count, spread, hpMul) {
      for (var i = 0; i < count; i++) {
        var c = makeEnemy(type, 0, w.wave);
        c.dist = Math.max(0, e.dist + (i - (count - 1) / 2) * spread);
        if (hpMul !== undefined) { c.hp = Math.round(c.hp * hpMul); c.maxHp = c.hp; }
        c.delay = 0;
        w.enemies.push(c);
      }
    }

    /* ---------------- targeting ---------------- */

    function target(t) {
      var range = t.range * t.rangeMult;
      var best = null, bestVal = -Infinity;
      for (var i = 0; i < w.enemies.length; i++) {
        var e = w.enemies[i];
        if (e.dead || e.delay > 0) { continue; }
        var d = Math.hypot(e.x - t.x, e.z - t.z);
        if (d > range) { continue; }
        var val;
        switch (t.targetMode) {
          case "last":   val = -e.dist; break;
          case "strong": val = e.hp + e.shield; break;
          default:       val = e.dist;
        }
        /* Phased enemies are still valid targets, just heavily resistant.
           Skipping them entirely is what made a phase wave look like a bug. */
        if (e.phased && !t.permReveal && !t.breakPhase) { val -= 4; }
        if (val > bestVal) { bestVal = val; best = e; }
      }
      return best;
    }
    w.target = target;

    /* ---------------- firing ---------------- */

    function fire(t, e) {
      var dmg = Math.round(t.dmg * t.dmgMult * t.synMult);
      if (t.antiFast && (e.type === "fast" || e.type === "crawler" || e.type === "charger" ||
                         e.type === "skitter" || e.type === "swarm")) {
        dmg = Math.round(dmg * t.antiFast);
      }
      if (t.antiScout && (e.type === "scout" || e.type === "probe" || e.type === "stalker")) {
        dmg = Math.round(dmg * t.antiScout);
      }
      if (t.penalty) {
        if (e.heavyArmor && t.penalty._armored) { dmg = Math.round(dmg * t.penalty._armored); }
        if (e.shield > 0 && t.penalty._shield) {
          dmg = Math.round(dmg * Math.min(1, t.penalty._shield * (1 + t.shieldPen * 2)));
        }
        if (t.penalty[e.type]) { dmg = Math.round(dmg * t.penalty[e.type]); }
        if (isBossType(e) && t.penalty.boss) { dmg = Math.round(dmg * t.penalty.boss); }
      }
      if (t.slowDmgBonus && (e.slow < 1 || e.stunT > 0)) { dmg = Math.round(dmg * (1 + t.slowDmgBonus)); }
      if (t.markBonus !== undefined && t.type === "snipe") { e.marked = 2.5; e.markBonus = t.markBonus; }

      t.pulse = 1;
      emit("fire", { x: t.x, z: t.z, aim: t.aim, col: t.def.color, kind: t.type });

      if (t.pspd <= 0.01) { impact(t, e, dmg, e.x, e.z); return; }
      w.shots.push({
        x: t.x, y: 0.72, z: t.z, tw: t, e: e, dmg: dmg, spd: t.pspd,
        col: t.def.color, kind: t.type, life: 3, ang: t.aim,
        beam: t.type === "laser" || t.type === "void_lens"
      });
    }

    function impact(t, e, dmg, ix, iz) {
      if (e && !e.dead) { dealDmg(e, dmg, t.slow, t.slowDur, false, t); }
      if (t.frostDmg && e && !e.dead) { dealDmg(e, t.frostDmg, 0, 0, true, t); }
      if (t.burnDps && e && !e.dead) { e.burnTimer = t.burnDur; e.burnDps = Math.max(e.burnDps, t.burnDps); }

      var i, s;
      if (t.splash > 0) {
        emit("boom", { x: ix, z: iz, r: t.splash, col: t.def.color });
        for (i = 0; i < w.enemies.length; i++) {
          s = w.enemies[i];
          if (s === e || s.dead || s.delay > 0) { continue; }
          if (Math.hypot(s.x - ix, s.z - iz) <= t.splash) {
            dealDmg(s, Math.round(dmg * 0.72), t.slow, t.slowDur, true, t);
            if (t.knock && !isBossType(s)) { s.dist = Math.max(0, s.dist - t.knock * 0.6); }
          }
        }
      }

      if (t.chainJumps > 0 && e) {
        var cd = t.chainDmg || Math.round(dmg * 0.5);
        var cands = [];
        for (i = 0; i < w.enemies.length; i++) {
          var ce = w.enemies[i];
          if (ce === e || ce.dead || ce.delay > 0) { continue; }
          var d = Math.hypot(ce.x - ix, ce.z - iz);
          if (d <= t.chainRange) { cands.push({ e: ce, d: d }); }
        }
        cands.sort(function (a, b) { return a.d - b.d; });
        var from = { x: ix, z: iz };
        for (i = 0; i < Math.min(t.chainJumps, cands.length); i++) {
          emit("arc", { x1: from.x, z1: from.z, x2: cands[i].e.x, z2: cands[i].e.z, col: t.def.color });
          from = cands[i].e;
          dealDmg(cands[i].e, cd, 0, 0, false, t);
        }
      }

      if (t.pierce > 0 && e) {
        /* Along the shot's own line, not a screen axis: the original checked
           x/y bands, which behaved oddly on a vertical lane. */
        var vx = ix - t.x, vz = iz - t.z, vl = Math.hypot(vx, vz) || 1;
        vx /= vl; vz /= vl;
        var behind = [];
        for (i = 0; i < w.enemies.length; i++) {
          var pe = w.enemies[i];
          if (pe === e || pe.dead || pe.delay > 0) { continue; }
          var rx = pe.x - ix, rz = pe.z - iz;
          var along = rx * vx + rz * vz;
          var off = Math.abs(rx * vz - rz * vx);
          if (along > 0 && along < 4.5 && off < 0.65) { behind.push({ e: pe, d: along }); }
        }
        behind.sort(function (a, b) { return a.d - b.d; });
        for (i = 0; i < Math.min(t.pierce, behind.length); i++) {
          dealDmg(behind[i].e, Math.round(dmg * (0.8 - i * 0.12)), 0, 0, false, t);
        }
      }

      if (t.breakPhase) {
        for (i = 0; i < w.enemies.length; i++) {
          var pe2 = w.enemies[i];
          if (pe2.dead) { continue; }
          if (Math.hypot(pe2.x - ix, pe2.z - iz) <= Math.max(1.4, t.splash)) {
            if (pe2.phased) { pe2.phased = false; pe2.phaseTimer = 0; emit("reveal", { x: pe2.x, z: pe2.z }); }
            if (pe2.shifted) { pe2.shifted = false; pe2.shiftT = rand(4, 7); }
            if (t.permReveal) { pe2.phaseInterval = 0; pe2.phaseShift = false; }
            if (t.burstDmg) { dealDmg(pe2, t.burstDmg, 0, 0, true, t); }
            if (t.stun) { pe2.stunT = Math.max(pe2.stunT, t.stun); }
          }
        }
      }
    }
    w.impact = impact;

    /* ---------------- step ---------------- */

    function step(dt) {
      if (w.paused || w.phase === "over" || w.phase === "won") { return; }
      if (w.hitstop > 0) { w.hitstop -= dt; return; }
      w.time += dt;

      Object.keys(w.ab).forEach(function (k) {
        if (w.ab[k].cd > 0) { w.ab[k].cd = Math.max(0, w.ab[k].cd - dt); }
      });
      for (var f = w.fields.length - 1; f >= 0; f--) {
        w.fields[f].t -= dt;
        if (w.fields[f].t <= 0) { w.fields.splice(f, 1); }
      }

      if (w.phase === "build") {
        /* The countdown is the early-call bonus window, not a shot clock: it
           only starts the wave for you if you asked it to. */
        if (w.buildT > 0) {
          w.buildT -= dt;
          if (w.buildT <= 0) { w.buildT = 0; if (w.autoWave) { w.startWave(); } }
        }
      } else if (w.phase === "wave") {
        w.waveTime += dt;
        spawnStep(dt);
        setpieceStep();
      }
      enemyStep(dt);
      towerStep(dt);
      shotStep(dt);

      if (w.phase === "wave" && !w.pending.length && !w.enemies.length) { endWave(); }
      if (w.lives <= 0 && w.phase !== "over") { over(false); }
    }
    w.step = step;

    /* The five scripted moments. They exist because a wave that interrupts
       itself is the only place this game gets to be a story while you are
       playing it rather than between. */
    function setpieceStep() {
      if (!w.setpiece || w.setpiece.fired) { return; }
      var def = w.setpiece.def;
      var total = w.nextWaveCount || 1;
      var progress = 1 - (w.pending.length + w.enemies.length) / Math.max(1, total);
      if (progress < (def.at || 0.45)) { return; }
      w.setpiece.fired = true;
      w.setpieceDone[level.id + ":" + w.wave] = 1;
      emit("setpiece", { def: def });
      if (def.freeze) { w.hitstop = Math.max(w.hitstop, def.freeze); }
      if (def.shake) { emit("shake", { mag: def.shake }); }
      if (def.spawn) {
        var add = buildWave(w.wave).list.slice(0, def.spawn);
        add.forEach(function (e) { e.delay = w.spawnT + rand(0.2, 2.5); });
        w.pending = w.pending.concat(add).sort(function (a, b) { return a.delay - b.delay; });
      }
    }

    function spawnStep(dt) {
      w.spawnT += dt;
      while (w.pending.length && w.pending[0].delay <= w.spawnT) {
        var e = w.pending.shift();
        e.delay = 0;
        w.enemies.push(e);
        if (!w.seen[e.type]) {
          w.seen[e.type] = 1;
          /* `kind`, not `type`: emit() stamps the event name onto o.type, so a
             payload key called `type` is overwritten before the page ever sees
             it. This one carried the enemy's type, which silently took the
             bestiary, the first-sighting brief and eight cutscenes with it. */
          emit("firstSeen", { kind: e.type, name: e.name, def: e.def });
        }
        if (isBossType(e)) {
          emit("bossIn", { name: e.title || e.name, e: e });
          emit("shake", { mag: 0.7 });
        }
      }
    }

    function enemyStep(dt) {
      var i, fearSources = [];
      for (i = 0; i < w.enemies.length; i++) {
        if (w.enemies[i].fearAura && !w.enemies[i].dead) { fearSources.push(w.enemies[i]); }
      }
      for (i = w.enemies.length - 1; i >= 0; i--) {
        var e = w.enemies[i];
        if (e.dead) { w.enemies.splice(i, 1); continue; }
        e.t += dt;

        if (e.regenRate > 0 && e.hp < e.maxHp) { e.hp = Math.min(e.maxHp, e.hp + e.regenRate * dt); }
        if (e.burnTimer > 0) {
          e.burnTimer -= dt;
          e.hp -= e.burnDps * dt;
          if (e.hp <= 0) { kill(e, null); w.enemies.splice(i, 1); continue; }
        }
        if (e.marked > 0) { e.marked = Math.max(0, e.marked - dt); }
        if (e.resisted > 0) { e.resisted = Math.max(0, e.resisted - dt); }
        if (e.stunT > 0) { e.stunT -= dt; }
        if (e.slowTimer > 0) { e.slowTimer -= dt; if (e.slowTimer <= 0) { e.slow = 1; } }

        if (e.phaseInterval > 0 && e.stunT <= 0) {
          e.phaseTimer += dt;
          if (!e.phased && e.phaseTimer >= e.phaseInterval) { e.phased = true; e.phaseTimer = 0; }
          else if (e.phased && e.phaseTimer >= e.phaseDur) { e.phased = false; e.phaseTimer = 0; }
        }
        if (e.phaseShift && e.stunT <= 0) {
          e.shiftT -= dt;
          if (e.shiftT <= 0) { e.shifted = !e.shifted; e.shiftT = e.shifted ? e.phaseShiftDur : rand(4, 7); }
        }
        if (e.berserk && !e.berserkOn && e.hp / e.maxHp <= e.berserkHpPct) {
          e.berserkOn = true;
          emit("rage", { x: e.x, y: e.y, z: e.z, col: e.color });
        }
        if (e.spawnInterval > 0 && e.stunT <= 0) {
          e.spawnTimer += dt;
          if (e.spawnTimer >= e.spawnInterval) {
            e.spawnTimer = 0;
            spawnChildren(e, w.world === 2 ? "crawler" : "fast", 1, 0, 0.8);
            emit("spawn", { x: e.x, y: e.y, z: e.z, col: e.color });
          }
        }
        if (e.swarmSpawn > 0 && e.swarmInterval > 0 && e.stunT <= 0) {
          e.swarmTimer += dt;
          if (e.swarmTimer >= e.swarmInterval) {
            e.swarmTimer = 0;
            spawnChildren(e, "swarm", e.swarmSpawn, 0.25, 1);
            emit("spawn", { x: e.x, y: e.y, z: e.z, col: e.color });
          }
        }
        if (e.bossPhases > 1) {
          var pct = e.hp / e.maxHp;
          var want = Math.min(e.bossPhases, 1 + Math.floor((1 - pct) * e.bossPhases));
          if (want > e.currentPhase) {
            e.currentPhase = want;
            emit("phase", { x: e.x, y: e.y, z: e.z, col: e.color, n: want, name: e.title || e.name });
            emit("shake", { mag: 0.8 });
            if (e.phaseSpawns) { spawnChildren(e, "elite", 1, 0.4, 0.35); }
            e.spd *= 1.12;
          }
        }
        if (e.radStorm && e.stunT <= 0) {
          e.radStormT -= dt;
          if (e.radStormT <= 0) {
            e.radStormT = e.radStormInterval;
            emit("radstorm", { x: e.x, z: e.z, col: e.color });
            w.towers.forEach(function (t) {
              if (Math.hypot(t.x - e.x, t.z - e.z) < 3.5) { t.integrity = Math.max(0, t.integrity - 0.22); }
            });
          }
        }
        if (e.tendrilGrab && e.stunT <= 0) {
          e.tendrilT -= dt;
          if (e.tendrilT <= 0) {
            e.tendrilT = 4;
            w.enemies.forEach(function (o) {
              if (o !== e && !o.dead && o.dist < e.dist && e.dist - o.dist < e.tendrilRange) {
                o.dist += e.tendrilPull;
                emit("pull", { x: o.x, z: o.z, col: e.color });
              }
            });
          }
        }
        if (e.mindControl && e.stunT <= 0) {
          e.mindCtrlT -= dt;
          if (e.mindCtrlT <= 0) {
            e.mindCtrlT = 9;
            var victim = null;
            for (var mt = 0; mt < w.towers.length; mt++) {
              if (!w.towers[mt].turned &&
                  Math.hypot(w.towers[mt].x - e.x, w.towers[mt].z - e.z) <= e.mindCtrlRange) {
                victim = w.towers[mt]; break;
              }
            }
            if (victim) {
              victim.turned = e.mindCtrlDur;
              emit("turn", { x: victim.x, z: victim.z, col: e.color });
              say(victim.def.label + " taken by a FLAYER", "bad");
            }
          }
        }
        if (e.radTrail) {
          e.radTrailT -= dt;
          if (e.radTrailT <= 0) {
            e.radTrailT = 0.6;
            emit("trail", { x: e.x, z: e.z, col: e.color });
            w.towers.forEach(function (t) {
              if (Math.hypot(t.x - e.x, t.z - e.z) < 1.2) { t.integrity = Math.max(0, t.integrity - 0.006); }
            });
          }
        }

        e.feared = false;
        for (var fs = 0; fs < fearSources.length; fs++) {
          var src = fearSources[fs];
          if (src !== e && Math.hypot(src.x - e.x, src.z - e.z) <= src.fearAuraRange) { e.feared = true; }
        }

        /* Movement. Aura slows and the HOLD field are applied here rather than
           as a status, so they lapse the instant the enemy leaves. */
        var auraSlow = 1, a;
        for (a = 0; a < w.towers.length; a++) {
          var at = w.towers[a];
          if (at.down) { continue; }
          if (at.auraSlow && Math.hypot(at.x - e.x, at.z - e.z) <= (at.auraRange || at.range)) {
            auraSlow = Math.min(auraSlow, 1 - at.auraSlow);
          }
          if (at.frostDmgAura && Math.hypot(at.x - e.x, at.z - e.z) <= at.range) {
            e.hp -= at.frostDmgAura * dt;
            if (e.hp <= 0) { kill(e, at); w.enemies.splice(i, 1); break; }
          }
        }
        if (e.dead) { continue; }
        for (a = 0; a < w.fields.length; a++) {
          var fl = w.fields[a];
          if (Math.hypot(fl.x - e.x, fl.z - e.z) <= fl.r) { auraSlow = Math.min(auraSlow, fl.slow); }
        }

        var spd = e.spd * e.slow * auraSlow;
        if (e.berserkOn) { spd *= e.berserkSpd; }
        if (e.stunT > 0) { spd = 0; }
        if (e.charger && e.stunT <= 0) {
          e.chargeT -= dt;
          if (e.chargeT <= 0) { e.chargeT = rand(2.5, 4); e.dash = 0.6; }
          if (e.dash > 0) { e.dash -= dt; spd *= 2.4; }
        }
        e.dist += spd * dt;

        var p = w.path.at(e.dist);
        e.ang = p.ang;
        e.x = p.x; e.z = p.z;
        if (e.zigzag) {
          var off = Math.sin(e.t * 5 + e.zigPhase) * e.zigzagAmp;
          e.x += Math.cos(p.ang) * off;
          e.z -= Math.sin(p.ang) * off;
        }
        e.y = 0.42 * e.size + 0.30 + Math.sin(e.t * 2 + e.zigPhase) * 0.03;
        e.alpha = e.shifted ? 0.25 : (e.phased ? 0.24 : 1);

        if (e.dist >= w.path.len) {
          w.lives -= e.liveDmg;
          w.leaked++;
          w.streak = 0;
          if (e.leechGold) { w.gold = Math.max(0, w.gold - e.leechGold); }
          emit("leak", { x: e.x, z: e.z, dmg: e.liveDmg, gold: e.leechGold, name: e.name });
          emit("shake", { mag: 0.5 });
          w.enemies.splice(i, 1);
        }
      }
    }

    function towerStep(dt) {
      for (var i = 0; i < w.towers.length; i++) {
        var t = w.towers[i];
        t.pulse = Math.max(0, t.pulse - dt * 4);
        if (t.silenced > 0) { t.silenced -= dt; }
        if (t.turned > 0) { t.turned = Math.max(0, t.turned - dt); }

        if (t.hazard === "radiation") {
          t.integrity = Math.max(0, t.integrity - dt * t.hazardVal * 0.0028);
        } else if (t.hazard === "void_rift") {
          if (t.phasedOut > 0) { t.phasedOut -= dt; }
          else if (Math.random() < t.hazardVal * dt) { t.phasedOut = 2.2; emit("phaseout", { x: t.x, z: t.z }); }
        } else if (t.hazard === "silence") {
          t.silenced = Math.max(t.silenced, 0.2);
        }

        t.down = t.silenced > 0 || t.phasedOut > 0 || t.integrity <= 0 || t.turned > 0;
        if (t.down) { continue; }

        if (t.novaInterval > 0) {
          t.novaT -= dt;
          t.charge = 1 - Math.max(0, t.novaT) / t.novaInterval;
          if (t.novaT <= 0) {
            t.novaT = t.novaInterval;
            t.pulse = 1;
            emit("nova", { x: t.x, z: t.z, r: t.splash, col: t.def.color });
            emit("shake", { mag: 0.5 });
            for (var ni = 0; ni < w.enemies.length; ni++) {
              var ne = w.enemies[ni];
              if (!ne.dead && ne.delay <= 0 && Math.hypot(ne.x - t.x, ne.z - t.z) <= t.splash) {
                dealDmg(ne, Math.round(t.dmg * t.dmgMult * t.synMult), 0, 0, true, t);
                if (t.burnDps) { ne.burnTimer = t.burnDur; ne.burnDps = Math.max(ne.burnDps, t.burnDps); }
              }
            }
          }
          continue;
        }

        if (t.rate <= 0) { continue; }

        var e2 = target(t);
        if (e2) {
          var want = Math.atan2(e2.x - t.x, e2.z - t.z);
          var da = want - t.aim;
          while (da > Math.PI) { da -= Math.PI * 2; }
          while (da < -Math.PI) { da += Math.PI * 2; }
          t.aim += da * Math.min(1, dt * 9);
        }
        t.cd -= dt * t.rateMult;
        if (t.cd <= 0 && e2) {
          t.cd = 1 / Math.max(0.02, t.rate);
          fire(t, e2);
        } else if (t.cd < -1) { t.cd = 0; }
      }
    }

    function shotStep(dt) {
      for (var i = w.shots.length - 1; i >= 0; i--) {
        var s = w.shots[i];
        s.life -= dt;
        var tx, tz;
        if (s.e && !s.e.dead) { tx = s.e.x; tz = s.e.z; s.lx = tx; s.lz = tz; }
        else { tx = s.lx !== undefined ? s.lx : s.x; tz = s.lz !== undefined ? s.lz : s.z; }
        var dx = tx - s.x, dz = tz - s.z;
        var d = Math.hypot(dx, dz);
        var move = s.spd * dt;
        if (d <= move || s.life <= 0) {
          s.x = tx; s.z = tz;
          impact(s.tw, (s.e && !s.e.dead) ? s.e : null, s.dmg, tx, tz);
          w.shots.splice(i, 1);
          continue;
        }
        s.x += dx / d * move;
        s.z += dz / d * move;
        s.ang = Math.atan2(dx, dz);
      }
    }

    function endWave() {
      w.phase = "build";
      var perfect = w.lives === w.livesAtStart;
      if (perfect) { w.streak++; } else { w.streak = 0; }
      /* Wave money is the main economy. It pays for holding cleanly and it
         pays more for holding cleanly repeatedly, which is what makes a leak
         cost more than the life it took. */
      var bonus = Math.round(20 + w.wave * 8 + w.levelIndex * 14);
      if (perfect) { bonus = Math.round(bonus * (1.25 + Math.min(0.45, w.streak * 0.06))); }
      for (var i = 0; i < w.towers.length; i++) {
        if (w.towers[i].goldPerWave) { bonus += w.towers[i].goldPerWave; }
        if (w.towers[i].integrity < 1) {
          w.towers[i].integrity = Math.min(1, w.towers[i].integrity + 0.18);
        }
      }
      w.gold += bonus;
      w.score += 100 * w.wave + (perfect ? 250 : 0);
      w.fields.length = 0;

      var last = w.mode !== "endless" && w.wave >= w.totalWaves;
      if (!last) {
        rollNext();
        w.nextWaveCount = w.nextWave ? w.nextWave.count : 0;
        w.buildMax = w.wave <= 2 ? 0 : 25;
        w.buildT = w.buildMax;
      }
      emit("waveEnd", {
        n: w.wave, bonus: bonus, perfect: perfect, streak: w.streak,
        next: w.nextWave, last: last
      });
      say("wave " + w.wave + " cleared, +" + bonus + "g" + (perfect ? " (flawless)" : ""), "good");
      if (last) { over(true); }
    }

    function over(won) {
      w.phase = won ? "won" : "over";
      emit("over", { won: won, wave: w.wave, score: w.score, kills: w.kills,
                     leaked: w.leaked, level: level.id, mode: w.mode, board: w.boardKey });
    }
    w.over = over;

    /* ---------------- save ----------------
       The board is stored as what was bought and how far it was taken; the sim
       rebuilds it. That keeps the save small and means a balance change lands
       on old saves instead of being frozen into them. */
    w.snapshot = function () {
      if (w.phase === "over" || w.phase === "won") { return null; }
      return {
        v: 2, mode: w.mode, level: level.id, board: w.boardKey,
        wave: w.wave, gold: w.gold, lives: w.lives, kills: w.kills,
        score: w.score, streak: w.streak, seen: w.seen,
        towers: w.towers.map(function (t) {
          return { p: t.pad ? t.pad.id : -1, k: t.type, l: t.level, b: t.branch, t: t.targetMode };
        })
      };
    };
    w.restore = function (s) {
      if (!s || !s.towers) { return; }
      w.wave = s.wave || 0;
      w.kills = s.kills || 0; w.score = s.score || 0; w.streak = s.streak || 0;
      w.seen = s.seen || {};
      rebuildShop();
      var purse = w.gold;
      w.gold = 1e9;
      s.towers.forEach(function (rec) {
        var pad = w.pads[rec.p];
        if (!pad || pad.tower) { return; }
        if (w.place(pad, rec.k)) { return; }
        var made = pad.tower;
        if (rec.t) { made.targetMode = rec.t; }
        if (rec.l >= 2) { w.upgrade(made); }
        if (rec.l >= 3 && rec.b) { w.branch(made, rec.b); }
        while (made.level < rec.l && !w.upgrade(made)) { /* walk up the mastery chain */ }
      });
      w.gold = s.gold === undefined ? purse : s.gold;
      if (s.lives !== undefined) { w.lives = s.lives; }
      recompute();
      rollNext();
      w.nextWaveCount = w.nextWave ? w.nextWave.count : 0;
      /* Same window a cleared wave would have handed out. Without this a resumed
         run is the one build phase in the game that cannot be called early, so
         the button silently stops offering the bonus until the next wave ends. */
      w.buildMax = w.wave <= 2 ? 0 : 25;
      w.buildT = w.buildMax;
    };

    rebuildShop();
    recompute();
    rollNext();
    w.nextWaveCount = w.nextWave ? w.nextWave.count : 0;
    return w;
  }

  return { create: create, COLS: COLS, ROWS: ROWS, cellToWorld: cellToWorld, PX: PX };
})();
