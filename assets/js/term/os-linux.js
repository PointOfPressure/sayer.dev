/* Linux for the browser terminal. Five distros, GNU coreutils behaviour, real
   error text and exit codes. Registers itself with the engine and touches
   nothing outside its own def. */
(function () {
  "use strict";
  var G = typeof globalThis !== "undefined" ? globalThis : window;
  var Term = G.Term;
  if (!Term || typeof Term.register !== "function") return;

  /* ---------------------------------------------------------------- errors */
  /* The engine owns TermError. Probe for it rather than assume a shape, so a
     later core.js rename cannot take the whole OS down. */
  function fail(msg, code) {
    var T = G.TermError || Term.TermError;
    var e = null;
    if (typeof T === "function") {
      try { e = new T(msg, code); } catch (_) { try { e = T(msg, code); } catch (__) { e = null; } }
    }
    if (!e) e = new Error(msg);
    if (e.code == null) e.code = code == null ? 1 : code;
    e.status = e.code;
    return e;
  }
  function usage(cmd, msg) {
    return fail(cmd + ": " + msg + "\nTry '" + cmd + " --help' for more information.", 1);
  }

  /* ------------------------------------------------------------------ ansi */
  var ESC = "\x1b[";
  function c(code, s) { return ESC + code + "m" + s + ESC + "0m"; }
  var BOLD = "1", DIM = "2", INV = "7";
  var RED = "31", GRN = "32", YEL = "33", BLU = "34", MAG = "35", CYN = "36", WHT = "37";

  /* --------------------------------------------------------------- machine */
  /* One box, five installs. Every command that reports hardware reads this. */
  var HW = {
    cpu: "AMD Ryzen 7 5800X 8-Core Processor",
    cpuShort: "AMD Ryzen 7 5800X",
    cores: 8, threads: 16, mhz: 3800, maxMhz: 4850, minMhz: 2200,
    memMiB: 15918, swapMiB: 2048,
    disk: "nvme0n1", diskSize: "476.9G",
    gpu: "AMD ATI Radeon RX 6600",
    mac: "52:54:00:9b:1f:2a", ip: "10.0.2.15", gw: "10.0.2.1", nic: "enp3s0"
  };

  /* Boot time is fixed for the page load so uptime, top and journalctl agree. */
  var BOOT = Date.now() - (2 * 3600 + 14 * 60 + 9) * 1000;

  /* --------------------------------------------------------------- distros */
  var DISTROS = {
    ubuntu: {
      id: "ubuntu", name: "Ubuntu 24.04", host: "ubuntu", user: "sayer",
      pretty: "Ubuntu 24.04.1 LTS", vname: "Ubuntu", ver: "24.04", code: "noble",
      kernel: "6.8.0-45-generic",
      kver: "#45-Ubuntu SMP PREEMPT_DYNAMIC Fri Aug 30 12:02:04 UTC 2024",
      pm: "apt", logC: "38;5;208", promptStyle: "gnu", pkgCount: 1274, pkgTool: "dpkg",
      shellVer: "5.2.21(1)-release", ash: false, systemd: true,
      libc: "GNU libc 2.39", termFont: "Ubuntu Mono",
      release: [
        'PRETTY_NAME="Ubuntu 24.04.1 LTS"',
        'NAME="Ubuntu"',
        'VERSION_ID="24.04"',
        'VERSION="24.04.1 LTS (Noble Numbat)"',
        "VERSION_CODENAME=noble",
        "ID=ubuntu",
        "ID_LIKE=debian",
        'HOME_URL="https://www.ubuntu.com/"',
        'SUPPORT_URL="https://help.ubuntu.com/"',
        'BUG_REPORT_URL="https://bugs.launchpad.net/ubuntu/"',
        "UBUNTU_CODENAME=noble",
        "LOGO=ubuntu-logo"
      ]
    },
    debian: {
      id: "debian", name: "Debian 12", host: "debian", user: "sayer",
      pretty: "Debian GNU/Linux 12 (bookworm)", vname: "Debian", ver: "12", code: "bookworm",
      kernel: "6.1.0-23-amd64",
      kver: "#1 SMP PREEMPT_DYNAMIC Debian 6.1.99-1 (2024-07-15)",
      pm: "apt", logC: "38;5;197", promptStyle: "gnu", pkgCount: 812, pkgTool: "dpkg",
      shellVer: "5.2.15(1)-release", ash: false, systemd: true,
      libc: "GNU libc 2.36", termFont: "DejaVu Sans Mono",
      release: [
        'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"',
        'NAME="Debian GNU/Linux"',
        'VERSION_ID="12"',
        'VERSION="12 (bookworm)"',
        "VERSION_CODENAME=bookworm",
        "ID=debian",
        'HOME_URL="https://www.debian.org/"',
        'SUPPORT_URL="https://www.debian.org/support"',
        'BUG_REPORT_URL="https://bugs.debian.org/"'
      ]
    },
    arch: {
      id: "arch", name: "Arch Linux", host: "archbox", user: "sayer",
      pretty: "Arch Linux", vname: "Arch", ver: "rolling", code: "rolling",
      kernel: "6.10.6-arch1-1",
      kver: "#1 SMP PREEMPT_DYNAMIC Mon, 19 Aug 2024 17:02:39 +0000",
      pm: "pacman", logC: "38;5;39", promptStyle: "bracket", pkgCount: 693, pkgTool: "pacman",
      shellVer: "5.2.32(1)-release", ash: false, systemd: true,
      libc: "GNU libc 2.40", termFont: "JetBrains Mono",
      release: [
        'NAME="Arch Linux"',
        'PRETTY_NAME="Arch Linux"',
        "ID=arch",
        "BUILD_ID=rolling",
        'ANSI_COLOR="38;2;23;147;209"',
        'HOME_URL="https://archlinux.org/"',
        'DOCUMENTATION_URL="https://wiki.archlinux.org/"',
        'SUPPORT_URL="https://bbs.archlinux.org/"',
        'BUG_REPORT_URL="https://gitlab.archlinux.org/groups/archlinux/-/issues"',
        "LOGO=archlinux-logo"
      ]
    },
    fedora: {
      id: "fedora", name: "Fedora 40", host: "fedora", user: "sayer",
      pretty: "Fedora Linux 40 (Workstation Edition)", vname: "Fedora", ver: "40", code: "",
      kernel: "6.9.7-200.fc40.x86_64",
      kver: "#1 SMP PREEMPT_DYNAMIC Wed Jul  3 15:36:47 UTC 2024",
      pm: "dnf", logC: "38;5;33", promptStyle: "bracket", pkgCount: 1832, pkgTool: "rpm",
      shellVer: "5.2.26(1)-release", ash: false, systemd: true,
      libc: "GNU libc 2.39", termFont: "Adwaita Mono",
      release: [
        'NAME="Fedora Linux"',
        'VERSION="40 (Workstation Edition)"',
        "ID=fedora",
        "VERSION_ID=40",
        'VERSION_CODENAME=""',
        'PLATFORM_ID="platform:f40"',
        'PRETTY_NAME="Fedora Linux 40 (Workstation Edition)"',
        'ANSI_COLOR="0;38;2;60;110;180"',
        "LOGO=fedora-logo-icon",
        'CPE_NAME="cpe:/o:fedoraproject:fedora:40"',
        'HOME_URL="https://fedoraproject.org/"',
        'DOCUMENTATION_URL="https://docs.fedoraproject.org/en-US/fedora/f40/"',
        'SUPPORT_URL="https://ask.fedoraproject.org/"',
        'BUG_REPORT_URL="https://bugzilla.redhat.com/"',
        'DEFAULT_HOSTNAME="fedora"',
        'VARIANT="Workstation Edition"',
        "VARIANT_ID=workstation"
      ]
    },
    alpine: {
      id: "alpine", name: "Alpine Linux", host: "alpine", user: "sayer",
      pretty: "Alpine Linux v3.20", vname: "Alpine", ver: "3.20.2", code: "v3.20",
      kernel: "6.6.44-0-lts",
      kver: "#1-Alpine SMP PREEMPT_DYNAMIC Tue, 20 Aug 2024 07:23:53 +0000",
      pm: "apk", logC: "38;5;31", promptStyle: "ash", pkgCount: 47, pkgTool: "apk",
      shellVer: "1.36.1", ash: true, systemd: false,
      libc: "musl libc (x86_64) 1.2.5", termFont: "monospace",
      release: [
        'NAME="Alpine Linux"',
        "ID=alpine",
        "VERSION_ID=3.20.2",
        'PRETTY_NAME="Alpine Linux v3.20"',
        'HOME_URL="https://alpinelinux.org/"',
        'BUG_REPORT_URL="https://gitlab.alpinelinux.org/alpine/aports/-/issues"'
      ]
    }
  };
  var DEFAULT_D = "ubuntu";

  function D(ctx) {
    var id = (ctx && ctx.variant && ctx.variant.id) || DEFAULT_D;
    return DISTROS[id] || DISTROS[DEFAULT_D];
  }
  /* The distro owns its hostname, so the picker and the prompt agree. */
  function H(ctx) {
    var d = D(ctx);
    return (ctx && ctx.variant && ctx.variant.host) || d.host || (ctx && ctx.host) || "linux";
  }

  /* ------------------------------------------------------------ distro art */
  /* Trimmed versions of the neofetch logos. Colour is applied per line. */
  var LOGOS = {
    ubuntu: [
      "            .-/+oossssoo+/-.",
      "        `:+ssssssssssssssssss+:`",
      "      -+ssssssssssssssssssyyssss+-",
      "    .ossssssssssssssssssdMMMNysssso.",
      "   /ssssssssssshdmmNNmmyNMMMMhssssss/",
      "  +ssssssssshmydMMMMMMMNddddyssssssss+",
      " /sssssssshNMMMyhhyyyyhmNMMMNhssssssss/",
      ".ssssssssdMMMNhsssssssssshNMMMdssssssss.",
      "+sssshhhyNMMNyssssssssssssyNMMMysssssss+",
      "ossyNMMMNyMMhsssssssssssssshmmmhssssssso",
      "ossyNMMMNyMMhsssssssssssssshmmmhssssssso",
      "+sssshhhyNMMNyssssssssssssyNMMMysssssss+",
      ".ssssssssdMMMNhsssssssssshNMMMdssssssss.",
      " /sssssssshNMMMyhhyyyyhdNMMMNhssssssss/",
      "  +sssssssssdmydMMMMMMMMddddyssssssss+",
      "   /ssssssssssshdmNNNNmyNMMMMhssssss/",
      "    .ossssssssssssssssssdMMMNysssso.",
      "      -+sssssssssssssssssyyyssss+-",
      "        `:+ssssssssssssssssss+:`",
      "            .-/+oossssoo+/-."
    ],
    arch: [
      "                   -`",
      "                  .o+`",
      "                 `ooo/",
      "                `+oooo:",
      "               `+oooooo:",
      "               -+oooooo+:",
      "             `/:-:++oooo+:",
      "            `/++++/+++++++:",
      "           `/++++++++++++++:",
      "          `/+++ooooooooooooo/`",
      "         ./ooosssso++osssssso+`",
      "        .oossssso-````/ossssss+`",
      "       -osssssso.      :ssssssso.",
      "      :osssssss/        osssso+++.",
      "     /ossssssss/        +ssssooo/-",
      "   `/ossssso+/:-        -:/+osssso+-",
      "  `+sso+:-`                 `.-/+oso:",
      " `++:.                           `-/+/",
      " .`                                 `/"
    ],
    debian: [
      "       _,met$$$$$gg.",
      "    ,g$$$$$$$$$$$$$$$P.",
      "  ,g$$P\"        \"\"\"Y$$.\".",
      " ,$$P'              `$$$.",
      "',$$P       ,ggs.     `$$b:",
      "`d$$'     ,$P\"'   .    $$$",
      " $$P      d$'     ,    $$P",
      " $$:      $$.   -    ,d$$'",
      " $$;      Y$b._   _,d$P'",
      " Y$$.    `.`\"Y$$$$P\"'",
      " `$$b      \"-.__",
      "  `Y$$",
      "   `Y$$.",
      "     `$$b.",
      "       `Y$$b.",
      "          `\"Y$b._",
      "              `\"\"\""
    ],
    fedora: [
      "             .',;::::;,'.",
      "         .';:cccccccccccc:;,.",
      "      .;cccccccccccccccccccccc;.",
      "    .:cccccccccccccccccccccccccc:.",
      "  .;ccccccccccccc;.:dddl:.;ccccccc;.",
      " .:ccccccccccccc;OWMKOOXMWd;ccccccc:.",
      ".:ccccccccccccc;KMMc;cc;xMMc;ccccccc:.",
      ",cccccccccccccc;MMM.;cc;;WW:;cccccccc,",
      ":cccccccccccccc;MMM.;cccccccccccccccc:",
      ":ccccccc;oxOOOo;MMM0OOk.;cccccccccccc:",
      "cccccc;0MMKxdd:;MMMkddc.;cccccccccccc;",
      "ccccc;XMO';cccc;MMM.;cccccccccccccccc'",
      "ccccc;MMo;ccccc;MMW.;ccccccccccccccc;",
      "ccccc;0MNc.ccc.xMMd;ccccccccccccccc;",
      "cccccc;dNMWXXXWM0:;cccccccccccccc:,",
      "cccccccc;.:odl:.;cccccccccccccc:,.",
      ":cccccccccccccccccccccccccccc:'.",
      ".:cccccccccccccccccccccc:;,..",
      "  '::cccccccccccccc::;,."
    ],
    alpine: [
      "       .hddddddddddddddddddddddh.",
      "      :dddddddddddddddddddddddddd:",
      "     /dddddddddddddddddddddddddddd/",
      "    +dddddddddddddddddddddddddddddd+",
      "  `sdddddddddddddddddddddddddddddddds`",
      " `ydddddddddddd++hdddddddddddddddddddy`",
      ".hddddddddddd+`  `+ddddh:-sdddddddddddh.",
      "hdddddddddd+`      `+y:    .sddddddddddh",
      "ddddddddh+`   `//`   `.`     -sddddddddd",
      "ddddddh+`   `/hddh/`   `:s-    -sddddddd",
      "ddddh+`   `/+/dddddh/`   `+s-    -sddddd",
      "ddd+`   `/o` :dddddddh/`   `oy-    .yddd",
      "hdddyo+ohddyosdddddddddho+oydddy++ohdddh",
      ".hddddddddddddddddddddddddddddddddddddh.",
      " `yddddddddddddddddddddddddddddddddddy`",
      "  `sdddddddddddddddddddddddddddddddds`",
      "    +dddddddddddddddddddddddddddddd+",
      "     /dddddddddddddddddddddddddddd/",
      "      :dddddddddddddddddddddddddd:",
      "       .hddddddddddddddddddddddh."
    ]
  };

  /* ------------------------------------------------------------- packages */
  /* name|version|installed KiB|summary. Real names, plausible versions. */
  var PKGSRC = [
    "bash|5.2.21|1720|GNU Bourne Again SHell",
    "zsh|5.9|2890|shell with lots of features",
    "fish|3.7.1|4520|friendly interactive shell",
    "dash|0.5.12|196|POSIX-compliant shell",
    "tcsh|6.24.10|1280|TENEX C Shell, an enhanced csh",
    "coreutils|9.4|18400|GNU core utilities",
    "findutils|4.9.0|2160|utilities for finding files",
    "grep|3.11|1180|GNU grep, egrep and fgrep",
    "sed|4.9|880|GNU stream editor for filtering text",
    "gawk|5.2.2|3160|GNU awk, a pattern scanning language",
    "diffutils|3.10|1420|file comparison utilities",
    "patch|2.7.6|248|apply a diff file to an original",
    "util-linux|2.39.3|5240|miscellaneous system utilities",
    "procps|4.0.4|1180|utilities that report on processes",
    "psmisc|23.6|920|utilities that use the proc file system",
    "less|590|540|pager program similar to more",
    "man-db|2.12.0|2960|tools for reading manual pages",
    "tar|1.35|3040|GNU version of the tar archiving utility",
    "gzip|1.12|248|GNU compression utility",
    "bzip2|1.0.8|132|high-quality block-sorting compressor",
    "xz-utils|5.6.1|1140|XZ-format compression utilities",
    "zstd|1.5.5|1620|fast lossless compression algorithm",
    "zip|3.0|624|archiver for .zip files",
    "unzip|6.0|380|de-archiver for .zip files",
    "p7zip|17.05|4680|7z file archiver with high compression",
    "vim|9.1.0016|3960|Vi IMproved, a programmer's text editor",
    "neovim|0.9.5|24800|heavily refactored vim fork",
    "nano|7.2|848|small, friendly text editor",
    "emacs|29.3|38200|GNU Emacs editor",
    "micro|2.0.13|9800|modern and intuitive terminal editor",
    "ed|1.19|120|classic UNIX line editor",
    "gcc|13.2.0|38400|GNU C compiler",
    "g++|13.2.0|2140|GNU C++ compiler",
    "clang|18.1.3|94000|C, C++ and Objective-C compiler (LLVM)",
    "make|4.3|1180|utility for directing compilation",
    "cmake|3.28.3|38900|cross-platform build system",
    "ninja-build|1.11.1|380|small build system closest in spirit to Make",
    "meson|1.3.2|4820|high-productivity build system",
    "autoconf|2.71|1980|automatic configure script builder",
    "automake|1.16.5|1620|tool for generating GNU standard Makefiles",
    "libtool|2.4.7|1180|generic library support script",
    "pkg-config|1.8.1|248|manage compile and link flags for libraries",
    "gdb|14.1|11200|GNU debugger",
    "valgrind|3.22.0|38600|instrumentation framework for debugging",
    "strace|6.8|1240|system call tracer",
    "ltrace|0.7.3|380|library call tracer",
    "build-essential|12.10|20|informational list of build-essential packages",
    "git|2.43.0|18400|fast, scalable, distributed revision control",
    "git-lfs|3.4.1|12800|git extension for versioning large files",
    "mercurial|6.6.3|18200|scalable distributed version control",
    "subversion|1.14.3|9800|advanced version control system",
    "tig|2.5.8|624|ncurses-based text-mode interface for git",
    "python3|3.12.3|82|interactive high-level object-oriented language",
    "python3-pip|24.0|4260|Python package installer",
    "python3-venv|3.12.3|24|venv module for python3",
    "python3-numpy|1.26.4|18400|fast array facility for Python",
    "nodejs|20.12.2|118000|evented I/O for V8 javascript",
    "npm|9.2.0|18400|package manager for Node.js",
    "golang|1.22.2|412000|Go programming language compiler",
    "rustc|1.77.2|181000|Rust systems programming language",
    "cargo|1.77.2|24800|Rust package manager",
    "ruby|3.2.3|1180|interpreter of object-oriented scripting language",
    "php|8.3.6|72|server-side HTML-embedded scripting language",
    "openjdk-17-jdk|17.0.11|298000|OpenJDK Development Kit 17",
    "openjdk-21-jdk|21.0.3|312000|OpenJDK Development Kit 21",
    "maven|3.9.6|9800|Java software project management tool",
    "gradle|8.7|118000|Groovy based build system",
    "lua5.4|5.4.6|380|powerful, lightweight scripting language",
    "perl|5.38.2|38200|Larry Wall's Practical Extraction Report Language",
    "sqlite3|3.45.1|1980|command line interface for SQLite 3",
    "curl|8.5.0|540|command line tool for transferring data",
    "wget|1.21.4|1180|retrieves files from the web",
    "rsync|3.2.7|1420|fast, versatile remote file copying tool",
    "openssh-server|9.6p1|2380|secure shell server",
    "openssh-client|9.6p1|4680|secure shell client",
    "net-tools|2.10|980|NET-3 networking toolkit",
    "iproute2|6.1.0|3120|networking and traffic control tools",
    "iputils-ping|20240117|340|tools to test the reachability of hosts",
    "dnsutils|9.18.24|1280|clients provided with BIND",
    "bind9|9.18.24|6420|internet domain name server",
    "nmap|7.94|29800|the network mapper",
    "tcpdump|4.99.4|1620|command line network traffic analyser",
    "traceroute|2.1.5|172|traces the route taken by packets",
    "whois|5.5.22|280|intelligent WHOIS client",
    "netcat-openbsd|1.226|156|TCP/IP swiss army knife",
    "socat|1.8.0|1240|multipurpose relay for bidirectional transfers",
    "mtr|0.95|280|full screen ncurses traceroute tool",
    "iperf3|3.16|180|internet protocol bandwidth measuring tool",
    "ethtool|6.7|380|display or change Ethernet device settings",
    "network-manager|1.46.0|18200|network management framework",
    "dnsmasq|2.90|1180|small caching DNS proxy and DHCP server",
    "openvpn|2.6.9|2840|virtual private network daemon",
    "wireguard-tools|1.0.20210914|180|fast, modern, secure VPN tunnel",
    "nginx|1.24.0|1620|small, powerful, scalable web server",
    "apache2|2.4.58|5480|Apache HTTP Server",
    "postgresql|16.2|48200|object-relational SQL database",
    "mariadb-server|10.11.7|92400|MariaDB database server binaries",
    "redis|7.0.15|11800|persistent key-value database",
    "memcached|1.6.24|380|high-performance memory object caching",
    "rabbitmq-server|3.12.1|32800|AMQP server written in Erlang",
    "mosquitto|2.0.18|1240|MQTT version 5 compatible message broker",
    "haproxy|2.8.5|4280|fast and reliable load balancing proxy",
    "squid|6.6|18400|full featured web proxy cache",
    "postfix|3.8.6|4280|high-performance mail transport agent",
    "dovecot-core|2.3.21|18200|secure POP3/IMAP server",
    "samba|4.19.5|48200|SMB/CIFS file, print and login server",
    "vsftpd|3.0.5|380|lightweight, efficient FTP server",
    "certbot|2.9.0|1180|automatically configure HTTPS using Let's Encrypt",
    "docker.io|24.0.7|142000|Linux container runtime",
    "podman|4.9.3|48200|engine to run OCI-based containers",
    "containerd|1.7.12|118000|daemon to control runC",
    "buildah|1.33.7|38200|tool to build OCI images",
    "ansible|9.2.0|198000|configuration management and deployment",
    "qemu-system-x86|8.2.2|68400|QEMU full system emulation (x86)",
    "libvirt-daemon|10.0.0|22800|virtualisation daemon",
    "virtualbox|7.0.14|182000|x86 virtualisation solution",
    "lxc|5.0.3|4820|Linux Containers userspace tools",
    "htop|3.3.0|508|interactive process viewer",
    "btop|1.3.2|1180|modern and colourful resource monitor",
    "glances|3.4.0|4820|curses-based monitoring tool",
    "iotop|0.6|180|simple top-like I/O monitor",
    "iftop|1.0|180|displays bandwidth usage on an interface",
    "ncdu|1.19|156|ncurses disk usage viewer",
    "tree|2.1.1|136|displays directories as trees",
    "fzf|0.44.1|3820|general-purpose command-line fuzzy finder",
    "ripgrep|14.1.0|4980|recursively search directories for a regex",
    "fd-find|9.0.0|3120|simple, fast alternative to find",
    "bat|0.24.0|4820|cat clone with syntax highlighting",
    "eza|0.18.2|2840|modern replacement for ls",
    "jq|1.7.1|380|lightweight command-line JSON processor",
    "yq|4.40.5|8200|command-line YAML processor",
    "tmux|3.4|1180|terminal multiplexer",
    "screen|4.9.1|1020|terminal multiplexer with VT100 emulation",
    "mc|4.8.30|6820|Midnight Commander, a file manager",
    "ranger|1.9.3|1620|console file manager with vi key bindings",
    "neofetch|7.1.0|352|shows Linux system information with distro logo",
    "fastfetch|2.9.2|1240|fast system information tool",
    "cowsay|3.03|92|configurable talking cow",
    "fortune-mod|3.20|280|provides fortune cookies on demand",
    "figlet|2.2.5|848|make large character ASCII banners",
    "lolcat|100.0.1|56|rainbow colour effect for text",
    "sl|5.02|48|correct you if you type sl instead of ls",
    "cmatrix|2.0|56|simulates the display from The Matrix",
    "asciiquarium|1.1|56|aquarium and sea animation in ASCII art",
    "sudo|1.9.15p5|4820|provide limited super user privileges",
    "tldr|3.2.0|140|simplified community-driven man pages",
    "zoxide|0.9.4|1180|smarter cd command",
    "direnv|2.32.3|4820|per-directory environment loader",
    "entr|5.4|48|run arbitrary commands when files change",
    "xorg|1.21.1|180|X.Org X Window System",
    "gnome-shell|46.0|18400|graphical shell for the GNOME desktop",
    "xfce4|4.18|1180|Xfce metapackage",
    "i3|4.23|1180|improved dynamic tiling window manager",
    "sway|1.9|2840|i3-compatible Wayland compositor",
    "dmenu|5.2|92|dynamic menu for X11",
    "rofi|1.7.5|1620|window switcher, run dialog and dmenu replacement",
    "polybar|3.7.1|3820|fast and easy-to-use status bar",
    "waybar|0.10.0|3120|highly customisable Wayland bar",
    "picom|11.2|380|lightweight compositor for X11",
    "feh|3.10.2|380|imlib2 based image viewer",
    "alacritty|0.13.2|4820|GPU-accelerated terminal emulator",
    "kitty|0.32.2|18400|fast, feature-rich, GPU based terminal",
    "xterm|389|1620|X terminal emulator",
    "firefox|125.0|248000|safe and easy web browser from Mozilla",
    "chromium|124.0|312000|web browser, open-source version of Chrome",
    "thunderbird|115.10|218000|email, RSS and newsgroup client",
    "vlc|3.0.20|48200|multimedia player and streamer",
    "mpv|0.37.0|4820|video player based on MPlayer",
    "ffmpeg|6.1.1|1820|tools for transcoding audio and video",
    "imagemagick|6.9.12|4820|image manipulation programs",
    "gimp|2.10.36|118000|GNU Image Manipulation Program",
    "inkscape|1.2.2|98000|vector-based drawing program",
    "blender|4.0.2|412000|very fast and versatile 3D modeller",
    "obs-studio|30.1.0|48200|recorder and streamer for live video",
    "audacity|3.4.2|38200|fast, cross-platform audio editor",
    "libreoffice|24.2.2|642000|office productivity suite",
    "systemd|255.4|24800|system and service manager",
    "dbus|1.14.10|1180|simple interprocess messaging system",
    "cups|2.4.7|18400|Common UNIX Printing System",
    "bluez|5.72|4820|Bluetooth tools and daemons",
    "pipewire|1.0.5|4820|audio and video processing engine",
    "pulseaudio|16.1|8200|PulseAudio sound server",
    "alsa-utils|1.2.11|2840|utilities for configuring the ALSA sound system",
    "dkms|3.0.11|380|dynamic kernel module support framework",
    "mesa-utils|9.0.0|180|miscellaneous Mesa GL utilities",
    "vulkan-tools|1.3.275|1620|Vulkan utilities and tools",
    "ufw|0.36.2|880|program for managing a netfilter firewall",
    "iptables|1.8.10|2840|administration tools for packet filtering",
    "nftables|1.0.9|1180|Netfilter nftables userspace tools",
    "fail2ban|1.0.2|2140|bans IPs that cause multiple auth errors",
    "logrotate|3.21.0|280|log rotation utility",
    "cron|3.0pl1|180|process scheduling daemon",
    "at|3.2.5|180|delayed job execution and batch processing",
    "rsyslog|8.2312|2840|reliable system and kernel logging daemon",
    "chrony|4.5|1240|versatile implementation of NTP",
    "smartmontools|7.4|1620|control and monitor storage systems",
    "lm-sensors|3.6.0|380|utilities to read temperature and voltage",
    "parted|3.6|920|disk partition manipulator",
    "lvm2|2.03.16|8200|Linux Logical Volume Manager",
    "mdadm|4.3|1180|tool to administer Linux MD arrays (software RAID)",
    "cryptsetup|2.7.0|4820|disk encryption support",
    "btrfs-progs|6.6.3|8200|checksumming copy-on-write filesystem utilities",
    "e2fsprogs|1.47.0|4820|ext2/ext3/ext4 file system utilities",
    "xfsprogs|6.6.0|8200|utilities for managing the XFS filesystem",
    "dosfstools|4.2|180|utilities for making and checking MS-DOS filesystems",
    "ntfs-3g|2022.10.3|1180|read and write NTFS driver for FUSE",
    "rclone|1.66.0|48200|rsync for commercial cloud storage",
    "restic|0.16.4|24800|backup program with deduplication and encryption",
    "borgbackup|1.2.8|8200|deduplicating and compressing backup program",
    "timeshift|24.01|2840|system restore utility"
  ];

  var PKGS = {};      /* name -> {name, ver, kb, desc} */
  (function () {
    for (var i = 0; i < PKGSRC.length; i++) {
      var f = PKGSRC[i].split("|");
      PKGS[f[0]] = { name: f[0], ver: f[1], kb: parseInt(f[2], 10), desc: f[3] };
    }
  })();

  /* Names that differ off the Debian family. Everything else is shared. */
  var PKGALIAS = {
    arch: {
      "apache2": "apache", "docker.io": "docker", "python3": "python",
      "python3-pip": "python-pip", "openssh-server": "openssh",
      "openssh-client": "openssh", "iputils-ping": "iputils",
      "network-manager": "networkmanager", "fortune-mod": "fortune-mod",
      "golang": "go", "openjdk-17-jdk": "jdk17-openjdk", "fd-find": "fd",
      "dnsutils": "bind", "netcat-openbsd": "openbsd-netcat", "cron": "cronie",
      "build-essential": "base-devel", "p7zip": "p7zip", "xz-utils": "xz",
      "qemu-system-x86": "qemu-full", "libvirt-daemon": "libvirt", "redis": "redis"
    },
    fedora: {
      "apache2": "httpd", "docker.io": "moby-engine", "python3-pip": "python3-pip",
      "openssh-server": "openssh-server", "iputils-ping": "iputils",
      "network-manager": "NetworkManager", "golang": "golang",
      "openjdk-17-jdk": "java-17-openjdk", "fd-find": "fd-find",
      "dnsutils": "bind-utils", "netcat-openbsd": "nmap-ncat", "cron": "cronie",
      "build-essential": "make", "mariadb-server": "mariadb-server",
      "net-tools": "net-tools", "docker": "moby-engine"
    },
    alpine: {
      "apache2": "apache2", "docker.io": "docker", "python3": "python3",
      "python3-pip": "py3-pip", "openssh-server": "openssh", "iputils-ping": "iputils",
      "network-manager": "networkmanager", "golang": "go", "fd-find": "fd",
      "dnsutils": "bind-tools", "netcat-openbsd": "netcat-openbsd",
      "cron": "dcron", "build-essential": "build-base", "xz-utils": "xz",
      "man-db": "mandoc", "fortune-mod": "fortune", "python3-numpy": "py3-numpy"
    }
  };

  /* Dependencies pulled in on install. Only where they are real. */
  var DEPS = {
    "nginx": ["nginx-common", "libnginx-mod-http-geoip2"],
    "apache2": ["apache2-bin", "apache2-data", "apache2-utils"],
    "docker.io": ["containerd", "runc", "dns-root-data", "bridge-utils"],
    "postgresql": ["postgresql-16", "postgresql-client-16", "postgresql-common"],
    "mariadb-server": ["mariadb-client", "mariadb-common", "galera-4"],
    "python3-pip": ["python3-setuptools", "python3-wheel"],
    "npm": ["nodejs", "node-cacache", "node-gyp"],
    "build-essential": ["gcc", "g++", "make", "dpkg-dev", "libc6-dev"],
    "vim": ["vim-common", "vim-runtime", "xxd"],
    "neovim": ["libluajit-5.1-2", "libtree-sitter0", "neovim-runtime"],
    "git": ["git-man", "liberror-perl"],
    "htop": ["libnl-3-200", "libnl-genl-3-200"],
    "tmux": ["libevent-core-2.1-7", "libutempter0"],
    "ansible": ["ansible-core", "python3-jinja2", "python3-yaml"],
    "ffmpeg": ["libavcodec60", "libavformat60", "libavfilter9", "libswscale7"],
    "imagemagick": ["imagemagick-6.q16", "libmagickcore-6.q16-6"],
    "openssh-server": ["openssh-sftp-server", "ssh-import-id"],
    "net-tools": [],
    "cowsay": ["cowsay-off"],
    "certbot": ["python3-certbot", "python3-acme", "python3-josepy"],
    "gcc": ["gcc-13", "libgcc-13-dev", "cpp-13"],
    "nodejs": ["libnode109", "nodejs-doc"]
  };

  /* Commands a package puts on PATH. Installing one makes it run. */
  var PROVIDES = {
    "htop": ["htop"], "btop": ["btop"], "tree": ["tree"], "jq": ["jq"],
    "cowsay": ["cowsay"], "figlet": ["figlet"], "fortune-mod": ["fortune"],
    "sl": ["sl"], "ncdu": ["ncdu"], "neofetch": ["neofetch"], "tmux": ["tmux"],
    "ripgrep": ["rg"], "fd-find": ["fdfind"], "bat": ["batcat"], "eza": ["eza"],
    "net-tools": ["ifconfig", "netstat", "route"], "nmap": ["nmap"],
    "git": ["git"], "vim": ["vim", "vi"], "nano": ["nano"], "curl": ["curl"],
    "wget": ["wget"], "cmatrix": ["cmatrix"], "sudo": ["sudo"], "zsh": ["zsh"]
  };

  /* -------------------------------------------------------------- session */
  /* Reset on page load, which is what a fresh boot means here. */
  var S = {
    sudoAt: 0,              /* timestamp of last sudo auth */
    lectured: false,
    killed: {},             /* pid -> true */
    units: null,
    lastCmdTime: 0
  };

  /* ------------------------------------------------------------- utilities */
  function pad(s, n) { s = String(s); while (s.length < n) s += " "; return s; }
  function lpad(s, n) { s = String(s); while (s.length < n) s = " " + s; return s; }
  function rep(s, n) { var o = ""; while (n-- > 0) o += s; return o; }
  function num(s) { var n = parseFloat(s); return isNaN(n) ? 0 : n; }
  function sortNames(a) { return a.sort(function (x, y) { return x < y ? -1 : x > y ? 1 : 0; }); }

  /* Deterministic pseudo-random from a string, so sizes never move around. */
  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h >>> 0;
  }
  function jitter(seed, lo, hi) { return lo + (hash(seed) % (hi - lo + 1)); }

  var ELF = "\x7fELF\x02\x01\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x03\x00>\x00\x01\x00\x00\x00";
  function isElf(t) { return typeof t === "string" && t.slice(0, 4) === "\x7fELF"; }
  var SYM = "\x00@sym:";
  function isSym(t) { return typeof t === "string" && t.slice(0, SYM.length) === SYM; }
  function symTarget(t) { return t.slice(SYM.length); }
  var TARMAGIC = "\x1f\x8b\x08@tar:";
  var GZMAGIC = "\x1f\x8b\x08@gz:";

  /* GNU -h sizes: 4.0K, 12K, 1.1M, one decimal below ten. */
  function hsize(n) {
    var u = ["", "K", "M", "G", "T"], i = 0, v = n;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    if (i === 0) return String(Math.round(v));
    return (v < 9.95 ? (Math.ceil(v * 10) / 10).toFixed(1) : String(Math.ceil(v))) + u[i];
  }
  function dfsize(n) { return hsize(n); }

  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MONF = ["January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December"];
  var DAYF = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  function two(n) { return (n < 10 ? "0" : "") + n; }
  function lsTime(ms) {
    var d = new Date(ms), now = Date.now();
    var recent = (now - ms) < 15552000000 && ms - now < 3600000;
    return MON[d.getMonth()] + " " + lpad(d.getDate(), 2) + " " +
      (recent ? two(d.getHours()) + ":" + two(d.getMinutes()) : lpad(d.getFullYear(), 5));
  }
  function fullTime(ms) {
    var d = new Date(ms);
    var off = -d.getTimezoneOffset(), sg = off < 0 ? "-" : "+";
    off = Math.abs(off);
    return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + " " +
      two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) + "." +
      String(d.getMilliseconds() * 1000000 + 100000000).slice(0, 9) + " " +
      sg + two(Math.floor(off / 60)) + two(off % 60);
  }
  function logTime(ms) {
    var d = new Date(ms);
    return MON[d.getMonth()] + " " + lpad(d.getDate(), 2) + " " +
      two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds());
  }
  /* The zone's short name for that moment, the way date(1) prints it: BST in
     a London summer, GMT in its winter, EST in New York. en-GB knows the
     British names and gives GMT+1 style for the rest, where en-US has them. */
  function zoneName(d) {
    function get(loc) {
      try {
        var p = new Intl.DateTimeFormat(loc, { timeZoneName: "short" }).formatToParts(d);
        for (var i = 0; i < p.length; i++) { if (p[i].type === "timeZoneName") { return p[i].value; } }
      } catch (e) {}
      return "";
    }
    var gb = get("en-GB");
    return /^(GMT|UTC)[+-]/.test(gb) ? (get("en-US") || gb) : (gb || "UTC");
  }

  function clockTime(ms) {
    var d = new Date(ms);
    return two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds());
  }

  /* ------------------------------------------------------------ flag parse */
  /* Local rather than ctx.flags: the OS needs GNU semantics it can rely on,
     including "--" and options that take a value. */
  function parse(argv, valueFlags, longValue) {
    var out = { f: {}, args: [], long: {} }, i = 1, stop = false;
    valueFlags = valueFlags || "";
    for (; i < argv.length; i++) {
      var a = argv[i];
      if (stop || a === "-" || a[0] !== "-" || a.length < 2) { out.args.push(a); continue; }
      if (a === "--") { stop = true; continue; }
      if (a[1] === "-") {
        var body = a.slice(2), eq = body.indexOf("="), k = eq < 0 ? body : body.slice(0, eq);
        var v = eq < 0 ? true : body.slice(eq + 1);
        if (v === true && longValue && longValue.indexOf(k) >= 0 && i + 1 < argv.length) v = argv[++i];
        out.long[k] = v; out.f[k] = v;
        continue;
      }
      for (var j = 1; j < a.length; j++) {
        var ch = a[j];
        if (valueFlags.indexOf(ch) >= 0) {
          var rest = a.slice(j + 1);
          if (rest) { out.f[ch] = rest; }
          else if (i + 1 < argv.length) { out.f[ch] = argv[++i]; }
          else throw usage(argv[0], "option requires an argument -- '" + ch + "'");
          break;
        }
        out.f[ch] = true;
      }
    }
    return out;
  }
  function badOpt(cmd, ch) {
    return fail(cmd + ": invalid option -- '" + ch + "'\nTry '" + cmd + " --help' for more information.", 2);
  }

  /* --------------------------------------------------------- path helpers */
  function P(ctx, p) { return ctx.fs.resolve(ctx.cwd, p == null ? "." : p); }
  function base(p) { var i = p.lastIndexOf("/"); return i < 0 ? p : (p.slice(i + 1) || "/"); }
  function parent(p) { var i = p.lastIndexOf("/"); return i <= 0 ? "/" : p.slice(0, i); }
  function join(a, b) { return a === "/" ? "/" + b : a + "/" + b; }

  /* Privilege lives in the engine: sudo and su set the effective user, and the
     filesystem enforces the rest. */
  function isRoot(ctx) { return ctx.effectiveUser === "root"; }
  function who(ctx) { return ctx.effectiveUser || ctx.user || "sayer"; }
  /* Coreutils word their own refusals, so each one has to know before it tries.
     The engine still enforces the real thing underneath. */
  function writeDenied(ctx, path) {
    if (isRoot(ctx)) return false;
    var st = ctx.fs.stat(path) || ctx.fs.stat(parent(path));
    if (!st) return false;
    return !(st.owner === who(ctx) ? (st.mode & 0o200) : (st.mode & 0o002));
  }

  function sizeOf(ctx, path, st) {
    if (!st) return 0;
    if (st.type === "dir") return 4096;
    if (st.size >= 512) return st.size;
    var t = null;
    try { t = ctx.fs.read(path); } catch (_) { return st.size; }
    if (isElf(t)) return 14000 + (hash(path) % 900000);
    var b = blobSize(t);
    return b == null ? st.size : b;
  }
  /* The engine only refuses a read when neither the owner bit nor the other bit
     is set, so the group case is ours to get right. */
  function canRead(ctx, path, st) {
    if (isRoot(ctx)) return true;
    if (st.owner === who(ctx)) return !!(st.mode & 0o400);   /* 0400 */
    return !!(st.mode & 4);
  }

  /* Read a file the way a coreutils tool does, errors and all. */
  function rd(ctx, arg, cmd, depth) {
    var p = P(ctx, arg), st = ctx.fs.stat(p);
    if (!st) throw fail(cmd + ": " + arg + ": No such file or directory", 1);
    if (st.type === "dir") throw fail(cmd + ": " + arg + ": Is a directory", 1);
    if (!canRead(ctx, p, st)) throw fail(cmd + ": " + arg + ": Permission denied", 1);
    var t = ctx.fs.read(p);
    if (isSym(t) && (depth || 0) < 8) return rd(ctx, symTarget(t), cmd, (depth || 0) + 1);
    return t;
  }
  function lines(t) {
    if (t === "" || t == null) return [];
    var a = t.split("\n");
    if (a.length && a[a.length - 1] === "") a.pop();
    return a;
  }
  /* Files plus stdin, the way every filter behaves. Errors go to stderr and
     set the exit status without stopping the run. */
  function feed(ctx, args, stdin, cmd) {
    var out = [];
    if (!args.length) { out.push({ name: "-", text: stdin == null ? "" : stdin }); return out; }
    for (var i = 0; i < args.length; i++) {
      if (args[i] === "-") { out.push({ name: "-", text: stdin == null ? "" : stdin }); continue; }
      try { out.push({ name: args[i], text: rd(ctx, args[i], cmd) }); }
      catch (e) { ctx.err(e.message); ctx.exit(1); }
    }
    return out;
  }

  /* Glob to regex for find -name, case optional. */
  function globRe(pat, ci) {
    var r = "^";
    for (var i = 0; i < pat.length; i++) {
      var ch = pat[i];
      if (ch === "*") r += "[^/]*";
      else if (ch === "?") r += "[^/]";
      else if ("\\^$.|+()[]{}".indexOf(ch) >= 0) r += "\\" + ch;
      else r += ch;
    }
    return new RegExp(r + "$", ci ? "i" : "");
  }
  /* Basic regular expressions, close enough to POSIX BRE for daily use. */
  function bre(pat) {
    var r = "", i = 0;
    while (i < pat.length) {
      var ch = pat[i];
      if (ch === "\\") {
        var n = pat[i + 1];
        if ("(){}|+?".indexOf(n) >= 0) { r += n; i += 2; continue; }
        r += "\\" + n; i += 2; continue;
      }
      if ("(){}|+?".indexOf(ch) >= 0) { r += "\\" + ch; i++; continue; }
      r += ch; i++;
    }
    return r;
  }
  function mkre(pat, ere, flags) {
    try { return new RegExp(ere ? pat : bre(pat), flags || ""); }
    catch (e) { throw fail("grep: Invalid regular expression", 2); }
  }
  /* Stand-ins for large binary files: they carry their size and what file(1)
     should say about them, so nothing has to store a megabyte of noise. */
  function blob(n, desc) { return "\x00@blob:" + n + ":" + desc; }
  function blobSize(t) {
    if (typeof t !== "string" || t.slice(0, 7) !== "\x00@blob:") return null;
    var m = /^\x00@blob:(\d+):/.exec(t);
    return m ? parseInt(m[1], 10) : null;
  }
  function blobDesc(t) {
    var m = /^\x00@blob:\d+:([\s\S]*)$/.exec(t);
    return m ? m[1] : null;
  }

  /* ------------------------------------------------------------ shell bits */
  function shellOf(ctx) {
    var s = ctx.shell || (ctx.term && ctx.term.shell) || ctx.env.SHELL_NAME || "";
    if (!s && ctx.env.SHELL) s = base(ctx.env.SHELL);
    s = String(s || "bash").toLowerCase();
    if (s.indexOf("zsh") >= 0) return "zsh";
    if (s === "ash" || s === "sh" || s.indexOf("busybox") >= 0) return "ash";
    return "bash";
  }
  function shellVersion(ctx, sh) {
    var d = D(ctx);
    if (sh === "zsh") return "5.9";
    if (sh === "ash") return "1.36.1";
    return d.ash ? "5.2.26(1)-release" : d.shellVer;
  }
  function tilde(ctx, p) {
    var h = ctx.env.HOME || "/home/sayer";
    if (p === h) return "~";
    if (p.indexOf(h + "/") === 0) return "~" + p.slice(h.length);
    return p;
  }

  /* Enough of bash and zsh prompt expansion that a user's own PS1 works. */
  function expandPrompt(ctx, s, sh) {
    var d = D(ctx), now = new Date(), u = who(ctx);
    var out = "", i = 0;
    while (i < s.length) {
      var ch = s[i];
      if (sh !== "zsh" && ch === "\\") {
        var k = s[i + 1]; i += 2;
        switch (k) {
          case "u": out += u; break;
          case "h": out += H(ctx); break;
          case "H": out += H(ctx) + ".local"; break;
          case "w": out += tilde(ctx, ctx.cwd); break;
          case "W": out += ctx.cwd === "/" ? "/" : (tilde(ctx, ctx.cwd) === "~" ? "~" : base(ctx.cwd)); break;
          case "$": out += u === "root" ? "#" : "$"; break;
          case "s": out += sh; break;
          case "n": out += "\n"; break;
          case "t": out += clockTime(Date.now()); break;
          case "T": out += two(((now.getHours() + 11) % 12) + 1) + ":" + two(now.getMinutes()) + ":" + two(now.getSeconds()); break;
          case "A": out += two(now.getHours()) + ":" + two(now.getMinutes()); break;
          case "@": out += two(((now.getHours() + 11) % 12) + 1) + ":" + two(now.getMinutes()) + (now.getHours() < 12 ? "am" : "pm"); break;
          case "d": out += DAY[now.getDay()] + " " + MON[now.getMonth()] + " " + now.getDate(); break;
          case "e": out += "\x1b"; break;
          case "a": break;
          case "j": out += "0"; break;
          case "v": out += shellVersion(ctx, sh).split("(")[0]; break;
          case "V": out += shellVersion(ctx, sh); break;
          case "l": out += "pts/0"; break;
          case "[": case "]": break;
          case "\\": out += "\\"; break;
          default: out += (k === undefined ? "\\" : "\\" + k);
        }
        continue;
      }
      if (sh === "zsh" && ch === "%") {
        var z = s[i + 1]; i += 2;
        switch (z) {
          case "n": out += u; break;
          case "m": out += H(ctx); break;
          case "M": out += H(ctx) + ".local"; break;
          case "~": out += tilde(ctx, ctx.cwd); break;
          case "d": out += ctx.cwd; break;
          case "#": out += u === "root" ? "#" : "%"; break;
          case "%": out += "%"; break;
          case "T": out += two(now.getHours()) + ":" + two(now.getMinutes()); break;
          case "*": out += clockTime(Date.now()); break;
          case "B": out += "\x1b[1m"; break;
          case "b": out += "\x1b[0m"; break;
          case "f": out += "\x1b[0m"; break;
          case "F": {
            var m = /^\{(\w+)\}/.exec(s.slice(i));
            if (m) {
              i += m[0].length;
              var map = { black: 30, red: 31, green: 32, yellow: 33, blue: 34, magenta: 35, cyan: 36, white: 37 };
              out += "\x1b[" + (map[m[1]] || 37) + "m";
            }
            break;
          }
          case "1": {
            if (s[i] === "~") { i++; out += (tilde(ctx, ctx.cwd) === "~" ? "~" : base(ctx.cwd)); }
            break;
          }
          default: out += (z === undefined ? "%" : "%" + z);
        }
        continue;
      }
      out += ch; i++;
    }
    return out;
  }

  function defaultPS1(ctx, sh) {
    var d = D(ctx), root = who(ctx) === "root";
    if (sh === "zsh") {
      var uc = root ? "01;31" : d.promptStyle === "bracket" ? "01;36" : "01;35";
      return "\x1b[" + uc + "m%n@%m\x1b[0m \x1b[01;34m%~\x1b[0m %# ";
    }
    if (d.promptStyle === "ash") return root ? "\\h:\\w# " : "\\h:\\w\\$ ";
    if (d.promptStyle === "bracket") {
      var b = d.id === "fedora" ? "01;34" : "01;36";
      if (root) b = "01;31";
      return "\x1b[" + b + "m[\\u@\\h\x1b[0m \x1b[1m\\W\x1b[0m\x1b[" + b + "m]\x1b[0m\\$ ";
    }
    var user = root ? "01;31" : d.id === "debian" ? "01;37" : "01;32";
    var path = d.id === "debian" ? "01;36" : "01;34";
    return "\x1b[" + user + "m\\u@\\h\x1b[0m:\x1b[" + path + "m\\w\x1b[0m\\$ ";
  }

  /* --------------------------------------------------------------- content */
  function passwd(d) {
    if (d.id === "alpine") {
      return ["root:x:0:0:root:/root:/bin/ash",
        "bin:x:1:1:bin:/bin:/sbin/nologin",
        "daemon:x:2:2:daemon:/sbin:/sbin/nologin",
        "adm:x:3:4:adm:/var/adm:/sbin/nologin",
        "operator:x:11:0:operator:/root:/sbin/nologin",
        "nobody:x:65534:65534:nobody:/:/sbin/nologin",
        "sayer:x:1000:1000:Linux User,,,:/home/sayer:/bin/ash", ""].join("\n");
    }
    var head = ["root:x:0:0:root:/root:/bin/bash",
      "daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin",
      "bin:x:2:2:bin:/bin:/usr/sbin/nologin",
      "sys:x:3:3:sys:/dev:/usr/sbin/nologin",
      "sync:x:4:65534:sync:/bin:/bin/sync",
      "man:x:6:12:man:/var/cache/man:/usr/sbin/nologin",
      "www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin",
      "nobody:x:65534:65534:nobody:/nonexistent:/usr/sbin/nologin",
      "systemd-network:x:998:998:systemd Network Management:/:/usr/sbin/nologin",
      "systemd-resolve:x:997:997:systemd Resolver:/:/usr/sbin/nologin",
      "messagebus:x:100:107::/nonexistent:/usr/sbin/nologin",
      "sshd:x:105:65534::/run/sshd:/usr/sbin/nologin"];
    if (d.id === "arch" || d.id === "fedora") {
      head = ["root:x:0:0:root:/root:/bin/bash",
        "bin:x:1:1:bin:/bin:/usr/bin/nologin",
        "daemon:x:2:2:daemon:/:/usr/bin/nologin",
        "mail:x:8:12:mail:/var/spool/mail:/usr/bin/nologin",
        "ftp:x:14:11:ftp:/srv/ftp:/usr/bin/nologin",
        "http:x:33:33:http:/srv/http:/usr/bin/nologin",
        "nobody:x:65534:65534:Nobody:/:/usr/bin/nologin",
        "dbus:x:81:81:System Message Bus:/:/usr/bin/nologin",
        "systemd-network:x:974:974:systemd Network Management:/:/usr/bin/nologin",
        "sshd:x:975:975:sshd privsep:/:/usr/bin/nologin"];
    }
    head.push("sayer:x:1000:1000:sayer:/home/sayer:/bin/bash");
    head.push("");
    return head.join("\n");
  }

  function groupFile(d) {
    var g = ["root:x:0:", "daemon:x:1:", "bin:x:2:", "sys:x:3:",
      "adm:x:4:sayer", "tty:x:5:", "disk:x:6:", "lp:x:7:", "mail:x:8:",
      "wheel:x:10:sayer", "cdrom:x:24:sayer", "sudo:x:27:sayer",
      "audio:x:29:sayer", "video:x:44:sayer", "plugdev:x:46:sayer",
      "users:x:100:", "nogroup:x:65534:", "docker:x:988:sayer",
      "sayer:x:1000:"];
    if (d.id === "alpine") {
      g = ["root:x:0:root", "bin:x:1:root,bin,daemon", "wheel:x:10:root,sayer",
        "audio:x:18:sayer", "video:x:27:sayer", "users:x:100:sayer",
        "nogroup:x:65533:", "sayer:x:1000:"];
    }
    return g.join("\n") + "\n";
  }

  function bashrc(d) {
    if (d.id === "arch") {
      return ["#", "# ~/.bashrc", "#", "",
        "# If not running interactively, don't do anything",
        "[[ $- != *i* ]] && return", "",
        "alias ls='ls --color=auto'",
        "alias grep='grep --color=auto'",
        "alias ll='ls -lah'",
        "PS1='[\\u@\\h \\W]\\$ '", ""].join("\n");
    }
    if (d.id === "fedora") {
      return ["# .bashrc", "",
        "# Source global definitions",
        "if [ -f /etc/bashrc ]; then",
        "\t. /etc/bashrc",
        "fi", "",
        "# User specific environment",
        "if ! [[ \"$PATH\" =~ \"$HOME/.local/bin:$HOME/bin:\" ]]; then",
        "    PATH=\"$HOME/.local/bin:$HOME/bin:$PATH\"",
        "fi",
        "export PATH", "",
        "# User specific aliases and functions",
        "alias ll='ls -lah'",
        "alias grep='grep --color=auto'", ""].join("\n");
    }
    return ["# ~/.bashrc: executed by bash(1) for non-login shells.", "",
      "# If not running interactively, don't do anything",
      "case $- in",
      "    *i*) ;;",
      "      *) return;;",
      "esac", "",
      "# don't put duplicate lines or lines starting with space in the history.",
      "HISTCONTROL=ignoreboth", "",
      "# append to the history file, don't overwrite it",
      "shopt -s histappend", "",
      "HISTSIZE=1000",
      "HISTFILESIZE=2000", "",
      "# check the window size after each command",
      "shopt -s checkwinsize", "",
      "# set a fancy prompt (non-color, unless we know we \"want\" color)",
      "case \"$TERM\" in",
      "    xterm-color|*-256color) color_prompt=yes;;",
      "esac", "",
      "if [ \"$color_prompt\" = yes ]; then",
      "    PS1='${debian_chroot:+($debian_chroot)}\\[\\033[01;32m\\]\\u@\\h\\[\\033[00m\\]:\\[\\033[01;34m\\]\\w\\[\\033[00m\\]\\$ '",
      "else",
      "    PS1='${debian_chroot:+($debian_chroot)}\\u@\\h:\\w\\$ '",
      "fi",
      "unset color_prompt", "",
      "# enable color support of ls and add handy aliases",
      "if [ -x /usr/bin/dircolors ]; then",
      "    alias ls='ls --color=auto'",
      "    alias grep='grep --color=auto'",
      "fi", "",
      "alias ll='ls -alF'",
      "alias la='ls -A'",
      "alias l='ls -CF'", "",
      "if ! shopt -oq posix; then",
      "  if [ -f /usr/share/bash-completion/bash_completion ]; then",
      "    . /usr/share/bash-completion/bash_completion",
      "  fi",
      "fi", ""].join("\n");
  }

  var ZSHRC = ["# ~/.zshrc", "",
    "HISTFILE=~/.histfile",
    "HISTSIZE=10000",
    "SAVEHIST=10000",
    "setopt appendhistory sharehistory hist_ignore_dups",
    "setopt autocd extendedglob nomatch",
    "unsetopt beep", "",
    "bindkey -e", "",
    "zstyle :compinstall filename '/home/sayer/.zshrc'",
    "autoload -Uz compinit && compinit", "",
    "autoload -U colors && colors",
    "PROMPT='%B%F{magenta}%n@%m%f %F{blue}%~%f %#%b '", "",
    "alias ls='ls --color=auto'",
    "alias ll='ls -lah'",
    "alias grep='grep --color=auto'", ""].join("\n");

  var VIMRC = ["\" ~/.vimrc", "",
    "set nocompatible",
    "syntax on",
    "filetype plugin indent on", "",
    "set number",
    "set relativenumber",
    "set ruler",
    "set showcmd",
    "set incsearch",
    "set hlsearch",
    "set ignorecase",
    "set smartcase", "",
    "set expandtab",
    "set tabstop=2",
    "set shiftwidth=2",
    "set autoindent", "",
    "set scrolloff=4",
    "set backspace=indent,eol,start",
    "set laststatus=2",
    "set wildmenu", "",
    "nnoremap <silent> <C-l> :nohlsearch<CR><C-l>", ""].join("\n");

  /* Kernel ring buffer. dmesg and /var/log/kern.log read the same source. */
  function dmesgLines(d) {
    var t = [
      [0.000000, "Linux version " + d.kernel + " (builder@buildbox) (gcc (GCC) 13.2.1, GNU ld 2.42) " + d.kver],
      [0.000000, "Command line: BOOT_IMAGE=/boot/vmlinuz-" + d.kernel + " root=UUID=2f1e8c4a-9b7d-4c3e-8a15-6f2b9d0e7c31 ro quiet splash"],
      [0.000000, "BIOS-provided physical RAM map:"],
      [0.000000, "BIOS-e820: [mem 0x0000000000000000-0x000000000009fbff] usable"],
      [0.000000, "BIOS-e820: [mem 0x0000000000100000-0x00000000bffdffff] usable"],
      [0.000000, "DMI: Micro-Star International Co., Ltd. MS-7C56/B550M PRO-VDH WIFI, BIOS 2.90 03/22/2024"],
      [0.000000, "x86/fpu: Supporting XSAVE feature 0x001: 'x87 floating point registers'"],
      [0.001204, "smpboot: CPU0: " + HW.cpu + " (family: 0x19, model: 0x21, stepping: 0x0)"],
      [0.014882, "Memory: 15918M/16384M available (18432K kernel code, 2841K rwdata)"],
      [0.052117, "ACPI: Core revision 20230628"],
      [0.104553, "smp: Bringing up secondary CPUs ..."],
      [0.208941, "smp: Brought up 1 node, " + HW.threads + " CPUs"],
      [0.311207, "devtmpfs: initialized"],
      [0.418822, "PCI: Using ACPI for IRQ routing"],
      [0.522104, "clocksource: tsc: mask: 0xffffffffffffffff max_cycles: 0x37e1d0c31c8"],
      [0.744019, "nvme nvme0: pci function 0000:01:00.0"],
      [0.811203, "nvme0n1: p1 p2"],
      [0.902558, "amdgpu 0000:03:00.0: amdgpu: Fetched VBIOS from ROM BAR"],
      [1.014402, "amdgpu: Topology: Add dGPU node [0x73ff:0o4002]"],
      [1.210331, "EXT4-fs (nvme0n1p2): mounted filesystem with ordered data mode. Quota mode: none."],
      [1.408119, "systemd[1]: systemd " + (d.systemd ? "255.4 running in system mode" : "not present") + ""],
      [1.612044, "r8169 0000:04:00.0 " + HW.nic + ": renamed from eth0"],
      [1.884210, "Adding 2097148k swap on /swapfile.  Priority:-2 extents:8 across:2097148k SS"],
      [2.104881, "systemd-journald[418]: Journal started"],
      [2.418003, "audit: type=1400 audit(1723147201.104:2): apparmor=\"STATUS\" operation=\"profile_load\""],
      [3.101442, "r8169 0000:04:00.0 " + HW.nic + ": Link is Up - 1Gbps/Full"],
      [3.204118, "IPv6: ADDRCONF(NETDEV_CHANGE): " + HW.nic + ": link becomes ready"],
      [4.882014, "Bluetooth: Core ver 2.22"],
      [6.114003, "amdgpu 0000:03:00.0: [drm] fb0: amdgpudrmfb frame buffer device"],
      [8.410224, "fbcon: amdgpudrmfb (fb0) is primary device"]
    ];
    if (d.id === "alpine") {
      t[20] = [1.408119, "init: OpenRC 0.53 is starting up Linux " + d.kernel + " (x86_64)"];
      t[23] = [2.104881, "openrc: Starting default runlevel"];
    }
    var out = [];
    for (var i = 0; i < t.length; i++) {
      out.push("[" + lpad(t[i][0].toFixed(6), 12) + "] " + t[i][1]);
    }
    return out;
  }

  function syslogLines(d) {
    var h = d.host, out = [], t = BOOT;
    function L(min, s) { out.push(logTime(t + min * 60000) + " " + h + " " + s); }
    L(0, "systemd[1]: Started Journal Service.");
    L(0, "kernel: Linux version " + d.kernel);
    L(0.2, "systemd[1]: Reached target Basic System.");
    L(0.4, "NetworkManager[812]: <info>  [1723147204.1] dhcp4 (" + HW.nic + "): state changed new lease, address=" + HW.ip);
    L(0.5, "systemd[1]: Started OpenSSH server daemon.");
    L(0.6, "sshd[1024]: Server listening on 0.0.0.0 port 22.");
    L(0.9, "systemd[1]: Reached target Graphical Interface.");
    L(1.2, "systemd[1]: Started Session 1 of User sayer.");
    L(17, "CRON[2841]: (root) CMD (   cd / && run-parts --report /etc/cron.hourly)");
    L(42, "systemd[1]: Starting Daily apt download activities...");
    L(42.1, "systemd[1]: Finished Daily apt download activities.");
    L(61, "kernel: [UFW BLOCK] IN=" + HW.nic + " OUT= SRC=192.168.1.44 DST=" + HW.ip + " PROTO=TCP SPT=51044 DPT=23");
    L(77, "CRON[3120]: (root) CMD (   cd / && run-parts --report /etc/cron.hourly)");
    L(94, "systemd-resolved[904]: Clock change detected. Flushing caches.");
    L(112, "kernel: nvme0n1: I/O error retry count 0");
    L(118, "systemd[1]: Starting Cleanup of Temporary Directories...");
    L(118.1, "systemd[1]: Finished Cleanup of Temporary Directories.");
    L(131, "sayer[3402]: started terminal session on pts/0");
    return out.join("\n") + "\n";
  }

  function authLines(d) {
    var h = d.host, out = [], t = BOOT;
    function L(min, s) { out.push(logTime(t + min * 60000) + " " + h + " " + s); }
    L(0.6, "sshd[1024]: Server listening on 0.0.0.0 port 22.");
    L(1.2, "systemd-logind[884]: New session 1 of user sayer.");
    L(1.2, "login[1102]: pam_unix(login:session): session opened for user sayer(uid=1000) by LOGIN(uid=0)");
    L(31, "sudo:    sayer : TTY=pts/0 ; PWD=/home/sayer ; USER=root ; COMMAND=/usr/bin/apt update");
    L(31, "sudo: pam_unix(sudo:session): session opened for user root(uid=0) by sayer(uid=1000)");
    L(31.1, "sudo: pam_unix(sudo:session): session closed for user root");
    L(58, "sshd[2204]: Invalid user admin from 45.148.10.71 port 51002");
    L(58, "sshd[2204]: Connection closed by invalid user admin 45.148.10.71 port 51002 [preauth]");
    L(102, "systemd-logind[884]: New session 3 of user sayer.");
    return out.join("\n") + "\n";
  }

  /* ------------------------------------------------------------- git repo */
  var GITMSGS = [
    ["first commit: static shell and a stylesheet", 41],
    ["add the projects list and a footer", 33],
    ["drop the web font, ship system stack only", 28],
    ["make the header collapse under 640px", 19],
    ["cache-bust the stylesheet on deploy", 12],
    ["rewrite deploy.sh so it fails loudly", 6],
    ["tighten the card spacing", 2]
  ];
  function sha40(seed) {
    var s = "";
    for (var i = 0; s.length < 40; i++) s += ("0000000" + hash(seed + "#" + i).toString(16)).slice(-8);
    return s.slice(0, 40);
  }
  function gitLog() {
    var out = [], prev = rep("0", 40);
    for (var i = 0; i < GITMSGS.length; i++) {
      var msg = GITMSGS[i][0], days = GITMSGS[i][1];
      var sha = sha40("commit" + i + msg);
      var ts = Math.floor((Date.now() - days * 86400000) / 1000);
      out.push(prev + " " + sha + " sayer <sayer@localhost> " + ts + " +0000\t" +
        (i === 0 ? "commit (initial): " : "commit: ") + msg);
      prev = sha;
    }
    return out.join("\n") + "\n";
  }

  /* --------------------------------------------------------- the fs itself */
  var CMDS = {};      /* filled in below, read here so /usr/bin is honest */
  var EXTRA_BIN = ("[ addgroup adduser apt-cache apt-get apt-key arch awk basename bash chgrp " +
    "chroot cmp comm csplit dircolors dirname dpkg dpkg-query du egrep expand expr factor " +
    "fgrep fmt fold fuser getent gpg groupadd groupdel hexdump hostid iconv install ionice " +
    "join killall last ldd link locale locate logger logname look lsof md5sum mkfifo mknod " +
    "mktemp nice nl nohup nproc numfmt od passwd paste pgrep pidof pinky pkill pmap pr printf " +
    "ptx readlink realpath renice runcon script seq sha1sum sha256sum shred shuf sleep split " +
    "strings stty su sync tac taskset tempfile test timeout tmux truncate tset tty unexpand " +
    "unlink users vdir visudo w watch whereis yes zcat zgrep").split(" ");

  function tree(ctx) {
    var d = D(ctx), t = {}, i;
    function dir_(p, mode, owner) { t[p] = { type: "dir", mode: mode, owner: owner || "root" }; }
    function file_(p, content, mode, owner) {
      t[p] = { type: "file", content: content == null ? "" : content, mode: mode, owner: owner || "root" };
    }
    var HOME = "/home/sayer";

    var top = ["/bin", "/boot", "/dev", "/etc", "/home", "/lib", "/lib64", "/media",
      "/mnt", "/opt", "/proc", "/root", "/run", "/sbin", "/srv", "/sys", "/tmp",
      "/usr", "/var"];
    for (i = 0; i < top.length; i++) dir_(top[i]);
    dir_("/root", 0o700);            /* 0700 */
    dir_("/tmp", 0o1777);             /* 1777 */
    var subs = ["/etc/cron.d", "/etc/default", "/etc/network", "/etc/pam.d",
      "/etc/security", "/etc/skel", "/etc/ssh", "/etc/udev", "/usr/bin",
      "/usr/sbin", "/usr/lib", "/usr/local", "/usr/local/bin", "/usr/share",
      "/usr/share/doc", "/usr/share/man", "/usr/include", "/usr/src", "/var/cache",
      "/var/lib", "/var/lib/sayer-term", "/var/log", "/var/mail",
      "/var/run", "/var/spool", "/var/spool/cron", "/var/tmp", "/var/www",
      "/var/www/html", "/opt/sayer", "/boot/efi", "/home/sayer"];
    if (d.systemd) subs = subs.concat(["/etc/systemd", "/etc/systemd/system", "/var/log/journal"]);
    else subs = subs.concat(["/etc/init.d", "/etc/conf.d", "/etc/runlevels"]);
    if (d.pkgTool === "dpkg") subs = subs.concat(["/etc/apt", "/etc/apt/sources.list.d", "/var/lib/dpkg"]);
    for (i = 0; i < subs.length; i++) dir_(subs[i]);
    dir_(HOME, 0o755, "sayer");

    /* ---- /etc ---- */
    file_("/etc/os-release", d.release.join("\n") + "\n");
    file_("/etc/hostname", d.host + "\n");
    file_("/etc/hosts", ["127.0.0.1\tlocalhost",
      "127.0.1.1\t" + d.host,
      "",
      "# The following lines are desirable for IPv6 capable hosts",
      "::1     ip6-localhost ip6-loopback",
      "fe00::0 ip6-localnet",
      "ff00::0 ip6-mcastprefix",
      "ff02::1 ip6-allnodes",
      "ff02::2 ip6-allrouters", ""].join("\n"));
    file_("/etc/passwd", passwd(d));
    file_("/etc/group", groupFile(d));
    file_("/etc/shadow", ["root:!:19867:0:99999:7:::",
      "daemon:*:19867:0:99999:7:::",
      "bin:*:19867:0:99999:7:::",
      "sayer:$y$j9T$SaLtSaLtSaLtSaLt$notarealhashatallitisatest:19867:0:99999:7:::",
      ""].join("\n"), 0o640);        /* 0640 */
    file_("/etc/fstab", ["# /etc/fstab: static file system information.",
      "#",
      "# <file system> <mount point>   <type>  <options>       <dump>  <pass>",
      "UUID=2f1e8c4a-9b7d-4c3e-8a15-6f2b9d0e7c31 /       ext4    errors=remount-ro 0     1",
      "UUID=B4C2-19F7  /boot/efi       vfat    umask=0077      0       1",
      "/swapfile       none            swap    sw              0       0",
      "tmpfs           /tmp            tmpfs   defaults,noatime,mode=1777 0 0", ""].join("\n"));
    file_("/etc/resolv.conf", d.systemd
      ? ["# This is /run/systemd/resolve/stub-resolv.conf managed by man:systemd-resolved(8).",
        "# Do not edit.",
        "nameserver 127.0.0.53",
        "options edns0 trust-ad",
        "search .", ""].join("\n")
      : ["nameserver 10.0.2.3", "nameserver 1.1.1.1", ""].join("\n"));
    file_("/etc/timezone", "Europe/London\n");
    file_("/etc/machine-id", "9d2f4c81a7b34e6f8c1d05e73b9a2f40\n");
    file_("/etc/shells", ["# /etc/shells: valid login shells",
      "/bin/sh", "/bin/bash", "/usr/bin/bash", "/bin/zsh", "/usr/bin/zsh",
      d.ash ? "/bin/ash" : "/bin/dash", ""].join("\n"));
    file_("/etc/issue", d.pretty + " \\n \\l\n\n");
    file_("/etc/crontab", ["# /etc/crontab: system-wide crontab",
      "SHELL=/bin/sh",
      "PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin",
      "",
      "# m h dom mon dow user  command",
      "17 *\t* * *\troot    cd / && run-parts --report /etc/cron.hourly",
      "25 6\t* * *\troot\ttest -x /usr/sbin/anacron || run-parts --report /etc/cron.daily",
      "47 6\t* * 7\troot\ttest -x /usr/sbin/anacron || run-parts --report /etc/cron.weekly", ""].join("\n"));
    file_("/etc/ssh/sshd_config", ["# See sshd_config(5) for more information.",
      "Include /etc/ssh/sshd_config.d/*.conf",
      "Port 22",
      "PermitRootLogin no",
      "PubkeyAuthentication yes",
      "PasswordAuthentication no",
      "X11Forwarding yes",
      "PrintMotd no",
      "AcceptEnv LANG LC_*",
      "Subsystem\tsftp\t/usr/lib/openssh/sftp-server", ""].join("\n"));

    if (d.id === "ubuntu") {
      file_("/etc/lsb-release", ["DISTRIB_ID=Ubuntu", "DISTRIB_RELEASE=24.04",
        "DISTRIB_CODENAME=noble", 'DISTRIB_DESCRIPTION="Ubuntu 24.04.1 LTS"', ""].join("\n"));
      file_("/etc/apt/sources.list.d/ubuntu.sources", ["Types: deb",
        "URIs: http://archive.ubuntu.com/ubuntu/",
        "Suites: noble noble-updates noble-backports",
        "Components: main universe restricted multiverse",
        "Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg",
        "",
        "Types: deb",
        "URIs: http://security.ubuntu.com/ubuntu/",
        "Suites: noble-security",
        "Components: main universe restricted multiverse",
        "Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg", ""].join("\n"));
    }
    if (d.id === "debian") {
      file_("/etc/apt/sources.list", ["deb http://deb.debian.org/debian bookworm main non-free-firmware",
        "deb-src http://deb.debian.org/debian bookworm main non-free-firmware",
        "",
        "deb http://security.debian.org/debian-security bookworm-security main non-free-firmware",
        "deb http://deb.debian.org/debian bookworm-updates main non-free-firmware", ""].join("\n"));
      file_("/etc/debian_version", "12.6\n");
    }
    if (d.id === "arch") {
      dir_("/etc/pacman.d");
      file_("/etc/pacman.conf", ["#", "# /etc/pacman.conf", "#",
        "[options]",
        "HoldPkg     = pacman glibc",
        "Architecture = auto",
        "CheckSpace",
        "ParallelDownloads = 5",
        "Color",
        "ILoveCandy",
        "SigLevel    = Required DatabaseOptional",
        "LocalFileSigLevel = Optional",
        "",
        "[core]",
        "Include = /etc/pacman.d/mirrorlist",
        "",
        "[extra]",
        "Include = /etc/pacman.d/mirrorlist",
        "",
        "[multilib]",
        "Include = /etc/pacman.d/mirrorlist", ""].join("\n"));
      file_("/etc/pacman.d/mirrorlist", ["##", "## Arch Linux repository mirrorlist", "##", "",
        "Server = https://mirror.bytemark.co.uk/archlinux/$repo/os/$arch",
        "Server = https://mirrors.manchester.m247.com/arch-linux/$repo/os/$arch",
        "Server = https://archlinux.uk.mirror.allworldit.com/archlinux/$repo/os/$arch", ""].join("\n"));
      file_("/etc/arch-release", "");
    }
    if (d.id === "fedora") {
      dir_("/etc/dnf"); dir_("/etc/yum.repos.d");
      file_("/etc/dnf/dnf.conf", ["[main]", "gpgcheck=True", "installonly_limit=3",
        "clean_requirements_on_remove=True", "best=False", "skip_if_unavailable=True",
        "max_parallel_downloads=10", "fastestmirror=True", ""].join("\n"));
      file_("/etc/yum.repos.d/fedora.repo", ["[fedora]",
        "name=Fedora $releasever - $basearch",
        "metalink=https://mirrors.fedoraproject.org/metalink?repo=fedora-$releasever&arch=$basearch",
        "enabled=1",
        "countme=1",
        "type=rpm",
        "gpgcheck=1",
        "gpgkey=file:///etc/pki/rpm-gpg/RPM-GPG-KEY-fedora-$releasever-$basearch", ""].join("\n"));
      file_("/etc/fedora-release", "Fedora release 40 (Forty)\n");
      file_("/etc/redhat-release", "Fedora release 40 (Forty)\n");
    }
    if (d.id === "alpine") {
      dir_("/etc/apk"); dir_("/etc/init.d");
      file_("/etc/apk/repositories", ["https://dl-cdn.alpinelinux.org/alpine/v3.20/main",
        "https://dl-cdn.alpinelinux.org/alpine/v3.20/community", ""].join("\n"));
      file_("/etc/apk/world", ["alpine-base", "busybox", "openrc", "openssh", "vim", ""].join("\n"));
      file_("/etc/alpine-release", "3.20.2\n");
      file_("/etc/inittab", ["# /etc/inittab", "",
        "::sysinit:/sbin/openrc sysinit",
        "::sysinit:/sbin/openrc boot",
        "::wait:/sbin/openrc default",
        "",
        "tty1::respawn:/sbin/getty 38400 tty1", ""].join("\n"));
    }
    file_("/etc/motd", d.id === "alpine"
      ? "Welcome to Alpine!\n\nThe Alpine Wiki contains a large amount of how-to guides and general\ninformation about administrating Alpine systems.\nSee <https://wiki.alpinelinux.org/>.\n\nYou can setup the system with the command: setup-alpine\n\nYou may change this message by editing /etc/motd.\n\n"
      : "");

    /* ---- /var ---- */
    var main = d.systemd ? "/var/log/syslog" : "/var/log/messages";
    if (d.id === "fedora" || d.id === "arch") main = "/var/log/messages";
    file_(main, syslogLines(d));
    file_(d.id === "fedora" ? "/var/log/secure" : "/var/log/auth.log", authLines(d), 0o640);
    file_("/var/log/kern.log", dmesgLines(d).join("\n") + "\n");
    file_("/var/log/boot.log", ["[  OK  ] Started Journal Service.",
      "[  OK  ] Reached target Basic System.",
      "[  OK  ] Started D-Bus System Message Bus.",
      "[  OK  ] Started OpenSSH server daemon.",
      "[  OK  ] Reached target Multi-User System.",
      "[  OK  ] Started Update UTMP about System Runlevel Changes.", ""].join("\n"));
    file_("/var/log/wtmp", blob(29184, "data"));
    file_("/var/log/lastlog", blob(292292, "data"));
    if (d.pkgTool === "dpkg") {
      dir_("/var/log/apt");
      file_("/var/log/dpkg.log", ["2026-07-14 09:12:04 startup archives unpack",
        "2026-07-14 09:12:05 install htop:amd64 <none> 3.3.0-4build1",
        "2026-07-14 09:12:06 status installed htop:amd64 3.3.0-4build1",
        "2026-08-02 18:44:11 startup packages configure",
        "2026-08-02 18:44:12 status installed vim:amd64 2:9.1.0016-1ubuntu7", ""].join("\n"));
      file_("/var/log/apt/history.log", ["Start-Date: 2026-08-02  18:44:02",
        "Commandline: apt upgrade",
        "Upgrade: libssl3:amd64 (3.0.13-0ubuntu3.1, 3.0.13-0ubuntu3.2)",
        "End-Date: 2026-08-02  18:44:19", ""].join("\n"));
      file_("/var/lib/dpkg/status", ["Package: bash",
        "Status: install ok installed",
        "Priority: required",
        "Section: shells",
        "Installed-Size: 1720",
        "Version: 5.2.21-2ubuntu4",
        "Description: GNU Bourne Again SHell", ""].join("\n"));
    }
    if (d.pkgTool === "pacman") {
      file_("/var/log/pacman.log", ["[2026-07-14T09:12:04+0100] [PACMAN] Running 'pacman -Syu'",
        "[2026-07-14T09:12:44+0100] [ALPM] upgraded linux (6.10.5.arch1-1 -> 6.10.6.arch1-1)",
        "[2026-07-14T09:12:48+0100] [ALPM] upgraded systemd (256.4-1 -> 256.5-1)",
        "[2026-08-02T18:44:11+0100] [PACMAN] Running 'pacman -S vim'",
        "[2026-08-02T18:44:13+0100] [ALPM] installed vim (9.1.0698-1)", ""].join("\n"));
    }
    if (d.pkgTool === "rpm") {
      file_("/var/log/dnf.log", ["2026-08-02T18:44:02+0100 INFO --- logging initialized ---",
        "2026-08-02T18:44:03+0100 DDEBUG Command: dnf upgrade ",
        "2026-08-02T18:44:19+0100 INFO Complete!", ""].join("\n"));
    }
    file_("/var/lib/sayer-term/installed", "", 0o644);

    /* ---- binaries ---- */
    var names = Object.keys(CMDS).concat(EXTRA_BIN);
    var seen = {};
    for (i = 0; i < names.length; i++) {
      var n = names[i];
      if (seen[n] || !/^[a-z0-9._-]+$/i.test(n)) continue;
      seen[n] = 1;
      if (GATED[n]) continue;          /* waiting on its package */
      if (!ownedHere(d, n)) continue;  /* another distro's tool */
      file_("/usr/bin/" + n, ELF, 0o755);
    }
    var sbins = "agetty blkid depmod fdisk fsck getty halt insmod ip iptables lsmod mkfs mkswap modprobe poweroff reboot shutdown sulogin swapon sysctl useradd userdel usermod".split(" ");
    for (i = 0; i < sbins.length; i++) file_("/usr/sbin/" + sbins[i], ELF, 0o755);
    var cbins = "bash cat chmod cp date dd df echo ln ls mkdir mv ps pwd rm rmdir sed sh sleep touch uname".split(" ");
    for (i = 0; i < cbins.length; i++) file_("/bin/" + cbins[i], ELF, 0o755);
    file_("/boot/vmlinuz-" + d.kernel, blob(13842944, "Linux kernel x86 boot executable bzImage"), 0o644);
    file_("/boot/initrd.img-" + d.kernel, blob(64821760, "gzip compressed data"), 0o644);

    /* ---- home ---- */
    file_(HOME + "/.bashrc", bashrc(d), 0o644, "sayer");
    file_(HOME + "/.zshrc", ZSHRC, 0o644, "sayer");
    file_(HOME + "/.vimrc", VIMRC, 0o644, "sayer");
    file_(HOME + "/.profile", ["# ~/.profile: executed by the command interpreter for login shells.",
      "",
      "if [ -n \"$BASH_VERSION\" ]; then",
      "    if [ -f \"$HOME/.bashrc\" ]; then",
      "\t. \"$HOME/.bashrc\"",
      "    fi",
      "fi",
      "",
      "if [ -d \"$HOME/.local/bin\" ] ; then",
      "    PATH=\"$HOME/.local/bin:$PATH\"",
      "fi", ""].join("\n"), 0o644, "sayer");
    file_(HOME + "/.bash_logout", ["# ~/.bash_logout: executed by bash(1) when login shell exits.",
      "",
      "if [ \"$SHLVL\" = 1 ]; then",
      "    [ -x /usr/bin/clear_console ] && /usr/bin/clear_console -q",
      "fi", ""].join("\n"), 0o644, "sayer");
    file_(HOME + "/.gitconfig", ["[user]",
      "\tname = sayer",
      "\temail = sayer@localhost",
      "[init]",
      "\tdefaultBranch = main",
      "[core]",
      "\teditor = vim",
      "[alias]",
      "\tst = status -sb",
      "\tlg = log --oneline --graph --decorate", ""].join("\n"), 0o644, "sayer");
    dir_(HOME + "/.ssh", 0o700, "sayer");
    file_(HOME + "/.ssh/id_ed25519", blob(464, "OpenSSH private key"), 0o600, "sayer");
    file_(HOME + "/.ssh/id_ed25519.pub",
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAILq8Y2vN0pQ7hR3wKfMj9dTzVxBnC4sEu1aG6oJXP2rY sayer@" + d.host + "\n",
      0o644, "sayer");
    file_(HOME + "/.ssh/known_hosts", blob(1204, "OpenSSH known hosts file"), 0o644, "sayer");
    file_(HOME + "/.ssh/config", ["Host *",
      "    ServerAliveInterval 60",
      "    AddKeysToAgent yes", ""].join("\n"), 0o600, "sayer");
    var hdirs = ["Desktop", "Documents", "Downloads", "Music", "Pictures", "Public",
      "Templates", "Videos", "projects", ".cache", ".config", ".local", ".local/bin",
      ".local/share"];
    for (i = 0; i < hdirs.length; i++) dir_(HOME + "/" + hdirs[i], 0o755, "sayer");

    file_(HOME + "/Documents/notes.md", ["# Notes", "",
      "## Terminal rewrite", "",
      "The engine parses, the OS answers. Nothing in an OS module reaches into",
      "the engine. That split is the only reason five distros fit in one page.", "",
      "TODO: check whether the pager handles very long ls output.", "",
      "## Machine", "",
      "16 GiB, Ryzen 7, one NVMe. The swapfile is 2 GiB and never touched.", "",
      "## Reminder", "",
      "The passphrase for the backup drive is in the safe, not in this file.", ""].join("\n"), 0o644, "sayer");
    file_(HOME + "/Documents/todo.txt", ["[ ] renew the domain before it lapses",
      "[x] move the logs off the boot volume",
      "[ ] work out why cron.daily runs twice on Sundays",
      "[ ] TODO: rewrite deploy.sh, it swallows errors",
      "[x] buy a second SSD", ""].join("\n"), 0o644, "sayer");
    file_(HOME + "/Documents/reading.md", ["# Reading", "",
      "- The Unix Programming Environment, Kernighan and Pike",
      "- The Art of Unix Programming, Raymond",
      "- Advanced Programming in the UNIX Environment, Stevens",
      "- The Linux Programming Interface, Kerrisk", ""].join("\n"), 0o644, "sayer");
    file_(HOME + "/Downloads/alpine-standard-3.20.2-x86_64.iso",
      blob(191889408, "ISO 9660 CD-ROM filesystem data 'alpine-std 3.20.2 x86_64'"), 0o644, "sayer");
    file_(HOME + "/Downloads/report-q3.pdf", blob(482911, "PDF document, version 1.7"), 0o644, "sayer");
    file_(HOME + "/Downloads/wallpaper.png", blob(2884102, "PNG image data, 3840 x 2160, 8-bit/color RGBA, non-interlaced"), 0o644, "sayer");
    file_(HOME + "/Downloads/install.sh", ["#!/bin/sh",
      "set -eu",
      "echo \"this would install something, if this box had a network\"",
      "exit 0", ""].join("\n"), 0o755, "sayer");
    file_(HOME + "/Pictures/screenshot-2026-08-02.png",
      blob(184220, "PNG image data, 1920 x 1080, 8-bit/color RGB, non-interlaced"), 0o644, "sayer");

    /* ---- projects, one of them a git repo ---- */
    var R = HOME + "/projects/sayer-site";
    dir_(R, 0o755, "sayer");
    dir_(R + "/.git", 0o755, "sayer");
    dir_(R + "/.git/refs", 0o755, "sayer");
    dir_(R + "/.git/refs/heads", 0o755, "sayer");
    dir_(R + "/.git/logs", 0o755, "sayer");
    dir_(R + "/.git/objects", 0o755, "sayer");
    dir_(R + "/src", 0o755, "sayer");
    var log = gitLog(), head = log.trim().split("\n").pop().split(" ")[1];
    file_(R + "/.git/HEAD", "ref: refs/heads/main\n", 0o644, "sayer");
    file_(R + "/.git/refs/heads/main", head + "\n", 0o644, "sayer");
    file_(R + "/.git/logs/HEAD", log, 0o644, "sayer");
    file_(R + "/.git/config", ["[core]",
      "\trepositoryformatversion = 0",
      "\tfilemode = true",
      "\tbare = false",
      "\tlogallrefupdates = true",
      "[branch \"main\"]",
      "\tremote = origin",
      "\tmerge = refs/heads/main", ""].join("\n"), 0o644, "sayer");
    file_(R + "/.gitignore", ["node_modules/", "dist/", "*.log", ".DS_Store", ""].join("\n"), 0o644, "sayer");
    file_(R + "/README.md", ["# sayer-site", "",
      "A hand-written site. No framework, no build step worth the name, no",
      "dependencies. `deploy.sh` copies the tree and busts the cache.", "",
      "## Layout", "",
      "    index.html   the whole front page",
      "    style.css    one stylesheet",
      "    src/util.js  helpers, no exports, loaded with a script tag", "",
      "## Notes", "",
      "TODO: the header still jumps on first paint.", ""].join("\n"), 0o644, "sayer");
    file_(R + "/index.html", ["<!doctype html>",
      "<html lang=\"en\">",
      "<head>",
      "  <meta charset=\"utf-8\">",
      "  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
      "  <title>sayer</title>",
      "  <link rel=\"stylesheet\" href=\"style.css\">",
      "</head>",
      "<body>",
      "  <header class=\"head\"><h1>sayer</h1></header>",
      "  <main id=\"list\"></main>",
      "  <script src=\"src/util.js\"></script>",
      "</body>",
      "</html>", ""].join("\n"), 0o644, "sayer");
    file_(R + "/style.css", [":root {",
      "  --bg: #000;",
      "  --text: #f5f5f7;",
      "  --edge: rgba(255,255,255,.08);",
      "}",
      "",
      "body {",
      "  margin: 0;",
      "  background: var(--bg);",
      "  color: var(--text);",
      "  font: 16px/1.6 system-ui, sans-serif;",
      "}",
      "",
      ".head {",
      "  padding: 48px 24px 24px;",
      "  border-bottom: 1px solid var(--edge);",
      "}", ""].join("\n"), 0o644, "sayer");
    file_(R + "/src/util.js", ["/* helpers, loaded with a script tag */",
      "function qs(sel, root) { return (root || document).querySelector(sel); }",
      "",
      "function debounce(fn, ms) {",
      "  var t;",
      "  return function () {",
      "    var a = arguments, self = this;",
      "    clearTimeout(t);",
      "    t = setTimeout(function () { fn.apply(self, a); }, ms);",
      "  };",
      "}",
      "",
      "/* TODO: this leaks a listener when the list is rebuilt */",
      "function wire(list) {",
      "  list.addEventListener(\"click\", function (e) {",
      "    var card = e.target.closest(\".card\");",
      "    if (card) location.href = card.dataset.href;",
      "  });",
      "}", ""].join("\n"), 0o644, "sayer");
    var tracked = ["README.md", "index.html", "style.css", "src/util.js", ".gitignore"], idx = [];
    for (i = 0; i < tracked.length; i++) idx.push(t[R + "/" + tracked[i]].content.length + "\t" + tracked[i]);
    file_(R + "/.git/index", idx.join("\n") + "\n", 0o644, "sayer");

    dir_(HOME + "/projects/scripts", 0o755, "sayer");
    file_(HOME + "/projects/scripts/backup.sh", ["#!/bin/bash",
      "set -euo pipefail",
      "",
      "SRC=\"$HOME/projects\"",
      "DEST=\"/mnt/backup/$(date +%Y-%m-%d)\"",
      "",
      "if [ ! -d \"$DEST\" ]; then",
      "  mkdir -p \"$DEST\"",
      "fi",
      "",
      "rsync -a --delete --exclude node_modules \"$SRC/\" \"$DEST/\"",
      "echo \"backed up $SRC to $DEST\"", ""].join("\n"), 0o755, "sayer");
    file_(HOME + "/projects/scripts/deploy.sh", ["#!/bin/sh",
      "# TODO: this swallows every error, fix it",
      "cd \"$(dirname \"$0\")/../sayer-site\" || exit 1",
      "rsync -a . /var/www/html/ 2>/dev/null",
      "echo deployed", ""].join("\n"), 0o755, "sayer");
    dir_(HOME + "/projects/snake", 0o755, "sayer");
    file_(HOME + "/projects/snake/main.py", ["#!/usr/bin/env python3",
      "\"\"\"A snake that fits on one screen.\"\"\"",
      "import curses",
      "import random",
      "",
      "",
      "def main(stdscr):",
      "    curses.curs_set(0)",
      "    stdscr.nodelay(True)",
      "    h, w = stdscr.getmaxyx()",
      "    snake = [(h // 2, w // 2)]",
      "    food = (random.randint(1, h - 2), random.randint(1, w - 2))",
      "    dy, dx = 0, 1",
      "    while True:",
      "        key = stdscr.getch()",
      "        if key == ord('q'):",
      "            break",
      "        head = (snake[0][0] + dy, snake[0][1] + dx)",
      "        snake.insert(0, head)",
      "        if head == food:",
      "            food = (random.randint(1, h - 2), random.randint(1, w - 2))",
      "        else:",
      "            snake.pop()",
      "",
      "",
      "if __name__ == '__main__':",
      "    curses.wrapper(main)", ""].join("\n"), 0o755, "sayer");
    file_(HOME + "/projects/snake/README", "Arrow keys move, q quits. TODO: it does not detect self-collision.\n", 0o644, "sayer");

    file_("/var/www/html/index.nginx-debian.html", ["<!DOCTYPE html>",
      "<html>", "<head>", "<title>Welcome to nginx!</title>", "</head>",
      "<body>", "<h1>Welcome to nginx!</h1>",
      "<p>If you see this page, the nginx web server is successfully installed.</p>",
      "</body>", "</html>", ""].join("\n"));
    file_("/opt/sayer/version", "sayer-term 2.0\n");
    return t;
  }

  /* -------------------------------------------------------------- the motd */
  function motd(ctx) {
    var d = D(ctx), last = new Date(Date.now() - 86400000 - 3600000 * 3);
    var lastLine = "Last login: " + DAY[last.getDay()] + " " + MON[last.getMonth()] + " " +
      lpad(last.getDate(), 2) + " " + clockTime(last.getTime()) + " " + last.getFullYear();
    if (d.id === "ubuntu") {
      var when = DAY[new Date().getDay()] + " " + two(new Date().getDate()) + " " +
        MON[new Date().getMonth()] + " " + new Date().getFullYear() + " " + clockTime(Date.now()) + " " + zoneName(new Date());
      return ["Welcome to Ubuntu 24.04.1 LTS (GNU/Linux " + d.kernel + " x86_64)", "",
        " * Documentation:  https://help.ubuntu.com",
        " * Management:     https://landscape.canonical.com",
        " * Support:        https://ubuntu.com/pro", "",
        "  System information as of " + when, "",
        "  System load:  0.08               Processes:               237",
        "  Usage of /:   4.1% of 468.55GB   Users logged in:         1",
        "  Memory usage: 13%                IPv4 address for " + HW.nic + ": " + HW.ip,
        "  Swap usage:   0%", "",
        "0 updates can be applied immediately.", "",
        lastLine + " from 10.0.2.2", ""].join("\n");
    }
    if (d.id === "debian") {
      return ["Linux " + d.host + " " + d.kernel + " " + d.kver + " x86_64", "",
        "The programs included with the Debian GNU/Linux system are free software;",
        "the exact distribution terms for each program are described in the",
        "individual files in /usr/share/doc/*/copyright.", "",
        "Debian GNU/Linux comes with ABSOLUTELY NO WARRANTY, to the extent",
        "permitted by applicable law.",
        lastLine + " from 10.0.2.2", ""].join("\n");
    }
    if (d.id === "fedora") {
      return ["Web console: https://" + d.host + ":9090/ or https://" + HW.ip + ":9090/", "",
        lastLine + " on tty1", ""].join("\n");
    }
    if (d.id === "alpine") {
      return ["Welcome to Alpine!", "",
        "The Alpine Wiki contains a large amount of how-to guides and general",
        "information about administrating Alpine systems.",
        "See <https://wiki.alpinelinux.org/>.", "",
        "You can setup the system with the command: setup-alpine", "",
        "You may change this message by editing /etc/motd.", ""].join("\n");
    }
    /* Arch says nothing. That is the point of Arch. */
    return lastLine + " on tty1\n";
  }
  /* -------------------------------------------------------------- commands */
  /* Commands that only exist once their package is installed. The value is
     the package that provides them. */
  var GATED = {
    htop: "htop", tree: "tree", cowsay: "cowsay", fortune: "fortune-mod",
    btop: "btop", jq: "jq", ncdu: "ncdu", rg: "ripgrep", tmux: "tmux",
    figlet: "figlet", sl: "sl", cmatrix: "cmatrix", eza: "eza", nmap: "nmap"
  };

  function installedPkgs(ctx) {
    var t = "";
    try { t = ctx.fs.read("/var/lib/sayer-term/installed"); } catch (_) { t = ""; }
    return lines(t);
  }
  function haveCmd(ctx, name) {
    if (!GATED[name]) return true;
    return ctx.fs.exists("/usr/bin/" + name);
  }
  function pkgProviding(name) {
    if (GATED[name]) return GATED[name];
    for (var k in PROVIDES) if (PROVIDES[k].indexOf(name) >= 0) return k;
    return null;
  }
  /* What this distro says about a command it does not have. Ubuntu offers the
     package, Fedora offers to install it, the rest just say no. */
  function noCmd(ctx, name) {
    var d = D(ctx), pkg = pkgProviding(name), sh = shellOf(ctx);
    if (pkg && d.id === "ubuntu") {
      return fail("Command '" + name + "' not found, but can be installed with:\n\n" +
        "sudo apt install " + pkgDisplay(ctx, pkg), 127);
    }
    if (pkg && d.id === "fedora") {
      return fail("bash: " + name + ": command not found...\n" +
        "Install package '" + pkgDisplay(ctx, pkg) + "' to provide command '" + name + "'? [N/y] n", 127);
    }
    if (d.id === "alpine") return fail("/bin/ash: " + name + ": not found", 127);
    return fail(sh + ": " + name + ": command not found", 127);
  }
  function need(ctx, name) {
    if (!haveCmd(ctx, name)) throw noCmd(ctx, name);
  }

  /* Is stdout a terminal? Colour and column layout depend on it. */
  /* Colour and column layout only when stdout is a terminal. The engine has
     to tell us: any one of these fields will do. */
  function tty(ctx) {
    if (ctx.isTTY != null) return !!ctx.isTTY;
    if (ctx.tty != null) return !!ctx.tty;
    if (ctx.piped != null) return !ctx.piped;
    if (ctx.pipe != null) return !ctx.pipe;
    if (ctx.stdout && ctx.stdout.isTTY != null) return !!ctx.stdout.isTTY;
    if (ctx.term && ctx.term.isTTY != null) return !!ctx.term.isTTY;
    return true;
  }
  function cols(ctx) { return (ctx.term && ctx.term.cols) || 80; }
  function rows(ctx) { return (ctx.term && ctx.term.rows) || 24; }

  function cmd(name, def) { CMDS[name] = def; }

  /* ------------------------------------------------------------------- ls */
  var LSCOL = {
    dir: "01;34", exe: "01;32", link: "01;36", arc: "01;31", img: "01;35", pipe: "40;33",
    dev: "40;33;01"
  };
  var ARC = /\.(tar|tgz|gz|bz2|xz|zst|zip|7z|rar|deb|rpm|apk|iso)$/i;
  var IMG = /\.(png|jpe?g|gif|bmp|webp|svg|tiff|mp4|mkv|avi|mp3|flac|ogg|wav|pdf)$/i;

  function colourName(ctx, e, path) {
    if (e.type === "dir") return LSCOL.dir;
    if (e.sym) return LSCOL.link;
    if (e.chr) return LSCOL.dev;
    if (ARC.test(e.name)) return LSCOL.arc;
    if (IMG.test(e.name)) return LSCOL.img;
    if (e.st.mode & 0o111) return LSCOL.exe;
    return null;
  }
  function fmtMode(type, m, sym, chr) {
    var r = sym ? "l" : chr ? "c" : type === "dir" ? "d" : "-";
    var bits = ["r", "w", "x"];
    for (var g = 2; g >= 0; g--) {
      var v = (m >> (g * 3)) & 7;
      for (var b = 0; b < 3; b++) r += (v & (4 >> b)) ? bits[b] : "-";
    }
    if (m & 0o4000) r = r.slice(0, 3) + (r[3] === "x" ? "s" : "S") + r.slice(4);
    if (m & 0o1000) r = r.slice(0, 9) + (r[9] === "x" ? "t" : "T");
    return r;
  }
  function entryInfo(ctx, path, name) {
    var st = ctx.fs.stat(path);
    if (!st) return null;
    var e = { name: name, type: st.type, st: st, path: path, sym: st.symlink || null, chr: !!st.chr };
    e.devnode = e.chr || !!st.symlink;   /* nothing under /dev takes up any blocks */
    if (e.chr) { e.rdev = st.major + ", " + lpad(st.minor, 3); }
    if (!e.chr && !e.sym && st.type === "file" && st.size < 512) {
      var t = "";
      try { t = ctx.fs.read(path); } catch (_) { }
      if (isSym(t)) { e.sym = symTarget(t); }
    }
    e.size = e.sym ? e.sym.length : e.chr ? 0 : sizeOf(ctx, path, st);
    e.mtime = st.mtime || Date.now();
    e.mode = st.mode;
    e.owner = st.owner; e.group = st.group;
    e.links = 1;
    if (st.type === "dir") {
      e.links = 2;
      try {
        var kids = ctx.fs.list(path);
        for (var i = 0; i < kids.length; i++) if (kids[i].type === "dir") e.links++;
      } catch (_) { }
    }
    return e;
  }
  function nameSort(a, b) {
    var x = a.name.replace(/^\./, "").toLowerCase(), y = b.name.replace(/^\./, "").toLowerCase();
    if (x === y) return a.name < b.name ? -1 : 1;
    return x < y ? -1 : 1;
  }

  cmd("ls", {
    help: "list directory contents",
    man: "ls [OPTION]... [FILE]...\n\nList information about the FILEs (the current directory by default).\n\n" +
      "  -a, --all          do not ignore entries starting with .\n" +
      "  -A                 do not list implied . and ..\n" +
      "  -d                 list directories themselves, not their contents\n" +
      "  -F                 append an indicator (one of */=@|) to entries\n" +
      "  -h, --human-readable  print sizes like 1K 234M 2G\n" +
      "  -l                 use a long listing format\n" +
      "  -R, --recursive    list subdirectories recursively\n" +
      "  -r, --reverse      reverse order while sorting\n" +
      "  -S                 sort by file size, largest first\n" +
      "  -t                 sort by time, newest first\n" +
      "  -1                 list one file per line\n" +
      "      --color[=WHEN] colour the output (always, auto, never)",
    run: function (ctx, argv) {
      var o;
      /* GNU takes a value for --color only after =, so a bare --color never
         swallows the path that follows it */
      argv = argv.map(function (x) { return x === "--color" ? "--color=always" : x; });
      try { o = parse(argv, "", ["color"]); } catch (e) { throw e; }
      var ok = "aAdFhlRrSt1", f = o.f;
      for (var k in f) {
        if (k.length === 1 && ok.indexOf(k) < 0) throw badOpt("ls", k);
      }
      if (o.long.all) f.a = true;
      if (o.long["almost-all"]) f.A = true;
      if (o.long["human-readable"]) f.h = true;
      if (o.long.reverse) f.r = true;
      if (o.long.recursive) f.R = true;
      /* Every distro aliases ls to --color=auto, so auto is the default here. */
      var when = o.long.color === undefined ? "auto" : (o.long.color === true ? "always" : o.long.color);
      var colour = when === "always" || (when === "auto" && tty(ctx));
      var targets = o.args.length ? o.args : ["."];
      var out = [], code = 0, files = [], dirs = [];

      for (var i = 0; i < targets.length; i++) {
        var p = P(ctx, targets[i]), st = ctx.fs.stat(p);
        if (!st) { ctx.err("ls: cannot access '" + targets[i] + "': No such file or directory"); code = 2; continue; }
        if (st.type === "dir" && !f.d) dirs.push({ arg: targets[i], path: p });
        else files.push(entryInfo(ctx, p, targets[i]));
      }
      if (files.length) { emit(files, null); }
      for (i = 0; i < dirs.length; i++) {
        var many = dirs.length > 1 || files.length || f.R;
        walk(dirs[i].path, dirs[i].arg, many);
      }
      if (code) ctx.exit(code);
      while (out.length && out[out.length - 1] === "") out.pop();
      return out;

      function walk(p, label, header) {
        var list;
        try { list = ctx.fs.list(p); }
        catch (e) { ctx.err("ls: cannot open directory '" + label + "': Permission denied"); code = 2; return; }
        var es = [], j;
        for (j = 0; j < list.length; j++) {
          if (!f.a && !f.A && list[j].name[0] === ".") continue;
          es.push(entryInfo(ctx, join(p, list[j].name), list[j].name));
        }
        if (f.a) {
          es.unshift(entryInfo(ctx, parent(p), ".."));
          es.unshift(entryInfo(ctx, p, "."));
        }
        if (header) { if (out.length) out.push(""); out.push(label + ":"); }
        emit(es, p);
        if (f.R) {
          var subs = [];
          for (j = 0; j < es.length; j++) {
            if (es[j] && es[j].type === "dir" && es[j].name !== "." && es[j].name !== "..") subs.push(es[j].name);
          }
          for (j = 0; j < subs.length; j++) walk(join(p, subs[j]), label === "/" ? "/" + subs[j] : label + "/" + subs[j], true);
        }
      }

      function emit(es, dirPath) {
        es = es.filter(Boolean);
        var head = [], tail = [];
        for (var j = 0; j < es.length; j++) {
          if (es[j].name === "." || es[j].name === "..") head.push(es[j]); else tail.push(es[j]);
        }
        tail.sort(nameSort);
        if (f.t) tail.sort(function (a, b) { return b.mtime - a.mtime; });
        if (f.S) tail.sort(function (a, b) { return b.size - a.size; });
        if (f.r) tail.reverse();
        es = head.concat(tail);
        var names = [], j2;
        for (j2 = 0; j2 < es.length; j2++) names.push(deco(es[j2]));
        if (f.l) {
          if (dirPath) {
            var total = 0;
            for (j2 = 0; j2 < es.length; j2++) total += es[j2].devnode ? 0 : Math.max(4, Math.ceil(es[j2].size / 4096) * 4);
            out.push("total " + total);
          }
          /* a device has no size: ls puts its major and minor numbers there */
          var sizeCell = function (x) { return x.rdev || (f.h ? hsize(x.size) : String(x.size)); };
          var w = { l: 1, o: 1, g: 1, s: 1 };
          for (j2 = 0; j2 < es.length; j2++) {
            w.l = Math.max(w.l, String(es[j2].links).length);
            w.o = Math.max(w.o, es[j2].owner.length);
            w.g = Math.max(w.g, es[j2].group.length);
            w.s = Math.max(w.s, sizeCell(es[j2]).length);
          }
          for (j2 = 0; j2 < es.length; j2++) {
            var e = es[j2];
            /* A symlink always reads as 777, whatever the file behind it is. */
            out.push(fmtMode(e.type, e.sym ? 0o777 : e.mode, e.sym, e.chr) + " " + lpad(e.links, w.l) + " " +
              pad(e.owner, w.o) + " " + pad(e.group, w.g) + " " +
              lpad(sizeCell(e), w.s) + " " + lsTime(e.mtime) + " " +
              names[j2] + (e.sym ? " -> " + e.sym : ""));
          }
          return;
        }
        if (f["1"] || !tty(ctx)) { for (j2 = 0; j2 < names.length; j2++) out.push(names[j2]); return; }
        /* column-major fill, the way GNU ls does it */
        var wide = 0;
        for (j2 = 0; j2 < es.length; j2++) wide = Math.max(wide, plainLen(names[j2]));
        var cw = wide + 2, per = Math.max(1, Math.floor(cols(ctx) / cw));
        if (per >= es.length) { out.push(names.join("  ")); return; }
        var rowsN = Math.ceil(es.length / per);
        for (var r = 0; r < rowsN; r++) {
          var line = "";
          for (var col = 0; col < per; col++) {
            var idx = col * rowsN + r;
            if (idx >= names.length) continue;
            line += names[idx] + rep(" ", Math.max(1, cw - plainLen(names[idx])));
          }
          out.push(line.replace(/\s+$/, ""));
        }
      }
      function deco(e) {
        var n = e.name;
        if (f.F) {
          if (e.type === "dir") n += "/";
          else if (e.sym) n += "@";
          else if (e.mode & 0o111) n += "*";
        }
        if (colour) {
          var cc = colourName(ctx, e, e.path);
          if (cc) n = ESC + cc + "m" + n + ESC + "0m";
        }
        return n;
      }
    }
  });
  function plainLen(s) { return s.replace(/\x1b\[[0-9;]*m/g, "").length; }

  /* ------------------------------------------------------------ navigation */
  cmd("cd", {
    help: "change the working directory",
    run: function (ctx, argv) {
      var t = argv[1];
      if (!t || t === "~") t = ctx.env.HOME || "/home/sayer";
      else if (t === "-") {
        t = ctx.env.OLDPWD || ctx.cwd;
        ctx.env.OLDPWD = ctx.cwd;
        ctx.chdir(t); ctx.env.PWD = ctx.cwd;
        return ctx.cwd;
      }
      var p = P(ctx, t), st = ctx.fs.stat(p);
      if (!st) throw fail("cd: " + argv[1] + ": No such file or directory", 1);
      if (st.type !== "dir") throw fail("cd: " + argv[1] + ": Not a directory", 1);
      ctx.env.OLDPWD = ctx.cwd;
      ctx.chdir(p);
      ctx.env.PWD = ctx.cwd;
    }
  });
  cmd("pwd", { help: "print the working directory", run: function (ctx) { return ctx.cwd; } });

  /* ------------------------------------------------------------------ cat */
  cmd("cat", {
    help: "concatenate files and print on the standard output",
    man: "cat [OPTION]... [FILE]...\n\n  -n, --number     number all output lines\n" +
      "  -b               number nonempty output lines\n  -E               display $ at end of each line\n" +
      "  -s               suppress repeated empty output lines",
    run: function (ctx, argv, stdin) {
      var o = parse(argv), f = o.f, n = 0, out = [];
      var fs2 = feed(ctx, o.args, stdin, "cat");
      for (var i = 0; i < fs2.length; i++) {
        var ls2 = fs2[i].text.split("\n");
        var trailing = ls2.length && ls2[ls2.length - 1] === "";
        if (trailing) ls2.pop();
        for (var j = 0; j < ls2.length; j++) {
          var line = ls2[j];
          if (f.E) line += "$";
          if (f.n) line = lpad(++n, 6) + "\t" + line;
          else if (f.b) line = line === "" ? line : lpad(++n, 6) + "\t" + line;
          out.push(line);
        }
        if (!trailing && ls2.length) out[out.length - 1] += "";
      }
      return out;
    }
  });

  cmd("echo", {
    help: "display a line of text",
    run: function (ctx, argv) {
      var args = argv.slice(1), nl = true, esc = false;
      while (args.length && /^-[neE]+$/.test(args[0])) {
        if (args[0].indexOf("n") > 0) nl = false;
        if (args[0].indexOf("e") > 0) esc = true;
        if (args[0].indexOf("E") > 0) esc = false;
        args.shift();
      }
      var s = args.join(" ");
      if (esc) {
        s = s.replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\r/g, "\r")
          .replace(/\\e/g, "\x1b").replace(/\\a/g, "").replace(/\\0/g, "\x00")
          .replace(/\\\\/g, "\\");
      }
      if (!nl) { ctx.write(s); return; }
      return s;
    }
  });

  /* ---------------------------------------------------------- file making */
  cmd("touch", {
    help: "change file timestamps, creating empty files",
    run: function (ctx, argv) {
      var o = parse(argv, "dt");
      if (!o.args.length) throw fail("touch: missing file operand\nTry 'touch --help' for more information.", 1);
      for (var i = 0; i < o.args.length; i++) {
        var p = P(ctx, o.args[i]), st = ctx.fs.stat(p);
        if (writeDenied(ctx, p)) {
          ctx.err("touch: cannot touch '" + o.args[i] + "': Permission denied"); ctx.exit(1); continue;
        }
        if (st) { if (!o.f.c) { try { ctx.fs.write(p, ctx.fs.read(p)); } catch (_) { } } continue; }
        if (o.f.c) continue;
        if (!ctx.fs.exists(parent(p))) {
          ctx.err("touch: cannot touch '" + o.args[i] + "': No such file or directory"); ctx.exit(1); continue;
        }
        try { ctx.fs.write(p, ""); }
        catch (e) { ctx.err("touch: cannot touch '" + o.args[i] + "': Permission denied"); ctx.exit(1); }
      }
    }
  });

  cmd("mkdir", {
    help: "make directories",
    man: "mkdir [OPTION]... DIRECTORY...\n\n  -p, --parents   no error if existing, make parent directories as needed\n" +
      "  -v, --verbose   print a message for each created directory\n  -m, --mode=MODE set file mode",
    run: function (ctx, argv) {
      var o = parse(argv, "m"), out = [];
      if (o.long.parents) o.f.p = true;
      if (o.long.verbose) o.f.v = true;
      if (!o.args.length) throw fail("mkdir: missing operand\nTry 'mkdir --help' for more information.", 1);
      for (var i = 0; i < o.args.length; i++) {
        var p = P(ctx, o.args[i]);
        if (ctx.fs.exists(p)) {
          if (o.f.p) continue;
          ctx.err("mkdir: cannot create directory '" + o.args[i] + "': File exists"); ctx.exit(1); continue;
        }
        if (writeDenied(ctx, p)) {
          ctx.err("mkdir: cannot create directory '" + o.args[i] + "': Permission denied"); ctx.exit(1); continue;
        }
        if (!o.f.p && !ctx.fs.exists(parent(p))) {
          ctx.err("mkdir: cannot create directory '" + o.args[i] + "': No such file or directory"); ctx.exit(1); continue;
        }
        try {
          ctx.fs.mkdir(p, { parents: !!o.f.p });
          if (o.f.m) ctx.fs.chmod(p, parseInt(o.f.m, 8));
          if (o.f.v) out.push("mkdir: created directory '" + o.args[i] + "'");
        } catch (e) {
          ctx.err("mkdir: cannot create directory '" + o.args[i] + "': " + (e.message || "Permission denied"));
          ctx.exit(1);
        }
      }
      return out;
    }
  });

  cmd("rmdir", {
    help: "remove empty directories",
    run: function (ctx, argv) {
      var o = parse(argv);
      if (!o.args.length) throw fail("rmdir: missing operand", 1);
      for (var i = 0; i < o.args.length; i++) {
        var p = P(ctx, o.args[i]), st = ctx.fs.stat(p);
        if (!st) { ctx.err("rmdir: failed to remove '" + o.args[i] + "': No such file or directory"); ctx.exit(1); continue; }
        if (st.type !== "dir") { ctx.err("rmdir: failed to remove '" + o.args[i] + "': Not a directory"); ctx.exit(1); continue; }
        if (ctx.fs.list(p).length) { ctx.err("rmdir: failed to remove '" + o.args[i] + "': Directory not empty"); ctx.exit(1); continue; }
        ctx.fs.rm(p, {});
      }
    }
  });

  cmd("rm", {
    help: "remove files or directories",
    man: "rm [OPTION]... [FILE]...\n\n  -f, --force      ignore nonexistent files, never prompt\n" +
      "  -r, -R           remove directories and their contents recursively\n" +
      "  -v, --verbose    explain what is being done\n  -d               remove empty directories",
    run: function (ctx, argv) {
      var o = parse(argv), f = o.f, out = [];
      if (o.long.force) f.f = true;
      if (o.long.recursive) f.r = true;
      if (o.long.verbose) f.v = true;
      if (f.R) f.r = true;
      if (!o.args.length) {
        if (f.f) return;
        throw fail("rm: missing operand\nTry 'rm --help' for more information.", 1);
      }
      for (var i = 0; i < o.args.length; i++) {
        var a = o.args[i], p = P(ctx, a), st = ctx.fs.stat(p);
        if (!st) {
          if (!f.f) { ctx.err("rm: cannot remove '" + a + "': No such file or directory"); ctx.exit(1); }
          continue;
        }
        if (st.type === "dir" && !f.r) {
          if (f.d && !ctx.fs.list(p).length) { ctx.fs.rm(p, {}); continue; }
          ctx.err("rm: cannot remove '" + a + "': Is a directory"); ctx.exit(1); continue;
        }
        if (p === "/") { ctx.err("rm: it is dangerous to operate recursively on '/'"); ctx.exit(1); continue; }
        if (writeDenied(ctx, p)) {
          if (!f.f) { ctx.err("rm: cannot remove '" + a + "': Permission denied"); ctx.exit(1); }
          continue;
        }
        try { ctx.fs.rm(p, { recursive: !!f.r }); if (f.v) out.push("removed '" + a + "'"); }
        catch (e) { if (!f.f) { ctx.err("rm: cannot remove '" + a + "': Permission denied"); ctx.exit(1); } }
      }
      return out;
    }
  });

  function copyMove(ctx, argv, move) {
    var name = move ? "mv" : "cp";
    var o = parse(argv, "t"), f = o.f, out = [];
    if (o.long.recursive) f.r = true;
    if (o.long.verbose) f.v = true;
    if (f.R) f.r = true;
    if (o.args.length < 2) {
      throw fail(name + ": missing " + (o.args.length ? "destination file operand after '" + o.args[0] + "'" : "file operand") +
        "\nTry '" + name + " --help' for more information.", 1);
    }
    var dst = o.args.pop(), dstP = P(ctx, dst), dstSt = ctx.fs.stat(dstP);
    var intoDir = dstSt && dstSt.type === "dir";
    if (o.args.length > 1 && !intoDir) {
      throw fail(name + ": target '" + dst + "' is not a directory", 1);
    }
    for (var i = 0; i < o.args.length; i++) {
      var a = o.args[i], p = P(ctx, a), st = ctx.fs.stat(p);
      if (!st) { ctx.err(name + ": cannot stat '" + a + "': No such file or directory"); ctx.exit(1); continue; }
      if (st.type === "dir" && !move && !f.r) {
        ctx.err("cp: -r not specified; omitting directory '" + a + "'"); ctx.exit(1); continue;
      }
      var target = intoDir ? join(dstP, base(p)) : dstP;
      if (target === p) { ctx.err(name + ": '" + a + "' and '" + dst + "' are the same file"); ctx.exit(1); continue; }
      if (writeDenied(ctx, target) || (move && writeDenied(ctx, p))) {
        ctx.err(name + ": cannot create " + (st.type === "dir" ? "directory" : "regular file") +
          " '" + (intoDir ? dst.replace(/\/$/, "") + "/" + base(p) : dst) + "': Permission denied");
        ctx.exit(1); continue;
      }
      if (move && target.indexOf(p + "/") === 0) {
        ctx.err("mv: cannot move '" + a + "' to a subdirectory of itself, '" + dst + "'"); ctx.exit(1); continue;
      }
      try {
        if (move) {
          if (ctx.fs.exists(target)) ctx.fs.rm(target, { recursive: true });
          ctx.fs.mv(p, target);
        } else {
          if (ctx.fs.exists(target) && st.type === "file") ctx.fs.rm(target, {});
          ctx.fs.cp(p, target, { recursive: !!f.r });
        }
        if (f.v) out.push("'" + a + "' -> '" + (intoDir ? dst.replace(/\/$/, "") + "/" + base(p) : dst) + "'");
      } catch (e) {
        ctx.err(name + ": cannot " + (move ? "move" : "create regular file") + " '" + a + "': " + (e.message || "Permission denied"));
        ctx.exit(1);
      }
    }
    return out;
  }
  cmd("cp", { help: "copy files and directories", run: function (ctx, a) { return copyMove(ctx, a, false); } });
  cmd("mv", { help: "move (rename) files", run: function (ctx, a) { return copyMove(ctx, a, true); } });

  cmd("ln", {
    help: "make links between files",
    run: function (ctx, argv) {
      var o = parse(argv), f = o.f;
      if (o.long.symbolic) f.s = true;
      if (o.args.length < 1) throw fail("ln: missing file operand", 1);
      var target = o.args[0], link = o.args.length > 1 ? o.args[1] : base(target);
      var lp = P(ctx, link), lst = ctx.fs.stat(lp);
      if (lst && lst.type === "dir") lp = join(lp, base(target));
      if (ctx.fs.exists(lp) && !f.f) throw fail("ln: failed to create symbolic link '" + link + "': File exists", 1);
      if (writeDenied(ctx, lp)) throw fail("ln: failed to create symbolic link '" + link + "': Permission denied", 1);
      if (!f.s && !ctx.fs.exists(P(ctx, target))) {
        throw fail("ln: failed to access '" + target + "': No such file or directory", 1);
      }
      if (ctx.fs.exists(lp)) ctx.fs.rm(lp, { recursive: true });
      if (f.s) ctx.fs.write(lp, SYM + target);
      else ctx.fs.cp(P(ctx, target), lp, { recursive: false });
    }
  });

  cmd("readlink", {
    help: "print resolved symbolic links",
    run: function (ctx, argv) {
      var o = parse(argv), out = [];
      for (var i = 0; i < o.args.length; i++) {
        var p = P(ctx, o.args[i]), t = "";
        try { t = ctx.fs.read(p); } catch (_) { ctx.exit(1); continue; }
        if (isSym(t)) out.push(o.f.f ? P(ctx, symTarget(t)) : symTarget(t));
        else ctx.exit(1);
      }
      return out;
    }
  });

  /* --------------------------------------------------------- head and tail */
  function headTail(ctx, argv, stdin, isHead) {
    var name = isHead ? "head" : "tail";
    /* head -5 is the old shorthand for head -n 5, and people still type it. */
    argv = argv.map(function (a) { return /^-\d+$/.test(a) ? "-n" + a.slice(1) : a; });
    var o = parse(argv, "nc"), n = 10, byBytes = false, plus = false;
    if (o.f.n != null && o.f.n !== true) {
      var v = String(o.f.n);
      if (v[0] === "+") { plus = true; v = v.slice(1); }
      n = parseInt(v, 10);
      if (isNaN(n)) throw fail(name + ": invalid number of lines: '" + o.f.n + "'", 1);
    }
    if (o.f.c != null && o.f.c !== true) { byBytes = true; n = parseInt(o.f.c, 10); }
    var fsx = feed(ctx, o.args, stdin, name), out = [];
    for (var i = 0; i < fsx.length; i++) {
      if (fsx.length > 1) { if (i) out.push(""); out.push("==> " + fsx[i].name + " <=="); }
      var t = fsx[i].text;
      if (byBytes) { out.push(isHead ? t.slice(0, n) : t.slice(-n)); continue; }
      var ls2 = lines(t);
      var part = isHead ? (plus ? ls2.slice(n - 1) : ls2.slice(0, n))
        : (plus ? ls2.slice(n - 1) : ls2.slice(Math.max(0, ls2.length - n)));
      out = out.concat(part);
    }
    return out;
  }
  cmd("head", {
    help: "output the first part of files",
    man: "head [OPTION]... [FILE]...\n\n  -n, --lines=NUM   print the first NUM lines instead of the first 10\n" +
      "  -c, --bytes=NUM   print the first NUM bytes",
    run: function (ctx, a, s) { return headTail(ctx, a, s, true); }
  });
  cmd("tail", {
    help: "output the last part of files",
    man: "tail [OPTION]... [FILE]...\n\n  -n, --lines=NUM   output the last NUM lines instead of the last 10\n" +
      "  -c, --bytes=NUM   output the last NUM bytes\n  -f                output appended data as the file grows",
    run: function (ctx, argv, stdin) {
      var o = parse(argv, "nc");
      if (!o.f.f && !o.long.follow) return headTail(ctx, argv, stdin, false);
      /* -f: print the tail, then keep the screen open until Ctrl+C. */
      var argv2 = argv.filter(function (x) { return x !== "-f" && x !== "--follow"; });
      var start = headTail(ctx, argv2, stdin, false);
      for (var i = 0; i < start.length; i++) ctx.write(start[i] + "\n");
      var d = D(ctx), target = o.args[0] || "";
      if (!ctx.term || !ctx.term.raw) return;
      return new Promise(function (resolve) {
        var stop = false, ticks = 0;
        var iv = setInterval(function () {
          if (stop) return;
          ticks++;
          ctx.write(logTime(Date.now()) + " " + d.host + " " + followLine(ticks) + "\n");
          if (ticks > 40) { stop = true; clearInterval(iv); resolve(); }
        }, 1400);
        ctx.term.raw(function (k, ev) {
          var key = normKey(k, ev);
          if (key === "^C" || key === "q") { stop = true; clearInterval(iv); resolve(); return false; }
          return true;
        });
      });
      function followLine(n) {
        var pool = [
          "systemd[1]: Started Session " + (3 + n) + " of User sayer.",
          "CRON[" + (3000 + n * 7) + "]: (root) CMD (   cd / && run-parts --report /etc/cron.hourly)",
          "kernel: [UFW BLOCK] IN=" + HW.nic + " SRC=192.168.1." + (20 + n) + " DST=" + HW.ip + " PROTO=TCP DPT=23",
          "systemd-resolved[904]: Using degraded feature set UDP for DNS server 127.0.0.53.",
          "sshd[" + (2200 + n) + "]: Connection closed by 45.148.10.71 port " + (51000 + n) + " [preauth]"
        ];
        return pool[n % pool.length];
      }
    }
  });

  /* ------------------------------------------------------------------- wc */
  cmd("wc", {
    help: "print newline, word and byte counts for each file",
    man: "wc [OPTION]... [FILE]...\n\n  -c, --bytes   print the byte counts\n  -m, --chars   print the character counts\n" +
      "  -l, --lines   print the newline counts\n  -w, --words   print the word counts",
    run: function (ctx, argv, stdin) {
      var o = parse(argv), f = o.f, any = f.l || f.w || f.c || f.m;
      if (o.long.lines) { f.l = true; any = true; }
      if (o.long.words) { f.w = true; any = true; }
      if (o.long.bytes) { f.c = true; any = true; }
      var fsx = feed(ctx, o.args, stdin, "wc"), out = [], tot = [0, 0, 0], showTotal = fsx.length > 1;
      for (var i = 0; i < fsx.length; i++) {
        var t = fsx[i].text;
        /* Count logical lines: a pipe may hand over text with no final
           newline, and the honest answer is still the number of lines. */
        var nl = lines(t).length;
        var wd = t.split(/\s+/).filter(Boolean).length;
        var by = t.length;
        tot[0] += nl; tot[1] += wd; tot[2] += by;
        out.push(row(nl, wd, by, fsx[i].name === "-" && !o.args.length ? "" : fsx[i].name));
      }
      if (showTotal) out.push(row(tot[0], tot[1], tot[2], "total"));
      return out;
      function row(nl, wd, by, name) {
        var parts = [];
        if (!any || f.l) parts.push(lpad(nl, name ? 7 : 0));
        if (!any || f.w) parts.push(lpad(wd, name ? 7 : 0));
        if (!any || f.c || f.m) parts.push(lpad(by, name ? 7 : 0));
        var s = parts.join(" ");
        return name ? s + " " + name : s.replace(/^\s+/, "");
      }
    }
  });

  /* ----------------------------------------------------------------- grep */
  cmd("grep", {
    help: "print lines that match a pattern",
    man: "grep [OPTION]... PATTERN [FILE]...\n\n  -i   ignore case\n  -v   select non-matching lines\n" +
      "  -n   print line number with output lines\n  -r   read all files under each directory\n" +
      "  -E   PATTERN is an extended regular expression\n  -c   print only a count of matching lines\n" +
      "  -l   print only names of files with matches\n  -w   match whole words\n  -q   suppress all normal output",
    run: function (ctx, argv, stdin) {
      var o = parse(argv, "e"), f = o.f;
      if (o.long.recursive) f.r = true;
      if (o.long["ignore-case"]) f.i = true;
      if (o.long["line-number"]) f.n = true;
      if (o.long["invert-match"]) f.v = true;
      var pat = f.e && f.e !== true ? f.e : o.args.shift();
      if (pat == null) throw fail("Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.", 2);
      if (f.w) pat = "\\b(?:" + (f.E ? pat : bre(pat)) + ")\\b";
      var re = mkre(pat, f.E || f.w, f.i ? "i" : "");
      var when = o.long.color === undefined ? "auto" : (o.long.color === true ? "always" : o.long.color);
      var colour = when === "always" || (when === "auto" && tty(ctx));
      var targets = o.args.slice(), out = [], found = false, hadErr = false;

      if (f.r && !targets.length) targets = ["."];
      var files = [];
      if (!targets.length) files.push({ name: "(standard input)", text: stdin == null ? "" : stdin, bare: true });
      for (var i = 0; i < targets.length; i++) collect(targets[i]);
      var many = files.length > 1 || f.r;

      for (i = 0; i < files.length; i++) {
        var ls2 = lines(files[i].text), count = 0;
        for (var j = 0; j < ls2.length; j++) {
          re.lastIndex = 0;
          var m = re.test(ls2[j]);
          if (f.v ? m : !m) continue;
          found = true; count++;
          if (f.q) return ctx.exit(0);
          if (f.l) break;
          if (f.c) continue;
          var line = ls2[j];
          if (colour && !f.v) {
            line = line.replace(new RegExp(re.source, re.flags.indexOf("g") < 0 ? re.flags + "g" : re.flags),
              function (x) { return ESC + "01;31m" + x + ESC + "0m"; });
          }
          var pre = "";
          if (many && !files[i].bare) pre += (colour ? ESC + "35m" + files[i].name + ESC + "0m" + ESC + "36m:" + ESC + "0m" : files[i].name + ":");
          if (f.n) pre += (colour ? ESC + "32m" + (j + 1) + ESC + "0m" + ESC + "36m:" + ESC + "0m" : (j + 1) + ":");
          out.push(pre + line);
        }
        if (f.l && count) out.push(files[i].name);
        if (f.c) out.push((many && !files[i].bare ? files[i].name + ":" : "") + count);
      }
      if (f.q) { ctx.exit(found ? 0 : 1); return; }
      ctx.exit(hadErr ? 2 : found ? 0 : 1);
      return out;

      function collect(arg) {
        var p = P(ctx, arg), st = ctx.fs.stat(p);
        if (!st) { ctx.err("grep: " + arg + ": No such file or directory"); hadErr = true; return; }
        if (st.type === "dir") {
          if (!f.r) { ctx.err("grep: " + arg + ": Is a directory"); return; }
          var kids = ctx.fs.list(p);
          for (var k = 0; k < kids.length; k++) {
            collect(arg === "." ? kids[k].name : arg.replace(/\/$/, "") + "/" + kids[k].name);
          }
          return;
        }
        var t;
        try { t = rd(ctx, arg, "grep"); } catch (e) { ctx.err(e.message); hadErr = true; return; }
        if (isElf(t) || blobSize(t) != null) { return; }
        files.push({ name: arg.replace(/^\.\//, ""), text: t });
      }
    }
  });

  /* ------------------------------------------------------------------ sed */
  cmd("sed", {
    help: "stream editor for filtering and transforming text",
    man: "sed [OPTION]... {script} [FILE]...\n\n  -n            suppress automatic printing of pattern space\n" +
      "  -e SCRIPT     add the script to the commands to be executed\n  -i            edit files in place\n\n" +
      "Supported commands: s/re/replacement/flags, p, d, with optional line or\n/regex/ addresses and ranges.",
    run: function (ctx, argv, stdin) {
      var o = parse(argv, "e"), f = o.f, script = null;
      if (f.e && f.e !== true) script = f.e; else script = o.args.shift();
      if (script == null) throw fail("Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...", 1);
      var progs = compile(script);
      var fsx = feed(ctx, o.args, stdin, "sed"), out = [];
      for (var i = 0; i < fsx.length; i++) {
        var ls2 = lines(fsx[i].text), res = [], inRange = {};
        for (var j = 0; j < ls2.length; j++) {
          var space = ls2[j], del = false, printed = false;
          for (var k = 0; k < progs.length; k++) {
            var pr = progs[k];
            if (!matchAddr(pr, j + 1, space, ls2.length, inRange, k)) continue;
            if (pr.cmd === "s") {
              space = space.replace(pr.re, pr.rep);
            } else if (pr.cmd === "d") { del = true; break; }
            else if (pr.cmd === "p") { res.push(space); printed = true; }
            else if (pr.cmd === "q") { if (!f.n) res.push(space); j = ls2.length; break; }
          }
          if (!del && !f.n) res.push(space);
        }
        if (f.i && fsx[i].name !== "-") {
          ctx.fs.write(P(ctx, fsx[i].name), res.join("\n") + (res.length ? "\n" : ""));
        } else out = out.concat(res);
      }
      return out;

      function compile(src) {
        var parts = src.split(/\n|;(?![^\/]*\/[a-z]*$)/), progs = [];
        /* Splitting on ; is wrong inside s///, so rebuild those. */
        parts = [];
        var buf = "", depth = false;
        for (var i2 = 0; i2 < src.length; i2++) {
          var ch = src[i2];
          if (ch === "\\") { buf += ch + (src[++i2] || ""); continue; }
          if (ch === "/") depth = !depth;
          if ((ch === ";" || ch === "\n") && !depth) { if (buf.trim()) parts.push(buf.trim()); buf = ""; continue; }
          buf += ch;
        }
        if (buf.trim()) parts.push(buf.trim());
        for (i2 = 0; i2 < parts.length; i2++) progs.push(one(parts[i2]));
        return progs;
      }
      function one(s) {
        var p = { addr: null, addr2: null, cmd: null };
        var m = /^(\d+|\$|\/(?:\\.|[^\/])*\/)(?:,(\d+|\$|\/(?:\\.|[^\/])*\/))?\s*/.exec(s);
        if (m) { p.addr = m[1]; p.addr2 = m[2] || null; s = s.slice(m[0].length); }
        if (s[0] === "s") {
          var sep = s[1], i2 = 2, pat = "", rep = "", stage = 0;
          for (; i2 < s.length; i2++) {
            var ch = s[i2];
            if (ch === "\\" && s[i2 + 1] === sep) { (stage ? rep += sep : pat += sep); i2++; continue; }
            if (ch === "\\") { (stage ? rep += ch + s[i2 + 1] : pat += ch + s[i2 + 1]); i2++; continue; }
            if (ch === sep) { stage++; if (stage === 2) { i2++; break; } continue; }
            if (stage === 0) pat += ch; else rep += ch;
          }
          if (stage < 2) throw fail("sed: -e expression #1, char " + s.length + ": unterminated `s' command", 1);
          var flags = s.slice(i2).replace(/[^gim0-9]/g, ""), g = flags.indexOf("g") >= 0;
          p.cmd = "s";
          p.re = mkre(pat, false, (g ? "g" : "") + (flags.indexOf("i") >= 0 ? "i" : ""));
          p.rep = rep.replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/&/g, "$&").replace(/\\(\d)/g, "$$$1");
          return p;
        }
        if (/^[pdq]$/.test(s.trim())) { p.cmd = s.trim(); return p; }
        throw fail("sed: -e expression #1, char 1: unknown command: `" + (s[0] || "") + "'", 1);
      }
      function hit(a, n, line, last) {
        if (a === "$") return n === last;
        if (/^\d+$/.test(a)) return n === parseInt(a, 10);
        return mkre(a.slice(1, -1), false, "").test(line);
      }
      function matchAddr(p, n, line, last, state, key) {
        if (!p.addr) return true;
        if (!p.addr2) return hit(p.addr, n, line, last);
        if (state[key]) {
          if (hit(p.addr2, n, line, last)) state[key] = false;
          return true;
        }
        if (hit(p.addr, n, line, last)) { state[key] = !hit(p.addr2, n, line, last); return true; }
        return false;
      }
    }
  });
  /* --------------------------------------------------------- key handling */
  /* raw() may hand us a string or a KeyboardEvent. Normalise both to tokens. */
  function normKey(k, ev) {
    var s = typeof k === "string" ? k : "";
    var e = (k && typeof k === "object") ? k : ev;
    if (!s && e && (e.key || e.key === "")) {
      var key = e.key;
      if ((e.ctrlKey || e.ctrl) && key.length === 1 && /[a-z]/i.test(key)) return "^" + key.toUpperCase();
      var map = {
        ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
        Enter: "enter", Backspace: "bs", Escape: "esc", Tab: "tab", Delete: "del",
        Home: "home", End: "end", PageUp: "pgup", PageDown: "pgdn"
      };
      if (map[key]) return map[key];
      return key.length === 1 ? key : "";
    }
    if (!s) return "";
    var seq = {
      "\x1b[A": "up", "\x1b[B": "down", "\x1b[C": "right", "\x1b[D": "left",
      "\x1b[H": "home", "\x1b[F": "end", "\x1b[3~": "del", "\x1b[5~": "pgup",
      "\x1b[6~": "pgdn", "\x1bOA": "up", "\x1bOB": "down", "\x1bOC": "right", "\x1bOD": "left"
    };
    if (seq[s]) return seq[s];
    if (s === "\r" || s === "\n") return "enter";
    if (s === "\x7f" || s === "\b") return "bs";
    if (s === "\x1b") return "esc";
    if (s === "\t") return "tab";
    var cc = s.charCodeAt(0);
    if (cc > 0 && cc < 27) return "^" + String.fromCharCode(cc + 64);
    return s;
  }

  /* Run another command from inside one. xargs, sudo and find -exec need it. */
  function dispatch(ctx, argv, stdin) {
    var name = argv[0];
    if (CMDS[name]) { need(ctx, name); return CMDS[name].run(ctx, argv, stdin); }
    if (typeof ctx.run === "function") return ctx.run(argv.join(" "), stdin);
    throw noCmd(ctx, name);
  }

  /* ------------------------------------------------------------------ awk */
  /* Field printing, patterns, and enough expression handling to be useful.
     Not a complete awk and does not pretend to be. */
  function awkRun(ctx, prog, fields, sep) {
    var vars = { NR: 0, NF: 0, FS: sep || " ", OFS: " ", FILENAME: "" };
    var rules = awkParse(prog);
    var out = [];
    var i;
    for (i = 0; i < rules.length; i++) if (rules[i].pat === "BEGIN") runAction(rules[i], []);
    for (var r = 0; r < fields.length; r++) {
      var line = fields[r];
      var f = splitFields(line, vars.FS);
      vars.NR++; vars.NF = f.length;
      for (i = 0; i < rules.length; i++) {
        var rule = rules[i];
        if (rule.pat === "BEGIN" || rule.pat === "END") continue;
        if (rule.pat && !truthy(evalExpr(rule.pat, f, line, vars))) continue;
        runAction(rule, f, line);
      }
    }
    for (i = 0; i < rules.length; i++) if (rules[i].pat === "END") runAction(rules[i], []);
    return out;

    function runAction(rule, f, line) {
      if (!rule.act) { out.push(line == null ? "" : line); return; }
      var stmts = splitStmts(rule.act);
      for (var s = 0; s < stmts.length; s++) {
        var st = stmts[s].trim();
        if (!st) continue;
        var m = /^print\b(.*)$/.exec(st);
        if (m) {
          var body = m[1].trim();
          if (!body) { out.push(line == null ? "" : line); continue; }
          var parts = splitTop(body, ","), vals = [];
          for (var p = 0; p < parts.length; p++) vals.push(str(evalExpr(parts[p], f, line, vars)));
          out.push(vals.join(vars.OFS));
          continue;
        }
        m = /^printf\b(.*)$/.exec(st);
        if (m) {
          var ps = splitTop(m[1].trim(), ","), fmt = str(evalExpr(ps.shift(), f, line, vars)), ai = 0;
          out.push(fmt.replace(/%-?\d*\.?\d*[sdifgc%]/g, function (spec) {
            if (spec === "%%") return "%";
            var v = evalExpr(ps[ai++] || "\"\"", f, line, vars);
            if (/[dic]$/.test(spec)) return String(Math.round(num(v)));
            if (/[fg]$/.test(spec)) {
              var dm = /\.(\d+)/.exec(spec);
              return num(v).toFixed(dm ? parseInt(dm[1], 10) : 6);
            }
            return str(v);
          }).replace(/\\n/g, "\n").replace(/\\t/g, "\t"));
          continue;
        }
        m = /^([A-Za-z_]\w*)\s*(\+=|-=|\*=|\/=|=)\s*([\s\S]+)$/.exec(st);
        if (m) {
          var v2 = evalExpr(m[3], f, line, vars), cur = vars[m[1]];
          if (m[2] === "=") vars[m[1]] = v2;
          else if (m[2] === "+=") vars[m[1]] = num(cur) + num(v2);
          else if (m[2] === "-=") vars[m[1]] = num(cur) - num(v2);
          else if (m[2] === "*=") vars[m[1]] = num(cur) * num(v2);
          else vars[m[1]] = num(cur) / num(v2);
          continue;
        }
        m = /^([A-Za-z_]\w*)\+\+$/.exec(st);
        if (m) { vars[m[1]] = num(vars[m[1]]) + 1; continue; }
        if (/^next$/.test(st)) return;
        evalExpr(st, f, line, vars);
      }
    }
    function splitStmts(s) { return splitTop(s, ";").concat(); }
    function splitFields(line, fs) {
      if (fs === " ") return line.split(/\s+/).filter(function (x) { return x !== ""; });
      if (fs.length === 1) return line.split(fs);
      return line.split(new RegExp(fs));
    }
    function truthy(v) {
      if (typeof v === "number") return v !== 0;
      if (typeof v === "boolean") return v;
      return v != null && v !== "" && v !== "0";
    }
    function str(v) {
      if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 1000000) / 1000000);
      if (typeof v === "boolean") return v ? "1" : "0";
      return v == null ? "" : String(v);
    }
    function evalExpr(src, f, line, vars2) {
      var toks = awkTok(src), pos = 0;
      var v = orExpr();
      return v;
      function peek() { return toks[pos]; }
      function take() { return toks[pos++]; }
      function orExpr() {
        var a = andExpr();
        while (peek() === "||") { take(); var b = andExpr(); a = (truthy(a) || truthy(b)) ? 1 : 0; }
        return a;
      }
      function andExpr() {
        var a = notExpr();
        while (peek() === "&&") { take(); var b = notExpr(); a = (truthy(a) && truthy(b)) ? 1 : 0; }
        return a;
      }
      function notExpr() {
        if (peek() === "!") { take(); return truthy(notExpr()) ? 0 : 1; }
        return relExpr();
      }
      function relExpr() {
        var a = concat();
        var op = peek();
        if (op === "==" || op === "!=" || op === "<" || op === "<=" || op === ">" || op === ">=" ||
          op === "~" || op === "!~") {
          take();
          var b = concat();
          if (op === "~" || op === "!~") {
            var re = b instanceof RegExp ? b : new RegExp(String(b));
            var m2 = re.test(str(a));
            return (op === "~" ? m2 : !m2) ? 1 : 0;
          }
          var bothNum = isNumish(a) && isNumish(b);
          var x = bothNum ? num(a) : str(a), y = bothNum ? num(b) : str(b);
          switch (op) {
            case "==": return x === y ? 1 : 0;
            case "!=": return x !== y ? 1 : 0;
            case "<": return x < y ? 1 : 0;
            case "<=": return x <= y ? 1 : 0;
            case ">": return x > y ? 1 : 0;
            default: return x >= y ? 1 : 0;
          }
        }
        return a;
      }
      function isNumish(v) {
        return typeof v === "number" || (typeof v === "string" && v !== "" && !isNaN(Number(v)));
      }
      function concat() {
        var a = add();
        while (pos < toks.length && startsValue(peek())) { a = str(a) + str(add()); }
        return a;
      }
      function startsValue(t) {
        if (t == null) return false;
        return /^["$\w(]/.test(t) || t === "$";
      }
      function add() {
        var a = mul();
        for (; ;) {
          var op = peek();
          if (op === "+") { take(); a = num(a) + num(mul()); }
          else if (op === "-") { take(); a = num(a) - num(mul()); }
          else return a;
        }
      }
      function mul() {
        var a = unary();
        for (; ;) {
          var op = peek();
          if (op === "*") { take(); a = num(a) * num(unary()); }
          else if (op === "/") { take(); a = num(a) / num(unary()); }
          else if (op === "%") { take(); a = num(a) % num(unary()); }
          else return a;
        }
      }
      function unary() {
        if (peek() === "-") { take(); return -num(unary()); }
        if (peek() === "+") { take(); return num(unary()); }
        return primary();
      }
      function primary() {
        var t = take();
        if (t === undefined) return "";
        if (t === "(") { var v2 = orExpr(); if (peek() === ")") take(); return v2; }
        if (t === "$") {
          var idx = primary();
          var n = Math.round(num(idx));
          if (n === 0) return line == null ? "" : line;
          return f[n - 1] == null ? "" : f[n - 1];
        }
        if (t[0] === '"') return t.slice(1, -1).replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\"/g, '"');
        if (t[0] === "/") return new RegExp(t.slice(1, -1));
        if (/^-?[\d.]+$/.test(t)) return parseFloat(t);
        if (t === "length" || t === "substr" || t === "toupper" || t === "tolower" || t === "index" || t === "int") {
          var args = [];
          if (peek() === "(") {
            take();
            while (peek() && peek() !== ")") {
              if (peek() === ",") { take(); continue; }
              args.push(orExpr());
            }
            if (peek() === ")") take();
          }
          switch (t) {
            case "length": return str(args.length ? args[0] : (line == null ? "" : line)).length;
            case "substr": return str(args[0]).substr(num(args[1]) - 1, args.length > 2 ? num(args[2]) : undefined);
            case "toupper": return str(args[0]).toUpperCase();
            case "tolower": return str(args[0]).toLowerCase();
            case "index": return str(args[0]).indexOf(str(args[1])) + 1;
            default: return Math.trunc(num(args[0]));
          }
        }
        if (vars2[t] !== undefined) return vars2[t];
        return "";
      }
    }
  }
  function awkTok(s) {
    var t = [], i = 0;
    while (i < s.length) {
      var ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '"') {
        var j = i + 1, buf = '"';
        while (j < s.length && s[j] !== '"') { if (s[j] === "\\") { buf += s[j] + s[j + 1]; j += 2; continue; } buf += s[j++]; }
        t.push(buf + '"'); i = j + 1; continue;
      }
      if (ch === "/" && (t.length === 0 || /^[~!(,&|]$/.test(t[t.length - 1]) || t[t.length - 1] === "!~")) {
        var k = i + 1, b2 = "/";
        while (k < s.length && s[k] !== "/") { if (s[k] === "\\") { b2 += s[k] + s[k + 1]; k += 2; continue; } b2 += s[k++]; }
        t.push(b2 + "/"); i = k + 1; continue;
      }
      var two2 = s.substr(i, 2);
      if (["==", "!=", "<=", ">=", "&&", "||", "!~", "++", "+=", "-="].indexOf(two2) >= 0) { t.push(two2); i += 2; continue; }
      if ("+-*/%<>!~(),$;".indexOf(ch) >= 0) { t.push(ch); i++; continue; }
      var m = /^[A-Za-z_]\w*/.exec(s.slice(i));
      if (m) { t.push(m[0]); i += m[0].length; continue; }
      m = /^[\d.]+/.exec(s.slice(i));
      if (m) { t.push(m[0]); i += m[0].length; continue; }
      i++;
    }
    return t;
  }
  /* Split on a separator that is not inside quotes, braces or parens. */
  function splitTop(s, sep) {
    var out = [], buf = "", depth = 0, q = null;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (q) { buf += ch; if (ch === q && s[i - 1] !== "\\") q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; buf += ch; continue; }
      if (ch === "(" || ch === "{" || ch === "[") depth++;
      if (ch === ")" || ch === "}" || ch === "]") depth--;
      if (ch === sep && depth === 0) { out.push(buf); buf = ""; continue; }
      buf += ch;
    }
    out.push(buf);
    return out;
  }
  function awkParse(prog) {
    var rules = [], i = 0;
    while (i < prog.length) {
      while (i < prog.length && /[\s;]/.test(prog[i])) i++;
      if (i >= prog.length) break;
      var pat = "", act = null;
      while (i < prog.length && prog[i] !== "{") {
        if (prog[i] === "\n") break;
        if (prog[i] === '"' || prog[i] === "/") {
          var q = prog[i]; pat += prog[i++];
          while (i < prog.length && prog[i] !== q) { if (prog[i] === "\\") pat += prog[i++]; pat += prog[i++]; }
          pat += prog[i++]; continue;
        }
        pat += prog[i++];
      }
      if (prog[i] === "{") {
        var depth = 0, start = ++i;
        for (; i < prog.length; i++) {
          if (prog[i] === "{") depth++;
          else if (prog[i] === "}") { if (!depth) break; depth--; }
        }
        act = prog.slice(start, i); i++;
      }
      pat = pat.trim();
      if (pat === "" && act == null) continue;
      if (/^\/.*\/$/.test(pat)) pat = "$0 ~ " + pat;
      rules.push({ pat: pat === "" ? null : pat, act: act });
    }
    return rules;
  }
  cmd("awk", {
    help: "pattern scanning and processing language",
    man: "awk [-F fs] 'program' [file ...]\n\nSupports field references ($0, $1 ...), NR, NF, patterns, BEGIN and END\n" +
      "blocks, print, printf, string and arithmetic expressions, and the\nfunctions length, substr, toupper, tolower, index and int.",
    run: function (ctx, argv, stdin) {
      var o = parse(argv, "Fv");
      var prog = o.args.shift();
      if (prog == null) throw fail("usage: awk [-F fs] [-v var=value] 'prog' [file ...]", 2);
      var fsx = feed(ctx, o.args, stdin, "awk"), all = [];
      for (var i = 0; i < fsx.length; i++) all = all.concat(lines(fsx[i].text));
      var sep = o.f.F && o.f.F !== true ? o.f.F : " ";
      if (sep === "\\t") sep = "\t";
      return awkRun(ctx, prog, all, sep);
    }
  });

  /* --------------------------------------------------- sort, uniq, cut, tr */
  cmd("sort", {
    help: "sort lines of text files",
    man: "sort [OPTION]... [FILE]...\n\n  -r   reverse the result of comparisons\n  -n   compare according to string numerical value\n" +
      "  -u   output only the first of an equal run\n  -f   fold lower case to upper case\n  -k N sort on field N\n  -t SEP field separator",
    run: function (ctx, argv, stdin) {
      var o = parse(argv, "kt"), f = o.f;
      var fsx = feed(ctx, o.args, stdin, "sort"), all = [];
      for (var i = 0; i < fsx.length; i++) all = all.concat(lines(fsx[i].text));
      var sep = f.t && f.t !== true ? f.t : null;
      var key = f.k && f.k !== true ? parseInt(f.k, 10) : 0;
      function val(s) {
        if (!key) return s;
        var parts = sep ? s.split(sep) : s.trim().split(/\s+/);
        return parts[key - 1] == null ? "" : parts[key - 1];
      }
      all.sort(function (a, b) {
        var x = val(a), y = val(b);
        if (f.n) {
          var nx = parseFloat(x), ny = parseFloat(y);
          if (isNaN(nx)) nx = -Infinity;
          if (isNaN(ny)) ny = -Infinity;
          if (nx !== ny) return nx - ny;
          return x < y ? -1 : x > y ? 1 : 0;
        }
        if (f.f) { x = x.toUpperCase(); y = y.toUpperCase(); }
        return x < y ? -1 : x > y ? 1 : 0;
      });
      if (f.r) all.reverse();
      if (f.u) {
        var seen = [], last = null;
        for (i = 0; i < all.length; i++) {
          var kk = f.n ? String(parseFloat(val(all[i]))) : (f.f ? val(all[i]).toUpperCase() : val(all[i]));
          if (i && kk === last) continue;
          last = kk; seen.push(all[i]);
        }
        all = seen;
      }
      return all;
    }
  });

  cmd("uniq", {
    help: "report or omit repeated lines",
    man: "uniq [OPTION]... [INPUT [OUTPUT]]\n\n  -c   prefix lines by the number of occurrences\n" +
      "  -d   only print duplicate lines\n  -u   only print unique lines\n  -i   ignore case",
    run: function (ctx, argv, stdin) {
      var o = parse(argv), f = o.f;
      var fsx = feed(ctx, o.args.slice(0, 1), stdin, "uniq"), all = [];
      for (var i = 0; i < fsx.length; i++) all = all.concat(lines(fsx[i].text));
      var out = [], run = null, n = 0;
      function flush() {
        if (run == null) return;
        if (f.d && n < 2) return;
        if (f.u && n > 1) return;
        out.push(f.c ? lpad(n, 7) + " " + run : run);
      }
      for (i = 0; i < all.length; i++) {
        var key = f.i ? all[i].toLowerCase() : all[i];
        var prev = run == null ? null : (f.i ? run.toLowerCase() : run);
        if (run != null && key === prev) { n++; continue; }
        flush(); run = all[i]; n = 1;
      }
      flush();
      return out;
    }
  });

  cmd("cut", {
    help: "remove sections from each line of files",
    man: "cut OPTION... [FILE]...\n\n  -d DELIM  use DELIM instead of TAB\n  -f LIST   select only these fields\n" +
      "  -c LIST   select only these characters\n  -s        do not print lines not containing delimiters",
    run: function (ctx, argv, stdin) {
      var o = parse(argv, "dfc"), f = o.f;
      if (!f.f && !f.c) throw fail("cut: you must specify a list of bytes, characters, or fields\nTry 'cut --help' for more information.", 1);
      var delim = f.d && f.d !== true ? f.d : "\t";
      if (delim === "\\t") delim = "\t";
      var spec = String(f.f || f.c), ranges = [];
      var parts = spec.split(",");
      for (var i = 0; i < parts.length; i++) {
        var m = /^(\d*)-(\d*)$/.exec(parts[i]);
        if (m) ranges.push([m[1] ? +m[1] : 1, m[2] ? +m[2] : Infinity]);
        else if (/^\d+$/.test(parts[i])) ranges.push([+parts[i], +parts[i]]);
        else throw fail("cut: invalid field value '" + parts[i] + "'", 1);
      }
      function want(n) {
        for (var r = 0; r < ranges.length; r++) if (n >= ranges[r][0] && n <= ranges[r][1]) return true;
        return false;
      }
      var fsx = feed(ctx, o.args, stdin, "cut"), out = [];
      for (i = 0; i < fsx.length; i++) {
        var ls2 = lines(fsx[i].text);
        for (var j = 0; j < ls2.length; j++) {
          if (f.c) {
            var s = "";
            for (var k = 0; k < ls2[j].length; k++) if (want(k + 1)) s += ls2[j][k];
            out.push(s);
            continue;
          }
          if (ls2[j].indexOf(delim) < 0) { if (!f.s) out.push(ls2[j]); continue; }
          var fields = ls2[j].split(delim), keep = [];
          for (k = 0; k < fields.length; k++) if (want(k + 1)) keep.push(fields[k]);
          out.push(keep.join(delim));
        }
      }
      return out;
    }
  });

  cmd("tr", {
    help: "translate or delete characters",
    man: "tr [OPTION]... SET1 [SET2]\n\n  -d   delete characters in SET1\n  -s   squeeze repeats\n  -c   use the complement of SET1",
    run: function (ctx, argv, stdin) {
      var o = parse(argv), f = o.f;
      var set1 = expandSet(o.args[0] || ""), set2 = expandSet(o.args[1] || "");
      var t = stdin == null ? "" : stdin, out = "";
      if (f.d) {
        for (var i = 0; i < t.length; i++) {
          var inSet = set1.indexOf(t[i]) >= 0;
          if (f.c ? !inSet : inSet) continue;
          out += t[i];
        }
      } else {
        if (!o.args.length) throw fail("tr: missing operand\nTry 'tr --help' for more information.", 1);
        for (i = 0; i < t.length; i++) {
          var idx = set1.indexOf(t[i]);
          if (idx >= 0 && set2.length) out += set2[Math.min(idx, set2.length - 1)];
          else out += t[i];
        }
      }
      if (f.s) {
        var sq = "", prev = null, sset = (f.d ? set2 : set2) || set1;
        for (i = 0; i < out.length; i++) {
          if (out[i] === prev && sset.indexOf(out[i]) >= 0) continue;
          sq += out[i]; prev = out[i];
        }
        out = sq;
      }
      if (out.slice(-1) === "\n") out = out.slice(0, -1);
      return out;
      function expandSet(s) {
        var r = "";
        s = s.replace(/\[:alpha:\]/g, "A-Za-z").replace(/\[:digit:\]/g, "0-9")
          .replace(/\[:alnum:\]/g, "A-Za-z0-9").replace(/\[:upper:\]/g, "A-Z")
          .replace(/\[:lower:\]/g, "a-z").replace(/\[:space:\]/g, " \t\n")
          .replace(/\[:punct:\]/g, "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~");
        s = s.replace(/\\n/g, "\n").replace(/\\t/g, "\t");
        for (var i = 0; i < s.length; i++) {
          if (s[i + 1] === "-" && s[i + 2]) {
            for (var cc = s.charCodeAt(i); cc <= s.charCodeAt(i + 2); cc++) r += String.fromCharCode(cc);
            i += 2; continue;
          }
          r += s[i];
        }
        return r;
      }
    }
  });

  /* ----------------------------------------------------------------- find */
  cmd("find", {
    help: "search for files in a directory hierarchy",
    man: "find [PATH...] [EXPRESSION]\n\n  -name PATTERN    base of file name matches shell pattern\n" +
      "  -iname PATTERN   like -name, case insensitive\n  -type [fdl]      file is of this type\n" +
      "  -maxdepth N      descend at most N directory levels\n  -mindepth N      do not act on levels less than N\n" +
      "  -size N[ck]      file uses N units of space\n  -exec CMD {} \\;  run a command on each result\n" +
      "  -delete          delete found files",
    run: function (ctx, argv) {
      var args = argv.slice(1), roots = [], i = 0;
      while (i < args.length && args[i][0] !== "-") roots.push(args[i++]);
      if (!roots.length) roots = ["."];
      var tests = [], exec = null, del = false, maxd = Infinity, mind = 0;
      for (; i < args.length; i++) {
        var a = args[i];
        if (a === "-name") tests.push({ k: "name", v: globRe(args[++i], false) });
        else if (a === "-iname") tests.push({ k: "name", v: globRe(args[++i], true) });
        else if (a === "-path") tests.push({ k: "path", v: globRe(args[++i], false) });
        else if (a === "-type") tests.push({ k: "type", v: args[++i] });
        else if (a === "-maxdepth") maxd = parseInt(args[++i], 10);
        else if (a === "-mindepth") mind = parseInt(args[++i], 10);
        else if (a === "-size") tests.push({ k: "size", v: args[++i] });
        else if (a === "-empty") tests.push({ k: "empty", v: true });
        else if (a === "-delete") del = true;
        else if (a === "-print") { /* the default */ }
        else if (a === "-exec") {
          exec = [];
          while (++i < args.length && args[i] !== ";" && args[i] !== "\\;") exec.push(args[i]);
        } else throw fail("find: unknown predicate `" + a + "'", 1);
      }
      var out = [], hits = [], code = 0;
      for (i = 0; i < roots.length; i++) {
        var rp = P(ctx, roots[i]);
        if (!ctx.fs.exists(rp)) {
          ctx.err("find: '" + roots[i] + "': No such file or directory"); code = 1; continue;
        }
        walk(rp, roots[i].replace(/\/$/, ""), 0);
      }
      if (exec) {
        for (i = 0; i < hits.length; i++) {
          var line = exec.map(function (x) { return x === "{}" ? hits[i] : x; });
          try {
            var r = dispatch(ctx, line, null);
            if (typeof r === "string") out.push(r);
            else if (Array.isArray(r)) out = out.concat(r);
          } catch (e) { ctx.err(e.message); code = 1; }
        }
      }
      if (del) {
        for (i = hits.length - 1; i >= 0; i--) {
          try { ctx.fs.rm(P(ctx, hits[i]), { recursive: true }); } catch (e) { code = 1; }
        }
      }
      if (code) ctx.exit(code);
      return out;

      function walk(p, label, depth) {
        var st = ctx.fs.stat(p);
        if (!st) return;
        if (depth >= mind && depth <= maxd && ok(p, label, st)) {
          hits.push(label);
          if (!exec && !del) out.push(label);
        }
        if (st.type !== "dir" || depth >= maxd) return;
        var kids;
        try { kids = ctx.fs.list(p); } catch (e) { ctx.err("find: '" + label + "': Permission denied"); code = 1; return; }
        kids.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
        for (var k = 0; k < kids.length; k++) {
          walk(join(p, kids[k].name), label === "/" ? "/" + kids[k].name : label + "/" + kids[k].name, depth + 1);
        }
      }
      function ok(p, label, st) {
        for (var t = 0; t < tests.length; t++) {
          var x = tests[t];
          if (x.k === "name" && !x.v.test(base(label))) return false;
          if (x.k === "path" && !x.v.test(label)) return false;
          if (x.k === "type") {
            var isLink = false;
            if (st.type === "file" && st.size < 512) {
              try { isLink = isSym(ctx.fs.read(p)); } catch (_) { }
            }
            if (x.v === "d" && st.type !== "dir") return false;
            if (x.v === "f" && (st.type !== "file" || isLink)) return false;
            if (x.v === "l" && !isLink) return false;
          }
          if (x.k === "empty" && sizeOf(ctx, p, st) !== 0 && st.type === "file") return false;
          if (x.k === "size") {
            var v = String(x.v), sign = v[0] === "+" ? 1 : v[0] === "-" ? -1 : 0;
            var body = sign ? v.slice(1) : v, unit = /[ckMG]$/.test(body) ? body.slice(-1) : "c";
            var n2 = parseInt(body, 10) * (unit === "k" ? 1024 : unit === "M" ? 1048576 : unit === "G" ? 1073741824 : 1);
            var sz = sizeOf(ctx, p, st);
            if (sign > 0 && !(sz > n2)) return false;
            if (sign < 0 && !(sz < n2)) return false;
            if (!sign && sz !== n2) return false;
          }
        }
        return true;
      }
    }
  });

  cmd("xargs", {
    help: "build and execute command lines from standard input",
    man: "xargs [OPTION]... [COMMAND [INITIAL-ARGS]...]\n\n  -n MAX    use at most MAX arguments per command line\n" +
      "  -I REPL   replace occurrences of REPL in the command with input\n  -t        print the command before running it",
    run: function (ctx, argv, stdin) {
      /* Stop at the first word of the command so its own flags survive. */
      var f = {}, i0 = 1;
      for (; i0 < argv.length; i0++) {
        var a0 = argv[i0];
        if (a0[0] !== "-" || a0.length < 2) break;
        if (a0 === "-n" || a0 === "-I" || a0 === "-L" || a0 === "-P" || a0 === "-d") { f[a0[1]] = argv[++i0]; continue; }
        if (/^-[nILPd]./.test(a0)) { f[a0[1]] = a0.slice(2); continue; }
        for (var j0 = 1; j0 < a0.length; j0++) f[a0[j0]] = true;
      }
      var o = { f: f, args: argv.slice(i0), long: {} };
      var words = String(stdin == null ? "" : stdin).split(/\s+/).filter(Boolean);
      var cmdv = o.args.length ? o.args.slice() : ["echo"];
      var out = [], batches = [];
      if (f.I && f.I !== true) {
        for (var i = 0; i < words.length; i++) {
          batches.push(cmdv.map(function (x) { return x.split(f.I).join(words[i]); }));
        }
      } else if (f.n && f.n !== true) {
        var n = parseInt(f.n, 10);
        for (i = 0; i < words.length; i += n) batches.push(cmdv.concat(words.slice(i, i + n)));
      } else if (words.length) {
        batches.push(cmdv.concat(words));
      } else if (!f.r && !o.long["no-run-if-empty"]) {
        batches.push(cmdv.slice());
      }
      for (i = 0; i < batches.length; i++) {
        if (f.t) ctx.err(batches[i].join(" "));
        try {
          var r = dispatch(ctx, batches[i], null);
          if (typeof r === "string") { if (r !== "") out.push(r); }
          else if (Array.isArray(r)) out = out.concat(r);
        } catch (e) { ctx.err(e.message); ctx.exit(e.code || 1); }
      }
      return out;
    }
  });

  cmd("tee", {
    help: "read from standard input and write to files and standard output",
    run: function (ctx, argv, stdin) {
      var o = parse(argv), t = stdin == null ? "" : stdin;
      for (var i = 0; i < o.args.length; i++) {
        var p = P(ctx, o.args[i]);
        if (writeDenied(ctx, p)) { ctx.err("tee: " + o.args[i] + ": Permission denied"); ctx.exit(1); continue; }
        try {
          if (o.f.a) ctx.fs.append(p, t); else ctx.fs.write(p, t);
        } catch (e) { ctx.err("tee: " + o.args[i] + ": No such file or directory"); ctx.exit(1); }
      }
      if (t.slice(-1) === "\n") return t.slice(0, -1);
      return t;
    }
  });

  /* --------------------------------------------------------------- du, df */
  function duSize(ctx, p) {
    var st = ctx.fs.stat(p);
    if (!st) return 0;
    if (st.chr || st.symlink) return 0;   /* a device takes up no space */
    if (st.type !== "dir") return Math.max(4096, Math.ceil(sizeOf(ctx, p, st) / 4096) * 4096);
    var total = 4096, kids = [];
    try { kids = ctx.fs.list(p); } catch (_) { return total; }
    for (var i = 0; i < kids.length; i++) total += duSize(ctx, join(p, kids[i].name));
    return total;
  }
  cmd("du", {
    help: "estimate file space usage",
    man: "du [OPTION]... [FILE]...\n\n  -s, --summarize   display only a total for each argument\n" +
      "  -h, --human-readable  print sizes in human readable format\n  -a  write counts for all files, not just directories",
    run: function (ctx, argv) {
      var o = parse(argv), f = o.f, targets = o.args.length ? o.args : ["."], out = [];
      if (o.long.summarize) f.s = true;
      if (o.long["human-readable"]) f.h = true;
      for (var i = 0; i < targets.length; i++) {
        var p = P(ctx, targets[i]), st = ctx.fs.stat(p);
        if (!st) { ctx.err("du: cannot access '" + targets[i] + "': No such file or directory"); ctx.exit(1); continue; }
        if (f.s) { out.push(sz(duSize(ctx, p)) + "\t" + targets[i]); continue; }
        walk(p, targets[i]);
      }
      return out;
      function walk(p, label) {
        var st = ctx.fs.stat(p);
        if (st.type === "dir") {
          var kids = ctx.fs.list(p);
          for (var k = 0; k < kids.length; k++) walk(join(p, kids[k].name), label + "/" + kids[k].name);
          out.push(sz(duSize(ctx, p)) + "\t" + label);
        } else if (f.a) out.push(sz(duSize(ctx, p)) + "\t" + label);
      }
      function sz(bytes) { return f.h ? hsize(bytes) : String(Math.ceil(bytes / 1024)); }
    }
  });

  var MOUNTS = [
    ["tmpfs", 1630470144, 1908736, "/run", "tmpfs"],
    ["/dev/nvme0n1p2", 503579934720, 19327352832, "/", "ext4"],
    ["tmpfs", 8352301056, 0, "/dev/shm", "tmpfs"],
    ["tmpfs", 5242880, 16384, "/run/lock", "tmpfs"],
    ["efivarfs", 262144, 122880, "/sys/firmware/efi/efivars", "efivarfs"],
    ["/dev/nvme0n1p1", 535805952, 6553600, "/boot/efi", "vfat"],
    ["tmpfs", 1630470144, 118784, "/run/user/1000", "tmpfs"]
  ];
  cmd("df", {
    help: "report file system disk space usage",
    man: "df [OPTION]... [FILE]...\n\n  -h, --human-readable   print sizes in powers of 1024\n  -T   print file system type\n  -i   list inode information",
    run: function (ctx, argv) {
      var o = parse(argv), f = o.f, out = [];
      if (o.long["human-readable"]) f.h = true;
      var head = ["Filesystem"];
      if (f.T) head.push("Type");
      head = head.concat(f.h ? ["Size", "Used", "Avail", "Use%", "Mounted on"]
        : ["1K-blocks", "Used", "Available", "Use%", "Mounted on"]);
      var rowsOut = [];
      for (var i = 0; i < MOUNTS.length; i++) {
        var m = MOUNTS[i], size = m[1], used = m[2];
        /* ext4 keeps 5% back for root, and df rounds the percentage up. */
        var avail = size - used - (m[4] === "ext4" ? Math.round(size * 0.05) : 0);
        var pct = size ? Math.ceil(used / (used + avail) * 100) : 0;
        var r = [m[0]];
        if (f.T) r.push(m[4]);
        if (f.h) r.push(hsize(size), used ? hsize(used) : "0", hsize(avail), pct + "%", m[3]);
        else r.push(String(Math.round(size / 1024)), String(Math.round(used / 1024)),
          String(Math.round(avail / 1024)), pct + "%", m[3]);
        rowsOut.push(r);
      }
      var w = [];
      for (i = 0; i < head.length; i++) {
        w[i] = head[i].length;
        for (var j = 0; j < rowsOut.length; j++) w[i] = Math.max(w[i], rowsOut[j][i].length);
      }
      out.push(line(head));
      for (i = 0; i < rowsOut.length; i++) out.push(line(rowsOut[i]));
      return out;
      function line(r) {
        var s = pad(r[0], w[0]);
        for (var i2 = 1; i2 < r.length; i2++) {
          s += " " + (i2 === r.length - 1 ? r[i2] : lpad(r[i2], Math.max(w[i2], 4)));
        }
        return s;
      }
    }
  });

  /* ------------------------------------------------------------ file, stat */
  cmd("file", {
    help: "determine file type",
    run: function (ctx, argv) {
      var o = parse(argv), out = [];
      if (!o.args.length) throw fail("Usage: file [-bz] [file ...]", 1);
      var w = 0;
      for (var i = 0; i < o.args.length; i++) w = Math.max(w, o.args[i].length);
      for (i = 0; i < o.args.length; i++) {
        var a = o.args[i], p = P(ctx, a), st = ctx.fs.stat(p);
        var label = o.f.b ? "" : pad(a + ":", w + 1) + " ";
        if (!st) { out.push(label + "cannot open `" + a + "' (No such file or directory)"); ctx.exit(1); continue; }
        out.push(label + describe(ctx, p, st));
      }
      return out;
    }
  });
  function describe(ctx, p, st) {
    if (st.type === "dir") return "directory";
    if (st.chr) return "character special (" + st.major + "/" + st.minor + ")";
    if (st.symlink) return "symbolic link to " + st.symlink;
    var t = "";
    try { t = ctx.fs.read(p); } catch (_) { return "regular file, no read permission"; }
    if (isSym(t)) return "symbolic link to " + symTarget(t);
    if (t === "") return "empty";
    if (isElf(t)) {
      return "ELF 64-bit LSB pie executable, x86-64, version 1 (SYSV), dynamically linked, " +
        "interpreter /lib64/ld-linux-x86-64.so.2, BuildID[sha1]=" +
        hash(p).toString(16) + hash(p + "b").toString(16) + hash(p + "c").toString(16).slice(0, 4) +
        ", for GNU/Linux 3.2.0, stripped";
    }
    var b = blobDesc(t);
    if (b) return b;
    if (t.slice(0, 5) === TARMAGIC.slice(0, 5) || t.slice(0, 3) === GZMAGIC.slice(0, 3)) {
      return "gzip compressed data, from Unix, original size modulo 2^32 " + (t.length * 3);
    }
    if (t.slice(0, 2) === "#!") {
      var first = t.split("\n")[0];
      var interp = base(first.slice(2).trim().split(/\s+/)[0] || "sh");
      if (interp === "env") interp = first.trim().split(/\s+/)[2] || "sh";
      var nm = { sh: "POSIX shell", bash: "Bourne-Again shell", python3: "Python script, ASCII text executable", python: "Python script, ASCII text executable", perl: "Perl script text executable", node: "Node.js script" };
      if (interp.indexOf("python") === 0) return "Python script, ASCII text executable";
      return (nm[interp] || interp) + " script, ASCII text executable";
    }
    var head = t.slice(0, 400).toLowerCase();
    if (head.indexOf("<!doctype html") >= 0 || head.indexOf("<html") >= 0) return "HTML document, ASCII text";
    if (/^\s*[{[]/.test(t)) { try { JSON.parse(t); return "JSON text data"; } catch (_) { } }
    var utf8 = /[^\x00-\x7f]/.test(t);
    var kind = utf8 ? "Unicode text, UTF-8 text" : "ASCII text";
    if (t.indexOf("\n") < 0) kind += ", with no line terminators";
    else if (t.slice(-1) !== "\n") kind += ", with no trailing newline";
    if (/\t/.test(t) && !utf8) kind = "ASCII text, with escape sequences".replace("escape sequences", "very long lines");
    return kind;
  }

  cmd("stat", {
    help: "display file or file system status",
    run: function (ctx, argv) {
      var o = parse(argv, "c"), out = [];
      if (!o.args.length) throw fail("stat: missing operand\nTry 'stat --help' for more information.", 1);
      for (var i = 0; i < o.args.length; i++) {
        var a = o.args[i], p = P(ctx, a), st = ctx.fs.stat(p);
        if (!st) { ctx.err("stat: cannot statx '" + a + "': No such file or directory"); ctx.exit(1); continue; }
        var m = st.mode, og = [st.owner, st.group], size = st.chr ? 0 : sizeOf(ctx, p, st);
        var link = st.symlink || null;
        if (!link && !st.chr && st.type === "file" && st.size < 512) {
          try { var t = ctx.fs.read(p); if (isSym(t)) link = symTarget(t); } catch (_) { }
        }
        var kind = st.type === "dir" ? "directory" : link ? "symbolic link"
          : st.chr ? "character special file" : "regular file";
        if (!link && !st.chr && st.type === "file" && size === 0) kind = "regular empty file";
        var uid = og[0] === "root" ? 0 : 1000, gid = og[1] === "root" ? 0 : 1000;
        var mt = st.mtime || Date.now();
        out.push("  File: " + a + (link ? " -> " + link : ""));
        out.push("  Size: " + pad(size, 10) + "\tBlocks: " + pad(Math.ceil(size / 512), 10) +
          " IO Block: 4096   " + kind);
        out.push("Device: 259,2\tInode: " + (1000000 + (hash(p) % 8000000)) + "     Links: " +
          (st.type === "dir" ? 2 : 1) + (st.chr ? "     Device type: " +
            st.major.toString(16) + "," + st.minor.toString(16) : ""));
        out.push("Access: (" + lpad((m & 0o7777).toString(8), 4).replace(/ /g, "0") + "/" +
          fmtMode(st.type, m, link, st.chr) + ")  Uid: (" + lpad(uid, 5) + "/" + lpad(og[0], 8) +
          ")   Gid: (" + lpad(gid, 5) + "/" + lpad(og[1], 8) + ")");
        out.push("Access: " + fullTime(mt));
        out.push("Modify: " + fullTime(mt));
        out.push("Change: " + fullTime(mt));
        out.push(" Birth: " + fullTime(mt));
      }
      return out;
    }
  });

  /* ------------------------------------------------------- chmod and chown */
  function applySym(cur, spec, isDir) {
    var m = /^([ugoa]*)([-+=])([rwxXst]*)$/.exec(spec);
    if (!m) return null;
    var who2 = m[1] || "a", op = m[2], what = m[3];
    var bits = 0;
    if (what.indexOf("r") >= 0) bits |= 4;
    if (what.indexOf("w") >= 0) bits |= 2;
    if (what.indexOf("x") >= 0) bits |= 1;
    if (what.indexOf("X") >= 0 && (isDir || (cur & 0o111))) bits |= 1;
    var mask = 0;
    if (who2.indexOf("a") >= 0 || who2 === "") mask = 0o777;
    else {
      if (who2.indexOf("u") >= 0) mask |= 0o700;
      if (who2.indexOf("g") >= 0) mask |= 0o070;
      if (who2.indexOf("o") >= 0) mask |= 0o007;
    }
    var val = ((bits << 6) | (bits << 3) | bits) & mask;
    if (op === "+") cur |= val;
    else if (op === "-") cur &= ~val;
    else cur = (cur & ~mask) | val;
    if (what.indexOf("s") >= 0 && op === "+") cur |= 0o4000;
    if (what.indexOf("t") >= 0 && op === "+") cur |= 0o1000;
    return cur;
  }
  cmd("chmod", {
    help: "change file mode bits",
    man: "chmod [OPTION]... MODE[,MODE]... FILE...\n\nMODE is either octal (755) or symbolic (u+x, go-w, a=r).\n\n" +
      "  -R, --recursive   change files and directories recursively\n  -v, --verbose     output a diagnostic for every file processed",
    run: function (ctx, argv) {
      var o = parse(argv), spec = o.args.shift(), out = [];
      if (o.long.recursive) o.f.R = true;
      if (spec == null || !o.args.length) {
        throw fail("chmod: missing operand" + (spec ? " after '" + spec + "'" : "") +
          "\nTry 'chmod --help' for more information.", 1);
      }
      var octal = /^[0-7]{3,4}$/.test(spec) ? parseInt(spec, 8) : null;
      if (octal == null && !/^[ugoa]*[-+=][rwxXst]*(,[ugoa]*[-+=][rwxXst]*)*$/.test(spec)) {
        throw fail("chmod: invalid mode: '" + spec + "'", 1);
      }
      for (var i = 0; i < o.args.length; i++) {
        var p = P(ctx, o.args[i]);
        if (!ctx.fs.exists(p)) {
          ctx.err("chmod: cannot access '" + o.args[i] + "': No such file or directory"); ctx.exit(1); continue;
        }
        apply(p, o.args[i]);
      }
      return out;
      function apply(p, label) {
        var st = ctx.fs.stat(p), cur = st.mode, next = cur;
        if (octal != null) next = octal;
        else {
          var specs = spec.split(",");
          for (var s = 0; s < specs.length; s++) {
            var r = applySym(next, specs[s], st.type === "dir");
            if (r == null) throw fail("chmod: invalid mode: '" + spec + "'", 1);
            next = r;
          }
        }
        /* the engine owns the ownership rule; chmod only words the refusal */
        try { ctx.fs.chmod(p, next); }
        catch (e) {
          ctx.err("chmod: changing permissions of '" + label + "': " + e.message); ctx.exit(1); return;
        }
        if (o.f.v) {
          out.push("mode of '" + label + "' " + (cur === next ? "retained as" : "changed from " +
            lpad((cur & 0o7777).toString(8), 4).replace(/ /g, "0") + " (" + fmtMode(st.type, cur) + ") to") +
            " " + lpad((next & 0o7777).toString(8), 4).replace(/ /g, "0") + " (" + fmtMode(st.type, next) + ")");
        }
        if (o.f.R && st.type === "dir") {
          var kids = ctx.fs.list(p);
          for (var k = 0; k < kids.length; k++) apply(join(p, kids[k].name), label + "/" + kids[k].name);
        }
      }
    }
  });
  cmd("chown", {
    help: "change file owner and group",
    run: function (ctx, argv) {
      var o = parse(argv), spec = o.args.shift();
      if (o.long.recursive) o.f.R = true;
      if (spec == null || !o.args.length) throw fail("chown: missing operand\nTry 'chown --help' for more information.", 1);
      var parts = spec.split(":"), user = parts[0], group = parts[1] || parts[0];
      for (var i = 0; i < o.args.length; i++) {
        var p = P(ctx, o.args[i]);
        if (!ctx.fs.exists(p)) {
          ctx.err("chown: cannot access '" + o.args[i] + "': No such file or directory"); ctx.exit(1); continue;
        }
        apply(p, o.args[i]);
      }
      /* the engine owns the rule that only root may hand a file to another user */
      function apply(p, label) {
        try { ctx.fs.chown(p, user, group); }
        catch (e) {
          ctx.err("chown: changing ownership of '" + label + "': " + e.message); ctx.exit(1); return false;
        }
        var st = ctx.fs.stat(p);
        if (o.f.R && st && st.type === "dir") {
          var kids = ctx.fs.list(p);
          for (var k = 0; k < kids.length; k++) apply(join(p, kids[k].name), label + "/" + kids[k].name);
        }
      }
    }
  });

  /* ---------------------------------------------------------- pagers, tree */
  cmd("less", {
    help: "page through a file",
    man: "less [FILE]...\n\nHands the file to the engine's pager: space and b page, / searches, q leaves.",
    run: function (ctx, argv, stdin) {
      var o = parse(argv);
      var fsx = feed(ctx, o.args, stdin, "less"), out = [];
      for (var i = 0; i < fsx.length; i++) out = out.concat(lines(fsx[i].text));
      if (ctx.term && typeof ctx.term.page === "function" && out.length > rows(ctx) - 2) {
        return ctx.term.page(out.join("\n"));
      }
      return out;
    }
  });
  CMDS.more = { help: "page through a file", run: CMDS.less.run };

  cmd("tree", {
    help: "list contents of directories in a tree-like format",
    run: function (ctx, argv) {
      need(ctx, "tree");
      var o = parse(argv, "L"), root = o.args[0] || ".", out = [];
      var maxd = o.f.L && o.f.L !== true ? parseInt(o.f.L, 10) : Infinity;
      var nd = 0, nf = 0;
      var rp = P(ctx, root);
      if (!ctx.fs.exists(rp)) throw fail(root + " [error opening dir]\n\n0 directories, 0 files", 1);
      out.push(o.f.f ? rp : root);
      walk(rp, "", 0);
      out.push("");
      out.push(nd + (nd === 1 ? " directory, " : " directories, ") + nf + (nf === 1 ? " file" : " files"));
      return out;
      function walk(p, prefix, depth) {
        if (depth >= maxd) return;
        var kids;
        try { kids = ctx.fs.list(p); } catch (_) { return; }
        kids = kids.filter(function (k) { return o.f.a || k.name[0] !== "."; });
        kids.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
        for (var i = 0; i < kids.length; i++) {
          var last = i === kids.length - 1, k = kids[i];
          var name = k.type === "dir" ? ESC + LSCOL.dir + "m" + k.name + ESC + "0m" : k.name;
          out.push(prefix + (last ? "└── " : "├── ") + name);
          if (k.type === "dir") { nd++; walk(join(p, k.name), prefix + (last ? "    " : "│   "), depth + 1); }
          else nf++;
        }
      }
    }
  });
  /* ---------------------------------------------------------- identity */
  cmd("whoami", { help: "print the effective user name", run: function (ctx) { return who(ctx); } });
  cmd("hostname", {
    help: "show the system host name",
    run: function (ctx, argv) {
      var d = D(ctx);
      if (argv[1] === "-i" || argv[1] === "-I") return HW.ip;
      if (argv[1] === "-f") return H(ctx) + ".local";
      if (argv[1] && argv[1][0] !== "-") {
        if (!isRoot(ctx)) throw fail("hostname: you must be root to change the host name", 1);
        return;
      }
      return H(ctx);
    }
  });
  cmd("id", {
    help: "print real and effective user and group IDs",
    run: function (ctx, argv) {
      var root = who(ctx) === "root", u = who(ctx), uid = root ? 0 : 1000;
      var groups = root ? "0(root)" : "1000(sayer),4(adm),24(cdrom),27(sudo),29(audio),44(video),46(plugdev),988(docker)";
      if (D(ctx).id === "arch" || D(ctx).id === "fedora") {
        groups = root ? "0(root)" : "1000(sayer),10(wheel),18(audio),27(video),988(docker)";
      }
      if (argv[1] === "-u") return String(uid);
      if (argv[1] === "-g") return String(uid);
      if (argv[1] === "-un") return u;
      if (argv[1] === "-G") return root ? "0" : "1000 4 24 27 29 44 46 988";
      return "uid=" + uid + "(" + u + ") gid=" + uid + "(" + u + ") groups=" + groups;
    }
  });
  cmd("groups", {
    help: "print the groups a user is in",
    run: function (ctx) {
      if (who(ctx) === "root") return "root";
      if (D(ctx).id === "arch" || D(ctx).id === "fedora") return "sayer wheel audio video docker";
      if (D(ctx).id === "alpine") return "sayer wheel audio video";
      return "sayer adm cdrom sudo audio video plugdev docker";
    }
  });
  cmd("uname", {
    help: "print system information",
    man: "uname [OPTION]...\n\n  -a, --all      print all information\n  -s   kernel name\n  -n   network node hostname\n" +
      "  -r   kernel release\n  -v   kernel version\n  -m   machine hardware name\n  -o   operating system",
    run: function (ctx, argv) {
      var d = D(ctx), o = parse(argv), f = o.f, h = H(ctx);
      if (o.long.all) f.a = true;
      if (f.a) return "Linux " + h + " " + d.kernel + " " + d.kver + " x86_64 x86_64 x86_64 GNU/Linux";
      var out = [];
      if (f.s || (!f.n && !f.r && !f.v && !f.m && !f.o && !f.p && !f.i)) out.push("Linux");
      if (f.n) out.push(h);
      if (f.r) out.push(d.kernel);
      if (f.v) out.push(d.kver);
      if (f.m || f.p || f.i) out.push("x86_64");
      if (f.o) out.push("GNU/Linux");
      return out.join(" ");
    }
  });

  /* ------------------------------------------------------------ date, cal */
  function tzAbbr() {
    var m = /\(([^)]+)\)/.exec(new Date().toString());
    if (!m) return "UTC";
    var words = m[1].split(" ");
    if (words.length === 1) return words[0].slice(0, 5);
    var s = "";
    for (var i = 0; i < words.length; i++) s += words[i][0];
    return s.toUpperCase();
  }
  function strftime(fmt, dt) {
    var pad2 = two, out = "";
    for (var i = 0; i < fmt.length; i++) {
      if (fmt[i] !== "%") { out += fmt[i]; continue; }
      var k = fmt[++i];
      switch (k) {
        case "Y": out += dt.getFullYear(); break;
        case "y": out += pad2(dt.getFullYear() % 100); break;
        case "m": out += pad2(dt.getMonth() + 1); break;
        case "d": out += pad2(dt.getDate()); break;
        case "e": out += lpad(dt.getDate(), 2); break;
        case "H": out += pad2(dt.getHours()); break;
        case "I": out += pad2(((dt.getHours() + 11) % 12) + 1); break;
        case "M": out += pad2(dt.getMinutes()); break;
        case "S": out += pad2(dt.getSeconds()); break;
        case "N": out += String(dt.getMilliseconds() * 1000000 + 100000000).slice(0, 9); break;
        case "p": out += dt.getHours() < 12 ? "AM" : "PM"; break;
        case "A": out += DAYF[dt.getDay()]; break;
        case "a": out += DAY[dt.getDay()]; break;
        case "B": out += MONF[dt.getMonth()]; break;
        case "b": case "h": out += MON[dt.getMonth()]; break;
        case "j": out += lpad(Math.floor((dt - new Date(dt.getFullYear(), 0, 0)) / 86400000), 3).replace(/ /g, "0"); break;
        case "Z": out += tzAbbr(); break;
        case "z": {
          var off = -dt.getTimezoneOffset();
          out += (off < 0 ? "-" : "+") + pad2(Math.floor(Math.abs(off) / 60)) + pad2(Math.abs(off) % 60);
          break;
        }
        case "s": out += Math.floor(dt.getTime() / 1000); break;
        case "F": out += dt.getFullYear() + "-" + pad2(dt.getMonth() + 1) + "-" + pad2(dt.getDate()); break;
        case "T": out += clockTime(dt.getTime()); break;
        case "D": out += pad2(dt.getMonth() + 1) + "/" + pad2(dt.getDate()) + "/" + pad2(dt.getFullYear() % 100); break;
        case "R": out += pad2(dt.getHours()) + ":" + pad2(dt.getMinutes()); break;
        case "u": out += (dt.getDay() === 0 ? 7 : dt.getDay()); break;
        case "w": out += dt.getDay(); break;
        case "n": out += "\n"; break;
        case "t": out += "\t"; break;
        case "%": out += "%"; break;
        default: out += "%" + k;
      }
    }
    return out;
  }
  cmd("date", {
    help: "print or set the system date and time",
    man: "date [OPTION]... [+FORMAT]\n\nSupports the usual conversion specifiers: %Y %m %d %H %M %S %F %T %A %B %Z %s and more.",
    run: function (ctx, argv) {
      var o = parse(argv, "ds"), dt = new Date();
      if (o.f.u || o.long.utc) {
        /* Shift so the local getters read UTC values. */
        dt = new Date(dt.getTime() + dt.getTimezoneOffset() * 60000);
      }
      var fmt = null;
      for (var i = 0; i < o.args.length; i++) if (o.args[i][0] === "+") fmt = o.args[i].slice(1);
      if (o.long["iso-8601"] || o.f.I) return strftime("%Y-%m-%d", dt);
      if (o.f.R || o.long["rfc-email"]) return strftime("%a, %d %b %Y %H:%M:%S %z", dt);
      if (fmt != null) return strftime(fmt, dt);
      return strftime("%a %e %b %H:%M:%S %Z %Y", dt);
    }
  });
  cmd("cal", {
    help: "display a calendar",
    run: function (ctx, argv) {
      var o = parse(argv), now = new Date();
      var mon = now.getMonth(), yr = now.getFullYear();
      if (o.args.length === 1) { yr = parseInt(o.args[0], 10); mon = -1; }
      if (o.args.length >= 2) { mon = parseInt(o.args[0], 10) - 1; yr = parseInt(o.args[1], 10); }
      if (isNaN(yr)) throw fail("cal: not a valid year " + o.args[o.args.length - 1], 1);
      if (mon < 0) {
        var out = [lpad("", 10) + yr, ""];
        for (var q = 0; q < 4; q++) {
          var blocks = [], titles = [];
          for (var k = 0; k < 3; k++) {
            var m2 = q * 3 + k;
            titles.push(center(MONF[m2], 20));
            blocks.push(month(m2, yr));
          }
          out.push(titles.join("").replace(/\s+$/, ""));
          for (var r = 0; r < 7; r++) {
            var line = "";
            for (k = 0; k < 3; k++) line += pad(blocks[k][r] || "", 22);
            out.push(line.replace(/\s+$/, ""));
          }
          out.push("");
        }
        return out;
      }
      var head = MONF[mon] + " " + yr;
      return [center(head, 20).replace(/\s+$/, "")].concat(month(mon, yr));
      function center(s, w) {
        var left = Math.floor((w - s.length) / 2);
        return rep(" ", Math.max(0, left)) + s;
      }
      function month(m, y) {
        var first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
        var lines2 = ["Su Mo Tu We Th Fr Sa"], row = rep("   ", first), today = new Date();
        for (var d2 = 1; d2 <= days; d2++) {
          var cell = lpad(d2, 2);
          if (d2 === today.getDate() && m === today.getMonth() && y === today.getFullYear()) {
            cell = ESC + INV + "m" + cell + ESC + "0m";
          }
          row += cell + " ";
          if ((first + d2) % 7 === 0) { lines2.push(row.replace(/\s+$/, "")); row = ""; }
        }
        if (row.trim()) lines2.push(row.replace(/\s+$/, ""));
        while (lines2.length < 7) lines2.push("");
        return lines2;
      }
    }
  });

  /* --------------------------------------------------------- memory, cpu */
  function upSecs() { return Math.floor((Date.now() - BOOT) / 1000); }
  function upPretty() {
    var s = upSecs(), d2 = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    var parts = [];
    if (d2) parts.push(d2 + (d2 === 1 ? " day" : " days"));
    if (h) parts.push(h + (h === 1 ? " hour" : " hours"));
    parts.push(m + (m === 1 ? " min" : " mins"));
    return parts.join(", ");
  }
  function upShort() {
    var s = upSecs(), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    return h ? h + ":" + two(m) : m + " min";
  }
  function loadAvg() {
    var t = Math.floor(Date.now() / 30000);
    return [(0.12 + (hash("l" + t) % 90) / 100).toFixed(2),
    (0.18 + (hash("m" + t) % 60) / 100).toFixed(2),
    (0.21 + (hash("n" + t) % 40) / 100).toFixed(2)];
  }
  function memUsed(ctx) {
    var d = D(ctx), base2 = d.id === "alpine" ? 128 : d.id === "arch" ? 640 : 1180;
    return base2 + (hash("mem" + Math.floor(Date.now() / 20000)) % 220);
  }
  cmd("uptime", {
    help: "tell how long the system has been running",
    run: function (ctx, argv) {
      var la = loadAvg();
      if (argv[1] === "-p") return "up " + upPretty();
      if (argv[1] === "-s") return strftime("%Y-%m-%d %H:%M:%S", new Date(BOOT));
      return " " + clockTime(Date.now()) + " up  " + upShort() + ",  1 user,  load average: " + la.join(", ");
    }
  });
  cmd("free", {
    help: "display amount of free and used memory",
    run: function (ctx, argv) {
      var o = parse(argv), total = HW.memMiB, used = memUsed(ctx);
      var cache = Math.round(total * 0.24), free = total - used - cache, avail = total - used - Math.round(cache * 0.1);
      var unit = o.f.h || o.long.human ? "h" : o.f.g ? "g" : o.f.m ? "m" : "k";
      function v(mib) {
        /* free -h keeps three significant digits: 15Gi, 1.3Gi, 231Mi. */
        if (unit === "h") {
          if (mib < 1024) return mib + "Mi";
          var g = mib / 1024;
          return (g >= 10 ? String(Math.floor(g)) : g.toFixed(1)) + "Gi";
        }
        if (unit === "g") return String(Math.round(mib / 1024));
        if (unit === "m") return String(mib);
        return String(mib * 1024);
      }
      var head = pad("", 15) + ["total", "used", "free", "shared", "buff/cache", "available"]
        .map(function (x) { return lpad(x, 11); }).join(" ");
      var mem = pad("Mem:", 15) + [v(total), v(used), v(free), v(231), v(cache), v(avail)]
        .map(function (x) { return lpad(x, 11); }).join(" ");
      var swap = pad("Swap:", 15) + [v(HW.swapMiB), unit === "h" ? "0B" : "0", v(HW.swapMiB)]
        .map(function (x) { return lpad(x, 11); }).join(" ");
      return [head, mem, swap];
    }
  });
  cmd("lscpu", {
    help: "display information about the CPU architecture",
    run: function () {
      return ["Architecture:             x86_64",
        "  CPU op-mode(s):         32-bit, 64-bit",
        "  Address sizes:          48 bits physical, 48 bits virtual",
        "  Byte Order:             Little Endian",
        "CPU(s):                   " + HW.threads,
        "  On-line CPU(s) list:    0-" + (HW.threads - 1),
        "Vendor ID:                AuthenticAMD",
        "  Model name:             " + HW.cpu,
        "    CPU family:           25",
        "    Model:                33",
        "    Thread(s) per core:   2",
        "    Core(s) per socket:   " + HW.cores,
        "    Socket(s):            1",
        "    Stepping:             2",
        "    Frequency boost:      enabled",
        "    CPU(s) scaling MHz:   " + (58 + (hash("mhz" + Math.floor(Date.now() / 15000)) % 40)) + "%",
        "    CPU max MHz:          " + HW.maxMhz.toFixed(4),
        "    CPU min MHz:          " + HW.minMhz.toFixed(4),
        "    BogoMIPS:             7585.66",
        "    Flags:                fpu vme de pse tsc msr pae mce cx8 apic sep mtrr pge mca",
        "                          cmov pat pse36 clflush mmx fxsr sse sse2 ht syscall nx",
        "                          mmxext fxsr_opt pdpe1gb rdtscp lm constant_tsc rep_good",
        "                          nopl xtopology nonstop_tsc cpuid extd_apicid aperfmperf",
        "                          rapl pni pclmulqdq monitor ssse3 fma cx16 sse4_1 sse4_2",
        "                          movbe popcnt aes xsave avx f16c rdrand lahf_lm cmp_legacy",
        "                          svm extapic cr8_legacy abm sse4a misalignsse 3dnowprefetch",
        "Virtualisation features:",
        "  Virtualisation:         AMD-V",
        "Caches (sum of all):",
        "  L1d:                    256 KiB (8 instances)",
        "  L1i:                    256 KiB (8 instances)",
        "  L2:                     4 MiB (8 instances)",
        "  L3:                     32 MiB (1 instance)",
        "NUMA:",
        "  NUMA node(s):           1",
        "  NUMA node0 CPU(s):      0-" + (HW.threads - 1)];
    }
  });
  cmd("lsblk", {
    help: "list block devices",
    run: function (ctx, argv) {
      var o = parse(argv);
      var head = "NAME        MAJ:MIN RM   SIZE RO TYPE MOUNTPOINTS";
      if (o.f.f) {
        return ["NAME        FSTYPE FSVER LABEL UUID                                 FSAVAIL FSUSE% MOUNTPOINTS",
          "nvme0n1                                                                                  ",
          "|-nvme0n1p1 vfat   FAT32       B4C2-19F7                               504.4M     2% /boot/efi",
          "`-nvme0n1p2 ext4   1.0         2f1e8c4a-9b7d-4c3e-8a15-6f2b9d0e7c31    427.6G     4% /"];
      }
      return [head,
        "nvme0n1     259:0    0 " + lpad(HW.diskSize, 5) + "  0 disk ",
        "|-nvme0n1p1 259:1    0   511M  0 part /boot/efi",
        "`-nvme0n1p2 259:2    0 476.4G  0 part /"];
    }
  });
  cmd("mount", {
    help: "show mounted file systems",
    run: function (ctx, argv) {
      if (argv.length > 1 && !isRoot(ctx)) {
        throw fail("mount: only root can use \"--options\" option", 1);
      }
      var out = ["sysfs on /sys type sysfs (rw,nosuid,nodev,noexec,relatime)",
        "proc on /proc type proc (rw,nosuid,nodev,noexec,relatime)",
        "udev on /dev type devtmpfs (rw,nosuid,relatime,size=8139248k,nr_inodes=2034812,mode=755)",
        "devpts on /dev/pts type devpts (rw,nosuid,noexec,relatime,gid=5,mode=620,ptmxmode=000)",
        "tmpfs on /run type tmpfs (rw,nosuid,nodev,noexec,relatime,size=1592256k,mode=755)",
        "/dev/nvme0n1p2 on / type ext4 (rw,relatime,errors=remount-ro)",
        "securityfs on /sys/kernel/security type securityfs (rw,nosuid,nodev,noexec,relatime)",
        "tmpfs on /dev/shm type tmpfs (rw,nosuid,nodev,inode64)",
        "tmpfs on /run/lock type tmpfs (rw,nosuid,nodev,noexec,relatime,size=5120k)",
        "cgroup2 on /sys/fs/cgroup type cgroup2 (rw,nosuid,nodev,noexec,relatime,nsdelegate)",
        "/dev/nvme0n1p1 on /boot/efi type vfat (rw,relatime,fmask=0077,dmask=0077,codepage=437)",
        "tmpfs on /run/user/1000 type tmpfs (rw,nosuid,nodev,relatime,size=1592252k,uid=1000,gid=1000)"];
      if (D(ctx).id === "alpine") out.splice(9, 1);
      return out;
    }
  });

  /* ------------------------------------------------------------ processes */
  function procTable(ctx) {
    var d = D(ctx), t = Math.floor(Date.now() / 4000), out = [];
    var base2 = d.systemd
      ? [[1, "root", "/sbin/init splash", 168404, 13072, 0.0, 3],
      [2, "root", "[kthreadd]", 0, 0, 0.0, 0],
      [3, "root", "[rcu_gp]", 0, 0, 0.0, 0],
      [11, "root", "[ksoftirqd/0]", 0, 0, 0.0, 2],
      [418, "root", "/lib/systemd/systemd-journald", 68420, 24108, 0.1, 14],
      [452, "root", "/lib/systemd/systemd-udevd", 33112, 6820, 0.0, 3],
      [812, "root", "/usr/sbin/NetworkManager --no-daemon", 412208, 21044, 0.0, 8],
      [881, "messagebus", "/usr/bin/dbus-daemon --system --address=systemd:", 9812, 5624, 0.0, 6],
      [890, "root", "/usr/sbin/cron -f -P", 8968, 3212, 0.0, 1],
      [904, "systemd-resolve", "/lib/systemd/systemd-resolved", 26140, 12820, 0.0, 4],
      [1024, "root", "sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups", 15420, 8104, 0.0, 2],
      [1102, "root", "/usr/sbin/gdm3", 245108, 8420, 0.0, 1],
      [1240, "sayer", "/lib/systemd/systemd --user", 21408, 11204, 0.0, 5],
      [1420, "sayer", "/usr/bin/gnome-shell", 4812204, 218404, 2.4, 412],
      [1512, "sayer", "/usr/bin/pipewire", 128204, 9820, 0.1, 21],
      [1518, "sayer", "/usr/bin/wireplumber", 194208, 18240, 0.1, 18],
      [1604, "sayer", "/usr/libexec/gnome-terminal-server", 812408, 61204, 0.3, 44],
      [2208, "root", "/usr/libexec/upowerd", 312104, 7820, 0.0, 1],
      [3402, "sayer", "-bash", 12804, 5620, 0.0, 0]]
      : [[1, "root", "/sbin/init", 2408, 1204, 0.0, 3],
      [2, "root", "[kthreadd]", 0, 0, 0.0, 0],
      [412, "root", "/sbin/syslogd -t", 1620, 820, 0.0, 0],
      [418, "root", "/sbin/crond -c /etc/crontabs", 1620, 812, 0.0, 0],
      [512, "root", "/usr/sbin/sshd -D", 9820, 3204, 0.0, 0],
      [1024, "root", "/sbin/getty 38400 tty1", 1608, 704, 0.0, 0],
      [3402, "sayer", "-ash", 1704, 1024, 0.0, 0]];
    if (installedPkgs(ctx).indexOf("nginx") >= 0) {
      base2.push([2404, "root", "nginx: master process /usr/sbin/nginx -g daemon on; master_process on;", 55204, 2408, 0.0, 0]);
      base2.push([2405, "www-data", "nginx: worker process", 55840, 6120, 0.0, 1]);
    }
    if (installedPkgs(ctx).indexOf("docker.io") >= 0 || installedPkgs(ctx).indexOf("docker") >= 0) {
      base2.push([2610, "root", "/usr/bin/dockerd -H fd:// --containerd=/run/containerd/containerd.sock", 1912404, 82104, 0.2, 62]);
    }
    for (var i = 0; i < base2.length; i++) {
      var p = base2[i];
      if (S.killed[p[0]]) continue;
      var cpu = p[5] === 0 ? (hash("c" + p[0] + t) % 100 < 88 ? 0 : 0.3)
        : Math.round((p[5] + (hash("c" + p[0] + t) % 30) / 10) * 10) / 10;
      out.push({
        pid: p[0], user: p[1], cmd: p[2], vsz: p[3], rss: p[4], cpu: cpu,
        mem: Math.round(p[4] / (HW.memMiB * 1024) * 1000) / 10,
        time: p[6], tty: p[0] === 3402 ? "pts/0" : "?",
        stat: p[0] === 1 ? "Ss" : p[2][0] === "[" ? "I<" : p[0] === 3402 ? "Ss" : "Ssl"
      });
    }
    return out;
  }
  /* The short name top and htop show, not the whole command line. */
  function procName(ctx, p) {
    if (p.pid === 1) return D(ctx).systemd ? "systemd" : "init";
    var s = p.cmd.split(" ")[0].replace(/[\[\]]/g, "").replace(/:$/, "");
    return base(s);
  }
  function hms(sec) {
    return two(Math.floor(sec / 3600)) + ":" + two(Math.floor(sec % 3600 / 60)) + ":" + two(sec % 60);
  }
  cmd("ps", {
    help: "report a snapshot of the current processes",
    man: "ps [options]\n\n  aux      every process, BSD syntax\n  -ef      every process, full format\n  -e       every process\n" +
      "  With no options, the processes on this terminal.",
    run: function (ctx, argv) {
      var flat = argv.slice(1).join(" ");
      var all = /a|e/.test(flat.replace(/-/g, "")) && flat !== "";
      var ps = procTable(ctx), out = [];
      var self = { pid: 3489 + (hash("ps" + Date.now()) % 40), user: who(ctx), cmd: "ps " + argv.slice(1).join(" "), vsz: 9812, rss: 3204, cpu: 0.0, mem: 0.0, time: 0, tty: "pts/0", stat: "R+" };
      if (!all) {
        out.push("    PID TTY          TIME CMD");
        out.push(lpad(3402, 7) + " pts/0    " + hms(0) + " " + (D(ctx).ash ? "ash" : "bash"));
        out.push(lpad(self.pid, 7) + " pts/0    " + hms(0) + " ps");
        return out;
      }
      ps.push(self);
      if (flat.indexOf("f") >= 0 && flat.indexOf("-") === 0) {
        out.push(pad("UID", 9) + lpad("PID", 7) + lpad("PPID", 8) + "  C " +
          "STIME " + pad("TTY", 8) + " " + lpad("TIME", 8) + " CMD");
        for (var i = 0; i < ps.length; i++) {
          var p = ps[i];
          out.push(pad(p.user, 9) + lpad(p.pid, 7) + lpad(p.pid === 1 ? 0 : 1, 8) + "  0 " +
            strftime("%H:%M", new Date(BOOT)) + " " + pad(p.tty, 8) + " " + hms(p.time) + " " + p.cmd);
        }
        return out;
      }
      /* Header and rows share their widths so the columns actually line up. */
      out.push(pad("USER", 9) + lpad("PID", 6) + lpad("%CPU", 5) + lpad("%MEM", 5) +
        lpad("VSZ", 7) + lpad("RSS", 6) + " " + pad("TTY", 8) + " " + pad("STAT", 5) +
        "START" + " " + lpad("TIME", 6) + " COMMAND");
      for (i = 0; i < ps.length; i++) {
        p = ps[i];
        out.push(pad(p.user, 9) + lpad(p.pid, 6) + lpad(p.cpu.toFixed(1), 5) + lpad(p.mem.toFixed(1), 5) +
          lpad(p.vsz, 7) + lpad(p.rss, 6) + " " + pad(p.tty, 8) + " " + pad(p.stat, 5) +
          strftime("%H:%M", new Date(BOOT)) + " " + lpad(Math.floor(p.time / 60) + ":" + two(p.time % 60), 6) + " " + p.cmd);
      }
      return out;
    }
  });
  cmd("kill", {
    help: "send a signal to a process",
    run: function (ctx, argv) {
      var args = argv.slice(1), sig = "TERM";
      while (args.length && args[0][0] === "-") {
        var a = args.shift();
        if (a === "-l") {
          return [" 1) SIGHUP\t 2) SIGINT\t 3) SIGQUIT\t 4) SIGILL\t 5) SIGTRAP",
            " 6) SIGABRT\t 7) SIGBUS\t 8) SIGFPE\t 9) SIGKILL\t10) SIGUSR1",
            "11) SIGSEGV\t12) SIGUSR2\t13) SIGPIPE\t14) SIGALRM\t15) SIGTERM"];
        }
        sig = a.slice(1);
      }
      if (!args.length) throw fail("kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]", 2);
      var ps = procTable(ctx), code = 0;
      for (var i = 0; i < args.length; i++) {
        var pid = parseInt(args[i], 10);
        if (isNaN(pid)) { ctx.err("kill: " + args[i] + ": arguments must be process or job IDs"); code = 1; continue; }
        var found = null;
        for (var j = 0; j < ps.length; j++) if (ps[j].pid === pid) found = ps[j];
        if (!found) { ctx.err("kill: (" + pid + ") - No such process"); code = 1; continue; }
        if (found.user !== who(ctx) && !isRoot(ctx)) {
          ctx.err("kill: (" + pid + ") - Operation not permitted"); code = 1; continue;
        }
        if (pid === 1) { ctx.err("kill: (1) - Operation not permitted"); code = 1; continue; }
        S.killed[pid] = true;
      }
      if (code) ctx.exit(code);
    }
  });
  cmd("jobs", { help: "list active jobs", run: function () { return; } });

  cmd("which", {
    help: "locate a command",
    run: function (ctx, argv) {
      var o = parse(argv), out = [], code = 0;
      if (!o.args.length) return;
      for (var i = 0; i < o.args.length; i++) {
        var n = o.args[i];
        if (ctx.fs.exists("/usr/bin/" + n)) out.push("/usr/bin/" + n);
        else if (ctx.fs.exists("/bin/" + n)) out.push("/bin/" + n);
        else if (ctx.fs.exists("/usr/sbin/" + n)) out.push("/usr/sbin/" + n);
        else if (CMDS[n] && haveCmd(ctx, n)) out.push("/usr/bin/" + n);
        else code = 1;
      }
      if (code) ctx.exit(code);
      return out;
    }
  });
  cmd("whereis", {
    help: "locate the binary, source and manual page files for a command",
    run: function (ctx, argv) {
      var o = parse(argv), out = [];
      for (var i = 0; i < o.args.length; i++) {
        var n = o.args[i], parts = [n + ":"];
        if (ctx.fs.exists("/usr/bin/" + n)) parts.push("/usr/bin/" + n);
        if (ctx.fs.exists("/usr/sbin/" + n)) parts.push("/usr/sbin/" + n);
        if (ctx.fs.exists("/bin/" + n)) parts.push("/bin/" + n);
        if (CMDS[n] || ctx.fs.exists("/usr/bin/" + n)) parts.push("/usr/share/man/man1/" + n + ".1.gz");
        out.push(parts.join(" "));
      }
      return out;
    }
  });

  /* ------------------------------------------------------------------ top */
  function meterBar(pct, width, colour) {
    var full = Math.round(pct / 100 * width), s = "";
    for (var i = 0; i < width; i++) s += i < full ? "|" : " ";
    return ESC + "0;" + colour + "m" + s + ESC + "0m";
  }
  function fullScreen(ctx, draw, onKey, interval) {
    if (!ctx.term || !ctx.term.raw) throw fail("this terminal cannot run full-screen programs", 1);
    return new Promise(function (resolve) {
      var done = false;
      function paint() {
        if (done) return;
        if (ctx.term.clear) ctx.term.clear();
        ctx.write(draw().join("\n") + "\n");
      }
      paint();
      var iv = interval ? setInterval(paint, interval) : null;
      ctx.term.raw(function (k, ev) {
        if (done) return false;
        var key = normKey(k, ev);
        if (key === "") return true;
        var r = onKey(key, paint);
        if (r === false) {
          done = true;
          if (iv) clearInterval(iv);
          if (ctx.term.clear) ctx.term.clear();
          resolve();
          return false;
        }
        paint();
        return true;
      });
    });
  }
  cmd("top", {
    help: "display Linux processes",
    man: "top\n\nFull screen process viewer. q quits, Ctrl+C quits, M sorts by memory,\nP sorts by CPU.",
    run: function (ctx) {
      var sortKey = "cpu";
      return fullScreen(ctx, frame, function (key) {
        if (key === "q" || key === "^C") return false;
        if (key === "M") sortKey = "mem";
        if (key === "P") sortKey = "cpu";
        return true;
      }, 1500);
      function frame() {
        var d = D(ctx), ps = procTable(ctx), la = loadAvg();
        ps.sort(function (a, b) { return b[sortKey] - a[sortKey]; });
        var used = memUsed(ctx), cache = Math.round(HW.memMiB * 0.24);
        var totalCpu = 0;
        for (var i = 0; i < ps.length; i++) totalCpu += ps[i].cpu;
        var us = Math.min(99, totalCpu), sy = Math.round(us * 0.4 * 10) / 10;
        var out = [
          "top - " + clockTime(Date.now()) + " up " + upShort() + ",  1 user,  load average: " + la.join(", "),
          "Tasks: " + lpad(ps.length + 78, 3) + " total,   1 running, " + lpad(ps.length + 77, 3) +
          " sleeping,   0 stopped,   0 zombie",
          "%Cpu(s): " + lpad(us.toFixed(1), 5) + " us, " + lpad(sy.toFixed(1), 4) + " sy,  0.0 ni, " +
          lpad((100 - us - sy).toFixed(1), 5) + " id,  0.2 wa,  0.0 hi,  0.1 si,  0.0 st",
          "MiB Mem : " + lpad(HW.memMiB.toFixed(1), 9) + " total, " + lpad((HW.memMiB - used - cache).toFixed(1), 9) +
          " free, " + lpad(used.toFixed(1), 9) + " used, " + lpad(cache.toFixed(1), 9) + " buff/cache",
          "MiB Swap: " + lpad(HW.swapMiB.toFixed(1), 9) + " total, " + lpad(HW.swapMiB.toFixed(1), 9) +
          " free, " + lpad("0.0", 9) + " used. " + lpad((HW.memMiB - used).toFixed(1), 9) + " avail Mem",
          "",
          ESC + INV + "m" + pad("    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND", cols(ctx)) + ESC + "0m"
        ];
        var room = Math.max(4, rows(ctx) - out.length - 1);
        for (i = 0; i < Math.min(ps.length, room); i++) {
          var p = ps[i];
          out.push(lpad(p.pid, 7) + " " + pad(p.user.slice(0, 8), 9) + " 20   0 " +
            lpad(p.vsz, 7) + " " + lpad(p.rss, 6) + " " + lpad(Math.round(p.rss * 0.6), 6) + " " +
            (p.stat[0] === "R" ? "R" : "S") + " " + lpad(p.cpu.toFixed(1), 5) + " " +
            lpad(p.mem.toFixed(1), 5) + " " + lpad(Math.floor(p.time / 60) + ":" + two(p.time % 60) + "." + two(p.pid % 100), 9) +
            " " + procName(ctx, p));
        }
        return out;
      }
    }
  });
  cmd("htop", {
    help: "interactive process viewer",
    run: function (ctx) {
      need(ctx, "htop");
      var sortKey = "cpu";
      return fullScreen(ctx, frame, function (key) {
        if (key === "q" || key === "^C" || key === "^Q") return false;
        if (key === "M") sortKey = "mem";
        if (key === "P") sortKey = "cpu";
        return true;
      }, 1500);
      function frame() {
        var ps = procTable(ctx), la = loadAvg(), out = [];
        ps.sort(function (a, b) { return b[sortKey] - a[sortKey]; });
        var t = Math.floor(Date.now() / 1500);
        var w = Math.max(20, Math.floor((cols(ctx) - 24) / 2));
        for (var cpuI = 0; cpuI < 8; cpuI += 2) {
          var line = "";
          for (var k = 0; k < 2; k++) {
            var idx = cpuI + k, pct = (hash("cpu" + idx + t) % 45) + (idx === 0 ? 8 : 1);
            line += lpad(idx + 1, 3) + " [" + meterBar(pct, w - 8, pct > 60 ? "31" : "32") +
              lpad(pct.toFixed(1) + "%", 6) + "]";
          }
          out.push(line);
        }
        var used = memUsed(ctx), cache = Math.round(HW.memMiB * 0.24);
        out.push("Mem[" + meterBar(used / HW.memMiB * 100, w * 2 - 22, "32") +
          lpad((used / 1024).toFixed(2) + "G/" + (HW.memMiB / 1024).toFixed(1) + "G", 18) + "]");
        out.push("Swp[" + meterBar(0, w * 2 - 22, "33") + lpad("0K/2.00G", 18) + "]");
        out.push("");
        out.push("  Tasks: " + (ps.length + 78) + ", 412 thr; 1 running");
        out.push("  Load average: " + la.join(" ") + "   Uptime: " + upShort());
        out.push("");
        out.push(ESC + "30;42m" + pad("    PID USER      PRI  NI  VIRT   RES   SHR S CPU%·MEM%   TIME+  Command", cols(ctx)) + ESC + "0m");
        var room = Math.max(4, rows(ctx) - out.length - 2);
        for (var i = 0; i < Math.min(ps.length, room); i++) {
          var p = ps[i];
          out.push(lpad(p.pid, 7) + " " + pad(p.user.slice(0, 8), 9) + " 20   0 " +
            lpad(hsize(p.vsz * 1024), 5) + " " + lpad(hsize(p.rss * 1024), 5) + " " +
            lpad(hsize(p.rss * 600), 5) + " S " + lpad(p.cpu.toFixed(1), 4) + " " +
            lpad(p.mem.toFixed(1), 5) + " " + lpad(Math.floor(p.time / 60) + ":" + two(p.time % 60), 7) + " " +
            ESC + "32m" + p.cmd.split(" ")[0] + ESC + "0m" + " " + p.cmd.split(" ").slice(1).join(" "));
        }
        out.push(ESC + "30;46m" + pad("F1Help  F2Setup F3Search F4Filter F5Tree  F6SortBy F7Nice- F8Nice+ F9Kill  F10Quit", cols(ctx)) + ESC + "0m");
        return out;
      }
    }
  });

  /* --------------------------------------------------------------- neofetch */
  cmd("neofetch", {
    help: "show system information with the distro logo",
    run: function (ctx) {
      var d = D(ctx), logo = LOGOS[d.id] || LOGOS.ubuntu, sh = shellOf(ctx);
      var accent = d.logC;
      var pkgs = d.pkgCount + installedPkgs(ctx).length;
      var info = [];
      var u = who(ctx) + "@" + H(ctx);
      info.push(c(BOLD + ";" + accent, u));
      info.push(rep("-", plainLen(u)));
      function row(k, v) { info.push(c(BOLD + ";" + accent, k) + ": " + v); }
      row("OS", d.pretty + " x86_64");
      row("Host", "MS-7C56 B550M PRO-VDH WIFI");
      row("Kernel", d.kernel);
      row("Uptime", upPretty());
      row("Packages", pkgs + " (" + d.pkgTool + ")");
      row("Shell", (sh === "ash" ? "ash" : sh) + " " + shellVersion(ctx, sh));
      row("Resolution", "1920x1080");
      row("Terminal", "sayer-term");
      row("CPU", HW.cpuShort + " (" + HW.threads + ") @ " + (HW.mhz / 1000).toFixed(3) + "GHz");
      row("GPU", HW.gpu);
      row("Memory", memUsed(ctx) + "MiB / " + HW.memMiB + "MiB");
      info.push("");
      var blocks = "", blocks2 = "";
      for (var i = 0; i < 8; i++) blocks += ESC + "4" + i + "m   " + ESC + "0m";
      for (i = 0; i < 8; i++) blocks2 += ESC + "10" + i + "m   " + ESC + "0m";
      info.push(blocks);
      info.push(blocks2);
      var w = 0;
      for (i = 0; i < logo.length; i++) w = Math.max(w, logo[i].length);
      var out = [], n = Math.max(logo.length, info.length);
      var narrow = cols(ctx) < w + 44;
      if (narrow) {
        for (i = 0; i < logo.length; i++) out.push(c(BOLD + ";" + accent, logo[i]));
        out.push("");
        return out.concat(info);
      }
      for (i = 0; i < n; i++) {
        var l = logo[i] == null ? "" : logo[i];
        out.push(c(BOLD + ";" + accent, pad(l, w + 3)) + (info[i] == null ? "" : info[i]));
      }
      return out;
    }
  });
  /* ------------------------------------------------------------- systemd */
  function unitList(ctx) {
    var d = D(ctx);
    if (!S.units) {
      var u = {};
      function add(name, desc, active, enabled, pid, mem, proc) {
        u[name] = {
          name: name, desc: desc, active: active, enabled: enabled, pid: pid, mem: mem,
          proc: proc || name.replace(/\.service$/, "").replace(/@.*/, "")
        };
      }
      add("systemd-journald.service", "Journal Service", true, true, 418, "24.1M");
      add("systemd-udevd.service", "Rule-based Manager for Device Events and Files", true, true, 452, "6.7M");
      add("systemd-resolved.service", "Network Name Resolution", true, true, 904, "12.5M");
      add("systemd-timesyncd.service", "Network Time Synchronization", true, true, 908, "1.4M");
      add("NetworkManager.service", "Network Manager", true, true, 812, "20.5M");
      add("dbus.service", "D-Bus System Message Bus", true, true, 881, "5.5M");
      add(d.id === "arch" || d.id === "fedora" ? "sshd.service" : "ssh.service",
        "OpenBSD Secure Shell server", true, true, 1024, "4.4M", "sshd");
      add(d.id === "fedora" ? "crond.service" : "cron.service",
        "Regular background program processing daemon", true, true, 890, "3.1M", "cron");
      add("getty@tty1.service", "Getty on tty1", true, true, 1052, "1.1M", "agetty");
      add("bluetooth.service", "Bluetooth service", true, true, 1210, "3.2M");
      add("cups.service", "CUPS Scheduler", false, false, 0, "0B");
      add("nginx.service", "A high performance web server and a reverse proxy server", false, false, 0, "0B");
      add("docker.service", "Docker Application Container Engine", false, false, 0, "0B");
      add("postgresql.service", "PostgreSQL RDBMS", false, false, 0, "0B");
      if (d.id === "fedora") add("firewalld.service", "firewalld - dynamic firewall daemon", true, true, 940, "38.2M");
      else add("ufw.service", "Uncomplicated firewall", true, true, 0, "0B");
      add("gdm.service", "GNOME Display Manager", true, true, 1102, "8.2M");
      S.units = u;
    }
    return S.units;
  }
  function findUnit(ctx, name) {
    var u = unitList(ctx);
    if (u[name]) return u[name];
    if (u[name + ".service"]) return u[name + ".service"];
    return null;
  }
  cmd("systemctl", {
    help: "control the systemd system and service manager",
    man: "systemctl [OPTIONS...] COMMAND [UNIT...]\n\n  status UNIT     show runtime status\n  start UNIT      start a unit\n" +
      "  stop UNIT       stop a unit\n  restart UNIT    restart a unit\n  enable UNIT     enable a unit at boot\n" +
      "  disable UNIT    disable a unit\n  is-active UNIT  check whether a unit is running\n  list-units      list loaded units",
    run: function (ctx, argv) {
      var d = D(ctx);
      if (!d.systemd) throw noCmd(ctx, "systemctl");
      var o = parse(argv), verb = o.args[0] || "list-units", name = o.args[1];
      var units = unitList(ctx);
      if (verb === "list-units" || verb === "list-unit-files") {
        var keys = sortNames(Object.keys(units)), out = [];
        out.push(pad("UNIT", 34) + pad("LOAD", 8) + pad("ACTIVE", 9) + pad("SUB", 9) + "DESCRIPTION");
        for (var i = 0; i < keys.length; i++) {
          var un = units[keys[i]];
          out.push(pad(un.name, 34) + pad("loaded", 8) + pad(un.active ? "active" : "inactive", 9) +
            pad(un.active ? "running" : "dead", 9) + un.desc);
        }
        out.push("");
        out.push("LOAD   = Reflects whether the unit definition was properly loaded.");
        out.push("ACTIVE = The high-level unit activation state.");
        out.push("SUB    = The low-level unit activation state.");
        out.push("");
        out.push(keys.length + " loaded units listed.");
        return out;
      }
      if (!name) throw fail("Too few arguments.", 1);
      var unit = findUnit(ctx, name);
      if (!unit) {
        if (verb === "status") throw fail("Unit " + name + (/\./.test(name) ? "" : ".service") + " could not be found.", 4);
        throw fail("Failed to " + verb + " " + name + ".service: Unit " + name + ".service not found.", 5);
      }
      if (verb === "status") {
        var dot = unit.active ? c(GRN, "●") : c(WHT, "○");
        var res = [dot + " " + unit.name + " - " + unit.desc,
        "     Loaded: loaded (/usr/lib/systemd/system/" + unit.name + "; " +
        (unit.enabled ? "enabled" : "disabled") + "; preset: enabled)",
        "     Active: " + (unit.active
          ? c(BOLD + ";" + GRN, "active (running)") + " since " + strftime("%a %Y-%m-%d %H:%M:%S %Z", new Date(BOOT)) + "; " + upShort() + " ago"
          : c(BOLD, "inactive (dead)"))];
        if (unit.active) {
          res.push("   Main PID: " + unit.pid + " (" + unit.proc + ")");
          res.push("      Tasks: 1 (limit: 18823)");
          res.push("     Memory: " + unit.mem + " (peak: " + unit.mem.replace(/[\d.]+/, function (n) {
            return (parseFloat(n) * 1.2).toFixed(1);
          }) + ")");
          res.push("        CPU: " + (hash(unit.name) % 900) + "ms");
          res.push("     CGroup: /system.slice/" + unit.name);
          res.push("             └─" + unit.pid + " /usr/sbin/" + unit.proc);
          res.push("");
          res.push(logTime(BOOT) + " " + d.host + " systemd[1]: Starting " + unit.name + " - " + unit.desc + "...");
          res.push(logTime(BOOT + 400) + " " + d.host + " systemd[1]: Started " + unit.name + " - " + unit.desc + ".");
        } else ctx.exit(3);
        return res;
      }
      if (verb === "is-active") { if (!unit.active) ctx.exit(3); return unit.active ? "active" : "inactive"; }
      if (verb === "is-enabled") { if (!unit.enabled) ctx.exit(1); return unit.enabled ? "enabled" : "disabled"; }
      if (verb === "cat") {
        return ["# /usr/lib/systemd/system/" + unit.name,
          "[Unit]",
          "Description=" + unit.desc,
          "After=network.target",
          "",
          "[Service]",
          "Type=notify",
          "ExecStart=/usr/sbin/" + unit.name.replace(/\.service$/, ""),
          "Restart=on-failure",
          "",
          "[Install]",
          "WantedBy=multi-user.target"];
      }
      if (["start", "stop", "restart", "enable", "disable", "reload"].indexOf(verb) < 0) {
        throw fail("Unknown command verb " + verb + ".", 1);
      }
      if (!isRoot(ctx)) {
        throw fail("Failed to " + verb + " " + unit.name + ": Interactive authentication required.\n" +
          "See system logs and 'systemctl status " + unit.name + "' for details.", 1);
      }
      if (verb === "start" || verb === "restart") { unit.active = true; if (!unit.pid) unit.pid = 2400 + (hash(unit.name) % 600); }
      if (verb === "stop") unit.active = false;
      if (verb === "enable") {
        unit.enabled = true;
        return "Created symlink /etc/systemd/system/multi-user.target.wants/" + unit.name +
          " → /usr/lib/systemd/system/" + unit.name + ".";
      }
      if (verb === "disable") {
        unit.enabled = false;
        return "Removed \"/etc/systemd/system/multi-user.target.wants/" + unit.name + "\".";
      }
      return;
    }
  });
  cmd("journalctl", {
    help: "query the systemd journal",
    man: "journalctl [OPTIONS...]\n\n  -u UNIT   show logs for a unit\n  -n N      show the last N lines\n" +
      "  -f        follow new entries\n  -b        this boot only\n  -r        newest first\n  -k        kernel messages only",
    run: function (ctx, argv, stdin) {
      var d = D(ctx);
      if (!d.systemd) throw noCmd(ctx, "journalctl");
      var o = parse(argv, "un"), out = [];
      var n = o.f.n && o.f.n !== true ? parseInt(o.f.n, 10) : (o.f.n === true ? 10 : 0);
      var unit = o.f.u && o.f.u !== true ? o.f.u : null;
      var src = lines(syslogLines(d));
      if (o.f.k) src = dmesgLines(d).map(function (l) { return logTime(BOOT) + " " + d.host + " kernel: " + l.replace(/^\[[^\]]+\]\s*/, ""); });
      if (unit) {
        var u = findUnit(ctx, unit);
        var tag = (u ? u.name : unit).replace(/\.service$/, "");
        src = [logTime(BOOT) + " " + d.host + " systemd[1]: Starting " + tag + ".service...",
        logTime(BOOT + 300) + " " + d.host + " " + tag + "[" + ((u && u.pid) || 1024) + "]: started",
        logTime(BOOT + 400) + " " + d.host + " systemd[1]: Started " + tag + ".service.",
        logTime(BOOT + 3600000) + " " + d.host + " " + tag + "[" + ((u && u.pid) || 1024) + "]: reloaded configuration"];
      }
      out.push("-- Journal begins at " + strftime("%a %Y-%m-%d %H:%M:%S %Z", new Date(BOOT - 86400000 * 21)) +
        ", ends at " + strftime("%a %Y-%m-%d %H:%M:%S %Z", new Date()) + ". --");
      if (o.f.r) src = src.slice().reverse();
      if (n) src = o.f.r ? src.slice(0, n) : src.slice(-n);
      out = out.concat(src);
      return out;
    }
  });
  cmd("dmesg", {
    help: "print or control the kernel ring buffer",
    run: function (ctx, argv) {
      var o = parse(argv), d = D(ctx), src = dmesgLines(d);
      if (!isRoot(ctx) && d.id !== "arch" && d.id !== "alpine") {
        throw fail("dmesg: read kernel buffer failed: Operation not permitted", 1);
      }
      if (o.f.T || o.long["ctime"]) {
        src = src.map(function (l) {
          var m = /^\[\s*([\d.]+)\]\s*(.*)$/.exec(l);
          if (!m) return l;
          return "[" + strftime("%a %b %e %H:%M:%S %Y", new Date(BOOT + parseFloat(m[1]) * 1000)) + "] " + m[2];
        });
      }
      if (o.f.k) src = src.filter(function (l) { return /kernel|Linux|Memory|CPU/.test(l); });
      return src;
    }
  });
  cmd("rc-status", {
    help: "show the status of OpenRC services",
    run: function (ctx) {
      if (D(ctx).systemd) throw noCmd(ctx, "rc-status");
      return ["Runlevel: default",
        " crond                                                             [  started  ]",
        " sshd                                                              [  started  ]",
        " syslog                                                            [  started  ]",
        " networking                                                        [  started  ]",
        "Dynamic Runlevel: hotplugged",
        "Dynamic Runlevel: needed/wanted",
        "Dynamic Runlevel: manual"];
    }
  });
  cmd("rc-service", {
    help: "control OpenRC services",
    run: function (ctx, argv) {
      if (D(ctx).systemd) throw noCmd(ctx, "rc-service");
      var name = argv[1], verb = argv[2];
      if (!name || !verb) throw fail("Usage: rc-service [options] <service> <cmd>", 1);
      if (!isRoot(ctx)) throw fail(" * " + name + ": Permission denied", 1);
      return " * " + (verb === "start" ? "Starting " : verb === "stop" ? "Stopping " : "Restarting ") +
        name + " ..." + rep(" ", Math.max(1, 44 - name.length)) + "[ ok ]";
    }
  });

  /* --------------------------------------------------------------- network */
  cmd("ip", {
    help: "show and manipulate routing, devices and tunnels",
    run: function (ctx, argv) {
      var sub = (argv[1] || "").replace(/^-/, ""), what = argv[2] || "";
      if (sub === "a" || sub === "addr" || sub === "address" || sub === "") {
        return ["1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000",
          "    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00",
          "    inet 127.0.0.1/8 scope host lo",
          "       valid_lft forever preferred_lft forever",
          "    inet6 ::1/128 scope host noprefixroute",
          "       valid_lft forever preferred_lft forever",
          "2: " + HW.nic + ": <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000",
          "    link/ether " + HW.mac + " brd ff:ff:ff:ff:ff:ff",
          "    inet " + HW.ip + "/24 brd 10.0.2.255 scope global dynamic noprefixroute " + HW.nic,
          "       valid_lft 3241sec preferred_lft 3241sec",
          "    inet6 fe80::5054:ff:fe9b:1f2a/64 scope link noprefixroute",
          "       valid_lft forever preferred_lft forever"];
      }
      if (sub === "l" || sub === "link") {
        return ["1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN mode DEFAULT group default qlen 1000",
          "    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00",
          "2: " + HW.nic + ": <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc fq_codel state UP mode DEFAULT group default qlen 1000",
          "    link/ether " + HW.mac + " brd ff:ff:ff:ff:ff:ff"];
      }
      if (sub === "r" || sub === "route") {
        return ["default via " + HW.gw + " dev " + HW.nic + " proto dhcp src " + HW.ip + " metric 100",
          "10.0.2.0/24 dev " + HW.nic + " proto kernel scope link src " + HW.ip + " metric 100"];
      }
      if (sub === "n" || sub === "neigh") {
        return [HW.gw + " dev " + HW.nic + " lladdr 52:54:00:12:35:00 REACHABLE"];
      }
      throw fail("Object \"" + argv[1] + "\" is unknown, try \"ip help\".", 1);
    }
  });
  cmd("ifconfig", {
    help: "configure a network interface",
    run: function (ctx, argv) {
      var mem = memUsed(ctx);
      return [HW.nic + ": flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500",
        "        inet " + HW.ip + "  netmask 255.255.255.0  broadcast 10.0.2.255",
        "        inet6 fe80::5054:ff:fe9b:1f2a  prefixlen 64  scopeid 0x20<link>",
        "        ether " + HW.mac + "  txqueuelen 1000  (Ethernet)",
        "        RX packets " + (128204 + mem) + "  bytes " + (184220418 + mem * 811) + " (184.2 MB)",
        "        RX errors 0  dropped 0  overruns 0  frame 0",
        "        TX packets " + (88204 + mem) + "  bytes " + (12420118 + mem * 402) + " (12.4 MB)",
        "        TX errors 0  dropped 0 overruns 0  carrier 0  collisions 0",
        "",
        "lo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536",
        "        inet 127.0.0.1  netmask 255.0.0.0",
        "        inet6 ::1  prefixlen 128  scopeid 0x10<host>",
        "        loop  txqueuelen 1000  (Local Loopback)",
        "        RX packets 4820  bytes 482044 (482.0 KB)",
        "        RX errors 0  dropped 0  overruns 0  frame 0",
        "        TX packets 4820  bytes 482044 (482.0 KB)",
        "        TX errors 0  dropped 0 overruns 0  carrier 0  collisions 0"];
    }
  });
  var LOCAL_HOSTS = { "localhost": "127.0.0.1", "127.0.0.1": "127.0.0.1", "::1": "::1" };
  cmd("ping", {
    help: "send ICMP ECHO_REQUEST to network hosts",
    man: "ping [-c count] destination\n\nOnly the loopback interface exists here. Anything else fails to resolve,\nbecause this page never touches the network.",
    run: function (ctx, argv) {
      var o = parse(argv, "cizsW"), host = o.args[0];
      if (!host) throw fail("ping: usage error: Destination address required", 2);
      var d = D(ctx);
      if (host === d.host || host === H(ctx)) LOCAL_HOSTS[host] = HW.ip;
      var ip = LOCAL_HOSTS[host];
      if (!ip) throw fail("ping: " + host + ": Temporary failure in name resolution", 2);
      var count = o.f.c && o.f.c !== true ? parseInt(o.f.c, 10) : 4;
      ctx.write("PING " + host + " (" + ip + ") 56(84) bytes of data.\n");
      var times = [];
      return new Promise(function (resolve) {
        var i = 0, stopped = false;
        var iv = setInterval(function () {
          if (stopped) return;
          i++;
          var ms = (0.024 + (hash("p" + i + Date.now()) % 40) / 1000).toFixed(3);
          times.push(parseFloat(ms));
          ctx.write("64 bytes from " + host + " (" + ip + "): icmp_seq=" + i + " ttl=64 time=" + ms + " ms\n");
          if (i >= count) finish();
        }, 620);
        if (ctx.term && ctx.term.raw) {
          ctx.term.raw(function (k, ev) {
            var key = normKey(k, ev);
            if (key === "^C" || key === "q") { finish(); return false; }
            return true;
          });
        }
        function finish() {
          if (stopped) return;
          stopped = true; clearInterval(iv);
          ctx.write("\n--- " + host + " ping statistics ---\n");
          ctx.write(times.length + " packets transmitted, " + times.length + " received, 0% packet loss, time " +
            Math.max(0, times.length * 620 - 100) + "ms\n");
          if (times.length) {
            var min = Math.min.apply(null, times), max = Math.max.apply(null, times);
            var avg = times.reduce(function (a, b) { return a + b; }, 0) / times.length;
            ctx.write("rtt min/avg/max/mdev = " + min.toFixed(3) + "/" + avg.toFixed(3) + "/" + max.toFixed(3) +
              "/" + ((max - min) / 4).toFixed(3) + " ms\n");
          }
          resolve();
        }
      });
    }
  });

  /* -------------------------------------------------- the network refusals */
  function noNet(tool, code) {
    return {
      help: tool === "ssh" ? "OpenSSH remote login client" : "transfer data from a server",
      man: tool + "\n\nThis terminal has no network. The page it runs in makes no requests of\nany kind, so there is nothing for " + tool + " to talk to.",
      run: function (ctx, argv) {
        if (argv.length < 2) {
          if (tool === "curl") throw fail("curl: try 'curl --help' for more information", 2);
          if (tool === "wget") throw fail("wget: missing URL\nUsage: wget [OPTION]... [URL]...", 1);
          throw fail("usage: ssh [-46AaCfGgKkMNnqsTtVvXxYy] [-b bind_address] destination [command]", 255);
        }
        throw fail(tool + ": no network here. This page makes no requests of any kind, by\n" +
          "design, so there is nothing to " + (tool === "ssh" ? "connect to" : "fetch") + ".", code);
      }
    };
  }
  CMDS.curl = noNet("curl", 6);
  CMDS.wget = noNet("wget", 4);
  CMDS.ssh = noNet("ssh", 255);
  CMDS.scp = noNet("scp", 1);

  /* ------------------------------------------------------------ sudo, su */
  var LECTURE = ["We trust you have received the usual lecture from the local System",
    "Administrator. It usually boils down to these three things:", "",
    "    #1) Respect the privacy of others.",
    "    #2) Think before you type.",
    "    #3) With great power comes great responsibility.", ""];
  function askPass(ctx, prompt) {
    if (!ctx.term || !ctx.term.ask) return Promise.resolve("x");
    return Promise.resolve(ctx.term.ask(prompt));
  }
  cmd("sudo", {
    help: "execute a command as another user",
    man: "sudo [-u user] command\n\nThe password prompt takes anything. The timestamp lasts fifteen minutes,\nthe same as a default sudoers file.",
    run: function (ctx, argv, stdin) {
      /* sudo stops reading its own options at the first word of the command,
         otherwise "sudo pacman -S x" would swallow the -S. */
      var o = { f: {}, long: {} }, i0 = 1;
      for (; i0 < argv.length; i0++) {
        var a0 = argv[i0];
        if (a0 === "--") { i0++; break; }
        if (a0[0] !== "-" || a0.length < 2) break;
        if (a0.slice(0, 2) === "--") { o.long[a0.slice(2)] = true; continue; }
        if (a0 === "-u" || a0 === "-g" || a0 === "-p" || a0 === "-C") { i0++; continue; }
        for (var j0 = 1; j0 < a0.length; j0++) o.f[a0[j0]] = true;
      }
      var args = argv.slice(i0);
      if (o.f.k || o.f.K) { S.sudoAt = 0; return; }
      if (o.f.v) args = [];
      if (o.f.l || o.long.list) {
        return ["Matching Defaults entries for " + (ctx.user || "sayer") + " on " + H(ctx) + ":",
          "    env_reset, mail_badpass, secure_path=/usr/local/sbin\\:/usr/local/bin\\:/usr/sbin\\:/usr/bin\\:/sbin\\:/bin",
          "",
          "User " + (ctx.user || "sayer") + " may run the following commands on " + H(ctx) + ":",
          "    (ALL : ALL) ALL"];
      }
      if (o.f.i || o.f.s || args[0] === "su") {
        return auth().then(function () {
          ctx.setUser("root");
          ctx.env.USER = "root"; ctx.env.HOME = "/root"; ctx.env.LOGNAME = "root";
          try { ctx.chdir("/root"); } catch (_) { }
        });
      }
      if (!args.length) throw fail("usage: sudo -h | -K | -k | -V\nusage: sudo -v [-ABkNnS] [-g group] [-h host] [-p prompt] [-u user]", 1);
      return auth().then(function () {
        var was = ctx.effectiveUser;
        ctx.setUser("root");
        var done = function () { ctx.setUser(was); };
        var r;
        try { r = dispatch(ctx, args, stdin); }
        catch (e) { done(); throw e; }
        if (r && typeof r.then === "function") return r.then(function (v) { done(); return v; }, function (e) { done(); throw e; });
        done();
        return r;
      });
      function auth() {
        if (Date.now() - S.sudoAt < 900000) return Promise.resolve();
        /* The lecture is stderr in real sudo, which is why it never lands in
           a pipe. */
        if (!S.lectured) ctx.err(LECTURE.join("\n"));
        S.lectured = true;
        return askPass(ctx, "[sudo] password for " + (ctx.user || "sayer") + ": ").then(function () {
          S.sudoAt = Date.now();
        });
      }
    }
  });
  cmd("su", {
    help: "run a shell as another user",
    run: function (ctx, argv) {
      var o = parse(argv, "c"), target = o.args[0] || "root";
      return askPass(ctx, "Password: ").then(function () {
        if (o.f.c && o.f.c !== true) {
          var was = ctx.effectiveUser;
          ctx.setUser(target);
          var r = dispatch(ctx, String(o.f.c).split(/\s+/), null);
          ctx.setUser(was);
          return r;
        }
        ctx.setUser(target);
        ctx.env.USER = target;
        ctx.env.HOME = target === "root" ? "/root" : "/home/" + target;
        ctx.env.LOGNAME = target;
        try { ctx.chdir(ctx.env.HOME); } catch (_) { }
      });
    }
  });
  /* While su has us as another user, exit hands the shell back. Otherwise it is
     the engine's own exit, control signal and all. */
  cmd("exit", {
    help: "exit the shell",
    run: function (ctx, argv, stdin) {
      var me = ctx.user || "sayer";
      if (ctx.effectiveUser !== me) {
        ctx.setUser(me);
        ctx.env.USER = me;
        ctx.env.HOME = "/home/" + me;
        ctx.env.LOGNAME = me;
        try { ctx.chdir(ctx.env.HOME); } catch (_) { }
        return;
      }
      return ctx.builtin("exit").run(ctx, argv, stdin);
    }
  });

  /* ------------------------------------------------------- tar and gzip */
  cmd("tar", {
    help: "an archiving utility",
    man: "tar [-czf|-xzf|-tzf] ARCHIVE [FILE...]\n\n  -c  create an archive\n  -x  extract\n  -t  list contents\n" +
      "  -z  filter through gzip\n  -f  use this archive file\n  -v  verbosely list files processed",
    run: function (ctx, argv) {
      var flat = argv.slice(1).join(" ");
      var o = parse(argv, "f");
      var f = o.f, mode = f.c ? "c" : f.x ? "x" : f.t ? "t" : null;
      if (!mode) throw fail("tar: You must specify one of the '-Acdtrux', '--delete' or '--test-label' options\nTry 'tar --help' or 'tar --usage' for more information.", 2);
      var arch = f.f && f.f !== true ? f.f : null;
      if (!arch) throw fail("tar: Refusing to read archive contents from terminal (missing -f option?)\ntar: Error is not recoverable: exiting now", 2);
      var ap = P(ctx, arch), out = [], warned = false;
      if (mode === "c") {
        var members = [];
        for (var i = 0; i < o.args.length; i++) add(P(ctx, o.args[i]), o.args[i].replace(/^\.\//, "").replace(/\/$/, ""));
        if (!members.length) throw fail("tar: Cowardly refusing to create an empty archive\nTry 'tar --help' or 'tar --usage' for more information.", 2);
        ctx.fs.write(ap, TARMAGIC + JSON.stringify(members));
        return out;
      }
      var raw;
      try { raw = ctx.fs.read(ap); }
      catch (e) { throw fail("tar: " + arch + ": Cannot open: No such file or directory\ntar: Error is not recoverable: exiting now", 2); }
      if (raw.slice(0, TARMAGIC.length) !== TARMAGIC) {
        throw fail("\ngzip: stdin: not in gzip format\ntar: Child returned status 1\ntar: Error is not recoverable: exiting now", 2);
      }
      var list = JSON.parse(raw.slice(TARMAGIC.length));
      for (i = 0; i < list.length; i++) {
        if (mode === "t") { out.push(list[i].n + (list[i].d ? "/" : "")); continue; }
        var target = P(ctx, list[i].n);
        if (list[i].d) { try { ctx.fs.mkdir(target, { parents: true }); } catch (_) { } }
        else {
          try { ctx.fs.mkdir(parent(target), { parents: true }); } catch (_) { }
          ctx.fs.write(target, list[i].c);
          if (list[i].m) ctx.fs.chmod(target, list[i].m);
        }
        if (f.v) out.push(list[i].n + (list[i].d ? "/" : ""));
      }
      return out;

      function add(p, label) {
        /* GNU tar refuses to store absolute paths and says so. */
        if (label[0] === "/") {
          if (!warned) { ctx.err("tar: Removing leading `/' from member names"); warned = true; }
          label = label.replace(/^\/+/, "");
        }
        var st = ctx.fs.stat(p);
        if (!st) { ctx.err("tar: " + label + ": Cannot stat: No such file or directory"); ctx.exit(2); return; }
        if (st.type === "dir") {
          members.push({ n: label, d: 1 });
          if (f.v) out.push(label + "/");
          var kids = ctx.fs.list(p);
          for (var k = 0; k < kids.length; k++) add(join(p, kids[k].name), label + "/" + kids[k].name);
          return;
        }
        members.push({ n: label, c: ctx.fs.read(p), m: st.mode });
        if (f.v) out.push(label);
      }
    }
  });
  function gzOne(ctx, argv, decompress) {
    var o = parse(argv), f = o.f, out = [];
    if (o.long.decompress || f.d) decompress = true;
    if (!o.args.length) throw fail((decompress ? "gunzip" : "gzip") + ": compressed data not " +
      (decompress ? "read from" : "written to") + " a terminal. Use -f to force.", 1);
    for (var i = 0; i < o.args.length; i++) {
      var a = o.args[i], p = P(ctx, a), st = ctx.fs.stat(p);
      if (!st && decompress && ctx.fs.exists(P(ctx, a + ".gz"))) { a = a + ".gz"; p = P(ctx, a); st = ctx.fs.stat(p); }
      if (!st) { ctx.err((decompress ? "gunzip" : "gzip") + ": " + a + ": No such file or directory"); ctx.exit(1); continue; }
      if (st.type === "dir") { ctx.err("gzip: " + a + " is a directory -- ignored"); ctx.exit(1); continue; }
      var t = ctx.fs.read(p);
      if (decompress) {
        if (t.slice(0, GZMAGIC.length) !== GZMAGIC) {
          ctx.err("gzip: " + a + ": not in gzip format"); ctx.exit(1); continue;
        }
        var body = t.slice(GZMAGIC.length), target = p.replace(/\.gz$/, "");
        if (f.c) { out.push(body.replace(/\n$/, "")); continue; }
        ctx.fs.write(target, body);
        if (!f.k) ctx.fs.rm(p, {});
      } else {
        if (/\.gz$/.test(a)) { ctx.err("gzip: " + a + " already has .gz suffix -- unchanged"); ctx.exit(1); continue; }
        if (f.l) {
          out.push("         compressed        uncompressed  ratio uncompressed_name");
          out.push(lpad(Math.round(t.length * 0.38), 19) + lpad(t.length, 20) + lpad("62.0%", 7) + " " + a);
          continue;
        }
        ctx.fs.write(P(ctx, a + ".gz"), GZMAGIC + t);
        if (!f.k) ctx.fs.rm(p, {});
      }
    }
    return out;
  }
  cmd("gzip", {
    help: "compress or expand files",
    man: "gzip [OPTION]... [FILE]...\n\n  -d  decompress\n  -k  keep the input file\n  -l  list compressed file contents\n  -c  write to standard output",
    run: function (ctx, argv) { return gzOne(ctx, argv, false); }
  });
  cmd("gunzip", { help: "expand files", run: function (ctx, argv) { return gzOne(ctx, argv, true); } });
  CMDS.zcat = {
    help: "print the contents of a compressed file",
    run: function (ctx, argv) { return gzOne(ctx, ["gunzip", "-c"].concat(argv.slice(1)), true); }
  };
  /* ---------------------------------------------------------------- nano */
  cmd("nano", {
    help: "a small and friendly editor",
    man: "nano [FILE]\n\nArrow keys move, typing inserts, Ctrl+O writes the file, Ctrl+X leaves,\nCtrl+K cuts a line, Ctrl+U pastes it back.",
    run: function (ctx, argv) {
      var o = parse(argv), name = o.args[0] || "";
      var path = name ? P(ctx, name) : null, text = "";
      if (path) {
        var st = ctx.fs.stat(path);
        if (st && st.type === "dir") throw fail("nano: " + name + " is a directory", 1);
        if (st) text = ctx.fs.read(path);
      }
      var buf = text === "" ? [""] : text.replace(/\n$/, "").split("\n");
      var cy = 0, cx = 0, top = 0, cut = null, dirty = false;
      var msg = path && ctx.fs.exists(path) ? "" : (name ? "New File" : "New Buffer");
      var prompt = null, pbuf = "";
      var height = Math.max(4, rows(ctx) - 5);

      return fullScreen(ctx, frame, key, 0);

      function frame() {
        var W = cols(ctx), out = [];
        out.push(ESC + INV + "m" + pad("  GNU nano 7.2" + rep(" ", 8) +
          center(name || "New Buffer", W - 22 - 12) + (dirty ? "Modified" : ""), W) + ESC + "0m");
        out.push("");
        if (cy < top) top = cy;
        if (cy >= top + height) top = cy - height + 1;
        for (var i = 0; i < height; i++) {
          var idx = top + i;
          if (idx >= buf.length) { out.push(""); continue; }
          var line = buf[idx];
          if (idx === cy && !prompt) {
            var ch = line[cx] == null ? " " : line[cx];
            line = line.slice(0, cx) + ESC + INV + "m" + ch + ESC + "0m" + line.slice(cx + 1);
          }
          out.push(line);
        }
        out.push(prompt ? ESC + INV + "m" + pad(prompt + pbuf, W) + ESC + "0m"
          : (msg ? center(ESC + INV + "m " + msg + " " + ESC + "0m", W, msg.length + 2) : ""));
        out.push(key2("^G", "Help") + key2("^O", "Write Out") + key2("^W", "Where Is") +
          key2("^K", "Cut") + key2("^T", "Execute") + key2("^C", "Location"));
        out.push(key2("^X", "Exit") + key2("^R", "Read File") + key2("^\\", "Replace") +
          key2("^U", "Paste") + key2("^J", "Justify") + key2("^/", "Go To Line"));
        return out;
      }
      function key2(k, label) { return ESC + INV + "m" + k + ESC + "0m " + pad(label, 10); }
      function center(s, w, len) {
        var l = len == null ? s.length : len;
        return rep(" ", Math.max(0, Math.floor((w - l) / 2))) + s;
      }
      function save(target) {
        var out = buf.join("\n") + "\n";
        try {
          ctx.fs.write(P(ctx, target), out);
          name = target; path = P(ctx, target); dirty = false;
          msg = "Wrote " + buf.length + (buf.length === 1 ? " line" : " lines");
        } catch (e) { msg = "Error writing " + target + ": No such file or directory"; }
      }
      function key(k) {
        msg = "";
        if (prompt) {
          if (k === "enter") {
            var target = pbuf.trim();
            prompt = null;
            if (target) save(target);
            if (pendingExit) { pendingExit = false; return false; }
            return true;
          }
          if (k === "^C" || k === "esc") { prompt = null; pendingExit = false; return true; }
          if (k === "bs") { pbuf = pbuf.slice(0, -1); return true; }
          if (k.length === 1) pbuf += k;
          return true;
        }
        switch (k) {
          case "up": if (cy > 0) { cy--; cx = Math.min(cx, buf[cy].length); } return true;
          case "down": if (cy < buf.length - 1) { cy++; cx = Math.min(cx, buf[cy].length); } return true;
          case "left":
            if (cx > 0) cx--;
            else if (cy > 0) { cy--; cx = buf[cy].length; }
            return true;
          case "right":
            if (cx < buf[cy].length) cx++;
            else if (cy < buf.length - 1) { cy++; cx = 0; }
            return true;
          case "home": case "^A": cx = 0; return true;
          case "end": case "^E": cx = buf[cy].length; return true;
          case "pgup": cy = Math.max(0, cy - height); cx = Math.min(cx, buf[cy].length); return true;
          case "pgdn": cy = Math.min(buf.length - 1, cy + height); cx = Math.min(cx, buf[cy].length); return true;
          case "enter":
            buf.splice(cy + 1, 0, buf[cy].slice(cx));
            buf[cy] = buf[cy].slice(0, cx);
            cy++; cx = 0; dirty = true;
            return true;
          case "bs":
            if (cx > 0) { buf[cy] = buf[cy].slice(0, cx - 1) + buf[cy].slice(cx); cx--; dirty = true; }
            else if (cy > 0) { cx = buf[cy - 1].length; buf[cy - 1] += buf[cy]; buf.splice(cy, 1); cy--; dirty = true; }
            return true;
          case "del":
            if (cx < buf[cy].length) { buf[cy] = buf[cy].slice(0, cx) + buf[cy].slice(cx + 1); dirty = true; }
            else if (cy < buf.length - 1) { buf[cy] += buf[cy + 1]; buf.splice(cy + 1, 1); dirty = true; }
            return true;
          case "tab": buf[cy] = buf[cy].slice(0, cx) + "    " + buf[cy].slice(cx); cx += 4; dirty = true; return true;
          case "^K":
            cut = buf[cy];
            if (buf.length === 1) buf[0] = ""; else buf.splice(cy, 1);
            if (cy >= buf.length) cy = buf.length - 1;
            cx = 0; dirty = true;
            return true;
          case "^U":
            if (cut != null) { buf.splice(cy, 0, cut); cy++; dirty = true; }
            return true;
          case "^O":
            prompt = "File Name to Write: "; pbuf = name;
            return true;
          case "^C":
            msg = "line " + (cy + 1) + "/" + buf.length + " (" + Math.round((cy + 1) / buf.length * 100) +
              "%), col " + (cx + 1) + "/" + (buf[cy].length + 1);
            return true;
          case "^G":
            msg = "arrows move, ^O writes, ^X leaves, ^K cuts, ^U pastes";
            return true;
          case "^X":
            if (!dirty) return false;
            prompt = "Save modified buffer? (Answering \"No\" will DISCARD changes) "; pbuf = "";
            pendingExit = true;
            return true;
          default:
            if (k.length === 1) { buf[cy] = buf[cy].slice(0, cx) + k + buf[cy].slice(cx); cx++; dirty = true; }
            return true;
        }
      }
      var pendingExit = false;
    }
  });

  /* ----------------------------------------------------------------- vim */
  cmd("vim", {
    help: "Vi IMproved, a programmer's text editor",
    man: "vim [FILE]\n\nNormal mode: h j k l move, i a o insert, x deletes a character, dd deletes\n" +
      "a line, gg and G jump, :w writes, :q quits, :wq writes and quits, :q! throws\nthe changes away.",
    run: function (ctx, argv) {
      var o = parse(argv), name = o.args[0] || "", path = name ? P(ctx, name) : null, text = "";
      var isNew = true;
      if (path) {
        var st = ctx.fs.stat(path);
        if (st && st.type === "dir") throw fail("vim: " + name + " is a directory", 1);
        if (st) { text = ctx.fs.read(path); isNew = false; }
      }
      var buf = text === "" ? [""] : text.replace(/\n$/, "").split("\n");
      var cy = 0, cx = 0, top = 0, mode = "normal", cmdline = "", pending = "", dirty = false;
      var msg = name ? '"' + name + '" ' + (isNew ? "[New]" : buf.length + "L, " + text.length + "B")
        : 'VIM - Vi IMproved  version 9.1  type :q to exit';
      var yank = null, quit = false;
      var height = Math.max(4, rows(ctx) - 2);

      return fullScreen(ctx, frame, key, 0);

      function frame() {
        var W = cols(ctx), out = [];
        if (cy < top) top = cy;
        if (cy >= top + height) top = cy - height + 1;
        for (var i = 0; i < height; i++) {
          var idx = top + i;
          if (idx >= buf.length) { out.push(ESC + BLU + "m~" + ESC + "0m"); continue; }
          var line = buf[idx];
          if (idx === cy && mode !== "command") {
            var ch = line[cx] == null ? " " : line[cx];
            line = line.slice(0, cx) + ESC + INV + "m" + ch + ESC + "0m" + line.slice(cx + 1);
          }
          out.push(line);
        }
        var right = (cy + 1) + "," + (cx + 1) + rep(" ", 8) +
          (buf.length <= height ? "All" : top === 0 ? "Top" : top + height >= buf.length ? "Bot" :
            Math.round(top / (buf.length - height) * 100) + "%");
        var left = mode === "command" ? ":" + cmdline + ESC + INV + "m " + ESC + "0m"
          : mode === "insert" ? c(BOLD, "-- INSERT --") : msg;
        out.push(pad(left, W - right.length - 2 + (left.length - plainLen(left))) + right);
        return out;
      }
      function write(target) {
        var t = buf.join("\n") + "\n";
        try {
          ctx.fs.write(P(ctx, target), t);
          name = target; dirty = false;
          msg = '"' + target + '" ' + buf.length + "L, " + t.length + "B written";
          return true;
        } catch (e) {
          msg = c(RED, 'E212: Can\'t open file for writing: "' + target + '"');
          return false;
        }
      }
      function runCmd(line2) {
        var m = /^([wxq!]+)?\s*(.*)$/.exec(line2.trim());
        var verb = m[1] || "", rest = m[2] || "";
        if (/^\d+$/.test(line2.trim())) { cy = Math.min(buf.length - 1, Math.max(0, parseInt(line2, 10) - 1)); return true; }
        if (verb === "w" || verb === "w!") { write(rest || name); return true; }
        if (verb === "wq" || verb === "x" || verb === "wq!") {
          if (!name && !rest) { msg = c(RED, "E32: No file name"); return true; }
          if (write(rest || name)) return false;
          return true;
        }
        if (verb === "q") {
          if (dirty) { msg = c(RED, "E37: No write since last change (add ! to override)"); return true; }
          return false;
        }
        if (verb === "q!" || verb === "qa!" || verb === "qall!") return false;
        if (line2.trim() === "") return true;
        msg = c(RED, "E492: Not an editor command: " + line2.trim());
        return true;
      }
      function key(k) {
        if (mode === "command") {
          if (k === "enter") { var keep = runCmd(cmdline); cmdline = ""; mode = "normal"; return keep; }
          if (k === "esc") { cmdline = ""; mode = "normal"; return true; }
          if (k === "bs") { if (!cmdline) { mode = "normal"; return true; } cmdline = cmdline.slice(0, -1); return true; }
          if (k.length === 1) cmdline += k;
          return true;
        }
        if (mode === "insert") {
          switch (k) {
            case "esc": case "^C": mode = "normal"; if (cx > 0) cx--; return true;
            case "enter":
              buf.splice(cy + 1, 0, buf[cy].slice(cx));
              buf[cy] = buf[cy].slice(0, cx); cy++; cx = 0; dirty = true;
              return true;
            case "bs":
              if (cx > 0) { buf[cy] = buf[cy].slice(0, cx - 1) + buf[cy].slice(cx); cx--; dirty = true; }
              else if (cy > 0) { cx = buf[cy - 1].length; buf[cy - 1] += buf[cy]; buf.splice(cy, 1); cy--; dirty = true; }
              return true;
            case "tab": buf[cy] = buf[cy].slice(0, cx) + "  " + buf[cy].slice(cx); cx += 2; dirty = true; return true;
            case "up": if (cy > 0) { cy--; cx = Math.min(cx, buf[cy].length); } return true;
            case "down": if (cy < buf.length - 1) { cy++; cx = Math.min(cx, buf[cy].length); } return true;
            case "left": if (cx > 0) cx--; return true;
            case "right": if (cx < buf[cy].length) cx++; return true;
            default:
              if (k.length === 1) { buf[cy] = buf[cy].slice(0, cx) + k + buf[cy].slice(cx); cx++; dirty = true; }
              return true;
          }
        }
        /* normal mode */
        if (pending === "d") {
          pending = "";
          if (k === "d") {
            yank = buf[cy];
            if (buf.length === 1) buf[0] = ""; else buf.splice(cy, 1);
            if (cy >= buf.length) cy = buf.length - 1;
            cx = 0; dirty = true;
          }
          return true;
        }
        if (pending === "g") {
          pending = "";
          if (k === "g") { cy = 0; cx = 0; }
          return true;
        }
        switch (k) {
          case "h": case "left": if (cx > 0) cx--; return true;
          case "l": case "right": if (cx < Math.max(0, buf[cy].length - 1)) cx++; return true;
          case "j": case "down": if (cy < buf.length - 1) { cy++; cx = Math.min(cx, Math.max(0, buf[cy].length - 1)); } return true;
          case "k": case "up": if (cy > 0) { cy--; cx = Math.min(cx, Math.max(0, buf[cy].length - 1)); } return true;
          case "0": case "home": cx = 0; return true;
          case "$": case "end": cx = Math.max(0, buf[cy].length - 1); return true;
          case "G": cy = buf.length - 1; cx = 0; return true;
          case "g": pending = "g"; return true;
          case "d": pending = "d"; return true;
          case "i": mode = "insert"; msg = ""; return true;
          case "I": mode = "insert"; cx = 0; msg = ""; return true;
          case "a": mode = "insert"; if (buf[cy].length) cx++; msg = ""; return true;
          case "A": mode = "insert"; cx = buf[cy].length; msg = ""; return true;
          case "o": buf.splice(cy + 1, 0, ""); cy++; cx = 0; mode = "insert"; dirty = true; msg = ""; return true;
          case "O": buf.splice(cy, 0, ""); cx = 0; mode = "insert"; dirty = true; msg = ""; return true;
          case "x":
            if (buf[cy].length) { buf[cy] = buf[cy].slice(0, cx) + buf[cy].slice(cx + 1); dirty = true; }
            if (cx >= buf[cy].length) cx = Math.max(0, buf[cy].length - 1);
            return true;
          case "p":
            if (yank != null) { buf.splice(cy + 1, 0, yank); cy++; cx = 0; dirty = true; }
            return true;
          case "u": msg = "Already at oldest change"; return true;
          case ":": mode = "command"; cmdline = ""; return true;
          case "^C": msg = "Type  :qa!  and press <Enter> to abandon all changes and exit Vim"; return true;
          case "esc": return true;
          default: return true;
        }
      }
    }
  });
  CMDS.vi = { help: CMDS.vim.help, man: CMDS.vim.man, run: CMDS.vim.run };

  /* ----------------------------------------------------------------- git */
  function gitRoot(ctx, start) {
    var p = start || ctx.cwd;
    for (var i = 0; i < 40; i++) {
      if (ctx.fs.exists(join(p, ".git"))) return p;
      if (p === "/") return null;
      p = parent(p);
    }
    return null;
  }
  function gitEntries(root, ctx) {
    var out = [];
    walk(root, "");
    return out;
    function walk(p, rel) {
      var kids;
      try { kids = ctx.fs.list(p); } catch (_) { return; }
      for (var i = 0; i < kids.length; i++) {
        var n = kids[i].name;
        if (n === ".git" || n === "node_modules" || n === "dist") continue;
        var r = rel ? rel + "/" + n : n;
        if (kids[i].type === "dir") walk(join(p, n), r);
        else out.push({ path: r, size: ctx.fs.stat(join(p, n)).size });
      }
    }
  }
  cmd("git", {
    help: "the stupid content tracker",
    man: "git <command> [<args>]\n\n  status     show the working tree status\n  log        show commit logs\n" +
      "  add        add file contents to the index\n  commit -m  record changes to the repository\n" +
      "  branch     list branches\n  diff       show a change summary\n  show       show the last commit\n" +
      "  init       create an empty repository",
    run: function (ctx, argv) {
      var startDir = null;
      if (argv[1] === "-C") { startDir = P(ctx, argv[2]); argv = [argv[0]].concat(argv.slice(3)); }
      var sub = argv[1], root = gitRoot(ctx, startDir);
      if (!sub) {
        return ["usage: git [-v | --version] [-h | --help] [-C <path>] <command> [<args>]", "",
          "These are common Git commands used in various situations:", "",
          "   init       Create an empty Git repository",
          "   add        Add file contents to the index",
          "   status     Show the working tree status",
          "   diff       Show changes between commits and the working tree",
          "   commit     Record changes to the repository",
          "   log        Show commit logs",
          "   branch     List, create, or delete branches"];
      }
      if (sub === "--version" || sub === "version") return "git version 2.43.0";
      if (sub === "init") {
        var p = P(ctx, argv[2] || ".");
        if (ctx.fs.exists(join(p, ".git"))) return "Reinitialized existing Git repository in " + join(p, ".git") + "/";
        ctx.fs.mkdir(join(p, ".git"), { parents: true });
        ctx.fs.mkdir(join(p, ".git/refs"), { parents: true });
        ctx.fs.mkdir(join(p, ".git/logs"), { parents: true });
        ctx.fs.write(join(p, ".git/HEAD"), "ref: refs/heads/main\n");
        ctx.fs.write(join(p, ".git/index"), "");
        ctx.fs.write(join(p, ".git/logs/HEAD"), "");
        return "Initialized empty Git repository in " + join(p, ".git") + "/";
      }
      if (!root) throw fail("fatal: not a git repository (or any of the parent directories): .git", 128);
      var idxPath = join(root, ".git/index"), logPath = join(root, ".git/logs/HEAD");
      var index = {}, idxLines = lines(ctx.fs.read(idxPath));
      for (var i = 0; i < idxLines.length; i++) {
        var parts = idxLines[i].split("\t");
        if (parts.length === 2) index[parts[1]] = parseInt(parts[0], 10);
        else index[parts[0]] = -1;
      }
      var entries = gitEntries(root, ctx), commits = lines(ctx.fs.read(logPath));
      var branch = (ctx.fs.read(join(root, ".git/HEAD")).trim().split("/").pop()) || "main";

      if (sub === "status") {
        var mod = [], untracked = [], deleted = [], seen = {};
        for (i = 0; i < entries.length; i++) {
          seen[entries[i].path] = true;
          if (index[entries[i].path] === undefined) untracked.push(entries[i].path);
          else if (index[entries[i].path] >= 0 && index[entries[i].path] !== entries[i].size) mod.push(entries[i].path);
        }
        for (var k in index) if (!seen[k]) deleted.push(k);
        var short = argv.indexOf("-s") > 0 || argv.indexOf("--short") > 0 || argv.indexOf("-sb") > 0;
        if (short) {
          var o2 = [];
          if (argv.indexOf("-sb") > 0) o2.push("## " + branch + "...origin/" + branch);
          for (i = 0; i < mod.length; i++) o2.push(" M " + mod[i]);
          for (i = 0; i < deleted.length; i++) o2.push(" D " + deleted[i]);
          for (i = 0; i < untracked.length; i++) o2.push("?? " + untracked[i]);
          return o2;
        }
        var out = ["On branch " + branch];
        out.push(commits.length ? "Your branch is up to date with 'origin/" + branch + "'." : "");
        out.push("");
        if (!commits.length) { out.push("No commits yet"); out.push(""); }
        if (mod.length || deleted.length) {
          out.push("Changes not staged for commit:");
          out.push("  (use \"git add <file>...\" to update what will be committed)");
          out.push("  (use \"git restore <file>...\" to discard changes in working directory)");
          for (i = 0; i < mod.length; i++) out.push("\t" + c(RED, "modified:   " + mod[i]));
          for (i = 0; i < deleted.length; i++) out.push("\t" + c(RED, "deleted:    " + deleted[i]));
          out.push("");
        }
        if (untracked.length) {
          out.push("Untracked files:");
          out.push("  (use \"git add <file>...\" to include in what will be committed)");
          for (i = 0; i < untracked.length; i++) out.push("\t" + c(RED, untracked[i]));
          out.push("");
        }
        if (!mod.length && !untracked.length && !deleted.length) out.push("nothing to commit, working tree clean");
        else if (!mod.length && !deleted.length) out.push('nothing added to commit but untracked files present (use "git add" to track)');
        else out.push('no changes added to commit (use "git add" and/or "git commit -a")');
        return out;
      }
      if (sub === "log") {
        var one = argv.indexOf("--oneline") > 0, limit = Infinity;
        var ni = argv.indexOf("-n");
        if (ni > 0) limit = parseInt(argv[ni + 1], 10);
        var mm = /-(\d+)/.exec(argv.slice(2).join(" "));
        if (mm) limit = parseInt(mm[1], 10);
        if (!commits.length) throw fail("fatal: your current branch '" + branch + "' does not have any commits yet", 128);
        var out2 = [], shown = 0;
        for (i = commits.length - 1; i >= 0 && shown < limit; i--, shown++) {
          var f = commits[i].split("\t")[0].split(" ");
          var sha = f[1], ts = parseInt(f[f.length - 2], 10);
          var msg2 = commits[i].split("\t")[1].replace(/^commit(\s*\([^)]*\))?:\s*/, "");
          var head = i === commits.length - 1;
          if (one) {
            out2.push(c(YEL, sha.slice(0, 7)) + (head ? c(YEL, " (") + c(BOLD + ";" + CYN, "HEAD -> ") +
              c(BOLD + ";" + GRN, branch) + c(RED, ", origin/" + branch) + c(YEL, ")") : "") + " " + msg2);
            continue;
          }
          out2.push(c(YEL, "commit " + sha) + (head ? c(YEL, " (") + c(BOLD + ";" + CYN, "HEAD -> ") +
            c(BOLD + ";" + GRN, branch) + c(RED, ", origin/" + branch) + c(YEL, ")") : ""));
          out2.push("Author: sayer <sayer@localhost>");
          out2.push("Date:   " + strftime("%a %b %e %H:%M:%S %Y +0000", new Date(ts * 1000)));
          out2.push("");
          out2.push("    " + msg2);
          out2.push("");
        }
        while (out2.length && out2[out2.length - 1] === "") out2.pop();
        return out2;
      }
      if (sub === "add") {
        var targets = argv.slice(2);
        if (!targets.length) throw fail("Nothing specified, nothing added.\nhint: Maybe you wanted to say 'git add .'?", 1);
        for (i = 0; i < entries.length; i++) {
          var e = entries[i];
          for (var t2 = 0; t2 < targets.length; t2++) {
            var tgt = targets[t2].replace(/^\.\//, "").replace(/\/$/, "");
            if (tgt === "." || tgt === "-A" || e.path === tgt || e.path.indexOf(tgt + "/") === 0) index[e.path] = e.size;
          }
        }
        var newIdx = [];
        for (k in index) if (index[k] >= 0) newIdx.push(index[k] + "\t" + k);
        ctx.fs.write(idxPath, sortNames(newIdx).join("\n") + "\n");
        return;
      }
      if (sub === "commit") {
        var mi = argv.indexOf("-m");
        if (mi < 0) throw fail("Aborting commit due to empty commit message.", 1);
        var message = argv[mi + 1] || "";
        var staged = 0;
        for (i = 0; i < entries.length; i++) {
          if (index[entries[i].path] !== undefined && index[entries[i].path] !== entries[i].size) staged++;
        }
        var prev = commits.length ? commits[commits.length - 1].split(" ")[1] : rep("0", 40);
        var sha2 = sha40(message + Date.now());
        ctx.fs.append(logPath, prev + " " + sha2 + " sayer <sayer@localhost> " +
          Math.floor(Date.now() / 1000) + " +0000\tcommit: " + message + "\n");
        ctx.fs.write(join(root, ".git/refs/heads/" + branch), sha2 + "\n");
        var idx2 = [];
        for (i = 0; i < entries.length; i++) if (index[entries[i].path] !== undefined) idx2.push(entries[i].size + "\t" + entries[i].path);
        ctx.fs.write(idxPath, sortNames(idx2).join("\n") + "\n");
        return ["[" + branch + " " + sha2.slice(0, 7) + "] " + message,
          " " + (staged || 1) + " file" + ((staged || 1) === 1 ? "" : "s") + " changed, " +
          (staged * 4 + 2) + " insertions(+), " + staged + " deletions(-)"];
      }
      if (sub === "branch") {
        return [c(BOLD + ";" + GRN, "* " + branch)];
      }
      if (sub === "diff") {
        var out3 = [], files = 0, ins = 0, del = 0;
        for (i = 0; i < entries.length; i++) {
          var was = index[entries[i].path];
          if (was === undefined || was < 0 || was === entries[i].size) continue;
          files++;
          var delta = entries[i].size - was;
          var plus = Math.max(1, Math.round(Math.abs(delta) / 40) + (delta > 0 ? 1 : 0));
          var minus = delta < 0 ? plus : 1;
          ins += plus; del += minus;
          out3.push(" " + pad(entries[i].path, 24) + "| " + lpad(plus + minus, 2) + " " +
            c(GRN, rep("+", Math.min(plus, 20))) + c(RED, rep("-", Math.min(minus, 20))));
        }
        if (!files) return;
        out3.push(" " + files + " file" + (files === 1 ? "" : "s") + " changed, " + ins +
          " insertion" + (ins === 1 ? "" : "s") + "(+), " + del + " deletion" + (del === 1 ? "" : "s") + "(-)");
        return out3;
      }
      if (sub === "show") {
        if (!commits.length) throw fail("fatal: your current branch does not have any commits yet", 128);
        var lastf = commits[commits.length - 1].split("\t")[0].split(" ");
        return [c(YEL, "commit " + lastf[1] + " (HEAD -> " + branch + ")"),
          "Author: sayer <sayer@localhost>",
        "Date:   " + strftime("%a %b %e %H:%M:%S %Y +0000", new Date(parseInt(lastf[lastf.length - 2], 10) * 1000)),
          "",
        "    " + commits[commits.length - 1].split("\t")[1].replace(/^commit(\s*\([^)]*\))?:\s*/, "")];
      }
      if (sub === "remote") {
        if (argv[2] === "-v" || argv[2] === "--verbose") {
          return ["origin\tsayer@localhost:sayer-site.git (fetch)",
            "origin\tsayer@localhost:sayer-site.git (push)"];
        }
        return "origin";
      }
      if (sub === "config") {
        if (argv[2] === "--list" || argv[2] === "-l") {
          return lines(ctx.fs.read((ctx.env.HOME || "/home/sayer") + "/.gitconfig"))
            .filter(function (l) { return l.indexOf("[") !== 0 && l.trim(); })
            .map(function (l) { return l.trim().replace(/\s*=\s*/, "="); });
        }
        return;
      }
      if (sub === "pull" || sub === "push" || sub === "fetch" || sub === "clone") {
        throw fail("fatal: unable to access 'sayer@localhost:sayer-site.git': this terminal has no\nnetwork, so nothing can be " +
          (sub === "push" ? "pushed" : "fetched"), 128);
      }
      throw fail("git: '" + sub + "' is not a git command. See 'git --help'.", 1);
    }
  });

  /* -------------------------------------------------------------- extras */
  cmd("cowsay", {
    help: "a configurable talking cow",
    run: function (ctx, argv, stdin) {
      need(ctx, "cowsay");
      var text = argv.slice(1).join(" ") || (stdin || "").trim() || "moo";
      var lines2 = text.split("\n"), w = 0, i;
      for (i = 0; i < lines2.length; i++) w = Math.max(w, lines2[i].length);
      var out = [" " + rep("_", w + 2)];
      if (lines2.length === 1) out.push("< " + lines2[0] + " >");
      else {
        for (i = 0; i < lines2.length; i++) {
          var l = i === 0 ? "/" : i === lines2.length - 1 ? "\\" : "|";
          var r = i === 0 ? "\\" : i === lines2.length - 1 ? "/" : "|";
          out.push(l + " " + pad(lines2[i], w) + " " + r);
        }
      }
      out.push(" " + rep("-", w + 2));
      out.push("        \\   ^__^");
      out.push("         \\  (oo)\\_______");
      out.push("            (__)\\       )\\/\\");
      out.push("                ||----w |");
      out.push("                ||     ||");
      return out;
    }
  });
  var FORTUNES = [
    "Unix is user-friendly. It's just picky about its friends.",
    "The best performance improvement is the transition from the nonworking\nstate to the working state.\n\t\t-- John Ousterhout",
    "Those who do not understand Unix are condemned to reinvent it, poorly.\n\t\t-- Henry Spencer",
    "Deleted code is debugged code.\n\t\t-- Jeff Sickel",
    "There are two ways of constructing a software design. One way is to make\nit so simple that there are obviously no deficiencies.\n\t\t-- C.A.R. Hoare",
    "It is easier to port a shell than a shell script.\n\t\t-- Larry Wall",
    "A computer is a state machine. Threads are for people who can't program\nstate machines.\n\t\t-- Alan Cox",
    "First, solve the problem. Then, write the code.\n\t\t-- John Johnson"
  ];
  cmd("fortune", {
    help: "print a random adage",
    run: function (ctx) {
      need(ctx, "fortune");
      return FORTUNES[hash("f" + Date.now()) % FORTUNES.length];
    }
  });
  cmd("yes", {
    help: "output a string repeatedly until killed",
    run: function (ctx, argv) {
      var s = argv.slice(1).join(" ") || "y", out = [];
      for (var i = 0; i < 40; i++) out.push(s);
      out.push("(stopped after 40 lines, this is a browser)");
      return out;
    }
  });
  /* ----------------------------------------------------- package managers */
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function seq(ctx, steps) {
    var p = Promise.resolve();
    steps.forEach(function (s) {
      p = p.then(function () { return s[0] ? wait(s[0]) : null; })
        .then(function () { if (s[1] != null) ctx.write(s[1] + "\n"); });
    });
    return p;
  }
  function pkgDisplay(ctx, canon) {
    var m = PKGALIAS[D(ctx).id];
    return (m && m[canon]) || canon;
  }
  function resolvePkg(ctx, typed) {
    var m = PKGALIAS[D(ctx).id], k;
    if (m) { for (k in m) if (m[k] === typed) return PKGS[k]; }
    if (PKGS[typed] && (!m || !m[typed])) return PKGS[typed];
    return null;
  }
  function pkgVer(ctx, p) {
    var d = D(ctx), h = hash(p.name);
    if (d.id === "ubuntu") return p.ver + "-" + (1 + h % 4) + "ubuntu" + (1 + h % 3);
    if (d.id === "debian") return p.ver + "-" + (1 + h % 4);
    if (d.id === "fedora") return p.ver + "-" + (1 + h % 5) + ".fc40";
    if (d.id === "alpine") return p.ver + "-r" + (h % 4);
    return p.ver + "-" + (1 + h % 3);
  }
  function isInstalled(ctx, canon) { return installedPkgs(ctx).indexOf(canon) >= 0; }
  function stubCmd(name, canon) {
    return {
      help: name + ", from the " + canon + " package",
      run: function (ctx, argv) {
        if (argv[1] === "--version" || argv[1] === "-V") return name + " " + PKGS[canon].ver;
        throw fail(name + ": this terminal implements a subset of Linux and " + name + " is not\npart of it. The package is on PATH, the program is not.", 1);
      }
    };
  }
  function markInstalled(ctx, canon) {
    var list = installedPkgs(ctx);
    if (list.indexOf(canon) < 0) {
      list.push(canon);
      try { ctx.fs.write("/var/lib/sayer-term/installed", list.join("\n") + "\n"); } catch (_) { }
    }
    var provides = PROVIDES[canon] || [];
    for (var i = 0; i < provides.length; i++) {
      var n = provides[i];
      try {
        ctx.fs.write("/usr/bin/" + n, ELF);
        ctx.fs.chmod("/usr/bin/" + n, 0o755);
        ctx.fs.chown("/usr/bin/" + n, "root", "root");
      } catch (_) { }
      if (!CMDS[n]) CMDS[n] = stubCmd(n, canon);
    }
  }
  function markRemoved(ctx, canon) {
    var list = installedPkgs(ctx).filter(function (x) { return x !== canon; });
    try { ctx.fs.write("/var/lib/sayer-term/installed", list.length ? list.join("\n") + "\n" : ""); } catch (_) { }
    var provides = PROVIDES[canon] || [];
    for (var i = 0; i < provides.length; i++) {
      if (GATED[provides[i]]) { try { ctx.fs.rm("/usr/bin/" + provides[i], {}); } catch (_) { } }
    }
  }
  function needRoot(ctx, which2) {
    if (isRoot(ctx)) return;
    var d = D(ctx);
    if (d.pm === "apt") {
      throw fail("E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\n" +
        "E: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?", 100);
    }
    if (d.pm === "pacman") throw fail("error: you cannot perform this operation unless you are root.", 1);
    if (d.pm === "dnf") throw fail("Error: This command has to be run with superuser privileges (under the root user on most systems).", 1);
    throw fail("ERROR: Unable to lock database: Permission denied\nERROR: Failed to open apk database: Permission denied", 99);
  }
  function pmGuard(ctx, tool) {
    var d = D(ctx);
    var owner = { apt: ["ubuntu", "debian"], "apt-get": ["ubuntu", "debian"], "apt-cache": ["ubuntu", "debian"], dpkg: ["ubuntu", "debian"], pacman: ["arch"], dnf: ["fedora"], yum: ["fedora"], rpm: ["fedora"], apk: ["alpine"] };
    if (owner[tool] && owner[tool].indexOf(d.id) < 0) throw noCmd(ctx, tool);
  }
  function depsOf(ctx, canon) {
    var d = DEPS[canon] || [];
    var out = [];
    for (var i = 0; i < d.length; i++) if (!isInstalled(ctx, d[i])) out.push(d[i]);
    return out;
  }
  function kb(n) { return n < 1000 ? n + " kB" : (n / 1000).toFixed(1) + " MB"; }

  cmd("apt", {
    help: "command-line interface for the package system",
    man: "apt [OPTIONS] COMMAND\n\n  update            update the list of available packages\n" +
      "  upgrade           upgrade the system by installing or upgrading packages\n" +
      "  install PKG       install packages\n  remove PKG        remove packages\n" +
      "  search TERM       search for packages\n  show PKG          show package details\n" +
      "  list --installed  list installed packages",
    run: function (ctx, argv) {
      pmGuard(ctx, "apt");
      var d = D(ctx), o = parse(argv), verb = o.args[0], rest = o.args.slice(1);
      var suite = d.id === "ubuntu" ? "noble" : "bookworm";
      var mirror = d.id === "ubuntu" ? "http://archive.ubuntu.com/ubuntu" : "http://deb.debian.org/debian";
      if (!verb) {
        return ["apt 2.7.14 (amd64)", "Usage: apt [options] command", "",
          "apt is a commandline package manager and provides commands for",
          "searching and managing as well as querying information about packages.", "",
          "Most used commands:",
          "  list - list packages based on package names",
          "  search - search in package descriptions",
          "  show - show package details",
          "  install - install packages",
          "  remove - remove packages",
          "  update - update list of available packages",
          "  upgrade - upgrade the system by installing/upgrading packages"];
      }
      if (verb === "update") {
        needRoot(ctx);
        return seq(ctx, [
          [0, "Hit:1 " + mirror + " " + suite + " InRelease"],
          [180, "Get:2 " + mirror + " " + suite + "-updates InRelease [126 kB]"],
          [220, "Get:3 " + mirror + " " + suite + "-backports InRelease [107 kB]"],
          [180, "Get:4 " + mirror + " " + suite + "-security InRelease [126 kB]"],
          [240, "Fetched 359 kB in 1s (412 kB/s)"],
          [120, "Reading package lists... Done"],
          [90, "Building dependency tree... Done"],
          [60, "Reading state information... Done"],
          [40, "All packages are up to date."]
        ]);
      }
      if (verb === "upgrade" || verb === "full-upgrade" || verb === "dist-upgrade") {
        needRoot(ctx);
        return seq(ctx, [
          [0, "Reading package lists... Done"],
          [120, "Building dependency tree... Done"],
          [80, "Reading state information... Done"],
          [90, "Calculating upgrade... Done"],
          [60, "0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded."]
        ]);
      }
      if (verb === "search") {
        if (!rest.length) throw fail("E: You must give at least one search pattern", 100);
        var re = mkre(rest.join(" "), true, "i"), hits = [];
        for (var k in PKGS) {
          if (PKGALIAS[d.id] && PKGALIAS[d.id][k]) continue;
          if (re.test(k) || re.test(PKGS[k].desc)) hits.push(PKGS[k]);
        }
        if (!hits.length) return ["Sorting... Done", "Full Text Search... Done"];
        var out = ["Sorting... Done", "Full Text Search... Done"];
        hits = hits.slice(0, 24);
        for (var i = 0; i < hits.length; i++) {
          out.push(c(BOLD + ";" + GRN, hits[i].name) + "/" + suite + " " + pkgVer(ctx, hits[i]) + " amd64" +
            (isInstalled(ctx, hits[i].name) ? " [installed]" : ""));
          out.push("  " + hits[i].desc);
          out.push("");
        }
        out.pop();
        return out;
      }
      if (verb === "show" || verb === "info") {
        var p = resolvePkg(ctx, rest[0]);
        if (!p) throw fail("E: No packages found", 100);
        return ["Package: " + p.name,
          "Version: " + pkgVer(ctx, p),
          "Priority: optional",
          "Section: " + (PROVIDES[p.name] ? "utils" : "misc"),
          "Origin: " + (d.id === "ubuntu" ? "Ubuntu" : "Debian"),
          "Maintainer: " + (d.id === "ubuntu" ? "Ubuntu Developers <ubuntu-devel-discuss@lists.ubuntu.com>" : "Debian QA Group <packages@qa.debian.org>"),
          "Installed-Size: " + kb(p.kb),
          "Depends: libc6 (>= 2.34)" + (DEPS[p.name] && DEPS[p.name].length ? ", " + DEPS[p.name].join(", ") : ""),
          "Download-Size: " + kb(Math.round(p.kb * 0.36)),
          "APT-Sources: " + mirror + " " + suite + "/main amd64 Packages",
          "Description: " + p.desc,
          ""];
      }
      if (verb === "list") {
        var inst = installedPkgs(ctx), out2 = ["Listing... Done"];
        if (o.long.installed || rest.indexOf("--installed") >= 0) {
          var basePkgs = ["bash", "coreutils", "grep", "sed", "tar", "gzip", "vim", "curl",
            "wget", "git", "less", "sudo", "openssh-client", "systemd", "python3"];
          for (i = 0; i < basePkgs.length; i++) {
            var bq = PKGS[basePkgs[i]];
            if (bq) out2.push(c(BOLD + ";" + GRN, basePkgs[i]) + "/" + suite + "," + suite + " " + pkgVer(ctx, bq) + " amd64 [installed]");
          }
          for (i = 0; i < inst.length; i++) {
            var q = PKGS[inst[i]];
            if (q) out2.push(c(BOLD + ";" + GRN, pkgDisplay(ctx, q.name)) + "/" + suite + "," + suite + " " + pkgVer(ctx, q) + " amd64 [installed]");
          }
          if (inst.length === 0) out2.push("bash/" + suite + ",now 5.2.21-2ubuntu4 amd64 [installed]");
          return out2;
        }
        var names = sortNames(Object.keys(PKGS)).slice(0, 40);
        for (i = 0; i < names.length; i++) {
          out2.push(pkgDisplay(ctx, names[i]) + "/" + suite + " " + pkgVer(ctx, PKGS[names[i]]) + " amd64");
        }
        return out2;
      }
      if (verb === "install") {
        needRoot(ctx);
        if (!rest.length) throw fail("E: No packages found", 100);
        var wanted = [], missing = [], already = [];
        for (i = 0; i < rest.length; i++) {
          if (rest[i][0] === "-") continue;
          var pk = resolvePkg(ctx, rest[i]);
          if (!pk) { missing.push(rest[i]); continue; }
          if (isInstalled(ctx, pk.name)) already.push(pk); else wanted.push(pk);
        }
        if (missing.length) throw fail("E: Unable to locate package " + missing[0], 100);
        var head = ["Reading package lists... Done", "Building dependency tree... Done", "Reading state information... Done"];
        if (!wanted.length) {
          return seq(ctx, [[0, head[0]], [120, head[1]], [80, head[2]],
          [60, pkgDisplay(ctx, already[0].name) + " is already the newest version (" + pkgVer(ctx, already[0]) + ")."],
          [30, "0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded."]]);
        }
        var extra = [], totalKb = 0, i2;
        for (i2 = 0; i2 < wanted.length; i2++) {
          extra = extra.concat(depsOf(ctx, wanted[i2].name));
          totalKb += wanted[i2].kb;
        }
        for (i2 = 0; i2 < extra.length; i2++) totalKb += 40 + (hash(extra[i2]) % 900);
        var all = extra.concat(wanted.map(function (x) { return pkgDisplay(ctx, x.name); }));
        var steps = [[0, head[0]], [140, head[1]], [90, head[2]]];
        if (extra.length) {
          steps.push([60, "The following additional packages will be installed:"]);
          steps.push([0, "  " + extra.join(" ")]);
        }
        steps.push([40, "The following NEW packages will be installed:"]);
        steps.push([0, "  " + sortNames(all).join(" ")]);
        steps.push([40, "0 upgraded, " + all.length + " newly installed, 0 to remove and 0 not upgraded."]);
        steps.push([0, "Need to get " + kb(Math.round(totalKb * 0.36)) + " of archives."]);
        steps.push([0, "After this operation, " + kb(totalKb) + " of additional disk space will be used."]);
        return seq(ctx, steps).then(function () {
          if (!extra.length) return true;
          if (!ctx.term || !ctx.term.ask) return true;
          return Promise.resolve(ctx.term.ask("Do you want to continue? [Y/n] ")).then(function (a) {
            if (/^n/i.test(String(a || ""))) { ctx.write("Abort.\n"); return false; }
            return true;
          });
        }).then(function (go) {
          if (!go) { ctx.exit(1); return; }
          var post = [], n = 1, fetched = 0;
          for (i2 = 0; i2 < all.length; i2++) {
            var nm = all[i2], pkg = resolvePkg(ctx, nm);
            var size = pkg ? Math.round(pkg.kb * 0.36) : 40 + (hash(nm) % 400);
            fetched += size;
            post.push([170, "Get:" + (n++) + " " + mirror + " " + suite + "/main amd64 " + nm +
              " amd64 " + (pkg ? pkgVer(ctx, pkg) : "1." + (hash(nm) % 9) + ".0-2build1") + " [" + kb(size) + "]"]);
          }
          post.push([200, "Fetched " + kb(fetched) + " in 1s (" + kb(Math.round(fetched * 1.4)) + "/s)"]);
          post.push([120, "(Reading database ... 187432 files and directories currently installed.)"]);
          for (i2 = 0; i2 < all.length; i2++) {
            var nm2 = all[i2], pkg2 = resolvePkg(ctx, nm2);
            var v2 = pkg2 ? pkgVer(ctx, pkg2) : "1." + (hash(nm2) % 9) + ".0-2build1";
            post.push([70, "Selecting previously unselected package " + nm2 + "."]);
            post.push([0, "Preparing to unpack .../" + nm2 + "_" + v2 + "_amd64.deb ..."]);
            post.push([0, "Unpacking " + nm2 + " (" + v2 + ") ..."]);
          }
          for (i2 = 0; i2 < all.length; i2++) {
            var nm3 = all[i2], pkg3 = resolvePkg(ctx, nm3);
            post.push([90, "Setting up " + nm3 + " (" + (pkg3 ? pkgVer(ctx, pkg3) : "1." + (hash(nm3) % 9) + ".0-2build1") + ") ..."]);
          }
          post.push([110, "Processing triggers for man-db (2.12.0-4build2) ..."]);
          return seq(ctx, post).then(function () {
            for (i2 = 0; i2 < wanted.length; i2++) markInstalled(ctx, wanted[i2].name);
          });
        });
      }
      if (verb === "remove" || verb === "purge" || verb === "autoremove") {
        needRoot(ctx);
        if (verb === "autoremove" || !rest.length) {
          return seq(ctx, [[0, "Reading package lists... Done"], [120, "Building dependency tree... Done"],
          [80, "Reading state information... Done"], [60, "0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded."]]);
        }
        var gone = [];
        for (i = 0; i < rest.length; i++) {
          var pr = resolvePkg(ctx, rest[i]);
          if (!pr) throw fail("E: Unable to locate package " + rest[i], 100);
          if (isInstalled(ctx, pr.name)) gone.push(pr);
        }
        if (!gone.length) {
          return seq(ctx, [[0, "Reading package lists... Done"], [120, "Building dependency tree... Done"],
          [80, "Reading state information... Done"],
          [60, "Package '" + rest[0] + "' is not installed, so not removed"],
          [20, "0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded."]]);
        }
        var rsteps = [[0, "Reading package lists... Done"], [140, "Building dependency tree... Done"],
        [90, "Reading state information... Done"],
        [60, "The following packages will be REMOVED:"],
        [0, "  " + gone.map(function (x) { return pkgDisplay(ctx, x.name); }).join(" ")],
        [40, "0 upgraded, 0 newly installed, " + gone.length + " to remove and 0 not upgraded."],
        [0, "After this operation, " + kb(gone.reduce(function (a, b) { return a + b.kb; }, 0)) + " disk space will be freed."],
        [140, "(Reading database ... 187432 files and directories currently installed.)"]];
        for (i = 0; i < gone.length; i++) {
          rsteps.push([90, "Removing " + pkgDisplay(ctx, gone[i].name) + " (" + pkgVer(ctx, gone[i]) + ") ..."]);
        }
        rsteps.push([100, "Processing triggers for man-db (2.12.0-4build2) ..."]);
        return seq(ctx, rsteps).then(function () {
          for (var j = 0; j < gone.length; j++) markRemoved(ctx, gone[j].name);
        });
      }
      throw fail("E: Invalid operation " + verb, 100);
    }
  });
  CMDS["apt-get"] = { help: CMDS.apt.help, man: CMDS.apt.man, run: function (ctx, a, s) { return CMDS.apt.run(ctx, a, s); } };

  cmd("pacman", {
    help: "package manager utility",
    man: "pacman <operation> [...]\n\n  -S PKG     install a package\n  -Syu       synchronise and upgrade everything\n" +
      "  -Ss TERM   search the sync database\n  -Q         list installed packages\n  -Qi PKG    show an installed package\n" +
      "  -R PKG     remove a package\n  -Si PKG    show a package from the sync database",
    run: function (ctx, argv) {
      pmGuard(ctx, "pacman");
      var flags = "", rest = [];
      for (var i = 1; i < argv.length; i++) {
        if (argv[i][0] === "-" && argv[i][1] !== "-") flags += argv[i].slice(1);
        else if (argv[i][0] !== "-") rest.push(argv[i]);
      }
      if (!flags) {
        return ["usage:  pacman <operation> [...]", "operations:",
          "    pacman {-h --help}",
          "    pacman {-Q --query} [options] [package(s)]",
          "    pacman {-R --remove} [options] <package(s)>",
          "    pacman {-S --sync}   [options] [package(s)]",
          "    pacman {-U --upgrade} [options] <file(s)>"];
      }
      if (flags.indexOf("Q") >= 0) {
        var inst = installedPkgs(ctx);
        if (flags.indexOf("i") >= 0) {
          var q = resolvePkg(ctx, rest[0]);
          if (!q || !isInstalled(ctx, q.name)) throw fail("error: package '" + rest[0] + "' was not found", 1);
          return ["Name            : " + pkgDisplay(ctx, q.name),
            "Version         : " + pkgVer(ctx, q),
            "Description     : " + q.desc,
            "Architecture    : x86_64",
            "URL             : https://archlinux.org/packages/",
            "Licenses        : GPL2",
            "Depends On      : glibc  ncurses",
            "Required By     : None",
            "Installed Size  : " + (q.kb / 1024).toFixed(2) + " MiB",
            "Packager        : Arch Linux Build System",
            "Build Date      : " + strftime("%a %d %b %Y %H:%M:%S %Z", new Date(Date.now() - 86400000 * 12)),
            "Install Date    : " + strftime("%a %d %b %Y %H:%M:%S %Z", new Date(Date.now() - 3600000)),
            "Install Reason  : Explicitly installed",
            "Validated By    : Signature"];
        }
        var out = [], keys = sortNames(Object.keys(PKGS)).slice(0, D(ctx).pkgCount);
        for (i = 0; i < inst.length; i++) if (PKGS[inst[i]]) out.push(pkgDisplay(ctx, inst[i]) + " " + pkgVer(ctx, PKGS[inst[i]]));
        var basePkgs = ["bash", "coreutils", "systemd", "linux", "pacman", "glibc", "gcc", "vim", "openssh", "grep", "sed", "gawk", "less", "tar", "gzip", "curl", "wget", "git", "sudo", "which"];
        for (i = 0; i < basePkgs.length; i++) {
          var bp = PKGS[basePkgs[i]];
          out.push(basePkgs[i] + " " + (bp ? pkgVer(ctx, bp) : "1." + (hash(basePkgs[i]) % 9) + ".0-1"));
        }
        return sortNames(out);
      }
      if (flags.indexOf("S") >= 0 && flags.indexOf("s") >= 0) {
        if (!rest.length) throw fail("error: no targets specified (use -h for help)", 1);
        var re = mkre(rest.join(" "), true, "i"), hits = [];
        for (var k in PKGS) {
          var nm = pkgDisplay(ctx, k);
          if (re.test(nm) || re.test(PKGS[k].desc)) hits.push(PKGS[k]);
        }
        if (!hits.length) { ctx.exit(1); return; }
        var out2 = [];
        hits = hits.slice(0, 24);
        for (i = 0; i < hits.length; i++) {
          var repo = (hash(hits[i].name) % 5 === 0) ? "core" : "extra";
          out2.push(c(BOLD + ";" + MAG, repo) + "/" + c(BOLD, pkgDisplay(ctx, hits[i].name)) + " " +
            c(BOLD + ";" + GRN, pkgVer(ctx, hits[i])) + (isInstalled(ctx, hits[i].name) ? c(BOLD + ";" + CYN, " [installed]") : ""));
          out2.push("    " + hits[i].desc);
        }
        return out2;
      }
      if (flags.indexOf("S") >= 0 && flags.indexOf("i") >= 0) {
        var si = resolvePkg(ctx, rest[0]);
        if (!si) throw fail("error: package '" + rest[0] + "' was not found", 1);
        return ["Repository      : extra",
          "Name            : " + pkgDisplay(ctx, si.name),
          "Version         : " + pkgVer(ctx, si),
          "Description     : " + si.desc,
          "Architecture    : x86_64",
          "Download Size   : " + (si.kb * 0.36 / 1024).toFixed(2) + " MiB",
          "Installed Size  : " + (si.kb / 1024).toFixed(2) + " MiB"];
      }
      if (flags.indexOf("R") >= 0) {
        needRoot(ctx);
        var rp = resolvePkg(ctx, rest[0]);
        if (!rp || !isInstalled(ctx, rp.name)) throw fail("error: target not found: " + (rest[0] || ""), 1);
        return seq(ctx, [[0, "checking dependencies..."], [200, ""],
        [0, "Packages (1) " + pkgDisplay(ctx, rp.name) + "-" + pkgVer(ctx, rp)], [0, ""],
        [0, "Total Removed Size:  " + (rp.kb / 1024).toFixed(2) + " MiB"], [0, ""],
        [180, ":: Do you want to remove these packages? [Y/n] "],
        [220, ":: Processing package changes..."],
        [200, "(1/1) removing " + pkgDisplay(ctx, rp.name) + rep(" ", Math.max(1, 32 - rp.name.length)) +
          "[" + rep("#", 22) + "] 100%"]]).then(function () { markRemoved(ctx, rp.name); });
      }
      if (flags.indexOf("S") >= 0) {
        needRoot(ctx);
        var syncSteps = [];
        if (flags.indexOf("y") >= 0) {
          syncSteps.push([0, ":: Synchronising package databases..."]);
          syncSteps.push([260, " core                                          132.7 KiB   482 KiB/s 00:00 [" + rep("#", 22) + "] 100%"]);
          syncSteps.push([320, " extra                                           8.4 MiB  6.12 MiB/s 00:01 [" + rep("#", 22) + "] 100%"]);
          syncSteps.push([180, " multilib                                      152.1 KiB   612 KiB/s 00:00 [" + rep("#", 22) + "] 100%"]);
        }
        if (!rest.length) {
          if (flags.indexOf("u") >= 0) {
            syncSteps.push([120, ":: Starting full system upgrade..."]);
            syncSteps.push([160, " there is nothing to do"]);
            return seq(ctx, syncSteps);
          }
          throw fail("error: no targets specified (use -h for help)", 1);
        }
        var want = [], miss = [];
        for (i = 0; i < rest.length; i++) {
          var pk = resolvePkg(ctx, rest[i]);
          if (!pk) miss.push(rest[i]); else want.push(pk);
        }
        if (miss.length) throw fail("error: target not found: " + miss[0], 1);
        var totalKb = 0, names = [];
        for (i = 0; i < want.length; i++) {
          totalKb += want[i].kb;
          names.push(pkgDisplay(ctx, want[i].name) + "-" + pkgVer(ctx, want[i]));
        }
        syncSteps.push([140, "resolving dependencies..."]);
        syncSteps.push([160, "looking for conflicting packages..."]);
        syncSteps.push([0, ""]);
        syncSteps.push([0, "Packages (" + want.length + ") " + names.join("  ")]);
        syncSteps.push([0, ""]);
        syncSteps.push([0, "Total Download Size:   " + (totalKb * 0.36 / 1024).toFixed(2) + " MiB"]);
        syncSteps.push([0, "Total Installed Size:  " + (totalKb / 1024).toFixed(2) + " MiB"]);
        syncSteps.push([0, ""]);
        return seq(ctx, syncSteps).then(function () {
          if (!ctx.term || !ctx.term.ask) return true;
          return Promise.resolve(ctx.term.ask(":: Proceed with installation? [Y/n] ")).then(function (a) {
            if (/^n/i.test(String(a || ""))) { ctx.write("\n"); return false; }
            return true;
          });
        }).then(function (go) {
          if (!go) { ctx.exit(1); return; }
          var post = [[120, ":: Retrieving packages..."]];
          for (i = 0; i < want.length; i++) {
            var nm2 = pkgDisplay(ctx, want[i].name) + "-" + pkgVer(ctx, want[i]) + "-x86_64";
            post.push([220, " " + pad(nm2, 38) + lpad((want[i].kb * 0.36).toFixed(1) + " KiB", 12) +
              "  1204 KiB/s 00:00 [" + rep("#", 22) + "] 100%"]);
          }
          var checks = ["checking keys in keyring", "checking package integrity", "loading package files",
            "checking for file conflicts", "checking available disk space"];
          for (i = 0; i < checks.length; i++) {
            post.push([130, "(" + want.length + "/" + want.length + ") " + pad(checks[i], 38) +
              "[" + rep("#", 22) + "] 100%"]);
          }
          post.push([120, ":: Processing package changes..."]);
          for (i = 0; i < want.length; i++) {
            post.push([180, "(" + (i + 1) + "/" + want.length + ") installing " +
              pad(pkgDisplay(ctx, want[i].name), 26) + "[" + rep("#", 22) + "] 100%"]);
          }
          post.push([140, ":: Running post-transaction hooks..."]);
          post.push([0, "(1/2) Arming ConditionNeedsUpdate..."]);
          post.push([0, "(2/2) Updating the desktop file MIME type cache..."]);
          return seq(ctx, post).then(function () {
            for (var j = 0; j < want.length; j++) markInstalled(ctx, want[j].name);
          });
        });
      }
      throw fail("error: invalid option", 1);
    }
  });

  cmd("dnf", {
    help: "the Fedora package manager",
    man: "dnf [options] COMMAND\n\n  install PKG   install a package\n  remove PKG    remove a package\n" +
      "  search TERM   search package metadata\n  info PKG      show details\n  upgrade       upgrade everything\n" +
      "  list installed  list installed packages",
    run: function (ctx, argv) {
      pmGuard(ctx, "dnf");
      var o = parse(argv), verb = o.args[0], rest = o.args.slice(1);
      var stamp = "Last metadata expiration check: 0:" + two(12 + (hash("m") % 40)) + ":" +
        two(hash("s") % 60) + " ago on " + strftime("%a %d %b %Y %I:%M:%S %p %Z", new Date(Date.now() - 2400000)) + ".";
      if (!verb) throw fail("You need to give some command\nusage: dnf [options] COMMAND", 1);
      if (verb === "search") {
        var re = mkre(rest.join(" "), true, "i"), hits = [];
        for (var k in PKGS) {
          var nm = pkgDisplay(ctx, k);
          if (re.test(nm) || re.test(PKGS[k].desc)) hits.push(PKGS[k]);
        }
        var out = [stamp, "=========================== Name & Summary Matched: " + rest.join(" ") + " ==========================="];
        if (!hits.length) { ctx.exit(1); return [stamp, "No matches found."]; }
        hits = hits.slice(0, 24);
        for (var i = 0; i < hits.length; i++) {
          out.push(pkgDisplay(ctx, hits[i].name) + ".x86_64 : " + hits[i].desc);
        }
        return out;
      }
      if (verb === "info") {
        var p = resolvePkg(ctx, rest[0]);
        if (!p) throw fail(stamp + "\nError: No matching Packages to list", 1);
        return [stamp, "Available Packages",
          "Name         : " + pkgDisplay(ctx, p.name),
          "Version      : " + p.ver,
          "Release      : " + (1 + hash(p.name) % 5) + ".fc40",
          "Architecture : x86_64",
          "Size         : " + kb(Math.round(p.kb * 0.36)),
          "Source       : " + pkgDisplay(ctx, p.name) + "-" + pkgVer(ctx, p) + ".src.rpm",
          "Repository   : fedora",
          "Summary      : " + p.desc,
          "License      : GPLv2+"];
      }
      if (verb === "list") {
        var inst = installedPkgs(ctx), out2 = [stamp, "Installed Packages"];
        var basePkgs = ["bash", "coreutils", "systemd", "dnf", "glibc", "vim", "grep", "sed", "gawk", "curl", "git"];
        for (i = 0; i < basePkgs.length; i++) {
          var bp = PKGS[basePkgs[i]];
          out2.push(pad(basePkgs[i] + ".x86_64", 34) + pad(bp ? pkgVer(ctx, bp) : "1.0-1.fc40", 22) + "@fedora");
        }
        for (i = 0; i < inst.length; i++) {
          if (PKGS[inst[i]]) out2.push(pad(pkgDisplay(ctx, inst[i]) + ".x86_64", 34) + pad(pkgVer(ctx, PKGS[inst[i]]), 22) + "@fedora");
        }
        return out2;
      }
      if (verb === "upgrade" || verb === "update" || verb === "check-update") {
        needRoot(ctx);
        return seq(ctx, [[0, stamp], [200, "Dependencies resolved."], [120, "Nothing to do."], [0, "Complete!"]]);
      }
      if (verb === "install") {
        needRoot(ctx);
        var want = [], miss = [];
        for (i = 0; i < rest.length; i++) {
          if (rest[i][0] === "-") continue;
          var pk = resolvePkg(ctx, rest[i]);
          if (!pk) miss.push(rest[i]); else if (!isInstalled(ctx, pk.name)) want.push(pk);
        }
        if (miss.length) {
          throw fail(stamp + "\nNo match for argument: " + miss[0] + "\nError: Unable to find a match: " + miss.join(" "), 1);
        }
        if (!want.length) return seq(ctx, [[0, stamp], [180, "Package " + rest[0] + " is already installed."], [60, "Dependencies resolved."], [0, "Nothing to do."], [0, "Complete!"]]);
        var bar = rep("=", 80), totalKb = 0;
        var steps = [[0, stamp], [260, "Dependencies resolved."], [0, bar],
        [0, " " + pad("Package", 15) + pad("Architecture", 15) + pad("Version", 19) + pad("Repository", 14) + "Size"],
        [0, bar], [0, "Installing:"]];
        for (i = 0; i < want.length; i++) {
          totalKb += want[i].kb;
          steps.push([0, " " + pad(pkgDisplay(ctx, want[i].name), 15) + pad("x86_64", 15) +
            pad(pkgVer(ctx, want[i]), 19) + pad("fedora", 14) + Math.round(want[i].kb * 0.36) + " k"]);
        }
        steps.push([0, ""]);
        steps.push([0, "Transaction Summary"]);
        steps.push([0, bar]);
        steps.push([0, "Install  " + want.length + " Package" + (want.length === 1 ? "" : "s")]);
        steps.push([0, ""]);
        steps.push([0, "Total download size: " + Math.round(totalKb * 0.36) + " k"]);
        steps.push([0, "Installed size: " + Math.round(totalKb) + " k"]);
        return seq(ctx, steps).then(function () {
          if (!ctx.term || !ctx.term.ask) return true;
          return Promise.resolve(ctx.term.ask("Is this ok [y/N]: ")).then(function (a) {
            if (!/^y/i.test(String(a || ""))) { ctx.write("Operation aborted.\n"); return false; }
            return true;
          });
        }).then(function (go) {
          if (!go) { ctx.exit(1); return; }
          var post = [[120, "Downloading Packages:"]];
          for (i = 0; i < want.length; i++) {
            post.push([200, pad(pkgDisplay(ctx, want[i].name) + "-" + pkgVer(ctx, want[i]) + ".x86_64.rpm", 48) +
              lpad("1.2 MB/s |", 12) + lpad(Math.round(want[i].kb * 0.36) + " kB", 9) + "     00:00"]);
          }
          post.push([0, rep("-", 80)]);
          post.push([0, pad("Total", 48) + lpad("1.1 MB/s |", 12) + lpad(Math.round(totalKb * 0.36) + " kB", 9) + "     00:00"]);
          post.push([150, "Running transaction check"]);
          post.push([0, "Transaction check succeeded."]);
          post.push([120, "Running transaction test"]);
          post.push([0, "Transaction test succeeded."]);
          post.push([150, "Running transaction"]);
          post.push([0, "  Preparing        :" + lpad("1/1", 62)]);
          for (i = 0; i < want.length; i++) {
            var tag = pkgDisplay(ctx, want[i].name) + "-" + pkgVer(ctx, want[i]) + ".x86_64";
            post.push([140, "  Installing       : " + pad(tag, 57) + lpad((i + 1) + "/" + want.length, 5)]);
          }
          for (i = 0; i < want.length; i++) {
            var tag2 = pkgDisplay(ctx, want[i].name) + "-" + pkgVer(ctx, want[i]) + ".x86_64";
            post.push([90, "  Verifying        : " + pad(tag2, 57) + lpad((i + 1) + "/" + want.length, 5)]);
          }
          post.push([0, ""]);
          post.push([0, "Installed:"]);
          for (i = 0; i < want.length; i++) {
            post.push([0, "  " + pkgDisplay(ctx, want[i].name) + "-" + pkgVer(ctx, want[i]) + ".x86_64"]);
          }
          post.push([0, ""]);
          post.push([0, "Complete!"]);
          return seq(ctx, post).then(function () {
            for (var j = 0; j < want.length; j++) markInstalled(ctx, want[j].name);
          });
        });
      }
      if (verb === "remove" || verb === "erase") {
        needRoot(ctx);
        var rp = resolvePkg(ctx, rest[0]);
        if (!rp || !isInstalled(ctx, rp.name)) throw fail("No match for argument: " + (rest[0] || "") + "\nNo packages marked for removal.", 1);
        return seq(ctx, [[0, "Dependencies resolved."], [200, "Removing:"],
        [0, " " + pkgDisplay(ctx, rp.name) + "  x86_64  " + pkgVer(ctx, rp) + "  @fedora  " + Math.round(rp.kb) + " k"],
        [0, ""], [0, "Transaction Summary"], [0, "Remove  1 Package"], [0, ""],
        [180, "Running transaction"],
        [200, "  Erasing          : " + pkgDisplay(ctx, rp.name) + "-" + pkgVer(ctx, rp) + ".x86_64" + lpad("1/1", 12)],
        [0, ""], [0, "Removed:"], [0, "  " + pkgDisplay(ctx, rp.name) + "-" + pkgVer(ctx, rp) + ".x86_64"],
        [0, ""], [0, "Complete!"]]).then(function () { markRemoved(ctx, rp.name); });
      }
      throw fail("No such command: " + verb + ". Please use /usr/bin/dnf --help", 1);
    }
  });
  CMDS.yum = { help: "the Fedora package manager", run: function (ctx, a, s) { return CMDS.dnf.run(ctx, a, s); } };

  cmd("apk", {
    help: "Alpine package keeper",
    man: "apk COMMAND [PACKAGE...]\n\n  add PKG     install a package\n  del PKG     remove a package\n" +
      "  search TERM search for packages\n  info        list installed packages\n  update      update the index\n  upgrade     upgrade all packages",
    run: function (ctx, argv) {
      pmGuard(ctx, "apk");
      var o = parse(argv), verb = o.args[0], rest = o.args.slice(1);
      var cdn = "https://dl-cdn.alpinelinux.org/alpine/v3.20";
      var fetchLines = ["fetch " + cdn + "/main/x86_64/APKINDEX.tar.gz",
        "fetch " + cdn + "/community/x86_64/APKINDEX.tar.gz"];
      if (!verb) {
        return ["apk-tools 2.14.4, compiled for x86_64.", "",
          "usage: apk [<OPTIONS>...] COMMAND [<ARGUMENTS>...]", "",
          "Package installation and removal:",
          "  add        Add packages to WORLD and commit changes",
          "  del        Remove packages from WORLD and commit changes"];
      }
      if (verb === "update") {
        needRoot(ctx);
        return seq(ctx, [[0, fetchLines[0]], [220, fetchLines[1]],
        [180, "v3.20.2-42-g8f2b1c0a4d [" + cdn + "/main]"],
        [0, "v3.20.2-41-ga1c9e2b3f8 [" + cdn + "/community]"],
        [0, "OK: 24196 distinct packages available"]]);
      }
      if (verb === "upgrade") {
        needRoot(ctx);
        return seq(ctx, [[0, fetchLines[0]], [200, fetchLines[1]], [160, "OK: 12 MiB in 47 packages"]]);
      }
      if (verb === "search") {
        var re = mkre(rest.join(" ") || ".", true, "i"), out = [];
        for (var k in PKGS) {
          var nm = pkgDisplay(ctx, k);
          if (re.test(nm) || (o.f.d && re.test(PKGS[k].desc))) out.push(nm + "-" + pkgVer(ctx, PKGS[k]));
        }
        if (!out.length) ctx.exit(1);
        return sortNames(out).slice(0, 30);
      }
      if (verb === "info") {
        var inst = installedPkgs(ctx), base2 = ["alpine-baselayout", "alpine-keys", "apk-tools",
          "busybox", "ca-certificates-bundle", "libcrypto3", "libssl3", "musl", "musl-utils",
          "openrc", "openssh", "scanelf", "ssl_client", "zlib"];
        var res = base2.slice();
        for (var i = 0; i < inst.length; i++) res.push(pkgDisplay(ctx, inst[i]));
        return sortNames(res);
      }
      if (verb === "add") {
        needRoot(ctx);
        var want = [], miss = [];
        for (i = 0; i < rest.length; i++) {
          if (rest[i][0] === "-") continue;
          var pk = resolvePkg(ctx, rest[i]);
          if (!pk) miss.push(rest[i]); else if (!isInstalled(ctx, pk.name)) want.push(pk);
        }
        if (miss.length) {
          throw fail("ERROR: unable to select packages:\n  " + miss[0] + " (no such package):\n    required by: world[" + miss[0] + "]", 1);
        }
        if (!want.length) {
          return seq(ctx, [[0, fetchLines[0]], [180, fetchLines[1]], [140, "OK: 12 MiB in 47 packages"]]);
        }
        var steps = [[0, fetchLines[0]], [200, fetchLines[1]]], n = want.length + 1, total = 12;
        steps.push([160, "(1/" + n + ") Installing ncurses-terminfo-base (6.4_p20240420-r0)"]);
        for (i = 0; i < want.length; i++) {
          total += Math.round(want[i].kb / 1024);
          steps.push([150, "(" + (i + 2) + "/" + n + ") Installing " + pkgDisplay(ctx, want[i].name) +
            " (" + pkgVer(ctx, want[i]) + ")"]);
        }
        steps.push([120, "Executing busybox-1.36.1-r29.trigger"]);
        steps.push([0, "OK: " + total + " MiB in " + (47 + want.length + 1) + " packages"]);
        return seq(ctx, steps).then(function () {
          for (var j = 0; j < want.length; j++) markInstalled(ctx, want[j].name);
        });
      }
      if (verb === "del") {
        needRoot(ctx);
        var rp = resolvePkg(ctx, rest[0]);
        if (!rp || !isInstalled(ctx, rp.name)) {
          return seq(ctx, [[0, "World updated, but the following packages are not removed due to:"],
          [0, "  " + (rest[0] || "") + ": not installed"]]);
        }
        return seq(ctx, [[0, "(1/1) Purging " + pkgDisplay(ctx, rp.name) + " (" + pkgVer(ctx, rp) + ")"],
        [200, "Executing busybox-1.36.1-r29.trigger"],
        [0, "OK: 11 MiB in 46 packages"]]).then(function () { markRemoved(ctx, rp.name); });
      }
      throw fail("ERROR: '" + verb + "' is not an apk command. See 'apk --help'.", 1);
    }
  });

  cmd("dpkg", {
    help: "package manager for Debian",
    run: function (ctx, argv) {
      pmGuard(ctx, "dpkg");
      var o = parse(argv);
      if (o.f.l || o.long.list) {
        var inst = installedPkgs(ctx), out = [
          "Desired=Unknown/Install/Remove/Purge/Hold",
          "| Status=Not/Inst/Conf-files/Unpacked/halF-conf/Half-inst/trig-aWait/Trig-pend",
          "|/ Err?=(none)/Reinst-required (Status,Err: uppercase=bad)",
          "||/ " + pad("Name", 28) + pad("Version", 22) + pad("Architecture", 14) + "Description",
          "+++-" + rep("=", 27) + "-" + rep("=", 21) + "-" + rep("=", 13) + "-" + rep("=", 30)];
        var basePkgs = ["bash", "coreutils", "grep", "sed", "tar", "vim", "curl", "git"];
        for (var i = 0; i < basePkgs.length; i++) {
          var p = PKGS[basePkgs[i]];
          out.push("ii  " + pad(basePkgs[i], 28) + pad(pkgVer(ctx, p), 22) + pad("amd64", 14) + p.desc);
        }
        for (i = 0; i < inst.length; i++) {
          if (!PKGS[inst[i]]) continue;
          out.push("ii  " + pad(inst[i], 28) + pad(pkgVer(ctx, PKGS[inst[i]]), 22) + pad("amd64", 14) + PKGS[inst[i]].desc);
        }
        return out;
      }
      if (o.f.L || o.f.S) {
        var q = resolvePkg(ctx, o.args[0]);
        if (!q) throw fail("dpkg-query: no packages found matching " + o.args[0], 1);
        return ["/.", "/usr", "/usr/bin", "/usr/bin/" + (PROVIDES[q.name] ? PROVIDES[q.name][0] : q.name),
          "/usr/share", "/usr/share/doc", "/usr/share/doc/" + q.name,
          "/usr/share/man/man1/" + q.name + ".1.gz"];
      }
      throw fail("dpkg: need an action option\n\nType dpkg --help for help about installing and deinstalling packages.", 2);
    }
  });

  /* Commands that only exist on some distros. They are pulled out of the
     command table when the variant changes, so help, tab completion and
     /usr/bin all agree that Arch has no apt. */
  var DISTRO_ONLY = {
    apt: ["ubuntu", "debian"], "apt-get": ["ubuntu", "debian"], dpkg: ["ubuntu", "debian"],
    pacman: ["arch"], dnf: ["fedora"], yum: ["fedora"], apk: ["alpine"],
    systemctl: ["ubuntu", "debian", "arch", "fedora"],
    journalctl: ["ubuntu", "debian", "arch", "fedora"],
    "rc-service": ["alpine"], "rc-status": ["alpine"]
  };
  var PARKED = {};
  function ownedHere(d, name) {
    return !DISTRO_ONLY[name] || DISTRO_ONLY[name].indexOf(d.id) >= 0;
  }
  function syncCommands(ctx) {
    var d = D(ctx);
    for (var name in DISTRO_ONLY) {
      if (ownedHere(d, name)) {
        if (!CMDS[name] && PARKED[name]) CMDS[name] = PARKED[name];
      } else if (CMDS[name]) {
        PARKED[name] = CMDS[name];
        delete CMDS[name];
      }
    }
  }

  /* ---------------------------------------------------------- completions */
  function pkgNames(ctx) {
    var out = [], k;
    for (k in PKGS) out.push(pkgDisplay(ctx, k));
    return out;
  }
  CMDS.git.complete = function (ctx, argv) {
    if (argv.length <= 2) {
      return ["add", "branch", "commit", "config", "diff", "init", "log", "remote", "show", "status"];
    }
    if (argv[1] === "log") return ["--oneline", "-n", "-1", "-5"];
    if (argv[1] === "status") return ["-s", "-sb"];
    return null;
  };
  CMDS.systemctl.complete = function (ctx, argv) {
    if (argv.length <= 2) {
      return ["cat", "disable", "enable", "is-active", "is-enabled", "list-units", "restart", "start", "status", "stop"];
    }
    return sortNames(Object.keys(unitList(ctx)));
  };
  CMDS.apt.complete = function (ctx, argv) {
    if (argv.length <= 2) return ["install", "list", "remove", "search", "show", "update", "upgrade"];
    return pkgNames(ctx);
  };
  CMDS["apt-get"].complete = CMDS.apt.complete;
  CMDS.pacman.complete = function (ctx, argv) {
    if (argv.length <= 2) return ["-S", "-Syu", "-Ss", "-Si", "-Q", "-Qi", "-R"];
    return pkgNames(ctx);
  };
  CMDS.dnf.complete = function (ctx, argv) {
    if (argv.length <= 2) return ["info", "install", "list", "remove", "search", "upgrade"];
    return pkgNames(ctx);
  };
  CMDS.apk.complete = function (ctx, argv) {
    if (argv.length <= 2) return ["add", "del", "info", "search", "update", "upgrade"];
    return pkgNames(ctx);
  };
  CMDS.kill.complete = function (ctx) {
    var ps = procTable(ctx), out = [];
    for (var i = 0; i < ps.length; i++) out.push(String(ps[i].pid));
    return out;
  };

  /* --------------------------------------------------------------- prompt */
  function syncEnv(ctx) {
    var d = D(ctx);
    if (S.lastVariant !== d.id) {
      S.lastVariant = d.id;
      S.units = null;
      S.killed = {};
      syncCommands(ctx);
    }
    if (ctx.shell) ctx.env.SHELL = "/bin/" + ctx.shell;
    if (!ctx.env.SHELL) ctx.env.SHELL = d.ash ? "/bin/ash" : "/bin/bash";
    if (!ctx.env.USER) ctx.env.USER = ctx.user || "sayer";
    if (!ctx.env.HOME) ctx.env.HOME = "/home/" + (ctx.user || "sayer");
    ctx.env.HOSTNAME = H(ctx);
    ctx.env.LOGNAME = ctx.env.USER;
    ctx.env.PWD = ctx.cwd;
  }
  function prompt(ctx) {
    syncEnv(ctx);
    var sh = shellOf(ctx);
    var ps = sh === "zsh" ? (ctx.env.PROMPT || ctx.env.PS1) : ctx.env.PS1;
    if (!ps) ps = defaultPS1(ctx, sh);
    return expandPrompt(ctx, ps, sh);
  }

  /* ------------------------------------------------------------- register */
  var VARIANTS = [];
  var order = ["ubuntu", "arch", "debian", "fedora", "alpine"];
  for (var vi = 0; vi < order.length; vi++) {
    var dv = DISTROS[order[vi]];
    VARIANTS.push({ id: dv.id, name: dv.name, host: dv.host, user: dv.user });
  }

  Term.register({
    id: "linux",
    name: "Linux",
    variants: VARIANTS,
    shells: ["bash", "zsh"],
    motd: motd,
    prompt: prompt,
    fs: tree,
    commands: CMDS,
    notFound: function (ctx, name) { return noCmd(ctx, name).message; },
    aliases: {
      ll: "ls -alF",
      la: "ls -A",
      l: "ls -CF",
      "..": "cd ..",
      "...": "cd ../..",
      egrep: "grep -E",
      fgrep: "grep -F",
      md: "mkdir -p",
      h: "history",
      cls: "clear"
    },
    env: {
      HOME: "/home/sayer",
      USER: "sayer",
      LOGNAME: "sayer",
      SHELL: "/bin/bash",
      PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/home/sayer/.local/bin",
      TERM: "xterm-256color",
      LANG: "en_GB.UTF-8",
      LC_ALL: "",
      EDITOR: "vim",
      PAGER: "less",
      COLORTERM: "truecolor",
      XDG_RUNTIME_DIR: "/run/user/1000",
      XDG_SESSION_TYPE: "tty",
      SHLVL: "1"
    }
  });

})();
