/* td-audio: sound for Noom TD.

   Two independent halves that share one mute switch. Effects are synthesised
   from oscillators and noise buffers, never sampled: they are short, there are
   a lot of them per second, and a request for twenty tiny mp3s would cost more
   than the whole rest of the page. Music is plain HTML5 Audio elements
   crossfaded against each other, because the tracks are minutes long and
   decoding them into Web Audio buffers would stall the first wave.

   The module is told about the game (setWorld, setWave) and never reads it.
   Everything degrades to a no-op when Web Audio is missing rather than
   throwing. This ships to a public site and a dead speaker is not a reason
   for a dead page. */
window.TDAudio = (function () {
  "use strict";

  var PREF_KEY = 'sayer:noomtd:audio';
  var MAX_SOUNDS = 8;          /* voice cap: a wave of forty deaths at once turns into mush
                                  and, on weak hardware, into audible crackle */
  var SFX_VOL = 0.10;          /* effects sit under the music on purpose; this is the level
                                  every envelope below was tuned against */

  var aCtx = null;
  var _audioResumed = false;
  var activeSounds = 0;

  var audioMuted = false;
  var volLevel = 0.65;
  var world = 1;
  var wave = 1;

  function noop() {}

  /* ---------- preferences ---------- */

  try {
    var raw = localStorage.getItem(PREF_KEY);
    if (raw) {
      var saved = JSON.parse(raw);
      if (saved && typeof saved.muted === 'boolean') audioMuted = saved.muted;
      if (saved && typeof saved.vol === 'number') volLevel = saved.vol;
    }
  } catch (e) {}

  function savePrefs() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({ muted: audioMuted, vol: volLevel }));
    } catch (e) {}
  }

  /* ---------- context ---------- */

  function initAudio() {
    if (aCtx) {
      /* Browsers suspend an idle context when the tab goes to the background,
         so this has to be re-checked on every sound, not just at startup. */
      if (aCtx.state === 'suspended') {
        _audioResumed = true; // optimistic: user-gesture resume will succeed
        aCtx.resume();
      }
      return aCtx;
    }
    try {
      var Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      aCtx = new Ctor();
      if (aCtx.state === 'running') {
        _audioResumed = true;
      } else {
        /* Autoplay policy blocked us. Schedule sounds anyway (they queue against
           a suspended clock) and retry the resume on the first real interaction. */
        aCtx.resume();
        _audioResumed = true;
        if (typeof document !== 'undefined' && document.addEventListener) {
          var onInteract = function () {
            if (aCtx && aCtx.state === 'suspended') {
              aCtx.resume();
            } else if (aCtx && aCtx.state === 'running') {
              _audioResumed = true;
              document.removeEventListener('click', onInteract);
              document.removeEventListener('keydown', onInteract);
            }
          };
          document.addEventListener('click', onInteract);
          document.addEventListener('keydown', onInteract);
        }
      }
      return aCtx;
    } catch (e) {
      aCtx = null;
      return null;
    }
  }

  function sfxVol() {
    return audioMuted ? 0 : SFX_VOL;
  }

  function sfxCanPlay() {
    return aCtx && _audioResumed && sfxVol() > 0 && activeSounds < MAX_SOUNDS;
  }

  function sfxStart() { activeSounds++; }
  function sfxEnd()   { activeSounds = Math.max(0, activeSounds - 1); }

  /* ---------- generators ---------- */

  function playTone(freq, type, dur, volMult, freqEnd) {
    if (!sfxCanPlay()) return;
    sfxStart();
    var c = aCtx, t = c.currentTime;
    var o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd !== undefined && freqEnd !== null) {
      o.frequency.linearRampToValueAtTime(freqEnd, t + dur);
    }
    var v = sfxVol() * (volMult !== undefined ? volMult : 1);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(c.destination);
    /* The extra 12ms of tail keeps the node alive past the ramp; stopping exactly
       on the ramp end clips it into a click. */
    o.start(t); o.stop(t + dur + 0.012);
    o.onended = sfxEnd;
  }

  function playNoise(dur, volMult, bandFreq) {
    if (!sfxCanPlay()) return;
    sfxStart();
    var c = aCtx, t = c.currentTime;
    var sr = c.sampleRate;
    var len = Math.max(1, Math.floor(sr * dur));
    var buf = c.createBuffer(1, len, sr);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) { data[i] = Math.random() * 2 - 1; }
    var src = c.createBufferSource();
    src.buffer = buf;
    var g = c.createGain();
    var v = sfxVol() * (volMult !== undefined ? volMult : 1);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    if (bandFreq) {
      var bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = bandFreq;
      bp.Q.value = 2;
      src.connect(bp); bp.connect(g);
    } else {
      src.connect(g);
    }
    g.connect(c.destination);
    src.start(t); src.stop(t + dur + 0.012);
    src.onended = sfxEnd;
  }

  /* ---------- effects ----------
     Frequencies, durations and gains below are the shipped values and are not
     to be "improved". They are what the game sounds like. */

  function playSound(t, arg) {
    if (!initAudio()) return;
    if (!_audioResumed || audioMuted) return;
    switch (t) {
      // TOWER PLACE: rising blip sine 400→800Hz 80ms
      case 'place':
        playTone(400, 'sine', 0.08, 1.0, 800);
        break;
      // TOWER SELL: descending blip + coin clink
      case 'sell':
        playTone(800, 'sine', 0.08, 1.0, 400);
        setTimeout(function () { playTone(1200, 'sine', 0.04, 0.5); }, 60);
        break;
      // TOWER UPGRADE: two-note chime C5→E5 60ms each
      case 'upgrade':
        playTone(523.25, 'sine', 0.06, 0.9);
        setTimeout(function () { playTone(659.25, 'sine', 0.06, 0.9); }, 60);
        break;
      // ENEMY HIT: noise burst bandpass 2kHz 50ms
      case 'hit':
        playNoise(0.05, 0.7, 2000);
        break;
      case 'hit_energy':
        playNoise(0.04, 0.55, 3200);
        playTone(1800, 'sine', 0.03, 0.35);
        break;
      case 'hit_explosive':
        playNoise(0.08, 0.85, 400);
        playTone(60, 'triangle', 0.06, 0.6);
        break;
      case 'hit_sniper':
        playNoise(0.03, 0.9, 5000);
        playTone(2400, 'sine', 0.04, 0.4);
        playTone(200, 'sine', 0.05, 0.3);
        break;
      // ENEMY DEATH: varied by enemy type
      case 'death':
        playTone(120, 'sine', 0.08, 0.7);
        playNoise(0.03, 0.25);
        break;
      case 'death_elite':
        playTone(55, 'sine', 0.18, 1.2);
        playNoise(0.06, 0.5);
        setTimeout(function () { playTone(30, 'sine', 0.12, 0.7); }, 60);
        break;
      case 'death_boss':
        playTone(22, 'sine', 0.35, 1.5);
        playNoise(0.10, 0.8);
        setTimeout(function () { playTone(12, 'sine', 0.25, 1.0); }, 120);
        break;
      // WAVE START: C4-E4-G4 triangle 100ms each
      case 'wave_start':
        playTone(261.63, 'triangle', 0.10, 1.0);
        setTimeout(function () { playTone(329.63, 'triangle', 0.10, 1.0); }, 100);
        setTimeout(function () { playTone(392.00, 'triangle', 0.10, 1.0); }, 200);
        break;
      // WAVE COMPLETE: C-E-G-C arpeggio, each note shadowed by a quieter
      // longer copy 55ms behind it to fake a room
      case 'wave_complete':
        var wcN = [261.63, 329.63, 392.00, 523.25];
        wcN.forEach(function (f, idx) {
          setTimeout(function () {
            playTone(f, 'sine', 0.20, 0.9);
            setTimeout(function () { playTone(f, 'sine', 0.24, 0.28); }, 55);
          }, idx * 80);
        });
        break;
      // BOSS SPAWN: 40Hz rumble under an 8Hz tremolo, 800ms
      case 'boss':
        if (!sfxCanPlay()) break;
        sfxStart();
        var bc = aCtx, bt = bc.currentTime, bdur = 0.8;
        var bo = bc.createOscillator();
        var bg = bc.createGain();
        bo.type = 'sine'; bo.frequency.value = 40;
        var blfo = bc.createOscillator();
        var blfoG = bc.createGain();
        blfo.type = 'sine'; blfo.frequency.value = 8;
        blfoG.gain.value = sfxVol() * 0.55;
        blfo.connect(blfoG); blfoG.connect(bg.gain);
        bg.gain.setValueAtTime(sfxVol() * 1.3, bt);
        bg.gain.exponentialRampToValueAtTime(0.001, bt + bdur);
        bo.connect(bg); bg.connect(bc.destination);
        bo.start(bt); blfo.start(bt);
        bo.stop(bt + bdur + 0.01); blfo.stop(bt + bdur + 0.01);
        bo.onended = sfxEnd;
        break;
      // LIFE LOST: descending 440→220Hz 300ms
      case 'life_lost':
        playTone(440, 'sine', 0.30, 1.1, 220);
        break;
      // DAMAGE: scales with the amount lost: heavier hit is louder, lower, longer
      case 'damage':
        var dmg = arg || 1;
        var dmgScale = Math.min(1, dmg / 10); // 0..1 based on damage up to 10
        var vol = 0.7 + dmgScale * 1.6;
        var dur = 0.12 + dmgScale * 0.35;
        var freqStart = 380 - dmgScale * 280; // 380→100 Hz
        var freqEnd = 160 - dmgScale * 120;   // 160→40 Hz
        playTone(freqStart, 'sawtooth', dur, vol, freqEnd);
        if (dmgScale > 0.3) {
          playNoise(0.06 + dmgScale * 0.18, 0.25 + dmgScale * 0.9, 400 - dmgScale * 300);
        }
        if (dmgScale > 0.6) {
          setTimeout(function () {
            playTone(70, 'sine', 0.22, 0.9, 30);
          }, 80);
        }
        break;
      // GAME OVER: descending minor E4-C4-A3 200ms each, boosted
      case 'gameover':
        var goN = [329.63, 261.63, 220.00];
        goN.forEach(function (f, idx) {
          setTimeout(function () { playTone(f, 'sine', 0.20, 1.6); }, idx * 200);
        });
        break;
      // VICTORY: C-E-G-C ascending
      case 'victory':
        var vyN = [261.63, 329.63, 392.00, 523.25];
        vyN.forEach(function (f, idx) {
          setTimeout(function () { playTone(f, 'sine', 0.30, 0.9); }, idx * 100);
        });
        break;
      // SURGE: triple blip
      case 'surge':
        playTone(880, 'sine', 0.05, 1.0);
        setTimeout(function () { playTone(1100, 'sine', 0.05, 1.0); }, 50);
        setTimeout(function () { playTone(1320, 'sine', 0.18, 0.9); }, 100);
        break;
      // COMBO kill streak: rapid ascending blips, one per kill up to four
      case 'combo':
        var comboN = [523, 659, 784, 1047];
        var comboCount = Math.min(4, (arg || 2));
        for (var ci = 0; ci < comboCount; ci++) {
          setTimeout(function (i) { playTone(comboN[i], 'sine', 0.06, 0.65); }.bind(null, ci), ci * 40);
        }
        break;
      // BREACH/CORRUPTION wave start: ominous drone chord
      case 'wave_breach':
        playTone(55, 'sawtooth', 0.5, 0.35);
        playTone(82, 'sawtooth', 0.45, 0.28);
        playNoise(0.08, 0.2, 300);
        setTimeout(function () { playTone(110, 'sine', 0.3, 0.3); }, 150);
        break;
      // AMBIENT DRONE: deliberately short and detuned at random so the caller can
      // re-trigger it forever without it beating against its own previous copy
      case 'ambient_drone':
        playTone(28 + Math.random() * 8, 'sine', 0.8, 0.15);
        playTone(42 + Math.random() * 12, 'sine', 0.7, 0.10);
        break;
      // LORE EVENT: eerie pad: two sines three hertz apart, swept by a slow LFO
      // on the lowpass cutoff rather than on gain, which reads as "listening"
      // instead of "wobbling"
      case 'lore':
        if (!sfxCanPlay()) break;
        sfxStart();
        var lc = aCtx, lt = lc.currentTime, ldur = 1.5;
        var lv = sfxVol() * 0.6;
        var o1 = lc.createOscillator(), o2 = lc.createOscillator();
        o1.type = 'sine'; o2.type = 'sine';
        o1.frequency.value = 220; o2.frequency.value = 223;
        var mixG = lc.createGain();
        mixG.gain.setValueAtTime(lv, lt);
        mixG.gain.exponentialRampToValueAtTime(0.001, lt + ldur);
        o1.connect(mixG); o2.connect(mixG);
        var lp = lc.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 1800; lp.Q.value = 1;
        var lfo = lc.createOscillator();
        var lfoG = lc.createGain();
        lfo.type = 'sine'; lfo.frequency.value = 0.7;
        lfoG.gain.value = 1200;
        lfo.connect(lfoG); lfoG.connect(lp.frequency);
        mixG.connect(lp); lp.connect(lc.destination);
        o1.start(lt); o2.start(lt); lfo.start(lt);
        o1.stop(lt + ldur + 0.01); o2.stop(lt + ldur + 0.01); lfo.stop(lt + ldur + 0.01);
        o1.onended = sfxEnd;
        break;
      /* No default: an unknown name is a caller typo, not a reason to break a wave. */
    }
  }

  /* ---------- music ----------
     Thirteen pieces by one composer, fetched and pinned by
     tools/fetch-music.mjs into music/td/ and listed in music/td.json with a
     mood on each. The game asks for a mood, the player picks a track it has
     not just played, and moods crossfade rather than cut. Nothing here is
     shared with the jukebox: this set is the game's own and cannot be picked
     from a menu, because the music is meant to follow the run.

     Loudness is levelled the way the jukebox does it: td.json carries each
     track's integrated loudness and the gain brings it towards -20 LUFS, so
     a boss piece mastered hot does not arrive twice as loud as the calm one
     it replaced. */
  var TD_JSON = "/music/td.json";
  var TARGET_LUFS = -20;
  var MOOD = {
    calm: "calm", tension_early: "wave", tension_mid: "wave", tension_late: "wave",
    wave: "wave", boss: "boss", victory: "victory",
    gameover: "defeat", gameover_boss: "defeat"
  };
  var STING = { victory: 1, defeat: 1 };

  var tracks = null;           /* by mood, from td.json */
  var loading = false;
  var want = null;             /* the mood asked for while the list was loading */
  var cur = null;              /* { mood, track, audio } */
  var lastOf = {};             /* the last track played in each mood, so it rotates */
  var fadeTimer = null;

  function musicVol() {
    return audioMuted ? 0 : volLevel * 0.62;
  }

  /* a track's own level, so the set sits at one loudness */
  function gainOf(t) {
    if (!t || typeof t.lufs !== "number") { return 1; }
    return Math.min(1, Math.pow(10, (TARGET_LUFS - t.lufs) / 20));
  }

  function load(then) {
    if (tracks) { then(); return; }
    if (loading) { return; }
    loading = true;
    var x = new XMLHttpRequest();
    x.open("GET", TD_JSON, true);
    x.onload = function () {
      loading = false;
      try {
        var list = JSON.parse(x.responseText);
        tracks = {};
        for (var i = 0; i < list.length; i++) {
          var m = list[i].mood || "wave";
          (tracks[m] = tracks[m] || []).push(list[i]);
        }
        then();
      } catch (e) { tracks = null; }
    };
    x.onerror = function () { loading = false; };
    try { x.send(); } catch (e) { loading = false; }
  }

  function pickTrack(mood) {
    var pool = (tracks && tracks[mood]) || null;
    if (!pool || !pool.length) { return null; }
    if (pool.length === 1) { return pool[0]; }
    var last = lastOf[mood], t;
    do { t = pool[(Math.random() * pool.length) | 0]; } while (t === last);
    lastOf[mood] = t;
    return t;
  }

  function cancelFade() {
    if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null; }
  }

  /* twenty steps over the duration, which is smooth enough on an element
     whose volume is the only thing being moved */
  function crossfade(from, to, toPeak, secs, done) {
    cancelFade();
    var steps = 20, i = 0, fromStart = from ? from.volume : 0;
    fadeTimer = setInterval(function () {
      i++;
      var k = i / steps;
      if (from) { try { from.volume = Math.max(0, fromStart * (1 - k)); } catch (e) {} }
      if (to) { try { to.volume = Math.min(toPeak, toPeak * k); } catch (e) {} }
      if (i >= steps) {
        cancelFade();
        if (from) { try { from.pause(); } catch (e) {} }
        if (done) { done(); }
      }
    }, (secs * 1000) / steps);
  }

  function start(mood) {
    var t = pickTrack(mood);
    if (!t) { return; }
    var a;
    try { a = new Audio(t.file); } catch (e) { return; }
    a.loop = !STING[mood];
    a.volume = 0;
    a.preload = "auto";
    if (STING[mood]) {
      /* a sting hands the run back to nothing; the next state change starts
         the next piece */
      a.addEventListener("ended", function () { if (cur && cur.audio === a) { cur = null; } });
    } else {
      /* one piece per mood at a time, but a long session should not hear the
         same loop for an hour, so the track changes when it comes round */
      a.loop = false;
      a.addEventListener("ended", function () {
        if (!cur || cur.audio !== a) { return; }
        var next = pickTrack(mood);
        if (!next) { return; }
        var b = new Audio(next.file);
        b.volume = 0;
        try { b.play(); } catch (e) {}
        var peak = musicVol() * gainOf(next);
        cur = { mood: mood, track: next, audio: b };
        crossfade(a, b, peak, 1.2);
      });
    }
    var p;
    try { p = a.play(); } catch (e) {}
    if (p && p.catch) { p.catch(noop); }
    var peak = musicVol() * gainOf(t);
    var old = cur ? cur.audio : null;
    cur = { mood: mood, track: t, audio: a };
    /* the tests read this; the game does not */
    try { window.__tdcur = mood + ":" + t.id; } catch (e) {}
    crossfade(old, a, peak, old ? 1.4 : 0.9);
  }

  function playMusic(mood) {
    var m = MOOD[mood] || "calm";
    want = m;
    load(function () {
      if (want !== m) { return; }
      if (cur && cur.mood === m && !cur.audio.paused) { return; }
      start(m);
    });
  }

  function stopMusic() {
    cancelFade();
    want = null;
    if (cur) { try { cur.audio.pause(); } catch (e) {} cur = null; }
  }

  function applyMusicVol() {
    if (!cur) { return; }
    cancelFade();
    try { cur.audio.volume = musicVol() * gainOf(cur.track); } catch (e) {}
  }

  /* ---------- api ---------- */

  return {
    sfx: function (name, arg) {
      try { playSound(name, arg); } catch (e) {}
    },
    music: function (mood, opts) {
      try { playMusic(mood, opts); } catch (e) {}
    },
    stopMusic: function () {
      try { stopMusic(); } catch (e) {}
    },
    setWorld: function (n) {
      world = n | 0 || 1;
    },
    setWave: function (n) {
      wave = n | 0 || 1;
    },
    muted: function (v) {
      if (v === undefined) return audioMuted;
      audioMuted = !!v;
      savePrefs();
      /* Mute stops the music dead rather than fading it. A fade here reads as a
         bug when the user has just hit a button expecting silence. */
      applyMusicVol();
      return audioMuted;
    },
    volume: function (v) {
      if (v === undefined) return volLevel;
      volLevel = Math.max(0, Math.min(1, +v || 0));
      savePrefs();
      applyMusicVol();
      return volLevel;
    },
    unlock: function () {
      try {
        var c = initAudio();
        if (c && c.state === 'suspended') c.resume();
      } catch (e) {}
    }
  };
})();
