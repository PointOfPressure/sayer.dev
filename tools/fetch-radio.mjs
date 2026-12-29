#!/usr/bin/env node
/* Builds the radio's dial and checks it.

   /radio/ has two bands on it.

   Live is other people's stations, playing from their own transmitters. This
   is the one place on the site that does not serve what it plays, and it is
   here because the owner asked for it: the strip says so in one line and
   this file says so again. Nothing is downloaded, cached, proxied or
   re-served; the page opens the broadcaster's own url and that is the whole
   of it. Any station that stops answering stops being on the dial.

   Local is the site's own: Brine's set, the audition pool, the tower
   defence's, the breakcore mix and the ASMR library, all of which are pinned
   by tools/fetch-music.mjs and by hand, and nine stations that are generated
   in the page and weigh nothing.

   Every live station on the dial was checked from this machine, and
   docs/RADIO.md carries the table: the url, that it is https, that it sends
   an Access-Control-Allow-Origin header, and that it played for twenty
   seconds in chromium. The CORS header is not a nicety. A media element
   whose source is cross origin and not CORS clean is tainted, and a tainted
   element routed through WebAudio plays silence rather than reading as a
   flat line, so a station without that header cannot be crossfaded, levelled
   or drawn at all. Those are recorded as failures and are not shipped.

   This file used to fetch two thousand megabytes of music into
   music/radio/. It does not any more: the owner heard the result and said
   the selection had to go and the stations had to be real ones. What is left
   of the fetching is the sweep at the end, which removes anything still
   under music/radio/ so the deploy mirror drops it.

     tools/fetch-radio.mjs            write music/radio.json and docs/RADIO.md
     tools/fetch-radio.mjs --check    verify them, no network

   tools/fetch-music.mjs must have run first: the local band is built from
   its manifests so a track can sit on a station without a second copy. */
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync } from "fs";
import { join, dirname } from "path";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const MUSIC = join(ROOT, "music");
const OUT = join(MUSIC, "radio");
const DOC = join(ROOT, "docs/RADIO.md");
const MODE = process.argv[2] || "";
const TARGET_LUFS = -20;

/* The one line the strip carries, which is the exception being stated. */
const NOTE = "Live stations play from their own broadcasters. Local plays from this site.";

/* ---------- the live band ----------

   Grouped by what they sound like rather than by who runs them, because
   that is the order someone turning a dial wants. Every row was measured:
   see docs/RADIO.md. `cors` is whether the station sends the header, and
   every station here does, because one that does not cannot be played
   through the page's graph at all. `soma` is the SomaFM channel id, which is
   the only now playing feed on the dial that is public, https and CORS open.

   name, who, genre and the url are the station's own. */
