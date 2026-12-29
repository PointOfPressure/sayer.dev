#!/usr/bin/env node
/* Fetches the jukebox's music and pins it.

   Every game that carries the jukebox plays from the same array of tracks,
   grouped by genre, and this file is that array. Each entry names the track,
   who made it, the licence it is under, the page that says so, the file it
   was taken from and the credit line the licence asks for. Nothing is
   embedded in a game and nothing is fetched from a third party at page load:
   the visitor gets the file from this site.

   Licences accepted: CC0, CC BY, and recordings marked public domain. The
   licence page of every source was read before it went in the table, and
   the incompetech pieces are listed by ISRC, which is the key the site's own
   catalogue (pieces.json) uses. CC BY-SA and anything non-commercial or
   no-derivatives are out: the site is not a derivative work, but a page
   should not have to argue that.

   Output goes to music/<genre>/<id>.mp3 at the repository root, with
   music/tracks.json beside it, which is what assets/js/jukebox.js reads. The
   same list is written to docs/jukebox.md. deploy.sh runs --check and
   mirrors music/ to dist/music/. music/ is not in git, for the same reason
   runtimes/ is not.

   A source that is already an mp3 and at most LIMIT bytes is kept as it
   came. Anything else (a bigger mp3, an ogg, a wav, a flac) is transcoded to
   a fixed setting and the hash of the output is what is pinned. incompetech
   serves 256 to 320 kbps, which would put thirty six tracks over 250 MB, and
   iOS does not play ogg, so most of the table goes through ffmpeg. The
   transcode is bit exact with no metadata, so a rerun on the same ffmpeg
   gives the same bytes; a different ffmpeg may not, and then --hashes
   prints the new table.

   Loudness is measured (EBU R128 integrated) and written into tracks.json.
   The chiptunes are mastered a good 10 dB hotter than a string quartet, and
   the player turns the loud ones down to meet the quiet ones rather than
   re-encoding anything.

     tools/fetch-music.mjs            fetch, verify, transcode, write music/
     tools/fetch-music.mjs --check    verify music/ against the pins, no network
     tools/fetch-music.mjs --hashes   print the pin tables for pasting in

   The work directory keeps the downloads, so a second run does not fetch
   again. WORK=/some/dir overrides it. */
import { createHash } from "crypto";
import { execFileSync, spawnSync } from "child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, copyFileSync } from "fs";
import { join, dirname, basename, extname } from "path";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "music");
const DOC = join(ROOT, "docs/jukebox.md");
const WORK = process.env.WORK || "/tmp/music-fetch";
const LIMIT = 5 * 1024 * 1024;
const MODE = process.argv[2] || "";
const BITRATE = "128k";

/* ---------- sources ---------- */

