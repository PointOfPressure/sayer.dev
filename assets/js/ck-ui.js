/* Clicker: the shell, the store and the generator column.
   Panels are built once and their nodes updated in place. Rebuilding from
   innerHTML would throw away the tooltip being read and the scroll position
   every time, so the DOM is only rebuilt when the set of things in it
   changes. The panes you play live in ck-play.js. */
CK.UI = (function () {
  "use strict";
  var Game = CK.Game, Mini = CK.Mini, Fx = CK.Fx, Au = CK.Audio;
  var G = CK.GEN;
  var $ = function (id) { return document.getElementById(id); };

  var app, pane, tipEl, tipFor = null;
  var genRows = [], upTiles = {}, upGrid, upSig = "", achGrid, achSig = "";
  var tab = "upgrades", buyMode = 1, sellMode = false;
  var built = {}, surgeEl = null, tickerAt = 0, tickerI = 0;

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (html !== undefined) { e.innerHTML = html; }
    return e;
  }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function glyph(paths, tier) {
    var d = "";
    for (var i = 0; i < paths.length; i++) { d += '<path d="' + paths[i] + '"/>'; }
    var ring = "";
    if (tier !== undefined && tier !== null) {
      var frac = (tier + 1) / 12, c = 2 * Math.PI * 11.1;
      ring = '<circle class="ck-tier" cx="12" cy="12" r="11.1" stroke-dasharray="' +
             (c * frac).toFixed(2) + " " + c.toFixed(2) + '" />';
    }
    return '<svg class="ck-gly" viewBox="0 0 24 24" aria-hidden="true">' + d + ring + "</svg>";
  }

  /* ---------- tooltip ----------
     One element, moved and refilled. Anchored to the side of the target with
     the most room, and clamped to the shell so nothing opens off-screen on a
     phone. */
  function tip(target, html) {
    if (!html) { return; }
    tipFor = target;
    tipEl.innerHTML = html;
    tipEl.classList.add("on");
    var r = target.getBoundingClientRect(), a = app.getBoundingClientRect();
    var w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    var x = r.left - a.left - w - 12;
    if (x < 8) { x = r.right - a.left + 12; }
    if (x + w > a.width - 8) { x = Math.max(8, a.width - w - 8); }
    var y = r.top - a.top + r.height / 2 - h / 2;
    y = Math.max(8, Math.min(a.height - h - 8, y));
    tipEl.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
  }
  function untip(target) {
    if (target && tipFor !== target) { return; }
    tipFor = null;
    tipEl.classList.remove("on");
  }
  function bindTip(node, fn) {
    node.addEventListener("pointerenter", function () { tip(node, fn()); });
    node.addEventListener("pointerleave", function () { untip(node); });
    node.addEventListener("focus", function () { tip(node, fn()); });
    node.addEventListener("blur", function () { untip(node); });
  }

  /* ---------- toasts ---------- */
  function toast(title, line, kind) {
    var host = $("ckToasts");
    var t = el("div", "ck-toast" + (kind ? " " + kind : ""),
      "<b>" + esc(title) + "</b>" + (line ? "<span>" + esc(line) + "</span>" : ""));
    host.appendChild(t);
    requestAnimationFrame(function () { t.classList.add("on"); });
    setTimeout(function () {
      t.classList.remove("on");
      setTimeout(function () { if (t.parentNode) { t.parentNode.removeChild(t); } }, 400);
    }, 4200);
    while (host.children.length > 3) { host.removeChild(host.firstChild); }
  }

  /* ---------- the counter and the disc ---------- */
  var disc, discScale = 1, discVel = 0, chainEl, chainBar, pulseEl;

  function buildLeft() {
    disc = $("ckDisc");
    pulseEl = $("ckPulse");
    chainEl = $("ckChain");
    chainBar = $("ckChainBar");

    disc.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      hit(Game.click(), e.clientX, e.clientY);
    });
    disc.addEventListener("pointermove", function (e) {
      var r = disc.getBoundingClientRect();
      disc.style.setProperty("--mx", ((e.clientX - r.left) / r.width * 100).toFixed(1) + "%");
      disc.style.setProperty("--my", ((e.clientY - r.top) / r.height * 100).toFixed(1) + "%");
    });
    disc.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") { return; }
      e.preventDefault();
      var r = disc.getBoundingClientRect();
      hit(Game.click(), r.left + r.width / 2, r.top + r.height / 2);
    });
  }

  /* One click, however it arrived. On-beat clicks get a louder pop, a wider
     ring and a flash on the disc, because the only way anyone learns the beat
     exists is by being told when they hit it. */
  function hit(res, x, y) {
    discVel -= res.beat ? 4.6 : 3.4;
    Au.click(Game.chain, res.beat);
    Fx.pop(x, y, "+" + Game.fmt(res.value), { size: res.beat ? 20 : 15 });
    Fx.ring(x, y, { to: (res.beat ? 78 : 54) + Math.min(40, res.chain * 2),
                    width: res.beat ? 2 : 1, alpha: res.beat ? 0.75 : 0.5 });
    if (res.beat) {
      beatFlash = 1;
      Fx.burst(x, y, Math.min(18, 6 + Game.syncRun), { speed: 170 });
    } else if (res.chain > 1 && res.chain % 12 === 0) {
      Fx.burst(x, y, 10);
    } else {
      /* every click throws a few sparks off the disc, not only the beats */
      Fx.burst(x, y, 4, { speed: 120, max: 0.45, r: 1.2 });
    }
  }
  var beatFlash = 0;

  function stepDisc(dt) {
    /* spring back to rest: the press is integrated, not transitioned */
    var k = Fx.reduced ? 320 : 190, c = Fx.reduced ? 26 : 17;
    discVel += (-k * (discScale - 1) - c * discVel) * dt;
    discScale += discVel * dt;
    if (discScale < 0.86) { discScale = 0.86; discVel = 0; }
    disc.style.transform = "scale(" + discScale.toFixed(4) + ")";

    /* The approach ring closes on the disc edge and arrives on the beat. It
       is the whole tutorial for the pulse: click when it lands. */
    var p = Game.pulse();
    var scale = 1.42 - 0.42 * p;
    pulseEl.style.transform = "scale(" + scale.toFixed(4) + ")";
    pulseEl.style.opacity = (0.10 + p * 0.5).toFixed(3);
    if (beatFlash > 0) {
      beatFlash = Math.max(0, beatFlash - dt * 3.4);
      disc.style.setProperty("--beat", beatFlash.toFixed(3));
    } else if (disc.style.getPropertyValue("--beat") !== "0") {
      disc.style.setProperty("--beat", "0");
    }
  }

  /* ---------- generator column ---------- */
  function buildGens() {
    var host = $("ckGenList");
    host.innerHTML = "";
    genRows = G.map(function (g, i) {
      var row = el("button", "ck-gen");
      row.type = "button";
      row.innerHTML =
        '<span class="ck-gen-ic">' + glyph(g.glyph) + "</span>" +
        '<span class="ck-gen-mid"><b></b><span class="ck-gen-cost"></span>' +
        '<span class="ck-gen-feed"><i></i></span></span>' +
        '<span class="ck-gen-n"></span>';
      row.__name = row.querySelector("b");
      row.__cost = row.querySelector(".ck-gen-cost");
      row.__n = row.querySelector(".ck-gen-n");
      row.__feed = row.querySelector(".ck-gen-feed");
      row.__feedBar = row.querySelector(".ck-gen-feed i");
      row.addEventListener("click", function () {
        var n;
        if (sellMode) {
          n = Game.sellGen(i, buyMode);
          if (n) { Au.buy(); }
        } else {
          n = Game.buyGen(i, buyMode);
          if (n) {
            Au.buy();
            var r = row.getBoundingClientRect();
            Fx.pop(r.left + 40, r.top + r.height / 2, "+" + n + " " + g.name.toLowerCase(),
              { dim: 1, size: 12, rise: 28 });
          }
        }
        if (n) { tip(row, genTip(i)); refreshStore(); }
      });
      bindTip(row, function () { return genTip(i); });
      host.appendChild(row);
      return row;
    });
  }

  function genTip(i) {
    var g = G[i], owned = Game.ownedOf(g.id), M = Game.M;
    var each = M.perGen[i] / Math.max(1, owned);
    var share = M.cps > 0 ? (M.perGen[i] / M.cps * 100) : 0;
    var cost = sellMode ? null : Game.bulkCost(i, buyMode === -1 ? Math.max(1, Game.maxAfford(i)) : buyMode);
    var h = '<h4>' + esc(g.name) + "</h4>";
    h += '<p class="ck-tip-blurb">' + esc(g.blurb) + "</p>";
    h += '<dl>';
    h += "<dt>Owned</dt><dd>" + owned + "</dd>";
    if (cost !== null) {
      h += "<dt>Cost</dt><dd>" + Game.fmt(cost) + "</dd>";
      /* what the supply looks like after the purchase, before it is made:
         "max" on the top rung is often a way to starve it */
      if (i > 0) {
        var n2 = buyMode === -1 ? Math.max(1, Game.maxAfford(i)) : buyMode;
        var want = (owned + n2) * M.feed, got = Game.ownedOf(G[i - 1].id);
        var after = got >= want ? 1 : M.effFloor + (1 - M.effFloor) * (got / want);
        if (after < 0.999) {
          h += "<dt>Fed after</dt><dd>" + Math.round(after * 100) + "%</dd>";
        }
      }
    } else if (owned) {
      var back = 0, n = Math.min(buyMode === -1 ? owned : buyMode, owned);
      for (var k = 0; k < n; k++) { back += Game.genCost(i, owned - 1 - k) * 0.5; }
      h += "<dt>Refund</dt><dd>" + Game.fmt(back) + "</dd>";
    }
    if (owned) {
      h += "<dt>Each</dt><dd>" + Game.rate(each) + "/s</dd>";
      h += "<dt>Total</dt><dd>" + Game.rate(M.perGen[i]) + "/s</dd>";
      if (i > 0) {
        h += "<dt>Supply</dt><dd>" + Math.round((M.eff[i] || 1) * 100) + "%</dd>";
      }
      if (Game.M.flags.ledger) {
        h += "<dt>Share</dt><dd>" + share.toFixed(1) + "% of production</dd>";
      }
    } else {
      h += "<dt>Each</dt><dd>" + Game.rate(g.cps * Game.M.allMult) + "/s</dd>";
    }
    h += "</dl>";
    if (i > 0) {
      var need = Math.ceil(Math.max(1, owned) * M.feed);
      if (M.short[i] > 0) {
        h += '<p class="ck-tip-note">Running at ' + Math.round(M.eff[i] * 100) + '%. Needs ' +
             M.short[i] + " more " + G[i - 1].plural + " to run flat out.</p>";
      } else {
        h += '<p class="ck-tip-note">Fed by ' + G[i - 1].plural + ", " + M.feed.toFixed(2) +
             " each. " + need + " would cover " + Math.max(1, owned) + ".</p>";
      }
    }
    return h;
  }

  function refreshGens() {
    var M = Game.M, unlockedTo = 0, i;
    /* a generator shows once you could plausibly afford it, plus one ahead,
       so the column grows with the run instead of listing twenty locked rows */
    for (i = 0; i < G.length; i++) {
      if (Game.ownedOf(G[i].id) > 0 || Game.state.allTime >= G[i].cost * 0.45) { unlockedTo = i + 1; }
    }
    /* always one more than you can afford, so the column reads as a ladder
       with a next rung rather than a list that has ended */
    unlockedTo = Math.min(G.length, Math.max(2, unlockedTo + 1));
    for (i = 0; i < G.length; i++) {
      var row = genRows[i], g = G[i], owned = Game.ownedOf(g.id);
      if (i >= unlockedTo) {
        if (!row.hidden) { row.hidden = true; }
        continue;
      }
      if (row.hidden) { row.hidden = false; }
      var n = buyMode === -1 ? Math.max(1, Game.maxAfford(i)) : buyMode;
      var cost = Game.bulkCost(i, n);
      var can = sellMode ? owned > 0 : Game.state.clicks >= cost;
      row.__name.textContent = g.name;
      row.__cost.textContent = sellMode
        ? (owned ? "sell " + Math.min(n, owned) : "none")
        : Game.fmt(cost);
      row.__n.textContent = owned ? owned : "";
      row.classList.toggle("can", can);
      row.classList.toggle("owned", owned > 0);

      /* the supply line, which is the one thing a player has to be able to
         read at a glance to play this game at all */
      var eff = M.eff[i] === undefined ? 1 : M.eff[i];
      var starved = owned > 0 && eff < 0.999;
      row.__feed.hidden = !starved;
      if (starved) {
        row.__feedBar.style.width = (eff * 100).toFixed(1) + "%";
        row.__feed.classList.toggle("low", eff < 0.6);
        row.__cost.textContent = (sellMode ? row.__cost.textContent + " · " : Game.fmt(cost) + " · ") +
          Math.round(eff * 100) + "% fed";
      }
      /* not `disabled`: Chrome fires no pointer events on those, so the
         tooltip would vanish on everything you cannot yet afford */
      row.setAttribute("aria-disabled", can ? "false" : "true");
    }
  }

  /* ---------- upgrade store ---------- */
  function upTip(u) {
    var h = '<h4>' + esc(u.name) + "</h4>";
    var kind = { tier: "Generator", click: "Clicking", synergy: "Synergy",
                 reso: "Resonance", surge: "Surge", system: "System" }[u.kind] || "";
    h += '<p class="ck-tip-kind">' + kind +
         (u.kind === "tier" ? " &middot; tier " + (u.tier + 1) + " of 12" : "") + "</p>";
    h += '<p class="ck-tip-blurb">' + esc(u.desc) + "</p>";
    if (u.note) { h += '<p class="ck-tip-note">' + esc(u.note) + "</p>"; }
    h += '<dl><dt>Cost</dt><dd>' + Game.fmt(Game.upCost(u)) + "</dd>";
    if (Game.state.ups[u.id]) { h += "<dt>Owned</dt><dd>yes</dd>"; }
    h += "</dl>";
    return h;
  }

  var KIND_LABEL = { click: "Clicking", synergy: "Synergy", reso: "Resonance",
                     surge: "Surges", system: "System" };

  /* A card with a name on it. There are about a dozen line glyphs for three
     hundred upgrades, so an icon-only grid would be a wall of identical
     circles. The name is the icon. */
  function buildUpTile(u) {
    var t = el("button", "ck-up");
    t.type = "button";
    var sub = u.kind === "tier" ? G[u.gen].name + " · tier " + (u.tier + 1)
                                : (KIND_LABEL[u.kind] || "");
    t.innerHTML =
      '<span class="ck-up-ic">' + glyph(u.glyph, u.kind === "tier" ? u.tier : undefined) + "</span>" +
      '<span class="ck-up-tx"><b>' + esc(u.name) + "</b><span>" + esc(sub) + "</span></span>" +
      '<span class="ck-up-cost"></span>';
    t.__cost = t.querySelector(".ck-up-cost");
    t.setAttribute("aria-label", u.name);
    t.addEventListener("click", function () {
      if (Game.buyUp(u.id)) {
        Au.upgrade();
        var r = t.getBoundingClientRect();
        Fx.ring(r.left + r.width / 2, r.top + r.height / 2, { to: 46 });
        untip(t);
        refreshStore();
      }
    });
    bindTip(t, function () { return upTip(u); });
    upTiles[u.id] = t;
    return t;
  }

  function refreshStore() {
    /* the grid is only rebuilt when the *set* changes; affordability is a
       class toggle on nodes that already exist */
    var list = [], i, u;
    for (i = 0; i < CK.UP.length; i++) {
      u = CK.UP[i];
      if (Game.state.ups[u.id]) { continue; }
      if (!Game.unlocked(u)) { continue; }
      list.push(u);
    }
    list.sort(function (a, b) { return a.cost - b.cost; });
    var sig = list.length + ":" + (list[0] ? list[0].id : "") + ":" + (list[list.length - 1] ? list[list.length - 1].id : "");
    if (sig !== upSig) {
      upSig = sig;
      upGrid.innerHTML = "";
      for (i = 0; i < list.length; i++) {
        upGrid.appendChild(upTiles[list[i].id] || buildUpTile(list[i]));
      }
      $("ckUpCount").textContent = list.length ? list.length + " available" : "nothing new";
    }
    for (i = 0; i < list.length; i++) {
      var tile = upTiles[list[i].id], cost = Game.upCost(list[i]);
      var can = Game.state.clicks >= cost;
      if (tile.__can !== can) { tile.__can = can; tile.classList.toggle("can", can); }
      var key = cost + Game.state.opts.notation;
      if (tile.__shown !== key) { tile.__shown = key; tile.__cost.textContent = Game.fmt(cost); }
    }
    $("ckOwnCount").textContent = Game.M.upCount + " of " + CK.UP.length + " owned";
    refreshGens();
  }

  /* ---------- panes ---------- */
  var PANES = [
    { id: "upgrades", name: "Store" },
    { id: "gens", name: "Build", mobile: true },
    { id: "jobs", name: "Jobs", flag: "jobs" },
    { id: "route", name: "Routing", flag: "route" },
    { id: "bench", name: "Bench", flag: "overclock" },
    { id: "market", name: "Market", flag: "market" },
    { id: "sky", name: "Sky", flag: "constel" },
    { id: "achieve", name: "Awards" },
    { id: "lattice", name: "Ascend" },
    { id: "stats", name: "Stats" },
    { id: "settings", name: "Settings" }
  ];
  /* the panes you play rather than shop in live in ck-play.js */
  var PLAY = { jobs: 1, route: 1, bench: 1, market: 1, sky: 1 };

  function buildTabs() {
    var nav = $("ckTabs");
    nav.innerHTML = "";
    /* The pills scroll sideways when there are more than fit; the fullscreen
       control sits outside that strip so it cannot scroll off, which on a
       phone is the only way into fullscreen at all. */
    var strip = el("div", "ck-tabstrip");
    nav.appendChild(strip);
    PANES.forEach(function (p) {
      var b = el("button", "ck-tab", esc(p.name));
      b.type = "button";
      b.dataset.tab = p.id;
      b.addEventListener("click", function () { setTab(p.id); });
      strip.appendChild(b);
      p.el = b;
    });
    /* In fullscreen the page header is gone, so the only way back out has to
       live inside the app. */
    var f = el("button", "ck-tab ck-tab-fs",
      '<svg viewBox="0 0 16 16" aria-hidden="true">' +
      '<path d="M6 1.6H1.6V6M10 1.6h4.4V6M6 14.4H1.6V10M10 14.4h4.4V10"/></svg>');
    f.type = "button";
    f.title = "Fullscreen (F)";
    f.setAttribute("aria-label", "Toggle fullscreen");
    f.addEventListener("click", function () { if (fsToggle) { fsToggle(); } });
    nav.appendChild(f);
  }
  var fsToggle = null;

  function setTab(id) {
    tab = id;
    app.dataset.tab = id;
    PANES.forEach(function (p) { p.el.classList.toggle("on", p.id === id); });
    document.querySelectorAll(".ck-pane").forEach(function (p) {
      p.hidden = p.dataset.pane !== id;
    });
    if (!built[id]) { built[id] = true; buildPane(id); }
    renderPane();
  }

  function refreshTabs() {
    PANES.forEach(function (p) {
      var show = !p.flag || !!Game.M.flags[p.flag];
      if (p.el.hidden !== !show) { p.el.hidden = !show; }
    });
  }

  function paneEl(id) { return document.querySelector('.ck-pane[data-pane="' + id + '"]'); }

  function buildPane(id) {
    var host = paneEl(id);
    if (!host) { return; }
    if (PLAY[id]) { CK.Play.build(id, host); }
    else if (id === "achieve") { buildAch(host); }
    else if (id === "lattice") { buildLattice(host); }
    else if (id === "settings") { buildSettings(host); }
  }

  /* ---------- achievements ---------- */
  function buildAch(host) {
    host.innerHTML = '<div class="ck-pane-head"><h2>Awards</h2><span id="ckAchCount"></span></div>' +
      '<p class="ck-note">Every award except the hidden ones adds to resonance, ' +
      'which the resonance upgrades turn into production.</p>' +
      '<div class="ck-ach-grid" id="ckAchGrid"></div>';
    achGrid = $("ckAchGrid");
  }
  function renderAch() {
    var list = [], i, a;
    for (i = 0; i < CK.ACH.length; i++) {
      a = CK.ACH[i];
      if (a.kind === "shadow" && !Game.state.achs[a.id]) { continue; }
      list.push(a);
    }
    var sig = list.length + ":" + Game.M.achAll;
    if (sig !== achSig) {
      achSig = sig;
      achGrid.innerHTML = "";
      list.forEach(function (a) {
        var got = !!Game.state.achs[a.id];
        var t = el("div", "ck-ach" + (got ? " got" : "") + (a.kind === "shadow" ? " shadow" : ""));
        t.tabIndex = 0;
        t.innerHTML = glyph(a.glyph, a.ring);
        bindTip(t, function () {
          return "<h4>" + esc(a.name) + "</h4>" +
            '<p class="ck-tip-kind">' + (a.kind === "shadow" ? "Hidden" : got ? "Earned" : "Not yet") + "</p>" +
            '<p class="ck-tip-blurb">' + esc(a.desc) + "</p>";
        });
        achGrid.appendChild(t);
      });
    }
    var shadow = 0;
    for (i = 0; i < CK.ACH.length; i++) { if (CK.ACH[i].kind === "shadow") { shadow++; } }
    $("ckAchCount").textContent = Game.M.achAll + " of " + (CK.ACH.length - shadow) +
      ", plus " + shadow + " hidden";
  }

  /* ---------- lattice ---------- */
  function buildLattice(host) {
    host.innerHTML =
      '<div class="ck-pane-head"><h2>Ascension</h2><span id="ckShards"></span></div>' +
      '<div class="ck-asc glass">' +
        '<div><b id="ckAscGain">0</b><span>shards waiting</span></div>' +
        '<div class="ck-asc-bar"><i id="ckAscBar"></i></div>' +
        '<p class="ck-note" id="ckAscNote"></p>' +
        '<button class="btn btn-primary" id="ckAscend" type="button">Ascend</button>' +
      "</div>" +
      '<div class="ck-lat-wrap"><div class="ck-lat" id="ckLat"></div></div>';
    $("ckAscend").addEventListener("click", function () {
      var gain = Game.pendingShards();
      if (gain <= 0) { return; }
      if (!window.confirm("Ascend now?\n\nYou keep your awards, your shards and the lattice. " +
        "Everything else - clicks, generators, upgrades - starts again.\n\n" +
        "You gain " + gain + " shard" + (gain === 1 ? "" : "s") + ".")) { return; }
      Game.ascend();
      Au.ascend();
      Fx.clear();
      upSig = ""; achSig = "";
      toast("Ascended", "+" + gain + " shards", "good");
      refreshStore();
    });
    var lat = $("ckLat");
    var cols = 7, rows = 11;
    var svg = '<svg class="ck-lat-lines" viewBox="0 0 ' + (cols * 100) + " " + (rows * 92) + '" preserveAspectRatio="none">';
    CK.LATTICE.forEach(function (n) {
      n.need.forEach(function (pid) {
        var p = CK.LATTICE_BY_ID[pid];
        if (!p) { return; }
        svg += '<line data-edge="' + p.id + ">" + n.id + '" x1="' + (p.col * 100 + 50) +
          '" y1="' + (p.row * 92 + 46) + '" x2="' + (n.col * 100 + 50) +
          '" y2="' + (n.row * 92 + 46) + '"/>';
      });
    });
    svg += "</svg>";
    lat.innerHTML = svg;
    CK.LATTICE.forEach(function (n) {
      var b = el("button", "ck-node");
      b.type = "button";
      b.style.left = ((n.col + 0.5) / cols * 100) + "%";
      b.style.top = ((n.row + 0.5) / rows * 100) + "%";
      b.innerHTML = glyph(n.repeat ? CK.GLYPH.shard : CK.GLYPH.node) +
        "<span>" + esc(n.name) + "</span>";
      b.__label = b.querySelector("span");
      b.addEventListener("click", function () {
        if (Game.buyNode(n.id)) {
          Au.good();
          toast(n.name, n.repeat ? "Now at " + Game.nodeLevel(n.id) : "Lattice node bought", "good");
          renderLattice();
        }
      });
      bindTip(b, function () {
        var cost = Game.nodeCost(n), lvl = Game.nodeLevel(n.id);
        return "<h4>" + esc(n.name) + (n.repeat && lvl ? " " + lvl : "") + "</h4>" +
          '<p class="ck-tip-kind">' + cost + " shard" + (cost === 1 ? "" : "s") + "</p>" +
          '<p class="ck-tip-blurb">' + esc(n.desc) + "</p>" +
          (lvl && !n.repeat ? '<p class="ck-tip-note">Owned. Survives every ascension.</p>'
            : Game.nodeAvailable(n) ? "" : '<p class="ck-tip-note">Needs what comes before it.</p>');
      });
      n.el = b;
      lat.appendChild(b);
    });
  }

  function renderLattice() {
    var s = Game.state;
    $("ckShards").textContent = s.shards + " shard" + (s.shards === 1 ? "" : "s") +
      " · " + s.ascensions + " ascension" + (s.ascensions === 1 ? "" : "s");
    var gain = Game.pendingShards();
    $("ckAscGain").textContent = gain;
    /* the bar measures progress towards the shard AFTER the ones already
       waiting, so it keeps moving instead of sitting full once you can ascend */
    var prev = Game.shardAt(s.shardsEarned + gain);
    var next = Game.shardAt(s.shardsEarned + gain + 1);
    var span = Math.max(1, next - prev);
    $("ckAscBar").style.width = Math.max(0, Math.min(100, (s.allTime - prev) / span * 100)) + "%";
    $("ckAscNote").textContent = gain > 0
      ? "Ascending now trades this run for " + gain + " shard" + (gain === 1 ? "" : "s") + "."
      : "Next shard at " + Game.fmt(next) + " all-time clicks. You have " + Game.fmt(s.allTime) + ".";
    $("ckAscend").disabled = gain <= 0;
    CK.LATTICE.forEach(function (n) {
      var lvl = Game.nodeLevel(n.id), avail = Game.nodeAvailable(n);
      var can = avail && s.shards >= Game.nodeCost(n);
      n.el.classList.toggle("got", lvl > 0);
      n.el.classList.toggle("can", can);
      n.el.classList.toggle("locked", !lvl && !avail);
      n.el.setAttribute("aria-disabled", can ? "false" : "true");
      if (n.repeat) { n.el.__label.textContent = n.name + (lvl ? " " + lvl : ""); }
    });
    var lines = document.querySelectorAll(".ck-lat-lines line");
    for (var i = 0; i < lines.length; i++) {
      var ids = lines[i].dataset.edge.split(">");
      lines[i].classList.toggle("on", !!s.lattice[ids[0]] && !!s.lattice[ids[1]]);
    }
  }

  /* ---------- stats ---------- */
  function renderStats() {
    var s = Game.state, M = Game.M, host = paneEl("stats");
    var rows = [
      ["This ascension", ""],
      ["Clicks banked", Game.fmt(s.clicks)],
      ["Earned this run", Game.fmt(s.earned)],
      ["Production", Game.rate(M.cps) + " a second"],
      ["Per click", Game.fmt(M.click * Game.chainMult() + M.cps * M.cpsClick)],
      ["Generators owned", M.genCount],
      ["Upgrades owned", M.upCount + " of " + CK.UP.length],
      ["Run time", Game.time(s.runTime)],
      ["All time", ""],
      ["Clicks earned, ever", Game.fmt(s.allTime)],
      ["Clicked by hand", Game.fmt(s.handClicks) + " times"],
      ["Earned by hand", Game.fmt(s.handEarned)],
      ["Best chain", s.bestChain],
      ["Best rate", Game.rate(s.bestCps) + " a second"],
      ["Clicks on the beat", Game.fmt(s.syncs) + ", best run of " + s.bestSync],
      ["Contracts completed", s.contractsDone],
      ["Boards routed", (s.mini.routes || 0) + ", biggest " + (s.mini.routeBest || 0) + " square"],
      ["Bench", (s.mini.ocBank || 0) + " banked, " + (s.mini.ocTrips || 0) +
        " tripped, best " + Math.floor(s.mini.ocBest || 0) + "s"],
      ["Market", (s.mini.mkWins || 0) + " won, " + (s.mini.mkBust || 0) + " blown up"],
      ["Surges caught", s.surgesClicked + " of " + s.surgesSeen + " seen"],
      ["Bad surges defused", s.defused],
      ["Ascensions", s.ascensions],
      ["Shards", s.shards + " held, " + s.shardsEarned + " earned"],
      ["Awards", M.achAll + " of " + CK.ACH.length],
      ["Played", Game.time(s.playTime)],
      ["Multipliers", ""],
      ["Global", "x" + Game.fmt(M.allMult)],
      ["Resonance", "x" + M.resoMult.toFixed(3) + " (" + M.reso.toFixed(2) + " resonance)"],
      ["Click power", "x" + Game.fmt(M.click / Math.max(1, M.clickBase))],
      ["Chain", "up to x" + (1 + (M.chainCap - 1) * M.chainStep).toFixed(2) + " at " + M.chainCap],
      ["Fingers", M.fingers ? "+" + Game.fmt(M.fingers) + " per click per generator" : "none"],
      ["Generator discount", Math.round(M.discount * 100) + "%"],
      ["Offline", Math.round(M.offline * 100) + "% for up to " + M.offlineCap + "h"],
      ["Surges", "x" + (1 / M.surgeFreq).toFixed(2) + " as often, x" + M.surgeDur.toFixed(2) +
        " as long, x" + M.surgePow.toFixed(2) + " payout"],
      ["Feed ratio", M.feed.toFixed(2) + " of the tier below, per unit"],
      ["Unfed output", Math.round(M.effFloor * 100) + "%"],
      ["Beat", "x" + M.beatBonus.toFixed(1) + " inside " +
        Math.round(M.beatWindow * 1000) + "ms"],
      ["Routing", s.mini.routeRun ? "x" +
        Math.pow(1.08 + M.routeBonus, s.mini.routeRun).toFixed(2) + " this run" : "none this run"]
    ];
    var h = '<div class="ck-pane-head"><h2>Statistics</h2><span>' +
      Game.time(s.playTime) + " played</span></div><dl class=\"ck-stats\">";
    rows.forEach(function (r) {
      if (r[1] === "") { h += '<dt class="hd">' + esc(r[0]) + "</dt><dd></dd>"; }
      else { h += "<dt>" + esc(r[0]) + "</dt><dd>" + esc(String(r[1])) + "</dd>"; }
    });
    h += "</dl>";
    host.innerHTML = h;
  }

  /* ---------- settings ---------- */
  function buildSettings(host) {
    var o = Game.state.opts;
    host.innerHTML =
      '<div class="ck-pane-head"><h2>Settings</h2><span>saved in this browser</span></div>' +
      '<div class="ck-set glass">' +
        '<label class="ck-row"><span>Number format</span>' +
          '<select id="ckNotation" class="t-field">' +
            '<option value="short">Short (1.23M)</option>' +
            '<option value="sci">Scientific (1.23e6)</option>' +
            '<option value="full">Full, where it fits</option>' +
          "</select></label>" +
        '<label class="ck-row"><span>Particles and pops</span><input type="checkbox" id="ckOptFx"></label>' +
        '<label class="ck-row"><span>Sound</span><input type="checkbox" id="ckOptSound"></label>' +
        '<label class="ck-row"><span>Ticker</span><input type="checkbox" id="ckOptTicker"></label>' +
      "</div>" +
      '<div class="ck-set glass">' +
        '<p class="ck-note">Your save lives in this browser. ' +
        'Clearing site data loses it, so export first if you care.</p>' +
        '<div class="ck-row2"><button class="btn" id="ckExport" type="button">Copy save</button>' +
        '<button class="btn" id="ckImport" type="button">Paste save</button>' +
        '<button class="btn ck-danger" id="ckWipe" type="button">Wipe everything</button></div>' +
        '<textarea class="t-field ck-savebox" id="ckSaveBox" rows="3" ' +
          'placeholder="Your save appears here, or paste one in" spellcheck="false"></textarea>' +
      "</div>";
    $("ckNotation").value = o.notation;
    $("ckOptFx").checked = !!o.fx;
    $("ckOptSound").checked = !!o.sound;
    $("ckOptTicker").checked = !!o.ticker;
    $("ckNotation").addEventListener("change", function () { o.notation = this.value; Game.save(); });
    $("ckOptFx").addEventListener("change", function () { o.fx = this.checked ? 1 : 0; if (!o.fx) { Fx.clear(); } Game.save(); });
    $("ckOptSound").addEventListener("change", function () { o.sound = this.checked ? 1 : 0; Game.save(); });
    $("ckOptTicker").addEventListener("change", function () {
      o.ticker = this.checked ? 1 : 0;
      $("ckTicker").hidden = !o.ticker;
      Game.save();
    });
    $("ckExport").addEventListener("click", function () {
      var box = $("ckSaveBox");
      box.value = Game.exportSave();
      box.select();
      try { document.execCommand("copy"); toast("Save copied", "Keep it somewhere safe"); }
      catch (e) { toast("Save ready", "Copy it out of the box"); }
    });
    $("ckImport").addEventListener("click", function () {
      var text = $("ckSaveBox").value.trim();
      if (!text) { toast("Nothing to load", "Paste a save into the box first"); return; }
      if (!window.confirm("Replace your current game with this save?")) { return; }
      if (Game.importSave(text)) {
        upSig = ""; achSig = ""; built = {};
        toast("Save loaded", "", "good");
        setTab(tab);
        refreshStore();
      } else { toast("That is not a save", "", "bad"); }
    });
    $("ckWipe").addEventListener("click", function () {
      if (!window.confirm("Wipe everything?\n\nEvery click, every award, every shard. " +
        "You can't undo this.")) { return; }
      if (!window.confirm("Really? There's no backup.")) { return; }
      Game.hardReset();
      upSig = ""; achSig = ""; built = {};
      setTab("upgrades");
      refreshStore();
      toast("Wiped", "Starting again");
    });
  }

  /* ---------- surge ---------- */
  function showSurge(s) {
    hideSurge();
    surgeEl = el("button", "ck-surge" + (s.kind.good ? "" : " bad"));
    surgeEl.type = "button";
    surgeEl.innerHTML = glyph(CK.GLYPH.spark);
    surgeEl.setAttribute("aria-label", "A surge: click it");
    surgeEl.addEventListener("click", function (e) {
      var r = surgeEl ? surgeEl.getBoundingClientRect() : null;
      var res = Game.hitSurge();
      if (!res) { return; }
      if (res.defusing) {
        Au.click(1);
        if (r) { Fx.ring(r.left + r.width / 2, r.top + r.height / 2, { to: 40 }); }
        surgeEl.classList.add("defusing");
        return;
      }
      if (r) {
        Fx.burst(r.left + r.width / 2, r.top + r.height / 2, 26, { speed: 200 });
        Fx.ring(r.left + r.width / 2, r.top + r.height / 2, { to: 140, width: 2 });
      }
      var k = res.kind;
      Au[k.good ? "good" : "bad"]();
      toast(res.defused ? "Defused" : k.name,
        res.got ? (res.got > 0 ? "+" + Game.fmt(res.got) : Game.fmt(res.got)) : k.desc,
        k.good ? "good" : "bad");
      hideSurge();
      e.stopPropagation();
    });
    app.appendChild(surgeEl);
    Au.surge();
  }
  function hideSurge() {
    if (surgeEl && surgeEl.parentNode) { surgeEl.parentNode.removeChild(surgeEl); }
    surgeEl = null;
  }
  function placeSurge() {
    var s = Game.surge;
    if (!s || !surgeEl) { return; }
    var a = app.getBoundingClientRect();
    surgeEl.style.transform = "translate(" + (s.x * a.width).toFixed(1) + "px," +
      (s.y * a.height).toFixed(1) + "px)";
    var left = 1 - s.age / s.life;
    surgeEl.style.opacity = left < 0.25 ? (0.35 + left * 2.6).toFixed(2) : "1";
  }

  /* ---------- ticker ---------- */
  function stepTicker(dt) {
    if (!Game.state.opts.ticker) { return; }
    tickerAt -= dt;
    if (tickerAt > 0) { return; }
    tickerAt = 13;
    var t = $("ckTickerLine");
    t.style.opacity = "0";
    setTimeout(function () {
      tickerI = (tickerI + 1 + Math.floor(Math.random() * 3)) % CK.NEWS.length;
      t.textContent = CK.NEWS[tickerI];
      t.style.opacity = "1";
    }, 320);
  }

  /* ---------- buffs and the top line ---------- */
  function renderBuffs() {
    var host = $("ckBuffs"), buffs = Game.buffs;
    if (host.__n !== buffs.length) {
      host.__n = buffs.length;
      host.innerHTML = "";
      buffs.forEach(function (b) {
        var d = el("div", "ck-buff glass", "<b>" + esc(b.name) + "</b><i></i>");
        b.el = d;
        host.appendChild(d);
      });
    }
    buffs.forEach(function (b) {
      if (!b.el) { return; }
      b.el.querySelector("i").style.width = (b.left / b.total * 100).toFixed(1) + "%";
    });
  }

  function renderTop() {
    var s = Game.state, M = Game.M;
    $("ckCount").textContent = Game.fmt(s.clicks);
    $("ckCps").textContent = Game.rate(M.cps) + " a second";
    $("ckPer").textContent = Game.fmt(M.click * Game.chainMult() + M.cps * M.cpsClick);
    var c = Game.chain;
    chainEl.textContent = c > 1 ? "chain " + c + "  ×" + Game.chainMult().toFixed(2)
      : c === 1 ? "chain started" : "no chain";
    chainBar.style.width = (Math.min(1, c / M.chainCap) * 100) + "%";
    chainBar.parentNode.classList.toggle("full", c >= M.chainCap);
  }

  /* ---------- pane dispatch ---------- */
  function renderPane() {
    if (PLAY[tab]) { CK.Play.render(tab); }
    else if (tab === "achieve") { renderAch(); }
    else if (tab === "lattice") { renderLattice(); }
    else if (tab === "stats") { renderStats(); }
  }

  /* ---------- boot ---------- */
  function init() {
    app = $("ckApp");
    tipEl = $("ckTip");
    pane = $("ckPanes");
    upGrid = $("ckUpGrid");

    CK.Play.init(API);
    buildLeft();
    buildGens();
    buildTabs();

    /* bulk buy controls */
    var bulkHost = $("ckBulk");
    [[1, "1"], [10, "10"], [100, "100"], [-1, "max"]].forEach(function (r) {
      var b = el("button", "ck-bulk", r[1]);
      b.type = "button";
      b.dataset.n = r[0];
      b.addEventListener("click", function () {
        buyMode = r[0];
        Array.prototype.forEach.call(bulkHost.children, function (c) {
          c.classList.toggle("on", +c.dataset.n === buyMode);
        });
        refreshGens();
      });
      if (r[0] === 1) { b.classList.add("on"); }
      bulkHost.appendChild(b);
    });
    $("ckSellMode").addEventListener("click", function () {
      sellMode = !sellMode;
      this.classList.toggle("on", sellMode);
      this.textContent = sellMode ? "Selling" : "Buying";
      $("ckGenList").classList.toggle("selling", sellMode);
      refreshGens();
    });

    setTab("upgrades");
    refreshStore();
    refreshTabs();

    /* engine events */
    Game.on("ach", function (a) {
      Au.ach();
      toast(a.name, a.kind === "shadow" ? "Hidden award" : a.desc, "good");
      achSig = "";
    });
    Game.on("surge", showSurge);
    Game.on("surgeGone", function (s) {
      hideSurge();
      if (!s.kind.good) { toast(s.kind.name, s.kind.desc, "bad"); Au.bad(); }
    });
    Game.on("ascend", function () { hideSurge(); refreshTabs(); });
    Game.on("recompute", refreshTabs);
    Game.on("gamble", function (which) {
      toast(which === "free" ? "The Coin" : "The Coin",
        which === "free" ? "That one was free" : "That one cost double",
        which === "free" ? "good" : "bad");
    });
    Game.on("bench", function (what) {
      if (what !== "trip") { return; }
      Au.bad();
      toast("Tripped", "The run is gone. The multiplier was there for the taking.", "bad");
    });
    Game.on("contract", function (e) { if (e.kind === "done") { achSig = ""; } });

    /* keyboard: numbers pick a bulk size, like every other game of this shape */
    window.addEventListener("keydown", function (e) {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" ||
          e.target.tagName === "SELECT")) { return; }
      if (e.key === "1" || e.key === "2" || e.key === "3") {
        var n = e.key === "1" ? 1 : e.key === "2" ? 10 : 100;
        buyMode = n;
        Array.prototype.forEach.call($("ckBulk").children, function (c) {
          c.classList.toggle("on", +c.dataset.n === buyMode);
        });
        refreshGens();
      }
    });

    /* a tooltip opened by a tap has nothing to close it, so anything else
       tapped closes it */
    document.addEventListener("pointerdown", function (e) {
      if (tipFor && !tipFor.contains(e.target)) { untip(); }
    }, true);

    /* the Build tab only exists on narrow screens; growing the window out of
       it would otherwise leave every pane hidden */
    window.addEventListener("resize", function () {
      if (tab === "gens" && window.innerWidth >= 1100) { setTab("upgrades"); }
    });

    window.addEventListener("beforeunload", function () { Game.save(); });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) { Game.save(); }
    });
  }

  /* Three cadences: the counter and the disc every frame, the store five
     times a second, everything else once a second. Anything that is actually
     being played gets its own frame hook in ck-play.js. */
  var fastAcc = 0, slowAcc = 0, statsAcc = 0;
  function frame(dt) {
    stepDisc(dt);
    renderTop();
    renderBuffs();
    placeSurge();
    stepTicker(dt);

    fastAcc += dt;
    if (fastAcc >= 0.2) { fastAcc = 0; refreshStore(); }
    CK.Play.frame(dt, tab);
    slowAcc += dt;
    if (slowAcc >= 1) { slowAcc = 0; renderPane(); }
    if (tab === "stats") {
      statsAcc += dt;
      Game.state.statsTime += dt;
      if (statsAcc > 5) { statsAcc = 0; Game.checkAch(); }
    }
  }

  var API = { init: init, frame: frame, toast: toast, setTab: setTab,
              setFullscreen: function (fn) { fsToggle = fn; } };
  return API;
})();
