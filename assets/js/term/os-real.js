/* The fourth system, and the only one that is not an imitation.

   The other three answer a command table. This one boots a real Linux kernel in
   v86 and reads the guest's serial port, so what answers you is a machine. It
   registers through the same Term.register the others do, but with attach rather
   than commands: a real shell owns its screen, so this def takes the drawing area
   and gives it back when you pick another system.

   Its screen is a second xterm.js, the same as the one the other three share,
   so cursor addressing, scrolling regions and the alternate screen that vi and
   top need are xterm.js's, not something written here. It keeps its own
   scrollback, and the reader's settings (font size, cursor, scrollback) reach it
   the same way they reach the shared one.

   v86 and the BIOS images are the ones tools/fetch-os.mjs vendored for /os/. This
   file never fetches a second copy of anything. */
(function () {
  "use strict";

  if (!window.Term) { return; }

  var V86_DIR = "/os/v86/";
  var OS_ROOT = "/os/";

  /* What a boot reads over the wire, before the browser has cached any of it.
     libv86.js is a script tag and is parsed once for the page; the wasm and the
     two BIOS images are re-read for every machine, out of the cache after the
     first. Measured off os/v86 with ls -l after tools/fetch-os.mjs ran. */
  var SCRIPT_BYTES = 359484;
  var SHARED_BYTES = 2101621 + 131072 + 36352;

  /* Upstream v86's own buildroot: a 6.8 kernel with busybox in an initramfs, no disk
     and no root filesystem to fetch. When tools/fetch-os.mjs has pinned it under
     /os/img/ the manifest says so and that copy is served from this origin.
     Where it has not, this page cannot boot at all, and says so instead of offering
     a button that fails: upstream answers a browser on another origin with 403,
     measured, although curl gets a 200 out of the same url. So the fallback is the
     figure the panel quotes and the name of the thing that is missing, not a source
     the page can actually read. */
  var FALLBACK = {
    url: "https://i.copy.sh/buildroot-bzimage68.bin",
    bytes: 10068480,
    pinned: false
  };
  var KERNEL = FALLBACK;

  /* console=ttyS0 says the whole idea out loud: the serial port is the only part of
     this machine the page reads. It is written down rather than assumed, but on this
     image it changes nothing, because upstream built the kernel with its command line
     compiled in and overriding whatever the loader passes. Measured: booting it with
     init=/bin/definitelynotthere still reaches a shell. So the image already puts its
     console on ttyS0, which is why this works, and its own quiet is why the kernel
     log never arrives; the boot lines below are the fetch and the guest's banner
     rather than printk, and there is no way from this side to ask for more. */
  var CMDLINE = "console=ttyS0 tsc=reliable mitigations=off random.trust_cpu=on";
  /* 64 MB, and a floor rather than a preference. The kernel unpacks a 15 MB image
     into memory before it prints anything, and at 32 MB it dies doing it: no panic,
     no serial, a machine that starts and says nothing. Measured, both ways. */
  var MEMORY = 64 * 1024 * 1024;

  var LAST_KEY = "sayer:term:real:boot";
  var DB_NAME = "sayer-term-real";
  var DB_STORE = "machines";
  var SAVE_ID = "buildroot";

  /* ------------------------------------------------------------------ numbers */

  /* 1024 based, the same as /os/, because these are file sizes and a kernel
     quoted in millions of bytes is a different number from the one the browser
     will report. */
  function size(n) {
    if (n == null) { return ""; }
    if (n < 1024) { return n + " bytes"; }
    if (n < 1024 * 1024) { return Math.round(n / 1024) + " KB"; }
    var mb = n / (1024 * 1024);
    return (mb < 10 ? mb.toFixed(1) : Math.round(mb)) + " MB";
  }

  /* ------------------------------------------------------------ saved machines */

  function openDb() {
    return new Promise(function (res, rej) {
      var req;
      try { req = indexedDB.open(DB_NAME, 1); } catch (e) { rej(e); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) { db.createObjectStore(DB_STORE); }
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error); };
    });
  }

  function dbGet(id) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var r = db.transaction(DB_STORE, "readonly").objectStore(DB_STORE).get(id);
        r.onsuccess = function () { res(r.result || null); };
        r.onerror = function () { rej(r.error); };
      });
    });
  }

  function dbPut(id, rec) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).put(rec, id);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }

  function dbDel(id) {
    return openDb().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).delete(id);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { res(false); };
      });
    });
  }

  /* Most of a saved machine is memory nobody wrote, so it deflates to a fraction
     of itself and the browser is spared tens of megabytes per save. Where the
     browser has no CompressionStream the buffer is stored as it is, and the flag on
     the record says which it was, so an old save still restores after an upgrade. */
  function pack(buf) {
    if (!window.CompressionStream) { return Promise.resolve({ data: buf, gz: false }); }
    try {
      var s = new Blob([buf]).stream().pipeThrough(new CompressionStream("gzip"));
      return new Response(s).arrayBuffer().then(function (out) {
        return { data: out, gz: true };
      });
    } catch (e) { return Promise.resolve({ data: buf, gz: false }); }
  }

  function unpack(rec) {
    if (!rec.gz) { return Promise.resolve(rec.data); }
    if (!window.DecompressionStream) { return Promise.reject(new Error("no DecompressionStream")); }
    var s = new Blob([rec.data]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(s).arrayBuffer();
  }

  /* --------------------------------------------------------------- the screen */

  /* The machine's screen is an xterm.js of its own, asked of core with addView so
     it shares the font, cursor and scrollback settings with the other three. It is
     made once and kept: a machine left running while you look at the other three
     keeps writing into it, and coming back shows what it printed while you were
     away. xterm.js does the rest of what a guest expects from a terminal (cursor
     addressing, scrolling regions, the alternate screen for vi and top, DEC line
     drawing, title changes, bracketed paste, and the answers to DA and DSR, which
     arrive through onData with the keys). */

  var REAL_THEME = { accent: "#5ad469" };

  var box = null;           /* the padded black box the view lives in */
  var view = null;          /* { xt, fit, ... } from core */
  var undimmer = null;

  function makeView(t) {
    box = document.createElement("div");
    box.className = "term-scroll term-vm";
    box.hidden = true;
    var inner = document.createElement("div");
    inner.className = "term-x";
    box.appendChild(inner);
    t.el.appendChild(box);
    view = t.addView(inner, { theme: REAL_THEME });
    view.owner = t;
    undimmer = Term.undimmer();
    var xt = view.xt;
    xt.attachCustomKeyEventHandler(keyFilter);
    xt.onData(function (d) { send(d); });
    xt.onTitleChange(function (s) { setTitle(s); });
    /* A serial line has no SIGWINCH, so a new size is typed at the next prompt. */
    xt.onResize(function () {
      clearTimeout(sizeTimer);
      sizeTimer = setTimeout(pushSize, 450);
    });
    xt.textarea.addEventListener("focus", onFocus);
    xt.textarea.addEventListener("blur", onBlur);
  }

  /* Bytes for the screen, faint taken out like everywhere else on the site. An
     escape cut off at the end of a chunk is held for the next one, and let go on
     its own if no next one comes. */
  var holdTimer = 0;
  function show(s) {
    if (!view) { return; }
    view.xt.write(undimmer.feed(s));
    clearTimeout(holdTimer);
    if (undimmer.hold) {
      holdTimer = setTimeout(function () { if (view) { view.xt.write(undimmer.flush()); } }, 60);
    }
  }

  function onAlt() {
    return !!view && view.xt.buffer.active.type === "alternate";
  }

  /* ------------------------------------------------------------------- keys */

  /* xterm.js turns keys into the bytes a terminal sends, application cursor mode
     included. Three things are kept back from it: Escape, which gives the
     keyboard back, the way it does on /os/ (a guest that wants a real Escape gets
     it from ctrl+[, which is what Escape has always been on a terminal); copying
     a selection; and the browser's own shortcuts, the same ones the other three
     leave alone. */
  function keyFilter(e) {
    if (e.type !== "keydown") { return true; }
    if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      release();
      return false;
    }
    if (e.metaKey) { return false; }
    if (e.ctrlKey && !e.altKey && (e.key === "c" || e.key === "C") && view && view.xt.hasSelection()) { return false; }
    if (e.ctrlKey && !e.altKey && e.key && "rtnwv+-0".indexOf(e.key.toLowerCase()) >= 0) { return false; }
    return true;
  }

  /* -------------------------------------------------------------- the driver */

  var term = null;          /* the Terminal this def is attached to, or null */
  var emu = null;
  var phase = "idle";       /* idle, fetching, booting, running, failed */
  var guestTitle = "";
  var panel = null;
  var bootAt = 0;
  var readyMs = 0;
  var firstByteMs = 0;
  var promptMs = 0;
  var quietTimer = 0;
  var lastOut = 0;
  var restored = false;
  var savedInfo = null;     /* the record in IndexedDB, or null when there is none */
  var decoder = null;
  var inQueue = [];
  var pumpFrame = 0;
  var v86Loading = null;

  function firstBoot() { return !window.V86; }

  function totalBytes() {
    return KERNEL.bytes + SHARED_BYTES + (firstBoot() ? SCRIPT_BYTES : 0);
  }

  function say(text) {
    show(text + "\r\n");
  }

  /* Plain words for a timestamp, because "saved 1757164800000" is not an answer
     and neither is a full date on something you left ten minutes ago. */
  function when(ms) {
    if (!ms) { return "earlier"; }
    var mins = Math.round((Date.now() - ms) / 60000);
    if (mins < 1) { return "a moment ago"; }
    if (mins < 60) { return mins + (mins === 1 ? " minute ago" : " minutes ago"); }
    var hrs = Math.round(mins / 60);
    if (hrs < 24) { return hrs + (hrs === 1 ? " hour ago" : " hours ago"); }
    var days = Math.round(hrs / 24);
    return days + (days === 1 ? " day ago" : " days ago");
  }

  function setTitle(t) {
    guestTitle = t || "";
    if (term) { term.emit("title", { title: t }); }
  }

  function titleNow() {
    if (phase === "running") { return guestTitle || "root@buildroot"; }
    if (phase === "fetching") { return "real linux, fetching"; }
    if (phase === "booting") { return "real linux, booting"; }
    if (phase === "failed") { return "real linux, did not start"; }
    return "real linux, not booted";
  }

  /* ---- the emulator itself ---- */

  function loadV86() {
    if (window.V86) { return Promise.resolve(); }
    if (v86Loading) { return v86Loading; }
    v86Loading = new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = V86_DIR + "libv86.js";
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error("libv86.js did not load from " + V86_DIR)); };
      document.head.appendChild(s);
    });
    return v86Loading;
  }

  /* One place where the manifest the pipeline writes is read, and one shape of
     entry looked for: a machine whose boot carries a bzimage. When it is there the
     kernel is served from this origin; when it is not the upstream copy stands in
     and the page says so rather than pretending the pin exists. */
  function findKernel() {
    return fetch(OS_ROOT + "manifest.json", { cache: "force-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (m) {
        if (!m || !m.machines) { return; }
        var pick = null;
        for (var i = 0; i < m.machines.length; i++) {
          var mc = m.machines[i], b = mc.boot || {};
          if (!b.bzimage || !b.bzimage.url) { continue; }
          /* any bzimage would boot to a serial console, but the one named for
             buildroot is the one this page was measured against, so it wins */
          if (/buildroot/i.test(mc.id) || !pick) { pick = mc; }
          if (/buildroot/i.test(mc.id)) { break; }
        }
        if (!pick) { return; }
        KERNEL = {
          url: /^([a-z]+:)?\/\//.test(pick.boot.bzimage.url) ? pick.boot.bzimage.url : OS_ROOT + pick.boot.bzimage.url,
          bytes: pick.boot.bzimage.size || pick.bytes || FALLBACK.bytes,
          cmdline: pick.boot.cmdline,
          memory: pick.boot.memory_size,
          pinned: true
        };
      })
      .catch(function () { /* no manifest is the same answer as no pin */ });
  }

  function pump() {
    pumpFrame = 0;
    if (!view) { inQueue = []; return; }
    if (!inQueue.length) { return; }
    var bytes = new Uint8Array(inQueue);
    inQueue = [];
    show(decoder.decode(bytes, { stream: true }));
  }

  /* Two honest numbers, taken off the wire rather than guessed: when the kernel
     said its first word, and when it stopped talking, which on a machine that boots
     to a shell is the prompt. Silence is the only signal there is on a serial line,
     so a quarter of a second of it after the log has started is the mark. */
  function queueByte(b) {
    var now = performance.now();
    lastOut = now;
    if (!firstByteMs && phase !== "idle") { firstByteMs = Math.round(now - bootAt); }
    clearTimeout(quietTimer);
    if (!promptMs) {
      quietTimer = setTimeout(function () {
        if (promptMs || phase !== "running") { return; }
        promptMs = Math.round(performance.now() - 250 - bootAt);
        /* kept, so the next visit quotes what this browser actually did rather than
           a figure taken on somebody else's machine */
        if (!restored) { try { localStorage.setItem(LAST_KEY, String(promptMs)); } catch (e) { /* private mode */ } }
      }, 250);
    }
    inQueue.push(b);
    /* rAF does not fire on a hidden tab, so a machine left printing behind a
       background tab would queue for ever; the timer is the floor under that. */
    if (!pumpFrame) {
      pumpFrame = document.hidden ? setTimeout(pump, 250) : requestAnimationFrame(pump);
    }
  }

  function send(s) {
    if (emu && phase === "running") { try { emu.serial0_send(s); } catch (e) { /* stopped */ } }
  }

  /* A serial console has no window size to report, so the guest believes it is on
     the 80 by 24 the kernel assumed until it is told otherwise. stty is how you tell
     it, and it is sent at the prompt rather than mid-command: the check is that the
     guest has been quiet for a moment and is not holding the alternate screen, which
     is as close to knowing as this side can get. */
  /* Is the guest sitting at a prompt? Silence alone is not the answer: less dumping
     the rest of a file pauses for longer than any timeout worth having, and the first
     version of this typed stty into the middle of a dmesg. So the row the cursor is on
     has to end in a shell's own sigil as well, which is what a prompt is. */
  function atPrompt() {
    if (!view || onAlt()) { return false; }
    var b = view.xt.buffer.active;
    var row = b.getLine(b.baseY + b.cursorY);
    if (!row) { return false; }
    return /[$#%>]\s$/.test(row.translateToString(false, 0, b.cursorX));
  }

  function tellSize() {
    if (!emu || phase !== "running" || !view || onAlt()) { return false; }
    /* not before the shell exists: bytes sent while the getty is still starting are
       read by nobody and the front of the line goes missing, which is how the first
       attempt at this arrived as "y rows 24 cols 137" */
    if (!promptMs) { return false; }
    if (performance.now() - lastOut < 400 || !atPrompt()) { return false; }
    /* the boot's first stty and a resize's can both be waiting for the same
       prompt; the second has nothing left to say */
    var want = view.xt.rows + "x" + view.xt.cols;
    if (want === sentSize) { return true; }
    sentSize = want;
    send("stty rows " + view.xt.rows + " cols " + view.xt.cols + "\n");
    return true;
  }

  var sizeTimer = 0;
  var sentSize = "";
  function pushSize() {
    if (!tellSize()) { sizeTimer = setTimeout(pushSize, 400); }
  }
  /* the view's own resize listener schedules the stty */
  function refit() {
    if (view) { view.fit(); }
  }

  function boot(stateBuffer) {
    tearDown();
    phase = "fetching";
    restored = !!stateBuffer;
    guestTitle = "";
    setTitle("");
    hidePanel();
    if (view) { show("\x1bc"); }
    bootAt = performance.now();
    sentSize = "";
    firstByteMs = 0;
    promptMs = 0;

    var seen = {};
    say("v86 " + size(SHARED_BYTES + (firstBoot() ? SCRIPT_BYTES : 0)) +
      ", linux " + size(KERNEL.bytes) + (KERNEL.pinned ? "" : " from i.copy.sh"));

    loadV86().then(function () {
      var opts = {
        wasm_path: V86_DIR + "v86.wasm",
        /* a pinned entry may carry its own figure, but never one below the floor:
           see MEMORY above for what happens underneath it */
        memory_size: Math.max(KERNEL.memory || 0, MEMORY),
        bios: { url: V86_DIR + "bios/seabios.bin" },
        vga_bios: { url: V86_DIR + "bios/vgabios.bin" },
        bzimage: { url: KERNEL.url, size: KERNEL.bytes, async: false },
        cmdline: KERNEL.cmdline || CMDLINE,
        filesystem: {},
        /* no screen_container, so v86 uses its own headless adapter and never
           builds a canvas: this page reads the serial port and nothing else.
           The keyboard and mouse adapters bind to window and would swallow keys
           the site needs, so both are off and every byte comes from here. */
        disable_keyboard: true,
        disable_mouse: true,
        autostart: !stateBuffer
      };

      var v;
      try { v = new V86(opts); }
      catch (e) { fail("The emulator would not start: " + (e.message || e)); return; }
      emu = v;

      var names = {};
      names[opts.wasm_path] = "the emulator";
      names[opts.bios.url] = "the BIOS";
      names[opts.vga_bios.url] = "the video BIOS";
      names[opts.bzimage.url] = "the kernel";

      v.add_listener("download-progress", function (e) {
        if (!e || !e.file_name || seen[e.file_name]) { return; }
        seen[e.file_name] = true;
        say("fetching " + (names[e.file_name] || "a file") + ", " + size(e.total || 0));
      });
      v.add_listener("download-error", function (e) {
        fail("A file did not download: " + ((e && e.file_name) || "unknown"));
      });
      v.add_listener("serial0-output-byte", queueByte);
      v.add_listener("emulator-loaded", function () {
        phase = "booting";
        setTitle("");
        if (stateBuffer) {
          say("restoring the machine saved " + when(savedInfo && savedInfo.at));
          v.restore_state(stateBuffer).then(function () {
            v.run();
            running();
            /* A restored machine is exactly where it was, which means it has
               already printed its prompt and will not print it again. One newline
               asks the shell for a fresh one, so the screen is not blank while a
               live machine sits behind it. */
            setTimeout(function () { send("\n"); }, 120);
          }, function (err) {
            fail("The saved machine would not restore: " + (err && err.message ? err.message : err));
          });
        } else {
          say("in memory, the CPU is running");
          running();
        }
      });
    }, function (e) { fail(e.message || String(e)); });
  }

  function lastBoot() {
    try {
      var v = parseInt(localStorage.getItem(LAST_KEY), 10);
      return v > 0 ? v : 0;
    } catch (e) { return 0; }
  }

  function running() {
    phase = "running";
    readyMs = Math.round(performance.now() - bootAt);
    setTitle("");
    /* The kernel assumed 80 by 24 and the window is whatever the reader made it. A
       serial line has no SIGWINCH, so the only way to say so is to type it, and it
       shows on the screen because that is what it is: one command, run once, at the
       first prompt. Anything cleverer would be a lie about what happened. */
    var tries = 0;
    (function again() {
      if (phase !== "running" || tries++ > 120) { return; }
      if (!tellSize()) { setTimeout(again, 300); }
    })();
  }

  function fail(msg) {
    phase = "failed";
    setTitle("");
    say(msg);
    showPanel();
  }

  function tearDown() {
    if (emu) {
      try { emu.destroy(); } catch (e) { /* already gone */ }
      emu = null;
    }
    phase = "idle";
    restored = false;
    inQueue = [];
  }

  /* ---- saving ---- */

  var saving = false;
  var lastSaveAt = 0;
  function saveMachine(why) {
    if (!emu || phase !== "running" || saving) { return Promise.resolve(false); }
    saving = true;
    return emu.save_state().then(function (buf) {
      return pack(buf).then(function (p) {
        return dbPut(SAVE_ID, {
          data: p.data, gz: p.gz, bytes: p.data.byteLength, raw: buf.byteLength,
          at: Date.now(), why: why || ""
        }).then(function () {
          lastSaveAt = Date.now();
          savedInfo = { bytes: p.data.byteLength, at: lastSaveAt };
          return true;
        });
      });
    }).catch(function () { return false; }).then(function (ok) {
      saving = false;
      return ok;
    });
  }

  /* ------------------------------------------------------------- the panel */

  /* What it costs, before it costs anything. The same shape as the pager: a black
     sheet over the window, so the window itself never changes size or moves. */
  function buildPanel() {
    var p = document.createElement("div");
    p.className = "term-real";
    p.innerHTML =
      '<div class="tr-box">' +
        '<h2 class="tr-h">A real Linux, in this window</h2>' +
        '<p class="tr-p" id="trCost"></p>' +
        '<p class="tr-p tr-dim" id="trNote"></p>' +
        '<div class="tr-acts">' +
          '<button class="btn btn-primary" id="trBoot" type="button">Boot it</button>' +
          '<button class="btn" id="trResume" type="button" hidden>Resume the saved machine</button>' +
          '<button class="btn" id="trForget" type="button" hidden>Forget it</button>' +
        '</div>' +
      "</div>";
    return p;
  }

  function showPanel() {
    if (!panel || !term) { return; }
    panel.hidden = false;
    var cost = panel.querySelector("#trCost");
    var note = panel.querySelector("#trNote");
    var resume = panel.querySelector("#trResume");
    var forget = panel.querySelector("#trForget");
    var boot = panel.querySelector("#trBoot");
    var was = lastBoot();
    cost.textContent = "Booting this fetches " + size(totalBytes()) + ", of which " +
      size(KERNEL.bytes) + " is the kernel itself. " +
      (was ? "It took " + (was / 1000).toFixed(1) + " seconds to reach a prompt here last time. "
           : "Unpacking it and reaching a prompt takes a few seconds on a desktop and longer on a phone. ") +
      "It is a real Linux 6.8 with busybox.";
    note.textContent = KERNEL.pinned
      ? "The machine runs in this tab and forgets itself when you close it, unless you save it."
      : "The kernel is not on this site yet, and upstream will not serve it to another origin, so there is nothing here to boot until tools/fetch-os.mjs pins it.";
    boot.disabled = !KERNEL.pinned;
    boot.textContent = !KERNEL.pinned ? "Not on this site yet"
      : phase === "failed" ? "Try again" : "Boot it";
    var have = !!savedInfo;
    resume.hidden = !have;
    forget.hidden = !have;
    if (have) {
      resume.textContent = "Resume the machine saved " + when(savedInfo.at) +
        ", " + size(savedInfo.bytes);
    }
  }

  function hidePanel() {
    if (panel) { panel.hidden = true; }
  }

  /* --------------------------------------------------------------- attaching */

  function take() {
    if (!term || !view) { return; }
    term.el.setAttribute("data-raw-keys", "");
    view.xt.focus();
  }

  function release() {
    if (!term) { return; }
    term.el.removeAttribute("data-raw-keys");
    if (view) { view.xt.blur(); }
  }

  /* While the machine has the keyboard, the site's own shortcuts stand aside. */
  function onFocus() { if (term) { term.el.setAttribute("data-raw-keys", ""); } }
  function onBlur() { if (term) { term.el.removeAttribute("data-raw-keys"); } }

  function onHide() {
    if (document.visibilityState === "hidden") { saveMachine("left the page"); }
  }

  function attach(t) {
    term = t;
    if (!decoder) { decoder = new TextDecoder("utf-8"); }
    if (!view || view.owner !== t) { makeView(t); }
    box.hidden = false;
    t.useView(view);

    panel = buildPanel();
    t.el.appendChild(panel);
    panel.querySelector("#trBoot").addEventListener("click", function () { boot(null); take(); });
    panel.querySelector("#trResume").addEventListener("click", function () { resumeSaved(); });
    panel.querySelector("#trForget").addEventListener("click", function () {
      dbDel(SAVE_ID).then(function () { savedInfo = null; showPanel(); });
    });

    document.addEventListener("visibilitychange", onHide);

    /* Raw mode on the shared screen, so the line editor stands down while the
       machine is up; every key goes to the machine's own view, not through here.
       Focus is left alone so landing on the page does not silently take the
       keyboard off the rest of the site. */
    t.raw(function () { return true; }, { ctrlC: false, focus: false });

    /* Where a machine is already running, switching back to it shows it as it is;
       otherwise the cost comes first and nothing is fetched until it is read. */
    if (phase === "running" || phase === "booting" || phase === "fetching") {
      hidePanel();
      return;
    }
    say("a real linux kernel, not started");
    showPanel();
    findKernel().then(function () {
      return dbGet(SAVE_ID);
    }).then(function (rec) {
      savedInfo = rec ? { bytes: rec.bytes, at: rec.at } : null;
      showPanel();
    }, function () { showPanel(); });
  }

  function resumeSaved() {
    hidePanel();
    take();
    dbGet(SAVE_ID).then(function (rec) {
      if (!rec) { showPanel(); return; }
      return unpack(rec).then(function (buf) { boot(buf); });
    }).catch(function (e) {
      fail("The saved machine could not be read: " + (e && e.message ? e.message : e));
    });
  }

  function detach(t) {
    /* The machine keeps running. Switching to ours and back is a setting, not a
       reboot, and a guest that was halfway through something is still halfway
       through it. What goes is the window and the claim on the keyboard. */
    if (view && document.activeElement === view.xt.textarea) { view.xt.blur(); }
    if (box) { box.hidden = true; }
    t.useView(null);
    if (panel && panel.parentNode) { panel.parentNode.removeChild(panel); }
    document.removeEventListener("visibilitychange", onHide);
    t.el.setAttribute("data-raw-keys", "");
    if (t.mode === "raw") { t.endRaw(); }
    /* Saving is 20 MB of compression, so flipping between the four systems does not
       do it every time; leaving the page does, and so does the button. */
    if (Date.now() - lastSaveAt > 30000) { saveMachine("switched away"); }
    panel = null;
    term = null;
  }

  /* ------------------------------------------------------------- registration */

  Term.register({
    id: "real",
    name: "Real Linux",
    theme: { accent: "#5ad469" },
    devices: false,
    env: { HOME: "/root", USER: "root", HOSTNAME: "buildroot", TERM: "linux" },
    title: function () { return titleNow(); },
    attach: attach,
    detach: detach,
    commands: {}
  });

  /* What the page needs to say about the machine, and the two things it can ask of
     it. Kept off Term itself: this is the page's business, not the engine's. */
  window.TermReal = {
    save: function () { return saveMachine("asked"); },
    forget: function () { return dbDel(SAVE_ID).then(function () { savedInfo = null; return true; }); },
    reboot: function () { boot(null); take(); },
    /* the font size control changes how many characters fit; core refits every
       view already, so this is only for a caller that wants it done now */
    refit: function () { refit(); },
    stop: function () { tearDown(); if (view) { show("\x1bc"); } showPanel(); },
    status: function () {
      return {
        phase: phase, restored: restored, ready: readyMs,
        firstByte: firstByteMs, prompt: promptMs,
        bytes: totalBytes(), kernel: KERNEL.bytes, pinned: KERNEL.pinned,
        saved: savedInfo, cols: view ? view.xt.cols : 0, rows: view ? view.xt.rows : 0,
        renderer: view ? view.renderer : ""
      };
    }
  };
})();
