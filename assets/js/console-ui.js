/* The console's interface. Everything a visitor sees on /console/ is here.

   console.js knows about machines and files. This is the page round it: the
   shelf, the question it asks when a file is ambiguous, the picture, the
   saves, the keys, the pad, the stat row. EmulatorJS's own interface is not
   suppressed with a stylesheet and left running underneath; its bar, its
   right-click menu, its settings and its virtual pad are all off, and every
   control here talks to the core through the session object console.js
   returns.

   The one thing this page owes the visitor is the promise on the front of
   it, so: nothing in this file uploads anything. There is no fetch to
   anywhere but /cores/, the file the visitor drops goes into IndexedDB on
   their machine, and a save leaves only when they ask for it and only into
   their own downloads folder. */
(function () {
  "use strict";

  var stage, screenEl, veil, crt, statFps, statSys;
  var live = null;            /* the running session, or null */
  var current = null;         /* the shelf entry it is running */
  var pane = "intro";
  var boxTimer = null, ticker = null;
  var pad = null;

  /* the picture, remembered across visits */
  var view = {
    fit: get("sayer:console:fit", "grid"),      /* grid | shape */
    crt: get("sayer:console:crt", "0") === "1"
  };

  function get(k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text != null) { e.textContent = text; }
    return e;
  }
  function icon(name) { return window.Shell ? Shell.icon(name) : ""; }
  function iconButton(name, label, cls) {
    var b = el("button", "g-ib" + (cls ? " " + cls : ""));
    b.type = "button";
    b.innerHTML = icon(name);
    b.setAttribute("aria-label", label);
    b.title = label;
    return b;
  }
  function ago(t) {
    if (!t) { return "never played"; }
    var s = (Date.now() - t) / 1000;
    if (s < 90) { return "just now"; }
    if (s < 5400) { return Math.round(s / 60) + " minutes ago"; }
    if (s < 129600) { return Math.round(s / 3600) + " hours ago"; }
    return Math.round(s / 86400) + " days ago";
  }

  /* ---- panes ----
     The veil is the whole first impression, so it is a single screen with
     one job at a time rather than a stack of things that can all be open. */
  function show(name) {
    var was = pane;
    pane = name;
    Array.prototype.forEach.call(veil.querySelectorAll(".cs-pane"), function (p) {
      p.hidden = p.getAttribute("data-pane") !== name;
    });
    /* Idle, the frame is a page rather than a screen: at 16:10 on a phone it
       is 244px tall, and the first screen, which is the whole first
       impression, was something you had to scroll inside. Measured at 390 by
       844: the introduction is 529px of content. */
    stage.classList.toggle("cs-idle", name !== "playing");
    if (name !== "playing") { veil.hidden = false; veil.style.opacity = ""; return; }
    /* The machine appearing is worth a beat: the cover goes rather than
       blinking out, so you see the picture arrive under it. Shell.tween runs
       under prefers-reduced-motion too, which is the site's rule and matters
       here because the owner's own browser reports it on every page. */
    if (was === "playing") { veil.hidden = true; return; }
    Shell.tween(240, "out", function (t) { veil.style.opacity = 1 - t; })
      .then(function () { veil.hidden = true; veil.style.opacity = ""; });
  }

  /* The cold open. Nothing on this page lands all at once, and the first
     screen is the one most people will only ever see, so it is built in
     front of them: the line, the promise, the way in, then the machines in
     three runs so the length of the list registers as length. */
  function coldOpen() {
    var intro = veil.querySelector('[data-pane="intro"]');
    var parts = [intro.querySelector("h2"), intro.querySelector("p"), intro.querySelector(".cs-actions")];
    var chips = Array.prototype.slice.call(document.getElementById("systemGrid").children);
    var tail = intro.querySelector(".cs-quiet");
    var rows = [chips.slice(0, 11), chips.slice(11, 22), chips.slice(22)];
    [].concat(parts, chips, [tail]).forEach(function (n) { if (n) { n.style.opacity = "0"; } });

    function rise(n, ms) {
      if (!n) { return Promise.resolve(); }
      return Shell.tween(ms, "out", function (t) {
        n.style.opacity = t;
        n.style.transform = "translateY(" + ((1 - t) * 7).toFixed(2) + "px)";
      }).then(function () { n.style.transform = ""; });
    }
    var chain = Promise.resolve();
    parts.forEach(function (n, i) {
      chain = chain.then(function () {
        var p = rise(n, 300);
        return i === parts.length - 1 ? p : Shell.wait(130);
      });
    });
    rows.forEach(function (row) {
      chain = chain.then(function () {
        row.forEach(function (n, i) { setTimeout(function () { rise(n, 220); }, i * 22); });
        return Shell.wait(150);
      });
    });
    return chain.then(function () { return rise(tail, 300); });
  }

  /* ---- the shelf ----
     A second visit opens here rather than on an empty drop zone, which is
     the difference between a page that remembers you and a page that does
     not. The tile's picture is a frame from the game itself, taken a few
     seconds into the first time it was played. */
  function drawShelf() {
    return Emu.store.games().then(function (list) {
      var host = document.getElementById("shelf");
      host.innerHTML = "";
      list.forEach(function (g) {
        var sys = Emu.byId(g.system);
        var tile = el("button", "cs-tile");
        tile.type = "button";
        var art = el("div", "cs-art");
        if (g.box) {
          var img = el("img");
          img.src = URL.createObjectURL(Emu.asBlob(g.box, "image/png"));
          img.alt = "";
          img.addEventListener("load", function () { URL.revokeObjectURL(img.src); });
          art.appendChild(img);
        } else {
          art.appendChild(el("span", "cs-art-blank", sys ? sys.name : g.system));
        }
        tile.appendChild(art);
        tile.appendChild(el("b", null, g.name));
        tile.appendChild(el("span", null, (sys ? sys.name : g.system) + " · " + ago(g.played)));
        tile.addEventListener("click", function () { play(g); });

        var wrap = el("div", "cs-tile-wrap");
        wrap.appendChild(tile);
        var bin = iconButton("trash", "Remove " + g.name, "cs-bin");
        bin.addEventListener("click", function () {
          if (!window.confirm("Remove " + g.name + "? Its saves go with it.")) { return; }
          Emu.store.remove(g.id).then(drawShelf);
        });
        wrap.appendChild(bin);
        host.appendChild(wrap);
      });

      var add = el("button", "cs-tile cs-tile-add");
      add.type = "button";
      add.innerHTML = '<span class="cs-art">' + icon("plus") + "</span><b>Add a cartridge</b><span>from your own files</span>";
      add.addEventListener("click", pickFile);
      var addWrap = el("div", "cs-tile-wrap");
      addWrap.appendChild(add);
      host.appendChild(addWrap);

      document.getElementById("shelfCount").textContent =
        list.length ? (list.length === 1 ? "One cartridge on the shelf" : list.length + " cartridges on the shelf") : "";
      return list;
    });
  }

  /* ---- taking a file ----
     Drag onto the page, the button, or paste. All three land here. */
  function pickFile() {
    var input = el("input");
    input.type = "file";
    input.multiple = true;
    input.addEventListener("change", function () { take(input.files); });
    input.click();
  }

  function take(files) {
    if (!files || !files.length) { return; }
    say("Reading the file");
    show("busy");
    Emu.identify(files).then(function (res) {
      if (!res) { return show(pane === "busy" ? "intro" : pane); }
      if (res.system) { return shelve(res, res.system); }
      ask(res);
    }).catch(function (e) { fail(e.message || String(e)); });
  }

  /* The page would rather ask than guess: a .bin with no header this knows
     could be six machines, and booting the wrong core downloads a megabyte
     and shows a black screen, which reads as the page being broken. */
  function ask(res) {
    var host = document.getElementById("askList");
    host.innerHTML = "";
    document.getElementById("askName").textContent = res.name;
    document.getElementById("askWhy").textContent = res.why ||
      "The extension does not say and the header is not one this page knows.";
    res.candidates.forEach(function (s) {
      var b = el("button", "cs-choice");
      b.type = "button";
      b.innerHTML = "<b>" + s.name + "</b><span>" + s.made + "</span>";
      b.addEventListener("click", function () { shelve(res, s.id); });
      host.appendChild(b);
    });
    show("ask");
  }

  /* Onto the shelf, then straight into the game: dropping a cartridge and
     being shown a list is not what dropping a cartridge should do. */
  function shelve(res, systemId) {
    say("Shelving " + res.name);
    show("busy");
    /* a disc arrives as a cue and its tracks, and the emulator takes one
       file, so a set is packed into a zip and shelved as that */
    var one = res.files.length > 1
      ? Emu.zipStore(res.files).then(function (blob) {
          return new File([blob], res.name + ".zip", { type: "application/zip" });
        })
      : Promise.resolve(res.main);
    return one.then(function (file) {
    return Emu.fingerprint(file).then(function (id) {
      return Emu.store.game(id).then(function (existing) {
        var game = existing || {
          id: id, name: res.name, system: systemId,
          size: file.size, added: Date.now(), played: 0, box: null
        };
        game.system = systemId;
        game.file = file.name;
        return Emu.store.putRom(id, file).then(function () {
          return Emu.store.put(game);
        }).then(function () { return game; });
      });
    });
    }).then(function (game) {
      return drawShelf().then(function () { return play(game); });
    });
  }

  /* ---- the BIOS gate ----
     Some machines cannot start without a boot ROM that is not ours to hand
     out, so the page says which file, and takes it the same way it takes a
     game. It is kept per machine, so it is asked for once. */
  /* A boot ROM is asked for once per machine, and only when the machine
     cannot start without one. The PC Engine is the awkward case: a HuCard
     needs nothing and a CD game needs the System Card, so it is asked about
     only when the file is a disc. A refusal is remembered, or every visit
     would open on the same question about a machine somebody has decided to
     run without one. */
  function needBios(sys, game) {
    return Emu.store.bios(sys.id).then(function (blob) {
      if (blob) { return blob; }
      if (!sys.bios) { return null; }
      if (get("sayer:console:nobios:" + sys.id, "") === "1") { return null; }
      if (sys.bios.optional && !isDisc(game)) { return null; }
      return new Promise(function (resolve) {
        document.getElementById("biosSys").textContent = sys.name;
        document.getElementById("biosName").textContent = sys.bios.name;
        document.getElementById("biosHint").textContent = sys.bios.hint;
        var btn = document.getElementById("biosPick");
        var skip = document.getElementById("biosSkip");
        function pick() {
          var input = el("input");
          input.type = "file";
          input.addEventListener("change", function () {
            var f = input.files[0];
            if (!f) { return; }
            Emu.store.putBios(sys.id, f).then(function () { cleanup(); resolve(f); });
          });
          input.click();
        }
        function pass() { set("sayer:console:nobios:" + sys.id, "1"); cleanup(); resolve(null); }
        function cleanup() {
          btn.removeEventListener("click", pick);
          skip.removeEventListener("click", pass);
        }
        btn.addEventListener("click", pick);
        skip.addEventListener("click", pass);
        show("bios");
      });
    });
  }

  /* a disc, as far as the boot ROM question is concerned: a track, an
     image, or the zip a set was packed into when it was shelved */
  function isDisc(game) {
    var e = Emu.ext(game.file || "");
    return e === "zip" || e === "7z" || !!{ cue: 1, iso: 1, chd: 1, ccd: 1, toc: 1, m3u: 1, img: 1, bin: 1, pbp: 1 }[e];
  }

  function say(text) {
    var n = document.getElementById("busyText");
    if (n) { n.textContent = text; }
  }
  function fail(message) {
    document.getElementById("failText").textContent = message;
    show("fail");
  }

  /* ---- running one ---- */
  function play(game) {
    var sys = Emu.byId(game.system);
    if (!sys) { return fail("There is no core here for " + game.system + "."); }
    if (sys.threads && !window.crossOriginIsolated) {
      return fail(sys.name + " needs SharedArrayBuffer, which this browser has not given the page. " +
                  "Everything else on the shelf still runs.");
    }
    stop();
    say("Fetching the " + sys.name + " core");
    show("busy");
    return Promise.all([Emu.store.rom(game.id), needBios(sys, game)]).then(function (parts) {
      if (!parts[0]) { throw new Error("That cartridge is not in the library any more."); }
      show("busy");
      return Emu.boot({
        host: "#screen",
        system: game.system,
        rom: parts[0],
        bios: parts[1],
        /* The file's own name, extension and all, not the shelf's pretty
           one. EmulatorJS writes the ROM into the core's filesystem under
           this, and two things depend on it: an arcade core looks its board
           up by the name of the romset, and MAME will not open a set that
           does not end in .zip. Measured: gridlee.zip shelved as "gridlee"
           went in as /gridlee and MAME 2003 Plus stopped before it started;
           the same file as gridlee.zip runs. */
        name: game.file || game.name,
        id: numberFor(game.id),
        onProgress: function (t) { if (t) { say(t); } }
      });
    }).then(function (s) {
      live = s;
      /* the running machine, under the name EmulatorJS's own documentation
         uses, so anyone poking at the page from the browser's console finds
         what they expect */
      window.EJS_emulator = s.emu;
      current = game;
      show("playing");
      onRunning();
      game.played = Date.now();
      Emu.store.put(game);
      drawShelf();
    }).catch(function (e) {
      fail(e && e.message ? e.message : String(e));
    });
  }

  /* EmulatorJS keys its own per-game settings on a number, so the shelf's
     string id is folded down to one. Different games must land on different
     numbers or one game's control map becomes another's. */
  function numberFor(id) {
    var h = 2166136261;
    for (var i = 0; i < id.length; i++) { h = ((h ^ id.charCodeAt(i)) * 16777619) >>> 0; }
    return h;
  }

  function stop() {
    if (boxTimer) { clearTimeout(boxTimer); boxTimer = null; }
    if (!live) { return; }
    keepBattery();
    try { live.stop(); } catch (e) {}
    live = null;
    current = null;
    screenEl.innerHTML = "";
    if (pad) { pad.hidden = true; }
    syncBar();
  }

  function eject() {
    stop();
    drawShelf().then(function (list) { show(list.length ? "shelf" : "intro"); });
  }

  /* The battery is written by the core into its own IndexedDB, so it
     survives a reload with nothing from this page. The copy kept here is
     the one the export button hands over. */
  function keepBattery() {
    if (!live || !current) { return; }
    try {
      var u8 = live.battery();
      if (u8 && u8.length) { Emu.store.putSave(current.id, u8); }
    } catch (e) {}
  }

  function onRunning() {
    syncBar();
    if (window.Sfx && Sfx.muted()) { live.mute(true); }
    statSys(live.system.name);
    fit();
    buildPad();
    /* The box is a frame of the game rather than a picture of a box, taken
       once the title screen has had time to appear. A game whose first six
       seconds are a black fade gets a black tile, which is honest. */
    if (!current.box) {
      boxTimer = setTimeout(function () {
        if (!live || !current) { return; }
        live.shot().then(function (png) {
          /* bytes, not a Blob: the shelf record has to survive a browser
             that will not keep one, and this record is written on every
             play */
          current.box = png;
          Emu.store.put(current).then(drawShelf);
        }).catch(function () {});
      }, 7000);
    }
    if (!ticker) { ticker = setInterval(tick, 500); }
  }

  var lastW = 0, lastH = 0;
  function tick() {
    if (!live) { statFps("0"); return; }
    var f = live.fps();
    if (f != null) { statFps(Math.round(f)); }
    var s = live.size();
    if (s.w !== lastW || s.h !== lastH) { lastW = s.w; lastH = s.h; fit(); }
  }

  /* ---- the picture ----
     Nearest neighbour and whole pixels, because a bilinear stretch of a 160
     by 144 screen is the fastest way to make this look cheap. "Pixel grid"
     is the largest whole multiple of what the core is drawing; "original
     shape" is the largest picture of the shape the machine was made for,
     which is not a whole multiple and is what a purist wants for a NES. */
  function fit() {
    if (!live) { return; }
    var c = live.canvas;
    if (!c) { return; }
    var box = screenEl.getBoundingClientRect();
    if (!box.width || !box.height) { return; }
    var n = live.size();
    var nw = n.w, nh = n.h;
    var tw, th;
    if (view.fit === "grid") {
      var k = Math.min(box.width / nw, box.height / nh);
      k = k >= 1 ? Math.floor(k) : k;
      tw = nw * k; th = nh * k;
    } else {
      var dar = live.aspect();
      tw = box.width; th = tw / dar;
      if (th > box.height) { th = box.height; tw = th * dar; }
    }
    tw = Math.round(tw); th = Math.round(th);
    /* The canvas is the window RetroArch draws into, so its backing store is
       the picture's real resolution and the CSS size only decides how big
       that is on screen. Setting the two to the same number is what makes
       the scaling whole: the core's pixels land on the canvas's pixels and
       the browser does not resample. Only on a change, because writing
       canvas.width tears down the GL context's buffers. */
    if (c.width !== tw || c.height !== th) { c.width = tw; c.height = th; }
    c.style.width = tw + "px";
    c.style.height = th + "px";
    /* the CRT layer is drawn over the picture and only over the picture, so
       it is sized and placed from the canvas rather than from the frame */
    crt.hidden = !view.crt;
    if (view.crt) {
      crt.style.width = Math.round(tw) + "px";
      crt.style.height = Math.round(th) + "px";
      /* one dark line per emulated scanline, so the mask stays put when the
         core changes resolution */
      crt.style.setProperty("--line", (th / nh) + "px");
    }
  }

  /* ---- the bar ----
     Transport under the stage: what you reach for while playing. The rest
     lives in the tool row below, where it can carry a word. */
  var btnPause, btnRewind, btnForward;
  function makeBar() {
    var row = Shell.bar(stage);
    var group = el("span", "cs-transport");

    btnPause = iconButton("pause", "Pause");
    btnPause.addEventListener("click", function () {
      if (!live) { return; }
      if (live.paused()) { live.resume(); } else { live.pause(); }
      syncBar();
    });

    var restart = iconButton("restart", "Reset the machine");
    restart.addEventListener("click", function () { if (live) { live.restart(); } });

    btnRewind = iconButton("previous", "Rewind, hold it down");
    hold(btnRewind, function (down) { if (live) { live.rewind(down); } });

    btnForward = iconButton("forward", "Fast forward");
    btnForward.addEventListener("click", function () {
      if (!live) { return; }
      live.fastForward(!live.fastForwarding());
      syncBar();
    });

    var shot = iconButton("download", "Save a screenshot");
    shot.addEventListener("click", function () {
      if (!live) { return; }
      live.shot().then(function (png) {
        download(new Blob([png], { type: "image/png" }), (current ? current.name : "screen") + ".png", "/Pictures");
      });
    });

    group.appendChild(btnPause);
    group.appendChild(btnRewind);
    group.appendChild(btnForward);
    group.appendChild(restart);
    group.appendChild(shot);
    row.right.insertBefore(group, row.right.firstChild);
  }

  /* Rewind is a held thing, not a switch: you push into it and let go where
     you want to be. Pointer capture keeps hold of it when the finger slides
     off the button. */
  function hold(button, fn) {
    var on = false;
    function down(e) {
      if (on) { return; }
      on = true;
      button.classList.add("cs-on");
      try { button.setPointerCapture(e.pointerId); } catch (err) {}
      fn(true);
    }
    function up() {
      if (!on) { return; }
      on = false;
      button.classList.remove("cs-on");
      fn(false);
    }
    button.addEventListener("pointerdown", down);
    button.addEventListener("pointerup", up);
    button.addEventListener("pointercancel", up);
    button.addEventListener("lostpointercapture", up);
  }

  function syncBar() {
    var playing = !!live;
    var t = document.getElementById("tools");
    if (t) { t.hidden = !playing; }
    if (btnPause) {
      btnPause.innerHTML = icon(live && live.paused() ? "play" : "pause");
      btnPause.setAttribute("aria-label", live && live.paused() ? "Resume" : "Pause");
      btnPause.parentNode.hidden = !playing;
    }
    if (btnRewind) {
      var can = live && live.canRewind();
      btnRewind.disabled = !can;
      btnRewind.title = can ? "Rewind, hold it down" : "This core cannot rewind";
    }
    if (btnForward) { btnForward.classList.toggle("cs-on", !!(live && live.fastForwarding())); }
    if (!playing) { statFps("0"); statSys("none"); }
  }

  /* A screenshot, a save state and a battery file are all things the visitor
     made and might want back. Inside a SayerOS window they go into the
     desktop's own filesystem, a picture into Pictures and a save into Saves,
     so the viewer and Files can reach them; on the plain site each is a
     download exactly as before. Shell.saveFile is the one call that decides,
     in assets/js/game.js, and this page already carries it. */
  function download(blob, name, folder) {
    var clean = name.replace(/[\\/:*?"<>|]+/g, "-");
    if (window.Shell && window.Shell.saveFile) {
      window.Shell.saveFile(blob, clean, folder || "/Saves");
      return;
    }
    var a = el("a");
    a.href = URL.createObjectURL(blob);
    a.download = clean;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ---- sheets ---- */
  function sheet(id, on) {
    var s = document.getElementById(id);
    Array.prototype.forEach.call(document.querySelectorAll(".cs-sheet"), function (x) {
      if (x !== s) { x.hidden = true; }
    });
    s.hidden = on === undefined ? !s.hidden : !on;
    return s;
  }

  /* ---- saves ----
     A save that exists only inside one browser profile is a save somebody
     will lose, so everything here can be written to a file and read back
     in. The states are ours, in IndexedDB; the battery is the core's own,
     read out of it on demand. */
  function drawSaves() {
    var host = document.getElementById("stateList");
    host.innerHTML = "";
    if (!live || !current) { return; }
    var can = live.supportsStates();
    document.getElementById("stateNote").textContent = can ? "" :
      "This core does not do save states. The battery save below still works.";
    if (!can) { return; }
    Emu.store.states(current.id).then(function (list) {
      var bySlot = {};
      list.forEach(function (s) { bySlot[s.slot] = s; });
      for (var i = 1; i <= 4; i++) { host.appendChild(slotRow(i, bySlot[i])); }
    });
  }

  function slotRow(slot, rec) {
    var row = el("div", "cs-slot");
    var label = el("div", "cs-slot-name");
    label.appendChild(el("b", null, "Slot " + slot));
    label.appendChild(el("span", null, rec ? new Date(rec.at).toLocaleString("en-GB") : "empty"));
    row.appendChild(label);

    var save = el("button", "btn btn-sm", rec ? "Overwrite" : "Save");
    save.type = "button";
    save.addEventListener("click", function () {
      if (!live) { return; }
      var u8;
      try { u8 = live.state(); } catch (e) { return fail("The core would not give up a state: " + e.message); }
      Emu.store.putState({
        key: current.id + ":" + slot, game: current.id, slot: slot,
        at: Date.now(), data: u8
      }).then(drawSaves);
    });
    row.appendChild(save);

    var load = el("button", "btn btn-sm", "Load");
    load.type = "button";
    load.disabled = !rec;
    load.addEventListener("click", function () {
      Emu.asBytes(rec.data).then(function (u) { live.loadState(u); });
    });
    row.appendChild(load);

    var out = iconButton("download", "Save slot " + slot + " to a file");
    out.disabled = !rec;
    out.addEventListener("click", function () {
      download(Emu.asBlob(rec.data), current.name + " slot " + slot + ".state");
    });
    row.appendChild(out);

    var bin = iconButton("trash", "Clear slot " + slot);
    bin.disabled = !rec;
    bin.addEventListener("click", function () { Emu.store.dropState(rec.key).then(drawSaves); });
    row.appendChild(bin);
    return row;
  }

  function wireSaves() {
    document.getElementById("stateIn").addEventListener("click", function () {
      var input = el("input");
      input.type = "file";
      input.addEventListener("change", function () {
        var f = input.files[0];
        if (!f || !live) { return; }
        f.arrayBuffer().then(function (b) { live.loadState(new Uint8Array(b)); });
      });
      input.click();
    });
    document.getElementById("batOut").addEventListener("click", function () {
      if (!live) { return; }
      var u8 = live.battery();
      if (!u8 || !u8.length) { return fail("This game has not written a battery save yet."); }
      download(new Blob([u8]), current.name + ".srm");
    });
    document.getElementById("batIn").addEventListener("click", function () {
      var input = el("input");
      input.type = "file";
      input.addEventListener("change", function () {
        var f = input.files[0];
        if (!f || !live) { return; }
        f.arrayBuffer().then(function (b) {
          var ok = live.putBattery(new Uint8Array(b));
          if (!ok) { return fail("The core would not take that save file."); }
          Emu.store.putSave(current.id, new Uint8Array(b));
          live.restart();
        });
      });
      input.click();
    });
  }

  /* ---- controls ----
     EmulatorJS holds the live map and knows both halves of it, the key and
     the gamepad button, so this reads and writes that rather than keeping a
     second copy that could drift. Its own control panel stays shut. */
  function drawControls() {
    var host = document.getElementById("keyList");
    host.innerHTML = "";
    if (!live) { return; }
    var emu = live.emu;
    var sys = live.system;
    var rows = sys.buttons.slice();
    rows.unshift([4, "Up"], [5, "Down"], [6, "Left"], [7, "Right"]);
    if (sys.cbuttons) { rows = rows.concat(sys.cbuttons); }
    if (sys.stick) {
      rows = rows.concat([[19, "Stick up"], [18, "Stick down"], [17, "Stick left"], [16, "Stick right"]]);
    }
    rows.forEach(function (r) {
      var row = el("div", "cs-key");
      row.appendChild(el("span", null, r[1]));
      var kb = el("button", "btn btn-sm cs-bind");
      kb.type = "button";
      kb.textContent = keyName(emu, 0, r[0]);
      kb.addEventListener("click", function () { grab(kb, r[0], "key"); });
      row.appendChild(kb);
      var gp = el("button", "btn btn-sm cs-bind");
      gp.type = "button";
      gp.textContent = padName(emu, 0, r[0]);
      gp.addEventListener("click", function () { grab(gp, r[0], "pad"); });
      row.appendChild(gp);
      host.appendChild(row);
    });
  }

  function keyName(emu, player, index) {
    var c = emu.controls[player] && emu.controls[player][index];
    if (!c || c.value === undefined || c.value === "") { return "not set"; }
    var n = emu.keyMap[c.value];
    return n || String(c.value);
  }
  function padName(emu, player, index) {
    var c = emu.controls[player] && emu.controls[player][index];
    if (!c || !c.value2) { return "not set"; }
    return String(c.value2).toLowerCase().replace(/_/g, " ");
  }

  /* Listening for the next key or the next pad button. Escape gets out
     without binding, because otherwise the only way out of a mis-tap is a
     key you did not want on the button you did not mean. */
  var grabbing = null;
  function grab(button, index, kind) {
    if (grabbing) { grabbing.stop(); }
    var was = button.textContent;
    button.textContent = "press one";
    button.classList.add("cs-grab");
    var emu = live.emu;

    function finish(commit) {
      window.removeEventListener("keydown", onKey, true);
      if (emu.gamepad) { emu.gamepad.on("buttondown", emu.gamepadEvent.bind(emu)); }
      button.classList.remove("cs-grab");
      grabbing = null;
      if (!commit) { button.textContent = was; }
      else { drawControls(); saveControls(); }
    }
    function onKey(e) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") { return finish(false); }
      if (kind !== "key") { return; }
      if (!emu.controls[0][index]) { emu.controls[0][index] = {}; }
      emu.controls[0][index].value = e.keyCode;
      finish(true);
    }
    function onPad(e) {
      if (kind !== "pad") { return; }
      if (!emu.controls[0][index]) { emu.controls[0][index] = {}; }
      emu.controls[0][index].value2 = e.label;
      finish(true);
    }
    window.addEventListener("keydown", onKey, true);
    if (emu.gamepad) { emu.gamepad.on("buttondown", onPad); }
    grabbing = { stop: function () { finish(false); } };
  }

  function saveControls() {
    if (!live) { return; }
    try { live.emu.saveSettings(); } catch (e) {}
    buildPad();
  }

  function resetControls() {
    if (!live) { return; }
    var emu = live.emu;
    emu.controls = JSON.parse(JSON.stringify(emu.defaultControllers));
    emu.setupKeys();
    if (emu.checkGamepadInputs) { emu.checkGamepadInputs(); }
    saveControls();
    drawControls();
  }

  /* ---- the pad ----
     touchpad.js drives the other games here by dispatching key events, and
     that is the right answer when the game only understands keys. This one
     does not: it can press a libretro button directly, which means an
     analogue stick can send a real analogue value rather than a key that
     means "all the way left", and a remapped keyboard cannot break the pad.
     So the pad is drawn here, in touchpad.js's own classes, and takes its
     shape from the machine: a Game Boy gets a cross and two buttons, a
     PlayStation gets ten and its shoulders.

     The slot and the fullscreen follow are touchpad.js's, because that is
     where the hard-won part is: only the fullscreen element is painted, so
     a pad left outside the stage vanishes exactly when it is needed. */
  function coarse() {
    return window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  }

  function buildPad() {
    if (!pad || !live) { return; }
    var shape = Emu.padOf(live.system);
    pad.hidden = false;
    var cross = pad.querySelector(".tpad-dpad");
    var col = pad.querySelector(".tpad-buttons");
    col.innerHTML = "";
    col.className = "tpad-buttons cs-cluster cs-cluster-" + shape.buttons.length;

    /* Both halves are rebuilt from scratch on every machine, the cross
       included: binding over the top of the last machine's cross would leave
       its handlers on it and press two buttons at once. */
    cross.innerHTML = "";
    ["up", "left", "right", "down"].forEach(function (dir, i) {
      var order = { up: 0, down: 1, left: 2, right: 3 };
      var b = el("button", "tpad-key tpad-" + dir);
      b.type = "button";
      b.setAttribute("aria-label", dir);
      b.innerHTML = '<svg class="ic" width="18" height="18" aria-hidden="true" focusable="false"><use href="#ic-chevron-' + dir + '"></use></svg>';
      bindPad(b, shape.cross[order[dir]], shape.stick);
      cross.appendChild(b);
    });

    shape.buttons.forEach(function (b) {
      var key = el("button", "tpad-key tpad-btn", b[1]);
      key.type = "button";
      key.setAttribute("aria-label", b[1]);
      bindPad(key, b[0], b[0] >= 16 && b[0] <= 23);
      col.appendChild(key);
    });
  }

  function bindPad(button, index, analogue) {
    var down = function (e) {
      e.preventDefault();
      if (!live) { return; }
      button.classList.add("on");
      try { button.setPointerCapture(e.pointerId); } catch (err) {}
      live.emu.gameManager.simulateInput(0, index, analogue ? 0x7fff : 1);
    };
    var up = function (e) {
      button.classList.remove("on");
      if (!live) { return; }
      live.emu.gameManager.simulateInput(0, index, 0);
    };
    button.addEventListener("pointerdown", down);
    button.addEventListener("pointerup", up);
    button.addEventListener("pointercancel", up);
    button.addEventListener("lostpointercapture", up);
  }

  /* Mounted at load rather than at the first game, and kept hidden until
     there is a machine to drive. The wrapper it puts round the stage is what
     the control row anchors itself to, and the row is made a moment later,
     so a pad that arrived after it would leave the row outside the pair and
     the sticky pad free to slide over the page. */
  function mountPad() {
    var wrap = el("div", null);
    wrap.id = "tpad";
    wrap.className = "cs-pad";
    wrap.hidden = true;
    wrap.setAttribute("aria-hidden", "true");
    wrap.appendChild(el("div", "tpad-dpad"));
    wrap.appendChild(el("div", "tpad-buttons"));

    var slot = el("div", "tpad-play");
    stage.parentNode.insertBefore(slot, stage);
    slot.appendChild(stage);
    slot.appendChild(wrap);
    stage.classList.add("has-tpad", "has-tpad-btns");

    if (window.MutationObserver) {
      var obs = new MutationObserver(function () {
        var full = stage.classList.contains("g-full");
        var inside = stage.contains(wrap);
        if (full && !inside) { (stage.querySelector(":scope > .g-rot") || stage).appendChild(wrap); }
        else if (!full && inside) { slot.appendChild(wrap); }
      });
      obs.observe(stage, { attributes: true, attributeFilter: ["class"] });
    }
    return wrap;
  }

  /* ---- keys that are the site's, and keys that are the game's ----
     EmulatorJS listens on its own element rather than on window, so the
     site's shortcuts are safe by default. The three that are not are the
     ones the site reads on document: [ and ] walk the catalogue and / opens
     the palette, and all three are letters a game may want. While the
     picture has focus they stop here. */
  function guardKeys() {
    stage.setAttribute("data-raw-keys", "");
    window.addEventListener("keydown", function (e) {
      if (!live || !stage.contains(document.activeElement)) { return; }
      if (e.key === "[" || e.key === "]" || e.key === "/") { e.preventDefault(); }
    }, true);
  }

  /* ---- the page ---- */
  function init() {
    stage = document.getElementById("stage");
    screenEl = document.getElementById("screen");
    veil = document.getElementById("veil");
    crt = document.getElementById("crt");
    if (!stage) { return; }

    var stats = document.getElementById("stats");
    statFps = Shell.stat(stats, "Frames per second");
    statSys = Shell.stat(stats, "Machine");
    statSys("none");

    if (coarse()) { pad = mountPad(); }
    Shell.fullscreen(stage, { onChange: fit });
    makeBar();
    guardKeys();
    wireSaves();
    /* One sound control on the page, and it is the shell's. Without this it
       would mute the site's own effects and leave the game playing, which is
       the opposite of what pressing it means here. */
    if (window.Sfx) { Sfx.use(); }
    window.addEventListener("sayer:mute", function (e) {
      if (live) { live.mute(!!(e.detail && e.detail.muted)); }
    });

    document.getElementById("pick").addEventListener("click", pickFile);
    document.getElementById("pickShelf").addEventListener("click", pickFile);
    document.getElementById("toShelf").addEventListener("click", eject);
    document.getElementById("failBack").addEventListener("click", eject);
    document.getElementById("askBack").addEventListener("click", eject);

    document.getElementById("openSaves").addEventListener("click", function () { drawSaves(); sheet("sheetSaves"); });
    document.getElementById("openKeys").addEventListener("click", function () { drawControls(); sheet("sheetKeys"); });
    document.getElementById("openView").addEventListener("click", function () { sheet("sheetView"); });
    document.getElementById("keysReset").addEventListener("click", resetControls);
    Array.prototype.forEach.call(document.querySelectorAll(".cs-sheet-close"), function (b) {
      b.addEventListener("click", function () { b.closest(".cs-sheet").hidden = true; });
    });

    var fitSel = document.getElementById("fitMode");
    fitSel.value = view.fit;
    fitSel.addEventListener("change", function () {
      view.fit = fitSel.value; set("sayer:console:fit", view.fit); fit();
    });
    var crtBox = document.getElementById("crtOn");
    crtBox.checked = view.crt;
    crtBox.addEventListener("change", function () {
      view.crt = crtBox.checked; set("sayer:console:crt", view.crt ? "1" : "0"); fit();
    });

    /* drag anywhere on the page, not only onto a small square: on a laptop
       trackpad the square is the hardest part of the whole interaction */
    ["dragenter", "dragover"].forEach(function (t) {
      window.addEventListener(t, function (e) {
        if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, "Files") < 0) { return; }
        e.preventDefault();
        document.body.classList.add("cs-dragging");
      });
    });
    ["dragleave", "dragend"].forEach(function (t) {
      window.addEventListener(t, function (e) {
        if (e.relatedTarget) { return; }
        document.body.classList.remove("cs-dragging");
      });
    });
    window.addEventListener("drop", function (e) {
      if (!e.dataTransfer || !e.dataTransfer.files.length) { return; }
      e.preventDefault();
      document.body.classList.remove("cs-dragging");
      take(e.dataTransfer.files);
    });
    window.addEventListener("paste", function (e) {
      if (!e.clipboardData || !e.clipboardData.files || !e.clipboardData.files.length) { return; }
      take(e.clipboardData.files);
    });

    window.addEventListener("resize", fit);
    window.addEventListener("beforeunload", keepBattery);
    document.addEventListener("visibilitychange", function () { if (document.hidden) { keepBattery(); } });

    /* the systems the page plays, written from the same table the rest of
       it reads, so a machine cannot be listed here and missing there */
    var grid = document.getElementById("systemGrid");
    var table = document.getElementById("systemTable");
    Emu.systems.forEach(function (s) {
      grid.appendChild(el("span", "cs-chip", s.name));
      var row = el("div", "cs-row");
      row.appendChild(el("b", null, s.name));
      row.appendChild(el("span", null, s.made));
      /* a disc machine with named extensions still takes a disc image, and
         a PlayStation row that said only .exe sent people away with a .cue */
      row.appendChild(el("span", "cs-ext", s.ext.length
        ? "." + s.ext.join(", .") + (s.disc ? ", or a disc image" : "")
        : (s.zipOnly ? "a romset zip" : "a disc image")));
      row.appendChild(el("span", "cs-bios",
        s.bios ? (s.bios.optional ? "needs " + s.bios.name + " for CD games" : "needs " + s.bios.name)
               : (s.note || "")));
      table.appendChild(row);
    });

    syncBar();
    drawShelf().then(function (list) {
      show(list.length ? "shelf" : "intro");
      if (!list.length) { coldOpen(); }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else { init(); }
})();
