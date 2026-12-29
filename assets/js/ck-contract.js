/* Contracts: three standing jobs, no timers.

   An idle game without short goals is a spreadsheet you water. Contracts give
   the next twenty minutes a shape: a thing to aim at, a reason to open the
   bench, a reason to buy the rung you have been ignoring. There is no clock on
   them because a clock turns a goal into a chore, and this is a game somebody
   plays with one hand on a bus.

   Targets are read from live counters and compared against a baseline taken
   when the contract was written, so nothing has to be tracked incrementally. */
CK.Contract = (function () {
  "use strict";
  var Game = CK.Game;
  var SLOTS = 3;

  function owned(id) { return Game.ownedOf(id); }

  /* value(s) reads the current number; a contract is done when it has risen
     by `need` since the contract was written. `abs` targets read the number
     directly instead of the change in it. */
  var TEMPLATES = [
    {
      id: "own", weight: 30,
      pick: function () {
        var live = [];
        CK.GEN.forEach(function (g, i) { if (owned(g.id) >= 3) { live.push(i); } });
        if (!live.length) { return null; }
        var gi = live[Math.floor(Math.random() * live.length)];
        var have = owned(CK.GEN[gi].id);
        return { gen: gi, need: Math.max(8, Math.ceil(have * (0.25 + Math.random() * 0.35))) };
      },
      value: function (s, c) { return owned(CK.GEN[c.gen].id); },
      text: function (c) {
        return "Add " + c.need + " " + (c.need === 1 ? CK.GEN[c.gen].name.toLowerCase()
                                                     : CK.GEN[c.gen].plural);
      }
    },
    {
      id: "bank", weight: 22,
      pick: function () {
        var per = Math.max(20, Game.M.cps);
        return { need: Math.ceil(per * (90 + Math.random() * 240)) };
      },
      value: function (s) { return s.allTime; },
      text: function (c) { return "Bank " + Game.fmt(c.need) + " clicks"; }
    },
    {
      id: "hand", weight: 16,
      pick: function () { return { need: 80 + Math.floor(Math.random() * 5) * 60 }; },
      value: function (s) { return s.handClicks; },
      text: function (c) { return "Click " + c.need + " times by hand"; }
    },
    {
      id: "sync", weight: 14,
      pick: function () { return { need: 25 + Math.floor(Math.random() * 6) * 15 }; },
      value: function (s) { return s.syncs; },
      text: function (c) { return "Land " + c.need + " clicks on the beat"; }
    },
    {
      id: "surge", weight: 12,
      pick: function () { return { need: 2 + Math.floor(Math.random() * 3) }; },
      value: function (s) { return s.surgesClicked; },
      text: function (c) { return "Catch " + c.need + " surges"; }
    },
    {
      id: "ups", weight: 12,
      pick: function () { return { need: 3 + Math.floor(Math.random() * 5) }; },
      value: function (s) { return s.upCount; },
      text: function (c) { return "Buy " + c.need + " upgrades"; }
    },
    {
      id: "route", weight: 16, needs: "route",
      pick: function () { return { need: 1 + Math.floor(Math.random() * 3) }; },
      value: function (s) { return s.mini.routes || 0; },
      text: function (c) { return "Solve " + c.need + " routing " + (c.need === 1 ? "board" : "boards"); }
    },
    {
      id: "bench", weight: 14, needs: "bench",
      pick: function () { return { need: 1 + Math.floor(Math.random() * 2) }; },
      value: function (s) { return s.mini.ocBank || 0; },
      text: function (c) { return "Bank " + c.need + " bench " + (c.need === 1 ? "run" : "runs"); }
    },
    {
      id: "market", weight: 12, needs: "market",
      pick: function () { return { need: 1 + Math.floor(Math.random() * 3) }; },
      value: function (s) { return s.mini.mkWins || 0; },
      text: function (c) { return "Close " + c.need + " trades in profit"; }
    },
    {
      id: "supply", weight: 18,
      pick: function () {
        var worst = -1, lowest = 1;
        CK.GEN.forEach(function (g, i) {
          if (owned(g.id) > 0 && Game.M.eff[i] < lowest) { lowest = Game.M.eff[i]; worst = i; }
        });
        if (worst < 0 || lowest > 0.92) { return null; }
        return { gen: worst, abs: 1, need: 100 };
      },
      value: function (s, c) { return Math.round(Game.M.eff[c.gen] * 100); },
      text: function (c) { return "Get " + CK.GEN[c.gen].plural + " running at full supply"; }
    }
  ];

  var BY_ID = {};
  TEMPLATES.forEach(function (t) { BY_ID[t.id] = t; });

  function unlocked(t) {
    if (!t.needs) { return true; }
    var f = Game.M.flags;
    if (t.needs === "route") { return !!f.route; }
    if (t.needs === "bench") { return !!f.overclock; }
    if (t.needs === "market") { return !!f.market; }
    return true;
  }

  /* Rewards scale with how long the job should take rather than with what it
     is, so a big generator order and a long bank pay similarly. */
  function reward() {
    var r = Math.random(), s = Game.state;
    if (r < 0.42) {
      return { kind: "buff", mult: 2 + Math.floor(Math.random() * 3), dur: 180 };
    }
    if (r < 0.82) {
      return { kind: "clicks", secs: 240 + Math.floor(Math.random() * 6) * 60 };
    }
    if (s.ascensions > 0 && r < 0.94) {
      return { kind: "shard", n: 1 };
    }
    return { kind: "route", n: 1 };
  }

  function roll() {
    var pool = TEMPLATES.filter(unlocked);
    var total = 0, i;
    for (i = 0; i < pool.length; i++) { total += pool[i].weight; }
    for (var tries = 0; tries < 12; tries++) {
      var r = Math.random() * total, t = pool[0];
      for (i = 0; i < pool.length; i++) {
        r -= pool[i].weight;
        if (r <= 0) { t = pool[i]; break; }
      }
      var made = t.pick();
      if (!made) { continue; }
      var c = { t: t.id, gen: made.gen === undefined ? null : made.gen,
                need: made.need, abs: made.abs ? 1 : 0, reward: reward() };
      c.base = c.abs ? 0 : t.value(Game.snap(), c);
      return c;
    }
    return null;
  }

  function ensure() {
    var list = Game.state.contracts;
    if (!Array.isArray(list)) { list = Game.state.contracts = []; }
    var changed = false;
    while (list.length < SLOTS) {
      var c = roll();
      if (!c) { break; }
      list.push(c);
      changed = true;
    }
    /* a contract for a system you have since ascended past is dead weight */
    for (var i = list.length - 1; i >= 0; i--) {
      var t = BY_ID[list[i].t];
      if (!t || !unlocked(t) || (t.id === "own" && list[i].gen === null)) {
        list.splice(i, 1);
        changed = true;
      }
    }
    if (changed) { Game.saveSoon(); }
    return list;
  }

  function progress(c) {
    var t = BY_ID[c.t];
    if (!t) { return 0; }
    var now = t.value(Game.snap(), c);
    var got = c.abs ? now : now - c.base;
    return Math.max(0, Math.min(1, got / c.need));
  }

  function done(c) { return progress(c) >= 1; }

  function text(c) {
    var t = BY_ID[c.t];
    return t ? t.text(c) : "";
  }

  function rewardText(c) {
    var r = c.reward;
    if (r.kind === "buff") { return "Production x" + r.mult + " for three minutes"; }
    if (r.kind === "clicks") { return Game.time(r.secs) + " of production, banked"; }
    if (r.kind === "shard") { return r.n + " shard"; }
    return "A free routing board, solved";
  }

  function claim(index) {
    var list = ensure(), c = list[index];
    if (!c || !done(c)) { return null; }
    var r = c.reward, got = null;
    if (r.kind === "buff") {
      Game.addBuff({ id: "contract", name: "Contract", dur: r.dur, buff: { cps: r.mult } });
      got = "Production x" + r.mult;
    } else if (r.kind === "clicks") {
      var lump = Game.M.cps * r.secs;
      Game.bank(lump);
      got = "+" + Game.fmt(lump);
    } else if (r.kind === "shard") {
      Game.state.shards += r.n;
      got = "+" + r.n + " shard";
    } else {
      Game.state.mini.routes++;
      Game.state.mini.routeRun++;
      Game.recompute();
      got = "A board solved for you";
    }
    Game.state.contractsDone++;
    list.splice(index, 1);
    ensure();
    Game.checkAch(); Game.save();
    Game.emit("contract", { kind: "done", got: got });
    return got;
  }

  function rerollCost() { return Game.state.clicks * 0.03; }

  function reroll(index) {
    var list = ensure();
    if (!list[index]) { return false; }
    var cost = rerollCost();
    if (Game.state.clicks < cost) { return false; }
    Game.state.clicks -= cost;
    list.splice(index, 1);
    ensure();
    Game.saveSoon();
    Game.emit("contract", { kind: "reroll" });
    return true;
  }

  return { ensure: ensure, progress: progress, done: done, text: text,
           rewardText: rewardText, claim: claim, reroll: reroll,
           rerollCost: rerollCost, SLOTS: SLOTS };
})();
