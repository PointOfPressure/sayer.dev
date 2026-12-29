/* The thread /code-runner/ runs other people's languages on.

   The page owns a table of runtimes, each with functions written against the
   small interface below: load(env, state) fetches and boots the interpreter,
   run(env, state, code) runs one program, compile(env, state, files) turns a
   project into JavaScript for the page's frame to run, memory(env, state)
   says how big the runtime's heap is. All arrive here as source text and are
   evaluated in this worker's own scope, so the page stays the one place a
   language is described and this file never has to know which language it
   is hosting.

   Everything a program prints goes back to the page as it happens, one
   message per write, rather than being collected until the end. A worker's
   postMessage does not wait for the worker to yield, so a tight loop that
   never returns to the event loop still streams. Stop is the page calling
   terminate() on this worker, which is the one interruption a runtime cannot
   ignore.

   A program is a project now: env.files is every file in it and env.main is
   the one to start from. env.pane(kind, data) sends a picture up to the pane
   beside the console, a PNG, an SVG, a turtle path, a PPM, and the page
   draws it in its sandboxed frame.

   Written so that it is a valid classic script and a valid module script:
   no import or export statements, importScripts only when it exists. Pyodide
   refuses to run in a classic worker and the older emscripten builds refuse
   to run outside one, so the page picks the kind per runtime. */
