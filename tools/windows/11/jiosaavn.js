/* The music app's back end, pointed at this site's own jukebox.

   Upstream talks to dev.saavn.me and streams from saavncdn.com, and the
   album art comes from there too. None of that can be hosted here, so the
   client is replaced with one that reads a catalogue built at fetch time
   from tools/windows/tracks.json: the same open-licensed tracks the site's
   jukebox plays, served from /music/ on this origin.

   The interface is the one src/.../spotify.jsx already calls, so the app
   itself is untouched: fetchSong, fetchSongs, mapToSong, getAlbum,
   searchQuery, getDefault and the pure helpers, which are kept as upstream
   wrote them. A song here is the shape upstream's API returned, so the
   component's field names still line up.

   It replaces src/containers/applications/apps/assets/jiosaavn.js
   wholesale. tools/fetch-windows.mjs writes jukebox.json beside it. */
import jukebox from "./jukebox.json";

const { floor, random } = Math;

const byId = {};
for (var i = 0; i < jukebox.songs.length; i++) {
  byId[jukebox.songs[i].song_id] = jukebox.songs[i];
}

const later = (value) => new Promise((resolve) => setTimeout(() => resolve(value), 0));

class Jukebox {
  constructor() {
    this.defaultSongs = jukebox.songs.map((s) => s.song_id);
    this.dfdata = [this.mapToSong(jukebox.songs[0])];
  }

  fetchSong(pid) {
    if (typeof pid == "object") { pid = pid[0]; }
    return later(byId[pid] || jukebox.songs[0]);
  }

  fetchSongs(pids) {
    if (typeof pids != "object") { pids = [pids]; }
    return later(pids.map((p) => byId[p]).filter(Boolean));
  }

  mapToSong(obj) {
    return {
      id: obj.song_id,
      album: obj.album_name,
      albumArt: obj.song_image,
      name: obj.song_name,
      artist: obj.song_artist,
      duration: obj.song_duration,
      src:
        obj.download_links && (obj.download_links[1] || obj.download_links[0]),
    };
  }

  getAlbum(id) {
    var album = jukebox.albums.filter((a) => a.id == id)[0] || jukebox.albums[0];
    return later({
      ...album,
      songs: album.data.map((p) => byId[p]).filter(Boolean),
    });
  }

  searchQuery(query) {
    if (query.length < 1) { return; }
    var q = query.toLowerCase();
    var hit = (s) =>
      (s.song_name + " " + s.song_artist + " " + s.album_name)
        .toLowerCase()
        .includes(q);
    return later({
      songs: {
        data: jukebox.songs.filter(hit).map((s) => ({
          id: s.song_id,
          title: s.song_name,
          image: s.song_image,
          description: s.song_artist,
        })),
      },
      albums: {
        data: jukebox.albums
          .filter((a) => (a.album_name + " " + a.album_artist).toLowerCase().includes(q))
          .map((a) => ({
            id: a.id,
            title: a.album_name,
            image: a.album_image,
            music: a.album_artist,
          })),
      },
    });
  }

  getDefault() {
    return later([
      this.mapToSong(
        jukebox.songs[floor(random() * jukebox.songs.length)],
      ),
    ]);
  }

  /* ---- upstream's helpers, unchanged: they are arithmetic, not network ---- */

  formatTime(sec) {
    if (!sec) return "0:00";
    var res = floor(sec / 60);
    res += ":";
    sec %= 60;
    if (sec < 10) res += "0";
    res += sec;

    return res;
  }

  formatPeriod(sec) {
    if (!sec) return "";
    var res = "",
      h = floor(sec / 3600);
    if (h != 0) res += h + " hr ";
    sec = sec % 3600;
    res += floor(sec / 60) + " min ";
    sec %= 60;
    res += sec + " sec";
    return res;
  }

  shuffle(arr) {
    var currentIndex = arr.length,
      temporaryValue,
      randomIndex;
    while (0 !== currentIndex) {
      randomIndex = floor(random() * currentIndex);
      currentIndex -= 1;
      temporaryValue = arr[currentIndex];
      arr[currentIndex] = arr[randomIndex];
      arr[randomIndex] = temporaryValue;
    }
    return arr;
  }

  mixQueue(n) {
    var arr = [];
    for (var i = 0; i < n; i++) arr.push(i);
    var brr = this.shuffle([...arr]);
    for (var i = 0; i < n; i++) arr[brr[i]] = brr[(i + 1) % n];

    return arr;
  }

  sliceArr(arr, i) {
    return arr.slice(i + 1, arr.length).concat(arr.slice(0, i));
  }
}

export default new Jukebox();
