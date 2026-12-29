/* Shows how many times a thing has actually been played, on the cards and on
   the page itself.

   Only pages past the floor come back from /api/plays, so a card either gets a
   real number or stays exactly as it was. Nothing shifts around and nothing
   reads as empty: a quiet card is indistinguishable from one that was never
   going to have a number.

   Everything here is additive to markup the build already produced, so the
   page is complete and correct before this runs and stays that way if the
   request fails. */
(function () {
  "use strict";

  var CACHE = "sayer:plays";        /* sessionStorage, so a click-around costs one request */

  function paint(d) {
    if (!d || !d.ok) { return; }

    function label(n) {
      return n.toLocaleString("en-GB") + (n === 1 ? " play" : " plays");
    }
    function count(a) {
      var path = a.getAttribute("href");
      if (path.charAt(path.length - 1) !== "/") { path += "/"; }
      return d.plays[path];
    }

    /* library tiles: the count goes in the card that comes up on hover */
    var tiles = document.querySelectorAll("a.tile[href]");
    for (var t = 0; t < tiles.length; t++) {
      var tn = count(tiles[t]), slot = tiles[t].querySelector(".peek-p");
      if (tn && slot && !slot.textContent) { slot.textContent = label(tn); }
    }

    /* cards on the homepage grid */
    var cards = document.querySelectorAll("a.card3d[href]");
    for (var i = 0; i < cards.length; i++) {
      var a = cards[i], n = count(a);
      if (!n || a.querySelector(".card-plays")) { continue; }

      var meta = a.querySelector(".card-meta");
      if (!meta) {
        meta = document.createElement("div");
        meta.className = "card-meta";
        a.appendChild(meta);
      }
      var s = document.createElement("span");
      s.className = "card-plays";
      s.textContent = label(n);
      meta.appendChild(s);
    }

    /* on a game's own page the heading is .g-head, which has no counter line */
    var gh = document.querySelector(".g-head h1");
    if (gh && !document.querySelector(".g-plays")) {
      var mine0 = count({ getAttribute: function () { return location.pathname; } });
      if (mine0) {
        var g = document.createElement("span");
        g.className = "g-plays";
        g.innerHTML = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1.2v7.6L8.6 5z" fill="currentColor"/></svg>';
        g.appendChild(document.createTextNode(label(mine0)));
        /* beside the heading, in its row, rather than inside it */
        var hr = gh.closest(".h-row");
        if (hr) { hr.insertBefore(g, hr.querySelector(".info-pop")); }
        else { gh.parentNode.insertBefore(g, gh.nextSibling); }
      }
    }

    /* the page you are on, under its own heading */
    var here = location.pathname;
    if (here.charAt(here.length - 1) !== "/") { here += "/"; }
    var mine = d.plays[here];
    var head = document.querySelector(".page-head .count, .g-head .g-plays");
    if (mine && head && head.classList.contains("count") && !head.dataset.plays) {
      head.dataset.plays = "1";
      head.textContent = head.textContent + " · " +
        mine.toLocaleString("en-GB") + " plays";
    }

    /* site total, wherever a slot asks for it. The endpoint sends 0 until the
       number is worth printing, so the slot stays hidden on its own. */
    if (d.total) {
      var slots = document.querySelectorAll("[data-plays-total]");
      for (var j = 0; j < slots.length; j++) {
        slots[j].textContent = d.total.toLocaleString("en-GB");
        var wrap = slots[j].closest("[hidden]");
        if (wrap) { wrap.hidden = false; }
      }
    }
  }

  try {
    var cached = sessionStorage.getItem(CACHE);
    if (cached) { paint(JSON.parse(cached)); }
  } catch (e) { /* private mode, no cache, no matter */ }

  fetch("/api/plays").then(function (r) { return r.json(); }).then(function (d) {
    try { sessionStorage.setItem(CACHE, JSON.stringify(d)); } catch (e) { /* fine */ }
    paint(d);
  }).catch(function () { /* the page is already correct without it */ });
})();
