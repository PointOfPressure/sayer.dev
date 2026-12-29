/* macOS Sonoma personality for the terminal engine.
   BSD userland, zsh by default, bash as a second shell. */
(function () {
  "use strict";
  if (typeof Term === "undefined" || !Term.register) return;

  var TE = (typeof TermError !== "undefined" && TermError) || (Term && Term.TermError) || null;
  function fail(msg, code) {
    if (TE) { try { return new TE(msg, code === undefined ? 1 : code); } catch (e) {} }
    var e = new Error(msg); e.code = code === undefined ? 1 : code; e.termError = true; return e;
  }
  function rpad(s, n) { s = String(s); return s.length >= n ? s : s + new Array(n - s.length + 1).join(" "); }
  function lpad(s, n) { s = String(s); return s.length >= n ? s : new Array(n - s.length + 1).join(" ") + s; }
  function two(n) { return n < 10 ? "0" + n : "" + n; }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function cols(ctx) { return (ctx.term && ctx.term.cols) || 80; }
  /* BSD tools ask isatty(1) before they lay anything out in columns or colour */
  function tty(ctx) { return !ctx || ctx.isTTY !== false; }
  /* Privilege lives in the engine: sudo sets the effective user and the filesystem
     enforces the rest. */
  function isRoot(ctx) { return !!ctx && ctx.effectiveUser === "root"; }
  function who(ctx) { return (ctx && (ctx.effectiveUser || ctx.user)) || "sayer"; }

  /* module state, one page load */
  var S = {
    shell: "zsh", stack: [], clip: "", boot: Date.now() - 4 * 3600e3 - 1320e3,
    brew: null, lectured: false, sudoAt: 0
  };

  /* ---------- BSD-ish getopt ---------- */
  var USAGE = {
    ls: "usage: ls [-@ABCFGHILOPRSTUWabcdefghiklmnopqrstuvwxy1%,] [-D format] [file ...]",
    du: "usage: du [-Aclnx] [-H | -L | -P] [-g | -h | -k | -m] [-a | -s | -d depth] [-B blocksize]\n          [-I mask] [-t threshold] [file ...]",
    find: "usage: find [-H | -L | -P] [-EXdsx] [-f path] path ... [expression]\n       find [-H | -L | -P] [-EXdsx] -f path [path ...] [expression]",
    stat: "usage: stat [-FLnq] [-f format | -l | -r | -s | -x] [-t timefmt] [file ...]",
    date: "usage: date [-jnRu] [-I[date|hours|minutes|seconds]] [-f input_fmt]\n            [-r filename|seconds] [-v[+|-]val[y|m|w|d|H|M|S]]\n            [[[[[cc]yy]mm]dd]HH]MM[.SS] [+output_fmt]",
    grep: "usage: grep [-abcdDEFGHhIiJLlMmnOopqRSsUVvwXxZz] [-A num] [-B num] [-C[num]]\n\t[-e pattern] [-f file] [--binary-files=value] [--color=when]\n\t[--context[=num]] [--directories=action] [--label] [--line-buffered]\n\t[--null] [pattern] [file ...]",
    df: "usage: df [-b | -g | -H | -h | -k | -m | -P] [-acilnY] [-,] [-T type] [-t] [file | filesystem ...]",
    wc: "usage: wc [-Lclmw] [file ...]",
    cut: "usage: cut -b list [-n] [file ...]\n       cut -c list [file ...]\n       cut -f list [-s] [-w | -d delim] [file ...]",
    sort: "usage: sort [-bcCdfghiRMmnrsuVz] [-k key] [-o output] [-t char] [-T dir] [file ...]",
    chmod: "usage:\tchmod [-fhv] [-R [-H | -L | -P]] [-a | +a | =a  [i][# [ n]]] mode|entry file ...",
    head: "usage: head [-n lines | -c bytes] [file ...]",
    base64: "usage:\tbase64 [-hDd] [-b num] [-i in_file] [-o out_file]",
    sed: "usage: sed [-Ealnru] command [file ...]\n       sed [-Ealnru] [-e command] [-f command_file] [-i extension] [file ...]"
  };
  /* valid: chars accepted. withArg: chars that consume a value. */
  function getopt(argv, valid, withArg, name) {
    var f = {}, a = [], stop = false;
    withArg = withArg || "";
    for (var i = 1; i < argv.length; i++) {
      var t = argv[i];
      if (stop) { a.push(t); continue; }
      if (t === "--") { stop = true; continue; }
      if (t.length > 1 && t.charAt(0) === "-") {
        /* ls and grep use getopt_long on macOS, the rest use plain getopt */
        if (t.charAt(1) === "-") throw fail(name === "ls" || name === "grep"
          ? name + ": " + (name === "grep" ? "invalid" : "unrecognized") + " option " + (name === "grep" ? "-- " + t.slice(2, 3) : "`" + t + "'") + "\n" + (USAGE[name] || "")
          : name + ": illegal option -- -\n" + (USAGE[name] || ""), 1);
        for (var j = 1; j < t.length; j++) {
          var c = t.charAt(j);
          if (valid.indexOf(c) < 0) throw fail(name + ": " + (name === "grep" ? "invalid" : "illegal") +
            " option -- " + c + "\n" + (USAGE[name] || ""), 1);
          if (withArg.indexOf(c) >= 0) {
            var v = t.slice(j + 1);
            if (!v) { v = argv[++i]; if (v === undefined) throw fail(name + ": option requires an argument -- " + c + "\n" + (USAGE[name] || ""), 1); }
            f[c] = v; j = t.length; break;
          }
          f[c] = true;
        }
      } else a.push(t);
    }
    return { f: f, a: a };
  }

  /* ---------- paths ---------- */
  function abs(ctx, p) { return ctx.fs.resolve(ctx.cwd, p); }
  function base(p) { return p === "/" ? "/" : p.replace(/\/+$/, "").split("/").pop(); }
  function dirOf(p) { var q = p.replace(/\/+$/, "").replace(/\/[^/]*$/, ""); return q || "/"; }
  function must(ctx, p, who) {
    var t = abs(ctx, p), st = ctx.fs.stat(t);
    if (!st) throw fail(who + ": " + p + ": No such file or directory", 1);
    return t;
  }
  function readFile(ctx, p, who) {
    var t = abs(ctx, p), st = ctx.fs.stat(t);
    if (!st) throw fail(who + ": " + p + ": No such file or directory", 1);
    if (st.type === "dir") throw fail(who + ": " + p + ": Is a directory", 1);
    return ctx.fs.read(t);
  }
  function tilde(ctx, p) {
    var h = ctx.env.HOME || "/Users/sayer";
    return p === h ? "~" : (p.indexOf(h + "/") === 0 ? "~" + p.slice(h.length) : p);
  }

  /* ---------- mode / owner rendering ---------- */
  var XATTR = {};   /* path -> "@" or "+" marker, macOS extended attrs and ACLs */
  function modeStr(st) {
    var m = st.mode;
    if (typeof m === "string") { if (m.length === 10) return m; m = parseInt(m, 8) || 0; }
    if (typeof m !== "number") m = st.type === "dir" ? 493 : 420;
    var s = st.link ? "l" : st.chr ? "c" : st.type === "dir" ? "d" : "-";
    var r = ["---", "--x", "-w-", "-wx", "r--", "r-x", "rw-", "rwx"];
    return s + r[(m >> 6) & 7] + r[(m >> 3) & 7] + r[m & 7];
  }
  function groupOf(o) { return o === "root" ? "wheel" : o === "_www" ? "_www" : "staff"; }
  function isExec(st) {
    var m = st.mode; if (typeof m === "string") m = parseInt(m, 8) || 0;
    return st.type === "file" && typeof m === "number" && (m & 73) !== 0;
  }
  function lsDate(ms) {
    var d = new Date(ms || Date.now()), now = Date.now();
    var recent = Math.abs(now - d.getTime()) < 15552000000;   /* six months */
    return MON[d.getMonth()] + " " + lpad(d.getDate(), 2) + " " +
      (recent ? two(d.getHours()) + ":" + two(d.getMinutes()) : lpad(d.getFullYear(), 5));
  }
  function entries(ctx, path) {
    var list = ctx.fs.list(path);
    return list.map(function (e) {
      var st = null;
      try { st = ctx.fs.stat(path === "/" ? "/" + e.name : path + "/" + e.name); } catch (x) {}
      return {
        name: e.name, type: e.type, size: e.size || 0, mtime: e.mtime || Date.now(),
        mode: e.mode !== undefined ? e.mode : (st && st.mode), owner: (st && st.owner) || "sayer",
        chr: !!e.chr, major: e.major, minor: e.minor, link: e.symlink || null
      };
    });
  }

  /* ---------- filesystem ---------- */
  var SYS_APPS = ["App Store", "Automator", "Books", "Calculator", "Calendar", "Chess", "Clock",
    "Contacts", "Dictionary", "FaceTime", "Find My", "Font Book", "Freeform", "Home", "Image Capture",
    "Launchpad", "Mail", "Maps", "Messages", "Mission Control", "Music", "News", "Notes", "Photo Booth",
    "Photos", "Podcasts", "Preview", "QuickTime Player", "Reminders", "Shortcuts", "Siri", "Stickies",
    "Stocks", "System Settings", "TextEdit", "Time Machine", "TV", "Voice Memos", "Weather"];
  var UTILS = ["Activity Monitor", "AirPort Utility", "Audio MIDI Setup", "Bluetooth File Exchange",
    "ColorSync Utility", "Console", "Digital Color Meter", "Disk Utility", "Grapher", "Keychain Access",
    "Migration Assistant", "Screenshot", "Script Editor", "System Information", "Terminal", "VoiceOver Utility"];
  var APPS = ["1Password", "Docker", "Figma", "GarageBand", "Google Chrome", "iMovie", "iTerm",
    "Keynote", "Numbers", "Pages", "Safari", "Slack", "Spotify", "Visual Studio Code", "Xcode"];
  var USRBIN = ["awk", "base64", "basename", "bc", "cal", "cat", "chmod", "chown", "cksum", "cmp", "codesign",
    "cp", "curl", "cut", "date", "diff", "dirname", "du", "env", "expr", "file", "find", "git", "grep", "groups",
    "gzip", "head", "hostname", "id", "killall", "less", "ln", "ls", "man", "md5", "mkdir", "more", "mv", "nano",
    "nc", "netstat", "nohup", "open", "openssl", "patch", "pbcopy", "pbpaste", "perl", "ping", "plutil",
    "printf", "ps", "python3", "rm", "rsync", "say", "scp", "sed", "seq", "shasum", "sort", "split", "ssh",
    "stat", "strings", "sudo", "sw_vers", "tail", "tar", "tee", "top", "touch", "tr", "uname", "uniq", "unzip",
    "uptime", "vi", "vim", "wc", "whoami", "xargs", "yes", "zip", "zsh"];

  var ZSHRC = [
    "# ~/.zshrc", "",
    'export PATH="/opt/homebrew/bin:/opt/homebrew/sbin:$PATH"',
    "export EDITOR=vi",
    "export CLICOLOR=1",
    "export LSCOLORS=exfxcxdxbxegedabagacad", "",
    "alias ll='ls -lahG'",
    "alias la='ls -aG'",
    "alias ..='cd ..'",
    "alias ...='cd ../..'",
    "alias gs='git status'", "",
    "autoload -Uz compinit && compinit",
    "setopt HIST_IGNORE_DUPS SHARE_HISTORY",
    "HISTSIZE=10000",
    "SAVEHIST=10000",
    "HISTFILE=~/.zsh_history", ""
  ].join("\n");

  /* deterministic jitter so seeded files do not all share one clock time */
  function day(n) { return Date.now() - n * 86400000 - ((n * 3607) % 1381) * 60000; }

  function fsTree() {
    var t = {}, i;
    function d(p, o, m, mt) { t[p] = { type: "dir", owner: o || "sayer", mode: m === undefined ? 493 : m, mtime: mt || day(30) }; }
    function f(p, c, o, m, mt) { t[p] = { type: "file", content: c === undefined ? "" : c, owner: o || "sayer", mode: m === undefined ? 420 : m, mtime: mt || day(9) }; }

    d("/", "root", 493, day(220)); d("/Users", "root"); d("/Users/Shared", "root", 1023);
    d("/Applications", "root", 509, day(12)); d("/Applications/Utilities", "root", 493);
    d("/System", "root", 493, day(220)); d("/System/Applications", "root");
    d("/System/Applications/Utilities", "root"); d("/System/Library", "root");
    d("/System/Library/CoreServices", "root"); d("/System/Volumes", "root"); d("/System/Volumes/Data", "root");
    d("/Library", "root", 509); d("/Library/Application Support", "root"); d("/Library/Preferences", "root");
    d("/Library/Developer", "root"); d("/Library/Developer/CommandLineTools", "root");
    d("/Library/Developer/CommandLineTools/usr", "root"); d("/Library/Developer/CommandLineTools/usr/bin", "root");
    d("/usr", "root"); d("/usr/bin", "root"); d("/usr/sbin", "root"); d("/usr/lib", "root");
    d("/usr/share", "root"); d("/usr/share/man", "root"); d("/usr/local", "root"); d("/usr/local/bin", "root");
    d("/bin", "root"); d("/sbin", "root"); d("/etc", "root"); d("/var", "root"); d("/tmp", "root", 1023);
    d("/private", "root"); d("/private/etc", "root"); d("/private/tmp", "root", 1023); d("/private/var", "root");
    d("/dev", "root"); d("/cores", "root"); d("/Volumes", "root"); d("/Volumes/Macintosh HD", "root");
    d("/opt", "root"); d("/opt/homebrew", "sayer", 493, day(3)); d("/opt/homebrew/bin", "sayer", 493, day(3));
    d("/opt/homebrew/sbin"); d("/opt/homebrew/etc"); d("/opt/homebrew/var"); d("/opt/homebrew/opt");
    d("/opt/homebrew/Cellar", "sayer", 493, day(3));

    for (i = 0; i < SYS_APPS.length; i++) d("/System/Applications/" + SYS_APPS[i] + ".app", "root", 493, day(96));
    for (i = 0; i < UTILS.length; i++) d("/System/Applications/Utilities/" + UTILS[i] + ".app", "root", 493, day(96));
    for (i = 0; i < APPS.length; i++) d("/Applications/" + APPS[i] + ".app", "root", 493, day(20 + (i % 40)));
    for (i = 0; i < USRBIN.length; i++) f("/usr/bin/" + USRBIN[i], "", "root", 493, day(96));
    f("/bin/zsh", "", "root", 493, day(96)); f("/bin/bash", "", "root", 493, day(96));
    f("/bin/sh", "", "root", 493, day(96)); f("/bin/ls", "", "root", 493, day(96));
    f("/usr/sbin/sysctl", "", "root", 493, day(96)); f("/usr/sbin/diskutil", "", "root", 493, day(96));
    f("/usr/sbin/spctl", "", "root", 493, day(96)); f("/usr/sbin/softwareupdate", "", "root", 493, day(96));
    f("/usr/bin/xcode-select", "", "root", 493, day(96)); f("/bin/launchctl", "", "root", 493, day(96));
    f("/usr/sbin/system_profiler", "", "root", 493, day(96)); f("/usr/bin/caffeinate", "", "root", 493, day(96));
    f("/usr/bin/defaults", "", "root", 493, day(96)); f("/usr/sbin/ifconfig", "", "root", 493, day(96));

    var H = "/Users/sayer";
    d(H, "sayer", 493, day(1));
    ["Desktop", "Documents", "Downloads", "Movies", "Music", "Pictures", "Public"].forEach(function (n) { d(H + "/" + n, "sayer", 448, day(2)); });
    d(H + "/Library", "sayer", 448, day(2)); d(H + "/Library/Preferences", "sayer", 448, day(1));
    d(H + "/Library/Application Support", "sayer", 448, day(4)); d(H + "/Library/Caches", "sayer", 448, day(1));
    d(H + "/Library/LaunchAgents", "sayer", 448, day(40)); d(H + "/.ssh", "sayer", 448, day(120));
    d(H + "/Projects", "sayer", 493, day(2));
    ["Desktop", "Documents", "Downloads", "Movies", "Music", "Pictures", "Public"].forEach(function (n) { XATTR[H + "/" + n] = "+"; });
    XATTR[H] = "+";

    f(H + "/.zshrc", ZSHRC, "sayer", 420, day(11));
    f(H + "/.zprofile", 'eval "$(/opt/homebrew/bin/brew shellenv)"\n', "sayer", 420, day(60));
    f(H + "/.zsh_history", [": 1754500011:0;brew update", ": 1754500098:0;git status",
      ": 1754500140:0;cd ~/Projects", ": 1754500221:0;ls -la", ": 1754500402:0;sw_vers"].join("\n") + "\n", "sayer", 384, day(0));
    f(H + "/.gitconfig", "[user]\n\tname = sayer\n\temail = sayer@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\texcludesfile = ~/.gitignore_global\n", "sayer", 420, day(58));
    f(H + "/.ssh/known_hosts", "github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl\n", "sayer", 384, day(41));
    f(H + "/.ssh/id_ed25519.pub", "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA7pWQ2xkTvOJ0mHnkq3F1yZ9r6uCcYwPz4Ld8bV0sXn sayer@Sayers-MacBook-Pro\n", "sayer", 420, day(120));
    f(H + "/.CFUserTextEncoding", "0:0\n", "sayer", 420, day(200));
    f(H + "/Documents/notes.md", "# Notes\n\n- BSD sed needs the empty string after -i\n- stat is -f on macOS, not -c\n- pbcopy and pbpaste are the good bit\n", "sayer", 420, day(3));
    f(H + "/Documents/todo.txt", "book the MOT\nrenew domain\nfix the kitchen tap\nreply to the accountant\n", "sayer", 420, day(1));
    f(H + "/Documents/budget.csv", "month,in,out\n2026-05,4210.00,3188.42\n2026-06,4210.00,2974.10\n2026-07,4380.00,3502.77\n", "sayer", 420, day(6));
    f(H + "/Desktop/Screenshot 2026-08-05 at 14.22.08.png", "PNG\r\n\n [truncated]\n", "sayer", 420, day(3));
    f(H + "/Desktop/scratch.txt", "one\ntwo\nthree\ntwo\n", "sayer", 420, day(0));
    f(H + "/Downloads/node-v22.5.1.pkg", "[binary]\n", "sayer", 420, day(14));
    f(H + "/Downloads/invoice-2026-07.pdf", "%PDF-1.7\n[binary]\n", "sayer", 420, day(21));
    f(H + "/Projects/README.md", "# Projects\n\nNothing in here leaves the machine.\n", "sayer", 420, day(2));
    f("/etc/hosts", "##\n# Host Database\n#\n# localhost is used to configure the loopback interface\n# when the system is booting.  Do not change this entry.\n##\n127.0.0.1\tlocalhost\n255.255.255.255\tbroadcasthost\n::1             localhost\n", "root", 420, day(200));
    f("/etc/shells", "# List of acceptable shells for chpass(1).\n/bin/bash\n/bin/csh\n/bin/dash\n/bin/ksh\n/bin/sh\n/bin/tcsh\n/bin/zsh\n", "root", 420, day(200));
    f("/etc/paths", "/usr/local/bin\n/System/Cryptexes/App/usr/bin\n/usr/bin\n/bin\n/usr/sbin\n/sbin\n", "root", 420, day(200));
    return t;
  }

  /* ---------- plist store for defaults ---------- */
  var PREFS = "/Users/sayer/Library/Preferences/";
  var SEED = {
    "com.apple.dock": { autohide: true, "autohide-delay": 0, magnification: false, orientation: "bottom", "show-recents": false, tilesize: 48 },
    "com.apple.finder": { AppleShowAllFiles: false, FXPreferredViewStyle: "clmv", ShowPathbar: true, ShowStatusBar: true, _FXShowPosixPathInTitle: true },
    "com.apple.screencapture": { "disable-shadow": true, location: "~/Desktop", type: "png" },
    "com.apple.menuextra.clock": { DateFormat: "EEE d MMM HH:mm", FlashDateSeparators: false, IsAnalog: false },
    "NSGlobalDomain": { AppleInterfaceStyle: "Dark", AppleShowAllExtensions: true, InitialKeyRepeat: 15, KeyRepeat: 2, "com.apple.swipescrolldirection": true }
  };
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
  function toPlist(o) {
    var out = ['<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">', "<dict>"];
    Object.keys(o).forEach(function (k) {
      var v = o[k];
      out.push("\t<key>" + esc(k) + "</key>");
      if (typeof v === "boolean") out.push("\t<" + v + "/>");
      else if (typeof v === "number") out.push(v % 1 ? "\t<real>" + v + "</real>" : "\t<integer>" + v + "</integer>");
      else out.push("\t<string>" + esc(v) + "</string>");
    });
    out.push("</dict>", "</plist>", "");
    return out.join("\n");
  }
  function fromPlist(x) {
    var o = {}, re = /<key>([\s\S]*?)<\/key>\s*(?:<(string|integer|real)>([\s\S]*?)<\/\2>|<(true|false)\/>)/g, m;
    while ((m = re.exec(x))) {
      var k = m[1].replace(/&lt;/g, "<").replace(/&amp;/g, "&");
      if (m[4]) o[k] = m[4] === "true";
      else if (m[2] === "string") o[k] = m[3].replace(/&lt;/g, "<").replace(/&amp;/g, "&");
      else o[k] = parseFloat(m[3]);
    }
    return o;
  }
  function prefPath(dom) { return PREFS + (dom === "NSGlobalDomain" ? ".GlobalPreferences" : dom) + ".plist"; }
  function seedPrefs(ctx) {
    Object.keys(SEED).forEach(function (dom) {
      var p = prefPath(dom);
      if (!ctx.fs.exists(p)) { try { ctx.fs.write(p, toPlist(SEED[dom])); } catch (e) {} }
    });
  }
  function readDomain(ctx, dom) {
    var p = prefPath(dom);
    if (!ctx.fs.exists(p)) return null;
    try { return fromPlist(ctx.fs.read(p)); } catch (e) { return null; }
  }
  function domains(ctx) {
    var out = [];
    try {
      ctx.fs.list(PREFS).forEach(function (e) {
        if (!/\.plist$/.test(e.name)) return;
        var n = e.name.replace(/\.plist$/, "");
        out.push(n === ".GlobalPreferences" ? "NSGlobalDomain" : n);
      });
    } catch (e) {}
    return out.sort();
  }
  function plistVal(v) {
    if (typeof v === "boolean") return v ? "1" : "0";
    return String(v);
  }
  function dumpDict(o) {
    var out = ["{"];
    Object.keys(o).sort().forEach(function (k) {
      var v = o[k], s;
      if (typeof v === "boolean") s = v ? "1" : "0";
      else if (typeof v === "number") s = String(v);
      else s = /^[A-Za-z0-9_.\/~-]+$/.test(v) ? v : '"' + v + '"';
      out.push("    " + (/^[A-Za-z0-9_.]+$/.test(k) ? k : '"' + k + '"') + " = " + s + ";");
    });
    out.push("}");
    return out.join("\n");
  }

  /* ---------- processes ---------- */
  var PROCS = [
    { pid: 1, user: "root", cpu: 0.0, mem: 0.1, cmd: "/sbin/launchd", tt: "??", stat: "Ss", time: "12:41.08" },
    { pid: 92, user: "root", cpu: 0.0, mem: 0.1, cmd: "/usr/libexec/UserEventAgent (System)", tt: "??", stat: "Ss", time: "0:04.11" },
    { pid: 145, user: "root", cpu: 0.1, mem: 0.2, cmd: "/usr/sbin/systemstats --daemon", tt: "??", stat: "Ss", time: "1:12.94" },
    { pid: 401, user: "sayer", cpu: 0.4, mem: 0.6, cmd: "/System/Library/CoreServices/loginwindow.app/Contents/MacOS/loginwindow console", tt: "??", stat: "Ss", time: "0:21.66" },
    { pid: 468, user: "sayer", cpu: 1.2, mem: 2.4, cmd: "/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder", tt: "??", stat: "S", time: "2:58.03" },
    { pid: 470, user: "sayer", cpu: 2.1, mem: 1.9, cmd: "/System/Library/CoreServices/Dock.app/Contents/MacOS/Dock", tt: "??", stat: "S", time: "4:33.71" },
    { pid: 512, user: "sayer", cpu: 0.0, mem: 0.3, cmd: "/usr/libexec/pbs", tt: "??", stat: "S", time: "0:02.40" },
    { pid: 588, user: "sayer", cpu: 0.2, mem: 0.5, cmd: "/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal", tt: "??", stat: "S", time: "0:44.19" },
    { pid: 604, user: "sayer", cpu: 0.0, mem: 0.2, cmd: "-zsh", tt: "s000", stat: "Ss", time: "0:00.61" },
    { pid: 731, user: "sayer", cpu: 12.4, mem: 8.8, cmd: "/Applications/Safari.app/Contents/MacOS/Safari", tt: "??", stat: "S", time: "18:02.55" },
    { pid: 744, user: "sayer", cpu: 6.7, mem: 5.1, cmd: "/System/Library/StagedFrameworks/Safari/SafariShared.framework/Versions/A/XPCServices/com.apple.Safari.SearchHelper.xpc/Contents/MacOS/com.apple.Safari.SearchHelper", tt: "??", stat: "S", time: "3:11.02" },
    { pid: 802, user: "sayer", cpu: 3.3, mem: 6.2, cmd: "/Applications/Visual Studio Code.app/Contents/MacOS/Electron", tt: "??", stat: "S", time: "9:47.30" },
    { pid: 918, user: "sayer", cpu: 0.9, mem: 1.4, cmd: "/Applications/Slack.app/Contents/MacOS/Slack", tt: "??", stat: "S", time: "1:26.88" },
    { pid: 1042, user: "_windowserver", cpu: 9.8, mem: 3.7, cmd: "/System/Library/PrivateFrameworks/SkyLight.framework/Resources/WindowServer -daemon", tt: "??", stat: "Ss", time: "44:19.02" },
    { pid: 1188, user: "sayer", cpu: 0.0, mem: 0.1, cmd: "ps", tt: "s000", stat: "R+", time: "0:00.01" }
  ];

  /* ---------- md5, for md5(1) ---------- */
  function md5(str) {
    function rl(n, c) { return (n << c) | (n >>> (32 - c)); }
    function ad(x, y) { var l = (x & 0xFFFF) + (y & 0xFFFF); return (((x >> 16) + (y >> 16) + (l >> 16)) << 16) | (l & 0xFFFF); }
    function cmn(q, a, b, x, s, t) { return ad(rl(ad(ad(a, q), ad(x, t)), s), b); }
    function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
    function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
    function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
    function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }
    var bytes = [], i, cc;
    for (i = 0; i < str.length; i++) {
      cc = str.charCodeAt(i);
      if (cc < 128) bytes.push(cc);
      else if (cc < 2048) bytes.push(192 | (cc >> 6), 128 | (cc & 63));
      else bytes.push(224 | (cc >> 12), 128 | ((cc >> 6) & 63), 128 | (cc & 63));
    }
    var n = bytes.length, words = [];
    for (i = 0; i < n; i++) words[i >> 2] = (words[i >> 2] || 0) | (bytes[i] << ((i % 4) * 8));
    words[n >> 2] = (words[n >> 2] || 0) | (0x80 << ((n % 4) * 8));
    var len = (((n + 8) >> 6) + 1) * 16;
    for (i = 0; i < len; i++) if (words[i] === undefined) words[i] = 0;
    words[len - 2] = n * 8;
    var a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
    var K = [-680876936, -389564586, 606105819, -1044525330, -176418897, 1200080426, -1473231341, -45705983,
      1770035416, -1958414417, -42063, -1990404162, 1804603682, -40341101, -1502002290, 1236535329,
      -165796510, -1069501632, 643717713, -373897302, -701558691, 38016083, -660478335, -405537848,
      568446438, -1019803690, -187363961, 1163531501, -1444681467, -51403784, 1735328473, -1926607734,
      -378558, -2022574463, 1839030562, -35309556, -1530992060, 1272893353, -155497632, -1094730640,
      681279174, -358537222, -722521979, 76029189, -640364487, -421815835, 530742520, -995338651,
      -198630844, 1126891415, -1416354905, -57434055, 1700485571, -1894986606, -1051523, -2054922799,
      1873313359, -30611744, -1560198380, 1309151649, -145523070, -1120210379, 718787259, -343485551];
    var SH = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    for (i = 0; i < len; i += 16) {
      var oa = a, ob = b, oc = c, od = d, j, g, F;
      for (j = 0; j < 64; j++) {
        if (j < 16) { F = ff; g = j; }
        else if (j < 32) { F = gg; g = (5 * j + 1) % 16; }
        else if (j < 48) { F = hh; g = (3 * j + 5) % 16; }
        else { F = ii; g = (7 * j) % 16; }
        var A = a, B = b, Cc = c, D = d;
        b = F(A, B, Cc, D, words[i + g], SH[((j >> 4) << 2) + (j % 4)], K[j]);
        a = D; d = Cc; c = B;
      }
      a = ad(a, oa); b = ad(b, ob); c = ad(c, oc); d = ad(d, od);
    }
    var hex = "";
    [a, b, c, d].forEach(function (v) {
      for (var k = 0; k < 4; k++) { var by = (v >> (k * 8)) & 255; hex += "0123456789abcdef".charAt(by >> 4) + "0123456789abcdef".charAt(by & 15); }
    });
    return hex;
  }

  /* ---------- homebrew ---------- */
  var FORMULAE = {
    "bat": { v: "0.24.0", bin: "bat", d: "Clone of cat(1) with syntax highlighting and Git integration", lic: "Apache-2.0", home: "https://github.com/sharkdp/bat", deps: [], files: 14, size: "5.1MB" },
    "ca-certificates": { v: "2024-07-02", d: "Mozilla CA certificate store", lic: "MPL-2.0", home: "https://curl.se/docs/caextract.html", deps: [], files: 3, size: "228.4KB" },
    "cmake": { v: "3.30.1", bin: "cmake", d: "Cross-platform make", lic: "BSD-3-Clause", home: "https://www.cmake.org/", deps: [], files: 3169, size: "58.4MB" },
    "coreutils": { v: "9.5", bin: "gls", d: "GNU File, Shell, and Text utilities", lic: "GPL-3.0-or-later", home: "https://www.gnu.org/software/coreutils/", deps: ["gmp"], files: 484, size: "16.8MB" },
    "cowsay": { v: "3.8.4", bin: "cowsay", d: "Configurable talking characters in ASCII art", lic: "GPL-3.0-only", home: "https://github.com/cowsay-org/cowsay", deps: [], files: 82, size: "154.7KB" },
    "curl": { v: "8.9.0", bin: "curl", d: "Get a file from an HTTP, HTTPS or FTP server", lic: "curl", home: "https://curl.se", deps: ["brotli", "libnghttp2", "openssl@3"], files: 531, size: "4.6MB" },
    "fd": { v: "10.1.0", bin: "fd", d: "Simple, fast and user-friendly alternative to find", lic: "Apache-2.0", home: "https://github.com/sharkdp/fd", deps: [], files: 13, size: "3.4MB" },
    "ffmpeg": { v: "7.0.1", bin: "ffmpeg", d: "Play, record, convert, and stream audio and video", lic: "GPL-3.0-or-later", home: "https://ffmpeg.org/", deps: ["lame", "x264", "x265"], files: 292, size: "94.2MB" },
    "figlet": { v: "2.2.5", bin: "figlet", d: "Banner-like program prints strings as ASCII art", lic: "AFL-2.0", home: "http://www.figlet.org/", deps: [], files: 452, size: "1.4MB" },
    "fzf": { v: "0.54.0", bin: "fzf", d: "Command-line fuzzy finder written in Go", lic: "MIT", home: "https://github.com/junegunn/fzf", deps: [], files: 25, size: "5.2MB" },
    "gettext": { v: "0.22.5", d: "GNU internationalization (i18n) and localization (l10n) library", lic: "GPL-3.0-or-later", home: "https://www.gnu.org/software/gettext/", deps: [], files: 2016, size: "22.7MB" },
    "gh": { v: "2.53.0", bin: "gh", d: "GitHub command-line tool", lic: "MIT", home: "https://cli.github.com/", deps: [], files: 155, size: "37.1MB" },
    "git": { v: "2.45.2", bin: "git", d: "Distributed revision control system", lic: "GPL-2.0-only", home: "https://git-scm.com", deps: ["gettext", "pcre2"], files: 1656, size: "56.3MB" },
    "htop": { v: "3.3.0", bin: "htop", d: "Improved top (interactive process viewer)", lic: "GPL-2.0-or-later", home: "https://htop.dev/", deps: ["ncurses"], files: 15, size: "376.6KB" },
    "imagemagick": { v: "7.1.1-36", bin: "magick", d: "Tools and libraries to manipulate images in many formats", lic: "ImageMagick", home: "https://imagemagick.org/index.php", deps: ["freetype", "libpng", "webp"], files: 813, size: "27.8MB" },
    "jq": { v: "1.7.1", bin: "jq", d: "Lightweight and flexible command-line JSON processor", lic: "MIT", home: "https://jqlang.github.io/jq/", deps: ["oniguruma"], files: 19, size: "1.2MB" },
    "libidn2": { v: "2.3.7", d: "International domain name library (IDNA2008, Punycode and TR46)", lic: "GPL-3.0-or-later", home: "https://www.gnu.org/software/libidn/#libidn2", deps: ["gettext"], files: 78, size: "1.0MB" },
    "neovim": { v: "0.10.1", bin: "nvim", d: "Ambitious Vim-fork focused on extensibility and agility", lic: "Apache-2.0", home: "https://neovim.io/", deps: ["libuv", "luajit", "tree-sitter"], files: 2011, size: "34.5MB" },
    "nmap": { v: "7.95", bin: "nmap", d: "Port scanning utility for large networks", lic: "NMAP", home: "https://nmap.org/", deps: ["openssl@3"], files: 137, size: "27.4MB" },
    "node": { v: "22.5.1", bin: "node", d: "Platform built on V8 to build network applications", lic: "MIT", home: "https://nodejs.org/", deps: ["icu4c", "openssl@3"], files: 2394, size: "82.1MB" },
    "oniguruma": { v: "6.9.9", d: "Regular expressions library", lic: "BSD-2-Clause", home: "https://github.com/kkos/oniguruma", deps: [], files: 16, size: "1.4MB" },
    "openssl@3": { v: "3.3.1", bin: "openssl", d: "Cryptography and SSL/TLS Toolkit", lic: "Apache-2.0", home: "https://openssl.org/", deps: ["ca-certificates"], files: 6873, size: "34.0MB" },
    "pandoc": { v: "3.2.1", bin: "pandoc", d: "Swiss-army knife of markup format conversion", lic: "GPL-2.0-or-later", home: "https://pandoc.org/", deps: [], files: 8, size: "180.3MB" },
    "pcre2": { v: "10.44", d: "Perl compatible regular expressions library with a new API", lic: "BSD-3-Clause", home: "https://www.pcre.org/", deps: [], files: 230, size: "6.3MB" },
    "python@3.12": { v: "3.12.4", bin: "python3", d: "Interpreted, interactive, object-oriented programming language", lic: "Python-2.0", home: "https://www.python.org/", deps: ["mpdecimal", "openssl@3", "sqlite", "xz"], files: 3253, size: "65.7MB" },
    "readline": { v: "8.2.10", d: "Library for command-line editing", lic: "GPL-3.0-or-later", home: "https://tiswww.case.edu/php/chet/readline/rltop.html", deps: [], files: 48, size: "1.7MB" },
    "ripgrep": { v: "14.1.0", bin: "rg", d: "Search tool like grep and The Silver Searcher", lic: "MIT", home: "https://github.com/BurntSushi/ripgrep", deps: ["pcre2"], files: 14, size: "5.8MB" },
    "sqlite": { v: "3.46.0", bin: "sqlite3", d: "Command-line interface for SQLite", lic: "blessing", home: "https://sqlite.org/index.html", deps: ["readline"], files: 12, size: "4.6MB" },
    "tmux": { v: "3.4", bin: "tmux", d: "Terminal multiplexer", lic: "ISC", home: "https://tmux.github.io/", deps: ["libevent", "ncurses"], files: 10, size: "1.0MB" },
    "tree": { v: "2.1.3", bin: "tree", d: "Display directories as trees (with optional colour/HTML output)", lic: "GPL-2.0-only", home: "https://gitlab.com/OldManProgrammer/unix-tree", deps: [], files: 8, size: "159.5KB" },
    "watch": { v: "4.0.4", bin: "watch", d: "Executes a program periodically, showing output fullscreen", lic: "GPL-2.0-or-later", home: "https://gitlab.com/procps-ng/procps", deps: ["ncurses"], files: 9, size: "111.2KB" },
    "wget": { v: "1.24.5", bin: "wget", d: "Internet file retriever", lic: "GPL-3.0-or-later", home: "https://www.gnu.org/software/wget/", deps: ["libidn2", "openssl@3"], files: 92, size: "4.2MB" },
    "xz": { v: "5.6.2", bin: "xz", d: "General-purpose data compression with high compression ratio", lic: "GPL-2.0-or-later", home: "https://tukaani.org/xz/", deps: [], files: 95, size: "1.7MB" },
    "yt-dlp": { v: "2024.7.25", bin: "yt-dlp", d: "Feature-rich command-line audio/video downloader", lic: "Unlicense", home: "https://github.com/yt-dlp/yt-dlp", deps: ["python@3.12"], files: 21, size: "13.7MB" },
    "zstd": { v: "1.5.6", bin: "zstd", d: "Zstandard is a real-time compression algorithm", lic: "BSD-3-Clause", home: "https://facebook.github.io/zstd/", deps: ["lz4", "xz"], files: 31, size: "2.2MB" }
  };
  var PREINSTALLED = ["ca-certificates", "gettext", "git", "libidn2", "openssl@3", "pcre2", "readline", "sqlite", "xz", "zstd"];
  var BREWDB = "/opt/homebrew/.installed";

  function installed(ctx) {
    if (S.brew) return S.brew;
    var list = PREINSTALLED.slice();
    try { if (ctx.fs.exists(BREWDB)) list = JSON.parse(ctx.fs.read(BREWDB)); } catch (e) {}
    S.brew = list.filter(function (n) { return FORMULAE[n]; });
    return S.brew;
  }
  function saveBrew(ctx) { try { ctx.fs.write(BREWDB, JSON.stringify(S.brew)); } catch (e) {} }

  /* commands provided by an installed formula, wired at install time and at boot */
  var FORMULA_CMD = {};
  function wire(ctx, name) {
    var fo = FORMULAE[name];
    if (!fo || !fo.bin) return;
    var bin = fo.bin, path = "/opt/homebrew/bin/" + bin;
    try { if (!ctx.fs.exists(path)) ctx.fs.write(path, ""); } catch (e) {}
    var table = ctx.os && ctx.os.commands;
    if (table && !table[bin]) {
      table[bin] = FORMULA_CMD[bin] || {
        help: fo.d,
        run: function (c, argv) {
          if (argv[1] === "--version" || argv[1] === "-V" || argv[1] === "-v")
            return bin + " " + fo.v;
          throw fail(bin + ": missing operand\nTry '" + bin + " --help' for more information.", 1);
        }
      };
    }
  }
  function wireAll(ctx) { installed(ctx).forEach(function (n) { wire(ctx, n); }); }

  /* ================= commands ================= */
  var C = {};

  /* ---------- ls ---------- */
  function colourise(e, on) {
    if (!on) return e.name;
    if (e.type === "dir") return "\x1b[34m" + e.name + "\x1b[0m";
    if (isExec(e)) return "\x1b[31m" + e.name + "\x1b[0m";
    return e.name;
  }
  function suffix(e, on) { return on ? (e.type === "dir" ? "/" : (isExec(e) ? "*" : "")) : ""; }
  function columnise(items, width) {
    if (!items.length) return "";
    var max = 0, i;
    for (i = 0; i < items.length; i++) max = Math.max(max, items[i].plain.length);
    var cw = max + 2, n = Math.max(1, Math.floor(width / cw));
    if (n === 1) return items.map(function (x) { return x.text; }).join("\n");
    var rows = Math.ceil(items.length / n), out = [];
    for (var r = 0; r < rows; r++) {
      var line = "";
      for (var c = 0; c < n; c++) {
        var it = items[c * rows + r];
        if (!it) continue;
        var last = !items[(c + 1) * rows + r];
        line += it.text + (last ? "" : new Array(cw - it.plain.length + 1).join(" "));
      }
      out.push(line);
    }
    return out.join("\n");
  }
  C.ls = {
    help: "list directory contents (BSD)",
    man: "LS(1)\n\nNAME\n     ls -- list directory contents\n\nSYNOPSIS\n     " + USAGE.ls.slice(7) +
      "\n\nDESCRIPTION\n     -G      Enable colorized output. This option is equivalent to defining\n" +
      "             CLICOLOR in the environment. GNU's --color is not supported.\n" +
      "     -l      List in long format.\n     -a      Include entries whose names begin with a dot.\n" +
      "     -A      Like -a but without . and ..\n     -h      Use unit suffixes on sizes with -l.\n" +
      "     -@      Display extended attribute keys.\n     -t      Sort by time modified.\n" +
      "     -S      Sort by size.\n     -r      Reverse the sort order.\n     -R      Recurse.\n",
    run: function (ctx, argv) {
      var o = getopt(argv, "aAlL1FGhRSTtrdip@enosCx", "", "ls"), f = o.f, args = o.a.length ? o.a : ["."];
      var colour = (!!f.G || ctx.env.CLICOLOR === "1") && tty(ctx);
      var out = [], dirs = [], files = [], i;
      for (i = 0; i < args.length; i++) {
        var p = abs(ctx, args[i]), st = ctx.fs.stat(p);
        if (!st) { out.push({ err: "ls: " + args[i] + ": No such file or directory" }); continue; }
        if (st.type === "dir" && !f.d) dirs.push({ label: args[i], path: p });
        else files.push({ name: args[i], type: st.type, size: st.size || 0, mtime: st.mtime, mode: st.mode,
          owner: st.owner || "sayer", full: p, chr: !!st.chr, major: st.major, minor: st.minor, link: st.symlink || null });
      }
      var bad = out.length, res = [];
      out.forEach(function (e) { ctx.err(e.err + "\n"); });
      if (files.length) res.push(render(ctx, files, f, colour, null));
      for (i = 0; i < dirs.length; i++) {
        var head = (dirs.length + files.length > 1) ? dirs[i].label + ":" : null;
        res.push(listDir(ctx, dirs[i].path, head, f, colour, res.length > 0 || files.length > 0));
      }
      if (bad) ctx.exit(1);
      return res.join("\n").replace(/\n+$/, "");
    }
  };
  function listDir(ctx, path, head, f, colour, spaced) {
    var es = entries(ctx, path);
    if (!f.a && !f.A) es = es.filter(function (e) { return e.name.charAt(0) !== "."; });
    if (f.a) {
      var here = ctx.fs.stat(path) || { mode: 493, owner: "sayer", mtime: Date.now() };
      var up = ctx.fs.stat(dirOf(path)) || here;
      es = [{ name: ".", type: "dir", size: 96, mtime: here.mtime, mode: here.mode, owner: here.owner || "sayer" },
        { name: "..", type: "dir", size: 96, mtime: up.mtime, mode: up.mode, owner: up.owner || "root" }].concat(es);
    }
    var body = render(ctx, es, f, colour, path);
    var out = (spaced ? "\n" : "") + (head ? head + "\n" : "") + body;
    if (f.R) {
      es.forEach(function (e) {
        if (e.type !== "dir" || e.name === "." || e.name === "..") return;
        var sub = path === "/" ? "/" + e.name : path + "/" + e.name;
        out += "\n" + listDir(ctx, sub, sub, f, colour, true);
      });
    }
    return out;
  }
  function render(ctx, es, f, colour, path) {
    es = es.slice();
    if (f.t) es.sort(function (a, b) { return (b.mtime || 0) - (a.mtime || 0); });
    else if (f.S) es.sort(function (a, b) { return (b.size || 0) - (a.size || 0); });
    else es.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0; });
    if (f.r) es.reverse();
    if (!es.length) return "";
    if (f.l || f.n || f.o) {
      var total = 0, rows = [], anyMark = false;
      es.forEach(function (e) {
        var st = { type: e.type, mode: e.mode, size: e.size, chr: e.chr, link: e.link };
        total += e.type === "dir" || e.chr || e.link ? 0 : Math.ceil((e.size || 0) / 512);
        var full = e.name === "." ? path : e.name === ".." ? dirOf(path)
          : path ? (path === "/" ? "/" + e.name : path + "/" + e.name) : e.name;
        var mark = XATTR[full] || (e.type === "file" && /\.(png|pdf|pkg|dmg|heic)$/.test(e.name) ? "@" : "");
        if (mark) anyMark = true;
        /* a device has no size, so ls prints its major and minor numbers instead */
        var size = e.chr ? e.major + ", " + lpad(e.minor, 3)
          : f.h ? human(e.size || 0) : String(e.type === "dir" ? 96 : (e.size || 0));
        rows.push([modeStr(st), mark, String(e.type === "dir" ? countKids(ctx, full) : 1),
          f.n ? "501" : (e.owner || "sayer"), f.n ? "20" : groupOf(e.owner || "sayer"), size,
          lsDate(e.mtime), colourise(e, colour) + suffix(e, f.F) + (e.link ? " -> " + e.link : "")]);
      });
      var w = [0, 0, 0, 0, 0, 0];
      rows.forEach(function (r) { for (var i = 2; i <= 5; i++) w[i] = Math.max(w[i], r[i].length); });
      var body = rows.map(function (r) {
        return r[0] + (anyMark ? (r[1] || " ") : "") + "  " + lpad(r[2], w[2]) + " " + rpad(r[3], w[3]) +
          "  " + rpad(r[4], w[4]) + "  " + lpad(r[5], w[5]) + " " + r[6] + " " + r[7];
      }).join("\n");
      return (path ? "total " + total + "\n" : "") + body;
    }
    if (f["1"] || (!f.C && !tty(ctx))) return es.map(function (e) { return colourise(e, colour) + suffix(e, f.F); }).join("\n");
    return columnise(es.map(function (e) {
      return { plain: e.name + suffix(e, f.F), text: colourise(e, colour) + suffix(e, f.F) };
    }), cols(ctx));
  }
  /* a directory's link count is 2 plus its subdirectories, not its files */
  function countKids(ctx, p) {
    try {
      var n = 2;
      ctx.fs.list(p).forEach(function (e) { if (e.type === "dir") n++; });
      return n;
    } catch (e) { return 2; }
  }
  function human(n) {
    if (n < 1024) return n + "B";
    var u = ["K", "M", "G", "T"], i = -1;
    while (n >= 1024 && i < 3) { n /= 1024; i++; }
    return (n < 10 ? n.toFixed(1) : Math.round(n)) + u[i];
  }

  /* ---------- navigation and plain files ---------- */
  C.cd = {
    help: "change the working directory",
    run: function (ctx, argv) {
      var t = argv[1];
      if (!t || t === "~") t = ctx.env.HOME || "/Users/sayer";
      if (t === "-") { t = ctx.env.OLDPWD || ctx.cwd; ctx.env.OLDPWD = ctx.cwd; ctx.chdir(t); return tilde(ctx, ctx.cwd); }
      var p = abs(ctx, t), st = ctx.fs.stat(p);
      if (!st) throw fail("cd: no such file or directory: " + t, 1);
      if (st.type !== "dir") throw fail("cd: not a directory: " + t, 1);
      ctx.env.OLDPWD = ctx.cwd;
      ctx.chdir(p);
      ctx.env.PWD = ctx.cwd;
    }
  };
  C.pwd = { help: "print working directory", run: function (ctx) { return ctx.cwd; } };
  C.cat = {
    help: "concatenate and print files",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "benstuv", "", "cat");
      if (!o.a.length) return stdin || "";
      var out = [], bad = false;
      o.a.forEach(function (a) {
        if (a === "-") { out.push(stdin || ""); return; }
        var p = abs(ctx, a), st = ctx.fs.stat(p);
        if (!st) { ctx.err("cat: " + a + ": No such file or directory\n"); bad = true; return; }
        if (st.type === "dir") { ctx.err("cat: " + a + ": Is a directory\n"); bad = true; return; }
        out.push(ctx.fs.read(p));
      });
      if (bad) ctx.exit(1);
      var s = out.join("");
      if (o.f.n) s = s.replace(/\n$/, "").split("\n").map(function (l, i) { return lpad(i + 1, 6) + "\t" + l; }).join("\n") + "\n";
      return s;
    }
  };
  /* head and tail still take the old -<count> form: head -3 means head -n 3 */
  function countShorthand(argv) {
    return argv.map(function (a, i) { return i && /^-\d+$/.test(a) ? "-n" + a.slice(1) : a; });
  }
  C.head = {
    help: "display first lines of a file",
    run: function (ctx, argv, stdin) {
      var o = getopt(countShorthand(argv), "nc", "nc", "head"), n = parseInt(o.f.n, 10) || 10;
      var srcs = o.a.length ? o.a : null;
      if (!srcs) return (stdin || "").split("\n").slice(0, n).join("\n");
      return srcs.map(function (a, i) {
        var body = readFile(ctx, a, "head").replace(/\n$/, "").split("\n").slice(0, n).join("\n");
        return (srcs.length > 1 ? (i ? "\n" : "") + "==> " + a + " <==\n" : "") + body;
      }).join("\n");
    }
  };
  C.tail = {
    help: "display the last lines of a file",
    run: function (ctx, argv, stdin) {
      var o = getopt(countShorthand(argv), "nfrc", "nc", "tail"), n = parseInt(o.f.n, 10) || 10;
      var src = o.a.length ? readFile(ctx, o.a[0], "tail") : (stdin || "");
      var L = src.replace(/\n$/, "").split("\n");
      return L.slice(Math.max(0, L.length - n)).join("\n");
    }
  };
  C.wc = {
    help: "word, line and byte count",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "clmwL", "", "wc"), f = o.f;
      var any = f.c || f.l || f.w || f.m;
      function one(txt, label) {
        var lines = txt.length ? (txt.match(/\n/g) || []).length + (txt.slice(-1) === "\n" ? 0 : 1) : 0;
        var words = txt.split(/\s+/).filter(Boolean).length, bytes = txt.length;
        var parts = [];
        if (!any || f.l) parts.push(lpad(lines, 8));
        if (!any || f.w) parts.push(lpad(words, 8));
        if (!any || f.c || f.m) parts.push(lpad(bytes, 8));
        return parts.join("") + (label ? " " + label : "");
      }
      if (!o.a.length) return one(stdin || "", "");
      var res = o.a.map(function (a) { return one(readFile(ctx, a, "wc"), a); });
      return res.join("\n");
    }
  };
  C.mkdir = {
    help: "make directories",
    run: function (ctx, argv) {
      var o = getopt(argv, "pvm", "m", "mkdir");
      if (!o.a.length) throw fail("usage: mkdir [-pv] [-m mode] directory ...", 1);
      o.a.forEach(function (a) {
        var p = abs(ctx, a);
        if (ctx.fs.exists(p) && !o.f.p) throw fail("mkdir: " + a + ": File exists", 1);
        if (!o.f.p && !ctx.fs.exists(dirOf(p))) throw fail("mkdir: " + a + ": No such file or directory", 1);
        ctx.fs.mkdir(p, { parents: !!o.f.p });
        if (o.f.v) ctx.write("mkdir: created directory '" + a + "'\n");
      });
    }
  };
  C.rmdir = {
    help: "remove empty directories",
    run: function (ctx, argv) {
      var o = getopt(argv, "p", "", "rmdir");
      o.a.forEach(function (a) {
        var p = abs(ctx, a), st = ctx.fs.stat(p);
        if (!st) throw fail("rmdir: " + a + ": No such file or directory", 1);
        if (st.type !== "dir") throw fail("rmdir: " + a + ": Not a directory", 1);
        if (ctx.fs.list(p).length) throw fail("rmdir: " + a + ": Directory not empty", 1);
        ctx.fs.rm(p, {});
      });
    }
  };
  C.rm = {
    help: "remove files and directories",
    run: function (ctx, argv) {
      var o = getopt(argv, "fiRrvdP", "", "rm");
      if (!o.a.length && !o.f.f) throw fail("usage: rm [-f | -i] [-dIPRrvW] file ...", 1);
      o.a.forEach(function (a) {
        var p = abs(ctx, a), st = ctx.fs.stat(p);
        if (!st) { if (!o.f.f) throw fail("rm: " + a + ": No such file or directory", 1); return; }
        if (st.type === "dir" && !(o.f.r || o.f.R || o.f.d)) throw fail("rm: " + a + ": is a directory", 1);
        ctx.fs.rm(p, { recursive: !!(o.f.r || o.f.R) });
        if (o.f.v) ctx.write(a + "\n");
      });
    }
  };
  C.cp = {
    help: "copy files",
    run: function (ctx, argv) {
      var o = getopt(argv, "RrpfivancX", "", "cp");
      if (o.a.length < 2) throw fail("usage: cp [-R [-H | -L | -P]] [-fi | -n] [-aclNpSsvXx] source_file target_file", 1);
      var dst = o.a.pop(), dp = abs(ctx, dst), dst_st = ctx.fs.stat(dp);
      if (o.a.length > 1 && (!dst_st || dst_st.type !== "dir")) throw fail("cp: " + dst + " is not a directory", 1);
      o.a.forEach(function (a) {
        var sp = abs(ctx, a), st = ctx.fs.stat(sp);
        if (!st) throw fail("cp: " + a + ": No such file or directory", 1);
        if (st.type === "dir" && !(o.f.R || o.f.r)) { ctx.err("cp: " + a + " is a directory (not copied).\n"); ctx.exit(1); return; }
        ctx.fs.cp(sp, dp, { recursive: true });
        if (o.f.v) ctx.write(a + " -> " + dst + "\n");
      });
    }
  };
  C.mv = {
    help: "move or rename files",
    run: function (ctx, argv) {
      var o = getopt(argv, "finv", "", "mv");
      if (o.a.length < 2) throw fail("usage: mv [-f | -i | -n] [-hv] source target", 1);
      var dst = o.a.pop(), dp = abs(ctx, dst), dst_st = ctx.fs.stat(dp);
      if (o.a.length > 1 && (!dst_st || dst_st.type !== "dir")) throw fail("mv: rename " + o.a[0] + " to " + dst + ": Not a directory", 1);
      o.a.forEach(function (a) {
        var sp = abs(ctx, a);
        if (!ctx.fs.exists(sp)) throw fail("mv: rename " + a + " to " + dst + ": No such file or directory", 1);
        ctx.fs.mv(sp, dp);
        if (o.f.v) ctx.write(a + " -> " + dst + "\n");
      });
    }
  };
  C.touch = {
    help: "change file access and modification times",
    run: function (ctx, argv) {
      var o = getopt(argv, "acmrt", "rt", "touch");
      if (!o.a.length) throw fail("usage: touch [-A [-][[hh]mm]SS] [-achm] [-r file] [-t [[CC]YY]MMDDhhmm[.SS]] file ...", 1);
      o.a.forEach(function (a) {
        var p = abs(ctx, a);
        if (!ctx.fs.exists(p)) {
          if (!ctx.fs.exists(dirOf(p))) throw fail("touch: " + a + ": No such file or directory", 1);
          ctx.fs.write(p, "");
        } else if (ctx.fs.stat(p).type === "file") ctx.fs.write(p, ctx.fs.read(p));
      });
    }
  };
  C.file = {
    help: "determine file type",
    run: function (ctx, argv) {
      if (argv.length < 2) throw fail("usage: file [-bcdDhiIkLnNprsvzZ0] [-e test] [-f namefile] [-F separator] [-m magicfiles] [-M magicfiles] file ...", 1);
      return argv.slice(1).map(function (a) {
        var p = abs(ctx, a), st = ctx.fs.stat(p);
        if (!st) return a + ": cannot open `" + a + "' (No such file or directory)";
        if (st.type === "dir") return a + ": directory";
        if (st.chr) return a + ": character special (" + st.major + "/" + st.minor + ")";
        if (st.symlink) return a + ": symbolic link to " + st.symlink;
        var body = ctx.fs.read(p);
        if (/\.png$/.test(a)) return a + ": PNG image data, 3024 x 1964, 8-bit/color RGBA, non-interlaced";
        if (/\.pdf$/.test(a)) return a + ": PDF document, version 1.7, 3 pages";
        if (/\.pkg$|\.dmg$/.test(a)) return a + ": xar archive version 1, compressed";
        if (!body.length) return a + ": empty";
        if (/^#!/.test(body)) return a + ": " + body.split("\n")[0].replace(/^#!\s*/, "") + " script text executable, ASCII text";
        return a + ": ASCII text";
      }).join("\n");
    }
  };
  C.ln = {
    help: "make links",
    run: function (ctx, argv) {
      var o = getopt(argv, "sfhinv", "", "ln");
      if (o.a.length < 1) throw fail("usage: ln [-Ffhinsv] source_file [target_file]", 1);
      var src = abs(ctx, o.a[0]), dst = abs(ctx, o.a[1] || base(o.a[0]));
      if (!ctx.fs.exists(src)) throw fail("ln: " + o.a[0] + ": No such file or directory", 1);
      if (ctx.fs.exists(dst) && !o.f.f) throw fail("ln: " + (o.a[1] || base(o.a[0])) + ": File exists", 1);
      ctx.fs.cp(src, dst, { recursive: true });
    }
  };
  C.cut = {
    help: "cut out selected fields of each line",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "bcdfns", "bcdf", "cut");
      var txt = o.a.length ? readFile(ctx, o.a[0], "cut") : (stdin || "");
      var d = o.f.d === undefined ? "\t" : o.f.d;
      var spec = o.f.f || o.f.c || o.f.b;
      if (!spec) throw fail(USAGE.cut, 1);
      var want = [];
      String(spec).split(",").forEach(function (r) {
        var m = /^(\d*)-(\d*)$/.exec(r);
        if (m) { var a = parseInt(m[1] || 1, 10), b = parseInt(m[2] || 999, 10); for (var i = a; i <= b; i++) want.push(i); }
        else want.push(parseInt(r, 10));
      });
      return txt.replace(/\n$/, "").split("\n").map(function (l) {
        if (o.f.c || o.f.b) return want.map(function (i) { return l.charAt(i - 1); }).join("");
        if (l.indexOf(d) < 0) return o.f.s ? null : l;
        var parts = l.split(d);
        return want.map(function (i) { return parts[i - 1]; }).filter(function (x) { return x !== undefined; }).join(d);
      }).filter(function (x) { return x !== null; }).join("\n");
    }
  };
  C.tr = {
    help: "translate characters",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "dsc", "", "tr");
      function set(s) {
        var out = "";
        for (var i = 0; i < s.length; i++) {
          if (s.charAt(i + 1) === "-" && s.charAt(i + 2)) {
            for (var c = s.charCodeAt(i); c <= s.charCodeAt(i + 2); c++) out += String.fromCharCode(c);
            i += 2;
          } else out += s.charAt(i);
        }
        return out;
      }
      var a = set(o.a[0] || ""), b = set(o.a[1] || ""), txt = stdin || "";
      if (o.f.d) return txt.split("").filter(function (c) { return a.indexOf(c) < 0; }).join("");
      return txt.split("").map(function (c) {
        var i = a.indexOf(c);
        return i < 0 ? c : (b.charAt(Math.min(i, b.length - 1)) || c);
      }).join("");
    }
  };
  C.sort = {
    help: "sort lines of text",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "bnrufkchtV", "kt", "sort");
      var txt = o.a.length ? o.a.map(function (a) { return readFile(ctx, a, "sort"); }).join("") : (stdin || "");
      var L = txt.replace(/\n$/, "").split("\n");
      if (!txt) return "";
      L.sort(function (x, y) {
        if (o.f.n) return (parseFloat(x) || 0) - (parseFloat(y) || 0);
        var a = o.f.f ? x.toLowerCase() : x, b = o.f.f ? y.toLowerCase() : y;
        return a < b ? -1 : a > b ? 1 : 0;
      });
      if (o.f.r) L.reverse();
      if (o.f.u) L = L.filter(function (v, i) { return i === 0 || L[i - 1] !== v; });
      return L.join("\n");
    }
  };
  C.uniq = {
    help: "report or filter out repeated lines",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "cdiu", "", "uniq");
      var txt = o.a.length ? readFile(ctx, o.a[0], "uniq") : (stdin || "");
      var L = txt.replace(/\n$/, "").split("\n"), out = [], i = 0;
      while (i < L.length) {
        var j = i; while (j < L.length && L[j] === L[i]) j++;
        var n = j - i;
        if (o.f.d && n < 2) { i = j; continue; }
        if (o.f.u && n > 1) { i = j; continue; }
        out.push(o.f.c ? lpad(n, 4) + " " + L[i] : L[i]);
        i = j;
      }
      return out.join("\n");
    }
  };
  /* u+x, go-w, a=r and friends, applied to the mode that is already there */
  function applySym(cur, spec, isDir) {
    var m = /^([ugoa]*)([-+=])([rwxXst]*)$/.exec(spec);
    if (!m) return null;
    var whom = m[1] || "a", op = m[2], what = m[3], bits = 0;
    if (what.indexOf("r") >= 0) bits |= 4;
    if (what.indexOf("w") >= 0) bits |= 2;
    if (what.indexOf("x") >= 0) bits |= 1;
    if (what.indexOf("X") >= 0 && (isDir || (cur & 73))) bits |= 1;
    var mask = 0;
    if (whom.indexOf("a") >= 0) mask = 511;
    else {
      if (whom.indexOf("u") >= 0) mask |= 448;
      if (whom.indexOf("g") >= 0) mask |= 56;
      if (whom.indexOf("o") >= 0) mask |= 7;
    }
    var val = ((bits << 6) | (bits << 3) | bits) & mask;
    if (op === "+") return cur | val;
    if (op === "-") return cur & ~val;
    return (cur & ~mask) | val;
  }
  C.chmod = {
    help: "change file modes",
    run: function (ctx, argv) {
      var o = getopt(argv, "fhvRHLPN", "", "chmod");
      if (o.a.length < 2) throw fail(USAGE.chmod, 1);
      var mode = o.a.shift();
      var octal = /^[0-7]{3,4}$/.test(mode) ? parseInt(mode, 8) : null;
      if (octal == null && !/^[ugoa]*[-+=][rwxXst]*(,[ugoa]*[-+=][rwxXst]*)*$/.test(mode))
        throw fail("chmod: Invalid file mode: " + mode, 1);
      var out = [];
      o.a.forEach(function (a) { apply(must(ctx, a, "chmod"), a); });
      return out.length ? out.join("\n") : undefined;
      function apply(p, label) {
        var st = ctx.fs.stat(p), next = st.mode;
        if (octal != null) next = octal;
        else {
          var specs = mode.split(",");
          for (var i = 0; i < specs.length; i++) {
            var r = applySym(next, specs[i], st.type === "dir");
            if (r == null) throw fail("chmod: Invalid file mode: " + mode, 1);
            next = r;
          }
        }
        try { ctx.fs.chmod(p, next); }
        catch (e) { ctx.err("chmod: " + label + ": " + e.message + "\n"); ctx.exit(1); return; }
        if (o.f.v) out.push(label + ": " + modeStr(st) + " [" + lpad((st.mode & 4095).toString(8), 4).replace(/ /g, "0") +
          "] -> " + modeStr({ type: st.type, mode: next }) + " [" + lpad((next & 4095).toString(8), 4).replace(/ /g, "0") + "]");
        if (o.f.R && st.type === "dir") {
          ctx.fs.list(p).forEach(function (k) { apply(p === "/" ? "/" + k.name : p + "/" + k.name, label + "/" + k.name); });
        }
      }
    }
  };
  C.chown = {
    help: "change file owner and group",
    run: function (ctx, argv) {
      var o = getopt(argv, "fhvRHLPn", "", "chown");
      if (o.a.length < 2) throw fail("usage: chown [-fhnvx] [-R [-H | -L | -P]] owner[:group] file ...", 1);
      var spec = o.a.shift().split(":"), user = spec[0], group = spec[1] || "";
      o.a.forEach(function (a) { apply(must(ctx, a, "chown"), a); });
      function apply(p, label) {
        try { ctx.fs.chown(p, user, group); }
        catch (e) { ctx.err("chown: " + label + ": " + e.message + "\n"); ctx.exit(1); return; }
        var st = ctx.fs.stat(p);
        if (o.f.R && st && st.type === "dir") {
          ctx.fs.list(p).forEach(function (k) { apply(p === "/" ? "/" + k.name : p + "/" + k.name, label + "/" + k.name); });
        }
      }
    }
  };

  /* ---------- everyday BSD tools ---------- */
  /* Run another command from inside one: sudo and xargs both need it. */
  function dispatch(ctx, argv, stdin) {
    var cm = C[argv[0]] || (typeof ctx.builtin === "function" ? ctx.builtin(argv[0]) : null);
    if (!cm) throw fail(argv[0] + ": command not found", 127);
    return cm.run(ctx, argv, stdin);
  }
  function textLines(t) {
    if (t == null || t === "") return [];
    var a = String(t).split("\n");
    if (a[a.length - 1] === "") a.pop();
    return a;
  }
  C.tee = {
    help: "copy standard input to files and to standard output",
    man: "TEE(1)\n\nNAME\n     tee -- pipe fitting\n\nSYNOPSIS\n     tee [-ai] [file ...]\n\n" +
      "DESCRIPTION\n     -a      Append to the files rather than overwriting them.\n" +
      "     -i      Ignore the SIGINT signal.\n",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "ai", "", "tee"), t = stdin == null ? "" : stdin;
      o.a.forEach(function (a) {
        var p = abs(ctx, a);
        try { if (o.f.a) ctx.fs.append(p, t); else ctx.fs.write(p, t); }
        catch (e) { ctx.err("tee: " + a + ": " + e.message + "\n"); ctx.exit(1); }
      });
      return t.slice(-1) === "\n" ? t.slice(0, -1) : t;
    }
  };
  C.xargs = {
    help: "build and execute command lines from standard input",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "0ptxnIJLs", "nIJLs", "xargs");
      var util = o.a.length ? o.a.slice() : ["echo"];
      var items = String(stdin == null ? "" : stdin).split(o.f["0"] ? "\0" : /\s+/)
        .filter(function (x) { return x !== ""; });
      var per = o.f.n ? Math.max(1, parseInt(o.f.n, 10)) : items.length || 1;
      var repl = o.f.I || o.f.J || null;
      var out = [], i;
      for (i = 0; i < items.length || (i === 0 && !repl); i += per) {
        var batch = items.slice(i, i + per), line;
        if (repl) line = util.map(function (w) { return w.split(repl).join(batch.join(" ")); });
        else line = util.concat(batch);
        if (o.f.t) ctx.err(line.join(" ") + "\n");
        try {
          var r = dispatch(ctx, line, null);
          if (typeof r === "string") { if (r !== "") out.push(r); }
          else if (Array.isArray(r)) out = out.concat(r);
        } catch (e) { ctx.err(e.message + "\n"); ctx.exit(e.code || 1); }
        if (!items.length) break;
      }
      return out.join("\n");
    }
  };
  C.yes = {
    help: "output a string repeatedly until killed",
    run: function (ctx, argv) {
      var s = argv.slice(1).join(" ") || "y", out = [];
      /* a real yes runs forever; a screenful is the useful part of that */
      for (var i = 0; i < (ctx.term.rows || 24) * 3; i++) out.push(s);
      return out.join("\n");
    }
  };
  C.printf = {
    help: "formatted output",
    run: function (ctx, argv) {
      if (argv.length < 2) throw fail("usage: printf format [arguments ...]", 1);
      var fmt = argv[1], args = argv.slice(2), ai = 0, out = "", used = false;
      function esc2(s) {
        return s.replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\r/g, "\r")
          .replace(/\\e/g, "\x1b").replace(/\\a/g, "\x07").replace(/\\\\/g, "\\");
      }
      function pass() {
        out += esc2(fmt).replace(/%(-?)(0?)(\d*)(?:\.(\d+))?([sdifxXoc%])/g, function (all, left, zero, wid, prec, kind) {
          if (kind === "%") return "%";
          used = true;
          var v = args[ai++], s;
          if (kind === "s") s = v == null ? "" : String(v);
          else if (kind === "c") s = v == null ? "" : String(v).charAt(0);
          else if (kind === "f") s = (parseFloat(v) || 0).toFixed(prec === undefined ? 6 : +prec);
          else if (kind === "x" || kind === "X") {
            s = (parseInt(v, 10) || 0).toString(16);
            if (kind === "X") s = s.toUpperCase();
          } else if (kind === "o") s = (parseInt(v, 10) || 0).toString(8);
          else s = String(Math.trunc(parseFloat(v) || 0));
          if (kind === "s" && prec !== undefined) s = s.slice(0, +prec);
          var w = wid ? parseInt(wid, 10) : 0;
          while (s.length < w) s = left ? s + " " : (zero && kind !== "s" ? "0" : " ") + s;
          return s;
        });
      }
      pass();
      /* the format is reused until the arguments run out, the way printf(1) does */
      while (used && ai < args.length) { pass(); }
      ctx.write(out);
      return undefined;
    }
  };
  C.basename = {
    help: "strip a directory and a suffix from a path",
    run: function (ctx, argv) {
      if (argv.length < 2) throw fail("usage: basename string [suffix]\n       basename [-a] [-s suffix] string [...]", 1);
      var n = base(argv[1].replace(/\/+$/, "")) || "/";
      if (argv[2] && n !== argv[2] && n.slice(-argv[2].length) === argv[2]) n = n.slice(0, -argv[2].length);
      return n;
    }
  };
  C.dirname = {
    help: "strip the last component from a path",
    run: function (ctx, argv) {
      if (argv.length < 2) throw fail("usage: dirname string [...]", 1);
      return argv.slice(1).map(function (a) {
        var q = a.replace(/\/+$/, "");
        return q.indexOf("/") < 0 ? "." : dirOf(q);
      }).join("\n");
    }
  };
  C.seq = {
    help: "print a sequence of numbers",
    run: function (ctx, argv) {
      var o = getopt(argv, "wfs", "fs", "seq");
      var nums = o.a.map(Number);
      if (!nums.length || nums.some(isNaN)) throw fail("usage: seq [-w] [-f format] [-s string] [-t string] [first [incr]] last", 1);
      var first = nums.length > 1 ? nums[0] : 1;
      var incr = nums.length > 2 ? nums[1] : 1;
      var last = nums[nums.length - 1];
      if (incr === 0) throw fail("seq: zero increment", 1);
      var out = [], v;
      for (v = first; incr > 0 ? v <= last + 1e-9 : v >= last - 1e-9; v += incr) {
        out.push(String(Math.round(v * 1e6) / 1e6));
      }
      if (o.f.w) {
        var w = 0;
        out.forEach(function (s) { w = Math.max(w, s.length); });
        out = out.map(function (s) { return lpad(s, w).replace(/ /g, "0"); });
      }
      return out.join(o.f.s === undefined ? "\n" : String(o.f.s));
    }
  };
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December"];
  /* one month as eight fixed width lines, so a year can be printed three across */
  function monthBlock(mon, yr, withYear) {
    var head = MONTHS[mon] + (withYear ? " " + yr : "");
    var lines = [rpad(new Array(Math.floor((20 - head.length) / 2) + 1).join(" ") + head, 20), "Su Mo Tu We Th Fr Sa"];
    var first = new Date(yr, mon, 1).getDay(), days = new Date(yr, mon + 1, 0).getDate();
    var row = new Array(first + 1).join("   "), d;
    for (d = 1; d <= days; d++) {
      row += lpad(d, 2) + " ";
      if ((first + d) % 7 === 0) { lines.push(rpad(row.replace(/\s+$/, ""), 20)); row = ""; }
    }
    if (row.replace(/\s/g, "")) lines.push(rpad(row.replace(/\s+$/, ""), 20));
    while (lines.length < 8) lines.push(rpad("", 20));
    return lines;
  }
  C.cal = {
    help: "display a calendar",
    run: function (ctx, argv) {
      var o = getopt(argv, "yjhm3", "m", "cal"), now = new Date();
      var year = o.f.y || (o.a.length === 1 && /^\d{3,4}$/.test(o.a[0]));
      var yr = o.a.length > 1 ? parseInt(o.a[1], 10)
        : o.a.length === 1 ? parseInt(o.a[0], 10) : now.getFullYear();
      var mon = o.a.length > 1 ? parseInt(o.a[0], 10) - 1 : now.getMonth();
      if (isNaN(yr) || isNaN(mon) || mon < 0 || mon > 11) {
        throw fail("usage: cal [-3hjy] [-A after] [-B before] [[month] year]", 1);
      }
      if (!year) return monthBlock(mon, yr, true).join("\n").replace(/\s+$/, "");
      var out = [rpad("", 28) + yr, ""], q, r;
      for (q = 0; q < 12; q += 3) {
        var cols = [monthBlock(q, yr, false), monthBlock(q + 1, yr, false), monthBlock(q + 2, yr, false)];
        for (r = 0; r < 8; r++) {
          out.push((cols[0][r] + "  " + cols[1][r] + "  " + cols[2][r]).replace(/\s+$/, ""));
        }
      }
      while (out.length && out[out.length - 1] === "") out.pop();
      return out.join("\n");
    }
  };
  C.groups = {
    help: "show group memberships",
    run: function (ctx) {
      if (isRoot(ctx)) return "wheel daemon kmem sys tty operator procview procmod everyone staff certusers localaccounts admin";
      return "staff everyone localaccounts _appserverusr admin _appserveradm _lpadmin com.apple.sharepoint.group.1 _appstore _lpoperator _developer _analyticsusers";
    }
  };
  C.diff = {
    help: "compare two files line by line",
    run: function (ctx, argv) {
      var o = getopt(argv, "uUbiqrwc", "U", "diff");
      if (o.a.length < 2) throw fail("usage: diff [-abdilpTtw] [-I pattern] [-F pattern] file1 file2", 2);
      var an = o.a[0], bn = o.a[1];
      var A = textLines(readFile(ctx, an, "diff")), B = textLines(readFile(ctx, bn, "diff"));
      var same = function (x, y) { return o.f.i ? x.toLowerCase() === y.toLowerCase() : x === y; };
      /* longest common subsequence: these files are small enough for the matrix */
      var i, j, L = [];
      for (i = 0; i <= A.length; i++) { L[i] = []; for (j = 0; j <= B.length; j++) L[i][j] = 0; }
      for (i = A.length - 1; i >= 0; i--) {
        for (j = B.length - 1; j >= 0; j--) {
          L[i][j] = same(A[i], B[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
        }
      }
      var hunks = [], del = [], add = [], da = 0, db = 0;
      i = 0; j = 0;
      function flush() {
        if (!del.length && !add.length) return;
        hunks.push({ a0: da, a: del.slice(), b0: db, b: add.slice() });
        del = []; add = [];
      }
      while (i < A.length && j < B.length) {
        if (same(A[i], B[j])) { flush(); i++; j++; continue; }
        if (!del.length && !add.length) { da = i; db = j; }
        if (L[i + 1][j] >= L[i][j + 1]) { del.push(A[i]); i++; }
        else { add.push(B[j]); j++; }
      }
      if (i < A.length || j < B.length) {
        if (!del.length && !add.length) { da = i; db = j; }
        while (i < A.length) { del.push(A[i]); i++; }
        while (j < B.length) { add.push(B[j]); j++; }
      }
      flush();
      if (!hunks.length) return undefined;
      ctx.exit(1);
      if (o.f.q) return "Files " + an + " and " + bn + " differ";
      var out = [];
      function rng(start, n) { return n <= 1 ? String(start + 1) : (start + 1) + "," + (start + n); }
      hunks.forEach(function (h) {
        var kind = !h.a.length ? "a" : !h.b.length ? "d" : "c";
        /* an append names the line it follows, a delete names where it would land */
        out.push((h.a.length ? rng(h.a0, h.a.length) : String(h.a0)) + kind +
          (h.b.length ? rng(h.b0, h.b.length) : String(h.b0)));
        h.a.forEach(function (l) { out.push("< " + l); });
        if (kind === "c") out.push("---");
        h.b.forEach(function (l) { out.push("> " + l); });
      });
      return out.join("\n");
    }
  };

  /* ---------- find (BSD) ---------- */
  function walk(ctx, root, depth, out, maxd) {
    out.push({ path: root, depth: depth });
    var st = ctx.fs.stat(root);
    if (!st || st.type !== "dir") return;
    if (maxd !== null && depth >= maxd) return;
    var kids;
    try { kids = ctx.fs.list(root); } catch (e) { return; }
    kids.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    kids.forEach(function (k) { walk(ctx, root === "/" ? "/" + k.name : root + "/" + k.name, depth + 1, out, maxd); });
  }
  function globRe(p) {
    return new RegExp("^" + p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$");
  }
  C.find = {
    help: "walk a file hierarchy (BSD)",
    run: function (ctx, argv) {
      var i = 1, paths = [];
      while (i < argv.length && argv[i].charAt(0) !== "-") { paths.push(argv[i]); i++; }
      if (!paths.length) {
        if (argv.length > 1 && argv[1].charAt(0) === "-") {
          var c = argv[1].charAt(1);
          if ("HLPEXdsxf".indexOf(c) < 0) throw fail("find: illegal option -- " + c + "\n" + USAGE.find, 1);
        }
        throw fail(USAGE.find, 1);
      }
      var pred = [], maxd = null, mind = 0, exec = null, printit = false;
      for (; i < argv.length; i++) {
        var t = argv[i];
        if (t === "-name") { var re = globRe(argv[++i] || ""); pred.push(function (p) { return re.test(base(p)); }); }
        else if (t === "-iname") { var re2 = new RegExp(globRe(argv[++i] || "").source, "i"); pred.push(function (p) { return re2.test(base(p)); }); }
        else if (t === "-path") { var re3 = globRe(argv[++i] || ""); pred.push(function (p) { return re3.test(p); }); }
        else if (t === "-type") {
          var ty = argv[++i];
          pred.push(function (p) { var s = ctx.fs.stat(p); return s && ((ty === "d" && s.type === "dir") || (ty === "f" && s.type === "file")); });
        }
        else if (t === "-maxdepth") maxd = parseInt(argv[++i], 10);
        else if (t === "-mindepth") mind = parseInt(argv[++i], 10);
        else if (t === "-empty") pred.push(function (p) { var s = ctx.fs.stat(p); return s && (s.type === "dir" ? ctx.fs.list(p).length === 0 : !s.size); });
        else if (t === "-size") {
          var sv = argv[++i] || "", sg = sv.charAt(0), num = parseInt(sv.replace(/^[+-]/, ""), 10) * (/k$/.test(sv) ? 1024 : /M$/.test(sv) ? 1048576 : 512);
          pred.push(function (p) { var s = ctx.fs.stat(p); if (!s) return false; return sg === "+" ? s.size > num : sg === "-" ? s.size < num : true; });
        }
        else if (t === "-print") printit = true;
        else if (t === "-exec") { exec = []; while (++i < argv.length && argv[i] !== ";" && argv[i] !== "+") exec.push(argv[i]); }
        else if (t === "-printf" || t === "-regextype" || t === "-delete")
          throw fail("find: " + t + ": unknown primary or operator", 1);
        else throw fail("find: " + t + ": unknown primary or operator", 1);
      }
      var res = [], missing = false;
      paths.forEach(function (p0) {
        var root = abs(ctx, p0);
        if (!ctx.fs.exists(root)) { ctx.err("find: " + p0 + ": No such file or directory\n"); missing = true; return; }
        var all = [];
        walk(ctx, root, 0, all, maxd);
        all.forEach(function (n) {
          if (n.depth < mind) return;
          for (var k = 0; k < pred.length; k++) if (!pred[k](n.path)) return;
          var shown = p0 === "." ? "." + n.path.slice(abs(ctx, ".").length) : (root === n.path ? p0 : p0.replace(/\/$/, "") + n.path.slice(root.length));
          res.push(shown === "." ? "." : shown);
        });
      });
      if (missing) ctx.exit(1);
      if (exec && exec.length) {
        var tbl = ctx.os.commands;
        res.forEach(function (p) {
          var av = exec.map(function (x) { return x === "{}" ? p : x; });
          var cm = tbl[av[0]];
          if (!cm) { ctx.err("find: " + av[0] + ": No such file or directory\n"); return; }
          var r = cm.run(ctx, av, "");
          if (r) ctx.write((Array.isArray(r) ? r.join("\n") : r).replace(/\n?$/, "\n"));
        });
        return undefined;
      }
      return res.join("\n");
    }
  };

  /* ---------- grep ---------- */
  C.grep = {
    help: "file pattern searcher (BSD)",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "EFGivnclLwoqrRshaxeABC", "eABC", "grep"), f = o.f;
      var pat = f.e !== undefined ? f.e : o.a.shift();
      if (pat === undefined) throw fail(USAGE.grep, 2);
      var flags = f.i ? "i" : "";
      var src = f.F ? pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : pat;
      if (f.w) src = "\\b(?:" + src + ")\\b";
      if (f.x) src = "^(?:" + src + ")$";
      var re;
      try { re = new RegExp(src, flags + (f.o ? "g" : "")); }
      catch (e) { throw fail("grep: " + (f.E ? "repetition-operator operand invalid" : "brackets ([ ]) not balanced"), 2); }
      var targets = [];
      if (!o.a.length) targets.push({ name: null, text: stdin || "" });
      else o.a.forEach(function (a) {
        var p = abs(ctx, a), st = ctx.fs.stat(p);
        if (!st) { ctx.err("grep: " + a + ": No such file or directory\n"); ctx.exit(2); return; }
        if (st.type === "dir") {
          if (!(f.r || f.R)) { ctx.err("grep: " + a + ": Is a directory\n"); return; }
          var all = []; walk(ctx, p, 0, all, null);
          all.forEach(function (n) { if (ctx.fs.stat(n.path).type === "file") targets.push({ name: a.replace(/\/$/, "") + n.path.slice(p.length), text: ctx.fs.read(n.path) }); });
          return;
        }
        targets.push({ name: a, text: ctx.fs.read(p) });
      });
      var many = targets.length > 1 && !f.h, out = [], hits = 0;
      targets.forEach(function (t) {
        var lines = t.text.replace(/\n$/, "").split("\n"), n = 0;
        lines.forEach(function (l, idx) {
          var m = re.test(l);
          if (f.o) re.lastIndex = 0;
          if (f.v ? m : !m) return;
          n++; hits++;
          if (f.c || f.l || f.q) return;
          var body = l;
          if (f.o && !f.v) { var mm = l.match(new RegExp(src, flags + "g")); body = mm ? mm.join("\n") : ""; }
          out.push((many ? t.name + ":" : "") + (f.n ? (idx + 1) + ":" : "") + body);
        });
        if (f.c) out.push((many ? t.name + ":" : "") + n);
        if (f.l && n) out.push(t.name);
        if (f.L && !n) out.push(t.name);
      });
      if (!hits) ctx.exit(1);
      if (f.q) return undefined;
      return out.join("\n");
    }
  };

  /* ---------- sed (BSD) ---------- */
  function sedApply(script, text, quiet) {
    var cmds = [];
    script.split("\n").forEach(function (raw) {
      var s = raw.trim();
      if (!s || s.charAt(0) === "#") return;
      var addr = null, m;
      if ((m = /^(\d+)(?:,(\d+|\$))?\s*/.exec(s))) { addr = { a: parseInt(m[1], 10), b: m[2] === "$" ? Infinity : (m[2] ? parseInt(m[2], 10) : null) }; s = s.slice(m[0].length); }
      else if ((m = /^\/((?:[^\/\\]|\\.)*)\/\s*/.exec(s))) { addr = { re: new RegExp(m[1]) }; s = s.slice(m[0].length); }
      else if (s.charAt(0) === "$") { addr = { last: true }; s = s.slice(1).replace(/^\s+/, ""); }
      var c = s.charAt(0);
      if (c === "s") {
        var d = s.charAt(1);
        var parts = [], cur = "", esc = false;
        for (var i = 2; i < s.length; i++) {
          var ch = s.charAt(i);
          if (esc) { cur += (ch === d ? ch : "\\" + ch); esc = false; continue; }
          if (ch === "\\") { esc = true; continue; }
          if (ch === d) { parts.push(cur); cur = ""; continue; }
          cur += ch;
        }
        parts.push(cur);
        if (parts.length < 3) throw fail("sed: 1: \"" + raw + "\": unterminated substitute pattern", 1);
        var fl = parts[2] || "";
        cmds.push({ k: "s", addr: addr, re: new RegExp(parts[0], (fl.indexOf("g") >= 0 ? "g" : "") + (fl.indexOf("I") >= 0 || fl.indexOf("i") >= 0 ? "i" : "")), rep: parts[1].replace(/\\n/g, "\n"), p: fl.indexOf("p") >= 0 });
      } else if (c === "d") cmds.push({ k: "d", addr: addr });
      else if (c === "p") cmds.push({ k: "p", addr: addr });
      else if (c === "q") cmds.push({ k: "q", addr: addr });
      else throw fail("sed: 1: \"" + raw + "\": invalid command code " + (c || " "), 1);
    });
    var lines = text.replace(/\n$/, "").split("\n"), out = [];
    for (var n = 0; n < lines.length; n++) {
      var line = lines[n], del = false, printed = false, stop = false;
      for (var j = 0; j < cmds.length; j++) {
        var cm = cmds[j], ok = true;
        if (cm.addr) {
          if (cm.addr.re) ok = cm.addr.re.test(line);
          else if (cm.addr.last) ok = n === lines.length - 1;
          else ok = cm.addr.b === null ? (n + 1 === cm.addr.a) : (n + 1 >= cm.addr.a && n + 1 <= cm.addr.b);
        }
        if (!ok) continue;
        if (cm.k === "s") { line = line.replace(cm.re, cm.rep.replace(/\\(\d)/g, "$$$1")); if (cm.p) { out.push(line); printed = true; } }
        else if (cm.k === "d") { del = true; break; }
        else if (cm.k === "p") { out.push(line); printed = true; }
        else if (cm.k === "q") stop = true;
      }
      if (!del && !quiet) out.push(line);
      if (stop) break;
    }
    return out.join("\n") + (text.slice(-1) === "\n" || out.length ? "\n" : "");
  }
  C.sed = {
    help: "stream editor (BSD: -i needs an extension argument)",
    man: "SED(1)\n\nNAME\n     sed -- stream editor\n\nSYNOPSIS\n     " + USAGE.sed.slice(7) +
      "\n\nDESCRIPTION\n     -i extension\n             Edit files in place, saving backups with the specified\n" +
      "             extension.  If a zero-length extension is given, no backup is\n" +
      "             saved.  It is not recommended to give a zero-length extension\n" +
      "             when in-place editing files, however it must still be supplied\n" +
      "             as a separate argument: sed -i '' 's/a/b/' file\n",
    run: function (ctx, argv, stdin) {
      var script = null, files = [], inplace = false, quiet = false, ext = null, i;
      for (i = 1; i < argv.length; i++) {
        var t = argv[i];
        if (t === "-n") { quiet = true; continue; }
        if (t === "-e") { script = (script ? script + "\n" : "") + argv[++i]; continue; }
        if (t === "-E" || t === "-r" || t === "-a" || t === "-l" || t === "-u") continue;
        if (t === "-i") { inplace = true; ext = argv[++i]; if (ext === undefined) throw fail("sed: option requires an argument -- i\n" + USAGE.sed, 1); continue; }
        if (/^-i./.test(t)) { inplace = true; ext = t.slice(2); continue; }
        if (t.charAt(0) === "-" && t.length > 1) throw fail("sed: illegal option -- " + t.charAt(1) + "\n" + USAGE.sed, 1);
        if (script === null) script = t; else files.push(t);
      }
      if (script === null) throw fail(USAGE.sed, 1);
      /* BSD: -i consumed the next argument as the backup suffix, so a user who
         wrote `sed -i 's/a/b/' file` has handed us the script as the suffix. */
      if (inplace && ext && /[sdpq]/.test(ext.charAt(0)) && ext.length > 1 && script !== null && files.length === 0) {
        throw fail("sed: 1: \"" + script + "\": invalid command code " + script.charAt(0), 1);
      }
      if (!files.length) return sedApply(script, stdin || "", quiet);
      var out = [];
      files.forEach(function (fp) {
        var p = abs(ctx, fp), st = ctx.fs.stat(p);
        if (!st) { ctx.err("sed: " + fp + ": No such file or directory\n"); ctx.exit(1); return; }
        var res = sedApply(script, ctx.fs.read(p), quiet);
        if (inplace) { if (ext) ctx.fs.write(p + ext, ctx.fs.read(p)); ctx.fs.write(p, res); }
        else out.push(res);
      });
      return out.join("").replace(/\n$/, "");
    }
  };

  /* ---------- awk, the fragment people actually use in pipes ---------- */
  C.awk = {
    help: "pattern-directed scanning (subset: field printing)",
    run: function (ctx, argv, stdin) {
      var FS = null, i = 1, prog = null, files = [];
      for (; i < argv.length; i++) {
        if (argv[i] === "-F") { FS = argv[++i]; continue; }
        if (/^-F./.test(argv[i])) { FS = argv[i].slice(2); continue; }
        if (prog === null) prog = argv[i]; else files.push(argv[i]);
      }
      if (prog === null) throw fail("usage: awk [-F fs | --csv] [-v var=value] ['prog' | -f progfile] [file ...]", 2);
      var txt = files.length ? files.map(function (a) { return readFile(ctx, a, "awk"); }).join("") : (stdin || "");
      var m = /^\s*(?:\/((?:[^\/\\]|\\.)*)\/\s*)?(?:\{\s*print\s*([^}]*)\}|\{\s*\}|)?\s*$/.exec(prog);
      if (!m) throw fail("awk: syntax error at source line 1\n context is\n\t" + prog + "\nawk: bailing out at source line 1", 2);
      var re = m[1] ? new RegExp(m[1]) : null, spec = (m[2] || "").trim();
      var lines = txt.replace(/\n$/, "").split("\n"), out = [];
      lines.forEach(function (l, idx) {
        if (re && !re.test(l)) return;
        var flds = FS === null ? l.trim().split(/\s+/) : l.split(FS);
        if (!spec) { out.push(l); return; }
        var parts = spec.split(",").map(function (x) { return x.trim(); });
        out.push(parts.map(function (p) {
          if (p === "$0") return l;
          if (/^\$\d+$/.test(p)) return flds[parseInt(p.slice(1), 10) - 1] || "";
          if (p === "NR") return idx + 1;
          if (p === "NF") return flds.length;
          if (/^".*"$/.test(p)) return p.slice(1, -1);
          return "";
        }).join(" "));
      });
      return out.join("\n");
    }
  };

  /* ---------- du, df, stat ---------- */
  function sizeOf(ctx, p) {
    var st = ctx.fs.stat(p);
    if (!st) return 0;
    if (st.type !== "dir") return Math.max(1, Math.ceil((st.size || 0) / 512));
    var total = 1, kids;
    try { kids = ctx.fs.list(p); } catch (e) { return total; }
    kids.forEach(function (k) { total += sizeOf(ctx, p === "/" ? "/" + k.name : p + "/" + k.name); });
    return total;
  }
  function duFmt(blocks, f) {
    if (f.h) { var b = blocks * 512; return b < 1024 ? b + "B" : human(b); }
    if (f.m) return Math.ceil(blocks / 2048);
    if (f.g) return Math.ceil(blocks / 2097152);
    if (f.k) return Math.ceil(blocks / 2);
    return blocks;
  }
  C.du = {
    help: "display disk usage (BSD: -d for depth, not --max-depth)",
    run: function (ctx, argv) {
      var o = getopt(argv, "Aachdgklmnrsxt", "dt", "du"), f = o.f;
      var depth = f.d !== undefined ? parseInt(f.d, 10) : (f.s ? 0 : Infinity);
      var args = o.a.length ? o.a : ["."], out = [];
      args.forEach(function (a) {
        var root = abs(ctx, a);
        if (!ctx.fs.exists(root)) { ctx.err("du: " + a + ": No such file or directory\n"); ctx.exit(1); return; }
        (function rec(p, label, d) {
          var st = ctx.fs.stat(p);
          if (st && st.type === "dir" && d < depth) {
            ctx.fs.list(p).forEach(function (k) {
              var kp = p === "/" ? "/" + k.name : p + "/" + k.name;
              if (k.type === "dir" || f.a) rec(kp, label.replace(/\/$/, "") + "/" + k.name, d + 1);
            });
          }
          out.push(duFmt(sizeOf(ctx, p), f) + "\t" + label);
        })(root, a, 0);
      });
      return out.join("\n");
    }
  };
  C.df = {
    help: "display free disk space",
    run: function (ctx, argv) {
      var o = getopt(argv, "bgHhkmPaclinYT t", "T", "df"), h = o.f.h;
      var rows = [
        ["/dev/disk3s1s1", "460Gi", "9.2Gi", "108Gi", "8%", "404650", "4.3M", "9%", "/"],
        ["devfs", "197Ki", "197Ki", "0Bi", "100%", "682", "0", "100%", "/dev"],
        ["/dev/disk3s6", "460Gi", "1.0Gi", "108Gi", "1%", "1", "1.1G", "0%", "/System/Volumes/VM"],
        ["/dev/disk3s2", "460Gi", "6.1Gi", "108Gi", "6%", "1236", "1.1G", "0%", "/System/Volumes/Preboot"],
        ["/dev/disk3s5", "460Gi", "341Gi", "108Gi", "76%", "2985412", "1.1G", "73%", "/System/Volumes/Data"],
        ["map auto_home", "0Bi", "0Bi", "0Bi", "100%", "0", "0", "100%", "/System/Volumes/Data/home"]
      ];
      if (!h) rows = rows.map(function (r) {
        return [r[0], "482344960", r[2] === "0Bi" ? "0" : String(Math.round(parseFloat(r[2]) * (/Gi/.test(r[2]) ? 2097152 : 2))),
          "226492416", r[4], r[5], r[6], r[7], r[8]];
      });
      var head = ["Filesystem", h ? "Size" : "512-blocks", "Used", "Avail", "Capacity", "iused", "ifree", "%iused", "Mounted on"];
      var w = head.map(function (x, i) {
        return Math.max(x.length, Math.max.apply(null, rows.map(function (r) { return r[i].length; })));
      });
      function line(r, isHead) {
        return rpad(r[0], w[0]) + " " + lpad(r[1], w[1] + 1) + " " + lpad(r[2], w[2] + 1) + " " +
          lpad(r[3], w[3] + 1) + " " + lpad(r[4], w[4] + 1) + " " + lpad(r[5], w[5] + 1) + " " +
          lpad(r[6], w[6] + 1) + " " + lpad(r[7], w[7] + 1) + "  " + r[8];
      }
      return [line(head, true)].concat(rows.map(function (r) { return line(r); })).join("\n");
    }
  };
  function statFmt(ctx, p, spec, shown) {
    var st = ctx.fs.stat(p), d = new Date(st.mtime || Date.now());
    var when = MON[d.getMonth()] + " " + lpad(d.getDate(), 2) + " " +
      two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) + " " + d.getFullYear();
    var mode = modeStr(st), oct = (typeof st.mode === "number" ? st.mode : 420).toString(8);
    var secs = String(Math.floor((st.mtime || Date.now()) / 1000));
    var map = {
      N: shown || p, z: String(st.type === "dir" ? 96 : st.size || 0), p: "10" + oct, Sp: mode,
      m: secs, Sm: when, Sa: when, Sc: when, SB: when, u: "501", g: "20", r: "0",
      Su: st.owner || "sayer", Sg: groupOf(st.owner || "sayer"), i: String(12000000 + p.length * 733),
      l: "1", d: "16777233", T: st.type === "dir" ? "/" : "", "%": "%", b: String(Math.ceil((st.size || 0) / 512)),
      a: secs, c: secs, B: secs, Y: "", f: "0", k: "4096", t: "\t", n: "\n"
    };
    return spec.replace(/%(S?)([A-Za-z%])/g, function (all, S2, ch) {
      var k = S2 ? "S" + ch : ch;
      return map[k] !== undefined ? map[k] : all;
    });
  }
  C.stat = {
    help: "display file status (BSD: -f format, not -c)",
    run: function (ctx, argv) {
      var o = getopt(argv, "FLnqflrsxt", "ft", "stat");
      if (!o.a.length) throw fail(USAGE.stat, 1);
      return o.a.map(function (a) {
        var p = abs(ctx, a);
        if (!ctx.fs.exists(p)) { ctx.err("stat: " + a + ": stat: No such file or directory\n"); ctx.exit(1); return null; }
        if (typeof o.f.f === "string") return statFmt(ctx, p, o.f.f, a);
        if (o.f.x) {
          var st = ctx.fs.stat(p);
          return ["  File: \"" + p + "\"", "  Size: " + (st.size || 96) + "         FileType: " + (st.type === "dir" ? "Directory" : "Regular File"),
            "  Mode: (" + (typeof st.mode === "number" ? st.mode.toString(8) : "0644") + "/" + modeStr(st) + ")         Uid: (  501/   " + (st.owner || "sayer") + ")  Gid: (   20/   " + groupOf(st.owner || "sayer") + ")",
            "Device: 1,17   Inode: " + (12000000 + p.length * 733) + "    Links: 1",
            "Access: " + statFmt(ctx, p, "%Sm"), "Modify: " + statFmt(ctx, p, "%Sm"), "Change: " + statFmt(ctx, p, "%Sm")].join("\n");
        }
        return statFmt(ctx, p, '%d %i %Sp %l %Su %Sg %r %z "%Sa" "%Sm" "%Sc" "%SB" %k %b %f %N', a);
      }).filter(Boolean).join("\n");
    }
  };

  /* ---------- hashing, encoding ---------- */
  C.md5 = {
    help: "calculate an MD5 message digest (macOS has md5, not md5sum)",
    run: function (ctx, argv) {
      var o = getopt(argv, "pqrs", "s", "md5");
      if (typeof o.f.s === "string") return o.f.q ? md5(o.f.s) : 'MD5 ("' + o.f.s + '") = ' + md5(o.f.s);
      if (!o.a.length) throw fail("usage: md5 [-pqrtx] [-s string] [files ...]", 1);
      return o.a.map(function (a) {
        var body = readFile(ctx, a, "md5"), h = md5(body);
        return o.f.q ? h : o.f.r ? h + " " + a : "MD5 (" + a + ") = " + h;
      }).join("\n");
    }
  };
  C.shasum = {
    help: "print SHA checksums",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "acbptwa", "a", "shasum"), alg = String(o.f.a || "1");
      var names = { "1": "SHA-1", "256": "SHA-256", "384": "SHA-384", "512": "SHA-512" };
      if (!names[alg]) throw fail("shasum: Unrecognized algorithm", 1);
      var sub = (typeof crypto !== "undefined" && crypto.subtle) ? crypto.subtle : null;
      if (!sub) throw fail("shasum: no digest backend available", 1);
      var items = o.a.length ? o.a.map(function (a) { return { name: a, text: readFile(ctx, a, "shasum") }; })
        : [{ name: "-", text: stdin || "" }];
      return Promise.all(items.map(function (it) {
        var buf = new TextEncoder().encode(it.text);
        return sub.digest(names[alg], buf).then(function (d) {
          var hex = Array.prototype.map.call(new Uint8Array(d), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
          return hex + "  " + it.name;
        });
      })).then(function (r) { return r.join("\n"); });
    }
  };
  C.base64 = {
    help: "encode or decode base64 (BSD uses -D to decode)",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "Ddhbio", "bio", "base64");
      var text = o.f.i ? readFile(ctx, o.f.i, "base64") : (o.a.length ? readFile(ctx, o.a[0], "base64") : (stdin || ""));
      var B = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
      if (o.f.D || o.f.d) {
        var clean = text.replace(/[^A-Za-z0-9+/=]/g, ""), out = "", bits = 0, acc = 0;
        for (var i = 0; i < clean.length; i++) {
          var c = clean.charAt(i);
          if (c === "=") break;
          var v = B.indexOf(c);
          if (v < 0) throw fail("base64: Invalid character in input stream.", 1);
          acc = (acc << 6) | v; bits += 6;
          if (bits >= 8) { bits -= 8; out += String.fromCharCode((acc >> bits) & 255); }
        }
        return out;
      }
      var enc = "", j;
      for (j = 0; j < text.length; j += 3) {
        var a1 = text.charCodeAt(j), b1 = text.charCodeAt(j + 1), c1 = text.charCodeAt(j + 2);
        enc += B.charAt(a1 >> 2) + B.charAt(((a1 & 3) << 4) | ((isNaN(b1) ? 0 : b1) >> 4));
        enc += isNaN(b1) ? "=" : B.charAt(((b1 & 15) << 2) | ((isNaN(c1) ? 0 : c1) >> 6));
        enc += isNaN(c1) ? "=" : B.charAt(c1 & 63);
      }
      var wrap = parseInt(o.f.b, 10);
      if (wrap > 0) enc = enc.replace(new RegExp(".{1," + wrap + "}", "g"), "$&\n").replace(/\n$/, "");
      return enc;
    }
  };
  C.less = {
    help: "page through a file",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "NRSFXimn", "", "less");
      if (!o.a.length) return stdin || "";
      return o.a.map(function (a) { return readFile(ctx, a, "less"); }).join("");
    }
  };
  C.more = C.less;

  /* ---------- identity and system ---------- */
  var OSV = "14.5", BUILD = "23F79", KERN = "23.5.0", HOST = "Sayers-MacBook-Pro";
  var UNAME_A = "Darwin " + HOST + ".local " + KERN + " Darwin Kernel Version " + KERN +
    ": Wed May  1 20:12:58 PDT 2024; root:xnu-10063.121.3~5/RELEASE_ARM64_T6020 arm64";

  C.uname = {
    help: "print system information",
    run: function (ctx, argv) {
      var o = getopt(argv, "amnprsv", "", "uname"), f = o.f;
      if (f.a) return UNAME_A;
      var parts = [];
      if (f.s || (!f.m && !f.n && !f.p && !f.r && !f.v)) parts.push("Darwin");
      if (f.n) parts.push(HOST + ".local");
      if (f.r) parts.push(KERN);
      if (f.v) parts.push("Darwin Kernel Version " + KERN + ": Wed May  1 20:12:58 PDT 2024; root:xnu-10063.121.3~5/RELEASE_ARM64_T6020");
      if (f.m) parts.push("arm64");
      if (f.p) parts.push("arm");
      return parts.join(" ");
    }
  };
  C.hostname = { help: "print the system hostname", run: function (ctx, argv) { return argv[1] === "-s" ? HOST : HOST + ".local"; } };
  C.whoami = { help: "print the effective user name", run: function (ctx) { return who(ctx); } };
  C.id = {
    help: "print user and group ids",
    run: function (ctx, argv) {
      var root = isRoot(ctx);
      if (argv[1] === "-u") return root ? "0" : "501";
      if (argv[1] === "-un") return root ? "root" : "sayer";
      if (argv[1] === "-g") return root ? "0" : "20";
      if (root) return "uid=0(root) gid=0(wheel) groups=0(wheel),1(daemon),2(kmem),3(sys),4(tty),5(operator),8(procview),9(procmod),12(everyone),20(staff),29(certusers),61(localaccounts),80(admin),33(_appstore),98(_lpadmin),100(_lpoperator),204(_developer),250(_analyticsusers),395(com.apple.access_ftp),398(com.apple.access_screensharing),399(com.apple.access_ssh)";
      return "uid=501(sayer) gid=20(staff) groups=20(staff),12(everyone),61(localaccounts),79(_appserverusr),80(admin),81(_appserveradm),98(_lpadmin),701(com.apple.sharepoint.group.1),33(_appstore),100(_lpoperator),204(_developer),250(_analyticsusers),395(com.apple.access_ftp),398(com.apple.access_screensharing),399(com.apple.access_ssh),400(com.apple.access_remote_ae)";
    }
  };
  function upStr() {
    var ms = Date.now() - S.boot, mins = Math.floor(ms / 60000);
    var d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
    var bits = [];
    if (d) bits.push(d + " day" + (d > 1 ? "s" : ""));
    if (h) bits.push(h + ":" + two(m));
    else bits.push(m + " min" + (m === 1 ? "" : "s"));
    return bits.join(", ");
  }
  function clock() { var d = new Date(); return two(d.getHours()) + ":" + two(d.getMinutes()); }
  C.uptime = {
    help: "show how long the system has been running",
    run: function () {
      return clock() + "  up " + upStr() + ", 2 users, load averages: 2.15 1.98 1.87";
    }
  };
  C.date = {
    help: "display or set date and time (BSD flags)",
    man: "DATE(1)\n\nNAME\n     date -- display or set date and time\n\nSYNOPSIS\n     " + USAGE.date.slice(7) +
      "\n\nDESCRIPTION\n     -v      Adjust the value by the given amount, for example -v+1d.\n" +
      "     -r      Print the date of the given epoch seconds or file.\n" +
      "     -j      Do not try to set the date.\n     GNU's -d is not supported.\n",
    run: function (ctx, argv) {
      var d = new Date(), fmt = null, i;
      for (i = 1; i < argv.length; i++) {
        var t = argv[i];
        if (t.charAt(0) === "+") { fmt = t.slice(1); continue; }
        if (/^-v/.test(t)) {
          var m = /^-v([+-]?)(\d+)([ymwdHMS])$/.exec(t);
          if (!m) throw fail("date: illegal time format\n" + USAGE.date, 1);
          var n = parseInt(m[2], 10) * (m[1] === "-" ? -1 : 1);
          if (m[3] === "y") d.setFullYear(d.getFullYear() + n);
          else if (m[3] === "m") d.setMonth(d.getMonth() + n);
          else if (m[3] === "w") d.setDate(d.getDate() + n * 7);
          else if (m[3] === "d") d.setDate(d.getDate() + n);
          else if (m[3] === "H") d.setHours(d.getHours() + n);
          else if (m[3] === "M") d.setMinutes(d.getMinutes() + n);
          else d.setSeconds(d.getSeconds() + n);
          continue;
        }
        if (t === "-r") { var v = argv[++i]; d = /^\d+$/.test(v) ? new Date(parseInt(v, 10) * 1000) : new Date(ctx.fs.stat(abs(ctx, v)) ? ctx.fs.stat(abs(ctx, v)).mtime : Date.now()); continue; }
        if (t === "-u" || t === "-j" || t === "-n" || t === "-R") continue;
        if (t === "-f") { i++; continue; }
        if (t.charAt(0) === "-" && t.length > 1) throw fail("date: illegal option -- " + t.charAt(1) + "\n" + USAGE.date, 1);
      }
      var tz = "BST";
      function pad(x) { return two(x); }
      if (!fmt) return DAY[d.getDay()] + " " + MON[d.getMonth()] + " " + lpad(d.getDate(), 2) + " " +
        pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()) + " " + tz + " " + d.getFullYear();
      return fmt.replace(/%([A-Za-z%])/g, function (all, c) {
        switch (c) {
          case "Y": return String(d.getFullYear());
          case "y": return two(d.getFullYear() % 100);
          case "m": return two(d.getMonth() + 1);
          case "d": return two(d.getDate());
          case "e": return lpad(d.getDate(), 2);
          case "H": return two(d.getHours());
          case "M": return two(d.getMinutes());
          case "S": return two(d.getSeconds());
          case "s": return String(Math.floor(d.getTime() / 1000));
          case "b": case "h": return MON[d.getMonth()];
          case "B": return ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getMonth()];
          case "a": return DAY[d.getDay()];
          case "A": return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getDay()];
          case "j": return lpad(Math.ceil((d - new Date(d.getFullYear(), 0, 0)) / 86400000), 3).replace(/ /g, "0");
          case "Z": return tz;
          case "F": return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
          case "T": return two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds());
          case "%": return "%";
          default: return all;
        }
      });
    }
  };
  C.sw_vers = {
    help: "print macOS version information",
    run: function (ctx, argv) {
      if (argv[1] === "--productVersion" || argv[1] === "-productVersion") return OSV;
      if (argv[1] === "--buildVersion" || argv[1] === "-buildVersion") return BUILD;
      if (argv[1] === "--productName" || argv[1] === "-productName") return "macOS";
      if (argv[1]) throw fail("Usage: sw_vers [-productName|-productVersion|-productVersionExtra|-buildVersion]", 1);
      return "ProductName:\t\tmacOS\nProductVersion:\t\t" + OSV + "\nBuildVersion:\t\t" + BUILD;
    }
  };
  var SPHW = ["Hardware:", "", "    Hardware Overview:", "",
    "      Model Name: MacBook Pro", "      Model Identifier: Mac14,9", "      Model Number: MPHE3B/A",
    "      Chip: Apple M2 Pro", "      Total Number of Cores: 10 (6 performance and 4 efficiency)",
    "      Memory: 16 GB", "      System Firmware Version: 10151.121.1", "      OS Loader Version: 10151.121.1",
    "      Serial Number (system): H2WLR4XVQ1", "      Hardware UUID: 4D2A9F1B-6C77-5E8A-9B3D-1F0C7A5E24B8",
    "      Provisioning UDID: 00006020-000E1D0A3C22801E", "      Activation Lock Status: Enabled", ""];
  C.system_profiler = {
    help: "report system hardware and software configuration",
    run: function (ctx, argv) {
      var t = argv.filter(function (x) { return /^SP/.test(x); })[0];
      if (argv.indexOf("-listDataTypes") >= 0)
        return ["SPHardwareDataType", "SPSoftwareDataType", "SPStorageDataType", "SPDisplaysDataType",
          "SPMemoryDataType", "SPNetworkDataType", "SPPowerDataType", "SPUSBDataType"].join("\n");
      if (!t) return SPHW.join("\n");
      if (t === "SPHardwareDataType") return SPHW.join("\n");
      if (t === "SPSoftwareDataType") return ["Software:", "", "    System Software Overview:", "",
        "      System Version: macOS " + OSV + " (" + BUILD + ")", "      Kernel Version: Darwin " + KERN,
        "      Boot Volume: Macintosh HD", "      Boot Mode: Normal", "      Computer Name: Sayer's MacBook Pro",
        "      User Name: sayer (sayer)", "      Secure Virtual Memory: Enabled",
        "      System Integrity Protection: Enabled", "      Time since boot: " + upStr(), ""].join("\n");
      if (t === "SPStorageDataType") return ["Storage:", "", "    Macintosh HD:", "",
        "      Free: 108.42 GB (108,424,187,904 bytes)", "      Capacity: 494.38 GB (494,384,795,648 bytes)",
        "      Mount Point: /", "      File System: APFS", "      Writable: No", "      Ignore Ownership: No",
        "      BSD Name: disk3s1s1", "      Volume UUID: 6A8F1C22-2E44-4B0E-9A21-DFA3C0B75E19", ""].join("\n");
      if (t === "SPDisplaysDataType") return ["Graphics/Displays:", "", "    Apple M2 Pro:", "",
        "      Chipset Model: Apple M2 Pro", "      Type: GPU", "      Bus: Built-In", "      Total Number of Cores: 16",
        "      Vendor: Apple (0x106b)", "      Metal Support: Metal 3", "      Displays:", "        Built-in Liquid Retina XDR Display:",
        "          Display Type: Built-in Liquid Retina XDR Display", "          Resolution: 3024 x 1964 Retina",
        "          Main Display: Yes", "          Mirror: Off", "          Online: Yes",
        "          Automatically Adjust Brightness: Yes", ""].join("\n");
      throw fail("system_profiler: Unknown data type: " + t, 1);
    }
  };
  var SYSCTL = {
    "hw.memsize": "17179869184", "hw.ncpu": "10", "hw.logicalcpu": "10", "hw.physicalcpu": "10",
    "hw.perflevel0.logicalcpu": "6", "hw.perflevel1.logicalcpu": "4", "hw.pagesize": "16384",
    "hw.model": "Mac14,9", "hw.machine": "arm64", "hw.cpufrequency": "0",
    "machdep.cpu.brand_string": "Apple M2 Pro", "machdep.cpu.core_count": "10", "machdep.cpu.thread_count": "10",
    "kern.osrelease": KERN, "kern.osversion": BUILD, "kern.osproductversion": OSV, "kern.ostype": "Darwin",
    "kern.hostname": HOST + ".local", "kern.maxfiles": "245760", "kern.maxproc": "4176",
    "kern.boottime": "{ sec = " + Math.floor(S.boot / 1000) + ", usec = 41208 }",
    "vm.swapusage": "total = 1024.00M  used = 0.00M  free = 1024.00M  (encrypted)"
  };
  C.sysctl = {
    help: "get kernel state",
    run: function (ctx, argv) {
      var o = getopt(argv, "anwAeNb", "", "sysctl");
      if (o.f.a || (!o.a.length && !o.f.n)) {
        return Object.keys(SYSCTL).map(function (k) { return k + ": " + SYSCTL[k]; }).join("\n");
      }
      if (!o.a.length) throw fail("usage: sysctl [-bdehiNnoqx] [-f filename] name[=value] ...\n       sysctl [-bdehNnoqx] -A|-a|-X", 1);
      var out = [], bad = false;
      o.a.forEach(function (k) {
        if (SYSCTL[k] === undefined) { ctx.err("sysctl: unknown oid '" + k + "'\n"); bad = true; return; }
        out.push(o.f.n ? SYSCTL[k] : k + ": " + SYSCTL[k]);
      });
      if (bad) ctx.exit(1);
      return out.join("\n");
    }
  };
  C.diskutil = {
    help: "modify, verify and repair local disks",
    run: function (ctx, argv) {
      var sub = argv[1];
      if (sub === "list" || !sub) {
        if (!sub) throw fail("Usage:  diskutil [quiet] <verb> <options>, where <verb> is as follows:\n\n     list                 (List the partitions of a disk)\n     info                 (Display information about a disk or volume)\n     activity             (Continuous log of system-wide disk manipulations)\n\nDiskutil verbs and their options are described in the diskutil(8) man page.", 1);
        return ["/dev/disk0 (internal, physical):",
          "   #:                       TYPE NAME                    SIZE       IDENTIFIER",
          "   0:      GUID_partition_scheme                        *494.4 GB   disk0",
          "   1:             Apple_APFS_ISC Container disk1         524.3 MB   disk0s1",
          "   2:                 Apple_APFS Container disk3         494.4 GB   disk0s2",
          "   3:        Apple_APFS_Recovery Container disk2         5.4 GB     disk0s3", "",
          "/dev/disk3 (synthesized):",
          "   #:                       TYPE NAME                    SIZE       IDENTIFIER",
          "   0:      APFS Container Scheme -                      +494.4 GB   disk3",
          "                                 Physical Store disk0s2",
          "   1:                APFS Volume Macintosh HD            9.9 GB     disk3s1",
          "   2:              APFS Snapshot com.apple.os.update-... 9.9 GB     disk3s1s1",
          "   3:                APFS Volume Preboot                 6.1 GB     disk3s2",
          "   4:                APFS Volume Recovery                1.0 GB     disk3s3",
          "   5:                APFS Volume Data                    341.2 GB   disk3s5",
          "   6:                APFS Volume VM                      1.1 GB     disk3s6", ""].join("\n");
      }
      if (sub === "info") {
        var who = argv[2] || "/";
        return ["   Device Identifier:         disk3s1s1", "   Device Node:               /dev/disk3s1s1",
          "   Whole:                     No", "   Part of Whole:             disk3", "",
          "   Volume Name:               Macintosh HD", "   Mounted:                   Yes",
          "   Mount Point:               /", "", "   Content (IOContent):       41504653-0000-11AA-AA11-00306543ECAC",
          "   File System Personality:   APFS", "   Type (Bundle):             apfs", "   Name (User Visible):       APFS",
          "   Owners:                    Enabled", "", "   OS Can Be Installed:       No", "   Media Type:                Generic",
          "   Protocol:                  Apple Fabric", "   SMART Status:              Verified",
          "   Volume UUID:               6A8F1C22-2E44-4B0E-9A21-DFA3C0B75E19", "",
          "   Disk Size:                 494.4 GB (494384795648 Bytes) (exactly 965595304 512-Byte-Units)",
          "   Device Block Size:         4096 Bytes", "", "   Volume Used Space:         9.9 GB (9914646528 Bytes) (exactly 19364544 512-Byte-Units) (2.0%)",
          "   Container Free Space:      108.4 GB (108424187904 Bytes) (exactly 211766000 512-Byte-Units) (21.9%)", ""].join("\n");
      }
      throw fail("diskutil: unrecognized verb: " + sub, 1);
    }
  };
  C.ifconfig = {
    help: "configure network interface parameters",
    run: function (ctx, argv) {
      var all = argv.length < 2 || argv[1] === "-a";
      var out = [];
      if (all || argv[1] === "lo0") out = out.concat([
        "lo0: flags=8049<UP,LOOPBACK,RUNNING,MULTICAST> mtu 16384",
        "\toptions=1203<RXCSUM,TXCSUM,TXSTATUS,SW_TIMESTAMP>",
        "\tinet 127.0.0.1 netmask 0xff000000",
        "\tinet6 ::1 prefixlen 128",
        "\tinet6 fe80::1%lo0 prefixlen 64 scopeid 0x1",
        "\tnd6 options=201<PERFORMNUD,DAD>"]);
      if (all || argv[1] === "en0") out = out.concat([
        "en0: flags=8863<UP,BROADCAST,SMART,RUNNING,SIMPLEX,MULTICAST> mtu 1500",
        "\toptions=6460<TSO4,TSO6,CHANNEL_IO,PARTIAL_CSUM,ZEROINVERT_CSUM>",
        "\tether 3c:22:fb:8a:14:d7",
        "\tinet6 fe80::14b1:9d2f:8e4a:22c1%en0 prefixlen 64 secured scopeid 0xb",
        "\tinet 192.168.1.42 netmask 0xffffff00 broadcast 192.168.1.255",
        "\tnd6 options=201<PERFORMNUD,DAD>",
        "\tmedia: autoselect",
        "\tstatus: active"]);
      if (all) out = out.concat([
        "utun0: flags=8051<UP,POINTOPOINT,RUNNING,MULTICAST> mtu 1500",
        "\tinet6 fe80::ce81:b1c:bd2c:69e%utun0 prefixlen 64 scopeid 0x10",
        "\tnd6 options=201<PERFORMNUD,DAD>"]);
      if (!out.length) throw fail("ifconfig: interface " + argv[1] + " does not exist", 1);
      return out.join("\n");
    }
  };

  /* ---------- processes ---------- */
  C.ps = {
    help: "process status (BSD)",
    run: function (ctx, argv) {
      var raw = argv.slice(1).join(" ");
      var wide = /a/.test(raw) && /x/.test(raw), full = /-ef/.test(raw) || /-f/.test(raw);
      if (full) {
        var head = "  UID   PID  PPID   C STIME   TTY           TIME CMD";
        return [head].concat(PROCS.map(function (p) {
          return lpad(p.user === "root" ? 0 : 501, 5) + lpad(p.pid, 6) + lpad(p.pid > 400 ? 1 : 0, 6) +
            lpad(0, 4) + " " + rpad(clock(), 8) + rpad(p.tt === "??" ? "??" : "ttys000", 10) +
            lpad(p.time, 9) + " " + p.cmd;
        })).join("\n");
      }
      if (!wide) {
        return ["  PID TTY           TIME CMD"].concat(PROCS.filter(function (p) { return p.tt !== "??"; })
          .map(function (p) { return lpad(p.pid, 5) + " " + rpad("ttys000", 10) + lpad(p.time, 9) + " " + p.cmd; })).join("\n");
      }
      function row(u, pid, cpu, mem, vsz, rss, tt, stat, start, time, cmd) {
        return rpad(u, 14) + lpad(pid, 6) + lpad(cpu, 6) + lpad(mem, 5) + lpad(vsz, 10) +
          lpad(rss, 7) + lpad(tt, 5) + "  " + rpad(stat, 5) + rpad(start, 8) + lpad(time, 9) + " " + cmd;
      }
      var dd = new Date(), hr = dd.getHours() % 12 || 12;
      var started = hr + ":" + two(dd.getMinutes()) + (dd.getHours() < 12 ? "am" : "pm");
      var wide = cols(ctx);
      function clip(l) { return tty(ctx) && l.length > wide ? l.slice(0, wide) : l; }
      return [clip(row("USER", "PID", "%CPU", "%MEM", "VSZ", "RSS", "TT", "STAT", "STARTED", "TIME", "COMMAND"))]
        .concat(PROCS.map(function (p) {
          return clip(row(p.user, p.pid, p.cpu.toFixed(1), p.mem.toFixed(1), 411000000 + p.pid * 913,
            p.pid * 71 + 1200, p.tt, p.stat, started, p.time, p.cmd));
        })).join("\n");
    }
  };
  C.kill = {
    help: "terminate a process",
    run: function (ctx, argv) {
      var args = argv.slice(1).filter(function (a) { return a.charAt(0) !== "-"; });
      if (!args.length) throw fail("usage: kill [-s signal_name] pid ...\n       kill -l [exit_status]", 2);
      args.forEach(function (a) {
        var pid = parseInt(a, 10);
        if (isNaN(pid)) throw fail("kill: illegal process id: " + a, 1);
        var i = -1;
        PROCS.forEach(function (p, k) { if (p.pid === pid) i = k; });
        if (i < 0) throw fail("kill: " + pid + ": No such process", 1);
        if (PROCS[i].user !== "sayer" && !isRoot(ctx)) throw fail("kill: " + pid + ": Operation not permitted", 1);
        PROCS.splice(i, 1);
      });
    }
  };
  C.killall = {
    help: "kill processes by name",
    run: function (ctx, argv) {
      var name = argv.filter(function (a) { return a.charAt(0) !== "-"; })[1];
      if (!name) throw fail("usage: killall [-delmsvz] [-help] [-user user] [-t tty] [-c procname] [-SIGNAL] [procname ...]", 1);
      var hit = false;
      for (var i = PROCS.length - 1; i >= 0; i--) {
        if (base(PROCS[i].cmd.split(" ")[0]) === name || PROCS[i].cmd.indexOf("/" + name + ".app/") >= 0) {
          if (PROCS[i].user !== "sayer") continue;
          PROCS.splice(i, 1); hit = true;
        }
      }
      if (!hit) throw fail("No matching processes belonging to you were found", 1);
    }
  };

  /* ---------- offline network tools, honest about it ---------- */
  function hostArg(argv) {
    for (var i = 1; i < argv.length; i++) if (argv[i].charAt(0) !== "-") return argv[i];
    return null;
  }
  C.curl = {
    help: "transfer a URL",
    run: function (ctx, argv) {
      var u = hostArg(argv);
      if (!u) throw fail("curl: try 'curl --help' for more information", 2);
      var h = u.replace(/^[a-z]+:\/\//, "").split("/")[0];
      throw fail("curl: (6) Could not resolve host: " + h, 6);
    }
  };
  C.ping = {
    help: "send ICMP ECHO_REQUEST packets",
    run: function (ctx, argv) {
      var h = hostArg(argv);
      if (!h) throw fail("usage: ping [-AaDdfnoQqRrv] [-c count] [-i wait] [-t timeout] host", 64);
      throw fail("ping: cannot resolve " + h + ": Unknown host", 68);
    }
  };
  C.ssh = {
    help: "OpenSSH remote login client",
    run: function (ctx, argv) {
      var h = hostArg(argv);
      if (!h) throw fail("usage: ssh [-46AaCfGgKkMNnqsTtVvXxYy] [-B bind_interface] destination [command [argument ...]]", 255);
      throw fail("ssh: Could not resolve hostname " + h.replace(/^.*@/, "") + ": nodename nor servname provided, or not known", 255);
    }
  };
  C.git = {
    help: "distributed revision control",
    run: function (ctx, argv) {
      var sub = argv[1];
      if (!sub) return ["usage: git [-v | --version] [-h | --help] [-C <path>] [-c <name>=<value>]",
        "           [--exec-path[=<path>]] [--html-path] [--man-path] [--info-path]",
        "           [-p | --paginate | -P | --no-pager] [--no-replace-objects] [--bare]",
        "           [--git-dir=<path>] [--work-tree=<path>] [--namespace=<name>]",
        "           [--config-env=<name>=<envvar>] <command> [<args>]"].join("\n");
      if (sub === "--version" || sub === "version") return "git version 2.45.2";
      var gitdir = null, p = ctx.cwd;
      while (true) { if (ctx.fs.exists(p + "/.git")) { gitdir = p; break; } if (p === "/") break; p = dirOf(p); }
      if (sub === "init") {
        var t = abs(ctx, argv[2] || ".");
        if (ctx.fs.exists(t + "/.git")) return "Reinitialized existing Git repository in " + t + "/.git/";
        ctx.fs.mkdir(t + "/.git", { parents: true });
        ctx.fs.write(t + "/.git/HEAD", "ref: refs/heads/main\n");
        return "Initialized empty Git repository in " + t + "/.git/";
      }
      if (!gitdir) throw fail("fatal: not a git repository (or any of the parent directories): .git", 128);
      if (sub === "status") return ["On branch main", "", "No commits yet", "",
        "Untracked files:", '  (use "git add <file>..." to include in what will be committed)']
        .concat(ctx.fs.list(gitdir).filter(function (e) { return e.name !== ".git"; })
          .map(function (e) { return "\t" + e.name + (e.type === "dir" ? "/" : ""); }))
        .concat(["", 'nothing added to commit but untracked files present (use "git add" to track)']).join("\n");
      if (sub === "log") throw fail("fatal: your current branch 'main' does not have any commits yet", 128);
      if (sub === "branch") return "";
      throw fail("git: '" + sub + "' is not a git command. See 'git --help'.", 1);
    }
  };

  /* ---------- macOS only ---------- */
  C.open = {
    help: "open files and directories the way Finder would",
    run: function (ctx, argv) {
      var o = getopt(argv, "aebnRgWjFst", "abe", "open");
      if (typeof o.f.a === "string") {
        var app = o.f.a.replace(/\.app$/, "");
        var found = ["/Applications/" + app + ".app", "/System/Applications/" + app + ".app",
          "/System/Applications/Utilities/" + app + ".app"].filter(function (p) { return ctx.fs.exists(p); })[0];
        if (!found) throw fail("Unable to find application named '" + o.f.a + "'", 1);
        return "open: " + app + " is installed, but this terminal has no window server to launch it into.";
      }
      if (!o.a.length) throw fail("Usage: open [-e] [-t] [-f] [-F] [-W] [-R] [-n] [-g] [-h] [-s <PATH>] [-b <bundleid>] [-a <application>] [filenames] [--args arguments]", 1);
      var bad = [];
      o.a.forEach(function (a) { if (!ctx.fs.exists(abs(ctx, a))) bad.push(a); });
      if (bad.length) throw fail("The file " + abs(ctx, bad[0]) + " does not exist.", 1);
      return "open: " + o.a.join(", ") + " resolved, but this terminal has no Finder to hand it to.";
    }
  };
  var VOICES = [
    ["Albert", "en_US", "Hello! My name is Albert."], ["Alice", "it_IT", "Ciao! Mi chiamo Alice."],
    ["Alex", "en_US", "Most people recognize me by my voice."], ["Daniel", "en_GB", "Hello, my name is Daniel. I am a British-English voice."],
    ["Fiona", "en-scotland", "Hello, my name is Fiona. I am a Scottish-English voice."],
    ["Fred", "en_US", "I sure like being inside this fancy computer"],
    ["Karen", "en_AU", "Hello, my name is Karen. I am an Australian-English voice."],
    ["Moira", "en_IE", "Hello, my name is Moira. I am an Irish-English voice."],
    ["Rishi", "en_IN", "Hello, my name is Rishi. I am an Indian-English voice."],
    ["Samantha", "en_US", "Hello, my name is Samantha. I am an American-English voice."],
    ["Tessa", "en_ZA", "Hello, my name is Tessa. I am a South African-English voice."],
    ["Trinoids", "en_US", "We cannot communicate with these carbon units."],
    ["Zarvox", "en_US", "That looks like a peaceful planet."]
  ];
  C.say = {
    help: "convert text to audible speech",
    run: function (ctx, argv) {
      var o = getopt(argv, "vfoiqrn", "vfoirn", "say");
      if (o.f.v === "?") {
        return VOICES.map(function (v) { return rpad(v[0], 22) + rpad(v[1], 9) + "# " + v[2]; }).join("\n");
      }
      var text = o.a.join(" ");
      if (o.f.f) text = readFile(ctx, o.f.f, "say");
      if (!text) return undefined;
      try {
        if (typeof window !== "undefined" && window.speechSynthesis) {
          var u = new window.SpeechSynthesisUtterance(text);
          if (o.f.r) u.rate = Math.max(0.1, Math.min(10, parseInt(o.f.r, 10) / 175));
          window.speechSynthesis.speak(u);
        }
      } catch (e) {}
      return undefined;
    }
  };
  C.caffeinate = {
    help: "prevent the system from sleeping",
    run: function (ctx, argv) {
      var o = getopt(argv, "dimsut", "tuw", "caffeinate");
      var secs = o.f.t ? parseInt(o.f.t, 10) : 0;
      if (!secs) return undefined;
      var wait = Math.min(secs, 30);
      return new Promise(function (res) { setTimeout(res, wait * 1000); });
    }
  };
  C.pbcopy = {
    help: "copy stdin to the clipboard",
    run: function (ctx, argv, stdin) {
      var text = stdin === undefined || stdin === null ? "" : String(stdin);
      S.clip = text;
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText)
          navigator.clipboard.writeText(text).catch(function () {});
      } catch (e) {}
      return undefined;
    }
  };
  C.pbpaste = {
    help: "paste the clipboard to stdout",
    run: function (ctx) {
      var local = S.clip;
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.readText) {
          return navigator.clipboard.readText().then(function (t) { return t; }, function () { return local; });
        }
      } catch (e) {}
      return local;
    }
  };
  C.defaults = {
    help: "read and write the macOS preferences system",
    run: function (ctx, argv) {
      seedPrefs(ctx);
      var sub = argv[1];
      if (!sub) throw fail(["Command line interface to a user's defaults.",
        "Syntax:", "", "'defaults' [-currentHost | -host <hostname>] followed by one of the following:",
        "", "  read                                 shows all defaults",
        "  read <domain>                        shows defaults for given domain",
        "  read <domain> <key>                  shows defaults for given domain, key",
        "", "  write <domain> <key> <value>         writes key for domain",
        "  delete <domain> [<key>]              deletes domain or key",
        "  domains                              lists all domains"].join("\n"), 1);
      if (sub === "domains") return domains(ctx).join(", ");
      if (sub === "read" || sub === "read-type") {
        var dom = argv[2];
        if (!dom) {
          return domains(ctx).map(function (d) { return '"' + d + '" = ' + dumpDict(readDomain(ctx, d) || {}) + ";"; }).join("\n");
        }
        var o = readDomain(ctx, dom);
        if (!o) throw fail("Domain " + dom + " does not exist", 1);
        if (!argv[3]) return dumpDict(o);
        if (o[argv[3]] === undefined)
          throw fail("The domain/default pair of (" + dom + ", " + argv[3] + ") does not exist", 1);
        if (sub === "read-type") return "Type is " + (typeof o[argv[3]] === "boolean" ? "boolean" : typeof o[argv[3]] === "number" ? "integer" : "string");
        return plistVal(o[argv[3]]);
      }
      if (sub === "write") {
        var d2 = argv[2], k = argv[3];
        if (!d2 || !k) throw fail("Unexpected argument write; leaving defaults unchanged.", 1);
        var t = argv[4], v = argv[5];
        var o2 = readDomain(ctx, d2) || {};
        if (t === "-bool" || t === "-boolean") o2[k] = /^(1|true|yes|YES)$/.test(v);
        else if (t === "-int" || t === "-integer") o2[k] = parseInt(v, 10);
        else if (t === "-float") o2[k] = parseFloat(v);
        else if (t === "-string") o2[k] = v;
        else o2[k] = argv.slice(4).join(" ");
        ctx.fs.write(prefPath(d2), toPlist(o2));
        return undefined;
      }
      if (sub === "delete") {
        var d3 = argv[2];
        var o3 = readDomain(ctx, d3);
        if (!o3) throw fail("Domain " + d3 + " does not exist", 1);
        if (!argv[3]) { ctx.fs.rm(prefPath(d3), {}); return undefined; }
        if (o3[argv[3]] === undefined) throw fail("Domain (" + d3 + ") not found.\nDefaults have not been changed.", 1);
        delete o3[argv[3]];
        ctx.fs.write(prefPath(d3), toPlist(o3));
        return undefined;
      }
      throw fail("Unexpected argument " + sub + "; leaving defaults unchanged.", 1);
    }
  };
  C.plutil = {
    help: "property list utility",
    run: function (ctx, argv) {
      var o = getopt(argv, "ps", "", "plutil");
      if (!o.a.length) throw fail("plutil: No files specified.", 1);
      var p = abs(ctx, o.a[0]);
      if (!ctx.fs.exists(p)) throw fail(o.a[0] + ": No such file or directory", 1);
      var body = ctx.fs.read(p);
      if (!/<plist/.test(body)) throw fail(o.a[0] + ": Property List error: Unexpected character 0x" +
        (body.charCodeAt(0) || 0).toString(16) + " at line 1 / JSON error: JSON text did not start with array or object.", 1);
      if (o.f.s) return undefined;
      return dumpDict(fromPlist(body)).replace(/^\{/, "{").replace(/ = /g, " => ");
    }
  };
  C.launchctl = {
    help: "interface with launchd",
    run: function (ctx, argv) {
      var sub = argv[1];
      var jobs = [
        ["-", "0", "com.apple.SafariHistoryServiceAgent"], ["468", "0", "com.apple.Finder"],
        ["470", "0", "com.apple.Dock.agent"], ["512", "0", "com.apple.pbs"],
        ["-", "0", "com.apple.mdworker.shared.06000000-0000-0000-0000-000000000000"],
        ["588", "0", "com.apple.Terminal"], ["-", "0", "com.apple.cloudphotod"],
        ["731", "0", "com.apple.Safari"], ["-", "78", "com.apple.mdworker.bundles"],
        ["918", "0", "com.tinyspeck.slackmacgap"], ["-", "0", "homebrew.mxcl.postgresql@16"]
      ];
      if (sub === "list") {
        if (argv[2]) {
          var j = jobs.filter(function (x) { return x[2] === argv[2]; })[0];
          if (!j) throw fail("Could not find service \"" + argv[2] + "\" in domain for login", 113);
          return ["{", '\t"LimitLoadToSessionType" = "Aqua";', '\t"Label" = "' + j[2] + '";',
            '\t"OnDemand" = true;', '\t"LastExitStatus" = 0;',
            (j[0] !== "-" ? '\t"PID" = ' + j[0] + ";" : ""), '\t"Program" = "/usr/libexec/' + j[2].split(".").pop() + '";', "}"]
            .filter(Boolean).join("\n");
        }
        return ["PID\tStatus\tLabel"].concat(jobs.map(function (j) { return j[0] + "\t" + j[1] + "\t" + j[2]; })).join("\n");
      }
      if (sub === "load" || sub === "unload" || sub === "bootstrap" || sub === "bootout") {
        if (!argv[2]) throw fail("Usage: launchctl " + sub + " <path>", 1);
        return undefined;
      }
      if (!sub) return ["Usage: launchctl <subcommand> ... | help [subcommand]",
        "Many subcommands take a target specifier that refers to a domain or service",
        "within that domain. The available specifier forms are:", "",
        "system/[service-name]", "user/<uid>/[service-name]", "gui/<uid>/[service-name]"].join("\n");
      throw fail("Unrecognized subcommand: " + sub, 1);
    }
  };
  C.softwareupdate = {
    help: "system software update tool",
    run: function (ctx, argv) {
      var raw = argv.slice(1);
      if (!raw.length) throw fail(["usage: softwareupdate <cmd> ...", "", "\t-l | --list\t\tList all appropriate updates",
        "\t-d | --download\t\tDownload Only", "\t-i | --install\t\tInstall", "\t\t<label> ...\tspecific updates",
        "\t\t-a | --all\tall appropriate updates", "\t\t-R | --restart\tautomatically restart if required"].join("\n"), 1);
      if (raw[0] === "--list" || raw[0] === "-l") {
        ctx.write("Software Update Tool\n\n");
        return new Promise(function (res) {
          ctx.write("Finding available software\n");
          setTimeout(function () {
            res(["Software Update found the following new or updated software:",
              "* Label: macOS Sonoma 14.6.1-23G93",
              "\tTitle: macOS Sonoma 14.6.1, Version: 14.6.1, Size: 6474455KiB, Recommended: YES, Action: restart,",
              "* Label: Command Line Tools for Xcode-15.3",
              "\tTitle: Command Line Tools for Xcode, Version: 15.3, Size: 738220KiB, Recommended: YES,",
              "* Label: Safari17.6-14.5",
              "\tTitle: Safari, Version: 17.6, Size: 128394KiB, Recommended: YES,"].join("\n"));
          }, 900);
        });
      }
      if (raw[0] === "--install" || raw[0] === "-i")
        throw fail("Software Update Tool\n\nsoftwareupdate: installing updates requires administrator authorisation. Run with sudo.", 1);
      throw fail("softwareupdate: unrecognised option " + raw[0], 1);
    }
  };
  C["xcode-select"] = {
    help: "manage the active developer directory",
    run: function (ctx, argv) {
      var a = argv[1];
      if (a === "-p" || a === "--print-path") return "/Library/Developer/CommandLineTools";
      if (a === "--install") {
        if (ctx.fs.exists("/Library/Developer/CommandLineTools/usr/bin/clang"))
          throw fail('xcode-select: error: command line tools are already installed, use "Software Update" in System Settings to install updates', 1);
        ctx.fs.write("/Library/Developer/CommandLineTools/usr/bin/clang", "");
        return "xcode-select: note: install requested for command line developer tools";
      }
      if (a === "--version") return "xcode-select version 2409.";
      if (a === "-s" || a === "--switch") {
        if (!argv[2]) throw fail("xcode-select: error: --switch requires a path argument", 1);
        if (!isRoot(ctx)) throw fail("xcode-select: error: unable to write to '/var/db/xcode_select_link', permission denied (errno=Permission denied)", 1);
        return undefined;
      }
      throw fail(["Usage: xcode-select [options]", "",
        "Print or change the path to the active developer directory. This directory",
        "controls which tools are used for the Xcode command line tools (for example,",
        "xcodebuild) as well as the BSD development commands (such as cc and make).", "",
        "Options:", "  -h, --help                  print this help message and exit",
        "  -p, --print-path            print the path of the active developer directory",
        "  -s <path>, --switch <path>  set the path for the active developer directory",
        "  --install                   open a dialog for installation of the command line developer tools"].join("\n"), 1);
    }
  };
  C.codesign = {
    help: "create and manipulate code signatures",
    run: function (ctx, argv) {
      var paths = argv.slice(1).filter(function (a) { return a.charAt(0) !== "-"; });
      var flags = argv.slice(1).filter(function (a) { return a.charAt(0) === "-"; }).join(" ");
      if (!paths.length) throw fail("Usage: codesign -s identity [-fv*] [-o flags] [-r reqs] [-i ident] path ... # sign\n       codesign -v [-v*] [-R testreq] path|[+]pid ... # verify\n       codesign -d [options] path ... # display contents", 1);
      var p = abs(ctx, paths[0]);
      if (!ctx.fs.exists(p)) throw fail(paths[0] + ": No such file or directory", 1);
      var apple = /^\/(System|Applications\/Safari\.app)/.test(p);
      var name = base(p).replace(/\.app$/, "");
      if (/-d/.test(flags)) {
        return ["Executable=" + p + "/Contents/MacOS/" + name,
          "Identifier=" + (apple ? "com.apple." + name.replace(/ /g, "") : "com.example." + name.toLowerCase().replace(/ /g, "")),
          "Format=app bundle with Mach-O universal (x86_64 arm64e)",
          "CodeDirectory v=20500 size=1024 flags=0x2000(library-validation) hashes=25+7 location=embedded",
          "Signature size=4442",
          "Authority=" + (apple ? "Software Signing" : "Developer ID Application: Example Ltd (9ZX8Q2P7RT)"),
          "Authority=" + (apple ? "Apple Code Signing Certification Authority" : "Developer ID Certification Authority"),
          "Authority=Apple Root CA",
          "Info.plist entries=32", "TeamIdentifier=" + (apple ? "not set" : "9ZX8Q2P7RT"),
          "Sealed Resources version=2 rules=13 files=421",
          "Internal requirements count=1 size=180"].join("\n");
      }
      if (ctx.fs.stat(p).type !== "dir") throw fail(paths[0] + ": code object is not signed at all", 1);
      if (/v/.test(flags)) { ctx.err(p + ": valid on disk\n" + p + ": satisfies its Designated Requirement\n"); return undefined; }
      return undefined;
    }
  };
  C.spctl = {
    help: "security assessment policy",
    run: function (ctx, argv) {
      if (argv.indexOf("--status") >= 0) return "assessments enabled";
      if (argv.indexOf("--assess") >= 0) {
        var p0 = argv.filter(function (a) { return a.charAt(0) !== "-"; })[1];
        if (!p0) throw fail("spctl: no path given", 2);
        var p = abs(ctx, p0);
        if (!ctx.fs.exists(p)) throw fail(p0 + ": No such file or directory", 2);
        var apple = /^\/System/.test(p) || p === "/Applications/Safari.app";
        var vv = argv.indexOf("-vv") >= 0 || argv.indexOf("-v") >= 0;
        ctx.err(p + ": accepted\n");
        return vv ? "source=" + (apple ? "Apple System" : "Notarized Developer ID") +
          (apple ? "" : "\norigin=Developer ID Application: Example Ltd (9ZX8Q2P7RT)") : undefined;
      }
      throw fail("Usage: spctl --assess [--type type] [-v] path ...\n       spctl --status | --master-enable | --master-disable", 2);
    }
  };
  C.airport = {
    help: "Wi-Fi status (deprecated in Sonoma)",
    run: function (ctx, argv) {
      var warn = "WARNING: The airport command line tool is deprecated and will be removed in a future release.\n" +
        "For diagnosing Wi-Fi related issues, use the Wireless Diagnostics app or wdutil command line tool.\n";
      if (argv[1] === "-I" || argv[1] === "--getinfo") {
        ctx.err(warn);
        return ["     agrCtlRSSI: -47", "     agrExtRSSI: 0", "    agrCtlNoise: -92", "    agrExtNoise: 0",
          "          state: running", "        op mode: station", "     lastTxRate: 780", "        maxRate: 1200",
          "lastAssocStatus: 0", "    802.11 auth: open", "      link auth: wpa2-psk", "          BSSID: ",
          "           SSID: Hedgerow 5GHz", "            MCS: 9", "        channel: 44,80"].join("\n");
      }
      if (argv[1] === "-s" || argv[1] === "--scan") {
        ctx.err(warn);
        return ["                            SSID BSSID             RSSI CHANNEL HT CC SECURITY (auth/unicast/group)",
          "                  Hedgerow 5GHz                   -47  44,80   Y  GB WPA2(PSK/AES/AES)",
          "                        Hedgerow                  -52  6       Y  GB WPA2(PSK/AES/AES)",
          "                     BT-9KQR2M                    -78  11      Y  GB WPA2(PSK/AES/AES)",
          "                    VM8461299                     -84  1       Y  GB WPA2(PSK/AES/AES)"].join("\n");
      }
      ctx.err(warn);
      return ["Supported arguments:", " -c[<arg>] --channel=[<arg>]    Set arbitrary channel on the card",
        " -z        --disassociate       Disassociate from any network",
        " -I        --getinfo            Print current wireless status, e.g. signal info, BSSID, port type etc.",
        " -s[<arg>] --scan=[<arg>]       Perform a wireless broadcast scan.",
        " -h        --help               Show this help"].join("\n");
    }
  };
  var LECTURE = ["We trust you have received the usual lecture from the local System",
    "Administrator. It usually boils down to these three things:", "",
    "    #1) Respect the privacy of others.",
    "    #2) Think before you type.",
    "    #3) With great power comes great responsibility.", ""];
  var SUDO_USAGE = "usage: sudo -h | -K | -k | -V\nusage: sudo -v [-ABkNnS] [-g group] [-h host] [-p prompt] [-u user]";
  function askPass(ctx, prompt) {
    if (!ctx.term || !ctx.term.ask) return Promise.resolve("x");
    return Promise.resolve(ctx.term.ask(prompt));
  }
  C.sudo = {
    help: "execute a command as another user",
    man: "SUDO(8)\n\nNAME\n     sudo -- execute a command as another user\n\nSYNOPSIS\n     " +
      SUDO_USAGE.replace(/usage: /g, "").split("\n").join("\n     ") +
      "\n\nDESCRIPTION\n     The password prompt takes anything. The timestamp lasts five minutes,\n" +
      "     the same as the default sudoers file on macOS.\n",
    run: function (ctx, argv, stdin) {
      /* sudo stops reading its own options at the first word of the command, or
         "sudo chmod -R 755 x" would swallow the -R. */
      var f = {}, i = 1;
      for (; i < argv.length; i++) {
        var a = argv[i];
        if (a === "--") { i++; break; }
        if (a.charAt(0) !== "-" || a.length < 2) break;
        if (a === "-u" || a === "-g" || a === "-p" || a === "-C") { i++; continue; }
        for (var j = 1; j < a.length; j++) f[a.charAt(j)] = true;
      }
      var args = argv.slice(i);
      if (f.k || f.K) { S.sudoAt = 0; return undefined; }
      if (f.V) return "Sudo version 1.9.13p3\nSudoers policy plugin version 1.9.13p3";
      if (f.l) {
        return ["Matching Defaults entries for " + (ctx.user || "sayer") + " on " + HOST + ":",
          "    !env_reset, env_delete+=PATH, tty_tickets, pwfeedback",
          "",
          "User " + (ctx.user || "sayer") + " may run the following commands on " + HOST + ":",
          "    (ALL) ALL"].join("\n");
      }
      if (f.v) return auth().then(function () { return undefined; });
      /* a root shell: the effective user stays changed until exit */
      if (f.i || f.s) {
        return auth().then(function () {
          ctx.setUser("root");
          ctx.env.USER = "root"; ctx.env.LOGNAME = "root";
          if (f.i) {
            ctx.env.HOME = "/var/root";
            if (ctx.fs.exists("/var/root")) { try { ctx.chdir("/var/root"); } catch (e) {} }
          }
        });
      }
      if (!args.length) throw fail(SUDO_USAGE, 1);
      var cm = C[args[0]] || (typeof ctx.builtin === "function" ? ctx.builtin(args[0]) : null);
      if (!cm) throw fail("sudo: " + args[0] + ": command not found", 1);
      return auth().then(function () {
        var was = ctx.effectiveUser;
        ctx.setUser("root");
        var done = function () { ctx.setUser(was); };
        var r;
        try { r = cm.run(ctx, args, stdin); }
        catch (e) { done(); throw e; }
        if (r && typeof r.then === "function") return r.then(function (v) { done(); return v; }, function (e) { done(); throw e; });
        done();
        return r;
      });
      function auth() {
        if (Date.now() - S.sudoAt < 300000) return Promise.resolve();
        /* the lecture is stderr in real sudo, which is why it never lands in a pipe */
        if (!S.lectured) ctx.err(LECTURE.join("\n"));
        S.lectured = true;
        return askPass(ctx, "Password:").then(function () { S.sudoAt = Date.now(); });
      }
    }
  };

  /* ---------- formula commands ---------- */
  FORMULA_CMD.tree = {
    help: "display directories as trees",
    run: function (ctx, argv) {
      var o = getopt(argv, "aLdfC", "L", "tree"), max = o.f.L ? parseInt(o.f.L, 10) : Infinity;
      var root = abs(ctx, o.a[0] || "."), lines = [o.a[0] || "."], nd = 0, nf = 0;
      if (!ctx.fs.exists(root)) throw fail(o.a[0] + " [error opening dir]\n\n0 directories, 0 files", 1);
      (function rec(p, pre, d) {
        if (d >= max) return;
        var kids = ctx.fs.list(p).filter(function (k) { return o.f.a || k.name.charAt(0) !== "."; });
        kids.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
        kids.forEach(function (k, i) {
          var last = i === kids.length - 1;
          lines.push(pre + (last ? "└── " : "├── ") + k.name);
          if (k.type === "dir") { nd++; rec(p === "/" ? "/" + k.name : p + "/" + k.name, pre + (last ? "    " : "│   "), d + 1); }
          else nf++;
        });
      })(root, "", 0);
      lines.push("", nd + " director" + (nd === 1 ? "y" : "ies") + ", " + nf + " file" + (nf === 1 ? "" : "s"));
      return lines.join("\n");
    }
  };
  FORMULA_CMD.cowsay = {
    help: "configurable talking cow",
    run: function (ctx, argv, stdin) {
      var text = argv.slice(1).filter(function (a) { return a.charAt(0) !== "-"; }).join(" ") || (stdin || "").replace(/\n$/, "") || "moo";
      var lines = text.split("\n"), w = 0;
      lines.forEach(function (l) { w = Math.max(w, l.length); });
      var out = [" " + new Array(w + 3).join("_")];
      if (lines.length === 1) out.push("< " + lines[0] + " >");
      else lines.forEach(function (l, i) {
        out.push((i === 0 ? "/ " : i === lines.length - 1 ? "\\ " : "| ") + rpad(l, w) + (i === 0 ? " \\" : i === lines.length - 1 ? " /" : " |"));
      });
      out.push(" " + new Array(w + 3).join("-"));
      out.push("        \\   ^__^", "         \\  (oo)\\_______", "            (__)\\       )\\/\\",
        "                ||----w |", "                ||     ||");
      return out.join("\n");
    }
  };
  FORMULA_CMD.bat = {
    help: "cat with line numbers and a frame",
    run: function (ctx, argv, stdin) {
      var o = getopt(argv, "npAl", "l", "bat");
      if (!o.a.length) return stdin || "";
      return o.a.map(function (a) {
        var body = readFile(ctx, a, "bat").replace(/\n$/, "").split("\n");
        var bar = "───────┬" + new Array(64).join("─");
        return [bar, "       │ File: " + a, "───────┼" + new Array(64).join("─")]
          .concat(body.map(function (l, i) { return lpad(i + 1, 6) + " │ " + l; }))
          .concat(["───────┴" + new Array(64).join("─")]).join("\n");
      }).join("\n");
    }
  };
  FORMULA_CMD.fd = {
    help: "user-friendly alternative to find",
    run: function (ctx, argv) {
      var o = getopt(argv, "HIitedg", "td", "fd");
      var pat = o.a[0] || "", root = abs(ctx, o.a[1] || "."), re;
      try { re = new RegExp(pat, "i"); } catch (e) { throw fail("[fd error]: regex parse error", 1); }
      var all = [];
      walk(ctx, root, 0, all, o.f.d ? parseInt(o.f.d, 10) : null);
      return all.filter(function (n) {
        if (n.path === root) return false;
        if (!o.f.H && /\/\./.test(n.path.slice(root.length))) return false;
        var st = ctx.fs.stat(n.path);
        if (o.f.t === "f" && st.type !== "file") return false;
        if (o.f.t === "d" && st.type !== "dir") return false;
        return re.test(base(n.path));
      }).map(function (n) {
        var rel = (o.a[1] || ".") + n.path.slice(root.length);
        return (rel.indexOf("./") === 0 ? rel.slice(2) : rel) + (ctx.fs.stat(n.path).type === "dir" ? "/" : "");
      }).join("\n");
    }
  };
  FORMULA_CMD.rg = {
    help: "ripgrep: recursive search",
    run: function (ctx, argv, stdin) {
      var av = ["grep", "-rn"].concat(argv.slice(1));
      if (av.indexOf("-i") < 0 && argv.indexOf("-i") >= 0) av.push("-i");
      return C.grep.run(ctx, av, stdin);
    }
  };
  FORMULA_CMD.wget = {
    help: "internet file retriever",
    run: function (ctx, argv) {
      var u = argv.slice(1).filter(function (a) { return a.charAt(0) !== "-"; })[0];
      if (!u) throw fail("wget: missing URL\nUsage: wget [OPTION]... [URL]...\n\nTry `wget --help' for more options.", 1);
      var h = u.replace(/^[a-z]+:\/\//, "").split("/")[0];
      var d = new Date();
      ctx.err("--" + d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + " " +
        two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) + "--  " + u + "\n" +
        "Resolving " + h + " (" + h + ")... failed: nodename nor servname provided, or not known.\n" +
        "wget: unable to resolve host address '" + h + "'\n");
      ctx.exit(4);
      return undefined;
    }
  };
  FORMULA_CMD.jq = {
    help: "command-line JSON processor",
    run: function (ctx, argv, stdin) {
      var o = { f: {}, a: [] };
      for (var q = 1; q < argv.length; q++) {
        var t0 = argv[q];
        if (t0 === "--version") return "jq-1.7.1";
        if (t0 === "-r" || t0 === "--raw-output") { o.f.r = true; continue; }
        if (t0 === "-c" || t0 === "--compact-output") { o.f.c = true; continue; }
        if (t0 === "-s" || t0 === "--slurp" || t0 === "-n" || t0 === "-e" || t0 === "-S") continue;
        if (t0 === "--help" || t0 === "-h") return "jq - commandline JSON processor [version 1.7.1]\n\nUsage:\tjq [OPTIONS] FILTER [FILES...]";
        o.a.push(t0);
      }
      var filter = o.a.shift();
      if (filter === undefined) throw fail("Usage:\tjq [OPTIONS] FILTER [FILES...]\n\njq is a tool for processing JSON inputs.", 2);
      var text = o.a.length ? readFile(ctx, o.a[0], "jq") : (stdin || "");
      var data;
      try { data = JSON.parse(text); }
      catch (e) { throw fail("jq: error (at <stdin>:0): " + e.message, 5); }
      var steps = filter.replace(/^\s+|\s+$/g, "");
      function apply(v, path) {
        if (path === "." || path === "") return [v];
        var out = [v], toks = path.replace(/^\./, "").split(/(?=\.)|(?=\[)/);
        toks.forEach(function (t) {
          t = t.replace(/^\./, "");
          var next = [];
          out.forEach(function (cur) {
            if (t === "[]") { if (Array.isArray(cur)) next = next.concat(cur); else if (cur && typeof cur === "object") next = next.concat(Object.keys(cur).map(function (k) { return cur[k]; })); return; }
            var m = /^\[(\d+)\]$/.exec(t);
            if (m) { next.push(Array.isArray(cur) ? cur[parseInt(m[1], 10)] : null); return; }
            var key = t.replace(/\[\]$/, "");
            var val = cur == null ? null : cur[key];
            if (/\[\]$/.test(t)) { if (Array.isArray(val)) next = next.concat(val); }
            else next.push(val === undefined ? null : val);
          });
          out = next;
        });
        return out;
      }
      var res;
      if (steps === "keys" || steps === "keys_unsorted") res = [Object.keys(data).sort()];
      else if (steps === "length") res = [Array.isArray(data) ? data.length : Object.keys(data).length];
      else res = apply(data, steps);
      return res.map(function (v) {
        if (o.f.r && typeof v === "string") return v;
        return JSON.stringify(v, null, 2);
      }).join("\n");
    }
  };

  /* ---------- brew ---------- */
  function bar(pct) {
    var n = Math.round(73 * pct);
    return new Array(n + 1).join("#") + new Array(74 - n).join(" ") + " " + (pct * 100).toFixed(1) + "%";
  }
  function pause(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  C.brew = {
    help: "the missing package manager for macOS",
    run: function (ctx, argv) {
      var sub = argv[1], names = argv.slice(2).filter(function (a) { return a.charAt(0) !== "-"; });
      installed(ctx);
      if (!sub || sub === "help" || sub === "--help") return ["Example usage:",
        "  brew search [TEXT|/REGEX/]", "  brew info [FORMULA|CASK...]", "  brew install FORMULA|CASK...",
        "  brew update", "  brew upgrade [FORMULA|CASK...]", "  brew uninstall FORMULA|CASK...",
        "  brew list [FORMULA|CASK...]", "", "Troubleshooting:", "  brew config", "  brew doctor",
        "  brew install --verbose --debug FORMULA|CASK", "",
        "Further help:", "  brew commands", "  brew help [COMMAND]", "  man brew"].join("\n");
      if (sub === "--version" || sub === "-v") return "Homebrew 4.3.9\nHomebrew/homebrew-core (git revision 8c1a2b4e19f; last commit 2026-08-05)";
      if (sub === "--prefix") return "/opt/homebrew";
      if (sub === "list" || sub === "ls") {
        var l = S.brew.slice().sort();
        if (!l.length) return "";
        if (!tty(ctx)) return l.join("\n");
        return columnise(l.map(function (n) { return { plain: n, text: n }; }), cols(ctx));
      }
      if (sub === "doctor") return "Your system is ready to brew.";
      if (sub === "config") return ["HOMEBREW_VERSION: 4.3.9", "ORIGIN: https://github.com/Homebrew/brew",
        "HEAD: 8c1a2b4e19f0d7c2a1b6e5f4c3d2a1908f7e6d5c", "Last commit: 3 days ago",
        "Core tap JSON: 08 Aug 22:14 UTC", "HOMEBREW_PREFIX: /opt/homebrew", "HOMEBREW_CASK_OPTS: []",
        "HOMEBREW_MAKE_JOBS: 10", "Homebrew Ruby: 3.3.4 => /opt/homebrew/Library/Homebrew/vendor/portable-ruby/3.3.4/bin/ruby",
        "CPU: deca-core 64-bit arm_blizzard_avalanche", "Clang: 15.0.0 build 1500",
        "Git: 2.45.2 => /opt/homebrew/bin/git", "Curl: 8.7.1 => /usr/bin/curl",
        "macOS: " + OSV + "-arm64", "CLT: 15.3.0.0.1.1708646388", "Xcode: N/A", "Rosetta 2: false"].join("\n");
      if (sub === "update") {
        return pause(700).then(function () {
          return ["Already up-to-date."].join("\n");
        });
      }
      if (sub === "outdated") return "";
      if (sub === "search") {
        var q = names[0];
        if (!q) throw fail("Error: invalid `brew search` query.\nUsage: brew search [options] text|/text/", 1);
        var hits = Object.keys(FORMULAE).filter(function (n) { return n.indexOf(q.replace(/^\/|\/$/g, "")) >= 0; }).sort();
        if (!hits.length) throw fail("Error: No formulae or casks found for \"" + q + "\".", 1);
        if (!tty(ctx)) return hits.join("\n");
        return "==> Formulae\n" + columnise(hits.map(function (n) {
          return { plain: n + (S.brew.indexOf(n) >= 0 ? " ✔" : ""), text: n + (S.brew.indexOf(n) >= 0 ? " ✔" : "") };
        }), cols(ctx));
      }
      if (sub === "info" || sub === "abv") {
        var n0 = names[0];
        if (!n0) throw fail("Error: invalid usage: brew info FORMULA", 1);
        var fo = FORMULAE[n0];
        if (!fo) throw fail("Error: No available formula with the name \"" + n0 + "\".", 1);
        var has = S.brew.indexOf(n0) >= 0;
        var lines = ["==> " + n0 + ": stable " + fo.v + " (bottled)", fo.d, fo.home];
        if (has) lines.push("Installed", "/opt/homebrew/Cellar/" + n0 + "/" + fo.v + " (" + fo.files + " files, " + fo.size + ") *",
          "  Poured from bottle using the formulae.brew.sh API");
        else lines.push("Not installed");
        lines.push("From: https://github.com/Homebrew/homebrew-core/blob/HEAD/Formula/" + n0.charAt(0) + "/" + n0 + ".rb",
          "License: " + fo.lic);
        if (fo.deps && fo.deps.length) lines.push("==> Dependencies", "Required: " + fo.deps.map(function (d) {
          return d + " " + (S.brew.indexOf(d) >= 0 ? "✔" : "✗");
        }).join(", "));
        lines.push("==> Analytics", "install: " + (12000 + n0.length * 3121).toLocaleString("en-GB") + " (30 days), " +
          (39000 + n0.length * 9013).toLocaleString("en-GB") + " (90 days), " +
          (150000 + n0.length * 31117).toLocaleString("en-GB") + " (365 days)");
        return lines.join("\n");
      }
      if (sub === "install") {
        if (!names.length) throw fail("Error: Invalid usage: This command requires at least 1 formula argument.", 1);
        var todo = [];
        names.forEach(function (n) {
          if (!FORMULAE[n]) throw fail("Warning: No available formula with the name \"" + n + "\".\nError: No formulae found in taps.", 1);
          if (S.brew.indexOf(n) >= 0) {
            var fo2 = FORMULAE[n];
            ctx.write("Warning: " + n + " " + fo2.v + " is already installed and up-to-date.\n" +
              "To reinstall " + fo2.v + ", run:\n  brew reinstall " + n + "\n");
            return;
          }
          todo.push(n);
        });
        if (!todo.length) return undefined;
        var chain = Promise.resolve();
        todo.forEach(function (n) {
          var fo3 = FORMULAE[n];
          var deps = (fo3.deps || []).filter(function (d) { return FORMULAE[d] && S.brew.indexOf(d) < 0; });
          chain = chain.then(function () {
            if (deps.length) ctx.write("==> Fetching dependencies for " + n + ": " + deps.join(" and ") + "\n");
            ctx.write("==> Downloading https://ghcr.io/v2/homebrew/core/" + n.replace(/@/, "/") + "/manifests/" + fo3.v + "\n");
            return pause(280);
          }).then(function () {
            ctx.write(bar(1) + "\n==> Fetching " + n + "\n");
            ctx.write("==> Downloading https://ghcr.io/v2/homebrew/core/" + n.replace(/@/, "/") + "/blobs/sha256:" +
              md5(n + fo3.v) + md5(fo3.v + n) + "\n");
            return pause(420);
          }).then(function () {
            ctx.write(bar(1) + "\n==> Pouring " + n + "--" + fo3.v + ".arm64_sonoma.bottle.tar.gz\n");
            return pause(260);
          }).then(function () {
            deps.forEach(function (d) { S.brew.push(d); wire(ctx, d); });
            S.brew.push(n);
            saveBrew(ctx);
            wire(ctx, n);
            ctx.write("🍺  /opt/homebrew/Cellar/" + n + "/" + fo3.v + ": " + fo3.files + " files, " + fo3.size + "\n");
            ctx.write("==> Running `brew cleanup " + n + "`...\n");
          });
        });
        return chain.then(function () { return undefined; });
      }
      if (sub === "uninstall" || sub === "rm" || sub === "remove") {
        if (!names.length) throw fail("Error: Invalid usage: This command requires at least 1 formula argument.", 1);
        names.forEach(function (n) {
          var i = S.brew.indexOf(n);
          if (i < 0) throw fail("Error: No such keg: /opt/homebrew/Cellar/" + n, 1);
          S.brew.splice(i, 1);
          saveBrew(ctx);
          var fo4 = FORMULAE[n];
          if (fo4 && fo4.bin) {
            delete ctx.os.commands[fo4.bin];
            try { ctx.fs.rm("/opt/homebrew/bin/" + fo4.bin, {}); } catch (e) {}
          }
          ctx.write("Uninstalling /opt/homebrew/Cellar/" + n + "/" + fo4.v + "... (" + fo4.files + " files, " + fo4.size + ")\n");
        });
        return undefined;
      }
      if (sub === "upgrade") return "==> No outdated formulae or casks found.";
      if (sub === "cleanup") return "Nothing to do.";
      throw fail("Error: Unknown command: " + sub, 1);
    },
    complete: function (ctx, argv, partial) {
      if (argv.length <= 2) return ["install", "uninstall", "search", "list", "info", "doctor", "update", "upgrade", "config", "cleanup"];
      return Object.keys(FORMULAE);
    }
  };

  /* ---------- neofetch ---------- */
  var LOGO = [
    "                    'c.", "                 ,xNMM.", "               .OMMMMo", "               OMMM0,",
    "     .;loddo:' loolloddol;.", "   cKMMMMMMMMMMNWMMMMMMMMMM0:", " .KMMMMMMMMMMMMMMMMMMMMMMMWd.",
    " XMMMMMMMMMMMMMMMMMMMMMMMX.", ";MMMMMMMMMMMMMMMMMMMMMMMM:", ":MMMMMMMMMMMMMMMMMMMMMMMM:",
    ".MMMMMMMMMMMMMMMMMMMMMMMMX.", " kMMMMMMMMMMMMMMMMMMMMMMMMWd.", " .XMMMMMMMMMMMMMMMMMMMMMMMMMMk",
    "  .XMMMMMMMMMMMMMMMMMMMMMMMMK.", "    kMMMMMMMMMMMMMMMMMMMMMMd", "     ;KMMMMMMMWXXWMMMMMMMk.",
    "       .cooc,.    .,coo:."
  ];
  var LOGO_COL = ["32", "32", "32", "32", "32", "32", "33", "33", "33", "33", "31", "31", "35", "35", "34", "34", "34"];
  C.neofetch = {
    help: "system information with an Apple logo",
    run: function (ctx) {
      installed(ctx);
      var d = new Date();
      var info = [
        "\x1b[1msayer\x1b[0m@\x1b[1m" + HOST + "\x1b[0m",
        "-----------------------------",
        "\x1b[1mOS\x1b[0m: macOS " + OSV + " " + BUILD + " arm64",
        "\x1b[1mHost\x1b[0m: Mac14,9",
        "\x1b[1mKernel\x1b[0m: " + KERN,
        "\x1b[1mUptime\x1b[0m: " + upStr(),
        "\x1b[1mPackages\x1b[0m: " + S.brew.length + " (brew)",
        "\x1b[1mShell\x1b[0m: " + (S.shell === "bash" ? "bash 3.2.57" : "zsh 5.9"),
        "\x1b[1mResolution\x1b[0m: 3024x1964@2x",
        "\x1b[1mDE\x1b[0m: Aqua",
        "\x1b[1mWM\x1b[0m: Quartz Compositor",
        "\x1b[1mWM Theme\x1b[0m: Blue (Dark)",
        "\x1b[1mTerminal\x1b[0m: Apple_Terminal",
        "\x1b[1mCPU\x1b[0m: Apple M2 Pro",
        "\x1b[1mGPU\x1b[0m: Apple M2 Pro (16 cores)",
        "\x1b[1mMemory\x1b[0m: 8123MiB / 16384MiB",
        "",
        "\x1b[30m███\x1b[31m███\x1b[32m███\x1b[33m███\x1b[34m███\x1b[35m███\x1b[36m███\x1b[37m███\x1b[0m"
      ];
      var out = [], w = 0;
      LOGO.forEach(function (l) { w = Math.max(w, l.length); });
      for (var i = 0; i < Math.max(LOGO.length, info.length); i++) {
        var left = LOGO[i] === undefined ? "" : "\x1b[" + LOGO_COL[i] + "m" + rpad(LOGO[i], w) + "\x1b[0m";
        if (LOGO[i] === undefined) left = rpad("", w);
        out.push(left + "   " + (info[i] === undefined ? "" : info[i]));
      }
      var text = out.join("\n");
      return tty(ctx) ? text : text.replace(/\x1b\[[0-9;]*m/g, "");
    }
  };

  /* ---------- full-screen: top ---------- */
  function keyOf(e) {
    if (typeof e === "string") return e;
    if (!e) return "";
    var k = e.key || e.name || e.text || "";
    if ((e.ctrl || e.ctrlKey) && k.length === 1) return "^" + k.toUpperCase();
    return k;
  }
  C.top = {
    help: "display and update sorted process information",
    run: function (ctx, argv) {
      var once = argv.indexOf("-l") >= 0 || !tty(ctx) || !ctx.term || !ctx.term.raw;
      var timer = null;
      function frame(plain) {
        var d = new Date(), rows = plain ? PROCS.length : ((ctx.term && ctx.term.rows) || 24) - 12;
        var head = [
          "Processes: " + (480 + PROCS.length) + " total, 2 running, " + (478 + PROCS.length) + " sleeping, 2891 threads " +
          new Array(Math.max(1, (ctx.term.cols || 80) - 76)).join(" ") + two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()),
          "Load Avg: 2.15, 1.98, 1.87  CPU usage: 4.21% user, 3.12% sys, 92.66% idle",
          "SharedLibs: 512M resident, 88M data, 42M linkedit.",
          "MemRegions: 145233 total, 3421M resident, 189M private, 1523M shared.",
          "PhysMem: 15G used (2103M wired, 1245M compressor), 823M unused.",
          "VM: 190T vsize, 4681M framework vsize, 0(0) swapins, 0(0) swapouts.",
          "Networks: packets: 1284517/1.2G in, 987654/845M out.",
          "Disks: 456789/12G read, 234567/8G written.",
          "",
          "PID    COMMAND      %CPU TIME     #TH   #WQ  #PORT MEM    PURG   CMPRS  PGRP"
        ];
        var body = PROCS.slice().sort(function (a, b) { return b.cpu - a.cpu; }).slice(0, rows).map(function (p) {
          return rpad(p.pid, 7) + rpad(base(p.cmd.split(" ")[0]).slice(0, 12), 13) + lpad(p.cpu.toFixed(1), 4) +
            " " + rpad(p.time, 9) + rpad(4 + (p.pid % 30), 6) + rpad(1 + (p.pid % 4), 5) +
            rpad(60 + (p.pid % 400), 6) + rpad(human(p.mem * 16777216), 7) + rpad("0B", 7) + rpad("0B", 7) + p.pid;
        });
        if (plain) return head.concat(body).join("\n");
        ctx.term.clear();
        ctx.write(head.concat(body).join("\n") + "\n");
        return undefined;
      }
      if (once) return frame(true);
      frame();
      timer = setInterval(frame, 1500);
      ctx.term.raw(function (e) {
        var k = keyOf(e);
        if (k === "q" || k === "^C" || k === "Escape") { clearInterval(timer); ctx.term.clear(); return false; }
        return true;
      });
      return undefined;
    }
  };

  /* ---------- editors ---------- */
  function editor(ctx, argv, kind) {
    var name = argv[0], file = argv.slice(1).filter(function (a) { return a.charAt(0) !== "-"; })[0];
    var path = file ? abs(ctx, file) : null, fresh = true, text = "";
    if (path && ctx.fs.exists(path)) {
      if (ctx.fs.stat(path).type === "dir") throw fail(name + ": " + file + ": Is a directory", 1);
      text = ctx.fs.read(path); fresh = false;
    }
    /* An editor owns the screen. Down a pipe there is no screen to own. */
    if (!tty(ctx)) {
      ctx.err(kind === "vi" ? "Vim: Warning: Output is not to a terminal\n" : name + ": output is not to a terminal\n");
      return text;
    }
    if (!ctx.term || !ctx.term.raw) {
      if (!path) throw fail(name + ": this terminal has no raw keyboard mode, so the editor cannot run", 1);
      ctx.err(name + ": no raw keyboard mode here, showing the file instead\n");
      return text;
    }
    var lines = text.replace(/\n$/, "").split("\n");
    if (!text) lines = [""];
    var row = 0, col = 0, mode = kind === "vi" ? "normal" : "insert", msg = fresh ? '"' + (file || "") + '" [New File]' : '"' + (file || "") + '" ' + lines.length + "L, " + text.length + "B";
    var cmd = "", dirty = false, quit = false;
    function save() {
      if (!path) { msg = "E32: No file name"; return false; }
      ctx.fs.write(path, lines.join("\n") + "\n");
      dirty = false;
      msg = '"' + file + '" ' + lines.length + "L, " + (lines.join("\n").length + 1) + "B written";
      return true;
    }
    function draw() {
      var h = Math.max(6, (ctx.term.rows || 24) - 2), out = [];
      var top = Math.max(0, Math.min(row - Math.floor(h / 2), Math.max(0, lines.length - h)));
      if (kind === "nano") {
        out.push("  GNU nano 2.0.6" + new Array(Math.max(2, 32 - 16)).join(" ") + "File: " + (file || "New Buffer"), "");
        h -= 4;
      }
      for (var i = 0; i < h; i++) {
        var ln = lines[top + i];
        if (ln === undefined) { out.push(kind === "vi" ? "\x1b[34m~\x1b[0m" : ""); continue; }
        if (top + i === row) {
          var c = Math.min(col, ln.length);
          out.push(ln.slice(0, c) + "\x1b[7m" + (ln.charAt(c) || " ") + "\x1b[0m" + ln.slice(c + 1));
        } else out.push(ln);
      }
      if (kind === "nano") {
        out.push("", "\x1b[7m^G\x1b[0m Get Help  \x1b[7m^O\x1b[0m WriteOut  \x1b[7m^R\x1b[0m Read File \x1b[7m^Y\x1b[0m Prev Page \x1b[7m^K\x1b[0m Cut Text  \x1b[7m^C\x1b[0m Cur Pos",
          "\x1b[7m^X\x1b[0m Exit      \x1b[7m^J\x1b[0m Justify   \x1b[7m^W\x1b[0m Where Is  \x1b[7m^V\x1b[0m Next Page \x1b[7m^U\x1b[0m UnCut Text\x1b[7m^T\x1b[0m To Spell");
        if (msg) out.push("\x1b[7m[ " + msg + " ]\x1b[0m");
      } else {
        out.push(mode === "insert" ? "\x1b[1m-- INSERT --\x1b[0m" : (cmd ? cmd : msg));
      }
      ctx.term.clear();
      ctx.write(out.join("\n") + "\n");
    }
    draw();
    ctx.term.raw(function (e) {
      var k = keyOf(e);
      msg = kind === "nano" ? msg : msg;
      function ins(ch) { var l = lines[row]; lines[row] = l.slice(0, col) + ch + l.slice(col); col += ch.length; dirty = true; }
      if (kind === "nano") {
        if (k === "^X") { if (dirty) { save(); } ctx.term.clear(); return false; }
        if (k === "^O") { save(); draw(); return true; }
        if (k === "^C") { ctx.term.clear(); return false; }
        if (k === "^K") { lines.splice(row, 1); if (!lines.length) lines = [""]; if (row >= lines.length) row = lines.length - 1; col = 0; dirty = true; draw(); return true; }
      } else {
        if (mode === "normal") {
          if (k === ":") { cmd = ":"; draw(); return true; }
          if (cmd) {
            if (k === "Enter") {
              var c2 = cmd.slice(1);
              cmd = "";
              if (c2 === "w") { save(); }
              else if (c2 === "wq" || c2 === "x") { if (save()) { ctx.term.clear(); return false; } }
              else if (c2 === "q") {
                if (dirty) { msg = "E37: No write since last change (add ! to override)"; }
                else { ctx.term.clear(); return false; }
              } else if (c2 === "q!") { ctx.term.clear(); return false; }
              else msg = "E492: Not an editor command: " + c2;
              draw(); return true;
            }
            if (k === "Backspace") { cmd = cmd.slice(0, -1); if (!cmd) msg = ""; draw(); return true; }
            if (k === "Escape") { cmd = ""; draw(); return true; }
            if (k.length === 1) { cmd += k; draw(); return true; }
            return true;
          }
          if (k === "i") { mode = "insert"; draw(); return true; }
          if (k === "a") { mode = "insert"; col = Math.min(col + 1, lines[row].length); draw(); return true; }
          if (k === "o") { lines.splice(row + 1, 0, ""); row++; col = 0; mode = "insert"; dirty = true; draw(); return true; }
          if (k === "x") { var l2 = lines[row]; lines[row] = l2.slice(0, col) + l2.slice(col + 1); dirty = true; draw(); return true; }
          if (k === "d") { lines.splice(row, 1); if (!lines.length) lines = [""]; if (row >= lines.length) row = lines.length - 1; dirty = true; draw(); return true; }
          if (k === "h" || k === "ArrowLeft") { col = Math.max(0, col - 1); draw(); return true; }
          if (k === "l" || k === "ArrowRight") { col = Math.min(lines[row].length, col + 1); draw(); return true; }
          if (k === "j" || k === "ArrowDown") { row = Math.min(lines.length - 1, row + 1); draw(); return true; }
          if (k === "k" || k === "ArrowUp") { row = Math.max(0, row - 1); draw(); return true; }
          if (k === "0") { col = 0; draw(); return true; }
          if (k === "$") { col = Math.max(0, lines[row].length - 1); draw(); return true; }
          if (k === "^C") { msg = "Type  :qa!<Enter>  to abandon all changes and exit Vim"; draw(); return true; }
          return true;
        }
        if (k === "Escape") { mode = "normal"; col = Math.max(0, col - 1); draw(); return true; }
      }
      if (k === "ArrowLeft") col = Math.max(0, col - 1);
      else if (k === "ArrowRight") col = Math.min(lines[row].length, col + 1);
      else if (k === "ArrowUp") { row = Math.max(0, row - 1); col = Math.min(col, lines[row].length); }
      else if (k === "ArrowDown") { row = Math.min(lines.length - 1, row + 1); col = Math.min(col, lines[row].length); }
      else if (k === "Enter") { var rest = lines[row].slice(col); lines[row] = lines[row].slice(0, col); lines.splice(row + 1, 0, rest); row++; col = 0; dirty = true; }
      else if (k === "Backspace") {
        if (col > 0) { lines[row] = lines[row].slice(0, col - 1) + lines[row].slice(col); col--; dirty = true; }
        else if (row > 0) { col = lines[row - 1].length; lines[row - 1] += lines[row]; lines.splice(row, 1); row--; dirty = true; }
      }
      else if (k === "Tab") ins("        ");
      else if (k.length === 1) ins(k);
      draw();
      return true;
    });
    return undefined;
  }
  C.vi = { help: "screen-oriented text editor", run: function (ctx, argv) { return editor(ctx, argv, "vi"); } };
  C.vim = C.vi;
  C.nano = { help: "small text editor", run: function (ctx, argv) { return editor(ctx, argv, "nano"); } };


  /* `exit` at the top level is the engine's; call straight through to it and let
     the control signal travel. */
  function engineExit(ctx, argv, stdin) {
    var b = ctx.builtin && ctx.builtin("exit");
    return b && b.run ? b.run(ctx, argv, stdin) : undefined;
  }

  /* ---------- shells ---------- */
  var BASH_NAG = ["The default interactive shell is now zsh.",
    "To update your account to use zsh, please run `chsh -s /bin/zsh`.",
    "For more details, please visit https://support.apple.com/kb/HT208050."].join("\n");
  function setShell(ctx, name) {
    S.shell = ctx.setShell(name) || name;
    ctx.env.SHELL = "/bin/" + S.shell;
    return S.shell;
  }
  function shellOf(ctx) {
    var s = (ctx && ctx.shell) || S.shell;
    return s === "bash" ? "bash" : "zsh";
  }
  C.bash = {
    help: "GNU bash 3.2.57, the second shell on this Mac",
    run: function (ctx, argv) {
      if (argv[1] === "--version") return ["GNU bash, version 3.2.57(1)-release (arm64-apple-darwin23)",
        "Copyright (C) 2007 Free Software Foundation, Inc."].join("\n");
      if (argv[1] === "-c") {
        var t = ctx.os.commands, rest = argv.slice(2).join(" ").split(" ").filter(Boolean);
        if (!rest.length) return undefined;
        var cm = t[rest[0]];
        if (!cm) throw fail("bash: " + rest[0] + ": command not found", 127);
        return cm.run(ctx, rest, "");
      }
      if (shellOf(ctx) === "bash") return undefined;
      S.stack.push(shellOf(ctx));
      setShell(ctx, "bash");
      return BASH_NAG;
    }
  };
  C.zsh = {
    help: "Z shell",
    run: function (ctx, argv) {
      if (argv[1] === "--version") return "zsh 5.9 (arm64-apple-darwin23.0)";
      if (shellOf(ctx) === "zsh") return undefined;
      S.stack.push(shellOf(ctx));
      setShell(ctx, "zsh");
      return undefined;
    }
  };
  C.exit = {
    help: "exit the current shell",
    run: function (ctx, argv) {
      /* while sudo -s has us as root, exit hands the shell back first */
      if (isRoot(ctx) && ctx.user !== "root") {
        ctx.setUser(ctx.user);
        ctx.env.USER = ctx.user; ctx.env.LOGNAME = ctx.user; ctx.env.HOME = "/Users/" + ctx.user;
        return undefined;
      }
      if (S.stack.length) { setShell(ctx, S.stack.pop()); return undefined; }
      return engineExit(ctx, argv, "");
    }
  };
  C.chsh = {
    help: "change the login shell",
    run: function (ctx, argv) {
      if (argv[1] !== "-s") throw fail("usage: chsh [-s shell] [user]", 1);
      var sh = argv[2] || "";
      var ok = ["/bin/bash", "/bin/zsh", "/bin/sh", "/bin/csh", "/bin/tcsh", "/bin/ksh", "/bin/dash"];
      if (ok.indexOf(sh) < 0) throw fail("chsh: " + sh + ": non-standard shell", 1);
      if (sh === "/bin/bash") { if (shellOf(ctx) !== "bash") { S.stack.length = 0; setShell(ctx, "bash"); } return "Changing shell for sayer.\n" + BASH_NAG; }
      if (sh === "/bin/zsh") { S.stack.length = 0; setShell(ctx, "zsh"); return "Changing shell for sayer."; }
      throw fail("chsh: " + sh + " is not available in this terminal", 1);
    }
  };
  C.setopt = {
    help: "zsh: set shell options",
    run: function (ctx, argv) {
      if (shellOf(ctx) !== "zsh") throw fail("bash: setopt: command not found", 127);
      if (argv.length > 1) return undefined;
      return ["autocd", "correct", "extendedhistory", "histignoredups", "interactive", "login",
        "monitor", "promptsubst", "sharehistory", "shinstdin", "zle"].join("\n");
    }
  };
  C.bindkey = {
    help: "zsh: line editor key bindings",
    run: function (ctx, argv) {
      if (shellOf(ctx) !== "zsh") throw fail("bash: bindkey: command not found", 127);
      if (argv.length > 1) return undefined;
      return ['"^A" beginning-of-line', '"^B" backward-char', '"^D" delete-char-or-list',
        '"^E" end-of-line', '"^F" forward-char', '"^G" send-break', '"^H" backward-delete-char',
        '"^I" expand-or-complete', '"^J" accept-line', '"^K" kill-line', '"^L" clear-screen',
        '"^M" accept-line', '"^N" down-line-or-history', '"^P" up-line-or-history',
        '"^R" history-incremental-search-backward', '"^U" kill-whole-line', '"^W" backward-kill-word'].join("\n");
    }
  };
  C.shopt = {
    help: "bash: shell option settings",
    run: function (ctx, argv) {
      if (shellOf(ctx) !== "bash") throw fail("zsh: command not found: shopt", 127);
      return ["cdable_vars    off", "cdspell        off", "checkhash      off", "checkwinsize   off",
        "cmdhist        on", "dotglob        off", "execfail       off", "expand_aliases on",
        "extglob        off", "histappend     off", "interactive_comments\ton", "nocaseglob     off",
        "nullglob       off", "progcomp       on", "promptvars     on", "sourcepath     on"].join("\n");
    }
  };

  /* ---------- registration ---------- */
  function shortCwd(ctx) {
    var t = tilde(ctx, ctx.cwd);
    if (t === "~" || t === "/") return t;
    return base(t);
  }
  Term.register({
    id: "macos",
    name: "macOS",
    variants: [{ id: "sonoma", name: "macOS Sonoma 14.5", host: HOST, user: "sayer" }],
    shells: ["zsh", "bash"],
    caseSensitive: true,
    /* Darwin device numbers, and a wheel group, which is what BSD ls shows */
    devices: {
      dir: "/dev",
      group: "wheel",
      nodes: {
        "null": { kind: "null", major: 3, minor: 2 },
        zero: { kind: "zero", major: 3, minor: 3 },
        random: { kind: "random", major: 14, minor: 0 },
        urandom: { kind: "random", major: 14, minor: 1 },
        tty: { kind: "tty", major: 2, minor: 0 },
        stdout: { kind: "stdout", link: "fd/1" },
        stderr: { kind: "stderr", link: "fd/2" }
      }
    },
    env: {
      HOME: "/Users/sayer", USER: "sayer", LOGNAME: "sayer", SHELL: "/bin/zsh",
      PATH: "/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/System/Cryptexes/App/usr/bin:/usr/bin:/bin:/usr/sbin:/sbin",
      TERM: "xterm-256color", LANG: "en_GB.UTF-8", TMPDIR: "/var/folders/9k/t4x2m1s90qz7_1h4nq5p8y3m0000gn/T/",
      PWD: "/Users/sayer", EDITOR: "vi", PAGER: "less", CLICOLOR: "1",
      LSCOLORS: "exfxcxdxbxegedabagacad", HOMEBREW_PREFIX: "/opt/homebrew",
      "__CFBundleIdentifier": "com.apple.Terminal"
    },
    aliases: { ll: "ls -lahG", la: "ls -aG", "..": "cd ..", "...": "cd ../..", gs: "git status" },
    fs: function () { return fsTree(); },
    motd: function (ctx) {
      var d = new Date(Date.now() - 86400000 * 1 - 3600000 * 3);
      try { wireAll(ctx); seedPrefs(ctx); } catch (e) {}
      if (ctx.env && !ctx.env.SHELL) ctx.env.SHELL = "/bin/zsh";
      S.shell = shellOf(ctx);
      return "Last login: " + DAY[d.getDay()] + " " + MON[d.getMonth()] + " " + lpad(d.getDate(), 2) + " " +
        two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) + " on ttys000";
    },
    prompt: function (ctx) {
      var root = isRoot(ctx);
      if (shellOf(ctx) === "bash") return "bash-3.2" + (root ? "#" : "$") + " ";
      return who(ctx) + "@" + HOST + " " + shortCwd(ctx) + (root ? " # " : " % ");
    },
    notFound: function (ctx, name) {
      return shellOf(ctx) === "bash" ? "bash: " + name + ": command not found"
        : "zsh: command not found: " + name;
    },
    commands: C
  });
})();
