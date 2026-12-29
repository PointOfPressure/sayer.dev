/* Brine's written cues.

   The licensed pieces in music/brine/ hold the long
   stretches: the lamp room, the camp, the levels, the water. They cannot land
   a moment, because a moment happens on a frame the music does not know
   about. This file is the moments. Nothing here is fetched. Everything is
   oscillators, filtered noise and one convolution reverb built out of a decay
   curve, so it costs nothing to ship and it always arrives on time.

   The palette is the mine and only the mine: struck steel, the low end of a
   room with rock around it, water, and air. No pads, no strings, no preset.
   It has to sit underneath music that is already quiet. The licensed set is
   brought to -21 LUFS and played at 0.55, which puts it near -26 dB RMS;
   these run -27 to -37 dB RMS with peaks of 0.03 to 0.26, so they are always
   quieter on average and only ever sharper on the hit.

   Measured, so the game knows how long to leave a screen alone. Every figure
   is the render, not the intention: length is where the tail drops below a
   hundredth of the loudest quarter second.

     motif("pumps")           5.8s   peak 0.15   rms -38 dB
     motif("hum")             7.5s   peak 0.03   rms -39 dB
     motif("machine")         3.5s   peak 0.05   rms -47 dB
     motif("reveal")         15.5s   peak 0.23   rms -28 dB
     pumps("run")           forever  peak 0.16   rms -30 dB
     pumps("slow")          forever  peak 0.14   rms -30 dB
     pumps("stop")           9.5s to the last drip, then the air stays up
     play("doors")            6.0s   peak 0.25   rms -36 dB   closed
     play("doors",{closed:false})
                             11.0s   peak 0.09   rms -35 dB
     play("book")             3.3s   peak 0.03   rms -48 dB
     play("ending",{shape:"out"})
                             20.0s   peak 0.19   rms -29 dB
     play("ending",{shape:"doors"})
                              9.3s   peak 0.19   rms -30 dB
     play("ending",{shape:"under"})
                             21.5s   peak 0.18   rms -29 dB
     play("drip")             2.3s   peak 0.04   rms -53 dB
     motif("bench")           5.5s   peak 0.05   rms -44 dB
     motif("tally")           3.0s   peak 0.05   rms -47 dB
     mine({...})            continuous, -40 to -33 dB rms by state

   ---------------------------------------------------------------- the API

   BrineCues.use(ctx, destination)
       Adopt the page's AudioContext and the node the page wants the cues to
       arrive at. Call it once, as early as the page has a context. Pass the
       game's master gain rather than ctx.destination and the cues go through
       the same mute, the same level and the same analyser as everything else.
       A second call with the same context is ignored. A call with a different
       context tears the old graph down and rebuilds on the new one.
       With no arguments it will make its own context on the first cue, which
       is the fallback and not the plan.

   BrineCues.ready()
       True when a cue would actually make a sound right now: there is a
       context, it is running (or it is an OfflineAudioContext), the graph is
       built and the site is not muted. Cues asked for while this is false are
       dropped, not queued, and play() returns false. Browsers will not start
       audio before the page has been touched, so this is false until then.

   BrineCues.play(name, opts)
       One shot. Returns true if it was scheduled. Names:

         "motif"    opts.stage, see motif() below
         "doors"    opts.closed  true, the player closes them (default)
                                 false, the player refuses and goes in
         "book"     the shift book. Quiet, no sting. The design says it
                    happens once; that is the game's to enforce, not this
                    file's, because this file cannot know what a run is.
         "ending"   opts.shape   "out"    up the stair, the next man at the gate
                                 "doors"  he closed them, the phrase never
                                          finishes
                                 "under"  he stayed below, the phrase sinks
         "drip"     one far drip, for when a room needs a floor

       opts.delay  seconds to wait before the cue starts (default 0)
       opts.gain   scale on the whole cue (default 1)

   BrineCues.motif(stage, opts)
       The shift theme. Five notes, the same five every time:

         D3  F3  C3  D3  A2        semitones 0, +3, -2, 0, -5 from D3
         long short short long longer

       Six appearances. The run is hours long, so the gaps between them are
       an hour or more, and a five note figure does not survive that on three
       hearings. Fire them in this order and do not use one twice, except
       "tally", which is meant to repeat:

         "pumps"    act one. It is not a tune yet, it is the pump house: the
                    five pitches are the resonance of five strokes and the
                    noise is louder than the note. The player hears a rhythm.
         "bench"    act two, the first time he makes something at the bench.
                    The same five in the rhythm of the work, close and dry,
                    quiet enough to be the tools rather than a piece of music.
         "hum"      act two, at the camp, once there are people in it.
                    Somebody hums it. Same five pitches at the same octave a
                    man would hum them at, badly timed on purpose, with breath.
         "tally"    every time a tally goes on the board. Pass the count:
                    motif("tally", { n: tallies }). One note, not the phrase,
                    and which note is (n - 1) mod 5, so the first tally is the
                    first note and the sixth starts the phrase again. Thirteen
                    are findable, so he assembles it two and a half times over
                    several hours without it ever being played to him.
         "machine"  act two or three, below. The same five in the winder or
                    the fan, an octave up, fast, small and metallic.
         "reveal"   the third layer. Struck steel, slow, wide. Under it,
                    fourteen taps, counted. Then a gap long enough to be over.
                    Then the fifteenth. That is the whole cue and it is the
                    reason this file exists.

       Returns true if it was scheduled. Lengths are in the table above. The
       five pitches survive every appearance: rendered offline and read back
       with a harmonic Goertzel, every stage and both endings give
       0, 3, -2, 0, -5 (the "out" ending gives -12 for the fifth, which is the
       one time it closes). The reveal's count reads back as fourteen strikes
       0.62s apart, 3.44s of nothing, then the fifteenth.

   BrineCues.mine({ brine, depth, over })
       The layer under the music. Call it whenever the brine level or the
       depth changes and leave it running; it is one call, it is cheap, and
       calling it every tick is fine.

         brine   0 to 1, how far the water has come up
         depth   0 to 4, which level he is on, 0 being the surface
         over    seconds to take getting there, default 4

       What moves: the water comes up on its own source, the air keeps its
       hiss and loses its body so the room thins as the plant fails, and the
       room itself gets bigger and deader with depth. Under it a bed of brown
       noise through three resonant filters drifts on oscillators whose
       periods do not divide into each other, so it never repeats inside a
       session. It has weight and no pitch, deliberately, because twenty six
       pieces in a dozen keys have to play over it.

       This is what makes a track that comes round for the second time arrive
       somewhere different. mine({ off: true }) or stop("mine") takes it away
       and puts the room back as it found it.

   BrineCues.pumps(state)
       The pumps, as rhythm rather than melody. One argument:

         "run"    the working rhythm, a stroke every 1.15s, with the fifty
                  cycles the mine runs on humming underneath it
         "slow"   the period stretches toward 2.6s a stroke at a time and the
                  hum drops with it
         "stop"   one last stroke, the hum falls away over two and a half
                  seconds, and then the air comes up. That is the point: when
                  the low end goes you can suddenly hear the small bright
                  things, and the room is wrong because it is thinner, not
                  because something was added
         "off"    everything down at once, no ceremony. For teardown.

       Idempotent: asking for the state it is already in does nothing.
       Returns the state it is now in.

   BrineCues.stop(name)
       Fades a cue out over about a tenth of a second and frees its nodes.
       "pumps" is the same as pumps("off"). With no name, stops everything.

   BrineCues.state()
       { ctx, running, muted, pumps, live, lastError } for a debug line. Read
       only. A cue that threw is swallowed rather than allowed to take the
       game down with it, and lastError is the only place that says so.

   BrineCues.MOTIF   [0, 3, -2, 0, -5]     semitones, exported so a test can
   BrineCues.BEATS   [2, 1, 1, 2, 3]       check the phrase survived
   BrineCues.ROOT    146.83                D3, in hertz

   ------------------------------------------------------------------ rules

   Mute: localStorage "sayer:mute" is read once at load and followed after
   that through the window "sayer:mute" event and the storage event, the same
   contract sfx.js and the jukebox use. Muted means play() returns false and
   schedules nothing, and the bus is at zero so anything already running goes
   quiet without being torn down.

   Harmless: loading this file makes no context, no node and no noise. It adds
   two window listeners and reads one key. If the page never calls use() or
   play(), nothing here ever runs.

   Offline: an OfflineAudioContext is detected and the timers are turned off,
   because there is no wall clock during a render. The pumps then schedule a
   single block of sixteen seconds up front, which is what the test harness
   measures. Everything else is scheduled in full at call time anyway. */
