/* Shared sound effects.
   One small synth palette every game draws from, so a capture sounds like a
   capture on every board and a coin like a coin in every arcade page. Nothing
   is fetched: each sound is a few oscillators and an envelope, made when it
   is played. The AudioContext is not created until the first gesture on the
   page, which is the only time a browser will let it start anyway.

     Sfx.play("capture");            one of the names in Sfx.names
     Sfx.play("tick", { gain: .5, rate: 1.2 });
     Sfx.muted() / Sfx.mute(true) / Sfx.toggle()

   The mute is site wide. It lives in localStorage under "sayer:mute" and
   every change is announced as a "sayer:mute" CustomEvent on window with
   { muted } in detail, so the music player and anything else that makes a
   noise can follow it, and this follows theirs. Those two names are the
   whole contract between the sound library and the jukebox. */
window.Sfx = (function () {
  "use strict";

  var KEY = "sayer:mute";
  var ctx = null, master = null, noiseBuf = null;
  var muted = read();
  var used = false;

  function read() { try { return localStorage.getItem(KEY) === "1"; } catch (e) { return false; } }
  function write(v) { try { localStorage.setItem(KEY, v ? "1" : "0"); } catch (e) {} }

  function ensure() {
    if (ctx) { return ctx; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { return null; }
    try { ctx = new AC(); } catch (e) { return null; }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.4;
    master.connect(ctx.destination);
    return ctx;
  }
  /* A browser will not start audio until the page has been touched, so the
     context is made on the first gesture and resumed on every one after,
     because a tab left in the background can suspend it again. */
  function wake() {
    var c = ensure();
    if (c && c.state === "suspended") { try { c.resume(); } catch (e) {} }
  }
  ["pointerdown", "keydown", "touchend"].forEach(function (t) {
    window.addEventListener(t, wake, { capture: true, passive: true });
  });

  function noise() {
    if (noiseBuf) { return noiseBuf; }
    var n = ctx.sampleRate * 0.5, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) { d[i] = Math.random() * 2 - 1; }
    noiseBuf = b;
    return b;
  }

  /* building blocks: a tone with an envelope, a noise burst through a filter */
  function tone(type, f0, f1, t0, dur, peak, curve) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 && f1 !== f0) { o.frequency.exponentialRampToValueAtTime(f1, t0 + dur); }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + (curve || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function burst(t0, dur, peak, type, f0, f1, q) {
    var s = ctx.createBufferSource(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
    s.buffer = noise();
    fl.type = type || "bandpass";
    fl.frequency.setValueAtTime(f0 || 1200, t0);
    if (f1) { fl.frequency.exponentialRampToValueAtTime(f1, t0 + dur); }
    fl.Q.value = q || 0.8;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(fl); fl.connect(g); g.connect(master);
    s.start(t0); s.stop(t0 + dur + 0.02);
  }

  /* The palette. Each takes the start time, a gain scale and a rate (pitch)
     scale. Quiet and short on purpose: these play under thought, not over it. */
  var P = {
    tick:    function (t, v, r) { tone("sine", 1500 * r, 1500 * r, t, 0.035, 0.18 * v); },
    tock:    function (t, v, r) { tone("sine", 720 * r, 600 * r, t, 0.06, 0.22 * v); },
    click:   function (t, v, r) { burst(t, 0.03, 0.35 * v, "highpass", 2500 * r); tone("sine", 2200 * r, 1800 * r, t, 0.02, 0.08 * v); },
    select:  function (t, v, r) { tone("sine", 900 * r, 1100 * r, t, 0.05, 0.14 * v); },
    slide:   function (t, v, r) { tone("sine", 420 * r, 760 * r, t, 0.11, 0.12 * v, 0.02); burst(t, 0.09, 0.05 * v, "bandpass", 900 * r, 2200 * r, 0.6); },
    land:    function (t, v, r) { tone("sine", 180 * r, 60 * r, t, 0.11, 0.35 * v); burst(t, 0.03, 0.16 * v, "lowpass", 800 * r); },
    flip:    function (t, v, r) { burst(t, 0.04, 0.22 * v, "bandpass", 1800 * r, 600 * r, 1.2); tone("triangle", 660 * r, 520 * r, t + 0.01, 0.06, 0.08 * v); },
    capture: function (t, v, r) { tone("triangle", 620 * r, 300 * r, t, 0.13, 0.22 * v); burst(t, 0.07, 0.2 * v, "lowpass", 1600 * r, 300 * r); },
    hit:     function (t, v, r) { burst(t, 0.07, 0.4 * v, "bandpass", 1100 * r, 400 * r, 0.7); tone("sine", 220 * r, 90 * r, t, 0.08, 0.25 * v); },
    bounce:  function (t, v, r) { tone("sine", 330 * r, 520 * r, t, 0.07, 0.2 * v); },
    explode: function (t, v, r) { burst(t, 0.45, 0.6 * v, "lowpass", 2400 * r, 90 * r, 0.4); tone("sine", 120 * r, 30 * r, t, 0.35, 0.3 * v, 0.01); },
    coin:    function (t, v, r) { tone("square", 988 * r, 988 * r, t, 0.07, 0.07 * v); tone("square", 1319 * r, 1319 * r, t + 0.07, 0.16, 0.07 * v); },
    win:     function (t, v, r) { [523, 659, 784, 1047].forEach(function (f, i) { tone("triangle", f * r, f * r, t + i * 0.09, 0.22, 0.16 * v); }); },
    lose:    function (t, v, r) { [392, 330, 262].forEach(function (f, i) { tone("triangle", f * r, f * 0.94 * r, t + i * 0.16, 0.24, 0.16 * v); }); },
    error:   function (t, v, r) { tone("square", 140 * r, 110 * r, t, 0.12, 0.09 * v); tone("square", 145 * r, 112 * r, t, 0.12, 0.06 * v); },
    deal:    function (t, v, r) { burst(t, 0.08, 0.2 * v, "bandpass", 700 * r, 2600 * r, 0.9); },
    dice:    function (t, v, r) { [0, 0.05, 0.11, 0.19].forEach(function (d, i) { burst(t + d, 0.03, (0.3 - i * 0.05) * v, "highpass", 1800 * r); tone("sine", (500 + i * 70) * r, 400 * r, t + d, 0.03, 0.06 * v); }); },
    step:    function (t, v, r) { burst(t, 0.025, 0.12 * v, "bandpass", 500 * r, 300 * r, 1.4); },
    pop:     function (t, v, r) { tone("sine", 500 * r, 900 * r, t, 0.05, 0.18 * v); }
  };

  /* ---------- recorded sounds ----------
     Where a game has real objects in it the synth is replaced by recordings
     of them: cards and chips on the card tables, wooden pieces on the
     boards, real dice. Kenney's Casino Audio and Impact Sounds, both CC0
     (assets/sfx/LICENSE-*). A name maps to a few takes, one is picked at
     random and nudged in pitch, so a run of the same move never sounds like
     a loop. The takes load on the first sound and the synth covers the
     instant before they are in. */
  var BANKS = {
    cards: { deal: "card-slide-#8", slide: "card-slide-#8", land: "card-place-#4", hit: "card-place-#4",
             tock: "chip-lay-#3", coin: "chips-stack-#6", win: "chips-collide-#4", shuffle: "card-shuffle" },
    board: { land: "impactwood-light-00#5", capture: "impactwood-medium-00#5", dice: "dice-throw-#3" }
  };
  var PAGE_BANK = { solitaire: "cards", blackjack: "cards", chess: "board", checkers: "board",
                    backgammon: "board" };
  var bank = BANKS[PAGE_BANK[(location.pathname.split("/")[1] || "")]] || null;
  var takes = {}, loading = false;
  function files(spec) {
    var m = spec.match(/^(.*)#(\d+)$/);
    if (!m) { return [spec]; }
    var out = [], zero = /00$/.test(m[1]);
    for (var i = 0; i < +m[2]; i++) { out.push(m[1] + (zero ? i : i + 1)); }
    return out;
  }
  function loadBank() {
    if (loading || !bank || !ctx) { return; }
    loading = true;
    Object.keys(bank).forEach(function (name) {
      takes[name] = [];
      files(bank[name]).forEach(function (f) {
        fetch("/assets/sfx/" + f + ".mp3").then(function (r) { return r.arrayBuffer(); })
          .then(function (ab) { return new Promise(function (ok, no) { ctx.decodeAudioData(ab, ok, no); }); })
          .then(function (buf) { takes[name].push(buf); }, function () {});
      });
    });
  }
  function sample(name, t, v, r) {
    var list = takes[name];
    if (!list || !list.length) { return false; }
    var src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = r * (0.96 + Math.random() * 0.08);
    g.gain.value = v * 1.6;
    src.connect(g); g.connect(master);
    src.start(t);
    return true;
  }

  function play(name, opts) {
    used = true;
    if (muted || (!P[name] && !(bank && bank[name]))) { return; }
    var c = ensure();
    if (!c) { return; }
    if (c.state === "suspended") { return; }   /* before the first gesture: nothing to hear yet */
    loadBank();
    opts = opts || {};
    var t = c.currentTime + (opts.delay || 0) / 1000, v = opts.gain == null ? 1 : opts.gain, r = opts.rate || 1;
    if (bank && bank[name] && sample(name, t, v, r)) { return; }
    try { if (P[name]) { P[name](t, v, r); } } catch (e) {}
  }

  function announce() {
    try { window.dispatchEvent(new CustomEvent("sayer:mute", { detail: { muted: muted } })); } catch (e) {}
  }
  function apply() { if (master) { master.gain.value = muted ? 0 : 0.4; } }
  function mute(v, quiet) {
    v = !!v;
    if (v === muted) { return muted; }
    muted = v; write(v); apply();
    if (!quiet) { announce(); }
    return muted;
  }
  /* another page, or the music player on this one, changed it */
  window.addEventListener("sayer:mute", function (e) {
    if (e.detail && typeof e.detail.muted === "boolean" && e.detail.muted !== muted) {
      muted = e.detail.muted; write(muted); apply();
    }
  });
  window.addEventListener("storage", function (e) {
    if (e.key === KEY) { var v = e.newValue === "1"; if (v !== muted) { muted = v; apply(); announce(); } }
  });

  /* A page says it has sound so the shell can show the mute control at load
     rather than on the first noise. */
  function use() {
    used = true;
    try { window.dispatchEvent(new CustomEvent("sayer:sfx")); } catch (e) {}
  }

  return {
    play: play, names: Object.keys(P), use: use,
    muted: function () { return muted; },
    mute: mute,
    toggle: function () { return mute(!muted); },
    used: function () { return used; },
    KEY: KEY
  };
})();
