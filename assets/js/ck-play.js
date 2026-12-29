/* Clicker: the panes you play rather than shop in.

   Jobs, routing, the bench, the market and the sky. Two of these are drawn on
   canvas and want a frame hook; the rest are DOM and update once a second.
   ck-ui.js owns the shell and hands each pane its element once. */
CK.Play = (function () {
  "use strict";
  var Game = CK.Game, Mini = CK.Mini, Route = CK.Route, Job = CK.Contract;
  var Fx = CK.Fx, Au = CK.Audio;
  var $ = function (id) { return document.getElementById(id); };
  var ui = null;

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (html !== undefined) { e.innerHTML = html; }
    return e;
  }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  /* A square that fits the room it is in, not just the width of it. Without
     the height term the routing board runs off the bottom of the pane and has
     to be scrolled to, which is intolerable for something you are meant to be
     reading as a whole. */
  function squareFor(cv, max) {
    var panes = document.getElementById("ckPanes");
    var w = cv.parentNode.clientWidth;
    if (!panes) { return Math.max(180, Math.min(w, max)); }
    var top = cv.getBoundingClientRect().top - panes.getBoundingClientRect().top;
    var avail = panes.clientHeight - top - 62;
    return Math.max(180, Math.min(w, avail, max));
  }

  function fitCanvas(cv, size) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.round(size * dpr);
    if (cv.width !== w || cv.height !== w) { cv.width = w; cv.height = w; }
    cv.style.width = size + "px";
    cv.style.height = size + "px";
    var c = cv.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    return c;
  }

  /* ================= jobs ================= */
  function buildJobs(host) {
    host.innerHTML =
      '<div class="ck-pane-head"><h2>Jobs</h2><span id="ckJobDone"></span></div>' +
      '<p class="ck-note">Three at a time, with no clock on them. Finish one and another ' +
      "goes up. Reroll anything you're not going to bother with.</p>" +
      '<div class="ck-jobs" id="ckJobs"></div>';
  }
  function renderJobs() {
    var list = Job.ensure(), host = $("ckJobs");
    if (!host) { return; }
    if (host.children.length !== list.length) {
      host.innerHTML = "";
      list.forEach(function (c, i) {
        var card = el("div", "ck-job glass",
          '<div class="ck-job-top"><b></b><span class="ck-job-pct"></span></div>' +
          '<div class="ck-job-bar"><i></i></div>' +
          '<p class="ck-job-reward"></p>' +
          '<div class="ck-job-act">' +
          '<button class="btn ck-job-claim" type="button">Claim</button>' +
          '<button class="btn ck-job-reroll" type="button">Reroll</button></div>');
        card.__name = card.querySelector("b");
        card.__pct = card.querySelector(".ck-job-pct");
        card.__bar = card.querySelector(".ck-job-bar i");
        card.__reward = card.querySelector(".ck-job-reward");
        card.__claim = card.querySelector(".ck-job-claim");
        card.__reroll = card.querySelector(".ck-job-reroll");
        card.__claim.addEventListener("click", function () {
          var got = Job.claim(i);
          if (got) {
            Au.good();
            ui.toast("Contract complete", got, "good");
            host.innerHTML = "";
            renderJobs();
          }
        });
        card.__reroll.addEventListener("click", function () {
          if (Job.reroll(i)) { Au.buy(); host.innerHTML = ""; renderJobs(); }
          else { ui.toast("Not enough", "A reroll costs 3% of your bank"); }
        });
        host.appendChild(card);
      });
    }
    list.forEach(function (c, i) {
      var card = host.children[i];
      if (!card) { return; }
      var p = Job.progress(c), done = p >= 1;
      card.__name.textContent = Job.text(c);
      card.__pct.textContent = Math.floor(p * 100) + "%";
      card.__bar.style.width = (p * 100).toFixed(1) + "%";
      card.__reward.textContent = Job.rewardText(c);
      card.classList.toggle("done", done);
      card.__claim.hidden = !done;
      card.__reroll.hidden = done;
      card.__reroll.textContent = "Reroll · " + Game.fmt(Job.rerollCost());
    });
    $("ckJobDone").textContent = Game.state.contractsDone + " completed";
  }

  /* ================= routing =================
     Canvas, because a 64 cell board of DOM nodes with rotation springs on each
     is a lot of layout for something that is one shape. */
  var rt = { cv: null, ctx: null, size: 0, cell: 0, angle: [], target: [], flash: 0 };

  function buildRoute(host) {
    host.innerHTML =
      '<div class="ck-pane-head"><h2>Routing</h2><span id="ckRtState"></span></div>' +
      '<p class="ck-note">Turn the pipes until every terminal is fed from the source, with ' +
      'nothing left pointing into space. Each board you finish raises production for the rest ' +
      "of the run. There's no timer, and every board can be solved.</p>" +
      '<div class="ck-rt-wrap"><canvas id="ckRtCv" class="ck-rt"></canvas></div>' +
      '<div class="ck-rt-foot">' +
        '<button class="btn" id="ckRtSkip" type="button">New board</button>' +
        '<span id="ckRtBonus"></span></div>';
    rt.cv = $("ckRtCv");
    rt.angle = []; rt.target = [];
    rt.cv.addEventListener("pointerdown", function (e) {
      var b = Route.board();
      var r = rt.cv.getBoundingClientRect();
      var x = Math.floor((e.clientX - r.left) / (r.width / b.size));
      var y = Math.floor((e.clientY - r.top) / (r.height / b.size));
      if (x < 0 || y < 0 || x >= b.size || y >= b.size) { return; }
      var idx = y * b.size + x;
      var back = e.button === 2 || e.shiftKey;
      rt.target[idx] = (rt.target[idx] || 0) + (back ? -90 : 90);
      var res = Route.turn(idx, back);
      Au.click(1);
      if (res && res.done) {
        rt.flash = 1;
        Au.ach();
        ui.toast("Board solved", "Production x" + Math.pow(1.08 + Game.M.routeBonus, res.run).toFixed(2) +
          " from routing this run", "good");
        rt.angle = []; rt.target = [];
        Fx.burst(e.clientX, e.clientY, 30, { speed: 220 });
      }
    });
    rt.cv.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    $("ckRtSkip").addEventListener("click", function () {
      Route.skip();
      rt.angle = []; rt.target = [];
      Au.buy();
    });
  }

  function drawRoute(dt) {
    var b = Route.board();
    if (!rt.cv) { return; }
    var size = squareFor(rt.cv, 520);
    if (size !== rt.size) { rt.size = size; }
    var ctx = fitCanvas(rt.cv, size);
    var n = b.size, cell = size / n;
    var on = Route.lit(b);
    var i;

    if (rt.angle.length !== b.cells.length) {
      rt.angle = []; rt.target = [];
      for (i = 0; i < b.cells.length; i++) { rt.angle.push(0); rt.target.push(0); }
    }
    for (i = 0; i < rt.angle.length; i++) {
      var d = (rt.target[i] || 0) - rt.angle[i];
      rt.angle[i] += d * Math.min(1, dt * 14);
    }
    if (rt.flash > 0) { rt.flash = Math.max(0, rt.flash - dt * 1.6); }

    ctx.clearRect(0, 0, size, size);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        i = y * n + x;
        var cx = x * cell + cell / 2, cy = y * cell + cell / 2;
        var mask = b.cells[i], deg = rt.angle[i] || 0;
        var count = 0, k;
        for (k = 0; k < 4; k++) { if (mask & (1 << k)) { count++; } }
        var live = !!on[i];

        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(deg * Math.PI / 180);
        var col = live ? "rgba(255,255,255,0.92)" : "rgba(255,255,255,0.26)";
        if (rt.flash > 0 && live) { col = "rgba(255,255,255," + (0.92 + rt.flash * 0.08) + ")"; }
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.lineWidth = Math.max(2, cell * 0.10);
        var reach = cell * 0.5;
        /* the mask is drawn unrotated and the canvas is turned instead, so the
           spring animation and the logical state never disagree */
        var base = maskAt(mask, -deg);
        for (k = 0; k < 4; k++) {
          if (!(base & (1 << k))) { continue; }
          var dir = Route.DIR[k];
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(dir.dx * reach, dir.dy * reach);
          ctx.stroke();
        }
        if (i === b.source) {
          ctx.beginPath();
          ctx.arc(0, 0, cell * 0.19, 0, Math.PI * 2);
          ctx.fill();
        } else if (count === 1) {
          ctx.beginPath();
          ctx.arc(0, 0, cell * 0.13, 0, Math.PI * 2);
          ctx.lineWidth = Math.max(1.6, cell * 0.055);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, cell * 0.055, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }
  /* undo the visual rotation so the drawn shape matches the stored mask */
  function maskAt(mask, deg) {
    var turns = Math.round(deg / 90) % 4;
    if (turns < 0) { turns += 4; }
    for (var i = 0; i < turns; i++) { mask = ((mask << 1) | (mask >> 3)) & 15; }
    return mask;
  }

  function renderRoute() {
    var m = Game.state.mini, b = Route.board();
    var st = $("ckRtState"), bn = $("ckRtBonus");
    if (st) {
      /* A board can be locally tidy and still have an island the source
         cannot reach. The count is what stops that being a mystery. */
      var on = Route.lit(b), fed = 0;
      for (var k = 0; k < b.cells.length; k++) { if (on[k]) { fed++; } }
      st.textContent = fed + " of " + b.cells.length + " fed · " + m.routes + " solved";
    }
    if (bn) {
      bn.textContent = m.routeRun
        ? "Routing is giving x" + Math.pow(1.08 + Game.M.routeBonus, m.routeRun).toFixed(2) + " this run"
        : "Solve one to start the bonus";
    }
  }

  /* ================= bench ================= */
  var bn = { cv: null, size: 0, hover: -1 };

  function buildBench(host) {
    host.innerHTML =
      '<div class="ck-pane-head"><h2>The bench</h2><span id="ckBnState"></span></div>' +
      '<p class="ck-note">Heat builds in the ring, and faster the longer you go. Tap a hot ' +
      'segment to vent it, which also cools the two either side. If any segment fills up the ' +
      'bench trips and you lose the run. Stop when you want and keep the multiplier.</p>' +
      '<div class="ck-bn-wrap"><canvas id="ckBnCv" class="ck-bn"></canvas>' +
      '<div class="ck-bn-mid"><b id="ckBnMult">x1.00</b><span id="ckBnTime">0s</span></div></div>' +
      '<div class="ck-bn-foot">' +
        '<button class="btn btn-primary" id="ckBnGo" type="button">Start</button>' +
        '<button class="btn" id="ckBnBank" type="button">Take it</button>' +
        '<span id="ckBnBest"></span></div>';
    bn.cv = $("ckBnCv");
    bn.cv.addEventListener("pointerdown", function (e) {
      if (!Mini.Bench.running) { return; }
      var r = bn.cv.getBoundingClientRect();
      var dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < r.width * 0.22 || dist > r.width * 0.52) { return; }
      var a = Math.atan2(dy, dx) + Math.PI / 2;
      if (a < 0) { a += Math.PI * 2; }
      var i = Math.floor(a / (Math.PI * 2) * Mini.Bench.CELLS) % Mini.Bench.CELLS;
      if (Mini.Bench.vent(i)) {
        Au.click(1);
        Fx.ring(e.clientX, e.clientY, { to: 40, max: 0.35 });
      }
    });
    $("ckBnGo").addEventListener("click", function () {
      Mini.Bench.start();
      Au.buy();
    });
    $("ckBnBank").addEventListener("click", function () {
      var r = Mini.Bench.bank();
      if (r) {
        Au.good();
        ui.toast("Banked", "Production x" + r.mult.toFixed(2) + " for five minutes", "good");
      }
    });
  }

  function drawBench() {
    if (!bn.cv) { return; }
    var size = squareFor(bn.cv, 360);
    var ctx = fitCanvas(bn.cv, size);
    var cx = size / 2, cy = size / 2;
    var rOut = size * 0.47, rIn = size * 0.30;
    var N = Mini.Bench.CELLS, gap = 0.055;
    ctx.clearRect(0, 0, size, size);
    for (var i = 0; i < N; i++) {
      var heat = Math.max(0, Math.min(1, Mini.Bench.cells[i] || 0));
      var a0 = -Math.PI / 2 + i / N * Math.PI * 2 + gap;
      var a1 = -Math.PI / 2 + (i + 1) / N * Math.PI * 2 - gap;
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, a0, a1);
      ctx.arc(cx, cy, rIn, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = "rgba(255,255,255," + (0.04 + heat * 0.10).toFixed(3) + ")";
      ctx.fill();
      if (heat > 0.001) {
        var mid = rIn + (rOut - rIn) * heat;
        ctx.beginPath();
        ctx.arc(cx, cy, mid, a0, a1);
        ctx.arc(cx, cy, rIn, a1, a0, true);
        ctx.closePath();
        ctx.fillStyle = heat > 0.72 ? "rgba(232,163,61," + (0.5 + heat * 0.5).toFixed(2) + ")"
                                    : "rgba(255,255,255," + (0.22 + heat * 0.4).toFixed(2) + ")";
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, a0, a1);
      ctx.strokeStyle = heat > 0.72 ? "rgba(232,163,61,0.7)" : "rgba(255,255,255,0.14)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  function renderBench() {
    var B = Mini.Bench, m = Game.state.mini;
    var mult = $("ckBnMult"), t = $("ckBnTime");
    if (!mult) { return; }
    mult.textContent = "x" + B.payout().toFixed(2);
    t.textContent = B.running ? Math.floor(B.t) + "s" : "not running";
    $("ckBnGo").hidden = B.running;
    $("ckBnBank").hidden = !B.running;
    $("ckBnState").textContent = B.running ? "running" : "idle";
    $("ckBnBest").textContent = "best " + Math.floor(m.ocBest || 0) + "s · " +
      (m.ocBank || 0) + " banked · " + (m.ocTrips || 0) + " tripped";
  }

  /* ================= market ================= */
  function buildMarket(host) {
    host.innerHTML =
      '<div class="ck-pane-head"><h2>The market</h2><span id="ckMkState"></span></div>' +
      '<p class="ck-note">A unit costs a minute of your current production for every hundred ' +
      'points of price. Going long pays whatever the price does, going short pays the opposite. ' +
      'Rumours turn out right about seven times in ten.</p>' +
      '<div class="ck-rumour" id="ckRumour" hidden></div>' +
      '<div class="ck-mk-size" id="ckMkSize"></div>' +
      '<div class="ck-mk" id="ckMk"></div>';
    var sizes = $("ckMkSize");
    [1, 5, 25].forEach(function (n) {
      var b = el("button", "ck-bulk-b" + (n === 1 ? " on" : ""), n + (n === 1 ? " unit" : " units"));
      b.type = "button";
      b.dataset.n = n;
      b.addEventListener("click", function () {
        mkSize = n;
        Array.prototype.forEach.call(sizes.children, function (c) {
          c.classList.toggle("on", +c.dataset.n === mkSize);
        });
        renderMarket();
      });
      sizes.appendChild(b);
    });
    var list = $("ckMk");
    Mini.Market.SYM.forEach(function (s, i) {
      var row = el("div", "ck-mk-row glass");
      row.innerHTML =
        '<div class="ck-mk-id"><b>' + s.id + "</b><span>" + esc(s.name) + "</span></div>" +
        '<canvas class="ck-spark" width="220" height="42"></canvas>' +
        '<div class="ck-mk-p"><b class="p"></b><span class="d"></span></div>' +
        '<div class="ck-mk-act">' +
          '<button class="btn long" type="button">Long</button>' +
          '<button class="btn short" type="button">Short</button>' +
          '<button class="btn close" type="button">Close</button></div>';
      row.__p = row.querySelector(".p");
      row.__d = row.querySelector(".d");
      row.__long = row.querySelector(".long");
      row.__short = row.querySelector(".short");
      row.__close = row.querySelector(".close");
      row.__cv = row.querySelector(".ck-spark");
      row.__long.addEventListener("click", function () {
        if (Mini.Market.open(i, mkSize, false)) { Au.buy(); renderMarket(); }
      });
      row.__short.addEventListener("click", function () {
        if (Mini.Market.open(i, mkSize, true)) { Au.buy(); renderMarket(); }
      });
      row.__close.addEventListener("click", function () {
        var r = Mini.Market.close(i);
        if (!r) { return; }
        Au[r.profit >= 0 ? "good" : "bad"]();
        ui.toast(s.id + " closed", (r.profit >= 0 ? "+" : "") + Game.fmt(r.profit),
          r.profit >= 0 ? "good" : "bad");
        renderMarket();
      });
      list.appendChild(row);
      s.el = row;
    });
  }
  var mkSize = 1;

  function spark(cv, data) {
    var c = cv.getContext("2d"), w = cv.width, h = cv.height;
    c.clearRect(0, 0, w, h);
    if (!data || data.length < 2) { return; }
    var min = Infinity, max = -Infinity, i;
    for (i = 0; i < data.length; i++) {
      if (data[i] < min) { min = data[i]; }
      if (data[i] > max) { max = data[i]; }
    }
    var span = Math.max(1e-6, max - min);
    c.beginPath();
    for (i = 0; i < data.length; i++) {
      var x = i / (data.length - 1) * (w - 2) + 1;
      var y = h - 4 - (data[i] - min) / span * (h - 8);
      if (i === 0) { c.moveTo(x, y); } else { c.lineTo(x, y); }
    }
    c.strokeStyle = "rgba(255,255,255,0.55)";
    c.lineWidth = 1.4;
    c.stroke();
  }

  function renderMarket() {
    Mini.Market.ensure();
    var m = Game.state.mini, open = 0;
    var rum = $("ckRumour");
    if (rum) {
      var r = Mini.Market.rumour;
      rum.hidden = !r;
      if (r) {
        rum.textContent = Mini.Market.SYM[r.sym].id + ": " + r.text +
          " (" + (r.dir > 0 ? "up" : "down") + "?)";
      }
    }
    Mini.Market.SYM.forEach(function (s, i) {
      var row = s.el, p = m.mkPrice[i], pos = m.mkOwn[i];
      var h = Mini.Market.hist(i);
      row.__p.textContent = p.toFixed(1);
      var prev = h.length > 1 ? h[h.length - 2] : p;
      var d = p - prev;
      row.__d.textContent = (d >= 0 ? "+" : "") + d.toFixed(1);
      row.__d.classList.toggle("up", d >= 0);
      row.__d.classList.toggle("down", d < 0);
      spark(row.__cv, h);
      var cost = Mini.Market.cost(i, mkSize);
      var afford = Game.state.clicks >= cost;
      row.__long.hidden = !!pos;
      row.__short.hidden = !!pos;
      row.__close.hidden = !pos;
      row.__long.textContent = "Long " + Game.fmt(cost);
      row.__short.textContent = "Short";
      row.__long.classList.toggle("dim", !afford);
      row.__short.classList.toggle("dim", !afford);
      if (pos) {
        open++;
        var val = Mini.Market.value(i);
        row.__close.textContent = (pos.short ? "Short · " : "Long · ") + Game.fmt(val) +
          " (" + (val >= pos.paid ? "+" : "") + ((val / pos.paid - 1) * 100).toFixed(0) + "%)";
        row.__close.classList.toggle("btn-primary", val > pos.paid);
      }
      row.classList.toggle("held", !!pos);
    });
    var st = $("ckMkState");
    if (st) {
      st.textContent = (open ? open + " open · " : "flat · ") +
        (m.mkWins || 0) + " won, " + (m.mkBust || 0) + " blown up";
    }
  }

  /* ================= sky ================= */
  function buildSky(host) {
    host.innerHTML =
      '<div class="ck-pane-head"><h2>The sky</h2><span id="ckSkyState"></span></div>' +
      '<p class="ck-note">Three slots. Every alignment gives you something and takes ' +
      'something else away. A swap costs 5% of your bank and locks the sky for ninety ' +
      'seconds, so pick one you can live with.</p>' +
      '<div class="ck-slots" id="ckSlots"></div>' +
      '<div class="ck-aligns" id="ckAligns"></div>';
    var slots = $("ckSlots");
    for (var i = 0; i < 3; i++) {
      (function (si) {
        var b = el("button", "ck-slot glass");
        b.type = "button";
        b.addEventListener("click", function () {
          if (Game.state.mini.cnSlots[si]) {
            if (Mini.Sky.set(si, null)) { Au.buy(); renderSky(); }
          } else { ui.toast("Pick an alignment", "Choose one from below"); }
        });
        slots.appendChild(b);
      })(i);
    }
    var host2 = $("ckAligns");
    CK.ALIGN.forEach(function (a) {
      var b = el("button", "ck-align glass");
      b.type = "button";
      b.innerHTML = "<b>" + esc(a.name) + "</b>" +
        '<span class="up">' + esc(a.up) + "</span>" +
        '<span class="down">' + esc(a.down) + "</span>";
      b.addEventListener("click", function () {
        var slots2 = Game.state.mini.cnSlots;
        var free = slots2.indexOf(null);
        if (slots2.indexOf(a.id) >= 0) {
          if (Mini.Sky.set(slots2.indexOf(a.id), null)) { Au.buy(); renderSky(); }
          return;
        }
        if (free < 0) { ui.toast("No free slot", "Empty one first"); return; }
        if (!Mini.Sky.canSwap()) {
          ui.toast("The sky is locked", Math.ceil(Mini.Sky.cooldown) + "s left");
          return;
        }
        if (Mini.Sky.set(free, a.id)) { Au.good(); renderSky(); }
        else { ui.toast("Not enough", "A swap costs 5% of your bank"); }
      });
      a.el = b;
      host2.appendChild(b);
    });
  }
  function renderSky() {
    var slots = Game.state.mini.cnSlots;
    var host = $("ckSlots");
    if (!host) { return; }
    for (var i = 0; i < 3; i++) {
      var id = slots[i], a = null;
      for (var j = 0; j < CK.ALIGN.length; j++) { if (CK.ALIGN[j].id === id) { a = CK.ALIGN[j]; } }
      host.children[i].innerHTML = a
        ? "<b>" + esc(a.name) + '</b><span class="up">' + esc(a.up) +
          '</span><span class="down">' + esc(a.down) + "</span>"
        : '<b class="empty">Empty slot</b><span>Pick an alignment below</span>';
      host.children[i].classList.toggle("filled", !!a);
    }
    CK.ALIGN.forEach(function (a) { a.el.classList.toggle("on", slots.indexOf(a.id) >= 0); });
    $("ckSkyState").textContent = Mini.Sky.canSwap()
      ? "swap costs " + Game.fmt(Mini.Sky.swapCost())
      : "locked, " + Math.ceil(Mini.Sky.cooldown) + "s";
  }

  /* ================= dispatch ================= */
  function build(id, host) {
    if (id === "jobs") { buildJobs(host); }
    else if (id === "route") { buildRoute(host); }
    else if (id === "bench") { buildBench(host); }
    else if (id === "market") { buildMarket(host); }
    else if (id === "sky") { buildSky(host); }
  }
  function render(id) {
    if (id === "jobs") { renderJobs(); }
    else if (id === "route") { renderRoute(); }
    else if (id === "bench") { renderBench(); }
    else if (id === "market") { renderMarket(); }
    else if (id === "sky") { renderSky(); }
  }
  /* Canvas panes redraw every frame while they are the open tab, and nothing
     else does any work at all. */
  function frame(dt, tab) {
    if (tab === "route") { drawRoute(dt); renderRoute(); }
    else if (tab === "bench") { drawBench(); renderBench(); }
  }

  return {
    init: function (uiRef) { ui = uiRef; },
    build: build, render: render, frame: frame
  };
})();
