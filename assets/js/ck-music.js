/* The clicker's own music.

   Not the jukebox. The jukebox is a listener's player: it carries a genre
   picker, it remembers what you chose across every game that mounts it, and
   it starts on whatever it was on last. An incremental is not listened to
   like that. It is left running for an hour in a tab while somebody does
   something else, so this is a set rather than a library: eight pieces picked
   for going nowhere, played in the order tools/fetch-music.mjs pins them in,
   and started again at the top. There is no genre because there is one genre.

   The set is music/clicker.json, fetched and pinned by tools/fetch-music.mjs
   the way the tower defence's and Brine's are, and every piece in it is Kevin
   MacLeod under CC BY 4.0. The licence asks for the credit and the player
   shows it: the fullscreen form carries the title and a credit that links to
   the piece's own page, and the compact one carries both in its label.

   Two forms, one element. In fullscreen the app is the whole screen and the
   page's chrome is gone, so the player is a small strip in the tab row with
   the track, the credit, play, next and a volume. Out of fullscreen the tab
   row is a row of tabs and the page has its own furniture, so the player is
   one control: press it and the music plays.

   One <audio> element for the life of the page, never in the DOM, so going
   fullscreen does not interrupt it. Nothing starts without a gesture: a
   browser refuses play() otherwise, and a refused play arms the next click or
   key on the page and goes then. Track, position and volume live in
   localStorage under sayer:clicker-music, so shutting the tab and coming back
   picks up the same piece at the same second.

   The site's mute lives in localStorage under sayer:mute ("1" is muted) and
   the shell fires "sayer:mute" on window when it changes. This file reads the
   key and listens for the event, and never writes it.

   Loudness: clicker.json carries each file's integrated loudness and the loud
   ones are turned down to meet the quiet ones, so the slider means the same
   thing on every piece.

   In a SayerOS window none of this is built and nothing starts. A window is
   one application and a music player riding in the corner of a game is a
   second one; the desktop has the radio for that. */
