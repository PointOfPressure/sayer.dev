/* Clicker: the engine. Headless; the whole economy is recomputed from scratch
   on every purchase so there is one place a number comes from.

   The rule that makes this game its own thing: a generator has to be fed by
   the one below it. Buy a hundred datacentres on top of forty botnets and the
   datacentres idle. So "spend everything on the newest machine" is a mistake
   rather than the strategy, and the interesting question at every moment is
   which rung of the ladder is short. */
CK.Game = (function () {
  "use strict";

  var G = CK.GEN, UP = CK.UP, ACH = CK.ACH;
  var SAVE_KEY = "sayer:clicker:save";
  var SAVE_V = 4;
  var GROWTH = 1.15;            /* price per unit already owned */
  var BASE_OFFLINE = 0.10;      /* before the lattice touches it */
  var BASE_OFFLINE_CAP = 2;     /* hours */
  var SURGE_MEAN = 300;         /* seconds between surges, before upgrades */
  var FEED = 1.5;               /* units of the tier below per unit of this one */
  var FEED_FLOOR = 0.2;         /* output of a completely unfed machine */
  var PULSE = 1.05;             /* seconds between beats */
  var BEAT_WINDOW = 0.11;       /* seconds either side that still counts */

  /* ---------- events ---------- */
  var handlers = {};
  function on(name, fn) { (handlers[name] = handlers[name] || []).push(fn); }
  function emit(name, a, b) {
    var list = handlers[name];
    if (!list) { return; }
    for (var i = 0; i < list.length; i++) { list[i](a, b); }
  }

  /* ---------- formatting ---------- */
  function fmt(n) {
    if (!isFinite(n)) { return "infinite"; }
    if (n < 0) { return "-" + fmt(-n); }
    var mode = state.opts.notation;
    if (mode === "sci") {
      if (n < 1000) { return String(Math.round(n * 100) / 100); }
      return n.toExponential(3).replace("e+", "e");
    }
    if (mode === "full" && n < 1e15) {
      return Math.floor(n).toLocaleString("en-GB");
    }
    return CK.fmtStatic(n);
  }
  /* Rates read wrong when floored: a fresh cursor is 0.1 a second, not 0. */
  function rate(n) {
    if (n >= 1000 || n === 0) { return fmt(n); }
    return n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : String(Math.round(n));
  }
  function time(sec) {
    sec = Math.max(0, Math.floor(sec));
    var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600);
    var m = Math.floor(sec % 3600 / 60), s = sec % 60;
    if (d) { return d + "d " + h + "h"; }
    if (h) { return h + "h " + m + "m"; }
    if (m) { return m + "m " + s + "s"; }
    return s + "s";
  }

  /* ---------- state ---------- */
  function blank() {
    return {
      v: SAVE_V,
      clicks: 0, earned: 0, allTime: 0,
      handClicks: 0, handEarned: 0, handEarnedRun: 0,
      owned: {}, ups: {}, achs: {},
      shards: 0, shardsEarned: 0, ascensions: 0, lattice: {},
      surgesClicked: 0, surgesSeen: 0, defused: 0, bestChain: 0, bestCps: 0,
      syncs: 0, bestSync: 0, contracts: [], contractsDone: 0,
      started: Date.now(), runStarted: Date.now(), lastSeen: Date.now(),
      playTime: 0, runTime: 0, statsTime: 0,
      flags: {}, legacy: 0,
      mini: { ocBest: 0, ocTrips: 0, ocRuns: 0, ocBank: 0,
              mkWins: 0, mkBust: 0, mkProfit: 0, mkDip: 0, mkShort: 0,
              mkPrice: null, mkOwn: null,
              cnSlots: [null, null, null], cnSeen: {},
              routes: 0, routeBest: 0, routeSize: 4, routeBoard: null, routeRun: 0 },
      opts: { notation: "short", fx: 1, sound: 1, ticker: 1, bulk: 1 }
    };
  }

  function sane(o, k, def) {
    if (typeof o[k] !== "number" || !isFinite(o[k]) || o[k] < 0) { o[k] = def || 0; }
  }

  function migrate(raw) {
    var s = blank();
    if (!raw || typeof raw !== "object") { return s; }
    if (raw.v >= 3) {
      /* v3 and v4 share a shape. Anything missing falls back to the blank
         value, so a save from an older build of either still loads. */
      for (var k in s) { if (raw[k] !== undefined) { s[k] = raw[k]; } }
      s.v = SAVE_V;
      if (!Array.isArray(s.contracts)) { s.contracts = []; }
      if (!s.owned || typeof s.owned !== "object") { s.owned = {}; }
      if (!s.ups || typeof s.ups !== "object") { s.ups = {}; }
      if (!s.achs || typeof s.achs !== "object") { s.achs = {}; }
      if (!s.lattice || typeof s.lattice !== "object") { s.lattice = {}; }
      if (!s.flags || typeof s.flags !== "object") { s.flags = {}; }
      var mi = blank().mini, mo = blank().opts, key;
      if (!s.mini || typeof s.mini !== "object") { s.mini = mi; }
      for (key in mi) { if (s.mini[key] === undefined) { s.mini[key] = mi[key]; } }
      if (!Array.isArray(s.mini.cnSlots) || s.mini.cnSlots.length !== 3) { s.mini.cnSlots = [null, null, null]; }
      if (!s.mini.cnSeen || typeof s.mini.cnSeen !== "object") { s.mini.cnSeen = {}; }
      if (!s.opts || typeof s.opts !== "object") { s.opts = mo; }
      for (key in mo) { if (s.opts[key] === undefined) { s.opts[key] = mo[key]; } }
      ["clicks", "earned", "allTime", "handClicks", "handEarned", "handEarnedRun",
       "shards", "shardsEarned", "ascensions", "surgesClicked", "surgesSeen",
       "defused", "bestChain", "bestCps", "playTime", "runTime", "statsTime",
       "syncs", "bestSync", "contractsDone"
      ].forEach(function (n) { sane(s, n); });
      sane(s, "started", Date.now()); sane(s, "runStarted", Date.now());
      sane(s, "lastSeen", Date.now());
      return s;
    }
    /* v2 and earlier: a different game with different upgrades. Carrying the
       old levels across would be a lie, so what survives is what still means
       the same thing - the bank, the lifetime total, the shards, the count of
       ascensions - and the player is told once that it happened. */
    s.clicks = +raw.points || 0;
    s.earned = +raw.earned || 0;
    s.allTime = +raw.totalEarned || s.earned;
    s.shards = Math.max(0, Math.floor(+raw.shards || 0));
    s.shardsEarned = s.shards;
    s.ascensions = Math.max(0, Math.floor(+raw.ascensions || 0));
    if (raw.up && +raw.up.auto > 0) { s.owned.cursor = Math.min(50, Math.floor(+raw.up.auto)); }
    s.legacy = 1;
    return s;
  }

  var state = blank();
  function load() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(SAVE_KEY) || "null"); } catch (e) {}
    state = migrate(raw);
  }
  var saveTimer = 0;
  function save() {
    state.lastSeen = Date.now();
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (e) {}
  }
  function saveSoon() {
    if (saveTimer) { return; }
    saveTimer = setTimeout(function () { saveTimer = 0; save(); }, 2000);
  }

  /* ---------- derived economy ----------
     `M` is rebuilt by recompute() and read by everything else. Nothing outside
     this file writes to it. */
  var M = {
    perGen: [], eff: [], short: [], feed: FEED, effFloor: FEED_FLOOR,
    beatWindow: BEAT_WINDOW, beatBonus: 2,
    cps: 0, click: 1, clickBase: 1, cpsClick: 0, fingers: 0,
    allMult: 1, reso: 0, resoMult: 1, chainCap: 5, chainStep: 0.10, chainWindow: 900,
    discount: 0, offline: BASE_OFFLINE, offlineCap: BASE_OFFLINE_CAP,
    surgeFreq: 1, surgeDur: 1, surgePow: 1, shardMult: 1, gamble: 0,
    genCount: 0, upCount: 0, achCount: 0, achAll: 0, flags: {}
  };

  /* live, per-frame, not saved */
  var chain = 0, chainAt = 0, syncRun = 0;
  var buffs = [], surge = null, surgeIn = 60, cascade = 0;

  function ownedOf(id) { return state.owned[id] || 0; }
  function hasUp(id) { return !!state.ups[id]; }
  function hasNode(id) { return !!state.lattice[id]; }

  function buffFx() {
    var f = { cps: 1, click: 1, phantom: 0, hold: 0, cpsClick: 0 };
    for (var i = 0; i < buffs.length; i++) {
      var b = buffs[i].buff || {};
      if (b.cps !== undefined) { f.cps *= b.cps; }
      if (b.click !== undefined) { f.click *= b.click; }
      if (b.phantom) { f.phantom += b.phantom; }
      if (b.hold) { f.hold = 1; }
      if (b.cpsClick) { f.cpsClick += b.cpsClick; }
    }
    return f;
  }

  function activeAlign() {
    var out = [];
    (state.mini.cnSlots || []).forEach(function (id) {
      if (!id) { return; }
      for (var i = 0; i < CK.ALIGN.length; i++) {
        if (CK.ALIGN[i].id === id) { out.push(CK.ALIGN[i]); }
      }
    });
    return out;
  }

  function recompute() {
    var i, u, n, fx;
    var genMult = [], synergy = [], base = [];
    for (i = 0; i < G.length; i++) { genMult[i] = 1; synergy[i] = 0; }

    var clickMult = 1, fingers = 0, cpsClick = 0, allMult = 1, resoK = 0;
    var chainCap = 5, chainStep = 0.10, chainWindow = 900;
    var discount = 0, offline = BASE_OFFLINE, offlineCap = BASE_OFFLINE_CAP;
    var sFreq = 1, sDur = 1, sPow = 1, shardMult = 1, gamble = 0;
    var fingerMult = 1, flags = {}, offlineMult = 1, chainCapAbs = 0;
    var topFive = 1, botFive = 1, perAsc = 0, perMinute = 0, perMinuteCap = 0;
    var noBad = 0, echo = 0, interest = 0, resoBonus = 0;
    var feedMult = 1, feedFloor = 0, beatWindow = BEAT_WINDOW, beatBonus = 2;
    var routeBonus = 0;

    /* upgrades */
    var upCount = 0;
    for (i = 0; i < UP.length; i++) {
      u = UP[i];
      if (!state.ups[u.id]) { continue; }
      upCount++;
      fx = u.fx || {};
      if (fx.genMult) { genMult[fx.genMult.gen] *= fx.genMult.x; }
      if (fx.synergy) { synergy[fx.synergy.to] += fx.synergy.pct * ownedOf(G[fx.synergy.from].id); }
      if (fx.clickMult) { clickMult *= fx.clickMult; }
      if (fx.fingers) { fingers += fx.fingers; }
      if (fx.cpsClick) { cpsClick += fx.cpsClick; }
      if (fx.reso) { resoK += fx.reso; }
      if (fx.allMult) { allMult *= fx.allMult; }
      if (fx.chain) {
        if (fx.chain.cap) { chainCap += fx.chain.cap; }
        if (fx.chain.step) { chainStep += fx.chain.step; }
        if (fx.chain.win) { chainWindow += fx.chain.win; }
      }
      if (fx.surge) {
        if (fx.surge.freq) { sFreq *= fx.surge.freq; }
        if (fx.surge.dur) { sDur *= fx.surge.dur; }
        if (fx.surge.pow) { sPow *= fx.surge.pow; }
      }
      if (fx.feed) { feedMult *= fx.feed; }
      if (fx.feedFloor) { feedFloor += fx.feedFloor; }
      if (fx.beat) {
        if (fx.beat.window) { beatWindow += fx.beat.window; }
        if (fx.beat.bonus) { beatBonus += fx.beat.bonus; }
      }
      if (fx.flag) { flags[fx.flag] = 1; }
    }

    /* lattice */
    var startWith = null, seed = 0, keepT0 = 0, keepSys = 0, refund = 0;
    for (i = 0; i < CK.LATTICE.length; i++) {
      var nd = CK.LATTICE[i];
      var have = state.lattice[nd.id] || 0;
      if (!have) { continue; }
      fx = nd.fx || {};
      if (nd.repeat) {
        /* the one repeatable node: everything it grants compounds per level */
        if (fx.allMult) { allMult *= Math.pow(fx.allMult, have); }
        continue;
      }
      if (fx.allMult) { allMult *= fx.allMult; }
      if (fx.clickMult) { clickMult *= fx.clickMult; }
      if (fx.cpsClick) { cpsClick += fx.cpsClick; }
      if (fx.fingerMult) { fingerMult *= fx.fingerMult; }
      if (fx.chain) {
        if (fx.chain.cap) { chainCap += fx.chain.cap; }
        if (fx.chain.step) { chainStep += fx.chain.step; }
      }
      if (fx.offline !== undefined) { offline = Math.max(offline, fx.offline); }
      if (fx.offlineCap) { offlineCap = Math.max(offlineCap, fx.offlineCap); }
      if (fx.surge) {
        if (fx.surge.freq) { sFreq *= fx.surge.freq; }
        if (fx.surge.dur) { sDur *= fx.surge.dur; }
        if (fx.surge.pow) { sPow *= fx.surge.pow; }
      }
      if (fx.discount) { discount += fx.discount; }
      if (fx.shard) { shardMult *= fx.shard; }
      if (fx.start) { startWith = fx.start; }
      if (fx.seed) { seed = Math.max(seed, fx.seed); }
      if (fx.keepT0) { keepT0 = 1; }
      if (fx.keepSys) { keepSys = 1; }
      if (fx.refund) { refund = Math.max(refund, fx.refund); }
      if (fx.perAsc) { perAsc += fx.perAsc; }
      if (fx.interest) { interest += fx.interest; }
      if (fx.resoBonus) { resoBonus += fx.resoBonus; }
      if (fx.feed) { feedMult *= fx.feed; }
      if (fx.feedFloor) { feedFloor += fx.feedFloor; }
      if (fx.routeBonus) { routeBonus += fx.routeBonus; }
      if (fx.beat) {
        if (fx.beat.window) { beatWindow += fx.beat.window; }
        if (fx.beat.bonus) { beatBonus += fx.beat.bonus; }
      }
    }

    /* constellation */
    activeAlign().forEach(function (a) {
      var f = a.fx || {};
      if (f.allMult) { allMult *= f.allMult; }
      if (f.clickMult) { clickMult *= f.clickMult; }
      if (f.cpsClick) { cpsClick += f.cpsClick; }
      if (f.discount) { discount += f.discount; }
      if (f.shard) { shardMult *= f.shard; }
      if (f.offlineMult) { offlineMult *= f.offlineMult; }
      if (f.chain) {
        if (f.chain.cap) { chainCap += f.chain.cap; }
        if (f.chain.step) { chainStep += f.chain.step; }
      }
      if (f.chainCapAbs) { chainCapAbs = f.chainCapAbs; }
      if (f.surge) {
        if (f.surge.freq) { sFreq *= f.surge.freq; }
        if (f.surge.dur) { sDur *= f.surge.dur; }
        if (f.surge.pow) { sPow *= f.surge.pow; }
      }
      if (f.gamble) { gamble = f.gamble; }
      if (f.topFive !== undefined) { topFive *= f.topFive; }
      if (f.botFive !== undefined) { botFive *= f.botFive; }
      if (f.botFiveUp !== undefined) { botFive *= f.botFiveUp; }
      if (f.perMinute) { perMinute += f.perMinute; perMinuteCap = f.perMinuteCap || 3; }
      if (f.noBad) { noBad = 1; }
      if (f.echo) { echo = 1; }
    });

    /* achievements -> resonance */
    var achCount = 0, achAll = 0;
    for (i = 0; i < ACH.length; i++) {
      if (!state.achs[ACH[i].id]) { continue; }
      achAll++;
      if (ACH[i].kind !== "shadow") { achCount++; }
    }
    /* Awards over 25. The twelve resonance upgrades compound off this, and it
       is what makes the last few generators reachable at all. */
    var reso = achCount / 25 + achAll * resoBonus;
    var resoMult = 1 + reso * resoK;
    allMult *= resoMult;

    /* routing boards solved this run, and per-ascension scaling */
    if (state.mini.routeRun) { allMult *= Math.pow(1.08 + routeBonus, state.mini.routeRun); }
    if (perAsc) { allMult *= Math.pow(1 + perAsc, state.ascensions); }
    if (perMinute) {
      allMult *= Math.min(1 + perMinute * (state.runTime / 60), perMinuteCap);
    }

    var bf = buffFx();
    allMult *= bf.cps;

    /* supply. Every generator above the first runs on the count of the one
       below it: FEED units of feedstock per unit of machine. Short of that it
       throttles, down to a floor, and the shortfall is reported so the player
       is told what to buy rather than left to work it out. */
    var feed = FEED * feedMult, floor = Math.min(0.95, FEED_FLOOR + feedFloor);
    var cps = 0, genCount = 0;
    var ownedIdx = [];
    for (i = 0; i < G.length; i++) {
      n = ownedOf(G[i].id);
      genCount += n;
      if (n > 0) { ownedIdx.push(i); }
    }
    for (i = 0; i < G.length; i++) {
      var have = ownedOf(G[i].id);
      if (i === 0 || have === 0) { M.eff[i] = 1; M.short[i] = 0; continue; }
      var want = have * feed, got = ownedOf(G[i - 1].id);
      M.short[i] = Math.max(0, Math.ceil(want - got));
      M.eff[i] = got >= want ? 1 : floor + (1 - floor) * (got / want);
    }

    var top = ownedIdx.slice(-5), bot = ownedIdx.slice(0, 5);
    for (i = 0; i < G.length; i++) {
      n = ownedOf(G[i].id) + (ownedOf(G[i].id) > 0 ? bf.phantom : 0);
      base[i] = G[i].cps * (1 + synergy[i]) * genMult[i];
      if (topFive !== 1 && top.indexOf(i) >= 0) { base[i] *= topFive; }
      if (botFive !== 1 && bot.indexOf(i) >= 0) { base[i] *= botFive; }
      M.perGen[i] = base[i] * n * allMult * M.eff[i];
      cps += M.perGen[i];
    }

    var nonCursor = genCount - ownedOf("cursor");
    var clickBase = 1 + fingers * fingerMult * nonCursor;
    M.clickBase = clickBase;
    M.click = clickBase * clickMult * allMult * bf.click;
    M.cpsClick = cpsClick + bf.cpsClick;
    M.cps = cps;
    M.fingers = fingers * fingerMult;
    M.allMult = allMult;
    M.reso = reso; M.resoMult = resoMult;
    M.chainCap = chainCapAbs || chainCap;
    M.chainStep = chainStep;
    M.chainWindow = chainWindow;
    M.chainHold = bf.hold;
    M.discount = Math.min(0.6, discount);
    M.offline = Math.min(1, offline) * offlineMult;
    M.offlineCap = offlineCap;
    M.surgeFreq = sFreq; M.surgeDur = sDur; M.surgePow = sPow;
    M.shardMult = shardMult; M.gamble = gamble;
    M.genCount = genCount; M.upCount = upCount;
    M.achCount = achCount; M.achAll = achAll;
    M.flags = flags;
    M.startWith = startWith; M.seed = seed;
    M.keepT0 = keepT0; M.keepSys = keepSys; M.refund = refund;
    M.interest = interest; M.noBad = noBad; M.echo = echo;
    M.feed = feed; M.effFloor = floor;
    M.beatWindow = beatWindow; M.beatBonus = beatBonus;
    M.routeBonus = routeBonus;
    if (cps > state.bestCps) { state.bestCps = cps; }
    emit("recompute");
  }

  /* ---------- prices ---------- */
  function genCost(gi, nth) {
    return Math.ceil(G[gi].cost * Math.pow(GROWTH, nth) * (1 - M.discount));
  }
  function bulkCost(gi, count) {
    var have = ownedOf(G[gi].id), total = 0;
    for (var i = 0; i < count; i++) { total += genCost(gi, have + i); }
    return total;
  }
  /* How many of gi the bank could buy right now, capped so "max" can't hang. */
  function maxAfford(gi) {
    var have = ownedOf(G[gi].id), left = state.clicks, n = 0;
    while (n < 5000) {
      var c = genCost(gi, have + n);
      if (c > left) { break; }
      left -= c; n++;
    }
    return n;
  }
  function upCost(u) {
    return Math.ceil(u.cost * (1 - M.discount * 0.5));
  }

  /* ---------- buying ---------- */
  function gambleCost(c) {
    if (!M.gamble) { return c; }
    var r = Math.random();
    if (r < M.gamble) { emit("gamble", "free"); return 0; }
    if (r > 1 - M.gamble) { emit("gamble", "double"); return c * 2; }
    return c;
  }

  function buyGen(gi, count) {
    count = count || 1;
    if (count === -1) { count = maxAfford(gi); }
    if (count <= 0) { return 0; }
    var cost = gambleCost(bulkCost(gi, count));
    if (state.clicks < cost) {
      /* buying "10" with enough for 6 should buy 6, not fail silently */
      var n = Math.min(count, maxAfford(gi));
      if (n <= 0) { return 0; }
      count = n;
      cost = bulkCost(gi, count);
      if (state.clicks < cost) { return 0; }
    }
    state.clicks -= cost;
    state.owned[G[gi].id] = ownedOf(G[gi].id) + count;
    recompute();
    emit("buy", { kind: "gen", gen: gi, count: count, cost: cost });
    checkAch(); saveSoon();
    return count;
  }

  function sellGen(gi, count) {
    count = count || 1;
    var have = ownedOf(G[gi].id);
    if (count === -1) { count = have; }
    count = Math.min(count, have);
    if (count <= 0) { return 0; }
    var back = 0;
    for (var i = 0; i < count; i++) { back += genCost(gi, have - 1 - i) * 0.5; }
    state.owned[G[gi].id] = have - count;
    state.clicks += back;
    recompute();
    emit("buy", { kind: "sell", gen: gi, count: count, cost: -back });
    saveSoon();
    return count;
  }

  function buyUp(id) {
    var u = CK.UP_BY_ID[id];
    if (!u || state.ups[id]) { return false; }
    if (!unlocked(u)) { return false; }
    var cost = gambleCost(upCost(u));
    if (state.clicks < cost) { return false; }
    state.clicks -= cost;
    state.ups[id] = 1;
    recompute();
    emit("buy", { kind: "up", up: u, cost: cost });
    checkAch(); saveSoon();
    return true;
  }

  /* An upgrade shows in the store once its condition has ever been true; it
     does not vanish again when you sell the generator that revealed it. */
  function unlocked(u) {
    if (state.ups[u.id]) { return true; }
    if (state.flags["u:" + u.id]) { return true; }
    if (u.req && u.req(snap())) { state.flags["u:" + u.id] = 1; return true; }
    return false;
  }

  /* ---------- earning ---------- */
  function bank(n, byHand) {
    if (!(n > 0)) { return; }
    state.clicks += n;
    state.earned += n;
    state.allTime += n;
    if (byHand) { state.handEarned += n; state.handEarnedRun += n; }
  }

  function chainMult() {
    return 1 + Math.max(0, chain - 1) * M.chainStep;
  }

  /* The pulse. A steady beat runs under the game whether or not anyone is
     clicking; land on it and the click is worth more and the chain moves two.
     Off-beat clicking is not punished, only unrewarded, because the person
     playing this on a bus should not have to keep time. */
  function pulse() { return (performance.now() / 1000 % PULSE) / PULSE; }
  function beatDistance() {
    var p = pulse();
    return Math.min(p, 1 - p) * PULSE;
  }
  function onBeat() { return beatDistance() <= M.beatWindow; }

  /* One manual click. Returns what it paid and how it landed. */
  function click() {
    var now = performance.now();
    var beat = onBeat();
    if (now - chainAt <= M.chainWindow || M.chainHold) {
      chain = Math.min(M.chainCap, chain + (beat ? 2 : 1));
    } else {
      chain = beat ? 2 : 1;
    }
    chainAt = now;
    if (chain > state.bestChain) { state.bestChain = chain; }
    if (beat) {
      state.syncs++;
      syncRun++;
      if (syncRun > state.bestSync) { state.bestSync = syncRun; }
    } else {
      syncRun = 0;
    }
    var v = (M.click * chainMult() + M.cps * M.cpsClick) * (beat ? M.beatBonus : 1);
    state.handClicks++;
    bank(v, true);
    checkAch(); saveSoon();
    emit("click", { value: v, chain: chain, beat: beat });
    return { value: v, chain: chain, beat: beat };
  }

  /* ---------- achievements ---------- */
  /* Rebuilt on every call. Cheap, and a stale snapshot means an award that
     never fires. */
  function snap() {
    return {
      owned: state.owned, clicks: state.clicks, earned: state.earned,
      allTime: state.allTime, handClicks: state.handClicks,
      handEarned: state.handEarned, handEarnedRun: state.handEarnedRun,
      cps: M.cps, achCount: M.achCount, achAll: M.achAll, upCount: M.upCount,
      genCount: M.genCount, ascensions: state.ascensions, shards: state.shards,
      surgesClicked: state.surgesClicked, bestChain: state.bestChain,
      defused: state.defused, statsTime: state.statsTime,
      syncs: state.syncs, bestSync: state.bestSync,
      contractsDone: state.contractsDone,
      runTime: state.runTime, mini: state.mini, flags: state.flags
    };
  }

  function checkAch() {
    var s = snap(), got = null;
    for (var i = 0; i < ACH.length; i++) {
      var a = ACH[i];
      if (state.achs[a.id]) { continue; }
      var ok = false;
      try { ok = !!a.check(s); } catch (e) { ok = false; }
      if (!ok) { continue; }
      state.achs[a.id] = 1;
      (got = got || []).push(a);
    }
    if (got) {
      recompute();
      for (var j = 0; j < got.length; j++) { emit("ach", got[j]); }
      saveSoon();
    }
  }

  /* ---------- surges ---------- */
  function surgePool() {
    var pool = [], bad = state.surgesSeen;
    for (var i = 0; i < CK.SURGE.length; i++) {
      var s = CK.SURGE[i];
      if (!s.good) {
        if (M.noBad) { continue; }
        if (bad < (s.after || 0)) { continue; }
      }
      pool.push(s);
    }
    return pool;
  }
  function pickSurge() {
    var pool = surgePool(), total = 0, i;
    for (i = 0; i < pool.length; i++) { total += pool[i].w; }
    var r = Math.random() * total;
    for (i = 0; i < pool.length; i++) {
      r -= pool[i].w;
      if (r <= 0) { return pool[i]; }
    }
    return pool[0];
  }
  function nextSurgeDelay() {
    var mean = SURGE_MEAN * M.surgeFreq;
    /* uniform around the mean, not exponential: a twenty minute gap reads as
       a bug even when it isn't */
    return mean * (0.55 + Math.random() * 0.9);
  }
  function spawnSurge(forceGood) {
    var kind = forceGood ? CK.SURGE[2] : pickSurge();
    surge = {
      kind: kind, life: 13 * M.surgeDur, age: 0,
      x: 0.12 + Math.random() * 0.76, y: 0.12 + Math.random() * 0.7,
      vx: (Math.random() - 0.5) * 0.05, vy: (Math.random() - 0.5) * 0.04,
      hits: 0, defusable: !kind.good && !!M.flags.defuse
    };
    state.surgesSeen++;
    emit("surge", surge);
  }
  function addBuff(kind) {
    var dur = kind.dur * M.surgeDur;
    buffs.push({ id: kind.id, name: kind.name, buff: kind.buff, left: dur, total: dur });
    recompute();
    emit("buff", buffs);
  }
  function surgePayout(kind, mult) {
    mult = (mult || 1) * M.surgePow;
    var got = 0;
    if (kind.id === "windfall" || kind.id === "cascade") {
      got = (Math.min(state.clicks * 0.15, M.cps * 900) + 13) * mult;
      bank(got);
    } else if (kind.id === "ruin") {
      got = -Math.min(state.clicks * 0.04, M.cps * 3600);
      state.clicks = Math.max(0, state.clicks + got);
    }
    if (kind.buff) { addBuff(kind); }
    return got;
  }
  function hitSurge() {
    if (!surge) { return null; }
    var kind = surge.kind;
    if (surge.defusable && surge.hits < 2) {
      surge.hits++;
      emit("defusing", surge);
      return { defusing: true, hits: surge.hits };
    }
    var defused = false;
    if (surge.defusable) {
      defused = true;
      state.defused++;
      kind = CK.SURGE[2];       /* a defused surge pays out as a windfall */
    }
    state.surgesClicked++;
    var got = surgePayout(kind, 1);
    if (M.echo) { surgePayout(kind, 0.5); }
    var wasCascade = kind.id === "cascade";
    surge = null;
    if (wasCascade && cascade < 7) {
      cascade++;
      setTimeout(function () { if (!surge) { spawnSurge(true); } }, 900);
    } else {
      cascade = 0;
      surgeIn = nextSurgeDelay();
    }
    checkAch(); saveSoon();
    emit("surgeHit", { kind: kind, got: got, defused: defused });
    return { kind: kind, got: got, defused: defused };
  }

  /* ---------- the tick ---------- */
  function tick(dt) {
    if (!(dt > 0)) { return; }
    state.playTime += dt;
    state.runTime += dt;

    /* chain decays on its own so the meter is honest when you stop */
    if (chain > 0 && !M.chainHold && performance.now() - chainAt > M.chainWindow) {
      chain = 0; syncRun = 0;
      emit("chainEnd");
    }

    if (M.cps > 0) { bank(M.cps * dt); }

    if (buffs.length) {
      var live = [];
      for (var i = 0; i < buffs.length; i++) {
        buffs[i].left -= dt;
        if (buffs[i].left > 0) { live.push(buffs[i]); }
      }
      if (live.length !== buffs.length) {
        buffs = live;
        recompute();
        emit("buff", buffs);
      }
    }

    if (surge) {
      surge.age += dt;
      surge.x += surge.vx * dt; surge.y += surge.vy * dt;
      if (surge.x < 0.06 || surge.x > 0.94) { surge.vx *= -1; }
      if (surge.y < 0.06 || surge.y > 0.9) { surge.vy *= -1; }
      if (surge.age >= surge.life) {
        var missed = surge;
        surge = null;
        cascade = 0;
        surgeIn = nextSurgeDelay();
        /* a bad surge you ignored still lands. That is what makes the
           grounding strap worth buying. */
        if (!missed.kind.good) { surgePayout(missed.kind, 1); }
        emit("surgeGone", missed);
      }
    } else {
      surgeIn -= dt;
      if (surgeIn <= 0) { spawnSurge(); }
    }

    if (M.interest && state.clicks > 0) {
      state.clicks += state.clicks * M.interest * (dt / 60);
    }

    /* four times a second is instant to a human and free to the frame */
    achAcc += dt;
    if (achAcc >= 0.25) { achAcc = 0; checkAch(); }
  }
  var achAcc = 0;

  /* ---------- offline ---------- */
  function offlineCatchUp() {
    var away = (Date.now() - state.lastSeen) / 1000;
    if (!(away > 60)) { return null; }
    var capped = Math.min(away, M.offlineCap * 3600);
    var got = M.cps * capped * M.offline;
    if (!(got > 0)) { return null; }
    bank(got);
    if (M.offline >= 1) { state.flags.fullOffline = 1; }
    state.playTime += capped;
    checkAch();
    return { away: away, counted: capped, got: got, rate: M.offline };
  }

  /* ---------- ascension ---------- */
  /* Cube root of lifetime clicks. SHARD_BASE sets when the first one lands:
     1e10 is about three hours into a first run. */
  var SHARD_BASE = 1e10;
  function shardsFor(allTime) {
    if (allTime < SHARD_BASE) { return 0; }
    return Math.floor(Math.pow(allTime / SHARD_BASE, 1 / 3) * M.shardMult);
  }
  function pendingShards() {
    return Math.max(0, shardsFor(state.allTime) - state.shardsEarned);
  }
  function shardAt(n) {
    return Math.pow(Math.max(0, n) / M.shardMult, 3) * SHARD_BASE;
  }
  function nextShardAt() { return shardAt(state.shardsEarned + 1); }
  function ascend() {
    var gain = pendingShards();
    if (gain <= 0) { return false; }
    var keptSys = {}, keptUps = {}, id;
    if (M.keepSys) {
      for (id in state.ups) {
        if (CK.UP_BY_ID[id] && CK.UP_BY_ID[id].kind === "system") { keptSys[id] = 1; }
      }
    }
    if (M.keepT0) {
      for (id in state.ups) {
        var u = CK.UP_BY_ID[id];
        if (u && u.kind === "tier" && u.tier === 0) { keptUps[id] = 1; }
      }
    }
    var refunded = M.refund ? Math.floor((state.shardsEarned - state.shards) * M.refund) : 0;

    state.shards += gain + refunded;
    state.shardsEarned += gain;
    state.ascensions++;
    state.clicks = 0; state.earned = 0; state.handEarnedRun = 0;
    state.owned = {};
    state.ups = {};
    for (id in keptSys) { state.ups[id] = 1; }
    for (id in keptUps) { state.ups[id] = 1; }
    /* unlock flags are per-run visibility, not progress */
    var f = {};
    if (state.flags.fullOffline) { f.fullOffline = 1; }
    state.flags = f;
    state.runStarted = Date.now();
    state.runTime = 0;
    buffs = []; surge = null; chain = 0; cascade = 0; syncRun = 0;
    state.mini.mkPrice = null; state.mini.mkOwn = null;
    state.mini.routeRun = 0; state.mini.routeBoard = null; state.mini.routeSize = 4;
    state.contracts = [];
    recompute();
    if (M.startWith) {
      for (id in M.startWith) { state.owned[id] = (state.owned[id] || 0) + M.startWith[id]; }
    }
    if (M.seed) {
      recompute();
      state.clicks += M.cps * M.seed;
    }
    recompute();
    surgeIn = nextSurgeDelay();
    checkAch(); save();
    emit("ascend", { gain: gain, refunded: refunded });
    return true;
  }

  function nodeLevel(id) { return state.lattice[id] || 0; }
  function nodeCost(n) {
    if (!n.repeat) { return n.cost; }
    return Math.ceil(n.cost * Math.pow(n.repeat, nodeLevel(n.id)));
  }
  function nodeAvailable(n) {
    if (state.lattice[n.id] && !n.repeat) { return false; }
    for (var i = 0; i < n.need.length; i++) {
      if (!state.lattice[n.need[i]]) { return false; }
    }
    return true;
  }
  function buyNode(id) {
    var n = CK.LATTICE_BY_ID[id];
    if (!n || !nodeAvailable(n)) { return false; }
    var cost = nodeCost(n);
    if (state.shards < cost) { return false; }
    state.shards -= cost;
    state.lattice[id] = nodeLevel(id) + 1;
    recompute(); checkAch(); save();
    emit("node", n);
    return true;
  }

  /* ---------- save management ---------- */
  function exportSave() {
    save();
    try { return btoa(unescape(encodeURIComponent(JSON.stringify(state)))); }
    catch (e) { return ""; }
  }
  function importSave(text) {
    var raw = null;
    try { raw = JSON.parse(decodeURIComponent(escape(atob(text.trim())))); }
    catch (e) {
      try { raw = JSON.parse(text); } catch (e2) { return false; }
    }
    if (!raw || typeof raw !== "object") { return false; }
    state = migrate(raw);
    recompute(); checkAch(); save();
    emit("loaded");
    return true;
  }
  function hardReset() {
    state = blank();
    recompute(); save();
    emit("loaded");
  }

  /* ---------- boot ---------- */
  function init() {
    load();
    recompute();
    var off = offlineCatchUp();
    recompute();
    surgeIn = nextSurgeDelay();
    save();
    return off;
  }

  return {
    init: init, tick: tick, save: save, saveSoon: saveSoon,
    on: on, emit: emit,
    fmt: fmt, rate: rate, time: time,
    get state() { return state; },
    get M() { return M; },
    get chain() { return chain; },
    get syncRun() { return syncRun; },
    pulse: pulse, onBeat: onBeat, beatDistance: beatDistance,
    get buffs() { return buffs; },
    get surge() { return surge; },
    chainMult: chainMult,
    click: click, hitSurge: hitSurge, spawnSurge: spawnSurge,
    /* used by the minigames and contracts; surge buffs go through addBuff
       internally so they can be stretched by surge duration upgrades */
    addBuff: function (o) {
      buffs.push({ id: o.id, name: o.name, buff: o.buff, left: o.dur, total: o.dur });
      recompute();
      emit("buff", buffs);
    },
    bank: function (n) { bank(n); },
    genCost: genCost, bulkCost: bulkCost, maxAfford: maxAfford, upCost: upCost,
    buyGen: buyGen, sellGen: sellGen, buyUp: buyUp, unlocked: unlocked,
    ownedOf: ownedOf, hasUp: hasUp, hasNode: hasNode,
    recompute: recompute, checkAch: checkAch, snap: snap,
    pendingShards: pendingShards, nextShardAt: nextShardAt, shardAt: shardAt, ascend: ascend,
    nodeAvailable: nodeAvailable, buyNode: buyNode, nodeCost: nodeCost,
    nodeLevel: nodeLevel, activeAlign: activeAlign,
    exportSave: exportSave, importSave: importSave, hardReset: hardReset
  };
})();
