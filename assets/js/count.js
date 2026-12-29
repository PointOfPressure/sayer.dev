/* Tells /api/hit that a page was opened, and again if it was still open and
   being used half a minute later.

   Nothing identifying leaves the browser: the path, and which of the two
   events it is. No cookie is set, no storage is written, nothing is read back.
   sendBeacon is used so the second event survives the tab being closed, which
   is exactly when it tends to fire.

   Do Not Track is honoured. So is a page loaded under automation, since a
   crawler running scripts is not a visit. */
(function () {
  "use strict";
  if (navigator.doNotTrack === "1" || window.doNotTrack === "1" || navigator.webdriver) { return; }
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") { return; }

  var path = location.pathname;

  function send(kind) {
    var body = JSON.stringify({ p: path, k: kind });
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon("/api/hit", new Blob([body], { type: "application/json" }));
        return;
      }
    } catch (e) { /* fall through to fetch */ }
    fetch("/api/hit", { method: "POST", body: body, keepalive: true,
      headers: { "content-type": "application/json" } }).catch(function () {});
  }

  send("view");

  /* "stay" means the page was open for half a minute of real attention and
     someone touched it. A tab left in the background does not count, and
     neither does one nobody clicked. */
  var used = false, fired = false, visible = 0, last = Date.now();
  var mark = function () { used = true; };
  ["pointerdown", "keydown", "wheel", "touchstart"].forEach(function (e) {
    addEventListener(e, mark, { once: true, passive: true });
  });

  var tick = setInterval(function () {
    var now = Date.now();
    if (document.visibilityState === "visible") { visible += now - last; }
    last = now;
    if (!fired && used && visible >= 30000) {
      fired = true;
      clearInterval(tick);
      send("stay");
    }
  }, 2000);
})();
