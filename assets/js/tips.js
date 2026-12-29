/* Tooltips, the site's own.

   Anything with a title gets this instead of the browser's yellow-grey box:
   a near-black capsule above it (below it when there is no room above),
   after a pause the first time and straight away while the pointer moves
   between controls, gone the moment the pointer leaves, presses, or the
   page scrolls. The title is taken off the element while the pointer is on
   it, which is the only way to keep the browser's own from showing as well,
   and put back after. A control whose only name was its title keeps it as
   its label. Mouse only: on a touch screen a long press is not a hover. */
(function () {
  "use strict";
  if (!window.matchMedia || !matchMedia("(hover: hover) and (pointer: fine)").matches) { return; }
  var tip = null, owner = null, saved = "", showT = 0, hideT = 0, warmUntil = 0;

  function make() {
    tip = document.createElement("div");
    tip.className = "tip"; tip.setAttribute("role", "tooltip"); tip.hidden = true;
    document.body.appendChild(tip);
  }
  function place() {
    if (!owner) { return; }
    var r = owner.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    var x = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    var above = r.top - h - 10 >= 8;
    var y = above ? r.top - h - 10 : r.bottom + 10;
    tip.style.left = Math.round(x) + "px"; tip.style.top = Math.round(y) + "px";
    tip.classList.toggle("below", !above);
  }
  function restore() {
    if (owner && saved && !owner.hasAttribute("title")) { owner.setAttribute("title", saved); }
    owner = null; saved = "";
  }
  function hide(now) {
    clearTimeout(showT);
    if (!tip || tip.hidden) { restore(); return; }
    restore();
    warmUntil = performance.now() + 400;
    if (now) { tip.hidden = true; tip.classList.remove("out"); return; }
    tip.classList.add("out");
    clearTimeout(hideT);
    hideT = setTimeout(function () { tip.hidden = true; tip.classList.remove("out"); }, 120);
  }
  function show(el) {
    if (!tip) { make(); }
    var text = el.getAttribute("title");
    if (!text || !text.trim()) { return; }
    if (owner && owner !== el) { restore(); }
    owner = el; saved = text;
    el.removeAttribute("title");
    if (!el.getAttribute("aria-label") && !el.textContent.trim()) { el.setAttribute("aria-label", text); }
    clearTimeout(showT); clearTimeout(hideT);
    var delay = performance.now() < warmUntil || !tip.hidden ? 0 : 450;
    showT = setTimeout(function () {
      if (owner !== el) { return; }
      tip.textContent = text;
      tip.classList.remove("out"); tip.hidden = false;
      tip.style.animation = "none"; void tip.offsetWidth; tip.style.animation = "";
      place();
    }, delay);
  }
  document.addEventListener("pointerover", function (e) {
    if (e.pointerType !== "mouse") { return; }
    var el = e.target.closest ? e.target.closest("[title]") : null;
    if (el && el !== owner && !el.closest(".tip")) { show(el); }
  }, true);
  document.addEventListener("pointerout", function (e) {
    if (!owner) { return; }
    var to = e.relatedTarget;
    if (to && owner.contains(to)) { return; }
    if (e.target === owner || owner.contains(e.target)) { hide(false); }
  }, true);
  document.addEventListener("pointerdown", function () { hide(true); }, true);
  window.addEventListener("scroll", function () { hide(true); }, { passive: true, capture: true });
  window.addEventListener("blur", function () { hide(true); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { hide(true); } });
})();