const CC_BY_4 = { licence: "CC BY 4.0", licenceUrl: "https://creativecommons.org/licenses/by/4.0/" };
const CC0 = { licence: "CC0 1.0", licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/" };
const PD = { licence: "Public domain", licenceUrl: "https://creativecommons.org/publicdomain/mark/1.0/" };

/* Kevin MacLeod, incompetech.com. Every piece on the site is CC BY 4.0
   (faq.html and licenses/ both say so) and the credit format is his own,
   from the FAQ. The per-track page is keyed by ISRC; the file lives under
   mp3-royaltyfree/ by the filename pieces.json gives it. */
const KM_FILES = "https://incompetech.com/music/royalty-free/mp3-royaltyfree/";
const KM_PAGE = "https://incompetech.com/music/royalty-free/index.html?isrc=";
function km(genre, title, isrc, filename) {
  return {
    id: slug(title), genre, title, artist: "Kevin MacLeod", ...CC_BY_4,
    source: KM_PAGE + isrc,
    licencePage: "https://incompetech.com/music/royalty-free/faq.html",
    url: KM_FILES + encodeURIComponent(filename || title + ".mp3"),
    credit: `"${title}" Kevin MacLeod (incompetech.com). Licensed under Creative Commons: By Attribution 4.0. https://creativecommons.org/licenses/by/4.0/`
  };
}

/* Musopen's recordings on archive.org. The 2012 Kickstarter set
   (MusopenCollectionAsFlac) carries the Public Domain Mark; the Chopin set
   (musopen-chopin) is CC0. Both items say so in their metadata, which is
   where the licence is read from, not from a claim on a page. */
function musopen(genre, id, title, artist, item, path, lic) {
  return {
    id, genre, title, artist, ...lic,
    source: `https://archive.org/details/${item}`,
    licencePage: `https://archive.org/details/${item}`,
    url: `https://archive.org/download/${item}/${path}`,
    credit: `${title}. ${artist}. Musopen recording on archive.org, ${lic.licence.toLowerCase()}.`
  };
}

/* OpenGameArt. All CC0; each page was read for the licence and for the
   credit the author asked for, which is given even though CC0 does not
   require it. */
const OGA = "https://opengameart.org/";
function oga(genre, id, title, artist, page, file, extra) {
  return {
    id, genre, title, artist, ...CC0,
    source: OGA + "content/" + page,
    licencePage: OGA + "content/" + page,
    url: OGA + "sites/default/files/" + file,
    credit: `"${title}" by ${artist} (opengameart.org), CC0.`,
    ...extra
  };
}

const GENRES = [
  ["chill", "Chill and lofi"], ["jazz", "Jazz"], ["classical", "Classical"],
  ["ambient", "Ambient"], ["synthwave", "Synthwave"], ["orchestral", "Orchestral"],
  ["chiptune", "Chiptune"]
];

/* The tower defence has its own set, kept out of the jukebox on purpose: its
   music follows the run rather than the listener, and one player of the game
   said the fetched pop it used to carry was worse than no music at all. One
   composer for the whole set, no vocals, so a wave never sounds like a
   different game from the wave before it. Moods, not genres: calm between
   waves, wave while one is out, boss for the last wave of a world, and a
   sting each way at the end. */
const TD = [
  km("td", "Lightless Dawn", "USUAN1100655"),
  km("td", "I Can Feel it Coming", "USUAN1700085"),
  km("td", "Anguish", "USUAN1400047"),
  km("td", "Space Fighter Loop", "USUAN1100672"),
  km("td", "Mesmerizing Galaxy", "USUAN2300011", "Mesmerizing Galaxy Loop.mp3"),
  km("td", "Deep Haze", "USUAN1100886"),
  km("td", "The Descent", "USUAN1200094"),
  km("td", "Cyborg Ninja", "USUAN1600008"),
  km("td", "Volatile Reaction", "USUAN1400039"),
  km("td", "Killers", "USUAN1600024"),
  km("td", "Rynos Theme", "USUAN1600016"),
  km("td", "Heroic Age", "USUAN1100848"),
  km("td", "Ghost Processional", "USUAN1100219")
];
const TD_MOOD = {
  "lightless-dawn": "calm", "i-can-feel-it-coming": "calm", "anguish": "calm",
  "space-fighter-loop": "wave", "mesmerizing-galaxy": "wave", "deep-haze": "wave",
  "the-descent": "wave", "cyborg-ninja": "wave",
  "volatile-reaction": "boss", "killers": "boss", "rynos-theme": "boss",
  "heroic-age": "victory", "ghost-processional": "defeat"
};

/* Brine's own set, on the same footing as the tower defence's: a game with
   one place and one mood does not want a genre picker, it wants the mine.
   Two series carry most of it, Shadowlands and Ossuary, so the deep rooms
   sound like the same dark as the shallow ones and act three sounds like the
   same mine as act one. */
const BRINE = [
  km("brine", "The Dread", "USUAN1100048"),
  km("brine", "Blue Sizzle", "USUAN1100385"),
  km("brine", "Static Motion", "USUAN1200062"),
  km("brine", "Shadowlands 5 - Antechamber", "USUAN1700038"),
  km("brine", "Ossuary 1 - A Beginning", "USUAN1500043"),
  km("brine", "Bent and Broken", "USUAN1200087"),
  km("brine", "Shadowlands 1 - Horizon", "USUAN1700034"),
  km("brine", "Penumbra", "USUAN1200105"),
  km("brine", "SCP-x3x (I am Not OK)", "USUAN2000009", "SCP-x3x.mp3"),
  km("brine", "Shadowlands 6 - The Pit", "USUAN1700039"),
  km("brine", "Shadowlands 4 - Breath", "USUAN1700037"),
  km("brine", "Ossuary 6 - Air", "USUAN1500048"),
  km("brine", "Spacial Winds", "USUAN1100203", "Horror_Spacial Winds.mp3"),
  km("brine", "Digital Bark", "USUAN1100260"),
  km("brine", "Stay the Course", "USUAN1900018"),
  km("brine", "Distant Tension", "USUAN1100257"),
  km("brine", "Redletter", "USUAN1100714"),
  km("brine", "The Hive", "USUAN1100711"),
  km("brine", "SCP-x2x (Unseen Presence)", "USUAN2000008", "SCP-x2x.mp3"),
  km("brine", "Shadowlands 2 - Bridge", "USUAN1700035"),
  /* the catalogue calls this one "Long note One" and files it as "Long Note
     One.mp3". The file is the thing being fetched, so the file wins. */
  km("brine", "Long Note One", "USUAN1100418", "Long Note One.mp3"),
  km("brine", "It is Lost", "USUAN1100190"),
  km("brine", "Dark Times", "USUAN1100747"),
  km("brine", "SCP-x4x (Mind Leech)", "USUAN2000010", "SCP-x4x.mp3"),
  km("brine", "Man Down", "USUAN1700086"),
  km("brine", "Ossuary 3 - Words", "USUAN1500045")
];
/* Seven moods. lamp is the stair and the first minute, camp is the working
   surface, deep is the levels, danger is a descent going wrong, flood is act
   three, shift is the 1986 paperwork, end is a run finishing.

   The set is picked by ear now rather than by tag. The owner listened to the
   first thirty seconds of every piece and ruled on it, and what he rejects is
   consistent: anything magical, anything with a beat, anything that reads as
   action, and anything that sounds like an ending unless it is the ending.
   What he wants is a ticking clock, knocks and taps, a quiet start that
   rises, air and open space, a creature, and one tone that slowly changes.

   Thrown out on his word, with what he said:
     Air Prelude          "magical, not like a lamp". Gone from the pool too.
     Ossuary 2 - Turn     "picked up a bit, quick with a bit of beat, feels
                          more actiony". It was the one with a countable
                          tempo and it was the next to go anyway.
     Shadowlands 3 -      "too magical".
       Machine
     Shadowlands 7 -      "no".
       Codex
   And earlier, for lifting: Night Vigil, Crusade - Heavy Industry, Ossuary 4
   - Animate, Rising Tide, Ancient Rite, Ossuary 7 - Resolve.

   He approved two pieces on their first thirty seconds that do not stay that
   way, and camp is where the player spends the most time, so camp is where a
   piece gets heard to the end. Long Note Two is gone for it: one slow tone
   for four and a half minutes, then seventeen dB louder at 4:40, and by 7:00
   its energy above a kilohertz is twenty seven times what it was, which is
   the strings arriving over a drone that he threw the opening out for.
   Shadowlands 1 - Horizon stays. It finishes at its own loudest at 3:20 of
   3:40 and that is all it does wrong, which a busy mood can carry.

   Penumbra and SCP-x3x replace it, both measured over their whole length
   rather than their opening: Penumbra is the most strongly minor thing in
   the set and flat until a sixteen second tail, and SCP-x3x does not change
   character once in four and a half minutes. Neither is industrial, and that
   is the honest gap in camp now. Nothing in this catalogue at four minutes
   or over is both industrial and free of a beat: the search returns thirteen
   pieces and Bent and Broken is the only one of them already in. The texture
   that camp actually wants is the pump and the bench, and that comes from
   assets/js/brine-cues.js, not from another download.

   Ossuary 5 stays absent: it is the jukebox's, and a track cannot be in two
   sets without sounding like it wandered in from a different game. */
const BRINE_MOOD = {
  "the-dread": "lamp", "blue-sizzle": "lamp", "static-motion": "lamp",
  "shadowlands-5-antechamber": "camp", "ossuary-1-a-beginning": "camp",
  "bent-and-broken": "camp", "shadowlands-1-horizon": "camp",
  "penumbra": "camp", "scp-x3x-i-am-not-ok": "camp",
  "shadowlands-6-the-pit": "deep", "shadowlands-4-breath": "deep",
  "ossuary-6-air": "deep", "spacial-winds": "deep", "digital-bark": "deep",
  "stay-the-course": "danger", "distant-tension": "danger", "redletter": "danger",
  "scp-x2x-unseen-presence": "danger",
  /* the one he called the scariest on the list. Its energy above a kilohertz
     quadruples on the way through, which is something arriving, so it works
     the water as well as a bad descent. */
  "the-hive": ["danger", "flood"],
  "shadowlands-2-bridge": "flood", "long-note-one": "flood",
  "it-is-lost": "shift", "dark-times": "shift", "scp-x4x-mind-leech": "shift",
  "man-down": "end", "ossuary-3-words": "end"
};

/* There are two endings and they are the two halves of one choice, so there
   are two ending pieces and a player who reaches both hears the difference on
   purpose rather than by rotation. They were picked for being unlike each
   other and the measurements say they are: Ossuary 3 - Words is synths and
   percussion with no strings in it at all, sits at 339 Hz, and does not
   change character once in four minutes. Man Down is electric piano and low
   strings at 252 Hz and softens as it goes. One ticks, one grieves.

   "doors" is the colder ending, where he closed them, and it gets the piece
   that carries on exactly as it was, because that is what closing the doors
   buys: the mine, unchanged, still working. "under" is where he went in after
   them and lost more, and it gets the only warmth in the set.

   Lost Time went for this. It is low strings like Man Down but colder, which
   put it between the two and blurred the one contrast that matters. */
const BRINE_ENDING = { "ossuary-3-words": "doors", "man-down": "under" };
const BRINE_MOODS = ["lamp", "camp", "deep", "danger", "flood", "shift", "end"];
/* A piece can belong in more than one place: the same airless drone can be
   the lamp and the deep. BRINE_MOOD therefore takes a string or an array,
   .mood in the json stays the first of them so nothing that reads it has to
   change, and .moods carries all of them for anything that wants the truth. */
function moodsOf(id) {
  const m = BRINE_MOOD[id];
  return Array.isArray(m) ? m.slice() : [m || "lamp"];
}

/* The clicker's own set, on the same footing as the tower defence's and
   Brine's. An incremental is left running for an hour while somebody does
   something else in another tab, so what it wants is the opposite of what a
   game with waves wants: no arrival, no build, nothing that resolves, and
   nothing that turns up loud. Eight pieces between 69 and 130 bpm, all synths
   and all loops in feel, ordered so the set starts on the two with the most
   room in them and never gets more insistent than Klockworx.

   None of them is in the jukebox, the tower defence, Brine or the pool: a
   track in two sets sounds like it wandered in from a different game. Every
   one is Kevin MacLeod, CC BY 4.0, keyed by the ISRC his own catalogue uses,
   with the filename checked against pieces.json rather than assumed. */
const CLICKER = [
  km("clicker", "Limit 70", "USUAN1900042"),
  km("clicker", "Eternity", "USUAN1600031"),
  km("clicker", "Hypnothis", "USUAN1100634"),
  km("clicker", "Klockworx", "USUAN1100392"),
  km("clicker", "Itty Bitty 8 Bit", "USUAN1100764"),
  km("clicker", "Pamgaea", "USUAN1300036"),
  km("clicker", "Bleeping Demo", "USUAN2000021"),
  km("clicker", "Deliberate Thought", "USUAN1100261")
];
/* one line each, so the player can say what it is putting on */
const CLICKER_NOTE = {
  "limit-70": "Electric piano over a slow machine at 103 bpm. Five minutes and it never lifts.",
  "eternity": "Guitar, bass and kit at 100. The nearest thing here to lofi.",
  "hypnothis": "A choir pad and a pulse at 104, and it does the same thing for four and three quarter minutes.",
  "klockworx": "130 bpm of clockwork, which is what the machines are.",
  "itty-bitty-8-bit": "Plain chiptune at 108. Bright without being shrill.",
  "pamgaea": "94 bpm, synths only, the shortest thing in the set.",
  "bleeping-demo": "74 bpm. Bleeps with a lot of air around them.",
  "deliberate-thought": "69 bpm, synths and a choir. The one to leave on at two in the morning."
};

/* The audition pool. Not shipped music: thirty more pieces that could
   plausibly serve the mine, fetched so the owner can hear them against each
   other on /brine-music/ and say which belong. Everything the set has already
   rejected is in here too, so a cut can be heard rather than argued about.

   Same discipline as the rest of the file: every one is Kevin MacLeod, CC BY
   4.0, keyed by the ISRC its own catalogue uses, with the filename checked
   against pieces.json rather than assumed from the title. Two of them do not
   follow the title: Spacial Winds is filed under Horror_, and the SCP pieces
   are filed by their number without the parenthetical.

   When the owner has picked, the ones he keeps move up into BRINE and the
   rest of this array goes, and music/pool/ goes with it. */
const POOL = [
  km("pool", "Decay", "USUAN1100512"),
  km("pool", "Vanishing", "USUAN1600050"),
  km("pool", "Heart of the Beast", "USUAN1100209"),
  km("pool", "Ice Demon", "USUAN1200061"),
  km("pool", "Symmetry", "USUAN1900006"),
  km("pool", "Controlled Chaos - no percussion", "USUAN1200060"),
  km("pool", "Thunder Dreams", "USUAN1200063"),
  km("pool", "Unseen Horrors", "USUAN1400043"),
  km("pool", "Gagool", "USUAN1100443"),
  km("pool", "Fire Prelude", "USUAN1100228"),
  km("pool", "Metaphysik", "USUAN1400056"),
  km("pool", "Spider Eyes", "USUAN1100526"),
  km("pool", "Cryptic Sorrow", "USUAN1100276"),
  km("pool", "Long Note Three", "USUAN1100424"),
  /* fetched for the shift and measured out of it, kept so the rejection is
     audible rather than just asserted */
  km("pool", "Seven March", "USUAN1100379"),
  km("pool", "Unnatural Situation", "USUAN1100464"),
  km("pool", "Echoes of Time v2", "USUAN1300030"),
  /* everything the set has thrown out, so a cut can be heard */
  km("pool", "Long Note Two", "USUAN1100420"),
  km("pool", "Lost Time", "USUAN1500032"),
  km("pool", "Ossuary 2 - Turn", "USUAN1500044"),
  km("pool", "Shadowlands 3 - Machine", "USUAN1700036"),
  km("pool", "Shadowlands 7 - Codex", "USUAN1700040"),
  km("pool", "Night Vigil", "USUAN1900047"),
  km("pool", "Crusade - Heavy Industry", "USUAN1800022"),
  km("pool", "Ossuary 4 - Animate", "USUAN1500046"),
  km("pool", "Rising Tide", "USUAN1900010"),
  km("pool", "Ancient Rite", "USUAN1900048"),
  km("pool", "Ossuary 7 - Resolve", "USUAN1500049")
];

/* One line per piece saying what it actually does, which is not the same
   thing as what the catalogue tags it. Written after listening to the shape
   of the file rather than reading its page: where the loudest part sits, how
   far the opening is below the average, whether the top end arrives late,
   and whether the thing fits a major triad. A piece that swells, brightens
   or resolves is named for it here, because that is what has been getting
   through the tag filter. */
const NOTE = {
  "the-dread":
    "112 Hz on average, lower than anything else here by half, and the top end falls away as it goes. Rock with a room inside it.",
  "blue-sizzle":
    "Almost no energy above a kilohertz at all. Flat, low, and it goes nowhere.",
  "static-motion":
    "Three minutes flat with nothing above the middle. Holds a room without filling it.",
  "shadowlands-5-antechamber":
    "Flat the whole way and the second darkest thing in the set. Nothing arrives and nothing leaves.",
  "ossuary-1-a-beginning":
    "A low pulse that never turns into a beat.",
  "ossuary-2-turn":
    "Cut from the set. He called it quick with a bit of beat and more actiony. The only piece in the set with a tempo you could count.",
  "bent-and-broken":
    "Loudest in its first ten seconds and then it subsides. Struck metal, no tune.",
  "shadowlands-3-machine":
    "Cut from the set. He called it too magical.",
  "shadowlands-6-the-pit":
    "Wide and low and hollow. The only thing that moves is the room.",
  "shadowlands-4-breath":
    "Starts ten dB under its own average and rises without ever brightening. Gets worse rather than bigger.",
  "ossuary-6-air":
    "Almost nothing above a kilohertz for four minutes. The most airless piece in the set.",
  "stay-the-course":
    "Dead flat start to finish with no third in it. A held state rather than a piece.",
  "distant-tension":
    "Quiet, then a middle that leans on you, then quiet again.",
  "redletter":
    "Builds late and stops before it lands. Nothing is paid off.",
  "shadowlands-2-bridge":
    "Prepared piano over a drone. Water finding steel.",
  "long-note-one":
    "Seven minutes of one note getting worse, and the top end only turns up at the very end.",
  "shadowlands-7-codex":
    "Cut from the set. He said no.",
  "ossuary-3-words":
    "The doors ending. Synths and percussion, no strings at all, and it does not change character once in four minutes. It carries on exactly as it was, which is what closing the doors buys.",
  "man-down":
    "The ending where he went in after them. Electric piano and low strings, the only warmth in the set, and it softens as it goes.",
  "lost-time":
    "Cut when the endings went from six to two. Low strings like Man Down but colder, which put it between the two endings and blurred the only contrast that matters.",
  "it-is-lost":
    "Short and low, and it stops rather than ends.",
  "ancient-rite":
    "Cut from the set. A choir climbing through a ceremony. It is a ghost story and the mine is a workplace.",
  "controlled-chaos-no-percussion":
    "The percussion is gone and what is left still walks somewhere. Fits a major triad.",
  "crusade-heavy-industry":
    "Cut from the set. The anvils were right and the rest is a brass march that arrives.",
  "cryptic-sorrow":
    "Eight minutes of piano that opens ten dB under itself and peaks at the end. A lament, and laments console.",
  "decay":
    "Bells and trombone. The energy above a kilohertz multiplies tenfold across it and it fits a major triad hard. It brightens.",
  "digital-bark":
    "Even, mid, no arc at all. A drone that follows you rather than a piece that goes anywhere.",
  "fire-prelude":
    "Loudest inside the first minute and then it retreats. Nothing builds.",
  "gagool":
    "Contrabass bassoon crawling. Starts with more top end than it finishes with, which is the right direction.",
  "heart-of-the-beast":
    "Low synth, strongly minor, no melody. Rises without brightening.",
  "ice-demon":
    "517 Hz and glassy. Too bright, and it sounds like a spell rather than a place.",
  "long-note-three":
    "Opens at its loudest and decays to nothing over three minutes. The opposite of a swell.",
  "metaphysik":
    "Strings and piano leaning major and building to the end. Handsome, and handsome is wrong here.",
  "night-vigil":
    "Cut from the set. The top end quadruples partway through, which is the strings and the choir arriving over the drone. Devotional.",
  "ossuary-4-animate":
    "Cut from the set. Climbs steadily and peaks in the last twenty seconds, at 102 bpm. Action.",
  "ossuary-7-resolve":
    "Cut from the set. Even and unbothered. Its job in its own suite is to let the tension go.",
  "rising-tide":
    "Cut from the set. Perfectly flat at 106 bpm for four and a half minutes. A groove, and the flood does not groove.",
  "scp-x2x-unseen-presence":
    "Flat, low, no melody and no top end. A creature, and only the name would give it away.",
  "spacial-winds":
    "Open space that is not safe. Wind with the room around it and nothing in the room.",
  "spider-eyes":
    "Bells and affected piano, very minor, lurching. More haunted house than pit.",
  "symmetry":
    "Opens ten dB under itself and swells for six minutes. It is a build, and a build promises something.",
  "the-hive":
    "The one he called the scariest on the list. A tick that turns up after a few seconds, and the top end quadruples on the way through, which is something arriving.",
  "thunder-dreams":
    "Uneven and mid and leaning major. Weather rather than pressure.",
  "unseen-horrors":
    "Almost perfectly flat for four minutes with one spike in it. Low strings holding still.",
  "vanishing":
    "564 Hz and the top end goes up eightfold. It ends in the light.",
  "shadowlands-1-horizon":
    "In camp on his word. Still finishes at its own loudest, at 3:20 of 3:40, which is the part he has not heard.",
  "long-note-two":
    "Cut from the set after he placed it in camp, because he heard thirty seconds of it. One slow tone for four and a half minutes, then up seventeen dB at 4:40 and the top end up twenty seven times by 7:00. Strings arriving over a drone, which is what he threw the opening out for.",
  "dark-times":
    "Strings and nothing else, slow and plainly minor, and the only piece measured that does not change character once in three minutes. Cold rather than frightening, which is what paperwork is.",
  "scp-x4x-mind-leech":
    "Five and a half minutes of basses and violas holding still. No melody, no mechanism, no arrival. The institutional one.",
  "seven-march":
    "Fetched for the shift and measured out of it. Flat and holds, but it carries the strongest major third of anything here and a march resolves.",
  "unnatural-situation":
    "Fetched for the shift and measured out of it. The name is right and the sound is not: 467 Hz and bright from the first second.",
  "echoes-of-time-v2":
    "Fetched for the shift and measured out of it. Low and dark until you measure the third, which is the most major in the whole pool, and it peaks at 4:00 of 4:45.",
  "penumbra":
    "The most strongly minor thing in the set, sitting at 106 Hz through its opening and flat the whole way bar a sixteen second tail.",
  "scp-x3x-i-am-not-ok":
    "Does not change character once in four and a half minutes. Not industrial, which camp wants, but it holds and camp needed the minutes.",
};

/* The ones that were in the set and were thrown out of it. Flagged so
   /brine-music/ can say so on the row: a cut he can hear is an argument he
   can settle, and a cut he cannot hear is just me telling him. */
const POOL_CUT = ["long-note-two", "lost-time", "ossuary-2-turn", "shadowlands-3-machine", "shadowlands-7-codex",
  "night-vigil", "crusade-heavy-industry", "ossuary-4-animate", "rising-tide",
  "ancient-rite", "ossuary-7-resolve"];

const TRACKS = [
  /* chill and lofi */
  km("chill", "Late Night Radio", "USUAN2100003"),
  km("chill", "Study And Relax", "USUAN1900030"),
  km("chill", "Chill Wave", "USUAN1600048"),
  oga("chill", "a-cup-of-tea", "A cup of tea", "Tad", "lofi-compilation", "A%20cup%20of%20tea_0.mp3"),
  oga("chill", "chill-lofi-inspired", "Chill lofi inspired", "omfgdude", "chill-lofi-inspired", "ChillLofiR_0.mp3"),

  /* jazz */
  km("jazz", "Bossa Antigua", "USUAN1700069"),
  km("jazz", "Backbay Lounge", "USUAN1700068"),
  km("jazz", "Lobby Time", "USUAN1600054"),
  km("jazz", "Cool Vibes", "USUAN1100863"),
  km("jazz", "Hard Boiled", "USUAN1700076"),

  /* classical */
  musopen("classical", "bach-goldberg-aria", "Bach: Goldberg Variations, BWV 988, Aria", "Shelley Katz, piano",
    "MusopenCollectionAsFlac", "Bach_GoldbergVariations/JohannSebastianBach-01-GoldbergVariationsBwv.988-Aria.mp3", PD),
  musopen("classical", "chopin-nocturne-op9-no2", "Chopin: Nocturne in E flat major, Op. 9 No. 2", "Musopen Chopin project, piano",
    "musopen-chopin", "Nocturne%20Op.%209%20no.%202%20in%20E%20flat%20major.mp3", CC0),
  musopen("classical", "grieg-morning", "Grieg: Peer Gynt Suite No. 1, Morning Mood", "Czech National Symphony Orchestra",
    "MusopenCollectionAsFlac", "Greig_PeerGynt/EdvardGrieg-PeerGyntSuiteNo.1Op.46-01-Morning.mp3", PD),
  musopen("classical", "schubert-d664-andante", "Schubert: Piano Sonata in A major, D. 664, Andante", "Paul Pitman, piano",
    "MusopenCollectionAsFlac", "Schubert_SonataInAMajorD.664/FranzSchubert-SonataInAMajorD.664-02-Andante.mp3", PD),
  musopen("classical", "haydn-lark-adagio", "Haydn: String Quartet in D major, Op. 64 No. 5 (Lark), Adagio cantabile", "Musopen String Quartet",
    "MusopenCollectionAsFlac", "Haydn_StringQuartetInDMajorOp.64/JosephHaydn-StringQuartetInDOp.645H363Lark-02-AdagioCantabile.mp3", PD),

  /* ambient */
  km("ambient", "Floating Cities", "USUAN1600018"),
  km("ambient", "Immersed", "USUAN1600010"),
  km("ambient", "Frozen Star", "USUAN1100356"),
  km("ambient", "Ossuary 5 - Rest", "USUAN1500047"),
  oga("ambient", "november-snow", "November Snow", "The Cynic Project", "november-snow", "155%20November_snow-33_tape_leveled.mp3",
    { credit: "\"November Snow\" by The Cynic Project / cynicmusic.com / pixelsphere.org (opengameart.org), CC0." }),

  /* synthwave */
  km("synthwave", "Neon Laser Horizon", "USUAN2000023"),
  km("synthwave", "Newer Wave", "USUAN2000024"),
  km("synthwave", "Cloud Dancer", "USUAN2300007"),
  km("synthwave", "Ethernight Club", "USUAN2100002"),
  oga("synthwave", "midnight-drive", "Midnight Drive", "congusbongus", "midnight-drive", "midnight_drive.ogg"),
  oga("synthwave", "ganymede", "Ganymede", "congusbongus", "ganymede", "ganymede_0.ogg"),

  /* orchestral */
  km("orchestral", "Virtutes Instrumenti", "USUAN1100801"),
  km("orchestral", "Angevin", "USUAN1200110"),
  km("orchestral", "Lord of the Land", "USUAN1400022"),
  km("orchestral", "Teller of the Tales", "USUAN1400020"),
  km("orchestral", "Undaunted", "USUAN1400025"),

  /* chiptune */
  km("chiptune", "Pixelland", "USUAN1500076"),
  km("chiptune", "Bit Shift", "USUAN1600045"),
  km("chiptune", "8bit Dungeon Level", "USUAN1200066"),
  km("chiptune", "Canon In D For 8 Bit Synths", "USUAN2000017"),
  oga("chiptune", "chiptune-adventures-stage-1", "Chiptune Adventures: Stage 1", "Juhani Junkala", "4-chiptunes-adventure",
    "Juhani%20Junkala%20%5BChiptune%20Adventures%5D%20OGG.zip",
    { from: "Juhani Junkala [Chiptune Adventures] 1. Stage 1.ogg" })
];

/* sha256 of every source as downloaded, by url. Printed by --hashes and
   pasted here; a download that does not match is refused. */
const SOURCE_SHA = {
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Late%20Night%20Radio.mp3": "d720ee8c55abceef59ff5778bd47bca80713e903bc49719960888a68f6d40ecd",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Study%20And%20Relax.mp3": "9cba2a3c2d1c9d364220db1691f618a0f25b8d9cf6f2a857fe389ef614fd18a4",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Chill%20Wave.mp3": "7f07fbf89860959ff527f7b74606146dd0b0de263739989a70ce712c7c361614",
  "https://opengameart.org/sites/default/files/A%20cup%20of%20tea_0.mp3": "03f8128bfa193e9fee5f0647f189baeb7adbf2a1f7b0fecf849ad57e6355091c",
  "https://opengameart.org/sites/default/files/ChillLofiR_0.mp3": "1796a480e3db0c02d5e58059b2ae7cfbeab344f95e0443496790da022cbe91b5",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Bossa%20Antigua.mp3": "322103dd6ac5fae4872122f91d32cccd4d964b86d300585a5a0cdfaf7048af5d",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Backbay%20Lounge.mp3": "9567e71a213b0026341b2c0ecd226950e7653abd235cf520fb9aee4247d74d96",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Lobby%20Time.mp3": "bc47dc1f1a0b1fe4ff631cee89ca3987b8f7b52f533d06233665d51300331beb",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Cool%20Vibes.mp3": "86e5afb1f71da4c45927bb693cc32e2f72954137cf010599a912fa89cfd4db2e",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Hard%20Boiled.mp3": "447df744a4cf9c3b18974c7d96750523a843db3970eb6fa69147d21c64366d79",
  "https://archive.org/download/MusopenCollectionAsFlac/Bach_GoldbergVariations/JohannSebastianBach-01-GoldbergVariationsBwv.988-Aria.mp3": "10d7a9997f15d9682472e9811fe94c3ae6bce26de054947d164410e3a31e31d2",
  "https://archive.org/download/musopen-chopin/Nocturne%20Op.%209%20no.%202%20in%20E%20flat%20major.mp3": "d6a289cd51123f0033fb6e4014277495340c6d3afa3a4e42e7cd89bcf634d917",
  "https://archive.org/download/MusopenCollectionAsFlac/Greig_PeerGynt/EdvardGrieg-PeerGyntSuiteNo.1Op.46-01-Morning.mp3": "cb4009301088289ac3282c458bf1f192cc5d5b0693f30cadc8067122caa6efe3",
  "https://archive.org/download/MusopenCollectionAsFlac/Schubert_SonataInAMajorD.664/FranzSchubert-SonataInAMajorD.664-02-Andante.mp3": "25d67c1bfc227a56613bd9b5027ae7f71131c4cee3970c5a43f0a3bde1325c13",
  "https://archive.org/download/MusopenCollectionAsFlac/Haydn_StringQuartetInDMajorOp.64/JosephHaydn-StringQuartetInDOp.645H363Lark-02-AdagioCantabile.mp3": "a51e28984370df21206612705ecfb490fc875fe697be243ebe19b0bcd270061a",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Floating%20Cities.mp3": "e7365652410d1fbc8a14d87537855d625c1a5fa8b7de8c626f47c13256ef2ddd",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Immersed.mp3": "870fa4f642816b2207cf74e48c36cbbbd147df99be24f08f29aa26ac0597a44b",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Frozen%20Star.mp3": "28c7532b808086046f02164807cbcad659db614686f2a49a78d87516fa4d3236",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ossuary%205%20-%20Rest.mp3": "895d3f3ef3be3a1da4b4198a6c131b55fb87176f43bcaf7e104d320a3dee3bd4",
  "https://opengameart.org/sites/default/files/155%20November_snow-33_tape_leveled.mp3": "7e4675f6fbc86b97603d620dc54b0753eb5fe773ccc2fab99bc863cb7afde32c",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Neon%20Laser%20Horizon.mp3": "1921dce762a8589e1f50fe68f827701a129946884eccd33a36c9ac7e1c2c8005",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Newer%20Wave.mp3": "ef26589e066cc2f60f9523f8a3c17e543f57fc9e1145efc3bc46f7e5db92d0bc",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Cloud%20Dancer.mp3": "d329666f15f516b8742532d9dc45309e2019cc1505d4636fdadb7bf6000a8d5c",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ethernight%20Club.mp3": "40c13873da38bff6da4e1e8d7e2907e05d4c308d25707aa707f3032bffe74064",
  "https://opengameart.org/sites/default/files/midnight_drive.ogg": "0cec2b4468bd7e6ebc9ad0de21cdba7ada6260680d1c9e05bc8f5c733cf3e23f",
  "https://opengameart.org/sites/default/files/ganymede_0.ogg": "3955b1e89a5d98957cce95b70a14e92e3abb9c2f058049748413a41c4ee51d8d",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Virtutes%20Instrumenti.mp3": "46e4569b5f515917e5a879f52f1db1a83b5ea912d26f0b67f7779027a39ce670",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Angevin.mp3": "425f5febc62aee69761f16eae09158c35fd922a72c0fe8165af51c3a1f8818bf",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Lord%20of%20the%20Land.mp3": "47ce185fdc1f2e5514566307d652d6cb62a06bed47ea730e28214d3cedc2f948",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Teller%20of%20the%20Tales.mp3": "320b37a09fc37ec5962c975563541bee9bcbf1208b0181789248780286f4c1d4",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Undaunted.mp3": "eb80db4bfba6c0516824a2e9a7a88bba47560a7d4e447a7750979f003fe13fcd",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Pixelland.mp3": "889fd6f06fd077689d512d4169a0efc4a61b717af73ac64ecca361eb5a4c4b7d",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Bit%20Shift.mp3": "0d76175482b0d1742b43922624e3a3ecb8f5d43f1d6f7bb8b84abae186aeb589",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/8bit%20Dungeon%20Level.mp3": "af18e489795198a425786e72914b5fb9982901664bd14c81d780c52d17a1682d",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Canon%20In%20D%20For%208%20Bit%20Synths.mp3": "5d758963eee4c5075d0d3e38955bba131270bfb0e7c42505bc71e546cf9804ce",
  "https://opengameart.org/sites/default/files/Juhani%20Junkala%20%5BChiptune%20Adventures%5D%20OGG.zip": "9c9547e184a6daef0cddf9eff5b8c42b357a9a0d2c8f2b5a01aa95154b85edef",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Lightless%20Dawn.mp3": "59fd69e4432c95887d626e8055113da8fb0da9a8ccac85c6b7da6a6031c4f325",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/I%20Can%20Feel%20it%20Coming.mp3": "3d173d676b5277156b573a022eae1cf7ae57f5af8c58c935b69e18b8eb04d19a",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Anguish.mp3": "b1750903a90c2cfe88445196e78181a9093c0a3bc08f8bed39993d969fe0d268",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Space%20Fighter%20Loop.mp3": "8089835572af097ddb591db7ff0c7b7dab83f0fabf39eb27af76779a7cb54fa5",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Mesmerizing%20Galaxy%20Loop.mp3": "25470853676263801b044d22761e579a750db722aefbf1d8d48676f49f626184",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Deep%20Haze.mp3": "3773f35d30769b56d83e5b86767e0a77cd721f2b35c564ebddde49d0bdac81dc",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/The%20Descent.mp3": "f097d51700b970efffc62499473ea3a31e09aad4172e787978bc9c2a644d53a2",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Cyborg%20Ninja.mp3": "b266d2ac6af6b295b8ac278dafc63cb6c336551b7cc3c66e824f9c1bda945f7a",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Volatile%20Reaction.mp3": "ced1148df201a6c69062a96b7ef49c49924572ca5023c2ac5a2d6c5828ecb218",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Killers.mp3": "5a47315f15cae3148df295aef80c7ec64bf124f692b5464a835353bd4ec82d23",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Rynos%20Theme.mp3": "4d01ed07cb2b38dd73cbcb1e38250d7270c6e0c44e41e522e1adae0efae09e26",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Heroic%20Age.mp3": "d0bbd367ab8c6d744e18f317df12de67e1b40f8b5d1c3812d7025eec9e9a0e7b",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ghost%20Processional.mp3": "9502c6f9a0c365f2717ea82acd7e18c17f784da742c63a1e6887c5761a7ef421",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/The%20Dread.mp3": "b4d7678fabb4fab9c0ff867b84556fb0b26d035960cc971bc0ef9728e8194b4c",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Blue%20Sizzle.mp3": "d93e9a1586d12e90ba01f6bce1232d92576e83d5386c361cb440fd378d933cfc",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Static%20Motion.mp3": "ba6d9b08db388e975ca64962a052af2d5d7a9b58b2abbe446f4fd35b72733478",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Shadowlands%205%20-%20Antechamber.mp3": "3c918ae5a4dc5c0843f1307bc31bb6dc7d115ca7d9fceadc048e56b4a4f09722",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ossuary%201%20-%20A%20Beginning.mp3": "2c3140481edd0c6ab5ff21b46198a97755822e74e5fd0c78f2e7b456cece3cf8",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Bent%20and%20Broken.mp3": "a061686cd50ed27dec119b62182634fb49fbba38cc8da2ae8973a8d02d60f4db",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Shadowlands%201%20-%20Horizon.mp3": "2d3f1d151bb028aa33c80a70095d00794c96ba52f17f01e7d6fb77d066b5de97",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Penumbra.mp3": "55bcea6dbd758694862a8c3de03c4f293cce2c13bd752fa570886d8849f43cfb",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/SCP-x3x.mp3": "1204327f9eaec648c4d62e9675634fb9aaa79b65192c4f3a1efbf712ca29f0c7",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Shadowlands%206%20-%20The%20Pit.mp3": "499e801bb93c3d4241787c3cba054abd2af5f6f09c091c0de871966c256b0644",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Shadowlands%204%20-%20Breath.mp3": "67b1890c72b4b27d350bbe8955baeda56e8504907cce1a249457ed06ed062208",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ossuary%206%20-%20Air.mp3": "bf57ba7ee56b357dbd8677b41475a2fbe01d282114bc3c64e6deea2b52717fac",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Horror_Spacial%20Winds.mp3": "40bae355286c9df09d765031f2e8a65f4dfaa247942e409cf26b5e32b803bd2f",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Digital%20Bark.mp3": "3c6b42d4e42861a7bb8ee756454444d164ee98b7f40ab2900820b4b530a74b5b",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Stay%20the%20Course.mp3": "f7a2eefd36878a811fa479af45bd9e3efc433dd312366ba7c5ba69e493cf3321",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Distant%20Tension.mp3": "03bcd22447645c3d26b2d3193e2638d380e5a7f5fa8ff2a4bab126feaf46c131",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Redletter.mp3": "760c0b77481005b7f64119fcf5e88850815a4664e13c98cd0e6c7cec5840abfb",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/The%20Hive.mp3": "626250fbc4f3da5a986dff02fecd90098ef4476b280a614a9959cbadd82ef1ac",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/SCP-x2x.mp3": "790abdf86bc6fa717070cd9f0df38124889dc09e1fd2558d8e320420b5237994",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Shadowlands%202%20-%20Bridge.mp3": "68d3714d215cb8d35cb6831e45c154f48b86bd4f92b7a44a928b8e4b58f65acf",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Long%20Note%20One.mp3": "665aef3a5eaba25a0108f632e85895516868813a764a58bc203702829ac4c6c1",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/It%20is%20Lost.mp3": "1499fdb324278365425e4435ba72228d4ec3246683a949e4fb44e4853d2ba76b",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Dark%20Times.mp3": "8c05efb338ee645a1f630c7d2aafbb64ac04ad1fee79c6325eafe22f3ad7f15f",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/SCP-x4x.mp3": "59cd2ed66ad5e6415ad90f0a9b90d5e418fefc549f73296d16504881eef67230",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Man%20Down.mp3": "a332f7cf24ee38d28d4fa770d78d39c93c5b203781d67ccbcc886e961beb121d",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ossuary%203%20-%20Words.mp3": "9e6df3a1e92723d4364e6186af758a013e41adbbf2d9efe099ef6a5031e7bdab",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Limit%2070.mp3": "b3d2463a32cd6e87a2e0bdb9056113f3702883acbe617a6b029cc14c85561f33",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Eternity.mp3": "e9cf0d8fbea2f7f1fc60ecb1c1182cff7506e12f8927001e7b8ebe2e352eacc1",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Hypnothis.mp3": "bb69aaa5abf6bcea0cf312f15e73388ef34c1d3ca9a72a3799ef5ebab94b5ef4",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Klockworx.mp3": "de7fc7dc777eeca017c0578aca9e8893cf67aba794d17e2c1f94e983e0bd1e3f",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Itty%20Bitty%208%20Bit.mp3": "abae7e4d020499466e3840643385c8ec608ba7bb8b62b16e1d9d7bda5e622416",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Pamgaea.mp3": "9f0ad72567c49d9e1ab895937bef03058a6fc1cfcc20ba7fdd4b681f3c7b5586",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Bleeping%20Demo.mp3": "3447e31d900696e592d38a42384a41ec7458c77476c091958911d4e0d1263805",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Deliberate%20Thought.mp3": "243d5543c930bf54e95868bab9da860e67ce8835e3698881fda287bc58cc343f",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Decay.mp3": "aae2527386f41769f1ca2c1e7b5ae58d54670ade378cf7d8477bbae83c72cfdf",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Vanishing.mp3": "76c7857f54f3aa60f9b2ec56afb239546b545d4d0514e1d33d23ba154f662f3b",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Heart%20of%20the%20Beast.mp3": "7a3a975d0059d9cf2f59f23d52f3d3aa30d40475653876594831499e314a46de",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ice%20Demon.mp3": "26f1f02543fe70d1897b27c48a4251aede0966d25d3c34e76103efaf36ca7001",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Symmetry.mp3": "b87ec5f401416826506858b0a6c585976535abdc7b2056c79ca48c8ec07f9a3d",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Controlled%20Chaos%20-%20no%20percussion.mp3": "fcda80b0c6bdec39b638b97e46a68bea24891ca3b1a2bcb1d28e658d0d3df639",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Thunder%20Dreams.mp3": "ca85e13e4041210474a8c449162e0cc9e8b5fd0882b4e40463437c2e1dadc52f",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Unseen%20Horrors.mp3": "c80c5136705b17b557e55bbb8f2fcdc49c4107bda419e5bbb1742ef313e6efb2",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Gagool.mp3": "f652b88d7cfc5f540d0c0870000d2e1a4c2c7b5cf7d584fb79130ce651394cbd",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Fire%20Prelude.mp3": "ea076955f0561e007703c4dac4b656e9e7c137aa5509324c5066fd604f5bb2e7",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Metaphysik.mp3": "e6d3d7993b42b9c0ed948e9683652bbf883f636a9f7496a27279e8c2415a2186",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Spider%20Eyes.mp3": "c69b918fd348727b3a211192b9edea05ba76bdbfc60fa4b918557bf92998c2e5",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Cryptic%20Sorrow.mp3": "e38a2cb44aa753a0bb55dad7e703cbe32e4a81fd20a5b7858b88cb063ddb612a",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Long%20Note%20Three.mp3": "e75aba4b754228c059e1f442e5d7c74d89fce876ce84cc0ea51dbfab4f2a9e27",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Seven%20March.mp3": "7128334a893748b9007e4561d0ed3c4336541f5c4c055f13b15d411cdf788917",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Unnatural%20Situation.mp3": "47206bd1ab72715771ac7abd21719ce48eb5d0fadcfbe47475f734322c550705",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Echoes%20of%20Time%20v2.mp3": "36ab41619325e19d6b7ab56d572161c2ba40bfcacf409a2558e3986b0ee0c62a",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Long%20Note%20Two.mp3": "53fd96b8fdcae5d2a9bb35a342cfb67344994952f76ff60ff94f56644262f93b",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Lost%20Time.mp3": "c6c06198854392d729d965fc531cff8b3580c177944a1f7c8542b99edf3f7f65",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ossuary%202%20-%20Turn.mp3": "ed2ece9640d631d440417ee419537f610f71d39f38740eb77afef619b9fc5567",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Shadowlands%203%20-%20Machine.mp3": "bc31348093ace3140fcb8916597737522d07cfb3cf219844a18ec0fefc1fda36",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Shadowlands%207%20-%20Codex.mp3": "d8792fc750814bbaf7ca9b63cb5969446996a941cd86885c6dc8c109a976ed6a",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Night%20Vigil.mp3": "315009fda5154a093570b9f49c1d98202ab5ba4906078713380d130710ada442",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Crusade%20-%20Heavy%20Industry.mp3": "5939f5faccecebcf6abbc1e40ebe14c949689305e831baadcb0334348340c11a",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ossuary%204%20-%20Animate.mp3": "1dd0f96e070266306ae36b81d864858e0d986b49f166d4ccf63a421e016b2730",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Rising%20Tide.mp3": "56e5f0b8f69de4bfc81abd6b50414db2e14a2f487de01a38027188c18d00d420",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ancient%20Rite.mp3": "3a0f9d6fc09c4d0605bfd07577600245fdd6c91394dc4037b5112c94a6d93756",
  "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ossuary%207%20-%20Resolve.mp3": "73e6b892a4b13749dd8888cf5a03b5236e92d47bc791723d884c7479bf7c6789",
};

/* sha256 of every file that ships, keyed by its path under music/. What
   --check and the deploy guard verify. */
const HASHES = {
  "chill/late-night-radio.mp3": "be7d1040d905f13a0849332e7828bcd09806fb68c8fd734026723c0e8c1455cc",
  "chill/study-and-relax.mp3": "bba89bf95d6ac0f6f0b01dfb75280405203a88ac0d4c25a514de502f37bc1b04",
  "chill/chill-wave.mp3": "0c4a673b29c26a9518fd62d2ab31a40e5c2b09dfbfb4ef780f76603c8acccf34",
  "chill/a-cup-of-tea.mp3": "03f8128bfa193e9fee5f0647f189baeb7adbf2a1f7b0fecf849ad57e6355091c",
  "chill/chill-lofi-inspired.mp3": "1796a480e3db0c02d5e58059b2ae7cfbeab344f95e0443496790da022cbe91b5",
  "jazz/bossa-antigua.mp3": "1502396bc7de12b4f191fd5bb17e2660933a6a05249826432611c37a72e73dbc",
  "jazz/backbay-lounge.mp3": "0ae3b2e485ef0d71c0435ec5cecd4a03ab827a6779c1ceefeb2c283a126186f5",
  "jazz/lobby-time.mp3": "8cef2e60e1a287883662c9f71a35b86cf6f343d37543a0b543de363e47197ede",
  "jazz/cool-vibes.mp3": "a673413f224a3044d5acb20b343c929c942b3d83d6b57bca73edf0fd438cf085",
  "jazz/hard-boiled.mp3": "f5bae98cde5a922b68dfe8b73ef30ebd8d93f3bf47d629cb98ab49c1d6fe719b",
  "classical/bach-goldberg-aria.mp3": "ef05c6344b0972fc9e0c4140967bbfcf12fc6c4b4d0294c85b8cee6ed5bf322c",
  "classical/chopin-nocturne-op9-no2.mp3": "a0339e326a6e23efa49e0b76079b00574bbf575756780fb6196d1307e7d890b6",
  "classical/grieg-morning.mp3": "d895f5dac0ddf8372d8d6ad8f73806713ec5bf47925b96bd19ae2ec707f2af0b",
  "classical/schubert-d664-andante.mp3": "c83041657af430fbe9741ac54de339e89719fcf55ca84afbb9ec7628c81d0848",
  "classical/haydn-lark-adagio.mp3": "ea1f2d3a3b889d3637a2f1fd6f247c039975a0745df05a951c8947e295c71e0b",
  "ambient/floating-cities.mp3": "3725f967a3441114917a20f1323dc2a22086e18fbb870ce91bf17959575e22f8",
  "ambient/immersed.mp3": "817354fc4a3a76faf88eb461300e22e86fc81548e710077088b4b1746b95082b",
  "ambient/frozen-star.mp3": "e8865c16f822dcc829ad31c8b38c968597aaffa6146265741b0201d269982cd6",
  "ambient/ossuary-5-rest.mp3": "dfa7ee8f3cdd15963d314ba2760d427e5f0a3271039dc332e0536497e433575f",
  "ambient/november-snow.mp3": "1fd17e6c0c6f42378ecc282c1a4458e8bfb9c29c089f18eea2d4b6f5d28fcca2",
  "synthwave/neon-laser-horizon.mp3": "1921dce762a8589e1f50fe68f827701a129946884eccd33a36c9ac7e1c2c8005",
  "synthwave/newer-wave.mp3": "ef26589e066cc2f60f9523f8a3c17e543f57fc9e1145efc3bc46f7e5db92d0bc",
  "synthwave/cloud-dancer.mp3": "9b80d150bf3b46cce452112568aff41c3ecc5fe875450b152144a42b7c143fe3",
  "synthwave/ethernight-club.mp3": "31ff90f1b1c6ed604af6e26b64e5ac416c6ca861c91c5a0e114a5212d7440858",
  "synthwave/midnight-drive.mp3": "bb5f27639616bc847f30faea532d9437322739449b5128a562704e80ded166e5",
  "synthwave/ganymede.mp3": "990ce4fefc7169926b566175f73b28aa61b0fec54ff84f762b4f4e90417221fe",
  "orchestral/virtutes-instrumenti.mp3": "9c187820193aed821a5d13be7a700e8642c10ec83c135a657e17bb5526555de3",
  "orchestral/angevin.mp3": "a93f4f01477ffeff435bc7d82382b7896abb30ede681ef30a3c79af5b51f4b14",
  "orchestral/lord-of-the-land.mp3": "36741ee3b7637f5fa5110791ff5bd2f9d90b8db387e53213de44bbcf883146c0",
  "orchestral/teller-of-the-tales.mp3": "5645e04c49ea5a4a037bac90915400b5378ff34e6f54d11a5227745682482bb6",
  "orchestral/undaunted.mp3": "6d0e678538ac31bc9afc330d22d844f89347793ca24d6b1fa6bbfb92e9944438",
  "chiptune/pixelland.mp3": "a4a2e05d3314d4c0963c0eb206fdfb70809bf97b04c48bf7c01aa06f44340415",
  "chiptune/bit-shift.mp3": "38c698cfed93fb70061082157254345c7a195477912720128ddcb769bb5cf809",
  "chiptune/8bit-dungeon-level.mp3": "775424136b75718e2ca2ddd9b0aa3e23f2766e0dd97e94c8a5f266045e235014",
  "chiptune/canon-in-d-for-8-bit-synths.mp3": "99487167ee7f5f41f740881d25528648e13044f92d3b8834675c80ae2953fa12",
  "chiptune/chiptune-adventures-stage-1.mp3": "98ee7ca3de2067b5e0bb9243edbecdc6d4fc0b8d6b92ee976c2b33a5a54dd186",
  "td/lightless-dawn.mp3": "c247bf3d600ce57175e78e42a4ded9b1f134f457d0955154a9b9473eb34f5e75",
  "td/i-can-feel-it-coming.mp3": "77e05c1619de377d1eabd24e48ae83987376d8ad675978654da33a3e1543c13a",
  "td/anguish.mp3": "e68afcfeb4609ef474fb092b2b589ae7098df8d6131335fdecd4e85dede36049",
  "td/space-fighter-loop.mp3": "8089835572af097ddb591db7ff0c7b7dab83f0fabf39eb27af76779a7cb54fa5",
  "td/mesmerizing-galaxy.mp3": "25470853676263801b044d22761e579a750db722aefbf1d8d48676f49f626184",
  "td/deep-haze.mp3": "3773f35d30769b56d83e5b86767e0a77cd721f2b35c564ebddde49d0bdac81dc",
  "td/the-descent.mp3": "40e17d55b2a3cb8adad001db865fb19954e6dd6477408cac3186a05ce295811c",
  "td/cyborg-ninja.mp3": "6834e37fe8939673df534ddf16b2fc632624da6ff49520cb5c7bfba6936f669d",
  "td/volatile-reaction.mp3": "5219bdacaf700192a01d0f2e32bbe382fce0d618dedb51ac662d64bd40a8f40b",
  "td/killers.mp3": "3c3cdaf18f4927e7e00c0bfd7d6a8c549c656ac706c8fd2782d54ded7fd45df6",
  "td/rynos-theme.mp3": "bacfcd853df60290415be59df6b3b6066434f89917c957e93751f6e800f89e27",
  "td/heroic-age.mp3": "d0bbd367ab8c6d744e18f317df12de67e1b40f8b5d1c3812d7025eec9e9a0e7b",
  "td/ghost-processional.mp3": "9502c6f9a0c365f2717ea82acd7e18c17f784da742c63a1e6887c5761a7ef421",
  "brine/the-dread.mp3": "95e8934b71800c19e586dbc573993222f0513454d6ea18fab4c473e217389365",
  "brine/blue-sizzle.mp3": "e4a979cce51f712b864f69393c5dfd8574ab67538922e69ef040db5d82b7cd20",
  "brine/static-motion.mp3": "990c868ae671c735d5eb439586cedacf5cfdd3fb6522069c356011eb06bf0dc5",
  "brine/shadowlands-5-antechamber.mp3": "c4222b7e8bf29f70221dbfafa808da106e31b395762b80c929a1320e559b6712",
  "brine/ossuary-1-a-beginning.mp3": "bcc51385896b7a063409c3bf55b6a2fea428e3827f181288024ef8ff5bc0d482",
  "brine/bent-and-broken.mp3": "bc8ca45a3607cdd050c356952a3dbf7345790ae4d2bc4ef054a4da97c6bdd1f0",
  "brine/shadowlands-1-horizon.mp3": "26d4f8953919fe487dd917e3e42cd5992be27e29e261ae71520cb13a6d4b2d97",
  "brine/penumbra.mp3": "e53130601667e97052c6b2cfbc0acfd698b2a9847ad9f14e0bc1ab97bcd55134",
  "brine/scp-x3x-i-am-not-ok.mp3": "63058d3f84b9baed7ca86d4c6151088722ad07c6b1ec832ad02b2017c0b6d395",
  "brine/shadowlands-6-the-pit.mp3": "8bf7391d8402d76b615eb0c602a89ad91d1c366e8eb6da248b145a2d29cd11f7",
  "brine/shadowlands-4-breath.mp3": "36e9099b0be9483dbfc1ae426d9e69e67f85634fa0c3fa3b82004a15f4e5b196",
  "brine/ossuary-6-air.mp3": "6f2246f98232689c7ba1f84fe894f1f2edec520159a4b3626a005ae7a317190c",
  "brine/spacial-winds.mp3": "c70e68b220ac086e690a548c02cdedd8db2053ef67dc54879d8c2529c809e6dd",
  "brine/digital-bark.mp3": "31740a0a1536ae888a68acb18c1e38b800525fea32cdeae0961620940f8ab16c",
  "brine/stay-the-course.mp3": "eb2f40a2fea98cb31967032af6e4bb3ccc42175917b5a0f726b84bd63a719818",
  "brine/distant-tension.mp3": "cc3e84dc4f0a313f58a68b56f47d04da68d78a9bac9c917d27f9c56fe6403f7d",
  "brine/redletter.mp3": "6624c445e6c60f376c6a86d814c848755231e2915421ecd1980381b4193a79ce",
  "brine/the-hive.mp3": "ca2b72bf0f4dc3fcb7fcf584104f28f739f0ca8b5c535ef8e806a947cf407ee4",
  "brine/scp-x2x-unseen-presence.mp3": "6b1a42721bae0348f6933d71331c5623a7f031ae9a211297083eb6a86f93420a",
  "brine/shadowlands-2-bridge.mp3": "673bec510739945175a6488382b3c5ec3f3e72c46e23e08a04b4a19d2f805bd6",
  "brine/long-note-one.mp3": "344b1b5b6ad536d86bc6b3d87156671101a65604c4f3179083fb0b670f0cf3b2",
  "brine/it-is-lost.mp3": "f9264381bd706a57d76958ac9376828975c986efd440efd939a1fbdadc56305a",
  "brine/dark-times.mp3": "8730cc8a45c5dc3145597d78c05614ee47d5d5a8b4cf481005f443f16b12f70f",
  "brine/scp-x4x-mind-leech.mp3": "56db6f17df469b672b6fd7e9569ee3616dd93a05851865e2c95c3287225f8d46",
  "brine/man-down.mp3": "b307e08b8eed0b971551ec9630820951e71a0aedf3e0fcedf66bc0b68d6a61a8",
  "brine/ossuary-3-words.mp3": "5e1740cff82c837a13f1102297fdfb45e273bed7a06827f741fc0c67fb59ae0a",
  "clicker/limit-70.mp3": "cbb43e732ff4801645fb3a051ef9141ec9f01a8ba510f037fe22b01392ba57af",
  "clicker/eternity.mp3": "f8d80e404ff6df587890f77a97fe2272ef783984a9a2c9c09c6964311c1d9a04",
  "clicker/hypnothis.mp3": "f24bd715b51726e3946867184904eb3cfbcc640466e80287dbd2a23625be2633",
  "clicker/klockworx.mp3": "23e8a61be6f2c83019ebb4cb254c586cf3b134c9799899697923cc420eb0b436",
  "clicker/itty-bitty-8-bit.mp3": "65e84fe28957cc1e560c96e999afcc4e53411946f7b30e7607ea0d70e4f4ba99",
  "clicker/pamgaea.mp3": "586fd19df2e53de7ffabb62c626faa01fef67d9c165b34622c3d38164726a5e5",
  "clicker/bleeping-demo.mp3": "3447e31d900696e592d38a42384a41ec7458c77476c091958911d4e0d1263805",
  "clicker/deliberate-thought.mp3": "7a04a87234173174ef941691f609c86b56167225c3d5f62a8ed884dff91d9df6",
  "pool/decay.mp3": "5bade7f580b38028b6ec330fa82b61eeead1db19d2b8febc563eff0923e00635",
  "pool/vanishing.mp3": "4aaf0c612afd93ec1522d4b677fd0d282cb881f4a9a136aef727c5b426a333a9",
  "pool/heart-of-the-beast.mp3": "926ff780b52bee391955db5b70e246e7f0ceee073aed7c927f496393ad0c2709",
  "pool/ice-demon.mp3": "a1c8f1fb2da8c6479d35026302c6ca2dc58feafd4a8a5740e2fc0007326912e6",
  "pool/symmetry.mp3": "23333ee25b79738a5004886e0a5b0688998911d7497697e1387fb1aa12ac56d7",
  "pool/controlled-chaos-no-percussion.mp3": "93303b9dbab60a00534313cb8597dd5f55cc7bf89a9814fdb34f8865e097f987",
  "pool/thunder-dreams.mp3": "2d1f8b37f74e3617018a8705113839ad142ba1db7adb064c7085973867df498c",
  "pool/unseen-horrors.mp3": "65110d3ad2556afa7d960804da87ad2d96b36564c7c55b835d1303d2e3d7390c",
  "pool/gagool.mp3": "9c8b58a7ce8a0e6e9ec71deaf5435e938e347539077463fb2859eefe6d726891",
  "pool/fire-prelude.mp3": "6530d34fb869e31cf380dbac5568180823ce9590c11c0c1d15a8db1296758573",
  "pool/metaphysik.mp3": "10bed3cc226506e26f13caaeb011c4e4c69b7ccaa250c17f18efac81c587388b",
  "pool/spider-eyes.mp3": "731cf36756e834f604883a0804f8f6c973a92ef55a55f8882f1d5687c2cb268c",
  "pool/cryptic-sorrow.mp3": "3355db0284f1f6c8c819485677fe359665c60b0cece0ffbcfa43f081a2fd306e",
  "pool/long-note-three.mp3": "4f0e8ca351b96a71d4b9a910b5c8ecb48c62a88571631e37307e6f2aa2f34375",
  "pool/seven-march.mp3": "0751ce4c0fe413e14458dc17883922f02f63d419a1547bd055de51cf1b5b7c62",
  "pool/unnatural-situation.mp3": "a65884517189a56dbb93a44e625d5ce638f7ffa8a196a2340c23746b1b99c1cf",
  "pool/echoes-of-time-v2.mp3": "f82f7e91e22f15405c572d922eb2a097bb27feeaa98c92e24c3c4622d2d8cd44",
  "pool/long-note-two.mp3": "fdb86b79dde0df4d2bbc331a17bc16eca17d4f71029c1f17b7826a8c6331132b",
  "pool/lost-time.mp3": "5b271179f0f4cd8919d5af90b169ea5926e8f5eeac36724b24437bbf5c6dde9f",
  "pool/ossuary-2-turn.mp3": "5779f78f80d55d5bb9bd7943218e45f37d3dc1fb0c93ccc7ac46f0824aee2bd1",
  "pool/shadowlands-3-machine.mp3": "c18870e270789a21baf92c706936de361df1f5784a6461c3428037f21f6c6d64",
  "pool/shadowlands-7-codex.mp3": "d27bb5a5e0de52010e9f88b73a69b223ae0c0cc82b4febfcee94bd846643f8aa",
  "pool/night-vigil.mp3": "bf1e62db799139755e8c11610fd9f0ff6e66f18035e14e0791dc0b3be5800f11",
  "pool/crusade-heavy-industry.mp3": "27a682627e59a243a00beba523326eabcefb1ac9153d6dfb928018b51ede9b20",
  "pool/ossuary-4-animate.mp3": "cea284d0cda913a5ba2c27e38486187952ac7cb1e4dbeda23b93fa96316ee19b",
  "pool/rising-tide.mp3": "95903e1d1f112b6eecea4cfd1ce34bbcc4a2abef5b3c5203e982e4163a2bb147",
  "pool/ancient-rite.mp3": "3a0f9d6fc09c4d0605bfd07577600245fdd6c91394dc4037b5112c94a6d93756",
  "pool/ossuary-7-resolve.mp3": "a1b6d9fd52078fac49684adf7bea97d167d804316bc3020a6917c355c74a33b6",
};

/* ---------- helpers ---------- */

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
const sha256 = buf => createHash("sha256").update(buf).digest("hex");
const fileHash = p => sha256(readFileSync(p));
const mb = n => (n / 1048576).toFixed(1) + " MB";
const genreName = id => (GENRES.find(g => g[0] === id) || [id, id])[1];

function savedName(url) {
  return sha256(url).slice(0, 8) + "-" + decodeURIComponent(basename(new URL(url).pathname)).replace(/[^\w.\-\[\] ]+/g, "_");
}

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 0) { return; }
  process.stdout.write(`    fetching ${url}\n`);
  const res = await fetch(url, { headers: { "User-Agent": "sayer-site jukebox fetch (tools/fetch-music.mjs)" } });
  if (!res.ok) { throw new Error(`${res.status} for ${url}`); }
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

