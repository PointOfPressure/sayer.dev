/* The radio.

   One panel: a strip along the top and every station under it, grouped by
   what it sounds like. Live is other people's stations, playing from their
   own transmitters, which is the one place on the site that does not serve
   what it plays. Local is the site's own material and nine stations that
   are generated in the page and weigh nothing.

   music/radio.json is the whole contract. tools/fetch-radio.mjs writes it.

   How a station is played, and why there are two ways:

     graph    element -> gain -> bus -> analyser
                                 bus -> master -> out
     direct   element -> out

   The analyser sits before the volume, so the meter shows the station and
   not the slider: a station turned down is still visibly there.

   On a machine with a pointer the graph is used. It gives a crossfade, a
   volume that iOS would otherwise ignore, and a spectrum for the meter. A
   cross origin element can only go through the graph with CORS: the element
   is loaded with crossOrigin set, so a station that has stopped sending the
   header fails to load rather than playing silence, and the page plays it
   again directly, outside the graph. On a phone every media station is
   played directly from the start, because a plain element is what keeps
   playing with the screen locked and what the hardware volume drives.

   Whether a station is playing is read off the element and nothing else:
   currentTime has to move. Not play() resolving, not the analyser, which is
   silent by design for a direct element and is noised by some browsers on
   purpose. A live station that errors is tried once outside the graph, one
   that stalls is asked for once more, one that sends nothing for seven
   seconds is marked and the dial moves on; three dead in a row and the local
   band goes on instead, with the browser named when it is the one saying no.

   Inside SayerOS the page is a window: it says keepalive so the shell does
   not unload it, posts {radio:"state"} on every change, and takes toggle,
   next and prev back. Nothing below runs differently anywhere else. */
