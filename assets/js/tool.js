/* Shared tool helpers: copy-to-clipboard with feedback, and a debouncer.
   Small on purpose: tools differ too much to justify a framework. */
window.Tool = (function () {
  "use strict";
  function copy(btn, get) {
    btn.addEventListener("click", function () {
      var text = typeof get === "function" ? get() : get;
      var done = function () {
        var old = btn.textContent;
        btn.textContent = "Copied";
        setTimeout(function () { btn.textContent = old; }, 1100);
      };
      if (navigator.clipboard) { navigator.clipboard.writeText(text).then(done, done); }
      else {
        var ta = document.createElement("textarea");
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); } catch (e) {}
        ta.remove(); done();
      }
    });
  }
  function debounce(fn, ms) {
    var t; return function () {
      var a = arguments, self = this;
      clearTimeout(t); t = setTimeout(function () { fn.apply(self, a); }, ms || 120);
    };
  }
  function out(host, label) {
    var d = document.createElement("div");
    d.className = "t-out";
    d.innerHTML = '<span class="v"></span><button class="t-copy" type="button">Copy</button>';
    host.appendChild(d);
    var v = d.querySelector(".v"), b = d.querySelector(".t-copy");
    copy(b, function () { return v.textContent; });
    return function (text) { v.textContent = text; };
  }
  /* one symbol from the site's icon set, see assets/img/icons.svg */
  function icon(name, cls) {
    return '<svg class="ic' + (cls ? " " + cls : "") + '" aria-hidden="true" focusable="false">' +
           '<use href="#ic-' + name + '"></use></svg>';
  }
  return { copy: copy, debounce: debounce, out: out, icon: icon };
})();
