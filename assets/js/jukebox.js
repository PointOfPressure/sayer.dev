/* The jukebox: one player for every board game, incremental and tower
   defence, playing the open-licensed tracks tools/fetch-music.mjs pins.

   A page mounts it with <div class="jukebox" data-jukebox="jazz"></div>, this
   script; its styles live in site.css. The attribute is the genre a first
   visitor hears; after that the player remembers what was chosen. Genre,
   track, position and volume live in localStorage under sayer:jukebox, so a
   game page that carries the player picks up where the last one left off:
   same track, same second. Browsers do not allow that to start on its own,
   so a track that was playing waits for the first click or key on the new
   page and resumes inside that gesture. Nothing starts without one.

   One <audio> element for the life of the page, never in the DOM. iOS only
   lets an element play once a gesture has started it, and after that the
   same element may change track and carry on by itself, which is what the
   end of a track needs. A game going fullscreen does not touch it.

   The site's mute lives in localStorage under sayer:mute ("1" is muted) and
   the shell fires a "sayer:mute" event on window when it changes. This file
   reads the key and listens for the event, and never writes the key.

   Loudness: the chiptunes are mastered 10 dB louder than the string
   quartet. tracks.json carries each file's integrated loudness, and the loud
   ones are turned down to meet TARGET_LUFS rather than the quiet ones being
   pushed up, so the slider means the same thing on every track. */
