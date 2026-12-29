/* The menu, as one thing, so two skins can wear it.

   A page here offers the same shape of thing wherever it is running: some
   actions, some choices, a slider or two, and a few boxes it has grouped and
   given names. SayerOS reads that off the page in a window and drops it from
   one control beside the window's title. On the page's own address there is
   no title bar, but in fullscreen there is no room for the page's own rows
   either, and the same menu behind one small control is the right answer to
   both. So the reading, the model and the drawing all live here, and the
   shell and the game shell each put their own chrome round it.

     OsMenu.takenBoxes(stage, main)   which of the page's boxes are settings
     OsMenu.harvest(opt)              those boxes as groups of items
     OsMenu.shape(groups)             inline beside the title, or behind a caret
     OsMenu.menuItems(groups, extra)  the caret's menu, groups as submenus
     OsMenu.segHtml(items, opt)       the inline control
     OsMenu.popup(opt)                one dropdown: submenus to the side,
                                      arrows, enter and escape

   The model is small: button, toggle, select, range, number, text, pill.
   A group is a box the page already named. Nothing here keeps state between
   calls except the popup it is asked to open, and that closes. */
window.OsMenu = (function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function clean(t) { return String(t || "").replace(/\s+/g, " ").trim(); }
  function nameOf(t, n) {
    t = clean(t);
    n = n || 22;
    return t.length > n ? t.slice(0, n - 1).replace(/[\s,;:]+$/, "") + "…" : t;
  }
  /* a name for a menu row: the first sentence of it, and never a paragraph.
     Some of these labels are a sentence of description written for a screen
     reader, and the whole of it belongs in the title, not on the row. */
  function shortName(t) {
    t = clean(t);
    var dot = t.indexOf(". ");
    if (dot > 2 && dot < 40) { t = t.slice(0, dot); }
    return t.length > 34 ? t.slice(0, 33).replace(/[\s,;:]+$/, "") + "…" : t;
  }

  /* ---------- reading a page ----------

     The name a control goes under. The page's own label element first, then,
     for a button, the words on the button. The accessible name comes last,
     after both, because it is written for a screen reader and is often a
     sentence. A label with a control inside it belongs to that control and
     is never borrowed. */
  function hasControl(el) {
    return !!(el && el.querySelector && el.querySelector("button, select, input, textarea"));
  }
  function labelFor(el) {
    var t, doc = el.ownerDocument || document;
    if (el.id) {
      var ls = doc.getElementsByTagName("label");
      for (var i = 0; i < ls.length; i++) {
        if (ls[i].getAttribute("for") !== el.id) { continue; }
        var c0 = ls[i].cloneNode(true);
        var k0 = c0.querySelectorAll("input, select, textarea, output");
        for (var q0 = 0; q0 < k0.length; q0++) { k0[q0].remove(); }
        t = clean(c0.textContent);
        if (t) { return t; }
      }
    }
    var own = el.closest ? el.closest("label") : null;
    if (own) {
      var ch = own.children;
      for (var c2 = 0; c2 < ch.length; c2++) {
        if (/^(INPUT|SELECT|TEXTAREA|OUTPUT)$/.test(ch[c2].tagName)) { continue; }
        var ht = clean(ch[c2].textContent);
        if (ht) { return ht; }
      }
      var c = own.cloneNode(true);
      var kids = c.querySelectorAll("input, select, textarea, output");
      for (var k = 0; k < kids.length; k++) { kids[k].remove(); }
      var lt = clean(c.textContent);
      if (lt) { return lt; }
    }
    var kind = el.type ? String(el.type).toLowerCase() : "";
    if (el.tagName === "BUTTON" || kind === "button" || kind === "submit") {
      t = clean(el.textContent) || clean(el.value);
      if (t) { return t; }
    }
    /* the words just before the control name it, unless they are a caption
       running on: then the accessible name is shorter and truer, and the
       sibling before the caption is tried after that */
    var prev = el.previousElementSibling, pt = "";
    if (prev && /^(SPAN|B|I|LABEL|SMALL|EM|STRONG)$/.test(prev.tagName) && !hasControl(prev)) {
      pt = clean(prev.textContent);
      if (pt && pt.length <= 40) { return pt; }
    }
    t = clean(el.getAttribute && el.getAttribute("aria-label"));
    if (t) { return t; }
    if (prev && pt) {
      var pp = prev.previousElementSibling;
      if (pp && /^(SPAN|B|I|LABEL|SMALL|EM|STRONG)$/.test(pp.tagName) && !hasControl(pp)) {
        var ppt = clean(pp.textContent);
        if (ppt && ppt.length <= 40) { return ppt; }
      }
      return pt;
    }
    t = clean(el.getAttribute && el.getAttribute("title"));
    if (t) { return t; }
    return clean(el.name) || "";
  }

  /* A group is a panel with a name over it and more than one thing in it.
     The wrapper a page puts round a single slider to hold its label is not a
     group, it is a label. */
  function groupOf(el, main) {
    var n = el.parentNode;
    while (n && n !== main && n.nodeType === 1) {
      var many = n.querySelectorAll("button, select, input, textarea").length > 1;
      if (many && (n.tagName === "FIELDSET" || n.classList.contains("t-panel") ||
                   n.hasAttribute("data-group") || groupLabel(n))) { return n; }
      n = n.parentNode;
    }
    return null;
  }
  /* A group's name is whatever the page put at the top of it: a legend, a
     heading, or the first thing inside it that is words and not a control. */
  function groupLabel(box) {
    if (!box) { return ""; }
    var h = null;
    try { h = box.querySelector(":scope > legend, :scope > h2, :scope > h3, :scope > h4, :scope > .t-h"); } catch (e) {}
    if (h) { return clean(h.textContent); }
    var first = box.firstElementChild;
    if (first && /^(SPAN|B|STRONG|DIV|P|LABEL)$/.test(first.tagName) &&
        !first.querySelector("button, select, input, textarea")) {
      var t = clean(first.textContent);
      if (t && t.length <= 40) { return t; }
    }
    return "";
  }

  function iconOf(el) {
    var use = el.querySelector ? el.querySelector("use") : null;
    return use ? String(use.getAttribute("href") || "").replace("#ic-", "") : "";
  }

  /* ---------- which of the page's boxes are settings ----------

     The menu is the application's settings, so a box the page laid out that
     holds nothing but settings belongs in the menu and not on the page. A
     box that holds the application itself does not: the sequencer's step
     grid is a hundred buttons and it is the instrument, the code runner's
     editor is a textarea and it is the point. And a box that holds what the
     tool produced is not settings either: a result with a Copy beside it is
     the answer, and the answer stays on the page. */
  var SURFACE = "canvas, textarea, pre, table, video, iframe";
  var OUTPUT = 'output, [aria-live], .t-out, .t-copy, [class$="-out"], [class*="-out "], [class$="-result"]';
  var SKIP = "g-head page-head rail g-bar-slot nav-wrap jukebox";
  /* a button that copies or shares what the tool made is about the output,
     not about the tool, and goes wherever the output goes */
  var OUTBTN = /^(copy|copied|share|shared)\b/i;
  function outputButton(el) {
    var t = clean(el.textContent) || clean(el.getAttribute("aria-label")) || clean(el.title);
    return OUTBTN.test(t) || el.classList.contains("t-copy");
  }

  /* A grid of buttons with one or two characters on them is a keypad, and a
     keypad is the application: Wordle's keyboard, the sequencer's steps. A
     grid of buttons with words on them is a set of choices, which is
     settings. A button with a glyph on it is a control. */
  function keypadish(box) {
    var bs = box.querySelectorAll("button"), keys = 0, cells = 0;
    for (var i = 0; i < bs.length; i++) {
      var t = clean(bs[i].textContent);
      if (t.length >= 1 && t.length <= 2) { keys++; continue; }
      if (!t && !bs[i].querySelector("svg, img, .ic")) { cells++; }
    }
    if (bs.length >= 4 && keys * 2 >= bs.length) { return true; }
    return cells >= 8 && cells * 2 >= bs.length;
  }

  function qualifies(box, tool) {
    if (box.hasAttribute("data-os-keep") || box.closest("[data-os-keep]")) { return false; }
    if (box.hasAttribute("data-os-menu")) { return true; }
    /* a disclosure is the page's own way of saying this is put away until
       you ask; in a window the menu is where you ask */
    if (box.tagName === "DETAILS") { return true; }
    /* what the tool produced stays where the tool put it */
    if (box.querySelector(OUTPUT)) { return false; }
    var bs = box.querySelectorAll("button"), outs = 0;
    for (var i = 0; i < bs.length; i++) { if (outputButton(bs[i])) { outs++; } }
    if (bs.length && outs === bs.length) { return false; }
    /* On a page with no stage a field is what the tool is given, not how it
       is set: a converter with its number in a menu is a window with nothing
       in it. On a page with a stage a field in a panel of settings is a
       setting, the sorting page's seed, and goes in the menu as a row. */
    if (tool && box.querySelector('textarea, input[type="text"], input[type="number"], input[type="search"], input:not([type])')) {
      return false;
    }
    /* A list of options is an option on a page that has a stage, and the
       thing a tool is asked about on a page that has not. */
    if (tool && box.querySelector("select") && !groupLabel(box) && !box.closest("fieldset, .t-panel")) {
      return false;
    }
    if (box.querySelector(SURFACE)) { return false; }
    var ctl = box.querySelectorAll("button, select, input, textarea").length;
    if (!ctl) { return false; }
    if (tool) {
      /* a page with no stage has no other surface to give the window, so
         only a small row of controls is taken, never a wall of them */
      return bs.length <= 5 && ctl <= 8;
    }
    return !keypadish(box);
  }

  function takenBoxes(stage, main) {
    var tool = !stage;
    var out = [];
    (function walk(node, depth) {
      var kids = node.children;
      for (var i = 0; i < kids.length; i++) {
        var box = kids[i];
        if (box === stage || (stage && box.contains(stage))) { if (box !== stage) { walk(box, depth + 1); } continue; }
        var cls = " " + (box.className || "") + " ";
        if (box.tagName === "SCRIPT" || box.tagName === "STYLE") { continue; }
        if (SKIP.split(" ").some(function (k) { return cls.indexOf(" " + k + " ") >= 0; })) { continue; }
        if (box.hasAttribute("data-os-keep")) { continue; }
        if (box.classList.contains("g-controls") || box.classList.contains("g-keys")) { out.push(box); continue; }
        if (qualifies(box, tool)) { out.push(box); continue; }
        if (depth < 6 && box.children.length) { walk(box, depth + 1); }
      }
    })(main, 0);
    return out;
  }

  /* ---------- the boxes as a model ----------
     opt.main, opt.stage, opt.boxes (from takenBoxes), opt.bar (the game
     shell's own row, read too). Returns { groups, els, mute }: every item
     carries `i`, an index into els, so a press or a set finds its control. */
  function harvest(opt) {
    var main = opt.main, stage = opt.stage, bar = opt.bar;
    var els = [], groups = [], byBox = [], boxes = [], mute = null;
    function bucket(box, label) {
      for (var i = 0; i < boxes.length; i++) { if (boxes[i] === box) { return byBox[i]; } }
      var g = { label: label || "", items: [] };
      boxes.push(box); byBox.push(g); groups.push(g);
      return g;
    }
    var segs = [];
    function segOf(el) {
      var box = el.parentNode;
      var k = segs.indexOf(box);
      if (k < 0) { k = segs.length; segs.push(box); }
      return k;
    }
    function add(g, item, el) {
      item.i = els.length;
      item.seg = segOf(el);
      els.push(el);
      g.items.push(item);
    }
    function shown(el) { return !(el.hidden || el.disabled); }

    var loose = bucket(null, "");
    if (bar) {
      var kids = bar.querySelectorAll(".g-bar-l > *, .g-bar-r > *");
      for (var b = 0; b < kids.length; b++) {
        var el = kids[b];
        if (el.classList.contains("g-fs") || el.classList.contains("gm-open") ||
            el.classList.contains("gm-seg")) { continue; }
        var icon = iconOf(el), label = clean(el.textContent);
        if (!icon && !label) { continue; }
        if (el.classList.contains("g-mute")) {
          mute = { i: els.length, icon: icon,
                   title: el.getAttribute("title") || el.getAttribute("aria-label") || "Sound",
                   on: el.getAttribute("aria-pressed") === "true" };
          els.push(el);
          continue;
        }
        if (el.tagName !== "BUTTON") { continue; }
        add(loose, { kind: "button", icon: icon, label: label,
                     title: el.getAttribute("title") || el.getAttribute("aria-label") || "",
                     on: el.classList.contains("g-skip-on") || el.getAttribute("aria-pressed") === "true" }, el);
      }
    }
    var all = [];
    for (var bx = 0; bx < opt.boxes.length; bx++) {
      var box = opt.boxes[bx];
      if (box.tagName === "DETAILS") {
        var sum = box.querySelector("summary");
        if (sum) {
          /* without the chevron the page drew on its own summary */
          var sl = clean(sum.textContent).replace(/[\u25b6\u25b8\u25be\u25bc\u25bf\u2193\u2191\u02c5\u02c7]+$/, "").trim();
          add(loose, { kind: "button", icon: "", label: sl, title: sl, on: !!box.open }, sum);
        }
        continue;
      }
      var inside = box.querySelectorAll("button, select, input, textarea");
      for (var q2 = 0; q2 < inside.length; q2++) { all.push(inside[q2]); }
    }
    var seenRadio = {};
    for (var i = 0; i < all.length; i++) {
      var e = all[i];
      if (stage && stage.contains(e)) { continue; }
      if (bar && bar.contains(e)) { continue; }
      if (e.closest(".g-overlay, .nav-wrap, footer.shell, .rail, .jukebox, [data-jukebox]")) { continue; }
      if (!shown(e)) { continue; }
      var gb = groupOf(e, main);
      var g = gb ? bucket(gb, groupLabel(gb)) : loose;
      var full = labelFor(e);
      var lab = shortName(full);
      var t = e.type ? String(e.type).toLowerCase() : "";
      if (e.tagName === "BUTTON" || (e.tagName === "INPUT" && (t === "button" || t === "submit"))) {
        /* the copy beside a result rides at the end of the menu rather than
           among the settings, and only because its box was taken whole */
        /* lit means chosen, not important: a primary button is styled, not on */
        var item = { kind: "button", icon: iconOf(e), label: lab || clean(e.value), title: e.title || "",
                     on: e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-checked") === "true" ||
                         e.classList.contains("on") || e.classList.contains("active") || e.classList.contains("is-on"),
                     primary: e.classList.contains("btn-primary") };
        if (outputButton(e)) { item.after = true; }
        add(g, item, e);
      } else if (e.tagName === "SELECT") {
        var opts = [];
        for (var o = 0; o < e.options.length; o++) {
          opts.push({ v: e.options[o].value, t: clean(e.options[o].textContent) });
        }
        add(g, { kind: "select", label: lab || "Options", title: full, options: opts, value: e.value }, e);
      } else if (e.tagName === "TEXTAREA") {
        add(g, { kind: "text", label: lab || "Text", value: e.value }, e);
      } else if (t === "checkbox") {
        add(g, { kind: "toggle", label: lab, title: full, on: !!e.checked }, e);
      } else if (t === "radio") {
        if (seenRadio[e.name]) { continue; }
        seenRadio[e.name] = 1;
        var rs = main.querySelectorAll('input[type="radio"][name="' + e.name + '"]');
        var ropts = [], on = "";
        for (var r = 0; r < rs.length; r++) {
          ropts.push({ v: rs[r].value, t: labelFor(rs[r]) || rs[r].value });
          if (rs[r].checked) { on = rs[r].value; }
        }
        add(g, { kind: "select", label: lab || clean(e.name), options: ropts, value: on, radio: e.name }, e);
      } else if (t === "range") {
        add(g, { kind: "range", label: lab, title: full, value: e.value,
                 min: e.min === "" ? "0" : e.min, max: e.max === "" ? "100" : e.max,
                 step: e.step === "" ? "any" : e.step }, e);
      } else if (t === "number") {
        add(g, { kind: "number", label: lab, title: full, value: e.value, min: e.min, max: e.max, step: e.step }, e);
      } else if (t === "color") {
        add(g, { kind: "color", label: lab || "Colour", value: e.value }, e);
      } else if (t === "" || t === "text" || t === "search") {
        add(g, { kind: "text", label: lab || "Text", value: e.value }, e);
      }
    }
    var out = [];
    for (var q = 0; q < groups.length; q++) { if (groups[q].items.length) { out.push(groups[q]); } }
    return { groups: out, els: els, mute: mute };
  }

  /* ---------- inline, or behind the caret ----------
     One, two or three plain switches with no group round them may sit beside
     the title as one segmented control. Anything else, and anything that is
     not a plain button or a tick, goes behind the one caret. */
  function shape(groups) {
    var items = [], n = 0, ok = true;
    for (var g = 0; g < (groups || []).length; g++) {
      var grp = groups[g];
      for (var k = 0; k < grp.items.length; k++) {
        var it = grp.items[k];
        if (it.kind === "pill") { continue; }
        n++;
        if (grp.label || (it.kind !== "button" && it.kind !== "toggle") || it.after ||
            (!it.label && !it.icon)) { ok = false; }
        items.push(it);
      }
    }
    if (n && n <= 3 && ok) { return { inline: items, menu: [] }; }
    return { inline: [], menu: menuItems(groups) };
  }

  /* what the caret drops. Each box the page named is a submenu; a list of
     options is a submenu of them with the current one ticked; a row of
     buttons with one lit is a set of radio items; a tick box is a check item;
     a slider or a field is a row with the control in it; an action is a row.
     A rule between what came out of different boxes. */
  function menuItems(groups, extra) {
    var out = [], after = [];
    function convert(items) {
      var res = [], lastSeg = null;
      /* a seg with one of its buttons lit is a choice */
      var lit = {}, count = {};
      for (var a = 0; a < items.length; a++) {
        var x = items[a];
        if (x.kind !== "button") { continue; }
        count[x.seg] = (count[x.seg] || 0) + 1;
        if (x.on) { lit[x.seg] = (lit[x.seg] || 0) + 1; }
      }
      for (var k = 0; k < items.length; k++) {
        var it = items[k];
        if (it.kind === "pill") { continue; }
        if (it.after) { after.push(it); continue; }
        if (!it.label && !it.icon && it.kind === "button") { continue; }
        if (lastSeg !== null && it.seg !== lastSeg && res.length && res[res.length - 1].kind !== "sep") {
          res.push({ kind: "sep" });
        }
        lastSeg = it.seg;
        if (it.kind === "button" && count[it.seg] > 1 && lit[it.seg] === 1) {
          res.push({ kind: "radio", label: it.label || it.title, i: it.i, on: !!it.on, icon: it.icon });
        } else if (it.kind === "select") {
          res.push({ kind: "select", label: it.label, options: it.options, value: it.value, i: it.i });
        } else {
          res.push(it);
        }
      }
      while (res.length && res[res.length - 1].kind === "sep") { res.pop(); }
      return res;
    }
    var loose = [], named = [];
    for (var g = 0; g < (groups || []).length; g++) {
      var grp = groups[g];
      if (grp.label) { named.push({ kind: "group", label: grp.label, items: convert(grp.items) }); }
      else { loose = loose.concat(convert(grp.items)); }
    }
    /* what the page kept loose comes first, then its named boxes, each a
       submenu; a lone named box with nothing loose beside it opens flat */
    out = loose.slice();
    var real = named.filter(function (n) { return n.items.length; });
    if (real.length === 1 && !out.length) { out = [{ kind: "head", label: real[0].label }].concat(real[0].items); }
    else if (real.length) {
      if (out.length) { out.push({ kind: "sep" }); }
      out = out.concat(real);
    }
    if (extra && extra.length) {
      if (out.length) { out.push({ kind: "sep" }); }
      out = out.concat(extra);
    }
    if (after.length) {
      if (out.length) { out.push({ kind: "sep" }); }
      out = out.concat(after);
    }
    while (out.length && out[out.length - 1].kind === "sep") { out.pop(); }
    while (out.length && out[0].kind === "sep") { out.shift(); }
    return out;
  }

  /* ---------- drawing ---------- */
  function ic(opt, name, px) { return opt && opt.icon && name ? opt.icon(name, px || 14) : ""; }

  /* the inline control: one pill, its buttons side by side */
  function segHtml(items, opt) {
    if (!items || !items.length) { return ""; }
    return '<span class="os-seg' + (items.length > 1 ? " many" : "") + '">' +
      items.map(function (it) {
        return '<button class="os-cb' + (it.on ? " on" : "") + '" type="button" data-one="' + it.i + '"' +
          ' title="' + esc(it.title || it.label || "") + '"' +
          (it.label ? "" : ' aria-label="' + esc(it.title || "Control") + '"') +
          (it.kind === "toggle" ? ' aria-pressed="' + (it.on ? "true" : "false") + '"' : "") +
          ">" + ic(opt, it.icon) + (it.label ? "<b>" + esc(nameOf(it.label)) + "</b>" : "") + "</button>";
      }).join("") + "</span>";
  }

  function itemHtml(it, k) {
    var lab = esc(it.label || it.title || "");
    var at = ' data-k="' + k + '"';
    if (it.kind === "sep") { return '<hr class="os-psep">'; }
    if (it.kind === "head") { return '<div class="os-ph">' + lab + "</div>"; }
    if (it.kind === "button") {
      return '<button class="os-pi" type="button"' + at + ' data-p="' + it.i + '">' + lab + "</button>";
    }
    if (it.kind === "radio") {
      return '<button class="os-pi os-rad' + (it.on ? " tick" : "") + '" type="button"' + at +
             ' data-p="' + it.i + '" role="menuitemradio" aria-checked="' + (it.on ? "true" : "false") + '">' + lab + "</button>";
    }
    if (it.kind === "toggle") {
      return '<button class="os-pi os-chk' + (it.on ? " tick" : "") + '" type="button"' + at + ' data-g="' + it.i +
             '" role="menuitemcheckbox" aria-checked="' + (it.on ? "true" : "false") + '">' + lab + "</button>";
    }
    if (it.kind === "option") {
      return '<button class="os-pi os-rad' + (it.on ? " tick" : "") + '" type="button"' + at + ' data-o="' +
             esc(it.v) + '" data-i="' + it.i + '" role="menuitemradio" aria-checked="' + (it.on ? "true" : "false") + '">' + lab + "</button>";
    }
    if (it.kind === "select") {
      var cur = "";
      for (var o = 0; o < it.options.length; o++) { if (it.options[o].v === it.value) { cur = it.options[o].t; } }
      return '<button class="os-pi os-psub" type="button"' + at + ' data-s="' + it.i + '" aria-haspopup="true">' +
             lab + "<i>" + esc(nameOf(cur, 18)) + "</i></button>";
    }
    if (it.kind === "group") {
      return '<button class="os-pi os-psub" type="button"' + at + ' aria-haspopup="true">' + lab + "</button>";
    }
    if (it.kind === "range") {
      return '<div class="os-pr"' + at + '><span>' + lab + "</span>" +
        '<input type="range" data-r="' + it.i + '" min="' + esc(it.min) + '" max="' + esc(it.max) +
        '" step="' + esc(it.step) + '" value="' + esc(it.value) + '" aria-label="' + lab + '">' +
        "<b>" + esc(it.value) + "</b></div>";
    }
    if (it.kind === "number" || it.kind === "text") {
      return '<div class="os-pf"' + at + '><span>' + lab + "</span>" +
        '<input type="' + (it.kind === "number" ? "number" : "text") + '" data-f="' + it.i +
        '" value="' + esc(it.value) + '" aria-label="' + lab + '"' +
        (it.kind === "number" && it.min !== "" && it.min != null ? ' min="' + esc(it.min) + '"' : "") +
        (it.kind === "number" && it.max !== "" && it.max != null ? ' max="' + esc(it.max) + '"' : "") +
        (it.kind === "number" && it.step ? ' step="' + esc(it.step) + '"' : "") + "></div>";
    }
    if (it.kind === "color") {
      return '<div class="os-pf os-pc"' + at + '><span>' + lab + "</span>" +
        '<input type="color" data-f="' + it.i + '" value="' + esc(it.value) + '" aria-label="' + lab + '"></div>';
    }
    if (it.kind === "pill") {
      return '<div class="os-pt"' + at + '><span>' + lab + "</span><b>" + esc(it.value || "") + "</b></div>";
    }
    return '<div class="os-pt"' + at + '>' + lab + "</div>";
  }

  function popHtml(items) { return (items || []).map(itemHtml).join(""); }

  function subItems(it) {
    if (it.kind === "group") { return it.items; }
    return (it.options || []).map(function (o) {
      return { kind: "option", label: o.t, v: o.v, i: it.i, on: o.v === it.value };
    });
  }

  /* ---------- the popup ----------

     One dropdown under an anchor, in a positioned host. A row that opens
     does so to the side, on hover after a beat, on click, and on the right
     arrow; escape and the left arrow come back a level; up and down walk the
     rows and enter presses one. A press closes the menu; a tick or a slider
     does not, because the next thing you do is usually another one.

       opt.host      the positioned element the menus are appended to
       opt.anchor    what the main menu hangs under
       opt.items     the model, from menuItems
       opt.onPress(i)   a button or a radio row
       opt.onSet(i, v)  a tick, an option, a slider or a field
       opt.onClose()
       opt.itemAt(i)    the live item for an index, for refresh
       opt.align     "left" or "right", which edge lines up with the anchor
       opt.cls       a class on every level, for the skin

     Returns { close, refresh, el, open }. */
  function popup(opt) {
    var host = opt.host, levels = [], timers = [], closed = false;
    var doc = host.ownerDocument || document;
    var HOV = 140, LEAVE = 260;

    function hostBox() { return host.getBoundingClientRect(); }

    function levelEl(items, depth) {
      var el = doc.createElement("div");
      el.className = "os-pop" + (depth ? " os-sub" : "") + (opt.cls ? " " + opt.cls : "");
      el.setAttribute("role", "menu");
      el.tabIndex = -1;
      el.innerHTML = popHtml(items);
      el.__items = items;
      el.__depth = depth;
      el.__sel = -1;
      return el;
    }

    /* under the anchor for the first level, beside the row for the rest;
       never past the host's edge, and the whole thing flips when it must */
    function placeMain(el) {
      var h = hostBox(), a = opt.anchor.getBoundingClientRect(), r = el.getBoundingClientRect();
      var left = opt.align === "right" ? a.right - h.left - r.width : a.left - h.left;
      left = Math.max(6, Math.min(left, h.width - r.width - 6));
      var top = a.bottom - h.top + 4;
      if (top + r.height > h.height - 6) { top = Math.max(6, Math.min(top, h.height - r.height - 6)); }
      el.style.left = Math.round(left) + "px";
      el.style.top = Math.round(top) + "px";
    }
    function placeSub(el, row) {
      var h = hostBox(), a = row.getBoundingClientRect(), r = el.getBoundingClientRect();
      var left = a.right - h.left + 2;
      if (left + r.width > h.width - 6) { left = Math.max(6, a.left - h.left - r.width - 2); }
      var top = a.top - h.top - 6;
      top = Math.max(6, Math.min(top, h.height - r.height - 6));
      el.style.left = Math.round(left) + "px";
      el.style.top = Math.round(top) + "px";
    }

    function deepest() { return levels[levels.length - 1]; }
    function rows(el) { return Array.prototype.slice.call(el.querySelectorAll(".os-pi")); }
    function mark(el, k) {
      var rs = rows(el);
      el.__sel = k;
      for (var i = 0; i < rs.length; i++) { rs[i].classList.toggle("on", i === k); }
      if (rs[k]) { try { rs[k].scrollIntoView({ block: "nearest" }); } catch (e) {} }
    }
    function closeFrom(depth) {
      while (levels.length > depth) {
        var l = levels.pop();
        if (l.__row) { l.__row.classList.remove("open"); }
        l.remove();
      }
    }
    function open(depth, row, items) {
      closeFrom(depth);
      var el = levelEl(items, depth);
      el.__row = row;
      row.classList.add("open");
      host.appendChild(el);
      placeSub(el, row);
      levels.push(el);
      return el;
    }
    function itemOfRow(row) {
      var el = row.closest(".os-pop");
      if (!el || !el.__items) { return null; }
      var k = parseInt(row.getAttribute("data-k"), 10);
      return el.__items[k] || null;
    }
    function openRow(row, viaKeys) {
      var el = row.closest(".os-pop"), it = itemOfRow(row);
      if (!el || !it || (it.kind !== "group" && it.kind !== "select")) { return; }
      /* already open under this row: leave it */
      var next = levels[el.__depth + 1];
      if (next && next.__row === row) { if (viaKeys) { mark(next, 0); next.focus(); } return; }
      var sub = open(el.__depth + 1, row, subItems(it));
      if (viaKeys) { mark(sub, 0); sub.focus(); }
    }

    function act(row) {
      var it = itemOfRow(row);
      if (!it) { return; }
      if (row.hasAttribute("data-p")) {
        if (opt.onPress) { opt.onPress(parseInt(row.getAttribute("data-p"), 10), it); }
        close();
      } else if (row.hasAttribute("data-g")) {
        var on = !row.classList.contains("tick");
        row.classList.toggle("tick", on);
        row.setAttribute("aria-checked", on ? "true" : "false");
        if (opt.onSet) { opt.onSet(parseInt(row.getAttribute("data-g"), 10), on, it); }
      } else if (row.hasAttribute("data-o")) {
        if (opt.onSet) { opt.onSet(parseInt(row.getAttribute("data-i"), 10), row.getAttribute("data-o"), it); }
        close();
      } else if (row.classList.contains("os-psub")) {
        openRow(row, true);
      }
    }

    function onClick(e) {
      var row = e.target.closest(".os-pi");
      if (!row || !host.contains(row)) { return; }
      e.stopPropagation();
      act(row);
    }
    function onInput(e) {
      var t = e.target;
      if (!t.closest || !t.closest(".os-pop")) { return; }
      if (t.hasAttribute("data-r")) {
        if (t.nextElementSibling) { t.nextElementSibling.textContent = t.value; }
        if (opt.onSet) { opt.onSet(parseInt(t.getAttribute("data-r"), 10), t.value); }
      } else if (t.hasAttribute("data-f")) {
        if (opt.onSet) { opt.onSet(parseInt(t.getAttribute("data-f"), 10), t.value); }
      }
    }
    function clearTimers() { while (timers.length) { clearTimeout(timers.pop()); } }
    function onOver(e) {
      var row = e.target.closest(".os-pi");
      var lvl = e.target.closest(".os-pop");
      if (!lvl || levels.indexOf(lvl) < 0) { return; }
      clearTimers();
      if (row) {
        mark(lvl, rows(lvl).indexOf(row));
        if (row.classList.contains("os-psub")) {
          timers.push(setTimeout(function () { openRow(row, false); }, HOV));
          return;
        }
      }
      /* pointing at a plain row closes the branch that was open beside it,
         after a beat, so a diagonal move into the submenu is not punished */
      if (levels.length > lvl.__depth + 1) {
        timers.push(setTimeout(function () { closeFrom(lvl.__depth + 1); }, LEAVE));
      }
    }
    function onKey(e) {
      if (closed) { return; }
      var el = deepest();
      var rs = rows(el), k = e.key;
      if (k === "Escape") {
        e.preventDefault(); e.stopPropagation();
        if (levels.length > 1) { closeFrom(levels.length - 1); deepest().focus(); } else { close(); }
        return;
      }
      if (k === "ArrowDown" || k === "ArrowUp") {
        e.preventDefault(); e.stopPropagation();
        if (!rs.length) { return; }
        var n = rs.length, s = el.__sel;
        s = s < 0 ? (k === "ArrowDown" ? 0 : n - 1) : (s + (k === "ArrowDown" ? 1 : -1) + n) % n;
        mark(el, s);
        return;
      }
      if (k === "Home" || k === "End") {
        e.preventDefault(); e.stopPropagation();
        if (rs.length) { mark(el, k === "Home" ? 0 : rs.length - 1); }
        return;
      }
      if (k === "ArrowRight") {
        var cur = rs[el.__sel];
        if (cur && cur.classList.contains("os-psub")) { e.preventDefault(); e.stopPropagation(); openRow(cur, true); }
        return;
      }
      if (k === "ArrowLeft") {
        if (levels.length > 1) { e.preventDefault(); e.stopPropagation(); closeFrom(levels.length - 1); deepest().focus(); }
        return;
      }
      if (k === "Enter" || k === " ") {
        var a = e.target;
        if (a && a.tagName === "INPUT" && k === " ") { return; }
        if (rs[el.__sel]) { e.preventDefault(); e.stopPropagation(); act(rs[el.__sel]); }
        return;
      }
      if (k === "Tab") { e.preventDefault(); close(); }
    }
    function onDown(e) {
      if (e.target.closest && e.target.closest(".os-pop") && levels.indexOf(e.target.closest(".os-pop")) >= 0) { return; }
      if (opt.anchor.contains(e.target)) { return; }
      close();
    }

    function close() {
      if (closed) { return; }
      closed = true;
      clearTimers();
      closeFrom(0);
      doc.removeEventListener("click", onClick, true);
      doc.removeEventListener("input", onInput, true);
      doc.removeEventListener("pointerover", onOver, true);
      doc.removeEventListener("keydown", onKey, true);
      doc.removeEventListener("pointerdown", onDown, true);
      if (opt.onClose) { opt.onClose(); }
    }

    /* the page changed something under an open menu: the values move, the
       menu does not, because rebuilding it under the pointer loses a drag */
    function refresh() {
      if (closed || !opt.itemAt) { return; }
      for (var l = 0; l < levels.length; l++) {
        var el = levels[l], items = el.__items;
        for (var k = 0; k < items.length; k++) {
          var it = items[k];
          if (it.i === undefined) { continue; }
          var live = opt.itemAt(it.i);
          if (!live) { continue; }
          var node = el.querySelector('[data-k="' + k + '"]');
          if (!node) { continue; }
          if (it.kind === "toggle") {
            node.classList.toggle("tick", !!live.on); node.setAttribute("aria-checked", live.on ? "true" : "false");
          } else if (it.kind === "radio") {
            node.classList.toggle("tick", !!live.on); node.setAttribute("aria-checked", live.on ? "true" : "false");
          } else if (it.kind === "option") {
            var isOn = live.value === it.v;
            node.classList.toggle("tick", isOn); node.setAttribute("aria-checked", isOn ? "true" : "false");
          } else if (it.kind === "select") {
            var cur = "";
            for (var o = 0; o < live.options.length; o++) { if (live.options[o].v === live.value) { cur = live.options[o].t; } }
            var ci = node.querySelector("i");
            if (ci) { ci.textContent = nameOf(cur, 18); }
            it.value = live.value;
          } else if (it.kind === "range") {
            var inp = node.querySelector("input");
            if (inp && doc.activeElement !== inp) { inp.value = live.value; if (inp.nextElementSibling) { inp.nextElementSibling.textContent = live.value; } }
          } else if (it.kind === "number" || it.kind === "text" || it.kind === "color") {
            var f = node.querySelector("input");
            if (f && doc.activeElement !== f) { f.value = live.value; }
          } else if (it.kind === "pill") {
            var bb = node.querySelector("b");
            if (bb) { bb.textContent = live.value || ""; }
          }
        }
      }
    }

    var main = levelEl(opt.items, 0);
    host.appendChild(main);
    placeMain(main);
    levels.push(main);
    doc.addEventListener("click", onClick, true);
    doc.addEventListener("input", onInput, true);
    doc.addEventListener("pointerover", onOver, true);
    doc.addEventListener("keydown", onKey, true);
    doc.addEventListener("pointerdown", onDown, true);
    if (opt.focus !== false) { try { main.focus({ preventScroll: true }); } catch (e) { main.focus(); } }

    return { close: close, refresh: refresh, el: main,
             get open() { return !closed; },
             levels: function () { return levels.slice(); } };
  }

  return { takenBoxes: takenBoxes, harvest: harvest, qualifies: qualifies, keypadish: keypadish,
           labelFor: labelFor, groupOf: groupOf, groupLabel: groupLabel, shortName: shortName,
           shape: shape, menuItems: menuItems, subItems: subItems,
           segHtml: segHtml, popHtml: popHtml, itemHtml: itemHtml, popup: popup,
           nameOf: nameOf, esc: esc, clean: clean };
})();