const LIVE = [
  /* Ambient */
  { id: "soma-dronezone", name: "Drone Zone", who: "SomaFM", genre: "ambient", group: "Ambient",
    url: "https://ice1.somafm.com/dronezone-128-mp3", cors: true, soma: "dronezone" },
  { id: "soma-deepspaceone", name: "Deep Space One", who: "SomaFM", genre: "ambient", group: "Ambient",
    url: "https://ice1.somafm.com/deepspaceone-128-mp3", cors: true, soma: "deepspaceone" },
  { id: "soma-groovesalad", name: "Groove Salad", who: "SomaFM", genre: "ambient, electronic", group: "Ambient",
    url: "https://ice1.somafm.com/groovesalad-128-mp3", cors: true, soma: "groovesalad" },
  { id: "soma-doomed", name: "Doomed", who: "SomaFM", genre: "ambient, industrial", group: "Ambient",
    url: "https://ice1.somafm.com/doomed-128-mp3", cors: true, soma: "doomed" },
  /* Dark */
  { id: "soma-darkzone", name: "The Dark Zone", who: "SomaFM", genre: "ambient", group: "Dark",
    url: "https://ice1.somafm.com/darkzone-128-mp3", cors: true, soma: "darkzone" },
  { id: "nightride-horror", name: "Horrorsynth", who: "Nightride", genre: "horrorsynth", group: "Dark",
    url: "https://stream.nightride.fm/horrorsynth.mp3", cors: true },
  /* Late */
  { id: "soma-secretagent", name: "Secret Agent", who: "SomaFM", genre: "lounge", group: "Late",
    url: "https://ice1.somafm.com/secretagent-128-mp3", cors: true, soma: "secretagent" },
  { id: "soma-illstreet", name: "Illinois Street Lounge", who: "SomaFM", genre: "lounge", group: "Late",
    url: "https://ice1.somafm.com/illstreet-128-mp3", cors: true, soma: "illstreet" },
  { id: "soma-lush", name: "Lush", who: "SomaFM", genre: "electronic", group: "Late",
    url: "https://ice1.somafm.com/lush-128-mp3", cors: true, soma: "lush" },
  { id: "chillhop", name: "Chillhop", who: "FluxFM", genre: "lofi", group: "Late",
    url: "https://streams.fluxfm.de/Chillhop/mp3-320/streams.fluxfm.de/", cors: true },
  /* Jazz */
  { id: "tsfjazz", name: "TSF Jazz", who: "TSF", genre: "jazz", group: "Jazz",
    url: "https://tsfjazz.ice.infomaniak.ch/tsfjazz-high.mp3", cors: true },
  { id: "fm-jazz", name: "France Musique Jazz", who: "Radio France", genre: "jazz", group: "Jazz",
    url: "https://icecast.radiofrance.fr/francemusiquelajazz-midfi.mp3", cors: true },
  { id: "fip-jazz", name: "FIP Jazz", who: "Radio France", genre: "jazz", group: "Jazz",
    url: "https://icecast.radiofrance.fr/fipjazz-midfi.mp3", cors: true },
  { id: "soma-sonicuniverse", name: "Sonic Universe", who: "SomaFM", genre: "jazz", group: "Jazz",
    url: "https://ice1.somafm.com/sonicuniverse-128-mp3", cors: true, soma: "sonicuniverse" },
  { id: "wwoz", name: "WWOZ", who: "WWOZ New Orleans", genre: "new orleans", group: "Jazz",
    url: "https://wwoz-sc.streamguys1.com/wwoz-hi.mp3", cors: true },
  /* Classical */
  { id: "fmusique", name: "France Musique", who: "Radio France", genre: "classical", group: "Classical",
    url: "https://icecast.radiofrance.fr/francemusique-midfi.mp3", cors: true },
  { id: "fm-baroque", name: "France Musique Baroque", who: "Radio France", genre: "baroque", group: "Classical",
    url: "https://icecast.radiofrance.fr/francemusiquebaroque-midfi.mp3", cors: true },
  { id: "fm-classiqueplus", name: "France Musique Classique Plus", who: "Radio France", genre: "classical", group: "Classical",
    url: "https://icecast.radiofrance.fr/francemusiqueclassiqueplus-midfi.mp3", cors: true },
  { id: "fm-concerts", name: "France Musique Concerts", who: "Radio France", genre: "concerts", group: "Classical",
    url: "https://icecast.radiofrance.fr/francemusiqueconcertsradiofrance-midfi.mp3", cors: true },
  { id: "venice", name: "Venice Classic Radio", who: "Venice Classic", genre: "classical", group: "Classical",
    url: "https://uk2.streamingpulse.com/ssl/vcr1", cors: true },
  /* Written for film */
  { id: "fm-contemporaine", name: "France Musique Contemporaine", who: "Radio France", genre: "contemporary", group: "Written for film",
    url: "https://icecast.radiofrance.fr/francemusiquelacontemporaine-midfi.mp3", cors: true },
  { id: "cinemix", name: "Cinemix", who: "Cinemix", genre: "soundtrack", group: "Written for film",
    url: "https://kathy.torontocast.com:1825/stream", cors: true },
  /* Electronic */
  { id: "soma-beatblender", name: "Beat Blender", who: "SomaFM", genre: "electronic", group: "Electronic",
    url: "https://ice1.somafm.com/beatblender-128-mp3", cors: true, soma: "beatblender" },
  { id: "soma-cliqhop", name: "cliqhop idm", who: "SomaFM", genre: "electronic", group: "Electronic",
    url: "https://ice1.somafm.com/cliqhop-128-mp3", cors: true, soma: "cliqhop" },
  { id: "soma-defcon", name: "DEF CON Radio", who: "SomaFM", genre: "electronic, specials", group: "Electronic",
    url: "https://ice1.somafm.com/defcon-128-mp3", cors: true, soma: "defcon" },
  { id: "fip-electro", name: "FIP Electro", who: "Radio France", genre: "electronic", group: "Electronic",
    url: "https://icecast.radiofrance.fr/fipelectro-midfi.mp3", cors: true },
  { id: "frisky", name: "Frisky Radio", who: "Frisky", genre: "house", group: "Electronic",
    url: "https://stream.friskyradio.com/frisky_mp3_hi", cors: true },
  /* Synth */
  { id: "nightride", name: "Nightride FM", who: "Nightride", genre: "synthwave", group: "Synth",
    url: "https://stream.nightride.fm/nightride.mp3", cors: true },
  { id: "nightride-chill", name: "Chillsynth", who: "Nightride", genre: "chillsynth", group: "Synth",
    url: "https://stream.nightride.fm/chillsynth.mp3", cors: true },
  { id: "nightride-dark", name: "Darksynth", who: "Nightride", genre: "darksynth", group: "Synth",
    url: "https://stream.nightride.fm/darksynth.mp3", cors: true },
  /* Eighties and pop */
  { id: "soma-u80s", name: "Underground 80s", who: "SomaFM", genre: "alternative, electronic", group: "Eighties and pop",
    url: "https://ice1.somafm.com/u80s-128-mp3", cors: true, soma: "u80s" },
  { id: "soma-vaporwaves", name: "Vaporwaves", who: "SomaFM", genre: "electronic", group: "Eighties and pop",
    url: "https://ice1.somafm.com/vaporwaves-128-mp3", cors: true, soma: "vaporwaves" },
  { id: "soma-poptron", name: "PopTron", who: "SomaFM", genre: "alternative, pop", group: "Eighties and pop",
    url: "https://ice1.somafm.com/poptron-128-mp3", cors: true, soma: "poptron" },
  /* Rock */
  { id: "rp-rock", name: "Radio Paradise Rock", who: "Radio Paradise", genre: "rock", group: "Rock",
    url: "https://stream.radioparadise.com/rock-128", cors: true },
  { id: "fip-rock", name: "FIP Rock", who: "Radio France", genre: "rock", group: "Rock",
    url: "https://icecast.radiofrance.fr/fiprock-midfi.mp3", cors: true },
  { id: "soma-seventies", name: "Left Coast 70s", who: "SomaFM", genre: "70s, rock", group: "Rock",
    url: "https://ice1.somafm.com/seventies-128-mp3", cors: true, soma: "seventies" },
  { id: "soma-metal", name: "Metal Detector", who: "SomaFM", genre: "metal", group: "Rock",
    url: "https://ice1.somafm.com/metal-128-mp3", cors: true, soma: "metal" },
  /* World and roots */
  { id: "fip-monde", name: "FIP Monde", who: "Radio France", genre: "world", group: "World and roots",
    url: "https://icecast.radiofrance.fr/fipworld-midfi.mp3", cors: true },
  { id: "fip-reggae", name: "FIP Reggae", who: "Radio France", genre: "reggae", group: "World and roots",
    url: "https://icecast.radiofrance.fr/fipreggae-midfi.mp3", cors: true },
  { id: "soma-reggae", name: "Heavyweight Reggae", who: "SomaFM", genre: "reggae", group: "World and roots",
    url: "https://ice1.somafm.com/reggae-128-mp3", cors: true, soma: "reggae" },
  { id: "soma-suburbsofgoa", name: "Suburbs of Goa", who: "SomaFM", genre: "world", group: "World and roots",
    url: "https://ice1.somafm.com/suburbsofgoa-128-mp3", cors: true, soma: "suburbsofgoa" },
  { id: "soma-thistle", name: "ThistleRadio", who: "SomaFM", genre: "celtic, world", group: "World and roots",
    url: "https://ice1.somafm.com/thistle-128-mp3", cors: true, soma: "thistle" },
  { id: "fm-ocora", name: "France Musique Ocora", who: "Radio France", genre: "world", group: "World and roots",
    url: "https://icecast.radiofrance.fr/francemusiqueocoramonde-midfi.mp3", cors: true },
  /* Hip hop */
  { id: "soma-fluid", name: "Fluid", who: "SomaFM", genre: "electronic, hiphop", group: "Hip hop",
    url: "https://ice1.somafm.com/fluid-128-mp3", cors: true, soma: "fluid" },
  { id: "fip-hiphop", name: "FIP Hip Hop", who: "Radio France", genre: "hip hop", group: "Hip hop",
    url: "https://icecast.radiofrance.fr/fiphiphop-midfi.mp3", cors: true },
  /* Folk and country */
  { id: "soma-bootliquor", name: "Boot Liquor", who: "SomaFM", genre: "americana", group: "Folk and country",
    url: "https://ice1.somafm.com/bootliquor-128-mp3", cors: true, soma: "bootliquor" },
  { id: "soma-folkfwd", name: "Folk Forward", who: "SomaFM", genre: "folk, alternative", group: "Folk and country",
    url: "https://ice1.somafm.com/folkfwd-128-mp3", cors: true, soma: "folkfwd" },
  /* Eclectic */
  { id: "rp-main", name: "Radio Paradise", who: "Radio Paradise", genre: "eclectic", group: "Eclectic",
    url: "https://stream.radioparadise.com/mp3-128", cors: true },
  { id: "rp-mellow", name: "Radio Paradise Mellow", who: "Radio Paradise", genre: "mellow", group: "Eclectic",
    url: "https://stream.radioparadise.com/mellow-128", cors: true },
  { id: "fip", name: "FIP", who: "Radio France", genre: "eclectic", group: "Eclectic",
    url: "https://icecast.radiofrance.fr/fip-midfi.mp3", cors: true },
  { id: "fip-nouveautes", name: "FIP Nouveautes", who: "Radio France", genre: "new music", group: "Eclectic",
    url: "https://icecast.radiofrance.fr/fipnouveautes-midfi.mp3", cors: true },
  { id: "kexp", name: "KEXP", who: "KEXP Seattle", genre: "eclectic", group: "Eclectic",
    url: "https://kexp-mp3-128.streamguys1.com/kexp128.mp3", cors: true },
  { id: "kcrw-e24", name: "KCRW Eclectic24", who: "KCRW", genre: "eclectic", group: "Eclectic",
    url: "https://streams.kcrw.com/e24_mp3", cors: true },
  { id: "dublab", name: "dublab", who: "dublab", genre: "eclectic", group: "Eclectic",
    url: "https://dublab.out.airtime.pro/dublab_a", cors: true },
  /* Odd */
  { id: "soma-sf1033", name: "SF 10-33", who: "SomaFM", genre: "ambient, news", group: "Odd",
    url: "https://ice1.somafm.com/sf1033-128-mp3", cors: true, soma: "sf1033" },
  { id: "soma-7soul", name: "Seven Inch Soul", who: "SomaFM", genre: "oldies", group: "Odd",
    url: "https://ice1.somafm.com/7soul-128-mp3", cors: true, soma: "7soul" },
];

