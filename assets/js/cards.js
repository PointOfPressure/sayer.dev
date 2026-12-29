/* Playing cards for the card games.
   One deck design (its styles live in site.css) and the motion that goes with
   it. A card is a plain element the page positions however it likes; this
   file builds the face, flips it, and flies it from one rectangle to another
   with a small arc and a landing. Tweens go through Shell.tween when the
   game shell is on the page, so a skipped sequence ends every flight at
   once, and fall back to their own frame loop when it is not.

     Cards.deck(2)                    two decks, every card face down
     Cards.shuffle(cards)             in place
     Cards.make(card)                 the element, kept on card.el
     Cards.setUp(el, true)            face up now, no motion
     Cards.flip(el, true)             a flip with depth, promise
     Cards.arrive(el, fromRect)       after laying the card out where it
                                      lands, fly it in from where it was
     Cards.slide(el, {left, top})     move an absolutely positioned card
     Cards.size(root, 62)             --cw on a board, and the small mode
     Cards.suitIcon("H")              the suit mark, for an empty pile

   Reduced motion is shorter, never absent: a move you cannot see is a move
   you cannot follow, so every duration is scaled by Cards.ms(), which takes
   a little over half the time when the browser asks for less motion. */
window.Cards = (function () {
  "use strict";

  var SUITS = ["S", "H", "D", "C"];
  var RED = { H: 1, D: 1 };
  var LABEL = { 1: "A", 11: "J", 12: "Q", 13: "K" };
  var NAME = { S: "spades", H: "hearts", D: "diamonds", C: "clubs" };
  var RANKNAME = { 1: "ace", 11: "jack", 12: "queen", 13: "king" };

  var reduced = false;
  try { reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) {}
  function ms(n) { return reduced ? Math.round(n * 0.58) : n; }

  /* ---------- the sprite: four suit shapes, written into the page once ---------- */
  var PATHS = {
    S: '<path d="M50 6C50 6 13 42 13 62c0 12 10 21 21 21 6 0 11-3 14-7-2 9-6 15-12 19h28c-6-4-10-10-12-19 3 4 8 7 14 7 11 0 21-9 21-21C87 42 50 6 50 6z"/>',
    H: '<path d="M50 92C50 92 9 63 9 36 9 22 20 11 33 11c7 0 13 4 17 10 4-6 10-10 17-10 13 0 24 11 24 25 0 27-41 56-41 56z"/>',
    D: '<path d="M50 5 89 50 50 95 11 50z"/>',
    C: '<circle cx="50" cy="29" r="18"/><circle cx="30" cy="59" r="18"/><circle cx="70" cy="59" r="18"/><path d="M42 95h16c-4-9-6-19-7-34h-2c-1 15-3 25-7 34z"/>'
  };
  var COURT = {
    11: '<path d="M22 22h56v36L50 82 22 58z"/><rect x="22" y="40" width="56" height="7" class="pc-court-cut"/>',
    12: '<path d="M14 74V44q18-24 36 0 18-24 36 0v30z"/><rect x="14" y="78" width="72" height="8" rx="2"/><circle cx="50" cy="30" r="5"/>',
    13: '<path d="M14 72V32l20 17 16-27 16 27 20-17v40z"/><rect x="14" y="76" width="72" height="8" rx="2"/>'
  };
  var spriteDone = false;
  function sprite() {
    if (spriteDone || !document.body) { return; }
    spriteDone = true;
    var s = '<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true" focusable="false">';
    SUITS.forEach(function (k) { s += '<symbol id="pcs-' + k + '" viewBox="0 0 100 100">' + PATHS[k] + '</symbol>'; });
    [11, 12, 13].forEach(function (r) { s += '<symbol id="pcc-' + r + '" viewBox="0 0 100 100">' + COURT[r] + '</symbol>'; });
    s += '</svg>';
    document.body.insertAdjacentHTML("afterbegin", s);
  }
  if (document.body) { sprite(); } else { document.addEventListener("DOMContentLoaded", sprite); }

  /* ---------- deck ---------- */
  function label(rank) { return LABEL[rank] || String(rank); }
  function colour(suit) { return RED[suit] ? "red" : "black"; }
  function name(card) { return (RANKNAME[card.rank] || card.rank) + " of " + NAME[card.suit]; }
  function deck(n, suits) {
    n = n || 1; suits = suits || SUITS;
    var out = [];
    for (var d = 0; d < n; d++) {
      for (var s = 0; s < suits.length; s++) {
        for (var r = 1; r <= 13; r++) {
          out.push({ id: suits[s] + r + "." + d, suit: suits[s], rank: r, up: false, el: null });
        }
      }
    }
    return out;
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = (Math.random() * (i + 1)) | 0, t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ---------- the face ----------
     A 250 by 350 picture. Number cards carry the classic pip layout, the
     bottom half turned; courts carry a frame and a drawn crown, tiara or
     pennant mirrored top and bottom. The corner indices are HTML so they
     can keep a floor on a phone; everything else scales with the card. */
  var L = 86, C = 125, R = 164;
  var ROW = function (r) { return 74 + r * (202 / 6); };
  var PIPS = {
    1: [[C, 3, 0]],
    2: [[C, 0, 0], [C, 6, 1]],
    3: [[C, 0, 0], [C, 3, 0], [C, 6, 1]],
    4: [[L, 0, 0], [R, 0, 0], [L, 6, 1], [R, 6, 1]],
    5: [[L, 0, 0], [R, 0, 0], [C, 3, 0], [L, 6, 1], [R, 6, 1]],
    6: [[L, 0, 0], [R, 0, 0], [L, 3, 0], [R, 3, 0], [L, 6, 1], [R, 6, 1]],
    7: [[L, 0, 0], [R, 0, 0], [C, 1.5, 0], [L, 3, 0], [R, 3, 0], [L, 6, 1], [R, 6, 1]],
    8: [[L, 0, 0], [R, 0, 0], [C, 1.5, 0], [L, 3, 0], [R, 3, 0], [C, 4.5, 1], [L, 6, 1], [R, 6, 1]],
    9: [[L, 0, 0], [R, 0, 0], [L, 2, 0], [R, 2, 0], [C, 3, 0], [L, 4, 1], [R, 4, 1], [L, 6, 1], [R, 6, 1]],
    10: [[L, 0, 0], [R, 0, 0], [C, 1, 0], [L, 2, 0], [R, 2, 0], [L, 4, 1], [R, 4, 1], [C, 5, 1], [L, 6, 1], [R, 6, 1]]
  };
  function pip(suit, x, y, size, turned) {
    var h = size / 2;
    return '<use href="#pcs-' + suit + '" x="' + (x - h) + '" y="' + (y - h) + '" width="' + size + '" height="' + size + '"' +
           (turned ? ' transform="rotate(180 ' + x + ' ' + y + ')"' : "") + '/>';
  }
  function faceSvg(suit, rank) {
    var s = '<svg class="pc-pips" viewBox="0 0 250 350" aria-hidden="true" focusable="false">';
    if (rank >= 11) {
      s += '<rect class="pc-court" x="58" y="52" width="134" height="246" rx="7"/>';
      s += '<path class="pc-court-mid" d="M60 175h130"/>';
      s += '<use href="#pcc-' + rank + '" x="80" y="66" width="90" height="90"/>';
      s += '<use href="#pcc-' + rank + '" x="80" y="194" width="90" height="90" transform="rotate(180 125 239)"/>';
      s += pip(suit, 125, 175, 22, false);
    } else if (rank === 1) {
      s += pip(suit, C, ROW(3), 104, false);
    } else {
      var list = PIPS[rank];
      for (var i = 0; i < list.length; i++) { s += pip(suit, list[i][0], ROW(list[i][1]), 40, !!list[i][2]); }
    }
    s += '</svg>';
    s += '<svg class="pc-one" viewBox="0 0 100 100" aria-hidden="true" focusable="false">' + pip(suit, 50, 52, 52, false) + '</svg>';
    return s;
  }
  function suitIcon(suit, cls) {
    return '<svg class="pc-si' + (cls ? " " + cls : "") + '" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><use href="#pcs-' + suit + '"/></svg>';
  }
  function make(card, opts) {
    opts = opts || {};
    sprite();
    var el = document.createElement("div");
    var up = opts.up == null ? !!card.up : !!opts.up;
    el.className = "pc" + (up ? "" : " down");
    el.setAttribute("data-suit", card.suit);
    el.setAttribute("data-rank", String(card.rank));
    el.setAttribute("data-colour", colour(card.suit));
    el.setAttribute("data-id", card.id);
    el.setAttribute("aria-label", up ? name(card) : "face down card");
    var ix = '<b>' + label(card.rank) + '</b>' + suitIcon(card.suit);
    el.innerHTML = '<div class="pc-face"><div class="pc-ix pc-tl">' + ix + '</div>' + faceSvg(card.suit, card.rank) +
                   '<div class="pc-ix pc-br">' + ix + '</div></div><div class="pc-back"></div>';
    card.el = el;
    card.up = up;
    return el;
  }
  function setUp(el, up) {
    el.classList.toggle("down", !up);
    if (up) {
      var r = +el.getAttribute("data-rank"), s = el.getAttribute("data-suit");
      el.setAttribute("aria-label", name({ rank: r, suit: s }));
    } else { el.setAttribute("aria-label", "face down card"); }
  }
  function size(root, cw) {
    cw = Math.round(cw);
    root.style.setProperty("--cw", cw + "px");
    root.classList.toggle("pc-small", cw < 56);
    return cw;
  }

  /* ---------- motion ---------- */
  function localTween(dur, easing, onFrame) {
    var EASE = { linear: function (t) { return t; }, out: function (t) { return 1 - (1 - t) * (1 - t); },
                 inOut: function (t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; } };
    var fn = typeof easing === "function" ? easing : (EASE[easing] || EASE.out);
    return new Promise(function (resolve) {
      var t0 = performance.now();
      if (!(dur > 0)) { onFrame(1, 1); resolve(); return; }
      function frame(now) {
        var t = Math.min(1, (now - t0) / dur);
        if (t >= 1) { onFrame(1, 1); resolve(); return; }
        onFrame(fn(t), t);
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }
  function tween(dur, easing, onFrame) {
    if (window.Shell && Shell.tween) { return Shell.tween(dur, easing, onFrame); }
    return localTween(dur, easing, onFrame);
  }
  function wait(n) {
    if (window.Shell && Shell.wait) { return Shell.wait(n); }
    return new Promise(function (r) { setTimeout(r, n); });
  }
  function rectOf(x) { return x && typeof x.getBoundingClientRect === "function" ? x.getBoundingClientRect() : x; }

  /* A flip is a quarter turn to edge on, the swap, and a quarter turn back,
     with the card lifted a little through the middle so it has depth. Both
     faces stay in the tree; the class swap at the midpoint is what changes
     the picture, so it works the same in every engine and needs no 3D
     context above it. */
  function flip(el, up, opts) {
    opts = opts || {};
    up = !!up;
    var isUp = !el.classList.contains("down");
    if (isUp === up) { return Promise.resolve(); }
    var dur = ms(opts.ms == null ? 320 : opts.ms);
    var base = opts.base != null ? opts.base : (el.style.transform || "");
    var dir = up ? 1 : -1, swapped = false;
    el.classList.add("flipping");
    var z = el.style.zIndex;
    el.style.zIndex = String((parseInt(z, 10) || 0) + 2000);
    return tween(dur, "inOut", function (k) {
      if (k >= 0.5 && !swapped) { swapped = true; setUp(el, up); }
      var a = k < 0.5 ? k * 180 : k * 180 - 180;
      var lift = Math.sin(k * Math.PI);
      el.style.transform = base + " perspective(900px) rotateY(" + (dir * a).toFixed(2) + "deg) scale(" + (1 + 0.07 * lift).toFixed(4) + ")";
    }).then(function () {
      if (!swapped) { setUp(el, up); }
      el.style.transform = base;
      el.style.zIndex = z;
      el.classList.remove("flipping");
    });
  }

  /* Lay the card out where it lands first, then call this with the rect it
     came from: the card is shown back there and flown in along a shallow
     arc, growing in a touch through the middle of the flight, settling with
     a small landing at the end. spin is a starting tilt in degrees that
     comes out by the landing; endSpin leaves a card turned, for a double
     down. */
  function arrive(el, from, opts) {
    opts = opts || {};
    from = rectOf(from);
    var to = el.getBoundingClientRect();
    if (!from || !to.width) { return Promise.resolve(); }
    var dx = (from.left + from.width / 2) - (to.left + to.width / 2);
    var dy = (from.top + from.height / 2) - (to.top + to.height / 2);
    var dist = Math.hypot(dx, dy);
    var endSpin = opts.endSpin || 0;
    var endT = endSpin ? "rotate(" + endSpin + "deg)" : (opts.base || "");
    if (dist < 1 && !opts.spin) { el.style.transform = endT; return Promise.resolve(); }
    var dur = ms(opts.ms == null ? Math.max(180, Math.min(420, 110 + dist * 0.32)) : opts.ms);
    var arc = opts.arc == null ? Math.min(44, dist * 0.14) : opts.arc;
    var nx = 0, ny = 0;
    if (dist > 0.5) { nx = -dy / dist; ny = dx / dist; if (ny > 0) { nx = -nx; ny = -ny; } }
    var s0 = opts.scale === false || !from.width ? 1 : Math.max(0.35, Math.min(1.6, from.width / to.width));
    var spin = opts.spin || 0;
    var lift = opts.lift == null ? 0.06 : opts.lift;
    var z = el.style.zIndex;
    el.style.zIndex = String((parseInt(z, 10) || 0) + 1000);
    el.classList.add("flying");
    var ease = opts.ease || "out";
    return tween(dur, ease, function (k, raw) {
      var bump = Math.sin(Math.PI * k);
      var x = dx * (1 - k) + nx * arc * bump;
      var y = dy * (1 - k) + ny * arc * bump;
      var sc = s0 + (1 - s0) * k;
      sc *= 1 + lift * bump;
      var rot = spin * (1 - k) + endSpin * k;
      el.style.transform = "translate(" + x.toFixed(2) + "px," + y.toFixed(2) + "px) rotate(" + rot.toFixed(2) + "deg) scale(" + sc.toFixed(4) + ")";
    }).then(function () {
      el.style.transform = endT;
      el.style.zIndex = z;
      el.classList.remove("flying");
      if (opts.land === false) { return; }
      /* the landing: a small press into the surface and back */
      return tween(ms(120), "out", function (k) {
        var p = 1 - 0.03 * Math.sin(Math.PI * k);
        el.style.transform = endT + " scale(" + p.toFixed(4) + ")";
      }).then(function () { el.style.transform = endT; });
    });
  }

  /* Move an absolutely positioned card by its left and top, easing there,
     with the same small landing. */
  function slide(el, to, opts) {
    opts = opts || {};
    var l0 = parseFloat(el.style.left) || 0, t0 = parseFloat(el.style.top) || 0;
    var l1 = to.left, t1 = to.top;
    var dist = Math.hypot(l1 - l0, t1 - t0);
    var dur = ms(opts.ms == null ? Math.max(140, Math.min(360, 90 + dist * 0.3)) : opts.ms);
    var z = el.style.zIndex;
    if (opts.raise !== false) { el.style.zIndex = String((parseInt(z, 10) || 0) + 1000); }
    var arc = opts.arc || 0, nx = 0, ny = 0;
    if (arc && dist > 0.5) { nx = -(t1 - t0) / dist; ny = (l1 - l0) / dist; if (ny > 0) { nx = -nx; ny = -ny; } }
    return tween(dur, opts.ease || "out", function (k) {
      var b = Math.sin(Math.PI * k);
      el.style.left = (l0 + (l1 - l0) * k + nx * arc * b).toFixed(2) + "px";
      el.style.top = (t0 + (t1 - t0) * k + ny * arc * b).toFixed(2) + "px";
      if (opts.lift !== false) { el.style.transform = "scale(" + (1 + 0.05 * b).toFixed(4) + ")"; }
    }).then(function () {
      el.style.left = l1 + "px"; el.style.top = t1 + "px";
      if (opts.raise !== false) { el.style.zIndex = z; }
      if (opts.land === false) { el.style.transform = ""; return; }
      return tween(ms(110), "out", function (k) {
        el.style.transform = "scale(" + (1 - 0.03 * Math.sin(Math.PI * k)).toFixed(4) + ")";
      }).then(function () { el.style.transform = ""; });
    });
  }

  /* a refused move: a short shake in place */
  function nudge(el) {
    var base = el.style.transform || "";
    return tween(ms(220), "linear", function (k) {
      var x = Math.sin(k * Math.PI * 4) * 4 * (1 - k);
      el.style.transform = base + " translateX(" + x.toFixed(2) + "px)";
    }).then(function () { el.style.transform = base; });
  }

  return {
    SUITS: SUITS, label: label, colour: colour, name: name,
    deck: deck, shuffle: shuffle, make: make, setUp: setUp, size: size, suitIcon: suitIcon,
    flip: flip, arrive: arrive, slide: slide, nudge: nudge, tween: tween, wait: wait,
    ms: ms, reduced: function () { return reduced; }
  };
})();
