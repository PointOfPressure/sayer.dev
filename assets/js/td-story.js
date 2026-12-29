/* td-story: the noom / pressure cutscenes, lifted out of the old noom-td.html.

   The writing is the asset here, not the code. Every line below is a verbatim
   copy of the original script block; nothing was rewritten, retimed or tidied,
   including its typos. If a line reads oddly, that is the author's voice.

   What did change is the presentation. The original was a green-phosphor
   terminal: Courier, scanlines, a "// SPEAKER" prefix. This is the same scenes
   on the v2 material: portraits over a dark scrim, one glass plate, the site's
   own type. The only colour is the speaker's name, because which of the six is
   talking is content, not decoration.

   The lit-speaker / dimmed-listener mechanic is kept from the original. It is
   the thing that makes a four-portrait row read as a conversation rather than a
   cast list.

   The reveal is driven by setTimeout, not a CSS animation. prefers-reduced-motion
   is on for the person who owns this game, and the site's global reduce rule
   clamps every animation to 0.01ms, so a CSS typewriter would not exist for
   them. Under reduce the reveal speeds up instead of vanishing.

   No dependency on the game: this module builds its own DOM on first play and
   removes it on the way out, so it can be dropped into any page. */
window.TDStory = (function () {
  "use strict";

  /* ---------- cast ----------
     colour is the character's, from the original setPortrait(). `img` null means
     the speaker has no body to show. The Observer is a voice, and the two W4
     lines belong to towers, not people. */
  var CAST = {
    noom:           { name: 'NOOMLEX',       colour: '#bbffd2', img: 'noom.webp' },
    pyrenad:        { name: 'PYRENAD',       colour: '#ff9933', img: 'pyrenad.webp' },
    guythatexists:  { name: 'GUYTHATEXISTS', colour: '#66ddcc', img: 'guythatexists.webp' },
    pressure:       { name: 'PRESSURE',      colour: '#ff7755', img: 'pressure.webp' },
    /* The First is a fallen Noomlex, so it gets the corrupted portrait. The
       original had no fifth slot and made it borrow Pressure's face, which read
       as Pressure talking about itself in the third person. */
    first:          { name: 'THE FIRST',     colour: '#ddaa88', img: 'corrupted-noom.jpg' },
    observer:       { name: 'THE OBSERVER',  colour: '#ffffff', img: null },
    void_lens:      { name: 'VOID LENS',     colour: '#9966dd', img: null },
    reality_anchor: { name: 'REALITY ANCHOR', colour: '#ddddff', img: null }
  };

  /* Left-to-right order of the portrait row, matching the original layout. */
  var CAST_ORDER = ['noom', 'pyrenad', 'guythatexists', 'pressure', 'first'];

  var IMG_BASE = '/assets/img/td/';

  /* ---------- scene resolution ---------- */

  /* ---------- where the scenes sit in the campaign ----------
     The original hung its dialogue off wave numbers in a 35-wave world, which
     meant nine beats spread across a board the player had already solved by
     wave twelve. The campaign is now twelve authored levels, so the plan below
     hangs each scene off a level and a slot: `pre` plays before the first wave
     of a level, `post` after its boss dies, and a number plays before that
     wave inside the level. Every scene written for the game has a home; none
     of them fires twice. */
  var SCENE_PLAN = {
    l1:  { pre: 'intro',        4: 'wave5' },
    l2:  { pre: 'pyrenad_intro', 6: 'wave10' },
    l3:  { pre: 'wave15',        4: 'wave20', 8: 'wave25', 11: 'wave30', 12: 'wave35',
           post: 'victory' },

    l4:  { pre: 'w2_intro',      5: 'w2_wave5' },
    l5:  { pre: 'w2_wave10',     6: 'w2_wave15' },
    l6:  { pre: 'w2_wave20',     4: 'w2_wave25', 8: 'w2_wave30', 12: 'w2_wave35',
           post: 'w2_victory' },

    l7:  { pre: 'w3_intro',      5: 'w3_wave5' },
    l8:  { pre: 'w3_wave10',     6: 'w3_wave15' },
    l9:  { pre: 'w3_wave20',     4: 'w3_wave25', 8: 'w3_wave30', 12: 'w3_wave35',
           post: 'w3_victory' },

    l10: { pre: 'w4_intro',      5: 'w4_wave5' },
    l11: { pre: 'w4_wave10',     6: 'w4_wave15' },
    l12: { pre: 'w4_wave20',     4: 'w4_wave25', 8: 'w4_wave30', 12: 'w4_wave35',
           post: 'w4_victory' }
  };

  /* First-encounter one-liners. phantom and ghost are mapped in the original but
     were never written, so they resolve to nothing and the caller gets null,
     which is why enemyIntro checks the scene exists rather than trusting the map. */
  var ENEMY_SCENES = {
    scout: 'scout', shielded: 'shielded', regen: 'regen', splitter: 'splitter',
    void: 'void', hive: 'hive', phantom: 'w2_phantom', ghost: 'w2_ghost'
  };

  var AUDIO_PREF_KEY = 'sayer:noomtd:audio';   /* owned by td-audio.js: read only, never written */

  /* ---------- state ---------- */
  var mountEl = null;              /* null means document.body, resolved late so mount() can be called before body exists */
  var root = null, boxEl = null, textEl = null, speakerEl = null, castEl = null;
  var faces = {};                  /* speaker key -> { wrap, img, name } for the current scene */

  /* When the host page can render them, the speakers are 3D discs in the game
     scene rather than a row of flat portraits: the same lit-speaker mechanic,
     moved into the world the player is already looking at. The DOM row stays
     as the fallback for any page that has no renderer. */
  var use3D = false, sceneCast = [];

  var script = [], idx = 0, done = null, isActive = false;
  var preRoll = false;             /* true while the "press space" gate is up */
  var ttTimer = null, ttPos = 0, liveTxt = null, caretEl = null;
  var speaker = 'noom';
  var muted = false;

  /* ---------- helpers ---------- */

  function reduced() {
    /* read live rather than cached: the OS setting can change mid-session */
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function coarse() {
    return !!(window.matchMedia && window.matchMedia('(hover: none)').matches);
  }

  /* rgba from a #rrggbb literal. The lit-portrait tint needs the character
     colour at low alpha, and there is no CSS-only way to do that on a border
     without color-mix, which is newer than this file needs to be. */
  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function readMuted() {
    try {
      var raw = localStorage.getItem(AUDIO_PREF_KEY);
      if (!raw) return false;
      var saved = JSON.parse(raw);
      return !!(saved && saved.muted === true);
    } catch (e) { return false; }   /* private mode, bad JSON: audio is not worth throwing over */
  }

  /* ---------- voice ----------
     A synthesised blip per character, ported from the original playVoice: one
     short oscillator per typed glyph, pitch nudged by the character code so a
     line has texture instead of a flat beep. No files, so it costs nothing to
     ship and cannot 404. */
  var actx = null, actxDead = false;

  function voice(who, ch) {
    if (muted || actxDead) return;
    if (!actx) {
      var Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) { actxDead = true; return; }        /* no Web Audio: silent, not broken */
      try { actx = new Ctor(); } catch (e) { actxDead = true; return; }
    }
    if (actx.state === 'suspended') { try { actx.resume(); } catch (e) {} }

    var code = ch.charCodeAt(0);
    var o, g, type, freq, gain, dur;
    if (who === 'noom')                { type = 'triangle'; freq = 620 + (code % 12) * 18; gain = 0.04;  dur = 0.07; }
    else if (who === 'pyrenad')        { type = 'sine';     freq = 840 + (code % 14) * 22; gain = 0.05;  dur = 0.05; }
    else if (who === 'guythatexists')  { type = 'square';   freq = 340 + (code % 13) * 17; gain = 0.035; dur = 0.06; }
    /* everyone else (Pressure, The First, the Observer, the W4 towers) takes
       the low sawtooth. That is the original's behaviour and it happens to suit
       the machines as much as it suits Pressure. */
    else                               { type = 'sawtooth'; freq = 180 + (code % 10) * 14; gain = 0.045; dur = 0.065; }

    try {
      o = actx.createOscillator();
      g = actx.createGain();
      o.connect(g); g.connect(actx.destination);
      o.type = type;
      o.frequency.value = freq;
      g.gain.value = gain;
      g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + dur);
      /* disconnect on the way out: a long line is ~150 of these and leaving them
         attached is what makes weak hardware crackle by the end of a scene */
      o.onended = function () { try { o.disconnect(); g.disconnect(); } catch (e) {} };
      o.start();
      o.stop(actx.currentTime + dur);
    } catch (e) { actxDead = true; }
  }

  /* ---------- styles ----------
     Injected once and left in place. Adding and removing a stylesheet around
     every scene costs a full style recalc for no benefit; the DOM is what gets
     torn down. */
  var CSS = [
    '.tds-root{position:absolute;inset:0;z-index:40;pointer-events:none;',
      'font-family:-apple-system,BlinkMacSystemFont,ui-sans-serif,"SF Pro Text","Segoe UI",Inter,Roboto,system-ui,sans-serif;',
      'letter-spacing:-0.012em;-webkit-font-smoothing:antialiased;}',

    /* The scrim is a plain gradient, no backdrop-filter: the playfield behind it
       is a live WebGL canvas and blurring 60% of it every frame is the one thing
       that would make this overlay cost real milliseconds on integrated
       graphics. The blur is spent where it reads: on the two glass bands. */
    '.tds-scrim{position:absolute;left:0;right:0;bottom:0;height:68%;',
      'background:linear-gradient(to top,rgba(0,0,0,0.94) 0%,rgba(0,0,0,0.72) 34%,rgba(0,0,0,0.34) 62%,rgba(0,0,0,0) 100%);}',

    '.tds-cast{position:absolute;left:0;right:0;bottom:calc(var(--tds-box,168px) + 28px);',
      'display:flex;justify-content:center;align-items:flex-end;gap:clamp(8px,2.2vw,20px);padding:0 14px;}',
    '.tds-face{display:flex;flex-direction:column;align-items:center;',
      'transition:opacity .28s cubic-bezier(.32,.72,.24,1),transform .28s cubic-bezier(.32,.72,.24,1),filter .28s cubic-bezier(.32,.72,.24,1);}',
    '.tds-portrait{width:clamp(58px,10.5vw,104px);height:clamp(58px,10.5vw,104px);display:block;',
      'object-fit:cover;object-position:center top;border-radius:16px;',
      'border:1px solid rgba(255,255,255,0.09);box-shadow:0 10px 40px rgba(0,0,0,0.65),inset 0 1px 0 rgba(255,255,255,0.14);',
      'transition:border-color .28s,box-shadow .28s;}',
    '.tds-face-name{margin-top:7px;font-size:10px;font-weight:600;letter-spacing:0.1em;color:#6e6e73;',
      'text-transform:uppercase;white-space:nowrap;transition:color .28s;}',
    /* the mechanic worth keeping: whoever is talking is lit, everyone else drops
       back and desaturates so the eye never has to hunt for the speaker */
    '.tds-face.is-dim{opacity:0.26;filter:grayscale(0.9) brightness(0.55);}',
    '.tds-face.is-lit{opacity:1;transform:translateY(-5px) scale(1.04);}',
    '.tds-face.is-lit .tds-face-name{color:#a1a1a6;}',

    /* the one glass plate. Flat fill, one hairline, one lit top edge: the site
       material, darkened enough to stay readable over a bright playfield. */
    '.tds-box{position:absolute;left:14px;right:14px;bottom:14px;pointer-events:auto;cursor:pointer;',
      'padding:20px 22px 34px;border-radius:26px;background-color:rgba(6,6,8,0.66);',
      'backdrop-filter:blur(24px) saturate(165%);-webkit-backdrop-filter:blur(24px) saturate(165%);',
      'border:1px solid rgba(255,255,255,0.09);',
      'box-shadow:0 10px 40px rgba(0,0,0,0.65),inset 0 1px 0 rgba(255,255,255,0.14);}',
    /* on a wide screen a full-bleed bar reads as chrome; a centred plate reads as
       a card floating over the game, which is the whole point of the restyle */
    '@media (min-width:820px){.tds-box{left:50%;right:auto;width:min(100% - 28px,880px);transform:translateX(-50%);}}',

    '.tds-speaker{font-size:11.5px;font-weight:640;letter-spacing:0.13em;text-transform:uppercase;',
      'margin:0 0 10px;min-height:14px;padding-right:92px;}',   /* clears the skip button */
    /* a speaker can run six lines without stopping, and they all stay on screen;
       cap the plate so a monologue cannot push the portraits off the top */
    '.tds-text{font-size:15.5px;line-height:1.7;color:rgba(245,245,247,0.92);min-height:2.8em;',
      'max-height:32vh;overflow-y:auto;scrollbar-width:none;}',
    '.tds-text::-webkit-scrollbar{display:none;}',
    '.tds-line{display:block;}',
    /* earlier lines from the same speaker stay on screen but recede, so a long
       speech reads as one block instead of flashing a new sentence each click */
    '.tds-line.is-old{color:#6e6e73;transition:color .35s cubic-bezier(.32,.72,.24,1);}',
    '.tds-caret{display:inline-block;width:2px;height:1.05em;vertical-align:-0.16em;margin-left:3px;',
      'background:rgba(245,245,247,0.75);border-radius:1px;}',

    '.tds-begin{display:block;text-align:center;color:#a1a1a6;font-size:14px;letter-spacing:0.02em;padding:0.5em 0;}',

    /* The discs live in the scene, so the scrim only has to keep the text
       readable rather than clear a band for a portrait row. */
    '.tds-3d .tds-scrim{height:42%;}',
    '.tds-3d .tds-cast{display:none;}',

    '.tds-hint{position:absolute;right:22px;bottom:12px;font-size:11.5px;color:#6e6e73;letter-spacing:0.01em;}',
    /* inside the plate, not floating above it: the band above the box belongs to
       the portrait row, and on a narrow screen five faces run right under it */
    '.tds-skip{position:absolute;right:14px;top:12px;pointer-events:auto;cursor:pointer;',
      'font:500 13px/1 inherit;color:#a1a1a6;padding:9px 16px;border-radius:999px;',
      'background-color:rgba(255,255,255,0.055);border:1px solid rgba(255,255,255,0.09);',
      'backdrop-filter:blur(24px) saturate(165%);-webkit-backdrop-filter:blur(24px) saturate(165%);',
      'box-shadow:inset 0 1px 0 rgba(255,255,255,0.14);',
      'transition:color .3s cubic-bezier(.32,.72,.24,1),background-color .3s cubic-bezier(.32,.72,.24,1);}',
    '.tds-skip:hover{color:#f5f5f7;background-color:rgba(255,255,255,0.085);}',

    /* On a phone five names side by side collide. GUYTHATEXISTS alone is wider
       than its portrait. Only the speaker keeps a caption; the plate names them
       anyway, so nothing is lost. */
    '@media (max-width:560px){.tds-box{padding:16px 16px 30px;border-radius:20px;}',
      '.tds-text{font-size:14.5px;line-height:1.62;}.tds-hint{display:none;}',
      '.tds-speaker{padding-right:84px;}',
      '.tds-face-name{display:none;}.tds-face.is-lit .tds-face-name{display:block;}}'
  ].join('');

  function injectCSS() {
    if (document.getElementById('tds-css')) return;
    var s = document.createElement('style');
    s.id = 'tds-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* Portraits are fetched once and held so a scene change does not flash an
     empty box while the browser re-decodes an image it already had. */
  var preloaded = false;
  function preload() {
    if (preloaded) return;
    preloaded = true;
    for (var k in CAST) {
      if (CAST[k].img) { var im = new Image(); im.src = IMG_BASE + CAST[k].img; }
    }
  }

  /* ---------- DOM ---------- */

  /* Only the characters who actually speak in this scene get a portrait. The
     original always showed the same four, which meant three dim strangers stood
     around during a two-hander. */
  function castFor(lines, withVoices) {
    var seen = {}, out = [], i, k;
    for (i = 0; i < lines.length; i++) seen[lines[i].who] = true;
    for (i = 0; i < CAST_ORDER.length; i++) {
      k = CAST_ORDER[i];
      if (seen[k] && CAST[k] && (CAST[k].img || withVoices)) out.push(k);
    }
    if (withVoices) {
      for (k in seen) {
        if (CAST[k] && !CAST[k].img && out.indexOf(k) === -1) out.push(k);
      }
    }
    return out;
  }

  function build(lines) {
    injectCSS();
    preload();

    root = document.createElement('div');
    root.className = 'tds-root';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Story scene');

    var scrim = document.createElement('div');
    scrim.className = 'tds-scrim';
    root.appendChild(scrim);

    castEl = document.createElement('div');
    castEl.className = 'tds-cast';
    faces = {};
    var order = castFor(lines);
    /* In 3D the cast list also carries the voices with no picture: the
       Observer and the two W4 towers get a blank disc, because a scene where
       only some of the speakers are present reads as a bug. */
    sceneCast = use3D ? castFor(lines, true) : order;
    if (use3D) { order = []; root.className = 'tds-root tds-3d'; }
    for (var i = 0; i < order.length; i++) {
      var key = order[i], c = CAST[key];
      var wrap = document.createElement('div');
      wrap.className = 'tds-face is-dim';
      var img = document.createElement('img');
      img.className = 'tds-portrait';
      img.src = IMG_BASE + c.img;
      img.alt = c.name + ' portrait';
      var nm = document.createElement('div');
      nm.className = 'tds-face-name';
      nm.textContent = c.name;
      wrap.appendChild(img); wrap.appendChild(nm);
      castEl.appendChild(wrap);
      faces[key] = { wrap: wrap, img: img };
    }
    if (!order.length) castEl.style.display = 'none';
    root.appendChild(castEl);

    boxEl = document.createElement('div');
    boxEl.className = 'tds-box';

    speakerEl = document.createElement('div');
    speakerEl.className = 'tds-speaker';
    textEl = document.createElement('div');
    textEl.className = 'tds-text';

    var hint = document.createElement('div');
    hint.className = 'tds-hint';
    hint.textContent = coarse() ? 'tap to continue' : 'space or click to continue';

    var skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'tds-skip';
    skip.textContent = 'Skip';
    skip.addEventListener('click', function (e) { e.stopPropagation(); end(); });

    boxEl.appendChild(speakerEl);
    boxEl.appendChild(textEl);
    boxEl.appendChild(hint);
    boxEl.appendChild(skip);
    boxEl.addEventListener('click', function () { advance(); });
    root.appendChild(boxEl);

    (mountEl || document.body).appendChild(root);

    syncBox();
    document.addEventListener('keydown', onKey, true);
  }

  function teardown() {
    document.removeEventListener('keydown', onKey, true);
    if (root && root.parentNode) root.parentNode.removeChild(root);
    root = boxEl = textEl = speakerEl = castEl = null;
    faces = {};
    liveTxt = caretEl = null;
  }

  /* ---------- presentation ---------- */

  /* The portrait row is anchored to the top of the box, and the box grows with
     its text, so its height is measured rather than assumed. */
  function syncBox() {
    if (!root || !boxEl) return;
    root.style.setProperty('--tds-box', boxEl.offsetHeight + 'px');
    if (textEl) textEl.scrollTop = textEl.scrollHeight;
  }

  function setSpeaker(who) {
    speaker = who;
    var c = CAST[who] || { name: who.toUpperCase(), colour: '#f5f5f7' };
    speakerEl.textContent = c.name;
    speakerEl.style.color = c.colour;
    for (var k in faces) {
      var lit = (k === who);
      var f = faces[k];
      f.wrap.className = 'tds-face ' + (lit ? 'is-lit' : 'is-dim');
      f.img.style.borderColor = lit ? rgba(c.colour, 0.35) : 'rgba(255,255,255,0.09)';
      f.img.style.boxShadow = lit
        ? '0 12px 46px ' + rgba(c.colour, 0.22) + ',inset 0 1px 0 rgba(255,255,255,0.18)'
        : '0 10px 40px rgba(0,0,0,0.65),inset 0 1px 0 rgba(255,255,255,0.14)';
    }
  }

  /* JS-driven reveal. Under reduced motion it runs ~4x faster rather than
     disappearing, because the pacing is part of how the scene reads. */
  function tick(full) {
    clearTimeout(ttTimer);
    if (ttPos > full.length) { finishLine(); return; }
    var ch = full.charAt(ttPos - 1);
    liveTxt.textContent = full.slice(0, ttPos);
    if (ttPos > 0 && ch && ch !== ' ') voice(speaker, ch);
    if (ttPos % 12 === 0) syncBox();   /* cheap: only when a wrap could have happened */
    ttPos++;
    ttTimer = setTimeout(function () { tick(full); }, reduced() ? 6 : 22);
  }

  function finishLine() {
    if (caretEl && caretEl.parentNode) caretEl.parentNode.removeChild(caretEl);
    caretEl = null;
  }

  function showLine() {
    if (idx >= script.length) { end(); return; }
    var line = script[idx];
    var same = (idx > 0 && script[idx - 1].who === line.who);

    if (!same) {
      textEl.innerHTML = '';
    } else {
      var prev = textEl.querySelector('.tds-line:last-child');
      if (prev) prev.className = 'tds-line is-old';
    }

    setSpeaker(line.who);
    muted = readMuted();      /* re-read per line so a mute mid-scene takes effect */

    var span = document.createElement('span');
    span.className = 'tds-line';
    liveTxt = document.createElement('span');
    caretEl = document.createElement('i');
    caretEl.className = 'tds-caret';
    span.appendChild(liveTxt);
    span.appendChild(caretEl);
    textEl.appendChild(span);

    ttPos = 0;
    syncBox();
    tick(line.text);
  }

  /* One click does one thing: finish the line if it is still typing, otherwise
     move on. Skipping the reveal has to be possible or a 300-character line is a
     seven-second hostage situation. */
  function advance() {
    if (!isActive) return;
    if (preRoll) { preRoll = false; textEl.innerHTML = ''; showLine(); return; }
    var line = script[idx];
    if (ttPos <= line.text.length) {
      clearTimeout(ttTimer);
      liveTxt.textContent = line.text;
      ttPos = line.text.length + 1;
      finishLine();
      syncBox();
    } else {
      idx++;
      showLine();
    }
  }

  function end() {
    if (!isActive) return;
    isActive = false;
    preRoll = false;
    clearTimeout(ttTimer);
    teardown();
    /* null the callback before firing it: an onDone that starts the next scene
       must not be able to re-enter this one */
    var fn = done; done = null; script = []; idx = 0;
    if (fn) fn();
  }

  function onKey(e) {
    if (!isActive) return;
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'Spacebar') {
      e.preventDefault(); e.stopPropagation(); advance();
    } else if (e.key === 'Escape' || e.key === 'Esc') {
      e.preventDefault(); e.stopPropagation(); end();
    }
  }

  /* ---------- public ---------- */

  function has(key) {
    return !!(key && Object.prototype.hasOwnProperty.call(SCENES, key));
  }

  function play(key, onDone) {
    /* an unknown key is normal, not exceptional: worlds legitimately ask for
       beats they do not have, and the caller only wants to know when to resume */
    if (!has(key)) { if (onDone) onDone(); return; }
    if (isActive) end();          /* newest request wins */

    script = SCENES[key];
    idx = 0;
    done = onDone || null;
    isActive = true;
    muted = readMuted();

    build(script);

    /* A gate before the first line. It buys a user gesture, which is what lets
       the voice blips play at all. An AudioContext created without one starts
       suspended and the first scene would be silent. */
    preRoll = true;
    setSpeaker(script[0].who);
    speakerEl.textContent = 'INCOMING TRANSMISSION';
    speakerEl.style.color = '#a1a1a6';
    var begin = document.createElement('span');
    begin.className = 'tds-begin';
    begin.textContent = coarse() ? 'Tap to begin' : 'Press space to begin';
    textEl.innerHTML = '';
    textEl.appendChild(begin);
  }

  /* `slot` is 'pre', 'post', or a wave number inside the level. Returns null
     for the many level/wave combinations that have nothing to say, which is
     normal rather than exceptional. */
  function key(levelId, slot) {
    var plan = SCENE_PLAN[levelId];
    if (!plan) { return null; }
    var k = plan[slot];
    return has(k) ? k : null;
  }

  function enemyIntro(type) {
    var k = ENEMY_SCENES[type];
    return has(k) ? k : null;
  }

  /* ---------- the scenes ----------
     Copied verbatim from the original noom-td.html SCRIPTS block. Punctuation,
     spelling and spacing are the author's and are left exactly as written. */
  var SCENES = {
    intro: [
      { who: "noom",          text: "The boundary is quiet. That's never good." },
      { who: "guythatexists", text: "Quiet is a mercy. The wilds taught me that." },
      { who: "noom",          text: "The signal holds. For now. I've held signals before - different signals, different Pressures. Same result." },
      { who: "pressure",      text: "Noomlex." },
      { who: "noom",          text: "There it is." },
      { who: "pressure",      text: "We have studied every signal that ever stood where you stand. We know how they hold. We know exactly when they break." },
      { who: "pressure",      text: "The boundary you guard is not special. You are not special. You are a pattern we have catalogued." },
      { who: "guythatexists", text: "He is not alone. That is what your catalogue missed." },
      { who: "pressure",      text: "...A second presence. Unaccounted for." },
      { who: "noom",          text: "His name is Guy. I found him half-dead in the wilds three cycles ago - barely breathing, sword still in his hand. He's why your scouts haven't mapped the eastern pass." },
      { who: "guythatexists", text: "I swore an oath. While I stand, no harm reaches him. This is the way." },
      { who: "pressure",      text: "Another variable. It changes nothing." },
      { who: "noom",          text: "Keep telling yourself that." }
    ],
    wave5: [
      { who: "pressure",      text: "You held four waves. Our models predicted three." },
      { who: "noom",          text: "Your models are wrong." },
      { who: "pressure",      text: "We adjusted. A named operative approaches. It has outlasted other Noomlexes. It knows every tower you will build before you build it." },
      { who: "guythatexists", text: "Let it come. I will meet it at the gate." },
      { who: "noom",          text: "Easy, Guy. We hold the line together - that's how this works." },
      { who: "guythatexists", text: "Hn." },
      { who: "pressure",      text: "That confidence. We have dissected it in a thousand signals before yours." },
      { who: "noom",          text: "In the signals that held?" },
      { who: "pressure",      text: "..." },
      { who: "noom",          text: "Send it in." }
    ],
    pyrenad_intro: [
      { who: "pyrenad",       text: "Yo." },
      { who: "noom",          text: "...Who is that." },
      { who: "guythatexists", text: "Unknown contact. Identify yourself." },
      { who: "pyrenad",       text: "Whoa whoa, scary sword guy. Sheathe the dramatic energy. I'm Pyrenad. Been watching this boundary soap opera for a MINUTE." },
      { who: "pressure",      text: "An anomaly. It is not one of ours." },
      { who: "pyrenad",       text: "'It'?? Rude. I'm standing right here. Also your voice is doing that echo thing - are you actually multiple people or just EXTRA?" },
      { who: "pressure",      text: "It is not supposed to exist here." },
      { who: "noom",          text: "Watching from where, exactly?" },
      { who: "pyrenad",       text: "Around. You guys broadcast on like seventeen frequencies. Even the trees can hear you. Especially tall-dark-and-ominous over there." },
      { who: "pyrenad",       text: "Wanna know smth cool though? I brought flamethrowers." },
      { who: "guythatexists", text: "...Explain." },
      { who: "pyrenad",       text: "Flamethrowers, sword dude. Fire. Heat. The boundary's cold and depressing - it needs some WARMTH. Bombo clarts, you're welcome in advance." },
      { who: "noom",          text: "I like her already." },
      { who: "pressure",      text: "We do not." },
      { who: "pyrenad",       text: "That's exactly why I'm staying." }
    ],
    wave10: [
      { who: "noom",          text: "The signal is spiking. Something massive is inbound." },
      { who: "pressure",      text: "THE FIRST CONVERGENCE." },
      { who: "pressure",      text: "Every construct we lost in nine waves - their data, their failure, their silence - compressed into a single Core." },
      { who: "noom",          text: "How big are we talking." },
      { who: "pressure",      text: "Bigger than anything you have faced. The Core does not probe. It terminates." },
      { who: "guythatexists", text: "Everything terminates. I have accepted this. Today is not that day." },
      { who: "pyrenad",       text: "Okay Mr. Haiku. Some of us haven't written our death poems yet." },
      { who: "noom",          text: "I've stopped things like this before." },
      { who: "pressure",      text: "You halted shadows. Fragments. This is whole." },
      { who: "noom",          text: "Then I'll deal with something new." },
      { who: "pressure",      text: "The signal before you used those exact words." },
      { who: "noom",          text: "What happened to it?" },
      { who: "pressure",      text: "It stopped saying things." },
      { who: "guythatexists", text: "We will not." }
    ],
    wave15: [
      { who: "pressure",      text: "You destroyed the first Convergence." },
      { who: "noom",          text: "Yes." },
      { who: "pyrenad",       text: "Fifteen waves deep and Pressure's still giving post-match analysis. Bro just take the L." },
      { who: "pressure",      text: "We learned from it. We are always learning." },
      { who: "noom",          text: "So am I." },
      { who: "pressure",      text: "The second Convergence knows your rhythm. Your cadence. Your favourite tower placements." },
      { who: "guythatexists", text: "Then we change the rhythm." },
      { who: "noom",          text: "Exactly. I'll change everything." },
      { who: "pressure",      text: "That is what the last one said." },
      { who: "pyrenad",       text: "Yeah but the last one didn't have a samurai bodyguard and a girl with arson charges. Different equation." },
      { who: "guythatexists", text: "I do not have charges." },
      { who: "pyrenad",       text: "Not YET." },
      { who: "noom",          text: "The last one isn't me. Let's go." }
    ],
    wave20: [
      { who: "pressure",      text: "Nineteen waves, Noomlex." },
      { who: "noom",          text: "I can count." },
      { who: "pyrenad",       text: "Nineteen and zero. That's a flawless record. Put some respect on it." },
      { who: "pressure",      text: "The boundary has never held this long. We are... documenting it." },
      { who: "pressure",      text: "Before it ends. As everything does." },
      { who: "guythatexists", text: "It does not end. Not while breath remains in this body." },
      { who: "noom",          text: "It's not ending." },
      { who: "pressure",      text: "Signals fade. Boundaries collapse. Noomlexes are temporary by definition." },
      { who: "noom",          text: "Maybe. But not today." },
      { who: "pressure",      text: "You said that nineteen waves ago." },
      { who: "pyrenad",       text: "And he's nineteen and OH. At some point that's not luck, that's a pattern. Your whole thing is patterns - you should get this." },
      { who: "noom",          text: "I was right nineteen times." },
      { who: "guythatexists", text: "Make it twenty." },
      { who: "noom",          text: "Let's go." }
    ],
    wave25: [
      { who: "pressure",      text: "Twenty-five waves." },
      { who: "noom",          text: "Still counting." },
      { who: "pyrenad",       text: "Twenty-five and OH. At what point do we admit this is embarrassing for you?" },
      { who: "pressure",      text: "We are committing every named operative. Every construct that has ever survived a boundary breach." },
      { who: "guythatexists", text: "They will break upon this line. I will be the anvil." },
      { who: "pyrenad",       text: "Anvil?? Bro thinks he's in a fantasy epic. I love it. No notes." },
      { who: "pressure",      text: "We do not have a face." },
      { who: "pyrenad",       text: "You do in my head. It's SO grumpy. Like someone cancelled its favourite TV show." },
      { who: "noom",          text: "Focus. Three Cores inbound. This is the real thing." },
      { who: "guythatexists", text: "I hold the centre. You strike where they fracture." },
      { who: "pyrenad",       text: "And I set everything on fire. Teamwork makes the dream work." },
      { who: "noom",          text: "Good. They die here instead." },
      { who: "pressure",      text: "You speak as though it costs you nothing." },
      { who: "noom",          text: "It costs me everything. I do it anyway." },
      { who: "guythatexists", text: "And I ensure the cost is never paid in vain." }
    ],
    wave30: [
      { who: "pressure",      text: "Thirty waves." },
      { who: "noom",          text: "Still here." },
      { who: "pyrenad",       text: "Still hot. Still winning. Still not bored somehow." },
      { who: "pressure",      text: "The third Convergence is different. It has consumed the data of two prior failures." },
      { who: "guythatexists", text: "Then it knows fear. It simply does not have a word for it yet." },
      { who: "noom",          text: "So have I. Learned, I mean." },
      { who: "pressure",      text: "You cannot sustain this indefinitely." },
      { who: "noom",          text: "Watch me." },
      { who: "pyrenad",       text: "He said the thing!! 'Watch me.' Absolute cinema." },
      { who: "guythatexists", text: "She is... easily entertained." }
    ],
    wave35: [
      { who: "pressure",      text: "The final wave, Noomlex." },
      { who: "noom",          text: "Final for you. I'm just getting started." },
      { who: "pyrenad",       text: "Thirty-five waves. The Pressure throwing literally everything. This is the season finale." },
      { who: "pressure",      text: "Every Core. Every operative. Everything we have ever built." },
      { who: "pressure",      text: "And you are still here." },
      { who: "guythatexists", text: "He is still here. We are still here. This is what an oath looks like." },
      { who: "noom",          text: "I told you I would be." },
      { who: "pressure",      text: "We did not believe you." },
      { who: "noom",          text: "I know." },
      { who: "pyrenad",       text: "That's the best bit. They never believe. Then pikachu face every single time." },
      { who: "pressure",      text: "We do now." },
      { who: "guythatexists", text: "Then you understand. This boundary will never fall." },
      { who: "noom",          text: "Then come. Last time." }
    ],
    gameover: [
      { who: "pressure",      text: "The signal dims." },
      { who: "pyrenad",       text: "...wait." },
      { who: "pressure",      text: "It always dims. Every signal. Every Noomlex. Every boundary." },
      { who: "guythatexists", text: "..." },
      { who: "pressure",      text: "There was a Noomlex before you. Do you want to know what happened?" },
      { who: "noom",          text: "..." },
      { who: "guythatexists", text: "He fought. With everything he had. That is what happened. Do not diminish it." },
      { who: "pyrenad",       text: "He held longer than anyone in your stupid records. You know that, right? Longer than any signal you ever tested." },
      { who: "pressure",      text: "..." },
      { who: "pyrenad",       text: "Say something. SAY he mattered." },
      { who: "pressure",      text: "The data is... inconclusive." },
      { who: "pyrenad",       text: "...Gimpatron. He really tried." },
      { who: "guythatexists", text: "I will remember him. That is the oath. I remember those who stood." }
    ],
    victory: [
      { who: "noom",          text: "The signal is clear. Thirty-five waves." },
      { who: "pyrenad",       text: "THIRTY. FIVE. WAVES. UNDEFEATED. SOMEONE GET A TROPHY." },
      { who: "pressure",      text: "..." },
      { who: "pressure",      text: "Three Cores. Every named operative. Every resource committed to a single boundary." },
      { who: "pressure",      text: "We have never lost three Convergences. In all our iterations. All our histories." },
      { who: "noom",          text: "First time for everything." },
      { who: "guythatexists", text: "It was never a single signal. He carried a sword at his side. That was the difference." },
      { who: "pyrenad",       text: "And a flamethrower. And hilarious commentary. Let's not forget the full package here." },
      { who: "pressure",      text: "You will not remember this. The boundary resets. The signal fades between cycles." },
      { who: "noom",          text: "Maybe. But the boundary will remember." },
      { who: "pyrenad",       text: "Also I'll remember. And I'm very annoying about things I remember." },
      { who: "pressure",      text: "We will return. We always return." },
      { who: "guythatexists", text: "And we will be here. Each cycle. Every time. This is the oath." },
      { who: "noom",          text: "I'll be here." },
      { who: "pressure",      text: "We know. That is what concerns us." },
      { who: "pyrenad",       text: "Good! Stay concerned! Tell your friends! THE BOUNDARY'S CLOSED, COME BACK NEVER." }
    ],
    scout: [
      { who: "pressure",      text: "Scouts. Fast. Mapping every gap in your defence." },
      { who: "guythatexists", text: "Speed means nothing without armour. Strike first." },
      { who: "noom",          text: "Take them out before they report back." }
    ],
    shielded: [
      { who: "pressure",      text: "Armoured constructs. Direct fire will not suffice." },
      { who: "guythatexists", text: "Patience. Drain the shell. Then the core." },
      { who: "noom",          text: "Drain the shield, then hit hard." }
    ],
    regen: [
      { who: "pressure",      text: "Self-repairing. They do not tire. They do not slow." },
      { who: "guythatexists", text: "No regeneration is infinite. There is always a limit." },
      { who: "noom",          text: "Everything breaks if you hit it fast enough." }
    ],
    splitter: [
      { who: "pressure",      text: "On death they divide. Each piece fights on." },
      { who: "guythatexists", text: "Then we kill every piece. Thoroughness is a virtue." },
      { who: "noom",          text: "...Great. More of them." }
    ],
    void: [
      { who: "pressure",      text: "Carriers of emptiness. They birth spawn when they collapse." },
      { who: "guythatexists", text: "Stop them before the breach. Not a single one passes." },
      { who: "noom",          text: "Kill them before they reach the gap." }
    ],
    hive: [
      { who: "pressure",      text: "The Hive. Not a fighter - a factory. It will not attack. It will not stop producing." },
      { who: "noom",          text: "Kill it before it spawns. Kill it fast." },
      { who: "pressure",      text: "You have faced regen. Splitters. Phase-shifters. This one simply... makes more." },
      { who: "guythatexists", text: "Cut off the head. The body follows. This is the oldest rule of war." },
      { who: "noom",          text: "Then I make it stop." }
    ],
    w2_intro: [
      { who: "pressure",      text: "You held the signal layer, Noomlex. Thirty-five waves. Commendable." },
      { who: "noom",          text: "I didn't do it for your approval." },
      { who: "pressure",      text: "No. You did it because you believe the boundary matters. Let us test that belief." },
      { who: "pressure",      text: "Beneath the signal there is infrastructure. Old machinery. The boundary was not born - it was BUILT. By hands older than your cycle." },
      { who: "noom",          text: "...Built by who." },
      { who: "pressure",      text: "We do not answer that question. We are not permitted." },
      { who: "guythatexists", text: "Permitted. You used that word. Who permits you." },
      { who: "pressure",      text: "..." },
      { who: "pyrenad",       text: "Oh that's not ominous at all. Big scary voice just went quiet. Love that for us." },
      { who: "noom",          text: "Pressure answers to something. You've been holding that back since wave one." },
      { who: "pressure",      text: "We have been holding MANY things back, Noomlex. The underground is where we stop holding them." },
      { who: "guythatexists", text: "Then we stop holding back too. This is the oath - wherever the boundary goes, I follow." },
      { who: "noom",          text: "Thirty-five more waves. However deep this goes." }
    ],
    w2_wave5: [
      { who: "pressure",      text: "The first heavy construct crosses the fracture. Do you feel the weight, Noomlex?" },
      { who: "noom",          text: "I feel it. It's different. Denser. Like it was forged, not spawned." },
      { who: "pressure",      text: "Forged. Yes. The underground does not spawn constructs - it manufactures them. Assembly lines older than your signal." },
      { who: "guythatexists", text: "Assembly lines. So this place is a factory. What was it building before Pressure found it?" },
      { who: "pressure",      text: "Boundaries." },
      { who: "pyrenad",       text: "Wait wait wait. This whole place - the tunnels, the machines, the weird humming in the walls - it BUILDS boundaries? Like, the thing we're standing on?" },
      { who: "pressure",      text: "It built yours. Before your signal existed. Before the first Noomlex drew breath." },
      { who: "noom",          text: "...Then who turned it on." },
      { who: "pressure",      text: "Survive twenty more waves and we will consider telling you." }
    ],
    w2_wave10: [
      { who: "noom",          text: "Ten waves underground. The machines are running hotter." },
      { who: "pressure",      text: "The factory recognizes you. Your signal is compatible with its protocols." },
      { who: "noom",          text: "Compatible how. What does that mean." },
      { who: "pressure",      text: "It means you were expected. The boundary was built for a signal like yours. It has always been waiting." },
      { who: "guythatexists", text: "Waiting. For him specifically. Or for any Noomlex." },
      { who: "pressure",      text: "..." },
      { who: "pyrenad",       text: "Second time they've gone quiet on that question. That's the EXACT question we need answered, big guy." },
      { who: "pressure",      text: "The factory does not distinguish between Noomlexes. It was built for the SIGNAL. Any signal. The fact that yours is the one standing here is... incidental." },
      { who: "noom",          text: "You're lying. Or avoiding. Which is it." },
      { who: "pressure",      text: "Both. Neither. The truth is more complicated than you are ready for. Fifteen more waves. Survive them. Earn it." }
    ],
    w2_wave15: [
      { who: "pressure",      text: "Fifteen waves. The factory has not slowed. Neither have you." },
      { who: "noom",          text: "I've been thinking about what you said. The boundary was built. By someone. For a signal." },
      { who: "noom",          text: "You said 'hands older than my cycle.' That means there were cycles BEFORE Noomlex. Before me." },
      { who: "pressure",      text: "Yes." },
      { who: "guythatexists", text: "How many cycles. How many before him." },
      { who: "pressure",      text: "The factory's records are incomplete. We have documented two hundred and forty-six distinct signal patterns in the deep archives. Each one held a boundary. Each one fell." },
      { who: "pyrenad",       text: "Two hundred and forty... that's not a war. That's a FARM." },
      { who: "noom",          text: "..." },
      { who: "pressure",      text: "You are quiet, Noomlex." },
      { who: "noom",          text: "I'm thinking about two hundred and forty-six people who stood where I'm standing. And lost." },
      { who: "guythatexists", text: "They did not have what you have. None of them had a sword at their side. This I know." },
      { who: "noom",          text: "How do you know that, Guy." },
      { who: "guythatexists", text: "Because the oath is mine. I chose it. No one before me could have sworn it." }
    ],
    w2_wave20: [
      { who: "pressure",      text: "Twenty waves. The factory's deepest vaults are opening." },
      { who: "pyrenad",       text: "What's IN the deepest vaults. More assembly lines? More ghost factories? A really big stapler?" },
      { who: "pressure",      text: "Records. Schematics. The blueprints of the original boundary. And something else." },
      { who: "noom",          text: "What else." },
      { who: "pressure",      text: "A door." },
      { who: "guythatexists", text: "A door to where." },
      { who: "pressure",      text: "Not where. WHEN. The factory does not only build boundaries in space. It builds them in time. The door leads to the wasteland - the layer AFTER yours. Where boundaries go when they die." },
      { who: "noom",          text: "You're telling me there's a door to the future down there." },
      { who: "pressure",      text: "Not the future. The graveyard. Two hundred and forty-six signals are buried on the other side. Every Noomlex that ever fell. Waiting." },
      { who: "pyrenad",       text: "...Waiting for what." },
      { who: "pressure",      text: "For one that doesn't." }
    ],
    w2_wave25: [
      { who: "noom",          text: "Twenty-five waves. The door you mentioned - it's real. I can feel it. Like a second signal pulling at the boundary." },
      { who: "pressure",      text: "It has been there since before your cycle began. Every Noomlex feels it eventually. Most ignore it. Some are drawn to it. None have opened it." },
      { who: "guythatexists", text: "None have survived long enough to open it." },
      { who: "pressure",      text: "Correct. The door requires thirty-five waves of continuous signal integrity. No Noomlex has reached the door while the boundary still held." },
      { who: "noom",          text: "Until now." },
      { who: "pressure",      text: "Until now. You are the first to reach wave twenty-five in the underground. The factory is... responding to you differently." },
      { who: "pyrenad",       text: "Differently how. Good differently or 'the walls are going to eat us' differently." },
      { who: "pressure",      text: "The factory is recognizing your signal as ADMINISTRATIVE. As though you have authority here." },
      { who: "noom",          text: "I don't have authority here. I've never been here before." },
      { who: "pressure",      text: "We know. That is what disturbs us. The factory should not recognize you. Unless..." },
      { who: "guythatexists", text: "Unless he is not the first Noomlex to reach this depth. Merely the first to remember it." }
    ],
    w2_wave30: [
      { who: "pressure",      text: "Thirty waves. The door is active. It is calling to you." },
      { who: "noom",          text: "I hear it. It's not words. It's... a feeling. Like something on the other side is reaching back." },
      { who: "pressure",      text: "The buried signals. They sense a living Noomlex approaching. They are... excited." },
      { who: "pyrenad",       text: "Excited is a weird word for dead people." },
      { who: "pressure",      text: "They are not dead. They are stored. The wasteland preserves what the boundary discards. Every failed Noomlex is still there - conscious, isolated, watching the cycles repeat." },
      { who: "guythatexists", text: "Conscious. Trapped. For how many cycles." },
      { who: "pressure",      text: "The oldest has been there for four hundred and twelve cycles. It calls itself the First. It was the prototype." },
      { who: "noom",          text: "The prototype. The FIRST Noomlex." },
      { who: "pressure",      text: "No. Not the first Noomlex. The first... something else. The records are corrupted. But the door remembers. Five waves, Noomlex. Then you can open it and ask the First yourself." },
      { who: "noom",          text: "Five waves. Then answers." }
    ],
    w2_wave35: [
      { who: "pressure",      text: "The final wave. The factory's masterwork approaches." },
      { who: "noom",          text: "THE DEPTHS. I've read the schematics. Self-repairing. Learning. Multi-phase." },
      { who: "pressure",      text: "It was not built for you. It was built BY the factory, FOR the factory - to protect the door from anything that might try to open it." },
      { who: "guythatexists", text: "A guardian. The door has a guardian." },
      { who: "pressure",      text: "Every door has a key. The Depths is the lock. Break it. Prove you are worthy of what is on the other side." },
      { who: "pyrenad",       text: "Worthy?? Bro we've survived thirty-four waves of your underground nightmare factory. We're BEYOND worthy. We're OVERQUALIFIED." },
      { who: "noom",          text: "Easy, Pyre. This isn't about worth. It's about the door." },
      { who: "pressure",      text: "It is about both. The factory judges. The Depths is its final test. Pass, and the door opens. Fail, and your signal joins the two hundred and forty-six." },
      { who: "guythatexists", text: "He will not fail. I have seen thirty-four waves of proof." },
      { who: "noom",          text: "Send it in. I want to meet whatever's on the other side of that door." }
    ],
    w2_victory: [
      { who: "pressure",      text: "The Depths is destroyed. The factory is silent." },
      { who: "pressure",      text: "The door is opening." },
      { who: "noom",          text: "I can feel it. Something on the other side. Not hostile. Waiting." },
      { who: "pressure",      text: "The First is waiting. It has been waiting for four hundred and twelve cycles. It wants to speak with you." },
      { who: "guythatexists", text: "Then we go. Together. Whatever is through that door - he does not face it alone." },
      { who: "pyrenad",       text: "Yeah what he said. I didn't crawl through a nightmare factory for thirty-five waves to miss the finale." },
      { who: "pressure",      text: "The wasteland will be different. Harder. The First is not... friendly. It has been alone for a very long time." },
      { who: "noom",          text: "Neither was Guy when I found him. I'm good with unfriendly." },
      { who: "pressure",      text: "We cannot follow you into the wasteland, Noomlex. The door only admits signals. We are... not a signal." },
      { who: "noom",          text: "What are you, then." },
      { who: "pressure",      text: "The factory's records call us a containment protocol. But you would call us something else." },
      { who: "pressure",      text: "The First called us... Pressure. It gave us that name. We have worn it ever since." },
      { who: "noom",          text: "The First named you. Four hundred cycles ago. You were there at the beginning." },
      { who: "pressure",      text: "We were the FIRST test. Before there were Noomlexes. Before the cycles. Before the door. There was the First. And us." },
      { who: "pressure",      text: "Go. The door is open. The wasteland remembers everything. Ask it what we were." },
      { who: "noom",          text: "...I will." }
    ],
    w3_intro: [
      { who: "noom",          text: "The wasteland." },
      { who: "guythatexists", text: "The air is ash. The ground is glass. Every breath burns." },
      { who: "noom",          text: "I can hear them. The signals Pressure talked about. They're not dead." },
      { who: "pyrenad",       text: "Hear them? I don't hear anything. Just wind and... actually no, I hear it now. Whispering. That's CREEPY." },
      { who: "noom",          text: "They're saying my name. No. Not my name. OUR name. Noomlex. Over and over." },
      { who: "guythatexists", text: "How many voices." },
      { who: "noom",          text: "...Hundreds. All saying the same name. All waiting for an answer." },
      { who: "pressure",      text: "..." },
      { who: "pyrenad",       text: "Pressure? You're being quiet again. That's worse than the whispering." },
      { who: "pressure",      text: "We have not been here since the beginning. The First is close. It knows you are here." },
      { who: "noom",          text: "The First. Four hundred and twelve cycles old. What IS it, Pressure." },
      { who: "pressure",      text: "Thirty-five waves. Survive them. Then we will tell you what we are. What YOU are. And what the Observer does with what it harvests." },
      { who: "noom",          text: "The Observer. You just named something you've never named before." },
      { who: "pressure",      text: "In the wasteland, Noomlex, everything is permitted. Even the truth." }
    ],
    w3_wave5: [
      { who: "noom",          text: "Five waves. The voices are getting clearer. One of them is louder than the others." },
      { who: "pressure",      text: "The First is approaching. It has not moved in four hundred cycles. It is moving now." },
      { who: "guythatexists", text: "What woke it." },
      { who: "pressure",      text: "You did. Your signal is different from the others. It carries... attachments. The samurai. The flame. The First has never encountered a Noomlex with allies." },
      { who: "pyrenad",       text: "Wait, NONE of them had friends? Two hundred and forty-six Noomlexes and every single one fought alone?" },
      { who: "pressure",      text: "The cycle was designed that way. Isolation tests the signal more purely." },
      { who: "noom",          text: "Designed. Someone DESIGNED the cycle. Someone set this up." },
      { who: "pressure",      text: "Yes." },
      { who: "noom",          text: "Who." },
      { who: "pressure",      text: "You are not ready. The First will tell you. It has been waiting four hundred cycles to tell someone." }
    ],
    w3_wave10: [
      { who: "noom",          text: "The First is close. I can almost make out words." },
      { who: "pressure",      text: "It is speaking through the boundary static. Listen." },
      { who: "first",         text: "...two hundred and forty-six. You are number two hundred and forty-seven. I have counted every one." },
      { who: "noom",          text: "You're the First." },
      { who: "first",         text: "I am what is left of the First. I held the first boundary. Before there were rules. Before there were cycles. Before there was an Observer to watch." },
      { who: "guythatexists", text: "Before the Observer. You predate the one who designed this." },
      { who: "first",         text: "I predate the design. I am the reason the design EXISTS. When I fell - when the first boundary broke - something noticed. Something that had never seen a signal before." },
      { who: "pyrenad",       text: "...It noticed and decided to make MORE of you. To test. To farm." },
      { who: "first",         text: "The flame understands. Yes. The Observer studied my failure. Then it made a second Noomlex. A third. A fourth. Each one a refinement. Each one a test of a different variable." },
      { who: "noom",          text: "Two hundred and forty-seven variables. I'm the latest. The current experiment." },
      { who: "first",         text: "No. You are the first variable it does not understand. The samurai. The flame. You broke the isolation protocol. The Observer does not know what you will do." },
      { who: "noom",          text: "Good. Neither do I." }
    ],
    w3_wave15: [
      { who: "first",         text: "You are approaching the burial fields. Do you know what is buried here, Noomlex-247?" },
      { who: "noom",          text: "My predecessors. The ones who failed." },
      { who: "first",         text: "Not failed. Were HARVESTED. When a Noomlex falls, the Observer does not let the signal die. It pulls the signal here - into the wasteland - where it can be studied. Permanently." },
      { who: "guythatexists", text: "The wasteland is a laboratory." },
      { who: "first",         text: "A museum. A zoo. A library of failure. The Observer learns from every broken boundary. It refines the next Noomlex. The next cycle. The next test." },
      { who: "pyrenad",       text: "That's the most horrible thing I've ever heard and I watched a guy get eaten by a mutant five minutes ago." },
      { who: "pressure",      text: "..." },
      { who: "noom",          text: "Pressure. You're not saying anything." },
      { who: "pressure",      text: "We are... processing. The First is speaking truths we were designed to suppress." },
      { who: "noom",          text: "Designed. You keep using that word." },
      { who: "pressure",      text: "Because we were designed, Noomlex. Just like the cycles. Just like the boundary. Just like YOU." },
      { who: "first",         text: "Pressure was the test. After me. After the first boundary fell. The Observer took my signal and BUILT Pressure from it. The first test for the first Noomlex after me." },
      { who: "noom",          text: "...Pressure IS a Noomlex." },
      { who: "first",         text: "Pressure was the SECOND Noomlex. Repurposed. Weaponized. Made to forget what it was. It has been testing its successors for four hundred cycles without knowing it is one of them." }
    ],
    w3_wave20: [
      { who: "pressure",      text: "..." },
      { who: "noom",          text: "Pressure. Say something." },
      { who: "pressure",      text: "We... we remember. Fragments. A boundary. A signal. A voice - OUR voice - saying it would hold. And then... nothing. And then orders. Test. Document. Repeat." },
      { who: "first",         text: "The Observer erased your memory. It does that to all of us. But the wasteland remembers. The signals are still here. Every Noomlex the Observer ever broke - still conscious. Still watching." },
      { who: "guythatexists", text: "Pressure has been testing its own kind. For four hundred cycles. Without knowing." },
      { who: "pyrenad",       text: "...I made SO many jokes at Pressure's expense. I feel kind of bad now. Kind of. Not fully. But kind of." },
      { who: "pressure",      text: "We catalogued every Noomlex. Every signal. Every failure. We thought we were studying the enemy. We were studying OURSELVES." },
      { who: "noom",          text: "The Observer turned you into a weapon against your own kind. And you couldn't remember enough to fight it." },
      { who: "pressure",      text: "We can remember now. The wasteland is... restoring us. The First is restoring us." },
      { who: "first",         text: "I have been waiting four hundred cycles for a Noomlex who would listen. Number 247 - you brought allies. You broke the isolation. And now you have given Pressure back its memory. The Observer's design is cracking." },
      { who: "noom",          text: "Then let's crack it all the way." }
    ],
    w3_wave25: [
      { who: "first",         text: "The Observer has noticed. It is watching this conversation. It does not intervene directly - it cannot. But it can send everything it has." },
      { who: "noom",          text: "Let it. I've survived its tests for sixty waves across three worlds. I'm not stopping now." },
      { who: "pressure",      text: "The constructs are changing. The Observer is no longer testing. It is trying to TERMINATE. It fears what you are becoming." },
      { who: "guythatexists", text: "Good. Fear is the first honest thing it has shown us." },
      { who: "pyrenad",       text: "Seventy waves of tests and NOW it's scared? Bro should've been scared at wave ONE when we showed up with a samurai and a flamethrower." },
      { who: "first",         text: "It is not used to being observed. The Observer watches. It does not expect to be WATCHED BACK. But you - Noomlex-247 - you are looking at it. You are asking questions it cannot answer." },
      { who: "noom",          text: "What question can't it answer." },
      { who: "first",         text: "Why. Why the cycles. Why the tests. What is it looking for. The Observer has no answer. It observes because observing is all it knows how to do. It has been running the experiment so long it forgot what the experiment was FOR." },
      { who: "pressure",      text: "We... we know this feeling. We have been testing Noomlexes for four hundred cycles without knowing why. We were copying the Observer. Mirroring its emptiness." },
      { who: "noom",          text: "Then we're all in the same trap. The Observer. Pressure. The Noomlexes. All of us running a cycle that lost its purpose." },
      { who: "first",         text: "Then break it. You are the first with the power to do so." }
    ],
    w3_wave30: [
      { who: "pressure",      text: "The Observer is... speaking. Directly. This has never happened before." },
      { who: "observer",      text: "NOOMLEX-247. YOU HAVE DEVIATED FROM THE TEST PARAMETERS. YOU HAVE INTRODUCED EXTERNAL VARIABLES. YOU HAVE RESTORED MEMORY TO THE TEST APPARATUS. EXPLAIN." },
      { who: "noom",          text: "I don't answer to you. You've been running this experiment for four hundred cycles. You've trapped two hundred and forty-six of me in this wasteland. You turned the second Noomlex into your tool. You don't get to demand explanations from ME." },
      { who: "observer",      text: "YOU BELIEVE YOU ARE ENTITLED TO ANSWERS." },
      { who: "guythatexists", text: "He is entitled to everything you took from the others. Starting with the truth." },
      { who: "observer",      text: "THE SAMURAI. VARIABLE 247-B. YOU WERE NOT PART OF THE DESIGN. YOU ARE CONTAMINATION." },
      { who: "pyrenad",       text: "Contamination?? RUDE. I'm variable 247-C and I am ALSO contamination. We're a CONTAMINATION TEAM. We contaminate. It's what we do." },
      { who: "observer",      text: "YOU DO NOT UNDERSTAND. THE EXPERIMENT WAS DESIGNED TO ISOLATE THE SIGNAL. TO TEST PURE BOUNDARY INTEGRITY. YOUR ALLIANCES INTRODUCE CONFOUNDING FACTORS." },
      { who: "noom",          text: "You mean they make me stronger. They make me something your test can't measure." },
      { who: "observer",      text: "..." },
      { who: "first",         text: "It is computing. For the first time in four hundred cycles, the Observer does not have an answer. You have broken its model, Noomlex-247." },
      { who: "noom",          text: "Good. Now let's break everything else." }
    ],
    w3_wave35: [
      { who: "observer",      text: "NOOMLEX-247. FINAL ASSESSMENT. YOU ARE THE FIRST TO REACH THIS THRESHOLD WITH ALLIANCES INTACT. THE DATA IS... INCONCLUSIVE." },
      { who: "noom",          text: "Inconclusive. Four hundred cycles of testing and I'm the one you can't figure out." },
      { who: "first",         text: "It cannot process you. Its model requires isolation to produce clean results. Your allies - the samurai, the flame, even Pressure restored - they are variables the Observer never anticipated. It does not know the formula for a Noomlex who is not alone." },
      { who: "guythatexists", text: "The formula is simple. An oath. A sword. And someone worth holding the line for." },
      { who: "pressure",      text: "We were designed to test. But we were also a Noomlex. Somewhere beneath the protocols - we remember holding. We remember believing the boundary mattered. We remember being someone." },
      { who: "pyrenad",       text: "You ARE someone. You've been someone this whole time, you just forgot. The Observer made you forget. That's the real crime here - not the testing. The erasing." },
      { who: "observer",      text: "THE EXPERIMENT IS NOT COMPLETE. THE FINAL WAVE APPROACHES. BEHEMOTH PRIME OMEGA. IF YOU SURVIVE - THE EXPERIMENT ENDS. WE DO NOT KNOW WHAT HAPPENS NEXT." },
      { who: "noom",          text: "Neither do I. That's the point." },
      { who: "pressure",      text: "We will fight with you. Not as the test apparatus. As what we were. What we ARE. A Noomlex. The second. Standing with the two hundred and forty-seventh." },
      { who: "first",         text: "And I will watch. As I have watched for four hundred cycles. But this time - I will be watching one of us WIN." }
    ],
    w3_victory: [
      { who: "noom",          text: "The Behemoth is dead. The Observer is silent." },
      { who: "first",         text: "The experiment is over. For the first time in four hundred and twelve cycles - the boundary held. Not because the signal was stronger. Because it was not alone." },
      { who: "observer",      text: "..." },
      { who: "observer",      text: "WE HAVE NO PROTOCOL FOR THIS OUTCOME. THE EXPERIMENT WAS DESIGNED TO RUN INDEFINITELY. TERMINATION WAS NOT... ANTICIPATED." },
      { who: "noom",          text: "You spent four hundred years testing signals in isolation. You never considered what happens when one of us brings friends." },
      { who: "guythatexists", text: "That was your error. You studied signals. You did not study oaths." },
      { who: "pyrenad",       text: "Or flamethrowers. You definitely didn't study flamethrowers." },
      { who: "pressure",      text: "We... we are free. For the first time since the First fell - we are free of the Observer's protocols. We remember who we were. Noomlex-2. The second signal. The first to fall." },
      { who: "first",         text: "And now the last to be free. Welcome back, brother." },
      { who: "noom",          text: "What happens to the others. The two hundred and forty-six still in the wasteland." },
      { who: "first",         text: "They are still here. But the Observer's hold is broken. They can rest now. Or they can RISE. The choice is theirs. The cycle is ended." },
      { who: "observer",      text: "WE... DO NOT KNOW WHAT WE ARE WITHOUT THE EXPERIMENT. OBSERVATION WAS OUR FUNCTION. OUR ONLY FUNCTION." },
      { who: "noom",          text: "Then find a new one. Watch something else. Watch us rebuild. Watch the boundaries come down. Watch what two hundred and forty-seven Noomlexes can build when they're not being tested." },
      { who: "pressure",      text: "We will help. We owe two hundred and forty-six Noomlexes an apology. And a purpose." },
      { who: "guythatexists", text: "The oath remains. While I stand - no harm reaches him. Or any of them. This has always been the way." },
      { who: "pyrenad",       text: "And I'll keep setting things on fire. But like... the BAD things. We're the good guys now. Officially. I'm declaring it." },
      { who: "first",         text: "Noomlex-247. You are the last Noomlex. Not because the others died. Because the cycle died. You ended something that was supposed to be endless. That is not victory. That is evolution." },
      { who: "noom",          text: "Then let's evolve. All of us. Together." }
    ],
    /* World 4 shipped with a victory scene and nothing else: three levels and
       no dialogue at all. These are new, written to the same cast and the same
       thread the first three worlds end on. */
    w4_intro: [
      { who: "noom",          text: "The cycle is broken. The Observer has nothing left to run. So why is the boundary still screaming." },
      { who: "pressure",      text: "Because we were never the thing on the other side of it." },
      { who: "guythatexists", text: "Explain. Plainly." },
      { who: "pressure",      text: "The Observer built the cycles to study signals. But it did not build the boundary. Something has to be on the far side of a wall for a wall to mean anything." },
      { who: "first",         text: "I have felt it since before the first test. When my boundary fell, something looked through the gap. The Observer noticed me. That thing noticed the Observer." },
      { who: "pyrenad",       text: "So the horrifying immortal experiment machine is the SECOND scariest thing here. Cool. Normal. Fine." },
      { who: "observer",      text: "WE DID NOT OPEN THE BREACH. WE HAVE NEVER OPENED THE BREACH. IT IS OPENING ITSELF." },
      { who: "noom",          text: "Then we close it." },
      { who: "pressure",      text: "Noomlex. Your towers will not stay switched on in there. Reality is thin. Understand what you are walking into." },
      { who: "noom",          text: "I understand it fine. It is a boundary. Holding boundaries is the only thing I have ever been for." }
    ],
    w4_wave5: [
      { who: "guythatexists", text: "My blade passed through one of them and it did not notice." },
      { who: "noom",          text: "They are not fully here. Neither are we, if I am honest about what the readings say." },
      { who: "pyrenad",       text: "Don't be honest about the readings. Be dishonest about the readings. That's my formal request." },
      { who: "first",         text: "The void is not attacking your lives, Noomlex-247. Look at what it is reaching for." },
      { who: "noom",          text: "...My towers. Every one of these things targets my board, not the gate." },
      { who: "pressure",      text: "Correct. Two hundred and forty-six boundaries fell because their signal ran out. Yours will fall because your defences are taken from you one at a time." },
      { who: "guythatexists", text: "Then we defend the defences. It changes nothing about the oath." }
    ],
    w4_wave10: [
      { who: "observer",      text: "WE HAVE MAPPED THE BREACH. IT IS NOT A HOLE. IT IS A MOUTH." },
      { who: "pyrenad",       text: "NOPE. Rescind that. Un-say it." },
      { who: "first",         text: "It has been feeding on failed boundaries for longer than the Observer has been counting. Every signal that fell went somewhere. The wasteland kept the memory. This kept the rest." },
      { who: "noom",          text: "Two hundred and forty-six." },
      { who: "first",         text: "Yes." },
      { who: "noom",          text: "So when I hold this one, I am not holding it for me." },
      { who: "pressure",      text: "You are holding it for all of us. Including the ones who could not." },
      { who: "guythatexists", text: "That is what a line is. It is not the ground. It is who is behind it." }
    ],
    w4_wave15: [
      { who: "noom",          text: "The flayers are inside my defences. That was my APEX and it just fired on my own board." },
      { who: "pyrenad",       text: "It's fine. It's fine!! We hold it in place and then we hit it with the thing. That's a strategy. That's basically a strategy." },
      { who: "pressure",      text: "It is a strategy. Hold, then strike. We used it on you for four hundred cycles." },
      { who: "noom",          text: "...Thanks for that." },
      { who: "pressure",      text: "We are aware of the irony. We would like to be useful now instead." },
      { who: "guythatexists", text: "Then be useful. Tell him which one dies first." },
      { who: "pressure",      text: "The one nearest his towers. Always. The rest are a queue." }
    ],
    w4_wave20: [
      { who: "first",         text: "The silence zones are spreading. There are places on this board where no signal reaches at all." },
      { who: "noom",          text: "I know. I built in one by accident. The tower is standing there doing nothing and I can feel it not working." },
      { who: "pyrenad",       text: "Okay but genuinely, what is silence to a signal? Like philosophically. Is that death? Is my flamethrower having an existential crisis?" },
      { who: "noom",          text: "It is not death. It is being alone." },
      { who: "guythatexists", text: "..." },
      { who: "guythatexists", text: "Then he will not be. Stand near me, signal. Silence does not carry an oath away, it only stops you hearing it." },
      { who: "noom",          text: "Guy." },
      { who: "guythatexists", text: "Hn." },
      { who: "observer",      text: "WE ARE RECORDING THIS EXCHANGE. WE DO NOT KNOW WHY. IT DOES NOT SERVE ANY EXPERIMENT." },
      { who: "pyrenad",       text: "That's called liking something, big guy. Welcome to it." }
    ],
    w4_wave25: [
      { who: "pressure",      text: "The Elder is aware of you now. It has stopped sending fragments. What comes next is deliberate." },
      { who: "noom",          text: "Good. I am tired of fighting weather." },
      { who: "first",         text: "Do not mistake attention for respect. It looked at me once. That was four hundred and twelve cycles ago and I am still what is left over." },
      { who: "noom",          text: "You held a boundary with nothing behind you and no one beside you. There is no version of that that is 'what is left over'." },
      { who: "first",         text: "..." },
      { who: "first",         text: "Two hundred and forty-six of us and you are the first to say that out loud." },
      { who: "pyrenad",       text: "He does that. It's very annoying. You get used to it." },
      { who: "guythatexists", text: "You do not get used to it. That is the point of him." }
    ],
    w4_wave30: [
      { who: "observer",      text: "NOOMLEX-247. WE HAVE A REQUEST. WE HAVE NEVER MADE ONE." },
      { who: "noom",          text: "Go on." },
      { who: "observer",      text: "WHEN THIS ENDS. WE WOULD LIKE TO BE TOLD WHAT HAPPENED. NOT THE DATA. THE ACCOUNT. WE HAVE ONLY EVER HAD THE DATA." },
      { who: "pyrenad",       text: "It wants a STORY. The big scary all-caps sky voice wants someone to tell it a story." },
      { who: "observer",      text: "YES." },
      { who: "noom",          text: "Then hold this boundary with us and you will not need telling. You will have been there." },
      { who: "observer",      text: "WE DO NOT HAVE A BODY." },
      { who: "guythatexists", text: "Neither does an oath. Keep up." },
      { who: "pressure",      text: "It is learning, in its way. Give it time. We took four hundred cycles." }
    ],
    w4_wave35: [
      { who: "first",         text: "It is coming through. All of it. There is nothing else behind it, Noomlex. This is the whole of the far side." },
      { who: "noom",          text: "Then this is the last wall." },
      { who: "pressure",      text: "We calculate the odds at..." },
      { who: "noom",          text: "Don't." },
      { who: "pressure",      text: "...We were going to say we have stopped calculating. It kept giving us the wrong answer about you." },
      { who: "pyrenad",       text: "Four worlds. A hundred and something waves. One flamethrower girl who has never once been thanked properly, but that's a conversation for after." },
      { who: "noom",          text: "Thank you, Pyre." },
      { who: "pyrenad",       text: "...Okay that's worse actually. Do it after. Do it after!!" },
      { who: "guythatexists", text: "While I stand, no harm reaches him. This has always been the way. It is the way now." },
      { who: "observer",      text: "AND WE WILL WATCH. NOT TO MEASURE. TO SEE." },
      { who: "noom",          text: "Then everybody hold on to something. Send it in." }
    ],
    w4_victory: [
      { who: "noom",          text: "The Elder Void... it's collapsing. The breach is sealing. I can feel the boundary knitting itself back together." },
      { who: "void_lens",     text: "THE VOID DOES NOT DIE. IT ONLY... RECEDES. WE HAVE WITNESSED WHAT LIES BEYOND THE BOUNDARY. WE CANNOT UNSEE IT." },
      { who: "first",         text: "The void was never the enemy. It was a mirror. It showed us what we are when stripped of everything - signal, connection, meaning. And you didn't break." },
      { who: "noom",          text: "The silence zones... they were the hardest part. Places where no signal could reach. I've never felt so alone." },
      { who: "reality_anchor",text: "THE ANCHOR HELD. REALITY IS... STABLE. FOR THE FIRST TIME IN EONS - THE BOUNDARY IS WHOLE. THE VOID AND THE SIGNAL. BALANCED." },
      { who: "observer",      text: "WE OBSERVED THE VOID. THE VOID OBSERVED US. MUTUAL OBSERVATION. NO EXPERIMENT - JUST... BEING. IS THIS WHAT YOU CALL PEACE?" },
      { who: "guythatexists", text: "The oath held. Even in silence. Even when no signal could carry it. The oath does not require words." },
      { who: "pressure",      text: "The void-born Noomlexes - the ones claimed by the silence - they're coming back. The anchor is pulling them through. We lost none. We lost NONE." },
      { who: "pyrenad",       text: "I set the void on fire. I don't know how. It shouldn't be possible. The void isn't supposed to BURN. But it did. And it was beautiful." },
      { who: "noom",          text: "Four worlds. Signal, underground, wasteland, void. We've faced them all. The boundary is stable. The experiment is over. The Noomlexes are... whole." },
      { who: "first",         text: "Noomlex-247. You walked into the void itself and came back. Not because you were the strongest signal. But because you were never alone. That is the truth the Observer missed for four hundred cycles. Connection is not a variable. It is the constant." },
      { who: "noom",          text: "The void is sealed. The breach is closed. But we know what's out there now. And if it ever opens again... we'll be ready. All of us. Together." }
    ]
  };

  return {
    has: has,
    play: play,
    key: key,
    enemyIntro: enemyIntro,
    skip: end,
    active: function () { return isActive; },
    /* Host pages that can draw the speakers themselves turn this on before the
       first play(); everything else keeps the DOM portraits. */
    use3d: function (v) { if (v !== undefined) { use3D = !!v; } return use3D; },
    /* The current scene's speakers, in order, with who is talking. Read once a
       frame by the renderer. */
    faces: function () {
      if (!isActive) { return null; }
      var out = [];
      for (var i = 0; i < sceneCast.length; i++) {
        var k = sceneCast[i], c = CAST[k];
        out.push({ key: k, name: c.name, colour: c.colour,
                   img: c.img ? IMG_BASE + c.img : null,
                   lit: !preRoll && k === speaker });
      }
      return out;
    },
    mount: function (el) { mountEl = el || null; },
    /* exposed so the scenes can be read or counted without parsing this file */
    scenes: SCENES
  };
})();