/* ---------- the local band ---------- */
const LOCAL = [
  { id: "the-mine", name: "The Mine", note: "Brine's soundtrack, out of the game.", kind: "borrow", from: "brine.json" },
  { id: "the-audition", name: "The Audition", note: "Pieces the mine turned down.", kind: "borrow", from: "pool.json" },
  { id: "hold-the-line", name: "Hold the Line", note: "The tower defence's music.", kind: "borrow", from: "td.json" },
  /* The mix is recut now and then and comes back a different length with a
     different running order, so nothing about it is written down here: the
     length is read from the peaks file published beside the audio and the
     running order from the cue sheet the build lifts out of the page. */
  { id: "the-mix", name: "The Mix", note: "Four hours of breakcore in one take.", kind: "stream",
    file: "/breakcore/mix.opus", peaks: "dist/breakcore/peaks.json", cues: "/breakcore/cues.json",
    artist: "Beatmatched in one take", credit: "A continuous mix. Every track in it is credited on /breakcore/." },
  /* The house mix, same shape. `optional` because it is published by
     ~/Music/personal-mix/publish.py and by nothing else: before the first
     render lands there is no waveform beside the audio to read the length
     from, and a station of unknown length is one that plays nothing. The dial
     carries it the moment that file exists, and both the build and the check
     count the stations the same way, so neither goes red in the meantime. */
  { id: "house", name: "Outsider House", note: "A long night of house, in one take.", kind: "stream",
    optional: true,
    file: "/personal/mix.opus", peaks: "dist/personal/peaks.json", cues: "/personal/cues.json",
    artist: "Mixed here", credit: "A continuous mix. Every record in it is credited on /personal/." },
  { id: "the-whisper", name: "The Whisper", note: "The ASMR library, end to end.", kind: "asmr", manifest: "/asmr/streams.json" },
  { id: "rain", name: "Rain", note: "Rain on glass and on a roof.", kind: "noise",
    beds: { "rain-glass": 0.62, "rain-roof": 0.44, "room-rain": 0.22 }, colour: "brown", level: 0.05 },
  { id: "wind", name: "Wind", note: "Wind, with nothing in it.", kind: "noise",
    beds: { wind: 0.72 }, colour: "brown", level: 0.06 },
  { id: "the-sea", name: "The Sea", note: "Surf and a river.", kind: "noise",
    beds: { surf: 0.6, river: 0.34 }, colour: "brown", level: 0.03 },
  { id: "brown", name: "Brown", note: "Six dB an octave.", kind: "noise", beds: {}, colour: "brown", level: 0.5 },
  { id: "pink", name: "Pink", note: "Three dB an octave.", kind: "noise", beds: {}, colour: "pink", level: 0.42 },
  { id: "white", name: "White", note: "Flat and unfriendly.", kind: "noise", beds: {}, colour: "white", level: 0.32 },
  { id: "drone", name: "Drone", note: "One chord, moved slowly.", kind: "drone" },
  { id: "bytebeat", name: "Bytebeat", note: "One line of arithmetic, played as samples.", kind: "bytebeat" },
  { id: "numbers", name: "Numbers", note: "An ident, a tone, and a list of numbers.", kind: "numbers" }
];

