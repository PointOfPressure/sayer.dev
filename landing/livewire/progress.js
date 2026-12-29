// Score, as on Powerline: 10 a bit, 0 at the start. Everything is kept as length (a bit grows a line
// by 15, C.ORB_LEN, from C.START_LEN 100); this is only how it's shown and what achievements count.
// (From 18 Oct to 24 Oct length was shown as the score, 15 a bit; boards kept length, so they convert.)
export const scoreOf = len => Math.max(0, Math.floor((len - 100) * 10 / 15 + 1e-6));
export const lenOf = score => 100 + score * 15 / 10;

// Achievements, shared by the game (to show them) and the server (which awards them).
// goal: a running total and its target. life: something done within one life (L, see Room.lifeOf).
export const ACH = [
  { id: "first", icon: "crosshair", name: "First cut", desc: "Kill someone", goal: s => [s.kills || 0, 1] },
  { id: "five", icon: "target", name: "Five in one", desc: "5 kills in one life", life: L => L.kills >= 5 },
  { id: "ten", icon: "skull", name: "Ten in one", desc: "10 kills in one life", life: L => L.kills >= 10 },
  { id: "hundred", icon: "medal", name: "Hundred", desc: "100 kills in total", goal: s => [s.kills || 0, 100] },
  { id: "king", icon: "crown", name: "Kingslayer", desc: "Kill the longest line", goal: s => [s.kingKills || 0, 1] },
  { id: "len1k", icon: "ruler", name: "Long line", desc: "Reach a score of 1,000", life: L => L.maxLen >= lenOf(1000) },
  { id: "len5k", icon: "spline", name: "Longer line", desc: "Reach a score of 5,000", life: L => L.maxLen >= lenOf(5000) },
  { id: "len15k", icon: "infinity", name: "Very long line", desc: "Reach a score of 15,000", life: L => L.maxLen >= lenOf(15000) },
  { id: "top", icon: "award", name: "On top", desc: "Reach #1 on the leaderboard", life: L => !!L.top },
  { id: "survive", icon: "timer", name: "Still here", desc: "Stay alive for 5 minutes", life: L => L.alive >= 300 },
  { id: "speed", icon: "gauge", name: "Top speed", desc: "Hit full boost", life: L => L.maxBoost >= 99 },
  { id: "ride", icon: "waves", name: "Rider", desc: "Ride one line for 10 seconds", life: L => L.rideRun >= 10 },
  { id: "noride", icon: "ban", name: "Hands off", desc: "Reach a score of 2,000 without riding a line once", life: L => L.maxLen >= lenOf(2000) && !L.rideAll },
  { id: "hungry", icon: "cookie", name: "Hungry", desc: "Eat 500 bits in one life", life: L => L.bits >= 500 },
  { id: "duel", icon: "swords", name: "Duelist", desc: "Win a 1v1", goal: s => [s.duelsWon || 0, 1] },
  { id: "flawless", icon: "shield-check", name: "Flawless", desc: "Win a 1v1 without dropping a round", life: L => !!L.flawless },
  { id: "perfect", icon: "bot", name: "Better than perfect", desc: "Beat a Perfect bot in a 1v1", life: L => !!L.beatPerfect },
  { id: "regular", icon: "calendar-check", name: "Regular", desc: "Play 50 games", goal: s => [s.games || 0, 50] },
  { id: "rainbow", icon: "rainbow", name: "Rainbow", desc: "Play with a rainbow name", life: L => !!L.rainbow },
  { id: "overcharge", icon: "atom", name: "Overcharge", desc: "Fire a full charge bar", goal: s => [s.overcharges || 0, 1] },
  // the long haul: totals across every game, each with a fill bar
  ...ladder("kills", "skull", s => s.kills, [[500, "Five hundred", "500 kills"], [1000, "A thousand cuts", "1,000 kills"], [5000, "Five thousand", "5,000 kills"], [10000, "Ten thousand", "10,000 kills"]]),
  ...ladder("king", "crown", s => s.kingKills, [[10, "Regicide", "Kill the longest line 10 times"], [100, "Crown collector", "Kill the longest line 100 times"]]),
  ...ladder("streak", "target", s => s.bestKills, [[25, "Gold streak", "25 kills in one life"], [50, "Cyan streak", "50 kills in one life"], [100, "Unstoppable", "100 kills in one life"]]),
  ...ladder("bits", "cookie", s => s.bits, [[10000, "Snacker", "Eat 10,000 bits"], [100000, "Glutton", "Eat 100,000 bits"], [1000000, "Bottomless", "Eat 1,000,000 bits"]]),
  ...ladder("grown", "spline", s => (s.grown || 0) * 10 / 15, [[100000, "Growth spurt", "Score 100,000 in total"], [1000000, "Megawire", "Score 1,000,000 in total"]]),
  ...ladder("len", "infinity", s => scoreOf(s.bestLen || 0), [[30000, "Endless", "Reach a score of 30,000"], [60000, "The whole map", "Reach a score of 60,000"]]),
  ...ladder("dist", "ruler", s => s.dist, [[100000, "Commuter", "Travel 100,000 units"], [1000000, "Long haul", "Travel 1,000,000 units"], [10000000, "Round the world", "Travel 10,000,000 units"]]),
  ...ladder("rode", "waves", s => (s.rideTime || 0) / 3600, [[1, "Slipstream", "Ride other lines for 1 hour in total"], [10, "Parasite", "Ride other lines for 10 hours in total"]], "h"),
  ...ladder("oc", "atom", s => s.overcharges, [[100, "Charged up", "Fire 100 overcharges"], [1000, "Live current", "Fire 1,000 overcharges"]]),
  ...ladder("games", "calendar-check", s => s.games, [[250, "Fixture", "Play 250 games"], [1000, "Furniture", "Play 1,000 games"]]),
  ...ladder("time", "timer", s => (s.timePlayed || 0) / 3600, [[10, "Ten hours", "Play for 10 hours"], [50, "Fifty hours", "Play for 50 hours"], [100, "No life", "Play for 100 hours"]], "h"),
  ...ladder("duels", "swords", s => s.duelsWon, [[10, "Duellist", "Win 10 1v1s"], [100, "Champion", "Win 100 1v1s"]]),
  ...ladder("coins", "coins", s => s.coinsEarned, [[10000, "Saver", "Earn 10,000 coins"], [100000, "Rich", "Earn 100,000 coins"]]),
];

// A run of achievements on one running total: id, icon, how to read the total, [goal, name, text]...
function ladder(key, icon, get, tiers, unit = "") {
  return tiers.map(([n, name, desc]) => ({ id: `${key}${n}`, icon, name, desc, unit, goal: s => [get(s) || 0, n] }));
}
export const fmtN = (v, unit) => unit === "h" ? (v < 10 ? v.toFixed(1) : Math.floor(v).toLocaleString("en-GB")) : Math.floor(v).toLocaleString("en-GB");
// what a finished life (and the totals after it) newly earns
export function earned(stats, L, have) {
  const out = [];
  for (const a of ACH) {
    if (have[a.id]) continue;
    if (a.goal) { const [v, n] = a.goal(stats); if (v >= n) out.push(a.id); }
    else if (a.life && L && a.life(L)) out.push(a.id);
  }
  return out;
}
// coins for one online life
export const lifeCoins = L => Math.floor(L.maxLen / 100) + L.kills * 5;
