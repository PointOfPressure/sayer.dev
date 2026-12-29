/* SayerOS: the one filesystem.

   Every window on this desktop is a page of this site in a frame, and until
   now nothing any of them made could be handed to anything else. The pixel
   editor drew a picture and the only way out of it was the browser's own
   downloads folder, which is not part of this machine at all. So there is a
   filesystem, in IndexedDB, at one origin, and every page that can load a
   script can reach it.

   What it holds: folders, and files as bytes with a mime type, a size and two
   timestamps. Not text, because half of what this site makes is a PNG. The
   store is keyed by absolute path, with an index on the parent folder, so a
   listing is one cursor over one index rather than a scan.

   A file is kept as an ArrayBuffer, not as a Blob, and that is not a taste.
   WebKit will not put a Blob in IndexedDB at all: measured on 2026-09-06 in
   Playwright's WebKit against this very store, a record holding a string
   commits, one holding an ArrayBuffer commits, and one holding a Blob fails
   with a transaction whose own error object is null. Every write on that
   engine failed and said nothing about why. Bytes go in, a Blob is built on
   the way out, and both engines are then the same.

   Four folders exist from the first read: Documents, Pictures, Saves and
   Downloads. Trash is made the first time something is deleted.

   Every change is announced twice: to the listeners on this page, and over a
   BroadcastChannel to every other window on the desktop, so Files redraws
   itself the moment a tool in another window saves something.

   The whole tree goes in and out as a zip, written here by hand, stored not
   deflated, because a library for one archive format is a library this site
   would then be carrying on every page that saves a file. Reading is more
   forgiving than writing: a zip made anywhere else comes in too, deflated
   entries included, through DecompressionStream.

   Nothing here talks to a server. There is no server. */
