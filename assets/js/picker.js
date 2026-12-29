/* Custom colour picker.
   `<input type="color">` opens an OS-drawn dialog that cannot be styled at all,
   so every page using one broke the look. This upgrades each of them in place:
   the real input stays in the DOM as the value holder (hidden), and all the
   existing page code that reads `.value` or listens for `input` keeps working. */
(function () {
  "use strict";

  function hsvToRgb(h, s, v) {
    var i = Math.floor(h * 6), f = h * 6 - i;
    var p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    var r, g, b;
    switch (i % 6) {
      case 0: r = v; g = t; b = p; break;
      case 1: r = q; g = v; b = p; break;
      case 2: r = p; g = v; b = t; break;
      case 3: r = p; g = q; b = v; break;
      case 4: r = t; g = p; b = v; break;
      default: r = v; g = p; b = q;
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) {
      if (mx === r) { h = ((g - b) / d + (g < b ? 6 : 0)) / 6; }
      else if (mx === g) { h = ((b - r) / d + 2) / 6; }
      else { h = ((r - g) / d + 4) / 6; }
    }
    return [h, mx ? d / mx : 0, mx];
  }
  var hex = function (r, g, b) {
    return "#" + [r, g, b].map(function (v) {
      return ("0" + Math.max(0, Math.min(255, v | 0)).toString(16)).slice(-2);
    }).join("");
  };
  function parseHex(s) {
    s = String(s || "").trim().replace(/^#/, "");
    if (s.length === 3) { s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2]; }
    if (!/^[0-9a-f]{6}$/i.test(s)) { return null; }
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }

  function upgrade(input) {
    if (input.dataset.picked) { return; }
    input.dataset.picked = "1";

    var wrap = document.createElement("span");
    wrap.className = "cp";
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    input.classList.add("cp-native");
    if (!input.getAttribute("aria-label")) { input.setAttribute("aria-label", "Colour value"); }

    var btn = document.createElement("button");
    btn.type = "button"; btn.className = "cp-swatch";
    btn.setAttribute("aria-label", "Choose colour");
    wrap.appendChild(btn);

    var pop = document.createElement("div");
    pop.className = "cp-pop";
    pop.innerHTML =
      '<canvas class="cp-sv" width="200" height="140"></canvas>' +
      '<canvas class="cp-hue" width="200" height="12"></canvas>' +
      '<div class="cp-foot"><input class="cp-hex" spellcheck="false" maxlength="7" /></div>';
    wrap.appendChild(pop);

    var sv = pop.querySelector(".cp-sv"), hue = pop.querySelector(".cp-hue");
    var hexIn = pop.querySelector(".cp-hex");
    var svc = sv.getContext("2d"), hc = hue.getContext("2d");
    var h = 0, s = 1, v = 1;

    (function paintHue() {
      var g = hc.createLinearGradient(0, 0, hue.width, 0);
      for (var i = 0; i <= 6; i++) {
        g.addColorStop(i / 6, "hsl(" + (i * 60) + ",100%,50%)");
      }
      hc.fillStyle = g; hc.fillRect(0, 0, hue.width, hue.height);
    })();

    function paintSV() {
      var base = hsvToRgb(h, 1, 1);
      svc.fillStyle = hex(base[0], base[1], base[2]);
      svc.fillRect(0, 0, sv.width, sv.height);
      var gw = svc.createLinearGradient(0, 0, sv.width, 0);
      gw.addColorStop(0, "rgba(255,255,255,1)"); gw.addColorStop(1, "rgba(255,255,255,0)");
      svc.fillStyle = gw; svc.fillRect(0, 0, sv.width, sv.height);
      var gb = svc.createLinearGradient(0, 0, 0, sv.height);
      gb.addColorStop(0, "rgba(0,0,0,0)"); gb.addColorStop(1, "rgba(0,0,0,1)");
      svc.fillStyle = gb; svc.fillRect(0, 0, sv.width, sv.height);
      /* current-position ring */
      var x = s * sv.width, y = (1 - v) * sv.height;
      svc.strokeStyle = "#fff"; svc.lineWidth = 2;
      svc.beginPath(); svc.arc(x, y, 6, 0, Math.PI * 2); svc.stroke();
      svc.strokeStyle = "rgba(0,0,0,.5)"; svc.lineWidth = 1;
      svc.beginPath(); svc.arc(x, y, 7.5, 0, Math.PI * 2); svc.stroke();
    }

    function push(fire) {
      var c = hsvToRgb(h, s, v), hx = hex(c[0], c[1], c[2]);
      btn.style.background = hx;
      hexIn.value = hx;
      if (input.value !== hx) {
        input.value = hx;
        if (fire !== false) {
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }
      paintSV();
    }

    function pull() {
      var c = parseHex(input.value) || [0, 0, 0];
      var t = rgbToHsv(c[0], c[1], c[2]);
      h = t[0]; s = t[1]; v = t[2];
      push(false);
    }

    function drag(el, onMove) {
      function at(e) {
        var r = el.getBoundingClientRect();
        onMove(
          Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
          Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
        );
      }
      el.addEventListener("pointerdown", function (e) {
        el.setPointerCapture(e.pointerId); at(e); e.preventDefault();
      });
      el.addEventListener("pointermove", function (e) {
        if (el.hasPointerCapture && el.hasPointerCapture(e.pointerId)) { at(e); }
      });
    }
    drag(sv, function (x, y) { s = x; v = 1 - y; push(); });
    drag(hue, function (x) { h = x; push(); });

    hexIn.addEventListener("input", function () {
      var c = parseHex(hexIn.value);
      if (!c) { return; }
      var t = rgbToHsv(c[0], c[1], c[2]);
      h = t[0]; s = t[1]; v = t[2];
      push();
    });

    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      var open = wrap.classList.toggle("on");
      if (open) {
        document.querySelectorAll(".cp.on").forEach(function (o) {
          if (o !== wrap) { o.classList.remove("on"); }
        });
        pull();
      }
    });
    document.addEventListener("click", function (e) {
      if (!wrap.contains(e.target)) { wrap.classList.remove("on"); }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { wrap.classList.remove("on"); }
    });
    /* keep in step if the page sets the value programmatically */
    input.addEventListener("change", function () { if (!wrap.classList.contains("on")) { pull(); } });

    pull();
  }

  function scan() {
    document.querySelectorAll('input[type="color"]').forEach(upgrade);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scan);
  } else { scan(); }
  window.rescanPickers = scan;
})();