window.BrineCues = (function () {
  "use strict";

  var MUTE_KEY = "sayer:mute";

  /* The shift. Five notes, chosen so they can be hummed, tapped on a pipe or
     played by a machine that does not know it is playing anything: a minor
     third up, a fourth down to the flat seventh, back to the tonic, then a
     fifth down and no way home. Nothing resolves it until the ending does. */
  var MOTIF = [0, 3, -2, 0, -5];
  var BEATS = [2, 1, 1, 2, 3];
  var ROOT = 146.83;                /* D3 */

  var ctx = null, out = null;
  var bus = null, dry = null, conv = null, tail = null, wet = null;
  var white = null, brown = null;
  var air = null, airGain = null, water = null, waterGain = null;
  var airHP = null;
  var mineOn = false, mineWater = null, mineWaterLP = null, mineBed = [];
  var mineState = { brine: 0, depth: 0 };
  var built = false, offline = false;
  var muted = readMute();
  var live = {};

  var lastError = null;

  var pumpState = "off";
  var pumpTimer = 0, pumpNext = 0, pumpPeriod = 1.15, pumpTarget = 1.15;
  var mains = null, mainsGain = null;

  /* ------------------------------------------------------------- plumbing */

  function readMute() { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch (e) { return false; } }
  function now() { return ctx ? ctx.currentTime : 0; }
  function hz(semi) { return ROOT * Math.pow(2, semi / 12); }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  /* Two noise beds, made once per context. White for air and for the bright
     edge on a strike. Brown for water and for anything that is meant to be
     felt through the floor rather than heard. */
  function noiseBuf(kind) {
    var n = Math.floor(ctx.sampleRate * 4);
    var b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (var c = 0; c < 2; c++) {
      var d = b.getChannelData(c), v = 0;
      for (var i = 0; i < n; i++) {
        var r = Math.random() * 2 - 1;
        if (kind === "brown") { v = (v + r * 0.02) * 0.996; d[i] = clamp(v * 3.4, -1, 1); }
        else { d[i] = r; }
      }
    }
    return b;
  }

  /* The room. A mine gallery is big, dead in the top end and late in its
     first reflection, so the impulse is a lowpassed noise under a decay
     curve with a hole cut in the front of it. Built rather than fetched, and
     the two channels get their own noise so the tail is not a point source
     in the middle of the head. */
  function impulse(seconds, drop, preDelay) {
    var rate = ctx.sampleRate, n = Math.floor(rate * seconds);
    var b = ctx.createBuffer(2, n, rate);
    var pre = Math.floor(rate * preDelay);
    for (var c = 0; c < 2; c++) {
      var d = b.getChannelData(c), lp = 0, lp2 = 0;
      for (var i = 0; i < n; i++) {
        if (i < pre) { d[i] = 0; continue; }
        var t = (i - pre) / (n - pre);
        var r = Math.random() * 2 - 1;
        lp = lp + 0.19 * (r - lp);        /* one pole, twice: rock, not tile */
        lp2 = lp2 + 0.34 * (lp - lp2);
        d[i] = lp2 * Math.pow(1 - t, drop);
      }
    }
    return b;
  }

  function build() {
    if (built) { return true; }
    if (!ctx) { return false; }
    try {
      bus = ctx.createGain(); bus.gain.value = muted ? 0 : 1;
      bus.connect(out);

      dry = ctx.createGain(); dry.gain.value = 1; dry.connect(bus);

      conv = ctx.createConvolver(); conv.normalize = true;
      conv.buffer = impulse(2.9, 2.7, 0.017);
      tail = ctx.createBiquadFilter(); tail.type = "lowpass";
      tail.frequency.value = 2100; tail.Q.value = 0.4;
      wet = ctx.createGain(); wet.gain.value = 0.9;
      conv.connect(tail); tail.connect(wet); wet.connect(bus);

      white = noiseBuf("white");
      brown = noiseBuf("brown");

      /* The air. Always there, always at zero until something wants it. It is
         the sound of a room you can only hear because the machine stopped. */
      air = ctx.createBufferSource(); air.buffer = white; air.loop = true;
      airHP = ctx.createBiquadFilter(); airHP.type = "highpass"; airHP.frequency.value = 640; airHP.Q.value = 0.5;
      var af = airHP;
      var ab = ctx.createBiquadFilter(); ab.type = "lowpass"; ab.frequency.value = 5200;
      airGain = ctx.createGain(); airGain.gain.value = 0;
      air.connect(af); af.connect(ab); ab.connect(airGain); airGain.connect(dry);
      air.start();

      /* The water, for the cues that need it to come up. */
      water = ctx.createBufferSource(); water.buffer = brown; water.loop = true;
      var wf = ctx.createBiquadFilter(); wf.type = "lowpass"; wf.frequency.value = 420; wf.Q.value = 0.8;
      waterGain = ctx.createGain(); waterGain.gain.value = 0;
      water.connect(wf); wf.connect(waterGain); waterGain.connect(dry);
      water.start();

      built = true;
      return true;
    } catch (e) { built = false; return false; }
  }

  /* Every cue gets its own gain node so stop() is one ramp rather than a hunt
     through the graph. send is how much of it goes to the room. */
  function slot(name, send, at) {
    var g = ctx.createGain();
    g.gain.value = 1;
    g.connect(dry);
    if (send > 0) {
      var s = ctx.createGain(); s.gain.value = send;
      g.connect(s); s.connect(conv);
    }
    var rec = { g: g, nodes: [], beds: [], at: at || now() };
    (live[name] || (live[name] = [])).push(rec);
    return rec;
  }
  function keep(rec, node) { rec.nodes.push(node); return node; }
  /* A cue that moves the air or the water has to be able to put it back, or
     stopping it halfway leaves the room holding a level nobody asked for. */
  function bed(rec, param, back) { rec.beds.push({ p: param, to: back }); }
  function release(name, rec, when) {
    /* nothing is left running: every slot is told when it is finished */
    var t = Math.max(when, now() + 0.05);
    try {
      rec.g.gain.setValueAtTime(rec.g.gain.value, t - 0.05);
      rec.g.gain.linearRampToValueAtTime(0.0001, t);
    } catch (e) {}
    var kill = function () { drop(name, rec); };
    if (!offline) { setTimeout(kill, (t - now() + 0.3) * 1000); }
  }
  function retire(name, rec, at) {
    if (!offline) { setTimeout(function () { drop(name, rec); }, Math.max(0, (at - now()) * 1000) + 300); }
  }
  function drop(name, rec) {
    for (var i = 0; i < rec.nodes.length; i++) {
      try { rec.nodes[i].stop(); } catch (e) {}
      try { rec.nodes[i].disconnect(); } catch (e) {}
    }
    try { rec.g.disconnect(); } catch (e) {}
    var a = live[name];
    if (a) { var k = a.indexOf(rec); if (k >= 0) { a.splice(k, 1); } if (!a.length) { delete live[name]; } }
  }

  /* -------------------------------------------------------- the palette */

  /* Struck steel. A pipe or a rail rather than a bell: the partials are close
     enough to harmonic that the pitch is unmistakable, which the motif needs,
     with just enough stretch on the upper ones to keep it metal. Every strike
     is detuned by a hair so the same note hit twice is not the same sample
     twice. */
  var PARTIAL = [1, 2.001, 3.014, 4.98, 7.42];
  var PGAIN = [1, 0.48, 0.26, 0.11, 0.055];
  function metal(rec, t, f, dur, peak, bright) {
    var n = bright === false ? 3 : PARTIAL.length;
    for (var i = 0; i < n; i++) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f * PARTIAL[i] * (1 + (Math.random() - 0.5) * 0.005);
      var d = dur * (1 - i * 0.14);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak * PGAIN[i], t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, d));
      o.connect(g); g.connect(rec.g);
      o.start(t); o.stop(t + Math.max(0.06, d) + 0.02);
      keep(rec, o);
    }
    /* the hammer itself, not the note it left behind */
    band(rec, t, 0.032, peak * 0.30, f * 4.2, f * 2.1, 1.7, "white");
  }

  /* Filtered noise with a moving band. Water, air, scrape, the strike, all of
     it comes out of this one shape. */
  function band(rec, t, dur, peak, f0, f1, q, kind, type, env) {
    var s = ctx.createBufferSource(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
    s.buffer = kind === "brown" ? brown : white;
    s.loop = true;
    s.playbackRate.value = 0.85 + Math.random() * 0.3;
    fl.type = type || "bandpass";
    fl.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) { fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); }
    fl.Q.value = q || 1;
    g.gain.setValueAtTime(0.0001, t);
    if (env === "swell") {
      /* steel dragged across steel gets louder the further it goes */
      g.gain.linearRampToValueAtTime(peak, t + dur * 0.78);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    } else if (env === "hold") {
      g.gain.linearRampToValueAtTime(peak, t + Math.min(0.35, dur * 0.3));
      g.gain.setValueAtTime(peak, t + dur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    } else {
      g.gain.linearRampToValueAtTime(peak, t + Math.min(0.02, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }
    s.connect(fl); fl.connect(g); g.connect(rec.g);
    s.start(t); s.stop(t + dur + 0.05);
    keep(rec, s);
  }

  /* The low end of the room. Felt more than heard, which is the only honest
     way to write a mine on a laptop speaker. */
  function thud(rec, t, f0, f1, dur, peak) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(18, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(rec.g);
    o.start(t); o.stop(t + dur + 0.03);
    keep(rec, o);
    band(rec, t, dur * 0.5, peak * 0.5, 220, 90, 0.7, "brown", "lowpass");
  }

  /* A man humming. A triangle rounded off until it has no edge, a bandpass
     where a mouth would be, a little vibrato and some breath. */
  function hum(rec, t, f, dur, peak) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    var lp = ctx.createBiquadFilter(), bp = ctx.createBiquadFilter();
    var lfo = ctx.createOscillator(), lg = ctx.createGain();
    o.type = "triangle";
    o.frequency.value = f;
    lfo.type = "sine"; lfo.frequency.value = 4.7 + Math.random() * 0.6;
    lg.gain.value = f * 0.006;
    lfo.connect(lg); lg.connect(o.frequency);
    lp.type = "lowpass"; lp.frequency.value = 1100; lp.Q.value = 0.6;
    bp.type = "bandpass"; bp.frequency.value = 300; bp.Q.value = 0.7;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.09);
    g.gain.setValueAtTime(peak, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp); lp.connect(bp); bp.connect(g); g.connect(rec.g);
    o.start(t); o.stop(t + dur + 0.05);
    lfo.start(t); lfo.stop(t + dur + 0.05);
    keep(rec, o); keep(rec, lfo);
    band(rec, t, Math.min(0.18, dur), peak * 0.22, 1500, 900, 0.9, "white");
  }

  function ramp(param, to, over, from) {
    var t = now();
    try {
      param.cancelScheduledValues(t);
      param.setValueAtTime(from == null ? param.value : from, t);
      param.linearRampToValueAtTime(to, t + over);
    } catch (e) {}
  }
  /* An automation curve as breakpoints, [[absolute time, value], ...]. The
     first point is set, the rest are ramped to. Repeat a value at two times
     to hold it. Written this way because reading param.value at schedule time
     and calling setValueAtTime with it wipes out any ramp already booked, and
     a bed that has to come up, sit there and go away again is three ramps. */
  function shape(param, pts) {
    try {
      param.setValueAtTime(Math.max(1e-5, pts[0][1]), pts[0][0]);
      for (var i = 1; i < pts.length; i++) { param.linearRampToValueAtTime(Math.max(1e-5, pts[i][1]), pts[i][0]); }
    } catch (e) {}
  }

  /* --------------------------------------------------------------- the mine

     The set is twenty six pieces and a run is hours, so a track will come
     round again and it has to arrive somewhere different when it does. This
     is that somewhere: a bed under the music that is keyed to the state of
     the mine rather than to the clock, so the same four minutes sit in a
     different room on their second pass. It costs nothing to ship and it
     keeps working however long the run turns out to be, which is more than
     another download can say.

     Three things move. The water comes up, on its own source rather than the
     one the door and ending cues borrow, so nothing fights over it. The air
     thins: its filter climbs, so the room keeps its hiss and loses its body,
     which is what a ventilated space sounds like when the plant stops. And
     the room itself gets bigger and deader with depth, the tail losing its
     top and the resonances dropping.

     Under all of it is a bed of brown noise through three resonant filters
     that drift on slow oscillators with periods that do not divide into each
     other, so it never repeats inside a session. Resonant filters rather than
     tuned oscillators on purpose: twenty six pieces in a dozen different keys
     are going to play over this, and a bed with a pitch in it would be wrong
     under most of them. This one has weight without a note. */

  function mineStart() {
    if (mineOn || !built) { return; }
    /* the layer keeps its own water, because the cues ramp theirs and two
       things automating one gain is a bug waiting to be filed */
    mineWater = ctx.createBufferSource(); mineWater.buffer = brown; mineWater.loop = true;
    mineWaterLP = ctx.createBiquadFilter();
    mineWaterLP.type = "lowpass"; mineWaterLP.frequency.value = 300; mineWaterLP.Q.value = 0.8;
    var wg = ctx.createGain(); wg.gain.value = 0.0001;
    mineWater.connect(mineWaterLP); mineWaterLP.connect(wg); wg.connect(dry);
    /* the water moves too. A flat bed sitting eight dB over the drifting one
       underneath makes the whole layer static, which is the one thing it is
       not allowed to be. */
    var wlf = ctx.createOscillator(), wlfg = ctx.createGain();
    wlf.type = "sine"; wlf.frequency.value = 1 / 29; wlfg.gain.value = 34;
    wlf.connect(wlfg); wlfg.connect(mineWaterLP.frequency);
    var wlg = ctx.createOscillator(), wlgg = ctx.createGain();
    wlg.type = "sine"; wlg.frequency.value = 1 / 41; wlgg.gain.value = 0.013;
    wlg.connect(wlgg); wlgg.connect(wg.gain);
    mineWater.start(); wlf.start(); wlg.start();
    mineWater._g = wg; mineWater._lfo = [wlf, wlg];

    /* three resonances and six slow drifts */
    var base = [62, 97, 155], fLfo = [19, 26, 37], gLfo = [23, 31, 43];
    mineBed = [];
    for (var i = 0; i < 3; i++) {
      var src = ctx.createBufferSource(); src.buffer = brown; src.loop = true;
      src.playbackRate.value = 0.7 + i * 0.2;
      var f = ctx.createBiquadFilter();
      f.type = "bandpass"; f.frequency.value = base[i]; f.Q.value = 5;
      var g = ctx.createGain(); g.gain.value = 0.0001;

      var lf = ctx.createOscillator(), lfg = ctx.createGain();
      lf.type = "sine"; lf.frequency.value = 1 / fLfo[i];
      lfg.gain.value = base[i] * 0.07;
      lf.connect(lfg); lfg.connect(f.frequency);

      var lg = ctx.createOscillator(), lgg = ctx.createGain();
      lg.type = "sine"; lg.frequency.value = 1 / gLfo[i];
      lgg.gain.value = 0.017;
      lg.connect(lgg); lgg.connect(g.gain);

      src.connect(f); f.connect(g); g.connect(dry);
      src.start(); lf.start(); lg.start();
      mineBed.push({ src: src, f: f, g: g, lf: lf, lg: lg, base: base[i] });
    }
    mineOn = true;
  }

  function mineOff(over) {
    if (!mineOn) { return; }
    var t = now(), o = over == null ? 2.5 : over;
    if (mineWater) { ramp(mineWater._g.gain, 0.0001, o); }
    mineBed.forEach(function (b) { ramp(b.g.gain, 0.0001, o); });
    var going = [mineWater].concat(mineWater && mineWater._lfo ? mineWater._lfo : [])
      .concat(mineBed.map(function (b) { return b.src; }))
      .concat(mineBed.map(function (b) { return b.lf; }))
      .concat(mineBed.map(function (b) { return b.lg; }));
    going.forEach(function (n) { if (n) { try { n.stop(t + o + 0.2); } catch (e) {} } });
    mineWater = null; mineWaterLP = null; mineBed = []; mineOn = false;
    /* put the room back where it was found */
    if (airHP) { ramp(airHP.frequency, 640, o); }
    if (tail) { ramp(tail.frequency, 2100, o); }
    if (wet) { ramp(wet.gain, 0.9, o); }
  }

  function mineApply(over) {
    var b = mineState.brine, d = mineState.depth / 4;
    if (mineWater) {
      ramp(mineWater._g.gain, 0.006 + b * 0.080, over);
      ramp(mineWaterLP.frequency, 300 + b * 240, over);
    }
    /* the air keeps its hiss and loses its body */
    if (airHP) { ramp(airHP.frequency, 640 + b * 520, over); }
    /* the room gets bigger and deader the further down it is */
    if (tail) { ramp(tail.frequency, 2400 - d * 1700, over); }
    if (wet) { ramp(wet.gain, 0.9 + d * 0.85, over); }
    mineBed.forEach(function (bd, i) {
      ramp(bd.f.frequency, bd.base * (1 - 0.28 * d), over);
      bd.f.Q.value = 5 + d * 2;
      ramp(bd.g.gain, (0.044 + d * 0.032) * (0.75 + b * 0.45), over);
    });
  }

  function mine(opts) {
    if (!built) { return false; }
    if (opts === null || opts === false || (opts && opts.off)) { mineOff(opts && opts.over); return true; }
    opts = opts || {};
    if (typeof opts.brine === "number") { mineState.brine = clamp(opts.brine, 0, 1); }
    if (typeof opts.depth === "number") { mineState.depth = clamp(opts.depth, 0, 4); }
    if (!mineOn) { mineStart(); }
    mineApply(opts.over == null ? 4 : Math.max(0.05, opts.over));
    return true;
  }

  /* -------------------------------------------------------------- the pumps */

  function mainsUp(t) {
    if (mains) { return; }
    mains = [];
    mainsGain = ctx.createGain(); mainsGain.gain.setValueAtTime(0.0001, t);
    mainsGain.gain.linearRampToValueAtTime(1, t + 1.4);
    var lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 260; lp.Q.value = 0.6;
    mainsGain.connect(lp); lp.connect(dry);
    /* fifty cycles and its first two, which is what a British winding house
       sounded like and what anybody who has stood in one recognises */
    [[50, 0.040], [100, 0.016], [150, 0.007]].forEach(function (p) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = p[0];
      g.gain.value = p[1];
      o.connect(g); g.connect(mainsGain);
      o.start(t);
      mains.push({ o: o, g: g, base: p[0] });
    });
  }
  function mainsDown(t, over) {
    if (!mains) { return; }
    var m = mains, mg = mainsGain;
    mains = null; mainsGain = null;
    try {
      mg.gain.setValueAtTime(mg.gain.value, t);
      mg.gain.exponentialRampToValueAtTime(0.0001, t + over);
    } catch (e) {}
    m.forEach(function (p) {
      try {
        p.o.frequency.setValueAtTime(p.base, t);
        p.o.frequency.exponentialRampToValueAtTime(p.base * 0.86, t + over);
      } catch (e) {}
      try { p.o.stop(t + over + 0.1); } catch (e) {}
    });
  }
  function mainsPitch(t, mult, over) {
    if (!mains) { return; }
    mains.forEach(function (p) {
      try {
        p.o.frequency.setValueAtTime(p.o.frequency.value, t);
        p.o.frequency.linearRampToValueAtTime(p.base * mult, t + over);
      } catch (e) {}
    });
  }

  /* One stroke: the ram down, steel meeting steel a moment later, and the
     valve letting go about halfway to the next one. */
  function stroke(rec, t, v, period, tune) {
    thud(rec, t, 54, 33, 0.30, 0.112 * v);
    metal(rec, t + 0.028, tune || 300, 0.09, 0.040 * v, false);
    band(rec, t + period * 0.52, 0.24, 0.026 * v, 2600, 900, 0.8, "white");
  }

  function pumpFill() {
    if (pumpState !== "run" && pumpState !== "slow") { return; }
    var rec = live.pumps && live.pumps[0];
    if (!rec) { return; }
    var horizon = now() + (offline ? 16 : 2.6);
    var guard = 0;
    while (pumpNext < horizon && guard++ < 240) {
      stroke(rec, pumpNext, pumpState === "slow" ? 0.86 : 1, pumpPeriod);
      pumpPeriod += (pumpTarget - pumpPeriod) * 0.14;
      pumpNext += pumpPeriod;
    }
  }

  function pumps(state) {
    if (state === pumpState) { return pumpState; }
    if (!ready() && state !== "off") { return pumpState; }
    if (state === "off") {
      pumpState = "off";
      if (pumpTimer) { clearInterval(pumpTimer); pumpTimer = 0; }
      mainsDown(now(), 0.4);
      stopName("pumps");
      if (airGain) { ramp(airGain.gain, 0, 0.6); }
      return pumpState;
    }
    if (state === "stop") {
      var t0 = now();
      var block = live.pumps && live.pumps[0];
      pumpState = "stop";
      if (pumpTimer) { clearInterval(pumpTimer); pumpTimer = 0; }
      /* the strokes already booked have to go, or the pumps carry on for
         another two seconds after they stopped */
      if (block) {
        shape(block.g.gain, [[t0, block.g.gain.value], [t0 + 0.30, 0.0001]]);
        retire("pumps", block, t0 + 0.45);
      }
      var rec = slot("pumps", 0.30, t0);
      /* the last stroke is heavier and it rings, because nothing after it
         is going to cover the ring up */
      thud(rec, t0 + 0.12, 50, 27, 0.52, 0.128);
      metal(rec, t0 + 0.15, 220, 1.9, 0.048);
      band(rec, t0 + 0.9, 1.4, 0.026, 2200, 500, 0.7, "white");
      release("pumps", rec, t0 + 9.5);
      mainsDown(t0 + 0.3, 2.4);
      if (airGain) {
        /* and now the room. It is not louder. It is thinner, and the drip you
           could not hear a minute ago has been going the whole time */
        shape(airGain.gain, [[t0 + 1.2, 0.0001], [t0 + 4.6, 0.022]]);
      }
      play("drip", { delay: 4.1, gain: 0.8 });
      play("drip", { delay: 7.6, gain: 0.55 });
      return pumpState;
    }
    /* run or slow */
    var wasOff = pumpState === "off" || pumpState === "stop";
    pumpTarget = state === "slow" ? 2.6 : 1.15;
    if (wasOff) {
      stopName("pumps");
      slot("pumps", 0.22, now());
      pumpPeriod = state === "slow" ? 2.2 : 1.15;
      pumpNext = now() + 0.12;
      mainsUp(now());
      if (airGain) { ramp(airGain.gain, 0.004, 1.5); }
    }
    pumpState = state;
    mainsPitch(now(), state === "slow" ? 0.94 : 1, 2.0);
    pumpFill();
    if (!offline && !pumpTimer) { pumpTimer = setInterval(pumpFill, 900); }
    return pumpState;
  }

  /* -------------------------------------------------------------- the motif */

  function motifAt(rec, t0, opts) {
    opts = opts || {};
    var unit = opts.unit || 0.62;
    var oct = opts.octave || 0;
    var peak = opts.peak == null ? 0.085 : opts.peak;
    var count = opts.count == null ? MOTIF.length : opts.count;
    var voice = opts.voice || "metal";
    var swing = opts.swing || 0;
    var t = t0, last = t0;
    for (var i = 0; i < count; i++) {
      var semi = (opts.notes || MOTIF)[i] + oct * 12;
      var f = hz(semi);
      var d = (opts.beats || BEATS)[i] * unit;
      /* swing is always late, never early: a man humming lags the beat, and
         a negative time is not a time a browser will take */
      var at = Math.max(t0, t + (swing ? Math.random() * swing : 0));
      var v = peak * (opts.accent ? opts.accent[i] : 1);
      if (voice === "hum") { hum(rec, at, f, d * 0.92, v); }
      else if (voice === "pump") {
        /* not a tune yet. The note is the resonance the stroke leaves in the
           column and the stroke is louder than the note. */
        thud(rec, at, 54, 33, 0.30, v * 1.5);
        metal(rec, at + 0.03, f, 0.55, v * 0.42, false);
        band(rec, at + d * 0.5, 0.24, v * 0.3, 2600, 900, 0.8, "white");
      } else { metal(rec, at, f, d * (opts.ring || 1.5), v); }
      last = at + d;
      t += d;
    }
    return last;
  }

  function motif(stage, opts) {
    if (!ready()) { return false; }
    opts = opts || {};
    var v = opts.gain == null ? 1 : opts.gain;
    var t0 = now() + (opts.delay || 0);
    var rec, end;
    if (stage === "pumps") {
      rec = slot("motif", 0.18, t0);
      end = motifAt(rec, t0, { voice: "pump", unit: 0.66, peak: 0.10 * v, ring: 1.2 });
      release("motif", rec, end + 1.6);
    } else if (stage === "hum") {
      rec = slot("motif", 0.30, t0);
      /* a man hums it wrong, which is how you learn a tune off somebody */
      end = motifAt(rec, t0, { voice: "hum", unit: 0.70, peak: 0.048 * v, swing: 0.075,
        accent: [1, 0.8, 0.72, 0.95, 0.85] });
      release("motif", rec, end + 1.2);
    } else if (stage === "bench") {
      /* at the bench, in the rhythm of the work. Close and dry, because he is
         standing over it, and quiet enough to be the sound of the tools
         rather than a piece of music happening at him. */
      rec = slot("motif", 0.10, t0);
      end = motifAt(rec, t0, { unit: 0.52, peak: 0.042 * v, ring: 0.85, swing: 0.03 });
      release("motif", rec, end + 1.0);
    } else if (stage === "tally") {
      /* One note. Not the phrase, one note of it, and which one depends on
         how many tallies are on the board: the first tally is the first note,
         the fifth is the fifth, the sixth starts again. Thirteen are findable,
         so by the end he has heard the phrase two and a half times over
         several hours without it ever being played to him. Then the reveal
         plays it whole. */
      var n = Math.max(1, Math.round(opts.n || 1));
      var semi = MOTIF[(n - 1) % MOTIF.length];
      rec = slot("motif", 0.44, t0);
      metal(rec, t0, hz(semi + 12), 2.2, 0.050 * v);
      release("motif", rec, t0 + 3.0);
    } else if (stage === "machine") {
      /* almost dry. Machinery is a thing you are standing next to, and at this
         speed the room would smear five notes into one long D. */
      rec = slot("motif", 0.07, t0);
      end = motifAt(rec, t0, { unit: 0.34, octave: 1, peak: 0.034 * v, ring: 0.55 });
      release("motif", rec, end + 1.0);
    } else if (stage === "reveal") {
      rec = slot("motif", 0.52, t0);
      /* the phrase, slow, with the room wide open behind it */
      end = motifAt(rec, t0 + 0.3, { unit: 1.18, peak: 0.105 * v, ring: 2.6, octave: 0 });
      var drone = ctx.createOscillator(), dg = ctx.createGain();
      drone.type = "sine"; drone.frequency.value = hz(-12);
      dg.gain.setValueAtTime(0.0001, t0);
      dg.gain.linearRampToValueAtTime(0.036 * v, t0 + 2.2);
      dg.gain.setValueAtTime(0.036 * v, t0 + 9.5);
      dg.gain.exponentialRampToValueAtTime(0.0001, t0 + 15.5);
      drone.connect(dg); dg.connect(rec.g);
      drone.start(t0); drone.stop(t0 + 16);
      keep(rec, drone);
      /* and the count. Fourteen, evenly, quiet, the way a man counts a board
         he already knows the answer to. */
      for (var i = 0; i < 14; i++) {
        metal(rec, t0 + 1.4 + i * 0.62, 1240, 0.26, 0.026 * v, false);
      }
      /* long enough to be over */
      metal(rec, t0 + 12.9, 1240, 0.85, 0.046 * v);
      metal(rec, t0 + 12.9, hz(0), 4.0, 0.062 * v);
      release("motif", rec, t0 + 17.4);
    } else { return false; }
    return true;
  }

  /* --------------------------------------------------------------- cues */

  var CUE = {
    /* One drip, far off. The floor under a room that has gone quiet. */
    drip: function (rec, t, v) {
      var f = 780 + Math.random() * 620;
      var o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
      o.type = "sine";
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.42, t + 0.1);
      fl.type = "bandpass"; fl.frequency.value = f; fl.Q.value = 3.4;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.040 * v, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(fl); fl.connect(g); g.connect(rec.g);
      o.start(t); o.stop(t + 0.5);
      keep(rec, o);
      return t + 2.6;
    },

    /* The doors. Two leaves of steel on a road that was cut for a tram.
       Closing them is a scrape, a contact and a latch, and then, from the far
       side, one knock. Refusing them is the same scrape going the other way
       and nothing landing at all, which is worse, and then the water. */
    doors: function (rec, t, v, opts) {
      var closed = opts.closed !== false;
      if (closed) {
        band(rec, t, 1.55, 0.070 * v, 900, 170, 4.2, "brown", "bandpass", "swell");
        var wob = ctx.createOscillator(), wg = ctx.createGain(), wo = ctx.createGain();
        wob.type = "sine"; wob.frequency.value = 6.8; wg.gain.value = 0.020 * v;
        wo.gain.value = 0;
        wob.connect(wg); wg.connect(wo.gain); wo.connect(rec.g);
        band({ g: wo, nodes: rec.nodes }, t, 1.5, 1, 420, 240, 6, "brown", "bandpass", "swell");
        wob.start(t); wob.stop(t + 1.6);
        keep(rec, wob);
        thud(rec, t + 1.55, 62, 30, 0.55, 0.148 * v);
        metal(rec, t + 1.55, 62, 2.6, 0.088 * v);
        band(rec, t + 1.55, 0.42, 0.062 * v, 500, 120, 0.6, "brown", "lowpass");
        metal(rec, t + 1.76, 880, 0.26, 0.058 * v);
        if (airGain) {
          /* the far side of a steel door takes the room with it */
          var a0 = airGain.gain.value;
          shape(airGain.gain, [[t + 1.55, a0], [t + 1.8, a0 * 0.35], [t + 3.1, a0 * 0.35], [t + 4.7, a0]]);
          bed(rec, airGain.gain, a0);
        }
        /* and this is the part that will not leave him alone */
        metal(rec, t + 4.35, 96, 0.55, 0.030 * v, false);
        band(rec, t + 4.35, 0.30, 0.024 * v, 190, 110, 0.8, "brown", "lowpass");
        metal(rec, t + 4.72, 96, 0.50, 0.024 * v, false);
        band(rec, t + 4.72, 0.28, 0.019 * v, 190, 110, 0.8, "brown", "lowpass");
        return t + 8.2;
      }
      /* refused: the leaves go back and nothing closes */
      band(rec, t, 0.72, 0.058 * v, 200, 540, 4.0, "brown", "bandpass", "swell");
      metal(rec, t + 0.74, 310, 0.35, 0.030 * v, false);
      if (waterGain) {
        shape(waterGain.gain, [[t + 0.8, 0.0001], [t + 3.8, 0.090 * v], [t + 7.0, 0.090 * v], [t + 11.0, 0.0001]]);
        bed(rec, waterGain.gain, 0);
      }
      band(rec, t + 1.1, 3.4, 0.030 * v, 300, 140, 0.9, "brown", "lowpass");
      return t + 11.4;
    },

    /* The shift book. The rule in the design is that this is quiet, that it
       happens once and that there is no sting, so there is no sting: my own
       bus steps down a fraction, one note of the motif goes past so far under
       the floor that the player will not be sure, and then three pages. That
       is the whole cue. */
    book: function (rec, t, v) {
      var g0 = muted ? 0 : 1;
      shape(bus.gain, [[t, g0], [t + 0.6, g0 * 0.72], [t + 1.4, g0 * 0.72], [t + 5.4, g0]]);
      bed(rec, bus.gain, g0);
      metal(rec, t + 0.35, hz(0), 3.2, 0.026 * v);
      var pages = [[1.90, 0.010], [2.36, 0.008], [3.08, 0.011]];
      for (var i = 0; i < pages.length; i++) {
        var p = pages[i];
        /* dry on purpose. Paper does not have a room. */
        var s = ctx.createBufferSource(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
        s.buffer = white; s.loop = true;
        fl.type = "highpass"; fl.frequency.value = 3400;
        g.gain.setValueAtTime(0.0001, t + p[0]);
        g.gain.linearRampToValueAtTime(p[1] * v, t + p[0] + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + p[0] + 0.055);
        s.connect(fl); fl.connect(g); g.connect(dry);
        s.start(t + p[0]); s.stop(t + p[0] + 0.1);
        keep(rec, s);
      }
      return t + 5.6;
    },

    /* The endings. All three are the same five notes and they differ only in
       what happens at the fifth, because that is the only thing that differs
       about the endings. */
    ending: function (rec, t, v, opts) {
      var which = opts.shape || "out";
      var drone = ctx.createOscillator(), dg = ctx.createGain();
      drone.type = "sine"; drone.frequency.value = hz(-12);
      dg.gain.setValueAtTime(0.0001, t);
      dg.gain.linearRampToValueAtTime(0.032 * v, t + 2.4);
      drone.connect(dg); dg.connect(rec.g);
      drone.start(t);
      keep(rec, drone);

      if (which === "doors") {
        /* the phrase stops at the fourth. There is no fifth note in this
           ending because he did what the manager did. */
        var e = motifAt(rec, t, { unit: 1.15, peak: 0.095 * v, ring: 2.4, count: 4 });
        var at = e + 0.2;
        metal(rec, at, 96, 0.62, 0.048 * v, false);
        band(rec, at, 0.34, 0.038 * v, 190, 105, 0.8, "brown", "lowpass");
        try {
          dg.gain.setValueAtTime(0.032 * v, at + 0.5);
          dg.gain.linearRampToValueAtTime(0.0001, at + 0.72);
        } catch (e2) {}
        drone.stop(at + 1.0);
        return at + 5.4;
      }
      if (which === "under") {
        /* the phrase finishes and then keeps going, which is not a resolution,
           it is a floor giving way */
        var e2t = motifAt(rec, t, { unit: 1.15, peak: 0.095 * v, ring: 2.6 });
        var down = [-9, -12, -17], g2 = [0.070, 0.050, 0.034];
        for (var i = 0; i < down.length; i++) {
          metal(rec, e2t + 0.4 + i * 1.55, hz(down[i]), 3.4, g2[i] * v, i < 1);
        }
        if (waterGain) {
          shape(waterGain.gain, [[t + 3.0, 0.0001], [t + 12.0, 0.105 * v], [t + 17.0, 0.105 * v], [t + 21.5, 0.0001]]);
          bed(rec, waterGain.gain, 0);
        }
        try {
          dg.gain.setValueAtTime(0.032 * v, e2t + 2.0);
          dg.gain.exponentialRampToValueAtTime(0.0001, e2t + 9.0);
        } catch (e3) {}
        drone.stop(e2t + 9.6);
        return e2t + 10.2;
      }
      /* "out": the phrase resolves, an octave down instead of the open fifth,
         and it is the only time it ever closes. Then the afternoon, and then
         one strike on its own, because somebody has to go down and see why
         the pumps stopped. */
      var notes = [MOTIF[0], MOTIF[1], MOTIF[2], MOTIF[3], -12];
      var e3 = motifAt(rec, t, { unit: 1.15, peak: 0.095 * v, ring: 3.0, notes: notes });
      var a1 = airGain ? airGain.gain.value : 0;
      metal(rec, e3 + 4.6, hz(0), 4.2, 0.058 * v);
      try {
        dg.gain.setValueAtTime(0.032 * v, e3 + 1.0);
        dg.gain.exponentialRampToValueAtTime(0.0001, e3 + 7.5);
      } catch (e4) {}
      drone.stop(e3 + 8.0);
      if (airGain) { shape(airGain.gain, [[t + 4.0, a1], [t + 9.0, 0.024], [e3 + 7.0, 0.024], [e3 + 10.0, 0.0001]]); bed(rec, airGain.gain, a1); }
      return e3 + 9.6;
    },

  };

  var SEND = { drip: 0.55, doors: 0.40, book: 0.30, ending: 0.50 };

  function play(name, opts) {
    opts = opts || {};
    if (name === "motif") { return motif(opts.stage || "pumps", opts); }
    if (!CUE[name]) { return false; }
    if (!ready()) { return false; }
    var t = now() + (opts.delay || 0);
    var v = opts.gain == null ? 1 : opts.gain;
    var rec = slot(name, SEND[name] == null ? 0.4 : SEND[name], t);
    var end;
    try { end = CUE[name](rec, t, v, opts); }
    catch (e) { lastError = name + ": " + (e && e.message ? e.message : e); drop(name, rec); return false; }
    release(name, rec, end);
    return true;
  }

  function stopName(name) {
    var a = live[name];
    if (!a) { return; }
    var t = now();
    a.slice().forEach(function (rec) {
      try {
        rec.g.gain.cancelScheduledValues(t);
        rec.g.gain.setValueAtTime(rec.g.gain.value, t);
        rec.g.gain.linearRampToValueAtTime(0.0001, t + 0.12);
      } catch (e) {}
      rec.beds.forEach(function (b) {
        try {
          b.p.cancelScheduledValues(t);
          b.p.setValueAtTime(b.p.value, t);
          b.p.linearRampToValueAtTime(Math.max(1e-5, b.to), t + 0.3);
        } catch (e) {}
      });
      if (offline) { drop(name, rec); }
      else { setTimeout(function () { drop(name, rec); }, 200); }
    });
  }

  function stop(name) {
    if (name === "mine") { mineOff(); return; }
    if (name === "pumps") { pumps("off"); return; }
    if (name) { stopName(name); return; }
    pumps("off");
    mineOff(0.3);
    Object.keys(live).forEach(stopName);
    if (waterGain) { ramp(waterGain.gain, 0, 0.3); }
    if (airGain) { ramp(airGain.gain, 0, 0.3); }
  }

  /* ------------------------------------------------------------ lifecycle */

  function use(c, dest) {
    if (c && c === ctx) {
      if (dest && dest !== out) { try { bus.disconnect(); } catch (e) {} out = dest; if (bus) { bus.connect(out); } }
      return true;
    }
    if (ctx) { teardown(); }
    if (c) { ctx = c; }
    else {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { return false; }
      try { ctx = new AC(); } catch (e) { ctx = null; return false; }
    }
    offline = typeof ctx.startRendering === "function";
    out = dest || ctx.destination;
    return build();
  }

  function teardown() {
    if (pumpTimer) { clearInterval(pumpTimer); pumpTimer = 0; }
    mineOff(0.05); mineOn = false;
    Object.keys(live).forEach(function (n) { live[n].slice().forEach(function (r) { drop(n, r); }); });
    live = {};
    [air, water].forEach(function (n) { if (n) { try { n.stop(); } catch (e) {} try { n.disconnect(); } catch (e) {} } });
    if (mains) { mains.forEach(function (p) { try { p.o.stop(); } catch (e) {} }); mains = null; }
    [bus, dry, conv, tail, wet, airGain, waterGain, mainsGain].forEach(function (n) { if (n) { try { n.disconnect(); } catch (e) {} } });
    bus = dry = conv = tail = wet = air = airGain = water = waterGain = mainsGain = airHP = null;
    white = brown = null;
    built = false; pumpState = "off"; ctx = null; out = null;
  }

  function ready() {
    if (!ctx && !built) { return false; }
    if (!built) { return false; }
    if (muted) { return false; }
    if (offline) { return true; }
    if (ctx.state === "suspended" || ctx.state === "closed") { return false; }
    return true;
  }

  function applyMute() {
    if (bus) { ramp(bus.gain, muted ? 0 : 1, 0.15); }
  }
  window.addEventListener("sayer:mute", function (e) {
    if (e && e.detail && typeof e.detail.muted === "boolean" && e.detail.muted !== muted) {
      muted = e.detail.muted;
      applyMute();
    }
  });
  window.addEventListener("storage", function (e) {
    if (e.key === MUTE_KEY) {
      var v = e.newValue === "1";
      if (v !== muted) { muted = v; applyMute(); }
    }
  });

  return {
    use: use,
    ready: ready,
    play: play,
    stop: stop,
    motif: motif,
    pumps: pumps,
    mine: mine,
    state: function () {
      return {
        ctx: !!ctx, running: !!(ctx && (offline || ctx.state === "running")),
        muted: muted, pumps: pumpState, live: Object.keys(live), lastError: lastError,
        mine: mineOn ? { brine: mineState.brine, depth: mineState.depth } : null
      };
    },
    MOTIF: MOTIF, BEATS: BEATS, ROOT: ROOT
  };
})();