(function (root) {
  "use strict";

  var DB_NAME = "sayer-os-fs";
  var DB_VERSION = 1;
  var STORE = "nodes";
  var CHANNEL = "sayer:os:fs";
  var DEFAULTS = ["/Documents", "/Pictures", "/Saves", "/Downloads"];
  var TRASH = "/Trash";

  /* ---------- paths ----------
     Absolute, forward slashed, no trailing slash anywhere but the root. A
     path is the key, so two spellings of one place would be two files. */
  function normalise(p) {
    var s = String(p == null ? "" : p).replace(/\\/g, "/");
    if (s.charAt(0) !== "/") { s = "/" + s; }
    var parts = s.split("/"), out = [];
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      if (!seg || seg === ".") { continue; }
      if (seg === "..") { out.pop(); continue; }
      out.push(seg);
    }
    return "/" + out.join("/");
  }
  function dirname(p) {
    var n = normalise(p);
    if (n === "/") { return "/"; }
    var i = n.lastIndexOf("/");
    return i <= 0 ? "/" : n.slice(0, i);
  }
  function basename(p) {
    var n = normalise(p);
    return n === "/" ? "" : n.slice(n.lastIndexOf("/") + 1);
  }
  function extname(p) {
    var b = basename(p), i = b.lastIndexOf(".");
    return i > 0 ? b.slice(i + 1).toLowerCase() : "";
  }
  function join(a, b) { return normalise(normalise(a) + "/" + String(b || "")); }
  /* a name a filesystem will take: no slashes, no control characters, and
     nothing so long that a listing cannot draw it */
  function safeName(name) {
    var s = String(name == null ? "" : name)
      .replace(/[\\/\u0000-\u001f\u007f]+/g, " ")
      .replace(/\s+/g, " ").trim();
    if (/^\.+$/.test(s)) { s = ""; }
    if (!s) { s = "untitled"; }
    return s.length > 120 ? s.slice(0, 120) : s;
  }
  function inside(parent, path) {
    var a = normalise(parent), b = normalise(path);
    if (a === "/") { return b !== "/"; }
    return b === a || b.indexOf(a + "/") === 0;
  }

  /* ---------- what a name says a file is ----------
     The browser gives a File its type and an <input> often does not, so the
     extension is the fallback and the only thing a canvas export ever has. */
  var MIME = {
    txt: "text/plain", md: "text/markdown", markdown: "text/markdown",
    html: "text/html", htm: "text/html", css: "text/css",
    js: "text/javascript", mjs: "text/javascript", json: "application/json",
    csv: "text/csv", tsv: "text/tab-separated-values", xml: "application/xml",
    svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
    gif: "image/gif", webp: "image/webp", bmp: "image/bmp", ico: "image/x-icon",
    avif: "image/avif",
    wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg", flac: "audio/flac",
    m4a: "audio/mp4", mp4: "video/mp4", webm: "video/webm",
    pdf: "application/pdf", zip: "application/zip",
    state: "application/octet-stream", srm: "application/octet-stream",
    bin: "application/octet-stream"
  };
  function mimeFor(name, fallback) {
    return MIME[extname(name)] || fallback || "application/octet-stream";
  }
  function isImage(mime, name) {
    return /^image\//.test(mime || "") || /^(png|jpg|jpeg|gif|webp|bmp|svg|avif|ico)$/.test(extname(name || ""));
  }
  function isText(mime, name) {
    if (/^text\//.test(mime || "")) { return true; }
    if (/^application\/(json|xml|javascript)$/.test(mime || "")) { return true; }
    return /^(txt|md|markdown|json|csv|tsv|xml|js|mjs|css|html|htm|log|ini|cfg|yml|yaml)$/.test(extname(name || ""));
  }
  /* which app opens this, which is the whole of the association table. Files
     posts the answer up to the shell and the shell opens that window. */
  function appFor(node) {
    if (!node || node.dir) { return null; }
    if (isImage(node.mime, node.name)) { return "viewer"; }
    if (isText(node.mime, node.name)) { return "notes"; }
    return null;
  }

  function fmtBytes(n) {
    var b = Number(n) || 0;
    if (b < 1024) { return b + " B"; }
    if (b < 1024 * 1024) { return (b / 1024).toFixed(b < 10240 ? 1 : 0) + " kB"; }
    if (b < 1024 * 1024 * 1024) { return (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + " MB"; }
    return (b / 1073741824).toFixed(2) + " GB";
  }

  /* ---------- the database ---------- */
  var dbp = null;
  function open() {
    if (dbp) { return dbp; }
    dbp = new Promise(function (resolve, reject) {
      if (!root.indexedDB) { reject(new Error("This browser has no IndexedDB.")); return; }
      var req = root.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          var st = db.createObjectStore(STORE, { keyPath: "path" });
          st.createIndex("parent", "parent", { unique: false });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error("The filesystem would not open.")); };
      req.onblocked = function () { reject(new Error("Another window is holding the filesystem open.")); };
    }).then(function (db) {
      return seed(db).then(function () { return db; });
    });
    return dbp;
  }

  function tx(db, mode) { return db.transaction(STORE, mode).objectStore(STORE); }
  function wrap(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error("The filesystem refused that.")); };
    });
  }
  function done(store) {
    return new Promise(function (resolve, reject) {
      var t = store.transaction;
      var bad = function () { reject(t.error || new Error("The filesystem would not write that.")); };
      t.oncomplete = function () { resolve(); };
      t.onerror = bad;
      t.onabort = bad;
    });
  }

  /* ---------- one transaction, one turn ----------

     An IndexedDB transaction is only alive while requests keep arriving in the
     same turn of the event loop, and every engine draws that line in its own
     place: Chromium tolerated a chain of promise callbacks each issuing the
     next request, WebKit committed the transaction under it and every write
     that had to make a folder on the way failed with an error object that was
     null. So no transaction here is ever held across a promise: a read phase
     works out everything that has to happen, and the write phase then issues
     every request in one turn. This is the function that makes that possible.

     It answers which folders on the way to a path are not there yet, in order,
     shallowest first, and refuses a path whose parent is a file. */
  function need(db, path) {
    var parts = normalise(path).split("/").filter(Boolean);
    parts.pop();
    var want = [], at = "";
    for (var i = 0; i < parts.length; i++) { at += "/" + parts[i]; want.push(at); }
    if (!want.length) { return Promise.resolve([]); }
    var st = tx(db, "readonly");
    return Promise.all(want.map(function (p) { return wrap(st.get(p)); })).then(function (got) {
      var make = [];
      for (var k = 0; k < want.length; k++) {
        if (!got[k]) { make.push(want[k]); }
        else if (!got[k].dir) { throw new Error(want[k] + " is a file, not a folder."); }
      }
      return make;
    });
  }
  function makeAll(st, list) {
    for (var i = 0; i < list.length; i++) { st.put(folderNode(list[i])); }
  }

  /* the bytes of whatever a caller handed over, before any transaction is
     opened: reading a Blob is asynchronous and an IndexedDB transaction does
     not survive being waited on */
  function bytesOf(data, type) {
    var blob = data instanceof Blob ? data
      : new Blob([data == null ? "" : data], { type: type || "" });
    var p = blob.arrayBuffer ? blob.arrayBuffer() : new Response(blob).arrayBuffer();
    return p.then(function (buf) { return { buf: buf, type: blob.type || type || "", size: blob.size }; });
  }
  /* and the other way: a record's bytes as a Blob. `blob` is read as well as
     `data` so a store written before this change is still readable. */
  function blobOf(n) {
    var body = n.data !== undefined ? n.data : n.blob;
    if (body instanceof Blob) { return body; }
    return new Blob([body == null ? new ArrayBuffer(0) : body], { type: n.mime || "" });
  }

  function folderNode(path) {
    var t = Date.now();
    return { path: normalise(path), parent: dirname(path), name: basename(path),
             dir: true, mime: "", size: 0, created: t, modified: t };
  }

  /* the four folders, and the root, made once and never again */
  function seed(db) {
    var want = ["/"].concat(DEFAULTS);
    var ro = tx(db, "readonly");
    return Promise.all(want.map(function (p) { return wrap(ro.get(p)); })).then(function (got) {
      var make = [];
      for (var i = 0; i < want.length; i++) { if (!got[i]) { make.push(want[i]); } }
      if (!make.length) { return null; }
      var st = tx(db, "readwrite");
      for (var k = 0; k < make.length; k++) {
        var n = folderNode(make[k]);
        if (make[k] === "/") { n.parent = ""; n.name = ""; }
        st.put(n);
      }
      return done(st);
    });
  }

  /* ---------- who is told ---------- */
  var listeners = [];
  var bc = null;
  try { if (root.BroadcastChannel) { bc = new root.BroadcastChannel(CHANNEL); } } catch (e) { bc = null; }
  if (bc) {
    bc.onmessage = function (e) {
      if (e && e.data) { fire(e.data, false); }
    };
  }
  function fire(ev, spread) {
    for (var i = listeners.length - 1; i >= 0; i--) {
      try { listeners[i](ev); } catch (err) {}
    }
    if (spread && bc) { try { bc.postMessage(ev); } catch (err) {} }
  }
  function announce(op, paths, extra) {
    var ev = { op: op, paths: [].concat(paths), at: Date.now() };
    if (extra) { for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) { ev[k] = extra[k]; } } }
    fire(ev, true);
  }
  function watch(fn) {
    if (typeof fn !== "function") { return function () {}; }
    listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) { listeners.splice(i, 1); }
    };
  }

  /* ---------- reading ---------- */
  function statOf(n) {
    if (!n) { return null; }
    return { path: n.path, parent: n.parent, name: n.name, dir: !!n.dir,
             mime: n.mime || "", size: n.size || 0,
             created: n.created || 0, modified: n.modified || 0 };
  }

  function stat(path) {
    var p = normalise(path);
    return open().then(function (db) { return wrap(tx(db, "readonly").get(p)); }).then(statOf);
  }
  function exists(path) { return stat(path).then(function (s) { return !!s; }); }

  function sortNodes(a, b) {
    if (!!a.dir !== !!b.dir) { return a.dir ? -1 : 1; }
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  }

  function list(path) {
    var p = normalise(path);
    return open().then(function (db) {
      return wrap(tx(db, "readonly").index("parent").getAll(p));
    }).then(function (rows) {
      return (rows || []).map(statOf).sort(sortNodes);
    });
  }

  /* everything under a folder, the folder itself included, deepest last */
  function walk(db, path) {
    var p = normalise(path);
    return wrap(tx(db, "readonly").getAll()).then(function (rows) {
      return (rows || []).filter(function (n) { return n.path !== "/" && inside(p, n.path); })
        .sort(function (a, b) { return a.path.length - b.path.length; });
    });
  }

  function read(path) {
    var p = normalise(path);
    return open().then(function (db) { return wrap(tx(db, "readonly").get(p)); })
      .then(function (n) {
        if (!n) { throw new Error("No such file: " + p); }
        if (n.dir) { throw new Error(p + " is a folder."); }
        return blobOf(n);
      });
  }
  function readText(path) {
    return read(path).then(function (b) { return b.text ? b.text() : blobText(b); });
  }
  function blobText(b) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result)); };
      r.onerror = function () { reject(r.error); };
      r.readAsText(b);
    });
  }
  function readArrayBuffer(path) {
    return read(path).then(function (b) {
      return b.arrayBuffer ? b.arrayBuffer() : new Response(b).arrayBuffer();
    });
  }

  /* ---------- writing ---------- */
  function mkdir(path) {
    var p = normalise(path);
    if (p === "/") { return stat("/"); }
    return open().then(function (db) {
      return Promise.all([need(db, p), wrap(tx(db, "readonly").get(p))]).then(function (r) {
        var make = r[0], got = r[1];
        if (got) {
          if (!got.dir) { throw new Error(p + " is already a file."); }
          return statOf(got);
        }
        var st = tx(db, "readwrite");
        makeAll(st, make);
        var n = folderNode(p);
        st.put(n);
        return done(st).then(function () {
          announce("mkdir", make.concat([p]));
          return statOf(n);
        });
      });
    });
  }

  function write(path, data, mime) {
    var p = normalise(path);
    if (p === "/") { return Promise.reject(new Error("The root is a folder.")); }
    var type = mime || mimeFor(p, data && data.type);
    return Promise.all([open(), bytesOf(data, type)]).then(function (got) {
      var db = got[0], body = got[1];
      return Promise.all([need(db, p), wrap(tx(db, "readonly").get(p))]).then(function (r) {
        var make = r[0], old = r[1];
        if (old && old.dir) { throw new Error(p + " is a folder."); }
        var st = tx(db, "readwrite");
        makeAll(st, make);
        var t = Date.now();
        var n = { path: p, parent: dirname(p), name: basename(p), dir: false,
                  mime: type || body.type || "", size: body.size, data: body.buf,
                  created: old ? old.created : t, modified: t };
        st.put(n);
        return done(st).then(function () {
          announce("write", make.concat([p]));
          return statOf(n);
        });
      });
    });
  }

  function remove(path) {
    var p = normalise(path);
    if (p === "/") { return Promise.reject(new Error("The root cannot be removed.")); }
    return open().then(function (db) {
      return walk(db, p).then(function (rows) {
        if (!rows.length) { return 0; }
        var st = tx(db, "readwrite");
        for (var i = 0; i < rows.length; i++) { st.delete(rows[i].path); }
        return done(st).then(function () {
          announce("remove", rows.map(function (r) { return r.path; }));
          return rows.length;
        });
      });
    });
  }

  function move(from, to) {
    var a = normalise(from), b = normalise(to);
    if (a === "/") { return Promise.reject(new Error("The root cannot be moved.")); }
    if (a === b) { return stat(a); }
    if (inside(a, b)) { return Promise.reject(new Error("A folder cannot be moved inside itself.")); }
    return open().then(function (db) {
      return Promise.all([walk(db, a), wrap(tx(db, "readonly").get(b)), need(db, b)])
        .then(function (r) {
          var rows = r[0], clash = r[1], make = r[2];
          if (!rows.length) { throw new Error("No such file: " + a); }
          if (clash) { throw new Error("There is already something at " + b + "."); }
          var st = tx(db, "readwrite");
          makeAll(st, make);
          var moved = [];
          for (var i = 0; i < rows.length; i++) {
            var n = rows[i];
            var np = b + n.path.slice(a.length);
            st.delete(n.path);
            n.path = np;
            n.parent = dirname(np);
            n.name = basename(np);
            n.modified = Date.now();
            st.put(n);
            moved.push(np);
          }
          return done(st).then(function () {
            announce("move", moved, { from: a, to: b });
            return statOf({ path: b, parent: dirname(b), name: basename(b),
                            dir: rows[0].dir, mime: rows[0].mime, size: rows[0].size,
                            created: rows[0].created, modified: Date.now() });
          });
        });
    });
  }

  function copy(from, to) {
    var a = normalise(from), b = normalise(to);
    if (inside(a, b)) { return Promise.reject(new Error("A folder cannot be copied inside itself.")); }
    return open().then(function (db) {
      return Promise.all([walk(db, a), need(db, b)]).then(function (r) {
        var rows = r[0], make = r[1];
        if (!rows.length) { throw new Error("No such file: " + a); }
        var st = tx(db, "readwrite");
        makeAll(st, make);
        var made = [], t = Date.now();
        for (var i = 0; i < rows.length; i++) {
          var n = rows[i];
          var np = b + n.path.slice(a.length);
          st.put({ path: np, parent: dirname(np), name: basename(np), dir: n.dir,
                   mime: n.mime, size: n.size,
                   data: n.data !== undefined ? n.data : n.blob, created: t, modified: t });
          made.push(np);
        }
        return done(st).then(function () {
          announce("write", made);
          return stat(b);
        });
      });
    });
  }

  /* a path nothing is at yet: "note.md", then "note 2.md", then "note 3.md" */
  function uniquePath(path) {
    var p = normalise(path);
    var dir = dirname(p), name = basename(p);
    var dot = name.lastIndexOf(".");
    var stem = dot > 0 ? name.slice(0, dot) : name;
    var ext = dot > 0 ? name.slice(dot) : "";
    var n = 1;
    function tryOne(candidate) {
      return exists(candidate).then(function (there) {
        if (!there) { return candidate; }
        n++;
        return tryOne(join(dir, stem + " " + n + ext));
      });
    }
    return tryOne(p);
  }

  /* Delete is a move to Trash, so nothing on this desktop is ever gone
     because of one keystroke. Emptying it is the deletion. */
  function trash(path) {
    var p = normalise(path);
    if (inside(TRASH, p)) { return remove(p); }
    return mkdir(TRASH).then(function () {
      return uniquePath(join(TRASH, basename(p)));
    }).then(function (to) { return move(p, to); });
  }
  function emptyTrash() {
    return list(TRASH).then(function (rows) {
      return rows.reduce(function (chain, r) {
        return chain.then(function (n) { return remove(r.path).then(function (k) { return n + k; }); });
      }, Promise.resolve(0));
    });
  }

  /* ---------- how much room it takes ----------
     Two numbers that are not the same thing: what this filesystem holds,
     summed here, and what the browser says the whole origin is using, which
     includes every game's own saves and the language models. Both are shown,
     because the second is the one that runs out. */
  function usage() {
    return open().then(function (db) { return wrap(tx(db, "readonly").getAll()); })
      .then(function (rows) {
        var out = { bytes: 0, files: 0, folders: 0, byFolder: {}, estimate: null };
        var tops = DEFAULTS.concat([TRASH]);
        for (var t = 0; t < tops.length; t++) { out.byFolder[tops[t]] = { bytes: 0, files: 0 }; }
        for (var i = 0; i < (rows || []).length; i++) {
          var n = rows[i];
          if (n.path === "/") { continue; }
          if (n.dir) { out.folders++; continue; }
          out.files++;
          out.bytes += n.size || 0;
          var top = "/" + n.path.split("/")[1];
          if (!out.byFolder[top]) { out.byFolder[top] = { bytes: 0, files: 0 }; }
          out.byFolder[top].bytes += n.size || 0;
          out.byFolder[top].files++;
        }
        if (!navigator.storage || !navigator.storage.estimate) { return out; }
        return navigator.storage.estimate().then(function (e) {
          out.estimate = { usage: e.usage || 0, quota: e.quota || 0 };
          return out;
        }, function () { return out; });
      });
  }

  /* ---------- the zip, written by hand ----------
     Stored, not deflated: one archive format, no library, and the whole
     point of the export is that the visitor can open it with anything. */
  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) { c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); }
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) { c = CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(s) { return new TextEncoder().encode(s); }
  /* MS-DOS packed date and time, which is what a zip carries and the reason
     an archive from 1980 is the oldest one there can be */
  function dosTime(ms) {
    var d = new Date(ms || Date.now());
    var year = Math.max(1980, d.getFullYear());
    return {
      date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
      time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
    };
  }
  function W(view, off, size, value) {
    if (size === 2) { view.setUint16(off, value & 0xFFFF, true); }
    else { view.setUint32(off, value >>> 0, true); }
  }

  function exportZip(from) {
    var base = normalise(from || "/");
    return open().then(function (db) {
      return base === "/" ? wrap(tx(db, "readonly").getAll())
                          : walk(db, base);
    }).then(function (rows) {
      var items = (rows || []).filter(function (n) { return n.path !== "/"; })
        .sort(function (a, b) { return a.path < b.path ? -1 : 1; });
      var jobs = items.map(function (n) {
        var rel = base === "/" ? n.path.slice(1) : basename(base) + n.path.slice(base.length);
        if (n.dir) { return Promise.resolve({ name: rel + "/", data: new Uint8Array(0), node: n }); }
        var body = n.data !== undefined ? n.data : n.blob;
        if (body instanceof ArrayBuffer) {
          return Promise.resolve({ name: rel, data: new Uint8Array(body), node: n });
        }
        var b = blobOf(n);
        var p = b.arrayBuffer ? b.arrayBuffer() : new Response(b).arrayBuffer();
        return p.then(function (buf) { return { name: rel, data: new Uint8Array(buf), node: n }; });
      });
      return Promise.all(jobs);
    }).then(function (entries) {
      var parts = [], central = [], offset = 0;
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        var name = utf8(e.name);
        var crc = crc32(e.data);
        var when = dosTime(e.node.modified);
        var local = new Uint8Array(30 + name.length);
        var lv = new DataView(local.buffer);
        W(lv, 0, 4, 0x04034b50);
        W(lv, 4, 2, 20);                      /* the version that can read it */
        W(lv, 6, 2, 0x0800);                  /* bit 11: the name is UTF-8 */
        W(lv, 8, 2, 0);                       /* stored */
        W(lv, 10, 2, when.time); W(lv, 12, 2, when.date);
        W(lv, 14, 4, crc);
        W(lv, 18, 4, e.data.length); W(lv, 22, 4, e.data.length);
        W(lv, 26, 2, name.length); W(lv, 28, 2, 0);
        local.set(name, 30);
        parts.push(local);
        if (e.data.length) { parts.push(e.data); }

        var cen = new Uint8Array(46 + name.length);
        var cv = new DataView(cen.buffer);
        W(cv, 0, 4, 0x02014b50);
        W(cv, 4, 2, 20); W(cv, 6, 2, 20);
        W(cv, 8, 2, 0x0800); W(cv, 10, 2, 0);
        W(cv, 12, 2, when.time); W(cv, 14, 2, when.date);
        W(cv, 16, 4, crc);
        W(cv, 20, 4, e.data.length); W(cv, 24, 4, e.data.length);
        W(cv, 28, 2, name.length); W(cv, 30, 2, 0); W(cv, 32, 2, 0);
        W(cv, 34, 2, 0); W(cv, 36, 2, 0);
        W(cv, 38, 4, e.node.dir ? 0x10 : 0);  /* the directory bit, as DOS kept it */
        W(cv, 42, 4, offset);
        cen.set(name, 46);
        central.push(cen);
        offset += local.length + e.data.length;
      }
      var cdSize = central.reduce(function (n, c) { return n + c.length; }, 0);
      var end = new Uint8Array(22);
      var ev = new DataView(end.buffer);
      W(ev, 0, 4, 0x06054b50);
      W(ev, 4, 2, 0); W(ev, 6, 2, 0);
      W(ev, 8, 2, entries.length); W(ev, 10, 2, entries.length);
      W(ev, 12, 4, cdSize); W(ev, 16, 4, offset);
      W(ev, 20, 2, 0);
      return new Blob(parts.concat(central, [end]), { type: "application/zip" });
    });
  }

  function inflateRaw(bytes) {
    if (typeof DecompressionStream !== "function") {
      return Promise.reject(new Error("This browser cannot read a compressed zip."));
    }
    var ds = new DecompressionStream("deflate-raw");
    var stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  /* Read from the central directory, which is the only part of a zip that is
     authoritative: a local header may say nothing about the size when the
     writer streamed it, and the sizes are then in a trailer nobody indexes. */
  function importZip(blob, into) {
    var base = normalise(into || "/");
    var p = blob.arrayBuffer ? blob.arrayBuffer() : new Response(blob).arrayBuffer();
    return p.then(function (buf) {
      var u8 = new Uint8Array(buf), dv = new DataView(buf);
      var eocd = -1;
      for (var i = u8.length - 22; i >= 0 && i > u8.length - 22 - 65536; i--) {
        if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
      }
      if (eocd < 0) { throw new Error("That is not a zip."); }
      var count = dv.getUint16(eocd + 10, true);
      var at = dv.getUint32(eocd + 16, true);
      var jobs = [];
      for (var k = 0; k < count; k++) {
        if (dv.getUint32(at, true) !== 0x02014b50) { break; }
        var method = dv.getUint16(at + 10, true);
        var csize = dv.getUint32(at + 20, true);
        var nameLen = dv.getUint16(at + 28, true);
        var extraLen = dv.getUint16(at + 30, true);
        var cmtLen = dv.getUint16(at + 32, true);
        var local = dv.getUint32(at + 42, true);
        var name = new TextDecoder().decode(u8.subarray(at + 46, at + 46 + nameLen));
        at += 46 + nameLen + extraLen + cmtLen;
        if (!name || /(^|\/)\.\.(\/|$)/.test(name)) { continue; }
        var lnLen = dv.getUint16(local + 26, true);
        var lxLen = dv.getUint16(local + 28, true);
        var dataAt = local + 30 + lnLen + lxLen;
        jobs.push({ name: name, method: method, bytes: u8.subarray(dataAt, dataAt + csize) });
      }
      /* folders first, so a file never races the folder it goes in */
      jobs.sort(function (a, b) { return a.name.length - b.name.length; });
      var made = 0;
      return jobs.reduce(function (chain, e) {
        return chain.then(function () {
          var target = join(base, e.name.replace(/\/+$/, ""));
          if (/\/$/.test(e.name)) { return mkdir(target).then(function () { made++; }); }
          var data = e.method === 0 ? Promise.resolve(e.bytes)
                   : e.method === 8 ? inflateRaw(e.bytes)
                   : Promise.reject(new Error("Unsupported compression in " + e.name));
          return data.then(function (bytes) {
            return write(target, new Blob([bytes], { type: mimeFor(target) }));
          }).then(function () { made++; });
        });
      }, Promise.resolve()).then(function () { return made; });
    });
  }

  /* ---------- the one save every page uses ----------
     Inside a window this writes the file into the filesystem and tells the
     shell it happened; on the plain site it hands the browser a download, so
     nothing on a page reached the ordinary way behaves differently. */
  function inFrame() {
    try { return window.top !== window; } catch (e) { return true; }
  }
  function download(blob, name) {
    var a = document.createElement("a");
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = safeName(name);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function saveFile(data, name, folder) {
    var nm = safeName(name || "file");
    var blob = data instanceof Blob ? data : new Blob([data == null ? "" : data], { type: mimeFor(nm) });
    if (!inFrame()) {
      download(blob, nm);
      return Promise.resolve({ saved: false, downloaded: true, name: nm });
    }
    var dir = normalise(folder || "/Downloads");
    return uniquePath(join(dir, nm)).then(function (p) {
      return write(p, blob, blob.type || mimeFor(nm));
    }).then(function (st) {
      try {
        parent.postMessage({ os: "saved", path: st.path, name: st.name,
                             folder: dir, bytes: st.size }, location.origin);
      } catch (e) {}
      return { saved: true, path: st.path, name: st.name, bytes: st.size };
    }, function (err) {
      /* a filesystem that will not open is not a reason to lose the picture */
      download(blob, nm);
      return { saved: false, downloaded: true, name: nm, error: String(err && err.message || err) };
    });
  }

  /* wiping the filesystem, which Settings offers and nothing else does */
  function reset() {
    return open().then(function (db) {
      var st = tx(db, "readwrite");
      st.clear();
      return done(st);
    }).then(function () {
      dbp = null;
      return open();
    }).then(function () {
      announce("reset", ["/"]);
      return true;
    });
  }

  root.OSFS = {
    ready: function () { return open().then(function () { return true; }); },
    list: list, read: read, readText: readText, readArrayBuffer: readArrayBuffer,
    write: write, mkdir: mkdir, move: move, copy: copy, remove: remove,
    stat: stat, exists: exists, watch: watch, uniquePath: uniquePath,
    trash: trash, emptyTrash: emptyTrash, usage: usage,
    exportZip: exportZip, importZip: importZip, saveFile: saveFile,
    download: download, reset: reset,
    normalise: normalise, dirname: dirname, basename: basename, extname: extname,
    join: join, safeName: safeName, inside: inside,
    mimeFor: mimeFor, isImage: isImage, isText: isText, appFor: appFor,
    fmtBytes: fmtBytes, DEFAULTS: DEFAULTS, TRASH: TRASH
  };
})(typeof window !== "undefined" ? window : this);
