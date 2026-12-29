/* Clicker: sound.
   Synthesised, no files, and deliberately quiet. A clicker played properly
   fires this several times a second, so every sound here is short, low and
   slightly different each time - a fixed sample repeated at 8Hz turns into a
   machine gun within a minute.

   The context is created on the first gesture, never at load, because every
   browser suspends it otherwise and a suspended context that nobody resumes
   is a silent bug rather than a silent page. */
CK.Audio = (function () {
  "use strict";
  var actx = null, master = null, ready = false;

  function enabled() { return CK.Game.state.opts.sound !== 0; }

  function boot() {
    if (actx || !window.AudioContext && !window.webkitAudioContext) { return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    try { actx = new AC(); } catch (e) { return; }
    master = actx.createGain();
    master.gain.value = 0.14;
    master.connect(actx.destination);
    ready = true;
  }

  function resume() {
    if (!actx) { boot(); }
    if (actx && actx.state === "suspended") { actx.resume(); }
  }

  function env(node, t, a, d, peak) {
    var g = actx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    node.connect(g); g.connect(master);
    return g;
  }

  /* A click: a short filtered noise transient with a touch of pitch, rising
     slightly with the chain so a run of clicks reads as a run. */
  var noiseBuf = null;
  function noise() {
    if (!noiseBuf) {
      var n = actx.sampleRate * 0.12;
      noiseBuf = actx.createBuffer(1, n, actx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < n; i++) { d[i] = (Math.random() * 2 - 1) * (1 - i / n); }
    }
    var s = actx.createBufferSource();
    s.buffer = noiseBuf;
    return s;
  }

  function click(chain, beat) {
    if (!enabled()) { return; }
    resume();
    if (!ready) { return; }
    var t = actx.currentTime;
    var src = noise();
    var f = actx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 1400 + Math.min(chain || 1, 40) * 55 + Math.random() * 120;
    f.Q.value = beat ? 3.2 : 1.4;
    src.connect(f);
    env(f, t, 0.002, beat ? 0.07 : 0.045, beat ? 0.72 : 0.5);
    src.start(t); src.stop(t + 0.12);
    /* an on-beat click also gets a pitch, so the rhythm is audible with the
       screen not being looked at */
    if (beat) {
      var o = actx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(880 + Math.min(chain || 1, 30) * 12, t);
      env(o, t, 0.004, 0.11, 0.2);
      o.start(t); o.stop(t + 0.18);
    }
  }

  function tone(freq, dur, peak, type) {
    if (!enabled()) { return; }
    resume();
    if (!ready) { return; }
    var t = actx.currentTime;
    var o = actx.createOscillator();
    o.type = type || "sine";
    o.frequency.setValueAtTime(freq, t);
    env(o, t, 0.01, dur, peak || 0.35);
    o.start(t); o.stop(t + dur + 0.05);
  }

  function chord(freqs, dur, peak) {
    freqs.forEach(function (f, i) {
      setTimeout(function () { tone(f, dur, peak); }, i * 55);
    });
  }

  return {
    resume: resume,
    click: click,
    buy: function () { tone(320, 0.14, 0.3, "triangle"); },
    upgrade: function () { chord([440, 660], 0.22, 0.26); },
    ach: function () { chord([523.25, 659.25, 783.99], 0.34, 0.22); },
    surge: function () { chord([392, 587.33], 0.5, 0.18); },
    good: function () { chord([659.25, 987.77], 0.4, 0.24); },
    bad: function () { tone(110, 0.5, 0.3, "sawtooth"); },
    ascend: function () { chord([261.63, 329.63, 392, 523.25], 0.9, 0.2); }
  };
})();