(function () {
  "use strict";

  var MAN = "/music/radio.json";
  var KEY = "sayer:radio";
  var MUTE_KEY = "sayer:mute";
  var XFADE = 4.0;          /* seconds, track into track on a local station */
  var TUNEFADE = 0.6;       /* seconds, station into station */
  var TICK = 250;
  var META_EVERY = 25000;   /* how often a station's now playing is asked for */
  var LOAD_WAIT = 7000;     /* ms a live station gets to start moving; icecast starts in one or two */
  var STALL = 7000;         /* ms of a started station not moving before it is dead */
  var BARS = 28;
  var NOISE_BEDS = ["rain-glass", "rain-roof", "wind", "river", "surf", "fire", "fan", "train", "motorway", "room-rain"];
  var NOISE_COLOURS = ["white", "pink", "brown", "blue", "violet", "grey"];
  var DIGITS = [392.0, 440.0, 493.9, 523.3, 587.3, 659.3, 698.5, 784.0, 880.0, 987.8];
  /* sixty four silent samples at eight kilohertz, for the unlock */
  var SILENCE = "data:audio/wav;base64,UklGRqQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

  var $ = function (id) { return document.getElementById(id); };
  var root = $("radio");
  if (!root) { return; }
  var inOS = document.documentElement.classList.contains("os-frame");
  var coarse = !!(window.matchMedia && matchMedia("(hover: none)").matches);
  var AC = window.AudioContext || window.webkitAudioContext;
  /* the graph is for machines with a pointer; a phone plays its media
     directly so the lock screen and the volume buttons behave */
  var useGraph = !!AC && !coarse;

  /* ---------- what the visitor left behind ---------- */

  var st = { ch: "", vol: 0.7, playing: false, seed: 0, pos: {} };
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) {
      var s = JSON.parse(raw);
      if (s && typeof s === "object") {
        if (typeof s.ch === "string") { st.ch = s.ch; }
        if (typeof s.vol === "number") { st.vol = Math.max(0, Math.min(1, s.vol)); }
        if (typeof s.seed === "number") { st.seed = s.seed >>> 0; }
        if (s.pos && typeof s.pos === "object") { st.pos = s.pos; }
      }
    }
  } catch (e) { /* private mode: the defaults are fine */ }
  if (!st.seed) { st.seed = (Math.random() * 4294967296) >>> 0; }

  var lastSave = 0;
  function save(force) {
    var now = Date.now();
    if (!force && now - lastSave < 2500) { return; }
    lastSave = now;
    keep();
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* nothing to do */ }
  }
  /* only the local band has a place to be kept: a live station is wherever
     its transmitter is */
  function keep() {
    if (!chan || chan.kind === "live" || !items.length) { return; }
    var slot = slots()[cur];
    if (!slot || !slot.el || isNaN(slot.el.currentTime)) { return; }
    st.pos[chan.id] = { i: slot.idx, t: Math.max(0, Math.round(slot.el.currentTime)) };
  }
  function isMuted() {
    try { return localStorage.getItem(MUTE_KEY) === "1"; } catch (e) { return false; }
  }

  /* ---------- the manifest ---------- */

  var man = null, chans = [], chan = null, chanIndex = 0;
  var items = [];
  var extra = {};

  function artist(tr) { return man.artists[tr.a] || ""; }
  function licence(tr) { return man.lic[tr.l] || { name: "", url: "" }; }
  function creditOf(tr) {
    var t = man.credit[tr.c] || "{credit}";
    return t.replace("{title}", tr.t).replace("{artist}", artist(tr))
            .replace("{licence}", licence(tr).name.toLowerCase()).replace("{credit}", tr.r || "");
  }
  function item(tr) {
    return { f: tr.f, title: tr.t, artist: artist(tr), licence: licence(tr).name,
             credit: creditOf(tr), s: tr.s, g: tr.g };
  }

  /* ---------- the graph and the two pairs of elements ---------- */

  var ctx = null, bus = null, master = null, an = null, freq = null;
  /* two pairs, so a track can run into the next one on the same kind of
     element: graph slots carry a gain, direct slots carry only themselves */
  var pool = { graph: [], direct: [] };
  var mode = useGraph ? "graph" : "direct";
  var cur = 0;
  var gen = null;
  var noiseReady = null, byteReady = null;
  var raf = 0, timer = 0, sleepAt = 0;
  var deadRun = 0;
  /* stations that would not load with CORS this session, played direct */
  var noCors = {};

  function slots() { return pool[mode]; }

  function graphOn() {
    if (ctx) { ctx.resume().catch(function () {}); return; }
    ctx = new AC({ latencyHint: "playback" });
    bus = ctx.createGain();
    master = ctx.createGain();
    master.gain.value = isMuted() ? 0 : st.vol;
    an = ctx.createAnalyser();
    an.fftSize = 1024;
    an.smoothingTimeConstant = 0.8;
    freq = new Uint8Array(an.frequencyBinCount);
    bus.connect(an);
    bus.connect(master);
    master.connect(ctx.destination);
    ctx.resume().catch(function () {});
  }

  /* Called inside the gesture, before anything asynchronous: every element
     that will ever play is played once here, silently, which is what lets it
     be given a new source later without a hand on it. iOS needs it, and it
     costs nothing anywhere else. */
  var unlocked = false;
  function unlock() {
    if (useGraph) { graphOn(); }
    if (unlocked) { if (ctx) { ctx.resume().catch(function () {}); } return; }
    unlocked = true;
    if (useGraph) { pool.graph = [makeSlot(true), makeSlot(true)]; }
    pool.direct = [makeSlot(false), makeSlot(false)];
    var all = pool.graph.concat(pool.direct);
    for (var i = 0; i < all.length; i++) {
      all[i].el.src = SILENCE;
      var p = all[i].el.play();
      if (p && p.catch) { p.catch(function () { /* it will be asked again */ }); }
    }
  }

  function makeSlot(graph) {
    var el = new Audio();
    el.preload = "auto";
    el.setAttribute("playsinline", "");
    var slot = { el: el, g: null, graph: graph, idx: -1, it: null, ending: false, gen: 0, bad: 0,
                 lastT: 0, movedAt: 0, startedAt: 0, vol: 1 };
    if (graph) {
      var g = ctx.createGain();
      g.gain.value = 0;
      ctx.createMediaElementSource(el).connect(g);
      g.connect(bus);
      slot.g = g;
    } else {
      el.volume = level();
    }
    el.addEventListener("error", function () {
      if (slot !== slots()[cur] || !st.playing || tuning) { return; }
      if (chan && chan.kind === "live") { liveFailed(slot, "error"); return; }
      if (++slot.bad > 4) { line("This station will not load", true); pause(); return; }
      skip();
    });
    return slot;
  }

  function level() { return isMuted() ? 0 : st.vol; }

  function curve(from, to) {
    var n = 33, c = new Float32Array(n), i, k;
    for (i = 0; i < n; i++) {
      k = i / (n - 1);
      c[i] = to > from ? from + (to - from) * Math.sin(k * Math.PI / 2)
                       : to + (from - to) * Math.cos(k * Math.PI / 2);
    }
    return c;
  }
  /* equal power both ways on a gain; on a direct element the volume is
     stepped from a timer, which is a fade everywhere but iOS, where it is a
     cut, because iOS does not let a page set a volume at all */
  function fade(slot, from, to, dur) {
    var d = Math.max(0.02, dur);
    if (slot.g) {
      var p = slot.g.gain, t = ctx.currentTime;
      try { p.cancelScheduledValues(t); } catch (e) { /* nothing scheduled */ }
      try { p.setValueCurveAtTime(curve(from, to), t, d); return; } catch (e) { /* a curve is running */ }
      try {
        if (p.cancelAndHoldAtTime) { p.cancelAndHoldAtTime(t); } else { p.setValueAtTime(from, t); }
        p.linearRampToValueAtTime(to, t + d);
      } catch (e2) { try { p.value = to; } catch (e3) { /* one gain */ } }
      return;
    }
    if (slot.ramp) { clearInterval(slot.ramp); }
    var t0 = Date.now(), ms = d * 1000;
    var step = function () {
      var k = Math.min(1, (Date.now() - t0) / ms);
      slot.vol = from + (to - from) * k;
      try { slot.el.volume = Math.max(0, Math.min(1, slot.vol * level())); } catch (e) { /* iOS */ }
      if (k >= 1) { clearInterval(slot.ramp); slot.ramp = 0; }
    };
    slot.ramp = setInterval(step, 40);
    step();
  }

  /* a live station is whatever level it broadcasts at; a local file carries
     its own measured loudness and is brought down to meet the others */
  function trim(it) {
    if (!it || typeof it.g !== "number") { return 1; }
    return Math.min(1, Math.pow(10, (man.lufs - it.g) / 20));
  }

  /* ---------- stations that play files ---------- */

  function hash(s) {
    var h = 2166136261 >>> 0, i;
    for (i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; }
    return h >>> 0;
  }
  function seeded() {
    var total = 0, i;
    for (i = 0; i < items.length; i++) { total += items[i].s; }
    if (!total) { return { i: 0, t: 0 }; }
    var at = (hash(chan.id + ":" + st.seed) % 100000) / 100000 * total;
    for (i = 0; i < items.length; i++) {
      if (at < items[i].s) { return { i: i, t: Math.floor(at) }; }
      at -= items[i].s;
    }
    return { i: 0, t: 0 };
  }

  function pointedAt(el, f) {
    try { return !!el.src && new URL(el.src, location.href).pathname === f; }
    catch (e) { return false; }
  }
  function prepare(idx) {
    var to = slots()[1 - cur];
    if (!to || to.it) { return; }
    var it = items[idx % items.length];
    if (pointedAt(to.el, it.f)) { return; }
    to.gen++;
    if (to.g) { to.g.gain.value = 0; } else { try { to.el.volume = 0; } catch (e) { /* iOS */ } }
    to.el.crossOrigin = null;
    to.el.src = it.f;
    try { to.el.load(); } catch (e) { /* it will load when it plays */ }
  }

  function begin(slot) {
    slot.lastT = 0; slot.movedAt = 0; slot.startedAt = Date.now(); slot.retried = false;
  }

  function loadInto(slot, idx, at, dur) {
    var it = items[idx % items.length];
    slot.idx = idx % items.length;
    slot.it = it;
    slot.ending = false;
    slot.gen++;
    slot.bad = 0;
    begin(slot);
    if (!pointedAt(slot.el, it.f)) {
      slot.el.crossOrigin = null;
      slot.el.src = it.f;
    }
    slot.pending = at || 0;
    var seek = function () {
      if (slot.pending > 0 && isFinite(slot.el.duration) && slot.pending < slot.el.duration - 1) {
        try { slot.el.currentTime = slot.pending; } catch (e) { /* not seekable yet */ }
      }
      slot.pending = 0;
      slot.el.removeEventListener("loadedmetadata", seek);
    };
    slot.el.addEventListener("loadedmetadata", seek);
    if (slot.el.readyState >= 1) { seek(); }
    var p = slot.el.play();
    if (p && p.catch) { p.catch(function () { /* the gesture will come back round */ }); }
    fade(slot, 0, trim(it), dur === undefined ? TUNEFADE : dur);
    return it;
  }

  /* a live station: no seeking, no duration, nothing to remember. Through
     the graph the element is loaded with CORS, so a station that has stopped
     sending the header fails here rather than playing silence. */
  function loadLive(slot, ch, dur) {
    slot.idx = -1;
    slot.it = { title: ch.name, artist: ch.who, live: true };
    slot.ending = false;
    slot.gen++;
    slot.bad = 0;
    begin(slot);
    slot.el.crossOrigin = slot.graph ? "anonymous" : null;
    /* a fresh connection each time: a paused icecast element resumes from
       its stale buffer and plays the past for a while */
    slot.el.src = ch.url + (ch.url.indexOf("?") < 0 ? "?" : "&") + "t=" + (Date.now() % 100000);
    var p = slot.el.play();
    if (p && p.catch) { p.catch(function () { /* the gesture will come back round */ }); }
    fade(slot, 0, 1, dur === undefined ? TUNEFADE : dur);
  }

  function stopSlot(slot, dur) {
    if (!slot || !slot.it) { return; }
    var d = dur === undefined ? TUNEFADE : dur;
    fade(slot, slot.g ? slot.g.gain.value : slot.vol, 0, d);
    var wasLive = !!slot.it.live;
    slot.it = null;
    var mine = ++slot.gen, el = slot.el;
    setTimeout(function () {
      if (slot.gen === mine) {
        try { el.pause(); } catch (e) { /* already stopped */ }
        /* a live stream keeps downloading while it is paused, so the source
           goes as well, or every station tuned through stays on the wire */
        if (wasLive) { try { el.removeAttribute("src"); el.load(); } catch (e) { /* fine */ } }
      }
    }, d * 1000 + 80);
  }
  function stopAll(dur) {
    stopGen(dur);
    var all = pool.graph.concat(pool.direct);
    for (var i = 0; i < all.length; i++) { stopSlot(all[i], dur); }
  }

  function advance() {
    var s = slots(), from = s[cur], to = s[1 - cur];
    var next = (from.idx + 1) % items.length;
    stopSlot(from, XFADE);
    cur = 1 - cur;
    loadInto(to, next, 0, XFADE);
    say();
  }
  function skip() {
    if (!items.length) { return; }
    var s = slots(), from = s[cur], to = s[1 - cur];
    var next = ((from.idx < 0 ? 0 : from.idx) + 1) % items.length;
    stopSlot(from, 0.25);
    cur = 1 - cur;
    loadInto(to, next, 0, 0.25);
    say();
  }

  /* ---------- generated stations ---------- */

  function loadWorklet(url, flag) {
    if (flag === "noise" && noiseReady) { return noiseReady; }
    if (flag === "byte" && byteReady) { return byteReady; }
    var p = ctx.audioWorklet ? ctx.audioWorklet.addModule(url) : Promise.reject(new Error("no worklet"));
    if (flag === "noise") { noiseReady = p; } else { byteReady = p; }
    return p;
  }

  var genStart = 0;
  function startGen(ch) {
    graphOn();
    var g = ctx.createGain();
    g.gain.value = 0;
    g.connect(bus);
    gen = { g: g, kind: ch.kind, nodes: [], label: ch.name, sub: "", slot: { g: g } };
    genStart = ctx.currentTime;
    if (ch.kind === "noise") { return startNoise(ch, g); }
    if (ch.kind === "bytebeat") { return startBytebeat(g); }
    if (ch.kind === "drone") { return startDrone(g); }
    return startNumbers(g);
  }
  function genUp(g, to) { fade({ g: g }, 0, to, TUNEFADE); }

  function startNoise(ch, g) {
    var mine = gen;
    return loadWorklet("/assets/js/noise-dsp.js", "noise").then(function () {
      if (gen !== mine) { return; }
      var beds = new Array(NOISE_BEDS.length), i;
      for (i = 0; i < beds.length; i++) { beds[i] = 0; }
      for (var k in ch.beds) {
        var at = NOISE_BEDS.indexOf(k);
        if (at >= 0) { beds[at] = ch.beds[k]; }
      }
      var node = new AudioWorkletNode(ctx, "sayer-noise", {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
        processorOptions: {
          seed: (Math.random() * 4294967296) >>> 0,
          colour: Math.max(0, NOISE_COLOURS.indexOf(ch.colour)),
          level: ch.level || 0, beds: beds,
          tide: (Date.now() / 1000 % 44700) / 44700
        }
      });
      node.connect(g);
      gen.nodes.push(node);
      gen.sub = "Generated here, sample by sample. It does not loop.";
      genUp(g, 0.9);
      say();
    });
  }

  function startBytebeat(g) {
    var mine = gen;
    return loadWorklet("/assets/js/bytebeat-dsp.js", "byte").then(function () {
      if (gen !== mine) { return; }
      var node = new AudioWorkletNode(ctx, "sayer-bytebeat", {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
        processorOptions: { seed: (st.seed >>> 3) || 7 }
      });
      node.port.onmessage = function (e) {
        if (gen === mine && e.data && e.data.t === "tune") { gen.sub = e.data.src; say(); }
      };
      node.connect(g);
      gen.nodes.push(node);
      genUp(g, 0.95);
      say();
    });
  }

  var DRONE_STEPS = [1, 1.2, 0.8909, 1.3348, 0.75, 1.0595];
  function startDrone(g) {
    var lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 900; lp.Q.value = 0.6;
    lp.connect(g);
    var base = [55, 82.5, 110, 164.8, 220, 329.6], i;
    var oscs = [];
    for (i = 0; i < base.length; i++) {
      var o = ctx.createOscillator();
      o.type = i < 3 ? "sine" : "triangle";
      o.frequency.value = base[i];
      var og = ctx.createGain();
      og.gain.value = 0.16 / (1 + i * 0.7);
      var lfo = ctx.createOscillator();
      lfo.frequency.value = 0.031 + i * 0.0173;
      var lg = ctx.createGain();
      lg.gain.value = og.gain.value * 0.55;
      lfo.connect(lg); lg.connect(og.gain);
      o.connect(og); og.connect(lp);
      o.start(); lfo.start();
      oscs.push(o); gen.nodes.push(o, lfo, og, lg);
    }
    var step = 0;
    gen.every = setInterval(function () {
      step = (step + 1) % DRONE_STEPS.length;
      var r = DRONE_STEPS[step], t = ctx.currentTime;
      for (var k = 0; k < oscs.length; k++) { oscs[k].frequency.setTargetAtTime(base[k] * r, t, 8); }
    }, 90000);
    gen.sub = "Six voices, none of them in step with another.";
    genUp(g, 0.9);
    say();
    return Promise.resolve();
  }

  function startNumbers(g) {
    var mine = gen;
    return loadWorklet("/assets/js/noise-dsp.js", "noise").then(function () {
      if (gen !== mine) { return; }
      var beds = new Array(NOISE_BEDS.length), i;
      for (i = 0; i < beds.length; i++) { beds[i] = 0; }
      var node = new AudioWorkletNode(ctx, "sayer-noise", {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
        processorOptions: { seed: (Math.random() * 4294967296) >>> 0, colour: 1, level: 0.5, beds: beds }
      });
      var bp = ctx.createBiquadFilter();
      bp.type = "bandpass"; bp.frequency.value = 1400; bp.Q.value = 0.8;
      var hiss = ctx.createGain(); hiss.gain.value = 0.5;
      node.connect(bp); bp.connect(hiss); hiss.connect(g);
      var carrier = ctx.createOscillator();
      carrier.type = "sine"; carrier.frequency.value = 1180;
      var cg = ctx.createGain(); cg.gain.value = 0.012;
      var drift = ctx.createOscillator(); drift.frequency.value = 0.07;
      var dg = ctx.createGain(); dg.gain.value = 14;
      drift.connect(dg); dg.connect(carrier.frequency);
      carrier.connect(cg); cg.connect(g);
      carrier.start(); drift.start();
      gen.nodes.push(node, carrier, drift);

      var at = ctx.currentTime + 0.4;
      var group = [], sent = [];
      gen.show = [];
      var beep = function (f, when, len, lv) {
        var o = ctx.createOscillator();
        o.type = "sine"; o.frequency.value = f;
        var og = ctx.createGain();
        og.gain.setValueAtTime(0, when);
        og.gain.linearRampToValueAtTime(lv, when + 0.012);
        og.gain.setValueAtTime(lv, when + len - 0.03);
        og.gain.linearRampToValueAtTime(0, when + len);
        o.connect(og); og.connect(g);
        o.start(when); o.stop(when + len + 0.05);
      };
      gen.fill = function () {
        while (at < ctx.currentTime + 3) {
          if (!gen.queue || !gen.queue.length) {
            gen.queue = [];
            var k;
            for (k = 0; k < 5; k++) { gen.queue.push({ d: (k * 2 + 3) % 10, ident: true }); }
            for (k = 0; k < 60; k++) { gen.queue.push({ d: Math.floor(Math.random() * 10) }); }
            gen.queue.push({ rest: true });
          }
          var n = gen.queue.shift();
          if (n.rest) { at += 14; group = []; sent = []; continue; }
          beep(n.ident ? DIGITS[n.d] * 2 : DIGITS[n.d], at, 0.42, n.ident ? 0.06 : 0.1);
          at += 0.58;
          group.push(n.d);
          if (group.length === 5) {
            sent.push(group.join(""));
            if (sent.length > 4) { sent.shift(); }
            group = [];
            at += 0.9;
            gen.show.push({ when: at, text: sent.join("  ") });
          }
        }
      };
      gen.fill();
      gen.sub = "Standing by.";
      genUp(g, 0.9);
      say();
    });
  }

  function stopGen(dur) {
    if (!gen) { return; }
    var g = gen.g, nodes = gen.nodes, every = gen.every;
    var d = dur === undefined ? TUNEFADE : dur;
    fade({ g: g }, g.gain.value, 0, d);
    gen = null;
    if (every) { clearInterval(every); }
    setTimeout(function () {
      for (var i = 0; i < nodes.length; i++) {
        try { if (nodes[i].stop) { nodes[i].stop(); } } catch (e) { /* already stopped */ }
        try { if (nodes[i].port) { nodes[i].port.postMessage({ t: "stop" }); } } catch (e) { /* fine */ }
        try { nodes[i].disconnect(); } catch (e) { /* fine */ }
      }
      try { g.disconnect(); } catch (e) { /* fine */ }
    }, d * 1000 + 120);
  }

  /* ---------- what a local station plays ---------- */

  function listFor(ch) {
    if (ch.kind === "tracks") {
      return Promise.resolve(ch.t.map(function (i) { return item(man.tracks[i]); }));
    }
    if (ch.kind === "stream") {
      var one = [{ f: ch.file, title: ch.name, artist: ch.artist || "", licence: "",
                   credit: ch.r || "", s: ch.s, g: -14 }];
      if (extra[ch.id]) { return Promise.resolve(extra[ch.id]); }
      return fetch(ch.cues, { credentials: "same-origin" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (sheet) {
          var cues = sheet && (sheet.cues || sheet);
          if (Array.isArray(cues) && cues.length) {
            one[0].cues = cues;
            one[0].cueTotal = sheet && sheet.total ? sheet.total : 0;
          }
          extra[ch.id] = one;
          return one;
        })
        .catch(function () { extra[ch.id] = one; return one; });
    }
    if (ch.kind === "asmr") {
      if (extra[ch.id]) { return Promise.resolve(extra[ch.id]); }
      return fetch(ch.manifest, { credentials: "same-origin" })
        .then(function (r) { return r.json(); })
        .then(function (m) {
          var out = [], k;
          for (k in m) {
            out.push({ f: "/asmr/stream/" + k + ".opus", title: m[k].title, artist: m[k].creator,
                       licence: "", credit: "", s: m[k].dur, g: -20 });
          }
          out.sort(function (a, b) { return a.f < b.f ? -1 : 1; });
          extra[ch.id] = out;
          return out;
        })
        .catch(function () { return []; });
    }
    return Promise.resolve([]);
  }

  /* ---------- now playing, where a station says ----------
     SomaFM publishes what is on the air as JSON with an open CORS header.
     Nothing else on the dial does, so everything else is its own name. */
  var metaAt = 0, metaFor = "";
  function askMeta(force) {
    if (!chan || chan.kind !== "live" || !chan.soma) { return; }
    if (!force && Date.now() - metaAt < META_EVERY) { return; }
    metaAt = Date.now();
    var want = chan.id;
    fetch("https://somafm.com/songs/" + chan.soma + ".json", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (chan.id !== want || !d || !d.songs || !d.songs[0]) { return; }
        var s0 = d.songs[0];
        metaFor = (s0.title || "") + (s0.artist ? "  ·  " + s0.artist : "");
        say();
      })
      .catch(function () { /* the station is still the station */ });
  }

  /* ---------- tuning ---------- */

  var tuning = false, tuneGen = 0;
  function tune(i, opts) {
    var next = chans[((i % chans.length) + chans.length) % chans.length];
    if (!next) { return Promise.resolve(); }
    var was = chan;
    if (was) {
      keep();
      /* the row being left goes back to saying what it is */
      var wb = $("list").querySelector('[data-id="' + was.id + '"] .rd-sw');
      if (wb && was !== next) { wb.textContent = was.dead || subOf(was); }
    }
    chan = next;
    chanIndex = chans.indexOf(next);
    st.ch = next.id;
    metaFor = ""; metaAt = 0;
    if (opts && opts.byHand) { deadRun = 0; }
    warned = "";
    paintList();
    if (!st.playing && !(opts && opts.start)) { say(); save(true); return Promise.resolve(); }
    /* inside the gesture, before anything waits */
    unlock();
    var mine = ++tuneGen;
    tuning = true;
    st.playing = true;
    showPlaying(true);
    say();
    var out = was ? TUNEFADE : 0.05;
    stopAll(out);
    var into = was ? TUNEFADE : 0.3;
    var done = function () {
      if (mine !== tuneGen) { return; }
      tuning = false;
      save(true);
      say();
    };
    if (next.kind === "live") {
      items = [];
      mode = (useGraph && !noCors[next.id]) ? "graph" : "direct";
      cur = 1 - cur;
      loadLive(slots()[cur], next, into);
      askMeta(true);
      done();
      return Promise.resolve();
    }
    if (next.kind === "noise" || next.kind === "drone" || next.kind === "bytebeat" || next.kind === "numbers") {
      items = [];
      return startGen(next).then(done, done);
    }
    mode = useGraph ? "graph" : "direct";
    return listFor(next).then(function (list) {
      if (mine !== tuneGen) { return; }
      items = list;
      if (!items.length) { line("This station is not here", true); done(); return; }
      var p = st.pos[next.id] || seeded();
      var idx = Math.min(items.length - 1, Math.max(0, p.i | 0));
      var at = Math.max(0, p.t | 0);
      if (at > items[idx].s - 5) { at = 0; }
      cur = 1 - cur;
      loadInto(slots()[cur], idx, at, into);
      done();
    }, done);
  }

  function play() { return tune(chanIndex, { start: true, byHand: true }); }
  function pause() {
    st.playing = false;
    tuning = false;
    keep(); save(true);
    stopAll(0.3);
    showPlaying(false);
    say();
  }
  function toggle() { if (st.playing) { pause(); } else { play(); } }

  /* ---------- is it actually playing ----------
     The element's clock is the only witness. */
  var health = 0;   /* 0..1, how alive the current element looks */
  function watch() {
    var slot = slots()[cur];
    if (!slot || !slot.it || tuning) { return; }
    var el = slot.el, now = Date.now();
    var t = el.currentTime || 0;
    if (t > slot.lastT + 0.05) { slot.lastT = t; slot.movedAt = now; }
    var moving = slot.movedAt && now - slot.movedAt < 1200;
    if (moving && chan.kind === "live") {
      deadRun = 0;
      if (chan.dead) { revive(chan); }
    }
    var ahead = 0;
    try { if (el.buffered.length) { ahead = el.buffered.end(el.buffered.length - 1) - t; } } catch (e) { /* none */ }
    var want = moving ? Math.min(1, 0.55 + Math.max(0, Math.min(1, ahead / 8)) * 0.45) : 0;
    health += (want - health) * (want > health ? 0.25 : 0.08);
    if (chan.kind !== "live") { return; }
    if (slot.movedAt) {
      if (now - slot.movedAt > STALL) { liveFailed(slot, "stalled"); }
    } else if (now - slot.startedAt > LOAD_WAIT) {
      liveFailed(slot, el.error ? "error" : el.readyState === 0 ? "nothing" : "silent");
    }
  }

  /* A live station that did not come. An element that errors at once
     through the graph is tried again without CORS, because the header going
     missing is the one failure the page can route round. One that started
     and stopped is asked for once more. One that sent nothing at all in
     seven seconds is a blocked or dead transmitter and waiting on it again
     is only more silence, so its row is marked and the dial moves on. Three
     in a row is not three transmitters off together, it is this browser
     refusing, and it is named. */
  function liveFailed(slot, why) {
    if (!st.playing || !chan || chan.kind !== "live" || tuning) { return; }
    var ch = chan;
    if (why === "error" && slot.graph && !noCors[ch.id]) {
      noCors[ch.id] = true;
      mode = "direct";
      stopSlot(slot, 0.05);
      cur = 1 - cur;
      loadLive(slots()[cur], ch, 0.2);
      /* the direct go is the retry: a station that will not come either way
         has had eighteen seconds, which is enough */
      slots()[cur].retried = true;
      return;
    }
    if (!slot.retried && why === "stalled") {
      line("Reconnecting", true);
      loadLive(slot, ch, 0.2);
      slot.retried = true;
      return;
    }
    markDead(ch, why);
    deadRun++;
    if (deadRun >= 3) {
      var first = 0;
      for (var i = 0; i < chans.length; i++) { if (chans[i].band === "local") { first = i; break; } }
      tune(first, { start: true }).then(function () { warned = noneLine(); say(); });
      return;
    }
    tune(chanIndex + 1, { start: true }).then(function () { warned = ""; });
  }
  function revive(ch) {
    delete ch.dead;
    var b = $("list").querySelector('[data-id="' + ch.id + '"]');
    if (b) { b.classList.remove("dead"); b.querySelector(".rd-sw").textContent = subOf(ch); }
  }
  function markDead(ch, why) {
    ch.dead = why === "error" ? "not answering" : why === "nothing" ? blockedWord() : "went quiet";
    var b = $("list").querySelector('[data-id="' + ch.id + '"]');
    if (b) { b.classList.add("dead"); b.querySelector(".rd-sw").textContent = ch.dead; }
  }
  function blockedWord() { return navigator.brave ? "blocked by Shields" : "blocked here"; }
  function noneLine() {
    if (navigator.brave) { return "Nothing live answers here. Turn Shields off for this site. Local is playing."; }
    return "Nothing on the live band answers here. Local is playing.";
  }

  /* ---------- the tick ---------- */

  function step() {
    if (!st.playing) { return; }
    var slot = slots()[cur];
    if (items.length && slot && slot.it && !tuning) {
      var d = isFinite(slot.el.duration) ? slot.el.duration : slot.it.s;
      if (d && items.length > 1 && slot.el.currentTime > d - XFADE - 8) { prepare(slot.idx + 1); }
      if (d && slot.el.currentTime > 0 && slot.el.currentTime >= d - XFADE && !slot.ending) {
        slot.ending = true;
        if (items.length > 1) { advance(); }
        else { try { slot.el.currentTime = 0; slot.ending = false; } catch (e) { /* the mix restarts */ } }
      }
    }
    /* A mix is one item with a cue sheet inside it. Nothing else on the dial
       changes while it plays, so nothing called say() again and the strip kept
       naming the record that was on when you tuned in: measured on Outsider
       House, still reading "For You  ·  Sxnctuary" thirty five minutes in. The
       cue under the playhead is watched here instead, and the line, the media
       session and the desktop hear about it the same way they always did. */
    if (slot && slot.it && slot.it.cues && !tuning) {
      var onNow = cueAt(slot.it, slot.el.currentTime || 0);
      if (onNow && onNow !== lastCue) { lastCue = onNow; say(); }
    }
    if (gen && gen.fill) { gen.fill(); }
    if (gen && gen.show) {
      while (gen.show.length && gen.show[0].when <= ctx.currentTime) {
        gen.sub = gen.show.shift().text;
        say();
      }
    }
    if (!gen) { watch(); } else { health += (0.85 - health) * 0.1; }
    askMeta(false);
    if (sleepAt && Date.now() > sleepAt) { sleepAt = 0; $("timer").value = "0"; pause(); }
    paintLive();
    save(false);
  }

  /* ---------- what the strip says ---------- */

  function cueAt(it, t) {
    if (!it.cues) { return null; }
    if (it.cueTotal && it.real && Math.abs(it.cueTotal - it.real) > 30) { return null; }
    for (var i = it.cues.length - 1; i >= 0; i--) { if (t >= it.cues[i].t) { return it.cues[i]; } }
    return it.cues[0];
  }

  var warned = "", lastCue = null;
  function line(text, warn) {
    var e = $("npTitle");
    e.textContent = text;
    e.classList.toggle("warn", !!warn);
  }
  function subOf(ch) {
    if (ch.kind === "live") { return ch.who + (ch.genre ? "  ·  " + ch.genre : ""); }
    return ch.note || "";
  }

  /* one function, because there is one line to write and everything that
     changes changes it: the station, the track, the shell and the lock screen */
  function say() {
    if (!chan) { return; }
    $("chName").textContent = chan.name;
    var text = "";
    if (gen) { text = gen.sub || "Generated here"; }
    else if (chan.kind === "live") { text = (st.playing && metaFor) || subOf(chan); }
    else {
      var slot = slots()[cur];
      if (slot && slot.it) {
        if (isFinite(slot.el.duration) && slot.el.duration > 0) { slot.it.real = slot.el.duration; }
        var c = cueAt(slot.it, slot.el.currentTime || 0);
        text = c ? c.n + "  ·  " + c.a
                 : slot.it.title + (slot.it.artist ? "  ·  " + slot.it.artist : "");
      } else { text = chan.note || ""; }
    }
    var warn = false;
    if (st.playing && isMuted()) { text = "Muted for the whole site."; warn = true; }
    else if (warned) { text = warned; warn = true; }
    line(text, warn);
    var b = $("list").querySelector('[data-id="' + chan.id + '"] .rd-sw');
    if (b) { b.textContent = (st.playing && metaFor) ? metaFor : (chan.dead || subOf(chan)); }
    meta(chan.name, text);
    post({ radio: "state", station: chan.name, title: text, playing: !!st.playing });
  }

  function meta(title, who) {
    if (!("mediaSession" in navigator) || !window.MediaMetadata) { return; }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: title, artist: who, album: "sayer radio",
        artwork: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/icon-1024.png", sizes: "1024x1024", type: "image/png" }] });
    } catch (e) { /* not every engine takes it */ }
  }

  function showPlaying(on) {
    root.classList.toggle("on", !!on);
    var d = on ? "#ic-pause" : "#ic-play";
    $("play").querySelector("use").setAttribute("href", d);
    $("play").setAttribute("aria-label", on ? "Pause" : "Play");
    if ("mediaSession" in navigator) {
      try { navigator.mediaSession.playbackState = on ? "playing" : "paused"; } catch (e) { /* fine */ }
    }
    paintList();
  }

  /* ---------- the list ---------- */

  function buildList() {
    var host = $("list");
    host.textContent = "";
    var groups = [], byName = {};
    chans.forEach(function (c, i) {
      var g = c.group || (c.band === "live" ? "Live" : "Local");
      if (!byName[g]) { byName[g] = { name: g, rows: [] }; groups.push(byName[g]); }
      byName[g].rows.push([c, i]);
    });
    groups.forEach(function (g) {
      var ul = document.createElement("ul");
      ul.className = "rd-group";
      ul.setAttribute("aria-label", g.name);
      var h = document.createElement("li");
      h.className = "rd-gh";
      h.setAttribute("role", "presentation");
      var hb = document.createElement("b");
      hb.textContent = g.name;
      h.appendChild(hb);
      ul.appendChild(h);
      g.rows.forEach(function (pair) {
        var c = pair[0], i = pair[1];
        var li = document.createElement("li");
        var b = document.createElement("button");
        b.type = "button";
        b.className = "rd-s";
        b.dataset.i = String(i);
        b.dataset.id = c.id;
        var dot = document.createElement("span"); dot.className = "rd-dot";
        var sn = document.createElement("span"); sn.className = "rd-sn"; sn.textContent = c.name;
        var sw = document.createElement("span"); sw.className = "rd-sw"; sw.textContent = subOf(c);
        b.appendChild(dot); b.appendChild(sn); b.appendChild(sw);
        b.addEventListener("click", function () {
          if (chan === c && st.playing) { pause(); return; }
          tune(i, { start: true, byHand: true });
        });
        li.appendChild(b);
        ul.appendChild(li);
      });
      host.appendChild(ul);
    });
  }
  function paintList() {
    var l = $("list").querySelectorAll(".rd-s");
    for (var i = 0; i < l.length; i++) {
      var on = l[i].dataset.i === String(chanIndex);
      l[i].classList.toggle("on", on);
      l[i].classList.toggle("live", on && st.playing);
      l[i].setAttribute("aria-pressed", on ? "true" : "false");
    }
  }
  function paintLive() {
    var b = $("list").querySelector(".rd-s.on");
    if (!b) { return; }
    var alive = st.playing && (gen ? true : health > 0.3);
    if (b.classList.contains("live") !== alive) { b.classList.toggle("live", alive); }
  }

  /* ---------- controls ---------- */

  $("play").addEventListener("click", toggle);
  $("prev").addEventListener("click", function () { tune(chanIndex - 1, { start: st.playing, byHand: true }); });
  $("next").addEventListener("click", function () { tune(chanIndex + 1, { start: st.playing, byHand: true }); });
  $("vol").value = String(Math.round(st.vol * 100));
  $("vol").addEventListener("input", function () {
    st.vol = (parseFloat($("vol").value) || 0) / 100;
    applyMute();
    save(false);
  });
  $("timer").addEventListener("change", function () {
    var m = parseInt($("timer").value, 10) || 0;
    sleepAt = m ? Date.now() + m * 60000 : 0;
  });

  document.addEventListener("keydown", function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) { return; }
    var t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) { return; }
    if (e.key === "ArrowLeft") { e.preventDefault(); tune(chanIndex - 1, { start: st.playing, byHand: true }); }
    else if (e.key === "ArrowRight") { e.preventDefault(); tune(chanIndex + 1, { start: st.playing, byHand: true }); }
    else if (e.key === " ") { e.preventDefault(); toggle(); }
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      st.vol = Math.max(0, Math.min(1, st.vol + (e.key === "ArrowUp" ? 0.05 : -0.05)));
      $("vol").value = String(Math.round(st.vol * 100));
      applyMute();
      save(false);
    }
  });

  function applyMute() {
    if (master && ctx) { master.gain.setTargetAtTime(level(), ctx.currentTime, 0.02); }
    for (var i = 0; i < pool.direct.length; i++) {
      var d = pool.direct[i];
      try { d.el.volume = Math.max(0, Math.min(1, d.vol * level())); } catch (e) { /* iOS */ }
      d.el.muted = isMuted();
    }
    say();
  }
  window.addEventListener("sayer:mute", applyMute);
  window.addEventListener("storage", function (e) { if (!e.key || e.key === MUTE_KEY) { applyMute(); } });
  window.addEventListener("pagehide", function () { save(true); });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") { save(true); }
  });

  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.setActionHandler("play", play);
      navigator.mediaSession.setActionHandler("pause", pause);
      navigator.mediaSession.setActionHandler("previoustrack", function () { tune(chanIndex - 1, { start: true }); });
      navigator.mediaSession.setActionHandler("nexttrack", function () { tune(chanIndex + 1, { start: true }); });
    } catch (e) { /* an engine without the actions */ }
  }

  /* ---------- the shell ----------
     A window that is minimised is unloaded, and a radio that stops when it
     is put away is not a radio, so the page asks to be kept. What it is
     playing goes up to the shell on every change, and the shell's own
     controls come back down. */
  function post(m) {
    if (!inOS) { return; }
    try { parent.postMessage(m, location.origin); } catch (e) { /* not in a frame */ }
  }
  /* keepalive goes up once the stations are here, not before: the shell
     answers it with the press that opened the window, and a toggle that
     lands on an empty dial does nothing. Anything that arrives earlier
     waits for the list. */
  var early = [];
  function fromShell(m) {
    if (m === "toggle") { toggle(); }
    else if (m === "next") { tune(chanIndex + 1, { start: true, byHand: true }); }
    else if (m === "prev") { tune(chanIndex - 1, { start: true, byHand: true }); }
  }
  if (inOS) {
    window.addEventListener("message", function (e) {
      if (e.origin !== location.origin || !e.data || !e.data.radio) { return; }
      if (!chans.length) { early.push(e.data.radio); return; }
      fromShell(e.data.radio);
    });
  }

  /* ---------- the meter ----------
     Twenty eight bars. Where the graph can read the station they are its
     spectrum, log spaced. Where it cannot, a direct element or a browser
     that noises the analyser flat, they are the stream's health: how far
     ahead it has buffered and whether its clock is moving, which is true of
     every station that is actually playing and false of every one that is
     not. Paused, they settle to a low rest rather than nothing, so a stopped
     radio does not look like a broken one. */
  var bars = [], cur_ = new Float32Array(BARS), peak = 0.3, lastPaint = 0, specDead = 0;
  (function () {
    var m = $("meter");
    for (var i = 0; i < BARS; i++) { var b = document.createElement("i"); m.appendChild(b); bars.push(b); }
  })();
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (now - lastPaint < 33) { return; }
    lastPaint = now;
    var m = $("meter"), i, v;
    var playing = st.playing && !tuning;
    var useSpec = false;
    if (playing && an && (mode === "graph" || gen)) {
      an.getByteFrequencyData(freq);
      var mx = 0;
      for (i = 0; i < freq.length; i++) { if (freq[i] > mx) { mx = freq[i]; } }
      /* some browsers noise the analyser on purpose, so nothing is not zero;
         eight of two hundred and fifty five is under that and over none */
      if (mx > 8) { specDead = 0; } else { specDead++; }
      useSpec = specDead < 60;
    }
    m.classList.toggle("health", playing && !useSpec);
    if (useSpec) {
      var n = freq.length, lo = 1, pk = 0;
      for (i = 0; i < BARS; i++) {
        var hi = Math.max(lo + 1, Math.round(Math.pow((i + 1) / BARS, 2.0) * n * 0.7));
        var mv = 0;
        for (var k = lo; k < hi && k < n; k++) { if (freq[k] > mv) { mv = freq[k]; } }
        lo = hi;
        v = Math.pow(mv / 255, 0.8);
        if (v > pk) { pk = v; }
        cur_[i] += (v - cur_[i]) * (v > cur_[i] ? 0.5 : 0.15);
      }
      peak = pk > peak ? pk : peak * 0.995 + pk * 0.005;
      for (i = 0; i < BARS; i++) {
        bars[i].style.transform = "scaleY(" + Math.max(0.06, Math.min(1, cur_[i] / Math.max(0.2, peak))).toFixed(3) + ")";
      }
      return;
    }
    if (playing) {
      /* a level: the bars fill from the left to the stream's health, with a
         little life on the lit ones so a healthy stream reads as moving */
      var lit = health * BARS;
      for (i = 0; i < BARS; i++) {
        var want = i < lit ? 0.45 + 0.4 * Math.abs(Math.sin(now / 900 + i * 0.7)) * health : 0.06;
        if (i + 1 > lit && i < lit) { want *= lit - i; }
        cur_[i] += (want - cur_[i]) * 0.2;
        bars[i].style.transform = "scaleY(" + Math.max(0.06, cur_[i]).toFixed(3) + ")";
      }
      return;
    }
    for (i = 0; i < BARS; i++) {
      var rest = 0.06 + 0.16 * Math.pow(1 - i / BARS, 1.6);
      cur_[i] = Math.max(rest, cur_[i] * 0.93);
      bars[i].style.transform = "scaleY(" + cur_[i].toFixed(3) + ")";
    }
  }

  /* ---------- go ---------- */

  /* cache: "no-cache" is not a nicety. /music/* is served immutable for a
     year, which is right for a track that never changes under its own name
     and wrong for the one file that lists them: a dial that gained or lost a
     station would keep the old list until 2027. This asks the server every
     time and takes a 304 for it. */
  fetch(MAN, { credentials: "same-origin", cache: "no-cache" })
    .then(function (r) { if (!r.ok) { throw new Error(String(r.status)); } return r.json(); })
    .then(function (m) {
      man = m;
      chans = m.channels;
      if (m.note && $("note")) {
        $("note").textContent = m.note + " Left and right change station, space plays and pauses, up and down set the volume.";
      }
      buildList();
      var at = 0;
      for (var i = 0; i < chans.length; i++) { if (chans[i].id === st.ch) { at = i; } }
      chan = chans[at]; chanIndex = at; st.ch = chan.id;
      showPlaying(false);
      say();
      frame(0);
      timer = setInterval(step, TICK);
      post({ os: "keepalive" });
      while (early.length) { fromShell(early.shift()); }
      /* what the checks read: everything about the element that is playing */
      window.Radio = {
        tune: tune, play: play, pause: pause, toggle: toggle,
        state: function () { return st; },
        channels: function () { return chans; },
        probe: function () {
          var slot = gen ? null : slots()[cur];
          var el = slot && slot.el;
          var out = { station: chan ? chan.id : "", name: chan ? chan.name : "", playing: !!st.playing,
                      tuning: tuning, mode: gen ? "generated" : mode, health: +health.toFixed(2),
                      line: $("npTitle").textContent, dead: chan && chan.dead || "" };
          if (el) {
            out.t = +el.currentTime.toFixed(2); out.ready = el.readyState; out.paused = el.paused;
            out.net = el.networkState; out.err = el.error ? el.error.code : 0; out.src = el.currentSrc || el.src || "";
            out.crossOrigin = el.crossOrigin || "";
          }
          if (an && freq) {
            an.getByteFrequencyData(freq);
            var mx = 0;
            for (var j = 0; j < freq.length; j++) { if (freq[j] > mx) { mx = freq[j]; } }
            out.spec = mx;
          }
          if (ctx) { out.ctx = ctx.state; }
          return out;
        }
      };
    })
    .catch(function () {
      $("chName").textContent = "Radio";
      line("The station list did not load", true);
    });
})();
