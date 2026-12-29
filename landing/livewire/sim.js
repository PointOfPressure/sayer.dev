// Shared game logic. The server (Durable Object) runs Room; offline mode runs the
// same Room in the browser; the client uses the movement helpers for prediction.
//
// Feel numbers follow powerline.io where its client shows them (width curve,
// camera zoom, bit look, effect thresholds); speed/accel are tuned by hand since
// powerline computes those server-side.

export const BUILD = "1796501356";   // stamped by deploy.sh; each build gets its own room

import { lifeCoins } from "./progress.js";
import { madeName } from "./names.js";

export const C = {
  WORLD: 5000,         // coordinate space; the playable arena sits centred inside it
  ARENA_MIN: 1400, ARENA_MAX: 5000,
  ARENA_K: 430,        // arena side = K × sqrt(lines alive), like powerline's crowded rooms
  ORB_DENSITY: 1.21e-4, // ambient bits per square unit: halfway between ours (0.75e-4) and Powerline's cap (1.67e-4). Its real
                       // density is lower: it spawns 3 bits/s on a 3000-wide map whatever is eaten, about 0.5e-4 at most
  ARENA_RATE: 25,      // u/s the wall moves when resizing
  // a fixed-size map (online) stays put until a line passes GROW_PAST; then its area grows by
  // GROW_AREA u² for each unit they're over (about 2600 across at 60k, 3400 at 100k), back when they're gone
  GROW_PAST: 30000, GROW_AREA: 123,
  BASE: 75,            // u/s with no boost (measured on live powerline: 7.5 server u/s ×10)
  // Powerline's speed rules (from Dalrae's server, which emulates it), with every number set halfway
  // between ours before and theirs (his call, 2026-10-17):
  MAX_SPEED: 222,      // u/s cap (ours 280, theirs 151; he wanted ours a little higher than theirs)
  RUB_CAP: 207,        // riding alone tops out here; only an eating streak goes higher (theirs 135)
  RUB_ACCEL: 26,       // u/s² from riding when touching, falling in a straight line to a quarter at the edge (ours ~44, theirs 9)
  EAT_ACCEL: 15,       // u/s² during an eating streak, up to MAX_SPEED, and it holds there while the streak lasts
  EAT_STREAK: 3, EAT_GAP: 0.6,   // a streak: 3 bits in a row, each within 0.6 s of the last (theirs 5 / 0.5 s)
  DRAIN: 28,           // u/s² lost when neither riding nor on a streak (top to base in about 5 s; 8 then 18 felt too slow)
  BOT_MAX: 175,        // bots below Perfect top out here (raised by heat, see Room.updateHeat)
  CHARGE_TIME: 7,      // seconds of riding right on a line to fill the charge bar (further out is slower); it never drains
  OVER_BOOST: 51,      // u/s added by an overcharge (halfway between our old 70 and 32)
  OVER_CAP: 1.3,       // speed cap multiplier while overcharged
  OVER_TIME: 2.5, OVER_COOLDOWN: 4,
  RUB_DIST: 40,        // riding range, centre to centre, at spawn size; grows half as much with size as it used to
  HIT_HW: 0.05,
  LEAVE: 0.5,          // a move that starts this close to a line is leaving it, not crossing it        // hitboxes are infinitely thin centre lines (tiny epsilon for joints)
  END_ON: 0.5,         // how close counts as running into a line's end head-on
  TAIL_LEEWAY: 0,      // how much of a tail's tip doesn't kill (was 7; Powerline has none: it let lines slip through)
  HEAD_LEEWAY: 0,      // crossing this close behind a head counts as head-on, both die (was 4; Powerline has none: you went through shorter lines)
  START_LEN: 100,     // Powerline's (10 ×10)
  W_MIN: 2.5, W_MAX: 8, W_PER: 1000,   // width = 2.5 + (len - start)/1000, max 8
  ORB_LEN: 15,         // length per bit value: a normal bit is worth 15, as on Powerline (FoodValue 1.5 ×10)
  MAGNET_R: 30,        // pickup range: a circle round the head that doesn't grow with size, as on Powerline (3 ×10)
  ORBS: 1300,
  DROP_TTL: [20, 320], // dropped bits last this many seconds (random in the range), as on Powerline
  FOOD_TTL: [5, 305],  // ordinary bits too: they come and go round the map rather than sitting there for good
  FOOD_REFILL: 4,      // seconds to win back about two thirds of any shortfall of bits (it used to refill at once)
  DROP_AHEAD: 0.2,     // a dead line's bits land this many seconds of its travel further on, ±10 u (Powerline's)
  DROP_BOT: 0.55,      // growth a bot didn't get from players comes back at this times the player rate (about 50% of it): farming bots was the fastest way to 100k
  DROP_OLD: 0.91,      // our old drop (91% of the score); a death now gives back the average of this and Powerline's rule
  DROP_V: 1,           // each worth a normal bit (10 length); how many: Powerline's rule, in dropScore()
  DUPE_CHANCE: 0.05,   // "duping": now and then a death drops DUPE_MULT times as many bits
  DUPE_MULT: 3, DUPE_MAX_LEN: 10000,   // (not for lines past this length, so it can't flood a room)
  BOTS: 16,
  PROTECT: 0,          // spawn protection, seconds (was 3 as a ghost; Powerline has none, and lines passing through ghosts looked like a bug)
  DUEL_COUNT: 3,       // 1v1 countdown before a round goes live, seconds
  TALK_COOLDOWN: 8,
  DUEL_ARENA: 1000,    // 1v1 arena side
  DUEL_WIN: 3,         // rounds to win a 1v1
  // each 1v1 round rolls one of these: starting length range and arena size
  DUEL_SIZES: [{ name: "Small", len: [120, 400], arena: 700 }, { name: "Medium", len: [500, 1100], arena: 950 }, { name: "Long", len: [1400, 2600], arena: 1250 }],
  TICK_HZ: 60,         // server updates a second (60: others see a turn ~8 ms sooner than at 30; more buys little)
  STEP: 1 / 60,
};

export const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
// Current arena bounds (both axes). The server moves them; clients copy them from snapshots.
export const ARENA = { lo: 700, hi: 4300 };
const inArena = m => ARENA.lo + m + Math.random() * (ARENA.hi - ARENA.lo - 2 * m);
export const HUES = [188, 338, 98, 48, 272, 22, 158, 308, 218, 0, 128, 248];
// Bot difficulty. Medium is the original bot; hard and perfect use smartThink.
// Each level is the one below's old brain, one step up (Oct 2026: the old ones were too soft for
// good players). Perfect hunts you specifically, cuts hard and is as fast as you are.
export const LEVELS = {
  // food: how far (along the road) bits are looked for; clump: how much a crowded spot counts
  easy:    { think: [0.04, 0.11], skill: [0.45, 1], food: 350, clump: 0.2 },
  medium:  { think: [0.03, 0.06], smart: true, dangerK: 0.6, margin: 22, space: 220, lane: 0, cut: 0.35, attack: 0.5, side: 16, food: 400, clump: 0.3, escape: 1 },
  // escape: the seconds Perfect's way-out search looks ahead, for levels without its kill planner
  hard:    { think: [0, 0], smart: true, dangerK: 0.36, margin: 14, space: 500, lane: 1.6, cut: 0.25, attack: 0.8, side: 6, box: true, food: 500, clump: 0.5, escape: 1 },
  perfect: { think: [0, 0], smart: true, dangerK: 0.34, margin: 12, space: 500, lane: 1.6, cut: 0.01, attack: 1, side: 4, box: true, hunt: true, fast: true, foresee: 1, pincer: true, burst: true, boxAny: false, food: 550, clump: 0.6,
    plan: 3, react: 0, slack: 0.05, shield: true },   // plan: seconds looked ahead (1 → 3 on 26 Oct: a third fewer self-deaths, a few more kills)
    // 27 Oct, all the way up: react 0.2 → 0 (no pause before answering the prey's turn), foresee
    // 0.8 → 1, cut 0.1 → 0.01. (huntFood ∞, never dropping a hunt for food, made the Terminator and
    // every bot the heat promotes to Perfect blind to food: back to 600 the same night.) About 60% more
    // kills, deaths unchanged (12 seeds × 10 min, tools in ~/lwsim on the desktop)
};
export const TALK = ["LOL", "EZ", "OOPS", "I DARE YOU", "GOTCHA", "RUN", "TEAM?", "YES", "NO", "GG"];

// what bots are called (players can be anything; these just need to look like a busy room)
const BOT_NAMES = ["jake", "Unnamed", "kevin", "noob", "ez", "mia", "bruh", "Lucas", "tommy", "zack", "Ghost",
  "pablo", "nugget", "luna", "steve", "brazil", "idk", "ok", "Leo", "Max", "Emma", "dan", "sam", "goat", "xX_pro_Xx",
  "lagging", "mom", "alex", "Nina", "fr", "Toby", "Sara", "russia", "poland", "uk", "chill", "zzz", "kai", "jayden",
  "oof", "Ruby", "sweaty", "hi", "lol", "ratio", "help", "nah", "yes", "maybe", "hmm", "uhh", "sorry", "lmao",
  "zoom", "sparky", "volt", "watt", "amp", "ohm", "fuse", "spark", "static", "buzz", "zap", "jolt", "surge", "fizz",
  "pixel", "neon", "glow", "laser", "banana", "potato", "toast", "pickle", "waffle", "taco", "noodle", "cookie",
  "mango", "kiwi", "peach", "lemon", "cheese", "pancake", "donut", "muffin", "froggy", "kitty", "doggo", "bunny",
  "panda", "koala", "otter", "tiger", "shark", "eagle", "fox", "wolf", "bear", "duck", "goose", "moose", "llama",
  "sloth", "Jack", "Oliver", "Harry", "George", "Noah", "Charlie", "Jacob", "Alfie", "Freddie", "Oscar", "Archie",
  "Henry", "Theo", "Leon", "Ollie", "Ella", "Ava", "Isla", "Lily", "Grace", "Freya", "Sophie", "Evie", "Poppy",
  "Zara", "Maya", "Aria", "Chloe", "Ivy", "Mateo", "Hugo", "Luca", "Enzo", "Diego", "Carlos", "Pedro", "Joao",
  "Marco", "Pierre", "Jonas", "Felix", "Lars", "Sven", "Ivan", "Dmitri", "Yuki", "Kenji", "Hiro", "Min", "Wei",
  "Arjun", "Ravi", "Omar", "Ali", "Yusuf", "Kwame", "Tunde", "smol", "chungus", "sigma", "npc", "speedrun",
  "tryhard", "casual", "afk", "brb", "gtg", "lowkey", "highkey", "vibes", "ninja", "shadow", "phantom", "blaze",
  "storm", "frost", "viper", "cobra", "raven", "falcon", "titan", "atlas", "nova", "comet", "orbit", "apollo", "Bob",
  "Gary", "Dave", "Greg", "Karen", "Linda", "Barry", "grandma", "qwerty", "asdf", "123", "404", "lag", "x", "q",
  "???", "!!!", ":)", ":(", ":D", "xd", "uwu", "owo", "kk", "dont kill me", "pls no", "1v1 me", "no u", "gg ez",
  "bro what", "not a bot", "why me", "im new", "send help", "so laggy", "wait what", "cut me off", "my bad",
  "be nice", "go away", "skill issue", "bruh moment", "first game", "cant stop", "follow me", "chicken nugget",
  "baked bean", "the goat", "lil snek", "big brain", "main character", "side quest", "one more", "last game",
  "just vibing", "no thoughts", "dark knight", "night owl", "uncle bob", "your dad", "the landlord", "ur mom",
  "ok then"];

// Play sessions for testing data: one record per connection, saved every minute while it's open
// (under one key, sid) and again when it closes, so a dropped connection still leaves its record.
function newSession(room, name, m) {
  const d = m.dev && typeof m.dev === "object" ? m.dev : {}, start = Date.now();
  return { name, build: BUILD, mode: room.mode, start, sid: String(start).padStart(15, "0") + ":" + Math.random().toString(36).slice(2, 6), lives: 0, best: 0, kills: 0, oc: 0, top: 0, flags: 0, chats: 0, hitches: 0,
    deaths: [], rtt: [], fps: [], look: null,
    dev: { touch: !!d.touch, w: d.w | 0, h: d.h | 0, dpr: Math.round((+d.dpr || 1) * 100) / 100, gl: !!d.gl, ua: String(d.ua || "").slice(0, 160), ref: String(d.ref || "").slice(0, 80), acct: String(d.acct || "").slice(0, 12) } };
}
function terrSum(a) {
  if (!a || !a.length) return undefined;
  const b = a.map(Math.abs).sort((p, q) => p - q), q = f => b[Math.min(b.length - 1, Math.floor(b.length * f))];
  return { n: a.length, p50: q(0.5), p90: q(0.9), max: b[b.length - 1], mean: Math.round(a.reduce((p, v) => p + v, 0) / a.length * 10) / 10 };
}
export function endSession(x, room) {
  const avg = a => a.length ? Math.round(a.reduce((p, q) => p + q, 0) / a.length) : null;
  const r = [...x.rtt].sort((a, b) => a - b), f = [...x.fps].sort((a, b) => a - b);
  return { sid: x.sid, name: x.name, build: x.build, mode: x.mode, start: new Date(x.start).toISOString(), mins: Math.round((Date.now() - x.start) / 600) / 100,
    lives: x.lives, best: x.best, kills: x.kills, overcharges: x.oc, topSpeed: x.top, chats: x.chats, flags: x.flags, flagLog: x.flagLog && x.flagLog.length ? x.flagLog : undefined, lateTurns: x.lateN ? { n: x.lateN, first: x.late } : undefined, turnErr: terrSum(x.terr), hitches: x.hitches, hitchLog: x.hl && x.hl.length ? x.hl : undefined,
    srvGaps: x.sg && x.sg.length ? x.sg : undefined, srvTicks: x.tk || undefined,
    deaths: x.deaths, suspect: x.suspect || null, ping: r.length ? { avg: avg(r), p50: r[r.length >> 1], max: r[r.length - 1] } : null,
    fps: f.length ? { avg: avg(f), min: f[0] } : null, look: x.look, dev: x.dev, journal: x.j && x.j.length ? x.j : undefined, mv: x.mv, end: Date.now() };
}


// How lines move, so bots can be made to move like players: histograms kept per session (sess.mv,
// sent off with the session record) and, in test tools, per bot. Each bin is counts up to its edge.
// Two sets: short lines and long ones (MV_BIG and up), since a long line has to move differently.
export const MV_BIG = 1500;
export const MV_BINS = {
  gap: [0.06, 0.1, 0.15, 0.2, 0.3, 0.45, 0.7, 1, 1.5, 2.5, 4, 7, Infinity],     // s since the last turn
  leg: [5, 10, 15, 20, 30, 45, 70, 100, 150, 250, 400, 700, Infinity],        // u of the leg a turn ends
  clear: [5, 10, 20, 40, 80, 160, 320, Infinity],                              // u of road left ahead when turning
  stair: [2, 3, 4, 6, 9, 14, Infinity],                                         // quick turns in a row, alternating sides
  ride: [2, 4, 6, 9, 13, 18, Infinity],                                         // u from the line being ridden (sampled)
};
const mvSet = () => { const o = { turns: 0, same: 0, uturn: 0, aliveT: 0, rideT: 0 }; for (const k in MV_BINS) o[k] = MV_BINS[k].map(() => 0); return o; };
export const mvNew = () => ({ v: 1, small: mvSet(), big: mvSet() });
const mvBin = (k, v) => { const e = MV_BINS[k]; let i = 0; while (v > e[i]) i++; return i; };
function mvStep(s, dt, segs, now) {
  const m = s.len >= MV_BIG ? s.mv.big : s.mv.small;
  m.aliveT += dt;
  if (s.rub) {
    m.rideT += dt;
    if ((s.mvRs = (s.mvRs || 0) + dt) >= 0.1) { s.mvRs = 0; m.ride[mvBin("ride", s.rub.d)]++; }
  }
  // (its own count: a bot's turns are made before the step's count starts)
  const n = s.pts.length, nt = Math.min(n, (s.turns || 0) - (s.mvTurns ?? (s.turns || 0)));
  s.mvTurns = s.turns || 0;
  for (let i = n - nt; i < n; i++) {
    if (i < 1) continue;
    const a = s.pts[i - 1], b = s.pts[i], c = i + 1 < n ? s.pts[i + 1] : s.head;
    const leg = Math.abs(b.x - a.x) + Math.abs(b.y - a.y), d0 = dirOf(a, b), d1 = dirOf(b, c);
    if (d0 < 0 || d1 < 0) continue;
    const side = ((d1 - d0) & 3) === 1 ? 1 : -1, gap = s.mvT === undefined ? 99 : now - s.mvT;
    m.turns++; if (s.mvT !== undefined) m.gap[mvBin("gap", gap)]++; m.leg[mvBin("leg", leg)]++;
    m.clear[mvBin("clear", rayFree(s, b.x, b.y, d0, 330, segs))]++;
    if (side === s.mvSide) { m.same++; if (leg < 40) m.uturn++; }
    // a staircase: quick turns to alternate sides; its length goes in when it ends
    if (side !== s.mvSide && gap < 0.45) s.mvRun = (s.mvRun || 1) + 1;
    else { if ((s.mvRun || 1) >= 2) m.stair[mvBin("stair", s.mvRun)]++; s.mvRun = 1; }
    s.mvSide = side; s.mvT = now;
  }
}
const dirOf = (a, b) => b.x > a.x + 1e-6 ? 0 : b.x < a.x - 1e-6 ? 2 : b.y > a.y + 1e-6 ? 1 : b.y < a.y - 1e-6 ? 3 : -1;

// Easter egg: rainbow-ish names get a line that cycles through every colour.
export const isRainbow = name => /rainbow|rgb|spectrum|🌈/i.test(name || "");
// and "demogorgon" gets a black line
export const isVoid = name => /demogorgon/i.test(name || "");

export const widthOf = len => Math.min(C.W_MAX, C.W_MIN + Math.max(0, len - C.START_LEN) / C.W_PER);
export const minGap = s => 1;
// how far (along the old way) the server will move a human's turn from the spot its time stamp
// gives to the spot the player's screen made it: the clock guess wobbles by a few ms, which put
// corners a few units off and the new leg jumped (thatsez1, 15 Nov)
export const turnTol = sp => Math.min(15, 3 + sp * 0.05);   // turns can be spammed; running alongside your own line is safe
// Bigger lines get more leeway to pick up bits and (a little) to ride other lines.
const sizeF = len => 0.75 + 0.25 * widthOf(len) / C.W_MIN;
export const rubR = len => C.RUB_DIST * (1 + (sizeF(len) - 1) / 2);   // grows with size, half as much as it used to (Powerline: not at all)
// Charge bar: riding fills it, faster the closer you are, and it keeps until fired with a key.
export function chargeStep(c, rub, len, dt) {
  if (c >= 1 || !rub) return Math.min(1, c);
  const k = Math.max(0, 1 - rub.d / rubR(len));
  return Math.min(1, c + (0.2 + 0.8 * k * k) / C.CHARGE_TIME * dt);
}
export const magnetR = len => C.MAGNET_R;
export const baseSpeed = len => C.BASE;
export const boostPct = s => Math.max(0, Math.min(100, (s.speed - baseSpeed(s.len)) / (C.MAX_SPEED - baseSpeed(s.len)) * 100));

export function makeSnake(id, name, hue, human) {
  return { id, name, hue, human, alive: false, dir: 0, pts: [], head: { x: 0, y: 0 }, len: C.START_LEN,
    speed: C.BASE, kills: 0, born: 0, ack: 0, tq: [], doom: null, think: 0, talkAt: -99,
    travel: 0, commit: 0, aggro: Math.random(), skill: 0.45 + Math.random() * 0.55, deadAt: 0, rub: null };
}

export function placeSnake(s, x, y, d) {
  s.dir = d; s.head = { x, y };
  s.pts = [{ x: x - DX[d] * 4, y: y - DY[d] * 4 }];
  s.len = C.START_LEN; s.alive = true; s.speed = baseSpeed(s.len); s.kills = 0; s.tq = []; s.doom = null; s.fromP = 0;
  s.mvT = undefined; s.mvSide = 0; s.mvRun = 1; s.mvTurns = undefined;   // movement records (mvStep) start fresh each life
  s.charge = 0; s.sv = undefined; s.fwd = s.rwd = s.bwd = undefined;   // the online server's checks start afresh
  s.prev = { x, y }; s.turns0 = s.turns || 0;   // no leg from where the last life ended
}

// Cut the tail so the path length equals s.len.
export function trim(s) {
  let total = 0, prev = s.head;
  for (let i = s.pts.length - 1; i >= 0; i--) {
    const q = s.pts[i], d = Math.abs(prev.x - q.x) + Math.abs(prev.y - q.y);
    if (total + d >= s.len) {
      const t = d > 0 ? (s.len - total) / d : 0;
      s.pts[i] = { x: prev.x + (q.x - prev.x) * t, y: prev.y + (q.y - prev.y) * t };
      if (i > 0) s.pts.splice(0, i);
      return;
    }
    total += d; prev = q;
  }
}

// A bot turning back the way it came, beside the run before this one: how much further it has to
// go first so the two runs, as drawn, don't overlap (rows a unit apart look like a line running
// through itself). 0 if the turn isn't a U-turn or there's room. Players may U-turn as tight as they like,
// and so may a bot whose escape search found no other way out (U_ANY, then s.uFree for the plan's length).
let U_ANY = false, NOW = 0;
export function uShort(s, d) {
  const P = s.pts, k = P.length;
  if (U_ANY || s.human !== false || k < 2 || s.uFree > NOW) return 0;
  const a = P[k - 2], b = P[k - 1];
  const prev = Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? (b.x > a.x ? 0 : 2) : (b.y > a.y ? 1 : 3);
  if (d !== ((prev + 2) & 3)) return 0;
  return Math.max(0, widthOf(s.len) + 0.5 - (Math.abs(s.head.x - b.x) + Math.abs(s.head.y - b.y)));
}

// Turn at the current head. Returns "ok", "wait" (too soon after last turn) or "drop".
export function turnNow(s, d) {
  if (d === s.dir || ((d + 2) & 3) === s.dir) return "drop";
  const lp = s.pts[s.pts.length - 1];
  if (Math.abs(lp.x - s.head.x) + Math.abs(lp.y - s.head.y) < minGap(s) || uShort(s, d) > 0) return "wait";
  s.pts.push({ x: s.head.x, y: s.head.y }); s.dir = d; s.turns = (s.turns || 0) + 1;
  return "ok";
}

// Server side: apply a client turn at the spot the client says it turned.
// If the server's head is already past that spot (lag), rewind and carry the
// overshoot onto the new direction.
export function turnAt(s, d, cx, cy, maxRewind, maxAhead) {
  if (d === s.dir || ((d + 2) & 3) === s.dir) return { r: "drop" };
  const D = s.dir, lp = s.pts[s.pts.length - 1];
  const sc = (cx - lp.x) * DX[D] + (cy - lp.y) * DY[D];
  const ss = (s.head.x - lp.x) * DX[D] + (s.head.y - lp.y) * DY[D];
  const u = uShort(s, d), gap = Math.max(minGap(s), u > 0 ? ss + u : 0);
  let at = Math.max(sc, gap);
  if (at > ss) {
    if (at - ss <= maxAhead || ss < gap) return { r: "wait" };
    at = ss;
  }
  // too far back to allow in full: go back as far as is allowed (it used to snap all the way to
  // the head, a jump of the whole distance for a turn that was only a little late)
  const late = ss - at > maxRewind ? ss - at - maxRewind : 0;
  if (late) at = ss - maxRewind;
  const rem = ss - at;
  const tp = { x: lp.x + DX[D] * at, y: lp.y + DY[D] * at };
  s.pts.push(tp); s.dir = d; s.turns = (s.turns || 0) + 1;
  s.head = { x: tp.x + DX[d] * rem, y: tp.y + DY[d] * rem };
  return { r: "ok", rewind: rem, late };
}

export function advance(s, dt) {
  const v = s.speed * dt;
  s.head.x += DX[s.dir] * v; s.head.y += DY[s.dir] * v;
  s.odo = (s.odo || 0) + v;   // distance run, for placing timed turns (server authority)
}

// Powerline's speed rules. Riding adds speed (more the closer you are) up to RUB_CAP; an eating
// streak adds it up to MAX_SPEED and holds it there; doing neither drains it steadily.
const rubAccel = (d, R) => d >= R ? 0 : C.RUB_ACCEL * (5 - Math.max(4 * d / R, 1)) / 4;   // full touching → a quarter at the edge
export const onStreak = s => (s.combo || 0) >= C.EAT_STREAK && (s.sinceEat ?? 9) < C.EAT_GAP;
// a bit was eaten: the streak goes on if it came soon enough after the last one
export function eatBit(s) {
  s.combo = (s.sinceEat ?? 9) < C.EAT_GAP ? (s.combo || 0) + 1 : 0;
  s.sinceEat = 0;
}
export function updateSpeed(s, rub, dt) {
  const b = baseSpeed(s.len), top = C.MAX_SPEED * (s.over ? C.OVER_CAP : 1);
  s.sinceEat = (s.sinceEat ?? 9) + dt;
  const streak = onStreak(s);
  if (rub && s.speed < C.RUB_CAP) s.speed = Math.min(C.RUB_CAP, s.speed + rubAccel(rub.d, rubR(s.len)) * dt);
  if (streak && s.speed < C.MAX_SPEED) s.speed = Math.min(C.MAX_SPEED, s.speed + C.EAT_ACCEL * dt);
  if (!rub && !streak) s.speed -= C.DRAIN * dt;
  s.speed = Math.max(b, Math.min(top, s.speed));
}

// Axis-aligned boxes for every line segment. Spawn-protected lines are left out.
// Box objects are reused between calls to keep garbage down. A coarse grid (out.grid)
// lets crossing and riding checks look only at nearby segments.
const SEG_CELL = 128;
let segQuery = 1;
export function buildSegs(snakes, out = [], time = Infinity) {
  let j = 0;
  for (const s of snakes) {
    if (!s.alive || (s.protUntil && s.protUntil > time)) continue;
    const p = s.pts, n = p.length, hw = widthOf(s.len) / 2;
    for (let i = 0; i < n; i++) {
      const a = p[i], b = i + 1 < n ? p[i + 1] : s.head;
      let g = out[j];
      if (!g) out[j] = g = {};
      g.s = s; g.k = i; g.n = n; g.hw = hw; g.ax = a.x; g.ay = a.y; g.bx = b.x; g.by = b.y;
      g.x0 = a.x < b.x ? a.x : b.x; g.x1 = a.x < b.x ? b.x : a.x; g.y0 = a.y < b.y ? a.y : b.y; g.y1 = a.y < b.y ? b.y : a.y;
      j++;
    }
  }
  out.length = j;
  let grid = out.grid;
  if (!grid) grid = out.grid = new Map();
  for (const arr of grid.values()) arr.length = 0;
  for (let i = 0; i < j; i++) {
    const g = out[i];
    const cx0 = Math.floor(g.x0 / SEG_CELL), cx1 = Math.floor(g.x1 / SEG_CELL), cy0 = Math.floor(g.y0 / SEG_CELL), cy1 = Math.floor(g.y1 / SEG_CELL);
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
      const k = cx * 65536 + cy;
      let arr = grid.get(k);
      if (!arr) grid.set(k, arr = []);
      arr.push(g);
    }
  }
  return out;
}

