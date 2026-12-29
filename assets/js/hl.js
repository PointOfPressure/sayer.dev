/* The site's syntax highlighter.

   Written here rather than pulled in, for the same reason as everything else
   on this site: a highlighting library is 200 kB to make somebody else's Rust
   the right colour, and nothing here loads from another server anyway. This
   is 300 lines and it covers what the repositories under /projects/ are
   actually written in, which is the only claim it makes. A language it does
   not know comes back as plain text, correctly escaped, rather than wrong.

   Known: Rust, Java, C#, C, C++, JavaScript, TypeScript, Python, Go, Ruby,
   PHP, Kotlin, Swift, Shell, PowerShell, SQL, JSON, YAML, TOML, INI, CSS,
   HTML, XML, SVG, Markdown, diff.

   Six token classes reach the page, and they are named for what the reader
   sees rather than for a grammar:

     hl-c  comment      hl-s  string      hl-n  number
     hl-k  keyword      hl-t  type        hl-m  meta

   Every one of them is a shade of the site's own two greys and one blue.
   Code that is eight colours is a Christmas tree, and this site is black,
   white and one blue everywhere else.

     Hl.of(path)            the language id for a file name, or ""
     Hl.render(text, lang)  escaped HTML with the spans in it
     Hl.label(lang)         what to call it on the page */
