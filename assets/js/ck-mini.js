/* Clicker: the two live side systems and the loadout.

   Bench  - a reflex game. Vent heat around a ring; the longer you hold it, the
            bigger the buff you walk away with, and the more likely you lose it.
   Market - six prices, rumours that are usually true, long and short.
   Sky    - three slots, fifteen alignments, all double edged.

   Bench state is per session and never saved: it is something you sit down and
   play, not something that ticks while you are away. */
CK.Mini = (function () {
  "use strict";
  var Game = CK.Game;

  /* ---------- the bench --------------------------------------------------- */
  var CELLS = 8;

  var Bench = {
    running: false,
    t: 0,
    cool: 0,
    cells: [],
    lastVent: -1,

    reset: function () {
      Bench.cells = [];
      for (var i = 0; i < CELLS; i++) { Bench.cells.push(0); }
      Bench.t = 0;
      Bench.lastVent = -1;
    },
    start: function () {
      if (Bench.running) { return; }
      Bench.reset();
      Bench.running = true;
      Game.state.mini.ocRuns = (Game.state.mini.ocRuns || 0) + 1;
      Game.emit("bench", "start");
    },
    /* Heat arrives faster the longer you last. The curve is deliberately
       gentle for the first half minute and then unfair, so a run has a shape:
       comfortable, tight, then a decision about whether to stop. */
    rate: function () { return 0.09 + Bench.t * 0.011; },
    /* what the current run is worth if banked now */
    payout: function () { return Math.min(6, 1 + Bench.t / 42); },
    /* Venting clears the segment and takes a third off each neighbour, so
       where you tap matters and not only how fast. */
    vent: function (i) {
      if (!Bench.running || Bench.cool > 0) { return false; }
      if (i < 0 || i >= CELLS) { return false; }
      Bench.cells[i] = 0;
      var l = (i + CELLS - 1) % CELLS, r = (i + 1) % CELLS;
      Bench.cells[l] *= 0.65;
      Bench.cells[r] *= 0.65;
      Bench.lastVent = i;
      Bench.cool = 0.17;
      Game.emit("bench", "vent");
      return true;
    },
    /* Take the multiplier and stop. The whole game is knowing when. */
    bank: function () {
      if (!Bench.running) { return null; }
      var mult = Bench.payout(), held = Bench.t;
      Bench.running = false;
      var m = Game.state.mini;
      if (held > (m.ocBest || 0)) { m.ocBest = held; }
      m.ocBank = (m.ocBank || 0) + 1;
      Game.addBuff({ id: "bench", name: "Bench run", dur: 300, buff: { cps: mult } });
      Game.checkAch(); Game.saveSoon();
      Game.emit("bench", "bank");
      return { mult: mult, held: held };
    },
    trip: function () {
      Bench.running = false;
      var m = Game.state.mini;
      m.ocTrips = (m.ocTrips || 0) + 1;
      if (Bench.t > (m.ocBest || 0)) { m.ocBest = Bench.t; }
      Game.checkAch(); Game.saveSoon();
      Game.emit("bench", "trip");
    },
    tick: function (dt) {
      if (Bench.cool > 0) { Bench.cool -= dt; }
      if (!Bench.running) { return; }
      Bench.t += dt;
      var add = Bench.rate() * dt;
      /* two hotspots at a time, so there is always somewhere else to look */
      var a = Math.floor(Math.random() * CELLS);
      var b = (a + 1 + Math.floor(Math.random() * (CELLS - 1))) % CELLS;
      Bench.cells[a] += add * 0.65;
      Bench.cells[b] += add * 0.35;
      for (var i = 0; i < CELLS; i++) {
        if (Bench.cells[i] >= 1) { Bench.cells[i] = 1; Bench.trip(); return; }
      }
    },
    hottest: function () {
      var h = 0;
      for (var i = 0; i < CELLS; i++) { if (Bench.cells[i] > h) { h = Bench.cells[i]; } }
      return h;
    },
    CELLS: CELLS
  };

  /* ---------- the market -------------------------------------------------- */
  var SYM = [
    { id: "CUR", name: "Cursor futures", vol: 0.055, mean: 60 },
    { id: "SWI", name: "Switch contracts", vol: 0.04, mean: 80 },
    { id: "BOT", name: "Botnet leases", vol: 0.09, mean: 45 },
    { id: "DTC", name: "Datacentre capacity", vol: 0.03, mean: 120 },
    { id: "ORB", name: "Orbital slots", vol: 0.07, mean: 150 },
    { id: "ANT", name: "Antimatter, spot", vol: 0.12, mean: 90 }
  ];
  var RUMOUR = [
    "shipment delayed", "capacity oversubscribed", "regulator interested",
    "supply glut reported", "a rival is buying", "a rival is selling",
    "contract renegotiated", "insurers withdrawing", "new entrant announced",
    "quarter came in light"
  ];
  var hist = [];

  var Market = {
    SYM: SYM,
    rumour: null,
    acc: 0,
    ensure: function () {
      var m = Game.state.mini, i;
      if (!Array.isArray(m.mkPrice) || m.mkPrice.length !== SYM.length) {
        m.mkPrice = SYM.map(function (s) { return s.mean; });
      }
      if (!Array.isArray(m.mkOwn) || m.mkOwn.length !== SYM.length) {
        m.mkOwn = SYM.map(function () { return null; });
      }
      if (hist.length !== SYM.length) {
        /* seeded by walking backwards from the live price: history is not
           saved, and a flat line is the one thing a chart must never be */
        hist = SYM.map(function (s, j) {
          var a = [m.mkPrice[j]], p = m.mkPrice[j];
          for (i = 0; i < 47; i++) {
            p = p / (1 + (Math.random() - 0.5) * 2 * s.vol);
            p = Math.max(4, Math.min(600, p));
            a.unshift(p);
          }
          return a;
        });
      }
    },
    hist: function (i) { return hist[i] || []; },
    tick: function (dt) {
      Market.ensure();
      Market.acc += dt;
      if (Market.acc < 3) { return; }
      Market.acc = 0;
      var m = Game.state.mini, i;

      if (Market.rumour) {
        Market.rumour.left--;
        if (Market.rumour.left <= 0) {
          var r = Market.rumour;
          Market.rumour = null;
          /* a rumour is right seven times in ten, which is enough to trade on
             and not enough to trust */
          var real = Math.random() < 0.7 ? r.dir : -r.dir;
          m.mkPrice[r.sym] = Math.max(4, Math.min(600,
            m.mkPrice[r.sym] * (1 + real * (0.18 + Math.random() * 0.3))));
          Game.emit("market", "resolved");
        }
      } else if (Math.random() < 0.09) {
        Market.rumour = {
          sym: Math.floor(Math.random() * SYM.length),
          dir: Math.random() < 0.5 ? 1 : -1,
          text: RUMOUR[Math.floor(Math.random() * RUMOUR.length)],
          left: 3 + Math.floor(Math.random() * 3)
        };
        Game.emit("market", "rumour");
      }

      for (i = 0; i < SYM.length; i++) {
        var s = SYM[i], p = m.mkPrice[i];
        var pull = (s.mean - p) / s.mean * 0.06;
        var shock = (Math.random() - 0.5) * 2 * s.vol;
        p = p * (1 + pull + shock);
        m.mkPrice[i] = Math.max(4, Math.min(600, p));
        hist[i].push(m.mkPrice[i]);
        if (hist[i].length > 48) { hist[i].shift(); }
      }
      Game.emit("market");
      Game.saveSoon();
    },
    /* one unit is a minute of current production, so the market stays
       relevant at every scale without being denominated in anything new */
    unit: function () { return Math.max(1000, Game.M.cps * 60); },
    cost: function (i, units) {
      Market.ensure();
      return Game.state.mini.mkPrice[i] / 100 * Market.unit() * (units || 1);
    },
    open: function (i, units, short) {
      Market.ensure();
      var m = Game.state.mini, st = Game.state;
      if (m.mkOwn[i]) { return false; }
      units = Math.max(1, Math.floor(units || 1));
      var cost = Market.cost(i, units);
      if (st.clicks < cost) { return false; }
      st.clicks -= cost;
      m.mkOwn[i] = { paid: cost, at: m.mkPrice[i], units: units, short: short ? 1 : 0 };
      Game.saveSoon(); Game.emit("market");
      return true;
    },
    /* A long returns what the price did. A short returns the mirror of it, so
       a halving doubles you and a doubling wipes you out. */
    value: function (i) {
      Market.ensure();
      var m = Game.state.mini, pos = m.mkOwn[i];
      if (!pos) { return 0; }
      var ratio = m.mkPrice[i] / pos.at;
      return pos.short ? pos.paid * Math.max(0, 2 - ratio) : pos.paid * ratio;
    },
    close: function (i) {
      Market.ensure();
      var m = Game.state.mini, st = Game.state, pos = m.mkOwn[i];
      if (!pos) { return false; }
      var value = Market.value(i), profit = value - pos.paid;
      st.clicks += value;
      if (profit > 0) {
        m.mkWins = (m.mkWins || 0) + 1;
        m.mkProfit = (m.mkProfit || 0) + profit;
        if (pos.short) { m.mkShort = (m.mkShort || 0) + 1; }
        if (!pos.short && pos.at < 20 && m.mkPrice[i] > 100) { m.mkDip = 1; }
      } else if (value < pos.paid * 0.4) {
        m.mkBust = (m.mkBust || 0) + 1;
      }
      m.mkOwn[i] = null;
      Game.checkAch(); Game.saveSoon(); Game.emit("market");
      return { value: value, profit: profit };
    }
  };

  /* ---------- the sky ----------------------------------------------------- */
  var Sky = {
    ALIGN: CK.ALIGN,
    cooldown: 0,
    swapCost: function () { return Game.state.clicks * 0.05; },
    canSwap: function () { return Sky.cooldown <= 0; },
    tick: function (dt) { if (Sky.cooldown > 0) { Sky.cooldown -= dt; } },
    set: function (slot, alignId) {
      var m = Game.state.mini;
      if (!Sky.canSwap()) { return false; }
      if (slot < 0 || slot > 2) { return false; }
      if (alignId && m.cnSlots.indexOf(alignId) >= 0) { return false; }
      var cost = Sky.swapCost();
      if (m.cnSlots[slot] || alignId) {
        if (Game.state.clicks < cost) { return false; }
        Game.state.clicks -= cost;
        Sky.cooldown = 90;
      }
      m.cnSlots[slot] = alignId || null;
      if (alignId) { m.cnSeen[alignId] = 1; }
      Game.recompute(); Game.checkAch(); Game.saveSoon();
      Game.emit("sky");
      return true;
    }
  };

  function tick(dt) {
    var f = Game.M.flags;
    Bench.tick(dt);
    if (f.market) { Market.tick(dt); }
    if (f.constel) { Sky.tick(dt); }
  }

  Bench.reset();
  return { Bench: Bench, Market: Market, Sky: Sky, tick: tick };
})();