// Segments whose cells overlap the box [x0,x1]x[y0,y1] (each at most once).
export function nearSegs(segs, x0, y0, x1, y1, fn) {
  const grid = segs.grid;
  if (!grid) { for (const g of segs) if (fn(g)) return true; return false; }
  const q = ++segQuery;
  const cx0 = Math.floor(x0 / SEG_CELL), cx1 = Math.floor(x1 / SEG_CELL), cy0 = Math.floor(y0 / SEG_CELL), cy1 = Math.floor(y1 / SEG_CELL);
  for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
    const arr = grid.get(cx * 65536 + cy);
    if (!arr) continue;
    for (const g of arr) { if (g.q === q) continue; g.q = q; if (fn(g)) return true; }
  }
  return false;
}

// Does the box from a to b (inflated by r) touch any line or the wall?
// Skips the snake's own head and neck. Head-on: both die.
// Does the head, moving from a to b, cross a line? Like powerline, running alongside
// or on top of a line is safe; you die when you cut across one (or run into its end).
// skip: ignore the mover's own segments from this index on (head and neck by default).
// leave: this move starts at a turn just made, so starting on (or within LEAVE of) a line is
// turning off it, not crossing it
// Turning off a line you're riding right on top of only counts as leaving it if you go back to the
// side you were on. Turning off to the far side is going through it (bots rode onto a line and
// out the other side this way). Exactly on the line, the side is the one we approached it from.
function sideOf(s, off, axis, at) {
  let side = Math.abs(off) > 1e-6 ? Math.sign(off) : 0;
  if (!side && s.pts) for (let i = s.pts.length - 2; i >= 0 && !side; i--) { const d = s.pts[i][axis] - at; if (Math.abs(d) > 1e-6) side = Math.sign(d); }
  return side;
}
// does a move (along one axis) cross a line at `at`? t: where along the move it reaches it,
// gap: line minus start, move: the move's length with sign, lv: leeway for a move that starts at a turn
function crosses(s, t, gap, move, lv, axis, at) {
  if (t > 1e-4) {
    if (Math.abs(gap) > lv) return true;
    const side = sideOf(s, -gap, axis, at);
    return !!side && Math.sign(move) !== side;
  }
  // starting exactly on it: only a leave move can, and it's through if it heads away from the side it came from
  if (!lv || t < -1e-9 || Math.abs(gap) > 1e-6) return false;
  const side = sideOf(s, 0, axis, at);
  return !!side && Math.sign(move) !== side;
}

// Does the straight leg a→b cut across the middle of any line's piece (its own head and neck aside)?
// Running alongside or on top doesn't count, nor touching ends: only going through.
function legCrossesAny(s, ax, ay, bx, by, segs) {
  const E = 0.01, h = Math.abs(ay - by) < 1e-6;
  return nearSegs(segs, Math.min(ax, bx) - 1, Math.min(ay, by) - 1, Math.max(ax, bx) + 1, Math.max(ay, by) + 1, g => {
    if (g.s === s && g.k >= g.n - 3) return false;
    const gh = g.y1 - g.y0 < 1e-6, gv = g.x1 - g.x0 < 1e-6;
    if (gh === gv || gh === h) return false;
    return h ? g.x0 > Math.min(ax, bx) + E && g.x0 < Math.max(ax, bx) - E && ay > g.y0 + E && ay < g.y1 - E
             : g.y0 > Math.min(ay, by) + E && g.y0 < Math.max(ay, by) - E && ax > g.x0 + E && ax < g.x1 - E;
  });
}

// Is the point on a line's path (tail to head)?
function onPath(q, x, y) {
  const P = q.pts, n = P.length;
  for (let i = 0; i < n; i++) {
    const a = P[i], b = i + 1 < n ? P[i + 1] : q.head;
    if (Math.abs(a.x - b.x) < 1e-6 ? Math.abs(a.x - x) < 0.05 && y >= Math.min(a.y, b.y) - 0.05 && y <= Math.max(a.y, b.y) + 0.05
      : Math.abs(a.y - y) < 0.05 && x >= Math.min(a.x, b.x) - 0.05 && x <= Math.max(a.x, b.x) + 0.05) return true;
  }
  return false;
}
// Does the straight move a→b cross the piece [x0, x1, y0, y1] (a line's piece as it was)?
function pieceCross(ax, ay, bx, by, [x0, x1, y0, y1]) {
  const e = 1e-6;
  if (Math.abs(ay - by) < e) {   // moving across a vertical piece
    if (x1 - x0 > e) return false;
    return Math.min(ax, bx) < x0 && Math.max(ax, bx) >= x0 && ay > y0 && ay < y1;
  }
  if (y1 - y0 > e) return false;
  return Math.min(ay, by) < y0 && Math.max(ay, by) >= y0 && ax > x0 && ax < x1;
}

// Running along right on top of a piece (centres within HIT_HW) counts as hitting it: a move
// from a to b along the piece's line that goes over some of it. (Corners and ends are exempt from
// crossing, so without this a line could slide down another, or itself, through its corners.)
function onTop(a, b, lo, hi) { return Math.max(a, b) > lo + 1e-6 && Math.min(a, b) < hi - 1e-6 && Math.abs(b - a) > 1e-6; }

// (fresh: how many of its own newest pieces the on-top rule leaves alone, at least skip. The legs
// travelled in a step lie on the pieces laid in it: a burst of late turns, rewound together, lays
// several, and a line was killed for running along the one between its own first two turns)
export function hitTest(s, ax, ay, bx, by, r, segs, skip = 2, strict = false, leave = false, fresh = skip) {
  const lv = leave ? C.LEAVE : 0;
  if (bx < ARENA.lo || by < ARENA.lo || bx > ARENA.hi || by > ARENA.hi) return { by: null, wall: true };
  const e = C.HIT_HW, eo = C.END_ON, horiz = Math.abs(ay - by) < 1e-6;
  if (Math.abs(ax - bx) < 1e-6 && horiz) return null;   // didn't move
  if (Math.abs(ax - bx) > 1e-6 && !horiz) return null;  // not a straight move (caller splits legs)
  let found = null;
  nearSegs(segs, Math.min(ax, bx) - 2, Math.min(ay, by) - 2, Math.max(ax, bx) + 2, Math.max(ay, by) + 2, g => {
    if (g.s.id === s.id && g.k >= g.n - skip) return false;
    const gh = g.y1 - g.y0 < 1e-6, gv = g.x1 - g.x0 < 1e-6;
    if (gh && gv) return false;   // zero-length piece
    // leeway: trim the tail end of the first piece and the head end of the last piece
    let x0 = g.x0, x1 = g.x1, y0 = g.y0, y1 = g.y1;
    const trimEnd = (px, py, d) => {
      if (gh) { if (Math.abs(px - x0) < 1e-6) x0 += d; else x1 -= d; }
      else { if (Math.abs(py - y0) < 1e-6) y0 += d; else y1 -= d; }
    };
    if (!strict && g.k === 0) trimEnd(g.ax, g.ay, C.TAIL_LEEWAY);
    if (x0 > x1 || y0 > y1) return false;
    let hit = false, endOn = false, px = 0, py = 0;
    if (horiz) {
      // crossing: through the inside of the piece. Grazing a corner of a line we're riding on is safe
      // (with leave: riding right on top of a line and turning off it used to kill you over a
      // fraction of a unit)
      if (gv) { const t = (x0 - ax) / (bx - ax); hit = crosses(s, t, x0 - ax, bx - ax, lv, "x", x0) && t <= 1 + 1e-9 && ay > y0 + e && ay < y1 - e; px = x0; py = ay; }
      else if (Math.abs(y0 - ay) < eo && g.k === g.n - 1 && (bx > ax ? g.bx <= g.ax : g.bx >= g.ax)) {   // head-on into its head
        const inA = ax >= x0 && ax <= x1, inB = bx >= x0 && bx <= x1;
        hit = inB && !inA; endOn = true;
      }
      else if (Math.abs(y0 - ay) <= e) { hit = !(g.s.id === s.id && g.k >= g.n - fresh) && onTop(ax, bx, x0, x1); px = Math.max(x0, Math.min(x1, bx)); py = ay; }
    } else {
      if (gh) { const t = (y0 - ay) / (by - ay); hit = crosses(s, t, y0 - ay, by - ay, lv, "y", y0) && t <= 1 + 1e-9 && ax > x0 + e && ax < x1 - e; px = ax; py = y0; }
      else if (Math.abs(x0 - ax) < eo && g.k === g.n - 1 && (by > ay ? g.by <= g.ay : g.by >= g.ay)) {
        const inA = ay >= y0 && ay <= y1, inB = by >= y0 && by <= y1;
        hit = inB && !inA; endOn = true;
      }
      else if (Math.abs(x0 - ax) <= e) { hit = !(g.s.id === s.id && g.k >= g.n - fresh) && onTop(ay, by, y0, y1); px = ax; py = Math.max(y0, Math.min(y1, by)); }
    }
    if (!hit) return false;
    // (heads meeting kill both, whatever their lengths, as on Powerline)
    found = { by: g.s, wall: false, seg: { k: g.k, n: g.n, x0: r1(g.x0), x1: r1(g.x1), y0: r1(g.y0), y1: r1(g.y1) }, piece: [g.x0, g.x1, g.y0, g.y1] };
    return true;
  });
  return found;
}


// Do any of these legs (flat x0,y0,x1,y1,fromTurn lists) cross at right angles? Touching counts,
// except right at the start of a leg (where the head was last step).
function legsCross(A, B) {
  for (let i = 0; i < A.length; i += 5) for (let j = 0; j < B.length; j += 5) {
    let ax = A[i], ay = A[i + 1], bx = A[i + 2], by = A[i + 3], cx = B[j], cy = B[j + 1], dx = B[j + 2], dy = B[j + 3];
    const ah = Math.abs(ay - by) < 1e-6, ch = Math.abs(cy - dy) < 1e-6;
    if (ah === ch) continue;
    if (!ah) { [ax, ay, bx, by, cx, cy, dx, dy] = [cx, cy, dx, dy, ax, ay, bx, by]; }   // make A the horizontal one
    const x = cx, y = ay;   // crossing point
    const ta = (x - ax) / ((bx - ax) || 1e-9), tc = (y - cy) / ((dy - cy) || 1e-9);
    if (ta > 1e-4 && ta <= 1 + 1e-9 && tc > 1e-4 && tc <= 1 + 1e-9) return true;
  }
  return false;
}

// Riding, by Powerline's rule (Dalrae's server, Server.js rubbing check): the nearest point on any
// other line within riding range of the head, measured as a circle. Every piece counts whichever way
// it runs, its ends and corners included, so two heads side by side both ride each other, and
// running up behind a tail or past a corner rides it too. (It used to be strictly level with a
// parallel piece, so the heads-level case gave nothing.)
// Pieces are axis-aligned, so the nearest point is the head clamped into the piece's box.
// Own line in between blocks a ride: a line can't draw speed from another through itself (a bot
// U-turned under its own leg to ride the player's line on the far side, 27 Oct).
export function rubCheck(s, segs) {
  const hx = s.head.x, hy = s.head.y, R = rubR(s.len), cand = [], own = [];
  nearSegs(segs, hx - R, hy - R, hx + R, hy + R, g => {
    if (g.s.id === s.id) { if (g.k < g.n - 2) own.push(g); return false; }
    const cx = hx < g.x0 ? g.x0 : hx > g.x1 ? g.x1 : hx, cy = hy < g.y0 ? g.y0 : hy > g.y1 ? g.y1 : hy;
    const d2 = (cx - hx) * (cx - hx) + (cy - hy) * (cy - hy);
    if (d2 < R * R) cand.push({ x: cx, y: cy, id: g.s.id, d: d2, hw: g.hw });
    return false;
  });
  if (cand.length > 1) cand.sort((a, b) => a.d - b.d);
  for (const c of cand) if (!own.some(g => cuts(hx, hy, c.x, c.y, g))) { c.d = Math.sqrt(c.d); return c; }
  return null;
}

// Does the stretch a→b pass through the axis-aligned piece g (ends excluded)?
function cuts(ax, ay, bx, by, g) {
  let t0 = 0.02, t1 = 0.98;
  for (const [p, d, lo, hi] of [[ax, bx - ax, g.x0, g.x1], [ay, by - ay, g.y0, g.y1]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; continue; }
    let u = (lo - p) / d, v = (hi - p) / d;
    if (u > v) [u, v] = [v, u];
    if (u > t0) t0 = u; if (v < t1) t1 = v;
    if (t0 > t1) return false;
  }
  return true;
}

function rnd(a, b) { return a + Math.random() * (b - a); }

// How much score a death gives back (Powerline's rule, from Dalrae's server): about five sixths
// of it plus 70, in tens. Lines that die within 3 s of spawning drop nothing and within 10 s a
// quarter, so suiciding fresh lines can't be farmed.
function dropScore(score, alive) {
  if (alive < 3) return 0;
  const x = Math.ceil(Math.random() * 300) / 10;
  const d = Math.max(0, Math.floor((score - (score - x) / 6 + 70) / 10) * 10);
  return alive < 10 ? Math.floor(d / 40) * 10 : d;
}

// Free distance along direction d before hitting a wall or line (others: leave our own line out).
export function rayFree(s, x, y, d, max, segs, others = false) {
  let hit = max;
  const wd = d === 0 ? ARENA.hi - x : d === 1 ? ARENA.hi - y : d === 2 ? x - ARENA.lo : y - ARENA.lo;
  if (wd < hit) hit = wd;
  const m = widthOf(s.len) / 2 + 3;
  // just after a turn the head sits inside the padding of the piece before it, which made every
  // way look blocked; that piece can only be run alongside from here, never crossed
  const lp = s.pts[s.pts.length - 1], neck = lp && Math.abs(lp.x - x) + Math.abs(lp.y - y) < 2 * m;
  const test = g => {
    if (g.s === s && (others || g.k === g.n - 1 || (neck && g.k === g.n - 2))) return false;
    const x0 = g.x0 - m - g.hw, x1 = g.x1 + m + g.hw, y0 = g.y0 - m - g.hw, y1 = g.y1 + m + g.hw;
    let t;
    if (d === 0) { if (y < y0 || y > y1 || x1 < x) return false; t = x0 - x; }
    else if (d === 2) { if (y < y0 || y > y1 || x0 > x) return false; t = x - x1; }
    else if (d === 1) { if (x < x0 || x > x1 || y1 < y) return false; t = y0 - y; }
    else { if (x < x0 || x > x1 || y0 > y) return false; t = y - y1; }
    if (t < 0) t = 0;
    if (t < hit) hit = t;
    return false;
  };
  // with a grid, only the cells along the ray (widened by the most a line can be inflated)
  if (segs.grid) {
    const w = m + C.W_MAX / 2 + 1, ex = x + DX[d] * hit, ey = y + DY[d] * hit;
    nearSegs(segs, Math.min(x, ex) - w, Math.min(y, ey) - w, Math.max(x, ex) + w, Math.max(y, ey) + w, test);
  } else for (const g of segs) test(g);
  return hit;
}

// ---- Perfect bots' look-ahead ---------------------------------------------------
// Distance along d from (x, y) to the first line centre it would cross (or the wall), up to max.
// The same crossing rule as hitTest (riding along a line is safe, right on top of it is not; a line ahead is
// crossed however close it is, since turning off a line we ride a hair beside only counts as
// leaving it back to the side we were on, which is never ahead; turning off one we ride right on
// top of counts as crossing it either way), but only the grid cells under the ray are looked at.
// Tail and head leeway are left out, which errs on the side of calling a move deadly. skip: how
// many of the mover's newest pieces don't count (2 from the head now; fewer for a run that starts
// after more turns, since each turn ages the pieces behind it: that's how a quick double turn hits
// its own neck).
function firstHit(s, x, y, d, max, segs, skip = 2, mine = false) {
  const wd = d === 0 ? ARENA.hi - x : d === 1 ? ARENA.hi - y : d === 2 ? x - ARENA.lo : y - ARENA.lo;
  let hit = Math.min(max, Math.max(0, wd));
  if (hit <= C.LEAVE) return hit;
  const horiz = !(d & 1), e = C.HIT_HW, ex = x + DX[d] * hit, ey = y + DY[d] * hit;
  nearSegs(segs, Math.min(x, ex) - 1, Math.min(y, ey) - 1, Math.max(x, ex) + 1, Math.max(y, ey) + 1, g => {
    if (g.s === s ? g.k >= g.n - skip : mine) return false;
    let t;
    // right on top of a piece running our way: blocked where we'd start going over it
    if (horiz ? g.y1 - g.y0 < 1e-6 && Math.abs(g.y0 - y) <= e : g.x1 - g.x0 < 1e-6 && Math.abs(g.x0 - x) <= e) {
      const lo = horiz ? g.x0 : g.y0, hi = horiz ? g.x1 : g.y1, p = horiz ? x : y;
      t = d < 2 ? (hi > p + 1e-6 ? Math.max(0, lo - p) : Infinity) : (lo < p - 1e-6 ? Math.max(0, p - hi) : Infinity);
      if (t < hit) hit = t;
      return false;
    }
    if (horiz) { if (g.x1 - g.x0 > 1e-6 || y <= g.y0 + e || y >= g.y1 - e) return false; t = (g.x0 - x) * DX[d]; }
    else { if (g.y1 - g.y0 > 1e-6 || x <= g.x0 + e || x >= g.x1 - e) return false; t = (g.y0 - y) * DY[d]; }
    if (t > -1e-6 && t < hit) hit = Math.max(0, t);
    return false;
  });
  return hit;
}

// Where two planned straight runs cross at right angles. A run is { x, y, d, len, t0, v }: it
// starts at (x, y) at time t0 and covers len at speed v. Returns the distance along each, or null.
function runsCross(A, B) {
  if ((A.d & 1) === (B.d & 1)) return null;   // parallel: riding, never a crossing
  let da, db;
  if (A.d & 1) { da = (B.y - A.y) * DY[A.d]; db = (A.x - B.x) * DX[B.d]; }
  else { da = (B.x - A.x) * DX[A.d]; db = (A.y - B.y) * DY[B.d]; }
  if (da <= C.LEAVE || da > A.len || db <= C.HIT_HW || db >= B.len - C.HIT_HW) return null;
  return [da, db];
}

// Who dies where runs A (length la line) and B (length lb line) cross, by the real rules: whoever
// arrives second dies, unless the first line's tail has already passed; arriving within head
// leeway of the other head is head-on (both die). 1: A dies, 2: B dies, 3: both.
// slack: B getting there first by less than this is too close to call, and counts against B.
function crossFate(A, la, B, lb, da, db, slack = 0) {
  const ta = A.t0 + da / A.v, tb = B.t0 + db / B.v, dt = ta - tb;
  if (dt >= 0 ? dt * B.v < C.HEAD_LEEWAY : -dt * A.v < C.HEAD_LEEWAY) return 3;
  if (dt > 0) return dt < slack ? 2 : dt < lb / B.v ? 1 : 0;
  return -dt < la / A.v ? 2 : 0;
}

// Average speed over the next t seconds: what's above base drains away unless riding. An eating
// streak only holds it until the gap to the next bit runs out (counting on more bits is a guess).
function cruise(s, t) {
  if (s.rub) return s.speed;
  const hold = onStreak(s) ? Math.min(t, C.EAT_GAP - (s.sinceEat ?? 9)) : 0;
  if (hold >= t) return s.speed;
  const b = baseSpeed(s.len), v0 = s.speed, T0 = (v0 - b) / C.DRAIN, u = t - hold;   // drains in a straight line to base by T0
  return (hold * v0 + (u <= T0 ? u * (v0 - C.DRAIN * u / 2) : T0 * (v0 + b) / 2 + b * (u - T0))) / t;
}

// A player's turns reach the server up to half a round trip late and are put back where they
// were made, so their line can turn up a little earlier than it looked: allow that much more.
const lagOf = o => o.human ? (o.client ? o.client.rtt : 0.1) / 2 : 0;

// Bot moves tried by the look-ahead, in seconds of its own travel: straight for a0, turn to one
// side, run l1, then turn again either way (l1 of -1: no second turn).
const PLAN_A0 = [0, 0.06, 0.12, 0.2, 0.3, 0.45];
const PLAN_L1 = [-1, 0.03, 0.06, 0.1, 0.15, 0.22, 0.32, 0.45];
// Perfect's safety check: when it may first turn on a straight-on way (latest first), and the clear
// road a way needs past the horizon to count as safe
const SAFE_A0 = [0.6, 0.45, 0.3, 0.2, 0.12, 0.06, 0.03], SAFE_END = 40;
// when the prey may turn, in seconds after it could first react
const PREY_T = [0, 0.08, 0.16, 0.26, 0.38, 0.52, 0.7];

const r1 = n => Math.round(n * 10) / 10;

// ---------------------------------------------------------------------------
// Room: the authoritative game. Hosts call connect/message/disconnect/update.
// A client's position report ("mv") as a nudge along its current leg: { along, ss } (ss: how far
// along the leg the head is), or null if it doesn't fit (different lane, nonsense numbers).
export function moveAlong(c, s, m) {
  // trail the client by a hair so the server never has us further on than our screen
  const lead = Math.max(0, Math.min(0.3, c.rtt / 2) - 0.02), D = s.dir;
  const px = +m.x + DX[D] * s.speed * lead, py = +m.y + DY[D] * s.speed * lead;
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
  if ((D === 0 || D === 2 ? Math.abs(py - s.head.y) : Math.abs(px - s.head.x)) > 1) return null;
  const lp = s.pts[s.pts.length - 1];
  const ss = (s.head.x - lp.x) * DX[D] + (s.head.y - lp.y) * DY[D];
  const lim = s.speed * 0.5 + 40;   // very large gaps are closed in steps
  return { along: Math.max(-lim, Math.min(lim, (px - s.head.x) * DX[D] + (py - s.head.y) * DY[D])), ss };
}
// Offline and tutorial rooms: the one player is local, so their reports are taken as they come.
const TRUST = {
  rttCap: 0.35,
  allow: () => true,
  move(room, c, s, m) {
    const r = moveAlong(c, s, m);
    if (r) s.shift = Math.max(r.along, -(r.ss - 0.5));
    if (Number.isFinite(+m.sp)) s.speed = Math.max(baseSpeed(s.len), Math.min(C.MAX_SPEED * (s.over ? C.OVER_CAP : 1), +m.sp));
  },
  turns: (room, s) => s.human ? { maxRewind: s.speed * (0.1 + room.stallFor()) + 10, maxAhead: s.speed * 0.5 + 20, tol: turnTol(s.speed) } : { maxRewind: 1e9, maxAhead: 1e9 },
  slack: () => 0, turned() {}, tick() {}, boost() {}, periodic() {},
  join: () => 0, died() {},
  signs: () => [],
};

export class Room {
  // opts: { mode: "ffa" | "duel", bots: count, level: "easy" | "medium" | "hard" | "perfect" }
  // Without a level, free-for-all bots are a mix of medium and hard.
  constructor(opts = {}) {
    this.mode = opts.mode === "duel" ? "duel" : "ffa";
    // what checks players' claims: the online server passes its own (src/guard.js, never sent to
    // browsers); offline and tutorial rooms trust their one local player
    this.guard = opts.guard || TRUST;
    // online: each client is only sent the lines near its own screen (see sendCulled)
    this.cull = !!opts.cull && this.mode !== "duel";
    this.serverAuth = !!opts.serverAuth;   // the server owns speed and position (see "mv"); the lab room, or ?auth offline
    this.level = LEVELS[opts.level] ? opts.level : null;
    const nBots = Math.max(0, Math.min(100, opts.bots ?? (this.mode === "duel" ? 0 : C.BOTS)));
    this.snakes = []; this.orbs = new Map(); this.clients = new Set();
    this.nextId = 1; this.orbId = 1; this.time = 0; this.tick = 0; this.ev = []; this.segs = []; this.acc = 0; this.deaths = []; this.perf = []; this.passes = []; this.errs = []; this.cheats = []; this.joins = []; this.onSession = null;
    this.og = new Map(); this.ambient = 0; this.drops = new Set();
    this.win = Math.max(1, Math.min(9, opts.win || C.DUEL_WIN));
    // a fixed size (online: small on purpose, so a 100k line about fills it) or one that follows how many lines are alive
    this.fixedSize = opts.size > 0 ? opts.size : 0;
    this.size = this.mode === "duel" ? C.DUEL_ARENA : this.fixedSize || Math.max(C.ARENA_MIN, Math.min(C.ARENA_MAX, C.ARENA_K * Math.sqrt(nBots + 1)));
    if (opts.tutorial) { this.tutorial = true; this.size = 3000; }   // room to do every step without meeting a wall
    this.useArena();
    for (let i = 0; i < C.ORB_DENSITY * this.size * this.size; i++) this.addOrb(inArena(30), inArena(30), 1, HUES[(Math.random() * HUES.length) | 0], false, C.FOOD_TTL);
    for (let i = 0; i < nBots; i++) {
      const b = makeSnake(this.nextId++, this.freshName(), HUES[(i * 5) % HUES.length], false);
      b.level = this.level || (Math.random() < 0.35 ? "medium" : "easy");
      // the online room carries exactly one Perfect bot, tagged so everyone knows what it is
      if (opts.perfectOne && i === 0) { b.level = "perfect"; b.elite = true; }
      if (b.level === "perfect" && i === 0) b.name = "Terminator";   // there's only ever one
      const looks = ["solid", "solid", "solid", "stripes", "dashed", "twin", "pulse", "fade", "tube", "circuit", "comet"];
      b.skin = looks[(Math.random() * looks.length) | 0]; b.hue2 = (b.hue + 90 + Math.random() * 180) % 360;
      const zaps = ["classic", "classic", "classic", "arc", "twin", "plasma"];
      b.spk = zaps[(Math.random() * zaps.length) | 0];
      const sk = LEVELS[b.level].skill;
      if (sk) b.skill = rnd(sk[0], sk[1]);
      this.snakes.push(b);
      if (this.mode === "duel") { b.duelist = true; continue; }
      this.spawn(b);
      b.protUntil = 0;
    }
    // start mid-game: play the room forward on its own for a while, so lines have grown and died
    // naturally instead of everyone sitting at the starting length
    if (opts.warm && this.mode === "ffa") {
      for (let t = 0; t < opts.warm; t += 1 / 20) this.step(1 / 20);
      this.ev.length = 0;
    }
    if (this.mode === "duel") this.duel = { state: "waiting", round: 0, scores: {}, t: 0, liveAt: 0, len: 0, last: 0, winner: 0, rematch: new Set() };
  }

  // Arena bounds live in a module-level object shared by every room in this isolate,
  // so each room puts its own back before doing anything.
  useArena() { ARENA.lo = (C.WORLD - this.size) / 2; ARENA.hi = ARENA.lo + this.size; }

