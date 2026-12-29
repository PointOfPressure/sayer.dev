/* td-data: every number noom's TD plays by.

   The 2019 original shipped 28 towers, 62 enemy types, 5 modes, 4 difficulties
   and 140 waves on 4 boards. Most of it was variations on the same three ideas,
   and the parts that were genuinely different were buried. This is the same
   game cut down to what earns its place: 14 towers that each do a job nothing
   else does, 12 authored levels with a board and an idea each, and one
   difficulty, because an authored curve and five difficulty multipliers cannot
   both be true.

   Units: range and splash are in CELLS. Fire rate is shots per second. Enemy
   speed and projectile speed are px/sec against the original 40px grid and are
   divided by 40 on the way into the sim, so the tables below stay comparable
   with the source they came from.

   Two conventions worth knowing before reading the tables:
   - `penalty` values are damage MULTIPLIERS, never zero. Nothing in this game
     is immune to anything; the worst case is 0.35 and it always shows a tick.
   - `heavyArmor` on an enemy is also a multiplier: 0.55 means it takes 55% of
     what lands. Armour pierce moves that number toward 1. */
window.TD = (function () {
  "use strict";

  /* ============================ TOWERS ============================
     Five jobs, and for four of them a second tower that does the job from the
     other end. Nothing here is a strict upgrade of anything else, and nothing
     is the mandatory answer to a single enemy: the closest is PULSE against
     phase, and phase is heavy resistance rather than immunity, so PULSE is a
     large convenience and never a tax. */

  var TDEFS = {
    gun: {
      label: 'SENTINEL', cost: 100, dmg: 22, rate: 1.6, range: 2.6, pspd: 320,
      splash: 0, slow: 0, knock: 0.05, color: '#bbffd2', role: 'backbone',
      good: 'anything, cheaply', weak: 'armour, mass',
      desc: 'Twin autocannon. Cheap, accurate, never the wrong answer and never the best one.',
      penalty: { _armored: 0.62 }
    },
    slow: {
      label: 'CRYO', cost: 90, dmg: 14, rate: 1.1, range: 2.6, pspd: 240,
      splash: 0, slow: 0.55, slowDur: 2.6, color: '#44d4ff', role: 'control',
      good: 'buying every other tower more time', weak: 'killing things itself',
      desc: 'Freeze field. Holds a target at 55% speed for 2.6s. Doubles the value of whatever stands beside it.',
      penalty: {}
    },
    bomb: {
      label: 'BURST', cost: 160, dmg: 46, rate: 0.62, range: 2.8, pspd: 210,
      splash: 1.1, slow: 0, knock: 0.45, color: '#ff9f43', role: 'area',
      good: 'packs, splitters, swarm', weak: 'single heavy targets',
      desc: 'Concussive shell. Splash 1.1 cells and a shove that costs the whole pack ground.',
      penalty: { fast: 0.72, scout: 0.62 }
    },
    snipe: {
      label: 'APEX', cost: 175, dmg: 110, rate: 0.42, range: 5.2, pspd: 520,
      splash: 0, slow: 0, markBonus: 0.35, color: '#72ff9f', role: 'marksman',
      good: 'bosses, elites, anything with a health bar worth reading',
      weak: 'crowds, speed',
      desc: 'Long rail. Marks what it hits: the mark adds 35% to every other tower\'s damage for 2.5s.',
      penalty: { fast: 0.60, scout: 0.55, swarm: 0.55 }
    },
    bastion: {
      label: 'RAMPART', cost: 190, dmg: 30, rate: 0.9, range: 2.2, pspd: 220,
      splash: 0.9, slow: 0, knock: 0.9, auraSlow: 0.12, auraRange: 2.0,
      color: '#aaaacc', role: 'denial',
      good: 'holding a corner, buying the board time', weak: 'reach, bosses',
      desc: 'Impact mortar. Throws what it hits back down the lane and drags everything nearby to 88% speed.',
      penalty: { boss: 0.70 }
    },
    chain: {
      label: 'ARC', cost: 170, dmg: 34, rate: 0.85, range: 3.0, pspd: 420,
      splash: 0, slow: 0, armorPierce: 0.30, knock: 0.06,
      chainJumps: 2, chainDmg: 18, chainRange: 2.4,
      color: '#88ffff', role: 'chain',
      good: 'lines, corridors, anything walking single file', weak: 'shields',
      desc: 'Arc discharge. Jumps to two more targets and ignores 30% of heavy armour on the way.',
      penalty: { _shield: 0.55 }
    },
    amp: {
      label: 'AMP', cost: 120, dmg: 0, rate: 0, range: 3.2, pspd: 0,
      splash: 0, slow: 0, ampBoost: 0.22, ampRange: 3.2,
      color: '#ffcc44', role: 'support',
      good: 'a cluster you already committed to', weak: 'standing alone',
      desc: '+22% damage to every tower within 3.2 cells. Does not fire. Worth exactly as much as what it stands next to.',
      penalty: {}
    },
    beacon: {
      label: 'BEACON', cost: 150, dmg: 0, rate: 0, range: 2.6, pspd: 0,
      splash: 0, slow: 0, goldPerWave: 12, killGold: 5,
      color: '#ffdd66', role: 'economy',
      good: 'the long game', weak: 'the wave in front of you',
      desc: '+12g every wave, +5g per kill in range. Does not fire. A pad spent here is a pad not defending.',
      penalty: {}
    },
    flak: {
      label: 'FLAK', cost: 175, dmg: 13, rate: 3.4, range: 2.6, pspd: 470,
      splash: 0.7, slow: 0, knock: 0.07, antiFast: 1.5, antiScout: 1.5,
      color: '#ffbb44', role: 'anti-swarm',
      good: 'runners, darts, mites', weak: 'armour',
      desc: 'Rapid burst flak. +50% against anything fast. Turns a sprint into a shuffle.',
      penalty: { _armored: 0.55 }
    },
    emp: {
      label: 'PULSE', cost: 200, dmg: 26, rate: 1.0, range: 2.6, pspd: 320,
      splash: 1.4, slow: 0.55, slowDur: 1.2, stun: 0.6, breakPhase: true,
      color: '#ff88ff', role: 'disruption',
      good: 'phase units, dense packs, anything mid-ability',
      weak: 'raw damage',
      desc: 'Ion burst. Drops phase, stuns for 0.6s and interrupts whatever the target was about to do.',
      penalty: {}
    },
    laser: {
      label: 'BEAM', cost: 230, dmg: 14, rate: 7.0, range: 3.4, pspd: 900,
      splash: 0, slow: 0, color: '#FF4466', role: 'sustained',
      good: 'one big thing standing still', weak: 'armour, shields, crowds',
      desc: 'Continuous beam. The highest single-target output in the game and the worst answer to a crowd.',
      penalty: { _armored: 0.50, _shield: 0.55, fast: 0.70 }
    },
    inferno: {
      label: 'PYRENAD', cost: 200, dmg: 6, rate: 4.0, range: 2.1, pspd: 360,
      splash: 0.55, slow: 0, burnDps: 14, burnDur: 3.0,
      color: '#ff6622', role: 'burn',
      good: 'regenerators, queues, anything that has to walk past it',
      weak: 'reach, armour',
      desc: 'Flame projector. Short range, and the burn keeps working after the target leaves the cone.',
      penalty: { _armored: 0.45 }
    },
    void_lens: {
      label: 'VOID LENS', cost: 260, dmg: 135, rate: 0.30, range: 6.0, pspd: 620,
      splash: 0, slow: 0, pierce: 2, slowDmgBonus: 0.8,
      color: '#9966dd', role: 'artillery',
      good: 'long straights, stacked lanes, held targets',
      weak: 'anything that never lines up',
      desc: 'Punches through 2 enemies behind the first. +80% damage against anything slowed or held.',
      penalty: { fast: 0.55, scout: 0.50 }
    },
    nova: {
      label: 'NOVA', cost: 420, dmg: 420, rate: 0, range: 4.2, pspd: 0,
      splash: 4.2, slow: 0, novaInterval: 14, limit: 1,
      color: '#ffdddd', role: 'ultimate',
      good: 'the last level of the last world', weak: 'a budget',
      desc: 'Detonates every 14s for 420 across 4.2 cells. One per board, and it costs a wave of income.',
      penalty: {}
    }
  };

  /* Order matters: it is the order they unlock and the order the shop draws. */
  var TKEYS = ['gun','slow','bomb','snipe','bastion','chain','amp','beacon',
               'flak','emp','laser','inferno','void_lens','nova'];

  /* ---------------- branches ----------------
     Level 3 is a fork and there is no going back short of selling. Both sides
     are worth taking, and each one gives up something the other keeps: this is
     the choice the old build did not have, because its two paths were mostly
     "more damage" and "more damage differently". */
  var MUTATIONS = {
    gun: {
      a: { label: 'TWIN-LINK', rateMul: 1.55, dmgMul: 0.86,
           desc: '+55% fire rate, -14% damage. Shreds unarmoured, still bounces off plate.' },
      b: { label: 'PENETRATOR', dmgMul: 1.32, armorPierce: 0.45,
           desc: '+32% damage, ignores 45% of heavy armour. Slower, and it hurts tanks.' }
    },
    slow: {
      a: { label: 'DEEP FREEZE', slow: 0.30, slowDur: 3.6,
           desc: 'Holds at 30% speed for 3.6s. Nearly a stop, and it still does no damage.' },
      b: { label: 'FROSTBITE', frostDmg: 16, frostDmgAura: 5, slow: 0.62,
           desc: 'Weaker slow, but 16 on application and 5/s to everything in range.' }
    },
    bomb: {
      a: { label: 'NAPALM', burnDps: 18, burnDur: 4.5,
           desc: 'The blast leaves fire: 18/s for 4.5s. Damage over the whole wave, not on impact.' },
      b: { label: 'CONCUSSION', splashBonus: 1.0, knock: 0.95,
           desc: '+1.0 splash and double the shove. Moves the wave backwards instead of killing it.' }
    },
    snipe: {
      a: { label: 'CRITICAL EYE', markBonus: 0.60,
           desc: 'Marks add 60% instead of 35%. Every other tower on the board gets better.' },
      b: { label: 'LONG SHOT', dmgMul: 1.30, rangeBonus: 1.6,
           desc: '+30% damage, +1.6 range. Covers the board alone and shares nothing.' }
    },
    bastion: {
      a: { label: 'LAUNCHER', knock: 1.9, splashBonus: 0.4, dmgMul: 0.85,
           desc: 'Throws the pack nearly two cells back. Almost no damage. Time is the damage.' },
      b: { label: 'ANVIL', dmgMul: 1.5, auraSlow: 0.26, knock: 0.4,
           desc: '+50% damage and a 26% slow field. Holds ground rather than giving it back.' }
    },
    chain: {
      a: { label: 'CASCADE', chainJumps: 4, chainDmg: 22, chainRange: 2.9,
           desc: '4 jumps at 22, reaching further. A single shot can touch five enemies.' },
      b: { label: 'HIGH VOLTAGE', dmgMul: 1.45, chainJumps: 1, chainDmg: 30, armorPierce: 0.5,
           desc: '+45% primary, one jump, 50% armour pierce. A chain tower that stopped being one.' }
    },
    amp: {
      a: { label: 'OVERCLOCK', boostBonus: 0.14, rangeBonusAmp: 0.9,
           desc: '+14% more damage aura, reaching 0.9 cells further. More towers, more damage.' },
      b: { label: 'RESONANCE', rateBoost: 0.18,
           desc: 'Also grants +18% fire rate. Worth more on BEAM and FLAK, worth less on APEX.' }
    },
    beacon: {
      a: { label: 'GOLD RUSH', goldPerWave: 22, killGold: 9,
           desc: '+22g a wave, +9g per kill in range. Pure economy, still no gun.' },
      b: { label: 'BULWARK', dmgAura: 0.20, goldPerWave: 8,
           desc: 'Half the income, but +20% damage to everything in range. Stops being dead weight.' }
    },
    flak: {
      a: { label: 'SHRAPNEL', splashBonus: 1.1, dmgMul: 1.18,
           desc: '+1.1 splash, +18% damage. Answers crowds generally rather than fast ones.' },
      b: { label: 'INTERCEPTOR', antiFast: 2.3, antiScout: 2.3, dmgMul: 0.82,
           desc: '+130% against fast, -18% against everything else. A specialist that means it.' }
    },
    emp: {
      a: { label: 'OVERLOAD', burstDmg: 60, splashBonus: 0.5,
           desc: 'The burst deals 60 to everything in the blast. Disruption that also kills.' },
      b: { label: 'DISRUPTION', rangeBonus: 1.2, stun: 1.4, permReveal: true,
           desc: '+1.2 range, 1.4s stun, and phase never comes back. Control, not damage.' }
    },
    laser: {
      a: { label: 'OVERCLOCK', rateMul: 1.45,
           desc: '+45% fire rate. Absurd against one target, still useless against ten.' },
      b: { label: 'FOCUSED BEAM', dmgMul: 1.28, shieldPen: 0.45, armorPen: 0.35,
           desc: '+28% damage and most of the shield and armour penalty gone.' }
    },
    inferno: {
      a: { label: 'NAPALM SPREAD', burnDps: 30, burnDur: 6.0, splashBonus: 0.45,
           desc: 'Burn 30/s for 6s across a wider cone. Everything that walks past is already dying.' },
      b: { label: 'BLUE FLAME', dmgMul: 1.75, burnDps: 22, burnDur: 3.0, rangeBonus: 0.5,
           desc: '+75% direct damage, hotter and shorter burn, +0.5 range.' }
    },
    void_lens: {
      a: { label: 'ABYSSAL FOCUS', slowDmgBonus: 1.8, dmgMul: 1.1,
           desc: '+180% against slowed or held targets. Pair it with CRYO or it is just a rifle.' },
      b: { label: 'VOID PIERCE', pierce: 4, rangeBonus: 1.0, dmgMul: 1.15,
           desc: 'Punches through 4, +1.0 range, +15% damage. Wants a long straight lane.' }
    },
    nova: {
      a: { label: 'SUPERNOVA', intervalMul: 0.70, dmgMul: 1.25,
           desc: 'Pulses every 9.8s for 25% more. The board simply stops arriving.' },
      b: { label: 'SOLAR FLARE', splashBonus: 2.6, burnDps: 34, burnDur: 5.0,
           desc: '+2.6 splash and everything caught burns for 34/s. Covers most of a board.' }
    }
  };

  /* ---------------- mastery ----------------
     Levels 4 and 5 are not a second choice, they are the first one paying off:
     the numbers below are shared, and on top of them the branch you took at
     level 3 is applied again (60% at L4, in full at L5). A TWIN-LINK SENTINEL
     ends up somewhere a PENETRATOR never goes. Only the names are per-branch,
     because a tower that has been taken all the way should have earned one. */
  var MASTERY_TIERS = {
    l4: { costMul: 1.7, dmgMul: 1.24, rateMul: 1.12, rangeBonus: 0.30, branchMul: 0.6 },
    l5: { costMul: 2.9, dmgMul: 1.34, rateMul: 1.18, rangeBonus: 0.40, branchMul: 1.0 }
  };
  var MASTERY_NAMES = {
    gun:       { a: ['HARDPOINT', 'STORM OF STEEL'],   b: ['BREACHER', 'ARMOUR BANE'] },
    slow:      { a: ['ABSOLUTE ZERO', 'TIME STOP'],    b: ['HOARFROST', 'WINTER'] },
    bomb:      { a: ['FIRESTORM', 'SCORCHED LINE'],    b: ['EARTHSHAKER', 'AVALANCHE'] },
    snipe:     { a: ['SPOTTER', 'EXECUTIONER'],        b: ['MARKSMAN', 'HORIZON'] },
    bastion:   { a: ['CATAPULT', 'TIDEBREAKER'],       b: ['CITADEL', 'UNMOVED'] },
    chain:     { a: ['LATTICE', 'THUNDERSTORM'],       b: ['SPIKE', 'RAILARC'] },
    amp:       { a: ['CHORUS', 'SIGNAL BEACON'],       b: ['CADENCE', 'HARMONIC'] },
    beacon:    { a: ['GOLD SEAM', 'TREASURY'],         b: ['REDOUBT', 'KEEP'] },
    flak:      { a: ['SPLINTER', 'IRON RAIN'],         b: ['ESCORT', 'NO FLY ZONE'] },
    emp:       { a: ['ION STORM', 'WHITE OUT'],        b: ['JAMMER', 'DEAD AIR'] },
    laser:     { a: ['OVERDRIVE', 'CONTINUOUS WAVE'],  b: ['LANCE', 'CUTTING LIGHT'] },
    inferno:   { a: ['WILDFIRE', 'FIRE LORD'],         b: ['BLOWTORCH', 'SOLAR CORE'] },
    void_lens: { a: ['EVENT HORIZON', 'SINGULARITY'],  b: ['SPEAR', 'THROUGH-LINE'] },
    nova:      { a: ['PULSAR', 'MAGNETAR'],            b: ['CORONA', 'SOLAR WIND'] }
  };

  /* Which mutation key maps onto which live tower property, and how. Walking a
     table is what keeps 14 towers x 2 branches x 2 tiers from becoming a wall
     of if-checks in the sim. */
  var MOD_OPS = [
    { key: 'dmgMul',        op: 'mul',    prop: 'dmg', round: true },
    { key: 'rateMul',       op: 'mul',    prop: 'rate' },
    { key: 'rangeBonus',    op: 'add',    prop: 'range' },
    { key: 'splashBonus',   op: 'add',    prop: 'splash' },
    { key: 'slow',          op: 'set',    prop: 'slow',      pairKey: 'slowDur', pairProp: 'slowDur' },
    { key: 'slowDur',       op: 'set',    prop: 'slowDur' },
    { key: 'burnDps',       op: 'set',    prop: 'burnDps',   pairKey: 'burnDur', pairProp: 'burnDur' },
    { key: 'knock',         op: 'set',    prop: 'knock' },
    { key: 'armorPierce',   op: 'set',    prop: 'armorPierce' },
    { key: 'armorPen',      op: 'set',    prop: 'armorPen' },
    { key: 'shieldPen',     op: 'set',    prop: 'shieldPen' },
    { key: 'pierce',        op: 'set',    prop: 'pierce' },
    { key: 'chainJumps',    op: 'set',    prop: 'chainJumps' },
    { key: 'chainDmg',      op: 'set',    prop: 'chainDmg' },
    { key: 'chainRange',    op: 'set',    prop: 'chainRange' },
    { key: 'markBonus',     op: 'set',    prop: 'markBonus' },
    { key: 'burstDmg',      op: 'set',    prop: 'burstDmg' },
    { key: 'stun',          op: 'set',    prop: 'stun' },
    { key: 'permReveal',    op: 'flag',   prop: 'permReveal' },
    { key: 'auraSlow',      op: 'set',    prop: 'auraSlow' },
    { key: 'antiFast',      op: 'set',    prop: 'antiFast' },
    { key: 'antiScout',     op: 'set',    prop: 'antiScout' },
    { key: 'frostDmg',      op: 'set',    prop: 'frostDmg' },
    { key: 'frostDmgAura',  op: 'set',    prop: 'frostDmgAura' },
    { key: 'slowDmgBonus',  op: 'set',    prop: 'slowDmgBonus' },
    { key: 'goldPerWave',   op: 'set',    prop: 'goldPerWave' },
    { key: 'killGold',      op: 'set',    prop: 'killGold' },
    { key: 'dmgAura',       op: 'set',    prop: 'dmgAura' },
    { key: 'boostBonus',    op: 'addDef', prop: 'ampBoost' },
    { key: 'rangeBonusAmp', op: 'addDef', prop: 'ampRange' },
    { key: 'rateBoost',     op: 'set',    prop: 'rateBoost' },
    { key: 'intervalMul',   op: 'mul',    prop: 'novaInterval' }
  ];

  /* ---------------- targeting ----------------
     Three, not seven. "lowest HP" and "fastest" were traps in almost every
     board state, and "nearest" and "elite first" duplicated first and strong. */
  var TARGET_DEFAULTS = {
    gun: 'first', slow: 'first', bomb: 'first', snipe: 'strong', bastion: 'first',
    chain: 'first', amp: 'first', beacon: 'first', flak: 'first', emp: 'first',
    laser: 'strong', inferno: 'first', void_lens: 'strong', nova: 'first'
  };
  var TARGET_MODES  = ['first', 'last', 'strong'];
  var TARGET_LABELS = { first: '1ST', last: 'LAST', strong: 'BIG' };
  var TARGET_TIPS   = {
    first: 'Furthest along the lane',
    last: 'Closest to the entry, holds the back',
    strong: 'Most health left'
  };

  /* ---------------- synergies ----------------
     Adjacency bonuses for pairs that genuinely combine, at 2.5 cells so it
     costs a pad choice rather than happening by accident. Pruned from ~40 pairs
     that mostly existed because both towers existed. */
  var SYNERGIES = [
    { a: 'slow',  b: 'laser',     r: 2.5, bonus: 0.30, label: 'ZERO BEAM' },
    { a: 'slow',  b: 'void_lens', r: 2.5, bonus: 0.30, label: 'HELD TARGET' },
    { a: 'slow',  b: 'gun',       r: 2.5, bonus: 0.22, label: 'CRYO SHOT' },
    { a: 'slow',  b: 'inferno',   r: 2.5, bonus: 0.26, label: 'THERMAL SHOCK' },
    { a: 'bomb',  b: 'flak',      r: 2.5, bonus: 0.22, label: 'SATURATION' },
    { a: 'bomb',  b: 'bastion',   r: 2.5, bonus: 0.24, label: 'HAMMER LINE' },
    { a: 'snipe', b: 'laser',     r: 3.0, bonus: 0.30, label: 'SIGNAL LOCK' },
    { a: 'snipe', b: 'void_lens', r: 3.0, bonus: 0.26, label: 'FIRE CONTROL' },
    { a: 'chain', b: 'emp',       r: 2.5, bonus: 0.26, label: 'IONISED AIR' },
    { a: 'chain', b: 'slow',      r: 2.5, bonus: 0.22, label: 'ARC FREEZE' },
    { a: 'amp',   b: 'beacon',    r: 2.5, bonus: 0.15, label: 'RELAY' },
    { a: 'emp',   b: 'bastion',   r: 2.5, bonus: 0.22, label: 'STAGGER' },
    { a: 'flak',  b: 'inferno',   r: 2.5, bonus: 0.20, label: 'FIRESTORM' },
    { a: 'nova',  b: 'amp',       r: 3.0, bonus: 0.20, label: 'OVERSEER' }
  ];

  /* ============================ ENEMIES ============================
     Each entry carries `name` and `counter` because both are shown to the
     player: in the wave preview before they commit, and in the bestiary. An
     enemy whose counter cannot be stated in eight words is an enemy that does
     not teach itself. */

  var EDEFS = {
    /* --- runners: the baseline the whole curve is measured against --- */
    basic:    { name: 'GRUNT',   hp: 80,  spd: 62,  reward: 8,  color: '#bbffd2', size: 0.55, liveDmg: 1,
                counter: 'Anything. This is the control group.' },
    fast:     { name: 'RUNNER',  hp: 40,  spd: 118, reward: 11, color: '#e8ffb0', size: 0.45, liveDmg: 1,
                counter: 'FLAK, or slow it and let the lane do the work.' },
    scout:    { name: 'DART',    hp: 24,  spd: 172, reward: 14, color: '#ffff88', size: 0.38, liveDmg: 1,
                counter: 'FLAK. Single shots will not track it.' },
    swarm:    { name: 'MITE',    hp: 18,  spd: 150, reward: 4,  color: '#ffdd44', size: 0.28, liveDmg: 1,
                zigzag: true, zigzagAmp: 7,
                counter: 'Splash. Any splash. They arrive forty at a time.' },

    /* --- armour: the reason a damage-per-second number is not the whole story --- */
    tank:     { name: 'HULK',    hp: 380, spd: 36,  reward: 24, color: '#9999ff', size: 0.70, liveDmg: 1,
                heavyArmor: 0.55,
                counter: 'Armour pierce: PENETRATOR, ARC, or a big single hit.' },
    shielded: { name: 'WARD',    hp: 160, spd: 44,  reward: 24, color: '#aaaaff', size: 0.60, liveDmg: 1,
                shield: 120,
                counter: 'Break the shell first. Splash ignores it entirely.' },
    warden:   { name: 'AEGIS',   hp: 200, spd: 44,  reward: 28, color: '#6699ff', size: 0.64, liveDmg: 1,
                shield: 340, shieldBlock: 0.45,
                counter: 'Sustained fire. It blocks half of everything until the shell goes.' },
    bastion_e:{ name: 'SIEGE',   hp: 900, spd: 18,  reward: 58, color: '#6677cc', size: 0.82, liveDmg: 2,
                heavyArmor: 0.70, shield: 250,
                counter: 'Everything you own, in one place, for a while.' },

    /* --- things that get worse if you kill them badly --- */
    splitter: { name: 'CLEAVER', hp: 280, spd: 40,  reward: 30, color: '#ffaa44', size: 0.65, liveDmg: 1,
                counter: 'Kill it where splash can reach the two halves.' },
    hive:     { name: 'BROOD',   hp: 340, spd: 22,  reward: 44, color: '#ffcc44', size: 0.73, liveDmg: 1,
                spawnInterval: 6.0,
                counter: 'Focus it early. It makes more every six seconds.' },
    regen:    { name: 'MENDER',  hp: 300, spd: 40,  reward: 30, color: '#55ff88', size: 0.62, liveDmg: 1,
                regenRate: 16,
                counter: 'Burn. PYRENAD, or burst it faster than 16/s.' },
    void:     { name: 'SEED',    hp: 120, spd: 28,  reward: 12, color: '#cc44ff', size: 0.58, liveDmg: 2,
                counter: 'Kill it early in the lane, not at the gate.' },

    /* --- economy pressure --- */
    leecher:  { name: 'SIPHON',  hp: 120, spd: 74,  reward: 20, color: '#ff5577', size: 0.52, liveDmg: 1,
                leechGold: 35,
                counter: 'Do not let it through. It leaves with your gold.' },
    charger:  { name: 'LANCE',   hp: 170, spd: 132, reward: 22, color: '#ff9966', size: 0.48, liveDmg: 2,
                charger: true,
                counter: 'CRYO. Its dash is what kills you, not its health.' },

    /* --- stealth: heavy resistance, never immunity --- */
    phantom:  { name: 'PHANTOM', hp: 95,  spd: 92,  reward: 22, color: '#aa88ff', size: 0.50, liveDmg: 1,
                phaseInterval: 3.0, phaseDur: 1.6,
                counter: 'PULSE drops the phase. Splash lands through it anyway.' },
    ghost:    { name: 'WRAITH',  hp: 210, spd: 48,  reward: 28, color: '#88bbff', size: 0.60, liveDmg: 1,
                ghostArmor: 0.30,
                counter: 'Splash and burn. Direct fire lands at 30%.' },

    /* --- elites and bosses --- */
    elite:    { name: 'OPERATIVE', hp: 720, spd: 36, reward: 48, color: '#ff6644', size: 0.75, liveDmg: 2,
                heavyArmor: 0.50,
                counter: 'Mark it and focus. It is one target, not a wave.' },
    swarmlord:{ name: 'BROODLORD', hp: 1200, spd: 30, reward: 78, color: '#ff8844', size: 0.88, liveDmg: 3,
                heavyArmor: 0.40, swarmSpawn: 3, swarmInterval: 4.0,
                counter: 'Splash for the brood, single target for the lord.' },
    boss:     { name: 'CORE',    hp: 1500, spd: 28, reward: 110, color: '#FF4466', size: 0.85, liveDmg: 5,
                heavyArmor: 0.42, bossPhases: 2,
                counter: 'Everything at once, plus both abilities.' },
    finalboss:{ name: 'CONVERGENCE', hp: 3000, spd: 22, reward: 220, color: '#ff2244', size: 1.0, liveDmg: 8,
                heavyArmor: 0.50, shield: 400, regenRate: 22, bossPhases: 3, phaseSpawns: true,
                counter: 'Three phases. Save your strike for the third.' },

    /* --- world 2: the factory. Industrial, boxy, and slower than it looks --- */
    drone:    { name: 'DRONE',   hp: 100, spd: 55,  reward: 9,  color: '#8899bb', size: 0.52, liveDmg: 1,
                counter: 'Anything. Factory-standard.' },
    crawler:  { name: 'CRAWLER', hp: 34,  spd: 134, reward: 12, color: '#cc9955', size: 0.42, liveDmg: 1,
                counter: 'FLAK, or a slow field it has to cross.' },
    probe:    { name: 'PROBE',   hp: 20,  spd: 176, reward: 15, color: '#88ccff', size: 0.35, liveDmg: 1,
                counter: 'FLAK. It outruns everything else.' },

    /* --- world 3: the wasteland. Mutants that punish sloppy kills --- */
    husk:     { name: 'HUSK',    hp: 80,  spd: 54,  reward: 10, color: '#99aa55', size: 0.50, liveDmg: 1,
                radTrail: true, radTrailDmg: 2,
                counter: 'Anything, but not next to your only tower.' },
    skitter:  { name: 'SKITTER', hp: 30,  spd: 150, reward: 13, color: '#ccbb44', size: 0.38, liveDmg: 1,
                zigzag: true, zigzagAmp: 4,
                counter: 'Splash. It does not walk in a straight line.' },
    stalker:  { name: 'STALKER', hp: 46,  spd: 162, reward: 17, color: '#bb6644', size: 0.42, liveDmg: 1,
                counter: 'FLAK, or slow it before the long straight.' },
    irradiated:{ name: 'BLIGHT', hp: 105, spd: 128, reward: 14, color: '#88ff44', size: 0.48, liveDmg: 1,
                radTrail: true, radTrailDmg: 3,
                counter: 'Kill it away from your towers. It corrodes what it passes.' },
    flesh_hulk:{ name: 'RAVENER', hp: 640, spd: 28, reward: 36, color: '#66cc33', size: 0.78, liveDmg: 3,
                heavyArmor: 0.50, berserk: true, berserkSpd: 1.7, berserkHpPct: 0.5,
                counter: 'Kill it above half health or it doubles its speed.' },
    toxic_carrier:{ name: 'CARRIER', hp: 270, spd: 38, reward: 30, color: '#bbff44', size: 0.66, liveDmg: 2,
                deathCloud: true, deathCloudDmg: 20, deathCloudRange: 2.4,
                counter: 'Do not kill it inside the pack. The cloud finishes them for you.' },
    mutagen_spawn:{ name: 'SAC',  hp: 200, spd: 52, reward: 24, color: '#aaff66', size: 0.58, liveDmg: 1,
                splitOnDeath: 3, splitType: 'irradiated', splitScale: 0.55,
                counter: 'Splash. Three BLIGHTs come out of every one.' },
    behemoth: { name: 'BEHEMOTH', hp: 2400, spd: 22, reward: 150, color: '#ff4400', size: 1.0, liveDmg: 8,
                heavyArmor: 0.55, bossPhases: 2, radStorm: true, radStormInterval: 12,
                counter: 'Repair between storms. Strike when it stops to roar.' },

    /* --- world 4: the void. Every one of these attacks your board, not your lives --- */
    shambler: { name: 'SHAMBLER', hp: 360, spd: 24, reward: 32, color: '#9966cc', size: 0.72, liveDmg: 2,
                fearAura: 0.15, fearAuraRange: 2,
                counter: 'Slow, tough, and it makes everything near it worse. Kill it first.' },
    eldritch_tendril:{ name: 'TENDRIL', hp: 190, spd: 35, reward: 28, color: '#8855bb', size: 0.62, liveDmg: 1,
                tendrilGrab: true, tendrilRange: 3, tendrilPull: 90,
                counter: 'It drags the pack forward. RAMPART throws them back.' },
    void_screamer:{ name: 'SCREAMER', hp: 230, spd: 48, reward: 34, color: '#7744aa', size: 0.58, liveDmg: 2,
                silenceOnDeath: true, silenceRange: 2.6, silenceDur: 2.0,
                counter: 'Kill it away from your towers, or last.' },
    mind_flayer:{ name: 'FLAYER', hp: 290, spd: 38, reward: 40, color: '#aa55dd', size: 0.68, liveDmg: 2,
                mindControl: true, mindCtrlRange: 2.5, mindCtrlDur: 5,
                counter: 'It turns a tower against you for 5s. HOLD it, then kill it.' },
    primordial_horror:{ name: 'THE ELDER', hp: 3400, spd: 18, reward: 260, color: '#6600cc', size: 1.1, liveDmg: 10,
                heavyArmor: 0.45, shield: 600, bossPhases: 3, phaseShift: true,
                phaseShiftPct: 0.30, phaseShiftDur: 2.2, phaseSpawns: true,
                counter: 'It shifts out of reach. PULSE brings it back.' }
  };

  /* ============================ BOARDS ============================
     Twelve boards, one per level. `wp` is the lane in grid coordinates on the
     16x12 board. `pads` is the number of build pads the generator should place;
     `high` are hand-placed raised pads, which cost the same and give +0.6 range
     and +12% damage, so a good pad is a thing worth fighting over.

     Two boards in the old data lied about themselves: TWIN PATH's waypoints
     doubled back on themselves so "split lanes" was one lane walked twice, and
     THE LOOP cut straight across the middle of the loop it had just drawn. Both
     are re-cut below. */
  var BOARDS = {
    crossroads: {
      name: 'CROSSROADS', blurb: 'One lane, three corners. Everything you build covers something.',
      wp: [[0,5],[3,5],[3,1],[7,1],[7,9],[11,9],[11,4],[15,4]],
      pads: 12, high: [[5,4]]
    },
    gauntlet: {
      name: 'THE GAUNTLET', blurb: 'A long diagonal run. Reach beats coverage here.',
      wp: [[0,5],[2,5],[4,3],[6,7],[8,3],[10,7],[12,3],[14,5],[15,5]],
      pads: 12, high: [[7,1],[7,10]]
    },
    fortress: {
      name: 'FORTRESS', blurb: 'Two gates. Whatever you leave undefended is where they go.',
      wp: [[0,5],[2,5],[2,3],[5,3],[5,7],[8,7],[8,1],[12,1],[12,9],[15,9]],
      pads: 13, high: [[4,5],[10,4]]
    },
    deepworks: {
      name: 'DEEPWORKS', blurb: 'Tight industrial corridors. Nothing has room to run.',
      wp: [[0,2],[4,2],[4,6],[8,6],[8,2],[12,2],[12,8],[15,8]],
      pads: 12, high: [[6,4]]
    },
    twinpath: {
      name: 'TWIN PATH', blurb: 'The lane crosses its own track. One pad can cover both passes.',
      wp: [[0,2],[5,2],[5,9],[9,9],[9,1],[13,1],[13,6],[15,6]],
      pads: 12, high: [[7,5],[11,4]]
    },
    theloop: {
      name: 'THE LOOP', blurb: 'A full circuit before the exit. The centre sees everything.',
      wp: [[0,6],[3,6],[3,2],[9,2],[9,9],[3,9],[3,7],[12,7],[12,3],[15,3]],
      pads: 12, high: [[6,5],[6,6]]
    },
    ashlands: {
      name: 'ASHLANDS', blurb: 'Open ground and two hot zones that eat whatever you build in them.',
      wp: [[0,5],[3,5],[3,2],[7,2],[7,8],[11,8],[11,4],[15,4]],
      pads: 13, high: [[5,6]],
      hazards: [{ col: 2, row: 0, w: 2, h: 2, effect: 'radiation', val: 5, label: 'HOT ZONE' },
                { col: 12, row: 6, w: 2, h: 2, effect: 'radiation', val: 5, label: 'HOT ZONE' }]
    },
    reactor: {
      name: 'REACTOR CORE', blurb: 'The best pads are the ones the reactor is slowly killing.',
      wp: [[0,5],[2,5],[2,2],[6,2],[6,9],[10,9],[10,5],[13,5],[13,1],[15,1]],
      pads: 13, high: [[4,5],[8,5]],
      hazards: [{ col: 3, row: 4, w: 3, h: 3, effect: 'radiation', val: 8, label: 'CORE' }]
    },
    burial: {
      name: 'BURIAL FIELDS', blurb: 'A winding lane through the graves of everyone who stood here before.',
      wp: [[0,8],[3,8],[3,4],[7,4],[7,1],[10,1],[10,5],[13,5],[13,9],[15,9]],
      pads: 13, high: [[5,6],[11,3]],
      hazards: [{ col: 1, row: 5, w: 2, h: 2, effect: 'radiation', val: 6, label: 'TOMB' }]
    },
    riftgate: {
      name: 'RIFT GATE', blurb: 'Void tears phase your towers out. Nothing here stays switched on.',
      wp: [[0,4],[4,4],[4,1],[8,1],[8,8],[12,8],[12,4],[15,4]],
      pads: 13, high: [[6,5]],
      hazards: [{ col: 2, row: 6, w: 2, h: 2, effect: 'void_rift', val: 0.10, label: 'VOID TEAR' },
                { col: 10, row: 1, w: 2, h: 2, effect: 'void_rift', val: 0.10, label: 'VOID TEAR' }]
    },
    cathedral: {
      name: 'SILENT CATHEDRAL', blurb: 'Two silence zones. A tower in one is a tower you are not using.',
      wp: [[0,6],[3,6],[3,2],[7,2],[7,9],[11,9],[11,2],[15,2]],
      pads: 13, high: [[5,4],[9,6]],
      hazards: [{ col: 4, row: 0, w: 2, h: 2, effect: 'silence', val: 3, label: 'SILENCE' },
                { col: 12, row: 5, w: 2, h: 2, effect: 'silence', val: 3, label: 'SILENCE' }]
    },
    abyss: {
      name: 'THE ABYSS', blurb: 'The last board. Rifts, silence, and no cover anywhere.',
      wp: [[0,5],[4,5],[4,2],[8,2],[8,9],[12,9],[12,5],[15,5]],
      pads: 13, high: [[6,6],[10,3]],
      hazards: [{ col: 2, row: 7, w: 2, h: 2, effect: 'void_rift', val: 0.09, label: 'RIFT' },
                { col: 9, row: 0, w: 2, h: 2, effect: 'silence', val: 3, label: 'SILENCE' },
                { col: 13, row: 7, w: 2, h: 2, effect: 'void_rift', val: 0.09, label: 'RIFT' }]
    }
  };

  /* ============================ WORLDS ============================ */
  var WORLDS = {
    1: { name: 'SIGNAL', title: 'WORLD I: SIGNAL BREACH',
         blurb: 'Noomlex holds the boundary. Pressure has catalogued every signal that ever stood here.',
         ground: [0.060, 0.068, 0.086], line: [0.190, 0.215, 0.265] },
    2: { name: 'UNDERGROUND', title: 'WORLD II: THE FACTORY',
         blurb: 'Below the signal is the machinery that built it. It is still running.',
         ground: [0.072, 0.062, 0.052], line: [0.240, 0.200, 0.150] },
    3: { name: 'WASTELAND', title: 'WORLD III: WASTELAND',
         blurb: 'Where boundaries go when they die. Two hundred and forty-six of them are buried here.',
         ground: [0.070, 0.074, 0.048], line: [0.210, 0.240, 0.140] },
    4: { name: 'VOID', title: 'WORLD IV: VOID BREACH',
         blurb: 'The boundary dissolves. Something older than Pressure is watching.',
         ground: [0.058, 0.050, 0.082], line: [0.190, 0.160, 0.270] }
  };

  /* ============================ LEVELS ============================
     Twelve levels, three per world, eight to twelve waves each. Every level
     names one idea and builds its wave pool around it. `beats` overlay specific
     waves on top of the pool, which is what makes a level feel written rather
     than rolled. The last wave of every level is a boss, and clearing it is a
     save point. */
  var LEVELS = [
    /* ---- WORLD 1: teaching. Every mechanic in the game is introduced here. ---- */
    { id: 'l1', world: 1, board: 'crossroads', waves: 8,
      name: 'FIRST CONTACT', idea: 'Hold the lane. Learn what a pad is worth.',
      unlocks: ['gun', 'slow'], gold: 240, lives: 20,
      pool: [['basic', 1.0], ['fast', 0.45]],
      beats: [
        { w: 3, add: [['fast', 3]], say: 'Runners. Faster than anything so far.' },
        { w: 5, add: [['basic', 4], ['fast', 3]], say: 'Pressure is pushing properly now.' },
        { w: 6, unlock: 'bomb', say: 'BURST unlocked. Splash, and it shoves what it hits.' }
      ],
      boss: 'elite', bossName: 'VECTOR-7' },

    { id: 'l2', world: 1, board: 'gauntlet', waves: 10,
      name: 'THE LONG RUN', idea: 'A long lane rewards reach. Armour arrives.',
      unlocks: ['snipe'], gold: 300, lives: 20,
      pool: [['basic', 1.0], ['fast', 0.6], ['scout', 0.35], ['tank', 0.30]],
      beats: [
        { w: 2, add: [['tank', 2]], say: 'Armour. SENTINEL rounds land at 62% against plate.' },
        { w: 5, unlock: 'bastion', say: 'RAMPART unlocked. It throws them back down the lane.' },
        { w: 6, add: [['shielded', 3]], say: 'Shields. Break the shell before the damage counts.' },
        { w: 8, add: [['tank', 4], ['shielded', 3]] }
      ],
      boss: 'boss', bossName: 'THE FIRST CONVERGENCE' },

    { id: 'l3', world: 1, board: 'fortress', waves: 12,
      name: 'TWO GATES', idea: 'Two chokepoints, one budget. Something goes undefended.',
      unlocks: ['chain'], gold: 360, lives: 18,
      pool: [['basic', 1.0], ['fast', 0.6], ['scout', 0.4], ['tank', 0.35], ['shielded', 0.3], ['splitter', 0.25]],
      beats: [
        { w: 3, add: [['splitter', 3]], say: 'They split when they die. Kill them where splash reaches.' },
        { w: 5, unlock: 'amp', say: 'AMP unlocked. It does not fire. It makes the cluster worth more.' },
        { w: 6, add: [['regen', 3]], say: 'Regenerating. Burst them or they heal it back.' },
        { w: 8, add: [['elite', 1], ['tank', 4]] },
        { w: 10, add: [['hive', 2], ['splitter', 4]], say: 'BROOD. It does not fight, it manufactures.' }
      ],
      boss: 'finalboss', bossName: 'THE CONVERGENCE' },

    /* ---- WORLD 2: the factory. Mass, armour, and economy pressure. ---- */
    { id: 'l4', world: 2, board: 'deepworks', waves: 10,
      name: 'ASSEMBLY LINE', idea: 'The factory makes more than you can kill. Build income.',
      unlocks: ['beacon'], gold: 400, lives: 18,
      pool: [['drone', 1.0], ['crawler', 0.6], ['probe', 0.3], ['tank', 0.35]],
      beats: [
        { w: 3, add: [['leecher', 2]], say: 'SIPHON. If it gets through it leaves with your gold.' },
        { w: 5, add: [['drone', 10], ['crawler', 6]], say: 'Full production. This is what the line does.' },
        { w: 7, add: [['bastion_e', 1], ['tank', 4]], say: 'SIEGE. Armour and a shield on the same body.' },
        { w: 9, add: [['leecher', 4], ['charger', 4]] }
      ],
      boss: 'boss', bossName: 'THE UNDERLORD' },

    { id: 'l5', world: 2, board: 'twinpath', waves: 10,
      name: 'CROSSED TRACK', idea: 'The lane doubles back. One good pad is worth three bad ones.',
      unlocks: ['flak'], gold: 450, lives: 18,
      pool: [['drone', 1.0], ['crawler', 0.8], ['probe', 0.6], ['swarm', 0.7], ['tank', 0.3]],
      beats: [
        { w: 2, add: [['swarm', 18]], say: 'MITES. Forty of them, and nothing single-target will do.' },
        { w: 4, add: [['charger', 4]], say: 'LANCE. It dashes. Slow it or it is past you.' },
        { w: 6, add: [['warden', 2]], say: 'AEGIS blocks half of everything until the shield goes.' },
        { w: 8, add: [['swarm', 26], ['probe', 8]] }
      ],
      boss: 'swarmlord', bossName: 'THE BROODLORD' },

    { id: 'l6', world: 2, board: 'theloop', waves: 12,
      name: 'THE DOOR', idea: 'Phase units. Everything you shoot is only half there.',
      unlocks: ['emp'], gold: 500, lives: 16,
      pool: [['drone', 1.0], ['crawler', 0.6], ['phantom', 0.6], ['ghost', 0.4], ['tank', 0.35], ['warden', 0.2]],
      beats: [
        { w: 2, add: [['phantom', 4]], say: 'PHANTOM. It phases. PULSE drops it, splash ignores it.' },
        { w: 4, add: [['ghost', 3]], say: 'WRAITH takes 30% from direct fire. Splash and burn work.' },
        { w: 6, add: [['bastion_e', 2], ['elite', 1]] },
        { w: 9, add: [['phantom', 8], ['ghost', 5]], say: 'Everything in this wave is phase-shifted.' },
        { w: 11, add: [['elite', 2], ['bastion_e', 2]] }
      ],
      boss: 'finalboss', bossName: 'THE DEPTHS' },

    /* ---- WORLD 3: the wasteland. Kills have consequences. ---- */
    { id: 'l7', world: 3, board: 'ashlands', waves: 10,
      name: 'ASH', idea: 'Radiation eats your towers. Where you build now decays.',
      unlocks: ['laser'], gold: 620, lives: 16,
      pool: [['husk', 1.0], ['skitter', 0.6], ['stalker', 0.4], ['irradiated', 0.5]],
      beats: [
        { w: 2, add: [['irradiated', 5]], say: 'BLIGHT leaves a trail that corrodes what it passes.' },
        { w: 4, add: [['flesh_hulk', 2]], say: 'RAVENER doubles its speed below half health.' },
        { w: 6, add: [['toxic_carrier', 3]], say: 'CARRIER bursts on death. Do not kill it in the pack.' },
        { w: 8, add: [['flesh_hulk', 3], ['irradiated', 8]] }
      ],
      boss: 'boss', bossName: 'THE ASH WARDEN' },

    { id: 'l8', world: 3, board: 'reactor', waves: 10,
      name: 'REACTOR', idea: 'The best pads are inside the hot zone. Repair or move.',
      unlocks: ['inferno'], gold: 700, lives: 16,
      pool: [['husk', 1.0], ['skitter', 0.7], ['irradiated', 0.6], ['mutagen_spawn', 0.4], ['tank', 0.3]],
      beats: [
        { w: 3, add: [['mutagen_spawn', 4]], say: 'SAC. Three BLIGHTs come out of every one you break.' },
        { w: 5, add: [['regen', 4]], say: 'Regenerating in a hot zone. PYRENAD stops that.' },
        { w: 7, add: [['flesh_hulk', 4], ['toxic_carrier', 4]] },
        { w: 9, add: [['mutagen_spawn', 8], ['elite', 2]] }
      ],
      boss: 'behemoth', bossName: 'BEHEMOTH' },

    { id: 'l9', world: 3, board: 'burial', waves: 12,
      name: 'THE BURIAL FIELDS', idea: 'The graves open. Everything the wasteland has, at once.',
      unlocks: ['void_lens'], gold: 780, lives: 15,
      pool: [['husk', 1.1], ['stalker', 0.6], ['irradiated', 0.7], ['flesh_hulk', 0.28],
             ['toxic_carrier', 0.25], ['mutagen_spawn', 0.3], ['shambler', 0.22]],
      beats: [
        { w: 3, add: [['shambler', 3]], say: 'Not mutant. Something else. It makes everything near it worse.' },
        { w: 5, add: [['elite', 2], ['flesh_hulk', 3]] },
        { w: 7, add: [['eldritch_tendril', 3]], say: 'TENDRIL drags the pack forward. RAMPART throws them back.' },
        { w: 9, add: [['behemoth', 1]], say: 'A second BEHEMOTH. It is not the boss.' },
        { w: 11, add: [['shambler', 5], ['mutagen_spawn', 8]] }
      ],
      boss: 'behemoth', bossName: 'BEHEMOTH PRIME' },

    /* ---- WORLD 4: the void. It attacks the board, not the lives. ---- */
    { id: 'l10', world: 4, board: 'riftgate', waves: 10,
      name: 'THE BREACH', idea: 'Void tears phase your towers out mid-wave. Nothing stays on.',
      unlocks: [], gold: 860, lives: 15,
      pool: [['basic', 1.0], ['phantom', 0.55], ['eldritch_tendril', 0.4], ['ghost', 0.35],
             ['shambler', 0.28]],
      beats: [
        { w: 2, add: [['eldritch_tendril', 4]] },
        { w: 4, add: [['void_screamer', 3]], say: 'SCREAMER silences your towers when it dies. Kill it clear.' },
        { w: 6, add: [['shambler', 5], ['ghost', 4]] },
        { w: 8, add: [['void_screamer', 5], ['elite', 2]] }
      ],
      boss: 'boss', bossName: 'THE VOID SPAWN' },

    { id: 'l11', world: 4, board: 'cathedral', waves: 10,
      name: 'SILENCE', idea: 'Flayers turn your towers on you. So do the silence zones.',
      unlocks: [], gold: 940, lives: 14,
      pool: [['basic', 0.9], ['phantom', 0.5], ['void_screamer', 0.4], ['mind_flayer', 0.28],
             ['shambler', 0.3], ['eldritch_tendril', 0.3]],
      beats: [
        { w: 2, add: [['mind_flayer', 2]], say: 'FLAYER takes a tower for five seconds. HOLD it and kill it.' },
        { w: 4, add: [['void_screamer', 5]] },
        { w: 6, add: [['mind_flayer', 4], ['shambler', 4]] },
        { w: 8, add: [['elite', 3], ['mind_flayer', 5]] }
      ],
      boss: 'finalboss', bossName: 'THE MIND HIVE' },

    { id: 'l12', world: 4, board: 'abyss', waves: 12,
      name: 'THE ELDER', idea: 'Everything, on the worst board, with the best tower.',
      unlocks: ['nova'], gold: 1050, lives: 14,
      pool: [['basic', 0.9], ['phantom', 0.55], ['ghost', 0.4], ['shambler', 0.32],
             ['eldritch_tendril', 0.32], ['void_screamer', 0.3], ['mind_flayer', 0.22],
             ['elite', 0.14], ['bastion_e', 0.10]],
      beats: [
        { w: 3, add: [['elite', 3]] },
        { w: 5, add: [['mind_flayer', 5], ['void_screamer', 5]] },
        { w: 7, add: [['boss', 1]], say: 'A CORE, mid-level. The Elder is not economising.' },
        { w: 9, add: [['bastion_e', 4], ['shambler', 8]] },
        { w: 11, add: [['boss', 2], ['elite', 4]], say: 'Everything left, before the last one.' }
      ],
      boss: 'primordial_horror', bossName: 'THE ELDER VOID' }
  ];

  /* ---------------- wave modifiers ----------------
     One in four waves from level 2 onward carries a modifier. It is named in
     the preview before the player commits, which is the only reason it is
     allowed to exist. */
  var WAVE_MODS = [
    { id: 'swift',    label: 'ACCELERATED',   note: 'Everything moves 25% faster.',
      apply: function (e) { e.spd *= 1.25; } },
    { id: 'armored',  label: 'REINFORCED',    note: 'Everything has 30% more health.',
      apply: function (e) { e.hp = Math.round(e.hp * 1.30); e.maxHp = e.hp; } },
    { id: 'bounty',   label: 'HIGH VALUE',    note: 'Every kill pays 70% more.',
      apply: function (e) { e.reward = Math.round(e.reward * 1.7); } },
    { id: 'regen',    label: 'SELF-REPAIRING', note: 'Everything regenerates 10/s.',
      apply: function (e) { e.regenRate = (e.regenRate || 0) + 10; } },
    { id: 'swarming', label: 'SWARM PROTOCOL', note: 'Twice as many, at 65% health.',
      apply: function (e) { e.hp = Math.round(e.hp * 0.65); e.maxHp = e.hp; } }
  ];

  /* ---------------- abilities ----------------
     Two, both aimed by clicking the board. This is the whole of what the player
     does once a wave is running, so neither of them is allowed to be a passive
     multiplier: one is a hammer, one is a pause button. */
  var ABILITIES = {
    strike: {
      key: 'strike', label: 'STRIKE', hotkey: 'Q', cd: 40, radius: 2.6,
      dmg: 480, knock: 1.6, col: '#ff8855',
      desc: 'Orbital hit. 480 damage across 2.6 cells and throws survivors back.' },
    hold: {
      key: 'hold', label: 'HOLD', hotkey: 'E', cd: 20, radius: 2.4,
      dur: 3.6, slow: 0.12, col: '#66ccff',
      desc: 'Stasis field. Everything in 2.4 cells crawls at 12% speed for 3.6s.' }
  };

  /* ---------------- modes ----------------
     Three, and all three are the same simulation. Campaign is the story.
     Skirmish is any board you have cleared with everything unlocked. Endless is
     one board and a number that only goes up. Nothing here is a stub. */
  var MODES = {
    campaign: { name: 'Campaign', desc: 'Twelve levels, four worlds, the whole story.' },
    skirmish: { name: 'Skirmish', desc: 'Any board you have reached. Every tower from wave one. 20 waves.' },
    endless:  { name: 'Endless',  desc: 'One board. Waves until you fall. Your best is kept.' }
  };

  /* ---------------- threat lines ----------------
     Read against the actual composition of the next wave, in this order, and
     the first one that matches is what the player is told. One line, because
     two lines is a paragraph and a paragraph does not get read. */
  var THREATS = [
    { test: function (e) { return e.mindControl; },
      say: 'FLAYERS. They will take a tower off you. Hold them.' },
    { test: function (e) { return e.silenceOnDeath; },
      say: 'SCREAMERS. Killing one silences your towers around it.' },
    { test: function (e) { return e.phaseInterval > 0 || e.ghostArmor; },
      say: 'Phase-shifted. Splash and burn land; single shots mostly do not.' },
    { test: function (e) { return e.heavyArmor >= 0.6 || e.shield > 200; },
      say: 'Heavy armour and shields. Bring pierce, not fire rate.' },
    { test: function (e) { return e.splitOnDeath > 0 || e.type === 'splitter'; },
      say: 'They split on death. Kill them where splash reaches the pieces.' },
    { test: function (e) { return e.regenRate > 0; },
      say: 'Regenerating. Burn them or burst them; chip damage does nothing.' },
    { test: function (e) { return e.deathCloud; },
      say: 'CARRIERS. Do not kill them inside the pack.' },
    { test: function (e) { return e.type === 'swarm' || e.type === 'probe'; },
      say: 'Swarm. Anything without splash will simply miss.' },
    { test: function (e) { return e.heavyArmor > 0; },
      say: 'Armoured. Beam and flak land at about half.' },
    { test: function (e) { return e.spd > 2.6; },
      say: 'Fast. Slow them or they cross the board between shots.' }
  ];

  /* ---------------- first-encounter lines ----------------
     Lifted from the 2019 build, where they fired the first time a type walked
     onto the board and were the only place most of these enemies were ever
     explained. The v2 rewrite shipped the enemies and left the writing behind.
     Punctuation tidied, wording is the author's. */
  var ENEMY_INTRO = {
    scout:      'Scout units detected. Fast and fragile.',
    shielded:   'Shielded constructs incoming. Drain the shield first.',
    regen:      'Regenerating tendrils. Kill them before they recover.',
    splitter:   'Splitter units. They divide on death.',
    void:       'Void carriers. Death births more enemies.',
    elite:      'Pressure lieutenant on the field. Stand firm.',
    boss:       'The Pressure Core approaches.',
    charger:    'Chargers. They burst into speed mid-path. Cryo shuts them down.',
    leecher:    'Leechers. Gold thieves. They drain currency if they escape.',
    bastion_e:  'Bastion constructs. Massive armour and shields. Piercing and splash needed.',
    swarmlord:  'A hive-core. It spawns reinforcements constantly. Burn it down.',
    swarm:      'Swarm units. Small, fast, zigzagging in packs. Splash shuts them down.',
    warden:     'Warden construct. Its shield blocks half of everything until broken.',
    hive:       'A brood. Not a fighter, a factory. It will not stop producing.',
    phantom:    'Phantoms. They exist between moments. PULSE drags them back.',
    ghost:      'Wraiths. Matter without substance. Single shots pass through.',
    tank:       'Heavy armour. Standard rounds land at about half.',
    irradiated: 'Irradiated mutants. Fast, and they leave a trail that corrodes.',
    flesh_hulk: 'Flesh hulk. Massively armoured, and it enrages below half health.',
    mutagen_spawn: 'Mutagen sac. It divides into irradiated on death. Area control needed.',
    toxic_carrier: 'Toxic carrier. Death cloud on destruction. Keep your towers back.',
    behemoth:   'Behemoth prime. Rad storms damage every tower near it. Kill it fast.',
    husk:       'Husks. Walking irradiated corpses. Light but persistent.',
    skitter:    'Skitters. Erratic fast movers. Hard to target, easy to splash.',
    stalker:    'Stalkers. Fast, lean, hunting in packs. Do not let them through.',
    shambler:   'Shambler. A fear aura drags everything near it into the same dread.',
    eldritch_tendril: 'Eldritch tendril. It pulls the pack forward out of position.',
    void_screamer: 'Void screamer. Silences towers on death. Spread your defences.',
    mind_flayer: 'Mind flayer. It seizes control of your towers. Kill it before it converts.',
    primordial_horror: 'Primordial horror. Phase-shifts, massive shields. The void incarnate.',
    drone:      'Drone. Industrial scout. Light but relentless.',
    crawler:    'Crawlers. Multi-legged swarmers. Rapid and numerous.',
    probe:      'Probes. Fast recon units. They zip straight through a gap.',
    finalboss:  'Everything it has learned, compressed into one body.'
  };

  /* ---------------- set pieces ----------------
     Five scripted interruptions, restored from the 2019 build where they were
     the best-written thing in the game and then shipped as dead data in the
     rewrite. Keyed level:wave, fired part-way through the wave rather than at
     its start, so they land while the player is busy. */
  var SETPIECES = {
    'l1:6': {
      id: 'signal_intercept', at: 0.45, freeze: 0.4,
      text: 'INTERCEPT: signal detected at 88.3 MHz. Source unknown.',
      after: 'Signal lost. It was not one of ours.', afterDelay: 4.5
    },
    'l3:8': {
      id: 'noomlex_observes', at: 0.5, vignette: 3,
      text: 'Noomlex is watching. He approves of your defences.',
      gild: 10
    },
    'l6:9': {
      id: 'membrane_thinning', at: 0.35, darken: 6, spawn: 10,
      text: 'The membrane between game and boundary is thinning. Can you feel it?',
      after: 'Membrane stabilised. For now.', afterDelay: 6
    },
    'l9:9': {
      id: 'corruption_spike', at: 0.45, shake: 1.0, glitch: 3,
      text: 'CORRUPTION INDEX: 7. Critical. Containment failing.',
      after: 'Containment restored. Corruption receding.', afterDelay: 4
    },
    'l12:11': {
      id: 'the_observer', at: 0.3, black: 1.6, shake: 0.8,
      text: 'It has been watching the whole time.'
    }
  };

  function levelIndex(id) {
    for (var i = 0; i < LEVELS.length; i++) { if (LEVELS[i].id === id) { return i; } }
    return 0;
  }

  return {
    ENEMY_INTRO: ENEMY_INTRO, SETPIECES: SETPIECES,
    TDEFS: TDEFS, TKEYS: TKEYS,
    MUTATIONS: MUTATIONS, MASTERY_TIERS: MASTERY_TIERS, MASTERY_NAMES: MASTERY_NAMES,
    MOD_OPS: MOD_OPS,
    TARGET_DEFAULTS: TARGET_DEFAULTS, TARGET_MODES: TARGET_MODES,
    TARGET_LABELS: TARGET_LABELS, TARGET_TIPS: TARGET_TIPS,
    SYNERGIES: SYNERGIES,
    EDEFS: EDEFS,
    BOARDS: BOARDS, WORLDS: WORLDS, LEVELS: LEVELS, levelIndex: levelIndex,
    WAVE_MODS: WAVE_MODS, ABILITIES: ABILITIES, MODES: MODES, THREATS: THREATS
  };
})();