function probeSeconds(p) {
  const s = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p], { encoding: "utf8" });
  return Math.round(parseFloat(s));
}

/* Integrated loudness in LUFS. loudnorm in its measuring pass prints a JSON
   block to stderr, and input_i is the number wanted. */
function probeLufs(p) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", p, "-af", "loudnorm=print_format=json", "-f", "null", "-"], { encoding: "utf8" });
  const m = String(r.stderr || "").match(/"input_i"\s*:\s*"([-\d.]+)"/);
  if (!m) { throw new Error(`could not measure loudness of ${p}`); }
  return Math.round(parseFloat(m[1]) * 10) / 10;
}

/* Seconds of silence before the music starts, when there is more than a
   second of it: a recording that opens on four seconds of nothing reads as a
   player that is broken. The jukebox starts a fresh play from here. */
function probeLead(p) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", p, "-af", "silencedetect=n=-50dB:d=1", "-f", "null", "-"], { encoding: "utf8" });
  const e = String(r.stderr || "");
  const st = e.match(/silence_start: ([\d.]+)/), en = e.match(/silence_end: ([\d.]+)/);
  return st && parseFloat(st[1]) < 0.1 && en ? Math.max(0, Math.round((parseFloat(en[1]) - 0.3) * 10) / 10) : 0;
}

