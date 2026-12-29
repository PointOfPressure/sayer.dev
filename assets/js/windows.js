/* /windows/: pick a desktop, put it in the frame, and get out of its way.

   Each build is a whole single page application with its own router, its
   own global stylesheet and its own reset. Two of those cannot share a
   document with this page and with each other, so each is served under its
   own path on this origin and put in the frame as a document. It is still
   this site serving every byte, which is the rule the page is built on, and
   it is the only arrangement in which a foreign application can live inside
   a page that looks like this one without the two fighting over the body
   element.

   The entry document is start.html rather than index.html: deploy.sh
   mirrors every fetched tree with --exclude=index.html, and rsync matches a
   bare pattern at every depth, so an index.html inside a build would never
   reach dist/. tools/fetch-windows.mjs renames it and says why.

   Nothing in here reaches into the frame. Same origin means it could, and
   the moment it did the page would own a bug in somebody else's desktop.
   The only conversation is the load event.

   The page is fullscreen only, the way /brine/ is. A desktop in a 16:10 box
   two thirds of the way down a page is a picture of a desktop: its taskbar
   is twenty pixels tall and its windows open at the size of a postcard. So
   there is a gate, nothing is fetched until fullscreen is entered, and the
   stage carries data-fullscreen-only, which is what os-frame.js reads to
   show its own stub with its own button when the page is opened as a
   window inside SayerOS. */
(function () {
  "use strict";

  var BUILDS = {
    "11": { name: "Windows 11", path: "/windows/11/start.html", note: "Boots to a lock screen. Click it, then sign in." },
    "xp": { name: "Windows XP", path: "/windows/xp/start.html", note: "A clean desktop. Everything opens from the icons or from start." }
  };
  var ORDER = ["11", "xp"];
  var KEY = "sayer:windows:build";

  var stage, frame, veil, gate, boot, gateNote, veilName, veilNote, tabs, go;
  var current = null;   /* what is in the frame */
  var picked = null;    /* what the gate will start */
  var started = false;
  var FS = null;

  function stored() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function remember(id) {
    try { localStorage.setItem(KEY, id); } catch (e) {}
  }

  /* The hash is the address of the choice, so /windows/#xp opens XP and a
     link to one build is a link somebody can send. It wins over what was
     picked last time, because it was written down on purpose. */
  function wanted() {
    var h = (location.hash || "").replace(/^#/, "");
    if (BUILDS[h]) { return h; }
    var s = stored();
    return BUILDS[s] ? s : ORDER[0];
  }

  /* Choosing is not starting. Before the gate is passed a tab only says
     which desktop the button will bring up; after it, it swaps the one that
     is running. */
  function pick(id, viaHash) {
    if (!BUILDS[id]) { return; }
    picked = id;
    tabs.forEach(function (t) {
      t.setAttribute("aria-selected", String(t.dataset.build === id));
    });
    remember(id);
    if (!viaHash) {
      try { history.replaceState(null, "", "#" + id); } catch (e) { location.hash = id; }
    }
    document.title = BUILDS[id].name + " \u00b7 sayer";
    if (started) { show(id); }
  }

  function show(id) {
    if (!BUILDS[id] || id === current) { return; }
    current = id;
    var b = BUILDS[id];

    gate.hidden = true;
    boot.hidden = false;
    veilName.textContent = b.name;
    veilNote.textContent = b.note;
    veil.dataset.off = "false";

    /* A fresh element rather than a new src: swapping src leaves the old
       application's history entries behind, and the back gesture then walks
       through a desktop that is no longer on screen. */
    var next = frame.cloneNode(false);
    next.addEventListener("load", function () { veil.dataset.off = "true"; });
    next.src = b.path;
    frame.parentNode.replaceChild(next, frame);
    frame = next;
  }

  /* Nothing is fetched until this runs. Shell.fullscreen falls back to a CSS
     mode that pins the stage over the viewport, so it succeeds on an iPhone
     and on anything that refuses the real thing; if both fail, say so in one
     line and let him in rather than leaving him at a door that will not
     open. Leaving fullscreen afterwards does not take the desktop away. */
  function begin() {
    if (started) { return; }
    started = true;
    show(picked);
  }

  function knock() {
    if (started) { return; }
    if (FS && FS.isOn()) { begin(); return; }
    if (FS) { try { FS.toggle(); } catch (e) {} }
    setTimeout(function () {
      if (started) { return; }
      if (FS && FS.isOn()) { begin(); return; }
      gateNote.textContent = "This browser will not go fullscreen. Turn everything else off yourself.";
      gateNote.className = "wn-gate-note warn";
      setTimeout(begin, 1800);
    }, 700);
  }

  /* The page's scripts are in the head with nothing deferring them, the
     way every page on this site loads them, so nothing here can look at
     the document until it is there. */
  function init() {
    stage = document.getElementById("stage");
    frame = document.getElementById("frame");
    veil = document.getElementById("veil");
    gate = document.getElementById("gate");
    boot = document.getElementById("boot");
    gateNote = document.getElementById("gateNote");
    veilName = document.getElementById("veilName");
    veilNote = document.getElementById("veilNote");
    go = document.getElementById("go");
    tabs = Array.prototype.slice.call(document.querySelectorAll(".wn-tab"));
    if (!stage || !frame || !go) { return; }
    /* os-frame.js reads the attribute off the stage; the root carries it as
       well, because that is where a page is expected to say it. */
    document.documentElement.setAttribute("data-fullscreen-only", "");

    tabs.forEach(function (t) {
      t.addEventListener("click", function () { pick(t.dataset.build, false); });
    });
    window.addEventListener("hashchange", function () {
      var h = (location.hash || "").replace(/^#/, "");
      if (BUILDS[h]) { pick(h, true); }
    });

    if (window.Shell) {
      FS = Shell.fullscreen(stage, {
        onChange: function (isOn) { if (isOn) { begin(); } }
      });
      go.innerHTML = Shell.icon("fullscreen") + "<span>Fullscreen</span>";
    }
    go.addEventListener("click", knock);

    /* The two numbers under the heading are measured, not written:
       windows/manifest.json is produced by the fetch and says what actually
       shipped, so a build that grows says so here without anybody editing a
       page. It is on this origin like everything else. */
    var stats = document.getElementById("stats");
    if (stats && window.Shell) {
      var setFiles = Shell.stat(stats, "Files served");
      var setSize = Shell.stat(stats, "Megabytes");
      fetch("/windows/manifest.json").then(function (r) {
        return r.ok ? r.json() : null;
      }).then(function (m) {
        if (!m) { return; }
        setFiles(String(m.files));
        setSize((m.bytes / 1048576).toFixed(1));
      }).catch(function () {});
    }

    pick(wanted(), false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