(function () {
  "use strict";

  var KEY = "sayer:jukebox";
  var MUTE_KEY = "sayer:mute";
  var LIST = "/music/tracks.json";
  var TARGET_LUFS = -20;
  var SAVE_EVERY = 3000;

  var host = document.querySelector("[data-jukebox]");
  if (!host) { return; }
  /* Not inside SayerOS. A window is one application, and a music player
     riding along in the corner of a board game is a second one; the OS has
     the radio for that, opened like any other app. The player is not built
     and nothing it would have resumed starts, so a page that asks it to play
     is asking nothing. Outside a window this changes nothing. */
  if (document.documentElement.classList.contains("os-frame")) {
    host.remove();
    window.Jukebox = { play: function () {}, pause: function () {}, genre: function () {} };
    return;
  }

  /* ---------- icons: 24 grid, 1.5px stroke, the site's line weight ---------- */
  function icon(d) {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" ' +
           'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>";
  }
  var ICONS = {
    play: icon('<path d="M8 5.5v13l10-6.5z"/>'),
    pause: icon('<path d="M8.5 5.5v13M15.5 5.5v13"/>'),
    next: icon('<path d="M6 5.5v13l9-6.5z"/><path d="M18 5.5v13"/>'),
    volume: icon('<path d="M4 9.5v5h3.5l4.5 4.5v-14L7.5 9.5z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5"/>'),
    prev: icon('<path d="M18 5.5v13l-9-6.5z"/><path d="M6 5.5v13"/>'),
    note: icon('<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>'),
    close: icon('<path d="M6 9l6 6 6-6"/>')
  };

  /* ---------- state ---------- */
  var state = { genre: "", id: "", pos: 0, vol: 0.7, playing: false };
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) {
      var s = JSON.parse(raw);
      if (s && typeof s === "object") {
        if (typeof s.genre === "string") { state.genre = s.genre; }
        if (typeof s.id === "string") { state.id = s.id; }
        if (typeof s.pos === "number" && s.pos >= 0) { state.pos = s.pos; }
        if (typeof s.vol === "number") { state.vol = Math.max(0, Math.min(1, s.vol)); }
        state.playing = !!s.playing;
      }
    }
  } catch (e) { /* private mode or a full store: the defaults are fine */ }

  var pendingSeek = 0;    /* seconds to jump to once the file's metadata is in */
  var lastSave = 0;
  function save(force) {
    var now = Date.now();
    if (!force && now - lastSave < SAVE_EVERY) { return; }
    lastSave = now;
    /* a seek that has not landed yet (metadata still to come, or iOS waiting
       for its gesture) is still the position, not the element's zero */
    if (pendingSeek > 0) { state.pos = pendingSeek; }
    else if (audio && !isNaN(audio.currentTime)) { state.pos = audio.currentTime; }
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* nothing to do */ }
  }

  function isMuted() {
    try { return localStorage.getItem(MUTE_KEY) === "1"; } catch (e) { return false; }
  }

  /* ---------- the element ---------- */
  var audio = null;
  try { audio = new Audio(); } catch (e) { audio = null; }
  if (!audio) { return; }
  audio.preload = "metadata";
  audio.muted = isMuted();

  var tracks = [];        /* the whole array, as fetched */
  var genres = [];        /* [{id, name, tracks}] in first-seen order */
  var cur = null;         /* the track playing or ready */
  var errors = 0;         /* files that failed in a row; stops a dead tree looping */
  var wantPlay = false;   /* a play that the browser refused, waiting for a gesture */

  /* ---------- the pill ---------- */
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (html) { e.innerHTML = html; }
    return e;
  }

  /* ---------- the radio ----------
     It floats in the bottom left corner of the page, the way the radio on
     the old sayer.neocities.org did, rather than sitting in the page as a
     bar. Closed it is a small capsule: a note, or level bars while it plays,
     and the name of the track. Open it is a panel above that: what is
     playing, a seek bar, previous, play and next, the volume, the stations
     and the station's tracks. */
  host.classList.add("jukebox");
  document.body.appendChild(host);
  var fab = el("button", "jb-fab");
  fab.type = "button"; fab.setAttribute("aria-expanded", "false"); fab.setAttribute("aria-label", "Radio");
  fab.innerHTML = '<span class="jb-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
    '<span class="jb-note">' + ICONS.note + '</span><span class="jb-fab-t"></span>';
  var fabT = fab.querySelector(".jb-fab-t");
  var panel = el("div", "jb-panel");
  panel.hidden = true;
  var playBtn = el("button", "jb-btn jb-play", ICONS.play);
  playBtn.type = "button"; playBtn.setAttribute("aria-label", "Play"); playBtn.disabled = true;
  var nextBtn = el("button", "jb-btn jb-next", ICONS.next);
  nextBtn.type = "button"; nextBtn.setAttribute("aria-label", "Next track"); nextBtn.disabled = true;
  var prevBtn = el("button", "jb-btn jb-prev", ICONS.prev);
  prevBtn.type = "button"; prevBtn.setAttribute("aria-label", "Previous track"); prevBtn.disabled = true;
  var shut = el("button", "jb-btn jb-shut", ICONS.close);
  shut.type = "button"; shut.setAttribute("aria-label", "Close the radio");
  /* the select is kept as the model of the station, never shown: the chips
     below are its face */
  var sel = el("select", "jb-genre");
  sel.setAttribute("aria-label", "Station"); sel.disabled = true; sel.hidden = true;
  var now = el("div", "jb-now");
  var title = el("span", "jb-title", "Loading the list");
  var line = el("span", "jb-line");
  var credit = el("a", "jb-credit");
  var time = el("span", "jb-time");
  line.appendChild(credit);
  now.appendChild(title); now.appendChild(line);
  var seek = el("input", "jb-seek");
  seek.type = "range"; seek.min = "0"; seek.max = "1000"; seek.step = "1"; seek.value = "0";
  seek.setAttribute("aria-label", "Position");
  var vol = el("label", "jb-vol", ICONS.volume);
  var range = el("input", "jb-range");
  range.type = "range"; range.min = "0"; range.max = "1"; range.step = "0.02";
  range.value = String(state.vol); range.setAttribute("aria-label", "Volume");
  vol.appendChild(range);
  var top = el("div", "jb-top"); top.appendChild(now); top.appendChild(shut);
  var row = el("div", "jb-row");
  row.appendChild(prevBtn); row.appendChild(playBtn); row.appendChild(nextBtn); row.appendChild(time); row.appendChild(vol);
  var stations = el("div", "jb-stations");
  var list = el("ol", "jb-list");
  panel.appendChild(top); panel.appendChild(seek); panel.appendChild(row);
  panel.appendChild(stations); panel.appendChild(list); panel.appendChild(sel);
  host.textContent = "";
  host.appendChild(panel);
  host.appendChild(fab);

  function openPanel(on) {
    fab.setAttribute("aria-expanded", on ? "true" : "false");
    host.classList.toggle("jb-open", on);
    if (on) { panel.classList.remove("out"); panel.hidden = false; drawList(); return; }
    if (panel.hidden) { return; }
    panel.classList.add("out");
    setTimeout(function () { if (fab.getAttribute("aria-expanded") === "false") { panel.hidden = true; } panel.classList.remove("out"); }, 180);
  }
  fab.addEventListener("click", function (e) { e.stopPropagation(); openPanel(panel.hidden || panel.classList.contains("out")); });
  shut.addEventListener("click", function () { openPanel(false); });
  document.addEventListener("click", function (e) { if (!panel.hidden && !host.contains(e.target)) { openPanel(false); } });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) { openPanel(false); } });

  function drawStations() {
    stations.textContent = "";
    genres.forEach(function (g) {
      var b = el("button", "jb-st" + (g.id === state.genre ? " on" : ""));
      b.type = "button"; b.textContent = g.name;
      b.addEventListener("click", function () { if (g.id !== state.genre) { sel.value = g.id; setGenre(g.id); } });
      stations.appendChild(b);
    });
  }
  function drawList() {
    if (panel.hidden && !host.classList.contains("jb-open")) { return; }
    var g = genreOf(state.genre);
    list.textContent = "";
    if (!g) { return; }
    g.tracks.forEach(function (t) {
      var li = el("li"), b = el("button", "jb-tr" + (cur && t.id === cur.id ? " on" : ""));
      b.type = "button";
      b.innerHTML = '<span class="jb-tr-t"></span><span class="jb-tr-a"></span><span class="jb-tr-l"></span>';
      b.children[0].textContent = t.title; b.children[1].textContent = t.artist;
      b.children[2].textContent = mmss(t.seconds);
      b.addEventListener("click", function () { wantPlay = true; load(t, 0); play(); });
      li.appendChild(b); list.appendChild(li);
    });
    var on = list.querySelector(".on");
    if (on) { on.scrollIntoView({ block: "nearest" }); }
  }

  function mmss(s) {
    s = Math.max(0, Math.round(s || 0));
    return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
  }

  function gain(t) {
    if (!t || typeof t.lufs !== "number") { return 1; }
    return Math.min(1, Math.pow(10, (TARGET_LUFS - t.lufs) / 20));
  }

  function applyVolume() {
    try { audio.volume = state.vol * gain(cur); } catch (e) { /* iOS keeps volume to itself */ }
  }

  function showPlaying(on) {
    playBtn.innerHTML = on ? ICONS.pause : ICONS.play;
    playBtn.setAttribute("aria-label", on ? "Pause" : "Play");
    host.classList.toggle("jb-on", on);
  }

  function showTrack() {
    if (!cur) { return; }
    title.textContent = cur.title;
    fabT.textContent = cur.title;
    drawList();
    var chips = stations.children;
    for (var c = 0; c < chips.length; c++) { chips[c].classList.toggle("on", genres[c] && genres[c].id === cur.genre); }
    credit.textContent = cur.artist + ", " + cur.licence;
    credit.href = "/jukebox/#" + cur.id;
    credit.title = cur.credit || "";
    time.textContent = mmss(audio.currentTime) + " / " + mmss(cur.seconds || audio.duration);
    if (!seeking) { seek.value = "0"; }
    if ("mediaSession" in navigator && window.MediaMetadata) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({ title: cur.title, artist: cur.artist, album: "sayer jukebox",
          artwork: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/icon-1024.png", sizes: "1024x1024", type: "image/png" }] });
      } catch (e) { /* not every engine takes it */ }
    }
  }

  function genreOf(id) {
    for (var i = 0; i < genres.length; i++) { if (genres[i].id === id) { return genres[i]; } }
    return null;
  }

  function trackIndex(g, id) {
    for (var i = 0; i < g.tracks.length; i++) { if (g.tracks[i].id === id) { return i; } }
    return -1;
  }

  /* Point the element at a track. seek is where in it to start. Nothing plays
     here; play() decides that, so a gesture stays a gesture. */
  function load(t, seek) {
    cur = t;
    state.id = t.id;
    state.genre = t.genre;
    /* a fresh start skips a recording's silent opening (lead, from the list) */
    pendingSeek = seek || t.lead || 0;
    audio.src = t.file;
    applyVolume();
    showTrack();
    if (sel.value !== t.genre) { sel.value = t.genre; }
    save(true);
  }

  function play() {
    if (!cur) { return; }
    wantPlay = true;
    var p;
    try { p = audio.play(); } catch (e) { p = null; }
    if (p && p.then) {
      p.then(function () { wantPlay = false; disarm(); showPlaying(true); }, function (err) {
        /* refused for want of a gesture: wait for one. Anything else (a file
           that will not load, a load cut short by the next track) is the
           element's error event's business. */
        if (err && err.name === "NotAllowedError") { arm(); }
      });
    }
    state.playing = true;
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
    var g = genreOf(state.genre);
    if (!g || !g.tracks.length) { return; }
    var i = trackIndex(g, cur ? cur.id : "");
    /* wantPlay goes up before the source changes: the element fires pause
       when it drops the old track, and that must not read as a stop */
    var go = fromEnd || state.playing;
    if (go) { wantPlay = true; }
    load(g.tracks[(i + 1) % g.tracks.length], 0);
    if (go) { play(); }
  }

  function setGenre(id) {
    var g = genreOf(id);
    if (!g || !g.tracks.length) { return; }
    var i = Math.floor(Math.random() * g.tracks.length);
    wantPlay = true;
    load(g.tracks[i], 0);
    play();
  }

  /* A play() the browser refused (no gesture yet on this page) is retried
     inside the next one, whatever it lands on: a game's canvas, a button, a
     key. Every listener goes once it has worked. */
  var armed = false;
  var GESTURES = ["pointerup", "touchend", "keydown", "click"];
  function onGesture() {
    if (!wantPlay || !cur) { disarm(); return; }
    var p;
    try { p = audio.play(); } catch (e) { p = null; }
    if (p && p.then) { p.then(function () { wantPlay = false; disarm(); }, function () { /* still not allowed, keep waiting */ }); }
  }
  function arm() {
    if (armed) { return; }
    armed = true;
    for (var i = 0; i < GESTURES.length; i++) { document.addEventListener(GESTURES[i], onGesture, true); }
  }
  function disarm() {
    if (!armed) { return; }
    armed = false;
    for (var i = 0; i < GESTURES.length; i++) { document.removeEventListener(GESTURES[i], onGesture, true); }
  }

  /* ---------- element events ---------- */
  audio.addEventListener("loadedmetadata", function () {
    if (pendingSeek > 0 && isFinite(audio.duration) && pendingSeek < audio.duration - 2) {
      try { audio.currentTime = pendingSeek; } catch (e) { /* not seekable yet */ }
    }
    pendingSeek = 0;
    showTrack();
  });
  audio.addEventListener("timeupdate", function () {
    if (cur) { time.textContent = mmss(audio.currentTime) + " / " + mmss(cur.seconds || audio.duration); }
    var dur = audio.duration || (cur && cur.seconds) || 0;
    if (!seeking && dur) { seek.value = String(Math.round(audio.currentTime / dur * 1000)); }
    if (!audio.paused) { save(false); }
  });
  audio.addEventListener("ended", function () { errors = 0; next(true); });
  audio.addEventListener("playing", function () { errors = 0; showPlaying(true); });
  audio.addEventListener("pause", function () {
    /* the element pauses itself when the OS takes the output (a call, the
       lock screen); the button follows it, the saved intent does not */
    if (!wantPlay) { showPlaying(false); }
  });
  audio.addEventListener("error", function () {
    errors++;
    if (errors > (genreOf(state.genre) || { tracks: [] }).tracks.length) {
      title.textContent = "The music could not be loaded";
      credit.textContent = ""; time.textContent = "";
      pause();
      return;
    }
    if (state.playing) { next(true); }
  });

  /* ---------- controls ---------- */
  playBtn.addEventListener("click", function () { if (state.playing && !audio.paused) { pause(); } else { play(); } });
  nextBtn.addEventListener("click", function () { next(false); });
  /* back to the start of this one, or the one before if it has only just begun */
  function prev() {
    var g = genreOf(state.genre);
    if (!g || !g.tracks.length) { return; }
    if (audio.currentTime > 3) { try { audio.currentTime = 0; } catch (e) {} return; }
    var i = trackIndex(g, cur ? cur.id : ""), go = state.playing;
    if (go) { wantPlay = true; }
    load(g.tracks[(i - 1 + g.tracks.length) % g.tracks.length], 0);
    if (go) { play(); }
  }
  prevBtn.addEventListener("click", prev);
  var seeking = false;
  seek.addEventListener("input", function () {
    seeking = true;
    var dur = audio.duration || (cur && cur.seconds) || 0;
    if (dur) { try { audio.currentTime = parseFloat(seek.value) / 1000 * dur; } catch (e) {} }
  });
  seek.addEventListener("change", function () { seeking = false; save(true); });
  sel.addEventListener("change", function () { setGenre(sel.value); });
  range.addEventListener("input", function () {
    state.vol = parseFloat(range.value) || 0;
    applyVolume();
    save(false);
  });
  range.addEventListener("change", function () { save(true); });

  /* the site's mute: read the key, never write it */
  function applyMute() { audio.muted = isMuted(); }
  window.addEventListener("sayer:mute", applyMute);
  window.addEventListener("storage", function (e) { if (!e.key || e.key === MUTE_KEY) { applyMute(); } });

  window.addEventListener("pagehide", function () { save(true); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") { save(true); } });

  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.setActionHandler("play", play);
      navigator.mediaSession.setActionHandler("pause", pause);
      navigator.mediaSession.setActionHandler("nexttrack", function () { next(false); });
      navigator.mediaSession.setActionHandler("previoustrack", prev);
    } catch (e) { /* an engine without the actions */ }
  }

  /* ---------- the list ---------- */
  function ready(list) {
    tracks = list;
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (!seen[t.genre]) {
        seen[t.genre] = { id: t.genre, name: t.genreName || t.genre, tracks: [] };
        genres.push(seen[t.genre]);
      }
      seen[t.genre].tracks.push(t);
    }
    if (!genres.length) { title.textContent = "No tracks"; return; }

    sel.textContent = "";
    for (var j = 0; j < genres.length; j++) {
      var o = document.createElement("option");
      o.value = genres[j].id; o.textContent = genres[j].name;
      sel.appendChild(o);
    }

    /* what the visitor last chose, else what the page suggests, else the
       first genre; the saved track if it is still in that genre, else one
       at random so the same piece does not open every first visit */
    var g = genreOf(state.genre) || genreOf(host.getAttribute("data-jukebox")) || genres[0];
    var i0 = trackIndex(g, state.id);
    var seek = 0;
    if (i0 < 0) { i0 = Math.floor(Math.random() * g.tracks.length); } else { seek = state.pos; }
    var resume = state.playing;
    load(g.tracks[i0], seek);
    playBtn.disabled = false; nextBtn.disabled = false; prevBtn.disabled = false; sel.disabled = false;
    drawStations();
    if (resume) { play(); } else { showPlaying(false); }

    if (window.JukeboxCredits) { window.JukeboxCredits(genres, jumpTo); }
  }

  /* the credits page calls this from its list: pick a track by id and play it */
  function jumpTo(id) {
    for (var i = 0; i < tracks.length; i++) {
      if (tracks[i].id === id) { wantPlay = true; load(tracks[i], 0); play(); return; }
    }
  }

  fetch(LIST, { credentials: "same-origin" })
    .then(function (r) { if (!r.ok) { throw new Error(String(r.status)); } return r.json(); })
    .then(function (list) { if (!Array.isArray(list)) { throw new Error("not a list"); } ready(list); })
    .catch(function () {
      title.textContent = "The music is not here";
      credit.textContent = ""; time.textContent = "";
    });

  window.Jukebox = { play: play, pause: pause, next: function () { next(false); }, genre: setGenre, jump: jumpTo, audio: audio };
})();
