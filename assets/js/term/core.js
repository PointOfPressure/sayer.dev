/* Terminal engine.
   Owns tokenising, expansion, pipelines, the virtual filesystem, the screen, the line
   editor and the pager. Operating systems plug in with Term.register and only ever see
   the ctx object; nothing in here knows which systems exist. The window itself is
   xterm.js (assets/js/vendor/xterm), loaded by the page before this file.
   No dependencies, no network, nothing leaves the browser. */
window.Term = (function () {
  "use strict";

  var STORE_V = 1;

  /* ---------------------------------------------------------------- helpers */

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function has(o, k) { return o != null && Object.prototype.hasOwnProperty.call(o, k); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* private mode */ } }
  function isSpace(c) { return c === " " || c === "\t"; }
  function repeat(s, n) { return n > 0 ? new Array(n + 1).join(s) : ""; }

  /* Errors a command may throw for a normal failure. Callable with or without new,
     because three separate modules will each guess differently. */
  function TermError(message, code) {
    if (!(this instanceof TermError)) { return new TermError(message, code); }
    this.name = "TermError";
    this.message = message == null ? "" : String(message);
    this.code = code == null ? 1 : code;
    try { this.stack = new Error(this.message).stack; } catch (e) { this.stack = ""; }
  }
  TermError.prototype = Object.create(Error.prototype);
  TermError.prototype.constructor = TermError;

  function fsError(reason, path, code) {
    var e = new TermError(reason, code == null ? 1 : code);
    e.path = path;
    return e;
  }

  /* Control-flow signals. Not errors the user should ever see. */
  function Signal(kind, value) { this.kind = kind; this.value = value; }
  function isSignal(e) { return e instanceof Signal; }

  /* ------------------------------------------------------------- registry */

  var registry = [];

  function register(def) {
    if (!def || !def.id) { return; }
    for (var i = 0; i < registry.length; i++) {
      if (registry[i].id === def.id) { registry[i] = def; return; }
    }
    registry.push(def);
  }

  /* -------------------------------------------------------------- paths */

  function normalize(p) {
    var abs = p.charAt(0) === "/";
    var parts = String(p).split("/");
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i];
      if (s === "" || s === ".") { continue; }
      if (s === "..") { if (out.length) { out.pop(); } continue; }
      out.push(s);
    }
    var joined = out.join("/");
    if (abs) { return "/" + joined; }
    return joined;
  }
  function dirOf(p) {
    if (p === "/") { return "/"; }
    var i = p.lastIndexOf("/");
    return i <= 0 ? "/" : p.slice(0, i);
  }
  function baseOf(p) {
    if (p === "/") { return "/"; }
    var i = p.lastIndexOf("/");
    return i < 0 ? p : p.slice(i + 1);
  }
  function joinPath(a, b) { return (a === "/" ? "" : a) + "/" + b; }

  /* ------------------------------------------------------- filesystem */

  /* Flat map of absolute path to node. Flat because it makes persistence, globbing
     and parent validation trivial, and a tree of a few hundred entries never needs
     anything cleverer.
     node = { t:"d"|"f"|"c", c:content, m:mtimeMs, p:permission string, o:owner }
     t:"c" is a device node: d names the behaviour, l is a symlink target. */
  function VFS(opts) {
    this.key = opts.key;
    this.seedFn = opts.seed;
    this.getUser = opts.user;
    this.getHome = opts.home;
    this.getCwd = opts.cwd;
    this.onQuota = opts.onQuota || function () {};
    this.devices = opts.devices === false ? null : (opts.devices || DEVICES);
    this.devOut = opts.devOut || function () {};
    this.devErr = opts.devErr || function () {};
    this.broken = false;
    this.rootDepth = 0;
    this.saveTimer = null;
    this.load();
  }

  var SYS_OWNER = "root";

  /* Device nodes belong to the engine, so `> /dev/null` works on every system that
     has a /dev without a module implementing anything. A def replaces the table to
     change the numbers, or sets devices:false where there is no /dev at all.
     `names` matches on the last path component instead of a directory, which is how
     NUL and CON behave on Windows: reserved in every folder. */
  var DEVICES = {
    dir: "/dev",
    group: SYS_OWNER,
    nodes: {
      "null": { kind: "null", major: 1, minor: 3 },
      zero: { kind: "zero", major: 1, minor: 5 },
      random: { kind: "random", major: 1, minor: 8 },
      urandom: { kind: "random", major: 1, minor: 9 },
      tty: { kind: "tty", major: 5, minor: 0 },
      stdout: { kind: "stdout", link: "/proc/self/fd/1" },
      stderr: { kind: "stderr", link: "/proc/self/fd/2" }
    }
  };
  /* One read of a byte source hands back this much and then stops, because nothing
     in a browser wants the real answer to `cat /dev/zero`. */
  var DEV_CHUNK = 4096;

  function normPerms(v, isDir) {
    if (v == null || v === "") { return isDir ? "rwxr-xr-x" : "rw-r--r--"; }
    if (typeof v === "number") { return numToPerms(v & 511); }
    var s = String(v);
    if (/^[0-7]{3,4}$/.test(s)) { return numToPerms(parseInt(s, 8) & 511); }
    s = s.replace(/^[dl-]/, "");
    return (s + "---------").slice(0, 9);
  }

  VFS.prototype.now = function () { return Date.now(); };

  VFS.prototype.load = function () {
    var raw = lsGet(this.key);
    if (raw) {
      try {
        var data = JSON.parse(raw);
        if (data && data.v === STORE_V && data.n && data.n["/"]) {
          this.nodes = data.n;
          this.ensureDevices();
          return;
        }
      } catch (e) { /* corrupt store, fall through and rebuild */ }
    }
    this.build();
  };

  VFS.prototype.build = function () {
    this.nodes = {};
    this.nodes["/"] = { t: "d", m: this.now(), p: "rwxr-xr-x", o: SYS_OWNER };
    var seed = null;
    try { seed = this.seedFn ? this.seedFn() : null; } catch (e) { seed = null; }
    if (seed) {
      var paths = Object.keys(seed);
      paths.sort(function (a, b) { return a.split("/").length - b.split("/").length || (a < b ? -1 : 1); });
      for (var i = 0; i < paths.length; i++) {
        var p = normalize(paths[i].charAt(0) === "/" ? paths[i] : "/" + paths[i]);
        if (!p) { continue; }
        var d = seed[paths[i]] || {};
        this.ensureParents(p);
        this.nodes[p] = {
          t: d.type === "file" ? "f" : "d",
          c: d.type === "file" ? String(d.content == null ? "" : d.content) : undefined,
          m: d.mtime ? +new Date(d.mtime) : this.now(),
          p: normPerms(d.mode, d.type !== "file"),
          o: d.owner || this.defaultOwner(p),
          g: d.group || undefined
        };
      }
    }
    this.ensureDevices();
    this.save();
  };

  /* Rebuilt on every load, so a stored tree from before they existed still gets them
     and nothing the user did can leave the system without a /dev/null. */
  VFS.prototype.ensureDevices = function () {
    var d = this.devices;
    if (!d || !d.dir) { return; }
    var t = this.now();
    if (!this.nodes[d.dir] || this.nodes[d.dir].t !== "d") {
      this.nodes[d.dir] = { t: "d", m: t, p: "rwxr-xr-x", o: SYS_OWNER };
    }
    for (var name in d.nodes) {
      if (!has(d.nodes, name)) { continue; }
      var spec = d.nodes[name], path = d.dir + "/" + name, old = this.nodes[path];
      this.nodes[path] = {
        t: "c", d: spec.kind, mj: spec.major, mn: spec.minor, l: spec.link || undefined,
        m: old && old.m ? old.m : t,
        p: spec.link ? "rwxrwxrwx" : "rw-rw-rw-",
        o: SYS_OWNER, g: d.group || SYS_OWNER
      };
    }
  };

  /* The device behind a path, or null. Reads and writes are answered from here
     before any permission bit is consulted, so no chmod can break /dev/null. */
  VFS.prototype.deviceAt = function (abs) {
    var d = this.devices;
    if (!d) { return null; }
    if (d.names) {
      var leaf = baseOf(abs).toLowerCase();
      if (has(d.names, leaf)) { return { kind: d.names[leaf] }; }
    }
    if (d.dir && abs.indexOf(d.dir + "/") === 0) {
      var name = abs.slice(d.dir.length + 1);
      if (has(d.nodes, name)) { return d.nodes[name]; }
    }
    return null;
  };

  VFS.prototype.devRead = function (kind) {
    if (kind === "zero") { return repeat("\0", DEV_CHUNK); }
    if (kind === "random") {
      var out = "", i;
      for (i = 0; i < DEV_CHUNK; i++) {
        var b = Math.floor(Math.random() * 256);
        /* an escape byte would be swallowed by the ANSI reader on the way out */
        out += String.fromCharCode(b === 27 ? 28 : b);
      }
      return out;
    }
    return "";
  };

  VFS.prototype.devWrite = function (kind, text) {
    var s = String(text == null ? "" : text);
    if (kind === "stdout" || kind === "tty") { this.devOut(s); }
    else if (kind === "stderr") { this.devErr(s); }
  };

  /* Nothing may be added to or taken out of the device directory. */
  VFS.prototype.devDirGuard = function (abs) {
    var d = this.devices;
    if (d && d.dir && dirOf(abs) === d.dir) { throw fsError("Permission denied", abs); }
  };

  /* Anything inside the home directory belongs to the user, anything else to root.
     That is what makes `touch /etc/x` deny and `touch ~/x` work. */
  VFS.prototype.defaultOwner = function (p) {
    var home = this.getHome ? this.getHome() : "";
    if (home && (p === home || p.indexOf(home + "/") === 0)) { return this.getUser(); }
    return SYS_OWNER;
  };

  VFS.prototype.ensureParents = function (p) {
    var parts = p.split("/").slice(1, -1);
    var cur = "";
    for (var i = 0; i < parts.length; i++) {
      cur += "/" + parts[i];
      if (!this.nodes[cur]) {
        this.nodes[cur] = { t: "d", m: this.now(), p: "rwxr-xr-x", o: this.defaultOwner(cur) };
      }
    }
  };

  VFS.prototype.save = function () {
    var self = this;
    if (this.saveTimer) { clearTimeout(this.saveTimer); }
    this.saveTimer = setTimeout(function () { self.flush(); }, 200);
  };

  VFS.prototype.flush = function () {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    if (this.broken) { return; }
    var json;
    try { json = JSON.stringify({ v: STORE_V, n: this.nodes }); } catch (e) { return; }
    if (json.length > 3000000) {
      this.broken = true;
      this.onQuota("filesystem is too large to save, changes are session only");
      return;
    }
    if (!lsSet(this.key, json)) {
      this.broken = true;
      this.onQuota("could not save the filesystem (storage is full or blocked), changes are session only");
    }
  };

  VFS.prototype.reset = function () {
    lsDel(this.key);
    this.broken = false;
    this.build();
  };

  VFS.prototype.resolve = function (cwd, p) {
    if (arguments.length === 1) { p = cwd; cwd = null; }
    if (p === undefined || p === null || p === "") { return cwd || (this.getCwd ? this.getCwd() : "/"); }
    p = String(p);
    var home = this.getHome ? this.getHome() : "/";
    if (p === "~") { p = home; }
    else if (p.slice(0, 2) === "~/") { p = home + p.slice(1); }
    if (p.charAt(0) !== "/") {
      var base = cwd || (this.getCwd ? this.getCwd() : "/");
      p = (base === "/" ? "" : base) + "/" + p;
    }
    var r = normalize(p);
    return r === "" ? "/" : r;
  };

  VFS.prototype._p = function (p) { return this.resolve(this.getCwd ? this.getCwd() : "/", p); };
  VFS.prototype.node = function (p) { return this.nodes[this._p(p)] || null; };
  VFS.prototype.exists = function (p) { return !!this.node(p); };

  VFS.prototype.sizeOf = function (n) {
    if (n.t === "d") { return 4096; }
    return n.c ? n.c.length : 0;
  };

  /* mode is the POSIX permission bits as a number, the way stat(2) reports them, so
     `mode & 0400` works. modeStr and perms carry the same thing as text. */
  function permsToNum(p) {
    var n = 0;
    for (var i = 0; i < 9; i++) {
      n = n << 1;
      if (p.charAt(i) !== "-" && p.charAt(i) !== "") { n |= 1; }
    }
    return n;
  }
  function numToPerms(n) {
    var chars = "rwxrwxrwx", out = "";
    for (var i = 0; i < 9; i++) {
      out += (n & (1 << (8 - i))) ? chars.charAt(i) : "-";
    }
    return out;
  }

  VFS.prototype.info = function (path, n) {
    var link = n.l || null;
    var lead = link ? "l" : n.t === "d" ? "d" : n.t === "c" ? "c" : "-";
    return {
      name: baseOf(path),
      path: path,
      type: n.t === "d" ? "dir" : "file",
      size: link ? link.length : this.sizeOf(n),
      mtime: new Date(n.m),
      mtimeMs: n.m,
      mode: permsToNum(n.p),
      modeStr: lead + n.p,
      perms: n.p,
      owner: n.o,
      group: n.g || (n.o === SYS_OWNER ? SYS_OWNER : n.o),
      /* devices carry the extra columns ls -l shows in place of a size */
      chr: n.t === "c" && !link,
      device: n.t === "c" ? (n.d || null) : null,
      major: n.mj, minor: n.mn,
      symlink: link
    };
  };

  VFS.prototype.stat = function (p) {
    var abs = this._p(p);
    var n = this.nodes[abs];
    return n ? this.info(abs, n) : null;
  };

  VFS.prototype.isRoot = function () {
    return this.rootDepth > 0 || this.getUser() === SYS_OWNER;
  };

  /* Privilege in one place. A command that has decided the user may act as root runs
     its filesystem work inside this, and every check below it passes. Restores itself
     whether fn returns a value, throws, or returns a promise. */
  VFS.prototype.asRoot = function (fn) {
    var self = this;
    this.rootDepth = (this.rootDepth || 0) + 1;
    var out;
    try {
      out = fn();
    } catch (e) {
      this.rootDepth--;
      throw e;
    }
    if (out && typeof out.then === "function") {
      return out.then(
        function (v) { self.rootDepth--; return v; },
        function (e) { self.rootDepth--; throw e; }
      );
    }
    this.rootDepth--;
    return out;
  };

  VFS.prototype.writable = function (n) {
    if (!n) { return false; }
    if (this.isRoot()) { return true; }
    var u = this.getUser();
    if (n.o === u) { return n.p.charAt(1) === "w"; }
    return n.p.charAt(7) === "w";
  };

  VFS.prototype.needDir = function (abs) {
    var n = this.nodes[abs];
    if (!n) { throw fsError("No such file or directory", abs); }
    if (n.t !== "d") { throw fsError("Not a directory", abs); }
    return n;
  };

  VFS.prototype.read = function (p) {
    var abs = this._p(p);
    var dev = this.deviceAt(abs);
    if (dev) { return this.devRead(dev.kind); }
    var n = this.nodes[abs];
    if (!n) { throw fsError("No such file or directory", abs); }
    if (n.t === "d") { throw fsError("Is a directory", abs); }
    if (!this.isRoot() && n.o !== this.getUser() && n.p.charAt(0) !== "r" && n.p.charAt(6) !== "r") {
      throw fsError("Permission denied", abs);
    }
    return n.c || "";
  };

  VFS.prototype.write = function (p, text) {
    var abs = this._p(p);
    var dev = this.deviceAt(abs);
    if (dev) { this.devWrite(dev.kind, text); return abs; }
    var n = this.nodes[abs];
    if (n && n.t === "d") { throw fsError("Is a directory", abs); }
    if (n && !this.writable(n)) { throw fsError("Permission denied", abs); }
    if (!n) {
      this.devDirGuard(abs);
      var parent = this.nodes[dirOf(abs)];
      if (!parent) { throw fsError("No such file or directory", abs); }
      if (parent.t !== "d") { throw fsError("Not a directory", dirOf(abs)); }
      if (!this.writable(parent)) { throw fsError("Permission denied", abs); }
      this.nodes[abs] = { t: "f", c: "", m: this.now(), p: "rw-r--r--", o: this.getUser() };
      n = this.nodes[abs];
    }
    n.c = String(text == null ? "" : text);
    n.m = this.now();
    this.save();
    return abs;
  };

  VFS.prototype.append = function (p, text) {
    var abs = this._p(p);
    var dev = this.deviceAt(abs);
    if (dev) { this.devWrite(dev.kind, text); return abs; }
    var n = this.nodes[abs];
    if (!n) { return this.write(abs, text); }
    if (n.t === "d") { throw fsError("Is a directory", abs); }
    if (!this.writable(n)) { throw fsError("Permission denied", abs); }
    n.c = (n.c || "") + String(text == null ? "" : text);
    n.m = this.now();
    this.save();
    return abs;
  };

  VFS.prototype.touch = function (p) {
    var abs = this._p(p);
    if (this.nodes[abs]) { this.nodes[abs].m = this.now(); this.save(); return abs; }
    return this.write(abs, "");
  };

  VFS.prototype.list = function (p) {
    var abs = this._p(p);
    this.needDir(abs);
    var prefix = abs === "/" ? "/" : abs + "/";
    var out = [];
    for (var k in this.nodes) {
      if (!has(this.nodes, k) || k === abs || k.indexOf(prefix) !== 0) { continue; }
      if (k.slice(prefix.length).indexOf("/") >= 0) { continue; }
      out.push(this.info(k, this.nodes[k]));
    }
    out.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
    return out;
  };

  VFS.prototype.mkdir = function (p, opts) {
    opts = opts || {};
    var abs = this._p(p);
    if (this.nodes[abs]) {
      if (opts.parents) { return abs; }
      throw fsError("File exists", abs);
    }
    this.devDirGuard(abs);
    var parent = dirOf(abs);
    if (!this.nodes[parent]) {
      if (!opts.parents) { throw fsError("No such file or directory", abs); }
      this.mkdir(parent, opts);
    }
    var pn = this.nodes[parent];
    if (pn.t !== "d") { throw fsError("Not a directory", parent); }
    if (!this.writable(pn)) { throw fsError("Permission denied", abs); }
    this.nodes[abs] = { t: "d", m: this.now(), p: "rwxr-xr-x", o: this.getUser() };
    this.save();
    return abs;
  };

  VFS.prototype.children = function (abs) {
    var prefix = abs === "/" ? "/" : abs + "/";
    var out = [];
    for (var k in this.nodes) {
      if (has(this.nodes, k) && k !== abs && k.indexOf(prefix) === 0) { out.push(k); }
    }
    return out;
  };

  VFS.prototype.rm = function (p, opts) {
    opts = opts || {};
    var abs = this._p(p);
    var n = this.nodes[abs];
    if (!n) {
      if (opts.force) { return; }
      throw fsError("No such file or directory", abs);
    }
    if (abs === "/") { throw fsError("Permission denied", abs); }
    if (n.t === "c") { throw fsError("Operation not permitted", abs); }
    var parent = this.nodes[dirOf(abs)];
    if (!this.writable(parent) || !this.writable(n)) { throw fsError("Permission denied", abs); }
    if (n.t === "d") {
      var kids = this.children(abs);
      if (kids.length && !opts.recursive) { throw fsError("Directory not empty", abs); }
      if (!opts.recursive) { throw fsError("Is a directory", abs); }
      for (var i = 0; i < kids.length; i++) { delete this.nodes[kids[i]]; }
    }
    delete this.nodes[abs];
    this.save();
  };

  VFS.prototype.mv = function (from, to) {
    var a = this._p(from), b = this._p(to);
    var n = this.nodes[a];
    if (!n) { throw fsError("No such file or directory", a); }
    if (a === b) { return b; }
    if (n.t === "c") { throw fsError("Operation not permitted", a); }
    this.devDirGuard(b);
    var target = this.nodes[b];
    if (target && target.t === "d") { b = joinPath(b, baseOf(a)); target = this.nodes[b]; }
    if (b.indexOf(a + "/") === 0) { throw fsError("cannot move a directory into itself", a); }
    var parent = this.nodes[dirOf(b)];
    if (!parent) { throw fsError("No such file or directory", b); }
    if (!this.writable(parent)) { throw fsError("Permission denied", b); }
    if (target && target.t === "d") { throw fsError("Is a directory", b); }
    if (!this.writable(this.nodes[dirOf(a)])) { throw fsError("Permission denied", a); }
    var moving = [[a, b]];
    if (n.t === "d") {
      var kids = this.children(a);
      for (var i = 0; i < kids.length; i++) { moving.push([kids[i], b + kids[i].slice(a.length)]); }
    }
    for (var j = 0; j < moving.length; j++) {
      this.nodes[moving[j][1]] = this.nodes[moving[j][0]];
      delete this.nodes[moving[j][0]];
    }
    this.nodes[b].m = this.now();
    this.save();
    return b;
  };

  VFS.prototype.cp = function (from, to, opts) {
    opts = opts || {};
    var a = this._p(from), b = this._p(to);
    var n = this.nodes[a];
    if (!n) { throw fsError("No such file or directory", a); }
    if (n.t === "d" && !opts.recursive) { throw fsError("Is a directory", a); }
    var target = this.nodes[b];
    if (target && target.t === "d") { b = joinPath(b, baseOf(a)); target = this.nodes[b]; }
    if (n.t === "d" && b.indexOf(a + "/") === 0) { throw fsError("cannot copy a directory into itself", a); }
    var parent = this.nodes[dirOf(b)];
    if (!parent) { throw fsError("No such file or directory", b); }
    if (!this.writable(parent)) { throw fsError("Permission denied", b); }
    var self = this;
    function clone(src, dst) {
      var s = self.nodes[src];
      self.nodes[dst] = { t: s.t, c: s.c, m: self.now(), p: s.p, o: self.getUser() };
    }
    clone(a, b);
    if (n.t === "d") {
      var kids = this.children(a);
      for (var i = 0; i < kids.length; i++) { clone(kids[i], b + kids[i].slice(a.length)); }
    }
    this.save();
    return b;
  };

  /* Accepts 0o755, "755", or "rwxr-xr-x", because every caller guesses differently.
     Only the owner and root may change a mode, which is what stops `chmod 777
     /etc/hosts` from undoing the rest of the privilege model. */
  VFS.prototype.chmod = function (p, perms) {
    var abs = this._p(p), n = this.nodes[abs];
    if (!n) { throw fsError("No such file or directory", abs); }
    if (n.t === "c") { throw fsError("Operation not permitted", abs); }
    if (!this.isRoot() && n.o !== this.getUser()) { throw fsError("Operation not permitted", abs); }
    if (typeof perms === "number") { n.p = numToPerms(perms & 511); }
    else if (/^[0-7]{3,4}$/.test(String(perms))) { n.p = numToPerms(parseInt(String(perms), 8) & 511); }
    else { n.p = (String(perms).replace(/^[dl-]/, "") + "---------").slice(0, 9); }
    this.save();
  };
  VFS.prototype.chown = function (p, owner, group) {
    var abs = this._p(p), n = this.nodes[abs];
    if (!n) { throw fsError("No such file or directory", abs); }
    if (n.t === "c") { throw fsError("Operation not permitted", abs); }
    /* handing a file to somebody else is root's alone; the owner may still set the
       group, the same as chgrp(1) */
    if (!this.isRoot() && (n.o !== this.getUser() || (owner != null && owner !== "" && String(owner) !== n.o))) {
      throw fsError("Operation not permitted", abs);
    }
    if (owner != null && owner !== "") { n.o = String(owner); }
    if (group != null && group !== "") { n.g = String(group); }
    this.save();
  };
  /* Total bytes stored, so an OS can print something plausible for df or du. */
  VFS.prototype.bytes = function () {
    var t = 0;
    for (var k in this.nodes) { if (has(this.nodes, k)) { t += this.sizeOf(this.nodes[k]); } }
    return t;
  };

  /* --------------------------------------------------------------- colours */

  /* The sixteen ANSI colours, on true black. The two that are grey on most
     terminals, white and bright black, are near white here: the site has no grey
     text, and a terminal is nothing but text. Black stays black so black on a
     coloured background still reads. */
  var PAL = [
    "#000000", "#ff6b60", "#5ad469", "#e3c05c", "#5fa8f5", "#c887f0", "#5ecfcf", "#ededf0",
    "#ededf0", "#ff8f85", "#84e990", "#f0d489", "#8cc4ff", "#dfaeff", "#93e6e6", "#ffffff"
  ];

  function siteColour(name, fallback) {
    try {
      var v = window.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return v || fallback;
    } catch (e) { return fallback; }
  }

  /* An OS may name its own foreground and accent; anything it leaves out is the
     site's. The accent is the cursor, the same colour as the dot in the title bar. */
  function xtermTheme(theme) {
    var t = theme || {};
    var fg = t.fg || siteColour("--text", "#ffffff");
    return {
      foreground: fg, background: "#000000",
      cursor: t.accent || fg, cursorAccent: "#000000",
      selectionBackground: "rgba(255,255,255,0.3)", selectionInactiveBackground: "rgba(255,255,255,0.18)",
      scrollbarSliderBackground: "rgba(255,255,255,0.14)",
      scrollbarSliderHoverBackground: "rgba(255,255,255,0.24)",
      scrollbarSliderActiveBackground: "rgba(255,255,255,0.32)",
      black: PAL[0], red: PAL[1], green: PAL[2], yellow: PAL[3],
      blue: PAL[4], magenta: PAL[5], cyan: PAL[6], white: PAL[7],
      brightBlack: PAL[8], brightRed: PAL[9], brightGreen: PAL[10], brightYellow: PAL[11],
      brightBlue: PAL[12], brightMagenta: PAL[13], brightCyan: PAL[14], brightWhite: PAL[15]
    };
  }

  /* SGR 2, faint, is taken out on the way in. xterm.js draws it at half strength
     and has no setting to stop that, and the site has no dimmed text. Everything
     else in the sequence stays, including a 2 that is part of a 38;2 colour. */
  function undimParams(p) {
    if (p === "") { return p; }
    var parts = p.split(";"), out = [], i = 0;
    while (i < parts.length) {
      var v = parts[i];
      if ((v === "38" || v === "48" || v === "58") && (parts[i + 1] === "5" || parts[i + 1] === "2")) {
        var n = parts[i + 1] === "5" ? 3 : 5;
        for (var j = 0; j < n && i < parts.length; j++, i++) { out.push(parts[i]); }
        continue;
      }
      if (v !== "2" && v !== "02") { out.push(v); }
      i++;
    }
    return out.length ? out.join(";") : null;
  }
  function undim(s) {
    s = String(s);
    if (s.indexOf("\x1b[") < 0) { return s; }
    return s.replace(/\x1b\[([0-9;:]*)m/g, function (all, p) {
      var q = undimParams(p);
      return q === null ? "" : "\x1b[" + q + "m";
    });
  }
  /* The same for a stream that may cut a sequence in half: an unfinished one at the
     end of a chunk is held for the next. */
  function Undimmer() { this.hold = ""; }
  Undimmer.prototype.feed = function (s) {
    s = this.hold + s;
    this.hold = "";
    var i = s.lastIndexOf("\x1b");
    if (i >= 0 && /^\x1b(\[[0-9;:]*)?$/.test(s.slice(i))) { this.hold = s.slice(i); s = s.slice(0, i); }
    return undim(s);
  };
  Undimmer.prototype.flush = function () { var h = this.hold; this.hold = ""; return h; };

  /* ----------------------------------------------------------- cell widths */

  /* How many cells a character takes, the way xterm.js counts them by default
     (Unicode 6): wide East Asian forms take two, combining marks none. The line
     editor needs it to know where the cursor is once a line has wrapped. */
  function cellWidth(cp) {
    if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) { return 0; }
    if ((cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) ||
        (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0xfeff) { return 0; }
    if (cp >= 0x1100 && (cp <= 0x115f || cp === 0x2329 || cp === 0x232a ||
        (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) || (cp >= 0xac00 && cp <= 0xd7a3) ||
        (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) ||
        (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) ||
        (cp >= 0x20000 && cp <= 0x2fffd) || (cp >= 0x30000 && cp <= 0x3fffd))) { return 2; }
    return 1;
  }
  function textWidth(s) {
    var w = 0;
    for (var i = 0; i < s.length; i++) {
      var cp = s.codePointAt(i);
      if (cp > 0xffff) { i++; }
      w += cellWidth(cp);
    }
    return w;
  }
  var ANSI_RE = /\x1b\[[0-9;:?<=>]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[^\[\]]/g;
  function stripAnsi(s) { return String(s).replace(ANSI_RE, ""); }

  /* The colour a piece of text leaves switched on: every SGR since the last
     reset, so a row drawn on its own can start in the colour it was in. */
  function sgrStep(state, seq, params) {
    if (params === "" || params === "0" || /^0;/.test(params)) { return seq; }
    return state + seq;
  }
  function sgrState(text) {
    var state = "", re = /\x1b\[([0-9;:]*)m/g, m;
    while ((m = re.exec(text))) { state = sgrStep(state, m[0], m[1]); }
    return state;
  }

  /* Break ANSI text into rows no wider than the window, each carrying the colour
     it starts in, for the pager. Escapes other than colour are dropped. */
  function pagerRows(text, cols) {
    var rows = [], state = "", start = "", cur = "", plain = "", w = 0;
    function push() { rows.push({ s: start + cur, p: plain }); cur = ""; plain = ""; w = 0; start = state; }
    function put(ch, cw) {
      if (cw && w + cw > cols) { push(); }
      cur += ch; plain += ch; w += cw;
    }
    var i = 0, n = text.length;
    while (i < n) {
      var ch = text.charAt(i);
      if (ch === "\n") { push(); i++; continue; }
      if (ch === "\r") { cur = ""; plain = ""; w = 0; i++; continue; }
      if (ch === "\x1b") {
        var head = text.slice(i, i + 256);
        var m = /^\x1b\[([0-9;:]*)m/.exec(head);
        if (m) { state = sgrStep(state, m[0], m[1]); cur += m[0]; i += m[0].length; continue; }
        ANSI_RE.lastIndex = 0;
        var o = ANSI_RE.exec(head);
        i += o && o.index === 0 ? o[0].length : 1;
        continue;
      }
      if (ch === "\t") {
        var sp = 8 - (w % 8);
        for (var k = 0; k < sp; k++) { put(" ", 1); }
        i++;
        continue;
      }
      var cp = text.codePointAt(i), len = cp > 0xffff ? 2 : 1;
      if (cp >= 32 && cp !== 127) { put(text.substr(i, len), cellWidth(cp)); }
      i += len;
    }
    push();
    if (rows.length > 1 && rows[rows.length - 1].p === "" && text.charAt(n - 1) === "\n") { rows.pop(); }
    return rows;
  }

  /* ----------------------------------------------------------------- views */

  /* The window is xterm.js. A view is one xterm in one box: the simulated systems
     share the first, and a system that needs a screen of its own (the real
     machine) asks for another, which keeps its picture while it is out of sight.
     Font, cursor and scrollback are set on every view at once, so the two never
     disagree about what the settings say. */
  var XT_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';

  function reducedMotion() {
    try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; }
  }

  function View(host, opts) {
    var self = this;
    opts = opts || {};
    this.host = host;
    this.theme = opts.theme || null;
    var xt = this.xt = new window.Terminal({
      fontFamily: XT_FONT,
      fontSize: opts.fontSize || 13.5,
      lineHeight: 1.3,
      cursorStyle: opts.cursor || "block",
      cursorBlink: !reducedMotion(),
      cursorInactiveStyle: "outline",
      scrollback: opts.scrollback || 2000,
      convertEol: !!opts.convertEol,
      drawBoldTextInBrightColors: false,
      minimumContrastRatio: 1,
      macOptionIsMeta: false,
      theme: xtermTheme(this.theme)
    });
    this.fitter = window.FitAddon ? new window.FitAddon.FitAddon() : null;
    if (this.fitter) { xt.loadAddon(this.fitter); }
    xt.open(host);
    /* WebGL where the browser has it; xterm's own DOM renderer otherwise, and
       again if the GPU drops the context later. */
    this.renderer = "dom";
    if (window.WebglAddon && !opts.dom) {
      try {
        var gl = new window.WebglAddon.WebglAddon();
        gl.onContextLoss(function () {
          try { gl.dispose(); } catch (e) { /* already gone */ }
          self.renderer = "dom";
        });
        xt.loadAddon(gl);
        this.renderer = "webgl";
      } catch (e) { this.renderer = "dom"; }
    }
    this.fit();
    var frame = 0;
    if (window.ResizeObserver) {
      this.ro = new ResizeObserver(function () {
        if (frame) { return; }
        frame = requestAnimationFrame(function () { frame = 0; self.fit(); });
      });
      this.ro.observe(host);
    }
    this.touch();
  }

  /* A hidden box measures nothing, and fitting to nothing would leave a
     one-row terminal behind, so a view out of sight keeps its size. */
  View.prototype.fit = function () {
    if (!this.fitter || !this.host.clientWidth || !this.host.clientHeight) { return; }
    if (this.beforeFit) {
      var d = null;
      try { d = this.fitter.proposeDimensions(); } catch (e) { d = null; }
      if (!d || isNaN(d.cols) || isNaN(d.rows) || (d.cols === this.xt.cols && d.rows === this.xt.rows)) { return; }
      if (this.beforeFit()) { return; }
    }
    this.fitNow();
  };
  View.prototype.fitNow = function () {
    try { this.fitter.fit(); } catch (e) { /* not rendered yet */ }
  };

  /* xterm.js has no touch scrolling of its own, and a tap has to bring the
     keyboard up on a phone, which only happens inside the touch itself. */
  View.prototype.touch = function () {
    var xt = this.xt, host = this.host;
    var y0 = null, moved = 0, acc = 0;
    function cellH() {
      var scr = host.querySelector(".xterm-screen");
      return scr && xt.rows ? Math.max(8, scr.clientHeight / xt.rows) : 18;
    }
    host.addEventListener("touchstart", function (e) {
      if (e.touches.length !== 1) { y0 = null; return; }
      y0 = e.touches[0].clientY; moved = 0; acc = 0;
    }, { passive: true });
    host.addEventListener("touchmove", function (e) {
      if (y0 === null || e.touches.length !== 1) { return; }
      var y = e.touches[0].clientY, dy = y0 - y;
      y0 = y;
      moved += Math.abs(dy);
      var b = xt.buffer.active;
      if (!b.baseY) { return; }
      var atTop = b.viewportY <= 0 && dy < 0, atEnd = b.viewportY >= b.baseY && dy > 0;
      if (atTop || atEnd) { return; }
      if (e.cancelable) { e.preventDefault(); }
      acc += dy / cellH();
      var n = acc < 0 ? Math.ceil(acc) : Math.floor(acc);
      if (n) { acc -= n; xt.scrollLines(n); }
    }, { passive: false });
    host.addEventListener("touchend", function () {
      if (y0 !== null && moved < 10) { xt.focus(); }
      y0 = null;
    }, { passive: true });
  };

  /* ---------------------------------------------------------------- screen */

  /* What a command writes to. Everything goes through the terminal's output,
     which keeps the line being edited out of the way of text arriving while it
     is on screen. */
  function Screen(term, view) {
    this.term = term;
    this.view = view;
    this.xt = view.xt;
  }
  Screen.prototype.write = function (text) {
    if (text == null || text === "") { return; }
    this.term.output(String(text));
  };
  Screen.prototype.writeLine = function (text) { this.write(text + "\n"); };
  /* Everything goes, scrollback included, the way clear has always worked here. */
  Screen.prototype.clear = function () {
    this.xt.write("\x1b[0m\x1b[H\x1b[2J\x1b[3J");
    this.term.drawn = null;
    this.term.atLineStart = true;
  };
  Screen.prototype.setScrollback = function (n) { this.term.setScrollback(n); };
  Screen.prototype.measure = function () { this.view.fit(); };
  Object.defineProperty(Screen.prototype, "cols", { get: function () { return this.xt.cols; } });
  Object.defineProperty(Screen.prototype, "rows", { get: function () { return this.xt.rows; } });

  /* ----------------------------------------------------------- tokenizer */

  /* Longest first, so <<< is never read as two redirections. Here-documents are
     deliberately absent, which leaves << a syntax error the way it looks. */
  var OPERATORS = ["2>>", "2>", "&>", "&&", "||", ">>", "<<<", "|", ";", ">", "<", "&"];

  function matchOp(src, i, atWordStart) {
    for (var k = 0; k < OPERATORS.length; k++) {
      var op = OPERATORS[k];
      if (src.substr(i, op.length) === op) {
        /* `2>` is a redirection only when the 2 begins a word, so `echo a2 > f` and
           `echo 2> f` both behave the way bash does */
        if (op.charAt(0) === "2" && !atWordStart) { continue; }
        return op;
      }
    }
    return null;
  }

  /* Skip a balanced $( ) or ` ` or ${ } group so the tokenizer keeps it in one word. */
  function skipGroup(src, i) {
    var open = src.charAt(i);
    if (open === "`") {
      var j = i + 1;
      while (j < src.length && src.charAt(j) !== "`") { j += src.charAt(j) === "\\" ? 2 : 1; }
      return Math.min(j + 1, src.length);
    }
    var close = open === "(" ? ")" : "}";
    var depth = 0, k = i;
    while (k < src.length) {
      var c = src.charAt(k);
      if (c === "\\") { k += 2; continue; }
      if (c === "'" || c === '"') {
        var q = c; k++;
        while (k < src.length && src.charAt(k) !== q) { k += (q === '"' && src.charAt(k) === "\\") ? 2 : 1; }
        k++;
        continue;
      }
      if (c === open) { depth++; }
      else if (c === close) { depth--; if (depth === 0) { return k + 1; } }
      k++;
    }
    return src.length;
  }

  /* opts.escapes false means a backslash is an ordinary character outside quotes,
     which is the only way `cd C:\Windows\System32` can survive tokenising. */
  function tokenize(src, opts) {
    var escapes = !opts || opts.escapes !== false;
    var toks = [], i = 0, n = src.length, parts = null;

    /* Runs of the same quoting kind have to end up in one part, or `$HOME` arrives as
       five separate parts and the expander never sees a name after the dollar. */
    function push(q, t) {
      if (!parts) { parts = []; }
      if (t === "") { return; }
      var last = parts[parts.length - 1];
      if (last && last.q === q) { last.t += t; return; }
      parts.push({ q: q, t: t });
    }
    function endWord() { if (parts) { toks.push({ type: "word", parts: parts }); parts = null; } }

    while (i < n) {
      var c = src.charAt(i);
      if (isSpace(c)) { endWord(); i++; continue; }
      if (c === "#" && !parts) { break; }
      var op = matchOp(src, i, !parts);
      /* the & of `2>&1` belongs to the target, not to a separator */
      if (op === "&" && /^[0-9]/.test(src.charAt(i + 1)) && !parts &&
          toks.length && toks[toks.length - 1].type === "op" &&
          toks[toks.length - 1].value.slice(-1) === ">") { op = null; }
      if (op) { endWord(); toks.push({ type: "op", value: op }); i += op.length; continue; }
      if (c === "'") {
        var e = src.indexOf("'", i + 1);
        if (e < 0) { throw new TermError("unexpected EOF while looking for matching `''", 2); }
        if (!parts) { parts = []; }
        parts.push({ q: "s", t: src.slice(i + 1, e) });
        i = e + 1;
        continue;
      }
      if (c === '"') {
        var j = i + 1, buf = "";
        while (j < n) {
          var d = src.charAt(j);
          if (d === "\\" && escapes) { buf += d + src.charAt(j + 1); j += 2; continue; }
          if (d === '"') { break; }
          if (d === "$" && (src.charAt(j + 1) === "(" || src.charAt(j + 1) === "{")) {
            var end = skipGroup(src, j + 1);
            buf += src.slice(j, end); j = end; continue;
          }
          if (d === "`") { var eb = skipGroup(src, j); buf += src.slice(j, eb); j = eb; continue; }
          buf += d; j++;
        }
        if (j >= n) { throw new TermError('unexpected EOF while looking for matching `"\'', 2); }
        if (!parts) { parts = []; }
        parts.push({ q: "d", t: buf });
        i = j + 1;
        continue;
      }
      if (c === "\\" && escapes) {
        if (i + 1 < n) { push("e", src.charAt(i + 1)); i += 2; }
        else { i++; }
        if (!parts) { parts = []; }
        continue;
      }
      if (c === "$" && (src.charAt(i + 1) === "(" || src.charAt(i + 1) === "{")) {
        var g = skipGroup(src, i + 1);
        push("n", src.slice(i, g));
        i = g;
        continue;
      }
      if (c === "`") { var gb = skipGroup(src, i); push("n", src.slice(i, gb)); i = gb; continue; }
      push("n", c);
      i++;
    }
    endWord();
    return toks;
  }

  function tokOpts(S) {
    return { escapes: S.def.backslashEscapes !== false };
  }

  /* -------------------------------------------------------------- parser */

  function parse(toks) {
    var items = [], i = 0;

    function parsePipeline() {
      var stages = [];
      for (;;) {
        var cmd = { words: [], redirs: [] };
        for (;;) {
          var t = toks[i];
          if (!t) { break; }
          if (t.type === "op") {
            if (t.value === ">" || t.value === ">>" || t.value === "<" || t.value === "<<<" ||
                t.value === "2>" || t.value === "2>>" || t.value === "&>") {
              i++;
              var target = toks[i];
              if (!target || target.type !== "word") {
                throw new TermError("syntax error near unexpected token `" + (target ? target.value : "newline") + "'", 2);
              }
              i++;
              cmd.redirs.push({ op: t.value, target: target });
              continue;
            }
            break;
          }
          cmd.words.push(t);
          i++;
        }
        if (!cmd.words.length && !cmd.redirs.length) {
          if (stages.length) { throw new TermError("syntax error near unexpected token `|'", 2); }
        } else {
          stages.push(cmd);
        }
        if (toks[i] && toks[i].type === "op" && toks[i].value === "|") { i++; continue; }
        break;
      }
      return stages;
    }

    var joiner = null;
    while (i < toks.length) {
      var stages = parsePipeline();
      if (stages.length) { items.push({ join: joiner, stages: stages }); }
      var t = toks[i];
      if (!t) { break; }
      if (t.type === "op" && (t.value === "&&" || t.value === "||" || t.value === ";" || t.value === "&")) {
        /* there are no background jobs here, so a trailing & just separates */
        joiner = t.value === "&" ? ";" : t.value;
        i++;
        if (!stages.length && joiner !== ";") {
          throw new TermError("syntax error near unexpected token `" + joiner + "'", 2);
        }
        continue;
      }
      throw new TermError("syntax error near unexpected token `" + (t.value || "") + "'", 2);
    }
    return items;
  }

  /* ------------------------------------------------------------ arithmetic */

  function arith(src, env) {
    var s = String(src), i = 0;
    function ws() { while (i < s.length && /\s/.test(s.charAt(i))) { i++; } }
    function num(v) { return isFinite(v) ? v : 0; }
    function primary() {
      ws();
      var c = s.charAt(i);
      if (c === "(") { i++; var v = orExpr(); ws(); if (s.charAt(i) === ")") { i++; } return v; }
      if (c === "-") { i++; return -primary(); }
      if (c === "+") { i++; return primary(); }
      if (c === "!") { i++; return primary() ? 0 : 1; }
      if (c === "~") { i++; return ~primary(); }
      var m = /^(0x[0-9a-fA-F]+|[0-9]+)/.exec(s.slice(i));
      if (m) { i += m[0].length; return num(parseInt(m[0], 10)); }
      var v2 = /^\$?[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
      if (v2) {
        i += v2[0].length;
        var name = v2[0].replace(/^\$/, "");
        return num(parseInt(env[name], 10)) || 0;
      }
      throw new TermError("syntax error in expression", 1);
    }
    function mul() {
      var v = primary();
      for (;;) {
        ws();
        var c = s.charAt(i);
        if (c === "*") { i++; v = v * primary(); }
        else if (c === "/") { i++; var d = primary(); if (d === 0) { throw new TermError("division by 0", 1); } v = Math.trunc(v / d); }
        else if (c === "%") { i++; var d2 = primary(); if (d2 === 0) { throw new TermError("division by 0", 1); } v = v % d2; }
        else { return v; }
      }
    }
    function add() {
      var v = mul();
      for (;;) {
        ws();
        var c = s.charAt(i);
        if (c === "+") { i++; v = v + mul(); }
        else if (c === "-") { i++; v = v - mul(); }
        else { return v; }
      }
    }
    function cmp() {
      var v = add();
      for (;;) {
        ws();
        var two = s.substr(i, 2);
        if (two === "<=") { i += 2; v = v <= add() ? 1 : 0; }
        else if (two === ">=") { i += 2; v = v >= add() ? 1 : 0; }
        else if (two === "==") { i += 2; v = v === add() ? 1 : 0; }
        else if (two === "!=") { i += 2; v = v !== add() ? 1 : 0; }
        else if (s.charAt(i) === "<") { i++; v = v < add() ? 1 : 0; }
        else if (s.charAt(i) === ">") { i++; v = v > add() ? 1 : 0; }
        else { return v; }
      }
    }
    function andExpr() {
      var v = cmp();
      for (;;) { ws(); if (s.substr(i, 2) === "&&") { i += 2; var r = cmp(); v = (v && r) ? 1 : 0; } else { return v; } }
    }
    function orExpr() {
      var v = andExpr();
      for (;;) { ws(); if (s.substr(i, 2) === "||") { i += 2; var r = andExpr(); v = (v || r) ? 1 : 0; } else { return v; } }
    }
    var out = orExpr();
    return Math.trunc(out) || 0;
  }

  /* -------------------------------------------------------------- globbing */

  function segRegex(text, mask) {
    var re = "";
    for (var i = 0; i < text.length; i++) {
      var c = text.charAt(i);
      if (mask[i] === "u") {
        if (c === "*") { re += "[^/]*"; continue; }
        if (c === "?") { re += "[^/]"; continue; }
        if (c === "[") {
          var j = i + 1, neg = false, body = "";
          if (text.charAt(j) === "!" || text.charAt(j) === "^") { neg = true; j++; }
          if (text.charAt(j) === "]") { body += "\\]"; j++; }
          while (j < text.length && text.charAt(j) !== "]") {
            var cc = text.charAt(j);
            body += /[\\^\]]/.test(cc) ? "\\" + cc : cc;
            j++;
          }
          if (j < text.length) { re += "[" + (neg ? "^" : "") + body + "]"; i = j; continue; }
        }
      }
      re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    return new RegExp("^" + re + "$");
  }

  function hasGlob(text, mask) {
    for (var i = 0; i < text.length; i++) {
      if (mask[i] === "u" && (text.charAt(i) === "*" || text.charAt(i) === "?" || text.charAt(i) === "[")) { return true; }
    }
    return false;
  }

  function globField(text, mask, fs, cwd) {
    if (!hasGlob(text, mask)) { return null; }
    var abs = text.charAt(0) === "/";
    var segs = [], mSegs = [], curT = "", curM = "";
    for (var i = 0; i < text.length; i++) {
      if (text.charAt(i) === "/") { segs.push(curT); mSegs.push(curM); curT = ""; curM = ""; }
      else { curT += text.charAt(i); curM += mask[i]; }
    }
    segs.push(curT); mSegs.push(curM);
    if (abs) { segs.shift(); mSegs.shift(); }

    var bases = [{ real: abs ? "/" : cwd, shown: abs ? "" : "" }];
    for (var s = 0; s < segs.length; s++) {
      var pat = segs[s], pm = mSegs[s];
      var next = [];
      var last = s === segs.length - 1;
      for (var b = 0; b < bases.length; b++) {
        var base = bases[b];
        if (pat === "") { continue; }
        if (!hasGlob(pat, pm)) {
          var childPath = base.real === "/" ? "/" + pat : base.real + "/" + pat;
          if (fs.nodes[childPath]) {
            next.push({ real: childPath, shown: base.shown ? base.shown + "/" + pat : pat });
          }
          continue;
        }
        var entries;
        try { entries = fs.list(base.real); } catch (e) { continue; }
        var rx = segRegex(pat, pm);
        var wantHidden = pat.charAt(0) === ".";
        for (var e2 = 0; e2 < entries.length; e2++) {
          var name = entries[e2].name;
          if (!wantHidden && name.charAt(0) === ".") { continue; }
          if (!rx.test(name)) { continue; }
          if (!last && entries[e2].type !== "dir") { continue; }
          next.push({
            real: base.real === "/" ? "/" + name : base.real + "/" + name,
            shown: base.shown ? base.shown + "/" + name : name
          });
        }
      }
      bases = next;
      if (!bases.length) { return null; }
    }
    var out = bases.map(function (x) { return abs ? x.real : x.shown; });
    out.sort();
    return out.length ? out : null;
  }

  /* --------------------------------------------------------------- session */

  function Session(term, def, variant, shell) {
    this.term = term;
    this.def = def;
    this.variant = variant || null;
    this.shell = shell || (def.shells && def.shells[0]) || "sh";
    this.user = (variant && variant.user) || def.user || (def.env && def.env.USER) || "sayer";
    this.host = (variant && variant.host) || def.host || (def.env && def.env.HOSTNAME) || "sayer";
    this.exitCode = 0;
    this.cancelled = false;
    this.depth = 0;
    this.aliases = {};
    this.history = [];
    this.ended = false;

    var self = this;
    var baseEnv = {};
    var srcEnv = def.env || {};
    for (var k in srcEnv) { if (has(srcEnv, k)) { baseEnv[k] = String(srcEnv[k]); } }
    if (!baseEnv.HOME) { baseEnv.HOME = "/home/" + this.user; }
    if (!baseEnv.USER) { baseEnv.USER = this.user; }
    this.autoShellEnv = !baseEnv.SHELL;
    if (!baseEnv.SHELL) { baseEnv.SHELL = "/bin/" + this.shell; }
    if (!baseEnv.PWD) { baseEnv.PWD = baseEnv.HOME; }
    if (!baseEnv.TERM) { baseEnv.TERM = "xterm-256color"; }
    this.env = baseEnv;
    this.cwd = baseEnv.HOME;

    var fsKey = "sayer:term:fs:" + def.id + (variant && def.variants && def.variants[0] &&
      variant.id !== def.variants[0].id ? "." + variant.id : "");
    this.fs = new VFS({
      key: fsKey,
      user: function () { return self.effUser || self.user; },
      home: function () { return self.env.HOME || "/"; },
      cwd: function () { return self.cwd; },
      onQuota: function (msg) { term.warn(msg); },
      devices: def.devices === undefined ? DEVICES : def.devices,
      devOut: function (s) { term.sink.write(s); },
      devErr: function (s) { term.sink.write("\x1b[2m\x1b[31m" + s + "\x1b[0m"); },
      seed: function () {
        if (typeof def.fs !== "function") { return null; }
        return def.fs(self.seedCtx());
      }
    });
    if (!this.fs.exists(this.cwd)) {
      if (this.fs.exists(this.env.HOME)) { this.cwd = this.env.HOME; }
      else { this.cwd = "/"; }
    }
    this.env.PWD = this.cwd;

    var al = def.aliases || {};
    for (var a in al) { if (has(al, a)) { this.aliases[a] = String(al[a]); } }

    this.histKey = "sayer:term:hist:" + def.id;
    try {
      var raw = lsGet(this.histKey);
      if (raw) { this.history = JSON.parse(raw) || []; }
    } catch (e) { this.history = []; }
  }

  /* The ctx handed to prompt, motd, fs and a command's complete: everything a command
     gets except the per-run streams. fs is undefined only while the tree is being
     seeded, which is the one moment it cannot exist yet. */
  Session.prototype.seedCtx = function () {
    var self = this;
    var term = this.term;
    var ctx = {
      _session: this,
      fs: this.fs,
      env: this.env, user: this.user, host: this.host, cwd: this.cwd,
      os: this.def, variant: this.variant, shell: this.shell,
      home: this.env.HOME, stdin: "",
      isTTY: true, tty: true, piped: false, pipe: false, stdout: { isTTY: true },
      write: function (s) { term.screen.write(s); },
      err: function (s) { term.screen.write("\x1b[2m\x1b[31m" + s + (String(s).slice(-1) === "\n" ? "" : "\n") + "\x1b[0m"); },
      exit: function () {},
      chdir: function (p) { return self.chdir(p); },
      setShell: function (n) { return self.setShell(n); },
      builtin: function (n) { return has(BUILTINS, n) ? BUILTINS[n] : null; },
      asRoot: function (fn) { return self.fs.asRoot(fn); },
      setUser: function (name) { self.effUser = name && name !== self.user ? String(name) : null; return self.fs.getUser(); },
      flags: makeFlags,
      TermError: TermError,
      term: {
        clear: function () { term.screen.clear(); },
        write: function (s) { term.screen.write(s); },
        ask: function (p, o) { return term.ask(p, o); },
        raw: function (h) { return term.raw(h); },
        page: function (t) { return term.page(t); }
      }
    };
    Object.defineProperty(ctx, "effectiveUser", { get: function () { return self.fs.getUser(); }, enumerable: true });
    Object.defineProperty(ctx.term, "cols", { get: function () { return term.screen.cols; }, enumerable: true });
    Object.defineProperty(ctx.term, "rows", { get: function () { return term.screen.rows; }, enumerable: true });
    return ctx;
  };

  Session.prototype.saveHistory = function () {
    var keep = this.history.slice(-500);
    lsSet(this.histKey, JSON.stringify(keep));
  };

  /* cmd.exe and PowerShell do not care about case. A def says so once and the engine
     stops caring too, rather than every module registering both spellings. */
  Session.prototype.ciEnabled = function () {
    return this.def.caseInsensitive === true || this.def.caseSensitive === false;
  };

  /* lower case name -> the spelling the module registered first, which is the one
     worth showing in help and completion */
  Session.prototype.ciIndex = function () {
    if (this._ci) { return this._ci; }
    var idx = { cmd: {}, bi: {} }, k;
    var cmds = this.def.commands || {};
    for (k in cmds) {
      if (has(cmds, k)) { var lk = k.toLowerCase(); if (!has(idx.cmd, lk)) { idx.cmd[lk] = k; } }
    }
    for (k in BUILTINS) {
      if (has(BUILTINS, k)) { var lb = k.toLowerCase(); if (!has(idx.bi, lb)) { idx.bi[lb] = k; } }
    }
    this._ci = idx;
    return idx;
  };

  function normCommand(c) {
    if (!c) { return null; }
    if (typeof c === "function") { return { run: c, help: "" }; }
    return typeof c.run === "function" ? c : null;
  }

  /* Resolves a typed name to what would actually run, and says what kind of thing it
     is, so which, type, man and help all agree with the executor. */
  Session.prototype.lookup = function (name) {
    if (name == null || name === "") { return null; }
    var cmds = this.def.commands || {};
    var c = has(cmds, name) ? normCommand(cmds[name]) : null;
    if (c) { return { kind: "command", name: name, cmd: c }; }
    if (has(BUILTINS, name)) { return { kind: "builtin", name: name, cmd: BUILTINS[name] }; }
    if (this.ciEnabled()) {
      var idx = this.ciIndex(), lower = String(name).toLowerCase();
      var rk = idx.cmd[lower];
      if (rk) {
        c = normCommand(cmds[rk]);
        if (c) { return { kind: "command", name: rk, cmd: c }; }
      }
      var bk = idx.bi[lower];
      if (bk) { return { kind: "builtin", name: bk, cmd: BUILTINS[bk] }; }
    }
    return null;
  };

  Session.prototype.command = function (name) {
    var found = this.lookup(name);
    return found ? found.cmd : null;
  };

  Session.prototype.aliasName = function (name) {
    if (has(this.aliases, name)) { return name; }
    if (!this.ciEnabled() || name == null) { return null; }
    var lower = String(name).toLowerCase();
    for (var k in this.aliases) {
      if (has(this.aliases, k) && k.toLowerCase() === lower) { return k; }
    }
    return null;
  };

  /* Names for completion and help, with the case-only duplicates folded away when the
     def is case insensitive. First spelling wins, which is the module's own canonical. */
  Session.prototype.nameList = function (opts) {
    opts = opts || {};
    var ci = this.ciEnabled(), out = [], seen = {}, k;
    function add(n) {
      var key = ci ? n.toLowerCase() : n;
      if (has(seen, key)) { return; }
      seen[key] = 1;
      out.push(n);
    }
    var cmds = this.def.commands || {};
    for (k in cmds) { if (has(cmds, k) && normCommand(cmds[k])) { add(k); } }
    if (!opts.osOnly) {
      for (k in BUILTINS) { if (has(BUILTINS, k)) { add(k); } }
      for (k in this.aliases) { if (has(this.aliases, k)) { add(k); } }
    }
    out.sort(function (a, b) {
      var la = a.toLowerCase(), lb = b.toLowerCase();
      return la < lb ? -1 : la > lb ? 1 : (a < b ? -1 : a > b ? 1 : 0);
    });
    return out;
  };

  Session.prototype.commandNames = function () { return this.nameList(); };

  Session.prototype.lookupIsOs = function (name) {
    var found = this.lookup(name);
    return !!found && found.kind === "command";
  };

  /* A shell switch from inside the terminal, so `powershell` and `chsh` do not have to
     reach into the session. Returns the canonical name from the def's own list. */
  Session.prototype.setShell = function (name) {
    var list = this.def.shells || [];
    var want = String(name == null ? "" : name);
    var found = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i] === want) { found = list[i]; break; }
      if (String(list[i]).toLowerCase() === want.toLowerCase()) { found = list[i]; }
    }
    if (!found) {
      if (list.length) { throw new TermError("no such shell: " + want, 1); }
      found = want;
    }
    if (found === this.shell) { return found; }
    this.shell = found;
    if (this.autoShellEnv) { this.env.SHELL = "/bin/" + found; }
    this.term.emit("shell", { os: this.def, variant: this.variant, shell: found });
    this.term.onCwdChange();
    return found;
  };

  Session.prototype.chdir = function (p) {
    var abs = this.fs.resolve(this.cwd, p);
    var st = this.fs.stat(abs);
    if (!st) { throw fsError("No such file or directory", abs); }
    if (st.type !== "dir") { throw fsError("Not a directory", abs); }
    this.env.OLDPWD = this.cwd;
    this.cwd = abs;
    this.env.PWD = abs;
    this.term.onCwdChange();
    return abs;
  };

  /* ---------------------------------------------------------------- sinks */

  function BufferSink() { this.buf = ""; }
  BufferSink.prototype.write = function (s) { this.buf += s; };
  BufferSink.prototype.value = function () { return this.buf; };

  /* Holds the last stage's output back until the command finishes so the pager can
     see how tall it is, but gives up and streams if the command is slow. */
  function ScreenSink(term) {
    this.term = term;
    this.buf = "";
    this.direct = false;
    this.t0 = Date.now();
  }
  ScreenSink.prototype.write = function (s) {
    if (this.direct) { this.term.screen.write(s); return; }
    this.buf += s;
    if (Date.now() - this.t0 > 1200 || this.buf.length > 400000) { this.goDirect(); }
  };
  ScreenSink.prototype.goDirect = function () {
    if (this.direct) { return; }
    this.direct = true;
    if (this.buf) { this.term.screen.write(this.buf); this.buf = ""; }
  };
  ScreenSink.prototype.finish = function () {
    if (this.direct) { return Promise.resolve(); }
    var text = this.buf;
    this.buf = "";
    this.direct = true;
    if (!text) { return Promise.resolve(); }
    var lines = text.split("\n").length - (text.charAt(text.length - 1) === "\n" ? 1 : 0);
    if (this.term.paging && lines > this.term.screen.rows - 1) {
      return this.term.page(text);
    }
    this.term.screen.write(text);
    return Promise.resolve();
  };

  /* --------------------------------------------------------------- flags */

  function makeFlags(argv, spec) {
    var flags = {}, args = [], unknown = [], num = null;
    var takesValue = {};
    if (typeof spec === "string") {
      for (var i = 0; i < spec.length; i++) {
        if (spec.charAt(i + 1) === ":") { takesValue[spec.charAt(i)] = true; i++; }
      }
    } else if (spec && typeof spec === "object") {
      for (var k in spec) { if (has(spec, k) && spec[k] === "value") { takesValue[k] = true; } }
    }
    var known = null;
    if (typeof spec === "string") {
      known = {};
      for (var j = 0; j < spec.length; j++) { if (spec.charAt(j) !== ":") { known[spec.charAt(j)] = 1; } }
    } else if (spec && typeof spec === "object") {
      known = {};
      for (var k2 in spec) { if (has(spec, k2)) { known[k2] = 1; } }
    }

    var list = argv.slice(1), stop = false;
    for (var a = 0; a < list.length; a++) {
      var tok = list[a];
      if (stop || tok === "-" || tok.charAt(0) !== "-" || tok === "") { args.push(tok); continue; }
      if (tok === "--") { stop = true; continue; }
      if (/^-[0-9]+$/.test(tok)) { num = parseInt(tok.slice(1), 10); continue; }
      if (tok.slice(0, 2) === "--") {
        var body = tok.slice(2), eq = body.indexOf("=");
        var name = eq < 0 ? body : body.slice(0, eq);
        var val = eq < 0 ? true : body.slice(eq + 1);
        if (known && !known[name]) { unknown.push("--" + name); }
        if (val === true && takesValue[name] && a + 1 < list.length) { val = list[++a]; }
        flags[name] = val;
        continue;
      }
      for (var c = 1; c < tok.length; c++) {
        var ch = tok.charAt(c);
        if (known && !known[ch]) { unknown.push("-" + ch); }
        if (takesValue[ch]) {
          var rest = tok.slice(c + 1);
          flags[ch] = rest !== "" ? rest : (a + 1 < list.length ? list[++a] : "");
          break;
        }
        flags[ch] = true;
      }
    }
    return { flags: flags, args: args, unknown: unknown, num: num };
  }

  /* ------------------------------------------------------------- executor */

  function Runner(term) { this.term = term; }

  /* Expand one word token into zero or more fields. */
  Runner.prototype.expandWord = async function (word, S) {
    var text = "", mask = "", quoted = false;
    var self = this;
    var escapes = S.def.backslashEscapes !== false;

    function lit(s, m) { text += s; mask += repeat(m, s.length); }

    for (var pi = 0; pi < word.parts.length; pi++) {
      var part = word.parts[pi];
      if (part.q === "s" || part.q === "e") { quoted = true; lit(part.t, "q"); continue; }
      var src = part.t, i = 0, dq = part.q === "d";
      if (dq) { quoted = true; }
      if (part.q === "n" && pi === 0 && src.charAt(0) === "~" &&
          (src.length === 1 || src.charAt(1) === "/")) {
        lit(S.env.HOME || "/", "q");
        src = src.slice(1);
      }
      while (i < src.length) {
        var c = src.charAt(i);
        if (dq && c === "\\" && escapes) {
          var nx = src.charAt(i + 1);
          if (nx === "$" || nx === "\\" || nx === '"' || nx === "`") { lit(nx, "q"); i += 2; continue; }
          lit(c, "q"); i++; continue;
        }
        if (c === "`") {
          var endb = skipGroup(src, i);
          var outb = await this.capture(src.slice(i + 1, endb - 1), S);
          lit(outb, dq ? "q" : "u");
          i = endb;
          continue;
        }
        if (c === "$") {
          var r = await this.expandDollar(src, i, S);
          if (r) { lit(r.value, dq ? "q" : "u"); i = r.next; continue; }
        }
        lit(c, dq ? "q" : "u");
        i++;
      }
    }

    /* split unquoted whitespace into separate fields */
    var fields = [], curT = "", curM = "", any = false;
    for (var x = 0; x < text.length; x++) {
      var ch = text.charAt(x);
      if (mask[x] === "u" && (ch === " " || ch === "\t" || ch === "\n")) {
        if (curT !== "") { fields.push([curT, curM]); curT = ""; curM = ""; any = true; }
        continue;
      }
      curT += ch; curM += mask[x];
    }
    if (curT !== "") { fields.push([curT, curM]); }
    if (!fields.length && quoted && !any && text === "") { fields.push(["", ""]); }

    /* pathname expansion */
    var out = [];
    for (var f = 0; f < fields.length; f++) {
      var g = globField(fields[f][0], fields[f][1], S.fs, S.cwd);
      if (g) { out = out.concat(g); } else { out.push(fields[f][0]); }
    }
    return out;
  };

  Runner.prototype.expandDollar = async function (src, i, S) {
    var c = src.charAt(i + 1);
    if (c === "(" && src.charAt(i + 2) === "(") {
      var endA = skipGroup(src, i + 1);
      var inner = src.slice(i + 3, endA - 2);
      var val;
      try { val = String(arith(inner, S.env)); } catch (e) { val = "0"; }
      return { value: val, next: endA };
    }
    if (c === "(") {
      var endC = skipGroup(src, i + 1);
      var out = await this.capture(src.slice(i + 2, endC - 1), S);
      return { value: out, next: endC };
    }
    if (c === "{") {
      var endB = skipGroup(src, i + 1);
      var body = src.slice(i + 2, endB - 1);
      return { value: this.paramExpand(body, S), next: endB };
    }
    if (c === "?") { return { value: String(S.exitCode), next: i + 2 }; }
    if (c === "$") { return { value: String(S.pid || (S.pid = 1000 + Math.floor(Math.random() * 8000))), next: i + 2 }; }
    if (c === "#") { return { value: "0", next: i + 2 }; }
    if (c === "!") { return { value: "", next: i + 2 }; }
    var m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i + 1));
    if (m) {
      var name = m[0];
      var v = name === "RANDOM" ? String(Math.floor(Math.random() * 32768)) : (S.env[name] == null ? "" : S.env[name]);
      return { value: v, next: i + 1 + name.length };
    }
    return null;
  };

  Runner.prototype.paramExpand = function (body, S) {
    if (body.charAt(0) === "#") {
      var nm = body.slice(1);
      return String((S.env[nm] || "").length);
    }
    var m = /^([A-Za-z_][A-Za-z0-9_]*)(:?[-=+?])?([\s\S]*)$/.exec(body);
    if (!m) { return ""; }
    var name = m[1], op = m[2], arg = m[3];
    var val = S.env[name];
    var unset = val === undefined || (op && op.charAt(0) === ":" && val === "");
    if (!op) { return val == null ? "" : val; }
    var kind = op.charAt(op.length - 1);
    if (kind === "-") { return unset ? arg : val; }
    if (kind === "=") { if (unset) { S.env[name] = arg; return arg; } return val; }
    if (kind === "+") { return unset ? "" : arg; }
    if (kind === "?") { if (unset) { throw new TermError(name + ": " + (arg || "parameter null or not set"), 1); } return val; }
    return val == null ? "" : val;
  };

  Runner.prototype.capture = async function (line, S) {
    if (S.depth > 8) { throw new TermError("command substitution nested too deeply", 1); }
    S.depth++;
    var sink = new BufferSink();
    try {
      await this.runLine(line, S, { sink: sink, quiet: true });
    } finally { S.depth--; }
    return sink.value().replace(/\n+$/, "");
  };

  /* Run a whole command line: history expansion is done by the editor, not here. */
  Runner.prototype.runLine = async function (line, S, opts) {
    opts = opts || {};
    var items;
    try {
      var toks = tokenize(line, tokOpts(S));
      items = parse(this.expandAliases(toks, S));
    } catch (e) {
      if (e instanceof TermError) {
        this.stderr(S, opts, S.shell + ": " + e.message + "\n");
        S.exitCode = e.code || 2;
        return S.exitCode;
      }
      throw e;
    }
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item.join === "&&" && S.exitCode !== 0) { continue; }
      if (item.join === "||" && S.exitCode === 0) { continue; }
      if (S.cancelled) { break; }
      await this.runPipeline(item.stages, S, opts);
    }
    return S.exitCode;
  };

  /* Alias substitution happens on tokens, once per name, exactly like a real shell. */
  Runner.prototype.expandAliases = function (toks, S) {
    var out = [], expectCmd = true, seen = {};
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i];
      if (t.type === "op") {
        out.push(t);
        expectCmd = (t.value === "|" || t.value === "&&" || t.value === "||" || t.value === ";" || t.value === "&");
        continue;
      }
      var aliasKey = expectCmd && t.parts.length === 1 && t.parts[0].q === "n"
        ? S.aliasName(t.parts[0].t) : null;
      if (aliasKey !== null && !seen[aliasKey]) {
        seen[aliasKey] = true;
        var sub;
        try { sub = tokenize(S.aliases[aliasKey], tokOpts(S)); } catch (e) { sub = [t]; }
        out = out.concat(sub);
        expectCmd = false;
        continue;
      }
      out.push(t);
      expectCmd = false;
    }
    return out;
  };

  /* stderr never goes down a pipe and is never captured by $(), so it always lands on
     the screen sink, which keeps it in order with the stdout around it. */
  Runner.prototype.stderr = function (S, opts, text) {
    this.term.sink.write("\x1b[2m\x1b[31m" + text + "\x1b[0m");
  };

  Runner.prototype.runPipeline = async function (stages, S, opts) {
    var stdin = "";
    var lastSink = opts.sink || this.term.sink;
    for (var i = 0; i < stages.length; i++) {
      if (S.cancelled) { S.exitCode = 130; return; }
      var isLast = i === stages.length - 1;
      var pipe = isLast ? null : new BufferSink();
      var res = await this.runStage(stages[i], S, stdin, isLast ? lastSink : pipe, opts);
      stdin = pipe ? pipe.value() : "";
      if (res === false) { return; }
    }
  };

  Runner.prototype.runStage = async function (cmd, S, stdin, sink, opts) {
    var fields = [];
    for (var w = 0; w < cmd.words.length; w++) {
      try {
        fields = fields.concat(await this.expandWord(cmd.words[w], S));
      } catch (e) {
        if (isSignal(e)) { throw e; }
        this.stderr(S, opts, S.shell + ": " + (e.message || e) + "\n");
        S.exitCode = e.code || 1;
        return false;
      }
    }

    /* leading NAME=value assignments */
    var assigns = [];
    while (fields.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(fields[0])) {
      var eq = fields[0].indexOf("=");
      assigns.push([fields[0].slice(0, eq), fields[0].slice(eq + 1)]);
      fields.shift();
    }

    /* redirections */
    var outFile = null, outAppend = false, errFile = null, errAppend = false, errToOut = false;
    for (var r = 0; r < cmd.redirs.length; r++) {
      var red = cmd.redirs[r];
      var t;
      try { t = await this.expandWord(red.target, S); } catch (e) {
        this.stderr(S, opts, S.shell + ": " + (e.message || e) + "\n"); S.exitCode = 1; return false;
      }
      /* a here-string is expanded but never split, so the fields go back together */
      if (red.op === "<<<") { stdin = t.join(" ") + "\n"; continue; }
      if (t.length !== 1) {
        this.stderr(S, opts, S.shell + ": ambiguous redirect\n");
        S.exitCode = 1; return false;
      }
      var path = t[0];
      if (red.op === "<") {
        try { stdin = S.fs.read(path); }
        catch (e) {
          this.stderr(S, opts, S.shell + ": " + path + ": " + (e.message || e) + "\n");
          S.exitCode = 1; return false;
        }
      } else if (red.op === ">" || red.op === ">>") {
        outFile = path; outAppend = red.op === ">>";
        /* a real shell opens the target before the command runs, which is why
           `ls > out.txt` lists out.txt */
        try { if (!outAppend || !S.fs.exists(path)) { S.fs.write(path, ""); } }
        catch (e) {
          this.stderr(S, opts, S.shell + ": " + path + ": " + (e.message || e) + "\n");
          S.exitCode = 1; return false;
        }
      } else if (red.op === "2>" || red.op === "2>>") {
        if (path === "&1") { errToOut = true; }
        else { errFile = path; errAppend = red.op === "2>>"; }
      } else if (red.op === "&>") {
        outFile = path; outAppend = false; errToOut = true;
      }
    }

    if (!fields.length) {
      for (var a = 0; a < assigns.length; a++) { S.env[assigns[a][0]] = assigns[a][1]; }
      if (outFile) {
        try { outAppend ? S.fs.append(outFile, "") : S.fs.write(outFile, ""); }
        catch (e) { this.stderr(S, opts, S.shell + ": " + outFile + ": " + e.message + "\n"); S.exitCode = 1; return false; }
      }
      S.exitCode = 0;
      return true;
    }

    var name = fields[0];
    var command = S.command(name);
    if (!command) {
      /* an OS may word this itself, because cmd.exe and zsh do not phrase it like bash */
      var msg = S.shell + ": " + name + ": command not found";
      if (typeof S.def.notFound === "function") {
        try {
          var custom = S.def.notFound(S.seedCtx(), name);
          if (custom) { msg = String(custom).replace(/\n$/, ""); }
        } catch (e) { /* keep the default wording */ }
      }
      this.stderr(S, opts, msg + "\n");
      S.exitCode = 127;
      return true;
    }

    var outBuf = outFile ? new BufferSink() : sink;
    var errBuf = errFile ? new BufferSink() : null;
    var self = this;
    var code = 0, codeSet = false;

    var savedEnv = null;
    if (assigns.length) {
      savedEnv = {};
      for (var b = 0; b < assigns.length; b++) {
        savedEnv[assigns[b][0]] = S.env[assigns[b][0]];
        S.env[assigns[b][0]] = assigns[b][1];
      }
    }

    function writeOut(s) { if (s != null && s !== "") { outBuf.write(String(s)); } }
    function writeErr(s) {
      if (s == null || s === "") { return; }
      s = String(s);
      /* diagnostics are line oriented, and half the callers will forget the newline */
      if (s.charAt(s.length - 1) !== "\n") { s += "\n"; }
      if (errToOut) { writeOut(s); return; }
      if (errBuf) { errBuf.write(s); return; }
      self.stderr(S, opts, s);
    }

    /* stdout is a terminal only when nothing sits between this stage and the screen:
       not a pipe, not a redirect, not a command substitution. Coreutils change layout
       and drop colour on the strength of this. */
    var isTTY = !outFile && sink === this.term.sink;
    var ctx = this.makeCtx(S, writeOut, writeErr, function (n) { code = n | 0; codeSet = true; },
      stdin, opts, isTTY);
    var result;
    try {
      result = command.run(ctx, fields, stdin);
      if (result && typeof result.then === "function") { result = await result; }
      if (result != null) {
        var text = Array.isArray(result) ? result.join("\n") : String(result);
        if (text !== "") { writeOut(text.charAt(text.length - 1) === "\n" ? text : text + "\n"); }
      }
    } catch (e) {
      if (isSignal(e)) { throw e; }
      if (e && e.name === "TermError") {
        writeErr(e.message + "\n");
        if (!codeSet) { code = e.code == null ? 1 : e.code; }
      } else {
        writeErr(name + ": " + (e && e.message ? e.message : String(e)) + "\n");
        if (!codeSet) { code = 1; }
        if (window.console) { console.error(e); }
      }
    }

    if (savedEnv) {
      for (var k in savedEnv) {
        if (savedEnv[k] === undefined) { delete S.env[k]; } else { S.env[k] = savedEnv[k]; }
      }
    }

    if (outFile) {
      try { outAppend ? S.fs.append(outFile, outBuf.value()) : S.fs.write(outFile, outBuf.value()); }
      catch (e) {
        this.stderr(S, opts, S.shell + ": " + outFile + ": " + (e.message || e) + "\n");
        code = 1;
      }
    }
    if (errFile && errBuf) {
      try { errAppend ? S.fs.append(errFile, errBuf.value()) : S.fs.write(errFile, errBuf.value()); }
      catch (e) { this.stderr(S, opts, S.shell + ": " + errFile + ": " + (e.message || e) + "\n"); }
    }

    S.exitCode = S.cancelled ? 130 : code;
    S.fs.flush();
    return true;
  };

  Runner.prototype.makeCtx = function (S, writeOut, writeErr, setExit, stdin, opts, isTTY) {
    var term = this.term;
    var self = this;
    var ctx = {
      _session: S,
      fs: S.fs,
      env: S.env,
      isTTY: !!isTTY,
      tty: !!isTTY,
      piped: !isTTY,
      pipe: !isTTY,
      stdout: { isTTY: !!isTTY },
      os: S.def,
      variant: S.variant,
      user: S.user,
      host: S.host,
      stdin: stdin,
      home: S.env.HOME,
      write: writeOut,
      err: writeErr,
      exit: setExit,
      flags: makeFlags,
      TermError: TermError,
      chdir: function (p) { return S.chdir(p); },
      setShell: function (n) { return S.setShell(n); },
      /* call through to a built-in instead of monkey patching the table */
      builtin: function (n) { return has(BUILTINS, n) ? BUILTINS[n] : null; },
      /* run fn with root privilege on the filesystem, restored however fn ends */
      asRoot: function (fn) { return S.fs.asRoot(fn); },
      /* effective user for everything after this, which is what su is */
      setUser: function (name) { S.effUser = name && name !== S.user ? String(name) : null; return S.fs.getUser(); },
      run: function (line, o) {
        o = o || {};
        if (o.capture) { return self.capture(line, S).then(function (out) { return { out: out, code: S.exitCode }; }); }
        return self.runLine(line, S, opts).then(function (c) { return { out: "", code: c }; });
      },
      sleep: function (ms) {
        return new Promise(function (res, rej) {
          var t = setTimeout(function () { done(); }, ms);
          function done() { clearTimeout(t); term.offCancel(onC); res(); }
          function onC() { clearTimeout(t); term.offCancel(onC); rej(new Signal("cancel")); }
          term.onCancel(onC);
        });
      },
      term: {
        clear: function () { term.screen.clear(); },
        write: writeOut,
        ask: function (prompt, o) { term.sink.goDirect(); return term.ask(prompt, o); },
        raw: function (handler) { term.sink.goDirect(); return term.raw(handler); },
        page: function (text) { term.sink.goDirect(); return term.page(text); },
        bell: function () {}
      }
    };
    Object.defineProperty(ctx, "cwd", {
      get: function () { return S.cwd; },
      set: function (v) { S.chdir(v); },
      enumerable: true
    });
    /* live, so a command that switches shell sees the change it just made */
    Object.defineProperty(ctx, "shell", {
      get: function () { return S.shell; },
      set: function (v) { S.setShell(v); },
      enumerable: true
    });
    Object.defineProperty(ctx, "cancelled", { get: function () { return S.cancelled; }, enumerable: true });
    Object.defineProperty(ctx, "effectiveUser", { get: function () { return S.fs.getUser(); }, enumerable: true });
    Object.defineProperty(ctx.term, "cols", { get: function () { return term.screen.cols; }, enumerable: true });
    Object.defineProperty(ctx.term, "rows", { get: function () { return term.screen.rows; }, enumerable: true });
    Object.defineProperty(ctx.term, "isTTY", { get: function () { return !!isTTY; }, enumerable: true });
    return ctx;
  };

  /* ------------------------------------------------------------- builtins */

  function columnise(items, cols) {
    if (!items.length) { return ""; }
    var w = 0;
    for (var i = 0; i < items.length; i++) { w = Math.max(w, items[i].length); }
    var per = Math.max(1, Math.floor(cols / (w + 2)));
    var rows = Math.ceil(items.length / per);
    var out = [];
    for (var r = 0; r < rows; r++) {
      var line = "";
      for (var c = 0; c < per; c++) {
        var idx = c * rows + r;
        if (idx >= items.length) { continue; }
        line += items[idx] + repeat(" ", (c === per - 1 ? 0 : w + 2 - items[idx].length));
      }
      out.push(line.replace(/\s+$/, ""));
    }
    return out.join("\n");
  }

  var BUILTINS = {
    help: {
      help: "list the commands this system understands",
      run: function (ctx) {
        var S = ctx._session;
        var cmds = ctx.os.commands || {};
        var names = S.nameList({ osOnly: true });
        var builtin = [];
        for (var b in BUILTINS) { if (has(BUILTINS, b) && !S.lookupIsOs(b)) { builtin.push(b); } }
        builtin.sort();
        var lines = [];
        if (names.length) {
          lines.push("\x1b[1m" + (ctx.os.name || ctx.os.id) + " commands\x1b[0m");
          var width = 0;
          names.forEach(function (n) { width = Math.max(width, n.length); });
          names.forEach(function (n) {
            var h = cmds[n] && cmds[n].help ? cmds[n].help : "";
            lines.push("  \x1b[36m" + n + "\x1b[0m" + repeat(" ", width - n.length + 2) + "\x1b[2m" + h + "\x1b[0m");
          });
          lines.push("");
        }
        lines.push("\x1b[1mshell built-ins\x1b[0m");
        lines.push("  " + columnise(builtin, Math.max(20, ctx.term.cols - 4)).split("\n").join("\n  "));
        lines.push("");
        lines.push("\x1b[2mman <command> for the long version. Pipes, redirection, globs and $VAR all work.\x1b[0m");
        return lines.join("\n");
      }
    },
    clear: {
      help: "clear the screen",
      run: function (ctx) { ctx.term.clear(); }
    },
    history: {
      help: "show the command history",
      run: function (ctx, argv) {
        var S = ctx._session;
        if (argv[1] === "-c") { S.history = []; S.saveHistory(); return; }
        var n = parseInt(argv[1], 10);
        var list = S.history;
        var start = 0;
        if (n > 0) { start = Math.max(0, list.length - n); }
        var out = [];
        for (var i = start; i < list.length; i++) {
          out.push(repeat(" ", Math.max(0, 5 - String(i + 1).length)) + (i + 1) + "  " + list[i]);
        }
        return out;
      }
    },
    alias: {
      help: "define or list command aliases",
      run: function (ctx, argv) {
        var S = ctx._session, out = [], i;
        if (argv.length === 1) {
          var keys = Object.keys(S.aliases).sort();
          for (i = 0; i < keys.length; i++) { out.push("alias " + keys[i] + "='" + S.aliases[keys[i]] + "'"); }
          return out;
        }
        var code = 0;
        for (i = 1; i < argv.length; i++) {
          var eq = argv[i].indexOf("=");
          if (eq > 0) { S.aliases[argv[i].slice(0, eq)] = argv[i].slice(eq + 1); }
          else if (has(S.aliases, argv[i])) { out.push("alias " + argv[i] + "='" + S.aliases[argv[i]] + "'"); }
          else { ctx.err("alias: " + argv[i] + ": not found\n"); code = 1; }
        }
        ctx.exit(code);
        return out;
      }
    },
    unalias: {
      help: "remove an alias",
      run: function (ctx, argv) {
        var S = ctx._session;
        if (argv[1] === "-a") { S.aliases = {}; return; }
        if (argv.length < 2) { throw new TermError("unalias: usage: unalias [-a] name [name ...]", 2); }
        for (var i = 1; i < argv.length; i++) {
          if (has(S.aliases, argv[i])) { delete S.aliases[argv[i]]; }
          else { ctx.err("unalias: " + argv[i] + ": not found\n"); ctx.exit(1); }
        }
      }
    },
    export: {
      help: "set an environment variable",
      run: function (ctx, argv) {
        if (argv.length === 1) {
          var keys = Object.keys(ctx.env).sort();
          return keys.map(function (k) { return 'declare -x ' + k + '="' + ctx.env[k] + '"'; });
        }
        for (var i = 1; i < argv.length; i++) {
          var eq = argv[i].indexOf("=");
          if (eq > 0) { ctx.env[argv[i].slice(0, eq)] = argv[i].slice(eq + 1); }
          else if (ctx.env[argv[i]] === undefined) { ctx.env[argv[i]] = ""; }
        }
      }
    },
    env: {
      help: "print the environment",
      run: function (ctx) {
        var keys = Object.keys(ctx.env).sort();
        return keys.map(function (k) { return k + "=" + ctx.env[k]; });
      }
    },
    echo: {
      help: "write its arguments to standard output",
      run: function (ctx, argv) {
        var i = 1, nl = true, interp = false;
        while (i < argv.length && /^-[neE]+$/.test(argv[i])) {
          if (argv[i].indexOf("n") > 0) { nl = false; }
          if (argv[i].indexOf("e") > 0) { interp = true; }
          if (argv[i].indexOf("E") > 0) { interp = false; }
          i++;
        }
        var text = argv.slice(i).join(" ");
        if (interp) {
          text = text.replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\r/g, "\r")
            .replace(/\\e|\\033/g, "\x1b").replace(/\\a/g, "\x07").replace(/\\\\/g, "\\");
        }
        ctx.write(text + (nl ? "\n" : ""));
      }
    },
    exit: {
      help: "end the session",
      run: function (ctx, argv) {
        var n = argv.length > 1 ? parseInt(argv[1], 10) : 0;
        throw new Signal("exit", isNaN(n) ? 0 : n);
      }
    },
    which: {
      help: "locate a command",
      run: function (ctx, argv) {
        if (argv.length < 2) { ctx.exit(1); return; }
        var S = ctx._session, out = [], code = 0;
        for (var i = 1; i < argv.length; i++) {
          var found = S.lookup(argv[i]);
          if (found && found.kind === "command") { out.push(binPath(ctx, found.name)); }
          else { code = 1; }
        }
        ctx.exit(code);
        return out;
      }
    },
    type: {
      help: "say how a name would be interpreted",
      run: function (ctx, argv) {
        var S = ctx._session, out = [], code = 0;
        for (var i = 1; i < argv.length; i++) {
          var name = argv[i];
          var ali = S.aliasName(name);
          var found = S.lookup(name);
          if (ali !== null) { out.push(name + " is aliased to `" + S.aliases[ali] + "'"); }
          else if (found && found.kind === "command") { out.push(name + " is " + binPath(ctx, found.name)); }
          else if (found) { out.push(name + " is a shell builtin"); }
          else { ctx.err("type: " + name + ": not found\n"); code = 1; }
        }
        ctx.exit(code);
        return out;
      }
    },
    man: {
      help: "show the manual for a command",
      run: function (ctx, argv) {
        if (argv.length < 2) { throw new TermError("What manual page do you want?", 1); }
        var found = ctx._session.lookup(argv[1]);
        if (!found) { throw new TermError("No manual entry for " + argv[1], 16); }
        var name = found.name, cmd = found.cmd;
        var body = cmd.man;
        if (!body) {
          body = "NAME\n    " + name + " - " + (cmd.help || "no description") +
            "\n\nDESCRIPTION\n    No manual page is written for " + name + ". The one line summary above\n" +
            "    is all this system carries.\n";
        }
        var header = name.toUpperCase() + "(1)" + repeat(" ", Math.max(1, ctx.term.cols - name.length * 2 - 24)) +
          "General Commands Manual" + repeat(" ", 1) + name.toUpperCase() + "(1)";
        return "\x1b[1m" + header + "\x1b[0m\n\n" + body;
      }
    },
    sleep: {
      help: "wait for a number of seconds",
      run: function (ctx, argv) {
        if (argv.length < 2) { throw new TermError("sleep: missing operand", 1); }
        var m = /^([0-9]*\.?[0-9]+)([smhd]?)$/.exec(argv[1]);
        if (!m) { throw new TermError("sleep: invalid time interval '" + argv[1] + "'", 1); }
        var mult = { "": 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2]];
        var ms = Math.min(parseFloat(m[1]) * mult * 1000, 120000);
        return ctx.sleep(ms);
      }
    },
    time: {
      help: "time how long a command takes",
      run: async function (ctx, argv) {
        var line = argv.slice(1).join(" ");
        if (!line) { throw new TermError("time: usage: time command", 2); }
        var t0 = performance.now();
        var r = await ctx.run(line);
        ctx.exit(r && r.code ? r.code : 0);
        var dt = (performance.now() - t0) / 1000;
        var user = dt * 0.62, sys = dt * 0.21;
        function fmt(v) {
          var m = Math.floor(v / 60);
          return m + "m" + (v - m * 60).toFixed(3) + "s";
        }
        ctx.err("\nreal\t" + fmt(dt) + "\nuser\t" + fmt(user) + "\nsys\t" + fmt(sys) + "\n");
      }
    }
  };

  /* A read-only view of the built-in table, so a module can wrap one (call through to
     the engine's exit, say) instead of deleting and restoring keys mid-command.
     The command objects themselves are the live ones; only the table is frozen. */
  var BUILTIN_VIEW = (function () {
    var view = {};
    for (var k in BUILTINS) { if (has(BUILTINS, k)) { view[k] = BUILTINS[k]; } }
    return Object.freeze(view);
  })();

  function binPath(ctx, name) {
    if (typeof ctx.os.pathFor === "function") { return ctx.os.pathFor(name); }
    return "/usr/bin/" + name;
  }

  /* ------------------------------------------------------------- terminal */

  /* What onKey says about a key: handled here, left to xterm.js to turn into
     text (letters, IME, phone keyboards), or left to the browser (copy, paste,
     its own shortcuts). */
  var KEY_EAT = 1, KEY_XTERM = 2, KEY_BROWSER = 3;

  function Terminal(host, opts) {
    opts = opts || {};
    this.opts = opts;
    this.el = host;
    this.el.classList.add("term");

    /* the padded black box, and inside it the box xterm.js measures and fills */
    this.scrollEl = document.createElement("div");
    this.scrollEl.className = "term-scroll";
    this.el.appendChild(this.scrollEl);
    var xhost = document.createElement("div");
    xhost.className = "term-x";
    this.scrollEl.appendChild(xhost);

    this.fontSize = opts.fontSize || 13.5;
    this.cursorStyle = opts.cursor || "block";
    this.scrollback = Math.max(200, opts.scrollback || 2000);
    this.views = [];
    this.mainView = this.addView(xhost, { convertEol: true });
    this.active = this.mainView;
    this.xt = this.mainView.xt;
    this.screen = new Screen(this, this.mainView);
    this.input = this.xt.textarea;

    this.paging = opts.paging !== false;
    this.sink = new ScreenSink(this);
    this.runner = new Runner(this);
    this.mode = "line";
    this.buf = "";
    this.pos = 0;
    this.mask = false;
    this.histIdx = -1;
    this.histDraft = "";
    this.busy = false;
    this.rawHandler = null;
    this.askResolve = null;
    this.cancelHandlers = [];
    this.completeState = null;
    this.session = null;
    this.listeners = {};
    this.pendingLines = [];
    /* the line editor's picture: null when no prompt is on screen, else how many
       rows its cursor sits below the prompt's first row */
    this.drawn = null;
    this.atLineStart = true;
    this.promptHead = "";
    this.promptTail = "";
    this.promptWidth = 0;

    var self = this;
    this.xt.attachCustomKeyEventHandler(function (e) {
      if (e.type !== "keydown") { return true; }
      return self.onKey(e) === KEY_XTERM;
    });
    this.xt.onData(function (d) { self.onData(d); });
    this.xt.onResize(function () { self.onResize(); });
    /* A resize with a prompt on screen takes the prompt off first, at the old
       width, and puts it back at the new one: xterm.js reflows a wrapped line
       its own way, and redrawing over that left half a copy of the line behind. */
    this.mainView.beforeFit = function () {
      if (!self.drawn) { return false; }
      var v = self.mainView;
      self.eraseInput();
      self.fitting = true;
      self.xt.write("", function () { v.fitNow(); self.fitting = false; self.render(); });
      return true;
    };
    this.input.addEventListener("blur", function () { self.el.classList.remove("focus"); });
    this.input.addEventListener("focus", function () { self.el.classList.add("focus"); });
    /* Paste is read here rather than by xterm.js, which would hand it over as if
       typed, newlines and all. Only the shared view's own paste: a system with a
       screen of its own takes its paste the way a real terminal does. */
    this.el.addEventListener("paste", function (e) {
      if (e.target !== self.input) { return; }
      e.preventDefault();
      e.stopPropagation();
      var text = e.clipboardData && e.clipboardData.getData("text/plain");
      if (text) { self.paste(text); }
    }, true);
  }

  Terminal.prototype.addView = function (host, opts) {
    opts = opts || {};
    var v = new View(host, {
      fontSize: this.fontSize, cursor: this.cursorStyle, scrollback: this.scrollback,
      convertEol: opts.convertEol, theme: opts.theme
    });
    this.views.push(v);
    return v;
  };

  /* Which view is in the window. The shared one's box is hidden while another is
     up, and comes back when it is given null. */
  Terminal.prototype.useView = function (v) {
    this.active = v || this.mainView;
    this.scrollEl.hidden = this.active !== this.mainView;
    this.active.fit();
  };

  Terminal.prototype.eachView = function (fn) {
    for (var i = 0; i < this.views.length; i++) { try { fn(this.views[i]); } catch (e) { /* a view must not stop the rest */ } }
  };
  Terminal.prototype.setFontSize = function (px) {
    this.fontSize = px;
    this.eachView(function (v) { v.xt.options.fontSize = px; v.fit(); });
  };
  Terminal.prototype.setCursor = function (style) {
    this.cursorStyle = style || "block";
    var s = this.cursorStyle;
    this.eachView(function (v) { v.xt.options.cursorStyle = s; });
  };
  Terminal.prototype.setScrollback = function (n) {
    this.scrollback = Math.max(200, n | 0);
    var s = this.scrollback;
    this.eachView(function (v) { v.xt.options.scrollback = s; });
  };

  Terminal.prototype.on = function (name, fn) {
    (this.listeners[name] = this.listeners[name] || []).push(fn);
    return this;
  };
  Terminal.prototype.emit = function (name, data) {
    var l = this.listeners[name] || [];
    for (var i = 0; i < l.length; i++) { try { l[i](data); } catch (e) { /* a listener must not kill the shell */ } }
  };

  Terminal.prototype.focus = function () { this.active.xt.focus(); };

  Terminal.prototype.warn = function (msg) {
    this.screen.write("\x1b[33mterminal: " + msg + "\x1b[0m\n");
  };

  Terminal.prototype.onCancel = function (fn) { this.cancelHandlers.push(fn); };
  Terminal.prototype.offCancel = function (fn) {
    var i = this.cancelHandlers.indexOf(fn);
    if (i >= 0) { this.cancelHandlers.splice(i, 1); }
  };
  Terminal.prototype.fireCancel = function () {
    var list = this.cancelHandlers.slice();
    this.cancelHandlers.length = 0;
    for (var i = 0; i < list.length; i++) { try { list[i](); } catch (e) { /* already unwinding */ } }
  };

  Terminal.prototype.onCwdChange = function () {
    this.emit("cwd", this.session ? this.session.cwd : "/");
    if (this.mode === "line" && !this.busy) { this.render(); }
  };

  /* What the window's title bar should say. A def that presents paths in its own
     notation gives a title(); failing that the prompt already carries the right text,
     so it is reused with its trailing sigil trimmed; failing that, user@host: cwd. */
  Terminal.prototype.titleText = function () {
    var S = this.session;
    if (!S) { return "terminal"; }
    var plain;
    if (typeof S.def.title === "function") {
      try {
        plain = S.def.title(S.seedCtx());
        if (plain) { return stripAnsi(String(plain)).trim(); }
      } catch (e) { /* fall through to the derived title */ }
    }
    if (typeof S.def.prompt === "function") {
      try { plain = String(S.def.prompt(S.seedCtx())); } catch (e) { plain = ""; }
      plain = stripAnsi(plain);
      if (plain.indexOf("\n") < 0) {
        var t = plain.replace(/\s*[$%#>]+\s*$/, "").trim();
        if (t && t.length <= 60) { return t; }
      }
    }
    var home = S.env.HOME || "", cwd = S.cwd;
    if (home && cwd.indexOf(home) === 0) { cwd = "~" + cwd.slice(home.length); }
    return S.user + "@" + S.host + ": " + cwd;
  };

  /* ---- start a session ---- */

  Terminal.prototype.start = function (osId, variantId, shellId, opts) {
    opts = opts || {};
    if (this.session) {
      this.session.fs.flush();
      this.session.saveHistory();
      /* A system that drew its own screen gives it back before the next one clears
         it, or its picture outlives the session it belonged to. */
      if (typeof this.session.def.detach === "function") {
        try { this.session.def.detach(this); } catch (e) { /* leaving regardless */ }
      }
    }
    var def = null, i;
    for (i = 0; i < registry.length; i++) { if (registry[i].id === osId) { def = registry[i]; } }
    if (!def) { def = registry[0] || FALLBACK; }
    var variant = null;
    if (def.variants && def.variants.length) {
      for (i = 0; i < def.variants.length; i++) { if (def.variants[i].id === variantId) { variant = def.variants[i]; } }
      if (!variant) { variant = def.variants[0]; }
    }
    var shell = null;
    if (def.shells && def.shells.length) {
      shell = def.shells.indexOf(shellId) >= 0 ? shellId : def.shells[0];
    }
    this.session = new Session(this, def, variant, shell);
    this.applyTheme(def.theme);
    this.useView(null);
    this.screen.clear();
    if (!registry.length) {
      this.screen.write(
        "\x1b[1mNo operating system modules are loaded.\x1b[0m\n" +
        "core.js is running, but nothing called Term.register. Check that\n" +
        "/assets/js/term/os-linux.js, os-macos.js and os-windows.js are being served.\n" +
        "The shell built-ins below still work.\n\n");
    }
    if (typeof def.motd === "function" && !opts.quiet) {
      try {
        var m = def.motd(this.session.seedCtx());
        if (m) { this.screen.write(Array.isArray(m) ? m.join("\n") + "\n" : String(m) + (String(m).slice(-1) === "\n" ? "" : "\n")); }
      } catch (e) { /* a broken motd must not stop the shell */ }
    }
    this.mode = "line";
    this.buf = ""; this.pos = 0; this.histIdx = -1;
    /* Most systems answer a line at a time and want a prompt. One that owns the
       drawing area instead says so with attach, and writes whatever it likes into
       the window from there; there is no line to edit on one of those. */
    if (typeof def.attach === "function") { def.attach(this, this.session.seedCtx()); }
    else { this.newPrompt(); }
    this.emit("os", { os: def, variant: variant, shell: shell });
    this.emit("cwd", this.session.cwd);
    return this.session;
  };

  /* An OS may tint the window. Anything it leaves out falls back to the page's own
     values, which is why these are cleared rather than defaulted here. */
  Terminal.prototype.applyTheme = function (theme) {
    var t = theme || {};
    this.el.style.setProperty("--term-accent", t.accent || "");
    this.el.style.setProperty("--term-fg", t.fg || "");
    this.xt.options.theme = xtermTheme(t);
  };

  /* ---- output and the line editor ----

     The prompt and the line being typed are drawn into xterm.js like anything
     else, and redrawn in place on every edit: back to the prompt's first row,
     erase below, write it again, put the cursor where the edit point is. Text
     that arrives while a prompt is up goes above it, and the prompt follows. */

  Terminal.prototype.output = function (text) {
    var s = undim(text);
    var was = !!this.drawn;
    if (was) { this.eraseInput(); }
    this.xt.write(s);
    var t = stripAnsi(s);
    if (t.length) { this.atLineStart = t.charAt(t.length - 1) === "\n"; }
    if (was && !this.busy && this.mode !== "raw") { this.render(); }
  };

  Terminal.prototype.eraseInput = function () {
    if (!this.drawn) { return; }
    var up = this.drawn.row + this.drawn.head;
    this.xt.write((up ? "\x1b[" + up + "A" : "") + "\r\x1b[0m\x1b[J");
    this.drawn = null;
    this.atLineStart = true;
  };

  Terminal.prototype.preparePrompt = function () {
    var text = "$ ";
    if (this.mode === "ask") { text = this.askPrompt || ""; }
    else {
      var S = this.session;
      if (!S) { text = ""; }
      else if (typeof S.def.prompt === "function") {
        try { text = String(S.def.prompt(S.seedCtx())); } catch (e) { text = "$ "; }
      }
    }
    text = undim(text);
    this.lastPromptText = stripAnsi(text);
    /* a prompt over two lines: the first ones are written as they are, and only
       the last is the one the cursor lives on */
    var nl = text.lastIndexOf("\n");
    var head = nl >= 0 ? text.slice(0, nl + 1) : "";
    this.promptHead = head;
    this.promptTail = sgrState(head) + (nl >= 0 ? text.slice(nl + 1) : text);
    this.promptWidth = textWidth(stripAnsi(this.promptTail));
    this.promptLines = head ? head.split("\n").length - 1 : 0;
  };

  /* Draw the prompt and the line, with the cursor at pos. Returns the width
     drawn, in cells, so a caller can tell whether it ended on a row's edge. */
  Terminal.prototype.paintInput = function (buf, pos) {
    if (buf == null) { buf = this.buf; pos = this.pos; }
    var cols = Math.max(1, this.xt.cols);
    var shown = this.mask ? repeat("*", buf.length) : buf;
    var pw = this.promptWidth;
    var L = pw + textWidth(shown), C = pw + textWidth(shown.slice(0, pos));
    var s = "\x1b[?25h";
    if (this.drawn) {
      var up = this.drawn.row + this.drawn.head;
      if (up) { s += "\x1b[" + up + "A"; }
      s += "\r";
    } else if (!this.atLineStart) {
      s += "\r\n";
    }
    s += "\x1b[0m\x1b[J" + this.promptHead + this.promptTail + "\x1b[0m" + shown;
    /* a line that ends exactly on the right edge leaves the cursor waiting to
       wrap; a blank written and stepped back over puts it on the next row */
    if (L > 0 && L % cols === 0) { s += " \b\x1b[K"; }
    var endRow = Math.floor(L / cols), row = Math.floor(C / cols), col = C % cols;
    if (endRow > row) { s += "\x1b[" + (endRow - row) + "A"; }
    s += "\r";
    if (col) { s += "\x1b[" + col + "C"; }
    this.xt.write(s);
    this.drawn = { row: row, head: this.promptLines || 0, at: C };
    this.atLineStart = false;
    return { width: L, cols: cols };
  };

  /* The line as it was entered, left on screen, and the cursor on the next row. */
  Terminal.prototype.finishInput = function (text, tail) {
    var buf = text == null ? this.buf : text;
    var r = this.paintInput(buf, buf.length);
    var edge = !tail && r.width > 0 && r.width % r.cols === 0;
    this.xt.write((tail || "") + (edge ? "" : "\r\n") + "\x1b[?25l");
    this.drawn = null;
    this.atLineStart = true;
  };

  Terminal.prototype.newPrompt = function () {
    this.preparePrompt();
    this.render();
  };

  Terminal.prototype.render = function () {
    if (this.busy || this.mode === "raw" || this.fitting) { return; }
    this.paintInput();
  };

  /* beforeFit took the prompt off for a resize; this is the fallback for one
     that came some other way. */
  Terminal.prototype.onResize = function () {
    if (!this.drawn) { return; }
    this.drawn.row = Math.floor(this.drawn.at / Math.max(1, this.xt.cols));
    this.render();
  };

  Terminal.prototype.setLine = function (text, pos) {
    this.buf = text;
    this.pos = pos == null ? text.length : Math.max(0, Math.min(pos, text.length));
    this.render();
  };

  Terminal.prototype.insert = function (text) {
    if (!text) { return; }
    this.completeState = null;
    this.setLine(this.buf.slice(0, this.pos) + text + this.buf.slice(this.pos), this.pos + text.length);
  };

  Terminal.prototype.paste = function (text) {
    if (this.mode === "raw" || this.busy) { return; }
    this.insert(String(text).replace(/\r?\n|\r/g, ""));
  };

  /* ---- key handling ---- */

  function keyOf(e) {
    return {
      key: e.key, code: e.code, ctrl: e.ctrlKey, alt: e.altKey,
      shift: e.shiftKey, meta: e.metaKey,
      text: e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey ? e.key : ""
    };
  }

  /* Text that reached xterm.js without a keydown this file read (a phone
     keyboard, an IME), as the keys a raw-mode program expects. */
  function dataKeys(d) {
    var out = [], i = 0;
    function k(key, extra) {
      var o = { key: key, code: "", ctrl: false, alt: false, shift: false, meta: false, text: "" };
      for (var p in extra) { o[p] = extra[p]; }
      out.push(o);
    }
    var seqs = { "\x1b[A": "ArrowUp", "\x1b[B": "ArrowDown", "\x1b[C": "ArrowRight", "\x1b[D": "ArrowLeft",
                 "\x1bOA": "ArrowUp", "\x1bOB": "ArrowDown", "\x1bOC": "ArrowRight", "\x1bOD": "ArrowLeft",
                 "\x1b[H": "Home", "\x1b[F": "End", "\x1b[3~": "Delete", "\x1b[5~": "PageUp", "\x1b[6~": "PageDown" };
    while (i < d.length) {
      var ch = d.charAt(i);
      if (ch === "\x1b") {
        var hit = null;
        for (var s in seqs) { if (d.substr(i, s.length) === s) { hit = s; break; } }
        if (hit) { k(seqs[hit]); i += hit.length; continue; }
        k("Escape"); i++; continue;
      }
      var c = ch.charCodeAt(0);
      if (ch === "\r" || ch === "\n") { k("Enter"); }
      else if (ch === "\x7f" || ch === "\b") { k("Backspace"); }
      else if (ch === "\t") { k("Tab"); }
      else if (c >= 1 && c <= 26) { k(String.fromCharCode(c + 96), { ctrl: true }); }
      else if (c >= 32) { k(ch, { text: ch }); }
      i++;
    }
    return out;
  }

  Terminal.prototype.rawKey = function (k, breakOut) {
    var handler = this.rawHandler;
    if (!handler) { return; }
    var res;
    try { res = handler(k); } catch (err) { res = false; }
    if (res === false || breakOut) {
      if (breakOut && this.session) { this.session.cancelled = true; this.fireCancel(); }
      this.endRaw();
    }
  };

  Terminal.prototype.onData = function (d) {
    if (this.mode === "raw") {
      var keys = dataKeys(d);
      for (var j = 0; j < keys.length && this.mode === "raw"; j++) {
        var k = keys[j];
        this.rawKey(k, k.ctrl && k.key === "c" && this.rawTrapC !== false);
      }
      return;
    }
    /* an arrow or a reply xterm.js made up on its own; the keys that matter
       were read in onKey */
    if (d.charAt(0) === "\x1b") { return; }
    var text = "";
    for (var i = 0; i < d.length; i++) {
      var ch = d.charAt(i), c = ch.charCodeAt(0);
      if (c >= 32 && c !== 127) { text += ch; continue; }
      if (this.busy) { if (ch === "\x03") { this.interrupt(); } continue; }
      this.insert(text);
      text = "";
      if (ch === "\r") { this.submit(this.buf); return; }
      if (ch === "\x7f" || ch === "\b") { this.backspace(); }
      else if (ch === "\x03") { this.interrupt(); }
      else if (ch === "\t") { this.complete(); }
    }
    if (!this.busy) { this.insert(text); }
  };

  Terminal.prototype.backspace = function () {
    if (this.pos <= 0) { return; }
    var cut = this.pos - 1;
    var lo = this.buf.charCodeAt(cut);
    if (cut > 0 && lo >= 0xdc00 && lo <= 0xdfff) { cut--; }
    this.completeState = null;
    this.setLine(this.buf.slice(0, cut) + this.buf.slice(this.pos), cut);
  };

  Terminal.prototype.onKey = function (e) {
    if (!e.key || e.isComposing || e.keyCode === 229) { return KEY_XTERM; }
    var xt = this.xt;

    if (this.mode === "raw") {
      /* let the browser keep its own shortcuts, swallow everything else */
      if (e.metaKey || (e.ctrlKey && "rtnwv+-0".indexOf(e.key.toLowerCase()) >= 0)) { return KEY_BROWSER; }
      var ctrlC = e.ctrlKey && (e.key === "c" || e.key === "C");
      /* Ctrl+C ends a full-screen program so a broken handler cannot trap you. A
         system that draws its own screen turns that off, because there ctrl+C is a
         byte the machine on the other end is waiting for and there is nothing to be
         trapped in. Copying a highlighted selection still wins either way. */
      if (ctrlC && xt.hasSelection()) { return KEY_BROWSER; }
      e.preventDefault();
      this.rawKey(keyOf(e), ctrlC && this.rawTrapC !== false);
      return KEY_EAT;
    }

    if (e.ctrlKey && !e.altKey && (e.key === "c" || e.key === "C")) {
      if (xt.hasSelection()) { return KEY_BROWSER; }
      e.preventDefault();
      this.interrupt();
      return KEY_EAT;
    }
    if (e.ctrlKey && (e.key === "l" || e.key === "L")) {
      e.preventDefault();
      this.screen.clear();
      if (!this.busy) { this.render(); }
      return KEY_EAT;
    }
    if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      xt.scrollPages(e.key === "PageUp" ? -1 : 1);
      return KEY_EAT;
    }
    if (this.busy) {
      if (e.ctrlKey || e.metaKey) { return KEY_BROWSER; }
      e.preventDefault();
      return KEY_EAT;
    }

    var self = this;
    function eat(fn) { e.preventDefault(); fn.call(self); return KEY_EAT; }

    if (e.ctrlKey && !e.altKey) {
      var k = e.key.toLowerCase();
      if (k === "a") { return eat(function () { this.setLine(this.buf, 0); }); }
      if (k === "e") { return eat(function () { this.setLine(this.buf, this.buf.length); }); }
      if (k === "u") { return eat(function () { this.setLine(this.buf.slice(this.pos), 0); }); }
      if (k === "k") { return eat(function () { this.setLine(this.buf.slice(0, this.pos), this.pos); }); }
      if (k === "w") { return eat(this.killWord); }
      if (k === "d") {
        return eat(function () {
          if (!this.buf.length) { this.submit("exit", true); }
          else { this.setLine(this.buf.slice(0, this.pos) + this.buf.slice(this.pos + 1), this.pos); }
        });
      }
      if (e.key === "ArrowLeft") { return eat(function () { this.wordMove(-1); }); }
      if (e.key === "ArrowRight") { return eat(function () { this.wordMove(1); }); }
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      var ak = e.key.toLowerCase();
      if (ak === "b") { return eat(function () { this.wordMove(-1); }); }
      if (ak === "f") { return eat(function () { this.wordMove(1); }); }
      if (ak === "backspace") { return eat(this.killWord); }
    }

    switch (e.key) {
      case "Enter": return eat(function () { this.submit(this.buf); });
      case "Tab": return eat(this.complete);
      case "ArrowUp": return eat(function () { this.recall(-1); });
      case "ArrowDown": return eat(function () { this.recall(1); });
      case "ArrowLeft": return eat(function () { this.setLine(this.buf, this.pos - 1); });
      case "ArrowRight": return eat(function () { this.setLine(this.buf, this.pos + 1); });
      case "Home": return eat(function () { this.setLine(this.buf, 0); });
      case "End": return eat(function () { this.setLine(this.buf, this.buf.length); });
      case "Backspace": return eat(this.backspace);
      case "Delete":
        return eat(function () {
          if (this.pos < this.buf.length) { this.setLine(this.buf.slice(0, this.pos) + this.buf.slice(this.pos + 1), this.pos); }
        });
      default:
        break;
    }
    /* AltGr, and Option on a Mac keyboard, type characters (# on a British Mac
       is Option+3); xterm.js turns those into text. Other ctrl and cmd chords are
       the browser's: paste, new tab, reload. */
    if (e.ctrlKey && e.altKey) { return KEY_XTERM; }
    if (e.ctrlKey || e.metaKey) { return KEY_BROWSER; }
    if (e.key.length === 1 || e.key === "Unidentified" || e.key === "Process" || e.key === "Dead") { return KEY_XTERM; }
    return KEY_BROWSER;
  };

  Terminal.prototype.killWord = function () {
    var i = this.pos;
    while (i > 0 && isSpace(this.buf.charAt(i - 1))) { i--; }
    while (i > 0 && !isSpace(this.buf.charAt(i - 1))) { i--; }
    this.setLine(this.buf.slice(0, i) + this.buf.slice(this.pos), i);
  };

  Terminal.prototype.wordMove = function (dir) {
    var i = this.pos;
    if (dir < 0) {
      while (i > 0 && isSpace(this.buf.charAt(i - 1))) { i--; }
      while (i > 0 && !isSpace(this.buf.charAt(i - 1))) { i--; }
    } else {
      while (i < this.buf.length && isSpace(this.buf.charAt(i))) { i++; }
      while (i < this.buf.length && !isSpace(this.buf.charAt(i))) { i++; }
    }
    this.setLine(this.buf, i);
  };

  Terminal.prototype.interrupt = function () {
    if (this.mode === "ask" && this.askResolve) {
      var rej = this.askReject;
      this.finishInput("", "^C");
      this.mode = "line"; this.askResolve = null; this.askReject = null; this.mask = false;
      this.buf = ""; this.pos = 0;
      if (rej) { rej(new Signal("cancel")); }
      return;
    }
    if (this.busy && this.session) {
      this.session.cancelled = true;
      this.fireCancel();
      this.screen.write("^C\n");
      return;
    }
    this.finishInput(null, "^C");
    this.buf = ""; this.pos = 0;
    this.histIdx = -1;
    this.newPrompt();
  };

  /* ---- history ---- */

  Terminal.prototype.recall = function (dir) {
    var S = this.session;
    if (!S || !S.history.length) { return; }
    if (this.histIdx === -1) {
      if (dir > 0) { return; }
      this.histDraft = this.buf;
      this.histIdx = S.history.length;
    }
    var idx = this.histIdx + dir;
    if (idx < 0) { idx = 0; }
    if (idx >= S.history.length) {
      this.histIdx = -1;
      this.setLine(this.histDraft || "");
      return;
    }
    this.histIdx = idx;
    this.setLine(S.history[idx]);
  };

  /* !! and !n, but not inside single quotes, which is where a real shell stops too. */
  Terminal.prototype.expandHistory = function (line) {
    var S = this.session;
    if (!S || line.indexOf("!") < 0) { return line; }
    var hist = S.history;

    function lookup(ref) {
      if (ref === "!") { return hist.length ? hist[hist.length - 1] : null; }
      if (/^-\d+$/.test(ref)) {
        var back = parseInt(ref.slice(1), 10);
        return hist.length >= back ? hist[hist.length - back] : null;
      }
      if (/^\d+$/.test(ref)) {
        var n = parseInt(ref, 10);
        return hist[n - 1] === undefined ? null : hist[n - 1];
      }
      for (var i = hist.length - 1; i >= 0; i--) {
        if (hist[i].indexOf(ref) === 0) { return hist[i]; }
      }
      return null;
    }

    var out = "", i = 0, single = false;
    while (i < line.length) {
      var c = line.charAt(i);
      if (c === "'") { single = !single; out += c; i++; continue; }
      if (c === "\\" && !single) { out += c + line.charAt(i + 1); i += 2; continue; }
      if (c === "!" && !single) {
        var m = /^!(!|-?\d+|[A-Za-z][\w.-]*)/.exec(line.slice(i));
        if (m) {
          var found = lookup(m[1]);
          out += found === null ? m[0] : found;
          i += m[0].length;
          continue;
        }
      }
      out += c;
      i++;
    }
    return out;
  };

  /* ---- completion ---- */

  Terminal.prototype.completionContext = function () {
    var upto = this.buf.slice(0, this.pos);
    var m = /(^|[\s|;&><])([^\s|;&><]*)$/.exec(upto);
    var partial = m ? m[2] : "";
    var start = this.pos - partial.length;
    var head = upto.slice(0, start).replace(/[|;&]\s*$/, "");
    var words = head.trim().length ? head.trim().split(/\s+/) : [];
    return { partial: partial, start: start, words: words, first: words.length === 0 };
  };

  Terminal.prototype.pathCandidates = function (partial) {
    var S = this.session;
    if (!S) { return []; }
    var slash = partial.lastIndexOf("/");
    var dirPart = slash < 0 ? "" : partial.slice(0, slash + 1);
    var namePart = slash < 0 ? partial : partial.slice(slash + 1);
    var base;
    try { base = S.fs.resolve(S.cwd, dirPart === "" ? "." : dirPart); } catch (e) { return []; }
    var entries;
    try { entries = S.fs.list(base); } catch (e) { return []; }
    var out = [];
    for (var i = 0; i < entries.length; i++) {
      var n = entries[i].name;
      if (n.indexOf(namePart) !== 0) { continue; }
      if (namePart.charAt(0) !== "." && n.charAt(0) === ".") { continue; }
      out.push(dirPart + n + (entries[i].type === "dir" ? "/" : ""));
    }
    return out;
  };

  Terminal.prototype.complete = function () {
    var S = this.session;
    if (!S) { return; }
    var c = this.completionContext();
    var ci = S.ciEnabled();
    var head = ci ? c.partial.toLowerCase() : c.partial;
    function starts(name) {
      var s = ci ? String(name).toLowerCase() : String(name);
      return s.indexOf(head) === 0;
    }
    var cands = [];
    if (c.first) {
      var names = S.commandNames();
      for (var i = 0; i < names.length; i++) {
        if (starts(names[i])) { cands.push(names[i]); }
      }
      if (c.partial.indexOf("/") >= 0 || c.partial.charAt(0) === "." || !cands.length) {
        cands = cands.concat(this.pathCandidates(c.partial));
      }
    } else {
      var cmd = S.command(c.words[0]);
      var own = null;
      if (cmd && typeof cmd.complete === "function") {
        try { own = cmd.complete(S.seedCtx(), c.words.concat([c.partial]), c.partial); } catch (e) { own = null; }
      }
      if (own && own.length) {
        for (var j = 0; j < own.length; j++) {
          if (starts(own[j])) { cands.push(String(own[j])); }
        }
      }
      if (!cands.length) { cands = this.pathCandidates(c.partial); }
    }

    /* fold away case-only duplicates, or a Windows def offers every name twice */
    var seen = {};
    cands = cands.filter(function (v) {
      var key = ci ? v.toLowerCase() : v;
      if (has(seen, key)) { return false; }
      seen[key] = 1;
      return true;
    }).sort(function (a, b) {
      var la = ci ? a.toLowerCase() : a, lb = ci ? b.toLowerCase() : b;
      return la < lb ? -1 : la > lb ? 1 : 0;
    });
    if (!cands.length) { return; }

    if (cands.length === 1) {
      var one = cands[0];
      var suffix = one.charAt(one.length - 1) === "/" ? "" : " ";
      this.setLine(this.buf.slice(0, c.start) + one + suffix + this.buf.slice(this.pos),
        c.start + one.length + suffix.length);
      this.completeState = null;
      return;
    }

    var common = cands[0];
    for (var k = 1; k < cands.length; k++) {
      var a = common, b = cands[k], n = 0;
      while (n < a.length && n < b.length && a.charAt(n) === b.charAt(n)) { n++; }
      common = a.slice(0, n);
    }
    /* on a case insensitive system, filling in the canonical spelling is progress even
       when the length does not change */
    if (common.length > c.partial.length || (ci && common.length === c.partial.length && common !== c.partial)) {
      this.setLine(this.buf.slice(0, c.start) + common + this.buf.slice(this.pos), c.start + common.length);
      this.completeState = { at: common, shown: false };
      return;
    }
    if (this.completeState && this.completeState.at === c.partial && this.completeState.shown) { return; }
    /* list the leaf names, not the directory prefix the user already typed */
    var lead = c.partial.slice(0, c.partial.lastIndexOf("/") + 1);
    var shown = lead ? cands.map(function (x) { return x.indexOf(lead) === 0 ? x.slice(lead.length) : x; }) : cands;
    this.finishInput(this.buf);
    this.screen.write(columnise(shown, this.screen.cols) + "\n");
    this.completeState = { at: c.partial, shown: true };
    this.newPrompt();
  };

  /* ---- ask, raw mode, pager ---- */

  Terminal.prototype.ask = function (prompt, opts) {
    var self = this;
    opts = opts || {};
    return new Promise(function (res, rej) {
      self.askPrompt = prompt == null ? "" : String(prompt);
      self.mask = !!opts.mask;
      self.mode = "ask";
      self.busy = false;
      self.askResolve = res;
      self.askReject = rej;
      self.buf = ""; self.pos = 0;
      self.preparePrompt();
      self.render();
      self.focus();
    });
  };

  /* opts.ctrlC:false hands ctrl+C to the handler as a key like any other, and
     opts.focus:false leaves the focus wherever it was, for a caller that wants raw
     mode standing but does not want the keyboard yet. */
  Terminal.prototype.raw = function (handler, opts) {
    var self = this;
    opts = opts || {};
    return new Promise(function (res) {
      self.mode = "raw";
      self.rawHandler = handler;
      self.rawTrapC = opts.ctrlC !== false;
      self.rawDone = res;
      self.render();
      if (opts.focus !== false) { self.focus(); }
    });
  };

  Terminal.prototype.endRaw = function () {
    this.mode = "line";
    this.rawHandler = null;
    this.rawTrapC = true;
    var done = this.rawDone;
    this.rawDone = null;
    this.render();
    if (done) { done(); }
  };

  /* The pager is drawn on xterm.js's alternate screen, so it covers the window
     without touching what is in it, and when it closes the text is printed into
     the scrollback the way it always has been here. */
  Terminal.prototype.page = function (text) {
    var self = this, xt = this.xt;
    text = undim(String(text));
    var list = [], rows = 0;
    var top = 0, typing = null, lastPat = "", note = "";
    function layout() {
      list = pagerRows(text, Math.max(10, xt.cols));
      rows = Math.max(4, xt.rows - 1);
    }

    function draw() {
      var max = Math.max(0, list.length - rows);
      if (top > max) { top = max; }
      var end = Math.min(list.length, top + rows);
      var s = "";
      for (var i = 0; i < rows; i++) {
        var r = top + i < end ? list[top + i] : null;
        s += "\x1b[" + (i + 1) + ";1H\x1b[0m\x1b[2K" + (r ? r.s : "") + "\x1b[0m";
      }
      var pct = list.length <= rows ? 100 : Math.round((end / list.length) * 100);
      var status;
      if (typing !== null) { status = "/" + typing; }
      else if (note) { status = note; }
      else if (end >= list.length) { status = "(END)  q quit  b back  / search"; }
      else { status = ":  " + pct + "%  space next  b back  / search  q quit"; }
      status = status.slice(0, xt.cols);
      s += "\x1b[" + (rows + 1) + ";1H\x1b[0m\x1b[2K\x1b[7m" + status + repeat(" ", xt.cols - textWidth(status)) + "\x1b[0m";
      note = "";
      xt.write(s);
    }

    function find(dir) {
      if (!lastPat) { return; }
      var pat = lastPat.toLowerCase();
      var i = top + dir;
      while (i >= 0 && i < list.length) {
        if (list[i].p.toLowerCase().indexOf(pat) >= 0) { top = i; draw(); return; }
        i += dir;
      }
      note = "Pattern not found";
      draw();
    }

    layout();
    xt.write("\x1b[?1049h\x1b[?25l");
    draw();
    var sub = xt.onResize(function () { layout(); draw(); });
    return this.raw(function (k) {
      if (typing !== null) {
        if (k.key === "Enter") { lastPat = typing; typing = null; find(1); return; }
        if (k.key === "Escape") { typing = null; draw(); return; }
        if (k.key === "Backspace") { typing = typing.slice(0, -1); draw(); return; }
        if (k.text) { typing += k.text; draw(); }
        return;
      }
      var max = Math.max(0, list.length - rows);
      if (k.key === "q" || k.key === "Escape" || (k.ctrl && (k.key === "c" || k.key === "C"))) {
        sub.dispose();
        xt.write("\x1b[?1049l");
        self.screen.write(text.charAt(text.length - 1) === "\n" ? text : text + "\n");
        return false;
      }
      if (k.key === " " || k.key === "f" || k.key === "PageDown") { top = Math.min(max, top + rows); }
      else if (k.key === "b" || k.key === "PageUp") { top = Math.max(0, top - rows); }
      else if (k.key === "ArrowDown" || k.key === "j" || k.key === "Enter") { top = Math.min(max, top + 1); }
      else if (k.key === "ArrowUp" || k.key === "k") { top = Math.max(0, top - 1); }
      else if (k.key === "g" || k.key === "Home") { top = 0; }
      else if (k.key === "G" || k.key === "End") { top = max; }
      else if (k.key === "/") { typing = ""; }
      else if (k.key === "n") { find(1); return; }
      else if (k.key === "N") { find(-1); return; }
      draw();
    });
  };

  /* ---- running a line ---- */

  Terminal.prototype.submit = function (line, silent) {
    var self = this;
    var S = this.session;
    if (this.mode === "ask") {
      var res = this.askResolve;
      var value = this.buf;
      this.finishInput(this.mask ? "" : value);
      this.mode = "line";
      this.askResolve = null; this.askReject = null;
      this.mask = false;
      this.buf = ""; this.pos = 0;
      this.busy = true;
      if (res) { res(value); }
      return;
    }
    if (this.ended) { this.restart(); return; }

    var expanded = this.expandHistory(line);
    this.finishInput(silent ? line : this.buf);
    this.buf = ""; this.pos = 0;
    this.histIdx = -1;
    this.completeState = null;

    if (!line.trim()) { this.newPrompt(); return; }
    if (expanded !== line) { this.screen.write(expanded + "\n"); }
    if (S && S.history[S.history.length - 1] !== expanded) {
      S.history.push(expanded);
      S.saveHistory();
    }

    this.busy = true;
    this.sink = new ScreenSink(this);
    S.cancelled = false;
    var runner = this.runner;

    Promise.resolve()
      .then(function () { return runner.runLine(expanded, S, {}); })
      .catch(function (e) {
        if (isSignal(e) && e.kind === "exit") { self.ended = true; S.exitCode = e.value | 0; return; }
        if (isSignal(e) && e.kind === "cancel") { S.exitCode = 130; return; }
        if (e && e.name === "TermError") { self.screen.write("\x1b[31m" + e.message + "\x1b[0m\n"); S.exitCode = e.code || 1; return; }
        if (window.console) { console.error(e); }
        self.screen.write("\x1b[31mterminal: internal error: " + (e && e.message ? e.message : String(e)) + "\x1b[0m\n");
        S.exitCode = 1;
      })
      .then(function () { return self.sink.finish(); })
      .then(function () {
        self.busy = false;
        S.fs.flush();
        if (self.ended) {
          self.screen.write("logout\n\n[session ended, press Enter to start a new one]\n");
          self.promptHead = ""; self.promptTail = ""; self.promptWidth = 0; self.promptLines = 0;
          self.render();
          return;
        }
        if (self.mode === "line") { self.newPrompt(); }
        self.emit("done", S.exitCode);
      });
  };

  Terminal.prototype.restart = function () {
    this.ended = false;
    var S = this.session;
    this.start(S.def.id, S.variant ? S.variant.id : null, S.shell);
  };

  Terminal.prototype.runProgrammatic = function (line) {
    if (this.busy || this.mode !== "line") { return; }
    this.setLine(line);
    this.submit(line);
  };

  /* ---------------------------------------------------------- fallback OS */

  var FALLBACK = {
    id: "none",
    name: "No system",
    shells: ["sh"],
    env: { HOME: "/home/sayer", USER: "sayer", PATH: "/usr/bin:/bin", HOSTNAME: "sayer" },
    prompt: function (ctx) { return "\x1b[2msayer:" + ctx.cwd + "$ \x1b[0m"; },
    fs: function () {
      return {
        "/home/sayer": { type: "dir" },
        "/home/sayer/readme.txt": { type: "file", content: "No operating system module is loaded.\n" }
      };
    },
    commands: {}
  };

  /* -------------------------------------------------------------- public */

  function boot(host, opts) {
    opts = opts || {};
    if (typeof window.Terminal !== "function") { throw new Error("xterm.js did not load"); }
    var term = new Terminal(host, opts);
    term.start(opts.os, opts.variant, opts.shell);
    return {
      term: term,
      focus: function () { term.focus(); },
      clear: function () { term.screen.clear(); term.newPrompt(); },
      run: function (line) { term.runProgrammatic(line); },
      setOS: function (id, variant, shell) { term.ended = false; return term.start(id, variant, shell); },
      setScrollback: function (n) { term.setScrollback(n); },
      setFontSize: function (px) { term.setFontSize(px); },
      setCursor: function (style) { term.setCursor(style); },
      resetFs: function () {
        term.session.fs.reset();
        term.session.cwd = term.session.env.HOME;
        term.session.env.PWD = term.session.cwd;
        term.screen.write("filesystem reset\n");
        term.newPrompt();
      },
      clearHistory: function () { term.session.history = []; term.session.saveHistory(); },
      state: function () {
        var S = term.session;
        return {
          os: S.def.id, osName: S.def.name,
          variant: S.variant ? S.variant.id : null,
          shell: S.shell, user: S.user, host: S.host, cwd: S.cwd,
          title: term.titleText(),
          shells: (S.def.shells || []).slice(),
          exitCode: S.exitCode
        };
      },
      systems: function () { return registry.slice(); },
      on: function (name, fn) { term.on(name, fn); }
    };
  }

  window.TermError = TermError;

  return {
    register: register,
    boot: boot,
    systems: function () { return registry.slice(); },
    TermError: TermError,
    /* the shell built-ins, so a module can wrap one rather than patch the table.
       A run may throw a control signal (exit does): let it through, do not swallow it. */
    builtins: BUILTIN_VIEW,
    /* exported for OS modules that want the same column layout as help */
    columns: columnise,
    /* For a system with a screen of its own: the same colours, and the same
       filter that keeps faint text at full strength, for a stream of bytes. */
    theme: xtermTheme,
    undimmer: function () { return new Undimmer(); },
    escapeHtml: esc,
    version: 1
  };
})();