  // Bits live in a map plus a 64-unit grid, so eating only looks near each head.
  orbCell(x, y) { return Math.floor(x / 64) * 65536 + Math.floor(y / 64); }
  // drop: left by a dead line (isn't counted as ambient). Sent with a negative value so clients can
  // tell them apart. ttl: seconds until it fades, or a [lo, hi] range. fromP: dropped by a player
  // (a bot that eats it gives it back in full when it dies, see kill()).
  addOrb(x, y, v, hue, announce = true, ttl = 0, drop = false, fromP = false) {
    const id = this.orbId++, o = { id, x, y, v, hue, drop, fromP, dieAt: ttl ? this.time + (ttl.length ? rnd(ttl[0], ttl[1]) : ttl) : 0 };
    this.orbs.set(id, o);
    const k = this.orbCell(x, y);
    let cell = this.og.get(k); if (!cell) this.og.set(k, cell = new Set());
    cell.add(o);
    if (!drop) this.ambient++;
    if (o.dieAt) this.drops.add(o);
    if (announce) this.ev.push(["o", id, Math.round(x), Math.round(y), drop ? -v : v, hue]);
  }
  removeOrb(o) {
    if (!this.orbs.delete(o.id)) return;
    const cell = this.og.get(this.orbCell(o.x, o.y)); if (cell) cell.delete(o);
    if (!o.drop) this.ambient--;
    if (o.dieAt) this.drops.delete(o);
  }

  // a bot name nobody in the room is using
  freshName() {
    const used = new Set(this.snakes.map(x => x.name));
    // (a third from the hand-picked list, the rest made up: names.js)
    const one = () => Math.random() < 0.35 ? BOT_NAMES[(Math.random() * BOT_NAMES.length) | 0] : madeName();
    for (let t = 0; t < 20; t++) { const n = one(); if (!used.has(n)) return n; }
    return one();
  }

  spawn(s) {
    buildSegs(this.snakes, this.segs);
    // the clearest of a few dozen random spots: away from every line, further still from big
    // lines' heads (no spawning in someone's path), and away from fresh deaths (whoever made the
    // kill earned that food; a new spawn landing in it isn't fair)
    const sites = (this.sites || []).filter(k => k.until > this.time);
    let x = inArena(300), y = inArena(300), best = -Infinity;
    for (let tries = 0; tries < 40; tries++) {
      const cx = inArena(300), cy = inArena(300);
      let sc = 400;
      for (const g of this.segs) {
        const dx = Math.max(g.x0 - cx, 0, cx - g.x1), dy = Math.max(g.y0 - cy, 0, cy - g.y1);
        sc = Math.min(sc, dx + dy);
        if (sc < 0) break;
      }
      for (const o of this.snakes) if (o.alive && o !== s && o.len > 600) sc = Math.min(sc, (Math.abs(o.head.x - cx) + Math.abs(o.head.y - cy)) / 2.5);
      for (const k of sites) sc = Math.min(sc, (Math.abs(k.x - cx) + Math.abs(k.y - cy)) / 2);
      if (sc > best) { best = sc; x = cx; y = cy; }
      if (sc >= 400) break;
    }
    const d = Math.abs(C.WORLD / 2 - x) > Math.abs(C.WORLD / 2 - y) ? (x < C.WORLD / 2 ? 0 : 2) : (y < C.WORLD / 2 ? 1 : 3);
    placeSnake(s, x, y, d);
    s.born = this.time; s.protUntil = this.time + C.PROTECT;
    this.ev.push(["sp", this.full(s)]);
  }

  full(s) {
    const p = [];
    for (const q of s.pts) p.push(r1(q.x), r1(q.y));
    return [s.id, s.name, s.hue, s.human ? 1 : 0, s.dir, r1(s.len), p, r1(s.head.x), r1(s.head.y), r1(s.speed), Math.max(0, r1(s.protUntil - this.time)), s.skin || "solid", s.hue2 ?? s.hue, s.hd || "droplet", s.spk || "classic", s.elite ? 1 : 0, s.kotw ? 1 : 0, s.tag || "", s.tagHue ?? -1];   // tag: a custom name tag (events, the console)
  }

  // everyone in the room without where they are: names and lengths for the leaderboard and feed
  roster() {
    const ro = [];
    for (const s of this.snakes) if (s.alive) ro.push(s.id, s.name, s.hue, s.human ? 1 : 0, s.elite ? 1 : 0, s.kotw ? 1 : 0, r1(s.len), s.kills);
    return ro;
  }
  // Interest management: a client only gets lines whose box comes near its screen (the camera
  // never shows more than 610 x 370 units either side of the centre), so a modified client can't
  // see the whole map. A line is sent in full when it comes into range and dropped ("g") when it
  // leaves. The roster and where the top two are (minimap crowns) still go to everyone.
  sendCulled(sn) {
    const alive = [], box = new Map(), chunk = new Map();
    for (let i = 0; i < sn.length; i += 10) chunk.set(sn[i], sn.slice(i, i + 10));
    for (const s of this.snakes) {
      if (!s.alive) continue;
      alive.push(s);
      let x0 = s.head.x, x1 = x0, y0 = s.head.y, y1 = y0;
      for (const p of s.pts) { if (p.x < x0) x0 = p.x; else if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; else if (p.y > y1) y1 = p.y; }
      box.set(s.id, [x0, y0, x1, y1]);
    }
    const top = alive.slice().sort((a, b) => b.len - a.len), kg = [];
    for (const s of top.slice(0, 2)) kg.push(s.id, r1(s.head.x), r1(s.head.y));
    let ids = alive.length; for (const s of alive) ids = (ids * 31 + s.id) % 1e9;
    const ro = this.tick % C.TICK_HZ === 0 || ids !== this.rosterIds ? this.roster() : undefined;   // once a second, or when someone comes or goes
    this.rosterIds = ids;
    const HW = 610 + 150, HH = 370 + 150, KEEP = 150;   // view + margin, and extra before a known line is dropped
    const head = { k: this.tick, tm: Math.round(this.time * 1000) / 1000, ar: [r1(ARENA.lo), r1(ARENA.hi)], kg, ro };
    for (const c of this.clients) {
      const known = c.known || (c.known = new Set());
      let f = c.snake && c.snake.alive ? c.snake : null;
      if (!f && c.watch) f = alive.find(s => s.id === c.watch) || null;
      if (!f && !c.snake && !c.watch) f = top[0] || null;   // a spectator who hasn't picked: the leader
      const cx = f ? f.head.x : c.lastX ?? (ARENA.lo + ARENA.hi) / 2, cy = f ? f.head.y : c.lastY ?? (ARENA.lo + ARENA.hi) / 2;
      // the camera glides to a new centre (death cam, switching who you spectate): cover where it was too, for a moment
      if (c.cx !== undefined && Math.abs(cx - c.cx) + Math.abs(cy - c.cy) > 200) { c.ox = c.cx; c.oy = c.cy; c.oUntil = this.time + 2.5; }
      c.cx = cx; c.cy = cy;
      const old = c.oUntil > this.time;
      const near = (b, m) => (b[2] > cx - HW - m && b[0] < cx + HW + m && b[3] > cy - HH - m && b[1] < cy + HH + m) ||
        (old && b[2] > c.ox - HW - m && b[0] < c.ox + HW + m && b[3] > c.oy - HH - m && b[1] < c.oy + HH + m);
      const nearPt = (x, y, m) => (Math.abs(x - cx) < HW + m && Math.abs(y - cy) < HH + m) || (old && Math.abs(x - c.ox) < HW + m && Math.abs(y - c.oy) < HH + m);
      const korbs = c.korbs || (c.korbs = new Set());
      const ev = [];
      for (const e of this.ev) {
        const k = e[0];
        if (k === "sp") continue;   // new lines arrive below, when they're in range
        if (k === "t" || k === "say" || k === "over") { if (known.has(e[1])) ev.push(e); continue; }
        // bits the same way: only ones near us, then what happens to those
        if (k === "o") { if (nearPt(e[2], e[3], 0)) { korbs.add(e[1]); ev.push(e); } continue; }
        if (k === "e" || k === "x") { if (korbs.delete(e[1])) ev.push(e); continue; }
        if (k === "k") known.delete(e[1]);
        ev.push(e);
      }
      const out = [];
      for (const s of alive) {
        const was = known.has(s.id), b = box.get(s.id), vis = s === c.snake || near(b, was ? KEEP : 0);
        if (vis && !was) { known.add(s.id); ev.push(["sp", this.full(s)]); }
        else if (!vis && was) { known.delete(s.id); ev.push(["g", s.id]); }
        if (vis) { const ch = chunk.get(s.id); if (ch) for (const v of ch) out.push(v); }
      }
      if (known.size > alive.length) for (const id of known) if (!box.has(id)) { known.delete(id); ev.push(["g", id]); }
      // bits coming into range ("os": id, x, y, value, hue each) and going out of it ("ox"), a few times a second
      if (this.tick % Math.max(1, C.TICK_HZ / 10 | 0) === 0 || !c.orbsAt) {   // ten times a second
        c.orbsAt = this.tick;
        const add = [], drop = [];
        for (const id of korbs) { const o = this.orbs.get(id); if (!o || !nearPt(o.x, o.y, KEEP)) { korbs.delete(id); drop.push(id); } }
        const scan = (x, y) => {
          for (let gx = Math.floor((x - HW) / 64); gx <= Math.floor((x + HW) / 64); gx++) for (let gy = Math.floor((y - HH) / 64); gy <= Math.floor((y + HH) / 64); gy++) {
            const cell = this.og.get(gx * 65536 + gy);
            if (cell) for (const o of cell) if (!korbs.has(o.id) && nearPt(o.x, o.y, 0)) { korbs.add(o.id); add.push(o.id, Math.round(o.x), Math.round(o.y), o.drop ? -o.v : o.v, o.hue); }
          }
        };
        scan(cx, cy); if (old) scan(c.ox, c.oy);
        if (add.length) ev.push(["os", add]);
        if (drop.length) ev.push(["ox", drop]);
      }
      c.send(JSON.stringify({ t: "s", ...head, sn: out, ev }));
    }
  }

  connect(send) {
    this.useArena();
    const c = { send, snake: null, rtt: 0.1 };
    this.clients.add(c);
    const orbs = [];
    for (const o of this.orbs.values()) orbs.push(o.id, Math.round(o.x), Math.round(o.y), o.drop ? -o.v : o.v, o.hue);
    send(JSON.stringify({ t: "w", build: BUILD, mode: this.mode, level: this.level, auth: !!this.serverAuth, cfg: C, ar: [ARENA.lo, ARENA.hi], orbs: this.cull ? [] : orbs,
      snakes: this.cull ? [] : this.snakes.filter(s => s.alive).map(s => this.full(s)), ro: this.cull ? this.roster() : undefined }));
    return c;
  }

  disconnect(c) {
    this.useArena();
    if (c.snake && c.snake.alive) this.kill(c.snake, null);
    if (c.sess && this.onSession) { try { const sg = this.guard.signs(c); if (sg.length) c.sess.suspect = sg; this.onSession(endSession(c.sess, this)); } catch (e) {} }
    c.sess = null;
    if (c.snake) this.snakes = this.snakes.filter(s => s !== c.snake);
    this.clients.delete(c);
    if (this.duel && c.snake && this.duel.state !== "over") { const P = this.duelists(); this.duel.state = "over"; this.duel.winner = P[0] ? P[0].id : 0; this.duelEvent(); }
  }

  // real players on right now
  playing() {
    let n = 0;
    for (const s of this.snakes) if (s.human && s.alive) n++;
    return n;
  }
  // Admin console (src/worker.js /admin, key-gated): one command line in, a plain object out.
  // Targets: an id, a name (any case), all, bots or humans.
  admin(line) {
    this.useArena();
    const w = String(line).trim().split(/\s+/), cmd = (w.shift() || "").toLowerCase();
    const pick = q => {
      const t = String(q || "").toLowerCase(), L = this.snakes.filter(s => !s.prop);
      if (t === "all" || t === "*") return L;
      if (t === "bots") return L.filter(s => !s.human);
      if (t === "humans" || t === "players") return L.filter(s => s.human);
      return L.filter(s => String(s.id) === t || (s.name || "").toLowerCase() === t);
    };
    const who = s => ({ id: s.id, name: s.name, human: !!s.human, level: s.level || null, alive: s.alive, len: Math.round(s.len), kills: s.kills,
      at: s.alive ? [Math.round(s.head.x), Math.round(s.head.y)] : null, prot: s.protUntil > this.time ? +(s.protUntil - this.time).toFixed(1) : 0,
      ping: s.client ? Math.round(s.client.rtt * 1000) : null, flags: s.client ? s.client.flags || 0 : null, tag: s.tag || null, account: !!(s.client && s.client.uid) });
    const live = L => L.filter(s => s.alive);
    const bot = (level, name) => {
      const b = makeSnake(this.nextId++, name || this.freshName(), HUES[(Math.random() * HUES.length) | 0], false);
      b.level = LEVELS[level] ? level : "medium"; b.skin = "solid"; b.hue2 = (b.hue + 180) % 360; b.spk = "classic";
      const sk = LEVELS[b.level].skill; if (sk) b.skill = rnd(sk[0], sk[1]);
      this.snakes.push(b); this.spawn(b); return b;
    };
    switch (cmd) {
      case "status": return { mode: this.mode, time: Math.round(this.time), arena: Math.round(this.size), fixed: this.fixedSize || null,
        events: Object.fromEntries(Object.entries(this.events || {}).map(([k, v]) => [k, k === "boss" ? { name: v.b.name, len: Math.round(v.b.len), kills: v.b.kills, alive: v.b.alive } : { left: Math.max(0, Math.round(v.end - this.time)) }])),
        terms: this.snakes.filter(s => s.event === "terms").length, scripts: this.hooks ? this.hooks.length : 0, lines: this.snakes.filter(s => s.alive).length,
        top: this.snakes.filter(s => s.alive).sort((a, b) => b.len - a.len).slice(0, 5).map(s => ({ name: s.name, len: Math.round(s.len), human: !!s.human, tag: s.tag || null })),
        humans: this.snakes.filter(s => s.human).map(who), bots: this.snakes.filter(s => !s.human && !s.prop).length,
        levels: this.snakes.filter(s => !s.human && !s.prop).reduce((m, s) => (m[s.level] = (m[s.level] || 0) + 1, m), {}), orbs: this.orbs.size };
      case "who": return pick(w[0]).map(who);
      case "say": {   // say [secs] text: a banner on every screen in the room
        const secs = /^\d+(\.\d+)?$/.test(w[0]) ? Math.min(600, +w.shift()) : 4, text = w.join(" ").slice(0, 300);
        if (!text) return { error: "say [secs] text" };
        this.ev.push(["ann", text, secs]); return { said: text, secs };
      }
      case "kill": { const L = live(pick(w[0])); for (const s of L) this.kill(s, null); return { killed: L.map(s => s.name) }; }
      case "len": {
        const n = Math.max(C.START_LEN, Math.min(1e7, +w[1] || 0)), L = live(pick(w[0]));
        for (const s of L) s.len = n; return { len: n, lines: L.map(s => s.name) };
      }
      case "prot": {   // prot target secs: can't be killed (0 ends it)
        const t = Math.max(0, Math.min(86400, +w[1] || 0)), L = live(pick(w[0]));
        for (const s of L) s.protUntil = this.time + t; return { prot: t, lines: L.map(s => s.name) };
      }
      case "tag": {   // tag T text [hue]: a name tag on those lines (tag T off removes it); shows to whoever sees them from now on
        const L = pick(w[0]), off = w[1] === "off", hue = /^\d+$/.test(w[w.length - 1]) && w.length > 2 ? +w.pop() : -1, text = off ? "" : w.slice(1).join(" ").slice(0, 24);
        for (const s of L) { s.tag = text; s.tagHue = hue; }
        return { tag: text || "off", lines: L.map(s => s.name) };
      }
      case "wipe": {   // wipe: every bit in the arena gone (the ordinary ones grow back over a few seconds)
        let n = 0;
        for (const o of [...this.orbs.values()]) { this.removeOrb(o); this.ev.push(["x", o.id]); n++; }
        if (this.events && this.events.rain) delete this.events.rain;
        this.refill = 0;
        return { wiped: n };
      }
      case "give": {   // give T n: that much length
        const n = Math.max(-1e7, Math.min(1e7, +w[1] || 0)), L = live(pick(w[0]));
        for (const s of L) s.len = Math.max(C.START_LEN, s.len + n); return { gave: n, lines: L.map(s => s.name) };
      }
      case "boss": {   // boss [len] [reward] [name]: one huge Perfect line; whoever kills it gets the reward
        if (this.events && this.events.boss) return { error: "a boss is already out" };
        const len = Math.min(1e7, +w[0] || 20000), reward = Math.min(1e7, +w[1] || 5000), name = w.slice(2).join(" ").slice(0, 32) || "BOSS";
        const b = this.eventBot(name, "perfect", len, { tag: "boss", tagHue: 45, skin: "pulse", hue: 0, hue2: 30, spk: "plasma", event: "boss" });
        b.noRespawn = true;
        const B = { b, by: null, reward };
        b.onDeath = by => { B.by = by || null; };
        (this.events || (this.events = {})).boss = B;
        this.announce(`${name} has entered the arena. Kill it for +${reward}.`, 6);
        return { boss: name, len, reward };
      }
      case "terms": {   // terms [n] [len]: more Terminators, hunting players first (they stay until "end")
        const n = Math.max(1, Math.min(100, +w[0] || 10)), len = Math.min(1e7, +w[1] || 1000);
        for (let i = 0; i < n; i++) this.eventBot("Terminator", "perfect", len, { hue: 350, hue2: 0, tag: "terminator", tagHue: 350, event: "terms" });
        this.announce(`${n} more Terminators have joined. Good luck.`, 6);
        return { terms: n, len };
      }
      case "rain": {   // rain [secs] [per second] [value]
        const secs = Math.max(1, Math.min(86400, +w[0] || 30)), rate = Math.max(1, Math.min(1000, +w[1] || 80)), value = Math.max(1, Math.min(10000, +w[2] || 2));
        (this.events || (this.events = {})).rain = { end: this.time + secs, rate, value, acc: 0 };
        this.announce(`Bit rain: ${value > 1 ? value + "× bits" : "bits"} everywhere for ${secs} seconds.`, 6);
        return { rain: secs, rate, value };
      }
      case "royale": {   // royale [secs] [final size]: no bots, the wall closes in, longest player alive at the end wins
        if (this.events && this.events.royale) return { error: "a royale is already on" };
        const secs = Math.max(1, Math.min(86400, +w[0] || 120)), fin = Math.max(0, Math.min(this.size, w[1] === undefined ? 600 : +w[1] || 0)), from = this.size, t0 = this.time;
        if (this.events && this.events.boss) delete this.events.boss;
        this.dropEventLines();
        const bots = this.snakes.filter(s => !s.human && !s.prop && !s.event);
        for (const b of bots) { b.noRespawn = true; if (b.alive) this.kill(b, null); this.snakes.splice(this.snakes.indexOf(b), 1); }
        const field = this.snakes.filter(s => s.human && s.alive).length;
        (this.events || (this.events = {})).royale = { end: t0 + secs, field, bots: bots.length, fixed: this.fixedSize, sizeAt: t => from + (fin - from) * Math.min(1, (t - t0) / secs) };
        this.announce(field >= 2 ? `Battle royale! ${field} players, one life each, the wall closes in. Last one alive wins.` : `Battle royale! One life, the wall closes in. Still alive in ${secs} s wins.`, 8);
        return { royale: secs, from: Math.round(from), to: fin, botsRemoved: bots.length };
      }
      case "end": {   // end [boss|terms|rain|royale]: stop events (all by default)
        const E = this.events || {}, which = w[0], did = [];
        if ((!which || which === "rain") && E.rain) { delete E.rain; did.push("rain"); }
        if ((!which || which === "boss") && E.boss) { delete E.boss; this.dropEventLines("boss"); did.push("boss"); }
        if (!which || which === "terms") { if (this.snakes.some(s => s.event === "terms")) did.push("terms"); this.dropEventLines("terms"); }
        if ((!which || which === "royale") && E.royale) { E.royale.end = this.time; this.eventsTick(0); did.push("royale"); }
        if (!which && this.hooks && this.hooks.length) { did.push(this.hooks.length + " scripts"); this.hooks = []; }
        return { ended: did };
      }
      case "bots": {   // bots n [level]: that many bots; extras are removed, new ones join
        this.hourly = null; this.botsOver = 0;   // (the hourly count stops once it's set by hand)
        const n = Math.max(0, Math.min(100, Math.round(+w[0]))), level = w[1];   // (100: past that the server falls behind real time)
        if (!Number.isFinite(n)) return { error: "bots n [easy|medium|hard|perfect]" };
        let B = this.snakes.filter(s => !s.human && !s.prop);
        if (level && LEVELS[level]) for (const b of B) { if (b.name === "Terminator") continue; b.level = level; const sk = LEVELS[level].skill; if (sk) b.skill = rnd(sk[0], sk[1]); }
        while (B.length > n) { const b = B.find(x => !x.alive) || B.find(x => x.name !== "Terminator") || B[0]; this.kill(b, null); this.snakes.splice(this.snakes.indexOf(b), 1); B = B.filter(x => x !== b); }
        while (B.length < n) B.push(bot(level));
        return { bots: B.length, level: level || "unchanged" };
      }
      case "spawn": {   // spawn [level] [count] [name]
        const level = LEVELS[w[0]] ? w.shift() : "medium", count = /^\d+$/.test(w[0]) ? Math.min(100, +w.shift()) : 1, name = w.join(" ").slice(0, 32);
        const made = []; for (let i = 0; i < count; i++) made.push(bot(level, name || undefined).name);
        return { spawned: made, level };
      }
      case "food": {   // food n [value] [x y]: bits, scattered or around a point
        const n = Math.max(1, Math.min(20000, +w[0] || 100)), v = Math.max(1, Math.min(10000, +w[1] || 1)), px = +w[2], py = +w[3], at = Number.isFinite(px) && Number.isFinite(py);
        for (let i = 0; i < n; i++) {
          const x = at ? Math.max(ARENA.lo + 12, Math.min(ARENA.hi - 12, px + rnd(-150, 150))) : inArena(30), y = at ? Math.max(ARENA.lo + 12, Math.min(ARENA.hi - 12, py + rnd(-150, 150))) : inArena(30);
          this.addOrb(x, y, v, HUES[(Math.random() * HUES.length) | 0], true, [60, 90], true);
        }
        return { food: n, value: v, at: at ? [px, py] : "everywhere" };
      }
      case "arena": {   // arena size | arena auto: the wall moves there over a few seconds (never onto a head)
        if (w[0] === "auto") { this.fixedSize = 0; return { arena: "auto" }; }
        const n = Math.max(1, Math.min(C.WORLD, +w[0] || 0));
        if (!+w[0]) return { error: "arena size|auto" };
        this.fixedSize = n; return { arena: n, now: Math.round(this.size) };
      }
      default: return { error: "unknown command", commands: "status, who T, say [secs] text, kill T, len T n, prot T secs, bots n [level], spawn [level] [count] [name], food n [value] [x y], arena size|auto, tag T text [hue]|off, wipe, give T n, boss [len] [reward] [name], terms [n] [len], rain [secs] [rate] [value], royale [secs] [size], end [what], kick T, coins T n, js <script> (T: id, name, all, bots, humans)" };
    }
  }

  // ---- the watchlist (src/worker.js marks c.watched): every message a watched player's game
  // sends is kept (last 3000, in memory), and anything the real game never sends is an alert,
  // as are their flags and crossings. Alerts go to room.watchOut for the worker to store for good.
  watchMsg(c, m) {
    const W = c.wlog || (c.wlog = []), t = Math.round(this.time * 100) / 100;
    W.push([t, m && typeof m === "object" ? JSON.stringify(m).slice(0, 300) : String(m).slice(0, 100)]);
    if (W.length > 3000) W.splice(0, W.length - 3000);
    if (!m || typeof m !== "object" || Array.isArray(m)) return this.watchAlert(c, "odd", "not an object: " + String(JSON.stringify(m)).slice(0, 80));
    // (kotw on "j": the server's own, added before this sees it)
    const KEYS = { j: "name hue skin hue2 head spark dev token kotw", mv: "x y d s sp", tn: "d x y s", p: "c r", perf: "fps h j", oc: "", say: "i",
      spr: "s", watch: "id", rematch: "", dr: "v" };
    const want = KEYS[m.t];
    if (want === undefined) return this.watchAlert(c, "odd", `unknown message type ${JSON.stringify(m.t)}: ${JSON.stringify(m).slice(0, 120)}`);
    const ok = new Set(["t", ...want.split(" ").filter(Boolean)]), extra = Object.keys(m).filter(k => !ok.has(k));
    if (extra.length) this.watchAlert(c, "odd", `${m.t} with extra fields ${extra.join(", ")}: ${JSON.stringify(m).slice(0, 120)}`);
    const num = k => m[k] === undefined || (typeof m[k] === "number" && Number.isFinite(m[k]));
    const bad = { mv: ["x", "y", "d", "s", "sp"], tn: ["d", "x", "y", "s"], p: ["c", "r"], say: ["i"], spr: ["s"], watch: ["id"] }[m.t];
    if (bad) { const b = bad.filter(k => !num(k)); if (b.length) this.watchAlert(c, "odd", `${m.t} with non-numbers in ${b.join(", ")}: ${JSON.stringify(m).slice(0, 120)}`); }
    if ((m.t === "mv" || m.t === "tn") && m.x === undefined) this.watchAlert(c, "odd", `${m.t} without a position: ${JSON.stringify(m).slice(0, 80)}`);
    if (m.t === "tn" && c.snake && c.snake.alive && Number.isFinite(+m.x) && Math.abs(+m.x - c.snake.head.x) + Math.abs(+m.y - c.snake.head.y) > 150)
      this.watchAlert(c, "odd", `turn placed ${Math.round(Math.abs(+m.x - c.snake.head.x) + Math.abs(+m.y - c.snake.head.y))} u from their head`);
    // bursts: more than 30 turns in a second
    if (m.t === "tn") { const B = c.wtn || (c.wtn = { t: this.time, n: 0 }); if (this.time - B.t >= 1) { if (B.n > 30) this.watchAlert(c, "burst", `${B.n} turns in a second`); B.t = this.time; B.n = 0; } B.n++; }
  }
  watchAlert(c, kind, text, gap = 10, key = text.slice(0, 40)) {
    key = kind + key; const A = c.walert || (c.walert = new Map());
    if (this.time - (A.get(key) ?? -99) < gap) return;   // the same alert once per `gap` s
    A.set(key, this.time);
    const s = c.snake;
    (this.watchOut || (this.watchOut = [])).push({ when: new Date().toISOString(), room: this.label || "main", who: c.watchName || (s && s.name) || "?", name: s && s.name, kind, text, watched: !!c.watched,
      at: s && s.alive ? [Math.round(s.head.x), Math.round(s.head.y)] : null, len: s ? Math.round(s.len) : 0, ipTag: c.ipTag || "", uid: c.uid || "" });
    if (this.watchOut.length > 500) this.watchOut.shift();
  }

