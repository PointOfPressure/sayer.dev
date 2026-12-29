/* Clicker: the twenty generators.
   Content only, no behaviour. ck-data.js expands each entry into its twelve
   tier upgrades and five achievements; ck-core.js reads cost and cps.

   Costs and rates follow the ratios a large idle game converges on after years
   of balancing: cost x1.15 per unit owned, each generator roughly 8x the rate
   and 10x the price of the one before. Those numbers are load-bearing, so the
   arc is written around them rather than the other way round.

   glyph is a 24x24 path set, stroked not filled unless a segment says fill.
   No image files anywhere in this game. */
window.CK = window.CK || {};

/* Short scale as far as it has agreed names, then plain exponents. Used in
   fixed text such as achievement descriptions; ck-core wraps this with the
   player's chosen notation for anything live. */
CK.UNITS = ["", "K", "M", "B", "T", "Qa", "Qi", "Sx", "Sp", "Oc", "No", "Dc",
            "UDc", "DDc", "TDc", "QaDc", "QiDc", "SxDc", "SpDc", "OcDc", "NoDc", "Vg"];
CK.fmtStatic = function (n) {
  if (!isFinite(n)) { return "infinite"; }
  if (n < 0) { return "-" + CK.fmtStatic(-n); }
  if (n < 1000) { return String(Math.round(n * 100) / 100); }
  var e = Math.floor(Math.log10(n) / 3);
  if (e >= CK.UNITS.length) { return n.toExponential(3).replace("e+", " x10^"); }
  var v = n / Math.pow(1000, e);
  return (v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.round(v)) + CK.UNITS[e];
};