(function (root) {
  "use strict";

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  var set = function (words) {
    var o = Object.create(null);
    words.split(" ").forEach(function (w) { if (w) { o[w] = 1; } });
    return o;
  };

  var C_KW = "if else for while do switch case default break continue return goto sizeof " +
    "struct union enum typedef static const volatile extern register inline";
  var C_TY = "void char short int long float double signed unsigned bool size_t";

  /* line comment openers, block comment pairs, string delimiters, keywords,
     types, and whether a backslash escapes inside a string */
  var SPEC = {
    rust: {
      line: ["//"], block: [["/*", "*/"]], str: ['"'], chr: true,
      kw: set("as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while yield union"),
      ty: set("bool char f32 f64 i8 i16 i32 i64 i128 isize str u8 u16 u32 u64 u128 usize String Vec Option Result Box Rc Arc HashMap HashSet Some None Ok Err true false"),
      meta: /^#!?\[[^\]]*\]/, macro: true
    },
    java: {
      line: ["//"], block: [["/*", "*/"]], str: ['"'], chr: true,
      kw: set("abstract assert break case catch class continue default do else enum extends final finally for if implements import instanceof interface native new package private protected public return static strictfp super switch synchronized this throw throws transient try volatile while var record sealed permits yield"),
      ty: set("boolean byte char double float int long short void String Object List Map Set Integer Double Boolean Long Optional true false null"),
      meta: /^@[A-Za-z_$][\w$]*/
    },
    csharp: {
      line: ["//"], block: [["/*", "*/"]], str: ['"'], chr: true,
      kw: set("abstract as base break case catch checked class const continue default delegate do else enum event explicit extern finally fixed for foreach goto if implicit in interface internal is lock namespace new operator out override params private protected public readonly ref return sealed sizeof stackalloc static struct switch this throw try typeof unchecked unsafe using virtual volatile while async await get set value partial record var when yield nameof"),
      ty: set("bool byte char decimal double float int long object sbyte short string uint ulong ushort void dynamic Task List Dictionary true false null"),
      meta: /^#\s*(if|else|elif|endif|region|endregion|define|pragma|nullable)\b.*/
    },
    c: { line: ["//"], block: [["/*", "*/"]], str: ['"'], chr: true,
         kw: set(C_KW), ty: set(C_TY), meta: /^#\s*\w+.*/ },
    cpp: {
      line: ["//"], block: [["/*", "*/"]], str: ['"'], chr: true,
      kw: set(C_KW + " class namespace template typename using public private protected virtual override final new delete this try catch throw operator constexpr noexcept auto nullptr friend explicit mutable"),
      ty: set(C_TY + " string vector map set shared_ptr unique_ptr uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t true false"),
      meta: /^#\s*\w+.*/
    },
    js: {
      line: ["//"], block: [["/*", "*/"]], str: ['"', "'", "`"],
      kw: set("async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield"),
      ty: set("Array Boolean Date Error Function JSON Map Math Number Object Promise RegExp Set String Symbol WeakMap console document window globalThis undefined null true false NaN Infinity")
    },
    ts: {
      line: ["//"], block: [["/*", "*/"]], str: ['"', "'", "`"],
      kw: set("abstract as async await break case catch class const continue declare default delete do else enum export extends finally for from function get if implements import in instanceof interface is keyof let namespace new of private protected public readonly return satisfies set static super switch this throw try type typeof var void while yield"),
      ty: set("any boolean never number object string symbol undefined unknown void Array Promise Record Partial Readonly Map Set null true false")
    },
    python: {
      line: ["#"], str: ['"""', "'''", '"', "'"],
      kw: set("and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case"),
      ty: set("bool bytes dict float frozenset int list object set str tuple type None True False self cls print len range enumerate zip open isinstance super Exception"),
      meta: /^@[A-Za-z_][\w.]*/
    },
    go: {
      line: ["//"], block: [["/*", "*/"]], str: ['"', "`"], chr: true,
      kw: set("break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var"),
      ty: set("bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr any nil true false make new len cap append copy delete panic recover")
    },
    ruby: {
      line: ["#"], str: ['"', "'"],
      kw: set("alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield require require_relative attr_accessor attr_reader"),
      ty: set("Array Hash String Symbol Integer Float Proc Struct Module Class Exception")
    },
    php: {
      line: ["//", "#"], block: [["/*", "*/"]], str: ['"', "'"],
      kw: set("abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield"),
      ty: set("bool int float string array object void mixed null true false self parent")
    },
    kotlin: {
      line: ["//"], block: [["/*", "*/"]], str: ['"""', '"'], chr: true,
      kw: set("as break by catch class companion const continue crossinline data do else enum external final finally for fun get if import in infix init inline interface internal is lateinit noinline object open operator out override package private protected public reified return sealed set super suspend tailrec this throw try typealias val var vararg when where while"),
      ty: set("Any Array Boolean Byte Char Double Float Int List Long Map Nothing Set Short String Unit null true false")
    },
    swift: {
      line: ["//"], block: [["/*", "*/"]], str: ['"'],
      kw: set("associatedtype break case catch class continue default defer deinit do else enum extension fallthrough fileprivate final for func guard if import in init inout internal is let mutating open operator private protocol public repeat rethrows return self static struct subscript super switch throw throws try typealias var where while async await"),
      ty: set("Any Array Bool Character Data Dictionary Double Error Float Int Optional Set String UInt Void nil true false")
    },
    shell: {
      line: ["#"], str: ['"', "'"],
      kw: set("if then elif else fi for while until do done case esac function in select time return break continue local export readonly declare shift trap set unset source eval exec"),
      ty: set("echo printf cd ls cp mv rm mkdir rmdir cat grep sed awk find sort uniq head tail wc chmod chown ln test true false exit read pwd tr xargs curl git")
    },
    powershell: {
      line: ["#"], block: [["<#", "#>"]], str: ['"', "'"],
      kw: set("begin break catch class continue data define do dynamicparam else elseif end enum exit filter finally for foreach from function hidden if in param process return switch throw trap try until using var while"),
      ty: set("Get-ChildItem Get-Content Set-Content Write-Host Write-Output Where-Object ForEach-Object Select-Object New-Item Remove-Item Test-Path Join-Path true false null")
    },
    sql: {
      line: ["--"], block: [["/*", "*/"]], str: ["'", '"'], nocase: true,
      kw: set("select from where insert into values update set delete create table drop alter add column primary key foreign references index view join inner left right outer full on group by order having limit offset union all distinct as and or not null is in between like exists case when then else end begin commit rollback transaction with returning"),
      ty: set("int integer bigint smallint serial text varchar char boolean date timestamp time numeric decimal real double float json jsonb uuid blob")
    },
    json: { str: ['"'], kw: set("true false null"), json: true },
    yaml: { line: ["#"], str: ['"', "'"], yaml: true },
    toml: { line: ["#"], str: ['"""', "'''", '"', "'"], toml: true },
    ini: { line: ["#", ";"], str: ['"', "'"], toml: true },
    diff: { diff: true },
    plain: {}
  };
  SPEC.ini.toml = true;

  var BY_EXT = {
    rs: "rust", java: "java", cs: "csharp", c: "c", h: "c",
    cpp: "cpp", cxx: "cpp", cc: "cpp", hpp: "cpp", hh: "cpp",
    js: "js", mjs: "js", cjs: "js", jsx: "js",
    ts: "ts", tsx: "ts", py: "python", pyi: "python", go: "go",
    rb: "ruby", php: "php", kt: "kotlin", kts: "kotlin", swift: "swift",
    sh: "shell", bash: "shell", zsh: "shell", ksh: "shell", ps1: "powershell",
    sql: "sql", json: "json", jsonc: "json", yml: "yaml", yaml: "yaml",
    toml: "toml", ini: "ini", cfg: "ini", conf: "ini", desktop: "ini",
    css: "css", scss: "css", sass: "css", less: "css",
    html: "html", htm: "html", xml: "html", svg: "html", xhtml: "html",
    csproj: "html", vue: "html", md: "markdown", markdown: "markdown",
    patch: "diff", diff: "diff", lock: "toml", txt: "plain"
  };
  /* whole names, for the files that carry no extension at all */
  var BY_NAME = {
    "makefile": "shell", "dockerfile": "shell", "license": "plain",
    "readme": "markdown", "cargo.lock": "toml", "gemfile": "ruby",
    ".gitignore": "shell", ".gitattributes": "shell", ".editorconfig": "ini"
  };
  var LABEL = {
    rust: "Rust", java: "Java", csharp: "C#", c: "C", cpp: "C++",
    js: "JavaScript", ts: "TypeScript", python: "Python", go: "Go",
    ruby: "Ruby", php: "PHP", kotlin: "Kotlin", swift: "Swift",
    shell: "Shell", powershell: "PowerShell", sql: "SQL", json: "JSON",
    yaml: "YAML", toml: "TOML", ini: "INI", css: "CSS", html: "HTML",
    markdown: "Markdown", diff: "Diff", plain: "Text"
  };

  function of(path) {
    var name = String(path || "").split("/").pop().toLowerCase();
    if (BY_NAME[name]) { return BY_NAME[name]; }
    var m = /\.([a-z0-9_+-]+)$/.exec(name);
    if (m && BY_EXT[m[1]]) { return BY_EXT[m[1]]; }
    if (/^readme/.test(name)) { return "markdown"; }
    return "";
  }
  function label(lang) { return LABEL[lang] || ""; }

  var SPAN = function (cls, text) { return '<span class="hl-' + cls + '">' + esc(text) + "</span>"; };

  /* ---------- the general scanner ----------
     One pass, left to right, longest opener wins. Everything that is not a
     comment, a string, a number or a word comes out as escaped text. */
  function scan(src, s) {
    var out = "", i = 0, n = src.length, plain = "";
    var flush = function () { if (plain) { out += esc(plain); plain = ""; } };
    var at = function (t) { return src.substr(i, t.length) === t; };

    while (i < n) {
      var ch = src.charAt(i), k, t, done = false;

      /* meta: a preprocessor line, an attribute, an annotation, a decorator */
      if (s.meta && (i === 0 || src.charAt(i - 1) === "\n" || /^[@#]/.test(ch))) {
        var rest = src.slice(i);
        var mm = s.meta.exec(rest);
        if (mm && mm.index === 0) {
          flush(); out += SPAN("m", mm[0]); i += mm[0].length; continue;
        }
      }

      if (s.line) {
        for (k = 0; k < s.line.length; k++) {
          if (at(s.line[k])) {
            var eol = src.indexOf("\n", i);
            if (eol < 0) { eol = n; }
            flush(); out += SPAN("c", src.slice(i, eol)); i = eol; done = true; break;
          }
        }
        if (done) { continue; }
      }

      if (s.block) {
        for (k = 0; k < s.block.length; k++) {
          if (at(s.block[k][0])) {
            var close = src.indexOf(s.block[k][1], i + s.block[k][0].length);
            var end = close < 0 ? n : close + s.block[k][1].length;
            flush(); out += SPAN("c", src.slice(i, end)); i = end; done = true; break;
          }
        }
        if (done) { continue; }
      }

      if (s.str) {
        for (k = 0; k < s.str.length; k++) {
          t = s.str[k];
          if (!at(t)) { continue; }
          var j = i + t.length;
          while (j < n) {
            if (src.charAt(j) === "\\" && t.length === 1) { j += 2; continue; }
            if (src.substr(j, t.length) === t) { j += t.length; break; }
            /* a single quoted string never crosses a line, so an apostrophe
               in a comment-free line of prose cannot swallow the file */
            if (t.length === 1 && src.charAt(j) === "\n") { break; }
            j++;
          }
          flush(); out += SPAN("s", src.slice(i, Math.min(j, n))); i = Math.min(j, n);
          done = true; break;
        }
        if (done) { continue; }
      }

      /* a character literal, where the language has one. Rust's lifetimes
         are written the same way and are not strings, so 'a followed by
         anything but a closing quote is left alone. */
      if (s.chr && ch === "'") {
        var cm = /^'(\\.|[^'\\])'/.exec(src.slice(i));
        if (cm) { flush(); out += SPAN("s", cm[0]); i += cm[0].length; continue; }
      }

      if (ch >= "0" && ch <= "9" && !/[\w.]/.test(src.charAt(i - 1) || "")) {
        var nm = /^(0[xXbBoO][0-9a-fA-F_]+|\d[\d_]*(\.\d[\d_]*)?([eE][+-]?\d+)?)[a-zA-Z_]*/.exec(src.slice(i));
        if (nm) { flush(); out += SPAN("n", nm[0]); i += nm[0].length; continue; }
      }

      if (/[A-Za-z_$]/.test(ch)) {
        var wm = /^[A-Za-z_$][\w$]*/.exec(src.slice(i));
        if (wm) {
          var w = wm[0], key = s.nocase ? w.toLowerCase() : w;
          if (s.kw && s.kw[key]) { flush(); out += SPAN("k", w); }
          else if (s.ty && s.ty[key]) { flush(); out += SPAN("t", w); }
          /* macro!(), which Rust writes everywhere and which reads as a
             keyword to anyone looking at the page */
          else if (s.macro && src.charAt(i + w.length) === "!") { flush(); out += SPAN("k", w + "!"); i++; }
          else { plain += w; }
          i += w.length; continue;
        }
      }

      plain += ch; i++;
    }
    flush();
    return out;
  }

  /* ---------- the ones that are not a stream of tokens ---------- */

  function css(src) {
    /* comments and strings first, then a property is what sits before a
       colon inside a block and a selector is what sits outside one */
    var out = "", i = 0, n = src.length, depth = 0, plain = "";
    var flush = function () { if (plain) { out += esc(plain); plain = ""; } };
    while (i < n) {
      if (src.substr(i, 2) === "/*") {
        var e = src.indexOf("*/", i + 2);
        e = e < 0 ? n : e + 2;
        flush(); out += SPAN("c", src.slice(i, e)); i = e; continue;
      }
      var ch = src.charAt(i);
      if (ch === '"' || ch === "'") {
        var j = i + 1;
        while (j < n && src.charAt(j) !== ch && src.charAt(j) !== "\n") { j += src.charAt(j) === "\\" ? 2 : 1; }
        flush(); out += SPAN("s", src.slice(i, j + 1)); i = j + 1; continue;
      }
      if (ch === "@") {
        var am = /^@[\w-]+/.exec(src.slice(i));
        if (am) { flush(); out += SPAN("m", am[0]); i += am[0].length; continue; }
      }
      if (ch === "{") { depth++; plain += ch; i++; continue; }
      if (ch === "}") { depth--; plain += ch; i++; continue; }
      if (depth > 0) {
        var pm = /^([\w-]+)(\s*:)/.exec(src.slice(i));
        if (pm && /(^|[{;}\n]\s*)$/.test(src.slice(Math.max(0, i - 40), i))) {
          flush(); out += SPAN("k", pm[1]); plain += pm[2]; i += pm[0].length; continue;
        }
        var nm = /^-?\d[\d.]*[a-z%]*/.exec(src.slice(i));
        if (nm && !/[\w-]/.test(src.charAt(i - 1) || "")) { flush(); out += SPAN("n", nm[0]); i += nm[0].length; continue; }
        var hm = /^#[0-9a-fA-F]{3,8}\b/.exec(src.slice(i));
        if (hm) { flush(); out += SPAN("n", hm[0]); i += hm[0].length; continue; }
      }
      plain += ch; i++;
    }
    flush();
    return out;
  }

  function markup(src) {
    var out = "", i = 0, n = src.length, plain = "";
    var flush = function () { if (plain) { out += esc(plain); plain = ""; } };
    while (i < n) {
      if (src.substr(i, 4) === "<!--") {
        var e = src.indexOf("-->", i);
        e = e < 0 ? n : e + 3;
        flush(); out += SPAN("c", src.slice(i, e)); i = e; continue;
      }
      if (src.charAt(i) === "<") {
        var close = src.indexOf(">", i);
        if (close < 0) { plain += src.slice(i); break; }
        var tag = src.slice(i, close + 1);
        var m = /^<\/?\s*([A-Za-z][\w:.-]*)/.exec(tag);
        flush();
        if (!m) { out += esc(tag); i = close + 1; continue; }
        var inner = tag.slice(m[0].length, -1);
        out += esc(tag.slice(0, m[0].length - m[1].length)) + SPAN("t", m[1]);
        out += inner.replace(/([\w:.-]+)(\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)?|([^\s]+)|(\s+)/g,
          function (whole, name, eq, val, other, space) {
            if (space) { return space; }
            if (other) { return esc(other); }
            return SPAN("k", name) + esc(eq || "") + (val ? SPAN("s", val) : "");
          });
        out += "&gt;";
        i = close + 1; continue;
      }
      plain += src.charAt(i); i++;
    }
    flush();
    return out;
  }

  function markdown(src) {
    return src.split("\n").map(function (l) {
      if (/^\s{0,3}#{1,6}\s/.test(l)) { return SPAN("t", l); }
      if (/^\s{0,3}(```|~~~)/.test(l)) { return SPAN("m", l); }
      if (/^\s{0,3}>/.test(l)) { return SPAN("c", l); }
      if (/^\s{0,3}([-*+]|\d+[.)])\s/.test(l)) {
        var m = /^(\s*)([-*+]|\d+[.)])(\s)/.exec(l);
        return m[1] + SPAN("k", m[2]) + m[3] + esc(l.slice(m[0].length));
      }
      if (/^\s{0,3}\|/.test(l)) { return SPAN("c", l); }
      return esc(l);
    }).join("\n");
  }

  function diff(src) {
    return src.split("\n").map(function (l) {
      if (/^(\+\+\+|---|diff |index |@@)/.test(l)) { return SPAN("m", l); }
      if (l.charAt(0) === "+") { return SPAN("t", l); }
      if (l.charAt(0) === "-") { return SPAN("c", l); }
      return esc(l);
    }).join("\n");
  }

  function json(src) {
    /* a key is a string with a colon after it, which is the one thing the
       general scanner cannot see */
    return scan(src, SPEC.json).replace(/<span class="hl-s">("(?:[^"\\]|\\.)*")<\/span>(\s*):/g,
      '<span class="hl-k">$1</span>$2:');
  }

  function yaml(src) {
    return src.split("\n").map(function (l) {
      var c = l.indexOf("#");
      var body = c >= 0 && (c === 0 || /\s/.test(l.charAt(c - 1))) ? l.slice(0, c) : l;
      var tail = body === l ? "" : SPAN("c", l.slice(c));
      var m = /^(\s*(?:-\s+)?)([\w.$/-]+)(\s*:)(.*)$/.exec(body);
      if (m) { return esc(m[1]) + SPAN("k", m[2]) + esc(m[3]) + value(m[4]) + tail; }
      return esc(body) + tail;
    }).join("\n");
  }
  function value(v) {
    if (/^\s*(["']).*\1\s*$/.test(v)) { return SPAN("s", v); }
    if (/^\s*-?\d[\d._]*\s*$/.test(v)) { return SPAN("n", v); }
    if (/^\s*(true|false|null|yes|no|on|off)\s*$/i.test(v)) { return SPAN("t", v); }
    return esc(v);
  }

  function toml(src) {
    return src.split("\n").map(function (l) {
      if (/^\s*[#;]/.test(l)) { return SPAN("c", l); }
      if (/^\s*\[.*\]\s*$/.test(l)) { return SPAN("t", l); }
      var m = /^(\s*)([\w."'-]+)(\s*=\s*)(.*)$/.exec(l);
      if (m) { return esc(m[1]) + SPAN("k", m[2]) + esc(m[3]) + value(m[4]); }
      return esc(l);
    }).join("\n");
  }

  function render(text, lang) {
    var src = String(text == null ? "" : text);
    if (!lang || !SPEC[lang]) {
      if (lang === "css") { return css(src); }
      if (lang === "html") { return markup(src); }
      if (lang === "markdown") { return markdown(src); }
      return esc(src);
    }
    var s = SPEC[lang];
    if (s.diff) { return diff(src); }
    if (s.json) { return json(src); }
    if (s.yaml) { return yaml(src); }
    if (s.toml) { return toml(src); }
    return scan(src, s);
  }

  root.Hl = { of: of, render: render, label: label, esc: esc };
})(typeof window !== "undefined" ? window : this);