  // ---- admin events (Room.admin: boss, terms, rain, royale, end) ------------------------------
  announce(text, secs = 5) { this.ev.push(["ann", String(text).slice(0, 120), secs]); }
  eventBot(name, level, len, opts = {}) {
    const b = makeSnake(this.nextId++, name || this.freshName(), opts.hue ?? HUES[(Math.random() * HUES.length) | 0], false);
    b.level = LEVELS[level] ? level : "perfect"; b.skin = opts.skin || "solid"; b.hue2 = opts.hue2 ?? (b.hue + 180) % 360; b.spk = opts.spk || "classic"; b.skill = 1;
    if (opts.tag) { b.tag = opts.tag; b.tagHue = opts.tagHue ?? -1; }
    b.event = opts.event || "event";
    this.snakes.push(b); this.spawn(b); b.len = Math.max(C.START_LEN, len); b.protUntil = this.time + 2;
    return b;
  }
  // event lines leave once dead (not mid-step: the step loops over the list)
  dropEventLines(which) {
    for (const s of this.snakes.filter(x => x.event && (!which || x.event === which))) {
      s.noRespawn = true; s.onDeath = null;
      if (s.alive) this.kill(s, null);
      this.snakes.splice(this.snakes.indexOf(s), 1);
    }
  }
  eventsTick(dt) {
    const E = this.events, t = this.time;
    if (E.rain) {
      const R = E.rain;
      if (t > R.end) { delete E.rain; this.announce("The bit rain has stopped.", 4); }
      else for (R.acc += R.rate * dt; R.acc >= 1; R.acc--) this.addOrb(inArena(30), inArena(30), R.value, HUES[(Math.random() * HUES.length) | 0], true, [40, 70], true);
    }
    if (E.boss) {
      const B = E.boss;
      if (!B.b.alive && !B.done) {
        B.done = true; delete E.boss;
        const k = B.by;
        if (k && k.human && k.alive) { k.len += B.reward; k.tag = "boss slayer"; k.tagHue = 45; this.announce(`${k.name} killed ${B.b.name}. +${B.reward}`, 8); }
        else if (k && k !== B.b) this.announce(`${B.b.name} was killed by ${k.name}.`, 6);
        else this.announce(`${B.b.name} crashed. Nobody gets the bonus.`, 6);
        this.dropEventLines("boss");
      }
    }
    if (E.royale) {
      const Y = E.royale, left = Math.ceil(Y.end - t);
      // with two or more players in it, it's over as soon as one is left
      let alive = 0, last = null; for (const s of this.snakes) if (s.human && s.alive) { alive++; last = s; }
      if (Y.field >= 2 && alive <= 1 && t < Y.end) { Y.end = t; Y.lastOne = last; }
      for (const m of [60, 30, 10, 5, 3, 2, 1]) if (left === m && Y.said !== m) { Y.said = m; this.announce(`Battle royale: ${m} s left`, m > 5 ? 3 : 1); }
      if (t >= Y.end) {
        let w = Y.lastOne && Y.lastOne.alive ? Y.lastOne : null;
        if (!w) for (const s of this.snakes) if (s.human && s.alive && (!w || s.len > w.len)) w = s;
        delete E.royale; this.fixedSize = Y.fixed;
        // win: the winner's screen gets the victory card, everyone else a banner (and watchers can play again)
        if (w) { w.tag = "royale winner"; w.tagHue = 140; w.protUntil = t + 5; this.ev.push(["win", w.id, w.name, "Battle royale", Y.field]); this.announce(`${w.name} wins the battle royale!`, 8); }
        else this.announce("Battle royale over: nobody made it.", 8);
        while (this.snakes.filter(s => !s.human && !s.prop && !s.event).length < Y.bots) { const b = this.eventBot(null, Math.random() < 0.35 ? "medium" : "easy", C.START_LEN); b.event = null; b.protUntil = 0; }
      }
    }
  }

  // Tutorial: put a line in the room. pts run tail to head; it never thinks or respawns.
  // prop: it stands still. Otherwise it drives straight at a fixed speed.
  addLine(pts, dir, { prop = false, speed = 0, name = "", hue = 220 } = {}) {
    const s = makeSnake(this.nextId++, name, hue, false);
    s.alive = true; s.dir = dir; s.pts = pts.slice(0, -1).map(p => ({ ...p })); s.head = { ...pts[pts.length - 1] };
    let len = 0; for (let i = 1; i < pts.length; i++) len += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
    s.len = len; s.prop = prop; s.noThink = true; s.think = 1e9; s.fixSpeed = prop ? 0 : speed; s.speed = s.fixSpeed || C.BASE;
    s.protUntil = 0; s.born = this.time; s.prev = { ...s.head }; s.turns0 = 0; s.skin = "solid"; s.hue2 = hue;
    this.snakes.push(s); this.ev.push(["sp", this.full(s)]);
    return s;
  }
  removeLine(s) {
    if (s.alive) { s.alive = false; this.ev.push(["k", s.id, 0, r1(s.len), 0, 0, r1(s.head.x), r1(s.head.y), 1]); }
    this.snakes = this.snakes.filter(x => x !== s);
  }
  // A player's life is over: hand what they did to whoever records progress (the worker; offline
  // and tutorial rooms have no one, so nothing counts there).
  endLife(c) {
    const L = c.life; c.life = null;
    if (!L || !this.onProgress) return;
    L.alive = this.time - L.start;
    const duel = !!this.duel;
    this.onProgress(c, {
      // 1v1 kills don't add to the kill totals (two accounts could just feed each other)
      games: 1, kills: duel ? 0 : L.kills, kingKills: duel ? 0 : L.kingKills, bits: L.bits, overcharges: L.oc, timePlayed: Math.round(L.alive),
      dist: Math.round(L.dist), rideTime: Math.round(L.rideAll), grown: duel ? 0 : Math.round(L.maxLen - C.START_LEN),
      coinsEarned: duel ? 0 : lifeCoins(L), bestLen: duel ? 0 : Math.round(L.maxLen), bestKills: duel ? 0 : L.kills,
    }, L);
  }
  overcharge(s) {
    if (s.human && s.client && s.client.sess) s.client.sess.oc++;
    if (s.human && s.client && s.client.life) s.client.life.oc++;
    s.charge = 0; s.overAt = this.time; s.overUntil = this.time + C.OVER_TIME; s.over = true;
    s.speed = Math.min(C.MAX_SPEED * C.OVER_CAP, s.speed + C.OVER_BOOST);
    if (s.human) this.guard.boost(this, s);
    this.ev.push(["over", s.id, r1(s.head.x), r1(s.head.y)]);
  }
  // Something looked off: keep a short log for /debug/cheats. Nobody is kicked or banned.
  flag(c, kind, detail) {
    if (c.sess) c.sess.flags++;
    // every flag goes to the alerts feed (#alerts): a watched player's each time, anyone else's once a minute per kind
    this.watchAlert(c, "flag", `${kind}: ${String(detail || "").slice(0, 80)}`, c.watched ? 10 : 60, kind);
    const n = c.snake ? c.snake.name : "?", k = n + kind, now = this.time;
    this.flagAt = this.flagAt || new Map();
    if (now - (this.flagAt.get(k) || -99) < 5) { c.flags = (c.flags || 0) + 1; return; }   // one entry per 5 s per kind
    this.flagAt.set(k, now);
    this.cheats.push({ when: new Date().toISOString(), name: n, kind, detail, total: (c.flags = (c.flags || 0) + 1) });
    // kept with the session too, which is saved for good (the list above goes when the room restarts)
    if (c.sess) { const fl = c.sess.flagLog || (c.sess.flagLog = []); if (fl.length < 20) fl.push([Math.round((Date.now() - c.sess.start) / 1000), kind, String(detail || "").slice(0, 60)]); }
    if (this.cheats.length > 200) this.cheats.shift();
  }

  // Pass-through watch, independent of hitTest (which can't catch its own holes): after each step,
  // the newest two pieces of every line against everything near them. Two living lines crossing,
  // where either is a player's, gets checked again a second later (a player's crash waits a short
  // grace) and, if both still live, goes in /debug/passes with what each line was doing.
  crossWatch(segs) {
    const E = 0.01, now = this.time, pend = this.xpend || (this.xpend = []), seen = this.xseen || (this.xseen = new Map());
    const info = q => ({ name: q.name, human: !!q.human, len: r1(q.len), speed: r1(q.speed), dir: q.dir, head: [r1(q.head.x), r1(q.head.y)],
      pts: q.pts.slice(-3).map(p => [r1(p.x), r1(p.y)]), born: r1(now - q.born), doom: q.doom ? r1(q.doom.t - now) : null,
      rtt: q.client ? Math.round(q.client.rtt * 1000) : null, client: q.cpos ? { at: [r1(q.cpos.x), r1(q.cpos.y)], d: q.cpos.d, ageMs: Math.round((now - q.cpos.at) * 1000) } : null });
    for (const s of this.snakes) {
      if (!s.alive) continue;
      const P = s.pts, n = P.length;
      for (let k = Math.max(0, n - 2); k < n; k++) {
        const a = P[k], b = k + 1 < n ? P[k + 1] : s.head, ah = Math.abs(a.y - b.y) < 1e-9;
        nearSegs(segs, Math.min(a.x, b.x) - 1, Math.min(a.y, b.y) - 1, Math.max(a.x, b.x) + 1, Math.max(a.y, b.y) + 1, g => {
          const o = g.s;
          if (!o.alive || (o === s && Math.abs(g.k - k) < 2) || !(s.human || o.human)) return false;
          const gh = g.y1 - g.y0 < 1e-9;
          if (gh === ah) return false;
          const H = ah ? [Math.min(a.x, b.x), Math.max(a.x, b.x), a.y] : [g.x0, g.x1, g.y0], V = ah ? [g.y0, g.y1, g.x0] : [Math.min(a.y, b.y), Math.max(a.y, b.y), a.x];
          if (!(V[2] > H[0] + E && V[2] < H[1] - E && H[2] > V[0] + E && H[2] < V[1] - E)) return false;
          const key = `${s.id}:${o.id}:${Math.round(V[2])}:${Math.round(H[2])}`;
          if (seen.has(key)) return false;
          seen.set(key, now);
          pend.push({ at: now + 1, s, o, bs: s.born, bo: o.born, prot: s.protUntil > now || o.protUntil > now, x: r1(V[2]), y: r1(H[2]), when: new Date().toISOString(), a: info(s), b: info(o), piece: [k === n - 1 ? "head" : "neck", g.k === g.n - 1 ? "head" : g.k === 0 ? "tail" : "body"] });
          return false;
        });
      }
    }
    for (let i = pend.length - 1; i >= 0; i--) {
      const p = pend[i];
      if (now < p.at) continue;
      pend.splice(i, 1);
      // (a late turn put back before the line undoes a crossing: only one still on the mover's path counts)
      if (p.s.alive && p.s.born === p.bs && p.o.alive && p.o.born === p.bo && onPath(p.s, p.x, p.y)) {
        // the referee (27 Oct): through the middle of a line and still alive a second later is a
        // hole in the hit test, whatever made it (an exploit, lag, a bug), so the line dies now.
        // Tails and heads keep their leeway; spawn protection is allowed through.
        // (report only since 28 Oct 23:2x: under server authority it killed Lonsters four times for
        // crossings his own screen never showed; this.refereeKills turns killing back on)
        const out = !!this.refereeKills && !p.prot && p.piece[1] === "body" && !this.tutorial;
        this.passes.push({ when: p.when, kind: "cross", name: p.s.name, through: p.o.name, at: [p.x, p.y], pieces: p.piece, a: p.a, b: p.b, refereed: out });
        for (const q of [p.s, p.o]) if (q.client && (q.client.watched || q === p.s)) this.watchAlert(q.client, "cross", `${p.s.name} through ${p.o === p.s ? "own line" : p.o.name} (${p.piece.join("/")})${out ? ", killed by the referee" : ", NOT caught"}`);
        if (this.passes.length > 100) this.passes.shift();
        if (out) { if (p.s.client) this.flag(p.s.client, "through", `${p.o === p.s ? "own line" : p.o.name} at ${p.x},${p.y}`); this.kill(p.s, p.o); }
      }
    }
    if (seen.size > 2000) for (const [k, t] of seen) if (now - t > 5) seen.delete(k);
  }

  message(c, m) {
    this.useArena();
    if (c.watched) this.watchMsg(c, m);
    if (!this.guard.allow(this, c, m)) return;
    if (m.t === "j") {
      // the guard may ask for a wait first (anti-bot: quick deaths in a row, or joining too often)
      // a battle royale is one life each: anyone out (or arriving) watches until it's over
      const roy = this.events && this.events.royale;
      if (roy && !(c.snake && c.snake.alive)) { c.send(JSON.stringify({ t: "royale", s: Math.max(1, Math.ceil(roy.end - this.time)) })); return; }
      const wait = this.guard.join(this, c);
      if (wait > 0) { c.send(JSON.stringify({ t: "cool", s: Math.ceil(wait) })); return; }
      const name = String(m.name || "").replace(/[^\p{L}\p{N} _.\-!?]/gu, "").trim().slice(0, 16) || "Unnamed";
      const hue = Number.isFinite(+m.hue) ? ((Math.round(+m.hue) % 360) + 360) % 360 : 188;
      const skin = /^[a-z]{1,12}$/.test(m.skin || "") ? m.skin : "solid";
      const hd = /^[a-z]{1,12}$/.test(m.head || "") ? m.head : "droplet";
      const spk = /^[a-z]{1,12}$/.test(m.spark || "") ? m.spark : "classic";
      const hue2 = Number.isFinite(+m.hue2) ? ((Math.round(+m.hue2) % 360) + 360) % 360 : hue;
      if (this.duel) {
        // 1v1: two seats; rounds are started by the room, not by joining
        if (!c.snake) {
          if (this.duelists().length >= 2) { c.send(JSON.stringify({ t: "full" })); return; }
          if (!c.sess) { c.sess = newSession(this, name, m); c.sess.lives = 1; }
          c.snake = makeSnake(this.nextId++, name, hue, true); c.snake.client = c; c.snake.duelist = true; c.snake.skin = skin; c.snake.hue2 = hue2; c.snake.hd = hd; c.snake.spk = spk; this.snakes.push(c.snake);
          c.send(JSON.stringify({ t: "you", id: c.snake.id }));
          this.duelEvent();
        }
        return;
      }
      if (!c.snake) {
        c.snake = makeSnake(this.nextId++, name, hue, true); c.snake.client = c; this.snakes.push(c.snake);
        // who came to play (real players only), for /debug/joins
        this.joins.push({ when: new Date().toISOString(), name, ip: c.ipTag || undefined }); if (this.joins.length > 300) this.joins.shift();
      }
      if (!c.sess) c.sess = newSession(this, name, m);
      if (c.snake.alive) return;
      c.snake.lives = (c.snake.lives || 0) + 1;
      c.sess.lives++; c.sess.name = name; c.sess.look = [skin, hd, spk];
      c.life = { kills: 0, kingKills: 0, bits: 0, oc: 0, maxLen: C.START_LEN, start: this.time, rideRun: 0, rideNow: 0, rideAll: 0, dist: 0, maxBoost: 0, top: false, rainbow: isRainbow(name) };
      c.snake.name = name; c.snake.hue = hue; c.snake.skin = skin; c.snake.hue2 = hue2; c.snake.hd = hd; c.snake.spk = spk; c.snake.kotw = !!m.kotw;
      c.snake.mv = c.sess.mv || (c.sess.mv = mvNew());   // how they move, for bots (mvStep)
      this.spawn(c.snake);
      c.send(JSON.stringify({ t: "you", id: c.snake.id }));
    } else if (m.t === "tn") {
      const s = c.snake;
      // (a turn placed at a position that isn't a number made the line's head NaN: invisible on
      // every screen while its pieces still killed, uh_oh in a royale, 28 Oct)
      if (!Number.isFinite(+m.x) || !Number.isFinite(+m.y)) { this.flag(c, "bad-number", "tn " + JSON.stringify([m.x, m.y]).slice(0, 40)); return; }
      if (s && s.alive && s.tq.length < 16) s.tq.push({ d: m.d & 3, x: +m.x, y: +m.y, seq: m.s | 0, at: this.serverAuth && Number.isFinite(+m.at) ? +m.at : undefined });
      // a turn that turns up just after its line was killed: how late, for the death report (a turn
      // held up behind a lost packet looks like this; the client's "dr" comes after it, in order)
      else if (s && !s.alive && s.deathRec && this.time - s.deadAt < 2 && !s.deathRec.turnAfterKillMs) s.deathRec.turnAfterKillMs = Math.round((this.time - s.deadAt) * 1000);
    } else if (m.t === "mv") {
      // the client owns its along-track position and speed, within limits
      const s = c.snake;
      if (!Number.isFinite(+m.x) || !Number.isFinite(+m.y)) { this.flag(c, "bad-number", "mv " + JSON.stringify([m.x, m.y]).slice(0, 40)); return; }
      if (s && s.alive) s.cpos = { x: +m.x, y: +m.y, d: m.d & 3, at: this.time, lead: Math.max(0, Math.min(0.3, c.rtt / 2) - 0.02) };
      if (!s || !s.alive || s.tq.length || s.ack !== (m.s | 0) || s.dir !== (m.d & 3)) return;
      // server authority (the lab room for now): the server moves the line at its own speed and the
      // client follows it (main.js reconcile); a report is kept for the records, nothing more
      if (this.serverAuth) return;
      this.guard.move(this, c, s, m);
    } else if (m.t === "dr") {
      // what the client saw when it died; attach to its latest report
      const r = [...this.deaths].reverse().find(d => c.snake && d.name === c.snake.name && !d.clientView);
      if (r) { r.clientView = JSON.parse(JSON.stringify(m.v || null).slice(0, 4000)); if (this.onDeath) this.onDeath(r); }
    } else if (m.t === "watch") {
      c.watch = m.id | 0;   // spectating: which line to centre this client's view on
    } else if (m.t === "rematch") {
      if (this.duel && c.snake) this.duel.rematch.add(c.snake.id);
    } else if (m.t === "perf") {
      if (c.sess && Number.isFinite(+m.fps) && c.sess.fps.length < 300) c.sess.fps.push(Math.round(+m.fps));
      if (c.sess && Array.isArray(m.h)) {
        const hl = c.sess.hl || (c.sess.hl = []), pn = +m.pn || 0;
        for (const h of m.h.slice(0, 60)) {
          if (!h || typeof h !== "object") continue;
          if (!h.gap) c.sess.hitches++;
          // [secs into session, "frame" ms cpu lines | "net" gap lines]
          if (hl.length < 40) hl.push([Math.round((Date.now() - c.sess.start - (pn && +h.at ? pn - h.at : 0)) / 100) / 10, h.gap ? "net" : "frame", Math.round(+h.gap || +h.ms || 0), h.gap ? +h.lines || 0 : +h.cpu || 0, h.gap ? undefined : +h.lines || 0]);
        }
      }
      if (Array.isArray(m.h)) for (const h of m.h.slice(0, 60)) { this.perf.push({ name: c.snake ? c.snake.name : "?", fps: m.fps, ...h }); }
      if (this.perf.length > 400) this.perf.splice(0, this.perf.length - 400);
      // the client's journal (errors, screens, clicks, settings, connection, deaths): kept with the session
      if (c.sess && Array.isArray(m.j)) {
        const J = c.sess.j || (c.sess.j = []);
        for (const e of m.j.slice(0, 100)) if (Array.isArray(e) && J.length < 600) J.push(JSON.stringify(e).length < 400 ? e : [e[0], e[1], "(too long)"]);
        for (const e of m.j) if (Array.isArray(e) && e[1] === "err") { this.errs.push({ when: new Date().toISOString(), name: c.snake ? c.snake.name : c.sess.name, e }); if (this.errs.length > 200) this.errs.shift(); }
        // a line that went through the player on their screen (main.js seeThrough): next to the server's own crossings
        for (const e of m.j) if (Array.isArray(e) && e[1] === "thru") { this.passes.push({ when: new Date().toISOString(), kind: "screen", name: c.snake ? c.snake.name : c.sess.name, e: e.slice(2) }); if (this.passes.length > 100) this.passes.shift(); }
      }
    } else if (m.t === "oc") {
      // the client fills its own bar from its own view, so allow a little slack against ours
      const s = c.snake;
      if (s && s.alive && !(s.overUntil > this.time) && (s.charge || 0) >= 0.85) this.overcharge(s);
      else c.send(JSON.stringify({ t: "ocno" }));
    } else if (m.t === "say") {
      const s = c.snake;
      if (s && s.alive && this.time - s.talkAt >= C.TALK_COOLDOWN && m.i >= 0 && m.i < TALK.length) { s.talkAt = this.time; this.ev.push(["say", s.id, m.i | 0]); if (c.sess) c.sess.chats++; }
    } else if (m.t === "spr") {
      // our own ping coming back: round trip measured on the server clock (best of the last few)
      const rt = this.time - (+m.s);
      if (rt >= 0 && rt < 5) { (c.rtts = c.rtts || []).push(rt); if (c.rtts.length > 6) c.rtts.shift(); c.rtt = Math.min(this.guard.rttCap, Math.min(...c.rtts)); }
    } else if (m.t === "p") {
      if (c.sess && m.r > 0 && c.sess.rtt.length < 600) c.sess.rtt.push(Math.min(5000, m.r | 0));
      c.send(JSON.stringify({ t: "p", c: m.c }));
    }
  }

  // Apply queued human turns, rewinding to the client's turn spot when lagging.
  humanTurns(s) {
    let turned = false;
    while (s.tq.length) {
      const t = s.tq[0];
      // how far back a lagging turn may be placed, and how far ahead it may wait: the guard's call
      const lim = this.guard.turns(this, s);
      let tx = t.x, ty = t.y;
      // server authority: a turn stamped with the moment it was made goes where this line was at that
      // moment, by its own record; one made "in the future" (the client runs half a ping ahead) waits
      if (t.at !== undefined) {
        if (t.at > this.time + 1e-6 && t.at < this.time + 0.6) break;
        const back = Math.max(0, (s.odo || 0) - this.odoAt(s, Math.min(t.at, this.time)));
        tx = s.head.x - DX[s.dir] * back; ty = s.head.y - DY[s.dir] * back;
        // then toward the spot the player's screen had, if it's on this run and close
        const D = s.dir, ex = t.x - tx, ey = t.y - ty;
        if (lim.tol && Number.isFinite(ex) && Number.isFinite(ey) && Math.abs(ex * DY[D]) + Math.abs(ey * DX[D]) < 2) {
          const e = ex * DX[D] + ey * DY[D], c = Math.max(-lim.tol, Math.min(lim.tol, e));
          tx += DX[D] * c; ty += DY[D] * c;
          const x = s.client && s.client.sess;
          if (x && (x.terr || (x.terr = [])).length < 400) x.terr.push(Math.round(e * 10) / 10);
        }
      }
      const res = turnAt(s, t.d, tx, ty, lim.maxRewind, lim.maxAhead);
      this.guard.turned(this, s, res, lim);
      if (res.r === "wait") break;
      s.tq.shift(); s.ack = t.seq;
      if (res.r === "ok") { turned = true; const p = s.pts[s.pts.length - 1]; this.ev.push(["t", s.id, r1(p.x), r1(p.y), s.dir]); }
    }
    return turned;
  }

  // how far a line had run at server time t (its record goes back about two seconds)
  odoAt(s, t) {
    const H = s.oh;
    if (!H || !H.length) return s.odo || 0;
    if (t <= H[0]) return H[1];
    for (let i = H.length - 2; i >= 0; i -= 2) if (H[i] <= t) {
      const t1 = H[i + 2], o1 = H[i + 3];
      return t1 === undefined ? H[i + 1] : H[i + 1] + (o1 - H[i + 1]) * (t - H[i]) / (t1 - H[i]);
    }
    return H[1];
  }

