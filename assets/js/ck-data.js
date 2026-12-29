/* Clicker: everything buyable, everything earnable.
   Depends on ck-gen.js. Produces four flat lists that ck-core.js and ck-ui.js
   read and never mutate: CK.UP, CK.ACH, CK.LATTICE, CK.SURGE, plus CK.NEWS.

   Effects are data, not functions, so a number can be explained back to the
   player rather than only computed. Unlock conditions are functions: they are
   evaluated, never saved. */
(function () {
  "use strict";
  var G = CK.GEN, AT = CK.TIER_AT, TC = CK.TIER_COST;

  /* Small shared glyph set for upgrades that aren't tied to one generator. */
  var GLYPH = {
    /* the hand is Lucide's (lucide.dev, ISC licence) */
    hand: ["M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2", "M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2",
           "M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8",
           "M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"],
    mouse: ["M12 2.8 a6 6 0 0 1 6 6 v6.4 a6 6 0 0 1 -12 0 V8.8 a6 6 0 0 1 6 -6 z",
            "M12 6.5 v3.4"],
    chain: ["M9.6 14.4 a3.4 3.4 0 0 1 0 -4.8 l2.4 -2.4 a3.4 3.4 0 0 1 4.8 4.8 l-1 1",
            "M14.4 9.6 a3.4 3.4 0 0 1 0 4.8 l-2.4 2.4 a3.4 3.4 0 0 1 -4.8 -4.8 l1 -1"],
    wave: ["M2.5 12 q2.4 -7 4.8 0 t4.8 0 t4.8 0 t4.6 0"],
    spark: ["M13.4 2.5 L5.5 13.4 h5.2 l-1.6 8.1 L17.6 10.6 h-5.4 z"],
    link: ["M12 4.4 v6", "M12 13.6 v6", "M8.4 12 h-6", "M21.6 12 h-6",
           "M12 12 m-2 0 a2 2 0 1 0 4 0 a2 2 0 1 0 -4 0"],
    node: ["M12 12 m-7.5 0 a7.5 7.5 0 1 0 15 0 a7.5 7.5 0 1 0 -15 0",
           "M12 12 m-2.4 0 a2.4 2.4 0 1 0 4.8 0 a2.4 2.4 0 1 0 -4.8 0"],
    clock: ["M12 12 m-8.5 0 a8.5 8.5 0 1 0 17 0 a8.5 8.5 0 1 0 -17 0", "M12 6.6 V12 l3.8 2.2"],
    shard: ["M12 2.4 L20 12 L12 21.6 L4 12 Z", "M12 2.4 V21.6"],
    eye: ["M2.6 12 q4.7 -6.4 9.4 -6.4 T21.4 12 q-4.7 6.4 -9.4 6.4 T2.6 12",
          "M12 12 m-2.6 0 a2.6 2.6 0 1 0 5.2 0 a2.6 2.6 0 1 0 -5.2 0"],
    cog: ["M12 12 m-3 0 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0",
          "M12 2.8 v3", "M12 18.2 v3", "M21.2 12 h-3", "M5.8 12 h-3",
          "M18.5 5.5 l-2.1 2.1", "M7.6 16.4 l-2.1 2.1", "M18.5 18.5 l-2.1 -2.1",
          "M7.6 7.6 l-2.1 -2.1"]
  };
  CK.GLYPH = GLYPH;

  /* ---------- upgrades ----------------------------------------------------
     kind decides where it is filed in the store and how ck-core folds it in.
     fx keys, all optional:
       genMult  {gen, x}        that generator's output x x
       synergy  {to, from, pct} `to` gains pct of its base per `from` owned
       clickMult x              hand clicks x x
       fingers  n               +n per click for each non-cursor generator owned
       cpsClick pct             each click also banks pct of one second of cps
       chain    {cap,step,win}  the combo mechanic
       reso     k               global x (1 + resonance * k)
       allMult  x               global x x
       surge    {freq,dur,pow}  surge frequency / duration / payout
       flag     name            unlocks a system                              */
  var UP = [];
  function up(o) { UP.push(o); return o; }

  /* tier upgrades: 12 per generator, each doubling it */
  G.forEach(function (g, gi) {
    g.tiers.forEach(function (name, t) {
      up({
        id: g.id + ".t" + t, name: name, kind: "tier", gen: gi, tier: t,
        cost: g.cost * TC[t],
        desc: g.name + " output doubled.",
        note: g.plural.charAt(0).toUpperCase() + g.plural.slice(1) + " are twice as productive.",
        glyph: g.glyph, ring: t,
        fx: { genMult: { gen: gi, x: 2 } },
        req: function (s) { return (s.owned[g.id] || 0) >= AT[t]; }
      });
    });
  });

  /* the hand: flat doublers on manual clicking */
  ["Two fingers", "The whole hand", "Both hands", "Wrist, not finger", "The elbow",
   "The shoulder", "The whole arm", "Posture", "Your body weight", "The chair",
   "The floor", "The building"].forEach(function (name, i) {
    up({
      id: "hand." + i, name: name, kind: "click", cost: 500 * Math.pow(9, i),
      desc: "Clicking is twice as strong.", glyph: GLYPH.hand,
      fx: { clickMult: 2 },
      req: function (s) { return s.handClicks >= 15 * Math.pow(2.4, i); }
    });
  });

  /* the fingers line: clicks scale with how much machinery is watching */
  [["Thousand fingers", 1e5, 0.1], ["Million fingers", 1e7, 0.5],
   ["Billion fingers", 1e10, 5], ["Trillion fingers", 1e13, 50],
   ["Quadrillion fingers", 1e16, 500], ["Quintillion fingers", 1e19, 5000],
   ["Sextillion fingers", 1e22, 50000], ["Septillion fingers", 1e25, 5e5]
  ].forEach(function (r, i) {
    up({
      id: "finger." + i, name: r[0], kind: "click", cost: r[1],
      desc: "+" + r[2] + " per click for every generator you own that isn't a cursor.",
      glyph: GLYPH.hand,
      fx: { fingers: r[2] },
      req: function (s) { return (s.owned.cursor || 0) >= 10 + i * 15; }
    });
  });

  /* pointing devices: clicks start borrowing from the passive rate */
  [["Ball mouse", 5e4], ["Optical mouse", 5e6], ["Laser mouse", 5e8],
   ["Trackball", 5e10], ["Tablet and pen", 5e12], ["Eye tracker", 5e14],
   ["Neural cuff", 5e16], ["Intent capture", 5e18]].forEach(function (r, i) {
    up({
      id: "mouse." + i, name: r[0], kind: "click", cost: r[1],
      desc: "Each click also banks 1% of one second of production.",
      glyph: GLYPH.mouse,
      fx: { cpsClick: 0.01 },
      req: function (s) { return s.allTime >= r[1] / 12; }
    });
  });

  /* the chain: this game's own mechanic, so it gets its own upgrade line */
  [["Rhythm", 3e3, { cap: 3 }, "Chains hold three more clicks."],
   ["Cadence", 4e4, { step: 0.04 }, "Each link in a chain is worth more."],
   ["Muscle memory", 6e5, { win: 220 }, "You have longer between clicks before a chain drops."],
   ["Metronome", 9e6, { cap: 4 }, "Chains hold four more clicks."],
   ["Syncopation", 2e8, { step: 0.05 }, "Each link in a chain is worth more."],
   ["Flow state", 5e9, { win: 260 }, "You have longer between clicks before a chain drops."],
   ["Perfect pitch", 8e10, { cap: 6 }, "Chains hold six more clicks."],
   ["The long take", 4e12, { step: 0.07 }, "Each link in a chain is worth more."],
   ["Second wind", 2e14, { cap: 8, win: 200 }, "Longer chains, and longer to hold them."],
   ["Unbroken", 6e16, { step: 0.10, cap: 10 }, "The chain barely ends."]
  ].forEach(function (r, i) {
    up({
      id: "chain." + i, name: r[0], kind: "click", cost: r[1],
      desc: r[3], glyph: GLYPH.chain, fx: { chain: r[2] },
      req: function (s) { return s.bestChain >= 5 + i * 3; }
    });
  });

  /* the pulse: a steady beat under the game, and what it pays to land on it */
  [["Count it in", 2e4, { window: 0.02 }, "The beat is more forgiving."],
   ["Downbeat", 5e5, { bonus: 0.5 }, "On-beat clicks are worth more."],
   ["Conductor", 2e7, { window: 0.02 }, "The beat is more forgiving still."],
   ["Backbeat", 4e9, { bonus: 1 }, "On-beat clicks are worth much more."],
   ["Time signature", 8e11, { window: 0.03 }, "A wide beat, generously judged."],
   ["Perfect time", 5e14, { bonus: 2 }, "On-beat clicks are worth an absurd amount."]
  ].forEach(function (r, i) {
    up({
      id: "pulse." + i, name: r[0], kind: "click", cost: r[1],
      desc: r[3], glyph: GLYPH.clock, fx: { beat: r[2] },
      req: function (s) { return s.syncs >= 10 + i * 40; }
    });
  });

  /* supply: the feed ratio is the game's central constraint, so loosening it
     is the game's most valuable line of upgrades */
  [["Just in time", 5e5, { feed: 0.92 }, "Machines need 8% less feeding."],
   ["Buffer stock", 8e6, { feedFloor: 0.08 }, "An unfed machine still manages a little more."],
   ["Second supplier", 2e8, { feed: 0.92 }, "Machines need 8% less feeding."],
   ["Standard gauge", 6e9, { feedFloor: 0.08 }, "An unfed machine still manages a little more."],
   ["Vertical supply", 3e11, { feed: 0.88 }, "Machines need 12% less feeding."],
   ["The warehouse", 9e13, { feedFloor: 0.12 }, "An unfed machine manages a lot more."],
   ["One long line", 5e16, { feed: 0.85 }, "Machines need 15% less feeding."],
   ["Nothing waits", 2e19, { feed: 0.85, feedFloor: 0.1 }, "Feeding is barely a constraint."]
  ].forEach(function (r, i) {
    up({
      id: "supply." + i, name: r[0], kind: "supply", cost: r[1],
      desc: r[3], glyph: GLYPH.link, fx: r[2],
      req: function (s) { return s.genCount >= 25 + i * 45; }
    });
  });

  /* resonance: achievements are a currency in themselves */
  [["Word of mouth", 9e6, 0.05], ["A forum thread", 9e8, 0.06],
   ["A subreddit", 9e10, 0.07], ["The front page", 9e12, 0.08],
   ["A news segment", 9e14, 0.09], ["A documentary", 9e16, 0.10],
   ["A course module", 9e18, 0.11], ["A public holiday", 9e20, 0.12],
   ["A cult", 9e22, 0.13], ["A religion", 9e24, 0.14],
   ["A law of the land", 9e26, 0.15], ["A constant of nature", 9e28, 0.16]
  ].forEach(function (r, i) {
    up({
      id: "reso." + i, name: r[0], kind: "reso", cost: r[1],
      desc: "Production x (1 + resonance x " + r[2] + "). Resonance is your award count, over twenty-five.",
      glyph: GLYPH.wave, fx: { reso: r[2] },
      req: function (s) { return s.achCount >= 8 + i * 12; }
    });
  });

  /* synergies, both directions per adjacent pair. The cheap machine gains a
     lot per unit of the rare one; the rare one gains a sliver per common unit. */
  for (var i = 0; i < G.length - 1; i++) {
    (function (a, b) {
      var lo = G[a], hi = G[b];
      up({
        id: "syn." + lo.id + "." + hi.id, name: lo.name + " x " + hi.name,
        kind: "synergy", cost: lo.cost * 20 + hi.cost * 5,
        desc: lo.name + " gains 5% of its base output for every " + hi.name.toLowerCase() + " you own.",
        glyph: GLYPH.link, fx: { synergy: { to: a, from: b, pct: 0.05 } },
        req: function (s) { return (s.owned[lo.id] || 0) >= 15 && (s.owned[hi.id] || 0) >= 15; }
      });
      up({
        id: "syn." + hi.id + "." + lo.id, name: hi.name + " x " + lo.name,
        kind: "synergy", cost: lo.cost * 20 + hi.cost * 5,
        desc: hi.name + " gains 0.1% of its base output for every " + lo.plural.replace(/s$/, "") + " you own.",
        glyph: GLYPH.link, fx: { synergy: { to: b, from: a, pct: 0.001 } },
        req: function (s) { return (s.owned[lo.id] || 0) >= 15 && (s.owned[hi.id] || 0) >= 15; }
      });
    })(i, i + 1);
  }

  /* surges */
  [["Watched pot", 7e5, { freq: 0.85 }, "Surges arrive noticeably sooner."],
   ["Peripheral vision", 4e7, { dur: 1.4 }, "Surges linger 40% longer before they leave."],
   ["Quick hands", 9e8, { pow: 1.5 }, "Surge effects are half again as strong."],
   ["Standing wave", 6e10, { freq: 0.85 }, "Surges arrive noticeably sooner."],
   ["Long exposure", 3e12, { dur: 1.4 }, "Surges linger 40% longer before they leave."],
   ["Constructive interference", 8e13, { pow: 1.6 }, "Surge effects are much stronger."],
   ["Second sight", 5e15, { freq: 0.8 }, "Surges arrive sooner still."],
   ["Held breath", 2e17, { dur: 1.5 }, "Surges linger half again as long."],
   ["Resonant cascade", 9e18, { pow: 1.8 }, "Surge effects are far stronger."],
   ["The pattern", 4e21, { freq: 0.8, dur: 1.3, pow: 1.5 }, "Everything about surges improves."]
  ].forEach(function (r, i) {
    up({
      id: "surge." + i, name: r[0], kind: "surge", cost: r[1],
      desc: r[3], glyph: GLYPH.spark, fx: { surge: r[2] },
      req: function (s) { return s.surgesClicked >= 2 + i * 4; }
    });
  });

  /* one-off systems, each unlocking something rather than scaling something */
  up({ id: "sys.defuse", name: "Grounding strap", kind: "system", cost: 5e9,
    desc: "A bad surge can now be defused: click it three times before it lands and it pays out instead.",
    glyph: GLYPH.spark, fx: { flag: "defuse" },
    req: function (s) { return s.surgesClicked >= 12; } });
  up({ id: "sys.bulk", name: "Purchase order", kind: "system", cost: 2e6,
    desc: "Buy and sell generators ten and a hundred at a time.",
    glyph: GLYPH.cog, fx: { flag: "bulk" },
    req: function (s) { return s.upCount >= 12; } });
  up({ id: "sys.ledger", name: "The ledger", kind: "system", cost: 5e7,
    desc: "Every generator shows what share of your production it is actually carrying.",
    glyph: GLYPH.eye, fx: { flag: "ledger" },
    req: function (s) { return s.upCount >= 24; } });
  up({ id: "sys.jobs", name: "The job board", kind: "system", cost: 250,
    desc: "Three standing contracts, no clock on them. Finish one and another goes up.",
    glyph: GLYPH.eye, fx: { flag: "jobs" },
    req: function (s) { return s.genCount >= 5; } });
  up({ id: "sys.route", name: "Patch panel", kind: "system", cost: 4e5,
    desc: "Unlocks routing: turn the pipes until every terminal is fed. Each board solved " +
          "raises production for the rest of the run.",
    glyph: GLYPH.link, fx: { flag: "route" },
    req: function (s) { return (s.owned.switches || 0) >= 8; } });
  up({ id: "sys.overclock", name: "Thermal headroom", kind: "system", cost: 4e8,
    desc: "Unlocks the bench: vent heat around a ring for as long as your nerve holds, " +
          "then take the multiplier before it trips.",
    glyph: GLYPH.cog, fx: { flag: "overclock" },
    req: function (s) { return (s.owned.rack || 0) >= 10; } });
  up({ id: "sys.market", name: "Trading desk", kind: "system", cost: 8e10,
    desc: "Unlocks the market: six click futures, drifting in price, yours to trade.",
    glyph: GLYPH.cog, fx: { flag: "market" },
    req: function (s) { return (s.owned.dc || 0) >= 10; } });
  up({ id: "sys.constel", name: "Star charts", kind: "system", cost: 6e13,
    desc: "Unlocks the constellation: three slots, fifteen alignments, each with a real cost.",
    glyph: GLYPH.node, fx: { flag: "constel" },
    req: function (s) { return (s.owned.orbit || 0) >= 10; } });

  /* late global multipliers, so the last hour of a run still has purchases */
  [["Compound interest", 1e15, 1.5], ["Economies of scale", 1e18, 1.5],
   ["Vertical integration", 1e21, 2], ["Regulatory capture", 1e24, 2],
   ["The whole industry", 1e27, 2.5], ["The whole economy", 1e30, 3]
  ].forEach(function (r, i) {
    up({
      id: "glob." + i, name: r[0], kind: "system", cost: r[1],
      desc: "All production x" + r[2] + ".", glyph: GLYPH.cog,
      fx: { allMult: r[2] },
      req: function (s) { return s.allTime >= r[1] / 4; }
    });
  });

  CK.UP = UP;
  CK.UP_BY_ID = {};
  UP.forEach(function (u) { CK.UP_BY_ID[u.id] = u; });

  /* ---------- achievements ------------------------------------------------
     check(s) reads the derived snapshot ck-core hands it, never raw state, so
     an achievement can depend on cps or resonance without knowing the maths. */
  var ACH = [];
  function ach(o) { ACH.push(o); return o; }

  G.forEach(function (g, gi) {
    g.ach.forEach(function (name, i) {
      var n = CK.GEN_ACH_AT[i];
      ach({
        id: "own." + g.id + "." + i, name: name, kind: "gen", gen: gi,
        desc: "Own " + n + " " + (n === 1 ? g.name.toLowerCase() : g.plural) + ".",
        glyph: g.glyph, ring: i,
        check: function (s) { return (s.owned[g.id] || 0) >= n; }
      });
    });
  });

  var BANK = [
    [1e3, "Petty cash"], [1e5, "Float"], [1e7, "Working capital"], [1e9, "Reserves"],
    [1e12, "Sovereign wealth"], [1e15, "Off the charts"], [1e18, "Off the axis"],
    [1e21, "Off the paper"], [1e24, "Off the desk"], [1e27, "Off the planet"],
    [1e30, "Notation problem"], [1e33, "Rounding error, upward"],
    [1e36, "Beyond audit"], [1e40, "Beyond arithmetic"], [1e45, "Beyond"]
  ];
  BANK.forEach(function (r, i) {
    ach({ id: "bank." + i, name: r[1], kind: "stat", glyph: GLYPH.shard,
      desc: "Bank " + CK.fmtStatic(r[0]) + " clicks in one ascension.",
      check: function (s) { return s.earned >= r[0]; } });
  });

  var HAND = [[100, "Warmed up"], [1e3, "Blistered"], [1e4, "Repetitive"],
    [5e4, "Strain injury"], [2e5, "Diagnosed"], [1e6, "A million, by hand"],
    [5e6, "Ignoring advice"], [2e7, "Beyond advice"], [1e8, "The hand knows"],
    [5e8, "The hand decides"]];
  HAND.forEach(function (r, i) {
    ach({ id: "hand." + i, name: r[1], kind: "stat", glyph: GLYPH.hand,
      desc: "Click " + CK.fmtStatic(r[0]) + " times by hand.",
      check: function (s) { return s.handClicks >= r[0]; } });
  });

  var RATE = [[10, "Ticking over"], [1e3, "Idling"], [1e5, "Cruising"], [1e7, "Industrial"],
    [1e9, "National grid"], [1e11, "Planetary"], [1e13, "Stellar"], [1e15, "Galactic"],
    [1e18, "Local group"], [1e21, "Observable"]];
  RATE.forEach(function (r, i) {
    ach({ id: "rate." + i, name: r[1], kind: "stat", glyph: GLYPH.wave,
      desc: "Reach " + CK.fmtStatic(r[0]) + " clicks a second.",
      check: function (s) { return s.cps >= r[0]; } });
  });

  var ASC = [[1, "Start again"], [2, "Again again"], [5, "A habit"], [10, "A practice"],
    [25, "A discipline"], [50, "A vocation"], [100, "A life's work"], [200, "Ascended"]];
  ASC.forEach(function (r, i) {
    ach({ id: "asc." + i, name: r[1], kind: "stat", glyph: GLYPH.shard,
      desc: "Ascend " + r[0] + (r[0] === 1 ? " time." : " times."),
      check: function (s) { return s.ascensions >= r[0]; } });
  });

  var SUR = [[1, "Caught one"], [10, "Watching for them"], [50, "Reflexes"],
    [200, "Never misses"], [500, "Precognitive"], [1000, "They come to you"]];
  SUR.forEach(function (r, i) {
    ach({ id: "surge." + i, name: r[1], kind: "stat", glyph: GLYPH.spark,
      desc: "Catch " + r[0] + " surges.",
      check: function (s) { return s.surgesClicked >= r[0]; } });
  });

  var CH = [[10, "Chained"], [25, "In the pocket"], [50, "On the beat"],
    [100, "Unbroken"], [200, "Metronomic"]];
  CH.forEach(function (r, i) {
    ach({ id: "chain." + i, name: r[1], kind: "stat", glyph: GLYPH.chain,
      desc: "Reach a chain of " + r[0] + ".",
      check: function (s) { return s.bestChain >= r[0]; } });
  });

  var UPC = [[10, "Shopping"], [50, "Collector"], [100, "Completionist"],
    [200, "Hoarder"], [300, "Everything, twice"], [UP.length, "The whole catalogue"]];
  UPC.forEach(function (r, i) {
    var n = r[0];
    ach({ id: "upc." + i, name: r[1], kind: "stat", glyph: GLYPH.cog,
      desc: "Own " + n + " upgrades.",
      check: function (s) { return s.upCount >= n; } });
  });

  ach({ id: "mini.rt1", name: "Continuity", kind: "mini", glyph: GLYPH.link,
    desc: "Solve your first routing board.",
    check: function (s) { return (s.mini.routes || 0) >= 1; } });
  ach({ id: "mini.rt2", name: "Patched", kind: "mini", glyph: GLYPH.link,
    desc: "Solve ten routing boards.",
    check: function (s) { return (s.mini.routes || 0) >= 10; } });
  ach({ id: "mini.rt3", name: "Rewired", kind: "mini", glyph: GLYPH.link,
    desc: "Solve fifty routing boards.",
    check: function (s) { return (s.mini.routes || 0) >= 50; } });
  ach({ id: "mini.rt4", name: "The whole panel", kind: "mini", glyph: GLYPH.link,
    desc: "Solve an eight by eight board.",
    check: function (s) { return (s.mini.routeBest || 0) >= 8; } });
  ach({ id: "mini.oc1", name: "Nerve", kind: "mini", glyph: GLYPH.cog,
    desc: "Hold the bench for a full minute and take the multiplier.",
    check: function (s) { return (s.mini.ocBest || 0) >= 60; } });
  ach({ id: "mini.oc2", name: "Hands like that", kind: "mini", glyph: GLYPH.cog,
    desc: "Hold the bench for two and a half minutes.",
    check: function (s) { return (s.mini.ocBest || 0) >= 150; } });
  ach({ id: "mini.oc3", name: "Thermal runaway", kind: "mini", glyph: GLYPH.cog,
    desc: "Trip the bench. Everyone does it once.",
    check: function (s) { return (s.mini.ocTrips || 0) >= 1; } });
  ach({ id: "mini.oc4", name: "Knew when", kind: "mini", glyph: GLYPH.cog,
    desc: "Bank twenty bench runs.",
    check: function (s) { return (s.mini.ocBank || 0) >= 20; } });
  ach({ id: "mini.mk1", name: "Long position", kind: "mini", glyph: GLYPH.wave,
    desc: "Close a market trade in profit.",
    check: function (s) { return (s.mini.mkWins || 0) >= 1; } });
  ach({ id: "mini.mk6", name: "Short interest", kind: "mini", glyph: GLYPH.wave,
    desc: "Make money on a short.",
    check: function (s) { return (s.mini.mkShort || 0) >= 1; } });
  ach({ id: "mini.mk2", name: "Ten baggers", kind: "mini", glyph: GLYPH.wave,
    desc: "Close ten market trades in profit.",
    check: function (s) { return (s.mini.mkWins || 0) >= 10; } });
  ach({ id: "mini.mk3", name: "Buy the dip", kind: "mini", glyph: GLYPH.wave,
    desc: "Buy a future below 20 and sell it above 100.",
    check: function (s) { return !!s.mini.mkDip; } });
  ach({ id: "mini.mk4", name: "Blown up", kind: "mini", glyph: GLYPH.wave,
    desc: "Lose a full position. It happens to everyone.",
    check: function (s) { return (s.mini.mkBust || 0) >= 1; } });
  ach({ id: "mini.mk5", name: "The desk", kind: "mini", glyph: GLYPH.wave,
    desc: "Take a hundred trillion clicks out of the market in profit.",
    check: function (s) { return (s.mini.mkProfit || 0) >= 1e14; } });
  ach({ id: "mini.cn1", name: "Aligned", kind: "mini", glyph: GLYPH.node,
    desc: "Slot your first alignment.",
    check: function (s) { return (s.mini.cnSlots || []).filter(Boolean).length >= 1; } });
  ach({ id: "mini.cn2", name: "Three points", kind: "mini", glyph: GLYPH.node,
    desc: "Fill all three constellation slots.",
    check: function (s) { return (s.mini.cnSlots || []).filter(Boolean).length >= 3; } });
  ach({ id: "mini.cn3", name: "Cartographer", kind: "mini", glyph: GLYPH.node,
    desc: "Use ten different alignments across your runs.",
    check: function (s) { return Object.keys(s.mini.cnSeen || {}).length >= 10; } });
  ach({ id: "mini.cn4", name: "The whole sky", kind: "mini", glyph: GLYPH.node,
    desc: "Use every alignment at least once.",
    check: function (s) { return Object.keys(s.mini.cnSeen || {}).length >= 15; } });

  var SYNC = [[10, "In time"], [100, "On the one"], [500, "Metronomic"],
    [2000, "Session player"], [10000, "The pulse"]];
  SYNC.forEach(function (r, i) {
    ach({ id: "sync." + i, name: r[1], kind: "stat", glyph: GLYPH.clock,
      desc: "Land " + CK.fmtStatic(r[0]) + " clicks on the beat.",
      check: function (s) { return s.syncs >= r[0]; } });
  });
  ach({ id: "sync.run", name: "Twenty in a row", kind: "stat", glyph: GLYPH.clock,
    desc: "Land twenty consecutive clicks on the beat.",
    check: function (s) { return s.bestSync >= 20; } });

  var JOB = [[1, "First job"], [10, "Reliable"], [50, "Contractor"], [200, "The firm"]];
  JOB.forEach(function (r, i) {
    ach({ id: "job." + i, name: r[1], kind: "stat", glyph: GLYPH.eye,
      desc: "Complete " + r[0] + (r[0] === 1 ? " contract." : " contracts."),
      check: function (s) { return s.contractsDone >= r[0]; } });
  });

  /* shadow achievements: no resonance, no listing until earned. They are the
     reward for doing something the game never asks for. */
  function shadow(id, name, desc, fn) {
    ach({ id: "sh." + id, name: name, kind: "shadow", glyph: GLYPH.eye, desc: desc, check: fn });
  }
  shadow("idle", "Left running", "Return to a full offline payout.",
    function (s) { return !!s.flags.fullOffline; });
  shadow("nohand", "Hands off", "Bank a trillion in an ascension without a single manual click.",
    function (s) { return s.earned >= 1e12 && s.handEarnedRun === 0; });
  shadow("allhand", "By hand", "Bank a billion in an ascension entirely by hand.",
    function (s) { return s.earned >= 1e9 && s.earned - s.handEarnedRun < 1; });
  shadow("broke", "Spent up", "Get to exactly nothing with over a thousand generators owned.",
    function (s) { return s.clicks < 1 && s.genCount >= 1000; });
  shadow("speed", "Inside the hour", "Reach a billion a second within an hour of ascending.",
    function (s) { return s.cps >= 1e9 && s.runTime <= 3600; });
  shadow("cursors", "Only cursors", "Own a thousand cursors and nothing else.",
    function (s) { return (s.owned.cursor || 0) >= 1000 && s.genCount === (s.owned.cursor || 0); });
  shadow("defuse", "Defused", "Defuse ten bad surges.",
    function (s) { return (s.defused || 0) >= 10; });
  shadow("wall", "The wall", "Read your own statistics for a full minute. Somebody had to.",
    function (s) { return (s.statsTime || 0) >= 60; });
  shadow("starved", "Running on fumes", "Have a machine running at its floor with a hundred of them idle.",
    function (s) {
      for (var i = 1; i < CK.GEN.length; i++) {
        if ((s.owned[CK.GEN[i].id] || 0) >= 100 && CK.Game.M.eff[i] <= CK.Game.M.effFloor + 0.001) {
          return true;
        }
      }
      return false;
    });
  shadow("fed", "Balanced", "Have every generator you own running at full supply, with ten kinds owned.",
    function (s) {
      var kinds = 0;
      for (var i = 0; i < CK.GEN.length; i++) {
        if (!(s.owned[CK.GEN[i].id] > 0)) { continue; }
        kinds++;
        if (CK.Game.M.eff[i] < 0.999) { return false; }
      }
      return kinds >= 10;
    });
  shadow("night", "Small hours", "Play between three and four in the morning.",
    function () { var h = new Date().getHours(); return h === 3; });
  shadow("theclick", "Enough", "Own one of The Click.",
    function (s) { return (s.owned.theclick || 0) >= 1; });

  CK.ACH = ACH;
  CK.ACH_BY_ID = {};
  ACH.forEach(function (a) { CK.ACH_BY_ID[a.id] = a; });

  /* ---------- surges ------------------------------------------------------
     Weighted draw. Bad ones only enter the pool once the player has enough
     history to read them, and the grounding strap turns them into a skill
     check rather than a punishment. */
  CK.SURGE = [
    { id: "frenzy", name: "Frenzy", w: 20, good: 1, dur: 77,
      desc: "Production x7 for 77 seconds.", buff: { cps: 7 } },
    { id: "storm", name: "Click storm", w: 12, good: 1, dur: 13,
      desc: "Clicking x777 for 13 seconds.", buff: { click: 777 } },
    { id: "windfall", name: "Windfall", w: 20, good: 1, dur: 0,
      desc: "A lump sum, worth more the longer you have been running." },
    { id: "cascade", name: "Cascade", w: 8, good: 1, dur: 0,
      desc: "Pays out, then leaves another surge behind it. Chains until it doesn't." },
    { id: "surplus", name: "Surplus", w: 10, good: 1, dur: 60,
      desc: "Every generator counts as ten more of itself for 60 seconds.", buff: { phantom: 10 } },
    { id: "focus", name: "Focus", w: 10, good: 1, dur: 40,
      desc: "Chains don't decay for 40 seconds.", buff: { hold: 1 } },
    { id: "dividend", name: "Dividend", w: 8, good: 1, dur: 90,
      desc: "Manual clicks also pay 30% of one second of production, for 90 seconds.",
      buff: { cpsClick: 0.3 } },
    { id: "clot", name: "Clot", w: 8, good: 0, dur: 66,
      desc: "Production halved for 66 seconds.", buff: { cps: 0.5 }, after: 25 },
    { id: "ruin", name: "Ruin", w: 5, good: 0, dur: 0,
      desc: "Takes 4% of your bank, up to an hour of production.", after: 60 },
    { id: "drag", name: "Drag", w: 6, good: 0, dur: 45,
      desc: "Clicking does nothing for 45 seconds.", buff: { click: 0 }, after: 40 }
  ];

  /* ---------- the lattice -------------------------------------------------
     Prestige tree. col/row lay it out; `need` are the ids that must be owned
     first. Costs are in shards. Deliberately wider than it is deep, so a
     second ascension has real choices rather than one obvious path. */
  var L = [];
  function node(id, name, col, row, cost, need, desc, fx) {
    L.push({ id: id, name: name, col: col, row: row, cost: cost, need: need,
             desc: desc, fx: fx });
  }
  node("root", "The habit", 3, 0, 1, [], "All production x1.5, and every ascension from here keeps this.", { allMult: 1.5 });

  node("g1", "Muscle", 1, 1, 1, ["root"], "Clicking x3.", { clickMult: 3 });
  node("g2", "Machinery", 3, 1, 1, ["root"], "All production x2.", { allMult: 2 });
  node("g3", "Patience", 5, 1, 1, ["root"], "Offline production, at 25% of your rate, for up to 3 hours.", { offline: 0.25, offlineCap: 3 });

  node("g4", "Grip", 0, 2, 3, ["g1"], "Clicking x3 again.", { clickMult: 3 });
  node("g5", "Reach", 2, 2, 3, ["g1"], "Chains hold ten more clicks.", { chain: { cap: 10 } });
  node("g6", "Tooling", 3, 2, 3, ["g2"], "All production x2.", { allMult: 2 });
  node("g7", "Inventory", 4, 2, 3, ["g2"], "Start each ascension with 20 cursors and 10 autoclickers.", { start: { cursor: 20, auto: 10 } });
  node("g8", "Stillness", 6, 2, 3, ["g3"], "Offline goes to 50% for up to 8 hours.", { offline: 0.5, offlineCap: 8 });

  node("g9", "Callus", 0, 3, 6, ["g4"], "Clicking x4.", { clickMult: 4 });
  node("g10", "Fingerprints", 1, 3, 6, ["g4", "g5"], "Each click banks another 2% of one second of production.", { cpsClick: 0.02 });
  node("g11", "Rhythm section", 2, 3, 6, ["g5"], "Each link in a chain is worth 8% more.", { chain: { step: 0.08 } });
  node("g12", "Standardisation", 3, 3, 6, ["g6"], "All production x2.5.", { allMult: 2.5 });
  node("g13", "Float", 4, 3, 6, ["g7"], "Start each ascension with an hour of your last run's production.", { seed: 3600 });
  node("g14", "Foresight", 5, 3, 6, ["g8"], "Surges arrive 25% sooner.", { surge: { freq: 0.75 } });
  node("g15", "Composure", 6, 3, 6, ["g8"], "Offline goes to 75% for up to 24 hours.", { offline: 0.75, offlineCap: 24 });

  node("g16", "Second hand", 0, 4, 16, ["g9"], "Clicking x5.", { clickMult: 5 });
  node("g17", "Ten thumbs", 1, 4, 16, ["g10"], "The fingers upgrades count double.", { fingerMult: 2 });
  node("g18", "The long chain", 2, 4, 16, ["g11"], "Chains hold twenty more clicks.", { chain: { cap: 20 } });
  node("g19", "Compounding", 3, 4, 16, ["g12"], "All production x3.", { allMult: 3 });
  node("g20", "Discount", 4, 4, 16, ["g13"], "Generators cost 5% less.", { discount: 0.05 });
  node("g21", "Magnetism", 5, 4, 16, ["g14"], "Surges last 50% longer.", { surge: { dur: 1.5 } });
  node("g22", "Deep rest", 6, 4, 16, ["g15"], "Offline runs at your full rate, for up to 3 days.", { offline: 1, offlineCap: 72 });

  node("g40", "Logistics", 0, 5, 32, ["g16"], "Machines need 15% less feeding, and an unfed one manages more.", { feed: 0.85, feedFloor: 0.05 });
  node("g41", "Studio time", 6, 5, 32, ["g22"], "A wider beat, and on-beat clicks are worth more.", { beat: { window: 0.03, bonus: 1 } });
  node("g23", "Heirloom", 1, 5, 32, ["g17"], "Keep the first tier upgrade of every generator through an ascension.", { keepT0: 1 });
  node("g24", "Bequest", 3, 5, 32, ["g19"], "All production x4.", { allMult: 4 });
  node("g25", "Wholesale", 4, 5, 32, ["g20"], "Generators cost 10% less.", { discount: 0.10 });
  node("g26", "Lightning rod", 5, 5, 32, ["g21"], "Surge payouts are doubled.", { surge: { pow: 2 } });

  node("g27", "Assay", 2, 6, 48, ["g23"], "Ascending yields 25% more shards.", { shard: 1.25 });
  node("g28", "Refinery", 3, 6, 48, ["g24"], "Ascending yields 50% more shards.", { shard: 1.5 });
  node("g29", "Provenance", 4, 6, 48, ["g25"], "Every achievement earned adds 1% to resonance permanently.", { resoBonus: 0.01 });
  node("g42", "Cable tidy", 5, 6, 48, ["g26"], "Every routing board solved is worth half again as much.", { routeBonus: 0.04 });

  node("g30", "Momentum", 1, 7, 64, ["g27"], "Production x1.02 for every ascension you have made.", { perAsc: 0.02 });
  node("g31", "The archive", 3, 7, 64, ["g28"], "Keep every system unlock through an ascension.", { keepSys: 1 });
  node("g32", "Interest", 5, 7, 64, ["g29"], "Idle bank earns 0.1% a minute, up to a day's worth.", { interest: 0.001 });

  node("g33", "Escape velocity", 2, 8, 96, ["g30"], "All production x5.", { allMult: 5 });
  node("g34", "Total recall", 4, 8, 96, ["g31", "g32"], "Ascending refunds a quarter of the shards you have spent, to spend again.", { refund: 0.25 });

  node("g35", "The point", 3, 9, 160, ["g33", "g34"], "All production x10, and clicking x10.", { allMult: 10, clickMult: 10 });

  /* Repeatable, so shards always have somewhere to go once the tree is
     finished. The price rises 75% a time and the payout does not. */
  node("g36", "Deepening", 3, 10, 220, ["g35"],
    "All production x1.3, and it can be bought again. The price rises 75% each time.",
    { allMult: 1.3 });
  L[L.length - 1].repeat = 1.75;

  CK.LATTICE = L;
  CK.LATTICE_BY_ID = {};
  L.forEach(function (n) { CK.LATTICE_BY_ID[n.id] = n; });

  /* ---------- constellation alignments ------------------------------------ */
  CK.ALIGN = [
    { id: "anvil", name: "The Anvil", up: "All production x1.5.", down: "Clicking is halved.",
      fx: { allMult: 1.5, clickMult: 0.5 } },
    { id: "hand", name: "The Hand", up: "Clicking x4.", down: "Production x0.8.",
      fx: { clickMult: 4, allMult: 0.8 } },
    { id: "lens", name: "The Lens", up: "Surges arrive twice as often.", down: "Surges are half as strong.",
      fx: { surge: { freq: 0.5, pow: 0.5 } } },
    { id: "kiln", name: "The Kiln", up: "Surges pay triple.", down: "Surges arrive half as often.",
      fx: { surge: { pow: 3, freq: 2 } } },
    { id: "chain", name: "The Chain", up: "Chains hold 25 more and gain 5% more each.",
      down: "Passive production x0.7.", fx: { chain: { cap: 25, step: 0.05 }, allMult: 0.7 } },
    { id: "well", name: "The Well", up: "Offline runs 50% faster.", down: "Clicking x0.5.",
      fx: { offlineMult: 1.5, clickMult: 0.5 } },
    { id: "scales", name: "The Scales", up: "Generators cost 12% less.", down: "Ascension yields 20% fewer shards.",
      fx: { discount: 0.12, shard: 0.8 } },
    { id: "seed", name: "The Seed", up: "Ascension yields 40% more shards.", down: "All production x0.75.",
      fx: { shard: 1.4, allMult: 0.75 } },
    { id: "spire", name: "The Spire", up: "Your five most expensive generators produce double.",
      down: "Your five cheapest produce nothing.", fx: { topFive: 2, botFive: 0 } },
    { id: "root", name: "The Root", up: "Your five cheapest generators produce ten times as much.",
      down: "Your five most expensive produce half.", fx: { botFiveUp: 10, topFive: 0.5 } },
    { id: "mirror", name: "The Mirror", up: "Clicking also earns 10% of one second of production.",
      down: "Chains cap at five.", fx: { cpsClick: 0.1, chainCapAbs: 5 } },
    { id: "clock", name: "The Clock", up: "Production x1.01 for each minute of this run, up to x3.",
      down: "Ascending resets that bonus, obviously.", fx: { perMinute: 0.01, perMinuteCap: 3 } },
    { id: "coin", name: "The Coin", up: "Every purchase has a 10% chance to be free.",
      down: "Every purchase has a 10% chance to cost double.", fx: { gamble: 0.1 } },
    { id: "veil", name: "The Veil", up: "Bad surges no longer appear.", down: "Good surges pay 30% less.",
      fx: { noBad: 1, surge: { pow: 0.7 } } },
    { id: "echo", name: "The Echo", up: "Every surge fires twice.", down: "Including the bad ones.",
      fx: { echo: 1 } }
  ];

  /* ---------- ticker ------------------------------------------------------
     A line of news under the counter. Cheap to write, and it is most of what
     makes an idle game feel inhabited rather than left running. */
  CK.NEWS = [
    "News: local resident discovers clicking, has not stopped.",
    "News: ergonomics board issues statement, is ignored.",
    "News: mouse manufacturer reports record quarter, cites one customer.",
    "News: neighbours report a sound like rain, indoors, at night.",
    "News: repetitive strain clinic opens next door, does record trade.",
    "News: study finds clicking is 100% of local economic output.",
    "News: keyboard shortage enters second month.",
    "News: switch factory adds third shift, then a fourth.",
    "News: warehouse of keyboards visible from the ring road.",
    "News: farm subsidy application filed under 'arable', rejected.",
    "News: substation upgraded, twice, quietly.",
    "News: cooling water returns to river warm enough to swim in.",
    "News: internet provider asks politely what you're doing.",
    "News: fridge joins botnet, seems happier for it.",
    "News: doorbell camera clicks 400 times a second, owner unaware.",
    "News: cybersecurity firm names your botnet, then applies to join it.",
    "News: datacentre planning permission granted on a field of nothing.",
    "News: village renamed after its datacentre, residents unconsulted.",
    "News: foundry pours first click, rings for an hour.",
    "News: metallurgists confirm clicks now have a grain.",
    "News: cable ship departs, does not say where.",
    "News: undersea cable lands at a beach nobody can find.",
    "News: fishermen report humming from the seabed, described as 'polite'.",
    "News: satellite operator files objection, is bought.",
    "News: night sky now has a second sort of star that blinks in time.",
    "News: astronomers ask you to stop, then ask for a job.",
    "News: far side of the Moon lit for the first time, briefly.",
    "News: lunar regolith futures open at an absurd price.",
    "News: Mercury listed as 'materials', quantity: one.",
    "News: the Sun's output described in a filing as 'an operating expense'.",
    "News: physicists confirm antimatter press is running under budget.",
    "News: vacuum billed for the first time.",
    "News: probability mill declared a public utility.",
    "News: coin lands on its edge nine hundred times, mill blamed.",
    "News: bookmakers close, permanently, citing you.",
    "News: quantum branch reports profit in every outcome.",
    "News: recursion engine files an incident report about itself.",
    "News: stack overflow reported, then celebrated.",
    "News: simulation layer discovers console, panics, keeps clicking.",
    "News: layer beneath yours has started its own clicker.",
    "News: time loop delivers tomorrow's output today, invoices yesterday.",
    "News: causality engine announced before it was invented.",
    "News: effect precedes cause, insurers unmoved.",
    "News: The Click observed directly for the first time.",
    "Supply: a machine runs on what the tier below it makes. Starve one and it idles.",
    "Supply: the shortfall on a throttled line is printed on the line. Buy that.",
    "Supply: an order for a thousand of the newest thing is how a good run dies.",
    "Supply: the tier below is always cheaper than the tier you want.",
    "Floor operations: routing boards stay solved. The credit doesn't.",
    "Floor operations: the bench trips eventually. The only question is who decides.",
    "Floor operations: nobody has ever banked a bench run and regretted it. Some have waited.",
    "Trading desk: rumours are right about seven times in ten. Size accordingly.",
    "Trading desk: a short pays when the price falls and ruins you when it doesn't.",
    "Trading desk: the prices come back to the middle. They take their time.",
    "Job board: three at once, no clock, and a new one the moment you finish.",
    "Job board: rerolling is cheaper than a contract you're never going to do.",
    "Personnel: the pulse runs whether or not anyone is clicking on it.",
    "Personnel: on the beat is worth double. Off the beat is worth what it was.",
    "Personnel: management notes that a chain does more than a fast hand.",
    "Filing: your save is in this browser and nowhere else. Export it or lose it.",
    "Filing: no account, no server, nothing leaves the machine.",
    "Filing: the shadow awards aren't listed. That's rather the point.",
    "Overheard: 'it's just a clicker' - someone who hasn't run the bench.",
    "Overheard: 'I'll ascend after this one' - everybody, always.",
    "Overheard: 'where did the afternoon go' - you, shortly.",
    "Overheard: 'one more upgrade' - last words of a productive day.",
    "Overheard: 'why is the datacentre at nine percent' - see supply, above.",
    "Facilities: press F. The room is bigger than the window.",
    "Facilities: the machines keep working with the door shut, up to a point.",
    "Facilities: you can stop. The Click will still be here."
  ];
})();