CK.GEN = [
  {
    id: "cursor", name: "Cursor", plural: "cursors",
    cost: 15, cps: 0.1,
    blurb: "A second pointer, moving on its own. You didn't authorise this.",
    tiers: ["Reinforced tip", "Carpal brace", "Ambidextrous", "Ghost pointer",
            "Cursor swarm", "Phantom hand", "Hall of mirrors", "Ten thousand arrows",
            "Pointer singularity", "Every screen at once", "The unseen hand", "Cursor eternal"],
    ach: ["Click", "Double click", "Of mice and men", "Hand over hand", "Pointer, plural"],
    glyph: ["M6 3 L6 19 L10.4 15 L13.2 21 L15.6 19.8 L12.9 14.1 L18.4 13.6 Z"]
  },
  {
    id: "auto", name: "Autoclicker", plural: "autoclickers",
    cost: 100, cps: 1,
    blurb: "Ten lines of JavaScript and no conscience. It never asks for a break.",
    tiers: ["Tighter loop", "setInterval(0)", "Off the main thread", "Compiled",
            "Vectorised", "No garbage collector", "Branchless", "Speculative execution",
            "Written in assembly", "Written in nothing", "The loop that ate the loop",
            "Halting problem, solved"],
    ach: ["Hands free", "Idle hands", "It runs while you sleep", "Unattended", "Nobody at the keys"],
    glyph: ["M4.5 12a7.5 7.5 0 1 1 2.6 5.7", "M4.2 17.9 L4.4 12.6 L9.6 13.4",
            "M12 8.6 L12 12.2 L14.8 13.8"]
  },
  {
    id: "switches", name: "Switch bank", plural: "switch banks",
    cost: 1100, cps: 8,
    blurb: "A row of mechanical switches actuating in sequence. It sounds like rain.",
    tiers: ["Lubed stems", "Heavier springs", "Hot-swap sockets", "Brass plate",
            "Doubled contacts", "Optical actuation", "Zero debounce", "Hall effect",
            "Superconducting contacts", "Actuation before intent", "A switch with no travel",
            "The click without the key"],
    ach: ["Tactile", "Bottomed out", "Thock", "The neighbours complain", "It sounds like rain"],
    glyph: ["M3.5 9.5 h4 v9 h-4 z", "M10 6.5 h4 v12 h-4 z", "M16.5 9.5 h4 v9 h-4 z",
            "M5.5 9.5 v-4", "M12 6.5 v-3", "M18.5 9.5 v-4"]
  },
  {
    id: "farm", name: "Keyboard farm", plural: "keyboard farms",
    cost: 12000, cps: 47,
    blurb: "A warehouse of keyboards, racked and climate-controlled, pressed on a schedule.",
    tiers: ["Rack mounting", "Climate control", "Night shift", "Robotic fingers",
            "One keyboard per cursor", "Warehouse annexe", "Automated restock",
            "The farm buys a farm", "Continent-scale tenancy", "Keys pressed by weather",
            "Harvest by satellite", "Every key at once"],
    ach: ["Sharecropper", "Yield per acre", "Monoculture", "Agribusiness", "The keys have keys"],
    glyph: ["M2.5 8.5 h19 v10 h-19 z", "M5 11 h2", "M9 11 h2", "M13 11 h2", "M17 11 h2",
            "M6.5 14.5 h11", "M12 8.5 V4.5", "M9 4.5 h6"]
  },
  {
    id: "rack", name: "Server rack", plural: "server racks",
    cost: 130000, cps: 260,
    blurb: "Forty-two units of somebody else's problem, humming in a cold aisle.",
    tiers: ["More RAM", "Liquid cooling", "Ten-gig uplink", "Custom silicon",
            "Immersion tank", "Dark fibre", "Own the substation", "Undervolted to nothing",
            "Ambient computation", "Runs on waste heat", "Runs on the idea of heat",
            "A rack with no room"],
    ach: ["Rack unit", "Uptime", "Five nines", "The cold aisle", "It has its own weather"],
    glyph: ["M5.5 2.5 h13 v19 h-13 z", "M8 6 h8", "M8 9.5 h8", "M8 13 h8", "M8 16.5 h5",
            "M16.5 16.5 h.01"]
  },
  {
    id: "botnet", name: "Botnet", plural: "botnets",
    cost: 1.4e6, cps: 1400,
    blurb: "Machines that click for you, owned by people who have not been told.",
    tiers: ["Bigger dictionary", "Zero-day of the week", "Firmware persistence",
            "Peer discovery", "Polymorphic payload", "Own the update server",
            "Every fridge, too", "Consent, technically", "Herd immunity, inverted",
            "The net is the bot", "Volunteers", "It asks nicely now"],
    ach: ["Patient zero", "Lateral movement", "Command and control", "Herd", "They volunteered"],
    glyph: ["M12 3.2 a2 2 0 1 0 .01 0", "M4.6 10.4 a2 2 0 1 0 .01 0",
            "M19.4 10.4 a2 2 0 1 0 .01 0", "M8 20 a2 2 0 1 0 .01 0",
            "M16 20 a2 2 0 1 0 .01 0", "M11 5 L6 9.2", "M13 5 L18 9.2",
            "M5.6 12.4 L7.4 18.2", "M18.4 12.4 L16.6 18.2", "M10 20 h4"]
  },
  {
    id: "dc", name: "Datacentre", plural: "datacentres",
    cost: 2e7, cps: 7800,
    blurb: "A shed the size of a village, drawing a village's power, containing no people.",
    tiers: ["Hot aisle containment", "Free cooling", "Own the grid connection",
            "Sea-water loop", "Arctic siting", "Sunk to the seabed", "Modular deployment",
            "Built by other datacentres", "Zero-touch operations", "The building is the machine",
            "Sited where physics is cheaper", "Datacentre, plural"],
    ach: ["Colocation", "Redundant", "Megawatt", "Its own postcode", "Nobody has been inside"],
    glyph: ["M2.5 6.5 h19 v11 h-19 z", "M6 6.5 v11", "M10 6.5 v11", "M14 6.5 v11", "M18 6.5 v11",
            "M2.5 4 h19", "M4 21.5 h16"]
  },
  {
    id: "foundry", name: "Click foundry", plural: "foundries",
    cost: 3.3e8, cps: 44000,
    blurb: "Clicks are poured rather than typed here. They come out with a grain to them.",
    tiers: ["Continuous casting", "Second furnace", "Tolerance to a micron",
            "Clicks by the tonne", "Automated quench", "No human on the floor",
            "Recycled clicks", "The foundry makes foundries", "Alloyed with intent",
            "Forged, not compiled", "A click with grain", "Struck once, rings forever"],
    ach: ["First pour", "Tempered", "Tonnage", "Heavy industry", "It rings when struck"],
    glyph: ["M4 20.5 h16", "M6.5 20.5 L9 8.5 h6 L17.5 20.5", "M9.6 5.5 h4.8 v3 h-4.8 z",
            "M12 5.5 V2.5", "M8.2 14.5 h7.6"]
  },
  {
    id: "cable", name: "Undersea cable", plural: "cables",
    cost: 5.1e9, cps: 260000,
    blurb: "Your clicks cross an ocean floor in the dark, amplified every fifty kilometres.",
    tiers: ["Second pair", "Repeaters every 50km", "Coherent optics",
            "Own the landing station", "Dark strands lit", "Trench route",
            "A cable to nowhere, lit anyway", "The cable ship is yours",
            "Every ocean", "Under the ice", "Through the mantle", "The sea carries it unaided"],
    ach: ["Landing station", "Latency", "Transoceanic", "The map is yours", "Deeper than light"],
    glyph: ["M2.5 6.5 q4.5 -3 9 0 t9 0", "M2.5 15.5 h19", "M7 13.8 v3.4", "M12 13.8 v3.4",
            "M17 13.8 v3.4", "M2.5 20 q4.5 -2.5 9 0 t9 0"]
  },
  {
    id: "orbit", name: "Orbital relay", plural: "relays",
    cost: 7.5e10, cps: 1.6e6,
    blurb: "Line of sight to everything at once, which turns out to be the whole trick.",
    tiers: ["Higher orbit", "Laser crosslinks", "Phased array", "Constellation, not satellite",
            "Refuelled in place", "Built in orbit", "A ring, not a constellation",
            "Geostationary sprawl", "Lagrange nodes", "A relay for the relays",
            "Sky as substrate", "Orbit of orbits"],
    ach: ["First light", "Handover", "Constellation", "Line of sight", "The sky is infrastructure"],
    glyph: ["M12 12 m-3.2 0 a3.2 3.2 0 1 0 6.4 0 a3.2 3.2 0 1 0 -6.4 0",
            "M3 12 a9 4.5 0 1 0 18 0 a9 4.5 0 1 0 -18 0",
            "M15.4 9.6 L19.5 5.5", "M17.4 3.4 l3.6 3.6"]
  },
  {
    id: "lunar", name: "Lunar foundry", plural: "lunar foundries",
    cost: 1e12, cps: 1e7,
    blurb: "The far side is quiet, the regolith is free, and nobody files a complaint.",
    tiers: ["Regolith sintering", "Mass driver", "Polar ice supply", "Far-side quiet zone",
            "Self-replicating plant", "The Moon runs a night shift", "A second moon, fabricated",
            "Lunar mass, spent", "Down to the core", "The Moon is the machine",
            "Moons, plural", "An orbit rebuilt as a factory"],
    ach: ["One small click", "Regolith", "Mass driver", "Far side", "The Moon is a machine"],
    glyph: ["M12 3.2 a8.8 8.8 0 1 0 0 17.6 a6.8 6.8 0 1 1 0 -17.6",
            "M16.4 8.2 h4.6 v4 h-4.6 z", "M18.7 8.2 V5.4"]
  },
  {
    id: "swarm", name: "Solar swarm", plural: "swarms",
    cost: 1.4e13, cps: 6.5e7,
    blurb: "Mirrors, statite-stationed, taking the star's output as a working budget.",
    tiers: ["Thinner mirrors", "Statite station-keeping", "Full inner shell",
            "Mercury, disassembled", "Beamed power", "Fusion tap", "Starlifting",
            "The star runs hot on purpose", "A second star, acquired", "Cluster harvest",
            "A galaxy of lit stars", "Light with a job"],
    ach: ["First mirror", "Partial shell", "Kardashev", "Starlifter", "The sun works here now"],
    glyph: ["M12 12 m-4 0 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0",
            "M12 2.6 h.01", "M18.6 5.4 h.01", "M21.4 12 h.01", "M18.6 18.6 h.01",
            "M12 21.4 h.01", "M5.4 18.6 h.01", "M2.6 12 h.01", "M5.4 5.4 h.01",
            "M12 4.4 a7.6 7.6 0 0 1 5.4 2.2"]
  },
  {
    id: "press", name: "Antimatter press", plural: "presses",
    cost: 1.7e14, cps: 4.3e8,
    blurb: "Matter in, nothing out, clicks in the gap where the difference used to be.",
    tiers: ["Better containment", "Symmetric injection", "Loss below a percent",
            "A vacuum of a better grade", "Pair production at scale",
            "Annihilation, exactly aimed", "Press the press", "Mass is just inventory",
            "Negative energy tap", "The vacuum pays out", "Nothing, pressed",
            "A click made of absence"],
    ach: ["Containment", "Pair production", "Annihilated", "Mass deficit", "Nothing, pressed"],
    glyph: ["M4.5 4.5 h15", "M4.5 19.5 h15", "M12 7 V10.6", "M12 13.4 V17",
            "M9.4 8.2 L12 10.6 L14.6 8.2", "M9.4 15.8 L12 13.4 L14.6 15.8",
            "M12 12 h.01"]
  },
  {
    id: "mill", name: "Probability mill", plural: "mills",
    cost: 2.1e15, cps: 2.9e9,
    blurb: "It doesn't make clicks. It arranges for the clicks to have already happened.",
    tiers: ["Loaded dice", "Regression to your mean", "Tail events on tap", "Buy the outlier",
            "Luck, amortised", "The house, retired", "Priors rewritten", "Certainty, wholesale",
            "Every coin lands right", "Chance takes the day off", "It was always going to",
            "The mill decides first"],
    ach: ["Fair coin", "Loaded", "Long tail", "House edge", "It was always going to happen"],
    glyph: ["M3 18.5 q3 0 4.5 -4 T12 5.5 q3 0 4.5 4 T21 18.5", "M3 18.5 h18",
            "M12 5.5 v13", "M7.5 14.5 v4", "M16.5 14.5 v4"]
  },
  {
    id: "branch", name: "Quantum branch", plural: "branches",
    cost: 2.6e16, cps: 2.1e10,
    blurb: "Every click you didn't make gets made somewhere, and the receipts come here.",
    tiers: ["Wider superposition", "Delayed collapse", "Postselection", "Branch pruning",
            "Harvest the losers", "Every outcome banked", "Interference, constructive",
            "Measurement, deferred forever", "The branch that branched", "You, in every branch",
            "Collapse on demand", "One wavefunction, all clicks"],
    ach: ["Superposed", "Decohered", "Postselected", "Every outcome", "You, in every branch"],
    glyph: ["M12 21.5 V13", "M12 13 L6 6.5", "M12 13 L18 6.5", "M6 6.5 L3.2 3.2",
            "M6 6.5 L8.4 3.2", "M18 6.5 L15.6 3.2", "M18 6.5 L20.8 3.2"]
  },
  {
    id: "recur", name: "Recursion engine", plural: "engines",
    cost: 3.1e17, cps: 1.5e11,
    blurb: "An engine that builds an engine that builds an engine. See: Recursion engine.",
    tiers: ["Deeper stack", "Tail call elimination", "Memoised", "Base case removed",
            "Stack overflow, harnessed", "The engine calls itself", "Fixed point found",
            "Y combinator", "Turtles, itemised", "It returns before it starts",
            "A function with no body", "See: Recursion engine"],
    ach: ["Base case", "Stack depth", "Overflow", "Fixed point", "See: Recursion engine"],
    glyph: ["M2.5 2.5 h19 v19 h-19 z", "M6 6 h12 v12 h-12 z", "M9.2 9.2 h5.6 v5.6 h-5.6 z",
            "M11.6 11.6 h.8 v.8 h-.8 z"]
  },
  {
    id: "sim", name: "Simulation layer", plural: "layers",
    cost: 7.1e18, cps: 1.1e12,
    blurb: "They have a clicker down there too. Yours takes a cut of theirs.",
    tiers: ["Coarser physics", "Time step halved", "They found the console",
            "A layer runs a layer", "Nested to the floor", "Their clicks count too",
            "Rent collected upward", "Layer zero, located", "You're somebody's layer",
            "The stack is a loop", "Turn it off, keep the output", "Simulate the simulator"],
    ach: ["Instanced", "Nested", "Rent", "Layer zero", "You are somebody's layer"],
    glyph: ["M12 3 L21 7.5 L12 12 L3 7.5 Z", "M3 12 L12 16.5 L21 12",
            "M3 16.5 L12 21 L21 16.5"]
  },
  {
    id: "loop", name: "Time loop", plural: "loops",
    cost: 1.2e20, cps: 8.3e12,
    blurb: "Clicks arrive from a version of this afternoon that has not been agreed to yet.",
    tiers: ["Shorter cycle", "Clicks arrive early", "Borrow from tomorrow",
            "Interest on the future", "Paradox insurance", "The loop closed itself",
            "Yesterday works the night shift", "Every second, twice",
            "A debt to causality, forgiven", "The loop was always there",
            "Time spent, refunded", "Now, held open"],
    ach: ["Deja vu", "Compounding", "Paradox", "Closed timelike", "Now, held open"],
    glyph: ["M12 12 m-8.5 0 a8.5 8.5 0 1 0 17 0 a8.5 8.5 0 1 0 -17 0",
            "M12 6.5 V12 L16 14.2", "M3.5 12 L1.6 9.8", "M3.5 12 L5.6 9.8"]
  },
  {
    id: "cause", name: "Causality engine", plural: "engines",
    cost: 1.9e21, cps: 6.4e13,
    blurb: "The click no longer needs a cause. The cause is issued afterwards, as a courtesy.",
    tiers: ["Reverse the arrow", "Effect before cause", "Consequence, optional",
            "Order is a setting", "Untangle the light cone", "The engine caused itself",
            "Reasons, retrofitted", "Because, therefore", "Nothing follows, all arrives",
            "A click with no origin", "Cause, deprecated", "It happened, is happening, will"],
    ach: ["Effect", "Retrocausal", "Acausal", "No origin", "Cause, deprecated"],
    glyph: ["M4 19.5 q0 -14 14 -14", "M18 5.5 L14.4 3.2", "M18 5.5 L15.4 9",
            "M4 19.5 h15", "M9.5 12.5 h5"]
  },
  {
    id: "theclick", name: "The Click", plural: "of it",
    cost: 5.4e22, cps: 5.1e14,
    blurb: "Not a machine. It's what all the machines were only ever approximating.",
    tiers: ["It is heard", "It is meant", "It is remembered", "It is repeated", "It is expected",
            "It is inevitable", "It is everywhere", "It is everything", "It is you",
            "It is enough", "It is not enough", "Again"],
    ach: ["It is heard", "It is meant", "It is everywhere", "It is you", "Again"],
    glyph: ["M12 12 h.01", "M12 12 m-4 0 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0",
            "M12 12 m-8 0 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0"]
  }
];

/* Milestones an owned count has to reach for the five achievements above. */
CK.GEN_ACH_AT = [1, 10, 50, 100, 200];

/* Tier upgrades unlock at these owned counts and cost this multiple of the
   generator's base price. Twelve rungs per generator, each doubling output. */
CK.TIER_AT = [1, 5, 25, 50, 100, 150, 200, 250, 300, 350, 400, 450];
CK.TIER_COST = [10, 100, 500, 5e3, 5e4, 5e5, 5e6, 5e7, 5e8, 5e9, 5e10, 5e11];