  kill(s, by) {
    if (!s.alive) return;
    if (s.onDeath) { const f = s.onDeath; s.onDeath = null; try { f(by); } catch (e) {} }
    if (s.client) { const c = s.client; c.watch = by && by !== s ? by.id : 0; c.lastX = s.head.x; c.lastY = s.head.y; if (!this.duel) this.guard.died(this, c, this.time - s.born, (!by || by === s) && !(this.events && this.events.royale)); }
    {
      // where the drops land: farmable for the next few seconds
      let x = s.head.x, y = s.head.y, n = 1;
      for (const p of s.pts) { x += p.x; y += p.y; n++; }
      this.sites = (this.sites || []).filter(k => k.until > this.time);
      this.sites.push({ x: x / n, y: y / n, until: this.time + 8, worth: s.len });
    }
    if (s.human) {
      // death report, for chasing "died for no reason"
      const d = s.doom || {}, p = s.pts, n = p.length;
      this.deaths.push({ when: new Date().toISOString(), name: s.name, len: r1(s.len), speed: r1(s.speed),
        reason: by === s ? "self" : by ? "line" : d.wall ? "wall" : "left", killer: by && by !== s ? by.name : null,
        hitSeg: d.seg || null, killerHead: by && by !== s ? { x: r1(by.head.x), y: r1(by.head.y), dir: by.dir, prot: by.protUntil > this.time } : null,
        crash: d.x !== undefined ? { x: r1(d.x), y: r1(d.y), dir: d.dir } : null, head: { x: r1(s.head.x), y: r1(s.head.y), dir: s.dir },
        prev: d.prev || null, graceMs: d.at !== undefined ? Math.round((this.time - d.at) * 1000) : null, behind: d.behind ?? null, extended: d.extended || 0, caught: d.caught || 0, slackMs: d.slack !== undefined ? Math.round(d.slack * 1000) : null,
        client: s.cpos ? { x: r1(s.cpos.x), y: r1(s.cpos.y), d: s.cpos.d, ageMs: Math.round((this.time - s.cpos.at) * 1000) } : null,
        rttMs: s.client ? Math.round(s.client.rtt * 1000) : null, pending: s.tq.length, ack: s.ack,
        path: p.slice(Math.max(0, n - 6)).map(q => [r1(q.x), r1(q.y)]), arena: [r1(ARENA.lo), r1(ARENA.hi)], clientView: null });
      s.deathRec = this.deaths[this.deaths.length - 1];
      if (this.deaths.length > 60) this.deaths.shift();
    }
    s.alive = false; s.deadAt = this.time;
    const ss = s.human && s.client && s.client.sess;
    if (ss) {
      ss.best = Math.max(ss.best, Math.round(s.len));
      if (ss.deaths.length < 200) ss.deaths.push([Math.round(s.len), r1(this.time - s.born), by === s ? "self" : by ? by.name : s.doom && s.doom.wall ? "wall" : "left"]);
    }
    if (by && by !== s && by.human && by.client && by.client.sess) by.client.sess.kills++;
    if (by && by !== s && by.human && by.client && by.client.life) {
      let king = true;
      for (const q of this.snakes) if (q.alive && q !== s && q.len > s.len) { king = false; break; }
      by.client.life.kills++; if (king) by.client.life.kingKills++;
    }
    if (s.human && s.client && s.client.life) this.endLife(s.client);
    const path = s.pts.concat([s.head]);
    // lots of small bits along the body; under half the length comes back, unless it dupes
    const dupe = s.len <= C.DUPE_MAX_LEN && Math.random() < C.DUPE_CHANCE;
    const worth = C.DROP_V;   // a dupe drops three times as many bits, not bits worth three times as much
    const alive = this.time - s.born, score = s.len - C.START_LEN;
    // halfway between our old 91% and Powerline's rule (which also covers the short-life anti-farm part)
    const ours = alive < 3 ? 0 : alive < 10 ? score * C.DROP_OLD / 4 : score * C.DROP_OLD;
    // (Powerline's rule counts score at 10 a bit; ours is in length)
    let bits = (ours / C.ORB_LEN + dropScore(score * 10 / C.ORB_LEN, alive) / 10) / 2 / C.DROP_V;
    // bots give back what they grew from players' drops like a player would, and the rest at DROP_BOT
    // (farming bots stays slow, but a bot that ate your line doesn't swallow most of it)
    if (!s.human) { const p = Math.min(score, s.fromP || 0); bits *= score > 0 ? (p + (score - p) * C.DROP_BOT) / score : C.DROP_BOT; }
    if (dupe) bits *= C.DUPE_MULT;
    let total = 0;
    for (let i = 0; i < path.length - 1; i++) total += Math.abs(path[i + 1].x - path[i].x) + Math.abs(path[i + 1].y - path[i].y);
    const step = bits >= 1 ? total / Math.floor(bits) : Infinity;
    if (dupe) this.ev.push(["dupe", s.id, r1(s.head.x), r1(s.head.y)]);
    let carry = 0;
    const lo = ARENA.lo + 10, hi = ARENA.hi - 10, on = s.speed * C.DROP_AHEAD;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1];
      const d = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
      // each bit is thrown on the way that piece of the line was going (tail to head)
      const ux = d ? (b.x - a.x) / d : 0, uy = d ? (b.y - a.y) / d : 0;
      let t = carry;
      for (; t < d; t += step) {
        const f = t / d;
        const hue = isRainbow(s.name) ? (Math.random() * 360) | 0 : (Math.round(s.hue + rnd(-22, 22)) + 360) % 360;
        const x = a.x + (b.x - a.x) * f + ux * on + rnd(-10, 10), y = a.y + (b.y - a.y) * f + uy * on + rnd(-10, 10);
        this.addOrb(Math.max(lo, Math.min(hi, x)), Math.max(lo, Math.min(hi, y)), worth, hue, true, C.DROP_TTL, true, !!s.human);
      }
      carry = t - d;
    }
    if (by && by !== s && by.alive) {
      by.kills++;
      // bots gloat a moment later, like a person typing, not on the same frame
      if (!by.human && Math.random() < 0.3 && this.time - by.talkAt > C.TALK_COOLDOWN) { by.talkAt = this.time; by.sayAt = this.time + 0.9 + Math.random() * 1.6; by.sayI = Math.random() < 0.5 ? 1 : 0; }
    }
    // [8] marks a removal (not a death); [9] is the killer's kill count now, for streak milestones
    this.ev.push(["k", s.id, by === s ? -1 : by ? by.id : 0, r1(s.len), s.kills, r1(this.time - s.born), r1(s.head.x), r1(s.head.y), 0, by && by !== s ? by.kills : 0, s.name]);   // (the name: a line that spawned and died between roster updates showed as "?")
  }

  botThink(s) {
    const hx = s.head.x, hy = s.head.y, segs = this.segs;
    const opts = [s.dir, (s.dir + 1) & 3, (s.dir + 3) & 3];
    const free = opts.map(d => rayFree(s, hx, hy, d, 900, segs));
    let tx = null, ty = null;
    if (s.aggro > 0.65) {
      let best = 480;
      for (const o of this.snakes) {
        if (o === s || !o.alive || this.fresh(o)) continue;
        const d = Math.abs(o.head.x - hx) + Math.abs(o.head.y - hy);
        if (d < best) { best = d; const lead = 70 + o.speed * 0.5; tx = o.head.x + DX[o.dir] * lead; ty = o.head.y + DY[o.dir] * lead; }
      }
    }
    const food = tx === null && s.len < 3000 ? this.foodFor(s, LEVELS.easy) : null;
    if (food) { tx = food.x; ty = food.y; }
    else if (tx === null && s.len < 3000) {
      let best = 700;
      for (const o of this.orbs.values()) {
        const d = Math.abs(o.x - hx) + Math.abs(o.y - hy) - (o.drop ? 150 : 60);
        if (d < best) { best = d; tx = o.x; ty = o.y; }
      }
    }
    if (tx === null) { tx = C.WORLD / 2 + rnd(-600, 600); ty = C.WORLD / 2 + rnd(-600, 600); }
    const dx = tx - hx, dy = ty - hy;
    const prefs = food ? [this.foodDir(s, food)] : Math.abs(dx) > Math.abs(dy) ? [dx > 0 ? 0 : 2, dy > 0 ? 1 : 3] : [dy > 0 ? 1 : 3, dx > 0 ? 0 : 2];
    const danger = (0.3 + 0.5 * s.skill) * s.speed + 18;
    let choice = s.dir, escape = false;
    if (free[0] < danger) {
      escape = true;
      let bi = 0;
      for (let i = 1; i < 3; i++) if (free[i] > free[bi] + rnd(-6, 6)) bi = i;
      choice = opts[bi];
    } else if (s.travel >= (food && food.cost < 200 ? Math.min(s.commit, 25) : s.commit) && (!s.rub || food || Math.random() < 0.3)) {
      // keep riding a line when on one; otherwise head for the target
      for (const p of prefs) {
        const i = opts.indexOf(p);
        if (i >= 0 && free[i] > danger * 1.8) { choice = p; break; }
      }
    }
    // shut in by our own line: the room each way leads to decides
    const rw = this.roomWays(s, opts);
    if (rw) {
      const pick = this.roomPick(s, opts, rw);
      if (pick === 0 && rw.f[0] > 8 + s.speed * 0.12 / s.skill) choice = s.dir;
      else if (pick > 0) { choice = opts[pick]; escape = true; }
      else if (choice !== s.dir && !this.roomOk(rw, opts.indexOf(choice))) choice = s.dir;
    }
    if (choice !== s.dir) {
      const r = turnNow(s, choice);
      if (r === "ok") {
        this.ev.push(["t", s.id, r1(s.head.x), r1(s.head.y), s.dir]);
        // hold the new direction for a stretch before choosing to turn again (no zigzags)
        s.travel = 0; s.commit = escape ? 25 : food ? 25 : 70 + Math.random() * 220;
      }
    }
  }

  // ---- smart bots (hard, perfect) -------------------------------------------------
  // Occupancy grid of every line, rebuilt once per tick when a smart bot needs it.
  buildGrid() {
    const cs = 16, lo = ARENA.lo, n = Math.ceil((ARENA.hi - lo) / cs) + 1;
    if (!this.grid || this.grid.n !== n) this.grid = { n, cs, cells: new Uint8Array(n * n), seen: new Uint32Array(n * n), q: new Int32Array(n * n), stamp: 0 };
    const G = this.grid; G.lo = lo; G.cells.fill(0);
    const cell = v => Math.max(0, Math.min(n - 1, Math.floor((v - lo) / cs)));
    for (const g of this.segs) {
      const x0 = cell(g.x0), x1 = cell(g.x1), y0 = cell(g.y0), y1 = cell(g.y1);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) G.cells[y * n + x] = 1;
    }
    this.gridTick = this.tick;
  }
  // A finer grid for long lines' coil checks (the rows a long line lays down inside its own
  // pockets are often closer than 16 apart, and the coarse grid sees nothing but wall there).
  // Each cell also keeps whose line it is (-1: more than one) and how far from that line's tail
  // its newest bit is: the tail has to move on that far before the cell is open again.
  buildCoilGrid() {
    const cs = 8, lo = ARENA.lo, n = Math.ceil((ARENA.hi - lo) / cs) + 1;
    // (made once, big enough for the largest arena: the arena resizes all the time, and new arrays
    // this size several times a second cost more than everything else here)
    if (!this.cgrid || this.cgrid.cells.length < n * n) {
      const N = Math.max(n, Math.ceil(C.ARENA_MAX / cs) + 1) ** 2;
      this.cgrid = { cs, cells: new Uint8Array(N), seen: new Uint32Array(N), q: new Int32Array(N), stamp: 0, own: new Int16Array(N), age: new Float32Array(N), par: new Int32Array(N), used: [] };
    }
    // (only the cells set last time are cleared: most of the arena is empty)
    const G = this.cgrid, used = G.used; G.lo = lo; G.n = n;
    for (const k of used) G.cells[k] = 0;
    used.length = 0;
    const cell = v => Math.max(0, Math.min(n - 1, Math.floor((v - lo) / cs)));
    this.snakes.forEach((o, i) => { o.gi = i + 1; });
    let cur = null, acc = 0;
    for (const g of this.segs) {
      if (g.s !== cur) { if (cur) cur.body = acc; cur = g.s; acc = 0; }
      const x0 = cell(g.x0), x1 = cell(g.x1), y0 = cell(g.y0), y1 = cell(g.y1), id = g.s.gi, fwd = g.bx + g.by >= g.ax + g.ay;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const k = y * n + x;
        // (the piece's furthest point inside this cell, from its tail end)
        const a = acc + (x0 === x1 ? (fwd ? Math.min(g.by, lo + (y + 1) * cs) - g.ay : g.ay - Math.max(g.by, lo + y * cs))
          : (fwd ? Math.min(g.bx, lo + (x + 1) * cs) - g.ax : g.ax - Math.max(g.bx, lo + x * cs)));
        if (!G.cells[k]) { G.cells[k] = 1; G.own[k] = id; G.age[k] = a; used.push(k); }
        else if (G.own[k] !== id) G.own[k] = -1;
        else if (a > G.age[k]) G.age[k] = a;
      }
      acc += g.x1 - g.x0 + g.y1 - g.y0;
    }
    if (cur) cur.body = acc;
    this.cgridTick = this.tick;
  }

  // How much open floor can be reached from (x, y), up to limit cells.
  space(x, y, limit) {
    if (this.gridTick !== this.tick) this.buildGrid();
    const G = this.grid, n = G.n;
    const cx = Math.floor((x - G.lo) / G.cs), cy = Math.floor((y - G.lo) / G.cs);
    if (cx < 0 || cy < 0 || cx >= n || cy >= n) return 0;
    const start = cy * n + cx;
    if (G.cells[start]) return 0;
    const st = ++G.stamp; let head = 0, tail = 0, count = 0;
    G.q[tail++] = start; G.seen[start] = st;
    while (head < tail && count < limit) {
      const c = G.q[head++]; count++;
      const x0 = c % n, y0 = (c / n) | 0;
      if (x0 > 0) { const k = c - 1; if (G.seen[k] !== st && !G.cells[k]) { G.seen[k] = st; G.q[tail++] = k; } }
      if (x0 < n - 1) { const k = c + 1; if (G.seen[k] !== st && !G.cells[k]) { G.seen[k] = st; G.q[tail++] = k; } }
      if (y0 > 0) { const k = c - n; if (G.seen[k] !== st && !G.cells[k]) { G.seen[k] = st; G.q[tail++] = k; } }
      if (y0 < n - 1) { const k = c + n; if (G.seen[k] !== st && !G.cells[k]) { G.seen[k] = st; G.q[tail++] = k; } }
    }
    return count;
  }

  // ---- coils: long lines boxing themselves in ----------------------------------------
  // A long line inside a pocket of its own making only lives if the pocket opens (its tail moves
  // on) before it has filled it. pocket floods the grid from the seed cells, up to limit cells, and
  // sets G.pn (cells reached), G.pt (how far s goes before a wall of it opens: our own line's walls
  // once our tail is past them, others' at their speed; Infinity for the arena wall) and G.pc (the
  // open cell beside that wall). With par, G.par keeps the way back to the seeds; with roomy, the
  // fill stops at the first cell with open floor all round it (G.po, else -1).
  pocket(s, seeds, ns, limit, par = false, roomy = false) {
    const G = this.cgrid, n = G.n, cells = G.cells, own = G.own, seen = G.seen, q = G.q;
    const st = ++G.stamp, grow = Math.max(0, s.len - (s.body || 0));
    let head = 0, tail = 0, best = Infinity, bc = -1, bk = -1;
    for (let j = 0; j < ns; j++) { const c = seeds[j]; if (seen[c] !== st && !cells[c]) { seen[c] = st; q[tail++] = c; if (par) G.par[c] = -1; } }
    // a wall cell: how soon it opens (each cell looked at once per fill)
    const wall = (k, c) => {
      if (seen[k] === st) return;
      seen[k] = st;
      const o = own[k];
      if (o <= 0 || cells[k] === 2) return;   // (2: a run coilLook is trying out)
      const w = this.snakes[o - 1];
      const t = w === s ? G.age[k] + grow : (G.age[k] + Math.max(0, w.len - (w.body || 0))) * s.speed / Math.max(C.BASE, w.speed);
      if (t < best) { best = t; bc = c; bk = k; }
    };
    G.po = -1;
    while (head < tail && head < limit) {
      const c = q[head++], x0 = c % n, y0 = (c / n) | 0;
      if (roomy && this.roomy(x0, y0)) { G.po = c; break; }
      for (let m = 0; m < 4; m++) {
        if (m === 0 ? x0 === 0 : m === 1 ? x0 === n - 1 : m === 2 ? y0 === 0 : y0 === n - 1) continue;
        const k = m === 0 ? c - 1 : m === 1 ? c + 1 : m === 2 ? c - n : c + n;
        if (cells[k]) { wall(k, c); continue; }
        if (seen[k] !== st) { seen[k] = st; q[tail++] = k; if (par) G.par[k] = c; }
      }
    }
    G.pn = head; G.pt = best; G.pc = bc; G.pk = bk;
    return head;
  }
  // How a long line fares in the pocket the seeds are in: spare travel once it has waited for the
  // first wall to open (Infinity: the floor goes on past what this line could fill; negative: it
  // fills the pocket first and dies there). A cell is worth about 6 units of travel (rows kept a
  // cell apart, less the turns).
  spare(s, seeds, ns) {
    const lim = Math.min(3000, Math.ceil((s.len + 300) / 6));
    const got = this.pocket(s, seeds, ns, lim);
    if (!got) return null;
    return got >= lim ? Infinity : got * 6 - this.cgrid.pt;
  }
  // Does our own line ring (x, y): straight out every way but back (-1: every way), within max,
  // it comes to its own line? Only then can (x, y) be in a pocket of our own, so it's the quick
  // check before a flood.
  ringed(s, x, y, back, max) {
    for (let d = 0; d < 4; d++) {
      if (d === back) continue;
      const ex = x + DX[d] * max, ey = y + DY[d] * max, horiz = !(d & 1);
      const hit = nearSegs(this.segs, Math.min(x, ex) - 1, Math.min(y, ey) - 1, Math.max(x, ex) + 1, Math.max(y, ey) + 1, g => {
        if (g.s !== s) return false;
        if (horiz) return g.x1 - g.x0 < 1e-6 && y >= g.y0 && y <= g.y1 && (g.x0 - x) * DX[d] > 0 && (g.x0 - x) * DX[d] < max;
        return g.y1 - g.y0 < 1e-6 && x >= g.x0 && x <= g.x1 && (g.y0 - y) * DY[d] > 0 && (g.y0 - y) * DY[d] < max;
      });
      if (!hit) return false;
    }
    return true;
  }
  // For each way (opts), the spare left in the pocket we'd be in once we've run a little way down
  // it and then turned whichever way is best: a run that closes off the mouth of a pocket shows up
  // here, before we're inside. Kept for a few steps (pockets don't change that fast).
  coilLook(s, opts, free) {
    const hx = s.head.x, hy = s.head.y;
    if (s.lk && s.lkDir === s.dir && this.time - s.lkAt < 0.08 && Math.abs(hx - s.lkX) + Math.abs(hy - s.lkY) < 12) return s.lk;
    const out = s.lk || (s.lk = [0, 0, 0]), mark = this.coilMark || (this.coilMark = []), seeds = this.coilSeeds || (this.coilSeeds = [0, 0, 0]);
    let G = null, n = 0, cs = 8, lo = 0, cells = null;
    const cellAt = (x, y) => { const cx = Math.floor((x - lo) / cs), cy = Math.floor((y - lo) / cs); return cx < 0 || cy < 0 || cx >= n || cy >= n ? -1 : cy * n + cx; };
    for (let i = 0; i < 3; i++) {
      const d = opts[i];
      if (free[i] < cs) { out[i] = null; continue; }
      // the run: a little over half a second, stopping short of whatever is in the way
      const D = Math.max(0, Math.min(free[i] - 20, s.speed * 0.5 + 40)), ex = hx + DX[d] * D, ey = hy + DY[d] * D;
      // (pockets worth worrying about are smaller than a quarter of the line, and short rays are cheap)
      if (!this.ringed(s, ex, ey, (d + 2) & 3, Math.min(600, s.len / 4))) { out[i] = Infinity; continue; }
      // (the fine grid only once there's a flood to do)
      if (!G) { if (this.cgridTick !== this.tick) this.buildCoilGrid(); G = this.cgrid; n = G.n; cs = G.cs; lo = G.lo; cells = G.cells; }
      mark.length = 0;
      for (let t = 0; t <= D; t += cs / 2) { const k = cellAt(hx + DX[d] * t, hy + DY[d] * t); if (k >= 0 && !cells[k]) { cells[k] = 2; mark.push(k); } }
      let best = null;
      // then on (if the run stopped short of nothing), or off to either side where there's room
      for (const e of [d, (d + 1) & 3, (d + 3) & 3]) {
        if (e === d ? free[i] < D + 30 : rayFree(s, ex, ey, e, 20, this.segs) < 12) continue;
        const k = cellAt(ex + DX[e] * cs, ey + DY[e] * cs);
        if (k < 0 || cells[k]) continue;
        seeds[0] = k;
        const sp = this.spare(s, seeds, 1);
        if (sp !== null && (best === null || sp > best)) best = sp;
        if (best === Infinity) break;
      }
      for (const k of mark) cells[k] = 0;
      out[i] = best;
    }
    s.lkDir = s.dir; s.lkAt = this.time; s.lkX = hx; s.lkY = hy;
    return out;
  }
  // Is cell (x, y) of the fine grid in the open: nothing within ROOMY cells of it either way? (A
  // summed-area table of the grid, made once a tick when someone asks.)
  roomy(x, y) {
    const G = this.cgrid, n = G.n, R = 4, m = n + 1;
    if (x < R || y < R || x >= n - R || y >= n - R) return false;
    if (G.satTick !== this.cgridTick || !G.sat) {
      const S = G.sat && G.sat.length >= m * m ? G.sat : (G.sat = new Int32Array(Math.max(m, Math.ceil(C.ARENA_MAX / G.cs) + 2) ** 2)), cells = G.cells;
      for (let j = 0; j < n; j++) { let row = 0; for (let i = 0; i < n; i++) { row += cells[j * n + i] ? 1 : 0; S[(j + 1) * m + i + 1] = S[j * m + i + 1] + row; } }
      G.satTick = this.cgridTick;
    }
    const S = G.sat, x0 = x - R, x1 = x + R + 1, y0 = y - R, y1 = y + R + 1;
    return S[y1 * m + x1] - S[y0 * m + x1] - S[y1 * m + x0] + S[y0 * m + x0] === 0;
  }
  // Shut in a pocket we'd fill before it opens: the way to the wall that opens first (where our
  // tail is moving off), taken early, while there's room to get there. Otherwise, cramped among
  // our own rows: the way to open floor (the nearest cell that's roomy). As a point a few cells
  // along it to head for; null when there's open floor close by. Steering into the middle of a
  // cramped spot (each turn towards the longest ray) is how long lines wound themselves up and died.
  wayOut(s, opts, free) {
    if (s.outAt > this.time - 0.1) return s.out;
    s.outAt = this.time; s.out = null;
    if (this.cgridTick !== this.tick) this.buildCoilGrid();
    const G = this.cgrid, n = G.n, cs = G.cs, lo = G.lo, seeds = this.coilSeeds || (this.coilSeeds = [0, 0, 0]);
    let ns = 0;
    for (let i = 0; i < 3; i++) {
      if (free[i] < cs) continue;
      const x = s.head.x + DX[opts[i]] * cs, y = s.head.y + DY[opts[i]] * cs, cx = Math.floor((x - lo) / cs), cy = Math.floor((y - lo) / cs);
      if (cx >= 0 && cy >= 0 && cx < n && cy < n) seeds[ns++] = cy * n + cx;
    }
    const lim = Math.min(3000, Math.ceil((s.len + 300) / 6));
    if (!ns) return null;
    let got = this.pocket(s, seeds, ns, lim, true), end = got < lim && got * 6 < G.pt ? G.pc : -1;
    if (end < 0) { got = this.pocket(s, seeds, ns, lim, true, true); end = G.po >= 0 ? G.po : got < lim ? G.pc : -1; }
    if (end < 0) return null;
    // back from there to where we are, and a waypoint four cells out
    const path = this.coilPath || (this.coilPath = []);
    path.length = 0;
    for (let c = end; c >= 0 && path.length <= lim; c = G.par[c]) path.push(c);
    if (G.po >= 0 && path.length <= 6) return null;   // open floor right here
    // (right beside the wall that opens first: aim at the wall cell itself, the way through)
    const t = G.po < 0 && path.length <= 2 ? G.pk : path[Math.max(0, path.length - 5)];
    return s.out = { x: lo + (t % n + 0.5) * cs, y: lo + (((t / n) | 0) + 0.5) * cs };
  }

  // ---- room ahead: one flood per way, for long lines among their own rows -------------------
  // Open floor reachable from cell k0 (d0 cells out from the head), on the fine grid, where a
  // line's cell counts as open once its tail has left it by the time we could get there (that
  // is what makes following our own tail safe). Cells reached, up to lim.
  roomFrom(s, k0, d0, lim) {
    const G = this.cgrid, n = G.n, cs = G.cs, cells = G.cells, own = G.own, age = G.age, seen = G.seen, q = G.q;
    const dist = G.dist && G.dist.length >= cells.length ? G.dist : (G.dist = new Int32Array(cells.length));
    const st = ++G.stamp, grow = Math.max(0, s.len - (s.body || 0));
    let head = 0, tail = 0;
    q[tail++] = k0; seen[k0] = st; dist[k0] = d0;
    while (head < tail && tail < lim) {
      const c = q[head++], x0 = c % n, y0 = (c / n) | 0, far = (dist[c] + 1) * cs;
      for (let m = 0; m < 4; m++) {
        if (m === 0 ? x0 === 0 : m === 1 ? x0 === n - 1 : m === 2 ? y0 === 0 : y0 === n - 1) continue;
        const k = m === 0 ? c - 1 : m === 1 ? c + 1 : m === 2 ? c - n : c + n;
        if (seen[k] === st) continue;
        if (cells[k]) {
          if (cells[k] === 2) continue;
          const o = own[k];
          if (o <= 0) continue;
          const w = this.snakes[o - 1];
          if (!w) continue;
          const t = w === s ? age[k] + grow : (age[k] + Math.max(0, w.len - (w.body || 0))) * s.speed / Math.max(C.BASE, w.speed);
          if (t > far) continue;   // (still there when we'd arrive; maybe open by a longer way)
        }
        seen[k] = st; dist[k] = dist[c] + 1; q[tail++] = k;
      }
    }
    return Math.min(tail, lim);
  }
  // Room each way (opts) for a long line shut in by its own line (or its line and the wall):
  // [cells straight, right, left] (-1: no way), and lim (enough room to hold the whole line).
  // null when it isn't shut in. Rules that steer by rays wind a line further into its own coils;
  // this counts the floor each way actually leads to. Kept for a few steps.
  roomWays(s, opts) {
    if (s.len < 500) return null;
    const hx = s.head.x, hy = s.head.y;
    if (s.rwAt > this.time - 0.1 && s.rwDir === s.dir && Math.abs(hx - s.rwX) + Math.abs(hy - s.rwY) < 20) return s.rw;
    s.rwAt = this.time; s.rwDir = s.dir; s.rwX = hx; s.rwY = hy; s.rw = null;
    const R = Math.min(900, s.len / 3), segs = this.segs;
    const hit = [0, 0, 0];
    for (let i = 0; i < 3; i++) hit[i] = firstHit(s, hx, hy, opts[i], R, segs, 2, true);
    // (open somewhere: not shut in by our own line; the usual rules handle the rest)
    if (hit[0] >= R || hit[1] >= R || hit[2] >= R) return null;
    // also the way back, from just behind the head
    if (firstHit(s, hx - DX[s.dir] * 4, hy - DY[s.dir] * 4, (s.dir + 2) & 3, R, segs, 2, true) >= R) return null;
    if (this.cgridTick !== this.tick) this.buildCoilGrid();
    const G = this.cgrid, n = G.n, cs = G.cs, lo = G.lo, lim = Math.min(2000, Math.ceil(s.len / 6) + 60);
    const out = s.rwOut || (s.rwOut = { c: [-1, -1, -1], k: [-1, -1, -1], f: [0, 0, 0], lim: 0, hit });
    out.lim = lim; out.hit = hit;
    // each way: run on it for about half a second (marking the run as line: that's how a pocket
    // gets shut with us inside), then carry on or turn off at the end, whichever has most room
    const mark = this.coilMark || (this.coilMark = []), v = s.speed;
    const cellAt = (x, y) => { const cx = Math.floor((x - lo) / cs), cy = Math.floor((y - lo) / cs); return cx < 0 || cy < 0 || cx >= n || cy >= n ? -1 : cy * n + cx; };
    for (let i = 0; i < 3; i++) {
      const d = opts[i], f = out.f[i] = firstHit(s, hx, hy, d, 240, segs, 2);
      out.c[i] = -1; out.k[i] = -1;
      if (f <= 6) continue;
      const D = Math.max(0, Math.min(f - 10, v * 0.5 + 30)), ex = hx + DX[d] * D, ey = hy + DY[d] * D;
      mark.length = 0;
      for (let t = cs; t <= D; t += cs / 2) { const k = cellAt(hx + DX[d] * t, hy + DY[d] * t); if (k >= 0 && !G.cells[k]) { G.cells[k] = 2; mark.push(k); } }
      let best = -1, st = -1;
      for (const e of [d, (d + 1) & 3, (d + 3) & 3]) {
        if (best >= lim) break;
        // (the first open cell before that way crosses anything)
        const fe = e === d ? f - D : firstHit(s, ex, ey, e, 2 * cs + 4, segs, 1);
        if (fe < 4) continue;
        let k = -1;
        for (let j = 1; j <= 2 && k < 0; j++) { const t = Math.min(cs * j, fe - 3), c = cellAt(ex + DX[e] * t, ey + DY[e] * t); if (c < 0) break; if (!G.cells[c]) k = c; if (t < cs * j) break; }
        if (k < 0 || G.seen[k] === st) continue;
        const got = this.roomFrom(s, k, Math.round(D / cs) + 1, lim);
        st = G.stamp;
        if (got > best) best = got;
      }
      for (const k of mark) G.cells[k] = 0;
      out.c[i] = best; out.k[i] = best < 0 ? -1 : 0;
    }
    return s.rw = out;
  }
  // What the room says to do: the way to turn now (an index into opts), -1 to carry on as the
  // rules like, or -2: any turn but straight on is a mistake. A way with enough room is fine; when
  // none has, the most room wins, and close calls go to whichever way heads for our own tail.
  roomPick(s, opts, rw) {
    const c = rw.c, lim = rw.lim;
    let bi = 0;
    for (let i = 1; i < 3; i++) if (c[i] > c[bi]) bi = i;
    if (c[bi] < 0) return -1;
    if (c[0] >= lim) return -1;
    if (c[bi] >= lim) return bi === 0 ? -1 : bi;
    // none roomy: close calls (within a fifth) go to the way towards our tail, which keeps opening
    const t = s.pts[0], hx = s.head.x, hy = s.head.y;
    let best = -1, bd = Infinity;
    for (let i = 0; i < 3; i++) {
      if (c[i] < 0 || c[i] < c[bi] * 0.8) continue;
      const d = Math.abs(hx + DX[opts[i]] * 40 - t.x) + Math.abs(hy + DY[opts[i]] * 40 - t.y) - (i === 0 ? 30 : 0);
      if (d < bd) { bd = d; best = i; }
    }
    // (no zigzags: straight on, when it's a close call too, until we've gone a little way)
    if (best > 0 && c[0] >= c[bi] * 0.8 && (s.travel || 0) < 40) return 0;
    return best;
  }
  // May a long line turn to opts[i]? Not into much less room than the best way has.
  roomOk(rw, i) {
    if (!rw) return true;
    const c = rw.c, m = Math.max(c[0], c[1], c[2]);
    return c[i] >= rw.lim || c[i] >= m * 0.8;
  }

  // Where other heads are about to be, as short obstacle pieces.
  // where other heads will be soon, as walls; foresee = how far ahead (seconds) we look
  // skip: a line whose path ahead isn't a danger to us (a hunter's own prey: crossing just in front
  // of their head is the kill, and only they can run into us there)
  ghostSegs(s, foresee = 0.35, skip = null) {
    const out = [];
    for (const o of this.snakes) {
      if (o === s || o === skip || !o.alive || Math.abs(o.head.x - s.head.x) + Math.abs(o.head.y - s.head.y) > 600) continue;
      // only heads coming our way matter; ones heading off are no threat
      if (DX[o.dir] * (s.head.x - o.head.x) + DY[o.dir] * (s.head.y - o.head.y) <= 0) continue;
      const ex = o.head.x + DX[o.dir] * o.speed * foresee, ey = o.head.y + DY[o.dir] * o.speed * foresee;
      out.push({ s: { id: -1 }, k: 0, n: 9, hw: 0, x0: Math.min(o.head.x, ex), x1: Math.max(o.head.x, ex), y0: Math.min(o.head.y, ey), y1: Math.max(o.head.y, ey) });
    }
    return out;
  }

  // A player level with us a few units over can put a line across our nose before we could react:
  // their turns reach us up to half a round trip late (and are put back where they were made).
  // That cut is added as a wall at their head, across our lane, so we don't sit in the gap beside
  // a player's head (riding them close from just behind is how chasers got cut). Parallel and
  // head-on lanes only: one crossing ours is already in ghostSegs.
  cutGhosts(s, L, out) {
    const hx = s.head.x, hy = s.head.y, fx = DX[s.dir], fy = DY[s.dir], react = (L.think ? L.think[1] : 0) + 1 / 60 + 0.02;
    for (const o of this.snakes) {
      if (o === s || !o.alive || !o.human || ((o.dir ^ s.dir) & 1) || Math.abs(o.head.x - hx) + Math.abs(o.head.y - hy) > 120) continue;
      const dx = o.head.x - hx, dy = o.head.y - hy, a = dx * fx + dy * fy, l = dy * fx - dx * fy, r = react + lagOf(o);
      if (Math.abs(l) > o.speed * r + 4 || a < -2 || a > s.speed * r + 15) continue;
      const k = -Math.sign(l || 1) * (Math.abs(l) + 12), ex = o.head.x - fy * k, ey = o.head.y + fx * k;
      out.push({ s: { id: -1 }, k: 0, n: 9, hw: 0, x0: Math.min(o.head.x, ex), x1: Math.max(o.head.x, ex), y0: Math.min(o.head.y, ey), y1: Math.max(o.head.y, ey) });
    }
    return out;
  }

  // A player who only just spawned or is still small: bots don't go after them (they can
  // still run into them). New players were getting farmed within seconds of joining.
  fresh(o) { return o.human && (this.time - o.born < 30 || o.len < 250); }

  // The bit most worth going for within R: what it's worth (dropped bits and bits in a clump count
  // for more: eating them within EAT_GAP of each other is a streak, the only way past riding
  // speed) over the way there (one in our lane costs its distance, one off to the side a turn, one
  // behind us a lot more). The best few are checked for a clear road (straight on till level
  // with it, then across) and for open floor around them: bits inside our own coils are how
  // long lines spiralled in and died. Returns { id, x, y, a, l, cost } (a: how far ahead, l: how
  // far to the side, signed towards dir + 1) or null.
  pickFood(s, R, clump = 0.4) {
    const room = s.len < 500 ? 0 : Math.min(400, Math.round(s.len / 16 * 2));   // (short lines can't coil)
    const hx = s.head.x, hy = s.head.y, D = s.dir, fx = DX[D], fy = DY[D], mR = magnetR(s.len) * 0.7;
    const top = this.foodTop || (this.foodTop = [null, null, null]), ts = [0, 0, 0];
    top[0] = top[1] = top[2] = null;
    const cx0 = Math.floor((hx - R) / 64), cx1 = Math.floor((hx + R) / 64), cy0 = Math.floor((hy - R) / 64), cy1 = Math.floor((hy + R) / 64);
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
      const cell = this.og.get(cx * 65536 + cy);
      if (!cell || !cell.size) continue;
      const dens = clump * (cell.size - 1);
      for (const o of cell) {
        const dx = o.x - hx, dy = o.y - hy, a = dx * fx + dy * fy, l = Math.abs(dy * fx - dx * fy);
        const cost = Math.abs(a) + l + (l > mR ? 25 : 0) + (a < 0 ? 80 - 2 * a : 0);
        if (cost > R) continue;
        const sc = (o.v * (o.drop ? 2 : 1) + dens) / (cost + 40);
        if (sc <= ts[2]) continue;
        let i = 2;
        while (i > 0 && sc > ts[i - 1]) { ts[i] = ts[i - 1]; top[i] = top[i - 1]; i--; }
        ts[i] = sc; top[i] = o;
      }
    }
    for (const o of top) {
      if (!o) break;
      const dx = o.x - hx, dy = o.y - hy, a = dx * fx + dy * fy, l = dy * fx - dx * fy;
      // the road there: on to level with it, then across to it
      const run = Math.max(0, a);
      if (run > 0 && rayFree(s, hx, hy, D, run + 20, this.segs) < run + 10) continue;
      if (Math.abs(l) > mR && rayFree(s, hx + fx * run, hy + fy * run, l > 0 ? (D + 1) & 3 : (D + 3) & 3, Math.abs(l) + 20, this.segs) < Math.abs(l) + 10) continue;
      if (room && s.len < 600 && this.space(o.x, o.y, room) < room) continue;
      // a long line: not in a pocket it would fill before it opens (a big pocket of our own is
      // fine for a line that can't fill it; a small one is how long lines curled up and died)
      if (s.len >= 600 && this.ringed(s, o.x, o.y, -1, Math.min(600, s.len / 4))) {
        if (this.cgridTick !== this.tick) this.buildCoilGrid();
        const G = this.cgrid, cx = Math.floor((o.x - G.lo) / G.cs), cy = Math.floor((o.y - G.lo) / G.cs), sd = this.foodSeed || (this.foodSeed = [0]);
        if (cx < 0 || cy < 0 || cx >= G.n || cy >= G.n) continue;
        sd[0] = cy * G.n + cx;
        const sp = G.cells[sd[0]] ? null : this.spare(s, sd, 1);
        if (sp !== null && sp < 0) continue;
      }
      return { id: o.id, x: o.x, y: o.y, a, l, cost: Math.abs(a) + Math.abs(l), mR };
    }
    return null;
  }
  // pickFood, kept between thinks: the same bit is followed until it's gone, with a fresh look
  // every so often (more often mid-streak, when the next bit has to come quickly)
  foodFor(s, L) {
    const f = s.food;
    if (f && this.time < s.foodAt && this.orbs.has(f.id)) {
      const dx = f.x - s.head.x, dy = f.y - s.head.y, fx = DX[s.dir], fy = DY[s.dir];
      f.a = dx * fx + dy * fy; f.l = dy * fx - dx * fy; f.cost = Math.abs(f.a) + Math.abs(f.l);
      return f;
    }
    s.foodAt = this.time + ((s.sinceEat ?? 9) < C.EAT_GAP ? 0.05 : 0.2);
    return s.food = this.pickFood(s, L.food, L.clump);
  }
  // Which way to go for a bit picked by pickFood: straight on while it's in our lane or still
  // ahead, across once we're level with it (one turn, not a staircase of them)
  foodDir(s, f) {
    if (Math.abs(f.l) <= f.mR && f.a > 0) return s.dir;
    if (f.a > 4) return s.dir;
    return f.l > 0 ? (s.dir + 1) & 3 : (s.dir + 3) & 3;
  }

  // Who to hunt: the nearest line within reach, players treated like anyone else. Bots switch
  // targets now and then so it isn't relentless.
  // Heat: how big the biggest player is, 0 (up to 2k) .. 1 (25k and up). Bots get smarter, faster
  // and go after that player as it rises, so a big player always has something to push against.
  updateHeat() {
    let big = null;
    for (const o of this.snakes) if (o.human && o.alive && (!big || o.len > big.len)) big = o;
    this.big = big; this.heat = big ? Math.max(0, Math.min(1, (big.len - 2000) / 23000)) : 0;
  }
  levelFor(s) {
    const order = ["easy", "medium", "hard", "perfect"], i = order.indexOf(s.level || "medium");
    return order[Math.min(3, (i < 0 ? 1 : i) + Math.floor((this.heat || 0) * 3))];
  }
  // the big player, if a bot should go for them now (more often and from further, the hotter it is)
  bigTarget(s) {
    const b = this.big, h = this.heat || 0;
    if (!b || !h || b === s || !b.alive || b.protUntil > this.time) return null;
    const d = Math.abs(b.head.x - s.head.x) + Math.abs(b.head.y - s.head.y);
    return d < 700 + 1300 * h && Math.random() < 0.25 + 0.6 * h ? b : null;
  }

  // Perfect bots: the nearest real player within reach, always (spawn protection still counts)
  huntPlayer(s) {
    // Terminator goes for the longest player in the room; with no player about, the king (the
    // longest line, the next one down when that's itself). New lines are still left alone.
    if (s.name === "Terminator") {
      let k = null, p = null;
      for (const o of this.snakes) if (o !== s && o.alive && !(o.protUntil > this.time) && !this.fresh(o)) {
        if (!k || o.len > k.len) k = o;
        if (o.human && (!p || o.len > p.len)) p = o;
      }
      if (p) k = p;
      if (k) { s.hunt = k; s.huntUntil = this.time + 1; return k; }
    }
    let best = null, bd = 2200;
    for (const o of this.snakes) {
      if (!o.human || !o.alive || o.protUntil > this.time || this.fresh(o)) continue;
      const d = Math.abs(o.head.x - s.head.x) + Math.abs(o.head.y - s.head.y);
      if (d < bd) { bd = d; best = o; }
    }
    if (best) { s.hunt = best; s.huntUntil = this.time + 1; }
    return best;
  }

  victim(s, keen) {
    if (s.huntUntil > this.time) return s.hunt && s.hunt.alive ? s.hunt : null;
    // between hunts: a few seconds of eating
    if (s.hunt !== undefined && s.hunt !== null) { s.hunt = null; s.huntUntil = this.time + 2 + Math.random() * 3; return null; }
    if (Math.random() > keen) { s.hunt = null; s.huntUntil = this.time + 2; return null; }
    const big = this.bigTarget(s);
    if (big) { s.hunt = big; s.huntUntil = this.time + 4 + Math.random() * 4; return big; }
    let best = null, bd = 380;
    for (const o of this.snakes) {
      if (o === s || !o.alive || o.protUntil > this.time || this.fresh(o)) continue;
      let king = true;
      for (const q of this.snakes) if (q.alive && q.len > o.len) { king = false; break; }
      const d = Math.abs(o.head.x - s.head.x) + Math.abs(o.head.y - s.head.y) - (king ? 120 : 0);
      if (d < bd) { bd = d; best = o; }
    }
    s.hunt = best; s.huntUntil = this.time + (best ? 3 + Math.random() * 3 : 1);
    return best;
  }

  // A point in front of an opponent that we can reach before they do.
  cutTarget(s, slack, only = null) {
    let best = only || this.bigTarget(s), bd = best ? -1 : 700;
    for (const o of this.snakes) {
      if (o === s || !o.alive || this.fresh(o)) continue;
      const d = Math.abs(o.head.x - s.head.x) + Math.abs(o.head.y - s.head.y);
      if (d < bd) { bd = d; best = o; }
    }
    if (!best) return null;
    const o = best;
    if (only) {
      // hunters: the crossing they can make with the least time to spare, so it lands just before
      // the player gets there (arriving early only gives them time to turn away)
      let pick = null, spare = Infinity;
      for (let t = 0.15; t <= 2.5; t += 0.05) {
        const px = o.head.x + DX[o.dir] * o.speed * t, py = o.head.y + DY[o.dir] * o.speed * t;
        if (px < ARENA.lo + 20 || py < ARENA.lo + 20 || px > ARENA.hi - 20 || py > ARENA.hi - 20) break;
        const sp = t - (Math.abs(px - s.head.x) + Math.abs(py - s.head.y)) / s.speed;
        if (sp >= slack && sp < spare) { spare = sp; pick = { x: px + DX[o.dir] * 6, y: py + DY[o.dir] * 6 }; }
      }
      return pick;
    }
    for (let t = 0.3; t <= 2.5; t += 0.1) {
      const px = o.head.x + DX[o.dir] * o.speed * t, py = o.head.y + DY[o.dir] * o.speed * t;
      if (px < ARENA.lo + 20 || py < ARENA.lo + 20 || px > ARENA.hi - 20 || py > ARENA.hi - 20) break;
      if ((Math.abs(px - s.head.x) + Math.abs(py - s.head.y)) / s.speed < t - slack) return { x: px + DX[o.dir] * 25, y: py + DY[o.dir] * 25 };
    }
    return null;
  }

  // Other lines near the prey and where they'll be over the next H seconds, as [run, length, firm]
  // triples. Firm: a hunter in the middle of a kill plan, which it will see through (that's how
  // hunters close the doors for each other). Everyone else is a guess (carrying straight on):
  // good enough to keep out of their way, not to count on them for a kill.
  // (prey: left out, and the centre of the search; without one, everyone around s counts)
  // (The list and its run objects are reused from call to call: use them before the next call.)
  planMovers(s, prey, H) {
    const out = this.mvOut || (this.mvOut = []), pool = this.mvPool || (this.mvPool = []), c = prey || s, px = c.head.x, py = c.head.y;
    let n = 0;
    const put = (x, y, d, len, t0, v, lag) => {
      const r = pool[n] || (pool[n] = {}); n++;
      r.x = x; r.y = y; r.d = d; r.len = len; r.t0 = t0; r.v = v; r.lag = lag;
      return r;
    };
    out.length = 0;
    for (const o of this.snakes) {
      if (o === s || o === prey || !o.alive || o.protUntil > this.time) continue;
      if (Math.abs(o.head.x - px) + Math.abs(o.head.y - py) > (o.speed + c.speed) * H + 40) continue;
      const age = this.time - (o.planAt ?? -9);
      if ((o.goal === "kill" || o.goal === "escape") && o.plan && age < 0.05) { for (const r of o.plan) out.push(put(r.x, r.y, r.d, r.len, r.t0 - age, r.v, 0), o.len, o.goal === "kill"); }
      else out.push(put(o.head.x, o.head.y, o.dir, o.speed * H, 0, o.speed, lagOf(o)), o.len, false);
    }
    return out;
  }

  // Is this run of ours safe: crossing nothing already there with `room` to spare past its end
  // (skip: see firstHit), and getting across the movers' paths with time to spare?
  runSafe(s, B, room, skip, movers, slack) {
    if (firstHit(s, B.x, B.y, B.d, B.len + room, this.segs, skip) < B.len + room) return false;
    for (let j = 0; j < movers.length; j += 3) {
      const c = runsCross(B, movers[j]);
      if (c && crossFate(B, s.len, movers[j], movers[j + 1], c[0], c[1], slack + (movers[j].lag || 0)) & 1) return false;
    }
    return true;
  }

  // Is the plan under way still safe to follow, from where we are now? (Its runs become our
  // plan for others to see.)
  planHolds(s, L, prey) {
    const H = L.plan || L.escape, runs = this.planLeft(s), movers = this.planMovers(s, prey, H);
    if (prey) movers.push({ x: prey.head.x, y: prey.head.y, d: prey.dir, len: prey.speed * H, t0: 0, v: prey.speed, lag: lagOf(prey) }, prey.len, false);
    for (let i = 0; i < runs.length; i++) if (!this.runSafe(s, runs[i], i < runs.length - 1 ? 2 : 10, i ? 1 - (i > 1) : 2, movers, L.slack || 0)) return false;
    s.plan = runs; s.planAt = this.time;
    return true;
  }

  // A plan under way: the rest of it, from where we are now, as runs.
  planLeft(s) {
    const out = [], v = s.speed;
    let x = s.head.x, y = s.head.y, d = s.dir, t = 0;
    for (const q of s.tq) {
      const len = Math.abs(q.x - x) + Math.abs(q.y - y);
      out.push({ x, y, d, len, t0: t, v }); t += len / v; x = q.x; y = q.y; d = q.d;
    }
    out.push({ x, y, d, len: v * Math.max(0.1, s.killUntil - this.time - t), t0: t, v });
    return out;
  }

  // Perfect's look-ahead: try short turn sequences for this bot against every way the prey could
  // dodge (carry on, or turn either way at any moment once it could have reacted), everything at
  // real speeds under the real crossing rules, and commit to one that leaves the prey no way out.
  // Returns true when it has taken charge this tick.
  planKill(s, L, prey) {
    const H = L.plan, segs = this.segs, vp = Math.max(1, cruise(prey, H / 2));
    let vb = cruise(s, H / 2);
    const px = prey.head.x, py = prey.head.y, hx = s.head.x, hy = s.head.y;
    // a plan already under way is seen through while it stays safe: it already has an answer
    // for every way the prey can dodge (re-planning every step, with the prey's reaction time
    // starting afresh, is how a bot gives up halfway or zigzags on the spot). Only a turn the
    // prey made quicker than it could have reacted is worth a fresh look.
    if (s.goal === "kill") {
      const early = prey.dir !== s.killDir && this.time - s.planAt0 < (prey.human ? L.react : 0.02);
      if (this.time < s.killUntil && prey === s.killOf && !early && this.planHolds(s, L, prey)) return true;
      s.goal = null; s.tq.length = 0; s.plan = null;
    }
    if (Math.abs(px - hx) + Math.abs(py - hy) > (vb + vp) * H) return false;
    if (this.time < (s.planNext || 0)) return false;   // a search every other step is plenty
    s.planNext = this.time + 0.03;
    // the prey's ways out: straight on, or a turn at one of PREY_T after it could react.
    // Each gets its path, how far along it dies to what's already on the map, and how much open
    // road is left past the end (cached per prey per step: every hunter uses the same)
    let P = prey.planWays;
    if (!P || P.at !== this.time) {
      P = prey.planWays = { at: this.time, ways: [] };
      const OPEN = 200, full = vp * H, d0 = prey.dir;
      const S0 = firstHit(prey, px, py, d0, full + OPEN, segs);
      P.ways.push({ runs: [{ x: px, y: py, d: d0, len: Math.min(full, S0), t0: 0, v: vp }], die: S0 < full ? S0 : Infinity, open: Math.max(0, S0 - full), off: [0] });
      for (const dt of PREY_T) {
        // bots react within a step; people take a moment
        const t = (prey.human ? L.react : 0.02) + dt, a = vp * t;
        if (t >= H || a >= S0) break;
        const qx = px + DX[d0] * a, qy = py + DY[d0] * a, rest = full - a;
        for (const dd of [(d0 + 1) & 3, (d0 + 3) & 3]) {
          const S = firstHit(prey, qx, qy, dd, rest + OPEN, segs, 1);
          P.ways.push({ runs: [{ x: px, y: py, d: d0, len: a, t0: 0, v: vp }, { x: qx, y: qy, d: dd, len: Math.min(rest, S), t0: t, v: vp }],
            die: S < rest ? a + S : Infinity, open: Math.max(0, S - rest), off: [0, a] });
        }
      }
    }
    // fold the hunters with plans into each way out: crossing one's path after it went by kills
    // the prey. If the prey has no way out even before we do anything, there's nothing to add.
    const movers = this.planMovers(s, prey, H), ways = P.ways, base = [];
    let doomed = true;
    for (const w of ways) {
      let die = w.die;
      for (let i = 0; i < w.runs.length; i++) {
        const A = w.runs[i];
        for (let j = 0; j < movers.length; j += 3) {
          if (!movers[j + 2]) continue;
          const c = runsCross(A, movers[j]);
          if (c && w.off[i] + c[0] < die && crossFate(A, prey.len, movers[j], movers[j + 1], c[0], c[1]) & 1) die = w.off[i] + c[0];
        }
      }
      base.push(die);
      if (die === Infinity) doomed = false;
    }
    if (doomed) return false;
    // score one plan: the prey's best way out, in seconds it lives (past the horizon: plus the open
    // road it has left). Lower is better for us; Infinity when the plan isn't safe for us.
    // Stops early once it can't beat `beat`.
    // runs[0..nr) is the plan being scored (reused objects: this loop runs a few thousand times a second)
    const mk = () => ({ x: 0, y: 0, d: 0, len: 0, t0: 0, v: 0 }), runs = [mk(), mk(), mk()], endRun = { x: 0, y: 0, d: 0, len: 0 };
    let nr = 0, first = 0;
    const lagP = lagOf(prey);
    const score = beat => {
      let best = 0;
      // start with the way out that refuted the last plan: it usually refutes this one too
      for (let kk = 0; kk < ways.length; kk++) {
        const k = (kk + first) % ways.length, w = ways[k];
        let die = base[k], open = w.open, botDies = Infinity;
        for (let i = 0; i < w.runs.length; i++) {
          const A = w.runs[i];
          for (let b = 0; b < nr; b++) {
            const B = runs[b], c = runsCross(A, B);
            if (!c) continue;
            // straight on is what the prey does if it doesn't react: our plan must survive that
            const f = crossFate(A, prey.len, B, s.len, c[0], c[1], k === 0 ? L.slack + lagP : 0);
            if (f & 2) { if (k === 0) return Infinity; botDies = Math.min(botDies, w.off[i] + c[0]); }
            if (f & 1) die = Math.min(die, w.off[i] + c[0]);
          }
        }
        // our new line also closes the open road past the end of the way out
        if (die === Infinity && open > 0) {
          const A = w.runs[w.runs.length - 1];
          endRun.x = A.x + DX[A.d] * A.len; endRun.y = A.y + DY[A.d] * A.len; endRun.d = A.d; endRun.len = open;
          for (let b = 0; b < nr; b++) {
            const c = runsCross(endRun, runs[b]);
            if (c) open = Math.min(open, c[0]);
          }
        }
        // the prey getting across our path first means the plan fails (we'd have to give way)
        const v = botDies < die ? H + 1 : die < Infinity ? die / vp : H + Math.min(open, 200) / vp;
        if (v > best) { best = v; if (best >= beat) { first = k; return best; } }
      }
      return best;
    };
    let bestE = H, best = null, boost = false;   // only a sure kill will do: every way out ends inside the horizon
    for (const R of runs) R.v = vb;
    for (let a = 0; a < PLAN_A0.length; a++) {
      // nothing at our speed: with a full bar, try again as if we fired it now (it's the same
      // button a player has)
      if (a === 0 && boost) { vb = cruise({ len: s.len, rub: s.rub, speed: Math.min(C.MAX_SPEED * C.OVER_CAP, s.speed + C.OVER_BOOST) }, H / 2); for (const R of runs) R.v = vb; }
      const a0t = PLAN_A0[a], full = vb * H, endRoom = 20 + vb * 0.15, minRun = 10;
      const a0 = vb * a0t;
      const blocked = a0 && firstHit(s, hx, hy, s.dir, a0 + 2, segs) < a0 + 2;   // can't get that far
      if (blocked) a = PLAN_A0.length - 1;
      const q1x = hx + DX[s.dir] * a0, q1y = hy + DY[s.dir] * a0, rest = full - a0;
      for (let side = 1; side <= 3 && !blocked; side += 2) {
        const d1 = (s.dir + side) & 3;
        if (uShort(s, d1) > a0) continue;   // too tight a U-turn from here
        for (const l1t of PLAN_L1) {
          // no runs shorter than minRun: tiny back-and-forth jogs knot a line up
          const l1 = l1t < 0 ? rest : Math.min(rest, Math.max(minRun, vb * l1t));
          for (let d2 = l1 >= rest ? -1 : (d1 + 1) & 3; d2 !== -2; d2 = d2 < 0 || d2 === ((d1 + 3) & 3) ? -2 : (d1 + 3) & 3) {
            nr = 0;
            if (a0) { const R = runs[nr++]; R.x = hx; R.y = hy; R.d = s.dir; R.len = a0; R.t0 = 0; }
            const R1 = runs[nr++]; R1.x = q1x; R1.y = q1y; R1.d = d1; R1.len = l1; R1.t0 = a0t;
            if (d2 >= 0) { const R = runs[nr++]; R.x = q1x + DX[d1] * l1; R.y = q1y + DY[d1] * l1; R.d = d2; R.len = rest - l1; R.t0 = a0t + l1 / vb; }
            const E = score(bestE);
            if (E >= bestE) continue;
            // our own safety is only checked for a plan that would win
            let ok = true;
            for (let b = 0; b < nr && ok; b++) ok = this.runSafe(s, runs[b], b < nr - 1 ? 2 : endRoom, a0 ? 2 - b : 1 - b, movers, L.slack);
            if (!ok) continue;
            bestE = E; best = runs.slice(0, nr).map(R => ({ ...R }));
          }
        }
      }
      if (a === PLAN_A0.length - 1 && !best && !boost && L.burst && s.charge >= 1 && !s.over) { boost = true; a = -1; }
    }
    if (!best) return false;
    const last = best[best.length - 1];
    // and somewhere to go afterwards: not a pocket we'd die in once the prey is gone
    const ex = last.x + DX[last.d] * Math.min(last.len, 120), ey = last.y + DY[last.d] * Math.min(last.len, 120);
    if (L.space && this.space(ex, ey, L.space) < L.space * 0.4) return false;
    s.tq.length = 0;
    if (boost) this.overcharge(s);
    for (const R of best) {
      if (R.d === s.dir && !s.tq.length) continue;   // the straight run we're already on
      if (R.t0 > 0) s.tq.push({ d: R.d, x: R.x, y: R.y, seq: 0 });
      else if (turnNow(s, R.d) === "ok") this.ev.push(["t", s.id, r1(hx), r1(hy), s.dir]);
      else return false;
    }
    s.plan = best;
    s.killUntil = this.time + H; s.planAt0 = this.time;   // held for the whole plan
    s.planAt = this.time; s.goal = "kill"; s.travel = 0; s.commit = 60;
    s.killDir = prey.dir; s.killOf = prey;
    return true;
  }

  // Perfect's way out of a tight spot, when no direction has comfortable room: the same short
  // turn sequences as planKill, scored by how far each gets before crossing anything (lines, the
  // wall, where other heads are going) plus the clear road past its end, and the best one is
  // followed through (re-choosing every step is how a cornered line spirals into itself). A coil
  // or a corridor between someone's rows has ways out a single ray can't see: a quick double
  // turn, or a turn a little further on. Returns true when it took charge.
  planEscape(s, L) {
    const w = this.wayOn(s, L);
    // a way that steps over a lane and carries on the same way: fine once, but straight back over the
    // way it came a moment later only for a real gain. In a corridor (beside a line, our own rows on
    // the other side) bots hopped down a lane and up again every half second for a few units more
    // road (goandre's clip, 25 Oct)
    const P = w.plan, hop = P && P.length > 1 && P[P.length - 1].d === s.dir ? P.find(R => R.d !== s.dir).d : -1;
    if (hop >= 0 && s.hopAt > this.time - 1.5 && hop === ((s.hopSide + 2) & 3) && w.straight >= w.full && w.sc - w.straight < 60) return false;
    if (hop >= 0 && w.sc >= w.full) { s.hopAt = this.time; s.hopSide = hop; }
    // nothing makes it through the horizon: leave it to the simple rule
    return !!w.plan && w.sc >= w.full && this.takeWay(s, w.plan);
  }
  // The search behind planEscape and Perfect's safety check. cls: which ways to try (-1: all; 0:
  // the ones that start by carrying straight on; 1 or 3: turning to dir + cls right now). Stops at
  // the first way with `more` clear road past the horizon (the straight-on ones latest turn first).
  // Returns { sc, plan, full }: the best score, its runs, and the horizon's length.
  wayOn(s, L, cls = -1, more = Infinity) {
    const o = this.wayOn0(s, L, cls, more);
    if (o.sc >= o.full) return o;
    // no safe way without doubling back over ourselves: overlapping our own line beats dying
    U_ANY = true;
    try { const o2 = this.wayOn0(s, L, cls, more); if (o2.sc > o.sc) { if (o2.plan) o2.plan.tight = true; return o2; } } finally { U_ANY = false; }
    return o;
  }
  wayOn0(s, L, cls = -1, more = Infinity) {
    const H = L.plan || L.escape, segs = this.segs, vb = cruise(s, H / 2), hx = s.head.x, hy = s.head.y, slack = L.slack || 0;
    const movers = this.planMovers(s, null, H), full = vb * H, MORE = 300, stop = full + more;
    const run = { x: 0, y: 0, d: 0, len: 0, t0: 0, v: vb };
    // how far a run gets before it would cross something
    const reach = (x, y, d, len, t0, skip) => {
      let f = firstHit(s, x, y, d, len + MORE, segs, skip);
      run.x = x; run.y = y; run.d = d; run.len = Math.min(len, f); run.t0 = t0;
      for (let j = 0; j < movers.length; j += 3) {
        const c = runsCross(run, movers[j]);
        if (c && crossFate(run, s.len, movers[j], movers[j + 1], c[0], c[1], slack + (movers[j].lag || 0)) & 1) f = Math.min(f, c[0] - 2);
      }
      return f;
    };
    // score: distance covered, plus the clear road past the end for a run that makes it. A long
    // line's way that makes it but ends in a pocket it would fill before it opens scores as if it
    // didn't (a second's safety that winds us further into our own coils is no way out). For
    // Perfect any pocket counts, not just one our own line rings: in a crowd most are part someone
    // else's (the other levels did worse with that, so they keep to their own coils).
    let bs = -Infinity, best = null;
    const long = s.len >= 600, sd = this.coilSeeds || (this.coilSeeds = [0, 0, 0]);
    const doomed = (v, x, y, d, len) => {
      if (!long || v < full || v <= bs) return false;
      const ex = x + DX[d] * len, ey = y + DY[d] * len;
      if (!L.shield && !this.ringed(s, ex, ey, -1, Math.min(600, s.len / 4))) return false;
      if (this.cgridTick !== this.tick) this.buildCoilGrid();
      const G = this.cgrid, cx = Math.floor((ex - G.lo) / G.cs), cy = Math.floor((ey - G.lo) / G.cs);
      if (cx < 0 || cy < 0 || cx >= G.n || cy >= G.n || G.cells[sd[0] = cy * G.n + cx]) return false;
      const sp = this.spare(s, sd, 1);
      return sp !== null && sp < 0;
    };
    const f0 = reach(hx, hy, s.dir, full, 0, 2), out = { sc: 0, plan: null, full, straight: -Infinity };
    if (cls <= 0) {
      bs = f0 >= full ? full + Math.min(MORE, f0 - full) : f0; best = [{ x: hx, y: hy, d: s.dir, len: full, t0: 0, v: vb }];
      if (doomed(bs, hx, hy, s.dir, full)) bs = full - 1;
      out.straight = bs;
    }
    for (const a0t of cls < 0 ? PLAN_A0 : cls ? PLAN_A0.slice(0, 1) : SAFE_A0) {
      if (bs >= stop) break;
      const a0 = vb * a0t;
      if (a0 + 2 > f0) { if (cls) break; continue; }
      const q1x = hx + DX[s.dir] * a0, q1y = hy + DY[s.dir] * a0, rest = full - a0;
      const R0 = a0 ? [{ x: hx, y: hy, d: s.dir, len: a0, t0: 0, v: vb }] : [];
      for (let side = 1; side <= 3 && bs < stop; side += 2) {
        if (cls > 0 && side !== cls) continue;
        if (uShort(s, (s.dir + side) & 3) > a0) continue;   // too tight a U-turn from here
        const d1 = (s.dir + side) & 3, f1 = reach(q1x, q1y, d1, rest, a0t, 1);
        const R1 = { x: q1x, y: q1y, d: d1, len: rest, t0: a0t, v: vb };
        let v1 = f1 < rest ? a0 + f1 : full + Math.min(MORE, f1 - rest);
        if (doomed(v1, q1x, q1y, d1, rest)) v1 = full - 1;
        if (v1 > bs) { bs = v1; best = [...R0, R1]; }
        // then a second turn either way, from 10 u in (a quick U-turn) to later
        for (const l1t of PLAN_L1) {
          if (l1t < 0) continue;
          if (bs >= stop) break;
          const l1 = Math.max(10, vb * l1t);
          if (l1 + 2 > f1 || l1 >= rest) break;
          const q2x = q1x + DX[d1] * l1, q2y = q1y + DY[d1] * l1;
          for (const d2 of [(d1 + 1) & 3, (d1 + 3) & 3]) {
            const f2 = reach(q2x, q2y, d2, rest - l1, a0t + l1 / vb, 0);
            let v = f2 < rest - l1 ? a0 + l1 + f2 : full + Math.min(MORE, f2 - rest + l1);
            if (doomed(v, q2x, q2y, d2, rest - l1)) v = full - 1;
            if (v > bs) { bs = v; best = [...R0, { ...R1, len: l1 }, { x: q2x, y: q2y, d: d2, len: rest - l1, t0: a0t + l1 / vb, v: vb }]; }
          }
        }
      }
    }
    out.sc = bs; out.plan = best;
    return out;
  }
  // Follow a way wayOn found, held like a kill plan through its last turn.
  takeWay(s, best) {
    const hx = s.head.x, hy = s.head.y;
    s.tq.length = 0;
    s.uFree = best.tight ? this.time + best[best.length - 1].t0 + 0.1 : 0;
    for (const R of best) {
      if (R.d === s.dir && !s.tq.length) continue;
      if (R.t0 > 0) s.tq.push({ d: R.d, x: R.x, y: R.y, seq: 0 });
      else if (turnNow(s, R.d) === "ok") this.ev.push(["t", s.id, r1(hx), r1(hy), s.dir]);
      else return false;
    }
    s.plan = best; s.planAt = s.planAt0 = this.time; s.killUntil = this.time + best[best.length - 1].t0 + 0.1;
    s.goal = "escape"; s.travel = 0; s.commit = 40;
    return true;
  }
  // Perfect's safety check, before it thinks: does some way on (wayOn) still start by carrying
  // straight on? If not, the best way there is is taken now, turn and all (a step late is how a
  // line ends up with no way out). One that only works by turning off within 0.1 s is taken now
  // too, while that exact turn is still on the list. s.safeSc keeps the straight-on score for this
  // step, so a turn chosen later that's worse than it can be refused.
  shield(s, L) {
    s.safeSc = -Infinity;
    if (s.goal === "kill" || s.tq.length) return false;   // (plans under way are checked as they go)
    // (a long clear road straight on is good for a few steps more: lines that move get looked at
    // again 20 times a second)
    if (s.safeDir === s.dir && this.time < s.safeTil && s.safeAt > s.safeTil - 0.05) { s.safeAt = this.time; return false; }
    const w = this.wayOn(s, L, 0, SAFE_END);
    s.safeSc = w.sc; s.safeAt = this.time;
    if (w.sc >= w.full + SAFE_END) {
      if (w.plan.length === 1 && w.sc >= w.full + SAFE_END + s.speed * 0.05) { s.safeDir = s.dir; s.safeTil = this.time + 0.05; }
      return w.plan.length > 1 && w.plan[1].t0 < 0.1 && this.takeWay(s, w.plan);
    }
    let best = w;
    for (const side of [1, 3]) { const u = this.wayOn(s, L, side, SAFE_END); if (u.sc > best.sc) best = u; }
    if (best === w || !best.plan) return false;
    const ok = this.takeWay(s, best.plan);
    s.why = "shield";
    return ok;
  }
  // turnNow for smart bots' own choices; with the safety check on (Perfect), a turn that leaves no
  // safe way on and is worse than carrying straight on is refused
  turnBot(s, d, L) {
    if (L.shield && s.safeAt === this.time && d !== s.dir && ((d + 2) & 3) !== s.dir) {
      const u = this.wayOn(s, L, d === ((s.dir + 1) & 3) ? 1 : 3, SAFE_END);
      if (u.sc < u.full + SAFE_END && u.sc < s.safeSc) return "veto";
    }
    return turnNow(s, d);
  }

  // The nearest other line running parallel to us, and the lane just beside it: off from its
  // centre, or further if the two lines would overlap as drawn (riding inside it looks like a clip).
  laneFor(s, off0) {
    const horiz = s.dir === 0 || s.dir === 2, hx = s.head.x, hy = s.head.y, hw = widthOf(s.len) / 2;
    let best = null, bd = 70;
    for (const g of this.segs) {
      if (g.s === s) continue;
      const off = Math.max(off0, hw + g.hw + 0.5);
      if (horiz) {
        if (g.y1 - g.y0 > 0.01) continue;
        const ahead = s.dir === 0 ? g.x1 > hx + 30 : g.x0 < hx - 30;
        const d = Math.abs(g.y0 - hy);
        if (ahead && d < bd) { bd = d; best = g.y0 + (hy >= g.y0 ? off : -off); }
      } else {
        if (g.x1 - g.x0 > 0.01) continue;
        const ahead = s.dir === 1 ? g.y1 > hy + 30 : g.y0 < hy - 30;
        const d = Math.abs(g.x0 - hx);
        if (ahead && d < bd) { bd = d; best = g.x0 + (hx >= g.x0 ? off : -off); }
      }
    }
    return best;
  }

  // Medium's decision-making with sharper senses: faster reactions, a stopping distance
  // that grows with speed, other heads' next moves treated as walls, no turning into
  // dead ends, plus riding alongside lines for speed and cutting players off.
  smartThink(s, L) {
    const hx = s.head.x, hy = s.head.y, v = s.speed;
    const ghosts = this.cutGhosts(s, L, this.ghostSegs(s, L.foresee, L.hunt && s.hunt && s.huntUntil > this.time ? s.hunt : null));
    const opts = [s.dir, (s.dir + 1) & 3, (s.dir + 3) & 3];
    // Every level keeps a little padding round its own line too. Perfect used to judge its own line
    // by the bare centre line, which let it run rows a unit or two apart and wind itself into
    // corridors nothing could turn round in; the exact rule is the safety check's job (shield).
    const free = opts.map(d => Math.min(rayFree(s, hx, hy, d, 1500, this.segs), rayFree(s, hx, hy, d, 1500, ghosts)));
    const need = v * L.dangerK + L.margin;
    // a long line needs a big pocket: about three times the cells its own body covers
    const want = L.space ? Math.max(L.space, Math.round(s.len / 16 * 3)) : 0;
    const spaceOf = [], room = i => {
      if (spaceOf[i] === undefined) {
        // start from the first open cell ahead: lines we ride beside share our grid cell
        let sp = 0;
        // (trap and tight only ask whether it reaches 40% of want, so the fill stops there)
        for (let k = 1; k <= 3 && !sp; k++) sp = this.space(hx + DX[opts[i]] * 16 * k, hy + DY[opts[i]] * 16 * k, Math.ceil(want * 0.4));
        spaceOf[i] = Math.min(free[i] < 16 ? 0 : 1e9, sp);
      }
      return spaceOf[i];
    };
    // trap: too little room to survive at all. tight: too little room for a line this long,
    // which only matters when we choose to turn (that's how long lines coil themselves up)
    const trap = i => !!L.space && Math.min(room(i), L.space) < L.space * 0.4;
    const tight = i => !!want && room(i) < want * 0.4;
    // coil: a long line that goes this way ends up in a pocket it fills before it opens (see
    // coilLook). out: cramped among our own rows already, the way to open floor (see wayOut),
    // followed early instead of zigzagging about inside until there's no room left
    const lk = s.len >= 600 ? this.coilLook(s, opts, free) : null;
    const coil = i => !!lk && lk[i] !== null && lk[i] < 0;
    // (only among our own rows: cramped among other lines is the usual rules' business)
    const out = lk && this.ringed(s, hx, hy, (s.dir + 2) & 3, Math.min(600, s.len / 4)) ? this.wayOut(s, opts, free) : (s.out = null);
    if ((L.plan || L.escape) && s.goal === "escape" && !out) {
      // a way out under way: follow it through while it stays clear (checked every step)
      s.think = 0;
      // (levels with only the escape search let go as soon as the road ahead is comfortable again)
      if (this.time < s.killUntil && (L.plan || free[0] < need * 1.5 || trap(0)) && this.planHolds(s, L, null)) return;
      s.goal = null; s.tq.length = 0; s.plan = null;
    }
    if (L.plan) {
      // look ahead for a sure kill on whoever we're after; drop a kill plan that stopped being one
      const prey = s.hunt && s.hunt.alive && s.huntUntil > this.time && !this.fresh(s.hunt) && !(s.hunt.protUntil > this.time) ? s.hunt : null;
      // nothing close: every other step is plenty (100 of these in a browser add up)
      const near = prey && Math.abs(prey.head.x - hx) + Math.abs(prey.head.y - hy) < 500;
      s.think = near || free[0] < need * 2 ? 0 : 0.02;
      if (prey && !out && this.planKill(s, L, prey)) return;
      if (s.goal === "kill") { s.tq.length = 0; s.goal = null; }
      s.plan = null;
    }
    if (s.tq.length) {
      if (free[0] >= need) return;   // a planned lane change is under way and still safe
      s.tq.length = 0;               // something got in the way: drop the plan
    }

    // ride alongside a nearby parallel line for speed (not while hunting someone)
    const hunting = s.hunt && s.hunt.alive && s.huntUntil > this.time;
    // food close by beats riding: a streak goes faster than riding ever does
    const food = this.foodFor(s, L);
    if (L.lane && !hunting && !out && !(food && food.cost < 250) && free[0] >= need * 1.5 && !trap(0)) {
      const lane = this.laneFor(s, L.lane);
      if (lane !== null) {
        const horiz = s.dir === 0 || s.dir === 2, diff = lane - (horiz ? hy : hx);
        if (Math.abs(diff) <= 10) { s.goal = "riding"; return; }   // close enough: keep riding, no tiny jogs
        const pd = horiz ? (diff > 0 ? 1 : 3) : (diff > 0 ? 0 : 2), i = opts.indexOf(pd);
        // one lane change per second at most, and only for a real move across
        if (this.time - (s.laneAt || -9) > 3 && i > 0 && free[i] > Math.abs(diff) + 8 && !tight(i) && !coil(i)) {
          s.laneAt = this.time;
          const keep = s.dir;
          if (this.turnBot(s, pd, L) === "ok") {
            this.ev.push(["t", s.id, r1(hx), r1(hy), s.dir]);
            s.tq.push({ d: keep, x: horiz ? hx : lane, y: horiz ? lane : hy, seq: 0 });
            s.goal = "lanechange";
            return;
          }
        }
      }
    }

    // attack: get alongside a victim, pull ahead, then turn across their path and
    // straighten out in front of them so they run into our line
    let tx = null, ty = null;
    let prey = out ? null : L.hunt ? this.huntPlayer(s) || this.victim(s, L.attack) : L.attack ? this.victim(s, L.attack) : null;
    // someone far off can wait while there's food on the way (hunters still look for a kill above)
    if (prey && food && food.cost < 220 && Math.abs(prey.head.x - hx) + Math.abs(prey.head.y - hy) > (L.hunt ? (L.huntFood ?? 600) : 350)) prey = null;
    if (prey) {
      const vx = DX[prey.dir], vy = DY[prey.dir];
      const along = (hx - prey.head.x) * vx + (hy - prey.head.y) * vy;   // how far ahead of their head we are
      const lat = (hx - prey.head.x) * -vy + (hy - prey.head.y) * vx;      // which side of their path we're on
      if (s.dir === prey.dir && Math.abs(lat) < 90 && Math.abs(lat) > 1.5 && along > prey.speed * 0.15 + 10) {
        const sgn = lat > 0 ? -1 : 1;                                  // across toward their path
        const ax = -vy * sgn, ay = vx * sgn;
        const cd = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 0 : 2) : (ay > 0 ? 1 : 3), i = opts.indexOf(cd);
        if (i > 0 && free[i] > Math.abs(lat) + 30 && !tight(i) && !coil(i)) {
          if (this.turnBot(s, cd, L) === "ok") {
            this.ev.push(["t", s.id, r1(hx), r1(hy), s.dir]);
            // straighten out just past their path, heading the same way they are
            const past = 12;
            s.tq.push(vy === 0 ? { d: prey.dir, x: hx, y: prey.head.y + DY[cd] * past, seq: 0 } : { d: prey.dir, x: prey.head.x + DX[cd] * past, y: hy, seq: 0 });
            s.goal = "attack"; s.travel = 0; s.commit = 120;
            return;
          }
        }
      }
      // not in position yet: ride close beside them (their line feeds us speed) and aim just ahead.
      // Pincer: if another bot is already on one side of this player, take the other side.
      let side = lat === 0 ? 1 : Math.sign(lat);
      if (L.pincer) {
        for (const o of this.snakes) {
          if (o === s || o.human || !o.alive || o.hunt !== prey || !(o.huntUntil > this.time)) continue;
          const olat = (o.head.x - prey.head.x) * -vy + (o.head.y - prey.head.y) * vx;
          if (Math.abs(olat) < 120 && Math.sign(olat) === side) { side = -side; break; }
        }
      }
      if (L.burst) {
        // burst past them: we're level and behind, so spend the charge to get in front
        if (s.charge >= 1 && !s.over && s.dir === prey.dir && Math.abs(lat) < 90 && along < 20 && free[0] > 300) this.overcharge(s);
      }
      // (from behind, not so close that they could cut across us before we'd see it: see cutGhosts)
      // (never so close that the two lines overlap as drawn: that looks like riding inside them)
      const clear = (widthOf(s.len) + widthOf(prey.len)) / 2 + 1, sideOff = Math.max(L.side || 20, clear);
      const lead = prey.speed * 0.5 + 30, off = along > 0 ? sideOff : Math.max(sideOff, prey.speed * ((L.think ? L.think[1] : 0) + 0.04 + lagOf(prey)) + 6);
      tx = prey.head.x + vx * lead + -vy * side * off; ty = prey.head.y + vy * lead + vx * side * off;
      s.goal = "chase";
    }
    // boxing: a much bigger line circles a small one, corner by corner, until it's walled in
    // one lap only, then a break: going round and round is how a long line ties itself in a knot
    if (prey && L.box && !(s.boxRest > this.time) && s.len > (L.boxAny ? 400 : Math.max(1200, prey.len * 2.5)) && Math.abs(prey.head.x - hx) + Math.abs(prey.head.y - hy) < 360) {
      const R = 70 + Math.min(80, prey.len / 20), px = prey.head.x, py = prey.head.y;
      const corners = [[px - R, py - R], [px + R, py - R], [px + R, py + R], [px - R, py + R]];
      if (s.boxIdx === undefined || s.boxPrey !== prey.id) {
        // start at the nearest corner
        let bi = 0, bd = Infinity;
        corners.forEach(([cx, cy], i) => { const d = Math.abs(cx - hx) + Math.abs(cy - hy); if (d < bd) { bd = d; bi = i; } });
        s.boxIdx = bi; s.boxPrey = prey.id; s.boxStart = bi;
      }
      let [cx, cy] = corners[s.boxIdx % 4];
      if (Math.abs(cx - hx) + Math.abs(cy - hy) < 28) { s.boxIdx++; [cx, cy] = corners[s.boxIdx % 4]; }
      if (s.boxIdx - s.boxStart >= 4) { s.boxRest = this.time + 8; s.boxIdx = undefined; }   // lap done
      else { tx = cx; ty = cy; s.goal = "box"; }
    } else s.boxIdx = undefined;
    // farming: race to where someone just died; their bits are worth far more (hunters stay on the hunt)
    if ((tx === null || (s.goal === "chase" && !L.hunt)) && !out && !(food && food.cost < 150)) {
      let best = null, bs = 0;
      for (const k of this.sites || []) {
        if (k.until < this.time || (k.done && k.done.has(s.id))) continue;
        const d = Math.abs(k.x - hx) + Math.abs(k.y - hy);
        // arrived: leave the rest to normal bit-chasing, or we'd circle the spot and knot ourselves
        if (d < 70) { (k.done = k.done || new Set()).add(s.id); continue; }
        const sc = k.worth / (d + 100);
        if (d < 900 && sc > bs) { bs = sc; best = k; }
      }
      if (best && (tx === null || bs > 1.5)) { tx = best.x; ty = best.y; s.goal = "farm"; }
    }
    // cut across someone's path where we get there first. Hunters do it to their prey too.
    const cut = L.cut && !out && (!prey || L.hunt) && !(food && food.cost < 100) ? this.cutTarget(s, L.cut, L.hunt ? prey : null) : null;
    let eat = false;
    if (cut) { tx = cut.x; ty = cut.y; s.goal = "cut"; }
    else if (out) { tx = out.x; ty = out.y; s.goal = "out"; }
    else if (tx === null && food) { tx = food.x; ty = food.y; s.goal = "food"; eat = true; }
    else if (tx === null) {
      // nothing near: the nearest bit anywhere
      let best = 800;
      for (const o of this.orbs.values()) {
        const d = Math.abs(o.x - hx) + Math.abs(o.y - hy) - (o.drop ? 150 : 60);
        if (d < best) { best = d; tx = o.x; ty = o.y; }
      }
      s.goal = "food";
    }
    if (tx === null) { tx = C.WORLD / 2 + rnd(-300, 300); ty = C.WORLD / 2 + rnd(-300, 300); }
    const dx = tx - hx, dy = ty - hy;
    const prefs = eat ? [this.foodDir(s, food)] : Math.abs(dx) > Math.abs(dy) ? [dx > 0 ? 0 : 2, dy > 0 ? 1 : 3] : [dy > 0 ? 1 : 3, dx > 0 ? 0 : 2];

    let choice = s.dir, escape = false;
    // hunters (Perfect) turn on a sixpence: a short hold after a turn, goal turns sooner, and only
    // real traps stop them (a giant player filling the map made every turn look "tight")
    const agile = !!L.hunt;
    // a dead-end corridor (lines close on both sides, shut at the end): turn back while there's
    // still room ahead for the quick U-turn, not at the very end (how long lines died in hairpins
    // along walls and their own rows). deadEnd: the road along opts[i] ends shut, with no way to
    // either side at its end
    const deadEnd = i => {
      if (free[i] > v * 1.2 + 300) return false;
      const k = Math.max(0, free[i] - 8), px = hx + DX[opts[i]] * k, py = hy + DY[opts[i]] * k;
      return rayFree(s, px, py, (opts[i] + 1) & 3, 60, this.segs) < 40 && rayFree(s, px, py, (opts[i] + 3) & 3, 60, this.segs) < 40;
    };
    if (out) {
      // the way out: whichever way along it has room, even a narrow gap (a turn takes no room);
      // the rays only say how to wind further in. Blocked both ways: the usual rules below
      const m = 10 + v * 0.06;
      for (const p of prefs) {
        const i = opts.indexOf(p);
        if (i < 0 || free[i] <= m) continue;
        if (i === 0) { s.why = "out"; return; }
        if (s.travel < 8 && free[0] >= need * 0.4) return;
        if (this.turnBot(s, p, L) === "ok") { this.ev.push(["t", s.id, r1(hx), r1(hy), s.dir]); s.travel = 0; s.commit = 30; s.why = "out"; }
        return;
      }
    }
    const shut = deadEnd(0);
    if ((L.plan || L.escape) && free[1] < 40 && free[2] < 40 && shut && this.planEscape(s, L)) { s.why = "deadend"; return; }
    // just turned: hold the line for a stretch unless something is right in front
    if (s.travel < (agile ? 12 : 40) && free[0] >= need * 0.4) return;
    // heading into a dead end with a clear way out to one side: take it now
    if (shut && free[0] >= need) for (const i of [1, 2]) if (free[i] > need * 1.5 && !trap(i) && !deadEnd(i)) {
      if (this.turnBot(s, opts[i], L) === "ok") { this.ev.push(["t", s.id, r1(hx), r1(hy), s.dir]); s.travel = 0; s.commit = 40; s.why = "deadend"; }
      return;
    }
    // the same for a pocket of our own: turn off while the mouth is still open, not once inside
    if (coil(0) && free[0] >= need) for (const i of [1, 2]) if (lk[i] !== null && !coil(i) && free[i] > need * 1.5 && !trap(i) && !deadEnd(i)) {
      if (this.turnBot(s, opts[i], L) === "ok") { this.ev.push(["t", s.id, r1(hx), r1(hy), s.dir]); s.travel = 0; s.commit = 40; s.why = "coil"; }
      return;
    }
    if (free[0] < need || trap(0)) {
      escape = true; s.why = free[0] < need ? "danger" : "trap";
      // Perfect: the full search's best way. Its safety check (shield) plans with that search, and a ray
      // turn here then undid the plan, the check made another, and so on every tenth of a second
      // until a long line in a tight spot ran into itself (all 8 of its self-deaths in one test)
      // (whether or not any way makes it through the horizon: the check takes the best there is too)
      if (L.shield) { const w = this.wayOn(s, L); if (w.plan && this.takeWay(s, w.plan)) { s.why = "searched"; return; } }
      let bi = 0, bs = -Infinity;
      // (a way into a pocket we'd fill only beats ways we'd crash on; finding the way out, the way
      // towards it gets a nudge)
      for (let i = 0; i < 3; i++) {
        const sc = free[i] - (trap(i) ? 2000 : 0) - (coil(i) ? Math.max(0, Math.min(1000, free[i] - need)) : 0) + (out && opts[i] === prefs[0] ? 60 : 0);
        if (sc > bs) { bs = sc; bi = i; }
      }
      // walled in whichever way: head for our own tail, the one spot that keeps opening up (that's
      // how a boxed-in line lasts until a way out appears, instead of spiralling into its middle)
      if (bs < -1000 && s.pts.length) {
        const t = s.pts[0];
        let bd = Infinity;
        for (let i = 0; i < 3; i++) {
          if (free[i] < Math.min(need, 30)) continue;
          const k = Math.min(free[i], 60), d = Math.abs(hx + DX[opts[i]] * k - t.x) + Math.abs(hy + DY[opts[i]] * k - t.y);
          if (d < bd) { bd = d; bi = i; }
        }
      }
      // no direction with comfortable room: Perfect looks further ahead
      if (L.plan ? free[bi] < need || trap(bi) : L.escape && free[bi] < need * 0.7) { if (this.planEscape(s, L)) return; }
      choice = opts[bi];
    } else if (s.travel >= (agile || out ? Math.min(s.commit, 30) : s.commit)) {
      for (const p of prefs) {
        const i = opts.indexOf(p);
        // (for a bit: room to carry on past it too, not just to reach it. On the way out of a
        // pocket every way is tight: only real traps count)
        if (i >= 0 && free[i] > need * (agile || out ? 1.2 : 1.8) && !(agile || out ? trap(i) : tight(i)) && (i === 0 || !coil(i) || out) && (!eat || i === 0 || free[i] > Math.abs(food.l) + need) && (i === 0 || !deadEnd(i))) { choice = p; s.why = "goal"; break; }
      }
    }
    if (choice !== s.dir) {
      const r = this.turnBot(s, choice, L);
      if (r === "ok") { this.ev.push(["t", s.id, r1(hx), r1(hy), s.dir]); s.travel = 0; s.commit = escape ? 40 : eat || out ? 30 : 90 + Math.random() * 180; }
    }
  }

  // ---- 1v1 ----------------------------------------------------------------------
  duelists() { return this.snakes.filter(s => s.duelist); }

  duelEvent() {
    const d = this.duel;
    this.ev.push(["duel", d.state, d.round, this.duelists().map(s => [s.id, s.name, d.scores[s.id] || 0, s.human ? 1 : 0]), r1(d.liveAt), d.last, d.winner, d.len, this.win, d.size || ""]);
  }

  startRound() {
    const d = this.duel, P = this.duelists();
    d.round++; d.state = "live"; d.last = 0;
    const sz = C.DUEL_SIZES[(Math.random() * C.DUEL_SIZES.length) | 0];
    d.size = sz.name; d.len = Math.round(rnd(sz.len[0], sz.len[1]) / 10) * 10;
    this.size = sz.arena; this.useArena();
    d.liveAt = this.time + C.DUEL_COUNT;
    // fresh bits each round
    for (const o of this.orbs.values()) this.ev.push(["x", o.id]);
    this.orbs.clear(); this.og.clear(); this.ambient = 0; this.drops.clear();
    for (let i = 0; i < C.ORB_DENSITY * this.size * this.size; i++) this.addOrb(inArena(30), inArena(30), 1, HUES[(Math.random() * HUES.length) | 0], true, C.FOOD_TTL);
    const c = C.WORLD / 2, q = this.size * 0.28;
    P.slice(0, 2).forEach((s, i) => {
      placeSnake(s, i ? c + q : c - q, i ? c - q : c + q, i ? 1 : 3);
      s.len = d.len; s.born = this.time; s.protUntil = d.liveAt; s.kills = s.kills || 0;
      this.ev.push(["sp", this.full(s)]);
    });
    this.duelEvent();
  }

  duelStep() {
    const d = this.duel, P = this.duelists();
    if (d.state === "waiting") { if (P.length >= 2) this.startRound(); return; }
    if (d.state === "live" && P.length < 2) { d.state = "over"; d.winner = P[0] ? P[0].id : 0; this.duelEvent(); return; }
    if (d.state === "live") {
      const alive = P.filter(s => s.alive);
      if (alive.length <= 1) {
        const w = alive[0];
        d.last = w ? w.id : 0;
        if (w) d.scores[w.id] = (d.scores[w.id] || 0) + 1;
        if (w && d.scores[w.id] >= this.win) {
          d.state = "over"; d.winner = w.id;
          const lost = P.find(o => o !== w);
          // opp: who they beat (account, or name), so the server can stop two accounts trading wins
          const opp = lost && lost.client ? lost.client.uid || "name:" + lost.name : null;
          if (w.human && w.client && this.onProgress) this.onProgress(w.client, { duelsWon: 1, coinsEarned: 25 }, { flawless: !(lost && d.scores[lost.id]), opp, duelWin: true });
        }
        else { d.state = "between"; d.t = this.time + 2.5; }
        this.duelEvent();
      }
    } else if (d.state === "between" && this.time >= d.t) {
      if (P.length < 2) { d.state = "over"; d.winner = P[0] ? P[0].id : 0; this.duelEvent(); }
      else this.startRound();
    } else if (d.state === "over") {
      const humans = P.filter(s => s.human);
      if (humans.length && humans.every(s => d.rematch.has(s.id)) && P.length >= 2) {
        d.scores = {}; d.round = 0; d.winner = 0; d.rematch.clear();
        for (const s of P) if (s.alive) { s.alive = false; this.ev.push(["k", s.id, 0, r1(s.len), 0, 0, r1(s.head.x), r1(s.head.y), 1]); }
        this.startRound();
      }
    }
  }

  // The online room's bot count: a new number from hourly[0] to hourly[1] every hour (a "someone"
  // suggestion, 13 Nov), the same for the whole hour even if the room restarts. Extra bots leave
  // when they die rather than mid-run; missing ones join straight away. Off during events (royale
  // takes the bots out and puts them back) and once someone sets bots from the console.
  hourlyBots() {
    if (this.events && Object.keys(this.events).length) return;
    const [lo, hi] = this.hourly;
    let x = Math.floor(Date.now() / 3.6e6) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0; x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0; x = (x ^ (x >>> 16)) >>> 0;
    const want = lo + (x % (hi - lo + 1));
    this.botWant = want;
    const B = this.snakes.filter(s => !s.human && !s.prop && !s.duelist && !s.tag);
    if (B.length < want) {
      for (let i = B.length; i < want; i++) {
        const b = makeSnake(this.nextId++, this.freshName(), HUES[(Math.random() * HUES.length) | 0], false);
        b.level = Math.random() < 0.35 ? "medium" : "easy";
        const looks = ["solid", "solid", "solid", "stripes", "dashed", "twin", "pulse", "fade", "tube", "circuit", "comet"];
        b.skin = looks[(Math.random() * looks.length) | 0]; b.hue2 = (b.hue + 90 + Math.random() * 180) % 360; b.spk = "classic";
        const sk = LEVELS[b.level].skill; if (sk) b.skill = rnd(sk[0], sk[1]);
        this.snakes.push(b); this.spawn(b);
      }
      this.botsOver = 0; return;
    }
    let over = B.length - want;
    for (const b of B) {
      if (over <= 0) break;
      if (!b.alive && b.name !== "Terminator" && this.time - b.deadAt > 1) { this.snakes.splice(this.snakes.indexOf(b), 1); over--; }
    }
    this.botsOver = over;
  }

  step(dt) {
    this.time += dt; NOW = this.time;
    const segs = this.segs;
    buildSegs(this.snakes, segs, this.time);
    if (this.hourly && (this.hourlyT = (this.hourlyT || 0) - dt) <= 0) { this.hourlyT = 1; this.hourlyBots(); }
    for (const s of this.snakes) {
      if (!s.alive) {
        if (s.prop || s.noThink) {}   // tutorial lines stay dead
        else if (!s.human && !s.duelist && !s.noRespawn && this.time - s.deadAt > 3 && !(this.botsOver > 0 && s.name !== "Terminator")) { if (s.name !== "Terminator") s.name = this.freshName(); this.spawn(s); }
        continue;
      }
      if (s.prop) { s.prev = s.prev || { x: 0, y: 0 }; s.prev.x = s.head.x; s.prev.y = s.head.y; s.turns0 = s.turns || 0; continue; }   // tutorial props stand still
      if (!s.human && !s.noThink) {
        s.travel = (s.travel || 0) + s.speed * dt; s.think -= dt;
        if (s.think <= 0) {
          const L = LEVELS[this.levelFor(s)] || LEVELS.medium;
          s.think = rnd(L.think[0], L.think[1]) / (L.smart ? 1 : s.skill);
          if (L.smart) { if (!(L.shield && this.shield(s, L))) this.smartThink(s, L); } else this.botThink(s);
        }
      }
      if (!s.prev) s.prev = { x: 0, y: 0 };
      s.prev.x = s.head.x; s.prev.y = s.head.y;
      s.turns0 = s.turns || 0;
      if (this.duel && s.duelist && this.time < this.duel.liveAt) continue;   // 1v1 countdown: hold still
      if (s.shift) { s.head.x += DX[s.dir] * s.shift; s.head.y += DY[s.dir] * s.shift; s.shift = 0; }
      advance(s, dt);
      if (this.serverAuth && s.human) { const H = s.oh || (s.oh = []); H.push(this.time, s.odo); if (H.length > 240) H.splice(0, 2); }
      if (s.human || s.tq.length) s.turned = this.humanTurns(s) || s.turned;
      trim(s);
    }
    buildSegs(this.snakes, segs, this.time);
    const dead = [];
    // every straight leg travelled this step: prev -> each new turn point -> head
    for (const s of this.snakes) {
      if (!s.alive) continue;
      const L = s.legs || (s.legs = []); L.length = 0;
      const nt = Math.min((s.turns || 0) - s.turns0, s.pts.length);
      const tp = nt ? s.pts.slice(-nt) : [];
      s.legsNew = nt;
      let a = s.prev;
      for (let i = 0; i <= tp.length; i++) {
        const b = i < tp.length ? tp[i] : s.head;
        // after a rewind the old head can sit past the turn point; that stretch was undone, skip it
        if (!(i === 0 && tp.length && (Math.abs(a.x - b.x) > 1e-6) === (Math.abs(a.y - b.y) > 1e-6))) {
          const back = i === 0 && tp.length && s.pts.length > nt ? s.pts[s.pts.length - nt - 1] : null;
          const undone = back && ((b.x - a.x) * (b.x - back.x) + (b.y - a.y) * (b.y - back.y)) < 0;
          if (!undone) L.push(a.x, a.y, b.x, b.y, i > 0 ? 1 : 0);
        }
        a = b;
      }
    }
    // two heads crossing each other in the same step land inside each other's head leeway, so
    // neither touches the other's line: count it as head-on (both die)
    const headOn = new Map();
    for (let i = 0; i < this.snakes.length; i++) {
      const s = this.snakes[i];
      if (!s.alive || !s.legs.length || s.protUntil > this.time) continue;
      for (let j = i + 1; j < this.snakes.length; j++) {
        const o = this.snakes[j];
        if (!o.alive || !o.legs.length || o.protUntil > this.time) continue;
        if (Math.abs(s.head.x - o.head.x) + Math.abs(s.head.y - o.head.y) > 2 * (s.speed + o.speed) * dt + 20) continue;
        if (!legsCross(s.legs, o.legs)) continue;
        headOn.set(s, o); headOn.set(o, s);
      }
    }
    for (const s of this.snakes) {
      if (!s.alive) continue;
      const prot = s.protUntil > this.time;
      const r = C.HIT_HW;   // centre line against centre line
      let hit = null;
      const L = s.legs;
      for (let i = 0; i < L.length && !hit; i += 5) hit = hitTest(s, L[i], L[i + 1], L[i + 2], L[i + 3], r, segs, 2, false, !!L[i + 4], Math.max(2, s.legsNew + 1));
      if (!hit && headOn.has(s)) hit = { by: headOn.get(s), wall: false, ho: true, seg: null };
      if (!hit && (s.human || this.clients.size || this.logAllPasses)) {
        // a crossing that didn't kill: log why, to chase "I went through someone" / "a bot went through me"
        const allSegs = this.allSegs || (this.allSegs = []);
        if (this.allSegsTick !== this.tick) { buildSegs(this.snakes, allSegs); this.allSegsTick = this.tick; }
        const raw = hitTest(s, s.prev.x, s.prev.y, s.head.x, s.head.y, r, allSegs, 2, true);
        if (raw && !raw.wall && (s.human || raw.by.human || this.logAllPasses)) {
          const o = raw.by, why = o.protUntil > this.time ? "their spawn protection" : raw.seg.k === 0 ? "tail leeway" : raw.seg.k === raw.seg.n - 1 ? "head leeway or head-on" : "other";
          this.passes.push({ when: new Date().toISOString(), name: s.name, through: o.name, why, at: [r1(s.head.x), r1(s.head.y)], seg: raw.seg });
          if (this.passes.length > 100) this.passes.shift();
        }
      }
      if (prot && hit && !hit.wall) hit = null;
      // a player into a bot's newest piece, laid across their path a moment ago: their own line is
      // drawn about half a ping ahead of the server, so on their screen they were past before the
      // bot got there and it ran into them. Theirs, then: they go on and the bot is the one that crossed
      if (s.human && !s.doom && hit && !hit.wall && !hit.ho && hit.by !== s && !hit.by.human && hit.by.alive && hit.seg && hit.seg.k === hit.seg.n - 1) {
        const o = hit.by, P = hit.piece, d = P[1] - P[0] < 1e-6 ? Math.abs(o.head.y - s.head.y) : Math.abs(o.head.x - s.head.x);
        // (half a ping exactly: the extra 0.03 s handed players kills their own screens showed them
        // running into, mariokart's "unfair kill" clips, 26 Oct)
        if (d / Math.max(1, o.speed) < Math.min(0.15, (s.client ? s.client.rtt : 0) / 2)) { dead.push([o, s]); hit = null; }
      }
      if (s.human) {
        if (s.doom) {
          // a late turn may have taken the line out of the crash: recheck the last two legs against
          // the piece it crashed into as it was then (not as it is now: a tail that has since moved
          // on made the crash vanish, and players went through lines that way)
          // Every leg laid since the crash counts, not just the last two: crossing and then turning
          // twice fast pushed the crossing leg out of the check and called the crash off (uh_oh, 27 Oct)
          if (s.turned && !s.doom.ho) {
            const n = s.pts.length, P = s.doom.piece, far = s.speed * (this.time - s.doom.at + 0.6) + 5, legs = [];
            let gone = 0, ok = true;
            for (let i = n - 1, bx = s.head.x, by = s.head.y; i >= 0 && gone <= far && ok; i--) {
              const a = s.pts[i];
              // (the piece it crashed into as it was, and a real crossing of any line as it is now: a turn
              // that misses the first piece can still run the line through another, 27 Oct. Only crossings:
              // with hitTest's running-on-top rule, a bot that had ridden along beside an old leg since
              // turned every late-turn save near bots into a death, 28 Oct)
              ok = !(P && pieceCross(a.x, a.y, bx, by, P)) && !legCrossesAny(s, a.x, a.y, bx, by, segs);
              legs.push([a.x, a.y, bx, by]); gone += Math.abs(bx - a.x) + Math.abs(by - a.y); bx = a.x; by = a.y;
            }
            if (ok) { s.doomOff = { t: this.time, d: s.doom, legs: legs.slice(0, 2) }; s.doom = null; }
          }
          if (s.doom && this.time >= s.doom.t) {
            // only kill once the client's own reported head has reached the crash point;
            // a server running slightly ahead of the player must not kill them early
            const d = s.doom, p = s.cpos;
            let behind = 0;
            if (!this.serverAuth && p && p.d === d.dir && this.time - p.at < 0.35) {
              const px = p.x + DX[p.d] * s.speed * (this.time - p.at + p.lead), py = p.y + DY[p.d] * s.speed * (this.time - p.at + p.lead);
              behind = (d.x - px) * DX[d.dir] + (d.y - py) * DY[d.dir];
            }
            d.behind = r1(behind);
            // (nor while catching up after the server stalled: the turn that saves them may be among
            // the messages waiting to be read when this batch of steps is done)
            if ((this.catching || d.hold) && this.time < d.max) { d.hold = true; d.caught = (d.caught || 0) + 1; }
            else if (behind > 1.5 && this.time < d.max) { d.t = this.time + 0.03; d.extended++; }
            else dead.push([s, d.by]);
          }
        } else if (hit) {
          // (longer on a spiky connection: the turn that saves them can come a spike late)
          const slack = this.guard.slack ? this.guard.slack(this, s) : 0;
          const grace = Math.min(0.4, Math.max(0.06, (s.client ? s.client.rtt : 0.1) / 2 + 0.05 + slack));
          s.doom = { t: this.time + grace, by: hit.by, x: s.head.x, y: s.head.y, dir: s.dir, max: this.time + grace + 0.5, wall: hit.wall, seg: hit.seg, piece: hit.piece, ho: !!hit.ho,
            at: this.time, prev: s.prev && { x: r1(s.prev.x), y: r1(s.prev.y) }, extended: 0, slack };
        }
        s.turned = false;
      } else if (hit) dead.push([s, hit.by]);
    }
    for (const [s, by] of dead) this.kill(s, by);
    if (this.clients.size || this.logAllPasses) this.crossWatch(segs);
    if (this.duel) this.duelStep();
    // whatever made it, a line whose head isn't a number dies (it can't be drawn, and its pieces still kill)
    for (const s of this.snakes) if (s.alive && !(Number.isFinite(s.head.x) && Number.isFinite(s.head.y) && Number.isFinite(s.len))) {
      if (s.client) this.flag(s.client, "bad-number", "head " + JSON.stringify([s.head.x, s.head.y]));
      this.kill(s, null);
    }
    if (this.events) this.eventsTick(dt);
    // admin scripts on a timer (src/worker.js adminJs); one that throws is dropped
    if (this.hooks && this.hooks.length) for (const h of this.hooks.slice()) if (this.time - h.at >= h.every) {
      h.at = this.time;
      try { h.fn(this, dt); } catch (e) { this.hooks.splice(this.hooks.indexOf(h), 1); this.errs.push({ when: new Date().toISOString(), hook: String(e).slice(0, 200) }); }
    }

    for (const s of this.snakes) {
      if (!s.alive) continue;
      s.rub = rubCheck(s, segs);
      if (s.mv) mvStep(s, dt, segs, this.time);
      // overcharge: riding fills the charge bar; players fire a full bar with a key ("oc")
      s.over = s.overUntil > this.time;
      if (!s.over) s.charge = chargeStep(s.charge || 0, s.rub, s.len, dt);
      // bots hold a full bar until the road ahead is long and clear (a burst into a wall is suicide)
      if (!s.human && !s.over && s.charge >= 1 && rayFree(s, s.head.x, s.head.y, s.dir, 700, segs) > 600) this.overcharge(s);
      if (s.human) {
        this.guard.tick(this, s, dt, segs);
        if (s.client && s.client.sess && s.speed > s.client.sess.top) s.client.sess.top = Math.round(s.speed);
        const L = s.client && s.client.life;
        if (L) {
          L.maxLen = Math.max(L.maxLen, s.len); L.dist += s.speed * dt; L.maxBoost = Math.max(L.maxBoost, boostPct(s));
          L.rideNow = s.rub ? L.rideNow + dt : 0; L.rideRun = Math.max(L.rideRun, L.rideNow); if (s.rub) L.rideAll += dt;
          if (this.tick % C.TICK_HZ === 0 && !this.duel) {
            let alive = 0, top = true;
            for (const o of this.snakes) if (o.alive) { alive++; if (o !== s && o.len > s.len) top = false; }
            if (top && alive > 3) L.top = true;
          }
        }
      }
      updateSpeed(s, s.rub, dt);
      if (s.fixSpeed) s.speed = s.fixSpeed;
      // bots top out at the old limit: the extra third is the players' edge, and bots that fast
      // can't react in tight spaces
      const botMax = (s.human ? 0 : (LEVELS[this.levelFor(s)] || {}).fast ? C.MAX_SPEED : C.BOT_MAX + 42 * (this.heat || 0)) * (s.over ? C.OVER_CAP : 1);
      if (!s.human && s.speed > botMax) s.speed = botMax;
      const R = magnetR(s.len), hx = s.head.x, hy = s.head.y;
      const cx0 = Math.floor((hx - R) / 64), cx1 = Math.floor((hx + R) / 64), cy0 = Math.floor((hy - R) / 64), cy1 = Math.floor((hy + R) / 64);
      for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
        const cell = this.og.get(cx * 65536 + cy);
        if (!cell || !cell.size) continue;
        for (const o of cell) {
          if ((o.x - hx) * (o.x - hx) + (o.y - hy) * (o.y - hy) < R * R) {
            s.len += o.v * C.ORB_LEN;
            if (o.fromP) s.fromP = (s.fromP || 0) + o.v * C.ORB_LEN;
            if (s.client && s.client.life) s.client.life.bits++;
            eatBit(s);
            this.removeOrb(o);
            this.ev.push(["e", o.id, s.id]);
          }
        }
      }
    }
    // bits fade when their time is up (checked a few times a second)
    if ((this.dropCheck = (this.dropCheck || 0) - dt) <= 0) {
      this.dropCheck = 0.25;
      for (const o of this.drops) if (o.dieAt < this.time) { this.removeOrb(o); this.ev.push(["x", o.id]); }
    }
    // bit count follows the arena area; new ones turn up over a few seconds, not all at once
    const want = Math.round(C.ORB_DENSITY * this.size * this.size);
    this.refill = Math.min(8, (this.refill || 0) + Math.max(0, want - this.ambient) / C.FOOD_REFILL * dt);
    for (; this.refill >= 1 && this.ambient < want; this.refill--) this.addOrb(inArena(30), inArena(30), 1, HUES[(Math.random() * HUES.length) | 0], true, C.FOOD_TTL);

    if ((this.heatT = (this.heatT || 0) - dt) <= 0) { this.heatT = 1; this.updateHeat(); }
    if (this.mode === "duel" || this.tutorial) return;
    // arena grows and shrinks with the number of lines alive (a fixed size only with huge lines)
    let alive = 0, over = 0;
    for (const s of this.snakes) if (s.alive) { alive++; over += Math.max(0, s.len - C.GROW_PAST); }
    let target = this.fixedSize ? Math.min(C.ARENA_MAX, Math.sqrt(this.fixedSize ** 2 + C.GROW_AREA * over))
      : Math.max(C.ARENA_MIN, Math.min(C.ARENA_MAX, C.ARENA_K * Math.sqrt(alive)));
    // battle royale (admin event): the wall closes to a set size on a timer, onto anyone in its way
    const roy = this.events && this.events.royale;
    if (roy) target = roy.sizeAt(this.time);
    else if (target < this.size) {
      // never close in on anyone: stop short of the head nearest the wall
      const c = C.WORLD / 2;
      let far = 0;
      for (const s of this.snakes) if (s.alive) far = Math.max(far, Math.abs(s.head.x - c), Math.abs(s.head.y - c));
      target = Math.max(target, Math.min(this.size, 2 * far + 220));
    }
    if (Math.abs(target - this.size) > (roy ? 0.05 : 1)) {
      // (shrinking is decided before the move: the royale's wall reaches its target every step, so
      // checking after left every bit it passed lying outside, 28 Oct)
      const closing = target < this.size;
      this.size += Math.sign(target - this.size) * Math.min(Math.abs(target - this.size), (roy ? 400 : C.ARENA_RATE) * dt);
      ARENA.lo = (C.WORLD - this.size) / 2; ARENA.hi = ARENA.lo + this.size;
      // bits the wall closes over are pushed in ahead of it
      // (over a copy: a drop put back inside joins the map; in an arena under 24 across "inside" is
      // still past the wall, and the same loop took it out and put it back forever, 28 Oct)
      if (closing) for (const o of [...this.orbs.values()])
        if (o.x < ARENA.lo + 8 || o.y < ARENA.lo + 8 || o.x > ARENA.hi - 8 || o.y > ARENA.hi - 8) {
          this.removeOrb(o); this.ev.push(["x", o.id]);
          const in_ = q => Math.max(ARENA.lo + 12, Math.min(ARENA.hi - 12, q));
          // (every bit bounces in ahead of the wall now, not just drops: thatsez1's request, 28 Oct)
          if (this.size > 40) this.addOrb(in_(o.x), in_(o.y), o.v, o.hue, true, o.dieAt ? Math.max(0.5, o.dieAt - this.time) : 0, o.drop, o.fromP);
        }
    }
  }

  // how long the server stalled just now (for 0.3 s after), in seconds
  stallFor() { return this.stallLen && this.time - this.stallAt < 0.3 ? this.stallLen : 0; }

  // Advance by real elapsed time and broadcast one snapshot.
  update(elapsed) {
    this.useArena();
    this.acc += Math.min(elapsed, 0.25);
    // the server itself stalled (a batch of steps with no messages read): turns that come in just
    // after may be that much later through no fault of the player's (Room.stallFor, the guard)
    if (this.acc >= 3 * C.STEP) { this.stallLen = this.acc - C.STEP; this.stallAt = this.time + this.acc; }
    // (catching: more steps follow in this batch, with no messages read in between)
    while (this.acc >= C.STEP) { this.acc -= C.STEP; this.catching = this.acc >= C.STEP; this.step(C.STEP); }
    this.catching = false;
    // a crash held over a catch-up gets a step more, after the messages that came in meanwhile
    for (const s of this.snakes) if (s.doom && s.doom.hold) { s.doom.hold = false; s.doom.t = Math.max(s.doom.t, this.time + C.STEP); }
    this.tick++;
    for (const s of this.snakes) if (s.sayAt && this.time >= s.sayAt) { if (s.alive) this.ev.push(["say", s.id, s.sayI]); s.sayAt = 0; }
    const sn = [];
    for (const s of this.snakes) {
      if (!s.alive) continue;
      sn.push(s.id, r1(s.head.x), r1(s.head.y), s.dir, r1(s.len), r1(s.speed), s.ack, s.kills, s.rub ? s.rub.id : 0, s.protUntil > this.time ? 1 : 0);
    }
    // every 30 s: anyone in the game who doesn't behave like the real client gets noted (once)
    this.guard.periodic(this);
    // every six seconds, a ping of our own that each client echoes straight back
    if (this.tick % (6 * C.TICK_HZ) === 0) { const sp = JSON.stringify({ t: "sp", s: Math.round(this.time * 1000) / 1000 }); for (const c of this.clients) c.send(sp); }
    if (this.cull) { this.sendCulled(sn); this.ev = []; return; }
    const msg = JSON.stringify({ t: "s", k: this.tick, tm: Math.round(this.time * 1000) / 1000, ar: [r1(ARENA.lo), r1(ARENA.hi)], sn, ev: this.ev });
    this.ev = [];
    for (const c of this.clients) c.send(msg);
  }
}
