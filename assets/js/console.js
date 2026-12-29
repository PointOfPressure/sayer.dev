/* The console: the machines, and what the page knows about each one.

   /console/ has no games in it and never will. The visitor drops a file they
   already own, this works out which machine made it, fetches that machine's
   core from /cores/ and nowhere else, and runs it. The file goes into
   IndexedDB on their own device and is never sent anywhere; there is no
   upload path in this file, which is the only kind of promise worth making.

   The emulator underneath is EmulatorJS (GPL-3.0) driving libretro cores.
   Its own interface is switched off entirely, in console-ui.js, and every
   control on the page is the site's. A visitor should not be able to tell
   what is under it.

   This file is the table and the plumbing:

     Emu.systems              the machines, in shelf order
     Emu.byId(id)             one of them
     Emu.identify(files)      what did they just drop
     Emu.fingerprint(file)    the same file twice is the same shelf entry
     Emu.zipStore(files)      a disc's set of files as one
     Emu.store                the library, in IndexedDB
     Emu.boot(opts)           start a machine, returns a session

   console-ui.js is the page: the shelf, the pad, the picture, the controls. */
window.Emu = (function () {
  "use strict";

  /* Everything EmulatorJS loads comes from here. It fetches a core the first
     time a system is played and its own IndexedDB keeps it after that, so
     opening the page costs the emulator and nothing else, and a Game Boy
     never pulls the N64. */
  var DATA = "/cores/ejs/";

  /* ---- the machines ----
     `core` is what EmulatorJS calls the system; it picks the libretro core
     from that, and tools/fetch-cores.mjs ships exactly those cores.

     `w` and `h` are the native picture, used for integer scaling, and `dar`
     is the shape the machine was meant to be seen at, which is not the same
     thing: a NES frame is 256 by 240 square pixels but was drawn for a 4:3
     television. The picture menu offers both and starts on the pixel grid.

     `buttons` is the machine's own pad, in the order it is drawn and
     remapped, each entry [retropad index, name]. The indices are libretro's
     and are not negotiable: 0 is B, 8 is A, 4 to 7 the cross, and a Mega
     Drive's C is index 8 whatever the label says.

     `bios` names the file the machine cannot start without. Nothing here
     ships one. A visitor who owns the console owns the BIOS, and the page
     asks for it the same way it asks for the game.

     `rewind` is off for the machines whose save state is measured in
     megabytes: rewinding a PlayStation means keeping a second of them in
     memory, and the browser gives up before the core does. */
  var SYSTEMS = [
    { id: "nes", core: "nes", name: "NES", made: "Nintendo, 1983",
      ext: ["nes", "fds", "unf", "unif"], w: 256, h: 240, dar: 4 / 3, rewind: true,
      buttons: [[8, "A"], [0, "B"], [2, "Select"], [3, "Start"]] },

    { id: "snes", core: "snes", name: "SNES", made: "Nintendo, 1990",
      ext: ["sfc", "smc", "fig", "swc", "bs"], w: 256, h: 224, dar: 4 / 3, rewind: true,
      buttons: [[8, "A"], [0, "B"], [9, "X"], [1, "Y"], [10, "L"], [11, "R"], [2, "Select"], [3, "Start"]] },

    { id: "gb", core: "gb", name: "Game Boy", made: "Nintendo, 1989",
      ext: ["gb", "gbc", "sgb", "dmg"], w: 160, h: 144, dar: 10 / 9, rewind: true,
      buttons: [[8, "A"], [0, "B"], [2, "Select"], [3, "Start"]] },

    { id: "gba", core: "gba", name: "Game Boy Advance", made: "Nintendo, 2001",
      ext: ["gba", "agb"], w: 240, h: 160, dar: 3 / 2, rewind: true,
      buttons: [[8, "A"], [0, "B"], [10, "L"], [11, "R"], [2, "Select"], [3, "Start"]] },

    { id: "nds", core: "nds", name: "Nintendo DS", made: "Nintendo, 2004",
      ext: ["nds", "dsi", "ids"], w: 256, h: 384, dar: 256 / 384, rewind: false, touch: true,
      buttons: [[8, "A"], [0, "B"], [9, "X"], [1, "Y"], [10, "L"], [11, "R"], [2, "Select"], [3, "Start"]] },

    { id: "n64", core: "n64", name: "Nintendo 64", made: "Nintendo, 1996",
      ext: ["n64", "z64", "v64", "u1"], w: 320, h: 240, dar: 4 / 3, rewind: false, stick: true,
      buttons: [[0, "A"], [1, "B"], [10, "L"], [11, "R"], [12, "Z"], [3, "Start"]],
      cbuttons: [[23, "C up"], [22, "C down"], [21, "C left"], [20, "C right"]],
      /* the thumb cross is the stick, because that is what an N64 game
         reads; the C buttons and the real D-pad stay on the keyboard and the
         gamepad, where there is room for them */
      padCross: "stick" },

    { id: "vb", core: "vb", name: "Virtual Boy", made: "Nintendo, 1995",
      ext: ["vb", "vboy"], w: 384, h: 224, dar: 12 / 7, rewind: true,
      buttons: [[8, "A"], [0, "B"], [10, "L"], [11, "R"], [2, "Select"], [3, "Start"]],
      cbuttons: [[19, "Right pad up"], [18, "Right pad down"], [17, "Right pad left"], [16, "Right pad right"]] },

    { id: "sms", core: "segaMS", name: "Master System", made: "Sega, 1985",
      ext: ["sms"], w: 256, h: 192, dar: 4 / 3, rewind: true,
      buttons: [[0, "1"], [8, "2"], [3, "Pause"]] },

    { id: "gg", core: "segaGG", name: "Game Gear", made: "Sega, 1990",
      ext: ["gg"], w: 160, h: 144, dar: 10 / 9, rewind: true,
      buttons: [[0, "1"], [8, "2"], [3, "Start"]] },

    { id: "md", core: "segaMD", name: "Mega Drive", made: "Sega, 1988",
      ext: ["md", "gen", "smd", "68k", "sgd"], w: 320, h: 224, dar: 4 / 3, rewind: true,
      buttons: [[1, "A"], [0, "B"], [8, "C"], [10, "X"], [9, "Y"], [11, "Z"], [3, "Start"], [2, "Mode"]] },

    { id: "segacd", core: "segaCD", name: "Mega CD", made: "Sega, 1991",
      ext: [], disc: true, w: 320, h: 224, dar: 4 / 3, rewind: false,
      bios: { name: "bios_CD_E.bin", hint: "the Mega CD or Sega CD boot ROM for your region" },
      buttons: [[1, "A"], [0, "B"], [8, "C"], [10, "X"], [9, "Y"], [11, "Z"], [3, "Start"], [2, "Mode"]] },

    { id: "sega32x", core: "sega32x", name: "32X", made: "Sega, 1994",
      ext: ["32x"], w: 320, h: 224, dar: 4 / 3, rewind: false,
      buttons: [[1, "A"], [0, "B"], [8, "C"], [10, "X"], [9, "Y"], [11, "Z"], [3, "Start"], [2, "Mode"]] },

    { id: "saturn", core: "segaSaturn", name: "Saturn", made: "Sega, 1994",
      ext: [], disc: true, w: 320, h: 224, dar: 4 / 3, rewind: false,
      bios: { name: "saturn_bios.bin", hint: "the Saturn boot ROM, 512 KB" },
      buttons: [[1, "A"], [0, "B"], [8, "C"], [9, "X"], [10, "Y"], [11, "Z"], [12, "L"], [13, "R"], [3, "Start"]],
      pad: [[1, "A"], [0, "B"], [8, "C"], [9, "X"], [10, "Y"], [11, "Z"], [3, "Start"]] },

    { id: "psx", core: "psx", name: "PlayStation", made: "Sony, 1994",
      ext: ["exe"], disc: true, w: 320, h: 240, dar: 4 / 3, rewind: false, stick: true,
      buttons: [[0, "Cross"], [8, "Circle"], [1, "Square"], [9, "Triangle"],
                [10, "L1"], [11, "R1"], [12, "L2"], [13, "R2"], [2, "Select"], [3, "Start"]],
      /* on a phone the cross is the D-pad, which is what a PlayStation game
         reads, and the shoulders come down to one pair */
      padCross: "dpad",
      pad: [[0, "\u2715"], [8, "\u25CB"], [1, "\u25A1"], [9, "\u25B3"],
            [10, "L1"], [11, "R1"], [2, "Select"], [3, "Start"]] },

    { id: "psp", core: "psp", name: "PSP", made: "Sony, 2004",
      ext: ["cso"], disc: true, w: 480, h: 272, dar: 16 / 9, rewind: false, stick: true, threads: true,
      buttons: [[0, "Cross"], [8, "Circle"], [1, "Square"], [9, "Triangle"],
                [10, "L"], [11, "R"], [2, "Select"], [3, "Start"]],
      padCross: "dpad",
      pad: [[0, "\u2715"], [8, "\u25CB"], [1, "\u25A1"], [9, "\u25B3"],
            [10, "L"], [11, "R"], [2, "Select"], [3, "Start"]] },

    { id: "pce", core: "pce", name: "PC Engine", made: "NEC, 1987",
      ext: ["pce", "sgx"], disc: true, w: 256, h: 239, dar: 4 / 3, rewind: true,
      bios: { name: "syscard3.pce", hint: "the System Card", optional: true },
      buttons: [[8, "I"], [0, "II"], [2, "Select"], [3, "Run"]] },

    { id: "pcfx", core: "pcfx", name: "PC-FX", made: "NEC, 1994",
      ext: [], disc: true, w: 256, h: 240, dar: 4 / 3, rewind: false,
      bios: { name: "pcfx.rom", hint: "the PC-FX boot ROM, 1 MB" },
      buttons: [[8, "I"], [0, "II"], [9, "III"], [1, "IV"], [10, "V"], [11, "VI"], [3, "Run"], [2, "Select"]],
      pad: [[8, "I"], [0, "II"], [9, "III"], [1, "IV"], [3, "Run"], [2, "Select"]] },

    { id: "ngp", core: "ngp", name: "Neo Geo Pocket", made: "SNK, 1998",
      ext: ["ngp", "ngc", "npc"], w: 160, h: 152, dar: 20 / 19, rewind: true,
      buttons: [[0, "A"], [8, "B"], [3, "Option"]] },

    { id: "ws", core: "ws", name: "WonderSwan", made: "Bandai, 1999",
      ext: ["ws", "wsc", "pc2"], w: 224, h: 144, dar: 14 / 9, rewind: true,
      buttons: [[8, "A"], [0, "B"], [3, "Start"]],
      cbuttons: [[13, "Y up"], [12, "Y down"], [10, "Y left"], [11, "Y right"]] },

    { id: "lynx", core: "lynx", name: "Lynx", made: "Atari, 1989",
      ext: ["lnx", "lyx"], w: 160, h: 102, dar: 80 / 51, rewind: true,
      buttons: [[8, "A"], [0, "B"], [10, "Option 1"], [11, "Option 2"], [3, "Pause"]] },

    { id: "jaguar", core: "jaguar", name: "Jaguar", made: "Atari, 1993",
      ext: ["j64", "jag"], w: 320, h: 240, dar: 4 / 3, rewind: false,
      buttons: [[8, "A"], [0, "B"], [1, "C"], [2, "Pause"], [3, "Option"]] },

    { id: "a2600", core: "atari2600", name: "Atari 2600", made: "Atari, 1977",
      ext: ["a26"], w: 160, h: 210, dar: 4 / 3, rewind: true,
      buttons: [[0, "Fire"], [2, "Select"], [3, "Reset"]] },

    { id: "a5200", core: "atari5200", name: "Atari 5200", made: "Atari, 1982",
      ext: ["a52"], w: 336, h: 240, dar: 4 / 3, rewind: true,
      bios: { name: "5200.rom", hint: "the 5200 boot ROM, 2 KB" },
      buttons: [[0, "Fire"], [8, "Second fire"], [2, "Pause"], [3, "Start"]] },

    { id: "a7800", core: "atari7800", name: "Atari 7800", made: "Atari, 1986",
      ext: ["a78"], w: 320, h: 243, dar: 4 / 3, rewind: true,
      buttons: [[0, "1"], [8, "2"], [2, "Select"], [3, "Pause"], [9, "Reset"]] },

    { id: "coleco", core: "coleco", name: "ColecoVision", made: "Coleco, 1982",
      ext: ["col", "cv"], w: 256, h: 192, dar: 4 / 3, rewind: true,
      bios: { name: "colecovision.rom", hint: "the ColecoVision boot ROM, 8 KB" },
      buttons: [[8, "Left"], [0, "Right"], [9, "1"], [1, "2"], [11, "3"], [10, "4"], [2, "∗"], [3, "#"]],
      pad: [[8, "Left"], [0, "Right"], [9, "1"], [1, "2"], [2, "∗"], [3, "#"]] },

    { id: "3do", core: "3do", name: "3DO", made: "Panasonic, 1993",
      ext: [], disc: true, w: 320, h: 240, dar: 4 / 3, rewind: false,
      bios: { name: "panafz10.bin", hint: "a 3DO boot ROM, 1 MB" },
      buttons: [[1, "A"], [0, "B"], [8, "C"], [10, "L"], [11, "R"], [2, "X"], [3, "P"]] },

    { id: "arcade", core: "arcade", name: "Arcade", made: "FinalBurn Neo",
      ext: [], zipOnly: true, w: 320, h: 240, dar: 4 / 3, rewind: false,
      /* not a bios gate: FinalBurn expects a Neo Geo board's BIOS inside the
         romset the way a merged set carries it, so there is nothing for the
         page to ask for separately */
      note: "a Neo Geo board wants its BIOS inside the same zip",
      buttons: [[0, "1"], [8, "2"], [1, "3"], [9, "4"], [10, "5"], [11, "6"], [2, "Coin"], [3, "Start"]] },

    { id: "mame", core: "mame", name: "Arcade, MAME", made: "MAME 2003 Plus",
      ext: [], zipOnly: true, w: 320, h: 240, dar: 4 / 3, rewind: false,
      buttons: [[0, "1"], [8, "2"], [1, "3"], [9, "4"], [10, "5"], [11, "6"], [2, "Coin"], [3, "Start"]] },

    { id: "amiga", core: "amiga", name: "Amiga", made: "Commodore, 1985",
      ext: ["adf", "adz", "dms", "ipf", "hdf", "uae", "lha"], w: 320, h: 240, dar: 4 / 3, rewind: false, keyboard: true,
      bios: { name: "kick34005.A500", hint: "a Kickstart ROM, or AROS instead" },
      buttons: [[0, "Fire"], [8, "Second fire"], [3, "Play"]] },

    { id: "c64", core: "c64", name: "Commodore 64", made: "Commodore, 1982",
      ext: ["d64", "d71", "d81", "t64", "tap", "prg", "crt", "g64", "x64"], w: 384, h: 272, dar: 4 / 3, rewind: true, keyboard: true,
      buttons: [[0, "Fire"], [8, "Second fire"], [3, "Space"]] },

    { id: "vic20", core: "vic20", name: "VIC-20", made: "Commodore, 1980",
      ext: ["20", "40", "60", "a0", "b0"], w: 352, h: 240, dar: 4 / 3, rewind: true, keyboard: true,
      buttons: [[0, "Fire"], [3, "Space"]] }
  ];

  /* The libretro core each machine runs, by our id. EmulatorJS would
     otherwise choose, and tools/fetch-cores.mjs ships exactly these. */
  var CORE_FOR = {
    nes: "fceumm", snes: "snes9x", gb: "gambatte", gba: "mgba", nds: "melonds",
    n64: "mupen64plus_next", vb: "beetle_vb",
    sms: "genesis_plus_gx", gg: "genesis_plus_gx", md: "genesis_plus_gx",
    segacd: "genesis_plus_gx", sega32x: "picodrive", saturn: "yabause",
    psx: "pcsx_rearmed", psp: "ppsspp", pce: "mednafen_pce", pcfx: "mednafen_pcfx",
    ngp: "mednafen_ngp", ws: "mednafen_wswan", lynx: "handy", jaguar: "virtualjaguar",
    a2600: "stella2014", a5200: "a5200", a7800: "prosystem", coleco: "gearcoleco",
    "3do": "opera", arcade: "fbneo", mame: "mame2003_plus",
    amiga: "puae", c64: "vice_x64sc", vic20: "vice_xvic"
  };

  /* What the on-screen pad shows, which is not the whole machine: fourteen
     keys on a phone are fourteen you cannot hit. `pad` is the subset, in the
     order it is drawn, and `padCross` says whether the thumb cross is the
     machine's D-pad or its analogue stick. Everything left off is still on
     the keyboard and the gamepad, and still remappable. */
  function padOf(sys) {
    return { cross: sys.padCross === "stick" ? [19, 18, 17, 16] : [4, 5, 6, 7],
             stick: sys.padCross === "stick",
             buttons: (sys.pad || sys.buttons).slice(0, 8) };
  }

  var BY_ID = {};
  for (var i = 0; i < SYSTEMS.length; i++) { BY_ID[SYSTEMS[i].id] = SYSTEMS[i]; }

  /* Extension to system. Built from the table, so a system that gains a
     format gains it here too. The ambiguous ones are deliberately absent
     and go through the header sniff below. */
  var BY_EXT = {};
  SYSTEMS.forEach(function (s) {
    s.ext.forEach(function (e) { if (!BY_EXT[e]) { BY_EXT[e] = s.id; } });
  });

  /* What a disc might be. The order matters only for the wording of the
     question; the sniff decides where it can. */
  var DISC_EXT = { cue: 1, iso: 1, chd: 1, ccd: 1, toc: 1, m3u: 1, img: 1, mds: 1, gdi: 1, pbp: 1 };
  var ARCHIVE_EXT = { zip: 1, "7z": 1, rar: 1 };
  var BIOS_EXT = { bin: 1, rom: 1, bios: 1, pce: 1, zip: 1, a500: 1 };

  /* Extensions the extension does not settle. A .prg is a Commodore
     program and which Commodore is in its first two bytes: the load address
     BASIC starts at, $0801 on a C64 and $1001 on an unexpanded VIC-20
     ($1201 with 8K on, $0401 with 3K). Those last three are the Plus/4 and
     the PET as well, and neither of those ships here, so a VIC-20 is the
     right answer for all of them. Sending a VIC-20 program to the C64 core
     is the failure this exists to stop: it loads, RUN returns READY, and
     nothing at all happens, which looks like the page not working. */
  var SNIFF_EXT = { prg: 1, p00: 1 };
  function loadAddress(u) {
    var addr = u[0] | (u[1] << 8);
    if (addr === 0x0801) { return { id: "c64", addr: addr }; }
    if (addr === 0x1001 || addr === 0x1201 || addr === 0x0401) { return { id: "vic20", addr: addr }; }
    return { id: null, addr: addr };
  }

  function ext(name) {
    var m = /\.([^.]+)$/.exec(name || "");
    return m ? m[1].toLowerCase() : "";
  }
  /* The shelf's name for a file: the extension off and the underscores out.
     Only ever a label. What the emulator is given is the file's own name,
     untouched, because an arcade core finds its board by the name of the
     romset and sf2_ce.zip is not "sf2 ce". */
  function stem(name) {
    return (name || "").replace(/\.[^.]+$/, "").replace(/[_.]+/g, " ").trim();
  }

  /* ---- reading a zip's list of names ----
     Only the central directory, and only the names: the page needs to know
     what machine a zip is for, not what is in the files. EmulatorJS unpacks
     it later with its own extractor.

     Two slices, never the whole file. A PlayStation game in a zip is half a
     gigabyte and reading it into memory to find out it says PLAYSTATION
     would be the page eating somebody's phone. The end of central directory
     record is in the last 64 KB by definition, and it says where the
     directory itself starts and how long it is, so that is the second
     slice. */
  function zipNames(file) {
    var tailAt = Math.max(0, file.size - 66000);
    return file.slice(tailAt).arrayBuffer().then(function (b) {
      var u = new Uint8Array(b);
      var dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
      var end = -1;
      for (var p = u.length - 22; p >= 0; p--) {
        if (dv.getUint32(p, true) === 0x06054b50) { end = p; break; }
      }
      if (end < 0) { return null; }
      var count = dv.getUint16(end + 10, true);
      var size = dv.getUint32(end + 12, true);
      var at = dv.getUint32(end + 16, true);
      if (count === 0xffff || at === 0xffffffff) { return null; }   /* zip64 */
      return file.slice(at, at + size).arrayBuffer().then(function (cb) {
        var c = new Uint8Array(cb);
        var cd = new DataView(c.buffer, c.byteOffset, c.byteLength);
        var names = [], off = 0;
        for (var n = 0; n < count && off + 46 <= c.length; n++) {
          if (cd.getUint32(off, true) !== 0x02014b50) { break; }
          var len = cd.getUint16(off + 28, true);
          var extra = cd.getUint16(off + 30, true);
          var cmt = cd.getUint16(off + 32, true);
          var name = "";
          for (var k = 0; k < len; k++) { name += String.fromCharCode(c[off + 46 + k]); }
          names.push(name);
          off += 46 + len + extra + cmt;
        }
        return names;
      });
    });
  }

  function ascii(u, at, len) {
    var s = "";
    for (var i = 0; i < len; i++) { s += String.fromCharCode(u[at + i]); }
    return s;
  }

  /* ---- the header sniff ----
     For .bin, .rom, .iso and friends the extension says nothing, so the
     machine has to be read out of the file. Every test here is a magic the
     format's own documentation gives, at the offset it gives, and anything
     that does not match falls through to the question rather than to a
     guess: booting a Mega Drive core on a PlayStation disc wastes eight
     megabytes of somebody's data allowance and tells them nothing. */
  function sniff(u) {
    if (u.length > 16 && ascii(u, 0, 4) === "NES\x1a") { return "nes"; }
    if (u.length > 4 && ascii(u, 0, 4) === "FDS\x1a") { return "nes"; }
    if (u.length > 8 && ascii(u, 0, 4) === "LYNX") { return "lynx"; }
    if (u.length > 8 && ascii(u, 1, 9) === "ATARI7800") { return "a7800"; }
    if (u.length > 0x110 && ascii(u, 0x100, 4) === "SEGA") {
      var tag = ascii(u, 0x100, 16);
      if (/32X/.test(tag)) { return "sega32x"; }
      if (/SEGACD|MEGA CD/i.test(tag)) { return "segacd"; }
      if (/SATURN/i.test(tag)) { return "saturn"; }
      return "md";
    }
    if (u.length > 0x8010 && (ascii(u, 0, 16) === "SEGADISCSYSTEM  " || ascii(u, 0x10, 16) === "SEGADISCSYSTEM  ")) { return "segacd"; }
    if (u.length > 0x20 && (ascii(u, 0, 15) === "SEGA SEGASATURN" || ascii(u, 0x10, 15) === "SEGA SEGASATURN")) { return "saturn"; }
    if (u.length > 0x8000 && ascii(u, 8, 6) === "CD-ROM" && u[0] === 1) { return "3do"; }
    /* Master System and Game Gear carry TMR SEGA near the end of the first
       bank; the three offsets are the three the format allows. */
    var tmr = [0x7ff0, 0x3ff0, 0x1ff0];
    for (var t = 0; t < tmr.length; t++) {
      if (u.length > tmr[t] + 8 && ascii(u, tmr[t], 8) === "TMR SEGA") { return "sms"; }
    }
    /* N64 in its three byte orders */
    if (u.length > 4) {
      var w = (u[0] << 24 | u[1] << 16 | u[2] << 8 | u[3]) >>> 0;
      if (w === 0x80371240 || w === 0x37804012 || w === 0x40123780) { return "n64"; }
    }
    /* the Nintendo logo both handhelds boot on, checked by its first bytes */
    if (u.length > 0x134 && u[0x104] === 0xce && u[0x105] === 0xed && u[0x106] === 0x66) { return "gb"; }
    if (u.length > 0xa0 && u[4] === 0x24 && u[5] === 0xff && u[6] === 0xae && u[7] === 0x51) { return "gba"; }
    /* a data track: the ISO9660 primary volume descriptor, at 0x8000 in a
       2048 byte image and 0x9319 in a 2352 byte one */
    var pvd = [0x8000, 0x9319, 0x9320];
    for (var v = 0; v < pvd.length; v++) {
      if (u.length < pvd[v] + 0x400) { continue; }
      if (ascii(u, pvd[v] + 1, 5) !== "CD001") { continue; }
      var sys = ascii(u, pvd[v] + 8, 32);
      if (/PLAYSTATION/i.test(sys)) { return "psx"; }
      if (/PSP GAME/i.test(sys)) { return "psp"; }
      if (/SEGA SEGASATURN/i.test(sys)) { return "saturn"; }
    }
    /* a PlayStation disc says so in its licence sector whatever the volume
       descriptor claims */
    if (u.length > 0x9400) {
      var lic = ascii(u, 0x9300, 0x100);
      if (/Sony Computer Entertainment/i.test(lic)) { return "psx"; }
    }
    return null;
  }

  /* Reads the first 64 KB and, for a disc, a window round the volume
     descriptor: enough for every test above without pulling a 700 MB image
     into memory. */
  function head(file) {
    var want = Math.min(file.size, 0x9800);
    return file.slice(0, want).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  /* ---- what did they just drop ----
     Returns { system, files, name, why } when it is sure, or
     { candidates: [...], files, name } when it is not. Never a guess. */
  function identify(files) {
    files = Array.prototype.slice.call(files);
    var roms = files.filter(function (f) { return !/^\./.test(f.name); });
    if (!roms.length) { return Promise.resolve(null); }

    /* a cue and its bins, or a multi-disc set: the cue is the one to open */
    var cue = roms.filter(function (f) { return /\.(cue|m3u|ccd|toc|gdi)$/i.test(f.name); });
    var main = cue.length ? cue[0] : roms[0];
    if (roms.length > 1 && !cue.length) {
      var byExt = roms.filter(function (f) { return BY_EXT[ext(f.name)]; });
      if (byExt.length) { main = byExt[0]; }
    }

    var e = ext(main.name);
    var name = stem(main.name);

    /* an archive: read the names inside and decide from those */
    if (ARCHIVE_EXT[e]) {
      if (e !== "zip") {
        /* nothing here can read 7z or rar without pulling in a decompressor
           the page would otherwise never need, so it asks */
        return Promise.resolve({ candidates: SYSTEMS.slice(), files: roms, name: name, main: main });
      }
      return zipNames(main).then(function (found) {
        var names = found || [];
        var hits = {};
        names.forEach(function (n) {
          var id = BY_EXT[ext(n)];
          if (id) { hits[id] = (hits[id] || 0) + 1; }
        });
        var ids = Object.keys(hits);
        if (ids.length === 1) {
          return { system: ids[0], files: roms, name: stem(names.filter(function (n) { return BY_EXT[ext(n)] === ids[0]; })[0]) || name, main: main, why: "the zip holds a ." + ext(names.filter(function (n) { return BY_EXT[ext(n)] === ids[0]; })[0]) + " file" };
        }
        /* a zip of loose ROM-less files is what an arcade set looks like:
           an arcade romset is a bag of numbered chips with no extension
           anybody recognises */
        if (!ids.length && names.length > 2) {
          /* MAME first: it has by far the wider set of boards, and
             FinalBurn Neo is the better answer only for the ones it
             specialises in, which are the ones somebody already knows they
             have. */
          return { candidates: [BY_ID.mame, BY_ID.arcade], files: roms, name: name, main: main,
                   why: "a zip of parts with no ROM extension in it is usually an arcade board." };
        }
        return { candidates: ids.length ? ids.map(byId) : SYSTEMS.slice(), files: roms, name: name, main: main };
      });
    }

    if (SNIFF_EXT[e]) {
      return head(main).then(function (u) {
        var got = loadAddress(u);
        var hex = "$" + ("000" + got.addr.toString(16)).slice(-4);
        if (got.id) {
          return { system: got.id, files: roms, name: name, main: main,
                   why: "it loads at " + hex + ", which is where that machine's BASIC starts" };
        }
        return { candidates: [BY_ID.c64, BY_ID.vic20], files: roms, name: name, main: main,
                 why: "it loads at " + hex + ", which is neither machine's BASIC start." };
      });
    }

    if (BY_EXT[e]) {
      return Promise.resolve({ system: BY_EXT[e], files: roms, name: name, main: main, why: "the ." + e + " extension" });
    }

    if (DISC_EXT[e] || e === "bin" || e === "rom" || e === "" ) {
      /* a cue is text and names its own track files, so the sniff runs on
         the track rather than on the cue */
      var target = main;
      if (/\.(cue|m3u)$/i.test(main.name) && roms.length > 1) {
        var bins = roms.filter(function (f) { return /\.(bin|img|iso)$/i.test(f.name); });
        if (bins.length) { target = bins[0]; }
      }
      return head(target).then(function (u) {
        var id = sniff(u);
        if (id) { return { system: id, files: roms, name: name, main: main, why: "what the file's own header says" }; }
        var discs = SYSTEMS.filter(function (s) { return s.disc; });
        return { candidates: DISC_EXT[e] ? discs : SYSTEMS.slice(), files: roms, name: name, main: main };
      });
    }

    return head(main).then(function (u) {
      var id = sniff(u);
      if (id) { return { system: id, files: roms, name: name, main: main, why: "what the file's own header says" }; }
      return { candidates: SYSTEMS.slice(), files: roms, name: name, main: main };
    });
  }

  function byId(id) { return BY_ID[id]; }

  /* ---- the library ----
     One IndexedDB. The ROM itself is a Blob in `roms`, kept apart from the
     shelf entry so listing the shelf does not read a hundred megabytes off
     disk. Battery saves and states are keyed by the game they belong to and
     are deleted with it: removing a game removes it. */
  var DBNAME = "sayer-console";
  var dbp = null;
  function open() {
    if (dbp) { return dbp; }
    dbp = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DBNAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains("games")) { db.createObjectStore("games", { keyPath: "id" }); }
        if (!db.objectStoreNames.contains("roms")) { db.createObjectStore("roms"); }
        if (!db.objectStoreNames.contains("bios")) { db.createObjectStore("bios"); }
        if (!db.objectStoreNames.contains("saves")) { db.createObjectStore("saves"); }
        if (!db.objectStoreNames.contains("states")) { db.createObjectStore("states", { keyPath: "key" }); }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbp;
  }

  function tx(store, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(store, mode);
        var out = fn(t.objectStore(store), t);
        /* A read hands back an IDBRequest and the answer is its .result, which
           is undefined for a key that is not there. Reading "no result" as
           "not a request" put the request object itself on the shelf and the
           next write refused to clone it. */
        var isReq = out && typeof out === "object" && "readyState" in out;
        /* A failed transaction's own .error is often null, and rejecting
           with null gives the page "null is not an object" instead of
           anything a person could act on. Whatever went wrong, the store and
           the mode are known here, so they go in the message. */
        var died = function (what) {
          return function () {
            var why = (t.error && t.error.message) || (t.error && t.error.name) || "no reason given";
            reject(new Error("The library " + what + " on " + store + " (" + mode + "): " + why));
          };
        };
        t.oncomplete = function () { resolve(isReq ? out.result : out); };
        t.onerror = died("failed");
        t.onabort = died("was cut off");
      });
    });
  }

  /* ---- blobs, and the browsers that will not keep one ----
     A Blob in IndexedDB is the efficient way to hold a 700 MB disc: the
     browser keeps it on disk and the page never has to have it all in
     memory at once. Not every browser will, though. Playwright's WebKit
     refuses the write with a transaction error that carries no reason, and
     a page that only works where Blobs are kept is a page that fails on
     somebody's browser with nothing on screen to say why. So the Blob is
     tried first and the bytes are the fallback, and everything that reads
     back copes with either. Everything small is stored as bytes from the
     start, because the saving is not worth the second path. */
  function asBytes(v) {
    if (!v) { return Promise.resolve(null); }
    if (v instanceof Uint8Array) { return Promise.resolve(v); }
    if (v instanceof ArrayBuffer) { return Promise.resolve(new Uint8Array(v)); }
    return v.arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  function asBlob(v, type) {
    if (!v) { return null; }
    if (v instanceof Blob) { return v; }
    return new Blob([v], type ? { type: type } : undefined);
  }

  var store = {
    games: function () {
      return tx("games", "readonly", function (s) { return s.getAll(); }).then(function (list) {
        return (list || []).sort(function (a, b) { return (b.played || 0) - (a.played || 0); });
      });
    },
    game: function (id) { return tx("games", "readonly", function (s) { return s.get(id); }); },
    put: function (game) { return tx("games", "readwrite", function (s) { s.put(game); }); },
    rom: function (id) { return tx("roms", "readonly", function (s) { return s.get(id); }); },
    putRom: function (id, blob) {
      return tx("roms", "readwrite", function (s) { s.put(blob, id); })
        .catch(function () {
          return asBytes(blob).then(function (u) {
            return tx("roms", "readwrite", function (s) { s.put(u, id); });
          });
        });
    },
    bios: function (systemId) { return tx("bios", "readonly", function (s) { return s.get(systemId); }); },
    putBios: function (systemId, blob) {
      return asBytes(blob).then(function (u) {
        return tx("bios", "readwrite", function (s) { s.put(u, systemId); });
      });
    },
    save: function (id) { return tx("saves", "readonly", function (s) { return s.get(id); }); },
    putSave: function (id, u8) {
      return asBytes(u8).then(function (u) {
        return tx("saves", "readwrite", function (s) { s.put(u, id); });
      });
    },
    states: function (id) {
      return tx("states", "readonly", function (s) { return s.getAll(); }).then(function (list) {
        return (list || []).filter(function (x) { return x.game === id; })
          .sort(function (a, b) { return a.slot - b.slot; });
      });
    },
    putState: function (rec) { return tx("states", "readwrite", function (s) { s.put(rec); }); },
    dropState: function (key) { return tx("states", "readwrite", function (s) { s.delete(key); }); },
    /* removing a game removes everything that belonged to it, or the next
       game to land on the same id inherits somebody else's save */
    remove: function (id) {
      return store.states(id).then(function (list) {
        return Promise.all(list.map(function (x) { return store.dropState(x.key); }));
      }).then(function () {
        return Promise.all([
          tx("games", "readwrite", function (s) { s.delete(id); }),
          tx("roms", "readwrite", function (s) { s.delete(id); }),
          tx("saves", "readwrite", function (s) { s.delete(id); })
        ]);
      });
    }
  };

  /* An id that is the same file every time and different for different
     files: the size, the name and a cheap rolling hash of the first and
     last 64 KB. Dropping the same cartridge twice re-opens the one on the
     shelf rather than shelving it again. */
  function fingerprint(file) {
    var take = Math.min(file.size, 65536);
    return Promise.all([
      file.slice(0, take).arrayBuffer(),
      file.slice(Math.max(0, file.size - take)).arrayBuffer()
    ]).then(function (parts) {
      var h1 = 0x811c9dc5, h2 = 0x01000193;
      parts.forEach(function (b) {
        var u = new Uint8Array(b);
        for (var i = 0; i < u.length; i++) {
          h1 = (h1 ^ u[i]) >>> 0;
          h1 = (h1 * 16777619) >>> 0;
          h2 = (h2 + u[i] * (i + 1)) >>> 0;
        }
      });
      return file.size.toString(36) + "-" + h1.toString(36) + h2.toString(36);
    });
  }

  /* ---- more than one file ----
     A disc is a cue and its tracks, or a set of them, and the emulator takes
     one file. So the drop is packed into a zip here and handed over as that:
     EmulatorJS unpacks it with its own extractor and writes a cue if the set
     has none. Stored, not deflated, because the files are already the size
     they are and the browser would spend a second of somebody's time on a
     saving of nothing. */
  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) { c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u) {
    var c = 0xffffffff;
    for (var i = 0; i < u.length; i++) { c = CRC[(c ^ u[i]) & 0xff] ^ (c >>> 8); }
    return (c ^ 0xffffffff) >>> 0;
  }

  function zipStore(files) {
    return Promise.all(files.map(function (f) {
      return f.arrayBuffer().then(function (b) { return { name: f.name, data: new Uint8Array(b) }; });
    })).then(function (entries) {
      var parts = [], central = [], offset = 0;
      entries.forEach(function (e) {
        var name = new TextEncoder().encode(e.name);
        var crc = crc32(e.data);
        var local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(4, 20, true);
        local.setUint16(8, 0, true);
        local.setUint32(14, crc, true);
        local.setUint32(18, e.data.length, true);
        local.setUint32(22, e.data.length, true);
        local.setUint16(26, name.length, true);
        parts.push(new Uint8Array(local.buffer), name, e.data);
        var cd = new DataView(new ArrayBuffer(46));
        cd.setUint32(0, 0x02014b50, true);
        cd.setUint16(4, 20, true);
        cd.setUint16(6, 20, true);
        cd.setUint16(10, 0, true);
        cd.setUint32(16, crc, true);
        cd.setUint32(20, e.data.length, true);
        cd.setUint32(24, e.data.length, true);
        cd.setUint16(28, name.length, true);
        cd.setUint32(42, offset, true);
        central.push(new Uint8Array(cd.buffer), name);
        offset += 30 + name.length + e.data.length;
      });
      var cdSize = central.reduce(function (n, b) { return n + b.length; }, 0);
      var eocd = new DataView(new ArrayBuffer(22));
      eocd.setUint32(0, 0x06054b50, true);
      eocd.setUint16(8, entries.length, true);
      eocd.setUint16(10, entries.length, true);
      eocd.setUint32(12, cdSize, true);
      eocd.setUint32(16, offset, true);
      return new Blob(parts.concat(central).concat([new Uint8Array(eocd.buffer)]), { type: "application/zip" });
    });
  }

  /* ---- the emulator ----
     One script for the page, then one EmulatorJS per game. Swapping games
     tells the old one to exit, which makes it write its battery save out,
     stops its gamepad poll and lets the module abort. */
  var loading = null;
  function loadScript() {
    if (loading) { return loading; }
    loading = new Promise(function (resolve, reject) {
      if (window.EmulatorJS) { return resolve(); }
      var css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = DATA + "emulator.min.css";
      document.head.appendChild(css);
      var s = document.createElement("script");
      s.src = DATA + "emulator.min.js";
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("The emulator did not download.")); };
      document.head.appendChild(s);
    });
    return loading;
  }

  function bytes(blob) { return asBytes(blob); }

  /* boot({ host, system, rom, bios, name, id, controls, threads, onReady,
            onProgress, onError })
     `host` is a selector for the element EmulatorJS empties and fills.
     Resolves with the session once the core is running. */
  /* EmulatorJS builds its settings menu inside the same try that starts the
     game, and that menu asks MediaRecorder which video formats it supports
     without checking that MediaRecorder is there. In a browser that has no
     screen recording the question throws and the game never starts: measured
     in Playwright's WebKit, where the core loaded, the canvas came up at
     480 by 432 and then "Failed to start game". iOS Safari has had
     MediaRecorder since 14.5 so a current iPhone is not affected, but an
     older one and several other browsers are.

     The page offers no screen recording, so a stub that says it supports
     nothing is the whole of what is needed, and it is only ever defined
     where the browser has nothing of its own. */
  function shimRecorder() {
    if (window.MediaRecorder) { return; }
    window.MediaRecorder = function () { throw new Error("This browser cannot record video."); };
    window.MediaRecorder.isTypeSupported = function () { return false; };
    window.MediaRecorder.sayerStub = true;
  }

  function boot(o) {
    var sys = BY_ID[o.system];
    if (!sys) { return Promise.reject(new Error("No such machine: " + o.system)); }
    var wantThreads = !!sys.threads;
    if (wantThreads && !window.crossOriginIsolated) {
      return Promise.reject(new Error(sys.name + " needs threads, which this browser has not granted to the page."));
    }
    shimRecorder();
    return loadScript().then(function () {
      return Promise.all([bytes(o.rom), o.bios ? bytes(o.bios) : null]);
    }).then(function (parts) {
      return new Promise(function (resolve, reject) {
        var config = {
          gameUrl: parts[0],
          dataPath: DATA,
          system: sys.core,
          biosUrl: parts[1] || "",
          gameName: o.name || sys.name,
          gameId: o.id,
          startOnLoad: true,
          noAutoFocus: false,
          hideSettings: true,
          threads: wantThreads,
          volume: 0.5,
          /* their bar and their right-click menu are both off; console-ui.js
             is the only interface on this page */
          buttonOpts: { rightClick: false },
          capture: { photo: { source: "canvas", format: "png", upscale: 1 } }
        };
        if (o.controls) { config.defaultControllers = o.controls; }

        var emu;
        try { emu = new window.EmulatorJS(o.host, config); }
        catch (e) { return reject(e); }

        /* ---- one core per machine, and it is the one that shipped ----
           EmulatorJS keeps several cores per system and takes the first,
           which is not always the one worth shipping: a Master System
           defaults to smsplus rather than the Genesis Plus GX already here
           for the Mega Drive, and a Nintendo 64 on an iPhone is quietly
           swapped to parallel_n64. Either way it asks for a file that is not
           in /cores/, gets a 404, and falls back to fetching the core from
           emulatorjs.org, which is the one thing this page promises never to
           do. Measured: the Master System ran at 60fps in the first test run
           and every byte of its core came from that CDN.

           So the table is replaced with ours, one core per machine, which
           also means a stale core name in their settings store cannot be
           chosen because it is no longer in the list. */
        var mine = {};
        mine[sys.core] = [CORE_FOR[sys.id]];
        var theirs = emu.getCores.bind(emu);
        emu.getCores = function () {
          var all = theirs();
          for (var k in mine) { all[k] = mine[k]; }
          return all;
        };

        /* And the promise made structural rather than left to luck: nothing
           on this page is fetched from another origin, so anything that
           tries gets the same answer as a file that is not there. */
        var download = emu.downloadFile.bind(emu);
        emu.downloadFile = function (url) {
          if (typeof url === "string" && /^[a-z]+:\/\//i.test(url) &&
              url.indexOf(location.origin + "/") !== 0) {
            console.warn("console: refused an off-site fetch of " + url);
            return Promise.resolve(-1);
          }
          return download.apply(null, arguments);
        };

        /* Rewind costs memory on every frame, so it is asked for only where
           the machine's state is small enough to be worth it. It is set on
           the instance rather than through EmulatorJS's defaultOptions,
           which are only consulted when its own settings store is empty:
           after the first play of a game that store exists, the lookup stops
           there, and rewind would quietly turn itself off on the second
           visit. The game manager reads this when it writes retroarch.cfg,
           which has not happened yet. */
        emu.rewindEnabled = !!sys.rewind;

        /* ---- who decides the shape of the picture ----
           RetroArch scales the core's frame to fit the canvas at whatever
           aspect its own setting says, and letterboxes the rest. Left alone
           it means the page cannot scale by whole pixels: measured on a C64
           at a canvas of 768 by 672, the picture came out 768 by 581,
           because the core asks for 1.32 and the canvas was 1.14.

           Aspect ratio index 24 is FULL: fill the viewport, no bars. With
           that set, the canvas is the picture, the page decides its shape,
           and both of the scaling modes it offers are exact. The config is
           written by the game manager and read by RetroArch's main, and
           saveDatabaseLoaded fires between the two, which is the only moment
           this can be done from outside. */
        emu.on("saveDatabaseLoaded", function (FS) {
          try {
            var path = "/home/web_user/.config/retroarch/retroarch.cfg";
            var cfg = new TextDecoder().decode(FS.readFile(path));
            FS.writeFile(path, cfg + 'aspect_ratio_index = "24"\n');
          } catch (e) { /* the core will letterbox; nothing else breaks */ }

          /* And the canvas is put in the page before the core's main runs.
             EmulatorJS appends it afterwards, so while main is running the
             canvas is still detached and has no size on screen. Most cores
             do not look; MAME 2003 Plus does, prints
             "Setting real canvas size: 0 x 0" and aborts, which is the whole
             of the arcade not starting. A size in front of it is all it
             wants; fit() replaces the numbers a moment later. */
          try {
            emu.game.appendChild(emu.canvas);
            emu.canvas.width = sys.w;
            emu.canvas.height = sys.h;
            emu.canvas.style.width = sys.w + "px";
            emu.canvas.style.height = sys.h + "px";
          } catch (e) {}
        });

        var done = false;
        emu.on("start", function () {
          if (done) { return; }
          done = true;
          resolve(session(emu, sys));
        });
        emu.on("exit", function () {
          if (!done) { done = true; reject(new Error("The core stopped before it started.")); }
        });
        if (typeof o.onProgress === "function") {
          /* their loading text is the only honest progress signal the core
             download gives, so the page reads it rather than inventing one */
          var poll = setInterval(function () {
            if (done) { return clearInterval(poll); }
            if (emu.textElem) { o.onProgress(emu.textElem.innerText || ""); }
          }, 120);
        }
      });
    });
  }

  /* Everything the page is allowed to do to a running machine. Nothing here
     reaches into EmulatorJS's interface, only into the core. */
  function session(emu, sys) {
    var gm = emu.gameManager;
    var paused = false, ff = false, rewinding = false;
    var lastFrame = gm.getFrameNum ? gm.getFrameNum() : 0;
    var lastAt = performance.now();

    var api = {
      emu: emu,
      system: sys,
      canvas: emu.canvas,
      pause: function () { if (!paused) { paused = true; gm.toggleMainLoop(0); } },
      resume: function () { if (paused) { paused = false; gm.toggleMainLoop(1); } },
      paused: function () { return paused; },
      restart: function () { gm.restart(); },
      fastForward: function (on) {
        ff = !!on;
        gm.setFastForwardRatio(3);
        gm.toggleFastForward(ff ? 1 : 0);
        emu.isFastForward = ff;
      },
      fastForwarding: function () { return ff; },
      canRewind: function () { return !!sys.rewind && !!emu.rewindEnabled; },
      /* Index 28 is rewind on a libretro pad, and going through the pad is
         the only way in: the game manager wraps fast forward and slow motion
         as methods of its own but not rewind, so gm.toggleRewind does not
         exist. simulateInput checks rewindEnabled on the way through. */
      rewind: function (on) {
        if (!api.canRewind()) { return; }
        rewinding = !!on;
        gm.simulateInput(0, 28, rewinding ? 1 : 0);
      },
      press: function (index, down) { gm.simulateInput(0, index, down ? 1 : 0); },
      supportsStates: function () { try { return gm.supportsStates(); } catch (e) { return false; } },
      state: function () { return gm.getState(); },
      loadState: function (u8) { gm.loadState(u8); },
      battery: function () { try { return gm.getSaveFile(); } catch (e) { return null; } },
      /* Writing the battery in has to go through the core's own path or the
         core never reads it: the file goes where the core expects and the
         core is then told to pick its saves up again. */
      putBattery: function (u8) {
        try {
          var path = gm.getSaveFilePath();
          if (!path) { return false; }
          gm.writeFile(path, u8);
          gm.loadSaveFiles();
          return true;
        } catch (e) { return false; }
      },
      shot: function () { return gm.screenshot(); },
      /* The picture the core is actually producing this frame, which is
         neither the machine's nominal resolution nor the canvas: an SNES in
         hi-res mode is 512 wide, a PlayStation changes size between its
         menus and play, and the canvas is only the window RetroArch has
         been given to draw that into. */
      size: function () {
        var w = 0, h = 0;
        try { w = gm.getVideoDimensions("width"); h = gm.getVideoDimensions("height"); } catch (e) {}
        return { w: w || sys.w, h: h || sys.h };
      },
      aspect: function () {
        var a = 0;
        try { a = gm.getVideoDimensions("aspect"); } catch (e) {}
        return a || sys.dar;
      },
      fps: function () {
        var f = 0;
        try { f = gm.getFrameNum(); } catch (e) { return 0; }
        var now = performance.now();
        var dt = now - lastAt;
        if (dt < 250) { return null; }
        var rate = (f - lastFrame) * 1000 / dt;
        lastFrame = f; lastAt = now;
        return rate;
      },
      mute: function (on) { emu.setVolume(on ? 0 : 0.5); },
      stop: function () {
        try { emu.callEvent("exit"); } catch (e) {}
        try { if (emu.gamepad && emu.gamepad.terminate) { emu.gamepad.terminate(); } } catch (e) {}
        emu.started = false;
      }
    };
    return api;
  }

  return {
    systems: SYSTEMS, byId: byId, padOf: padOf, identify: identify, ext: ext, stem: stem,
    store: store, fingerprint: fingerprint, zipStore: zipStore,
    asBytes: asBytes, asBlob: asBlob,
    boot: boot, dataPath: DATA
  };
})();