(function () {
  "use strict";
  var enc = new TextEncoder();
  var rt = null;
  var state = {};
  var stdin = "", stdinAt = 0, stdinBytes = null, byteAt = 0, args = [];
  var files = [], main = "";
  var bytes = 0;

  function post(m, transfer) { self.postMessage(m, transfer || []); }

  /* One message per write, but the page is told how much has gone so far and
     can pull the plug on a program printing without end. */
  function emit(stream, text) {
    text = String(text);
    if (!text) { return; }
    bytes += text.length;
    post({ type: "out", stream: stream, text: text });
  }

  /* fetch with progress, and gzip expanded on the way through when the file
     is one this site ships compressed. The bytes come back as a Uint8Array
     that the runtime can be handed directly, which is how anything over the
     Pages limit is loaded: the runtime never sees a URL for it. */
  function getBytes(name, keep) {
    var url = env.base + name;
    return fetch(url).then(function (res) {
      if (!res.ok) { throw new Error(name + " did not download (" + res.status + ")"); }
      var total = +res.headers.get("content-length") || 0;
      var loaded = 0, last = 0;
      var reader = res.body.getReader();
      var counted = new ReadableStream({
        pull: function (ctrl) {
          return reader.read().then(function (r) {
            if (r.done) { ctrl.close(); post({ type: "progress", file: name, loaded: loaded, total: total, done: true }); return; }
            loaded += r.value.byteLength;
            var now = Date.now();
            if (now - last > 80) { last = now; post({ type: "progress", file: name, loaded: loaded, total: total }); }
            ctrl.enqueue(r.value);
          });
        },
        cancel: function () { reader.cancel(); }
      });
      var stream = counted;
      if (/\.gz$/.test(name)) {
        if (typeof DecompressionStream !== "function") {
          throw new Error("This browser cannot expand the compressed runtime.");
        }
        stream = counted.pipeThrough(new DecompressionStream("gzip"));
      }
      if (!keep) { return new Response(stream).arrayBuffer().then(function () { return null; }); }
      return new Response(stream).arrayBuffer().then(function (buf) { return new Uint8Array(buf); });
    });
  }

  /* A project of JavaScript files becomes blob URLs, each file's relative
     imports rewritten to the blob of the file they name, and the main one is
     imported. Bare names are left for the page's library table: the page
     sends the table along and a bare name in it is rewritten to the library's
     address on this site. Errors come back with blob addresses in them, which
     describe() turns back into file names. */
  var blobNames = {};
  function runModules(list, entry, libs) {
    var byName = {}, urls = {};
    list.forEach(function (f) { byName[f.name] = f.text; });
    blobNames = {};
    var making = {};
    function resolve(from, spec) {
      if (/^(\.\.?\/|\/)/.test(spec)) {
        var dir = from.indexOf("/") >= 0 ? from.slice(0, from.lastIndexOf("/") + 1) : "";
        var parts = (spec.charAt(0) === "/" ? spec.slice(1) : dir + spec).split("/"), out = [];
        parts.forEach(function (p) { if (p === "..") { out.pop(); } else if (p !== "." && p !== "") { out.push(p); } });
        var name = out.join("/");
        if (byName[name] === undefined && byName[name + ".js"] !== undefined) { name += ".js"; }
        return byName[name] !== undefined ? urlFor(name) : spec;
      }
      var table = libs || env.libs || {};
      if (table[spec]) { return table[spec]; }
      var slash = spec.indexOf("/");
      if (slash > 0 && table[spec.slice(0, slash)]) { return table[spec.slice(0, slash)]; }
      return spec;
    }
    function urlFor(name) {
      if (urls[name]) { return urls[name]; }
      if (making[name]) { throw new Error("The files import each other in a circle: " + name); }
      making[name] = true;
      var text = String(byName[name]).replace(
        /((?:^|[^\w$.])(?:import|export)\s*(?:[\w*{}\s,$]*?\s*from\s*)?)(["'])([^"'\n]+)\2/g,
        function (m, head, q, spec) { return head + q + resolve(name, spec) + q; }
      ).replace(/(\bimport\s*\(\s*)(["'])([^"'\n]+)\2/g, function (m, head, q, spec) { return head + q + resolve(name, spec) + q; });
      var url = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
      urls[name] = url;
      blobNames[url] = name;
      return url;
    }
    var mainUrl = urlFor(entry);
    return import(mainUrl).then(function () {
      Object.keys(urls).forEach(function (k) { URL.revokeObjectURL(urls[k]); });
      return 0;
    }, function (e) {
      Object.keys(urls).forEach(function (k) { URL.revokeObjectURL(urls[k]); });
      throw e;
    });
  }

  var env = {
    base: "",
    /* the library table (bare name to address on this site) and any data
       the page sends along for the runtime, both set by the load message */
    libs: {},
    data: null,
    out: function (t) { emit("stdout", t); },
    err: function (t) { emit("stderr", t); },
    /* a grey line in the console from the runner itself, not the program */
    note: function (t) { post({ type: "note", text: String(t) }); },
    /* a result set, for the languages whose answer is rows */
    table: function (columns, rows) { post({ type: "table", columns: columns, rows: rows }); },
    /* a picture for the pane: kind is png (bytes), svg (text), ppm (text) or
       turtle (a list of drawing ops) */
    pane: function (kind, data, transfer) { post({ type: "pane", kind: kind, data: data }, transfer); },
    status: function (t) { post({ type: "status", text: t }); },
    /* the program's time limit is held while a runtime fetches a library
       or starts one, and released when the program's own time begins */
    hold: function () { post({ type: "hold" }); },
    release: function () { post({ type: "release" }); },
    fetch: function (name) { return getBytes(name, true); },
    /* download into the browser's cache and drop the bytes: for runtimes
       that fetch their own files by name, so the visitor still sees a bar */
    warm: function (names) {
      var p = Promise.resolve();
      names.forEach(function (n) { p = p.then(function () { return getBytes(n, false); }); });
      return p;
    },
    text: function (name) {
      return fetch(/^https?:|^\//.test(name) ? name : env.base + name).then(function (r) {
        if (!r.ok) { throw new Error(name + " did not download (" + r.status + ")"); }
        return r.text();
      });
    },
    script: function (name) {
      if (typeof importScripts !== "function") { throw new Error("script() needs a classic worker; this runtime is marked module"); }
      importScripts(/^https?:|^\//.test(name) ? name : env.base + name);
    },
    module: function (name) { return import(/^https?:|^\//.test(name) ? name : env.base + name); },
    runModules: runModules,
    /* the Input box, read a line or a byte at a time; either cursor resets
       at the start of every run */
    get stdin() { return stdin; },
    get args() { return args.slice(); },
    get files() { return files.map(function (f) { return { name: f.name, text: f.text }; }); },
    get main() { return main; },
    readLine: function () {
      if (stdinAt >= stdin.length) { return null; }
      var i = stdin.indexOf("\n", stdinAt);
      var line = i < 0 ? stdin.slice(stdinAt) : stdin.slice(stdinAt, i);
      stdinAt = i < 0 ? stdin.length : i + 1;
      return line;
    },
    readByte: function () {
      if (!stdinBytes) { stdinBytes = enc.encode(stdin); byteAt = 0; }
      if (byteAt >= stdinBytes.length) { return null; }
      return stdinBytes[byteAt++];
    },
    /* Route console.* into the streams. log and info are a line each; a
       runtime whose printer already includes its newlines passes raw. */
    console: function (raw) {
      var line = raw ? function (s) { return s; } : function (s) { return s + "\n"; };
      var join = function (a) { return Array.prototype.map.call(a, function (x) {
        return typeof x === "string" ? x : (x && typeof x === "object") ? safeJson(x) : String(x); }).join(" "); };
      console.log = console.info = console.debug = function () { emit("stdout", line(join(arguments))); };
      console.error = console.warn = function () { emit("stderr", line(join(arguments))); };
    },
    /* a chunked stream of bytes turned into text at newlines, for the
       emscripten builds that hand over one byte at a time */
    byteSink: function (stream) {
      var dec = new TextDecoder(), buf = [];
      return function (b) {
        if (b === null || b === undefined || b === 10) {
          if (b === 10) { buf.push(10); }
          if (buf.length) { emit(stream, dec.decode(new Uint8Array(buf))); buf = []; }
          return;
        }
        buf.push(b);
      };
    },
    sleep: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  };

  function safeJson(x) {
    try { return JSON.stringify(x); } catch (e) { return String(x); }
  }

  function describe(e) {
    if (e && e.stack && typeof e.stack === "string") {
      /* the blob url every program is loaded from is noise in a stack: it
         becomes the name of the file it was made from */
      var s = e.stack.replace(/blob:\S*?\/[0-9a-f-]{36}/g, function (u) { return blobNames[u] || "main"; });
      if (e.message && s.indexOf(e.message) < 0) { s = e.message + "\n" + s; }
      return s.replace(/\n\s+at [^\n]*code-runner-worker[^\n]*/g, "");
    }
    return String(e && e.message || e);
  }

  self.onerror = function (ev) {
    emit("stderr", describe(ev.error || ev.message) + "\n");
    return true;
  };
  self.onunhandledrejection = function (ev) {
    emit("stderr", describe(ev.reason) + "\n");
    ev.preventDefault();
  };

  function mem() {
    try { return rt.memory ? rt.memory(env, state) : null; } catch (e) { return null; }
  }

  function begin(m) {
    stdin = m.stdin || ""; stdinAt = 0; stdinBytes = null; byteAt = 0; args = m.args || []; bytes = 0;
    files = m.files || [{ name: m.main || "main", text: m.code || "" }];
    main = m.main || files[0].name;
  }

  self.onmessage = function (ev) {
    var m = ev.data;
    if (m.type === "load") {
      env.base = m.base;
      env.libs = m.libs || {};
      env.data = m.data || null;
      try {
        rt = {};
        ["load", "run", "compile", "memory"].forEach(function (k) { if (m[k]) { rt[k] = (0, eval)("(" + m[k] + ")"); } });
      } catch (e) {
        post({ type: "failed", text: "The runtime entry did not parse: " + describe(e) });
        return;
      }
      Promise.resolve().then(function () { return rt.load ? rt.load(env, state) : null; }).then(function () {
        post({ type: "loaded" });
      }, function (e) {
        post({ type: "failed", text: describe(e) });
      });
    } else if (m.type === "run") {
      begin(m);
      var t0 = performance.now();
      var code = (files.filter(function (f) { return f.name === main; })[0] || files[0]).text;
      Promise.resolve().then(function () { return rt.run(env, state, code); }).then(function (c) {
        post({ type: "done", code: typeof c === "number" ? c : 0, ms: performance.now() - t0, mem: mem() });
      }, function (e) {
        emit("stderr", describe(e) + "\n");
        post({ type: "done", code: 1, ms: performance.now() - t0, mem: mem() });
      });
    } else if (m.type === "compile") {
      /* the project as JavaScript, for the page's frame */
      begin(m);
      var t1 = performance.now();
      Promise.resolve().then(function () { return rt.compile(env, state, env.files, main); }).then(function (r) {
        if (!r) { post({ type: "done", code: 1, ms: performance.now() - t1, mem: mem() }); return; }
        post({ type: "compiled", files: r.files, main: r.main, ms: performance.now() - t1 });
      }, function (e) {
        emit("stderr", describe(e) + "\n");
        post({ type: "done", code: 1, ms: performance.now() - t1, mem: mem() });
      });
    }
  };

  post({ type: "ready" });
})();
