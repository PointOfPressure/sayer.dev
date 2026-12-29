/* Windows 11 personality for the terminal engine.
   Two genuinely separate shells: cmd.exe and Windows PowerShell 5.1.
   Paths are POSIX internally (/c/Users/sayer) and shown as C:\Users\sayer. */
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
  function cols(ctx) { return (ctx.term && ctx.term.cols) || 80; }
  function tty(ctx) { return !ctx || ctx.isTTY !== false; }
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  var BUILD = "22631.4169", WINVER = "10.0." + BUILD, PSVER = "5.1." + BUILD;
  var PCNAME = "SAYER-PC";

  var S = { shell: "cmd", stack: [], objs: null, winget: null, boot: Date.now() - 3 * 3600e3 - 780e3 };

  /* ---------- path translation ---------- */
  var DRIVES = { c: "Windows", d: "Data" };
  function toPosix(ctx, p) {
    if (!p) return ctx.cwd;
    p = String(p).replace(/"/g, "");
    var m = /^([A-Za-z]):[\\/]?(.*)$/.exec(p);
    if (m) {
      var d = m[1].toLowerCase(), rest = m[2].replace(/\\/g, "/");
      return ctx.fs.resolve("/" + d, rest ? "/" + d + "/" + rest : "/" + d);
    }
    p = p.replace(/\\/g, "/");
    if (p.charAt(0) === "/") {
      var cur = /^\/([a-z])(\/|$)/.exec(ctx.cwd);
      return ctx.fs.resolve("/", "/" + (cur ? cur[1] : "c") + p);
    }
    return ctx.fs.resolve(ctx.cwd, p);
  }
  function toWin(p) {
    var m = /^\/([a-z])(\/(.*))?$/.exec(p);
    if (!m) return p === "/" ? "C:\\" : p.replace(/\//g, "\\");
    return m[1].toUpperCase() + ":\\" + (m[3] || "").replace(/\//g, "\\");
  }
  function driveOf(p) { var m = /^\/([a-z])(\/|$)/.exec(p); return (m ? m[1] : "c").toUpperCase(); }
  function wildRe2(pat) {
    return new RegExp("^" + String(pat).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
  }
  function baseName(p) { return p === "/" ? "" : p.replace(/[\/]+$/, "").split("/").pop(); }
  function parentOf(p) { var q = p.replace(/[\/]+$/, "").replace(/\/[^\/]*$/, ""); return q || "/"; }
  /* the engine globs POSIX paths, so an argument may arrive as /c/Users/... */
  function looksPosix(a) { return /^\/[a-z]\/./.test(a); }
  function show(a) { return looksPosix(a) ? toWin(a) : a; }

  /* case-insensitive lookup, because Windows filesystems are */
  function findCI(ctx, dir, name) {
    var list;
    try { list = ctx.fs.list(dir); } catch (e) { return null; }
    var lower = name.toLowerCase();
    for (var i = 0; i < list.length; i++) if (list[i].name.toLowerCase() === lower) return list[i].name;
    return null;
  }
  function resolveCI(ctx, p) {
    var t = toPosix(ctx, p);
    if (ctx.fs.exists(t)) return t;
    var parts = t.split("/").filter(Boolean), cur = "";
    for (var i = 0; i < parts.length; i++) {
      var real = findCI(ctx, cur || "/", parts[i]);
      if (!real) return t;
      cur = cur + "/" + real;
    }
    return cur || t;
  }
  function statCI(ctx, p) { return ctx.fs.stat(resolveCI(ctx, p)); }
  /* split "Documents\*.txt" into the directory to walk and the pattern to match */
  function patTarget(ctx, w) {
    var p = toPosix(ctx, w), leaf = baseName(p), dir = parentOf(p);
    if (!/[*?]/.test(leaf)) return null;
    var d2 = ctx.fs.exists(dir) ? dir : resolveCI(ctx, toWin(dir));
    return ctx.fs.exists(d2) ? { dir: d2, pat: leaf } : null;
  }
  function existsCI(ctx, p) { return !!statCI(ctx, p); }

  /* ---------- environment expansion ---------- */
  function expandPercent(ctx, s) {
    if (typeof s !== "string" || s.indexOf("%") < 0) return s;
    return s.replace(/%([A-Za-z_][A-Za-z0-9_()]*)%/g, function (all, k) {
      var v = lookupEnv(ctx, k);
      return v === undefined ? all : v;
    });
  }
  function lookupEnv(ctx, k) {
    var keys = Object.keys(ctx.env), lk = k.toLowerCase();
    for (var i = 0; i < keys.length; i++) if (keys[i].toLowerCase() === lk) return ctx.env[keys[i]];
    return undefined;
  }
  function expandDollarEnv(ctx, s) {
    if (typeof s !== "string") return s;
    /* $env:NAME, and the leftover ":NAME" if the engine already ate the $env */
    return s.replace(/\$env:([A-Za-z_][A-Za-z0-9_()]*)/gi, function (all, k) {
      var v = lookupEnv(ctx, k);
      return v === undefined ? "" : v;
    }).replace(/^:([A-Za-z_][A-Za-z0-9_]*)$/, function (all, k) {
      var v = lookupEnv(ctx, k);
      return v === undefined ? all : v;
    });
  }

  /* ---------- dates ---------- */
  function dmy(ms) {
    var d = new Date(ms || Date.now());
    return two(d.getDate()) + "/" + two(d.getMonth() + 1) + "/" + d.getFullYear();
  }
  function hm(ms) { var d = new Date(ms || Date.now()); return two(d.getHours()) + ":" + two(d.getMinutes()); }
  function psDate(ms) { return dmy(ms) + "     " + hm(ms); }
  function comma(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }

  /* ---------- filesystem ---------- */
  function day(n) { return Date.now() - n * 86400000 - ((n * 2971) % 1409) * 60000; }
  function winFs() {
    var t = {};
    function d(p, mt) { t[p] = { type: "dir", owner: "sayer", mode: 493, mtime: mt || day(40) }; }
    function f(p, c, mt) { t[p] = { type: "file", content: c === undefined ? "" : c, owner: "sayer", mode: 420, mtime: mt || day(12) }; }

    d("/", day(400)); d("/c", day(400)); d("/d", day(120));
    d("/c/Windows", day(30)); d("/c/Windows/System32", day(30)); d("/c/Windows/SysWOW64", day(30));
    d("/c/Windows/Temp"); d("/c/Windows/Fonts"); d("/c/Windows/Boot"); d("/c/Windows/INF");
    d("/c/Program Files", day(22)); d("/c/Program Files (x86)", day(22)); d("/c/ProgramData", day(22));
    d("/c/Users", day(200)); d("/c/Users/Public"); d("/c/Users/Default"); d("/c/PerfLogs", day(200));
    d("/c/Recovery", day(200)); d("/c/Windows/System32/drivers"); d("/c/Windows/System32/config");
    d("/c/Windows/System32/WindowsPowerShell"); d("/c/Windows/System32/WindowsPowerShell/v1.0");

    ["Microsoft", "Windows Defender", "Windows NT", "Common Files", "Git", "PowerShell", "Internet Explorer",
      "WindowsApps", "Google", "Mozilla Firefox", "7-Zip", "NVIDIA Corporation"].forEach(function (n) { d("/c/Program Files/" + n); });
    ["Microsoft", "Common Files", "Windows Defender", "Notepad++", "Steam"].forEach(function (n) { d("/c/Program Files (x86)/" + n); });

    var SYS32 = ["cmd.exe", "conhost.exe", "notepad.exe", "calc.exe", "regedit.exe", "taskmgr.exe",
      "ipconfig.exe", "ping.exe", "tasklist.exe", "taskkill.exe", "systeminfo.exe", "chkdsk.exe",
      "sfc.exe", "attrib.exe", "where.exe", "xcopy.exe", "robocopy.exe", "shutdown.exe", "reg.exe",
      "findstr.exe", "find.exe", "more.exe", "sort.exe", "tree.com", "diskpart.exe", "net.exe",
      "netstat.exe", "nslookup.exe", "sc.exe", "schtasks.exe", "whoami.exe", "hostname.exe",
      "kernel32.dll", "ntdll.dll", "user32.dll", "shell32.dll", "advapi32.dll", "drivers", "config"];
    SYS32.forEach(function (n) { if (n !== "drivers" && n !== "config") f("/c/Windows/System32/" + n, "MZ\u0090\u0000[binary]\n", day(30)); });
    f("/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe", "MZ\u0090\u0000[binary]\n", day(30));
    f("/c/Windows/System32/drivers/etc", "");
    delete t["/c/Windows/System32/drivers/etc"];
    d("/c/Windows/System32/drivers/etc");
    f("/c/Windows/System32/drivers/etc/hosts",
      "# Copyright (c) 1993-2009 Microsoft Corp.\r\n#\r\n# This is a sample HOSTS file used by Microsoft TCP/IP for Windows.\r\n#\r\n" +
      "#\t127.0.0.1       localhost\r\n#\t::1             localhost\r\n", day(200));
    f("/c/Windows/win.ini", "; for 16-bit app support\r\n[fonts]\r\n[extensions]\r\n[mci extensions]\r\n[files]\r\n[Mail]\r\nMAPI=1\r\n", day(200));
    f("/c/Windows/explorer.exe", "MZ\u0090\u0000[binary]\n", day(30));
    f("/c/Windows/notepad.exe", "MZ\u0090\u0000[binary]\n", day(30));

    var H = "/c/Users/sayer";
    d(H, day(1));
    ["Desktop", "Documents", "Downloads", "Music", "Pictures", "Videos", "Favorites", "Links", "Contacts", "Searches"]
      .forEach(function (n) { d(H + "/" + n, day(3)); });
    d(H + "/AppData", day(30)); d(H + "/AppData/Local", day(2)); d(H + "/AppData/Roaming", day(2));
    d(H + "/AppData/LocalLow", day(30)); d(H + "/AppData/Local/Temp", day(0));
    d(H + "/AppData/Local/Microsoft"); d(H + "/AppData/Roaming/Microsoft");
    d(H + "/source"); d(H + "/source/repos", day(4));
    f(H + "/Documents/notes.txt", "BSD and GNU are not the same thing.\r\nPowerShell pipes objects, cmd pipes text.\r\nBackslashes everywhere.\r\n", day(2));
    f(H + "/Documents/budget.csv", "month,in,out\r\n2026-05,4210.00,3188.42\r\n2026-06,4210.00,2974.10\r\n2026-07,4380.00,3502.77\r\n", day(6));
    f(H + "/Documents/todo.txt", "book the MOT\r\nrenew domain\r\nfix the kitchen tap\r\nreply to the accountant\r\n", day(1));
    f(H + "/Desktop/shortcut.lnk", "[binary]\n", day(9));
    f(H + "/Desktop/scratch.txt", "one\r\ntwo\r\nthree\r\ntwo\r\n", day(0));
    f(H + "/Downloads/vcredist_x64.exe", "MZ\u0090\u0000[binary]\n", day(19));
    f(H + "/Downloads/invoice-2026-07.pdf", "%PDF-1.7\n[binary]\n", day(21));
    f(H + "/ntuser.dat", "regf[binary]\n", day(0));
    f(H + "/AppData/Local/Temp/tmp1a2b.tmp", "", day(0));

    d("/d/Backup", day(7)); d("/d/Media", day(60)); d("/d/Media/Films"); d("/d/Media/Music");
    f("/d/Backup/notes-2026-08-01.txt", "older copy of the notes\r\n", day(7));
    f("/d/readme.txt", "D: is the spinning disk. C: is the NVMe.\r\n", day(60));
    return t;
  }

  /* ---------- process and service tables ---------- */
  var PROCS = [
    { n: "System Idle Process", pid: 0, mem: 8, cpu: 0, h: 0, npm: 0, pm: 60, ws: 8, si: 0 },
    { n: "System", pid: 4, mem: 2148, cpu: 0, h: 3821, npm: 0, pm: 196, ws: 2148, si: 0 },
    { n: "Registry", pid: 148, mem: 32196, cpu: 0.14, h: 0, npm: 0, pm: 22884, ws: 32196, si: 0 },
    { n: "smss", pid: 592, mem: 1104, cpu: 0.03, h: 54, npm: 3, pm: 344, ws: 1104, si: 0 },
    { n: "csrss", pid: 892, mem: 5312, cpu: 1.92, h: 743, npm: 12, pm: 1892, ws: 5312, si: 0 },
    { n: "wininit", pid: 968, mem: 6104, cpu: 0.09, h: 158, npm: 8, pm: 1428, ws: 6104, si: 0 },
    { n: "services", pid: 1032, mem: 9820, cpu: 3.41, h: 412, npm: 14, pm: 6104, ws: 9820, si: 0 },
    { n: "lsass", pid: 1064, mem: 22384, cpu: 6.77, h: 1985, npm: 27, pm: 12844, ws: 22384, si: 0 },
    { n: "svchost", pid: 1288, mem: 18452, cpu: 4.11, h: 812, npm: 21, pm: 9204, ws: 18452, si: 0 },
    { n: "explorer", pid: 4128, mem: 128744, cpu: 42.19, h: 3184, npm: 96, pm: 141288, ws: 128744, si: 1 },
    { n: "dwm", pid: 1544, mem: 96420, cpu: 88.53, h: 1428, npm: 41, pm: 108224, ws: 96420, si: 1 },
    { n: "SearchHost", pid: 6820, mem: 142008, cpu: 12.06, h: 1901, npm: 88, pm: 156420, ws: 142008, si: 1 },
    { n: "msedge", pid: 7412, mem: 384220, cpu: 121.44, h: 1284, npm: 104, pm: 402884, ws: 384220, si: 1 },
    { n: "Code", pid: 8104, mem: 298140, cpu: 74.28, h: 998, npm: 92, pm: 312440, ws: 298140, si: 1 },
    { n: "Teams", pid: 8920, mem: 214880, cpu: 31.62, h: 812, npm: 78, pm: 228104, ws: 214880, si: 1 },
    { n: "powershell", pid: 9344, mem: 78244, cpu: 2.84, h: 604, npm: 44, pm: 86120, ws: 78244, si: 1 },
    { n: "cmd", pid: 9412, mem: 4128, cpu: 0.05, h: 88, npm: 5, pm: 2884, ws: 4128, si: 1 },
    { n: "notepad", pid: 9880, mem: 21440, cpu: 0.42, h: 244, npm: 18, pm: 24108, ws: 21440, si: 1 }
  ];
  var SERVICES = [
    ["Running", "AudioEndpointBuilder", "Windows Audio Endpoint Builder"],
    ["Running", "Audiosrv", "Windows Audio"],
    ["Stopped", "AJRouter", "AllJoyn Router Service"],
    ["Stopped", "ALG", "Application Layer Gateway Service"],
    ["Running", "BFE", "Base Filtering Engine"],
    ["Running", "BITS", "Background Intelligent Transfer Service"],
    ["Running", "CryptSvc", "Cryptographic Services"],
    ["Running", "Dhcp", "DHCP Client"],
    ["Running", "Dnscache", "DNS Client"],
    ["Running", "EventLog", "Windows Event Log"],
    ["Stopped", "Fax", "Fax"],
    ["Running", "LanmanWorkstation", "Workstation"],
    ["Running", "mpssvc", "Windows Defender Firewall"],
    ["Running", "nsi", "Network Store Interface Service"],
    ["Running", "Power", "Power"],
    ["Stopped", "RemoteRegistry", "Remote Registry"],
    ["Running", "Schedule", "Task Scheduler"],
    ["Running", "Spooler", "Print Spooler"],
    ["Running", "Themes", "Themes"],
    ["Running", "WSearch", "Windows Search"],
    ["Running", "wuauserv", "Windows Update"]
  ];
  var WINGET = [
    ["Git", "Git.Git", "2.45.2", "winget"],
    ["Microsoft Visual Studio Code", "Microsoft.VisualStudioCode", "1.92.0", "winget"],
    ["7-Zip", "7zip.7zip", "24.07", "winget"],
    ["Google Chrome", "Google.Chrome", "127.0.6533.89", "winget"],
    ["Mozilla Firefox", "Mozilla.Firefox", "129.0", "winget"],
    ["Notepad++", "Notepad++.Notepad++", "8.6.9", "winget"],
    ["PowerShell", "Microsoft.PowerShell", "7.4.4", "winget"],
    ["Python 3.12", "Python.Python.3.12", "3.12.4", "winget"],
    ["Node.js", "OpenJS.NodeJS", "22.5.1", "winget"],
    ["Windows Terminal", "Microsoft.WindowsTerminal", "1.20.11781.0", "winget"],
    ["VLC media player", "VideoLAN.VLC", "3.0.21", "winget"],
    ["Steam", "Valve.Steam", "1723661065", "winget"],
    ["Docker Desktop", "Docker.DockerDesktop", "4.33.0", "winget"],
    ["Sysinternals Suite", "Microsoft.Sysinternals.Suite", "2024.07.30", "winget"]
  ];
  var INSTALLED_IDS = ["Git.Git", "Microsoft.VisualStudioCode", "7zip.7zip", "Google.Chrome",
    "Notepad++.Notepad++", "Microsoft.WindowsTerminal"];
  var REG = {
    "HKEY_LOCAL_MACHINE\\SOFTWARE\\MICROSOFT\\WINDOWS NT\\CURRENTVERSION": [
      ["CurrentBuild", "REG_SZ", "22631"],
      ["CurrentBuildNumber", "REG_SZ", "22631"],
      ["CurrentVersion", "REG_SZ", "6.3"],
      ["DisplayVersion", "REG_SZ", "23H2"],
      ["EditionID", "REG_SZ", "Professional"],
      ["InstallationType", "REG_SZ", "Client"],
      ["ProductName", "REG_SZ", "Windows 10 Pro"],
      ["RegisteredOwner", "REG_SZ", "sayer"],
      ["SystemRoot", "REG_SZ", "C:\\Windows"],
      ["UBR", "REG_DWORD", "0x1049"]
    ],
    "HKEY_LOCAL_MACHINE\\SOFTWARE\\MICROSOFT\\WINDOWS\\CURRENTVERSION": [
      ["CommonFilesDir", "REG_SZ", "C:\\Program Files\\Common Files"],
      ["ProgramFilesDir", "REG_SZ", "C:\\Program Files"],
      ["ProgramW6432Dir", "REG_SZ", "C:\\Program Files"],
      ["DevicePath", "REG_EXPAND_SZ", "%SystemRoot%\\inf"]
    ],
    "HKEY_CURRENT_USER\\ENVIRONMENT": [
      ["Path", "REG_EXPAND_SZ", "%USERPROFILE%\\AppData\\Local\\Microsoft\\WindowsApps"],
      ["TEMP", "REG_EXPAND_SZ", "%USERPROFILE%\\AppData\\Local\\Temp"],
      ["TMP", "REG_EXPAND_SZ", "%USERPROFILE%\\AppData\\Local\\Temp"]
    ]
  };
  var ASSOC = {
    ".txt": "txtfile", ".log": "txtfile", ".ini": "inifile", ".bat": "batfile", ".cmd": "cmdfile",
    ".exe": "exefile", ".com": "comfile", ".dll": "dllfile", ".ps1": "Microsoft.PowerShellScript.1",
    ".csv": "Excel.CSV", ".pdf": "AcroExch.Document.DC", ".zip": "CompressedFolder",
    ".png": "pngfile", ".jpg": "jpegfile", ".html": "htmlfile", ".json": "jsonfile", ".md": "txtfile"
  };

  /* ================= cmd.exe ================= */
  var ERR_FILE = "The system cannot find the file specified.";
  var ERR_PATH = "The system cannot find the path specified.";
  var SERIAL = { C: "9C4D-1A2B", D: "3E7A-BB10" };
  var FREE = { C: 312456789012, D: 1204889194496 };
  var CMD = {};

  function cmdErr(ctx, msg, code) { ctx.err(msg + "\n"); ctx.exit(code === undefined ? 1 : code); }
  /* valued: space separated switch names that take the next argument, e.g. "PID IM" */
  function switches(argv, valued) {
    var sw = {}, args = [], take = " " + String(valued || "").toUpperCase() + " ";
    for (var i = 1; i < argv.length; i++) {
      var a = argv[i];
      if (a.charAt(0) === "/" && a.length > 1) {
        var eq = a.indexOf(":");
        if (eq > 0) { sw[a.slice(1, eq).toUpperCase()] = a.slice(eq + 1); continue; }
        var k = a.slice(1).toUpperCase();
        if (take.indexOf(" " + k + " ") >= 0 && argv[i + 1] !== undefined && argv[i + 1].charAt(0) !== "/") {
          sw[k] = argv[++i];
        } else sw[k] = true;
      } else args.push(a);
    }
    return { sw: sw, a: args };
  }

  CMD.dir = {
    help: "Displays a list of files and subdirectories in a directory.",
    run: function (ctx, argv) {
      var o = switches(argv), target = o.a[0] ? show(o.a[0]) : ".";
      var pat = null, p = toPosix(ctx, target), st = statCI(ctx, target);
      if (!st) {
        var t2 = patTarget(ctx, target);
        if (t2) { p = t2.dir; pat = t2.pat; st = ctx.fs.stat(p); }
        else { cmdErr(ctx, ERR_FILE, 1); return undefined; }
      } else p = resolveCI(ctx, target);
      if (st.type === "file") { pat = baseName(p); p = parentOf(p); }
      /* The engine globs the pattern before dir sees it, so `dir *.txt` arrives as
         one argument per match. They all name files in the same directory. */
      var only = null;
      if (o.a.length > 1 && pat) {
        only = {};
        for (var n = 0; n < o.a.length; n++) {
          var q = resolveCI(ctx, show(o.a[n])), qs = ctx.fs.stat(q);
          if (!qs || parentOf(q) !== p) { only = null; break; }
          only[baseName(q).toLowerCase()] = true;
        }
        if (only) { pat = "*"; }
      }
      var drive = driveOf(p);
      var out = [" Volume in drive " + drive + " is " + DRIVES[drive.toLowerCase()],
        " Volume Serial Number is " + SERIAL[drive], "", " Directory of " + toWin(p), ""];
      var list = ctx.fs.list(p);
      if (only) {
        list = list.filter(function (e) { return only[e.name.toLowerCase()] === true; });
      } else if (pat) {
        var re = new RegExp("^" + pat.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
        list = list.filter(function (e) { return re.test(e.name); });
      }
      if (!o.sw.A || String(o.sw.A).toUpperCase().indexOf("H") < 0)
        list = list.filter(function (e) { return e.name.charAt(0) !== "." && !/^ntuser\./i.test(e.name); });
      if (!list.length && pat) { out.push("File Not Found"); ctx.exit(1); return out.join("\n"); }
      var rows = [];
      if (!pat && p !== "/" + drive.toLowerCase()) {
        rows.push({ name: ".", type: "dir", mtime: st.mtime, size: 0 });
        rows.push({ name: "..", type: "dir", mtime: st.mtime, size: 0 });
      }
      rows = rows.concat(list.slice().sort(function (a, b) {
        if (o.sw.OD) return (a.mtime || 0) - (b.mtime || 0);
        return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
      }));
      if (o.sw.B) return rows.filter(function (r) { return r.name !== "." && r.name !== ".."; })
        .map(function (r) { return r.name; }).join("\n");
      var files = 0, dirs = 0, bytes = 0;
      rows.forEach(function (r) {
        if (r.type === "dir") { dirs++; out.push(dmy(r.mtime) + "  " + hm(r.mtime) + rpad("    <DIR>", 19) + r.name); }
        else { files++; bytes += r.size || 0; out.push(dmy(r.mtime) + "  " + hm(r.mtime) + lpad(comma(r.size || 0), 18) + " " + r.name); }
      });
      out.push(lpad(files, 16) + " File(s) " + lpad(comma(bytes), 14) + " bytes");
      out.push(lpad(dirs, 16) + " Dir(s)  " + lpad(comma(FREE[drive] || 0), 14) + " bytes free");
      return out.join("\n");
    }
  };
  CMD.cd = {
    help: "Displays the name of or changes the current directory.",
    run: function (ctx, argv) {
      var a = argv.slice(1).filter(function (x) { return x.charAt(0) !== "/"; });
      if (!a.length) return toWin(ctx.cwd);
      var t = show(a.join(" "));
      if (/^[A-Za-z]:$/.test(t)) {
        var dl = t.charAt(0).toLowerCase();
        if (!DRIVES[dl]) { cmdErr(ctx, "The system cannot find the drive specified.", 1); return undefined; }
        if (dl !== driveOf(ctx.cwd).toLowerCase()) { ctx.chdir("/" + dl); return undefined; }
        return toWin(ctx.cwd);
      }
      var p = resolveCI(ctx, t), st = ctx.fs.stat(p);
      if (!st || st.type !== "dir") { cmdErr(ctx, ERR_PATH, 1); return undefined; }
      ctx.chdir(p);
      ctx.env.CD = toWin(ctx.cwd);
      return undefined;
    }
  };
  CMD.chdir = CMD.cd;
  /* typing a bare drive letter switches drive, and each drive keeps its own cwd */
  Object.keys(DRIVES).forEach(function (dl) {
    CMD[dl + ":"] = {
      help: "Changes the current drive to " + dl.toUpperCase() + ":.",
      run: function (ctx) {
        var cur = driveOf(ctx.cwd).toLowerCase();
        S.driveCwd = S.driveCwd || {};
        S.driveCwd[cur] = ctx.cwd;
        ctx.chdir(S.driveCwd[dl] && ctx.fs.exists(S.driveCwd[dl]) ? S.driveCwd[dl] : "/" + dl);
        return undefined;
      }
    };
  });
  CMD.type = {
    help: "Displays the contents of a text file.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (!o.a.length) { cmdErr(ctx, "The syntax of the command is incorrect.", 1); return undefined; }
      var out = [];
      o.a.forEach(function (a) {
        var p = resolveCI(ctx, show(a)), st = ctx.fs.stat(p);
        if (!st) { cmdErr(ctx, ERR_FILE, 1); return; }
        if (st.type === "dir") { cmdErr(ctx, "Access is denied.", 1); return; }
        if (o.a.length > 1) out.push(show(a));
        out.push(ctx.fs.read(p).replace(/\r\n/g, "\n").replace(/\n$/, ""));
      });
      return out.join("\n");
    }
  };
  CMD.copy = {
    help: "Copies one or more files to another location.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (o.a.length < 1) { cmdErr(ctx, "The syntax of the command is incorrect.", 1); return undefined; }
      var src = resolveCI(ctx, show(o.a[0])), st = ctx.fs.stat(src);
      if (!st) { cmdErr(ctx, ERR_FILE, 1); return undefined; }
      var dstArg = o.a[1] || ".", dst = resolveCI(ctx, show(dstArg)), dstat = ctx.fs.stat(dst);
      if (dstat && dstat.type === "dir") dst = dst + "/" + baseName(src);
      else if (!ctx.fs.exists(parentOf(dst))) { cmdErr(ctx, ERR_PATH, 1); return undefined; }
      if (src === dst) { cmdErr(ctx, "The file cannot be copied onto itself.", 1); ctx.err("        0 file(s) copied.\n"); return undefined; }
      ctx.fs.cp(src, dst, { recursive: true });
      return "        1 file(s) copied.";
    }
  };
  CMD.move = {
    help: "Moves files and renames files and directories.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (o.a.length < 2) { cmdErr(ctx, "The syntax of the command is incorrect.", 1); return undefined; }
      var src = resolveCI(ctx, show(o.a[0]));
      if (!ctx.fs.exists(src)) { cmdErr(ctx, ERR_FILE, 1); return undefined; }
      var dst = toPosix(ctx, show(o.a[1])), dstat = ctx.fs.stat(resolveCI(ctx, show(o.a[1])));
      if (dstat && dstat.type === "dir") dst = resolveCI(ctx, show(o.a[1]));
      ctx.fs.mv(src, dst);
      return "        1 file(s) moved.";
    }
  };
  CMD.ren = {
    help: "Renames a file or files.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (o.a.length < 2) { cmdErr(ctx, "The syntax of the command is incorrect.", 1); return undefined; }
      var src = resolveCI(ctx, show(o.a[0]));
      if (!ctx.fs.exists(src)) { cmdErr(ctx, ERR_FILE, 1); return undefined; }
      ctx.fs.mv(src, parentOf(src) + "/" + baseName(show(o.a[1])));
      return undefined;
    }
  };
  CMD.rename = CMD.ren;
  CMD.del = {
    help: "Deletes one or more files.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (!o.a.length) { cmdErr(ctx, "The syntax of the command is incorrect.", 1); return undefined; }
      o.a.forEach(function (a) {
        var w = show(a), p = resolveCI(ctx, w), st = ctx.fs.stat(p);
        if (/[*?]/.test(baseName(w))) {
          var t3 = patTarget(ctx, w);
          if (!t3) { cmdErr(ctx, ERR_PATH, 1); return; }
          var dirp = t3.dir;
          var re = wildRe2(t3.pat);
          var hit = ctx.fs.list(dirp).filter(function (e) { return e.type === "file" && re.test(e.name); });
          if (!hit.length) { cmdErr(ctx, "Could Not Find " + toWin(p), 1); return; }
          hit.forEach(function (e) { ctx.fs.rm(dirp + "/" + e.name, {}); });
          return;
        }
        if (!st) { cmdErr(ctx, "Could Not Find " + toWin(p), 1); return; }
        if (st.type === "dir") { cmdErr(ctx, "Access is denied.", 1); return; }
        ctx.fs.rm(p, {});
      });
      return undefined;
    }
  };
  CMD.erase = CMD.del;
  CMD.md = {
    help: "Creates a directory.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (!o.a.length) { cmdErr(ctx, "The syntax of the command is incorrect.", 1); return undefined; }
      o.a.forEach(function (a) {
        var w = show(a), p = toPosix(ctx, w);
        if (existsCI(ctx, w)) { cmdErr(ctx, "A subdirectory or file " + a + " already exists.", 1); return; }
        try { ctx.fs.mkdir(p, { parents: true }); }
        catch (e) { cmdErr(ctx, ERR_PATH, 1); }
      });
      return undefined;
    }
  };
  CMD.mkdir = CMD.md;
  CMD.rd = {
    help: "Removes a directory.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (!o.a.length) { cmdErr(ctx, "The syntax of the command is incorrect.", 1); return undefined; }
      o.a.forEach(function (a) {
        var p = resolveCI(ctx, show(a)), st = ctx.fs.stat(p);
        if (!st) { cmdErr(ctx, ERR_PATH, 1); return; }
        if (st.type !== "dir") { cmdErr(ctx, "The directory name is invalid.", 1); return; }
        if (ctx.fs.list(p).length && !o.sw.S) { cmdErr(ctx, "The directory is not empty.", 1); return; }
        ctx.fs.rm(p, { recursive: !!o.sw.S });
      });
      return undefined;
    }
  };
  CMD.rmdir = CMD.rd;
  /* CLS only touches a console. Redirected, it has nothing to clear. */
  CMD.cls = { help: "Clears the screen.", run: function (ctx) { if (tty(ctx) && ctx.term && ctx.term.clear) ctx.term.clear(); return undefined; } };
  CMD.echo = {
    help: "Displays messages, or turns command echoing on or off.",
    run: function (ctx, argv) {
      if (argv.length < 2) return "ECHO is on.";
      var joined = argv.slice(1).join(" ");
      if (/^(on|off)$/i.test(joined)) return undefined;
      if (joined === ".") return "";
      return expandPercent(ctx, joined);
    }
  };
  CMD.set = {
    help: "Displays, sets, or removes cmd.exe environment variables.",
    run: function (ctx, argv) {
      var rest = argv.slice(1).join(" ");
      if (!rest) {
        return Object.keys(ctx.env).filter(function (k) { return !/^(env|_|PSVersionTable)$/.test(k); }).sort(function (a, b) {
          return a.toLowerCase() < b.toLowerCase() ? -1 : 1;
        }).map(function (k) { return k + "=" + ctx.env[k]; }).join("\n");
      }
      var eq = rest.indexOf("=");
      if (eq < 0) {
        var pre = rest.toLowerCase();
        var hit = Object.keys(ctx.env).filter(function (k) { return k.toLowerCase().indexOf(pre) === 0; });
        if (!hit.length) { cmdErr(ctx, "Environment variable " + rest + " not defined", 1); return undefined; }
        return hit.sort().map(function (k) { return k + "=" + ctx.env[k]; }).join("\n");
      }
      var name = rest.slice(0, eq), val = rest.slice(eq + 1);
      var exist = Object.keys(ctx.env).filter(function (k) { return k.toLowerCase() === name.toLowerCase(); })[0];
      if (!val) { if (exist) delete ctx.env[exist]; return undefined; }
      ctx.env[exist || name] = expandPercent(ctx, val);
      return undefined;
    }
  };
  CMD.path = {
    help: "Displays or sets a search path for executable files.",
    run: function (ctx, argv) {
      if (argv.length < 2) return "PATH=" + (ctx.env.Path || ctx.env.PATH || "");
      ctx.env.Path = expandPercent(ctx, argv.slice(1).join(" "));
      return undefined;
    }
  };
  CMD.ver = { help: "Displays the Windows version.", run: function () { return "\nMicrosoft Windows [Version " + WINVER + "]"; } };
  CMD.vol = {
    help: "Displays a disk volume label and serial number.",
    run: function (ctx, argv) {
      var d = (argv[1] || driveOf(ctx.cwd) + ":").replace(/[:\\]/g, "").toUpperCase();
      if (!DRIVES[d.toLowerCase()]) { cmdErr(ctx, "The system cannot find the drive specified.", 1); return undefined; }
      return " Volume in drive " + d + " is " + DRIVES[d.toLowerCase()] + "\n Volume Serial Number is " + SERIAL[d];
    }
  };
  CMD.title = { help: "Sets the window title for the command prompt window.", run: function () { return undefined; } };
  CMD.pause = {
    help: "Suspends processing of a batch program.",
    run: function (ctx) {
      /* PAUSE reads a key from the console. In a pipe there is no key to wait for,
         so it prints its line and moves on. */
      if (tty(ctx) && ctx.term && ctx.term.ask) return Promise.resolve(ctx.term.ask("Press any key to continue . . . ")).then(function () { return undefined; });
      return "Press any key to continue . . .";
    }
  };
  CMD.rem = { help: "Records comments in a batch file.", run: function () { return undefined; } };
  CMD.color = { help: "Sets the default console foreground and background colours.", run: function () { return undefined; } };
  CMD.prompt = { help: "Changes the cmd.exe command prompt.", run: function () { return undefined; } };
  CMD.tree = {
    help: "Graphically displays the folder structure of a drive or path.",
    run: function (ctx, argv) {
      var o = switches(argv), start = resolveCI(ctx, show(o.a[0] || "."));
      if (!ctx.fs.exists(start)) { cmdErr(ctx, "Invalid path - " + show(o.a[0]), 1); return undefined; }
      var drive = driveOf(start);
      var out = ["Folder PATH listing for volume " + DRIVES[drive.toLowerCase()],
        "Volume serial number is " + SERIAL[drive], toWin(start)];
      (function rec(p, pre) {
        var kids = ctx.fs.list(p).filter(function (k) { return o.sw.F || k.type === "dir"; });
        kids.sort(function (a, b) { return (a.type === b.type ? (a.name < b.name ? -1 : 1) : a.type === "dir" ? -1 : 1); });
        kids.forEach(function (k, i) {
          var last = i === kids.length - 1;
          out.push(pre + (last ? "└───" : "├───") + k.name);
          if (k.type === "dir") rec(p === "/" ? "/" + k.name : p + "/" + k.name, pre + (last ? "    " : "│   "));
        });
      })(start, "");
      if (out.length === 3) out.push("No subfolders exist");
      return out.join("\n");
    }
  };
  CMD.findstr = {
    help: "Searches for strings in files.",
    run: function (ctx, argv, stdin) {
      var o = switches(argv);
      if (!o.a.length) { cmdErr(ctx, "FINDSTR: Bad command line", 2); return undefined; }
      var pat = o.a.shift().replace(/^"|"$/g, "");
      var flags = o.sw.I ? "i" : "";
      var re;
      try { re = new RegExp(o.sw.C || o.sw.L ? pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : pat, flags); }
      catch (e) { cmdErr(ctx, "FINDSTR: Bad command line", 2); return undefined; }
      var out = [], hit = false;
      if (!o.a.length) {
        (stdin || "").replace(/\r/g, "").replace(/\n$/, "").split("\n").forEach(function (l, i) {
          if (re.test(l) !== !!o.sw.V) { out.push((o.sw.N ? (i + 1) + ":" : "") + l); hit = true; }
        });
      } else o.a.forEach(function (a) {
        var p = resolveCI(ctx, show(a));
        if (!ctx.fs.exists(p)) { ctx.err("FINDSTR: Cannot open " + show(a) + "\n"); return; }
        var many = o.a.length > 1;
        ctx.fs.read(p).replace(/\r/g, "").replace(/\n$/, "").split("\n").forEach(function (l, i) {
          if (re.test(l) !== !!o.sw.V) { out.push((many ? show(a) + ":" : "") + (o.sw.N ? (i + 1) + ":" : "") + l); hit = true; }
        });
      });
      if (!hit) ctx.exit(1);
      return out.join("\n");
    }
  };
  CMD.find = {
    help: "Searches for a text string in a file or files.",
    run: function (ctx, argv, stdin) {
      var o = switches(argv);
      if (!o.a.length) { cmdErr(ctx, "FIND: Parameter format not correct", 2); return undefined; }
      var needle = o.a.shift().replace(/^"|"$/g, ""), out = [];
      function scan(text, label) {
        var lines = text.replace(/\r/g, "").replace(/\n$/, "").split("\n"), keep = [];
        lines.forEach(function (l, i) {
          var m = o.sw.I ? l.toLowerCase().indexOf(needle.toLowerCase()) >= 0 : l.indexOf(needle) >= 0;
          if (m !== !!o.sw.V) keep.push(o.sw.N ? "[" + (i + 1) + "]" + l : l);
        });
        if (label) out.push("", "---------- " + label.toUpperCase());
        if (o.sw.C) out.push((label ? "---------- " + label.toUpperCase() + ": " : "") + keep.length);
        else out.push.apply(out, keep);
      }
      if (!o.a.length) scan(stdin || "", null);
      else o.a.forEach(function (a) {
        var p = resolveCI(ctx, show(a));
        if (!ctx.fs.exists(p)) { ctx.err("File not found - " + show(a) + "\n"); ctx.exit(1); return; }
        scan(ctx.fs.read(p), show(a));
      });
      return out.join("\n");
    }
  };
  CMD.more = {
    help: "Displays output one screen at a time.",
    run: function (ctx, argv, stdin) {
      var o = switches(argv);
      if (!o.a.length) return stdin || "";
      var p = resolveCI(ctx, show(o.a[0]));
      if (!ctx.fs.exists(p)) { cmdErr(ctx, ERR_FILE, 1); return undefined; }
      return ctx.fs.read(p).replace(/\r\n/g, "\n");
    }
  };
  CMD.sort = {
    help: "Sorts input.",
    run: function (ctx, argv, stdin) {
      var o = switches(argv);
      var text = o.a.length ? ctx.fs.read(resolveCI(ctx, show(o.a[0]))) : (stdin || "");
      var L = text.replace(/\r/g, "").replace(/\n$/, "").split("\n");
      L.sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0; });
      if (o.sw.R) L.reverse();
      return L.join("\n");
    }
  };

  /* ========== console programs, reachable from both shells ========== */
  var EXE = {};
  EXE.tasklist = {
    help: "Displays all currently running tasks.",
    run: function (ctx, argv) {
      var o = switches(argv, "FI FO NH");
      if (String(o.sw.FO).toUpperCase() === "CSV") {
        return ['"Image Name","PID","Session Name","Session#","Mem Usage"'].concat(PROCS.map(function (p) {
          return '"' + p.n + '.exe","' + p.pid + '","' + (p.si ? "Console" : "Services") + '","' + p.si + '","' + comma(p.mem) + ' K"';
        })).join("\n");
      }
      var head = ["Image Name                     PID Session Name        Session#    Mem Usage",
        "========================= ======== ================ =========== ============"];
      return head.concat(PROCS.map(function (p) {
        return rpad(p.n === "System Idle Process" || p.n === "System" || p.n === "Registry" ? p.n : p.n + ".exe", 25) +
          lpad(p.pid, 9) + " " + rpad(p.si ? "Console" : "Services", 16) + lpad(p.si, 12) + lpad(comma(p.mem) + " K", 13);
      })).join("\n");
    }
  };
  EXE.taskkill = {
    help: "Terminates tasks by process id or image name.",
    run: function (ctx, argv) {
      var o = switches(argv, "PID IM FI FO");
      if (!o.sw.PID && !o.sw.IM) {
        ctx.err("ERROR: Invalid syntax. '/PID' or '/IM' required.\nType \"TASKKILL /?\" for usage.\n");
        ctx.exit(1); return undefined;
      }
      if (o.sw.PID) {
        var pid = parseInt(o.sw.PID, 10), i = -1;
        PROCS.forEach(function (p, k) { if (p.pid === pid) i = k; });
        if (i < 0) { ctx.err('ERROR: The process "' + o.sw.PID + '" not found.\n'); ctx.exit(128); return undefined; }
        if (PROCS[i].si === 0 && !o.sw.F) {
          ctx.err('ERROR: The process with PID ' + pid + ' could not be terminated.\nReason: Access is denied.\n');
          ctx.exit(1); return undefined;
        }
        PROCS.splice(i, 1);
        return "SUCCESS: The process with PID " + pid + " has been terminated.";
      }
      var im = String(o.sw.IM).replace(/\.exe$/i, "").toLowerCase(), hit = [];
      for (var k = PROCS.length - 1; k >= 0; k--) if (PROCS[k].n.toLowerCase() === im) { hit.push(PROCS[k].pid); PROCS.splice(k, 1); }
      if (!hit.length) { ctx.err('ERROR: The process "' + o.sw.IM + '" not found.\n'); ctx.exit(128); return undefined; }
      return hit.reverse().map(function (p) {
        return 'SUCCESS: Sent termination signal to the process "' + o.sw.IM + '" with PID ' + p + ".";
      }).join("\n");
    }
  };
  EXE.ipconfig = {
    help: "Displays IP configuration.",
    run: function (ctx, argv) {
      var o = switches(argv);
      var head = ["", "Windows IP Configuration", ""];
      if (!o.sw.ALL) {
        return head.concat([
          "", "Ethernet adapter Ethernet:", "",
          "   Media State . . . . . . . . . . . : Media disconnected",
          "   Connection-specific DNS Suffix  . : ",
          "", "Wireless LAN adapter Wi-Fi:", "",
          "   Connection-specific DNS Suffix  . : home",
          "   Link-local IPv6 Address . . . . . : fe80::a41c:8d2f:1b7e:44c1%14",
          "   IPv4 Address. . . . . . . . . . . : 192.168.1.42",
          "   Subnet Mask . . . . . . . . . . . : 255.255.255.0",
          "   Default Gateway . . . . . . . . . : 192.168.1.1", ""]).join("\n");
      }
      return head.concat([
        "   Host Name . . . . . . . . . . . . : " + PCNAME.toLowerCase(),
        "   Primary Dns Suffix  . . . . . . . : ",
        "   Node Type . . . . . . . . . . . . : Hybrid",
        "   IP Routing Enabled. . . . . . . . : No",
        "   WINS Proxy Enabled. . . . . . . . : No",
        "   DNS Suffix Search List. . . . . . : home",
        "", "Ethernet adapter Ethernet:", "",
        "   Media State . . . . . . . . . . . : Media disconnected",
        "   Connection-specific DNS Suffix  . : ",
        "   Description . . . . . . . . . . . : Realtek PCIe GbE Family Controller",
        "   Physical Address. . . . . . . . . : 2C-F0-5D-11-A4-9B",
        "   DHCP Enabled. . . . . . . . . . . : Yes",
        "   Autoconfiguration Enabled . . . . : Yes",
        "", "Wireless LAN adapter Wi-Fi:", "",
        "   Connection-specific DNS Suffix  . : home",
        "   Description . . . . . . . . . . . : Intel(R) Wi-Fi 6E AX211 160MHz",
        "   Physical Address. . . . . . . . . : 9C-7B-EF-3A-08-12",
        "   DHCP Enabled. . . . . . . . . . . : Yes",
        "   Autoconfiguration Enabled . . . . : Yes",
        "   Link-local IPv6 Address . . . . . : fe80::a41c:8d2f:1b7e:44c1%14(Preferred)",
        "   IPv4 Address. . . . . . . . . . . : 192.168.1.42(Preferred)",
        "   Subnet Mask . . . . . . . . . . . : 255.255.255.0",
        "   Lease Obtained. . . . . . . . . . : " + DAYS[new Date().getDay()] + ", " +
          dmy(Date.now() - 7200000).replace(/\//g, " ") + " " + hm(Date.now() - 7200000) + ":11",
        "   Lease Expires . . . . . . . . . . : " + DAYS[(new Date().getDay() + 1) % 7] + ", " +
          dmy(Date.now() + 79200000).replace(/\//g, " ") + " " + hm(Date.now() + 79200000) + ":11",
        "   Default Gateway . . . . . . . . . : 192.168.1.1",
        "   DHCP Server . . . . . . . . . . . : 192.168.1.1",
        "   DHCPv6 IAID . . . . . . . . . . . : 108924399",
        "   DHCPv6 Client DUID. . . . . . . . : 00-01-00-01-2C-4F-1A-88-9C-7B-EF-3A-08-12",
        "   DNS Servers . . . . . . . . . . . : 192.168.1.1",
        "                                       1.1.1.1",
        "   NetBIOS over Tcpip. . . . . . . . : Enabled", ""]).join("\n");
    }
  };
  function upWin() {
    var mins = Math.floor((Date.now() - S.boot) / 60000);
    var d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
    return d + " Days, " + h + " Hours, " + m + " Minutes, 12 Seconds";
  }
  EXE.systeminfo = {
    help: "Displays operating system configuration information.",
    run: function (ctx) {
      var d = new Date(S.boot);
      var boot = two(d.getDate()) + "/" + two(d.getMonth() + 1) + "/" + d.getFullYear() + ", " +
        two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds());
      return [
        "Host Name:                 " + PCNAME,
        "OS Name:                   Microsoft Windows 11 Pro",
        "OS Version:                " + WINVER + " N/A Build " + BUILD.split(".")[0],
        "OS Manufacturer:           Microsoft Corporation",
        "OS Configuration:          Standalone Workstation",
        "OS Build Type:             Multiprocessor Free",
        "Registered Owner:          sayer",
        "Registered Organization:   N/A",
        "Product ID:                00330-80000-00000-AA614",
        "Original Install Date:     14/03/2024, 09:12:41",
        "System Boot Time:          " + boot,
        "System Manufacturer:       LENOVO",
        "System Model:              21F6CTO1WW",
        "System Type:               x64-based PC",
        "Processor(s):              1 Processor(s) Installed.",
        "                           [01]: Intel64 Family 6 Model 186 Stepping 3 GenuineIntel ~2100 Mhz",
        "BIOS Version:              LENOVO N3XET82W (1.52 ), 22/05/2024",
        "Windows Directory:         C:\\Windows",
        "System Directory:          C:\\Windows\\system32",
        "Boot Device:               \\Device\\HarddiskVolume1",
        "System Locale:             en-gb;English (United Kingdom)",
        "Input Locale:              en-gb;English (United Kingdom)",
        "Time Zone:                 (UTC+00:00) Dublin, Edinburgh, Lisbon, London",
        "Total Physical Memory:     32,509 MB",
        "Available Physical Memory: 18,244 MB",
        "Virtual Memory: Max Size:  37,373 MB",
        "Virtual Memory: Available: 21,108 MB",
        "Virtual Memory: In Use:    16,265 MB",
        "Page File Location(s):     C:\\pagefile.sys",
        "Domain:                    WORKGROUP",
        "Logon Server:              \\\\" + PCNAME,
        "Hotfix(s):                 5 Hotfix(s) Installed.",
        "                           [01]: KB5041585",
        "                           [02]: KB5039338",
        "                           [03]: KB5037591",
        "                           [04]: KB5027397",
        "                           [05]: KB5041948",
        "Network Card(s):           2 NIC(s) Installed.",
        "                           [01]: Realtek PCIe GbE Family Controller",
        "                                 Connection Name: Ethernet",
        "                                 Status:          Media disconnected",
        "                           [02]: Intel(R) Wi-Fi 6E AX211 160MHz",
        "                                 Connection Name: Wi-Fi",
        "                                 DHCP Enabled:    Yes",
        "                                 DHCP Server:     192.168.1.1",
        "                                 IP address(es)",
        "                                 [01]: 192.168.1.42",
        "Hyper-V Requirements:      VM Monitor Mode Extensions: Yes",
        "                           Virtualization Enabled In Firmware: Yes",
        "                           Second Level Address Translation: Yes",
        "                           Data Execution Prevention Available: Yes"
      ].join("\n");
    }
  };
  EXE.chkdsk = {
    help: "Checks a disk and displays a status report.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (o.sw.F || o.sw.R) {
        ctx.err("Cannot lock current drive.\n\nWindows cannot run disk checking on this volume because it is write protected.\n");
        ctx.exit(1); return undefined;
      }
      var drive = (o.a[0] || driveOf(ctx.cwd) + ":").replace(/[:\\]/g, "").toUpperCase();
      ctx.write("The type of the file system is NTFS.\n\nWARNING!  /F parameter not specified.\nRunning CHKDSK in read-only mode.\n\n");
      return new Promise(function (res) {
        setTimeout(function () {
          ctx.write("Stage 1: Examining basic file system structure ...\n  482816 file records processed.\nFile verification completed.\n");
          setTimeout(function () {
            ctx.write("Stage 2: Examining file name linkage ...\n  629448 index entries processed.\nIndex verification completed.\n");
            setTimeout(function () {
              res(["Stage 3: Examining security descriptors ...",
                "Security descriptor verification completed.",
                "  60428 data files processed.", "",
                "Windows has scanned the file system and found no problems.",
                "No further action is required.", "",
                "  487776252 KB total disk space.",
                "  173659016 KB in 380521 files.",
                "     235792 KB in 60429 indexes.",
                "          0 KB in bad sectors.",
                "     820588 KB in use by the system.",
                "      65536 KB occupied by the log file.",
                "  313060856 KB available on disk.", "",
                "       4096 bytes in each allocation unit.",
                "  121944063 total allocation units on disk.",
                "   78265214 allocation units available on disk."].join("\n"));
            }, 700);
          }, 700);
        }, 700);
      });
    }
  };
  EXE.sfc = {
    help: "Scans and verifies the integrity of protected system files.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (!o.sw.SCANNOW && !o.sw.VERIFYONLY) {
        return ["", "Microsoft (R) Windows (R) Resource Checker Version 6.0", "Copyright (C) Microsoft Corporation. All rights reserved.", "",
          "Scans the integrity of all protected system files and repairs files with problems when possible.", "",
          "SFC [/SCANNOW] [/VERIFYONLY] [/SCANFILE=<file>] [/VERIFYFILE=<file>]", "    [/OFFWINDIR=<offline windows directory> /OFFBOOTDIR=<offline boot directory>]", "",
          "/SCANNOW        Scans integrity of all protected system files and repairs files with problems when possible.",
          "/VERIFYONLY     Scans integrity of all protected system files. No repair operation is performed."].join("\n");
      }
      ctx.write("\nBeginning system scan.  This process will take some time.\n\n" +
        "Beginning verification phase of system scan.\n");
      var steps = [0, 14, 32, 58, 79, 100];
      var chain = Promise.resolve();
      steps.forEach(function (pc) {
        chain = chain.then(function () {
          return new Promise(function (r) {
            setTimeout(function () { ctx.write("Verification " + pc + "% complete.\n"); r(); }, 550);
          });
        });
      });
      return chain.then(function () {
        return "\nWindows Resource Protection did not find any integrity violations.";
      });
    }
  };
  EXE.assoc = {
    help: "Displays or modifies file extension associations.",
    run: function (ctx, argv) {
      var a = argv[1];
      if (!a) return Object.keys(ASSOC).sort().map(function (k) { return k + "=" + ASSOC[k]; }).join("\n");
      if (a.indexOf("=") > 0) {
        var ext = a.slice(0, a.indexOf("=")), val = a.slice(a.indexOf("=") + 1);
        if (!val) { delete ASSOC[ext.toLowerCase()]; return undefined; }
        ASSOC[ext.toLowerCase()] = val;
        return ext + "=" + val;
      }
      var k2 = a.toLowerCase();
      if (!ASSOC[k2]) { cmdErr(ctx, "File association not found for extension " + a, 1); return undefined; }
      return a + "=" + ASSOC[k2];
    }
  };
  EXE.attrib = {
    help: "Displays or changes file attributes.",
    run: function (ctx, argv) {
      var o = switches(argv), setters = [], targets = [];
      o.a.forEach(function (a) { if (/^[+-][RASHIrashi]$/.test(a)) setters.push(a); else targets.push(a); });
      if (!targets.length) targets = ["*"];
      var out = [];
      targets.forEach(function (t) {
        var w = show(t), dirp, names;
        if (/[*?]/.test(w) || w === "*") {
          dirp = w === "*" ? ctx.cwd : (ctx.fs.exists(parentOf(toPosix(ctx, w))) ? parentOf(toPosix(ctx, w)) : ctx.cwd);
          var pat = baseName(w) || "*";
          var re = new RegExp("^" + pat.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
          names = ctx.fs.list(dirp).filter(function (e) { return re.test(e.name); }).map(function (e) { return dirp + "/" + e.name; });
        } else {
          var p = resolveCI(ctx, w);
          if (!ctx.fs.exists(p)) { ctx.err("File not found - " + w + "\n"); ctx.exit(1); return; }
          names = [p];
        }
        names.forEach(function (p) {
          var st = ctx.fs.stat(p);
          var flags = (st.type === "file" ? "A" : " ") + "  " + (/ntuser\.dat$/i.test(p) ? "SH" : "  ");
          out.push(rpad(flags, 8) + "   " + toWin(p));
        });
      });
      return out.join("\n");
    }
  };
  EXE.where = {
    help: "Displays the location of files that match a search pattern.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (!o.a.length) { ctx.err("ERROR: The syntax of this command is:\n\nWHERE [/R dir] [/Q] [/F] [/T] pattern...\n"); ctx.exit(2); return undefined; }
      var dirs = ["/c/Windows/System32", "/c/Windows", "/c/Windows/System32/WindowsPowerShell/v1.0", "/c/Program Files/Git"];
      var hits = [];
      o.a.forEach(function (q) {
        var stem = q.replace(/\.[^.]*$/, "").toLowerCase(), any = false;
        dirs.forEach(function (d) {
          var list;
          try { list = ctx.fs.list(d); } catch (e) { return; }
          list.forEach(function (e) {
            var n = e.name.toLowerCase();
            if (n === q.toLowerCase() || n === stem + ".exe" || n === stem + ".com") { hits.push(toWin(d + "/" + e.name)); any = true; }
          });
        });
        if (!any) { ctx.err("INFO: Could not find files for the given pattern(s).\n"); ctx.exit(1); }
      });
      return hits.join("\n");
    }
  };
  EXE.xcopy = {
    help: "Copies files and directory trees.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (o.a.length < 1) { ctx.err("Invalid number of parameters\n"); ctx.exit(4); return undefined; }
      var src = resolveCI(ctx, show(o.a[0]));
      if (!ctx.fs.exists(src)) { ctx.err("File not found - " + show(o.a[0]) + "\n0 File(s) copied\n"); ctx.exit(4); return undefined; }
      var dstW = show(o.a[1] || "."), dst = toPosix(ctx, dstW);
      if (!ctx.fs.exists(dst)) ctx.fs.mkdir(dst, { parents: true });
      var st = ctx.fs.stat(src), files = [];
      if (st.type === "file") files.push(src);
      else {
        (function rec(p) {
          ctx.fs.list(p).forEach(function (e) {
            var kp = p + "/" + e.name;
            if (e.type === "dir") { if (o.sw.S || o.sw.E) rec(kp); }
            else files.push(kp);
          });
        })(src);
      }
      var out = [];
      files.forEach(function (fp) {
        var rel = fp === src ? baseName(fp) : fp.slice(src.length + 1);
        var target = dst + "/" + rel;
        var parent = parentOf(target);
        if (!ctx.fs.exists(parent)) ctx.fs.mkdir(parent, { parents: true });
        ctx.fs.cp(fp, target, { recursive: true });
        out.push(toWin(fp));
      });
      out.push(lpad(files.length, 9) + " File(s) copied");
      return out.join("\n");
    }
  };
  EXE.robocopy = {
    help: "Robust file copy for Windows.",
    run: function (ctx, argv) {
      var o = switches(argv);
      if (o.a.length < 2) {
        return ["-------------------------------------------------------------------------------",
          "   ROBOCOPY     ::     Robust File Copy for Windows",
          "-------------------------------------------------------------------------------", "",
          "  Usage :: ROBOCOPY source destination [file [file]...] [options]", "",
          "             source :: Source Directory (drive:\\path or \\\\server\\share\\path).",
          "        destination :: Destination Dir  (drive:\\path or \\\\server\\share\\path).",
          "               file :: File(s) to copy  (names/wildcards: default is \"*.*\")."].join("\n");
      }
      var srcW = show(o.a[0]), dstW = show(o.a[1]);
      var src = resolveCI(ctx, srcW), dst = toPosix(ctx, dstW);
      var d = new Date();
      var stamp = DAYS[d.getDay()] + " " + MONS[d.getMonth()] + " " + two(d.getDate()) + " " +
        two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) + " " + d.getFullYear();
      var head = ["-------------------------------------------------------------------------------",
        "   ROBOCOPY     ::     Robust File Copy for Windows",
        "-------------------------------------------------------------------------------", "",
        "  Started : " + stamp, "",
        "   Source : " + toWin(src) + "\\", "     Dest : " + toWin(dst) + "\\", "",
        "    Files : " + (o.a[2] || "*.*"), "",
        "  Options : " + (o.a[2] || "*.*") + " /DCOPY:DA /COPY:DAT /R:1000000 /W:30 " +
        Object.keys(o.sw).map(function (k) { return "/" + k; }).join(" "), "",
        "------------------------------------------------------------------------------", ""];
      if (!ctx.fs.exists(src)) {
        return head.concat(["ERROR 2 (0x00000002) Accessing Source Directory " + toWin(src) + "\\",
          "The system cannot find the file specified.", ""]).join("\n");
      }
      if (!ctx.fs.exists(dst)) ctx.fs.mkdir(dst, { parents: true });
      var copied = 0, bytes = 0;
      var body = ["                          " + ctx.fs.list(src).filter(function (e) { return e.type === "dir"; }).length +
        "\t" + toWin(src) + "\\"];
      ctx.fs.list(src).forEach(function (e) {
        if (e.type !== "file") return;
        ctx.fs.cp(src + "/" + e.name, dst + "/" + e.name, { recursive: true });
        copied++; bytes += e.size || 0;
        body.push("\t    New File  \t" + lpad(comma(e.size || 0), 12) + "\t" + e.name);
      });
      var tail = ["", "------------------------------------------------------------------------------", "",
        "               Total    Copied   Skipped  Mismatch    FAILED    Extras",
        "    Dirs :         1         0         1         0         0         0",
        "   Files :" + lpad(copied, 10) + lpad(copied, 10) + "         0         0         0         0",
        "   Bytes :" + lpad(comma(bytes), 10) + lpad(comma(bytes), 10) + "         0         0         0         0",
        "   Times :   0:00:00   0:00:00                       0:00:00   0:00:00", "",
        "   Ended : " + stamp, ""];
      return head.concat(body, tail).join("\n");
    }
  };
  EXE.shutdown = {
    help: "Allows proper local or remote shutdown of the machine.",
    run: function (ctx, argv) {
      var o = switches(argv, "T C D M");
      if (!argv[1]) return ["Usage: shutdown [/i | /l | /s | /sg | /r | /g | /a | /p | /h | /e | /o] [/hybrid] [/soft] [/fw] [/f]",
        "               [/m \\\\computer][/t xxx][/d [p|u:]xx:yy [/c \"comment\"]]", "",
        "    No args    Display help. This is the same as typing /?.",
        "    /?         Display help. This is the same as not typing any options.",
        "    /l         Log off. This cannot be used with /m or /d options.",
        "    /s         Shutdown the computer.",
        "    /r         Full shutdown and restart the computer.",
        "    /a         Abort a system shutdown. This can only be used during the time-out period.",
        "    /t xxx     Set the time-out period before shutdown to xxx seconds.",
        "               The valid range is 0-315360000 (10 years), with a default of 30."].join("\n");
      if (o.sw.A) {
        if (!S.shutdownAt) { ctx.err("Unable to abort the system shutdown because no shutdown was in progress.(1116)\n"); ctx.exit(1116); return undefined; }
        S.shutdownAt = null;
        return undefined;
      }
      if (o.sw.S || o.sw.R || o.sw.G) {
        S.shutdownAt = Date.now() + (parseInt(o.sw.T, 10) || 30) * 1000;
        return undefined;
      }
      ctx.err("Invalid argument/option - '" + argv[1] + "'.\nType \"SHUTDOWN /?\" for usage.\n");
      ctx.exit(1); return undefined;
    }
  };
  EXE.reg = {
    help: "Console registry tool.",
    run: function (ctx, argv) {
      var verb = (argv[1] || "").toUpperCase();
      if (verb !== "QUERY") {
        if (!verb) return ["", "REG Operation [Parameter List]", "", "  Operation  [ QUERY   | ADD    | DELETE | COPY    |",
          "               SAVE    | LOAD   | UNLOAD | RESTORE |", "               COMPARE | EXPORT | IMPORT | FLAGS ]", "",
          "Return Code: (Except for REG COMPARE)", "", "  0 - Successful", "  1 - Failed"].join("\n");
        ctx.err("ERROR: Invalid syntax.\nType \"REG /?\" for usage.\n"); ctx.exit(1); return undefined;
      }
      /* an unquoted key with a space in it arrives as several arguments */
      var keyParts = [];
      for (var i = 2; i < argv.length; i++) { if (argv[i].charAt(0) === "/") break; keyParts.push(argv[i]); }
      var key = keyParts.join(" ").replace(/"/g, "");
      var full = key.toUpperCase().replace(/^HKLM/, "HKEY_LOCAL_MACHINE").replace(/^HKCU/, "HKEY_CURRENT_USER")
        .replace(/^HKCR/, "HKEY_CLASSES_ROOT").replace(/\/$/, "");
      var vals = REG[full];
      if (!vals) { ctx.err("ERROR: The system was unable to find the specified registry key or value.\n"); ctx.exit(1); return undefined; }
      var o = switches(argv, "V F T");
      if (o.sw.V) {
        var want = String(o.sw.V).toLowerCase();
        var hit = vals.filter(function (v) { return v[0].toLowerCase() === want; });
        if (!hit.length) { ctx.err("ERROR: The system was unable to find the specified registry key or value.\n"); ctx.exit(1); return undefined; }
        vals = hit;
      }
      var name = key.replace(/^HKLM/i, "HKEY_LOCAL_MACHINE").replace(/^HKCU/i, "HKEY_CURRENT_USER");
      return ["", name].concat(vals.map(function (v) { return "    " + v[0] + "    " + v[1] + "    " + v[2]; })).concat([""]).join("\n");
    }
  };
  EXE.hostname = { help: "Prints the name of the current host.", run: function () { return PCNAME; } };
  EXE.whoami = {
    help: "Displays the current domain and user name.",
    run: function (ctx, argv) {
      if (argv[1] === "/user") return ["", "USER INFORMATION", "----------------", "",
        "User Name       SID", "=============== =============================================",
        PCNAME.toLowerCase() + "\\sayer S-1-5-21-1044829876-3421118401-2200483118-1001"].join("\n");
      return PCNAME.toLowerCase() + "\\sayer";
    }
  };
  EXE.ping = {
    help: "Tests connectivity to a host.",
    run: function (ctx, argv) {
      var o = switches(argv), h = o.a[0];
      if (!h) { ctx.err("Usage: ping [-t] [-a] [-n count] [-l size] target_name\n"); ctx.exit(1); return undefined; }
      if (/^(127\.0\.0\.1|localhost|::1)$/i.test(h)) {
        var out = ["", "Pinging " + h + " with 32 bytes of data:"];
        for (var i = 0; i < 4; i++) out.push("Reply from 127.0.0.1: bytes=32 time<1ms TTL=128");
        return out.concat(["", "Ping statistics for 127.0.0.1:",
          "    Packets: Sent = 4, Received = 4, Lost = 0 (0% loss),",
          "Approximate round trip times in milli-seconds:",
          "    Minimum = 0ms, Maximum = 0ms, Average = 0ms"]).join("\n");
      }
      ctx.err("Ping request could not find host " + h + ". Please check the name and try again.\n");
      ctx.exit(1); return undefined;
    }
  };
  EXE.notepad = {
    help: "Opens Notepad.",
    run: function (ctx, argv) {
      var a = argv[1];
      if (a && !existsCI(ctx, show(a))) return undefined;
      return "notepad: there is no desktop here to draw a window on.";
    }
  };
  EXE.winget = {
    help: "Windows Package Manager.",
    run: function (ctx, argv) {
      if (!S.winget) S.winget = INSTALLED_IDS.slice();
      var sub = (argv[1] || "").toLowerCase();
      var o = switches(argv.slice(1));
      var names = argv.slice(2).filter(function (a) { return a.charAt(0) !== "-" && a.charAt(0) !== "/"; });
      function table(rows) {
        var w = [0, 0, 0, 0];
        rows.forEach(function (r) { for (var i = 0; i < 4; i++) w[i] = Math.max(w[i], String(r[i]).length); });
        var head = rpad("Name", w[0]) + "  " + rpad("Id", w[1]) + "  " + rpad("Version", w[2]) + "  " + "Source";
        var rule = new Array(head.length + 1).join("-");
        return [head, rule].concat(rows.map(function (r) {
          return rpad(r[0], w[0]) + "  " + rpad(r[1], w[1]) + "  " + rpad(r[2], w[2]) + "  " + r[3];
        })).join("\n");
      }
      if (!sub || sub === "--help" || sub === "-?") return ["Windows Package Manager v1.8.1911",
        "Copyright (c) Microsoft Corporation. All rights reserved.", "",
        "The winget command line utility enables installing applications and other packages from the command line.", "",
        "usage: winget [<command>] [<options>]", "", "The following commands are available:",
        "  install    Installs the given package", "  show       Shows information about a package",
        "  search     Finds and shows basic info of packages", "  list       Display installed packages",
        "  upgrade    Shows and performs available upgrades", "  uninstall  Uninstalls the given package"].join("\n");
      if (sub === "--version" || sub === "-v") return "v1.8.1911";
      if (sub === "list") {
        var rows = WINGET.filter(function (r) { return S.winget.indexOf(r[1]) >= 0; });
        if (names.length) rows = rows.filter(function (r) { return (r[0] + r[1]).toLowerCase().indexOf(names[0].toLowerCase()) >= 0; });
        if (!rows.length) return "No installed package found matching input criteria.";
        return table(rows);
      }
      if (sub === "search") {
        if (!names.length) { ctx.err("Required argument not provided: query\n"); ctx.exit(1); return undefined; }
        var q = names[0].toLowerCase();
        var hit = WINGET.filter(function (r) { return (r[0] + " " + r[1]).toLowerCase().indexOf(q) >= 0; });
        if (!hit.length) return "No package found matching input criteria.";
        return table(hit);
      }
      if (sub === "install" || sub === "uninstall" || sub === "show" || sub === "upgrade") {
        if (sub === "upgrade" && !names.length) return "No installed package found matching input criteria.";
        if (!names.length) { ctx.err("Required argument not provided: query\n"); ctx.exit(1); return undefined; }
        var q2 = names.join(" ").toLowerCase();
        var m = WINGET.filter(function (r) { return r[1].toLowerCase() === q2 || r[0].toLowerCase() === q2; })[0] ||
          WINGET.filter(function (r) { return (r[0] + " " + r[1]).toLowerCase().indexOf(q2) >= 0; })[0];
        if (!m) { ctx.err("No package found matching input criteria.\n"); ctx.exit(2316632107); return undefined; }
        if (sub === "show") return ["Found " + m[0] + " [" + m[1] + "]", "Version: " + m[2],
          "Publisher: " + m[0].split(" ")[0], "Description: Installed from the winget community repository.",
          "Homepage: https://example.invalid/" + m[1], "License: Proprietary"].join("\n");
        if (sub === "uninstall") {
          var i = S.winget.indexOf(m[1]);
          if (i < 0) { ctx.err("No installed package found matching input criteria.\n"); ctx.exit(1); return undefined; }
          S.winget.splice(i, 1);
          ctx.write("Found " + m[0] + " [" + m[1] + "]\nStarting package uninstall...\n");
          return new Promise(function (r) { setTimeout(function () { r("Successfully uninstalled"); }, 700); });
        }
        if (S.winget.indexOf(m[1]) >= 0 && sub === "install")
          return "Found " + m[0] + " [" + m[1] + "] Version " + m[2] + "\nNo available upgrade found.";
        ctx.write("Found " + m[0] + " [" + m[1] + "] Version " + m[2] + "\n" +
          "This application is licensed to you by its owner.\n" +
          "Microsoft is not responsible for, nor does it grant any licenses to, third-party packages.\n" +
          "Downloading https://cdn.winget.invalid/" + m[1] + "/" + m[2] + "/installer.exe\n");
        return new Promise(function (res) {
          setTimeout(function () {
            if (tty(ctx)) ctx.write("  ██████████████████████████████  63.0 MB / 63.0 MB\n");
            setTimeout(function () {
              ctx.write("Successfully verified installer hash\nStarting package install...\n");
              setTimeout(function () {
                if (S.winget.indexOf(m[1]) < 0) S.winget.push(m[1]);
                res("Successfully installed");
              }, 700);
            }, 500);
          }, 700);
        });
      }
      ctx.err("Unrecognized command: '" + argv[1] + "'\n"); ctx.exit(1); return undefined;
    }
  };

  /* ================= Windows PowerShell 5.1 ================= */
  var PS = {};
  function psOut(objs, view) { return { __ps: true, objs: objs, view: view }; }

  /* parameter parsing: -Name value, -Switch, positional */
  var SWITCHY = ["recurse", "force", "descending", "unique", "quiet", "list", "casesensitive",
    "simplematch", "notmatch", "expandproperty", "sum", "average", "maximum", "minimum", "last",
    "first", "wait", "newest", "directory", "file", "hidden", "passthru", "whatif", "confirm",
    "noprofile", "raw", "totalcount", "value", "asstring"];
  function psArgs(argv) {
    var named = {}, pos = [];
    for (var i = 1; i < argv.length; i++) {
      var a = argv[i];
      if (a.charAt(0) === "-" && /^-[A-Za-z]/.test(a)) {
        var k = a.slice(1).toLowerCase(), v = argv[i + 1];
        if (k.indexOf(":") > 0) { named[k.split(":")[0]] = k.split(":")[1]; continue; }
        var takes = (k === "first" || k === "last" || k === "totalcount" || k === "skip");
        if (SWITCHY.indexOf(k) >= 0 && !takes) { named[k] = true; continue; }
        if (v === undefined || (/^-[A-Za-z]/.test(v) && !/^-?\d/.test(v))) { named[k] = true; continue; }
        named[k] = v; i++;
      } else pos.push(a);
    }
    return { n: named, p: pos };
  }
  function scriptBlock(argv, from) {
    var joined = argv.slice(from).join(" ").trim();
    var a = joined.indexOf("{"), b = joined.lastIndexOf("}");
    if (a < 0) return joined;
    return joined.slice(a + 1, b < 0 ? joined.length : b).trim();
  }

  /* ---------- $_ expression evaluator ---------- */
  function propOf(item, path) {
    if (path === "" || path === "$_") return item;
    var parts = path.split(".");
    var cur = item;
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      if (!seg || seg === "$_") continue;
      var call = /^([A-Za-z]+)\((.*)\)$/.exec(seg);
      if (call) {
        var fn = call[1].toLowerCase(), arg = call[2].replace(/^["']|["']$/g, "");
        var s = cur === null || cur === undefined ? "" : String(cur);
        if (fn === "toupper") cur = s.toUpperCase();
        else if (fn === "tolower") cur = s.toLowerCase();
        else if (fn === "trim") cur = s.trim();
        else if (fn === "substring") cur = s.slice(parseInt(arg, 10) || 0);
        else if (fn === "startswith") cur = s.toLowerCase().indexOf(arg.toLowerCase()) === 0;
        else if (fn === "contains") cur = s.toLowerCase().indexOf(arg.toLowerCase()) >= 0;
        else if (fn === "split") cur = s.split(arg || " ");
        else cur = s;
        continue;
      }
      if (cur === null || cur === undefined) return null;
      if (/^length$/i.test(seg)) { cur = (typeof cur === "string" || Array.isArray(cur)) ? cur.length : cur.Length; continue; }
      if (typeof cur !== "object") return null;
      var key = Object.keys(cur).filter(function (k) { return k.toLowerCase() === seg.toLowerCase(); })[0];
      cur = key === undefined ? null : cur[key];
    }
    return cur;
  }
  function literal(tok) {
    if (tok === undefined) return null;
    tok = String(tok).trim();
    if (/^\$true$/i.test(tok)) return true;
    if (/^\$false$/i.test(tok)) return false;
    if (/^\$null$/i.test(tok)) return null;
    if (/^-?\d+(\.\d+)?$/.test(tok)) return parseFloat(tok);
    return tok.replace(/^["']|["']$/g, "");
  }
  function wildRe(pat) {
    return new RegExp("^" + String(pat).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
  }
  function compare(l, op, r) {
    op = op.toLowerCase();
    var ln = typeof l === "number" ? l : parseFloat(l), rn = typeof r === "number" ? r : parseFloat(r);
    var numeric = !isNaN(ln) && !isNaN(rn) && l !== null && r !== null && l !== "" && r !== "";
    switch (op) {
      case "-eq": return numeric ? ln === rn : String(l).toLowerCase() === String(r).toLowerCase();
      case "-ne": return !compare(l, "-eq", r);
      case "-gt": return numeric ? ln > rn : String(l) > String(r);
      case "-ge": return numeric ? ln >= rn : String(l) >= String(r);
      case "-lt": return numeric ? ln < rn : String(l) < String(r);
      case "-le": return numeric ? ln <= rn : String(l) <= String(r);
      case "-like": return wildRe(r).test(String(l));
      case "-notlike": return !wildRe(r).test(String(l));
      case "-match": return new RegExp(String(r), "i").test(String(l));
      case "-notmatch": return !new RegExp(String(r), "i").test(String(l));
      case "-contains": return Array.isArray(l) ? l.indexOf(r) >= 0 : String(l).toLowerCase().indexOf(String(r).toLowerCase()) >= 0;
      case "-notcontains": return !compare(l, "-contains", r);
      case "-in": return Array.isArray(r) ? r.indexOf(l) >= 0 : String(r).toLowerCase().indexOf(String(l).toLowerCase()) >= 0;
      default: throw fail("Unexpected token '" + op + "' in expression or statement.", 1);
    }
  }
  function evalCond(expr, item) {
    expr = expr.trim();
    var or = splitTop(expr, "-or");
    if (or.length > 1) return or.some(function (e) { return evalCond(e, item); });
    var and = splitTop(expr, "-and");
    if (and.length > 1) return and.every(function (e) { return evalCond(e, item); });
    if (/^\(.*\)$/.test(expr)) return evalCond(expr.slice(1, -1), item);
    if (/^-not\s+/i.test(expr) || /^!/.test(expr)) return !evalCond(expr.replace(/^(-not\s+|!)/i, ""), item);
    var m = /^(.*?)\s+(-\w+)\s+(.*)$/.exec(expr);
    if (!m) {
      var v = resolveOperand(expr, item);
      return !!v && v !== "0" && v !== 0;
    }
    return compare(resolveOperand(m[1], item), m[2], resolveOperand(m[3], item));
  }
  function splitTop(s, sep) {
    var out = [], depth = 0, cur = "", q = null, re = new RegExp("^" + sep + "\\b", "i");
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (q) { cur += c; if (c === q) q = null; continue; }
      if (c === '"' || c === "'") { q = c; cur += c; continue; }
      if (c === "(") depth++;
      if (c === ")") depth--;
      if (!depth && c === "-" && re.test(s.slice(i))) { out.push(cur); cur = ""; i += sep.length - 1; continue; }
      cur += c;
    }
    out.push(cur);
    return out.map(function (x) { return x.trim(); }).filter(function (x) { return x.length; });
  }
  function resolveOperand(tok, item) {
    tok = String(tok).trim();
    if (/^\$_(\.|$)/.test(tok)) return propOf(item, tok.replace(/^\$_\.?/, ""));
    if (/^["'].*["']$/.test(tok)) return interpolate(tok.slice(1, -1), item);
    if (/^\$\(/.test(tok)) return resolveOperand(tok.slice(2, -1), item);
    return literal(tok);
  }
  function interpolate(s, item) {
    return s.replace(/\$\(([^)]*)\)/g, function (all, inner) {
      var v = resolveOperand(inner, item);
      return v === null || v === undefined ? "" : String(v);
    }).replace(/\$_\.([A-Za-z_][A-Za-z0-9_]*)/g, function (all, k) {
      var v = propOf(item, k);
      return v === null || v === undefined ? "" : String(v);
    });
  }
  function evalValue(expr, item) {
    expr = expr.trim();
    var m = /^(.*?)\s*([+*\/-])\s*(.*)$/.exec(expr);
    if (m && /^\$_|^\d/.test(m[1])) {
      var a = parseFloat(resolveOperand(m[1], item)), b = parseFloat(resolveOperand(m[3], item));
      if (!isNaN(a) && !isNaN(b)) {
        return m[2] === "+" ? a + b : m[2] === "-" ? a - b : m[2] === "*" ? a * b : a / b;
      }
    }
    if (/^(write-output|write-host|echo)\s+/i.test(expr)) return resolveOperand(expr.replace(/^\S+\s+/, ""), item);
    return resolveOperand(expr, item);
  }

  /* ---------- object formatting ---------- */
  function fmtVal(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "boolean") return v ? "True" : "False";
    if (Array.isArray(v)) return v.join(" ");
    if (typeof v === "number" && v % 1) return String(parseFloat(v.toFixed(6)));
    return String(v);
  }
  function fmtTable(objs, cols2) {
    if (!objs.length) return "";
    var w = cols2.map(function (c) {
      var m = c.h.length;
      objs.forEach(function (o) { m = Math.max(m, fmtVal(o[c.k]).length); });
      return c.w || m;
    });
    function line(vals) {
      return vals.map(function (v, i) {
        return cols2[i].right ? lpad(v, w[i]) : rpad(v, w[i]);
      }).join(" ").replace(/\s+$/, "");
    }
    var out = ["", line(cols2.map(function (c) { return c.h; })),
      line(cols2.map(function (c, i) { return new Array(Math.min(c.h.length, w[i]) + 1).join("-"); }))];
    objs.forEach(function (o) { out.push(line(cols2.map(function (c) { return fmtVal(o[c.k]); }))); });
    out.push("");
    return out.join("\n");
  }
  function fmtList(objs) {
    var out = [];
    objs.forEach(function (o) {
      var keys = Object.keys(o).filter(function (k) { return k.charAt(0) !== "_"; });
      var w = 0;
      keys.forEach(function (k) { w = Math.max(w, k.length); });
      out.push("");
      keys.forEach(function (k) { out.push((rpad(k, w) + " : " + fmtVal(o[k])).replace(/\s+$/, "")); });
    });
    out.push("");
    return out.join("\n");
  }
  var VIEWS = {
    dir: function (objs) {
      var groups = [], byDir = {};
      objs.forEach(function (o) {
        if (!byDir[o._dir]) { byDir[o._dir] = []; groups.push(o._dir); }
        byDir[o._dir].push(o);
      });
      var out = [];
      groups.forEach(function (g) {
        out.push("", "    Directory: " + g, "", "",
          rpad("Mode", 21) + rpad("LastWriteTime", 22) + lpad("Length", 6) + " Name",
          rpad("----", 21) + rpad("-------------", 22) + lpad("------", 6) + " ----");
        byDir[g].forEach(function (o) {
          out.push(rpad(o.Mode, 14) + rpad(o._when, 20) + lpad(o.Length === null ? "" : o.Length, 15) + " " + o.Name);
        });
        out.push("");
      });
      return out.join("\n");
    },
    process: function (objs) {
      var out = ["", lpad("Handles", 7) + lpad("NPM(K)", 8) + lpad("PM(K)", 10) + lpad("WS(K)", 11) +
        lpad("CPU(s)", 11) + lpad("Id", 7) + lpad("SI", 4) + " ProcessName",
        lpad("-------", 7) + lpad("------", 8) + lpad("-----", 10) + lpad("-----", 11) +
        lpad("------", 11) + lpad("--", 7) + lpad("--", 4) + " -----------"];
      objs.forEach(function (o) {
        out.push(lpad(o.Handles, 7) + lpad(o.NPM, 8) + lpad(o.PM, 10) + lpad(o.WS, 11) +
          lpad(o.CPU === null ? "" : o.CPU.toFixed(2), 11) + lpad(o.Id, 7) + lpad(o.SI, 4) + " " + o.ProcessName);
      });
      out.push("");
      return out.join("\n");
    },
    service: function (objs) {
      return fmtTable(objs, [{ h: "Status", k: "Status", w: 8 }, { h: "Name", k: "Name", w: 18 }, { h: "DisplayName", k: "DisplayName" }]);
    },
    list: fmtList,
    text: function (objs) { return objs.map(fmtVal).join("\n"); }
  };
  function autoView(objs) {
    if (!objs.length) return "";
    if (objs.every(function (o) { return typeof o !== "object" || o === null; })) return VIEWS.text(objs);
    var keys = Object.keys(objs[0]).filter(function (k) { return k.charAt(0) !== "_"; });
    if (keys.length > 4) return fmtList(objs);
    return fmtTable(objs, keys.map(function (k) { return { h: k, k: k }; }));
  }
  function render(objs, view) {
    if (typeof view === "function") return view(objs);
    if (VIEWS[view]) return VIEWS[view](objs);
    return autoView(objs);
  }
  /* what a stage receives: real objects if the previous stage made some, else stdin lines */
  function pipeIn(ctx, stdin) {
    if (ctx.__in && ctx.__in.length) return ctx.__in;
    var t = (stdin === undefined || stdin === null) ? "" : String(stdin);
    if (!t) return [];
    return t.replace(/\n$/, "").split("\n");
  }

  /* ---------- provider cmdlets ---------- */
  function gciItem(ctx, dirp, e) {
    var full = (dirp === "/" ? "" : dirp) + "/" + e.name;
    return {
      Mode: e.type === "dir" ? "d-----" : "-a----",
      LastWriteTime: dmy(e.mtime) + " " + hm(e.mtime),
      Length: e.type === "dir" ? null : (e.size || 0),
      Name: e.name,
      FullName: toWin(full),
      Extension: e.type === "dir" ? "" : (/\.[^.]+$/.test(e.name) ? e.name.replace(/^.*(\.[^.]+)$/, "$1") : ""),
      PSIsContainer: e.type === "dir",
      _dir: toWin(dirp),
      _path: full,
      _when: dmy(e.mtime) + "     " + hm(e.mtime)
    };
  }
  PS["Get-ChildItem"] = {
    help: "Gets the items in a location.",
    run: function (ctx, argv) {
      var a = psArgs(argv), target = a.n.path || a.p[0] || ".";
      var filter = a.n.filter || null;
      if (/[*?]/.test(String(target))) { filter = baseName(show(target)); target = parentOf(show(target)) || "."; }
      var p = resolveCI(ctx, show(target)), st = ctx.fs.stat(p);
      if (!st) throw fail("Get-ChildItem : Cannot find path '" + toWin(toPosix(ctx, show(target))) +
        "' because it does not exist.\nAt line:1 char:1\n+ " + argv.join(" ") + "\n+ ~~~~~~~~~~~~~~~~~\n" +
        "    + CategoryInfo          : ObjectNotFound: (" + toWin(toPosix(ctx, show(target))) + ":String) [Get-ChildItem], ItemNotFoundException\n" +
        "    + FullyQualifiedErrorId : PathNotFound,Microsoft.PowerShell.Commands.GetChildItemCommand", 1);
      var out = [];
      (function rec(dirp) {
        var list = ctx.fs.list(dirp).slice().sort(function (x, y) {
          if ((x.type === "dir") !== (y.type === "dir")) return x.type === "dir" ? -1 : 1;
          return x.name.toLowerCase() < y.name.toLowerCase() ? -1 : 1;
        });
        list.forEach(function (e) {
          if (!a.n.force && /^(ntuser\.dat|\.)/i.test(e.name)) return;
          if (a.n.directory && e.type !== "dir") return;
          if (a.n.file && e.type !== "file") return;
          if (!filter || wildRe(filter).test(e.name)) out.push(gciItem(ctx, dirp, e));
          if (a.n.recurse && e.type === "dir") rec(dirp + "/" + e.name);
        });
      })(p);
      return psOut(out, "dir");
    }
  };
  PS["Set-Location"] = {
    help: "Sets the current working location.",
    run: function (ctx, argv) {
      var a = psArgs(argv), t = a.n.path || a.p[0];
      if (!t) { ctx.chdir(ctx.env.HOME || "/c/Users/sayer"); return undefined; }
      t = show(t);
      if (/^[A-Za-z]:$/.test(t)) {
        var dl = t.charAt(0).toLowerCase();
        if (!DRIVES[dl]) throw fail("Set-Location : Cannot find drive. A drive with the name '" + t.charAt(0) +
          "' does not exist.", 1);
        ctx.chdir("/" + dl); return undefined;
      }
      var p = resolveCI(ctx, t), st = ctx.fs.stat(p);
      if (!st) throw fail("Set-Location : Cannot find path '" + toWin(toPosix(ctx, t)) + "' because it does not exist.", 1);
      if (st.type !== "dir") throw fail("Set-Location : Cannot find path '" + toWin(p) + "' because it does not exist.", 1);
      ctx.chdir(p);
      return undefined;
    }
  };
  PS["Get-Location"] = {
    help: "Gets information about the current working location.",
    run: function (ctx) { return psOut([{ Path: toWin(ctx.cwd) }], null); }
  };
  PS["Get-Content"] = {
    help: "Gets the content of the item at the specified location.",
    run: function (ctx, argv) {
      var a = psArgs(argv), t = a.n.path || a.p[0];
      if (!t) throw fail("Get-Content : Cannot bind argument to parameter 'Path' because it is null.", 1);
      var p = resolveCI(ctx, show(t)), st = ctx.fs.stat(p);
      if (!st) throw fail("Get-Content : Cannot find path '" + toWin(toPosix(ctx, show(t))) + "' because it does not exist.", 1);
      if (st.type === "dir") throw fail("Get-Content : Access to the path '" + toWin(p) + "' is denied.", 1);
      var lines = ctx.fs.read(p).replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
      if (a.n.raw) return psOut([lines.join("\n")], "text");
      var n = parseInt(a.n.totalcount || a.n.first, 10);
      if (n > 0) lines = lines.slice(0, n);
      if (a.n.tail) lines = lines.slice(-parseInt(a.n.tail, 10));
      return psOut(lines, "text");
    }
  };
  PS["Set-Content"] = {
    help: "Writes new content to a file.",
    run: function (ctx, argv, stdin) {
      var a = psArgs(argv), t = a.n.path || a.p[0];
      if (!t) throw fail("Set-Content : Cannot bind argument to parameter 'Path' because it is null.", 1);
      var body = a.n.value !== undefined && a.n.value !== true ? a.n.value : (a.p[1] !== undefined ? a.p[1] : pipeIn(ctx, stdin).map(fmtVal).join("\r\n"));
      var p = toPosix(ctx, show(t));
      if (!ctx.fs.exists(parentOf(p))) throw fail("Set-Content : Could not find a part of the path '" + toWin(p) + "'.", 1);
      ctx.fs.write(ctx.fs.exists(p) ? p : p, String(body).replace(/\r?\n/g, "\r\n") + "\r\n");
      return undefined;
    }
  };
  PS["Add-Content"] = {
    help: "Appends content to a file.",
    run: function (ctx, argv, stdin) {
      var a = psArgs(argv), t = a.n.path || a.p[0];
      var p = resolveCI(ctx, show(t));
      if (!ctx.fs.exists(p)) throw fail("Add-Content : Could not find a part of the path '" + toWin(toPosix(ctx, show(t))) + "'.", 1);
      var body = a.n.value !== undefined && a.n.value !== true ? a.n.value : (a.p[1] !== undefined ? a.p[1] : pipeIn(ctx, stdin).map(fmtVal).join("\r\n"));
      ctx.fs.append(p, String(body).replace(/\r?\n/g, "\r\n") + "\r\n");
      return undefined;
    }
  };
  PS["Test-Path"] = {
    help: "Determines whether all elements of a path exist.",
    run: function (ctx, argv) {
      var a = psArgs(argv), t = a.n.path || a.p[0];
      if (!t) throw fail("Test-Path : Cannot bind argument to parameter 'Path' because it is an empty string.", 1);
      return existsCI(ctx, show(t)) ? "True" : "False";
    }
  };
  PS["New-Item"] = {
    help: "Creates a new item.",
    run: function (ctx, argv) {
      var a = psArgs(argv), t = a.n.path || a.p[0];
      if (!t) throw fail("New-Item : Cannot process command because of one or more missing mandatory parameters: Path.", 1);
      var kind = String(a.n.itemtype || "File").toLowerCase();
      var p = toPosix(ctx, show(t));
      if (ctx.fs.exists(p) && !a.n.force) throw fail("New-Item : An item with the specified name " + toWin(p) + " already exists.", 1);
      if (kind === "directory") ctx.fs.mkdir(p, { parents: true });
      else {
        if (!ctx.fs.exists(parentOf(p))) throw fail("New-Item : Could not find a part of the path '" + toWin(p) + "'.", 1);
        ctx.fs.write(p, a.n.value && a.n.value !== true ? String(a.n.value) + "\r\n" : "");
      }
      var st = ctx.fs.stat(p);
      return psOut([gciItem(ctx, parentOf(p), { name: baseName(p), type: st.type, size: st.size, mtime: st.mtime })], "dir");
    }
  };
  PS["Remove-Item"] = {
    help: "Deletes the specified items.",
    run: function (ctx, argv) {
      var a = psArgs(argv), t = a.n.path || a.p[0];
      if (!t) throw fail("Remove-Item : Cannot bind argument to parameter 'Path' because it is null.", 1);
      var p = resolveCI(ctx, show(t)), st = ctx.fs.stat(p);
      if (!st) throw fail("Remove-Item : Cannot find path '" + toWin(toPosix(ctx, show(t))) + "' because it does not exist.", 1);
      if (st.type === "dir" && ctx.fs.list(p).length && !a.n.recurse)
        throw fail("Remove-Item : The directory is not empty.", 1);
      ctx.fs.rm(p, { recursive: !!a.n.recurse });
      return undefined;
    }
  };
  PS["Copy-Item"] = {
    help: "Copies an item from one location to another.",
    run: function (ctx, argv) {
      var a = psArgs(argv), s = a.n.path || a.p[0], d = a.n.destination || a.p[1];
      if (!s || !d) throw fail("Copy-Item : Cannot process command because of one or more missing mandatory parameters: Path Destination.", 1);
      var sp = resolveCI(ctx, show(s));
      if (!ctx.fs.exists(sp)) throw fail("Copy-Item : Cannot find path '" + toWin(toPosix(ctx, show(s))) + "' because it does not exist.", 1);
      var dp = toPosix(ctx, show(d)), dst = ctx.fs.stat(resolveCI(ctx, show(d)));
      if (dst && dst.type === "dir") dp = resolveCI(ctx, show(d)) + "/" + baseName(sp);
      ctx.fs.cp(sp, dp, { recursive: true });
      return undefined;
    }
  };
  PS["Move-Item"] = {
    help: "Moves an item from one location to another.",
    run: function (ctx, argv) {
      var a = psArgs(argv), s = a.n.path || a.p[0], d = a.n.destination || a.p[1];
      var sp = resolveCI(ctx, show(s));
      if (!ctx.fs.exists(sp)) throw fail("Move-Item : Cannot find path '" + toWin(toPosix(ctx, show(s))) + "' because it does not exist.", 1);
      var dp = toPosix(ctx, show(d)), dst = ctx.fs.stat(resolveCI(ctx, show(d)));
      if (dst && dst.type === "dir") dp = resolveCI(ctx, show(d));
      ctx.fs.mv(sp, dp);
      return undefined;
    }
  };
  PS["Rename-Item"] = {
    help: "Renames an item.",
    run: function (ctx, argv) {
      var a = psArgs(argv), s = a.n.path || a.p[0], d = a.n.newname || a.p[1];
      var sp = resolveCI(ctx, show(s));
      if (!ctx.fs.exists(sp)) throw fail("Rename-Item : Cannot find path '" + toWin(toPosix(ctx, show(s))) + "' because it does not exist.", 1);
      ctx.fs.mv(sp, parentOf(sp) + "/" + baseName(show(d)));
      return undefined;
    }
  };

  /* ---------- system cmdlets ---------- */
  function procObjs() {
    return PROCS.map(function (p) {
      return {
        Handles: p.h, NPM: p.npm, PM: p.pm, WS: p.ws, CPU: p.cpu, Id: p.pid, SI: p.si,
        ProcessName: p.n, Name: p.n
      };
    });
  }
  PS["Get-Process"] = {
    help: "Gets the processes that are running on the local computer.",
    run: function (ctx, argv) {
      var a = psArgs(argv), want = a.n.name || a.p[0];
      var objs = procObjs();
      if (want) {
        objs = objs.filter(function (o) { return wildRe(want).test(o.ProcessName); });
        if (!objs.length) throw fail("Get-Process : Cannot find a process with the name \"" + want +
          "\". Verify the process name and call the cmdlet again.", 1);
      }
      return psOut(objs, "process");
    }
  };
  PS["Stop-Process"] = {
    help: "Stops one or more running processes.",
    run: function (ctx, argv, stdin) {
      var a = psArgs(argv), ids = [];
      if (a.n.id) ids.push(parseInt(a.n.id, 10));
      if (a.n.name) procObjs().filter(function (o) { return wildRe(a.n.name).test(o.ProcessName); })
        .forEach(function (o) { ids.push(o.Id); });
      if (!ids.length) pipeIn(ctx, stdin).forEach(function (o) { if (o && o.Id !== undefined) ids.push(o.Id); });
      if (!ids.length && a.p[0]) ids.push(parseInt(a.p[0], 10));
      if (!ids.length) throw fail("Stop-Process : Cannot process command because of one or more missing mandatory parameters: Id.", 1);
      ids.forEach(function (id) {
        var i = -1;
        PROCS.forEach(function (p, k) { if (p.pid === id) i = k; });
        if (i < 0) { ctx.err("Stop-Process : Cannot find a process with the process identifier " + id + ".\n"); ctx.exit(1); return; }
        if (PROCS[i].si === 0 && !a.n.force) {
          ctx.err("Stop-Process : Cannot stop process \"" + PROCS[i].n + " (" + id + ")\" because of the following error: Access is denied\n");
          ctx.exit(1); return;
        }
        PROCS.splice(i, 1);
      });
      return undefined;
    }
  };
  PS["Get-Service"] = {
    help: "Gets the services on the computer.",
    run: function (ctx, argv) {
      var a = psArgs(argv), want = a.n.name || a.p[0];
      var objs = SERVICES.map(function (s) { return { Status: s[0], Name: s[1], DisplayName: s[2] }; });
      if (want) {
        objs = objs.filter(function (o) { return wildRe(want).test(o.Name) || wildRe(want).test(o.DisplayName); });
        if (!objs.length) throw fail("Get-Service : Cannot find any service with service name '" + want + "'.", 1);
      }
      return psOut(objs, "service");
    }
  };
  PS["Get-ComputerInfo"] = {
    help: "Gets a consolidated object of system and operating system properties.",
    run: function () {
      return psOut([{
        WindowsBuildLabEx: BUILD.split(".")[0] + ".1.amd64fre.ni_release.220506-1250",
        WindowsCurrentVersion: "6.3",
        WindowsEditionId: "Professional",
        WindowsInstallationType: "Client",
        WindowsProductName: "Windows 10 Pro",
        WindowsRegisteredOwner: "sayer",
        WindowsSystemRoot: "C:\\Windows",
        WindowsVersion: "23H2",
        BiosManufacturer: "LENOVO",
        BiosName: "N3XET82W (1.52 )",
        BiosSeralNumber: "PF3XQ1KD",
        CsDNSHostName: PCNAME,
        CsDomain: "WORKGROUP",
        CsManufacturer: "LENOVO",
        CsModel: "21F6CTO1WW",
        CsName: PCNAME,
        CsNumberOfLogicalProcessors: 16,
        CsNumberOfProcessors: 1,
        CsTotalPhysicalMemory: 34089115648,
        OsName: "Microsoft Windows 11 Pro",
        OsType: "WINNT",
        OsVersion: WINVER,
        OsBuildNumber: BUILD.split(".")[0],
        OsArchitecture: "64-bit",
        OsLanguage: "en-GB",
        OsLastBootUpTime: dmy(S.boot) + " " + hm(S.boot) + ":12",
        OsUptime: upWin(),
        TimeZone: "(UTC+00:00) Dublin, Edinburgh, Lisbon, London",
        PowerPlatformRole: "Mobile"
      }], "list");
    }
  };
  PS["Get-Date"] = {
    help: "Gets the current date and time.",
    run: function (ctx, argv) {
      var a = psArgs(argv), d = new Date();
      if (a.n.format) {
        return String(a.n.format).replace(/yyyy|MM|dd|HH|mm|ss/g, function (t) {
          return t === "yyyy" ? d.getFullYear() : t === "MM" ? two(d.getMonth() + 1) : t === "dd" ? two(d.getDate()) :
            t === "HH" ? two(d.getHours()) : t === "mm" ? two(d.getMinutes()) : two(d.getSeconds());
        });
      }
      var names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      var months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      return "\n" + names[d.getDay()] + " " + d.getDate() + " " + months[d.getMonth()] + " " + d.getFullYear() +
        " " + two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) + "\n";
    }
  };
  PS["Get-ExecutionPolicy"] = { help: "Gets the execution policies for the current session.", run: function () { return "Restricted"; } };
  PS["Set-ExecutionPolicy"] = {
    help: "Sets the PowerShell execution policies.",
    run: function (ctx, argv) {
      var a = psArgs(argv), v = a.n.executionpolicy || a.p[0];
      if (!v) throw fail("Set-ExecutionPolicy : Cannot process command because of one or more missing mandatory parameters: ExecutionPolicy.", 1);
      if (!/^(Restricted|AllSigned|RemoteSigned|Unrestricted|Bypass|Undefined)$/i.test(v))
        throw fail("Set-ExecutionPolicy : Cannot bind parameter 'ExecutionPolicy'. Cannot convert value \"" + v +
          "\" to type \"Microsoft.PowerShell.ExecutionPolicy\".", 1);
      throw fail("Set-ExecutionPolicy : Access to the registry key 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\PowerShell\\1\\ShellIds\\Microsoft.PowerShell' is denied. To change the execution policy for the default (LocalMachine) scope, start Windows PowerShell with the \"Run as administrator\" option.", 1);
    }
  };
  PS["Clear-Host"] = { help: "Clears the display in the host program.", run: function (ctx) { if (tty(ctx) && ctx.term && ctx.term.clear) ctx.term.clear(); return undefined; } };
  PS["Write-Output"] = {
    help: "Sends the specified objects to the next command in the pipeline.",
    run: function (ctx, argv) { return psOut(argv.slice(1).map(function (x) { return expandDollarEnv(ctx, x); }), "text"); }
  };
  PS["Write-Host"] = {
    help: "Writes customised output to a host.",
    run: function (ctx, argv) {
      var a = psArgs(argv);
      return a.p.map(function (x) { return expandDollarEnv(ctx, x); }).join(" ");
    }
  };

  /* ---------- pipeline cmdlets ---------- */
  PS["Where-Object"] = {
    help: "Selects objects from a collection based on their property values.",
    run: function (ctx, argv, stdin) {
      var items = pipeIn(ctx, stdin);
      var joined = argv.slice(1).join(" ").trim();
      var cond;
      if (joined.indexOf("{") >= 0) cond = scriptBlock(argv, 1);
      else {
        /* comparison-statement syntax: Where-Object CPU -gt 10 */
        var a = psArgs(argv);
        var op = null, val = null, prop = a.p[0];
        for (var i = 1; i < argv.length; i++) if (/^-(eq|ne|gt|ge|lt|le|like|notlike|match|notmatch|contains|in)$/i.test(argv[i])) { op = argv[i]; val = argv[i + 1]; }
        if (!prop || !op) throw fail("Where-Object : A positional parameter cannot be found that accepts argument '" +
          (argv[1] || "") + "'.", 1);
        cond = "$_." + prop + " " + op + " " + val;
      }
      var out = items.filter(function (it) { return evalCond(cond, it); });
      return psOut(out, ctx.__view || null);
    }
  };
  PS["ForEach-Object"] = {
    help: "Performs an operation against each item in a collection.",
    run: function (ctx, argv, stdin) {
      var items = pipeIn(ctx, stdin);
      var a = psArgs(argv);
      var joined = argv.slice(1).join(" ").trim();
      var expr = joined.indexOf("{") >= 0 ? scriptBlock(argv, 1) : (a.n.membername ? "$_." + a.n.membername : a.p[0]);
      if (!expr) throw fail("ForEach-Object : Cannot bind argument to parameter 'Process' because it is null.", 1);
      var stmts = expr.split(";").map(function (s) { return s.trim(); }).filter(Boolean);
      var out = [];
      items.forEach(function (it) {
        stmts.forEach(function (s) {
          var v = evalValue(s, it);
          if (v !== undefined && v !== null) out.push(v);
        });
      });
      return psOut(out, "text");
    }
  };
  PS["Sort-Object"] = {
    help: "Sorts objects by property values.",
    run: function (ctx, argv, stdin) {
      var items = pipeIn(ctx, stdin).slice();
      var a = psArgs(argv);
      var key = a.n.property || a.p[0] || null;
      var desc = !!a.n.descending;
      items.sort(function (x, y) {
        var xv = key ? propOf(x, key) : x, yv = key ? propOf(y, key) : y;
        var xn = parseFloat(xv), yn = parseFloat(yv);
        var num = !isNaN(xn) && !isNaN(yn) && typeof xv !== "boolean";
        if (num) return xn - yn;
        xv = String(xv === null || xv === undefined ? "" : xv).toLowerCase();
        yv = String(yv === null || yv === undefined ? "" : yv).toLowerCase();
        return xv < yv ? -1 : xv > yv ? 1 : 0;
      });
      if (desc) items.reverse();
      if (a.n.unique) items = items.filter(function (v, i) { return i === 0 || fmtVal(key ? propOf(items[i - 1], key) : items[i - 1]) !== fmtVal(key ? propOf(v, key) : v); });
      return psOut(items, ctx.__view || null);
    }
  };
  PS["Select-Object"] = {
    help: "Selects specified properties of an object or set of objects.",
    run: function (ctx, argv, stdin) {
      var items = pipeIn(ctx, stdin), a = psArgs(argv);
      if (a.n.first) items = items.slice(0, parseInt(a.n.first, 10));
      if (a.n.last) items = items.slice(-parseInt(a.n.last, 10));
      if (a.n.skip) items = items.slice(parseInt(a.n.skip, 10));
      var props = a.n.property || a.p.join(" ");
      if (a.n.expandproperty) {
        var ep = a.n.expandproperty === true ? a.p[0] : a.n.expandproperty;
        return psOut(items.map(function (it) { return propOf(it, ep); }), "text");
      }
      if (!props) return psOut(items, ctx.__view || null);
      var keys = String(props).split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      return psOut(items.map(function (it) {
        var o = {};
        keys.forEach(function (k) { o[k] = propOf(it, k); });
        return o;
      }), null);
    }
  };
  PS["Measure-Object"] = {
    help: "Calculates the numeric properties of objects.",
    run: function (ctx, argv, stdin) {
      var items = pipeIn(ctx, stdin), a = psArgs(argv);
      var prop = a.n.property || (a.p[0] && !/^-/.test(a.p[0]) ? a.p[0] : null);
      var nums = items.map(function (it) { return parseFloat(prop ? propOf(it, prop) : it); })
        .filter(function (n) { return !isNaN(n); });
      var want = a.n.sum || a.n.average || a.n.maximum || a.n.minimum;
      var o = { Count: items.length, Average: null, Sum: null, Maximum: null, Minimum: null, Property: prop || "" };
      if (a.n.sum) o.Sum = nums.reduce(function (x, y) { return x + y; }, 0);
      if (a.n.average) o.Average = nums.length ? nums.reduce(function (x, y) { return x + y; }, 0) / nums.length : null;
      if (a.n.maximum) o.Maximum = nums.length ? Math.max.apply(null, nums) : null;
      if (a.n.minimum) o.Minimum = nums.length ? Math.min.apply(null, nums) : null;
      return psOut([o], "list");
    }
  };
  PS["Select-String"] = {
    help: "Finds text in strings and files.",
    run: function (ctx, argv, stdin) {
      var a = psArgs(argv);
      var pat = a.n.pattern || a.p[0];
      if (!pat) throw fail("Select-String : Cannot bind argument to parameter 'Pattern' because it is null.", 1);
      var paths = a.n.path ? [a.n.path] : a.p.slice(1);
      var re;
      try { re = new RegExp(a.n.simplematch ? String(pat).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : pat, a.n.casesensitive ? "" : "i"); }
      catch (e) { throw fail("Select-String : Cannot parse the regular expression.", 1); }
      var out = [];
      function scan(text, label) {
        text.replace(/\r/g, "").replace(/\n$/, "").split("\n").forEach(function (l, i) {
          if (re.test(l) !== !!a.n.notmatch) out.push((label ? label + ":" : "") + (i + 1) + ":" + l);
        });
      }
      if (!paths.length) {
        var items = pipeIn(ctx, stdin);
        scan(items.map(fmtVal).join("\n"), null);
      } else paths.forEach(function (w) {
        var pw = show(w);
        if (/[*?]/.test(baseName(pw))) {
          var dirp = ctx.fs.exists(parentOf(toPosix(ctx, pw))) ? parentOf(toPosix(ctx, pw)) : ctx.cwd;
          ctx.fs.list(dirp).forEach(function (e) {
            if (e.type === "file" && wildRe(baseName(pw)).test(e.name)) scan(ctx.fs.read(dirp + "/" + e.name), e.name);
          });
          return;
        }
        var p = resolveCI(ctx, pw);
        if (!ctx.fs.exists(p)) { ctx.err("Select-String : Cannot find path '" + toWin(toPosix(ctx, pw)) + "' because it does not exist.\n"); ctx.exit(1); return; }
        scan(ctx.fs.read(p), pw);
      });
      return psOut(out, "text");
    }
  };
  PS["Get-Member"] = {
    help: "Gets the properties and methods of objects.",
    run: function (ctx, argv, stdin) {
      var items = pipeIn(ctx, stdin);
      if (!items.length) throw fail("Get-Member : You must specify an object for the Get-Member cmdlet.", 1);
      var it = items[0];
      if (typeof it !== "object" || it === null) {
        return ["", "   TypeName: System.String", "",
          "Name        MemberType Definition", "----        ---------- ----------",
          "Length      Property   int Length {get;}",
          "Substring   Method     string Substring(int startIndex)",
          "ToLower     Method     string ToLower()",
          "ToUpper     Method     string ToUpper()",
          "Trim        Method     string Trim()", ""].join("\n");
      }
      var keys = Object.keys(it).filter(function (k) { return k.charAt(0) !== "_"; });
      var w = 0;
      keys.forEach(function (k) { w = Math.max(w, k.length); });
      return ["", "   TypeName: System.Management.Automation.PSCustomObject", "",
        rpad("Name", w + 2) + "MemberType Definition", rpad("----", w + 2) + "---------- ----------"]
        .concat(keys.map(function (k) {
          var t = typeof it[k] === "number" ? "int" : typeof it[k] === "boolean" ? "bool" : "string";
          return rpad(k, w + 2) + "Property   " + t + " " + k + " {get;set;}";
        })).concat([""]).join("\n");
    }
  };
  var VERBS = ["Get", "Set", "New", "Remove", "Copy", "Move", "Rename", "Test", "Select", "Sort",
    "Measure", "Where", "ForEach", "Stop", "Start", "Write", "Clear", "Add", "Out"];
  PS["Get-Command"] = {
    help: "Gets all commands.",
    run: function (ctx, argv) {
      var a = psArgs(argv), want = a.n.name || a.p[0];
      var names = Object.keys(PS).sort();
      if (want) names = names.filter(function (n) { return wildRe(want).test(n); });
      if (!names.length) throw fail("Get-Command : The term '" + want +
        "' is not recognized as the name of a cmdlet, function, script file, or operable program.", 1);
      return fmtTable(names.map(function (n) {
        return { CommandType: "Cmdlet", Name: n, Version: PSVER, Source: "Microsoft.PowerShell.Management" };
      }), [{ h: "CommandType", k: "CommandType", w: 11 }, { h: "Name", k: "Name", w: 22 },
        { h: "Version", k: "Version", w: 15 }, { h: "Source", k: "Source" }]);
    }
  };
  PS["Get-Help"] = {
    help: "Displays information about PowerShell commands and concepts.",
    run: function (ctx, argv) {
      var a = psArgs(argv), want = a.n.name || a.p[0];
      if (!want) return ["", "TOPIC", "    Windows PowerShell Help System", "",
        "SHORT DESCRIPTION", "    Displays help about Windows PowerShell cmdlets and concepts.", "",
        "LONG DESCRIPTION", "    Get-Help <cmdlet-name>       Displays help about a cmdlet.",
        "    Get-Help <cmdlet> -Examples  Displays examples.",
        "    Get-Command                  Lists the cmdlets in this session.", ""].join("\n");
      var name = Object.keys(PS).filter(function (k) { return k.toLowerCase() === String(want).toLowerCase(); })[0];
      if (!name && ALIAS[String(want).toLowerCase()]) name = ALIAS[String(want).toLowerCase()];
      if (!name) throw fail("Get-Help : Get-Help could not find " + want + " in a help file in this session. To download " +
        "updated help topics type: \"Update-Help\".", 1);
      var c = PS[name];
      return ["", "NAME", "    " + name, "", "SYNOPSIS", "    " + c.help, "",
        "SYNTAX", "    " + name + " [[-Path] <String[]>] [<CommonParameters>]", "",
        "ALIASES", "    " + (Object.keys(ALIAS).filter(function (k) { return ALIAS[k] === name; }).join(", ") || "None"), "",
        "REMARKS", "    Get-Help cannot find the help files for this cmdlet on this computer.", ""].join("\n");
    }
  };
  PS["$PSVersionTable"] = {
    help: "The PowerShell version table.",
    run: function () {
      return ["", "Name                           Value", "----                           -----",
        "PSVersion                      " + PSVER,
        "PSEdition                      Desktop",
        "PSCompatibleVersions           {1.0, 2.0, 3.0, 4.0...}",
        "BuildVersion                   10.0." + BUILD,
        "CLRVersion                     4.0.30319.42000",
        "WSManStackVersion              3.0",
        "PSRemotingProtocolVersion      2.3",
        "SerializationVersion           1.1.0.1", ""].join("\n");
    }
  };
  PS["Out-String"] = {
    help: "Sends objects to the host as a series of strings.",
    run: function (ctx, argv, stdin) { return psOut(pipeIn(ctx, stdin).map(fmtVal), "text"); }
  };
  PS["Out-Null"] = { help: "Discards output.", run: function () { return undefined; } };

  /* ---------- PowerShell aliases ---------- */
  var ALIAS = {
    ls: "Get-ChildItem", dir: "Get-ChildItem", gci: "Get-ChildItem",
    cd: "Set-Location", sl: "Set-Location", chdir: "Set-Location",
    pwd: "Get-Location", gl: "Get-Location",
    cat: "Get-Content", gc: "Get-Content", type: "Get-Content",
    rm: "Remove-Item", del: "Remove-Item", erase: "Remove-Item", rd: "Remove-Item", ri: "Remove-Item", rmdir: "Remove-Item",
    cp: "Copy-Item", copy: "Copy-Item", cpi: "Copy-Item",
    mv: "Move-Item", move: "Move-Item", mi: "Move-Item",
    ren: "Rename-Item", rni: "Rename-Item",
    ni: "New-Item", md: "New-Item", mkdir: "New-Item",
    ps: "Get-Process", gps: "Get-Process",
    kill: "Stop-Process", spps: "Stop-Process",
    gsv: "Get-Service",
    echo: "Write-Output", write: "Write-Output",
    select: "Select-Object", sls: "Select-String",
    sort: "Sort-Object", measure: "Measure-Object",
    cls: "Clear-Host", clear: "Clear-Host",
    gcm: "Get-Command", gm: "Get-Member", help: "Get-Help", man: "Get-Help",
    "?": "Where-Object", "%": "ForEach-Object", foreach: "ForEach-Object", where: "Where-Object",
    gdr: "Get-Location", tee: "Out-String"
  };

  /* ================= shell plumbing ================= */
  function shellOf(ctx) {
    var s = String((ctx && ctx.shell) || S.shell || "cmd").toLowerCase();
    return (s === "powershell" || s === "ps" || s === "pwsh") ? "powershell" : "cmd";
  }
  function setShell(ctx, name) {
    S.shell = ctx.setShell(name) || name;
    /* cmd.exe and PowerShell have no SHELL variable, so drop the one the engine
       adds for shells that do */
    if (ctx.env) { delete ctx.env.SHELL; }
    return S.shell;
  }
  /* `exit` at the top level is the engine's; call through and let the signal travel */
  function engineExit(ctx, argv, stdin) {
    var b = ctx.builtin && ctx.builtin("exit");
    return b && b.run ? b.run(ctx, argv, stdin) : undefined;
  }
  var SHELLSW = {
    powershell: {
      help: "Starts Windows PowerShell.",
      run: function (ctx, argv) {
        var a = argv.slice(1).join(" ");
        if (/-command|-c\b/i.test(a)) {
          var rest = a.replace(/^.*?-c(ommand)?\s+/i, "").split(" ").filter(Boolean);
          return dispatch(ctx, rest, "", "powershell");
        }
        if (shellOf(ctx) === "powershell") return undefined;
        S.stack.push("cmd");
        setShell(ctx, "powershell");
        return ["Windows PowerShell", "Copyright (C) Microsoft Corporation. All rights reserved.", "",
          "Install the latest PowerShell for new features and improvements! https://aka.ms/PSWindows", ""].join("\n");
      }
    },
    cmd: {
      help: "Starts a new instance of the Windows command interpreter.",
      run: function (ctx, argv) {
        var i = argv.indexOf("/c");
        if (i < 0) i = argv.indexOf("/C");
        if (i >= 0) return dispatch(ctx, argv.slice(i + 1), "", "cmd");
        if (shellOf(ctx) === "cmd") return undefined;
        S.stack.push("powershell");
        setShell(ctx, "cmd");
        return "Microsoft Windows [Version " + WINVER + "]\n(c) Microsoft Corporation. All rights reserved.\n";
      }
    },
    exit: {
      help: "Quits the current shell.",
      run: function (ctx, argv, stdin) {
        if (S.stack.length) { setShell(ctx, S.stack.pop()); return undefined; }
        return engineExit(ctx, argv, stdin);
      }
    }
  };

  var CMD_HELP = [
    "For more information on a specific command, type HELP command-name",
    "ASSOC          Displays or modifies file extension associations.",
    "ATTRIB         Displays or changes file attributes.",
    "CD             Displays the name of or changes the current directory.",
    "CHDIR          Displays the name of or changes the current directory.",
    "CHKDSK         Checks a disk and displays a status report.",
    "CLS            Clears the screen.",
    "CMD            Starts a new instance of the Windows command interpreter.",
    "COLOR          Sets the default console foreground and background colors.",
    "COPY           Copies one or more files to another location.",
    "DATE           Displays or sets the date.",
    "DEL            Deletes one or more files.",
    "DIR            Displays a list of files and subdirectories in a directory.",
    "ECHO           Displays messages, or turns command echoing on or off.",
    "ERASE          Deletes one or more files.",
    "EXIT           Quits the CMD.EXE program (command interpreter).",
    "FIND           Searches for a text string in a file or files.",
    "FINDSTR        Searches for strings in files.",
    "HELP           Provides Help information for Windows commands.",
    "HOSTNAME       Prints the name of the current host.",
    "IPCONFIG       Displays Windows IP configuration.",
    "MD             Creates a directory.",
    "MKDIR          Creates a directory.",
    "MORE           Displays output one screen at a time.",
    "MOVE           Moves one or more files from one directory to another directory.",
    "PATH           Displays or sets a search path for executable files.",
    "PAUSE          Suspends processing of a batch file and displays a message.",
    "PROMPT         Changes the Windows command prompt.",
    "RD             Removes a directory.",
    "REG            Console registry tool.",
    "REN            Renames a file or files.",
    "RENAME         Renames a file or files.",
    "RMDIR          Removes a directory.",
    "ROBOCOPY       Robust file copy for Windows.",
    "SET            Displays, sets, or removes Windows environment variables.",
    "SFC            Scans and verifies the integrity of protected system files.",
    "SHUTDOWN       Allows proper local or remote shutdown of machine.",
    "SORT           Sorts input.",
    "SYSTEMINFO     Displays machine specific properties and configuration.",
    "TASKKILL       Kill or stop a running process or application.",
    "TASKLIST       Displays all currently running tasks including services.",
    "TIME           Displays or sets the system time.",
    "TITLE          Sets the window title for a CMD.EXE session.",
    "TREE           Graphically displays the directory structure of a drive or path.",
    "TYPE           Displays the contents of a text file.",
    "VER            Displays the Windows version.",
    "VOL            Displays a disk volume label and serial number.",
    "WHERE          Displays the location of files that match a search pattern.",
    "WHOAMI         Displays the current domain and user name.",
    "WINGET         Windows Package Manager.",
    "XCOPY          Copies files and directory trees.",
    "", "For more information on tools see the command-line reference in the online help."
  ].join("\n");
  CMD.help = {
    help: "Provides Help information for Windows commands.",
    run: function (ctx, argv) {
      var w = (argv[1] || "").toLowerCase();
      if (!w) return CMD_HELP;
      var c = CMD[w] || EXE[w] || SHELLSW[w];
      if (!c) return "This command is not supported by the help utility.  Try \"" + argv[1].toUpperCase() + " /?\".";
      return argv[1].toUpperCase() + ": " + c.help;
    }
  };
  CMD.date = {
    help: "Displays or sets the date.",
    run: function (ctx, argv) {
      var d = new Date();
      if (argv[1] === "/t" || argv[1] === "/T") return DAYS[d.getDay()] + " " + dmy();
      return "The current date is: " + DAYS[d.getDay()] + " " + dmy() + "\nEnter the new date: (dd-mm-yy)";
    }
  };
  CMD.time = {
    help: "Displays or sets the system time.",
    run: function (ctx, argv) {
      var d = new Date();
      var t = two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) + "." + two(Math.floor(d.getMilliseconds() / 10));
      if (argv[1] === "/t" || argv[1] === "/T") return t.slice(0, 5);
      return "The current time is: " + t + "\nEnter the new time:";
    }
  };

  /* ---------- dispatch ---------- */
  function notFound(ctx, name) {
    if (shellOf(ctx) === "powershell") {
      return [name + " : The term '" + name + "' is not recognized as the name of a cmdlet, function, script file, or",
        "operable program. Check the spelling of the name, or if a path was included, verify that the path is",
        "correct and try again.",
        "At line:1 char:1",
        "+ " + name,
        "+ " + new Array(name.length + 1).join("~"),
        "    + CategoryInfo          : ObjectNotFound: (" + name + ":String) [], CommandNotFoundException",
        "    + FullyQualifiedErrorId : CommandNotFoundException"].join("\n");
    }
    return "'" + name + "' is not recognized as an internal or external command,\noperable program or batch file.";
  }
  function lookup(ctx, raw) {
    var sh = shellOf(ctx), name = String(raw).toLowerCase();
    if (SHELLSW[name]) return { c: SHELLSW[name], name: name };
    if (sh === "cmd") {
      if (CMD[name]) return { c: CMD[name], name: name };
      if (EXE[name]) return { c: EXE[name], name: name };
      if (EXE[name.replace(/\.exe$/, "")]) return { c: EXE[name.replace(/\.exe$/, "")], name: name };
      return null;
    }
    if (ALIAS[name]) return { c: PS[ALIAS[name]], name: ALIAS[name], alias: name };
    var hit = Object.keys(PS).filter(function (k) { return k.toLowerCase() === name; })[0];
    if (hit) return { c: PS[hit], name: hit };
    if (EXE[name]) return { c: EXE[name], name: name };
    if (EXE[name.replace(/\.exe$/, "")]) return { c: EXE[name.replace(/\.exe$/, "")], name: name };
    return null;
  }
  function normArgs(ctx, argv, sh) {
    return argv.map(function (a, i) {
      if (i === 0) return a;
      a = looksPosix(a) ? toWin(a) : a;
      return sh === "cmd" ? expandPercent(ctx, a) : expandDollarEnv(ctx, a);
    });
  }
  function finish(ctx, r, incomingView) {
    if (r && r.__ps) {
      var view = r.view === undefined ? incomingView : r.view;
      S.pipe = { objs: r.objs, view: view };
      return render(r.objs, view);
    }
    return r;
  }
  function dispatch(ctx, argv, stdin, forceShell) {
    var saved = null;
    if (forceShell && shellOf(ctx) !== forceShell) { saved = shellOf(ctx); setShell(ctx, forceShell); }
    try {
      if (!argv.length) return undefined;
      var sh = shellOf(ctx), found = lookup(ctx, argv[0]);
      if (!found || !found.c) { ctx.err(notFound(ctx, argv[0]) + "\n"); ctx.exit(sh === "cmd" ? 9009 : 1); return undefined; }
      var av = normArgs(ctx, argv, sh);
      if (sh === "powershell" && found.alias && /^(md|mkdir)$/.test(found.alias) &&
        av.join(" ").toLowerCase().indexOf("-itemtype") < 0) av = av.concat(["-ItemType", "Directory"]);
      var incoming = S.pipe;
      S.pipe = null;
      ctx.__in = incoming ? incoming.objs : null;
      ctx.__view = incoming ? incoming.view : undefined;
      var iv = ctx.__view;
      var r = found.c.run(ctx, av, stdin);
      if (r && typeof r.then === "function") return r.then(function (v) { return finish(ctx, v, iv); });
      return finish(ctx, r, iv);
    } finally {
      if (saved) setShell(ctx, saved);
    }
  }

  /* the table the engine sees: one entry per name, dispatching by active shell */
  var ALL = {};
  function addName(n) {
    if (ALL[n]) return;
    ALL[n] = {
      help: (CMD[n] && CMD[n].help) || (EXE[n] && EXE[n].help) ||
        (PS[n] && PS[n].help) || (ALIAS[n] && PS[ALIAS[n]] && PS[ALIAS[n]].help) ||
        (SHELLSW[n] && SHELLSW[n].help) || "",
      run: function (ctx, argv, stdin) { return dispatch(ctx, argv, stdin); }
    };
  }
  /* these five are programs under System32, not cmd built-ins, so PowerShell
     reaches them too (where its own aliases do not shadow them first) */
  ["tree", "findstr", "find", "more", "sort"].forEach(function (n) {
    if (CMD[n]) { EXE[n] = CMD[n]; delete CMD[n]; }
  });
  Object.keys(CMD).forEach(addName);
  Object.keys(EXE).forEach(addName);
  Object.keys(SHELLSW).forEach(addName);
  Object.keys(PS).forEach(addName);
  Object.keys(ALIAS).forEach(addName);

  /* ---------- registration ---------- */
  Term.register({
    id: "windows",
    name: "Windows 11",
    variants: [{ id: "win11", name: "Windows 11 Pro 23H2", host: PCNAME, user: "sayer" }],
    shells: ["cmd", "powershell"],
    caseInsensitive: true,
    backslashEscapes: false,
    /* No /dev here. NUL and CON are reserved names in every folder instead, which is
       what makes `dir > NUL` work from anywhere. */
    devices: { names: { nul: "null", con: "tty" } },
    env: {
      ALLUSERSPROFILE: "C:\\ProgramData",
      APPDATA: "C:\\Users\\sayer\\AppData\\Roaming",
      CommonProgramFiles: "C:\\Program Files\\Common Files",
      COMPUTERNAME: PCNAME,
      ComSpec: "C:\\Windows\\system32\\cmd.exe",
      HOME: "/c/Users/sayer",
      HOMEDRIVE: "C:",
      HOMEPATH: "\\Users\\sayer",
      LOCALAPPDATA: "C:\\Users\\sayer\\AppData\\Local",
      LOGONSERVER: "\\\\" + PCNAME,
      NUMBER_OF_PROCESSORS: "16",
      OS: "Windows_NT",
      Path: "C:\\Windows\\system32;C:\\Windows;C:\\Windows\\System32\\Wbem;C:\\Windows\\System32\\WindowsPowerShell\\v1.0;C:\\Program Files\\Git\\cmd;C:\\Users\\sayer\\AppData\\Local\\Microsoft\\WindowsApps",
      PATHEXT: ".COM;.EXE;.BAT;.CMD;.VBS;.JS;.WSF;.MSC;.PS1",
      PROCESSOR_ARCHITECTURE: "AMD64",
      PROCESSOR_IDENTIFIER: "Intel64 Family 6 Model 186 Stepping 3, GenuineIntel",
      ProgramData: "C:\\ProgramData",
      ProgramFiles: "C:\\Program Files",
      "ProgramFiles(x86)": "C:\\Program Files (x86)",
      PROMPT: "$P$G",
      PUBLIC: "C:\\Users\\Public",
      SystemDrive: "C:",
      SystemRoot: "C:\\Windows",
      TEMP: "C:\\Users\\sayer\\AppData\\Local\\Temp",
      TMP: "C:\\Users\\sayer\\AppData\\Local\\Temp",
      USERDOMAIN: PCNAME,
      USERNAME: "sayer",
      USERPROFILE: "C:\\Users\\sayer",
      windir: "C:\\Windows",
      /* the engine expands $NAME before a command sees it, so these two keep
         $env:VAR and $_ intact for PowerShell to parse itself */
      env: "$env",
      "_": "$_",
      PSVersionTable: "$PSVersionTable"
    },
    fs: function () { return winFs(); },
    motd: function (ctx) {
      S.shell = shellOf(ctx);
      if (shellOf(ctx) === "powershell")
        return ["Windows PowerShell", "Copyright (C) Microsoft Corporation. All rights reserved.", "",
          "Install the latest PowerShell for new features and improvements! https://aka.ms/PSWindows", ""].join("\n");
      return "Microsoft Windows [Version " + WINVER + "]\n(c) Microsoft Corporation. All rights reserved.\n";
    },
    prompt: function (ctx) {
      return (shellOf(ctx) === "powershell" ? "PS " : "") + toWin(ctx.cwd) + "> ";
    },
    notFound: function (ctx, name) { return notFound(ctx, name); },
    commands: ALL
  });
})();
