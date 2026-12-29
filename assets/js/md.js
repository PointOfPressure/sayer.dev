/* The site's Markdown reader.

   One parser, two callers: the Markdown Editor tool, which previews what you
   type, and the repository view under /projects/, which renders a README. It
   used to live inside the editor page, and a second copy would have been the
   start of two of them.

   Everything is escaped before anything is rendered, so no tag written in the
   source ever reaches the document as a tag. That is not politeness in the
   repository view, it is the whole safety of the thing: a README is somebody
   else's text and it is put on this page.

   The subset: headings, paragraphs, emphasis, links, images, inline and
   fenced code, blockquotes, lists, rules and pipe tables. Options:

     images   false renders an image as its alt text rather than fetching it.
              A README's badges point at shields.io and its screenshots at
              paths this site does not serve, and nothing on this site fetches
              from anyone else's server while a page is being read.
     link     given a function, every link url passes through it, so a
              relative link in a README can be turned into a link into the
              file browser instead of a dead one.
     code     given a function, a fenced block's language and text pass
              through it and whatever comes back is the block's inner HTML,
              which is how the repository view highlights fenced code. */
(function (root) {
  "use strict";

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* javascript: and data: urls never survive; everything else is left as
     written, because a relative path is the common case in a README */
  function safeUrl(u) {
    var url = (u || "").trim();
    if (/^(https?:|mailto:|#|\.\.?\/|\/)/i.test(url)) { return url; }
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) { return url; }
    return "#";
  }

  function mkInline(o) {
    var mapLink = o.link || function (u) { return u; };
    var wantImages = o.images !== false;
    /* runs on already-escaped text, so no raw tag can ever survive to here */
    return function inline(s) {
      s = s.replace(/`([^`]+)`/g, function (m, c) { return "<code>" + c + "</code>"; });
      s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, function (m, alt, url) {
        if (!wantImages) {
          return '<span class="md-noimg">' + (alt || "image") + "</span>";
        }
        return '<img alt="' + alt + '" src="' + safeUrl(url) + '">';
      });
      s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, function (m, text, url) {
        var href = mapLink(safeUrl(url));
        if (href === null) { return text; }
        var out = /^(https?:|mailto:)/i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : "";
        return '<a href="' + href + '"' + out + ">" + text + "</a>";
      });
      s = s.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, function (m, a, b) { return "<strong>" + (a || b) + "</strong>"; });
      s = s.replace(/(^|[^\w])\*([^*]+)\*|(^|[^\w])_([^_]+)_/g, function (m, p1, a, p2, b) {
        return (p1 || p2 || "") + "<em>" + (a || b) + "</em>";
      });
      s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
      return s;
    };
  }

  function cells(line) {
    var t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    return t.split("|").map(function (c) { return c.trim(); });
  }
  var TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

  function render(src, opts) {
    var o = opts || {};
    var inline = mkInline(o);
    var fence = o.code || null;
    var lines = String(src == null ? "" : src).replace(/\r\n/g, "\n").split("\n");
    var html = [], i = 0;

    function para(buf) { if (buf.length) { html.push("<p>" + inline(esc(buf.join(" "))) + "</p>"); } }

    function align(rule) {
      return cells(rule).map(function (c) {
        return /^:.*:$/.test(c) ? "center" : /:$/.test(c) ? "right" : /^:/.test(c) ? "left" : "";
      });
    }
    function cell(tag, text, a) {
      return "<" + tag + (a ? ' style="text-align:' + a + '"' : "") + ">" +
             inline(esc(text)) + "</" + tag + ">";
    }

    while (i < lines.length) {
      var line = lines[i];

      if (/^\s*(```|~~~)/.test(line)) {
        var open = /^\s*(```|~~~)/.exec(line)[1];
        var lang = line.replace(/^\s*(```|~~~)\s*/, "").split(/\s+/)[0].toLowerCase();
        var code = [];
        i++;
        while (i < lines.length && lines[i].trim().indexOf(open) !== 0) { code.push(lines[i]); i++; }
        i++;
        var text = code.join("\n");
        var inner = fence ? fence(text, lang) : esc(text);
        html.push('<pre><code' + (lang ? ' class="lang-' + esc(lang) + '"' : "") + ">" + inner + "</code></pre>");
        continue;
      }

      var h = /^(#{1,6})\s+(.*)$/.exec(line);
      if (h) {
        var n = h[1].length;
        html.push("<h" + n + ">" + inline(esc(h[2].replace(/\s+#+\s*$/, ""))) + "</h" + n + ">");
        i++; continue;
      }

      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { html.push("<hr>"); i++; continue; }

      /* a table is a header row with a rule under it; anything less is a
         paragraph that happens to contain pipes */
      if (line.indexOf("|") >= 0 && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
        var a = align(lines[i + 1]);
        var head = cells(line);
        var rows = [];
        i += 2;
        while (i < lines.length && lines[i].indexOf("|") >= 0 && lines[i].trim() !== "") {
          rows.push(cells(lines[i])); i++;
        }
        html.push('<div class="md-table"><table><thead><tr>' +
          head.map(function (c, k) { return cell("th", c, a[k]); }).join("") +
          "</tr></thead><tbody>" +
          rows.map(function (r) {
            return "<tr>" + r.map(function (c, k) { return cell("td", c, a[k]); }).join("") + "</tr>";
          }).join("") + "</tbody></table></div>");
        continue;
      }

      if (/^>\s?/.test(line)) {
        var q = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) { q.push(lines[i].replace(/^>\s?/, "")); i++; }
        html.push("<blockquote>" + render(q.join("\n"), o) + "</blockquote>");
        continue;
      }

      if (/^\s*[-*+]\s+/.test(line)) {
        var ul = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) { ul.push(lines[i].replace(/^\s*[-*+]\s+/, "")); i++; }
        html.push("<ul>" + ul.map(function (t) {
          /* a task list is a list, with the box drawn rather than left as
             two brackets and a letter */
          var box = /^\[([ xX])\]\s+/.exec(t);
          if (box) {
            return '<li class="md-task">' +
              '<span class="md-box' + (box[1] === " " ? "" : " on") + '" aria-hidden="true"></span>' +
              inline(esc(t.slice(box[0].length))) + "</li>";
          }
          return "<li>" + inline(esc(t)) + "</li>";
        }).join("") + "</ul>");
        continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        var ol = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { ol.push(lines[i].replace(/^\s*\d+[.)]\s+/, "")); i++; }
        html.push("<ol>" + ol.map(function (t) { return "<li>" + inline(esc(t)) + "</li>"; }).join("") + "</ol>");
        continue;
      }

      if (line.trim() === "") { i++; continue; }

      var buf = [];
      while (i < lines.length && lines[i].trim() !== "" &&
             !/^(#{1,6}\s|\s*(```|~~~)|>|\s*[-*+]\s|\s*\d+[.)]\s|\s*(-{3,}|\*{3,}|_{3,})\s*$)/.test(lines[i])) {
        buf.push(lines[i]); i++;
      }
      para(buf);
    }
    return html.join("\n");
  }

  root.Markdown = { render: render, esc: esc, safeUrl: safeUrl };
})(typeof window !== "undefined" ? window : this);
