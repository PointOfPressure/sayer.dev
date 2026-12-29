/* Brine's drawings.

   Monospace, the site's greys, and one warm ember for anything that is
   actually alight. Nothing here is fetched, nothing here is generated from an
   image, and nothing here touches the document unless it is handed an
   element. Every glyph in this file was placed by hand except the weather,
   the water and the perspective, which are drawn by rule because a rule is
   what they are.

   The one law, from docs/BRINE.md: art for the map and the moments, never for
   rooms and never while farming. Forty presses of a button must never produce
   a picture. Reaching something must.

   ---------------------------------------------------------------- the API

   BrineArt.ready()
       True. There is nothing to load and nothing to wait for. It exists so
       the game can guard its calls with one cheap check and fall back to its
       own strings if this file is not on the page.

   BrineArt.intro(el, opts)
       Plays the cold open into el and returns a handle. Sixty four seconds of
       the surface: the field, the pump house, the pumps stopping, the yard,
       the gate, the headframe, the shaft, the foot of the stair, and then the
       dark. Nine frames, each five to ten seconds, each one moving while it
       is up. It never waits for input, and any key or any pointer down ends
       it at once.

       It builds its own overlay inside el (absolutely positioned, black,
       z-index 6) and takes it away again when it finishes. If el computes to
       position:static it is set to relative for the duration and put back.

       opts.lines    replace the default script. An array of
                     { at: seconds, say: "..." }, in order. Pass [] for a
                     wordless open.
       opts.text     false to suppress the line entirely and drive the words
                     yourself. Default true.
       opts.onbeat   fn(beat) at each cue point. beat is
                     { at: seconds, cue: "pumps:run" | "pumps:stop" |
                       "motif:pumps" | "drip" | "stop:all", frame: "field" }.
                     This file makes no sound. Drive BrineCues off this.
       opts.done     fn(reason) when it ends. reason is "end" or "skip".
       opts.narrow   force the narrow drawings. Default: chosen by measuring
                     el, wide if the wide frames can be typed at 9px or more.
       opts.speed    time multiplier for testing. 1 is the real thing.
       opts.skippable  false to take the skip off altogether. Default true,
                     and then any key or any pointer down ends it, except in
                     the first second and a half, so the press that started
                     the way in cannot carry through and kill the minute.
       opts.baked    false to compose every frame live instead of playing the
                     bake. For testing the two against each other; there is no
                     reason to pass it in the game.

       The handle: { cancel(), skip(), elapsed(), running, length, baked,
       tooNarrow }. cancel() tears down silently and does not call done.
       skip() ends it and calls done("skip"). Both are safe to call twice.
       baked says whether it is playing baked frames or composing them.
       tooNarrow says the frame is so narrow that even the narrow drawings
       cannot be typed at four pixels; the sequence still plays, complete and
       unwrapped, but the game may prefer not to open with it.

   BrineArt.outro(el, opts)
       The bookend, same handle, same rules. opts.shape picks the ending and
       matches BrineCues.play("ending", { shape }):

         "out"     up the stair and out. The water on the bottom steps, the
                   shaft the other way with the daylight coming down it to
                   meet him, the yard in a winter afternoon with the shaft
                   capped and the office light still on and doing nothing, and
                   then the gate with the next man at it holding a lamp.
                   Twenty eight seconds, and the only daylight in the game.
         "doors"   he closed them. The doors barred with the water against
                   them, the 1986 order in the same words, and then the gate
                   with the next man. Twenty seconds.
         "under"   retired. The game has two endings now, and "under" is the
                   name of a level going under instead; see under() above.
                   The shape still plays if a saved run asks for it.

       Same opts.lines / opts.text / opts.onbeat / opts.done / opts.narrow.
       Its cue tokens are "ending:out", "ending:doors", "ending:under", one
       each, half a second in.

   BrineArt.map(state, opts)
       The mine, drawn to the state it is in, as a string. Pass the game's own
       S. It reads, all optional:

         state.levels     { 1: 1, 2: 1 }   which levels are open
         state.places     { cabin: 1 }     which places are cut
         state.leads      { g14: 1 }       which leads are held
         state.lost       { g14: 1 }       gone for good, whatever the water
                                           is doing. Optional: a place on a
                                           level the brine has taken reads as
                                           gone anyway
         state.brine      0 to 100         how far the water has come
         state.floodAt    { 2: 88, 3: 66, 4: 0 }   the brine each level goes
                                           under at. Defaults to the game's
                                           own numbers; pass it if they move
         state.flags.doors  "open" | "closed" | undefined
         state.kit.raft   truthy, so the flooded roads read as walkable

       Nothing is required. With an empty object it draws the mine blank,
       which is the first thing the player sees and has to be readable on its
       own. Twenty eight places on four levels, at the distances they are
       actually at, with the names staggered under them on two rows or three
       depending on how crowded the level is. A mark is * cut, o known, . a
       road you have no reason to walk, x gone. The waterline in the shaft is
       put where state.floodAt says it is rather than at a flat percentage of
       the drawing, so the plan never shows water standing in a level the game
       still lets you walk.

       The place ids are the game's own: cabin stables shaftfoot canteen
       airdoor winchhouse stair, pillar face store2 weighbridge powder g7
       chapel fall g14 ladder, sluice fanhouse pump2 office lodge sumpstair,
       cagefoot drowned facewest stall sump3. A place this file does not know
       is not drawn; the level's road still is. If those ids ever change,
       MAP_PLACES below is the one place to fix.

   BrineArt.under(level, state, wet, opts)
       A level going under, as one held frame. Act three, and the clearest
       thing in it: the water reaches a level and everything on it you did not
       get is finished.

       Drawn in the plan's own language rather than as a picture of its own,
       because the player has been reading that plan all game and this is the
       same road with the water on it. The level's heading, its road, its
       places at the distances they are at, and then two lines counting what
       is gone.

         level   1 to 4
         state   the game's S, read the same way map() reads it
         wet     0 the level as it was a second ago
                 1 the water in it, in from the deep end, and everything
                   uncut on it marked x
                 anything between: the line coming in along the road

       Step wet from 0 to 1 over two or three seconds and that is the whole
       beat. It is also moment("under", { level, state, wet }), which is the
       same call. It happens two or three times in a run and it is worth the
       interruption every time.

   BrineArt.moment(name, opts)
       One drawing, as a string. Names:

         the beats        body doors board cage book pumps stall sump water
                          lamp order
         act three        under            see under() above. Takes opts.level,
                          opts.state and opts.wet
         the cold open    field pumphouse yard gate headframe shaft foot
                          stair
         the bookend      footup yardout gateman under
         the endings      ending           opts.shape "out" | "doors" | "under"
         the gate screen  title headphones darkroom warning

       doors takes opts.closed (default true). cage takes opts.down (default
       false: at bank, gate up. true: on its side at the cage foot, drowned).
       gate takes opts.day (default false: night, lit from his car. true: the
       bookend, a winter afternoon, drawn whole) and opts.man (the next man at
       it with a lamp). book takes opts.rows, see below. board is tallies()
       and takes opts.n. gateman is the gate with both already set.
       Anything unknown returns null, so the game's own fallback still runs.

   BrineArt.tallies(n, opts)
       The board in the lamp room. Fourteen numbered hooks in a frame, n of
       them carrying a disc. opts.mine (or a plain true as the second
       argument) puts the mark under the fourteenth, for the moment it stops
       being a number. n clamps to 0..14.

   BrineArt.book(opts)
       The shift book, ruled from parts rather than drawn forty times.
         opts.title   the heading. Default "SHIFT BOOK".
         opts.sub     the line under it, e.g. a colliery and a year.
         opts.cols    [{ head: "NAME", w: 18 }, ...]. Default is the 1986
                      book: DATE, NAME, CHECK, DOWN, UP. A width is a minimum:
                      a column grows to hold the longest thing put in it,
                      because a ruled column that quietly cuts the end off a
                      name is the same failure as a footer written off the
                      bottom of the page.
         opts.rows    [["14.3.86", "TOLLEY J", "11", "0600", ""], ...]. A cell
                      left empty rules through as a blank in the column, which
                      is the whole point of the page.
         opts.note    a closing line at the foot, in the same flat hand, or
                      an array of them. It is written at the margin, so any
                      indent you want is the one you put in the string.
       This is the page the reveal is written on. Hand it the player's own
       record and it will set it like the company's. The ruling comes out in
       the company's red and the entries in grey, so ask for it with
       { html: true } if you want that.

   BrineArt.frame(name, opts)
       One still out of the cold open or the bookend, without playing
       anything. Names: field pumphouse yard gate headframe shaft foot stair
       dark footup yardout gateman under. opts.t picks a moment inside the
       frame in seconds, so the pumps can be caught mid stroke or four seconds
       after they stopped. Extra opts are passed to the scene, so
       frame("pumphouse", { t: 7, stopAt: 1 }) is the room six seconds dead
       and frame("shaft", { t: 4, up: true }) is the cage on the way back.

   BrineArt.fit(el, cols, rows)
       The font size in pixels at which a cols by rows drawing fits el, for a
       caller that wants to set the type itself. Returns 0 if el has no size.

   --------------------------------------------------------------- the width

   Every drawing exists at 76 columns and at 54, and the narrow one is a
   closer crop rather than the same picture squeezed. map(), moment(),
   tallies(), book() and frame() all take the same two options:

       opts.narrow   true for the 54 column drawing
       opts.cols     a width in columns; under 76 picks narrow

   Measured on the real page: the game's frame at 1440 gives the room column
   82 columns of 12px mono, and an iPhone 13 gives it 58 columns of 10.5px, so
   76 and 54 both clear their frame with a margin. The cold open owns the
   whole frame and picks by measuring the element it is handed.

   --------------------------------------------------------------- the colour

   Grey, one ember, one red, and two lightings.

   The way down is night. The alarm goes at ten past two in the morning and he
   is at the gate before three, in sleet, and the yard is lit by his own
   headlamps and a window somebody left on. Night is drawn by subtraction:
   night() takes away everything the lights do not reach, thinning to a dot at
   the edge of each one and leaving a skyline the eye has to work at. Almost
   none of the field frame is on the screen and that is the point of it.

   The way up is a winter afternoon, the only daylight anywhere in the game.
   Daylight is drawn by addition: nothing is masked, every line is there, and
   overcast() lays a flat even weight of sky behind it. Fullness is what
   daylight looks like in a monospace drawing. SCENE.gate takes opts.day for
   the second one, which is why the same gate is the bookend.

       BrineArt.EMBER      "#c9873c"   anything actually alight, and nothing
                                       else: the lamp, a lit window, the flame
                                       in the cage going down
       BrineArt.EMBER_DIM  "#7c5228"   what the flame lands on
       BrineArt.INK        "#c0453a"   the company's own red. The stamp on the
                                       1986 order, the ruling on the shift
                                       book, the plate on the tally board.
                                       Never anything else: not blood, not
                                       danger, not an ending, not the warning
                                       on the way in.

   Colour is carried in a mask beside the characters, so a drawing asked for
   as a string comes back as plain text and the same drawing asked for with
   { html: true } comes back with spans round the lit cells. The cold open
   uses the html path because it owns its own element. Ask for html on the
   order, the shift book and the tally board; the rest are grey either way.

   ------------------------------------------------------------- the timing

   The cold open, in seconds from the first frame:

     0.0   field       night, sleet, and two lights on the whole horizon: a
                       window left on and a lamp on the headgear. The wheel
                       turns. Almost nothing else is visible and that is the
                       frame
     7.0   pumphouse   inside, and the one lit room in it: four rams stroking,
                       the mains full, the gauge up
    15.0   stopping    the same room
    20.0                 THE PUMPS STOP. This is the moment. Fire
                         BrineCues.pumps("stop") on this beat and nothing
                         else. The rams settle, the gauge falls over two
                         seconds, the mains empty over three, and the heavy
                         rules thin, because what goes is the low end and the
                         room afterwards is thinner rather than louder.
    24.0   yard        the yard in the dark. His headlamps come in off the road
                       at 25.5, swing across, and settle by 27.5, and the yard
                       is only visible at all from the moment they do
    32.0   gate        the gate, lit from his car and black past it, open, and
                       further open at 35.5
    39.0   headframe   a shape against a sleeting sky with a lamp at the top
                       and a bulkhead at the bank. The winder is put in at
                       43.0 and the sheave turns
    47.0   shaft       the cage goes down. It passes the four insets at 48.0,
                       50.0, 52.0 and 54.0, and the script counts them a third
                       of a second behind
    56.5   foot        the bottom of the stair, the lamp lit
    60.0                 the lamp gutters and goes out over two seconds
    62.0   dark        two seconds of nothing
    64.0   end         done("end")

   BrineCues wants: pumps("run") at 0.0, motif("pumps") at 8.0, pumps("stop")
   at 20.0, play("drip") at 59.0, stop() at 63.5. That is the whole of it, and
   it is in BrineArt.OPEN_CUES so nothing has to be typed twice.

   BrineArt.OPEN_LENGTH is 64. BrineArt.WIDE and NARROW are 76 and 54.
   BrineArt.MOMENTS is the list moment() answers to.

   -------------------------------------------------------------- the bake

   The cold open and the bookend are baked. Everything in them is composed
   from parts, and a composition can come out at the wrong width or lose a
   character on a font whose metrics nobody tested. A baked frame cannot:
   what plays is the exact grid that was looked at.

   The frames live in assets/js/brine-art-baked.js and the page needs it:

     <script src="/assets/js/brine-art-baked.js"></script>

   Order does not matter, it only sets a global. Without it, or with a bake of
   the wrong version, or one that has nothing for this sequence at this width,
   the player composes live instead and nothing else changes.

   The bake is generated, never edited:

     node tools/bake-brine-art.mjs            write it
     node tools/bake-brine-art.mjs --check    bake to memory and diff it
                                              against the generator without
                                              writing anything

   Change a drawing in this file and run the baker again. It refuses to write
   a bake that does not match what the generator produces, so the two cannot
   drift.

   Ten frames a second, which carries the fastest thing in the minute (the
   mark travelling the winder rope, nine steps a second). Frames are deltas: a
   gap and a character per changed cell, so a frame that does not move costs
   nothing and a frame that does costs about eighty bytes. The whole thing is
   143 kB raw, 33 kB gzipped, 28 kB brotli, and decodes at six ten thousandths
   of a millisecond a frame against eight hundredths to compose one.

   What is not baked is everything that depends on live state and is composed
   per call by definition: the map, the level going under, the tally board,
   the shift book. Those have no bake and never will.

   ---------------------------------------------------------- the width, again

   Baking does not fix a container that is a different number of columns from
   the one the bake assumed, so the frame is still measured and the wide or
   narrow bake chosen from it. Below that, the type is scaled down until the
   drawing fits the width, and it is never allowed to wrap: a monospace
   drawing broken across lines is the ugliest failure there is and it is worse
   than the drawing being small. What is left over goes into black above and
   below. Under four pixels the handle says tooNarrow and the game can decide.

   ------------------------------------------------------------------ rules

   Reduced motion: this file does not check it and will not. The frames all
   play, at full length, on every machine. The only thing the query softens is
   the fade on the line of text, because that is a transition and not a frame.

   Harmless: loading this file draws nothing, adds no listener and touches no
   element. intro() and outro() are the only things here that know the
   document exists, and they only know the element they are handed. */