(function () {
  "use strict";

  window.CK = window.CK || {};

  var KEY = "sayer:clicker-music";
  var MUTE_KEY = "sayer:mute";
  var LIST = "/music/clicker.json";
  var TARGET_LUFS = -20;
  var SAVE_EVERY = 3000;

  if (document.documentElement.classList.contains("os-frame")) {
    CK.Music = { mount: function () {}, play: function () {}, pause: function () {} };
    return;
  }

  function icon(d) {
    return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" ' +
           'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>";
  }
  var ICONS = {
    play: icon('<path d="M8 5.5v13l10-6.5z"/>'),
    pause: icon('<path d="M8.5 5.5v13M15.5 5.5v13"/>'),
    next: icon('<path d="M6 5.5v13l9-6.5z"/><path d="M18 5.5v13"/>'),
    volume: icon('<path d="M4 9.5v5h3.5l4.5 4.5v-14L7.5 9.5z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5"/>')
  };

  var tracks = [];
  var cur = null, i = 0;
  var audio = new Audio();
  audio.preload = "auto";
  audio.crossOrigin = "anonymous";
  var wantPlay = false, pendingSeek = 0, lastSave = 0;
  var root = null, playBtn = null, nextBtn = null, titleEl = null, creditEl = null, range = null;

  var state = { id: "", t: 0, playing: false, vol: 0.55 };
  (function read() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) { return; }
      var v = JSON.parse(raw);
      if (v && typeof v === "object") {
        if (typeof v.id === "string") { state.id = v.id; }
        if (typeof v.t === "number" && isFinite(v.t)) { state.t = Math.max(0, v.t); }
        if (typeof v.vol === "number" && isFinite(v.vol)) { state.vol = Math.min(1, Math.max(0, v.vol)); }
        state.playing = !!v.playing;
      }
    } catch (e) { /* a fresh start is a fine fallback */ }
  })();
  function save(now) {
    var ts = Date.now();
    if (!now && ts - lastSave < SAVE_EVERY) { return; }
    lastSave = ts;
    /* the position saved is the element's, except while a seek is pending, in
       which case the element is still at zero and the seek is the truth */
    state.t = pendingSeek || audio.currentTime || 0;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* nothing to do */ }
  }

  /* Two switches silence this, and both of them are somebody saying they do
     not want noise out of this page. The site's mute is one; the game's own
     Sound option in its Settings tab is the other, and a player who turns
     Sound off and still hears music has found a bug rather than a feature. */
  function isMuted() {
    try { if (localStorage.getItem(MUTE_KEY) === "1") { return true; } } catch (e) { /* no storage */ }
    try { if (CK.Game && CK.Game.state && CK.Game.state.opts && CK.Game.state.opts.sound === 0) { return true; } }
    catch (e) { /* the game may not be up yet */ }
    return false;
  }
  function applyMute() {
    var m = isMuted();
    if (audio.muted !== m) { audio.muted = m; }
  }
  applyMute();
  window.addEventListener("sayer:mute", applyMute);
  window.addEventListener("storage", applyMute);

  function gain(t) {
    if (!t || typeof t.lufs !== "number") { return 1; }
    return Math.min(1, Math.pow(10, (TARGET_LUFS - t.lufs) / 20));
  }
  function applyVolume() {
    try { audio.volume = state.vol * gain(cur); } catch (e) { /* iOS keeps volume to itself */ }
  }

  function showPlaying(on) {
    if (!playBtn) { return; }
    playBtn.innerHTML = on ? ICONS.pause : ICONS.play;
    root.classList.toggle("ckm-on", on);
    label();
  }
  /* one label for both forms: in fullscreen it is read off the strip, out of
     it the button is the only thing there and has to say it all */
  function label() {
    if (!playBtn) { return; }
    var what = cur ? cur.title + ", " + cur.artist + ", " + cur.licence : "the clicker's music";
    var verb = root.classList.contains("ckm-on") ? "Pause" : "Play";
    playBtn.setAttribute("aria-label", verb + " " + what);
    playBtn.title = verb + " " + what;
  }
  function showTrack() {
    if (!cur || !titleEl) { return; }
    titleEl.textContent = cur.title;
    creditEl.textContent = cur.artist + ", " + cur.licence;
    creditEl.href = cur.source;
    creditEl.title = cur.credit || "";
    label();
    if ("mediaSession" in navigator && window.MediaMetadata) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: cur.title, artist: cur.artist, album: "sayer clicker",
          artwork: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/icon-1024.png", sizes: "1024x1024", type: "image/png" }]
        });
      } catch (e) { /* not every engine takes it */ }
    }
  }

  /* Point the element at a track. Nothing plays here; play() decides that, so
     a gesture stays a gesture. */
  function load(t, seek) {
    cur = t;
    i = tracks.indexOf(t);
    state.id = t.id;
    pendingSeek = seek || 0;
    audio.src = t.file;
    applyVolume();
    showTrack();
    save(true);
  }
  function play() {
    if (!cur) { return; }
    wantPlay = true;
    var p;
    try { p = audio.play(); } catch (e) { p = null; }
    if (p && p.then) {
      p.then(function () { wantPlay = false; disarm(); showPlaying(true); }, function (err) {
        if (err && err.name === "NotAllowedError") { arm(); }
      });
    }
    state.playing = true;
    showPlaying(true);
    save(true);
  }
  function pause() {
    wantPlay = false;
    disarm();
    try { audio.pause(); } catch (e) { /* nothing to do */ }
    state.playing = false;
    showPlaying(false);
    save(true);
  }
  function next(fromEnd) {
    if (!tracks.length) { return; }
    var go = fromEnd || state.playing;
    /* wantPlay goes up before the source changes: the element fires pause when
       it drops the old track, and that must not read as a stop */
    if (go) { wantPlay = true; }
    load(tracks[(i + 1) % tracks.length], 0);
    if (go) { play(); }
  }

  /* A play() the browser refused is retried inside the next gesture, whatever
     it lands on: the click disc, a tab, a key. Every listener goes once it has
     worked. */
  var armed = false;
  var GESTURES = ["pointerup", "touchend", "keydown", "click"];
  function onGesture() {
    if (!wantPlay || !cur) { disarm(); return; }
    var p;
    try { p = audio.play(); } catch (e) { p = null; }
    if (p && p.then) { p.then(function () { wantPlay = false; disarm(); showPlaying(true); }, function () { /* keep waiting */ }); }
  }
  function arm() {
    if (armed) { return; }
    armed = true;
    for (var g = 0; g < GESTURES.length; g++) { document.addEventListener(GESTURES[g], onGesture, true); }
  }
  function disarm() {
    if (!armed) { return; }
    armed = false;
    for (var g = 0; g < GESTURES.length; g++) { document.removeEventListener(GESTURES[g], onGesture, true); }
  }

  audio.addEventListener("loadedmetadata", function () {
    if (pendingSeek > 0 && pendingSeek < (audio.duration || 0) - 1) {
      try { audio.currentTime = pendingSeek; } catch (e) { /* some engines refuse */ }
    }
    pendingSeek = 0;
  });
  audio.addEventListener("ended", function () { next(true); });
  /* the game's Sound option is a checkbox in its own settings pane with no
     event of its own, so it is read on the element's own clock rather than
     hooked; four times a second is free and always right */
  audio.addEventListener("timeupdate", function () { applyMute(); save(false); });
  audio.addEventListener("play", function () { showPlaying(true); });
  audio.addEventListener("pause", function () { if (!wantPlay) { showPlaying(false); } });
  /* a file that will not load is not a reason to sit in silence for an hour */
  audio.addEventListener("error", function () { if (tracks.length > 1) { next(state.playing); } });

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (html !== undefined) { e.innerHTML = html; }
    return e;
  }

  function build(host) {
    root = el("div", "ckm");
    playBtn = el("button", "ckm-b ckm-play", ICONS.play);
    playBtn.type = "button";
    playBtn.addEventListener("click", function () { state.playing ? pause() : play(); });

    var full = el("div", "ckm-full");
    titleEl = el("b", "ckm-title", "");
    creditEl = document.createElement("a");
    creditEl.className = "ckm-credit";
    creditEl.target = "_blank";
    creditEl.rel = "noopener";
    var now = el("span", "ckm-now");
    now.appendChild(titleEl); now.appendChild(creditEl);

    nextBtn = el("button", "ckm-b", ICONS.next);
    nextBtn.type = "button";
    nextBtn.title = "Next track";
    nextBtn.setAttribute("aria-label", "Next track");
    nextBtn.addEventListener("click", function () { next(false); });

    var vol = el("label", "ckm-vol", ICONS.volume);
    range = el("input", "ckm-range");
    range.type = "range"; range.min = "0"; range.max = "1"; range.step = "0.02";
    range.value = String(state.vol);
    range.setAttribute("aria-label", "Music volume");
    range.addEventListener("input", function () {
      state.vol = +range.value;
      applyVolume();
      save(true);
    });
    vol.appendChild(range);

    full.appendChild(now); full.appendChild(nextBtn); full.appendChild(vol);
    root.appendChild(playBtn); root.appendChild(full);
    /* before the fullscreen control, which stays at the end of the row where
       it cannot scroll off */
    var fsBtn = host.querySelector(".ck-tab-fs");
    if (fsBtn) { host.insertBefore(root, fsBtn); } else { host.appendChild(root); }
    label();
  }

  function mount(host) {
    if (!host || root) { return; }
    build(host);
    fetch(LIST, { cache: "force-cache" }).then(function (r) {
      if (!r.ok) { throw new Error(r.status); }
      return r.json();
    }).then(function (list) {
      if (!Array.isArray(list) || !list.length) { throw new Error("empty"); }
      tracks = list;
      var start = 0;
      for (var k = 0; k < tracks.length; k++) { if (tracks[k].id === state.id) { start = k; break; } }
      load(tracks[start], state.id === tracks[start].id ? state.t : 0);
      /* it was playing when the tab shut, so it wants to play again; the
         browser will refuse until a gesture and arm() waits for one */
      if (state.playing) { play(); }
    }).catch(function () {
      root.classList.add("ckm-off");
      playBtn.disabled = true;
      playBtn.title = "The music is not here";
      playBtn.setAttribute("aria-label", "The music is not here");
      if (titleEl) { titleEl.textContent = "The music is not here"; }
    });
  }

  CK.Music = { mount: mount, play: play, pause: pause, next: next,
               track: function () { return cur; }, playing: function () { return state.playing; },
               /* the element is never in the DOM, so a test has no other way
                  to ask whether the two mutes actually reached it */
               muted: function () { return audio.muted; },
               volume: function () { return audio.volume; } };
})();
