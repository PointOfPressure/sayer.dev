/* Online play for the board games: two players, one room, JSON both ways.

   Trystero (MIT, Dan Motzenbecker, vendored in vendor/trystero/) finds the
   other player through public WebTorrent trackers and then hands over a
   WebRTC data channel between the two pages; nothing of ours sits in the
   middle. It is loaded only when someone picks Online.

   Online.attach() wires the page's Computer / Online switch and builds the
   online panel out of the page's own classes: host with a side, or join with
   a code. The page gets onConnect (host: send the game; guest: wait for it),
   onMessage, onDrop (the other player went) and onMode (online on or off),
   and sends with api.send(obj). The page owns the game and its rules; this
   only carries messages and says what the connection is doing.

   Without a TURN server a direct connection fails on some networks
   (symmetric NAT, some mobile carriers). The guest waits JOIN_MS for the
   host and then says plainly that it could not connect. */
window.Online = (function () {
  "use strict";

  var LIB = "/assets/js/vendor/trystero/trystero-torrent.mjs";
  var APP = "sayer.pages.dev";
  /* no I, L, O, 0 or 1, so a code read out loud survives */
  var ALPHA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  var CODE_LEN = 5;
  var JOIN_MS = 25000;
  var RELAY_MS = 9000;
  var lib = null;

  function load() {
    if (!lib) { lib = import(LIB).catch(function (e) { lib = null; throw e; }); }
    return lib;
  }
  function makeCode() {
    var a = new Uint8Array(CODE_LEN), s = "";
    crypto.getRandomValues(a);
    for (var i = 0; i < CODE_LEN; i++) { s += ALPHA[a[i] % ALPHA.length]; }
    return s;
  }
  function cleanCode(s) {
    s = String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    var out = "";
    for (var i = 0; i < s.length; i++) { if (ALPHA.indexOf(s[i]) >= 0) { out += s[i]; } }
    return out.slice(0, CODE_LEN);
  }
  function linkFor(code) { return location.origin + location.pathname + "?play=" + code; }
  function token() {
    var a = new Uint8Array(8); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return (b + 256).toString(16).slice(1); }).join("");
  }
  function store(k, v) { try { if (v === undefined) { return sessionStorage.getItem(k); } sessionStorage.setItem(k, v); } catch (e) {} return null; }

  /* ---------- the connection ----------
     One room per code. The host takes the first guest and turns away any
     third page with "full". Each side says hello on joining; the guest's
     hello carries a token kept for the tab, so a guest that reloads, or
     comes back before its old connection has been noticed as dead, is let
     back in rather than told the game is full. */
  function Session(game, h) {
    var room = null, action = null, peer = null, role = null, code = null;
    var me = token(), guestTok = null, timer = 0, relayTimer = 0, closed = false;
    var heard = {}, nags = {};

    function clearTimers() {
      clearTimeout(timer); clearTimeout(relayTimer); timer = relayTimer = 0;
      for (var k in nags) { clearInterval(nags[k]); }
      nags = {};
    }
    function raw(msg, target) {
      if (!action) { return; }
      try { action.send(msg, target ? { target: target } : undefined).catch(function () {}); } catch (e) {}
    }
    function hi(id) { raw({ t: "hi", host: role === "host", tok: me }, id); }
    /* a message sent the moment a peer appears can land before the other
       side has finished admitting us, and is dropped there; so hello is said
       again each second until the other side's hello arrives */
    function greet(id) {
      hi(id);
      var n = 0;
      clearInterval(nags[id]);
      nags[id] = setInterval(function () {
        if (closed || heard[id] || ++n > 15) { clearInterval(nags[id]); delete nags[id]; return; }
        hi(id);
      }, 1000);
    }
    function lost(id) {
      delete heard[id];
      clearInterval(nags[id]); delete nags[id];
      if (!peer || id !== peer || closed) { return; }
      peer = null;
      h.drop();
    }
    function onMsg(m, ctx) {
      var id = ctx && ctx.peerId;
      if (!m || typeof m !== "object" || closed || !id) { return; }
      if (m.t === "hi") {
        if (heard[id]) { return; }
        heard[id] = true;
        hi(id);
        /* the host answers a guest with welcome or full; a guest counts as
           connected only on welcome, so a third page that hears the host's
           hello first does not think it is in */
        if (role === "host" && !m.host) {
          if (peer && peer !== id && m.tok !== guestTok) { raw({ t: "full" }, id); return; }
          peer = id; guestTok = m.tok;
          raw({ t: "welcome" }, id);
          h.connect();
        }
        return;
      }
      if (role === "guest" && !peer) {
        if (m.t === "welcome") { clearTimeout(timer); clearTimeout(relayTimer); peer = id; h.connect(); }
        else if (m.t === "full") { h.fail("full"); }
        return;
      }
      if (id !== peer) { return; }
      if (m.t === "bye") { lost(id); return; }
      if (m.t === "g") { h.message(m.d); }
    }
    function open(roomCode, asRole) {
      role = asRole; code = roomCode; closed = false;
      return load().then(function (T) {
        if (closed) { return; }
        room = T.joinRoom({ appId: APP, relayConfig: { warnOnRelayFailure: false } }, game + "-" + code, {
          onJoinError: function () { if (!peer && !closed) { h.fail("direct"); } }
        });
        action = room.makeAction("g");
        action.onMessage = onMsg;
        room.onPeerJoin = greet;
        room.onPeerLeave = lost;
        /* the trackers could not be reached at all: say so rather than wait */
        relayTimer = setTimeout(function () {
          if (closed || peer) { return; }
          var socks = {}, up = false;
          try { socks = T.getRelaySockets() || {}; } catch (e) {}
          for (var k in socks) { if (socks[k] && socks[k].readyState === 1) { up = true; } }
          if (!up) { h.fail("relay"); }
        }, RELAY_MS);
        if (role === "guest") {
          timer = setTimeout(function () { if (!peer && !closed) { h.fail("timeout"); } }, JOIN_MS);
        }
      }, function () { if (!closed) { h.fail("load"); } });
    }
    function close() {
      if (closed) { return; }
      if (peer) { raw({ t: "bye" }, peer); }
      closed = true; clearTimers();
      var r = room; room = null; peer = null;
      /* a moment for the goodbye to go before the room is left */
      setTimeout(function () { action = null; try { if (r) { r.leave(); } } catch (e) {} }, 80);
    }
    return {
      host: function () { return open(makeCode(), "host"); },
      join: function (c) { return open(c, "guest"); },
      send: function (d) { if (peer && !closed) { raw({ t: "g", d: d }, peer); return true; } return false; },
      close: close,
      role: function () { return role; },
      code: function () { return code; },
      connected: function () { return !!peer && !closed; }
    };
  }

  /* ---------- the panel ---------- */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text != null) { e.textContent = text; }
    return e;
  }
  function btn(text, cls) { var b = el("button", cls || "btn", text); b.type = "button"; return b; }

  function attach(o) {
    var seg = o.seg || "bd-seg", lab = o.lab || "bd-lab", noteCls = o.note || "bd-note";
    var game = o.game, box = o.box, cpuEls = o.cpu || [];
    var SIDE_KEY = "sayer:online-side:" + game;
    var side = o.side ? o.side.def : null;
    try { var sv = localStorage.getItem(SIDE_KEY); if (o.side && o.side.options.some(function (x) { return x.v === sv; })) { side = sv; } } catch (e) {}
    var online = false, sess = null, phase = "idle", lastFail = "";

    /* the switch: the page's own Computer / Online row */
    var modeBtns = o.modeRow ? o.modeRow.querySelectorAll("[data-mode]") : [];
    function syncMode() {
      for (var i = 0; i < modeBtns.length; i++) {
        var on = (modeBtns[i].getAttribute("data-mode") === "online") === online;
        modeBtns[i].className = on ? "btn btn-primary" : "btn";
        modeBtns[i].setAttribute("aria-pressed", on ? "true" : "false");
      }
      /* game.js folds the page's choices into its Settings panel, each in a
         row of its own; the row goes too, or an empty one is left behind */
      for (var k = 0; k < cpuEls.length; k++) {
        var c = cpuEls[k], row = c.parentElement;
        /* by style, since a class that sets display outranks [hidden] */
        c.style.display = online ? "none" : "";
        if (row && row.classList.contains("g-set-row")) { row.style.display = online ? "none" : ""; }
      }
      box.hidden = !online;
      box.style.display = online ? "" : "none";
    }
    Array.prototype.forEach.call(modeBtns, function (b) {
      b.addEventListener("click", function () { setOnline(b.getAttribute("data-mode") === "online"); });
    });

    /* idle: a side and Host, or a code and Join */
    var hostRow = el("div", seg), joinRow = el("div", seg), liveRow = el("div", seg);
    var sideBtns = [];
    /* no role="group" in here: game.js would fold a group into Settings, and
       these belong beside the board */
    if (o.side) {
      hostRow.appendChild(el("span", lab, o.side.label));
      o.side.options.forEach(function (x) {
        var b = btn(x.t); b.setAttribute("data-v", x.v);
        b.addEventListener("click", function () { side = x.v; try { localStorage.setItem(SIDE_KEY, side); } catch (e) {} syncSide(); });
        sideBtns.push(b); hostRow.appendChild(b);
      });
    }
    var hostBtn = btn("Host a game", "btn btn-primary");
    hostRow.appendChild(hostBtn);
    joinRow.appendChild(el("span", lab, "Code"));
    var input = el("input", "t-field");
    input.type = "text"; input.maxLength = CODE_LEN; input.autocomplete = "off"; input.spellcheck = false;
    input.setAttribute("autocapitalize", "characters"); input.setAttribute("aria-label", "Game code");
    input.placeholder = "ABCDE"; input.size = 7;
    input.style.width = "9ch"; input.style.textTransform = "uppercase";
    var joinBtn = btn("Join");
    joinRow.appendChild(input); joinRow.appendChild(joinBtn);

    /* live: the code, a link to send, and a way out */
    var codeLab = el("span", lab, "Code");
    var codeOut = el("b", null, "");
    codeOut.style.letterSpacing = ".12em";
    var copyBtn = btn("Copy link"), leaveBtn = btn("Leave");
    liveRow.appendChild(codeLab); liveRow.appendChild(codeOut); liveRow.appendChild(copyBtn); liveRow.appendChild(leaveBtn);
    var status = el("span", noteCls);
    status.setAttribute("aria-live", "polite");
    box.appendChild(hostRow); box.appendChild(joinRow); box.appendChild(liveRow); box.appendChild(status);

    function syncSide() {
      for (var i = 0; i < sideBtns.length; i++) {
        var on = sideBtns[i].getAttribute("data-v") === side;
        sideBtns[i].className = on ? "btn btn-primary" : "btn";
        sideBtns[i].setAttribute("aria-pressed", on ? "true" : "false");
      }
    }
    function say(t) { status.textContent = t || ""; }
    function setPhase(p) {
      phase = p;
      var idle = p === "idle";
      hostRow.style.display = idle ? "" : "none"; joinRow.style.display = idle ? "" : "none";
      liveRow.style.display = idle ? "none" : "";
      codeOut.textContent = sess ? sess.code() || "" : "";
      copyBtn.style.display = sess && sess.role() === "host" ? "" : "none";
    }
    function setUrl(c) {
      try {
        var u = new URL(location.href);
        if (c) { u.searchParams.set("play", c); } else { u.searchParams.delete("play"); }
        history.replaceState(history.state, "", u.pathname + u.search + u.hash);
      } catch (e) {}
    }

    var FAIL = {
      timeout: "Could not connect. Check the code, and that the host still has the game open. Some networks block direct connections between players.",
      direct: "Could not connect to the other player. Some networks block direct connections between players.",
      relay: "Could not reach the matchmaking servers. Check the connection and try again.",
      load: "Online play did not load. Check the connection and try again.",
      full: "That game already has two players."
    };
    function handlers() {
      return {
        connect: function () {
          setPhase("live");
          say("Connected.");
          if (o.onConnect) { o.onConnect(sess.role()); }
        },
        message: function (d) { if (o.onMessage) { o.onMessage(d); } },
        drop: function () {
          say(sess && sess.role() === "host" ? "Your opponent left. They can rejoin with code " + sess.code() + "." : "Your opponent left.");
          if (o.onDrop) { o.onDrop(); }
        },
        fail: function (why) {
          if (!sess) { return; }
          /* the host only gives up if the trackers are unreachable; a guest
             that could not connect may still come along */
          if (sess.role() === "host" && why === "direct") { say(FAIL.direct + " Still waiting on code " + sess.code() + "."); return; }
          lastFail = FAIL[why] || FAIL.timeout;
          stop(true);
          say(lastFail);
        }
      };
    }
    function stop(keepNote) {
      if (sess) { sess.close(); sess = null; }
      setUrl(null);
      setPhase("idle");
      if (!keepNote) { say(""); }
      if (o.onIdle) { o.onIdle(); }
    }
    function hostGame() {
      stop(true); lastFail = "";
      sess = Session(game, handlers());
      var p = sess.host();
      setPhase("live");
      say("Starting.");
      p.then(function () {
        if (!sess || sess.connected()) { return; }
        setPhase("live");
        say("Waiting for the other player. Send them the code or the link.");
      });
    }
    function joinGame(c) {
      c = cleanCode(c);
      if (c.length !== CODE_LEN) { say("A code is " + CODE_LEN + " letters and numbers."); input.focus(); return; }
      stop(true); lastFail = ""; input.value = c;
      sess = Session(game, handlers());
      sess.join(c);
      setUrl(c);
      setPhase("live");
      say("Connecting to " + c + ".");
    }
    hostBtn.addEventListener("click", hostGame);
    joinBtn.addEventListener("click", function () { joinGame(input.value); });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); joinGame(input.value); } });
    input.addEventListener("input", function () { var v = cleanCode(input.value); if (v !== input.value) { input.value = v; } });
    leaveBtn.addEventListener("click", function () { stop(); });
    copyBtn.addEventListener("click", function () {
      if (!sess) { return; }
      var link = linkFor(sess.code());
      var done = function () { copyBtn.textContent = "Copied"; setTimeout(function () { copyBtn.textContent = "Copy link"; }, 1500); };
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(link).then(done, function () { window.prompt("Link", link); }); }
      else { window.prompt("Link", link); }
    });
    window.addEventListener("pagehide", function () { if (sess) { sess.close(); } });

    function setOnline(v) {
      if (v === online) { return; }
      online = v;
      if (!v) { stop(true); }
      else { setPhase("idle"); say(lastFail); }
      syncMode();
      if (o.onMode) { o.onMode(v); }
    }

    syncSide(); setPhase("idle"); syncMode();
    if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", function () { setTimeout(syncMode, 0); }); }

    var api = {
      send: function (d) { return sess ? sess.send(d) : false; },
      online: function () { return online; },
      connected: function () { return !!(sess && sess.connected()); },
      role: function () { return sess ? sess.role() : null; },
      /* the host's choice of side, with "random" settled */
      side: function () { return side === "random" ? (Math.random() < 0.5 ? o.side.options[0].v : o.side.options[1].v) : side; },
      say: say,
      setOnline: setOnline,
      leave: function () { stop(); }
    };

    /* ?play=CODE: straight into the game */
    var want = null;
    try { want = cleanCode(new URLSearchParams(location.search).get("play")); } catch (e) {}
    if (want && want.length === CODE_LEN) { setOnline(true); joinGame(want); }
    api.fromLink = !!(want && want.length === CODE_LEN);
    return api;
  }

  return { attach: attach, cleanCode: cleanCode, JOIN_MS: JOIN_MS };
})();