window.BrineArt = (function () {
  "use strict";

  var EMBER = "#c9873c";
  var EMBER_DIM = "#7c5228";
  /* The only other colour in the mine, and it belongs to the company. A rubber
     stamp, a signature, the ruling on a form. Never on anything else: not
     blood, not danger, not an ending, not the warning on the way in. */
  var INK = "#c0453a";
  var WIDE = 76, NARROW = 54;
  var W_ROWS = 22, N_ROWS = 18;

  /* ------------------------------------------------------------ the paper

     A grid of characters with a mask beside it. 1 is the flame, 2 is what the
     flame lands on, 3 is the company's ink and only ever appears on
     paperwork. Spaces are transparent when a sprite is stamped, so drawings
     layer. */

  function Grid(w, h) {
    this.w = w; this.h = h;
    this.c = []; this.e = []; this.no = [];
    for (var y = 0; y < h; y++) {
      var r = [], m = [];
      for (var x = 0; x < w; x++) { r.push(" "); m.push(0); }
      this.c.push(r); this.e.push(m);
    }
  }
  /* Weather is told to stay out of these. A drawing with snow inside it reads
     as dirt on the page rather than snow in the air. */
  Grid.prototype.keep = function (x, y, w, h) { this.no.push([x, y, x + w, y + h]); };
  Grid.prototype.kept = function (x, y) {
    for (var i = 0; i < this.no.length; i++) {
      var r = this.no[i];
      if (x >= r[0] && x < r[2] && y >= r[1] && y < r[3]) { return true; }
    }
    return false;
  };
  Grid.prototype.put = function (x, y, ch, em) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) { return; }
    this.c[y][x] = ch;
    this.e[y][x] = em || 0;
  };
  Grid.prototype.at = function (x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) { return " "; }
    return this.c[y][x];
  };
  Grid.prototype.text = function (x, y, s, em) {
    for (var i = 0; i < s.length; i++) { this.put(x + i, y, s.charAt(i), em); }
  };
  /* the same, but a space in the source leaves what is underneath alone */
  Grid.prototype.blit = function (x, y, s, em) {
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch !== " ") { this.put(x + i, y, ch, em); }
    }
  };
  /* stamp another grid in, mask and all, so a drawing that carries the
     company's red keeps it when it is used inside a scene */
  Grid.prototype.paste = function (x, y, o) {
    for (var j = 0; j < o.h; j++) {
      for (var i = 0; i < o.w; i++) {
        if (o.c[j][i] !== " ") { this.put(x + i, y + j, o.c[j][i], o.e[j][i]); }
      }
    }
  };
  Grid.prototype.art = function (x, y, lines, em) {
    for (var i = 0; i < lines.length; i++) { this.blit(x, y + i, lines[i], em); }
  };
  Grid.prototype.hline = function (x, y, n, ch, em) {
    for (var i = 0; i < n; i++) { this.put(x + i, y, ch, em); }
  };
  Grid.prototype.vline = function (x, y, n, ch, em) {
    for (var i = 0; i < n; i++) { this.put(x, y + i, ch, em); }
  };
  /* What a cell is drawn as. The drawings are typed in ASCII and a + - | =
     in a monospace font are separate marks with gaps round them, so an
     upright read as a dotted line and a frame as loose dashes. Out here a
     stroke becomes the box-drawing character cut to meet its neighbours,
     each + the junction its neighbours ask for, and .-- / '-- the rounded
     corner. A lone - or = (between letters, a minus) is left as it is. */
  var JOIN = { 15: "\u253c", 14: "\u2524", 13: "\u251c", 11: "\u2534", 7: "\u252c",
               5: "\u250c", 6: "\u2510", 9: "\u2514", 10: "\u2518", 12: "\u2502", 3: "\u2500",
               1: "\u2500", 2: "\u2500", 4: "\u2502", 8: "\u2502" };
  Grid.prototype.glyph = function (x, y) {
    var c = this.c, ch = c[y][x];
    if (ch === " " || !/[|\-=+.']/.test(ch)) { return ch; }
    var L = x > 0 ? c[y][x - 1] : " ", R = x < this.w - 1 ? c[y][x + 1] : " ";
    var U = y > 0 ? c[y - 1][x] : " ", D = y < this.h - 1 ? c[y + 1][x] : " ";
    if (ch === "|") { return "\u2502"; }
    if (ch === "-") { return (L === "-" || R === "-" || L === "+" || R === "+") ? "\u2500" : ch; }
    if (ch === "=") { return (L === "=" || R === "=" || L === "|" || R === "|") ? "\u2550" : ch; }
    if (ch === "+") {
      var k = ((U === "|" || U === "+") ? 8 : 0) + ((D === "|" || D === "+") ? 4 : 0) +
              ((L === "-" || L === "+" || L === "=") ? 2 : 0) + ((R === "-" || R === "+" || R === "=") ? 1 : 0);
      return JOIN[k] || ch;
    }
    if (ch === "." && (R === "-" || L === "-")) { return R === "-" ? "\u256d" : "\u256e"; }
    if (ch === "'" && (R === "-" || L === "-")) { return R === "-" ? "\u2570" : "\u256f"; }
    return ch;
  };
  Grid.prototype.str = function () {
    var out = [], y, x;
    for (y = 0; y < this.h; y++) {
      var s = "";
      for (x = 0; x < this.w; x++) { s += this.glyph(x, y); }
      s = s.replace(/\s+$/, "");
      out.push(s);
    }
    while (out.length && out[out.length - 1] === "") { out.pop(); }
    return out.join("\n");
  };
  Grid.prototype.html = function () {
    var out = [], y, x;
    for (y = 0; y < this.h; y++) {
      var line = "", run = "", em = 0;
      var last = this.w - 1;
      while (last >= 0 && this.c[y][last] === " " && !this.e[y][last]) { last--; }
      for (x = 0; x <= last; x++) {
        var m = this.e[y][x];
        if (m !== em) { line += wrap(run, em); run = ""; em = m; }
        run += esc(this.glyph(x, y));
      }
      line += wrap(run, em);
      out.push(line);
    }
    while (out.length && out[out.length - 1] === "") { out.pop(); }
    return out.join("\n");
  };
  function wrap(s, em) {
    if (!s) { return ""; }
    if (!em) { return s; }
    var c = em === 1 ? EMBER : em === 2 ? EMBER_DIM : INK;
    return '<span style="color:' + c + '">' + s + "</span>";
  }
  function esc(c) {
    return c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c;
  }

  function rep(ch, n) { var s = ""; for (var i = 0; i < n; i++) { s += ch; } return s; }
  function pad(s, n) { s = String(s); while (s.length < n) { s += " "; } return s.slice(0, n); }
  function padl(s, n) { s = String(s); while (s.length < n) { s = " " + s; } return s.slice(-n); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* A cheap fixed hash, so the sleet and the stubble are the same every run
     rather than boiling. Weather that reshuffles every frame reads as noise;
     weather that drifts reads as weather. */
  function hash(a, b) {
    var h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1)) | 0;
    h = h ^ (h >>> 15);
    h = Math.imul(h, 0x85ebca6b);
    h = h ^ (h >>> 13);
    h = Math.imul(h, 0xc2b2ae35);
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967296;
  }

  /* ------------------------------------------------------------ the weather

     Sleet across a Cheshire field in March, going right to left and down,
     because the wind on that flat comes off the Irish Sea. Thin: two strokes
     in a hundred cells. It has to sit behind the drawing, never in front of
     it. */
  function sleet(g, t, density, top, bottom) {
    var d = density === undefined ? 0.022 : density;
    top = top || 0; bottom = bottom === undefined ? g.h : bottom;
    /* whole cells only. There is no sub-cell position in a character grid, so
       a fractional drift just re-quantises the whole field every frame: it
       shimmers on the screen and it makes every baked frame a full one. */
    var drift = Math.floor(t * 7.5);
    for (var y = top; y < bottom; y++) {
      for (var x = 0; x < g.w; x++) {
        var sx = Math.floor(x + drift + y * 0.6);
        if (hash(sx, y) >= d) { continue; }
        /* two cells on the slant, so it reads as sleet going across rather
           than dust settled on the page. Never inside a drawing and never
           against its edge, which is what the solid test is for. */
        streak(g, x, y, bottom);
      }
    }
  }
  function solid(g, x, y) {
    var c = g.at(x, y);
    return c !== " " && c !== "." && c !== "'";
  }
  function streak(g, x, y, bottom) {
    for (var i = 0; i < 2; i++) {
      var px = x - i, py = y + i;
      if (py >= bottom || g.at(px, py) !== " " || g.kept(px, py)) { return; }
      if (solid(g, px - 1, py) || solid(g, px + 1, py) ||
          solid(g, px, py - 1) || solid(g, px, py + 1)) { return; }
      g.put(px, py, i ? "." : "'");
    }
  }

  /* Ploughed ground under snow, drawn by rule because perspective is a rule.
     The rows spread as they come forward. */
  function stubble(g, top, bottom, seed) {
    for (var y = top; y < bottom; y++) {
      var step = 3 + (y - top);
      var off = (seed || 0) + y * 5;
      for (var x = (off % step); x < g.w; x += step) {
        if (g.at(x, y) === " ") { g.put(x, y, "."); }
      }
    }
  }

  /* ------------------------------------------------------------- the light

     The way down happens at night and the way up happens in a winter
     afternoon, and that is the only time this game changes its light, so it
     is worth drawing rather than saying.

     Night is subtraction. A drawing at night is not a grey drawing on black:
     it is the small part of a drawing that something is throwing light on,
     and a suggestion of the rest that the eye has worked out for itself.
     Give night() the lights and it takes away everything they do not reach,
     thinning to a dot at the edge of each one rather than cutting at a line.
     A cell carrying the ember is never taken away, because that is the thing
     doing the lighting.

     Daylight is addition. On an overcast afternoon in Cheshire the light
     comes from the whole sky and nothing has an edge, so the drawing is all
     there, every line of it, with the sky carrying a flat even weight of its
     own. Fullness is what daylight looks like in a monospace drawing, and
     the contrast with the night frames is the point. */

  /* lights: [x, y, reach] each. ambient: how much of the rest survives as a
     dot, 0 for pitch black and about 0.12 for a night your eyes have had ten
     minutes to get used to. */
  function night(g, lights, ambient, soft) {
    ambient = ambient === undefined ? 0.10 : ambient;
    soft = soft || [];
    for (var y = 0; y < g.h; y++) {
      for (var x = 0; x < g.w; x++) {
        if (g.at(x, y) === " ") { continue; }
        if (g.e[y][x]) { continue; }               /* anything alight stays */
        var best = 9, i;
        for (i = 0; i < lights.length; i++) {
          var L = lights[i];
          var d = (Math.abs(x - L[0]) + Math.abs(y - L[1]) * 2.0) / L[2];
          if (d < best) { best = d; }
        }
        if (best < 1) { continue; }
        if (best < 1.3 && hash(x, y * 3) < 0.55) { g.put(x, y, "."); continue; }
        /* a skyline the eye has worked out for itself: a shape against a sky
           that is never quite black, carried by a few cells in a hundred */
        var p = ambient;
        for (i = 0; i < soft.length; i++) {
          var r = soft[i];
          if (x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3] && r[4] > p) { p = r[4]; }
        }
        if (hash(x * 5, y) < p) { g.put(x, y, "."); continue; }
        g.put(x, y, " ");
      }
    }
  }

  /* An overcast winter sky: flat, even, no weather in it, and nothing like
     the slanted streaks that sleet makes. Laid under the drawing, so every
     line of the drawing still sits on top of it. */
  function overcast(g, top, bottom, d) {
    d = d === undefined ? 0.10 : d;
    for (var y = top; y < bottom; y++) {
      for (var x = 0; x < g.w; x++) {
        if (g.at(x, y) !== " ") { continue; }
        if (g.kept(x, y)) { continue; }
        /* sky, not dirt: it never lands inside a drawing or against its edge,
           the same rule the weather goes by */
        if (solid(g, x - 1, y) || solid(g, x + 1, y) ||
            solid(g, x, y - 1) || solid(g, x, y + 1)) { continue; }
        if (hash(x * 13, y * 29) < d) { g.put(x, y, "."); }
      }
    }
  }

  /* Standing water. A surface line, then body underneath. The surface moves
     slowly; the body does not, because a mine's water does not have waves in
     it, it has a level. */
  function water(g, top, t, ch) {
    ch = ch || "~";
    for (var y = top; y < g.h; y++) {
      for (var x = 0; x < g.w; x++) {
        if (y === top) {
          var k = Math.floor(x * 0.5 + t * 1.4);
          g.put(x, y, (k % 4 === 0) ? "~" : "-");
        } else { g.put(x, y, ch); }
      }
    }
  }

  /* ------------------------------------------------------------ the parts

     Hand drawn, and reused. A sprite is an array of lines and a space in it
     is a hole, so they can be stamped over each other. */

  /* The sheave wheel, side on, with a hub and one marked diameter so it can be
     seen to turn. Eleven by six. The spoke is drawn by rotate(). */
  /* The sheave wheel, side on: a rim, a hub and one marked diameter that
     turns, because a wheel with eight spokes drawn at this size is a blob and
     a wheel with one spoke is legibly a wheel. Eleven wide, seven tall, hub
     at (5,3). A mark travels the rim as well, so the turn reads at a glance. */
  var WHEEL = [
    "    _____    ",
    "  /       \\  ",
    " /         \\ ",
    "|     +     |",
    " \\         / ",
    "  \\       /  ",
    "    -----    "
  ];
  var SPOKE = [
    [[0, -2], [0, -1], [0, 1], [0, 2]],
    [[2, -2], [1, -1], [-1, 1], [-2, 2]],
    [[-3, 0], [-2, 0], [-1, 0], [1, 0], [2, 0], [3, 0]],
    [[-2, -2], [-1, -1], [1, 1], [2, 2]]
  ];
  var SPOKE_CH = ["|", "/", "-", "\\"];
  var RIM = [[6, 0], [10, 1], [12, 3], [10, 5], [6, 6], [2, 5], [0, 3], [2, 1]];
  function wheel(g, x, y, phase) {
    g.art(x, y, WHEEL);
    /* the spoke stands up or lies down, and the mark on the rim carries the
       turn. At this size a diagonal spoke lies along the rim and reads as a
       broken wheel, so the wheel never has one. */
    var p = (((Math.floor(phase) % 2) + 2) % 2) ? 2 : 0;
    var arm = SPOKE[p], ch = SPOKE_CH[p], i;
    for (i = 0; i < arm.length; i++) { g.put(x + 6 + arm[i][0], y + 3 + arm[i][1], ch); }
    var r = RIM[((Math.floor(phase * 2) % 8) + 8) % 8];
    g.put(x + r[0], y + r[1], "o");
    g.keep(x, y, 13, 7);
  }

  /* The headframe, side elevation, the way one stands: two braced front legs
     over the shaft and one long backstay raking down to the winding house,
     which is what takes the pull of the rope. The sheave goes on top of it
     separately, so it can turn. Twenty seven wide, twelve tall, and the last
     row is the ground. */
  var HEADFRAME = [
    "     +-----------+         ",
    "     |\\    |    /|\\        ",
    "     | \\   |   / | \\       ",
    "     |  \\  |  /  |  \\      ",
    "     |   \\ | /   |   \\     ",
    "     |    \\|/    |    \\    ",
    "     |    /|\\    |     \\   ",
    "     |   / | \\   |      \\  ",
    "     |  /  |  \\  |       \\ ",
    "     | /   |   \\ |        \\",
    "     |/    |    \\|         |",
    "     +-----------+         "
  ];
  /* the same frame, cropped short, for a narrow screen: the same thing seen
     from closer to, which is what a narrower frame actually is */
  var HEADFRAME_N = [
    "     +-----------+        ",
    "     |\\    |    /|\\       ",
    "     | \\   |   / | \\      ",
    "     |  \\  |  /  |  \\     ",
    "     |   \\ | /   |   \\    ",
    "     |   / | \\   |    \\   ",
    "     |  /  |  \\  |     \\  ",
    "     | /   |   \\ |      \\ ",
    "     +-----------+       |"
  ];
  var HF_W = 27, HF_H = 12, HF_H_N = 9;
  var HF_HUB = 11;                  /* the leg centre, and the shaft under it */
  /* the wheel sits on the legs, hub over the shaft */
  function headframe(g, x, y, phase) {
    var narrow = g.w < 64;
    wheel(g, x + HF_HUB - 6, y - 7, phase);
    g.art(x, y, narrow ? HEADFRAME_N : HEADFRAME);
    g.keep(x + 4, y, 20, narrow ? HF_H_N : HF_H);
  }
  function hfH(g) { return g.w < 64 ? HF_H_N : HF_H; }

  var WINDER = [
    " ______________ ",
    "|              |",
    "|              |",
    "+--------------+"
  ];

  /* A triple throw ram pump, side on. Flywheel and crank at the top, a rod
     down to the crosshead, the ram in its cylinder, the rising main going up
     through the roof. Nine wide, eleven tall. The rod, the crosshead and the
     wheel are moved by the scene. */
  var PUMP = [
    "   |||   ",
    " .-----. ",
    " | ( ) | ",
    " '--+--' ",
    "    |    ",
    "    |    ",
    "  [===]  ",
    "    |    ",
    " +-----+ ",
    " |     | ",
    " +-----+ "
  ];

  /* The cage: a steel box in the shaft guides, bonnet on top, the rope to a
     capel above it, a gate across the front. Thirteen by seven. */
  var CAGE = [
    "     |     ",
    "    /-\\    ",
    "  +-----+  ",
    "  |. . .|  ",
    "  |. . .|  ",
    "  |_____|  ",
    "  '     '  "
  ];

  /* A carbide lamp: brass, a reflector, the burner and the flame. */
  var LAMP = [
    "    .-.    ",
    "   ( * )   ",
    "  '-----'  ",
    "  |     |  ",
    "  |     |  ",
    "  |_____|  ",
    "   |___|   "
  ];

  /* A man, standing, seen at a distance and never closer. No face, no hands.
     Coat, cap, boots, and the lamp low at his side. */
  var MAN = [
    "  ___  ",
    " /   \\ ",
    "|     |",
    "|     |",
    "|_| |_|"
  ];

  /* ------------------------------------------------------------ the scenes

     Each is drawn to whatever grid it is given, at time t seconds into its
     own frame. Wide and narrow are different crops, not the same crop
     squeezed, so they are written out separately where they differ. */

  var SCENE = {};

  /* 1. The field, at ten past two in the morning. Flat ground, a hedge across
        it, three bare poplars and the works low on the horizon. It is night
        and it is sleeting, so almost none of that is visible: a light left on
        in the office, a lamp on the headgear, and as much of the skyline as
        an eye that has been out in it for a minute can make out. The wheel
        turns, because the pumps are running, which is the only thing this
        place still does and the only thing about to stop. */
  SCENE.field = function (g, t, o) {
    var wide = g.w >= 64;
    var hz = wide ? 13 : 11;                       /* the hedge, and the horizon */
    var wx = wide ? 47 : 28;                       /* where the works stand */

    /* the works: headgear, the winder shed, the office with a light in it */
    g.art(wx, hz - 6, [
      "  .-.     ",
      " ( | )    ",
      "  '-'     ",
      "  /|\\     ",
      " / | \\ ___",
      "/  |  \\|  |"
    ]);
    g.put(wx + 3, hz - 5, ["|", "/", "-", "\\"][Math.floor(t * 2.2) % 4]);
    g.put(wx + 10, hz - 1, "#", 1);                /* the light left on in the office */
    g.put(wx + 5, hz - 6, "o", 2);                 /* the lamp on the headgear */
    /* a chimney behind, and its smoke going flat in the wind */
    g.vline(wx - 7, hz - 5, 5, "|");
    g.put(wx - 7, hz - 6, "_");
    for (var sx2 = 0; sx2 < 9; sx2++) {
      var sy = hz - 7 - Math.round(sx2 * 0.35) + (Math.sin(t * 0.9 + sx2 * 0.5) > 0 ? 0 : 1);
      if (g.at(wx - 9 - sx2, sy) === " ") { g.put(wx - 9 - sx2, sy, "."); }
    }

    /* the hedge, and three poplars standing out of it */
    g.hline(0, hz, g.w, "-");
    var trees = wide ? [6, 18, 30] : [4, 15];
    for (var i = 0; i < trees.length; i++) {
      var tx = trees[i];
      g.blit(tx - 1, hz - 5, "\\|/");
      g.blit(tx - 1, hz - 4, " | ");
      g.vline(tx, hz - 3, 3, "|");
      g.put(tx, hz, "+");
    }
    for (var x = 0; x < g.w; x++) {
      if (g.at(x, hz - 1) !== " ") { continue; }
      var v = hash(x, 3);
      if (v < 0.72) { g.put(x, hz - 1, v < 0.24 ? "'" : ","); }
    }

    /* the field, in furrows that spread as they come forward. Rows, not
       noise: a ploughed field under snow is stripes and nothing else */
    var rows = g.h - 2 - hz;
    for (var fy = hz + 2; fy < g.h - 1; fy += 3) {
      /* a furrow: a long broken rule, not a row of dots */
      for (var fx = 0; fx < g.w; fx++) {
        if (hash(fx * 3, fy) < 0.62) { g.put(fx, fy, "-"); }
      }
    }
    for (var dy = hz + 1; dy < g.h - 1; dy++) {
      for (var dx = 0; dx < g.w; dx++) {
        if (g.at(dx, dy) === " " && hash(dx * 11, dy * 5) < 0.10) { g.put(dx, dy, "."); }
      }
    }
    g.hline(0, g.h - 1, g.w, "_");
    sleet(g, t, 0.060, 0, hz - 7);
    sleet(g, t, 0.045, hz - 7, g.h - 1);
    /* and then take the night off it. Two lights on the whole horizon, a
       skyline you have to work at, and a field you can only just tell is a
       field */
    night(g, [[wx + 10, hz - 1, 8], [wx + 3, hz - 5, 6]], 0.07, [
      [0, hz - 1, g.w - 1, hz, 0.42],              /* the hedge, and the line of it */
      [wx - 10, hz - 7, wx + 12, hz, 0.34]         /* the works, as a shape */
    ]);
  };

  /* 2 and 3. The pump house. Four rams on a concrete bed, the rising mains
        going up through the roof, a gauge on the wall. The strokes are
        staggered by a quarter of a period so the room has a rhythm and not a
        pulse. After the stop the wheels hold, the crossheads settle, the
        gauge falls over two seconds, the mains empty over three, and the
        heavy rules thin, because what leaves the room is the low end. */
  SCENE.pumphouse = function (g, t, o) {
    var stopAt = (o && o.stopAt !== undefined) ? o.stopAt : -1;
    var stopped = stopAt >= 0 && t >= stopAt;
    var since = stopped ? t - stopAt : 0;
    var wide = g.w >= 64;
    var n = wide ? 4 : 2;
    var gap = wide ? 16 : 20;
    var x0 = wide ? 2 : 3;
    var top = 2, floor = g.h - 4;

    var heavy = stopped && since > 1.4 ? "-" : "=";
    g.hline(0, top - 1, g.w, heavy);               /* the roof */
    g.hline(0, floor, g.w, heavy);                 /* the bed */
    g.hline(0, floor + 1, g.w, stopped && since > 1.4 ? " " : "=");

    for (var i = 0; i < n; i++) {
      var px = x0 + i * gap;
      var ph = (t / 1.15 - i * 0.25) * Math.PI * 2;
      var s = stopped ? 0 : (Math.sin(ph) > 0 ? 1 : 0);
      /* the flywheel, and the crank pin going round the rim of it */
      g.art(px, top + 1, [
        "  .-----.  ",
        " /       \\ ",
        "|    +    |",
        " \\       / ",
        "  '-----'  "
      ]);
      /* one diameter and the crank pin. A flywheel this size can carry a
         cross or a blur and nothing in between, so it carries a cross */
      var spin = stopped ? 2 : Math.floor(t * 5 - i * 1.3);
      var p4 = ((spin % 4) + 4) % 4;
      if (p4 % 2 === 0) { g.put(px + 5, top + 2, "|"); g.put(px + 5, top + 4, "|"); }
      else { g.text(px + 2, top + 3, "---"); g.text(px + 6, top + 3, "---"); }
      var pin = [[9, 3], [5, 5], [1, 3], [5, 1]][p4];
      g.put(px + pin[0], top + pin[1], "o");
      /* the rod down to the crosshead, and the crosshead in its slides */
      g.vline(px + 5, top + 6, 1 + s, "|");
      g.text(px + 3, top + 7 + s, "[===]");
      g.vline(px + 5, top + 8 + s, floor - top - 9 - s, "|");
      /* the ram in the cylinder, on its bedplate */
      g.art(px + 2, floor - 4, [
        " +-----+ ",
        " |     | ",
        " |     | ",
        " +-----+ "
      ]);
      g.put(px + 5, floor - 3, s ? "|" : "#");
      g.put(px + 5, floor - 2, "#");
      g.text(px + 1, floor - 1, "=========");
      /* the rising main: off the side of the cylinder, up through the roof.
         Full while it pumps, and empty three seconds after it does not */
      var full = stopped ? (since > 3 ? 0 : since > 1.2 ? 1 : 2) : 2;
      var mx = px + 13;
      if (full) {
        for (var my = top - 1; my < floor - 3; my++) { g.put(mx, my, full === 2 ? "|" : ":"); }
        g.put(mx, floor - 3, "+");
        g.text(px + 9, floor - 3, "----");
      } else {
        g.text(px + 9, floor - 3, "----");
      }
    }

    /* the gauge on the end wall */
    /* the bulkhead over the door. It is on the mains, not on the pumps, so
       when they go it stays on: what leaves the room is the noise */
    g.put(2, top, "#", 1);
    g.put(1, top, "'", 2); g.put(3, top, "'", 2);

    var gx = g.w - (wide ? 12 : 11), gy = top + 2;
    g.art(gx, gy, [
      " .-----. ",
      "|       |",
      "|   +   |",
      "|       |",
      " '-----' "
    ]);
    var needle = stopped ? clamp(1 - since / 2, 0, 1) : 0.70 + 0.08 * Math.sin(t * 5.2);
    if (needle > 0.66) { g.put(gx + 5, gy + 1, "/"); }
    else if (needle > 0.33) { g.put(gx + 4, gy + 1, "|"); }
    else { g.put(gx + 3, gy + 3, "/"); }
    g.text(gx + 1, gy + 5, " P S I ");

    /* the last of it, going back down the well */
    if (stopped && since > 3.4 && since < 9) {
      var d = Math.floor((since - 3.4) * 2.5) % 5;
      if (d === 0) { g.put(x0 + 13, top + 3, "."); }
      if (d === 2) { g.put(x0 + 13, top + 8, "."); }
    }
  };

  /* 4. The yard, before three in the morning, from inside the gate. Nothing
        is lit but a window somebody left on and a lamp on the headgear, so
        for the first second and a half there is almost nothing to see. Then
        his headlamps come in off the road, swing across, and settle, and the
        yard exists: the headgear over the shaft, the winding house, the
        office, a tub standing where it was left. He is the light. */
  SCENE.yard = function (g, t, o) {
    var wide = g.w >= 64;
    var gr = g.h - 3;                              /* the ground line */
    var hx = wide ? 24 : 14;
    headframe(g, hx, gr - hfH(g) + 1, 0);
    if (wide) {
      /* the winding house, off to one side, which is where the rope goes */
      g.art(53, gr - 4, WINDER);
      g.text(54, gr - 5, "winding house");
      wheelSmall(g, 60, gr - 2, 0);
      /* the office, one storey, brick, with a window that can be lit */
      g.art(1, gr - 6, [
        " ____________ ",
        "|            |",
        "|   +--+     |",
        "|   |  |     |",
        "+------------+"
      ]);
      /* a tub off the road, standing where it was left */
      g.text(68, gr - 2, " ____ ");
      g.text(68, gr - 1, "|____|");
    } else {
      g.art(0, gr - 5, [
        " ________ ",
        "|        |",
        "|  +--+  |",
        "|  |  |  |",
        "+--------+"
      ]);
      g.art(g.w - 12, gr - 3, ["  ____  ", " /    \\ ", "--------"]);
    }
    g.hline(0, gr, g.w, "_");
    for (var x = 0; x < g.w; x++) {
      if (g.at(x, gr + 1) === " " && hash(x, 17) < 0.14) { g.put(x, gr + 1, "."); }
    }

    /* the light somebody left on in the office, which is the only thing lit
       in the yard until he gets there */
    var wx = wide ? 5 : 4, wy = gr - 3;
    g.put(wx, wy, "#", 1); g.put(wx + 1, wy, "#", 1);
    /* the lamp on the headgear */
    g.put(hx + HF_HUB, gr - hfH(g) - 6, "o", 2);

    /* him arriving. The headlamps come in off the road at a second and a
       half, swing across the yard, and settle low on the left, and the yard
       is only visible at all from the moment they do. */
    var lights = [[wx, wy, 9], [hx + HF_HUB, gr - hfH(g) - 6, 7]];
    var beam = 0;
    if (t >= 1.5) {
      beam = clamp((t - 1.5) / 2.0, 0, 1);
      var bx = Math.round(g.w * 0.92 - (g.w * 0.92 - (wide ? 19 : 12)) * beam);
      for (var i = 0; i < 9; i++) {
        if (g.at(bx + i - 4, gr - 1) === " ") { g.put(bx + i - 4, gr - 1, "-", 2); }
      }
      g.put(bx - 5, gr, "#", 1); g.put(bx - 7, gr, "#", 1);
      lights.push([bx, gr - 3, 9 + 25 * beam]);
    }
    sleet(g, t, beam > 0.4 ? 0.075 : 0.035, 0, gr - 1);
    /* the night, and what is left of the yard under it */
    night(g, lights, 0.06, [
      [hx, gr - hfH(g) - 7, hx + 26, gr, 0.30],    /* the headgear, as a shape */
      [0, gr, g.w - 1, gr + 1, 0.34]               /* and the ground he is on */
    ]);
  };

  /* 5. The gate. Palisade both sides, a leaf standing open, the chain off the
        post and the notice wired to it. It is open when you get there, and at
        three and a half seconds it is further open, because the wind is
        behind it.

        Two lightings. On the way down it is night and his car is behind him,
        so the gate and the notice are lit and there is nothing past them at
        all. opts.day is the bookend: the same gate in a winter afternoon,
        drawn whole, with the works visible beyond it, which is the only
        daylight anywhere in the game. */
  SCENE.gate = function (g, t, o) {
    var wide = g.w >= 64;
    var gr = g.h - 3;
    var top = gr - 10;
    var post = wide ? 16 : 10;
    var span = wide ? 34 : 24;                     /* the width of the opening */
    var post2 = post + span;
    /* the gate is hinged on the near post and swung into the yard, so in
       elevation it foreshortens to a band of pales beside it. At three and a
       half seconds it is further open, because the wind is behind it. */
    var leaf = t >= 3.5 ? 4 : 9;

    /* a palisade is spaced pales on two rails, not a wall */
    function fence(x0, x1) {
      for (var x = x0; x < x1; x += 2) { g.vline(x, top + 2, gr - top - 2, "|"); }
      g.hline(x0, top + 3, x1 - x0, "-");
      g.hline(x0, gr - 2, x1 - x0, "-");
    }
    fence(1, post - 1);
    fence(post2 + 2, g.w - 1);
    /* the two posts, set in concrete */
    g.vline(post, top, gr - top, "|");
    g.vline(post2, top, gr - top, "|");
    g.put(post, top, "+"); g.put(post2, top, "+");
    g.text(post - 1, gr, "###"); g.text(post2 - 1, gr, "###");
    /* the leaf, standing open, and its top and bottom rails */
    for (var i = 1; i <= leaf; i += 2) { g.vline(post + i, top + 3, gr - top - 4, "|"); }
    g.hline(post + 1, top + 2, leaf, "="); g.hline(post + 1, gr - 1, leaf, "=");

    /* the notice, wired to the far post */
    var nx = post2 - (wide ? 24 : 17), ny = top + 1;
    if (wide) {
      g.art(nx, ny, [
        "+---------------------+",
        "|  CORRIE VALE  No. 3 |",
        "|  NO  ADMITTANCE     |",
        "+---------------------+"
      ]);
    } else {
      g.art(nx, ny, [
        "+--------------+",
        "| CORRIE VALE 3|",
        "| NO ADMITTANCE|",
        "+--------------+"
      ]);
    }

    /* the chain, off the far post, moving in the wind */
    var sw = Math.sin(t * 1.7) > 0 ? 1 : 0;
    g.put(post2 - 1, top + 5, "o");
    g.put(post2 - 1 - sw, top + 6, sw ? "/" : "|");
    g.put(post2 - 1 - sw, top + 7, sw ? "/" : "|");
    g.put(post2 - 1 - sw * 2, top + 8, "o");

    /* the works beyond the fence. Only in daylight: at night there is nothing
       out there at all and drawing it would be a lie about how dark it is */
    if (o && o.day) {
      if (wide) { g.art(post + 20, top - 6, [" .-. ", "( | )", " /|\\ ", "/ | \\"]); }
      else { g.art(post + 12, top - 5, [" .-. ", "( | )", " /|\\ "]); }
    }

    g.hline(0, gr, g.w, "_");
    for (var fy = gr + 1; fy < g.h; fy++) {
      for (var fx = 0; fx < g.w; fx++) { if (hash(fx * 3, fy) < 0.22) { g.put(fx, fy, "-"); } }
    }

    if (o && o.day) {
      /* the bookend. A winter afternoon on the Cheshire flat: the light comes
         off the whole sky, nothing has an edge, and the drawing is all there,
         which is the only time in the game that it is. */
      overcast(g, 0, top + 1, 0.11);
      if (o.man) { manAtGate(g, post + 8, gr); }
      return;
    }

    /* the way down. His car is behind him on the road, so the gate and the
       notice are lit and there is nothing at all past them. */
    sleet(g, t, 0.075, 0, gr);
    night(g, [[post + Math.floor(span / 2), gr - 4, 26]], 0.05, [
      [0, gr, g.w - 1, g.h - 1, 0.30]
    ]);
    if (o && o.man && t >= 1.5) { manAtGate(g, post + 8, gr); }
  };

  function manAtGate(g, x, gr) {
    g.art(x, gr - 5, MAN);
    g.put(x + 9, gr - 2, "o", 1);                  /* the lamp, lit, at his side */
    g.put(x + 9, gr - 3, "'", 2);
    g.put(x + 8, gr - 3, "'", 2); g.put(x + 10, gr - 3, "'", 2);
  }

  /* 6. The headframe, close, from the side, in the dark. The shaft goes down
        under the legs, the rope goes over the sheave and back to the drum in
        the winding house, and the winder is put in at four seconds. What is
        lit is the lamp on the headgear and a bulkhead over the gate at the
        bank; the rest of the frame is a shape against a sleeting sky. */
  SCENE.headframe = function (g, t, o) {
    var wide = g.w >= 64;
    var gr = g.h - (wide ? 4 : 3);
    var hx = wide ? 6 : 2, hy = gr - hfH(g) + 1;
    var running = (o && o.running !== undefined) ? o.running : (t >= 4);
    headframe(g, hx, hy, running ? t * 3.2 : 1);
    var hub = hx + HF_HUB;

    if (wide) {
      g.art(g.w - 18, gr - 3, WINDER);
      g.text(g.w - 17, gr - 4, "winding house");
      wheelSmall(g, g.w - 11, gr - 2, running ? t * 3.2 : 1);
      /* the rope from the sheave over to the drum. It runs above the
         backstay, which is what the backstay is there to resist */
      rope(g, hub + 7, hy - 4, g.w - 13, gr - 2, running ? t : -1);
    }
    /* the rope down the shaft, over the frame's own centre line */
    for (var y = hy + 1; y < gr; y++) {
      g.put(hub, y, running ? ((Math.floor(y - t * 9) % 3 === 0) ? ":" : "|") : "|");
    }
    g.hline(0, gr, g.w, "=");
    /* the collar, and the shaft going out of the bottom of the drawing */
    g.text(hub - 5, gr, "+---------+");
    g.text(hub - 5, gr + 1, "|         |");
    g.text(hub - 5, gr + 2, "|         |");
    g.put(hub, gr + 1, running ? ":" : "|"); g.put(hub, gr + 2, "|");
    if (wide) { g.text(hub + 10, gr + 2, "four hundred feet of it"); }
    /* a lamp on the headgear and a bulkhead over the gate at the bank, which
       between them are the whole of the light on this frame */
    g.put(hub - 6, hy - 1, "o", 2);
    g.put(hub - 6, gr - 1, "#", 1);
    sleet(g, t, 0.075, 0, gr - 1);
    night(g, [[hub, hy - 4, 15], [hub - 6, gr - 1, 17]], 0.05, [
      [hx, hy - 8, hx + 27, gr, 0.30],             /* the frame, as a shape */
      [0, gr, g.w - 1, g.h - 1, 0.30]
    ]);
  };

  function wheelSmall(g, x, y, phase) {
    g.text(x - 2, y, "( " + ["|", "/", "-", "\\"][((Math.floor(phase) % 4) + 4) % 4] + " )");
  }
  /* A wire rope, drawn at the angle it actually lies at. When the winder is
     in, a mark travels along it, which is the only way a rope shows it is
     moving. */
  function rope(g, ax, ay, bx, by, t) {
    var n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
    var slope = Math.abs((by - ay) / (bx - ax || 1));
    var ch = slope < 0.45 ? "-" : slope < 1.6 ? "\\" : "|";
    for (var i = 0; i <= n; i++) {
      var x = Math.round(ax + (bx - ax) * i / n), y = Math.round(ay + (by - ay) * i / n);
      if (g.at(x, y) !== " ") { continue; }
      g.put(x, y, (t >= 0 && (i + Math.floor(t * 9)) % 6 === 0) ? "o" : ch);
    }
  }

  /* 7. The shaft, in section, with the cage going down it. Guides both sides,
        buntons across it, the four insets, and the water standing at the
        bottom where it has always stood. Four hundred feet in nine seconds.
        No rock texture: the rock is the black either side of the lining, and
        drawing it would only make noise. */
  SCENE.shaft = function (g, t, o) {
    var wide = g.w >= 64;
    var mid = Math.floor(g.w / 2);
    var left = mid - 7, right = mid + 7;
    var top = 1, bot = g.h - 2;
    var depth = (o && o.depth !== undefined) ? o.depth : clamp(t / 8.5, 0, 1);
    var up = o && o.up;
    var run = up ? 1 - depth : depth;
    var road = wide ? 13 : 8;

    /* the four insets, evenly down the shaft, worked out first so the lining
       can be cut for them. The cage passes one every two seconds, which is
       what the counting in the script is counting. */
    var ins = [], hgt = wide ? 3 : 2;
    for (var L = 0; L < 4; L++) {
      ins.push(top + Math.round((bot - top - 2) * (0.118 + L * 0.235)));
    }
    function open(y) {
      for (var i = 0; i < ins.length; i++) { if (y > ins[i] && y < ins[i] + hgt) { return true; } }
      return false;
    }

    /* the lining, and the guides the cage runs in */
    for (var y = top; y <= bot; y++) {
      if (!open(y)) { g.put(left, y, "|"); g.put(right, y, "|"); }
      g.put(left + 2, y, ":"); g.put(right - 2, y, ":");
    }
    for (var by = top + 4; by < bot; by += 6) {
      if (!open(by)) { g.hline(left + 3, by, right - left - 5, "-"); }
    }

    /* each inset: a road off each side, roof and floor, with the level on it */
    for (var k = 0; k < ins.length; k++) {
      var iy = ins[k];
      g.hline(left - road, iy, road, "_");
      g.hline(right + 1, iy, road, "_");
      g.hline(left - road, iy + hgt, road, "_");
      g.hline(right + 1, iy + hgt, road, "_");
      g.text(left - road - (wide ? 8 : 6), iy + 1, padl(String(k + 1), 2));
      g.text(left - road - (wide ? 8 : 6), iy + hgt, padl(String([110, 210, 310, 400][k]), 3) + (wide ? " ft" : ""));
      if (wide) { g.text(right + road + 2, iy + 2, ["the drift", "the galleries", "the sump", "the workings"][k]); }
    }

    /* the water at the bottom of it, which is what the pumps were for */
    for (var wx = left + 1; wx < right; wx++) { g.put(wx, bot - 1, ((wx + Math.floor(t * 2)) % 4 === 0) ? "~" : "-"); }
    g.hline(left + 1, bot, right - left - 1, "~");

    /* the rope, and the cage on it */
    var cy = top + Math.round((bot - top - 2) * run);
    for (var ry = top; ry < cy; ry++) {
      g.put(mid, ry, (Math.floor(ry + (up ? 1 : -1) * t * 11) % 3 === 0) ? ":" : "|");
    }
    g.art(left + 2, cy, CAGE);
    g.put(mid, cy + 4, "*", 1);                    /* his lamp, inside it */
    g.put(mid - 1, cy + 4, "'", 2); g.put(mid + 1, cy + 4, "'", 2);

    /* on the way up, the daylight comes down the shaft to meet him, and it
       is the first of it in six hours */
    if (up) {
      var lit = clamp((0.62 - run) / 0.62, 0, 1);
      for (var dy2 = top; dy2 < cy && dy2 < top + 8; dy2++) {
        for (var dx2 = left + 1; dx2 < right; dx2++) {
          if (g.at(dx2, dy2) !== " ") { continue; }
          if (hash(dx2 * 13, dy2 * 29) < lit * 0.5 * (1 - (dy2 - top) / 9)) { g.put(dx2, dy2, "."); }
        }
      }
    }

    var ft = Math.round(run * 400 / 5) * 5;
    g.text(g.w - 8, top, padl(String(ft), 4) + " ft");
  };

  /* 8. The foot of the stair. The last flight coming down out of the roof, the
        rails going off into the dark, and the lamp. At three and a half
        seconds it gutters and by five it is out, and what is left is the
        floor, because the feet know where that is. */
  SCENE.foot = function (g, t, o) {
    var wide = g.w >= 64;
    var gr = g.h - 2;
    var out = (o && o.out !== undefined) ? o.out : clamp((t - 3.4) / 1.8, 0, 1);
    var lit = 1 - out;
    var sx = wide ? 4 : 3;
    var steps = Math.floor((gr - 2) / 2);
    var lx = sx + steps * 2 + (wide ? 10 : 6), ly = gr - 5;

    /* the gallery: cut square, flat roof, flat floor, because that is what a
       machine that cuts salt leaves behind it */
    g.hline(1, 1, g.w - 2, "_");
    g.vline(1, 2, gr - 2, "|");
    g.vline(g.w - 2, 2, gr - 2, "|");
    g.hline(1, gr, g.w - 2, "_");

    /* the stair, coming down out of the roof and landing on the floor */
    for (var i = 0; i < steps; i++) {
      var sy = 1 + i * 2, cx = sx + i * 2;
      g.text(cx, sy, "__");
      g.put(cx + 2, sy, "|");
      g.put(cx + 2, sy + 1, "|");
    }
    g.text(sx + steps * 2, 2 * steps, "___");
    g.put(sx + steps * 2 + 2, 2 * steps + 1, "|");

    /* the rails, going away into it */
    for (var x = lx + 6; x < g.w - 3; x++) {
      g.put(x, gr - 1, "=");
      g.put(x, gr - 3, "=");
      if ((x - lx) % 4 === 0) { g.put(x, gr - 2, "|"); }
    }

    /* the lamp, and what the lamp is */
    if (lit > 0.05) {
      var flick = Math.sin(t * 9.1) + Math.sin(t * 3.7);
      g.put(lx, ly, (lit > 0.5 || flick > 0) ? "*" : ".", 1);
      g.put(lx, ly + 1, "|", 2);
      g.put(lx, ly + 2, "|", 2);
      if (lit > 0.35) { g.put(lx - 1, ly, "'", 2); g.put(lx + 1, ly, "'", 2); }
    }

    /* what the light reaches. Outside it the drawing thins to a dot and then
       to nothing, rather than being cut off along a line */
    var reach = 6 + lit * (wide ? 52 : 36);
    for (var y = 1; y <= gr; y++) {
      for (var x2 = 0; x2 < g.w; x2++) {
        if (g.at(x2, y) === " ") { continue; }
        var d = Math.abs(x2 - lx) + Math.abs(y - ly) * 1.5;
        if (d < reach) { continue; }
        if (d > reach + 14) { g.put(x2, y, " "); }
        else if (hash(x2, y) > 0.30) { g.put(x2, y, " "); }
        else { g.put(x2, y, "."); }
      }
    }
    /* the floor stays under him whatever happens to the lamp */
    if (out > 0.6) {
      for (var fx = 4; fx < g.w - 4; fx++) { if (hash(fx, 91) < 0.18) { g.put(fx, gr, "."); } }
    }
  };

  SCENE.dark = function (g, t, o) { /* nothing, on purpose */ };

  /* ------------------------------------------- the scenes the endings use */

  /* Up the stair, the water behind, coming out into an afternoon. */
  SCENE.footup = function (g, t, o) {
    SCENE.foot(g, 0, { out: 0 });
    var gr = g.h - 3;
    var wl = gr - Math.floor(t * 0.7);
    for (var y = Math.max(2, wl); y <= gr; y++) {
      for (var x = 2; x < g.w - 3; x++) {
        g.put(x, y, y === wl ? (((x + Math.floor(t * 2)) % 5 === 0) ? "~" : "-") : "~");
      }
    }
  };

  /* The yard again, from the shaft looking out, in the light that is left. No
     sleet: it has stopped, which is the only kindness in it. */
  SCENE.yardout = function (g, t, o) {
    var wide = g.w >= 64;
    var gr = g.h - 4;
    /* daylight, and the first of it in the game. Nothing is masked and
       nothing is a silhouette: the sky carries its own flat weight and every
       line of the yard is there, which is what an overcast afternoon looks
       like when the alternative has been six hours of lamp. */
    var hx = wide ? 24 : 14;
    headframe(g, hx, gr - hfH(g) + 1, 1);
    if (wide) {
      g.art(53, gr - 4, WINDER);
      g.text(54, gr - 5, "winding house");
      wheelSmall(g, 60, gr - 2, 0);
      g.art(1, gr - 6, [
        " ____________ ",
        "|            |",
        "|   +--+     |",
        "|   |  |     |",
        "+------------+"
      ]);
      g.keep(1, gr - 6, 14, 5);
      g.keep(53, gr - 5, 16, 6);
      /* the light somebody put on at half past two is still on, and in this
         light it is not doing anything */
      g.put(5, gr - 3, "#", 1); g.put(6, gr - 3, "#", 1);
    }
    g.hline(0, gr, g.w, "_");
    for (var x = 0; x < g.w; x++) { if (hash(x, 17) < 0.14) { g.put(x, gr + 1, "."); } }
    /* the shaft capped, and nobody going down it today */
    g.text(hx + HF_HUB - 5, gr, "###########");
    overcast(g, 0, gr, 0.11);
  };

  var SCENE_UNDER = function (g, t, o) {
    var gallery = MOMENT.stall(g.w >= 64);
    var lines = gallery.split("\n");
    g.art(0, 0, lines);
    var wl = g.h - Math.floor(t * 1.5);
    for (var y = Math.max(0, wl); y < g.h; y++) {
      for (var x = 0; x < g.w; x++) {
        g.put(x, y, y === wl ? (((x + Math.floor(t * 2)) % 5 === 0) ? "~" : "-") : "~");
      }
    }
  };
  SCENE.under = SCENE_UNDER;

  /* ---------------------------------------------------------- the moments

     One drawing each, and each one has to be worth the interruption. Wide is
     76 columns, narrow is 54, and the narrow one is a closer crop. */

  var MOMENT = {};

  /* The first body. He is sitting against a pillar with his legs out. What is
     drawn is the shape of a man in a jacket and boots and nothing else, and
     the pillar he is against, which is twenty feet through and square cut,
     because that is what holds the roof up. */
  /* The first body. He is sitting against a pillar with his legs out, and the
     salt has kept him, so the drawing is a shape in a jacket and a pair of
     boots and nothing else. The pillar is twenty feet through and square cut,
     which is what is holding the roof up while you look at him. */
  MOMENT.body = function (wide) {
    var g = new Grid(wide ? WIDE : NARROW, wide ? 17 : 17);
    var w = g.w, gr = g.h - 2;
    /* the gallery, cut square */
    g.hline(1, 1, w - 2, "_");
    g.vline(1, 2, gr - 1, "|");
    g.vline(w - 2, 2, gr - 1, "|");
    g.hline(1, gr, w - 2, "_");
    /* the pillar, filling the right of the frame, with the cut marks on it */
    var px = wide ? 56 : 45;
    g.vline(px, 2, gr - 2, "|");
    for (var y = 4; y < gr - 1; y += 4) { g.hline(px + 3, y, Math.min(12, w - px - 5), "."); }
    /* him, at the foot of it. Head down, shoulder against the salt, legs out
       along the floor, and the boots, which are the part you can put a year
       on. Drawn twice round so the coat has some thickness to it. */
    var art = [
      "                        ________ ",
      "                      /         \\|",
      "                     /           |",
      "                    |     .      |",
      "                     \\           |",
      "                      \\          |",
      "         _____________|          |",
      "        /             |          |",
      "       /              |          |",
      "  ____/_______________|          |",
      " |    |                          |",
      " |____|__________________________|"
    ];
    var bx = px - 33, by = gr - 12;
    g.art(bx, by, art);
    /* his lamp, out, and his tally, off him and on the floor */
    g.text(bx - 9, gr - 1, "(_)");
    g.put(bx - 14, gr - 1, "o");
    return g.str();
  };

  /* The sealed doors. A stopping built across the gallery to the roof, two
     steel leaves met in the middle of it, a wicket in the left one, and a bar
     across both. Shut, with the water standing against them, or back against
     the stopping with the road going through. */
  MOMENT.doors = function (wide, opts) {
    var shut = !(opts && opts.closed === false);
    var g = new Grid(wide ? WIDE : NARROW, wide ? 18 : 16);
    var w = g.w, gr = g.h - 2;
    g.hline(1, 1, w - 2, "_");
    g.vline(1, 2, gr - 1, "|");
    g.vline(w - 2, 2, gr - 1, "|");
    g.hline(1, gr, w - 2, "_");
    /* the stopping: an outline and its courses, not a wall of characters */
    var sx = 4, sw = w - 9;
    g.hline(sx, 2, sw, "-");
    g.vline(sx, 3, gr - 3, "|");
    g.vline(sx + sw - 1, 3, gr - 3, "|");
    for (var cy = 5; cy < gr - 1; cy += 3) { g.hline(sx + 1, cy, sw - 2, "-"); }
    /* the doorway in the middle of it */
    var dw = wide ? 32 : 24;
    var dx = sx + Math.floor((sw - dw) / 2), dt = 4;
    for (var y = dt; y < gr; y++) { for (var x = dx; x < dx + dw; x++) { g.put(x, y, " "); } }
    g.hline(dx, dt - 1, dw, "_");
    g.vline(dx, dt, gr - dt, "|");
    g.vline(dx + dw - 1, dt, gr - dt, "|");
    var mid = dx + Math.floor(dw / 2);
    if (shut) {
      /* the two leaves, met, each on three hinges, and the bar across both */
      g.vline(mid, dt, gr - dt, "|");
      g.hline(dx + 1, dt, dw - 2, "-");
      g.hline(dx + 1, gr - 1, dw - 2, "-");
      for (var h = dt + 2; h < gr - 1; h += 3) { g.put(dx + 1, h, "o"); g.put(dx + dw - 2, h, "o"); }
      /* the wicket in the left leaf, shut, with its own handle */
      var kx = dx + 3, ky = dt + 3;
      g.art(kx, ky, [" ______ ", "|      |", "|     o|", "|______|"]);
      /* the bar */
      g.hline(dx - 3, gr - 4, dw + 6, "#");
      g.put(dx - 4, gr - 4, "["); g.put(dx + dw + 3, gr - 4, "]");
      /* the water standing against them */
      for (var wy = gr - 1; wy <= gr; wy++) {
        for (var wx = 2; wx < w - 2; wx++) { g.put(wx, wy, wy === gr - 1 ? ((wx % 6 === 0) ? "~" : "-") : "~"); }
      }
    } else {
      /* both leaves back flat against the stopping, and the road through */
      g.hline(dx + 1, dt, 4, "-"); g.hline(dx + dw - 5, dt, 4, "-");
      for (var ly = dt + 1; ly < gr - 1; ly++) {
        g.put(dx + 1, ly, "|"); g.put(dx + 4, ly, "|");
        g.put(dx + dw - 5, ly, "|"); g.put(dx + dw - 2, ly, "|");
      }
      g.hline(dx + 1, gr - 1, 4, "-"); g.hline(dx + dw - 5, gr - 1, 4, "-");
      /* the rails going away through the opening */
      for (var rx = dx + 7; rx < dx + dw - 7; rx++) {
        g.put(rx, gr - 1, "=");
        g.put(rx, gr - 3, "=");
        if ((rx - dx) % 4 === 0) { g.put(rx, gr - 2, "|"); }
      }
    }
    return g.str();
  };

  /* The board in the lamp room. Fourteen numbered hooks in a frame. A disc on
     a hook is a man who came up. An empty hook is not.

     Composed rather than copied, so it reads at every count from nothing to
     thirteen to the one that is not on the board. */
  function tallies(n, opts) {
    if (opts === true) { opts = { mine: true }; }
    opts = opts || {};
    var total = 14;
    n = clamp(Math.round(n || 0), 0, total);
    var wide = !narrowWanted(opts);
    var cw = wide ? 5 : 3;                          /* the column each hook gets */
    var w = 4 + total * cw + 2;
    var g = new Grid(w, 9);
    /* the frame: a board screwed to the wall, with a top rail */
    g.hline(0, 0, w, "_");
    g.text(0, 1, "|" + rep(" ", w - 2) + "|");
    g.text(0, 2, "|" + rep("_", w - 2) + "|");
    for (var y = 1; y <= 7; y++) { g.put(0, y, "|"); g.put(w - 1, y, "|"); }
    g.hline(0, 8, w, "-"); g.put(0, 8, "+"); g.put(w - 1, 8, "+");
    for (var i = 0; i < total; i++) {
      var x = 3 + i * cw;
      var on = i < n;
      g.text(x, 1, padl(String(i + 1), cw - 1));    /* the number, cut in the wood */
      g.put(x + (cw >> 1), 3, "o");                 /* the hook */
      if (on) {
        if (wide) { g.text(x, 4, "(#)"); g.put(x + 1, 5, "'"); }
        else { g.text(x, 4, "#"); }
      }
    }
    /* the plate screwed to the board, in the company's ink, and the count in
       the same grey as everything else */
    g.text(2, 7, "CORRIE VALE No. 3", 3);
    g.text(21, 7, "LAMP ROOM    " + padl(String(n), 2) + " of " + total);
    if (opts.mine) {
      var mx = 3 + (total - 1) * cw + (cw >> 1);
      g.put(mx, 6, "^");
    }
    return out(g, opts);
  }

  /* The cage. At bank, gate up, waiting, with the rope on it. Or on its side
     at the cage foot with the water through it, which is where it ended. */
  /* The cage. At bank, in its guides, gate up, waiting, with the rope on it.
     Or over on its side at the cage foot with the water through it, which is
     where it ended up. */
  MOMENT.cage = function (wide, opts) {
    var down = opts && opts.down;
    var g = new Grid(wide ? WIDE : NARROW, wide ? 17 : 15);
    var w = g.w, gr = g.h - 2;
    var cw = wide ? 27 : 23;
    var cx = Math.floor((w - cw) / 2);
    if (!down) {
      /* the guides it runs in, from the top of the drawing down past it */
      g.vline(cx - 3, 1, gr - 1, "|"); g.vline(cx + cw + 2, 1, gr - 1, "|");
      /* the rope, and the capel it is socketed into */
      g.vline(cx + Math.floor(cw / 2), 1, 3, "|");
      g.text(cx + Math.floor(cw / 2) - 2, 4, " /|\\ ");
      /* the bonnet, the frame, two decks, and the gate raised on the front */
      g.hline(cx + 2, 5, cw - 4, "_");
      g.put(cx, 6, "/"); g.put(cx + cw - 1, 6, "\\");
      g.hline(cx + 1, 6, cw - 2, "_");
      g.hline(cx, 7, cw, "-"); g.put(cx, 7, "+"); g.put(cx + cw - 1, 7, "+");
      for (var y = 8; y < gr - 1; y++) { g.put(cx, y, "|"); g.put(cx + cw - 1, y, "|"); }
      g.hline(cx, gr - 1, cw, "-"); g.put(cx, gr - 1, "+"); g.put(cx + cw - 1, gr - 1, "+");
      var mid = Math.floor((8 + gr - 1) / 2);
      g.hline(cx, mid, cw, "-"); g.put(cx, mid, "+"); g.put(cx + cw - 1, mid, "+");
      /* the gate: a lattice across the front of the bottom deck, run up */
      for (var gx = cx + 2; gx < cx + cw - 2; gx += 3) {
        g.vline(gx, 8, mid - 8, "|");
      }
      g.hline(cx + 1, 9, cw - 2, "=");
      /* the bank it is standing at */
      g.hline(0, gr, w, "=");
      if (wide) { g.text(cx + cw + 5, gr - 1, "the bank"); }
    } else {
      /* over on its side, half in the water, at the foot of the shaft */
      var lines = [
        " +----+----+----+----+ ",
        " |    |    |    |    | ",
        "/|    |    |    |    |\\",
        "||    |    |    |    ||",
        "\\|    |    |    |    |/",
        " |    |    |    |    | ",
        " +----+----+----+----+ "
      ];
      g.art(Math.floor((w - 23) / 2), 2, lines);
      var wl = 8;
      for (var wy = wl; wy <= gr + 1; wy++) {
        for (var wx = 0; wx < w; wx++) { g.put(wx, wy, wy === wl ? ((wx % 6 === 0) ? "~" : "-") : "~"); }
      }
      if (wide) { g.text(2, 1, "the rope is not on it"); }
    }
    return g.str();
  };

  /* The shift book. Ruled from parts, because the reveal writes the player's
     own record onto this page and it has to set like the company's. */
  function bookGrid(opts) {
    opts = opts || {};
    var wide = !narrowWanted(opts);
    var cols = opts.cols;
    if (!cols) {
      cols = wide
        ? [{ head: "DATE", w: 10 }, { head: "NAME", w: 20 }, { head: "CHECK", w: 6 },
           { head: "DOWN", w: 7 }, { head: "UP", w: 7 }]
        : [{ head: "DATE", w: 9 }, { head: "NAME", w: 15 }, { head: "CK", w: 4 }, { head: "UP", w: 6 }];
    }
    var rows = opts.rows || [];
    /* A declared column width is a minimum, not a maximum. A ruled column
       that quietly cuts the end off a name is the same failure as a footer
       written off the bottom of the page: the form still looks like a form
       and the thing it was carrying is gone. So the columns grow to hold what
       is put in them, and nothing is ever lost. */
    var i, k, wide2 = [];
    for (i = 0; i < cols.length; i++) { wide2.push(Math.max(cols[i].w, String(cols[i].head).length + 1)); }
    for (k = 0; k < rows.length; k++) {
      for (i = 0; i < cols.length && i < rows[k].length; i++) {
        var cell = rows[k][i];
        if (cell === undefined || cell === null) { continue; }
        if (String(cell).length + 1 > wide2[i]) { wide2[i] = String(cell).length + 1; }
      }
    }
    cols = cols.map ? cols.map(function (c, j) { return { head: c.head, w: wide2[j] }; })
                    : cols;
    var inner = 0;
    for (i = 0; i < cols.length; i++) { inner += cols[i].w + 1; }
    var w = inner + 2;
    /* One closing line or several: a form usually has more than one thing to
       say at the foot of it. */
    var note = !opts.note ? [] : (typeof opts.note === "string" ? [opts.note] : opts.note);
    /* Count the page before drawing it. The heading rule, the title, the
       sub if there is one, the rule under it, the heads, the rule under
       those, the entries, the rule at the foot, and then a blank line and the
       note. Getting the sub wrong here wrote the note off the bottom of the
       grid, where put() dropped it without saying so. */
    /* the ruled box is w wide; the page can be wider, because a closing line
       sits under the rule rather than inside it and is regularly longer than
       the table it is closing */
    var pageW = w;
    for (i = 0; i < note.length; i++) { if (note[i].length > pageW) { pageW = note[i].length; } }
    var g = new Grid(pageW, 6 + rows.length + (opts.sub ? 1 : 0) + (note.length ? note.length + 1 : 0));
    var y = 0;
    g.hline(0, y, w, "_", 3); y++;
    g.put(0, y, "|", 3); g.put(w - 1, y, "|", 3);
    g.text(2, y, pad(opts.title || "SHIFT BOOK", inner - 2)); y++;
    if (opts.sub) {
      g.put(0, y, "|", 3); g.put(w - 1, y, "|", 3);
      g.text(2, y, pad(opts.sub, inner - 2)); y++;
    }
    /* the rule under the heading, and the column rules the whole way down */
    /* the ruling is printed and the entries are written, so the ruling is the
       one thing on the page in the company's own red */
    var rule = function (yy, ch) {
      g.put(0, yy, "+", 3); g.put(w - 1, yy, "+", 3);
      var x = 1;
      for (var k = 0; k < cols.length; k++) {
        g.hline(x, yy, cols[k].w + 1, ch, 3);
        x += cols[k].w + 1;
        g.put(x, yy, "+", 3);
      }
    };
    rule(y, "-"); y++;
    var line = function (yy, cells, em) {
      g.put(0, yy, "|", 3); g.put(w - 1, yy, "|", 3);
      var x = 1;
      for (var k = 0; k < cols.length; k++) {
        g.text(x + 1, yy, pad(cells[k] === undefined || cells[k] === null ? "" : cells[k], cols[k].w - 1), em);
        x += cols[k].w + 1;
        g.put(x, yy, "|", 3);
      }
    };
    var heads = [];
    for (i = 0; i < cols.length; i++) { heads.push(cols[i].head); }
    line(y, heads); y++;
    rule(y, "="); y++;
    for (i = 0; i < rows.length; i++) { line(y, rows[i]); y++; }
    rule(y, "-"); y++;
    /* the note goes at the margin, so whatever indent the caller wrote into
       it is the indent it gets */
    for (i = 0; i < note.length; i++) { g.text(0, y + 1 + i, note[i]); }
    return g;
  }
  function book(opts) { return out(bookGrid(opts), opts); }

  MOMENT.book = function (wide, opts) {
    opts = opts || {};
    if (opts.rows) { return bookGrid(mix(opts, { narrow: !wide })); }
    /* the 1986 page, as it stands in the deputy's cabin */
    return bookGrid({
      narrow: !wide,
      title: "SHIFT BOOK",
      sub: "CORRIE VALE No. 3    FRI 14 MAR 1986    AFTERNOONS",
      rows: [
        ["14.3.86", "TOLLEY  J", "3", "1345", ""],
        ["14.3.86", "HALLIWELL  R", "5", "1345", ""],
        ["14.3.86", "MEAKIN  A", "6", "1345", ""],
        ["14.3.86", "PRYCE  D", "7", "1345", ""],
        ["14.3.86", "and nine others", "", "1345", ""],
        ["", "", "", "", ""],
        ["14.3.86", "SHIFT  CLOSED", "", "", "1410"]
      ],
      note: "The column on the right is the one they fill in coming up."
    });
  };

  /* The 1986 order, as a form, because that is what it was. */
  MOMENT.order = function (wide) {
    var w = wide ? 62 : 52;
    var g = new Grid(w, 16);
    g.hline(0, 0, w, "_");
    for (var y = 1; y < 15; y++) { g.put(0, y, "|"); g.put(w - 1, y, "|"); }
    g.hline(0, 15, w, "-"); g.put(0, 15, "+"); g.put(w - 1, 15, "+");
    g.text(3, 2, "CORRIE VALE SALT  No. 3 MINE");
    g.hline(3, 3, w - 6, "-");
    g.text(3, 5, "ORDER OF THE MANAGER            14 MARCH 1986");
    g.text(3, 7, "The doors on No. 3 level are to be closed and");
    g.text(3, 8, "barred at once and are to remain so.");
    g.text(3, 10, "Signed ...........................  1417");
    g.text(3, 12, "Copy: undermanager, surveyor, file");
    /* the stamp, over the signature line, in the company's own red */
    var st = w - 18;
    g.text(st, 8, ".------------.", 3);
    g.text(st, 9, "| CORRIE VALE |", 3);
    g.text(st, 10, "|  14 MAR 86  |", 3);
    g.text(st, 11, "'------------'", 3);
    return g;
  };

  /* The pumps, still. The same room as the cold open, four seconds after. */
  MOMENT.pumps = function (wide, opts) {
    var g = new Grid(wide ? WIDE : NARROW, wide ? 18 : 16);
    SCENE.pumphouse(g, 6, { stopAt: 0 });
    return g.str();
  };

  /* The last stall. Where the shift was working: the face cut square, the
     round of shotholes still in it, the undercut, and the tools where they
     went down. Nobody is drawn, because nobody is the point. */
  /* The last stall. Where the shift was working: the face cut square, the
     round of shotholes drilled and never fired, the machine's undercut along
     the floor, and what was put down where it was put down. Nobody is drawn,
     because nobody is the point of it. */
  MOMENT.stall = function (wide) {
    var g = new Grid(wide ? WIDE : NARROW, wide ? 18 : 16);
    var w = g.w, gr = g.h - 2;
    g.hline(1, 1, w - 2, "_");
    g.vline(1, 2, gr - 1, "|");
    g.vline(w - 2, 2, gr - 1, "|");
    g.hline(1, gr, w - 2, "_");
    /* the face, across the end of the room, forty feet of it */
    var fx = wide ? 14 : 8, fw = w - fx - 8;
    g.hline(fx, 3, fw, "_");
    g.vline(fx, 4, gr - 5, "|");
    g.vline(fx + fw - 1, 4, gr - 5, "|");
    /* the round: a cut in the middle, relievers round it, lifters on the
       floor. This is what a face looks like when it is drilled and not shot */
    var cx = fx + Math.floor(fw / 2), cy = Math.floor((4 + gr - 3) / 2);
    g.text(cx - 3, cy - 1, "+ + + +");
    g.text(cx - 3, cy, "+ + + +");
    var ring = [[-9, -3], [-5, -4], [0, -4], [5, -4], [9, -3],
                [-11, 0], [11, 0],
                [-9, 3], [-5, 4], [0, 4], [5, 4], [9, 3]];
    for (var i = 0; i < ring.length; i++) {
      var rx = cx + Math.round(ring[i][0] * (wide ? 1 : 0.7));
      var ry = cy + ring[i][1];
      if (rx > fx && rx < fx + fw - 1 && ry > 3 && ry < gr - 2) { g.put(rx, ry, "o"); }
    }
    /* the undercut the machine left along the bottom of the face */
    g.hline(fx + 1, gr - 3, fw - 2, "=");
    g.hline(fx + 1, gr - 2, fw - 2, "_");
    /* and what was put down where it was put down */
    g.text(4, gr - 2, " __");
    g.text(4, gr - 1, "/  \\");
    g.text(w - 9, gr - 1, "[__]");
    return g.str();
  };

  /* The main sump: a lodge cut below the road with the water standing in it
     and the suction of the pumps going down through. This is the thing the
     doors were shut to save. */
  MOMENT.sump = function (wide) {
    var g = new Grid(wide ? WIDE : NARROW, wide ? 16 : 14);
    var w = g.w, gr = g.h - 1;
    g.hline(1, 1, w - 2, "_");
    g.vline(1, 2, gr - 1, "|");
    g.vline(w - 2, 2, gr - 1, "|");
    /* the road, and the lodge cut out of the floor of it */
    var lip = 6;
    var lx = wide ? 18 : 12, rx = w - (wide ? 19 : 13);
    g.hline(2, lip, lx - 2, "_");
    g.hline(rx + 1, lip, w - rx - 3, "_");
    g.vline(lx, lip, gr - lip, "|");
    g.vline(rx, lip, gr - lip, "|");
    g.hline(lx, gr, rx - lx, "_");
    /* the suction: a pipe down off the road, with the strainer under water */
    var sx = Math.floor((lx + rx) / 2);
    g.vline(sx, 2, lip + 3, "|");
    g.vline(sx + 1, 2, lip + 3, "|");
    g.text(sx - 1, lip + 5, "[###]");
    g.vline(sx, lip + 3, 2, "|"); g.vline(sx + 1, lip + 3, 2, "|");
    /* the water, at the level it has always stood at */
    var wy = lip + 3;
    for (var y = wy; y < gr; y++) {
      for (var x = lx + 1; x < rx; x++) {
        if (g.at(x, y) !== " ") { continue; }
        g.put(x, y, y === wy ? ((x % 6 === 0) ? "~" : "-") : "~");
      }
    }
    return g.str();
  };

  /* Brine standing in a gallery, up over the springing of the roof, with two
     props out of it and nothing else to look at. */
  MOMENT.water = function (wide) {
    var g = new Grid(wide ? WIDE : NARROW, wide ? 14 : 12);
    var w = g.w, gr = g.h - 1;
    g.hline(1, 1, w - 2, "_");
    g.vline(1, 2, gr - 1, "|");
    g.vline(w - 2, 2, gr - 1, "|");
    var wl = 5;
    var props = wide ? [22, 40, 58] : [16, 30, 44];
    for (var i = 0; i < props.length; i++) {
      g.vline(props[i], 2, wl - 2, "|");
      g.put(props[i], 2, "T");
    }
    for (var y = wl; y <= gr; y++) {
      for (var x = 2; x < w - 2; x++) { g.put(x, y, y === wl ? ((x % 7 === 0) ? "~" : "-") : "~"); }
    }
    /* the reflection, which is all the light there is down here */
    for (var k = 0; k < props.length; k++) {
      g.put(props[k], wl + 1, ":");
      g.put(props[k], wl + 2, ":");
    }
    return g.str();
  };

  /* A carbide lamp on its hook: the reflector, the burner, the flame, and the
     chamber under it that the water drips into. The flame is the ember and it
     is the only one in the mine. */
  MOMENT.lamp = function (wide) {
    var g = new Grid(28, 13);
    var lx = 9;
    g.put(lx + 4, 0, "o");                          /* the hook */
    g.vline(lx + 4, 1, 2, "|");
    g.art(lx, 3, [
      "  _______  ",
      " /       \\ ",
      "|         |",
      " \\       / ",
      "  |     |  ",
      "  |     |  ",
      "  |     |  ",
      "  |_____|  ",
      "   |___|   "
    ]);
    g.put(lx + 5, 5, "*", 1);                       /* the flame */
    g.put(lx + 4, 5, "'", 2); g.put(lx + 6, 5, "'", 2);
    g.put(lx + 5, 4, "'", 2);
    return g.str();
  };

  /* --------------------------------------------------- the gate, before it

     Three advisories and a title, each alone on a black screen. Line and
     weight, nothing cute, nothing borrowed from the site's sprite. They are
     drawn big because they are shown big. */

  /* A pair of headphones, from the front: the band, the yokes, the two cups
     and the pads on them. Drawn big, because it is shown alone. */
  MOMENT.headphones = function () {
    var g = new Grid(36, 14);
    g.art(1, 0, [
      "          ____________          ",
      "       __/            \\__       ",
      "     _/                  \\_     ",
      "    /                      \\    ",
      "   |                        |   ",
      "  _|_                      _|_  ",
      " /   \\                    /   \\ ",
      "|     |                  |     |",
      "|     |                  |     |",
      "|     |                  |     |",
      "|     |                  |     |",
      " \\___/                    \\___/ ",
      "  ---                      ---  "
    ]);
    return g.str();
  };

  /* A room with the light off, in section: the lamp on the ceiling not lit,
     and the window, which is the only thing in the drawing with any weight in
     it, because that is what a dark room is. */
  MOMENT.darkroom = function () {
    var g = new Grid(36, 14);
    g.art(1, 0, [
      " ______________________________ ",
      "|                              |",
      "|              |               |",
      "|             _|_              |",
      "|            /   \\             |",
      "|            \\ _ /             |",
      "|                              |",
      "|                  +--------+  |",
      "|                  |        |  |",
      "|                  |        |  |",
      "|                  |        |  |",
      "|                  +--------+  |",
      "|______________________________|"
    ]);
    /* the last of the daylight in the window, and nothing else lit */
    for (var y = 8; y <= 10; y++) { for (var x = 20; x < 28; x++) { g.put(x, y, ":"); } }
    return g.str();
  };

  /* The warning. Not a skull and not a triangle with a mark in it: a brass
     check on a hook, stamped fourteen. It is the object the whole game is
     about and it means nothing to anybody yet, which is the point of putting
     it here rather than after. */
  MOMENT.warning = function () {
    var g = new Grid(36, 15);
    g.art(1, 0, [
      "              |               ",
      "              |               ",
      "              |               ",
      "              o               ",
      "             /|\\              ",
      "        .-----------.         ",
      "      /               \\       ",
      "     |                 |      ",
      "     |       14        |      ",
      "     |                 |      ",
      "      \\               /       ",
      "        '-----------'         "
    ]);
    return g.str();
  };

  /* The title. The mine's name in type, under the thing it stands on, which
     is the only mark on the place anybody would recognise from the road. No
     logo, no lettering built out of blocks. */
  MOMENT.title = function (wide) {
    var g = new Grid(wide ? 56 : 44, 18);
    var hx = Math.floor((g.w - 27) / 2) + 1;
    wheel(g, hx + HF_HUB - 6, 0, 0);
    g.art(hx, 7, [
      "     +-----------+         ",
      "     |\\    |    /|\\        ",
      "     | \\   |   / | \\       ",
      "     |  \\  |  /  |  \\      ",
      "     |   \\ | /   |   \\     "
    ]);
    g.hline(0, 12, g.w, "=");
    var name = "B R I N E";
    g.text((g.w - name.length) >> 1, 14, name);
    var sub = wide ? "CORRIE VALE No. 3    ROCK SALT    SUNK 1873"
                   : "CORRIE VALE No. 3   ROCK SALT";
    g.text((g.w - sub.length) >> 1, 16, sub);
    return g.str();
  };

  /* ---------------------------------------------------------- the endings */

  MOMENT.ending = function (wide, opts) {
    var shape = (opts && opts.shape) || "out";
    var g = new Grid(wide ? WIDE : NARROW, wide ? 18 : 16);
    /* the game has two endings now. "under" is kept working because a saved
       run may still ask for it, but nothing reaches for it any more. */
    if (shape === "under") { SCENE_UNDER(g, 8, {}); return g.str(); }
    if (shape === "doors") { return MOMENT.doors(wide, { closed: true }); }
    SCENE.gate(g, 6, { man: true, day: true });
    return g.str();
  };

  /* --------------------------------------------- the cold open's stills */

  var STILL = {
    field: { scene: "field", t: 3 },
    pumphouse: { scene: "pumphouse", t: 4, o: {} },
    yard: { scene: "yard", t: 5, o: {} },
    gate: { scene: "gate", t: 5, o: {} },
    headframe: { scene: "headframe", t: 6, o: { running: false } },
    shaft: { scene: "shaft", t: 4, o: {} },
    foot: { scene: "foot", t: 1 },
    stair: { scene: "foot", t: 1, o: { out: 0 } },
    dark: { scene: "dark", t: 0, o: {} },
    /* the bookend's own frames, reachable as stills for the same reason */
    footup: { scene: "footup", t: 3, o: {} },
    yardout: { scene: "yardout", t: 3, o: {} },
    gateman: { scene: "gate", t: 6, o: { man: true, day: true } },
    under: { scene: "under", t: 6, o: {} }
  };

  function still(name, wide, opts) {
    var d = STILL[name];
    if (!d) { return null; }
    var g = new Grid(wide ? WIDE : NARROW, wide ? W_ROWS : N_ROWS);
    var o = mix(d.o || {}, opts || {});
    SCENE[d.scene](g, (opts && opts.t !== undefined) ? opts.t : d.t, o);
    return g;
  }

  /* ---------------------------------------------------------------- the map

     Information first and picture second, because this is the one drawing a
     player looks at twenty times. The shaft down the left with the water in
     it, the four levels off it, and every place on its own road at the
     distance it actually is. Blank at the start and readable blank. */

  var MAP_LEVELS = [
    { n: 1, name: "THE DRIFT", note: "dry salt, timber, the rails", ft: 110 },
    { n: 2, name: "THE GALLERIES BELOW", note: "room and pillar, water in every one", ft: 210 },
    { n: 3, name: "THE SUMP", note: "wading, and the pumps", ft: 310 },
    { n: 4, name: "THE FLOODED WORKINGS", note: "the raft, and the roof on your back", ft: 400 }
  ];
  /* The same ids the game uses. A place the game has that this does not is
     listed at the end of its level rather than dropped. */
  var MAP_PLACES = [
    { id: "cabin", L: 1, d: 9, w: "cabin", n: "cabin" },
    { id: "stables", L: 1, d: 12, w: "stables", n: "stabl" },
    { id: "shaftfoot", L: 1, d: 15, w: "shaft bottom", n: "shaft" },
    { id: "canteen", L: 1, d: 17, w: "canteen", n: "cantn", lead: "canteen" },
    { id: "airdoor", L: 1, d: 19, w: "air doors", n: "air", lead: "airdoor" },
    { id: "winchhouse", L: 1, d: 22, w: "winch house", n: "winch", lead: "winchhouse" },
    { id: "stair", L: 1, d: 26, w: "stair down", n: "stair" },
    { id: "pillar", L: 2, d: 10, w: "pillar", n: "pillar" },
    { id: "face", L: 2, d: 13, w: "face", n: "face" },
    { id: "store2", L: 2, d: 14, w: "store", n: "store", lead: "store2" },
    { id: "weighbridge", L: 2, d: 16, w: "weigh", n: "weigh", lead: "weighbridge" },
    { id: "powder", L: 2, d: 19, w: "powder", n: "powdr", lead: "powder" },
    { id: "g7", L: 2, d: 21, w: "G7", n: "G7", lead: "g7" },
    { id: "chapel", L: 2, d: 22, w: "chapel", n: "chapl", lead: "chapel" },
    { id: "fall", L: 2, d: 25, w: "fall", n: "fall" },
    { id: "g14", L: 2, d: 28, w: "G14", n: "G14", lead: "g14" },
    { id: "ladder", L: 2, d: 32, w: "ladder", n: "laddr" },
    { id: "sluice", L: 3, d: 15, w: "sluice", n: "sluice", lead: "sluice" },
    { id: "fanhouse", L: 3, d: 18, w: "fan house", n: "fan", lead: "fanhouse" },
    { id: "pump2", L: 3, d: 20, w: "pump two", n: "pump 2" },
    { id: "office", L: 3, d: 25, w: "office", n: "office", lead: "office" },
    { id: "lodge", L: 3, d: 28, w: "lodge", n: "lodge", lead: "lodge" },
    { id: "sumpstair", L: 3, d: 34, w: "sump stair", n: "stair" },
    { id: "cagefoot", L: 4, d: 13, w: "cage foot", n: "cage" },
    { id: "drowned", L: 4, d: 18, w: "G22", n: "G22", lead: "g22" },
    { id: "facewest", L: 4, d: 21, w: "west face", n: "west", lead: "facewest" },
    { id: "stall", L: 4, d: 24, w: "last stall", n: "stall", lead: "stall" },
    { id: "sump3", L: 4, d: 38, w: "sump three", n: "sump 3", lead: "sump3" }
  ];
  var MAP_MIND = 9, MAP_MAXD = 38;

  /* The brine the game floods each level at. Passing state.floodAt overrides
     it, because this is the game's number and not this file's. */
  var FLOOD = { 1: 999, 2: 88, 3: 66, 4: 0 };
  function floodAt(L, state) {
    var f = (state && state.floodAt) || FLOOD;
    return f[L] === undefined ? 999 : f[L];
  }

  /* The state a level is in, worked out once so the plan and the level going
     under both say the same thing about it. */
  function placeMark(q, state, under) {
    var places = state.places || {}, leads = state.leads || {}, lost = state.lost || {};
    if (places[q.id]) { return "*"; }              /* cut, and you have it */
    if (lost[q.id]) { return "x"; }                /* gone for good */
    if (under) { return "x"; }                     /* the water had it first */
    return (!q.lead || leads[q.lead]) ? "o" : ".";
  }
  function levelPlaces(L) {
    var out = [];
    for (var i = 0; i < MAP_PLACES.length; i++) { if (MAP_PLACES[i].L === L) { out.push(MAP_PLACES[i]); } }
    return out;
  }

  /* How many name rows this level needs. Worked out on paper before anything
     is drawn, because the alternative is laying a row out, finding a name
     will not fit and having to take it back off the plan. */
  function nameRows(xs, labs, rx, w) {
    for (var rows = 2; rows <= 3; rows++) {
      var used = [], r, i;
      for (r = 0; r < rows; r++) { used.push([]); }
      var placed = 0;
      for (i = 0; i < xs.length; i++) {
        for (r = 0; r < rows; r++) {
          var row = (i + r) % rows;
          var lx = xs[i] - Math.floor(labs[i].length / 2);
          if (lx < rx) { lx = rx; }
          if (lx + labs[i].length > w - 1) { lx = w - 1 - labs[i].length; }
          var a = lx - 1, b = lx + labs[i].length;
          var clash = false, k;
          for (k = 0; k < used[row].length; k++) {
            if (!(b < used[row][k][0] || a > used[row][k][1])) { clash = true; break; }
          }
          if (clash) { continue; }
          used[row].push([a, b]);
          placed++;
          break;
        }
      }
      if (placed === xs.length) { return rows; }
    }
    return 3;
  }

  /* Lay a level's road across the plan: the marks at the distances they are
     actually at, and the names staggered under them on as many rows as it
     takes. A name that will not fit on any of them is left off, because a
     plan with two words printed over each other is worse than a plan with
     one, and the mark is still there. */
  function levelRoad(g, L, y, geo, state, opts) {
    var here = levelPlaces(L.n), i;
    var open = !!(state.levels || {})[L.n];
    var raft = !!(state.kit && state.kit.raft);
    var brine = typeof state.brine === "number" ? state.brine : 0;
    var under = open && brine >= floodAt(L.n, state) && !raft;
    var wet = opts && opts.wet !== undefined ? opts.wet : (under ? 1 : 0);
    var xs = [], labs = [];
    for (i = 0; i < here.length; i++) {
      xs.push(geo.rx + 2 + Math.round((geo.rw - 5) * ((here[i].d - MAP_MIND) / (MAP_MAXD - MAP_MIND))));
      labs.push(geo.wide ? here[i].w : here[i].n);
    }
    var rows = nameRows(xs, labs, geo.rx, g.w);
    if (!open) {
      for (i = 0; i < geo.rw; i += 3) { g.put(geo.rx + i, y, "."); }
      return rows;
    }
    /* the water comes along the road from the deep end, which is the end
       furthest from the shaft, so the line moves inward as it rises */
    var edge = geo.rx + Math.round(geo.rw * (1 - clamp(wet, 0, 1)));
    for (i = 0; i < geo.rw; i++) { g.put(geo.rx + i, y, geo.rx + i >= edge ? "~" : "="); }
    g.put(geo.sx + 2, y, wet >= 1 ? "~" : "-");
    for (i = 0; i < here.length; i++) {
      g.put(xs[i], y, placeMark(here[i], state, xs[i] >= edge));
    }
    /* The names, on as many rows as they need. Two passes: every label is
       placed first and the leader ticks are drawn afterwards, because a tick
       laid early sits in the way of a name that had a better claim on the
       space and the name is the thing worth keeping. */
    var put = [];
    for (i = 0; i < here.length; i++) {
      var lab = labs[i];
      for (var r = 0; r < rows; r++) {
        var row = y + 1 + ((i + r) % rows);
        var lx = xs[i] - Math.floor(lab.length / 2);
        if (lx < geo.rx) { lx = geo.rx; }
        if (lx + lab.length > g.w - 1) { lx = g.w - 1 - lab.length; }
        var clear = true;
        for (var k = -1; k <= lab.length; k++) { if (g.at(lx + k, row) !== " ") { clear = false; } }
        if (!clear) { continue; }
        g.text(lx, row, lab);
        put.push([xs[i], row]);
        break;
      }
    }
    for (i = 0; i < put.length; i++) {
      for (var ty = y + 1; ty < put[i][1]; ty++) {
        if (g.at(put[i][0], ty) === " ") { g.put(put[i][0], ty, "'"); }
      }
    }
    return rows;
  }

  function map(state, opts) {
    state = state || {};
    opts = opts || {};
    var wide = !narrowWanted(opts);
    var w = wide ? WIDE : NARROW;
    var brine = typeof state.brine === "number" ? state.brine : 0;
    var raft = !!(state.kit && state.kit.raft);
    var doors = (state.flags && state.flags.doors) || null;
    var geo = { sx: 3, rx: 6, rw: w - 8, wide: wide };

    var g = new Grid(w, 10 + MAP_LEVELS.length * 5);
    g.text(0, 0, "CORRIE VALE No. 3");
    var head = wide ? "the plan, as walked" : "as walked";
    g.text(w - head.length, 0, head);
    g.hline(0, 1, w, "=");

    var y = 3, roadAt = {};
    g.text(geo.sx - 2, y - 1, "__|  |__");
    g.text(geo.rx + 6, y - 1, wide ? "the gate, and the shaft" : "the gate");
    g.text(w - 6, y - 1, "  0 ft");
    var shaftTop = y;

    for (var li = 0; li < MAP_LEVELS.length; li++) {
      var L = MAP_LEVELS[li];
      var open = !!(state.levels || {})[L.n];
      var under = open && brine >= floodAt(L.n, state) && !raft;
      g.text(geo.rx + 1, y, L.n + "  " + L.name);
      var note = !open ? "not reached" : under ? "under brine" : L.note;
      if (wide) { g.text(w - 8 - note.length, y, note); }
      else if ((geo.rx + 3 + (L.n + "  " + L.name).length) + note.length < w - 7) { g.text(w - 8 - note.length, y, note); }
      g.text(w - 6, y, padl(String(L.ft), 3) + " ft");

      var rows = levelRoad(g, L, y + 1, geo, state, null);
      roadAt[L.n] = y + 1;
      if (L.n === 3 && doors && open) {
        g.text(geo.rx, y + 1, doors === "closed" ? "]|[" : "] [");
        g.text(geo.rx, y + 2, doors === "closed" ? "doors shut" : "doors open");
      }
      y += 2 + rows + 1;
    }

    /* the shaft, down the left of all of it, with the brine in it. The
       waterline is put where the levels say it is rather than at a flat
       percentage of the drawing, so the plan never shows water standing in a
       level the game still lets you walk. */
    var shaftBot = y - 2;
    for (var sy = shaftTop; sy <= shaftBot; sy++) { g.put(geo.sx, sy, "|"); g.put(geo.sx + 1, sy, "|"); }
    var marks = [];
    for (var mi = 4; mi >= 1; mi--) {
      if (roadAt[mi] === undefined) { continue; }
      marks.push([floodAt(mi, state), roadAt[mi]]);
    }
    var line = shaftBot + 1;
    for (var k2 = 0; k2 < marks.length; k2++) {
      if (brine < marks[k2][0]) { break; }
      var next = marks[k2 + 1];
      if (!next || brine < next[0]) {
        var lo = marks[k2][0], hi = (next && next[0] < 999) ? next[0] : 100;
        var f = hi > lo ? clamp((brine - lo) / (hi - lo), 0, 1) : 0;
        var toRow = next ? next[1] : shaftTop;
        line = Math.round(marks[k2][1] - (marks[k2][1] - toRow) * f);
        break;
      }
      line = marks[k2][1];
    }
    for (var fy = shaftBot; fy >= line; fy--) { g.put(geo.sx, fy, "~"); g.put(geo.sx + 1, fy, "~"); }

    g.text(0, y, wide
      ? "*  cut    o  known    .  no reason    x  gone    ~  under brine"
      : "* cut  o known  . no reason  x gone  ~ brine");
    if (brine > 0) {
      var bt = "brine " + Math.round(brine) + "%";
      if (wide) { g.text(w - bt.length, y, bt); }
      else { g.text(w - bt.length, y + 1, bt); }
    }
    return out(g, opts);
  }

  /* --------------------------------------------------- a level going under

     Act three, and the clearest thing in it: the moment the water reaches a
     level and everything on it that you did not get is finished. Drawn in the
     plan's own language rather than as a picture of its own, because the
     player has been reading that plan all game and this is the same road with
     the water on it.

     under(level, state, wet) returns one held frame. wet 0 is the level as it
     was a second ago; wet 1 is the water in it, in from the deep end, with
     everything uncut on it marked gone. Step wet from 0 to 1 over two or
     three seconds and it is the whole beat. */
  function under(level, state, wet, opts) {
    state = state || {};
    opts = opts || {};
    var wide = !narrowWanted(opts);
    var w = wide ? WIDE : NARROW;
    var geo = { sx: 3, rx: 6, rw: w - 8, wide: wide };
    var L = null, i;
    for (i = 0; i < MAP_LEVELS.length; i++) { if (MAP_LEVELS[i].n === level) { L = MAP_LEVELS[i]; } }
    if (!L) { return null; }
    wet = clamp(wet === undefined ? 1 : wet, 0, 1);
    /* the level reads as open whatever the game's own gating says, because it
       was open a second ago and that is the point of the frame */
    var st = mix(state, { levels: mix(state.levels || {}, { 4: 1, 3: 1, 2: 1, 1: 1 }) });

    var g = new Grid(w, 12);
    g.text(0, 0, "CORRIE VALE No. 3");
    var head = wide ? "the plan" : "the plan";
    g.text(w - head.length, 0, head);
    g.hline(0, 1, w, "=");

    g.text(geo.rx + 1, 3, L.n + "  " + L.name);
    if (wet >= 1) { g.text(w - 8 - 11, 3, "under brine"); }
    g.text(w - 6, 3, padl(String(L.ft), 3) + " ft");
    var rows = levelRoad(g, L, 4, geo, st, { wet: wet });
    for (var sy = 3; sy < 5 + rows; sy++) {
      g.put(geo.sx, sy, wet >= 1 ? "~" : "|");
      g.put(geo.sx + 1, sy, wet >= 1 ? "~" : "|");
    }

    /* and what it cost, counted, because a number is what act three deals in */
    var here = levelPlaces(L.n), got = 0, gone = 0;
    for (i = 0; i < here.length; i++) {
      if ((state.places || {})[here[i].id]) { got++; } else { gone++; }
    }
    var y = 5 + rows + 1;
    g.hline(0, y, w, "-");
    if (wet < 1) {
      g.text(0, y + 2, wide ? "The water is at the far end of it and it is not stopping."
                            : "The water is at the far end of it.");
    } else {
      var line = gone === 0 ? "The level is under. You had all of it."
        : gone === 1 ? (wide ? "The level is under. One place on it you never got to."
                             : "Under. One place you never got to.")
        : (wide ? "The level is under. " + cap1(count(gone)) + " places on it you never got to."
                : "Under. " + cap1(count(gone)) + " places you never got to.");
      g.text(0, y + 2, line);
      if (wide) { g.text(0, y + 3, got > 0 ? "What you carried out of it is what there is." : "You had nothing off it."); }
    }
    return out(g, opts);
  }
  var NUM = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  function count(n) { return NUM[n] === undefined ? String(n) : NUM[n]; }
  function cap1(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* ---------------------------------------------------------- the cold open */

  var OPEN = [
    { id: "field", scene: "field", from: 0.0, to: 7.0 },
    { id: "pumphouse", scene: "pumphouse", from: 7.0, to: 15.0, o: { stopAt: -1 } },
    { id: "stopping", scene: "pumphouse", from: 15.0, to: 24.0, o: { stopAt: 5.0 } },
    { id: "yard", scene: "yard", from: 24.0, to: 32.0 },
    { id: "gate", scene: "gate", from: 32.0, to: 39.0 },
    { id: "headframe", scene: "headframe", from: 39.0, to: 47.0 },
    { id: "shaft", scene: "shaft", from: 47.0, to: 56.5 },
    { id: "foot", scene: "foot", from: 56.5, to: 62.0 },
    { id: "dark", scene: "dark", from: 62.0, to: 64.0 }
  ];
  var OPEN_LENGTH = 64;

  var OPEN_CUES = [
    { at: 0.0, cue: "pumps:run", frame: "field" },
    { at: 8.0, cue: "motif:pumps", frame: "pumphouse" },
    { at: 20.0, cue: "pumps:stop", frame: "stopping" },
    { at: 59.0, cue: "drip", frame: "foot" },
    { at: 63.5, cue: "stop:all", frame: "dark" }
  ];

  var OPEN_LINES = [
    { at: 0.4, say: "Corrie Vale No. 3. Rock salt, sunk 1873, four levels, shut in March 1986." },
    { at: 3.9, say: "Two in the morning in March, and there is nothing up here worth the sleet falling on it." },
    { at: 7.4, say: "Four pumps in a shed, doing the only thing anybody has asked of this place in forty years." },
    { at: 11.4, say: "Six hundred gallons a minute, four hundred feet, since the Friday it shut." },
    { at: 15.4, say: "A flooded salt mine takes the ground above it with it. That is the whole of the reason." },
    { at: 19.4, say: "Ten past two." },
    { at: 21.6, say: "The noise nobody in this town has heard since 1986 stops being there." },
    { at: 24.4, say: "By half past, somebody has rung somebody." },
    { at: 28.4, say: "They have the file open by twenty to, and the last name still on the books is yours." },
    { at: 32.4, say: "You are at the gate before three. It is open when you get there." },
    { at: 35.6, say: "It was open before you got there." },
    { at: 39.4, say: "You sign nothing, because there is nothing to sign." },
    { at: 43.4, say: "Somebody upstairs puts the winder in, and does not come down with you." },
    { at: 47.4, say: "Four hundred feet. It takes a while." },
    { at: 50.3, say: "One." },
    { at: 52.3, say: "Two." },
    { at: 54.3, say: "Three." },
    { at: 55.6, say: "Four, and the gate goes up." },
    { at: 56.9, say: "The bottom of the stair." },
    { at: 60.0, say: "The lamp is out." }
  ];

  /* ----------------------------------------------------------- the bookend */

  /* Every sequence this file can play, by name, so the baker can walk them
     and the player can look up what has been baked for one. */
  function sequences() {
    return {
      "open": { frames: OPEN, cues: OPEN_CUES, lines: OPEN_LINES, length: OPEN_LENGTH },
      "out": OUT.out,
      "doors": OUT.doors,
      "under": OUT.under
    };
  }

  /* One frame of a sequence, composed. This is the only place a sequence
     frame is drawn, so what the baker writes out and what the player draws
     when there is no bake are the same thing by construction. */
  function composeSeq(spec, t, cols, rows) {
    var g = new Grid(cols, rows);
    var f = spec.frames[0];
    for (var i = spec.frames.length - 1; i >= 0; i--) {
      if (t >= spec.frames[i].from) { f = spec.frames[i]; break; }
    }
    var fn = SCENE[f.scene];
    if (fn) { fn(g, t - f.from, f.o || {}); }
    return g;
  }

  var OUT = {
    out: {
      length: 28,
      frames: [
        { id: "footup", scene: "footup", from: 0, to: 6 },
        { id: "shaftup", scene: "shaft", from: 6, to: 13, o: { up: true } },
        { id: "yardout", scene: "yardout", from: 13, to: 20 },
        { id: "gateman", scene: "gate", from: 20, to: 28, o: { man: true, day: true } }
      ],
      cues: [{ at: 0.5, cue: "ending:out", frame: "footup" }],
      lines: [
        { at: 0.5, say: "The water is on the bottom steps and it is not stopping there." },
        { at: 4.0, say: "You go up with what you could carry and you leave the rest of it." },
        { at: 6.5, say: "Four hundred feet, the other way." },
        { at: 13.5, say: "Daylight. It takes a moment to be sure that is what it is." },
        { at: 16.5, say: "A quarter past three in the afternoon, and you have lost a day." },
        { at: 20.5, say: "The mine is sealed and the pumps are dead and the water is coming up on its own." },
        { at: 23.5, say: "Somebody has to go down and see why the pumps stopped." }
      ]
    },
    doors: {
      length: 20,
      frames: [
        { id: "doors", scene: "doorscene", from: 0, to: 8 },
        { id: "order", scene: "orderscene", from: 8, to: 14 },
        { id: "gateman", scene: "gate", from: 14, to: 20, o: { man: true, day: true } }
      ],
      cues: [{ at: 0.5, cue: "ending:doors", frame: "doors" }],
      lines: [
        { at: 0.5, say: "The doors are shut and barred and the water is on the other side of them." },
        { at: 4.0, say: "You held the mine. That is the phrase for it." },
        { at: 8.5, say: "The order is in the office, in the file, in the same words you used." },
        { at: 11.5, say: "Dated the fourteenth of March 1986 and timed at seventeen minutes past two." },
        { at: 14.5, say: "You come up into a winter afternoon you have not earned." },
        { at: 17.5, say: "Somebody has to go down and see why the pumps stopped." }
      ]
    },
    under: {
      length: 15,
      frames: [
        { id: "under", scene: "under", from: 0, to: 15 }
      ],
      cues: [{ at: 0.5, cue: "ending:under", frame: "under" }],
      lines: [
        { at: 0.5, say: "You went in after them, which was the other set of reasons." },
        { at: 4.5, say: "The water comes along the road at walking pace and does not stop to think." },
        { at: 9.0, say: "Your tally is on the board upstairs. It has been all day." },
        { at: 12.5, say: "" }
      ]
    }
  };
  /* the two ending frames that are drawings rather than scenes */
  SCENE.doorscene = function (g, t, o) { g.art(0, 0, MOMENT.doors(g.w >= 64, { closed: true }).split("\n")); };
  SCENE.orderscene = function (g, t, o) { g.paste(2, 2, MOMENT.order(g.w >= 64)); };

  /* ------------------------------------------------------------- the bake

     The minute is composed from parts, and a composition can come out at the
     wrong width or lose a character on a font whose metrics nobody tested. A
     baked frame cannot: what plays is the exact grid that was looked at.

     tools/bake-brine-art.mjs runs composeSeq() over every sequence at both
     widths and writes assets/js/brine-art-baked.js, which is this shape:

       BrineArtBaked = {
         v: 1, fps: 12.5,
         seq: { "open@76": { w, h, n, base, mask, d: [...], m: [...] } }
       }

     base is the first frame, w*h characters with no line breaks. d[i] takes
     frame i to frame i+1 as a run of records, each one a gap and then the
     character that goes in the cell the gap lands on. The gap is the distance
     from the last cell touched, written in a sixty four character alphabet,
     one character for anything under sixty three and a run of the last
     character for more, so a change costs two bytes rather than four. m[i]
     does the same for the ember mask, with a digit for the level. A frame
     that does not move is an empty string, which is what "do not bake what
     does not move" comes to once the frames are deltas.

     If the bake is not on the page, or is the wrong version, or has nothing
     for this sequence at this width, the player composes live instead and
     nothing else changes. */

  var BAKE_V = 1;
  function baked(name, cols) {
    var B = window.BrineArtBaked;
    if (!B || B.v !== BAKE_V || !B.seq) { return null; }
    var k = B.seq[name + "@" + cols];
    return (k && k.base && k.d) ? k : null;
  }

  /* A little player over one baked sequence. It walks forward through the
     deltas and rebuilds from the first frame if it is ever asked to go back,
     which is what a skip or a stall does. */
  function Bake(k) {
    this.k = k;
    this.g = new Grid(k.w, k.h);
    this.i = -1;
    this.reset();
  }
  Bake.prototype.reset = function () {
    var k = this.k, x, y, i = 0;
    for (y = 0; y < k.h; y++) {
      for (x = 0; x < k.w; x++) { this.g.c[y][x] = k.base.charAt(i++); this.g.e[y][x] = 0; }
    }
    if (k.mask) { this.ops(k.mask, true); }
    this.i = 0;
  };
  var A64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+/";
  /* charCode to value, built once. Looking the gap character up in the
     alphabet with indexOf costs a scan of sixty four per cell and a frame has
     forty cells in it, which is the difference between a tenth of a
     millisecond a frame and one and a half. */
  var A64V = (function () {
    var t = [], i;
    for (i = 0; i < 128; i++) { t.push(0); }
    for (i = 0; i < 64; i++) { t[A64.charCodeAt(i)] = i; }
    return t;
  })();
  Bake.prototype.ops = function (str, isMask) {
    var i = -1, p = 0, n = str.length, w = this.k.w, c = this.g.c, e = this.g.e;
    while (p < n) {
      var g = 0, v = A64V[str.charCodeAt(p++)];
      while (v === 63) { g += 63; v = A64V[str.charCodeAt(p++)]; }
      i += g + v + 1;
      var y = (i / w) | 0, x = i - y * w;
      if (isMask) { e[y][x] = str.charCodeAt(p) - 48; }
      else { c[y][x] = str.charAt(p); }
      p++;
    }
  };
  Bake.prototype.at = function (n) {
    if (n < 0) { n = 0; }
    if (n >= this.k.n) { n = this.k.n - 1; }
    if (n < this.i) { this.reset(); }
    while (this.i < n) {
      this.ops(this.k.d[this.i] || "", false);
      this.ops((this.k.m && this.k.m[this.i]) || "", true);
      this.i++;
    }
    return this.g;
  };

  /* --------------------------------------------------------- the player

     Builds its own overlay in the element it is handed, runs on a wall clock
     so the game can line sound up with it, and gets out of the way when it is
     done. It never waits for input and never checks whether the machine would
     rather have less motion, because a frame is not a transition. */

  var CHAR_RATIO = 0.5839;                        /* mono advance over em */
  var LINE_RATIO = 1.1;

  function fit(el, cols, rows) {
    if (!el) { return 0; }
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) { return 0; }
    var w = (r.width - 24) / (cols * CHAR_RATIO);
    var h = (r.height - 96) / (rows * LINE_RATIO);
    return Math.max(0, Math.min(w, h));
  }

  function play(el, name, spec, opts) {
    opts = opts || {};
    var cues = spec.cues, lines = opts.lines || spec.lines;
    var length = spec.length;
    var speed = opts.speed || 1;
    var showText = opts.text !== false;

    var wide;
    if (opts.narrow !== undefined) { wide = !opts.narrow; }
    else { wide = fit(el, WIDE, W_ROWS) >= 9; }
    var cols = wide ? WIDE : NARROW, rows = wide ? W_ROWS : N_ROWS;

    /* the bake for this sequence at this width, if there is one */
    var bake = opts.baked === false ? null : baked(name, cols);
    var film = bake ? new Bake(bake) : null;
    var fps = (window.BrineArtBaked && window.BrineArtBaked.fps) || 12.5;

    var host = el || document.body;
    var hadStatic = false;
    try {
      if (el && getComputedStyle(el).position === "static") { el.style.position = "relative"; hadStatic = true; }
    } catch (e) {}

    var box = document.createElement("div");
    box.style.cssText = "position:absolute;inset:0;z-index:6;background:#000;display:flex;" +
      "flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:12px;" +
      "text-align:center;overflow:hidden;";
    var pic = document.createElement("pre");
    pic.setAttribute("aria-hidden", "true");
    /* Fit the type to the frame. A drawing this shape has one thing it must
       never do, which is wrap: a monospace drawing broken across lines is the
       ugliest failure available, and it is worse than the drawing being
       small. So the width always wins, the drawing is never clipped, and what
       is left over goes into black above and below it. There is no floor on
       the type: a drawing typed too small to read is still a drawing, and a
       drawing with its edges cut off is not. If the frame is so narrow that
       even the narrow bake cannot be typed at four pixels the handle says
       tooNarrow, and the game can decide not to open with it. */
    var size = fit(el, cols, rows) || 12;
    var tooNarrow = size < 4;
    size = Math.min(size, 20);
    if (!(size > 0.5)) { size = 0.5; }
    pic.style.cssText = "font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;" +
      "font-size:" + size.toFixed(2) + "px;line-height:" + LINE_RATIO + ";margin:0;white-space:pre;" +
      "color:#f5f5f7;letter-spacing:0;flex:none;";
    var line = document.createElement("p");
    line.style.cssText = "margin:0;max-width:46em;font-size:15px;line-height:1.6;color:#f5f5f7;" +
      "min-height:3.2em;transition:opacity .45s cubic-bezier(0.32,0.72,0.24,1);";
    if (!wide) { line.style.fontSize = "13.5px"; }
    var skipHint = document.createElement("p");
    skipHint.textContent = opts.skippable === false ? "" : "any key skips";
    skipHint.style.cssText = "position:absolute;right:14px;bottom:10px;margin:0;font-size:11px;" +
      "letter-spacing:.14em;text-transform:uppercase;color:#7c7c82;";
    box.appendChild(pic);
    if (showText) { box.appendChild(line); }
    box.appendChild(skipHint);
    host.appendChild(box);

    var t0 = now(), timer = 0, gone = false;
    var li = 0, ci = 0;

    function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
    function elapsed() { return (now() - t0) / 1000 * speed; }

    function draw() {
      var t = elapsed();
      var g = film ? film.at(Math.round(t * fps)) : composeSeq(spec, t, cols, rows);
      pic.innerHTML = g.html();
      while (ci < cues.length && t >= cues[ci].at) {
        var c = cues[ci++];
        if (opts.onbeat) { try { opts.onbeat(c); } catch (e) {} }
      }
      if (showText) {
        while (li < lines.length && t >= lines[li].at) {
          var l = lines[li++];
          line.textContent = l.say;
          line.style.opacity = "0";
          void line.offsetWidth;
          line.style.opacity = "1";
        }
      }
      if (t >= length) { end("end"); }
    }

    function teardown() {
      if (gone) { return; }
      gone = true;
      clearInterval(timer);
      window.removeEventListener("keydown", onSkip, true);
      box.removeEventListener("pointerdown", onSkip, true);
      if (box.parentNode) { box.parentNode.removeChild(box); }
      if (hadStatic && el) { el.style.position = ""; }
      handle.running = false;
    }
    function end(why) {
      if (gone) { return; }
      teardown();
      if (opts.done) { try { opts.done(why); } catch (e) {} }
    }
    /* Skippable at any moment, but not by the press that started it. The way
       in is a play screen, then advisories on a timer, then this, and a
       pointer or a key still travelling from any of that would take the
       minute off the screen before the first frame had finished. A second and
       a half of grace, and after that anything ends it. */
    function onSkip() { if (elapsed() >= 1.5) { end("skip"); } }

    if (opts.skippable !== false) {
      window.addEventListener("keydown", onSkip, true);
      box.addEventListener("pointerdown", onSkip, true);
    }
    timer = setInterval(draw, 80);
    draw();

    var handle = {
      running: true,
      length: length,
      elapsed: elapsed,
      baked: !!film,
      tooNarrow: tooNarrow,
      skip: function () { end("skip"); },
      cancel: function () { teardown(); }
    };
    return handle;
  }

  /* ---------------------------------------------------------------- odds */

  function mix(a, b) {
    var o = {}, k;
    for (k in a) { if (Object.prototype.hasOwnProperty.call(a, k)) { o[k] = a[k]; } }
    for (k in b) { if (Object.prototype.hasOwnProperty.call(b, k)) { o[k] = b[k]; } }
    return o;
  }
  function narrowWanted(opts) {
    if (!opts) { return false; }
    if (opts.narrow !== undefined) { return !!opts.narrow; }
    if (typeof opts.cols === "number") { return opts.cols < WIDE; }
    return false;
  }

  var MOMENT_NAMES = ["body", "doors", "board", "cage", "book", "order", "pumps", "stall",
                      "sump", "water", "lamp", "ending", "title", "headphones", "darkroom",
                      "warning", "field", "pumphouse", "yard", "gate", "headframe", "shaft",
                      "foot", "stair", "footup", "yardout", "gateman", "under"];

  /* Every drawing is built on a Grid and then asked for as text or as text
     with the lit cells wrapped. A drawing that returns a string has no colour
     in it and comes back either way. */
  function out(v, opts) {
    if (v === null || v === undefined) { return null; }
    if (typeof v === "string") { return v; }
    return (opts && opts.html) ? v.html() : v.str();
  }
  function moment(name, opts) {
    opts = opts || {};
    var wide = !narrowWanted(opts);
    if (name === "board" || name === "tallies") { return tallies(opts.n === undefined ? 0 : opts.n, opts); }
    if (name === "under") {
      return under(opts.level === undefined ? 3 : opts.level, opts.state, opts.wet, opts);
    }
    if (STILL[name]) { return out(still(name, wide, opts), opts); }
    var fn = MOMENT[name];
    if (!fn) { return null; }
    return out(fn(wide, opts), opts);
  }

  return {
    ready: function () { return true; },
    intro: function (el, opts) {
      return play(el, "open", sequences().open, opts);
    },
    outro: function (el, opts) {
      opts = opts || {};
      var name = OUT[opts.shape] ? opts.shape : "out";
      return play(el, name, OUT[name], opts);
    },
    map: map,
    under: under,
    moment: moment,
    tallies: tallies,
    book: book,
    frame: function (name, opts) {
      opts = opts || {};
      return out(still(name, !narrowWanted(opts), opts), opts);
    },
    fit: fit,
    EMBER: EMBER,
    EMBER_DIM: EMBER_DIM,
    INK: INK,
    WIDE: WIDE,
    NARROW: NARROW,
    OPEN_CUES: OPEN_CUES,
    OPEN_LENGTH: OPEN_LENGTH,
    MOMENTS: MOMENT_NAMES,
    /* The baker's door, and the verifier's. Not part of the API: it exists so
       tools/bake-brine-art.mjs draws its frames with exactly the code the
       player would have used, and so the two can be diffed. */
    _seq: sequences,
    _compose: function (name, t, cols, rows) {
      var spec = sequences()[name];
      return spec ? composeSeq(spec, t, cols, rows) : null;
    },
    _bake: function (name, cols) {
      var k = baked(name, cols);
      return k ? new Bake(k) : null;
    },
    _BAKE_V: BAKE_V
  };
})();