/* A local station may be optional: it points at a file this repository does
   not write, and until that file is there the station is not on the dial.
   build() and check() both count the stations through this, so a missing one
   is never a mismatch between the table and the manifest. */
const localNow = () => LOCAL.filter(c => !(c.optional && !existsSync(join(ROOT, c.peaks))));

/* Which of the jukebox's own tracks sit on which local station. */
const FROM_JUKEBOX = {};

/* ---------- the manifest ---------- */

const CREDIT = [
  "\"{title}\" Kevin MacLeod (incompetech.com). Licensed under Creative Commons: By Attribution 4.0. https://creativecommons.org/licenses/by/4.0/",
  "{title}. {artist}. Musopen recording on archive.org, {licence}.",
  "{credit}"
];

function readSet(name) {
  const p = join(MUSIC, name);
  if (!existsSync(p)) { throw new Error(`music/${name} is missing. Run tools/fetch-music.mjs first.`); }
  return JSON.parse(readFileSync(p, "utf8"));
}

function build() {
  const artists = [], lics = [];
  const idx = (arr, v, eq) => {
    for (let i = 0; i < arr.length; i++) { if (eq(arr[i], v)) { return i; } }
    arr.push(v); return arr.length - 1;
  };
  const artistIdx = a => idx(artists, a, (x, y) => x === y);
  const licIdx = l => idx(lics, l, (x, y) => x.name === y.name);

  const tracks = [];
  const byId = new Map();
  const add = (t) => {
    if (byId.has(t.id)) {
      const was = tracks[byId.get(t.id)];
      if (was.f !== t.file) { throw new Error(`two pieces answer to ${t.id}: ${was.f} and ${t.file}`); }
      return byId.get(t.id);
    }
    tracks.push({
      f: t.file, t: t.title, a: artistIdx(t.artist),
      l: licIdx({ name: t.licence, url: t.licenceUrl }),
      s: t.seconds, g: t.lufs, c: 2, r: t.credit
    });
    byId.set(t.id, tracks.length - 1);
    return tracks.length - 1;
  };

  const juke = new Map(readSet("tracks.json").map(t => [t.id, t]));
  const borrowed = { "brine.json": readSet("brine.json"), "td.json": readSet("td.json"), "pool.json": readSet("pool.json") };

  const out = {
    v: 2, lufs: TARGET_LUFS, note: NOTE, credit: CREDIT,
    bands: [{ id: "live", name: "Live" }, { id: "local", name: "Local" }],
    artists, lic: lics, tracks, channels: []
  };

  const ids = new Set();
  for (const s of LIVE) {
    if (ids.has(s.id)) { throw new Error(`two stations answer to ${s.id}`); }
    ids.add(s.id);
    if (!/^https:\/\//.test(s.url)) { throw new Error(`${s.id} is not https: ${s.url}`); }
    if (!s.cors) { throw new Error(`${s.id} sends no CORS header, so it would play silence`); }
    if (/\.m3u8(\?|$)/.test(s.url)) { throw new Error(`${s.id} is HLS and no hls.js is bundled: give it a direct stream or leave it off`); }
    out.channels.push({ id: s.id, name: s.name, band: "live", kind: "live", group: s.group,
                        url: s.url, who: s.who, genre: s.genre, cors: true, ...(s.soma ? { soma: s.soma } : {}) });
  }

  for (const c of localNow()) {
    const ch = { id: c.id, name: c.name, note: c.note, band: "local", kind: c.kind, who: "this site",
                 group: (c.kind === "borrow" || c.kind === "stream" || c.kind === "asmr") ? "The site's own" : "Generated here" };
    if (c.kind === "borrow") {
      const list = [];
      for (const t of borrowed[c.from]) { list.push(add(t)); }
      for (const id of (FROM_JUKEBOX[c.id] || [])) {
        const t = juke.get(id);
        if (!t) { throw new Error(`${c.id} wants the jukebox track ${id}`); }
        list.push(add(t));
      }
      ch.kind = "tracks";
      ch.t = list;
      ch.s = list.reduce((a, i) => a + tracks[i].s, 0);
    } else if (c.kind === "stream") {
      ch.file = c.file; ch.cues = c.cues; ch.artist = c.artist; ch.r = c.credit;
      const pk = join(ROOT, c.peaks);
      if (existsSync(pk)) { ch.s = Math.round(JSON.parse(readFileSync(pk, "utf8")).dur || 0); }
      if (!ch.s) { throw new Error(`${c.id}: ${c.peaks} did not say how long the mix is`); }
    } else if (c.kind === "asmr") {
      ch.manifest = c.manifest;
      const ap = join(ROOT, "dist/asmr/streams.json");
      if (existsSync(ap)) {
        const a = JSON.parse(readFileSync(ap, "utf8"));
        const ks = Object.keys(a);
        ch.s = Math.round(ks.reduce((n, k) => n + (a[k].dur || 0), 0));
        ch.n = ks.length;
      }
    } else if (c.kind === "noise") {
      ch.beds = c.beds; ch.colour = c.colour; ch.level = c.level;
    }
    out.channels.push(ch);
  }

  /* the fetched stations are gone; anything still under music/radio/ is two
     gigabytes the mirror would keep serving */
  let dropped = 0, files = 0;
  if (existsSync(OUT)) {
    for (const g of readdirSync(OUT)) {
      const p = join(OUT, g);
      if (!statSync(p).isDirectory()) { continue; }
      for (const f of readdirSync(p)) {
        dropped += statSync(join(p, f)).size; files++;
      }
      rmSync(p, { recursive: true });
      console.log(`==> removing music/radio/${g}, nothing on the dial plays it`);
    }
  }
  mkdirSync(OUT, { recursive: true });

  writeFileSync(join(MUSIC, "radio.json"), JSON.stringify(out) + "\n");
  writeDoc(out);
  const size = statSync(join(MUSIC, "radio.json")).size;
  console.log(`${out.channels.length} stations, ${LIVE.length} live and ${localNow().length} local, ` +
              `${tracks.length} local tracks, radio.json ${(size / 1024).toFixed(0)} kB`);
  if (files) { console.log(`dropped ${files} files, ${(dropped / 1048576).toFixed(1)} MiB, from music/radio/`); }
}

/* ---------- docs/RADIO.md ---------- */

/* What tools/radio-test.mjs measured, engine by engine: six seconds of the
   page playing each station in chromium, Firefox, WebKit and Brave Origin,
   with currentTime read off the element at the end. Absent until the test
   has been run. */
const RESULTS = join(ROOT, "tools/radio-results.json");
function results() {
  if (!existsSync(RESULTS)) { return null; }
  try { return JSON.parse(readFileSync(RESULTS, "utf8")); } catch (e) { return null; }
}
const ENGINES = ["chromium", "firefox", "webkit", "brave"];
function cell(r) {
  if (!r) { return "not run"; }
  if (r.ok) { return `${r.t.toFixed(1)} s${r.direct ? " (direct)" : ""}`; }
  return `no: ${r.why || "silent"}`;
}

function writeDoc(man) {
  const R = results();
  const L = [];
  L.push("# The radio");
  L.push("");
  L.push("Every station on `/radio/`. This file is written by `tools/fetch-radio.mjs`,");
  L.push("which is also where the tables live; edit them there and run it.");
  L.push("");
  L.push("## Live");
  L.push("");
  L.push("Other people's stations, playing from their own transmitters. This is the one");
  L.push("place on the site that does not serve what it plays. Nothing is downloaded,");
  L.push("cached or proxied: the page opens the broadcaster's own url.");
  L.push("");
  L.push("Every row was played through the page itself by `tools/radio-test.mjs`: the");
  L.push("station's own row is pressed, six seconds pass, and the element's `currentTime`");
  L.push("has to have moved with `readyState` at 3 or more. A `play()` that resolved is");
  L.push("not counted; only time that passed on the element is. The four columns are");
  L.push("chromium, Firefox and WebKit from Playwright and Brave Origin from");
  L.push("`/usr/bin/brave-origin-stable` with its default shields, and the number is how");
  L.push("far the element got in those six seconds. `direct` means the station played");
  L.push("outside the WebAudio graph, which is what the page does when the CORS load");
  L.push("fails, and on every phone. The spectrum the meter draws was read too: in");
  L.push("chromium, WebKit and Brave it was above 200 of 255 on every station that");
  L.push("played, WebKit with the page's volume at nought, since the analyser sits before");
  L.push("the volume. Firefox is run with a null audio sink to keep this machine's");
  L.push("speakers quiet, which leaves its AudioContext suspended and the analyser at 0;");
  L.push("Firefox with its real sink and the volume at nought read 248 on Drone Zone, so");
  L.push("that column is the rig's casualty and not the page's.");
  L.push("");
  L.push("`cors` is whether the station sends an Access-Control-Allow-Origin header. A");
  L.push("cross origin element without one cannot go through the analyser, so the page");
  L.push("plays it directly and the meter shows the stream's health instead of its");
  L.push("spectrum. None of the stations is HLS, so no hls.js is bundled; a `.m3u8`");
  L.push("url in the table fails the build.");
  L.push("");
  if (R && R.at) { L.push(`Measured ${R.at.slice(0, 16).replace("T", " ")} UTC.`); L.push(""); }
  L.push("| station | who | group | genre | cors | chromium | firefox | webkit | brave | url |");
  L.push("|---|---|---|---|---|---|---|---|---|---|");
  for (const s of LIVE) {
    const cols = ENGINES.map(e => cell(R && R.engines && R.engines[e] && R.engines[e][s.id]));
    L.push(`| ${s.name} | ${s.who} | ${s.group} | ${s.genre} | yes | ${cols.join(" | ")} | \`${s.url}\` |`);
  }
  if (R && R.engines) {
    L.push("");
    const tot = ENGINES.map(e => {
      const rows = R.engines[e] || {};
      const n = LIVE.filter(s => rows[s.id] && rows[s.id].ok).length;
      return `${n} of ${LIVE.length} in ${e}`;
    });
    L.push("Playing: " + tot.join(", ") + ".");
    if (R.os) {
      L.push("");
      L.push("Inside SayerOS, in Brave Origin, the taskbar's play button was pressed once on a");
      L.push(`cold desktop: ${R.os.ok ? `the radio window opened and ${R.os.station} had reached ${R.os.t.toFixed(1)} s six seconds later` : `it did not play (${R.os.why || "silent"})`}.`);
    }
    if (R.page) {
      const parts = [];
      for (const e of Object.keys(R.page)) { const r = R.page[e]; parts.push(`${e}: ${r.ok ? `${r.station} at ${r.t.toFixed(1)} s` : `no, ${r.why || "silent"}`}`); }
      L.push("");
      L.push("The page's own play button, first click, cold profile: " + parts.join("; ") + ".");
    }
    if (R.iphone) {
      L.push("");
      L.push(`On the iPhone 13 WebKit profile (390 by 664, touch): ${R.iphone.ok ? `${R.iphone.station} at ${R.iphone.t.toFixed(1)} s after the first tap` : `no, ${R.iphone.why || "silent"}`}; ` +
             `widest element ${R.iphone.wide || 0} px past the viewport; ${R.iphone.rows} station rows on the page.`);
    }
  }
  L.push("");
  L.push("## Local");
  L.push("");
  L.push("The site's own material and the stations generated in the page.");
  L.push("");
  L.push("| station | plays | material |");
  L.push("|---|---|---|");
  for (const c of man.channels) {
    if (c.band !== "local") { continue; }
    const len = c.s ? `${(c.s / 3600).toFixed(1)} h` : "no end";
    const what = c.kind === "tracks" ? `${c.t.length} pieces`
      : c.kind === "stream" ? "one mix"
      : c.kind === "asmr" ? `${c.n || 0} recordings`
      : "generated in the page";
    L.push(`| ${c.name} | ${len} | ${what} |`);
  }
  L.push("");
  L.push("## When a browser will not fetch them");
  L.push("");
  L.push("A live station is somebody else's transmitter, and a browser can be told to");
  L.push("refuse other people's audio. The page does not sit in silence when that");
  L.push("happens. A station that errors, or has not moved its clock nine seconds after");
  L.push("it was asked for, is tried once more (outside the graph first, in case the CORS");
  L.push("header is what went), then its row is marked and the dial moves on. Three dead");
  L.push("in a row and the local band comes on, which needs nothing but this site, with");
  L.push("the browser named when it is the one saying no:");
  L.push("");
  L.push("> Nothing live answers here. Turn Shields off for this site. Local is playing.");
  L.push("");
  if (R && R.blocked) {
    const parts = Object.keys(R.blocked).map(e => {
      const b = R.blocked[e];
      return `${e} ${b.ok ? `landed on The Mine ${(b.landedMs / 1000).toFixed(1)} s after the press and was at ${(b.t || 0).toFixed(1)} s` : `did not (${b.line})`}`;
    });
    L.push("Measured with every cross site request refused, one press of play:");
    for (const p of parts) { L.push(`- ${p}`); }
    L.push("");
  }
  if (R && (R.osStrict || R.pageStrict)) {
    L.push("Autoplay was not switched off for the taskbar and first click checks marked");
    L.push("strict: chromium and Brave decided for themselves whether the press counted.");
    if (R.osStrict) { L.push(`Strict taskbar: ${R.osStrict.ok ? `${R.osStrict.station} at ${R.osStrict.t.toFixed(1)} s` : `no, ${R.osStrict.why || "silent"}`}.`); }
    if (R.pageStrict) {
      L.push("Strict first click: " + Object.keys(R.pageStrict).map(e => `${e} ${R.pageStrict[e].ok ? "played" : "did not, " + (R.pageStrict[e].why || "silent")}`).join(", ") + ".");
    }
    L.push("");
  }
  L.push("## What was tried and did not go in");
  L.push("");
  for (const f of FAILED) { L.push(`- **${f.name}**, \`${f.url}\`: ${f.why}`); }
  L.push("");
  writeFileSync(DOC, L.join("\n") + "\n");
}

/* Everything that was measured and refused, so a station is never quietly
   dropped and never quietly tried again. */
const FAILED = [
  { name: "NTS 1 and NTS 2", url: "https://stream-relay-geo.ntslive.net/stream",
    why: "the relay answers 200 with a content type of text/html and chromium will not decode it. " +
         "The mixtape host and a client query string were tried and give the same media error 4." },
  { name: "WFMU", url: "https://stream0.wfmu.org/freeform-128k",
    why: "media error 4 on every one of the four stream names their site offers, including freeform-high.mp3." },
  { name: "Rinse FM", url: "https://admin.stream.rinse.fm/proxy/rinse_uk/stream",
    why: "sends no Access-Control-Allow-Origin header, so the element would be tainted and the graph would play silence. It also failed to decode." },
  { name: "WBGO", url: "https://wbgo.streamguys1.com/wbgo128",
    why: "the certificate on that host does not cover it, so the connection cannot be made from an https page." },
  { name: "KUTX and KUVO", url: "https://kut.streamguys1.com/kutx-web",
    why: "same certificate problem as WBGO, and KUVO's path is a 404." },
  { name: "Jazz24", url: "https://live.amperwave.net/direct/ppm-jazz24mp3-ibc1",
    why: "404. Their published direct url is a playlist rather than a stream." },
  { name: "Venice Classic Radio and Kohina", url: "http://",
    why: "the owner's old list carried these over plain http, which an https page cannot play. " +
         "Venice Classic has an https host now and is on the dial; Kohina has none and is not." },
  { name: "BBC Radio 6 Music", url: "https://stream.live.vc.bbcmedia.co.uk/bbc_6music",
    why: "answers with html, not audio. The BBC serve their radio as DASH and HLS behind their own player." },
  { name: "Radio Caroline and Nectarine", url: "https://sc6.radiocaroline.net/stream",
    why: "certificate mismatch and a host that does not resolve." },
  { name: "Radio Swiss Jazz, Classic and Pop", url: "https://stream.srg-ssr.ch/m/rsj/mp3_128",
    why: "all three played for twenty seconds, and all three got there by redirecting to plain http on a " +
         "livestreaming node, which an https page will not follow. Their direct https node hostnames do " +
         "work, but the redirector hands out a different node each time and pinning one is a station that " +
         "breaks quietly. France Musique Jazz, France Musique Concerts and PopTron took their places." }
];

/* ---------- --check ---------- */

function check() {
  let bad = 0;
  const mp = join(MUSIC, "radio.json");
  let man = null;
  if (!existsSync(mp)) { console.log("    MISSING music/radio.json"); bad++; }
  else {
    try { man = JSON.parse(readFileSync(mp, "utf8")); } catch (e) { console.log("    music/radio.json does not parse"); bad++; }
  }
  if (man) {
    if (man.channels.length !== LIVE.length + localNow().length) {
      console.log(`    radio.json lists ${man.channels.length} stations, the tables have ${LIVE.length + localNow().length}`); bad++;
    }
    for (const c of man.channels) {
      if (c.kind === "live") {
        if (!/^https:\/\//.test(c.url)) { console.log(`    ${c.id} is not https`); bad++; }
        if (!c.cors) { console.log(`    ${c.id} has no CORS header recorded`); bad++; }
      } else if (c.kind === "tracks" && !c.t.length) { console.log(`    ${c.id} has no tracks`); bad++; }
    }
    /* the local band points at files fetch-music.mjs pinned; one that is not
       on disk would be a dead station */
    for (const t of man.tracks) {
      if (!existsSync(join(ROOT, t.f.slice(1)))) { console.log(`    radio.json points at ${t.f}, which is not there`); bad++; }
    }
  }
  /* nothing should be left under music/radio/ now that the dial is live */
  let stray = 0;
  if (existsSync(OUT)) {
    for (const g of readdirSync(OUT)) {
      const p = join(OUT, g);
      if (statSync(p).isDirectory()) { stray += readdirSync(p).length; }
    }
  }
  if (stray) { console.log(`    ${stray} files still under music/radio/, run tools/fetch-radio.mjs`); bad++; }
  console.log(`    ${LIVE.length} live stations, ${localNow().length} local, ${bad ? bad + " problems" : "all match"}`);
  return bad === 0;
}

if (MODE === "--check") {
  process.exit(check() ? 0 : 1);
} else {
  build();
  console.log("==> done");
}
