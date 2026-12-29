/* Site-drawn dropdowns.
   The closed <select> has been the site's own for a while (site.css strips
   the arrow and draws the chevron), but the list that opens is still the OS:
   a grey system menu on a desktop, the wheel picker on an iPhone, and CSS
   reaches neither. This swaps the popup for one of ours and leaves the select
   itself alone.

   The select stays in the DOM, visible, and is still the thing you see when
   the list is closed. The obvious build was a shell <button> with the real
   select hidden behind it, and it was rejected on the spot: 88 selects on 46
   pages are sized and shaped twenty different ways (inline widths, page
   rules keyed on a wrapper class, flex:1 in a control row, display:none until
   a mode is chosen) and every one of those would have had to be mirrored onto
   the shell, forever. Keeping the select as the closed control means width,
   disabled, required, hidden, page CSS, label association and a page writing
   select.value all keep working because nothing about them changed. The only
   thing taken away from the browser is the popup.

   How it is taken away. With a mouse, preventDefault on mousedown stops the
   native menu opening and the click that follows opens ours. On a touch
   screen a tap on a select opens the OS picker with no cancellable step in
   between that every phone honours, so under (hover: none) the select is
   made transparent to pointers in CSS and the tap lands on its parent; a
   document-level handler hit-tests upgraded selects by rectangle and opens
   ours. The native picker cannot open from a tap because the select never
   receives one. That tap is read from pointerdown and pointerup, not click:
   WebKit only synthesises a click from a touch on something it considers
   clickable, and a plain <div> holding a select is not, so a click handler
   at the document heard nothing (the sweep caught this on the iPhone
   profile). Labels are intercepted at the document too, because a label
   activating a select is a focus, and on iOS a focus is what opens the
   wheel.

   Value round-trip: picking an option sets selectedIndex on the real select
   and dispatches input then change, bubbling, so every page's existing
   listener fires unchanged. A page setting select.value programmatically
   needs no sync at all: the closed control is the select, it shows its own
   value. The open list is rebuilt from the select's options each time it
   opens, so options added after load, optgroups, disabled and hidden ones
   all come through without a rescan.

   One list element for the whole page, appended to <body> and positioned
   fixed. Not inside the select's parent: the panels on the tool pages use
   backdrop-filter, which makes a parent the containing block for fixed
   descendants and clips an absolutely positioned one at its edge. */