function transcode(src, dest) {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-vn", "-map_metadata", "-1",
    "-c:a", "libmp3lame", "-b:a", BITRATE, "-ar", "44100", "-ac", "2",
    "-fflags", "+bitexact", "-flags", "+bitexact", "-id3v2_version", "0", dest]);
}

function trackFile(t) { return `${t.genre}/${t.id}.mp3`; }

/* ---------- fetch ---------- */

async function fetchAll() {
  mkdirSync(WORK, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  const seen = {};
  const list = [];
  const tdList = [];
  const brineList = [];
  const poolList = [];
  const clickerList = [];
  let total = 0;

  for (const t of TRACKS.concat(TD).concat(BRINE).concat(CLICKER).concat(POOL)) {
    console.log(`==> ${t.genre}/${t.id}`);
    const saved = join(WORK, savedName(t.url));
    await download(t.url, saved);
    const got = fileHash(saved);
    const want = SOURCE_SHA[t.url];
    if (want && got !== want) {
      throw new Error(`${t.id}: ${t.url}\n    expected ${want}\n    got      ${got}\n    Delete ${saved} and rerun if the download was cut short.`);
    }
    if (!want) { seen[t.url] = got; }

    /* a track inside an archive is pulled out next to it. The whole archive,
       not the one member: unzip reads a member name as a glob, and Junkala's
       files have square brackets in them. */
    let src = saved;
    if (t.from) {
      const dir = saved + ".d";
      if (!existsSync(join(dir, t.from))) {
        mkdirSync(dir, { recursive: true });
        execFileSync("unzip", ["-o", "-q", saved, "-d", dir]);
      }
      src = join(dir, t.from);
      if (!existsSync(src)) { throw new Error(`${t.id}: ${t.from} is not in the archive`); }
    }

    const rel = trackFile(t);
    const dest = join(OUT, rel);
    mkdirSync(dirname(dest), { recursive: true });
    const size = statSync(src).size;
    const keep = extname(src).toLowerCase() === ".mp3" && size <= LIMIT;
    if (keep) {
      copyFileSync(src, dest);
      console.log(`    kept as it came, ${mb(size)}`);
    } else {
      transcode(src, dest);
      console.log(`    ${mb(size)} ${extname(src).slice(1)}, transcoded to ${mb(statSync(dest).size)} at ${BITRATE}`);
    }

    const h = fileHash(dest);
    if (HASHES[rel] && HASHES[rel] !== h) { throw new Error(`${rel}: hash changed\n    pinned ${HASHES[rel]}\n    got    ${h}`); }
    if (!HASHES[rel]) { seen[rel] = h; }
    const bytes = statSync(dest).size;
    total += bytes;
    const entry = {
      id: t.id, genre: t.genre, genreName: genreName(t.genre), title: t.title, artist: t.artist,
      licence: t.licence, licenceUrl: t.licenceUrl, source: t.source, credit: t.credit,
      file: "/music/" + rel, bytes, sha256: h, seconds: probeSeconds(dest), lufs: probeLufs(dest), lead: probeLead(dest),
      isrc: (t.source.match(/isrc=([A-Z0-9]+)/) || [])[1] || "",
      origin: decodeURIComponent(basename(new URL(t.url).pathname))
    };
    if (t.genre === "td") { entry.mood = TD_MOOD[t.id] || "wave"; delete entry.genreName; tdList.push(entry); }
    else if (t.genre === "brine") {
      entry.moods = moodsOf(t.id); entry.mood = entry.moods[0];
      entry.note = NOTE[t.id] || "";
      if (BRINE_ENDING[t.id]) { entry.ending = BRINE_ENDING[t.id]; }
      delete entry.genreName; brineList.push(entry);
    }
    else if (t.genre === "clicker") {
      entry.note = CLICKER_NOTE[t.id] || "";
      delete entry.genreName; clickerList.push(entry);
    }
    else if (t.genre === "pool") {
      entry.note = NOTE[t.id] || "";
      if (POOL_CUT.indexOf(t.id) >= 0) { entry.cut = true; }
      delete entry.genreName; poolList.push(entry);
    }
    else { list.push(entry); }
  }

  /* anything in music/ the table did not write is stale. music/radio/ and
     music/radio.json are tools/fetch-radio.mjs's, not this file's: it pins
     them itself and this loop would delete them. */
  const wanted = new Set(TRACKS.concat(TD).concat(BRINE).concat(CLICKER).concat(POOL).map(trackFile));
  for (const g of readdirSync(OUT)) {
    const p = join(OUT, g);
    if (g === "radio" || g === "radio.json") { continue; }
    if (g === "tracks.json" || g === "td.json" || g === "brine.json" || g === "pool.json" || g === "clicker.json") { continue; }
    if (!statSync(p).isDirectory()) { console.log(`==> removing music/${g}, not pinned`); rmSync(p); continue; }
    for (const f of readdirSync(p)) {
      if (!wanted.has(`${g}/${f}`)) { console.log(`==> removing music/${g}/${f}, not pinned`); rmSync(join(p, f)); }
    }
    if (!readdirSync(p).length) { rmSync(p, { recursive: true }); }
  }

  writeFileSync(join(OUT, "tracks.json"), JSON.stringify(list, null, 1) + "\n");
  writeFileSync(join(OUT, "td.json"), JSON.stringify(tdList, null, 1) + "\n");
  writeFileSync(join(OUT, "brine.json"), JSON.stringify(brineList, null, 1) + "\n");
  writeFileSync(join(OUT, "pool.json"), JSON.stringify(poolList, null, 1) + "\n");
  writeFileSync(join(OUT, "clicker.json"), JSON.stringify(clickerList, null, 1) + "\n");
  writeDoc(list, tdList, brineList, poolList, clickerList);
  console.log(`\n${list.length} jukebox tracks and ${tdList.length} for the tower defence, ${mb(total)}`);

  const unpinned = Object.keys(seen);
  if (unpinned.length) {
    console.log(`${unpinned.length} hashes are not pinned yet. Run with --hashes and paste the tables in.`);
  }
}

/* ---------- docs/jukebox.md ---------- */

function mmss(s) { return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }

function writeDoc(list, td, brine, pool, clicker) {
  const lines = [];
  lines.push("# The jukebox");
  lines.push("");
  lines.push("Every track the jukebox can play, by genre. This file is written by");
  lines.push("`tools/fetch-music.mjs`, which is also where the list lives; edit the table");
  lines.push("there, run it, and this page follows. The credits page at `/jukebox/` is");
  lines.push("built from the same list at load time (`music/tracks.json`).");
  lines.push("");
  lines.push("Licences: Kevin MacLeod's pieces are CC BY 4.0 and carry the credit line his");
  lines.push("FAQ asks for. The Musopen recordings are public domain (the 2012 Kickstarter");
  lines.push("set carries the Public Domain Mark, the Chopin set is CC0). The OpenGameArt");
  lines.push("tracks are CC0, credited the way each author asked. Nothing here is CC BY-SA,");
  lines.push("non-commercial or no-derivatives.");
  lines.push("");
  lines.push("Files at or under 5 MB that were already mp3 are kept as downloaded. Everything");
  lines.push("else is transcoded to 128 kbps mp3 (44.1 kHz, stereo, no metadata) and the hash");
  lines.push("of the output is what is pinned. Loudness is EBU R128 integrated, measured on");
  lines.push("the file that ships; the player uses it to bring the loud tracks down to the");
  lines.push("quiet ones.");
  lines.push("");
  let bytes = 0, secs = 0;
  for (const [g, name] of GENRES) {
    const rows = list.filter(t => t.genre === g);
    if (!rows.length) { continue; }
    lines.push(`## ${name} (\`${g}\`)`);
    lines.push("");
    lines.push("| title | artist | licence | length | loudness | size | source |");
    lines.push("|---|---|---|---|---|---|---|");
    for (const t of rows) {
      bytes += t.bytes; secs += t.seconds;
      lines.push(`| ${t.title} | ${t.artist} | [${t.licence}](${t.licenceUrl}) | ${mmss(t.seconds)} | ${t.lufs} LUFS | ${mb(t.bytes)} | [page](${t.source}) |`);
    }
    lines.push("");
    for (const t of rows) {
      lines.push(`- \`${t.file}\` sha256 \`${t.sha256}\`  `);
      lines.push(`  credit: ${t.credit}`);
    }
    lines.push("");
  }
  lines.push(`${list.length} tracks, ${mmss(secs)} of music, ${mb(bytes)}.`);
  lines.push("");
  if (brine && brine.length) {
    let bb = 0, bs = 0;
    lines.push("## Brine's own set (`brine`)");
    lines.push("");
    lines.push("Also out of the jukebox. `/brine/` plays these by where you are in the mine,");
    lines.push("from `music/brine.json`: the lamp room, the camp once there are people in it,");
    lines.push("the workings below, a bad descent, the water coming up in act three, the 1986");
    lines.push("paperwork, and the end of a run. One composer for the whole set and no");
    lines.push("vocals, so level four does not sound like a different game from the stair.");
    lines.push("");
    lines.push("Written cues sit on top of these rather than beside them: the shift motif,");
    lines.push("the pumps, the doors, the shift book and the endings are synthesised at run");
    lines.push("time by `assets/js/brine-cues.js` and are not fetched at all. So is the layer");
    lines.push("underneath them: `BrineCues.mine({ brine, depth })` runs a bed keyed to how");
    lines.push("far the water has come up and how deep the player is, so a track that comes");
    lines.push("round for the second time arrives in a different room.");
    lines.push("");
    lines.push("### The ceiling of this catalogue");
    lines.push("");
    lines.push("Recorded so nobody goes looking again. Filtering incompetech's whole");
    lines.push("catalogue for what this game can use, meaning tagged dark, eerie, unnerving,");
    lines.push("somber or suspenseful, not tagged bright, uplifting, bouncy, grooving,");
    lines.push("driving, action or epic, no vocals, no celesta, bells, harp or glockenspiel,");
    lines.push("and nothing above eighty beats a minute, leaves:");
    lines.push("");
    lines.push("| length | pieces |");
    lines.push("|---|---|");
    lines.push("| any | 102 |");
    lines.push("| four minutes or over | 36 |");
    lines.push("| six minutes or over | **4** |");
    lines.push("");
    lines.push("The four are Symmetry, Cryptic Sorrow, Long Note One and Long Note Two, and");
    lines.push("all four are already accounted for: one in the set, three in the pool. There");
    lines.push("is no more long form material here. A mood that needs to run for an hour");
    lines.push("without repeating cannot be filled by fetching, only by synthesis, which is");
    lines.push("what the layer in `brine-cues.js` is for.");
    lines.push("");
    lines.push("| mood | title | artist | licence | length | loudness | size | source |");
    lines.push("|---|---|---|---|---|---|---|---|");
    for (const m of BRINE_MOODS) {
      for (const t of brine.filter(x => (x.moods || [x.mood]).indexOf(m) >= 0)) {
        bb += t.bytes; bs += t.seconds;
        lines.push(`| ${m} | ${t.title} | ${t.artist} | [${t.licence}](${t.licenceUrl}) | ${mmss(t.seconds)} | ${t.lufs} LUFS | ${mb(t.bytes)} | [page](${t.source}) |`);
      }
    }
    lines.push("");
    for (const t of brine) {
      lines.push(`- \`${t.file}\` sha256 \`${t.sha256}\`  `);
      lines.push(`  credit: ${t.credit}`);
    }
    lines.push("");
    lines.push(`${brine.length} tracks, ${mmss(bs)} of music, ${mb(bb)}.`);
    lines.push("");
  }
  if (clicker && clicker.length) {
    let cb = 0, cs = 0;
    lines.push("## The clicker's set (`clicker`)");
    lines.push("");
    lines.push("The clicker's own music, from `music/clicker.json`, played by the game and");
    lines.push("nowhere else. An incremental is left running for an hour while somebody is");
    lines.push("doing something in another tab, so this set is picked for the opposite of");
    lines.push("what a game with waves wants: nothing arrives, nothing builds, nothing");
    lines.push("resolves and nothing turns up loud. It plays in the order below and starts");
    lines.push("again at the top.");
    lines.push("");
    lines.push("| title | bpm feel | length | loudness | size | source |");
    lines.push("|---|---|---|---|---|---|");
    for (const t of clicker) {
      cb += t.bytes; cs += t.seconds;
      lines.push(`| ${t.title} | ${t.note} | ${mmss(t.seconds)} | ${t.lufs} LUFS | ${mb(t.bytes)} | [page](${t.source}) |`);
    }
    lines.push("");
    for (const t of clicker) {
      lines.push(`- \`${t.file}\` sha256 \`${t.sha256}\`  `);
      lines.push(`  credit: ${t.credit}`);
    }
    lines.push("");
    lines.push(`${clicker.length} tracks, ${mmss(cs)} of music, ${mb(cb)}.`);
    lines.push("");
  }
  if (pool && pool.length) {
    let pb = 0, ps = 0;
    lines.push("## Brine's audition pool (`pool`)");
    lines.push("");
    lines.push("Not shipped music and not in any player. These are the pieces being");
    lines.push("considered for the mine, served only so `/brine-music/` can play them side");
    lines.push("by side and the owner can say which belong. Everything the set has already");
    lines.push("rejected is in here as well, so a cut can be heard rather than argued");
    lines.push("about. The note against each one says what the piece does rather than what");
    lines.push("its page claims. When the picking is done this table goes and `music/pool/`");
    lines.push("goes with it.");
    lines.push("");
    lines.push("| title | length | loudness | size | what it does |");
    lines.push("|---|---|---|---|---|");
    for (const t of pool) {
      pb += t.bytes; ps += t.seconds;
      lines.push(`| ${t.title} | ${mmss(t.seconds)} | ${t.lufs} LUFS | ${mb(t.bytes)} | ${t.note} |`);
    }
    lines.push("");
    for (const t of pool) {
      lines.push(`- \`${t.file}\` sha256 \`${t.sha256}\`  `);
      lines.push(`  credit: ${t.credit}`);
    }
    lines.push("");
    lines.push(`${pool.length} tracks under audition, ${mmss(ps)}, ${mb(pb)}.`);
    lines.push("");
  }
  if (td && td.length) {
    let tb = 0, ts = 0;
    lines.push("## The tower defence's own set (`td`)");
    lines.push("");
    lines.push("Not in the jukebox and not pickable: `/noom-td/` plays these by what the run");
    lines.push("is doing, from `music/td.json`. One composer for the set, and no vocals, so");
    lines.push("one wave does not sound like a different game from the last.");
    lines.push("");
    lines.push("| mood | title | artist | licence | length | loudness | size | source |");
    lines.push("|---|---|---|---|---|---|---|---|");
    for (const m of ["calm", "wave", "boss", "victory", "defeat"]) {
      for (const t of td.filter(x => x.mood === m)) {
        tb += t.bytes; ts += t.seconds;
        lines.push(`| ${m} | ${t.title} | ${t.artist} | [${t.licence}](${t.licenceUrl}) | ${mmss(t.seconds)} | ${t.lufs} LUFS | ${mb(t.bytes)} | [page](${t.source}) |`);
      }
    }
    lines.push("");
    for (const t of td) {
      lines.push(`- \`${t.file}\` sha256 \`${t.sha256}\`  `);
      lines.push(`  credit: ${t.credit}`);
    }
    lines.push("");
    lines.push(`${td.length} tracks, ${mmss(ts)} of music, ${mb(tb)}.`);
    lines.push("");
  }
  writeFileSync(DOC, lines.join("\n"));
}

/* ---------- --check ---------- */

function check() {
  let bad = 0, total = 0;
  const wanted = TRACKS.concat(TD).concat(BRINE).concat(CLICKER).concat(POOL).map(trackFile);
  for (const rel of wanted) {
    const p = join(OUT, rel);
    if (!HASHES[rel]) { console.log(`    ${rel}: nothing pinned for it, run --hashes`); bad++; continue; }
    if (!existsSync(p)) { console.log(`    MISSING music/${rel}`); bad++; continue; }
    total += statSync(p).size;
    if (fileHash(p) !== HASHES[rel]) { console.log(`    CHANGED music/${rel}`); bad++; }
  }
  /* the tower defence's list is checked against its own file, not the
     jukebox's, because the two are deliberately separate */
  const tdWanted = TD.map(trackFile);
  const brineWanted = BRINE.map(trackFile);
  const poolWanted = POOL.map(trackFile);
  const clickerWanted = CLICKER.map(trackFile);
  const jukeWanted = TRACKS.map(trackFile);
  const tdj = join(OUT, "td.json");
  if (!existsSync(tdj)) { console.log("    MISSING music/td.json"); bad++; }
  else {
    let tdList = null;
    try { tdList = JSON.parse(readFileSync(tdj, "utf8")); } catch (e) { console.log("    music/td.json does not parse"); bad++; }
    if (Array.isArray(tdList)) {
      const byFile = new Map(tdList.map(t => [t.file, t]));
      for (const rel of tdWanted) {
        const t = byFile.get("/music/" + rel);
        if (!t) { console.log(`    td.json is missing ${rel}`); bad++; }
        else if (t.sha256 !== HASHES[rel]) { console.log(`    td.json has a different hash for ${rel}`); bad++; }
        else if (!t.mood) { console.log(`    td.json has no mood for ${rel}`); bad++; }
      }
      if (tdList.length !== tdWanted.length) { console.log(`    td.json lists ${tdList.length} tracks, the table has ${tdWanted.length}`); bad++; }
    }
  }
  const bj = join(OUT, "brine.json");
  if (!existsSync(bj)) { console.log("    MISSING music/brine.json"); bad++; }
  else {
    let bl = null;
    try { bl = JSON.parse(readFileSync(bj, "utf8")); } catch (e) { console.log("    music/brine.json does not parse"); bad++; }
    if (Array.isArray(bl)) {
      const byFile = new Map(bl.map(t => [t.file, t]));
      for (const rel of brineWanted) {
        const t = byFile.get("/music/" + rel);
        if (!t) { console.log(`    brine.json is missing ${rel}`); bad++; }
        else if (t.sha256 !== HASHES[rel]) { console.log(`    brine.json has a different hash for ${rel}`); bad++; }
        else if (!t.mood) { console.log(`    brine.json has no mood for ${rel}`); bad++; }
      }
      if (bl.length !== brineWanted.length) { console.log(`    brine.json lists ${bl.length} tracks, the table has ${brineWanted.length}`); bad++; }
    }
  }
  const pj = join(OUT, "pool.json");
  if (POOL.length && !existsSync(pj)) { console.log("    MISSING music/pool.json"); bad++; }
  else if (POOL.length) {
    let pl = null;
    try { pl = JSON.parse(readFileSync(pj, "utf8")); } catch (e) { console.log("    music/pool.json does not parse"); bad++; }
    if (Array.isArray(pl)) {
      const byFile = new Map(pl.map(t => [t.file, t]));
      for (const rel of poolWanted) {
        const t = byFile.get("/music/" + rel);
        if (!t) { console.log(`    pool.json is missing ${rel}`); bad++; }
        else if (t.sha256 !== HASHES[rel]) { console.log(`    pool.json has a different hash for ${rel}`); bad++; }
        else if (!t.note) { console.log(`    pool.json has no note for ${rel}`); bad++; }
      }
      if (pl.length !== poolWanted.length) { console.log(`    pool.json lists ${pl.length} tracks, the table has ${poolWanted.length}`); bad++; }
    }
  }
  const cj = join(OUT, "clicker.json");
  if (!existsSync(cj)) { console.log("    MISSING music/clicker.json"); bad++; }
  else {
    let cl = null;
    try { cl = JSON.parse(readFileSync(cj, "utf8")); } catch (e) { console.log("    music/clicker.json does not parse"); bad++; }
    if (Array.isArray(cl)) {
      const byFile = new Map(cl.map(t => [t.file, t]));
      for (const rel of clickerWanted) {
        const t = byFile.get("/music/" + rel);
        if (!t) { console.log(`    clicker.json is missing ${rel}`); bad++; }
        else if (t.sha256 !== HASHES[rel]) { console.log(`    clicker.json has a different hash for ${rel}`); bad++; }
        else if (!t.note) { console.log(`    clicker.json has no note for ${rel}`); bad++; }
      }
      if (cl.length !== clickerWanted.length) { console.log(`    clicker.json lists ${cl.length} tracks, the table has ${clickerWanted.length}`); bad++; }
    }
  }

  const tj = join(OUT, "tracks.json");
  let list = null;
  if (!existsSync(tj)) { console.log("    MISSING music/tracks.json"); bad++; }
  else {
    try { list = JSON.parse(readFileSync(tj, "utf8")); } catch (e) { console.log("    music/tracks.json does not parse"); bad++; }
  }
  if (Array.isArray(list)) {
    const byFile = new Map(list.map(t => [t.file, t]));
    for (const rel of jukeWanted) {
      const t = byFile.get("/music/" + rel);
      if (!t) { console.log(`    tracks.json is missing ${rel}`); bad++; }
      else if (t.sha256 !== HASHES[rel]) { console.log(`    tracks.json has a different hash for ${rel}`); bad++; }
    }
    if (list.length !== jukeWanted.length) { console.log(`    tracks.json lists ${list.length} tracks, the table has ${jukeWanted.length}`); bad++; }
  }
  /* a stray file would be served; say so, but a leftover is not a broken deploy */
  if (existsSync(OUT)) {
    for (const g of readdirSync(OUT)) {
      const p = join(OUT, g);
      if (g === "radio") { continue; }
      if (!statSync(p).isDirectory()) { continue; }
      for (const f of readdirSync(p)) {
        if (!wanted.includes(`${g}/${f}`)) { console.log(`    stray music/${g}/${f}`); }
      }
    }
  }
  console.log(`    ${GENRES.length} genres, ${wanted.length} tracks, ${mb(total)}, ${bad ? bad + " problems" : "all match"}`);
  return bad === 0;
}

/* ---------- --hashes ---------- */

function printHashes() {
  const src = [], out = [];
  const seenUrl = new Set();
  for (const t of TRACKS.concat(TD).concat(BRINE).concat(CLICKER).concat(POOL)) {
    const saved = join(WORK, savedName(t.url));
    if (existsSync(saved) && !seenUrl.has(t.url)) { seenUrl.add(t.url); src.push(`  "${t.url}": "${fileHash(saved)}",`); }
    const p = join(OUT, trackFile(t));
    if (existsSync(p)) { out.push(`  "${trackFile(t)}": "${fileHash(p)}",`); }
  }
  console.log("const SOURCE_SHA = {\n" + src.join("\n") + "\n};\n\nconst HASHES = {\n" + out.join("\n") + "\n};");
}

if (MODE === "--check") {
  process.exit(check() ? 0 : 1);
} else if (MODE === "--hashes") {
  printHashes();
} else {
  await fetchAll();
  console.log("==> done");
}