(function () {
  "use strict";

  var sels = [];        /* every upgraded select on the page */
  var open = null;      /* the select whose list is showing, or null */
  var list = null;      /* the one listbox element, made on first open */
  var items = [];       /* {el, opt, i} for the open list, enabled options only */
  var active = -1;      /* index into items */
  var buf = "", bufAt = 0;
  var down = null;      /* where the last pointer went down, for reading a tap */
  var tapAt = 0;        /* when a touch tap last toggled, so its click is ignored */
  var coarse = window.matchMedia && matchMedia("(hover: none)").matches;

  function fire(sel, type) { sel.dispatchEvent(new Event(type, { bubbles: true })); }
  function isTap(d, e) { return Math.abs(e.clientX - d.x) < 12 && Math.abs(e.clientY - d.y) < 12 && Date.now() - d.t < 600; }

  function ensureList() {
    if (list) { return list; }
    list = document.createElement("div");
    list.className = "ctl-list";
    list.id = "ctl-list";
    list.setAttribute("role", "listbox");
    list.hidden = true;
    /* the list is not focusable: focus stays on the select so Tab moves on
       from where it was, and a mousedown here must not steal it (which also
       stops a double click selecting the option text) */
    list.addEventListener("mousedown", function (e) { e.preventDefault(); });
    function pick(e) {
      var el = e.target.closest ? e.target.closest(".ctl-opt") : null;
      if (!el || el.getAttribute("aria-disabled") === "true") { return; }
      commit(parseInt(el.dataset.i, 10));
    }
    /* a finger picks on release, so a drag that scrolls the list is not a
       pick; a mouse picks on click as usual. The click a phone sends after
       the release is the same tap again and is dropped. */
    var ld = null;
    list.addEventListener("pointerdown", function (e) { ld = { x: e.clientX, y: e.clientY, t: Date.now() }; });
    list.addEventListener("pointerup", function (e) {
      if (e.pointerType === "mouse" || !ld || !isTap(ld, e)) { ld = null; return; }
      ld = null; tapAt = Date.now(); pick(e);
    });
    list.addEventListener("click", function (e) { if (Date.now() - tapAt > 700) { pick(e); } });
    /* hover highlight and keyboard highlight are the same class, so there is
       never a second row lit while the arrow keys are being used */
    list.addEventListener("pointermove", function (e) {
      if (e.pointerType !== "mouse") { return; }
      var el = e.target.closest ? e.target.closest(".ctl-opt") : null;
      if (el && el.getAttribute("aria-disabled") !== "true") { setActive(parseInt(el.dataset.i, 10), false); }
    });
    document.body.appendChild(list);
    return list;
  }

  function build(sel) {
    var l = ensureList();
    l.textContent = "";
    items = [];
    var n = 0;
    function addOpt(host, opt) {
      if (opt.hidden) { return; }
      var el = document.createElement("div");
      el.className = "ctl-opt";
      el.setAttribute("role", "option");
      el.id = "ctl-o" + n;
      /* the text in its own span so a long label can be cut with an
         ellipsis; a flex row will not truncate a bare text node */
      var tx = document.createElement("span");
      tx.className = "ctl-txt";
      tx.textContent = opt.label || opt.textContent;
      el.appendChild(tx);
      if (opt.disabled) { el.setAttribute("aria-disabled", "true"); }
      el.setAttribute("aria-selected", opt.selected ? "true" : "false");
      if (!opt.disabled) { el.dataset.i = String(items.length); items.push({ el: el, opt: opt }); }
      host.appendChild(el);
      n++;
    }
    var kids = sel.children;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k.tagName === "OPTGROUP") {
        var g = document.createElement("div");
        g.className = "ctl-grp";
        g.setAttribute("role", "group");
        var lab = document.createElement("div");
        lab.className = "ctl-grp-lab";
        lab.id = "ctl-g" + i;
        lab.textContent = k.label;
        g.setAttribute("aria-labelledby", lab.id);
        g.appendChild(lab);
        var os = k.children;
        for (var j = 0; j < os.length; j++) { addOpt(g, os[j]); }
        l.appendChild(g);
      } else if (k.tagName === "OPTION") { addOpt(l, k); }
    }
  }

  /* By hand rather than scrollIntoView: that walks every scrollable
     ancestor including the window, and on a fixed panel Chrome has been seen
     to nudge the document as well, which then fires the scroll listener that
     closes the list it was just opening. */
  function reveal(el, centre) {
    var top = el.offsetTop, h = el.offsetHeight, vh = list.clientHeight;
    if (centre) { list.scrollTop = top - (vh - h) / 2; return; }
    if (top < list.scrollTop) { list.scrollTop = top; }
    else if (top + h > list.scrollTop + vh) { list.scrollTop = top + h - vh; }
  }

  function setActive(i, scroll) {
    if (i < 0 || i >= items.length) { return; }
    if (active >= 0 && items[active]) { items[active].el.classList.remove("on"); }
    active = i;
    items[i].el.classList.add("on");
    if (open) { open.setAttribute("aria-activedescendant", items[i].el.id); }
    if (scroll !== false) { reveal(items[i].el, false); }
  }

  /* Below the field when it fits, above when there is more room there, and
     never past the side of the viewport: a 390px phone with a list hanging
     off the right edge is a horizontal scrollbar on the whole page. */
  function place(sel) {
    var r = sel.getBoundingClientRect();
    var vw = window.innerWidth, vh = window.innerHeight, gap = 6, pad = 8;
    list.style.maxHeight = "";
    list.style.maxWidth = (vw - pad * 2) + "px";
    list.style.minWidth = Math.min(r.width, vw - pad * 2) + "px";
    var w = list.offsetWidth, h = list.offsetHeight;
    var left = Math.min(Math.max(pad, r.left), vw - pad - w);
    var below = vh - r.bottom - gap - pad, above = r.top - gap - pad;
    var top;
    if (h <= below || below >= above) {
      h = Math.min(h, below);
      top = r.bottom + gap;
    } else {
      h = Math.min(h, above);
      top = r.top - gap - h;
    }
    list.style.maxHeight = h + "px";
    list.style.left = Math.max(pad, left) + "px";
    list.style.top = Math.max(pad, top) + "px";
  }

  function show(sel, focusIt) {
    if (open === sel) { return; }
    if (open) { hide(); }
    if (sel.disabled) { return; }
    build(sel);
    open = sel;
    buf = "";
    list.hidden = false;
    list.removeAttribute("aria-labelledby"); list.removeAttribute("aria-label");
    if (sel.getAttribute("aria-label")) { list.setAttribute("aria-label", sel.getAttribute("aria-label")); }
    else if (sel.id) { list.setAttribute("aria-labelledby", sel.id); }
    sel.setAttribute("aria-expanded", "true");
    sel.setAttribute("aria-controls", list.id);
    place(sel);
    /* the focused element on a phone is the one the keyboard is for, and a
       select has no keyboard; focusing it there is also what opens the OS
       picker on iOS, the thing this whole file exists to avoid */
    if (focusIt && !coarse) { sel.focus({ preventScroll: true }); }
    var cur = -1;
    for (var i = 0; i < items.length; i++) { if (items[i].opt.selected) { cur = i; break; } }
    active = -1;
    if (cur >= 0) { setActive(cur, false); reveal(items[cur].el, true); }
    else if (items.length) { setActive(0); }
  }

  function hide() {
    if (!open) { return; }
    open.setAttribute("aria-expanded", "false");
    open.removeAttribute("aria-controls");
    open.removeAttribute("aria-activedescendant");
    list.hidden = true;
    open = null;
    active = -1;
  }

  function commit(i) {
    var sel = open;
    if (!sel || !items[i]) { return; }
    var idx = items[i].opt.index;
    hide();
    if (sel.selectedIndex !== idx) {
      sel.selectedIndex = idx;
      fire(sel, "input");
      fire(sel, "change");
    }
  }

  function toggle(sel, focusIt) {
    if (open === sel) { hide(); } else { show(sel, focusIt); }
  }

  /* Which upgraded select a pointer event is really about: the select itself
     with a mouse, the label that names one, or under a touch pointer (where
     the select is transparent to pointers) whichever one the point is inside. */
  function selectFor(e) {
    var t = e.target;
    if (!t || t.nodeType !== 1) { return null; }
    if (t.tagName === "SELECT" && t.dataset.ctl) { return t; }
    var lab = t.closest("label");
    if (lab && lab.control && lab.control.dataset && lab.control.dataset.ctl) { return lab.control; }
    if (t.tagName === "SELECT" || t.closest("select")) { return null; }
    var x = e.clientX, y = e.clientY;
    for (var i = 0; i < sels.length; i++) {
      var s = sels[i];
      if (!s.isConnected || !t.contains(s) || !shown(s)) { continue; }
      var r = s.getBoundingClientRect();
      if (r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) { return s; }
    }
    return null;
  }

  /* A select inside a closed <details> still answers getBoundingClientRect
     with a box in Chrome (the content is laid out and skipped, not gone),
     and that box sits under whatever follows the details in the flow. The
     sweep found a tap on the footer opening a list for a control nobody
     could see. */
  function shown(s) {
    if (s.checkVisibility) { return s.checkVisibility({ visibilityProperty: true }); }
    return !s.closest("details:not([open])") && s.offsetParent !== null;
  }

  function step(d) {
    if (!items.length) { return; }
    var i = active < 0 ? (d > 0 ? 0 : items.length - 1) : active + d;
    setActive(Math.max(0, Math.min(items.length - 1, i)));
  }

  function typeahead(ch) {
    var now = Date.now();
    if (now - bufAt > 700) { buf = ""; }
    bufAt = now;
    buf += ch.toLowerCase();
    /* the same letter again walks the matches rather than looking for "ss" */
    var same = buf.length > 1 && buf.split("").every(function (c) { return c === buf[0]; });
    var q = same ? buf[0] : buf;
    var from = same || buf.length === 1 ? active + 1 : active;
    for (var k = 0; k < items.length; k++) {
      var i = (from + k + items.length) % items.length;
      if ((items[i].opt.label || items[i].opt.textContent).toLowerCase().indexOf(q) === 0) { setActive(i); return; }
    }
  }

  function onKey(e) {
    var sel = e.currentTarget;
    if (sel.disabled || e.ctrlKey || e.metaKey) { return; }
    var k = e.key, isOpen = open === sel;
    if (!isOpen) {
      if (k === "ArrowDown" || k === "ArrowUp" || k === "Enter" || k === " ") {
        e.preventDefault(); show(sel, true); return;
      }
      if (k.length === 1 && !e.altKey) {
        /* the native control would change the value straight away here;
           opening and lighting the match instead means nothing changes
           until Enter, which is how a menu is expected to behave */
        e.preventDefault(); show(sel, true); typeahead(k); return;
      }
      return;
    }
    switch (k) {
      case "ArrowDown": e.preventDefault(); step(1); break;
      case "ArrowUp": e.preventDefault(); step(-1); break;
      case "Home": e.preventDefault(); setActive(0); break;
      case "End": e.preventDefault(); setActive(items.length - 1); break;
      case "PageDown": e.preventDefault(); step(8); break;
      case "PageUp": e.preventDefault(); step(-8); break;
      case "Enter": case " ": e.preventDefault(); commit(active); break;
      /* stopped here as well: a game that pauses on Escape should not pause
         because a menu was dismissed */
      case "Escape": e.preventDefault(); e.stopPropagation(); hide(); break;
      case "Tab": hide(); break;   /* not prevented: focus moves on as it should */
      default:
        if (k.length === 1 && !e.altKey) { e.preventDefault(); typeahead(k); }
    }
  }

  function upgrade(sel) {
    if (sel.dataset.ctl || sel.multiple || sel.size > 1) { return; }
    sel.dataset.ctl = "1";
    sel.classList.add("ctl-sel");
    sel.setAttribute("aria-haspopup", "listbox");
    sel.setAttribute("aria-expanded", "false");
    sels.push(sel);
    sel.addEventListener("mousedown", function (e) {
      if (sel.disabled) { return; }
      /* this is the line that keeps the OS menu shut on a desktop; the
         browser also skips focusing on a prevented mousedown, so do that */
      e.preventDefault();
      if (!coarse) { sel.focus({ preventScroll: true }); }
    });
    sel.addEventListener("keydown", onKey);
    sel.addEventListener("blur", function () { if (open === sel) { hide(); } });
  }

  function scan(root) {
    var found = (root || document).querySelectorAll("select");
    for (var i = 0; i < found.length; i++) { upgrade(found[i]); }
  }

  function wire() {
    scan();
    /* selects made after load (cron-builder builds its pickers per field)
       come through here; a childList observer is the cheapest watch there is */
    if (window.MutationObserver) {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var added = muts[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var n = added[j];
            if (n.nodeType !== 1) { continue; }
            if (n.tagName === "SELECT") { upgrade(n); } else if (n.querySelector) { scan(n); }
          }
        }
        if (open && !open.isConnected) { hide(); }
      }).observe(document.body, { childList: true, subtree: true });
    }

    /* Outside press closes on pointerdown rather than click, so the thing
       tapped next gets its click with the list already gone. A press on the
       open select or its label is left for the release to toggle. */
    document.addEventListener("pointerdown", function (e) {
      if (list && list.contains(e.target)) { down = null; return; }
      var sel = selectFor(e);
      down = { x: e.clientX, y: e.clientY, t: Date.now(), sel: sel };
      if (open && sel !== open) { hide(); }
    }, true);
    document.addEventListener("pointercancel", function () { down = null; }, true);
    /* a touch toggles on release; a mouse waits for its click below */
    document.addEventListener("pointerup", function (e) {
      var d = down; down = null;
      if (!d || !d.sel || e.pointerType === "mouse" || !isTap(d, e)) { return; }
      if (selectFor(e) !== d.sel || d.sel.disabled) { return; }
      tapAt = Date.now();
      toggle(d.sel, false);
    }, true);
    /* Capture, so a page's own click handlers on a wrapping label or row
       still run afterwards and see the select in the state they expect. A
       label's click is always cancelled, even when the tap above has done
       the work, because it is the activation that would focus the select. */
    document.addEventListener("click", function (e) {
      if (list && list.contains(e.target)) { return; }
      var sel = selectFor(e);
      if (!sel) { return; }
      if (e.target !== sel) { e.preventDefault(); }
      if (sel.disabled || Date.now() - tapAt < 700) { return; }
      toggle(sel, e.target !== sel);
    }, true);
    document.addEventListener("scroll", function (e) {
      if (open && e.target !== list) { hide(); }
    }, true);
    window.addEventListener("resize", function () { hide(); });
    if (window.matchMedia) {
      matchMedia("(hover: none)").addEventListener("change", function (m) { coarse = m.matches; });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", wire);
  } else { wire(); }
  window.rescanControls = scan;
})();
