#!/usr/bin/env node
/* Fetches /windows/: the open source browser recreations of Windows, built
   here and served from here.

   Three people rebuilt a Windows desktop in a browser and put the source
   out under a licence that lets anybody run it. This script clones each one
   at a pinned commit, builds it, and writes the built site into windows/,
   which deploy.sh mirrors to dist/windows/. The page at /windows/ then puts
   the chosen one in the site's frame as a same-origin document.

     windows/xp/   ShizukuIchi/winXP, MIT
     windows/11/   blueedgetechno/win11React, CC0-1.0

   A third, yashash-pugalia/win11-svelte, was built and measured and is not
   shipped. It is a second Windows 11, lighter and drawn with Fluent's own
   components, and the two things it has that the React one does not are a
   VS Code window that frames stackblitz.com and an Edge window that frames
   whatever address is typed into it. Both have to go under the rule this
   page is built on, and what is left is eight apps against the React one's
   fourteen, with a store that has nothing in it. A second copy of the same
   desktop, smaller, is not worth 10.7 MB.

   ---- what "hosted by us" costs ----

   None of the three is self-contained as published, and that is the whole
   of the work here. Between them they load Google Fonts, Google Analytics,
   a Discord chat widget, a Sentry endpoint, a wallpaper from imgur, album
   art and audio from an Indian streaming CDN, a GitHub star button, a store
   catalogue from raw.githubusercontent.com, news photographs from a dozen
   newspapers, weather icons from a service that shut down in 2021, and
   frames pointed at Google, Bing, YouTube, StackBlitz and jspaint. Every
   one of those hands a visitor's address to somebody else, which is the one
   thing this page promises never to do.

   So each of them is patched before it is built. The patch table below is
   the whole list, every entry asserted: a `sub` patch says how many times
   its text must occur and stops the fetch if the count has moved, and a
   `swap` patch names the sha256 of the file it replaces. An upstream commit
   that has changed under one of these cannot ship quietly.

   Three of the windows are not removed but rewired, because a same-origin
   answer existed:

     the browser  reaches this site's own pages and refuses anything else
     the store    sells this site's own games, and an installed one opens
                  in a window on the desktop
     the music    plays the site's own jukebox, the open-licensed tracks
                  tools/fetch-music.mjs pins, straight off /music/

   Four smaller things follow from the page being this site's rather than
   its authors': XP boots to an empty desktop instead of four windows
   already open, the 11 account is called sayer, its picture is the site's
   own mark, and the About window no longer opens itself over the desktop
   the first time anybody arrives.

   The XP desktop's wallpaper is the one thing here that is drawn rather
   than fetched. Every recreation links to Microsoft's own photograph, which
   is not ours to serve, so tools/windows/xp/hills.svg is an original: four
   curves and some gradients, 2.5 kB, and it is what the page ships.

   ---- the guarantee ----

   After the patches, each build's entry document carries a
   Content-Security-Policy that names this origin and nothing else. That is
   the backstop, not the plan: the patches are what stop the requests, and
   the policy is what stops a request nobody thought of. --check verifies
   the policy is there.

   ---- why the entry document is start.html ----

   deploy.sh mirrors every fetched tree with `rsync --exclude=index.html`,
   because /os/ is both a fetched tree and a page and the mirror was
   deleting the page. rsync matches a bare pattern at every depth, so an
   index.html inside a build would never reach dist/ either. Each build's
   entry document is therefore renamed to start.html, which is what
   /windows/ frames, and windows/index.html stays free for the page.

   ---- reproducibility ----

   Each repository is pinned by the sha256 of the tar inside GitHub's
   archive, not of the .tar.gz: the tar's contents are fixed by the commit,
   while the gzip layer has been re-tuned by GitHub before now. Both are
   recorded; the tar is what is enforced. Installs are `npm ci` or
   `yarn --frozen-lockfile` against the committed lock file, and all three
   builds were checked to be byte-for-byte identical across runs on the
   pinned toolchain (node 22, npm 10), so the shipped files are pinned by
   hash too and --check verifies them without a network.

     tools/fetch-windows.mjs           fetch, build, verify, write windows/
     tools/fetch-windows.mjs --check   verify windows/ against the pins
     tools/fetch-windows.mjs --hashes  print the pin tables after a fetch
     tools/fetch-windows.mjs --pages   refresh the two committed snapshots

   The store and the widget pane read this site, and the music app reads the
   jukebox, but neither reads src/data/manifest.json or music/ at build
   time: both read a committed snapshot under tools/windows/. That is on
   purpose. A build whose inputs move every time a game is added is a build
   whose pinned hashes go stale on an unrelated commit, and --check runs on
   every deploy. --pages rewrites the snapshots when they should move, and
   the fetch is rerun then and not otherwise.

   The work directory keeps the archives and one installed node_modules per
   project, so a second run is an extract and a build rather than another
   1,671 packages. WORK=/some/dir overrides it. */
import { createHash } from "crypto";
import { execFileSync } from "child_process";
import {
  readFileSync, writeFileSync, mkdirSync, rmSync, existsSync,
  readdirSync, statSync, cpSync, symlinkSync
} from "fs";
import { join, dirname, relative } from "path";
import { gunzipSync } from "zlib";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "windows");
const CONF = join(ROOT, "tools", "windows");
const WORK = process.env.WORK || "/tmp/windows-fetch";
const LIMIT = 25 * 1024 * 1024;
const MODE = process.argv[2] || "";

/* Everything the document may reach, which is here. `frame-src 'self'`
   matters most: the browser window and an installed store app are both
   frames, and this is what stops one being pointed off site. 'unsafe-eval'
   is React's development-time need that survives into one vendored library;
   'unsafe-inline' is styled-components, which writes its rules into a
   <style> tag at run time. */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self'",
  "frame-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'"
].join("; ");

/* Absolute urls that survive into a build without being fetched: XML
   namespaces, licence headers, and the addresses a library prints in an
   error message. Anything else found in the built output is reported. */
const INERT = [
  "http://www.w3.org/", "https://www.w3.org/", "http://ns.adobe.com/",
  "http://www.apache.org/", "http://www.inkscape.org/", "http://purl.org/",
  "http://creativecommons.org/", "https://creativecommons.org/",
  "http://schemas.microsoft.com/", "http://www.microsoft.com/",
  "http://crl.microsoft.com/", "https://www.microsoft.com/",
  "http://sodipodi.sourceforge.net/", "http://www.lineto.com/",
  "https://reactjs.org/", "https://fb.me/", "http://fb.me/",
  "https://redux.js.org/", "https://github.com/", "https://opensource.org/",
  "https://www.gnu.org/", "http://opensource.org/", "https://tools.ietf.org/",
  "http://feross.org", "https://feross.org", "http://jedwatson.github.io",
  "https://stuk.github.io", "https://webamp.org", "http://musicbrainz.org",
  "https://vecta.io/nano", "http://localhost", "https://localhost",
  "https://developer.mozilla.org/", "http://www.opensource.org/",
  "https://unlicense.org", "http://unlicense.org", "https://yarnpkg.com/",
  "https://nodejs.org/", "https://vitejs.dev/", "https://svelte.dev/",
  "https://es.wikipedia.org/wiki/Licencia"
];

/* ------------------------------------------------------------------ *
 *  the three projects                                                 *
 * ------------------------------------------------------------------ */

const PROJECTS = [
  /* ---------------------------------------------------------- XP ---- */
  {
    id: "xp",
    title: "Windows XP",
    repo: "ShizukuIchi/winXP",
    sha: "856bb554b3667f62078010b4cee10cc2645761e1",
    licence: "MIT",
    licenceFile: "LICENSE",
    /* yarn.lock is the only lock file the repository carries, so yarn is
       what can install it reproducibly */
    install: ["npx", "--yes", "yarn@1.22.22", "install", "--frozen-lockfile"],
    build: ["npx", "react-scripts", "build"],
    /* CRA writes absolute urls from `homepage`; "." makes every reference
       relative, which is what a build served from /windows/xp/ needs.
       GENERATE_SOURCEMAP drops a 3.4 MB map nobody loads. */
    /* DISABLE_ESLINT_PLUGIN: the repository lints with prettier as an error
       rule, so a generated file whose quotes are the wrong shape fails the
       build. The lint is the author's house style, not a check on us. */
    env: {
      CI: "false", GENERATE_SOURCEMAP: "false",
      INLINE_RUNTIME_CHUNK: "false", DISABLE_ESLINT_PLUGIN: "true"
    },
    built: "build",
    copy: [
      ["xp/hills.svg", "src/assets/hills.svg"],
      ["xp/wordmark.svg", "src/components/Google/wordmark.svg"],
      ["xp/wordmark-small.svg", "src/components/Google/wordmark-small.svg"]
    ],
    patches: [
      /* CRA resolves %PUBLIC_URL% from this */
      { file: "package.json", from: '"homepage": "https://winxp.now.sh",', to: '"homepage": ".",', count: 1 },

      /* XP opens Internet Explorer, Minesweeper, Winamp and My Computer over
         each other the moment it boots, which is four windows in the way of
         a desktop nobody has seen yet. The list stays, because the start
         menu and the desktop icons open the same four from it; what changes
         is that none of them is open to begin with. */
      { file: "src/WinXP/index.js", from: "  apps: defaultAppState,", to: "  apps: [],", count: 1 },

      /* the desktop wallpaper, and the font the desktop asks Google for.
         Tahoma is the face XP actually used and every machine that matters
         has it or a metric stand-in; Noto Sans was the fallback and is not
         worth a webfont request we would then have to host. */
      { file: "src/WinXP/index.js", from: "  @import url('https://fonts.googleapis.com/css?family=Noto+Sans');\n", to: "", count: 1 },
      { file: "src/WinXP/index.js", from: "  font-family: Tahoma, 'Noto Sans', sans-serif;", to: "  font-family: Tahoma, Verdana, DejaVu Sans, sans-serif;", count: 1 },
      { file: "src/WinXP/index.js", from: "  background: url(https://i.imgur.com/Zk6TR5k.jpg) no-repeat center center fixed;", to: "  background: url(${hills}) no-repeat center center fixed;", count: 1 },
      { file: "src/WinXP/index.js", from: "import styled, { keyframes } from 'styled-components';", to: "import styled, { keyframes } from 'styled-components';\nimport hills from 'assets/hills.svg';", count: 1 },

      /* the CJK webfont, also from Google, for text this build never shows */
      { file: "src/assets/font.css", from: "@import url(https://fonts.googleapis.com/earlyaccess/notosanstc.css);\n", to: "", count: 1 },
      { file: "src/assets/font.css", from: "  font-family: 'Noto Sans TC', sans-serif;", to: "  font-family: Tahoma, Verdana, DejaVu Sans, sans-serif;", count: 1 },

      /* the social card image, which is on imgur */
      { file: "public/index.html", from: '    <meta name="og:image" content="https://i.imgur.com/4miokE2.jpg" />\n', to: "", count: 1 },

      /* My Computer's sidebar: a GitHub star button in a frame, a Medium
         icon from a stock icon CDN, and the author's avatar from an osu!
         server. The links they sit beside are kept, because a link is not
         a load. */
      { file: "src/WinXP/apps/MyComputer/index.js", from: `                  <iframe
                    title="ghbtn"
                    style={{ margin: '0 0 3px -1px', height: '30px' }}
                    src="https://ghbtns.com/github-btn.html?user=ShizukuIchi&repo=winXP&type=star&count=true&size=large"
                    frameBorder="0"
                    scrolling="0"
                    width="170px"
                    height="20px"
                  />
`, to: "", count: 1 },
      { file: "src/WinXP/apps/MyComputer/index.js", from: `                  <img
                    className="com__content__left__card__img"
                    src="https://cdn.iconscout.com/icon/free/png-256/medium-1425876-1205067.png"
                    alt="control"
                  />
`, to: "", count: 1 },
      { file: "src/WinXP/apps/MyComputer/index.js", from: `                  <img
                    className="com__content__right__card__img"
                    src="https://a.ppy.sh/2926513_1448497605.png"
                    alt="control"
                  />
`, to: "", count: 1 },

      /* Internet Explorer opens a hand-drawn Google. The page itself is
         local; the wordmark and the microphone beside the box are Google's
         own images, served by Google. Both are drawn here instead. */
      { file: "src/components/Google/Main.js", from: "import smile from './smile.svg';", to: "import smile from './smile.svg';\nimport wordmark from './wordmark.svg';", count: 1 },
      { file: "src/components/Google/Main.js", from: `          src="https://www.google.com/images/branding/googlelogo/2x/googlelogo_color_272x92dp.png"`, to: `          src={wordmark}`, count: 1 },
      { file: "src/components/Google/Main.js", from: `          <div className="icon">
            <img
              src="https://www.gstatic.com/images/branding/googlemic/2x/googlemic_color_24dp.png"
              alt="microphone"
            />
          </div>
`, to: "", count: 1 },
      { file: "src/components/Google/Search.js", from: "import smile from './smile.svg';", to: "import smile from './smile.svg';\nimport wordmark from './wordmark-small.svg';", count: 1 },
      { file: "src/components/Google/Search.js", from: `              src="https://www.google.com/images/branding/googlelogo/2x/googlelogo_color_92x30dp.png"`, to: `              src={wordmark}`, count: 1 },
      { file: "src/components/Google/Search.js", from: `              <div className="icon">
                <img
                  src="https://www.gstatic.com/images/branding/googlemic/2x/googlemic_color_24dp.png"
                  alt="microphone"
                />
              </div>
`, to: "", count: 1 },

      /* the address bar printed a Google address for a page that is drawn
         locally and never went anywhere. It says where it actually is. */
      { file: "src/WinXP/apps/InternetExplorer/index.js", from: `            {\`https://www.google.com.tw\${
              state.route === 'search'
                ? \`/search?q=\${encodeURIComponent(state.query)}\`
                : ''
            }\`}`, to: `            {\`search:\${
              state.route === 'search'
                ? \`?q=\${encodeURIComponent(state.query)}\`
                : 'home'
            }\`}`, count: 1 },

      /* Paint is a frame around jspaint.app */
      { file: "src/WinXP/apps/Paint/index.js", from: `      <iframe
        src="https://jspaint.app"
        frameBorder="0"
        title="paint"
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          backgroundColor: 'rgb(192,192,192)',
        }}
      />`, to: `      <div
        style={{
          display: 'flex',
          width: '100%',
          height: '100%',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          padding: '0 32px',
          lineHeight: 1.6,
          backgroundColor: 'rgb(192,192,192)',
        }}
      >
        Paint was a window onto jspaint.app, which is somebody else's server.
        This copy of Windows is served whole from this site, so the window is
        empty rather than pointed at a stranger.
      </div>`, count: 1 }
    ],
    /* Winamp's twelve demo tracks come from a GitHub raw url each. The
       player is real, so it is given the site's own jukebox instead. */
    generate: ["winampConfig"],
    /* three addresses survive as text rather than as a request: two are
       hrefs on the author's own links in My Computer, which a visitor has
       to click. The request log is what settles it. */
    inert: ["https://medium.com", "https://sh1zuku.csie.io"],
    prune: ["**/*.map", "asset-manifest.json"]
  },

  /* ---------------------------------------------------------- 11 ---- */
  {
    id: "11",
    title: "Windows 11",
    repo: "blueedgetechno/win11React",
    sha: "afb02e797106c208314abbf837ec11bf50da9d62",
    licence: "CC0-1.0",
    licenceFile: "LICENSE",
    install: ["npm", "ci", "--no-audit", "--no-fund"],
    build: ["npx", "vite", "build"],
    env: {},
    built: "build",
    copy: [
      ["11/edge.jsx", "src/containers/applications/apps/edge.jsx"],
      ["11/discord.jsx", "src/containers/applications/apps/discord.jsx"],
      ["11/jiosaavn.js", "src/containers/applications/apps/assets/jiosaavn.js"],
      ["11/audio.jsx", "src/containers/applications/apps/assets/audio.jsx"],
      ["11/avatar.svg", "public/img/asset/avatar.svg"]
    ],
    /* the three files above are replaced whole, so the copy is only safe if
       the file it lands on is the one this was written against */
    swap: {
      "src/containers/applications/apps/edge.jsx": "b63f39a452e48d51dfd639be039989c7fc8fd44b4b6061cb0e921ec778c86e2c",
      "src/containers/applications/apps/discord.jsx": "9fd0c24a8a015edebc2d4aaab02897b5051bd9925552317ccc6445c60b5ebb7b",
      "src/containers/applications/apps/assets/jiosaavn.js": "51b86ba34e6001ba4b2a3351662e3594f6afde10341eafa93f62fbb607dfe7e3"
    },
    patches: [
      /* served from /windows/11/, so every reference has to be relative */
      { file: "vite.config.js", from: '    base: "",', to: '    base: "./",', count: 1 },

      /* the service worker. A worker registered from here would outlive the
         page and cache a copy of the desktop under this site's own origin,
         which is a surprise nobody asked for on a page that is one entry in
         a games index. */
      { file: "vite.config.js", from: 'import { VitePWA } from "vite-plugin-pwa";\n', to: "", count: 1 },
      { file: "vite.config.js", from: `      VitePWA({
        registerType: "autoUpdate",
      }),
`, to: "", count: 1 },

      /* public/react-pwa.js is Google Analytics followed by three easter
         eggs built out of other people's characters. The whole file goes. */
      { file: "index.html", from: '    <script src="/react-pwa.js"></script>\n', to: "", count: 1 },
      { file: "index.html", from: 'href="/favicon.ico"', to: 'href="favicon.ico"', count: 1 },
      { file: "index.html", from: 'href="/favicon.png"', to: 'href="favicon.png"', count: 1 },
      { file: "index.html", from: 'href="/manifest.json"', to: 'href="manifest.json"', count: 1 },
      { file: "index.html", from: 'href="/dycalendar.css"', to: 'href="dycalendar.css"', count: 1 },
      { file: "index.html", from: 'src="/dycalendar.js"', to: 'src="dycalendar.js"', count: 1 },

      /* the widget pane fetched Wikipedia's "on this day" and a cached news
         feed on open. Both have a local copy already committed upstream,
         which is what the pane now shows. */
      { file: "src/actions/index.js", from: `  // console.log('fetching ON THIS DAY');
  var wikiurl = "https://en.wikipedia.org/api/rest_v1/feed/onthisday/events";
  await axios
    .get(\`\${wikiurl}/\${date.getMonth()}/\${date.getDay()}\`)
    .then((res) => res.data)
    .then((data) => {
      var event = data.events[Math.floor(Math.random() * data.events.length)];
      date.setYear(event.year);

      tmpWdgt.data.date = date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });

      tmpWdgt.data.event = event;
    })
    .catch((error) => {});

  // console.log('fetching NEWS');
  await axios
    .get("https://github.win11react.com/api-cache/news.json")
    .then((res) => res.data)
    .then((data) => {
      var newsList = [];
      data["articles"].forEach((e) => {
        e.title = e["title"].split(\`-\`).slice(0, -1).join(\`-\`).trim();
        newsList.push(e);
      });
      tmpWdgt.data.news = newsList;
    })
    .catch((error) => {});

`, to: "", count: 1 },

      /* the weather tile's icon came from metaweather, which closed in
         2021, so the request was a slow failure even upstream */
      { file: "src/components/start/widget.jsx", from: `                    <Icon
                      src={\`https://www.metaweather.com/static/img/weather/png/64/\${widget.data.weather.icon}.png\`}
                      ext
                      width={32}
                    />`, to: `                    <Icon src="weather" width={32} />`, count: 1 },
      { file: "src/components/start/widget.jsx", from: `                          src={\`https://www.metaweather.com/static/img/weather/png/64/\${item.icon}.png\`}
                          ext
                          width={24}`, to: `                          src="weather"
                          width={24}`, count: 1 },

      /* The pane's reducer strips everything after the last dash in a
         headline, because the feed it shipped with wrote them as
         "Something happened - India Today". A title with no dash in it
         comes out of that empty, and every one of this site's does. */
      { file: "src/reducers/widpane.js", from: `  item.title = item.title
    .split("-")
    .reverse()
    .splice(1)
    .reverse()
    .join("-")
    .trim();`, to: `  item.title = item.title.trim();`, count: 1 },

      /* two tiles paint a photograph as their background. The news is now
         this site's own pages and has one; the "on this day" card's came
         from Wikipedia, so that tile falls back to its tinted panel. */
      { file: "src/components/start/widget.jsx", from: `                  style={{
                    "--afterBack": \`url(\${
                      widget.data.event.pages[0].thumbnail &&
                      widget.data.event.pages[0].thumbnail.source
                    })\`,
                    backgroundImage: \`url(\${
                      widget.data.event.pages[0].thumbnail &&
                      widget.data.event.pages[0].thumbnail.source
                    })\`,
                  }}`, to: `                  style={{}}`, count: 1 },
      { file: "src/components/start/widget.jsx", from: `                          backgroundImage: \`url(\${article.urlToImage})\`,`, to: `                          backgroundImage: article.urlToImage ? \`url(\${article.urlToImage})\` : null,`, count: 1 },

      /* the terminal's `ipconfig` asked ipapi.co who the visitor is */
      { file: "src/containers/applications/apps/terminal.jsx", from: `      const response = await fetch("https://ipapi.co/json")
        .then((response) => response.json())
        .then((data) => {
          IpDetails.push(data);
        });
    } catch (error) {
      console.log(error);
      // handling the error
      IpDetails.push({
        ip: "__network_error",
        network: "__kindly check internet connection",`, to: `      throw new Error("no network in this copy");
    } catch (error) {
      IpDetails.push({
        ip: "__offline",
        network: "__this copy of Windows has no network",`, count: 1 },

      /* the store fetched a catalogue of other people's games from GitHub,
         each of them a frame onto a third site. Dropping the fetch leaves
         the local catalogue, which is written below from this site's own
         games index. */
      { file: "src/containers/applications/apps/store.jsx", from: `      var url = queryParams.get("customstore");
      if (!url)
        url =
          "https://raw.githubusercontent.com/win11react/store/main/store/index.json";

      axios
        .get(url)
        .then((res) => res.data)
        .then((data) => {
          if (data) setApps(data);
        })
        .catch((err) => {
          console.log(err);
        });

`, to: "", count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: 'import axios from "axios";\n', to: "", count: 1 },

      /* the account. It is this site's desktop, so it is this site's name,
         and the picture is the site's own mark rather than a photograph of
         somebody else's game character linked to the author's homepage. */
      { file: "src/reducers/settings.js", from: '    name: "Blue Edge",', to: '    name: "sayer",', count: 1 },
      { file: "src/containers/background/index.jsx", from: '          src="img/asset/prof.jpg"', to: '          src="img/asset/avatar.svg"', count: 1 },
      { file: "src/components/start/start.jsx", from: `              <Icon
                src="blueProf"
                ui
                rounded
                width={26}
                click="EXTERNAL"
                payload="https://blueedge.me"
              />`, to: `              <Icon
                src="img/asset/avatar.svg"
                ext
                rounded
                width={26}
              />`, count: 1 },

      /* The About window opens itself over the desktop on every first visit
         and counts five seconds down before it will close. It is a good
         window and it stays in the start menu; it does not open on its own.
         `abOpen` is the deliberate way in and is untouched. */
      { file: "src/containers/applications/apps/about.jsx", from: `  const [open, setOpen] = useState(
    true && import.meta.env.MODE != "development",
  );`, to: `  const [open, setOpen] = useState(false);`, count: 1 },

      /* the terminal's `login` command opens a GitHub sign-in through the
         author's own Firebase project, which is a live connection to
         Google's identity service and an account on somebody else's
         infrastructure. Cutting the import takes the whole of firebase out
         of the bundle with it. */
      { file: "src/containers/applications/apps/terminal.jsx", from: 'import login from "../../../components/login";\n', to: "", count: 1 },
      { file: "src/containers/applications/apps/terminal.jsx", from: `      login();
      tmpStack.push("started login");`, to: `      tmpStack.push("there is nothing to log in to in this copy");`, count: 1 },

      /* translation-check draws a translation coverage panel and fetches
         its own host to do it */
      { file: "src/i18nextConf.js", from: 'import { i18nextPlugin } from "translation-check";\n', to: "", count: 1 },
      { file: "src/i18nextConf.js", from: "  .use(i18nextPlugin)\n", to: "", count: 1 },

      /* the language detector reports en-GB, and there is no en-GB file, so
         every load began with a 404 before it fell back to en */
      { file: "src/i18nextConf.js", from: "    fallbackLng, // fallback language is english.", to: "    fallbackLng, // fallback language is english.\n    load: \"languageOnly\",", count: 1 },

      /* react-player, which the music app renders one of. It carries a
         provider for YouTube, Vimeo, Twitch, SoundCloud, Mixcloud, Wistia,
         Facebook and eight more, each with its own host in the bundle, and
         reaches jsdelivr for the hls and dash builds. What the app plays is
         an mp3 on this origin, which is an <audio> element. */
      { file: "src/containers/applications/apps/spotify.jsx", from: 'import ReactPlayer from "react-player";', to: 'import ReactPlayer from "./assets/audio";', count: 1 },

      /* Settings drew the Microsoft logo from Wikimedia Commons */
      { file: "src/containers/applications/apps/settings.jsx", from: `                                  <img
                                    src="https://upload.wikimedia.org/wikipedia/commons/2/25/Microsoft_icon.svg"
                                    height={20}
                                    alt=""
                                  />
`, to: "", count: 1 },

      /* The store's front page is a mock of the real one, and its shelves
         are full-bleed marketing art for Luca, Netflix, Spotify, Xbox Game
         Pass, Forza, Cyberpunk, Call of Duty, Hitman, Resident Evil,
         Godzilla vs Kong, John Wick and Wonder Woman. All of it is in the
         repository rather than fetched, so none of it is a request, and all
         of it would be served by this site to anybody who opened the app.
         It is not upstream's to relicense and it is not ours to serve, so
         the shelves are this site's own pages and the picture on each tile
         is that page's social card. img/store/ is dropped below. */
      { file: "src/containers/applications/apps/store.jsx", from: `        src="img/store/lucacover.jpg"`, to: `        src="img/asset/store-home.svg"`, count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: `                    dir="store/float"
                    src={x}`, to: `                    ext
                    src={"/assets/img/og/" + x + ".jpg"}`, count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: `                  dir="store/float"
                  src={x}`, to: `                  ext
                  src={"/assets/img/og/" + x + ".jpg"}`, count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: `                    dir="store/apps"
                    src={x}`, to: `                    ext
                    src={"/assets/img/og/" + x + ".jpg"}`, count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: `                    dir="store/games"
                    src={x}`, to: `                    ext
                    src={"/assets/img/og/" + x + ".jpg"}`, count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: `                    dir="store/movies"
                    src={x}`, to: `                    ext
                    src={"/assets/img/og/" + x + ".jpg"}`, count: 1 },
      /* the shelf heading sits in a scrolling flex row and was being
         squeezed to one word a line */
      { file: "src/containers/applications/apps/store.jsx", from: `<div className="flex w-64 flex-col text-gray-100 h-full px-8  ">`, to: `<div className="flex w-64 flex-shrink-0 flex-col text-gray-100 h-full px-8">`, count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: `<div className="flex w-64 flex-col text-gray-100 h-full px-8">`, to: `<div className="flex w-64 flex-shrink-0 flex-col text-gray-100 h-full px-8">`, count: 2 },
      { file: "src/containers/applications/apps/store.jsx", from: `<div className="capitalize text-xs font-semibold">{x}</div>`, to: `<div className="capitalize text-xs font-semibold">{x.replace(/-/g, " ")}</div>`, count: 3 },

      /* the shelf headings, which came out of the locale files and said
         featured film. What is on the shelves now is this site. */
      { file: "src/containers/applications/apps/store.jsx", from: `{t("store.featured-app")}`, to: `Tools from this site`, count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: `{t("store.featured-app.info")}`, to: `Each one answers a single question, in the browser`, count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: `{t("store.featured-game")}`, to: `Games from this site`, count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: `{t("store.featured-game.info")}`, to: `Written from scratch. Install one and it opens on the desktop`, count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: `{t("store.featured-film")}`, to: `Things to watch run`, count: 1 },
      { file: "src/containers/applications/apps/store.jsx", from: `{t("store.featured-film.info")}`, to: `Start one and then just look at it`, count: 1 },

      /* the credit line over the music app's home page, which named the
         API this build no longer talks to */
      { file: "src/containers/applications/apps/spotify.jsx", from: `        Powered by{" "}
        <a
          href="https://github.com/sumitkolhe/jiosaavn-api"
          className="text-gray-400 underline"
          target="_blank"
          rel="noreferrer"
        >
          sumitkolhe/jiosaavn-api
        </a>`, to: `        Playing this site&apos;s own jukebox`, count: 1 },

      /* the music app's fallback art, absolute from the site root */
      { file: "src/containers/applications/apps/spotify.jsx", from: '"/img/asset/mixdef.jpg"', to: '"img/asset/mixdef.jpg"', count: 5 }
    ],
    generate: ["jukebox", "storeCatalogue", "storeFront", "siteNews", "scrubWidgetImages"],
    /* the "on this day" card keeps upstream's Wikipedia text, which is the
       only thing in the pane that is a fact rather than a link, and links
       back to the article it came from. A link is not a load; the request
       log is what settles it. */
    /* What is left in the bundle after the patches, all of it text rather
       than a request, and all of it credit to the people whose work this
       is: the addresses behind the Buy me a coffee tile, the About and Get
       Started cards, and the author's own sites. The one that is not a
       credit is bing: the start menu hands a typed query to the browser
       window as a Bing search url, the browser refuses it because it is
       not this origin, and says so on its face, which is the page's whole
       argument stated by the page itself. The Wikipedia links are the
       source of the on-this-day card's text. The request log is what
       settles all of them. */
    inert: [
      "https://en.wikipedia.org/", "https://en.m.wikipedia.org/",
      "https://blueedge.me", "https://dev.blueedge.me", "https://win11.blueedge.me",
      "https://win11react-docs.andrewstech.me", "https://www.buymeacoffee.com",
      "https://twitter.com", "https://www.pinterest.com", "https://www.bing.com"
    ],
    /* public/ ships a Google verification page, a sitemap, a redirects file
       and a second service worker, none of which belong under /windows/11/,
       plus the analytics blob above */
    prune: [
      "react-pwa.js", "serviceWorker.js", "sitemap.xml", "robots.txt",
      "_redirects", "404.html", "google5c2eff7d87cfc5e5.html", "script.js",
      "console.js", "answer.png", "**/*.map", "img/store/"
    ]
  },

];

/* ------------------------------------------------------------------ *
 *  pins                                                               *
 * ------------------------------------------------------------------ */

/* sha256 of each repository archive, by commit. `tar` is the enforced one:
   the tar GitHub builds from a commit is fixed, while the gzip wrapper has
   been re-tuned before now. */
const SOURCE_SHA = {
  "ShizukuIchi/winXP": { tar: "178051244672b7e257a3e39d729790e8358c706c4c358e6da1772de8a14a4c45", gz: "6d9b23b25ece4e7e5990889cc97b8dfabe41a370d112fb0bead5bb4169bdd8ab" },
  "blueedgetechno/win11React": { tar: "67397a75fab4f8aa799858c370a8d5a11c9916f46d01b65388749f515d926552", gz: "50e6463dbc1e28ae94e088ee1fae55f161622d35408457996ef5cc6a7446f677" },
};

/* sha256 of every file that ships, keyed by its path under windows/.
   Written by --hashes, pasted here, and what --check verifies. */
const HASHES = {
  "11/assets/index.6b39a700.js": "8ad5b4a5fa08aa373f82b8d73dbf4128bc7dedd52184128cc4a8b98c9d92ed26",
  "11/assets/index.bf50c131.css": "bf50c13193ffd83884ad77ceb3e5ee5e1f0eeb152e88c99fa0d7f1bb2d5ecd86",
  "11/assets/server.f30e785e.jpg": "f30e785ed96aec18ee3cabf8971c421b24d02963f4f832efbdd41888cf48a9fe",
  "11/assets/SettingsIcons.166d2107.woff2": "166d2107fce53e3e741a0ff030d6c7c2ae8c2d2e05e3d6a5b07e22c33cbec72f",
  "11/assets/spotify.2699cb74.woff2": "2699cb74bc4deb68a9f363917abbd04bcc55aff295f36603e90a88a15d09a92f",
  "11/assets/spotify.e2d45b27.ttf": "e2d45b277e36a0f1f511b705a7f410fe62e5ef96436f770d34c753882641aaea",
  "11/dycalendar.css": "bd3b936ec3a86503d2a2da22e546151c335345319b71585dbe729525da8129fd",
  "11/dycalendar.js": "2169f11af456df7663114bc64544ee09e675bd3c0f3dfda131c63d42d8f42bf0",
  "11/favicon.ico": "0ad0850cb71614738ee9ef09131385c962a089b59586afc0bb815bfef369c66e",
  "11/favicon.png": "aab8e5ca1910dc06f74ea4dc29f67ffc28e2d7da8a723ff498bbd84a5d63f50c",
  "11/font/spotify.ttf": "e2d45b277e36a0f1f511b705a7f410fe62e5ef96436f770d34c753882641aaea",
  "11/font/spotify.woff2": "2699cb74bc4deb68a9f363917abbd04bcc55aff295f36603e90a88a15d09a92f",
  "11/img/asset/album.png": "a00ff6265dfb6034e0c0fc5965427bd5420c8bf12a30d70649e52da6e10990d6",
  "11/img/asset/aliyss.png": "b27b9eb4007118e77b6105ceb1fafbf165343e41cd3ea706e661818b0c7c851d",
  "11/img/asset/arrtective.png": "eea8d962a9f15f156b69679551f7fc6db73410434eb65b1ab761ae84ec420c6f",
  "11/img/asset/avatar.svg": "aae141c89b2857d136dabf618be667225b118228cfcac56d533d48c131026bc6",
  "11/img/asset/bootlogo.png": "33dfb209b4b1aa613e5dde229a5ae3d53f8b303fc3c28ceb5d67c854d63303fc",
  "11/img/asset/community.jpg": "e9fc8df2b4e9c11235e00a780fb35f7327942f5bd73d6e46dfca82d50b243828",
  "11/img/asset/discord.png": "4b484e16da452005c1ec47230f5cf926f3d73cfc62492096851045b1d68a8cc8",
  "11/img/asset/english.jpg": "cfcc5e6f52081405a4373ed6311a546ef93412b18cbecf805f80842a20c9424c",
  "11/img/asset/equaliser.gif": "f5eb96f2b2745164bdfb28009be62cab3e112b3239edc3eef75b511195b1cdd3",
  "11/img/asset/genre-ambient.svg": "9d34cc54305cf93679e6d66081b6f0d5967befce6d1cd3042ebe71a2f47ab534",
  "11/img/asset/genre-chill.svg": "07741270ac4fcdaf8d6f395664ecfe5461fa62d8a75f18bb4b5710281afd7e7c",
  "11/img/asset/genre-chiptune.svg": "bb04143c1b21f6becb234b2c57a1341bf4a22c40cb19ac4f1e47ef9ad0be6bb2",
  "11/img/asset/genre-classical.svg": "a04228b82b85ec972d381c3ec4b46c179be00f48612ddedebfbb6669d4e33ce8",
  "11/img/asset/genre-jazz.svg": "f08e843a6a5830f110f7efbd5e31a0291aa1e6791c329862407dc897618f8732",
  "11/img/asset/genre-orchestral.svg": "745da895c0bf5cf3a83efc0fa62ab5c103b03231c8afca5eec294ce819ead3c0",
  "11/img/asset/genre-synthwave.svg": "65fc984b6fa876dc8764c386e860a495250e345ff001a4ee3dfd5d98b3a90d7e",
  "11/img/asset/hindi.jpg": "f21d1f8d3332ed4e81350b164f77a16b9bfb8d00c284c945d8b47f54c94a4016",
  "11/img/asset/loader.gif": "d2461a4ec5f79c1abcdb32b963d072ea8b80b7db6c6bef266ca1af408ea535ca",
  "11/img/asset/logo.png": "c9777201beb891ce6d6d6b464b11ae7e31b0484ef4ade8cbbfd134c8a2eeeeb0",
  "11/img/asset/mimi.png": "36efa1f288403ff3b932dbd257e8cfe0801d2ac8a9f268222f89d58b5d0a0e5c",
  "11/img/asset/mix.jpg": "8edc7ad5f90f2d5209384a3e81d7080ccd5d34debeb2c4bf6d6c2f13c2d1330a",
  "11/img/asset/mixdef.jpg": "88616b56740c18ef88be5b3a6dd4021b15eff34a7652e41f58c65a1e20f3d11d",
  "11/img/asset/narjiday.png": "b130bbc247ef514ccf3218d829713aa4af66c55dc2ed89b0b544f2ffc61bce71",
  "11/img/asset/prof.jpg": "9b241f1d3b41518d25e8b5be5c3be7cd97a1aa33d921759be1336916216c1e85",
  "11/img/asset/server.gif": "3362ef73733253235026834ab67118c82dbe972e00aa5887fd91738e54aa564e",
  "11/img/asset/server.jpg": "f30e785ed96aec18ee3cabf8971c421b24d02963f4f832efbdd41888cf48a9fe",
  "11/img/asset/store-home.svg": "b403e134271eeea057c3566225f275477a8f3ad35eb52d7c1517d156e4ebf836",
  "11/img/background_2.png": "c8ec95dd93f6ef0a95d4d0c7af95b50a4dfd616ae2582b4fe150d7693bab6370",
  "11/img/gallery1.jpg": "fbbef014b3f9d1342141d693281fb9525b3b2157adb83b09b23677a7b3c85ddf",
  "11/img/gallery2.jpg": "a13ee0cb871658e9f0658d85cae4a8f44f07db5c644a5d3b3e5e054d3f39b59c",
  "11/img/gallery3.jpg": "3fd84c36bcd394f633632328e59c275f452c332b1078e6c6a90b757ca4ea803b",
  "11/img/home.jpg": "32d453b69da9603dad174a9a526212d8185ae03490419030ca23f0a591ba0925",
  "11/img/icon/alarm.png": "36fd50420b45ff9059971aedb2425a33bff2c8c3214aa087ad8996d4f467f67d",
  "11/img/icon/bin0.png": "61fee5ddb22215a5e35035c33fab07f9435a220ab9dfadf7c6973b29b35f82ed",
  "11/img/icon/bin1.png": "7272d75de8b9ad54e2f61a442766c6cddc2bfc0c7ddccb1cbdfe1a688d2f1f27",
  "11/img/icon/board.png": "f779b6899593cfe67fa3d83474a18eca885da44a1a59ec694ca825c32f392800",
  "11/img/icon/buyme.png": "3d6740eee9069562237e201767cf7cb591b0fc8a489fdd72a0af8f2cc21da7b6",
  "11/img/icon/calculator.png": "c36f7646eaf89926c692180dd3b27b118a1abc01efe2a192b5be0408fa8649e1",
  "11/img/icon/calendar.png": "759eeccd9b66fe3036ccdb4110b2e28e5cc0393f52d4e217f95239dbbe6b3ca6",
  "11/img/icon/camera.png": "c2f0e9b6efef687554d110d67d346b9e7aa13007c93f7d7bcb636f40ef61350f",
  "11/img/icon/code.png": "f5dccd3a0686cf04d300195872b1ea5631c0bbd13a62e495025b4fb1a3fb4fdb",
  "11/img/icon/cortana.png": "a353f68d0c9a79799b1704c465e7e972d3e48bccd3c5c770f0f6c58759e5f1ed",
  "11/img/icon/defender.png": "7161e51ed895b50c1561151ca841eb8b11834b2544550eec5cc8da8d162907f0",
  "11/img/icon/discord.png": "dd001ed1d77660af37488514bc28e05d34fea7c06181fa46e0f6a005e4794cbe",
  "11/img/icon/edge.png": "2b815a8d10492fc70e7aabcaf9d64c9658057365982eacace4ae2fb321aef895",
  "11/img/icon/excel.png": "42548cedbb8c7eb9f3016ed307fb392ba99b281c02596a7f00bdb69f908bb5cf",
  "11/img/icon/explorer.png": "c7cab0a820afb2b08f6c39777b738ca7be6e05a4dcc7f89989153835fd6fb6a7",
  "11/img/icon/feedback.png": "804377831d3d4d12039136bde352ab0c3f3e3e1ffe4235604f73eb37b9445974",
  "11/img/icon/getstarted.png": "1f3e5c0070a18ad297b392ccc7c23c69f58edf64b6936a7516b01699466e6cf7",
  "11/img/icon/github.png": "a2a36014f805f7fd1cbe3a4f7fd2d643b9b89be98a6c92fe068b6c80ab69ee2b",
  "11/img/icon/groove.png": "3f34f178d50e0df05e985aeabd08cb5ae729c593acfe57c0ed650f135ca927f1",
  "11/img/icon/help.png": "2789e4afa0829eaabcc2605e87616152f81ac942360a6746ef2d4e0d7ea83ba6",
  "11/img/icon/home.png": "bde8e1b278f8ff08fef2bba4baa7ac29fc3e02fc027c33f3f7245017f42f264f",
  "11/img/icon/mail.png": "ed4710a37b75f30199e67c49cdf0e5735b0e7e135f79c104c6e6eb1f7fe98a95",
  "11/img/icon/maps.png": "b45da681e2854fdef66e772b335c6cea52bd50e0fc8cf95e084c2ba0c869e7f1",
  "11/img/icon/minecraft.png": "e74e2974ec525e738ada920b12962ca7d7e190b55795bbf537666d5b9665eee7",
  "11/img/icon/movies.png": "5d3e48ad3cda877dea037c15d7f6fcfd0f631015a30fbec451ae05d5c9907b56",
  "11/img/icon/msoffice.png": "4f2a8eb931b033370cd4d202490b10c3d3216cabf13c9b8fa2b69c65b5bf737c",
  "11/img/icon/narrator.png": "1ecb0494cfc8495b589290c9bf70b3bcc32f979fd7264359cc2815049f72e763",
  "11/img/icon/news.png": "f29984ee1cb75438deafef583362bce5fce52431377a7d107501b8676a6b9b5b",
  "11/img/icon/notepad.png": "772cda4d4e63ec7397c20422798fb74379ac864996efdb06fa3e9126d119f513",
  "11/img/icon/notes.png": "82b916f712e961136ea31bc1ab9c14d2e66f3c7cbd8464893e32ab5b7114e1be",
  "11/img/icon/oneDrive.png": "e144d358bd4550efcf160b560076c25c99b669fc0bca063df09aff5d6320fdc2",
  "11/img/icon/onenote.png": "a57fd3cee57de6e518b272027b5e3301ae0aeb9333e43e961cfa0e7e5347eef5",
  "11/img/icon/outlook.png": "165eb36d0e797b9ae0a49918605120addbb9220a51e0451b36f84db3acb2f129",
  "11/img/icon/paint.png": "7b70321c28eefa1028c472783594121ce273aa474862a9718bc14711730fd2c2",
  "11/img/icon/people.png": "3f5790dd504546ced32012efe528178335a5c7fa4bc65bf1d2a0aacd9b602311",
  "11/img/icon/photos.png": "2334c6f89a52525b127c1f8cc0df69ddc6c494a5fd1379281704b508d900ffe2",
  "11/img/icon/pinterest.png": "00dafea3772deb2a387804f1b68f6c31f746555b5983beeba7e75b08ad99df45",
  "11/img/icon/powerpoint.png": "391cb9dc98425f454fcc26bfa8ec4ea5adffc1a2851640a4ebb5eac7e27682c4",
  "11/img/icon/search.png": "a0ad332413e41f5ab68bcd6c07b6400d48f0f33567a9c75a3058011d1d049a77",
  "11/img/icon/security.png": "03eabf4cfb705a95e641d3e59ba6b10f465d9f5cda04d18afb35143982c590eb",
  "11/img/icon/settings.png": "ac32f048ecda5209aa4170d6874ec45d2367f6a7e28180e94f6469eb2d75ff3b",
  "11/img/icon/share.png": "04338b3514ebd0f561f8682f4c40e9cb00599837b860d2d314a0009802787ef7",
  "11/img/icon/skype.png": "ccb7017946b0cde256e8703b007812f0de56a76cdd58be9ac0eed09f97f00d1a",
  "11/img/icon/snip.png": "25c55b827db96789ddb1cd211a1955b0c7b9130aadc3ff9ad809419bedd15034",
  "11/img/icon/soltaire.png": "0e7178c93f11878ec5f642d3f7978e0b3b0975d1ea7ba1ec599bbb1fe2f21682",
  "11/img/icon/spotify.png": "9e072a68611740171f197274d506da143ad4117261f7138a103bca33dc79c6c6",
  "11/img/icon/store.png": "2c5b99cf5a327c633cdadd7b779dc5570e04374f61fd8a567edad9562a784737",
  "11/img/icon/taskmanager.png": "0653ed6d931ef9405c0b8e4b3d879c61c72f78e3085038585bdaeeb5d277df94",
  "11/img/icon/teams.png": "330be4bb180032e5f351bdca1ec0cfd0ffcb6ff50ef88fed43a06ac533c2aa80",
  "11/img/icon/terminal.png": "f60a0625c378574cd32cc9ccb5723164b57d698d7bce2bb1c3be58013105cf95",
  "11/img/icon/tips.png": "328ccdf5de0c26b0fabd59e9669a99b5940fe89080430519b284b2f30e148664",
  "11/img/icon/todo.png": "247add7a40151f9766847bef8d0c8627b8e72d753be86ff2aaf00d46249ab53e",
  "11/img/icon/twitter.png": "ae8756e1a253c3e3b10e56ebea09810e7f34d1e36d4921ebec47f844b01ced43",
  "11/img/icon/ui/airplane.png": "d93e0e7ee0ffcf22b13a57be93a6027d8922b784a3dcd5048e44f750083fa9b8",
  "11/img/icon/ui/Apps.png": "7669c399c512133550eb0805c69884e4b982bceb1f8c8b0c3071f7301e1da1aa",
  "11/img/icon/ui/audio0.png": "c49988f8336d6a1ca4ff54cc46d69a64da0a4f64d7198921011b7a0296abdc44",
  "11/img/icon/ui/audio1.png": "4803f4376312740424b6297fefd358a4cbc8841405bffb97fe8246aa8523747c",
  "11/img/icon/ui/audio2.png": "01ff4340ceff05079e4d5ff54a46bc4414fc28b9e89379bc7ae56f17605768f6",
  "11/img/icon/ui/audio3.png": "63c52cf046e89db490e0067edd1324a85446d4989c2613b5b4702480620a080d",
  "11/img/icon/ui/battery.png": "841729f508b33635733efcb0234d2b6de945a009fe849915882cccf70e4c384c",
  "11/img/icon/ui/blueProf.png": "79ed9809f349e97611c78cba687082a574dc689b042c23be752dad57a1a32886",
  "11/img/icon/ui/bluetooth.png": "5ba2f2617a66e2a875d420577b0ab246135e7142236c91e51cd52700885869e9",
  "11/img/icon/ui/brightness.png": "9332d09b4c442286e4f71dcd75f20c6244e37b3125e42557772f8b86972231b9",
  "11/img/icon/ui/close.png": "fc80859b1ea79b93f5f05fdaafa1616bea0cff6dddb524d5496f815b515807d9",
  "11/img/icon/ui/connect.png": "8b390b6c3e64ab5e000849abc7ae17cd2ad2d36674ebbf5cbe18da29ae913e2b",
  "11/img/icon/ui/Contact.png": "cdc94948bf50740d89e26d68b05ff702e028a5ab114a5d7c0320640ac9a6a136",
  "11/img/icon/ui/copy.png": "565d771a861ee141e9a2f08d438ec5662d97a43190b0c79b40a4479a3049bc08",
  "11/img/icon/ui/cut.png": "eccd75a2fb5f4ab8b4ee274779598cbde2443aa348046f3eeaafd0ab8ff07bb5",
  "11/img/icon/ui/dash.png": "6ef03ead0d542afb5670947812d74e20a4ac533e5bac7716324c9fc2768518ff",
  "11/img/icon/ui/defAccount.png": "4b059d3b8e80ae3a04872c90e85ee72a3935e7c61ae358268595631ae1cc02b2",
  "11/img/icon/ui/display.png": "af215a4b31e9ccee458efcecf0f7b4d053d51c0a6f65316e761254a32de3862d",
  "11/img/icon/ui/downloads.png": "db5840bb3a113fd7045fded2dfeff1551036fa4c72f59d8b7b65ea0f1222766c",
  "11/img/icon/ui/dustbin.png": "645cd9f5d974468230f443ead69a4fafd25cb8abb1bb8758c45c0f2b8789c810",
  "11/img/icon/ui/google.png": "4e13cf0550865b53ff447388a6a9259d682a3f5b57deea3f89bbdb5c77320221",
  "11/img/icon/ui/Icon.targetsize-256.png": "4af0664b93dcd18e8671cac429ccf559ac08d66d662c622dd131755ae83ca7ea",
  "11/img/icon/ui/keyboard.png": "135b7801ee98babf27a29764fcf1457fd4d2965bd7a5318aa920961c26d83d30",
  "11/img/icon/ui/left.png": "a72f5159ddb35df58c6d68464df41fae07c9c1667d3d16f321b022a04ef62275",
  "11/img/icon/ui/link.png": "1890bde11b3a5d619d15bc0a51b00c7300ba366d077b51ce31691046134db1e8",
  "11/img/icon/ui/location.png": "232036cf3e6db50123097aa995041e3efceb8afe8d11d95f907dc4eb52d2955b",
  "11/img/icon/ui/mail.png": "edef4779da1bfa947f3dfd47a3499ba634ed86a8162e79702e4e1424b85c0068",
  "11/img/icon/ui/marker.png": "00b2144cefddd8a5d8b69af35fe97b1bb6f7d1e9616578d0abd3ce1cb393ffb7",
  "11/img/icon/ui/maximize.png": "7b9af5a51bf48afcab9a93d3760682af3bfb901a68aee7a134c48aebd93e88bd",
  "11/img/icon/ui/maxmin.png": "126bd327d97de257bf46b01c1304ce5a5d57d3e33bc5f3e443e8d12ebbcca287",
  "11/img/icon/ui/minimize.png": "913ce505f626d14929dd9a7d1391c98602b5c50284e84d5ddda6a93f2c352249",
  "11/img/icon/ui/moon.png": "a11c6eab5afda8cf43e40f087c06cd2edc5b713902901b88472ebe178383465b",
  "11/img/icon/ui/more.png": "10b5cb9b5de537770fa60e7a58d51d49b6ad21a3ce2db4e3f38d0a0161c0c498",
  "11/img/icon/ui/nearshare.png": "16194bb5be361035994762b16f77b331397e9ee4676bcad0d884690a26ba7ad6",
  "11/img/icon/ui/network.png": "f1f8b5a3cbe9dc9c28b5926c8e7947010a3a131340b4aac272b5a4fc284ef89e",
  "11/img/icon/ui/new.png": "986f5a8a93d4a5b63aa2be77ef595d4aa1e881feb385cea07654fd0cc564c345",
  "11/img/icon/ui/nightlight.png": "45008d2f7aa8e82f4f8527e01de3826190038093e21c5de864eaac6747d090d9",
  "11/img/icon/ui/passkey.png": "c281890b502c29663b899d4674540092be51509d090fabce3422a700c2d366d0",
  "11/img/icon/ui/paste.png": "493e785073ae26e522f0aab0abcc3e19bc3d7ff195ff42166e808f2baac2f98e",
  "11/img/icon/ui/personalize.png": "3c15f5327603c437559852d61239633cf536905f3a14a0222462472fdd34c72e",
  "11/img/icon/ui/pinlock.png": "900d4dcbbbabc41ad9ff33370d0b2e7a292f5413840287d1c5d5f8b6759b3a4f",
  "11/img/icon/ui/plug.png": "7bc3a229c10c5668d40fcc5fc210f396703ebcd1d36c084601bee86a77d4464c",
  "11/img/icon/ui/power.png": "e9d0a6f95fd3cb65674d1acb6085f41f0496719a6e7fdc13e78dd158aba9ca6b",
  "11/img/icon/ui/project.png": "dcb463f6bb92290b93b24897a912f7e8405210e103d3efed96c4a2beb025b075",
  "11/img/icon/ui/refresh.png": "046638b5e154cab06a8aa83b3fa51d4ec2d3698c380884ef2d096f1a7cfc2dc1",
  "11/img/icon/ui/rename.png": "e17a00ab68f975d115370dbbd5c4d939470aaf472cce4fe0a4a8a4a69e8f5df1",
  "11/img/icon/ui/reply.png": "73a970348d59ce1621d26db5c2228cce0a6b134d73ffa1fae8e9cfb77bdf2e67",
  "11/img/icon/ui/right.png": "c184403c692c7a1633f8a58bfb4fabe0a3a88d5e234a0eb29ad1278680b5ba6a",
  "11/img/icon/ui/saver.png": "a997e4db8388a36faa66e056633413595ed79ec54236212ec7a40a219b37a78b",
  "11/img/icon/ui/search.png": "61e2f62b39cee348f5fee68392143872660559ca59f688d6d9ae7c6719e28322",
  "11/img/icon/ui/settings.png": "6b05fb9f09fdb608dcce58226b9b7e246a30873906af8a5feac124c371bda37e",
  "11/img/icon/ui/share.png": "93832958c8b45ca632f01e1a27ee95625c282e8f1d30e37d5b0193dfd5904c3a",
  "11/img/icon/ui/shield.png": "27d4619cd8a401e285d8578ad7f0799cc693fa0404ccd12232f30bd2cc9365fa",
  "11/img/icon/ui/sidepane.png": "392ecc44f9a18b9757b73e1f449ebf2ab666eda343f337141a8b581bcb5b47f7",
  "11/img/icon/ui/sort.png": "de19a38d4b14400101f88e714d6a10aae2eefca9edbb6d629e112c700f7f683f",
  "11/img/icon/ui/sort0.png": "7c821d3ca116619c27bf4c2db4945d427ada81c5337de2051624fa51dd1645f3",
  "11/img/icon/ui/sun.png": "67c95de11350e958dcffb95ad9c9a31191873f9eabcf944448814385299eb230",
  "11/img/icon/ui/tablet.png": "07a1bcec8d1120481f88b560c087446683805efe8a24b7eb1e1184e36e2adc64",
  "11/img/icon/ui/tesla.png": "186715a7c583fd3c776efccbdd4fd514f5d099217d4a4f5a8f963cfae99ab684",
  "11/img/icon/ui/trouble.png": "89ec548c14582b2bdc7739bc0fa007ea5fd648e1690564638fdc6264103098a7",
  "11/img/icon/ui/update.png": "428fcbd6a20328e13f9c6bd92a8230497dc8be85e8e052724b1ff273306aad7a",
  "11/img/icon/ui/view.png": "2e8d8752358ee0f1f711aac001af053d2e4a8c9b0de076c234febf78cd7a17d0",
  "11/img/icon/ui/wifi.png": "baffa4cb5aa815966dd679943cd23f6854b94fda2761773e5f4235b88a55ba64",
  "11/img/icon/unescape.png": "98196ee0c84e116e7798a8d477e46d9e6a26aff352fddb6af0075b98704fecb4",
  "11/img/icon/voice.png": "5fafaf7bdffe37abd3fa318ad0ada287fb033defaffeca42cc13840a5af26a51",
  "11/img/icon/weather.png": "37a8101a88714e911d803075b62ebaf5f05d734dd55951669ac33f5ff19e0ed1",
  "11/img/icon/widget.png": "54c62f3da7f3f0284973a1ac8fe00092f54be2e63b59b6440f4c39da61cd0b5e",
  "11/img/icon/win/106.png": "91ce8bde5aeecb58a656fdf95dcee45f1e5096b25a8702167b7863dae0644e2a",
  "11/img/icon/win/1077.png": "3786a4398a4a69589b7f07c55364e900a62fdfc6a5d3728d39d18d0d946d93f6",
  "11/img/icon/win/1085.png": "13b34019472d101afc393d4bdd430e3de90150c163441222d924045bbdb403df",
  "11/img/icon/win/1093.png": "b3fe8cbe616833fe2f2baa33613fc1aafc0bcb472b411ab15280b5a15a24af62",
  "11/img/icon/win/1101.png": "684253138672576223a69cbe00263e4d5e6f59c6bdc48dc7d2e9b800e52f8be6",
  "11/img/icon/win/114.png": "8713e1cc258b84d6ffc178d1936ab3047a714299a971c102f17dbc259d9fbefa",
  "11/img/icon/win/1154.png": "8f8f07f0d691faebbebb0965531c5e4ba5728d996f6add540177c66deae8a15f",
  "11/img/icon/win/122.png": "d38cc5435a38b452c9ac200fe2437e72c1d3117cc1e226503604851de0b4b241",
  "11/img/icon/win/1247.png": "7dc592f87734e552ab3421d86dbca53364625c3c39bc8792b27fe0b3edae484e",
  "11/img/icon/win/1278.png": "6f57e9969b4c8e59bdd214e166b22d6288dd3a80f03f3a0e7d4ff2b775b93579",
  "11/img/icon/win/1286.png": "c499606c22056122ae8a87f68e1dd4154624a6ecf8877812a54f0db4bbb379c8",
  "11/img/icon/win/1294.png": "66af8294e7b424427d8a00e020770f0cad0dabeaba415e72f35f91b3e4d2ec26",
  "11/img/icon/win/130.png": "df6d17f6f55fb18c35c9782dd053a25bde1880d0aa03852fc65e3730bf793031",
  "11/img/icon/win/1437.png": "63bc27db3ca3f8b38568fb01e872efbe962e86cecc7cce6ddb35956a150ae56f",
  "11/img/icon/win/1479.png": "7de5d4b92d2a8d86e075d8918ff2bf7a17196015c84c7ce3705dcf633186aee2",
  "11/img/icon/win/1569.png": "96a27f2b8a8a47d669f8d650043b623d72aae44d9ac568416cc9a81b7ea56ba1",
  "11/img/icon/win/1577.png": "e9e6a3cc0ed5580948c2e309e7bd86347bab596e59565878fc2a07fe2c7ff5c3",
  "11/img/icon/win/1585.png": "4d792efe5f9c96c7adeb6cbdfbf8f71bcdea7d68f8d5a798a9297e03002ee504",
  "11/img/icon/win/1593.png": "9e53c065d7461b491d65b23792ba47101901d631bbc08e0f46e2b49355458feb",
  "11/img/icon/win/1609.png": "e1846d2501eccb3fa8d5c5a77eb197cda820bb941dcb491edb8637d36980a701",
  "11/img/icon/win/1669.png": "53d3a0e06e9852c905c9ed9b05f1c67a156b3349ae2bac09e7e0d02d705f448e",
  "11/img/icon/win/1677.png": "9eccafddf2975d8cdb278e3d952ad36bb1866cae4413bc09d7aa6556bde147ca",
  "11/img/icon/win/1693.png": "955baee8079be10b60d43d9d808897fa02f4447e6486d1defcbe4b49551b6024",
  "11/img/icon/win/170.png": "2531f350100ec731ac78d59bbb2043bafc8489e4cb6e240344a5f7120b4a4385",
  "11/img/icon/win/1736.png": "c55ba460a3be1f3b7ce7942d287e1d554fb7d2c8ef03b945f5b166f3f0434b51",
  "11/img/icon/win/175.png": "a04b3bfec2f1e3715a9877d57d7de872423d5925344d12ed779a9df02f0c9f05",
  "11/img/icon/win/1780.png": "dbf18b21e61abe7dad56e4a15ff5034b4e6ac99d81d02de76d417465965a697d",
  "11/img/icon/win/1788.png": "1f69566c96b7966a889983cb2cf4a9b8d868f66be37a3102c4a4b1285cad7c0e",
  "11/img/icon/win/183.png": "2eeb29bdcbd2f3353e9cb57ccf2af7be6dcfee4f9250f6accca171aa032da3ee",
  "11/img/icon/win/1836.png": "5855c25cbd8cf46fe767f09b45d82bfa03252f58214a9abc0ba9636b800d765e",
  "11/img/icon/win/199.png": "f976ba25b039ce301cc8688f7cc58db3fd42696605c38468b09fc0482f714f35",
  "11/img/icon/win/2000.png": "cf13c20fa76418c00aa6fb5b647beeb00cab3d2e0b5e4d6c80d4c8a8891a1803",
  "11/img/icon/win/255.png": "bd290c4efbca9f3ba50379919e9375156c63c918f584d3dafd7c46b097aab124",
  "11/img/icon/win/3.png": "2cdcb6ad4133f5f276035d993c926e1b55b162b19b66d859601fbb409de298df",
  "11/img/icon/win/50.png": "ee0e5ad8657cf4355906aba4784f123518e12da64c5d966ca9fcdd6c1a9184b9",
  "11/img/icon/win/58.png": "13112394e2a7f5a5293c9e3d3483d9535d5e76063478e75c13b3ee59f7e3c649",
  "11/img/icon/win/67.png": "e4c3682313ec87ce1d4a4826dc930dc9fd2e50af9ecae3af9fdb053b4c161463",
  "11/img/icon/win/797.png": "681fc677cb1a5cbc54575d07892e81b050cdd87720f425837951569baf4fde3e",
  "11/img/icon/win/805.png": "1ef05c8b054bda1845ea3e2b0d3f0c35e2feff84873f7dc78c23b675e832065b",
  "11/img/icon/win/837.png": "cd7bc11005306323c384755cd0ff9768e0076a82ab15297119f3bec94f0d6113",
  "11/img/icon/win/877.png": "87feed37e1eb5a858eeeb67a167fe82256b5e591df87886e44daa5cfaf340384",
  "11/img/icon/win/893.png": "5d378a5d203fc25be0c871cdf153fe8df42735e0e713df73e545d4a1dc54c16f",
  "11/img/icon/win/90.png": "512a5c882b8815b579433d7d77cf41d456e82bff3d010745fe5750ff707a0b0a",
  "11/img/icon/win/98.png": "f087f34dca65fca7b601e5666e5dc50e993f87d77ccbed0545ca49388a4ae6f2",
  "11/img/icon/win/bin-em.png": "1ec1b7ee1201fc8026e7f998f22ab1060503916775295c7af63c8f7f5ca549ca",
  "11/img/icon/win/bin.png": "e33cc61d6ed3ab5711fb3068c632e7e0fc2e1c1c994349ce528910cfe4ba2b05",
  "11/img/icon/win/desk-sm.png": "3fca9aa98c4075ec8551d96360f423189e012d3e32e0a73cb0fd5a6db23e6573",
  "11/img/icon/win/desk.png": "ad7013716731a4cf9b8bcc3af13bae6dbb89f7fa77766ef8f12c788e45aa3ec9",
  "11/img/icon/win/disc-sm.png": "11e71bb0c684e173ea4c925b4fab199f5d7483f3d96e72a57335704e347afc8e",
  "11/img/icon/win/disk-sm.png": "fb8fba94d75d6cd0873a1f0fa18854be378b1a8b332dcb3a268dc8ca1570f03b",
  "11/img/icon/win/docs-sm.png": "04ef855934fbf876f6b8ac721967a84acfd5ea5205afdbfa1577aad5efc40f60",
  "11/img/icon/win/docs.png": "d9c46cca230456b8b30e6bd9df7fe61e5da416e6d69d6306fbf072f8f443ee83",
  "11/img/icon/win/down-sm.png": "de7d385c46d05ca690f9211c95cc781cdd29462c01fc161ac939bb7bc3f493e7",
  "11/img/icon/win/down.png": "25cc34eaddda631d5c90eb2f147e8b82077bf5bd650fb8e904dfa7411a3b119c",
  "11/img/icon/win/folder-sm.png": "2b9bd3c88e9b688b2328890b6e706efb02b271d8fea29b19a27052dbe3951108",
  "11/img/icon/win/folder.png": "9a61f31e7408e80360b28b3ac72689469c1c298ee693701b35fb5905b10c90e7",
  "11/img/icon/win/folder3d-sm.png": "017a4f977bda37dfe3a3f7726ccd1816e48dd76ffc2c011e7376b00391043c91",
  "11/img/icon/win/folder3d.png": "73b19826d0f48ec2a303d854dad65598afa04e5a3f99dafc8b2a06e0d1ac5b61",
  "11/img/icon/win/info.png": "f1b11e2b7dc2772d13ccb73781d753e16989601e2787643d650e954e3e5fe779",
  "11/img/icon/win/music-sm.png": "e306d29fdd7eb4860b710fd87c37d76920dacae0b995e0ae2d6b312f0422f24a",
  "11/img/icon/win/music.png": "f4b64b806ae32fa5012384be647af637bf7880ff9316910e22d9ed5047373d11",
  "11/img/icon/win/net.png": "d7735c1a0d2f5e30d3031057edd5e9071a4c3fc9c63fef7d00ffa6f8ccc2680a",
  "11/img/icon/win/onedrive-sm.png": "9fb10e43ec93a4b0a97ed3a866dd0d5eb1ccfb1248e78cd6f8643e3ca4a8c1ec",
  "11/img/icon/win/onedrive.png": "e6fd49244a9b0dd6331cd713b8696f21404d8fc30d8a35494c9a54c13674e9aa",
  "11/img/icon/win/pics-sm.png": "42b5da7ef3978aac6a614d7425d0f97324376d7b4730fe6419442f13a1643ee1",
  "11/img/icon/win/pics.png": "e57f564ba89b00dfd0fe812892a8c05ea849beb4343697563dc178ae2f9a100d",
  "11/img/icon/win/pinned.png": "dff7deeab72d5d2d522ecbdfa09e897fd0dfeca5cbc2705cb922d362d07d8dd4",
  "11/img/icon/win/shield.png": "0007872c1165df12cabedee6381cc8573cded8ab38890cac34d47afa42e9054a",
  "11/img/icon/win/star-sm.png": "f64b1e080129e6df849520511f3ecad60695788a5c4de0a6acbc7cfa2ca72930",
  "11/img/icon/win/store.png": "72eb3680b3d0ad399b166014a832ad7f8db922f4540bb47df1bc8beeccac353f",
  "11/img/icon/win/themes.png": "4fa5db7899a42d92d33bd722cd31455c4b4aa88ecb7c75508c76a71f17913fb7",
  "11/img/icon/win/thispc-sm.png": "74a04776336a8bb992d12d13ad370c4a3ccae1fe8c061dc6f9c45b5a68a884df",
  "11/img/icon/win/thispc.png": "c786eeb1c03b589d51dc520616a27b578467a15f9b9f4e8e6b58a57fc63504ee",
  "11/img/icon/win/user-sm.png": "5c5f9b2a18271b56ac76a4471263f6308705ae2b28e2e2429fec97ebf432619b",
  "11/img/icon/win/user.png": "f9718eb536ee5456272dfad849565d95e767a9363aac3bea4d2a8fe537c8f4d0",
  "11/img/icon/win/vid-sm.png": "a8d9d6377234691d473025199af81e2f863f23d65198b8b4fc2ec357a6b59125",
  "11/img/icon/win/vid.png": "9b89b5e6059eaa94256ae32e84f65e23083a829abed7caf869e068ea741cb129",
  "11/img/icon/win/viewinfo.png": "2b5aea8433ffb16734a59b5150cc970ef10a2c0f368f37b1926fc5165735392b",
  "11/img/icon/win/viewlarge.png": "6f5f792d347769b7f99f7526b247f9161995e56c432a1a15a102dfffa0f6ade2",
  "11/img/icon/winWord.png": "e188ec46bf3a2e368378bef71afa65ee93b2731e3077ba578ea6da6a1891642f",
  "11/img/icon/xbox.png": "bbfebe3f19bafe0f058d38e1ad785b4d60913260d3c59374783bb6a64153e602",
  "11/img/icon/yammer.png": "df0da556532ce375b9d094ec8fa220216f0dc1816df54d1026a4496a5758d872",
  "11/img/icon/yphone.png": "971303e2aa3ba5459f79fb9f943b545cfcf0881beb5ddcbe30e438063bb33d32",
  "11/img/oobe/window11_oobe_accessibility.png": "674020e2c4434dca8d664e70f6e221c76b688e19bb738e077306b1708b45688a",
  "11/img/oobe/window11_oobe_games_services.png": "46c329ae7a65e34886be8595389066eab7d5a373f7c6e266a7117da4ff2289c3",
  "11/img/oobe/window11_oobe_games.png": "4221ed87ae591dcdbfa5aff9509f36ec00e43a0e68bab7102c004a10f2c50d76",
  "11/img/oobe/window11_oobe_keyb_layout.png": "348c30a27749158a17ee06f2cd739ef5dede4c5c96ee644aca1924ea21ddc44e",
  "11/img/oobe/window11_oobe_name.png": "283ce95fadc78ab7ecd1f1e26801b1fc9af42293f7f9eaa118471303f611d671",
  "11/img/oobe/window11_oobe_privacy.png": "12981ca7ad23708b625212ee2d63792a66cdabe9deefd18ea5c7cb3f89cb97ef",
  "11/img/oobe/window11_oobe_privacy2.png": "a949f9b32c4ab9fb77bc718834e2cac02f8119e1ff33e8c5e8cc414d75accd6d",
  "11/img/oobe/window11_oobe_region.png": "7208936f8d3baa5be40f5d84f82eab81f51e477680c5a03a33a0d826643d4ad9",
  "11/img/oobe/window11_oobe_sync.png": "2f7396f07f4ce8084703c3dc4608afa14f7f394fafca53f6421e9695758d43cc",
  "11/img/oobe/window11_oobe_update.png": "7905d3d94e19182820f9a78869c73482c175c9d90d12cb9bdb627ac11bea89df",
  "11/img/oobe/window11_oobe_user.png": "1fcfcb26927a372f7d13ab7a976da5f132e89eac6136a4edbcb661985a22973a",
  "11/img/oobe/window11_oobe_wifi.png": "28dcb4d71174beeed755a9f26418eb7e51f37ce8f131ce44496c09c77ac00eb7",
  "11/img/qr.png": "f7d5f3462d4b739a0c42de019f2cc1053b8b75fd0aaea098348bc44830025ceb",
  "11/img/settings/Accessibility.webp": "57dd001ddb0df70b53d1953843b16c68393bb16fa5ab131a341c7836b0c1b6f5",
  "11/img/settings/Accounts.webp": "000704f341af59e4523e65febf05e86e4501bc10868de73de5532e6335c39941",
  "11/img/settings/Apps.webp": "64ea54cab9752a60d135479e2ddb9b9e54429244713cb46e456810ac04179b9d",
  "11/img/settings/Bluetooth & devices.webp": "cc8af93acff39a993ff4b9c536c6e21275ab46125cb1fec3bbd1e37479a54061",
  "11/img/settings/defAccount.webp": "b72f29cce273bf929f6e0a709dda09c8a2ec258bb42666c19ebe4ee072cd4c6e",
  "11/img/settings/Gaming.webp": "6bc4b31adb7b42c85ae6d1646e4ccb6401c415d8ec5255ef412b0255a165c56d",
  "11/img/settings/Network & internet.webp": "cb01713d9c4251d4147b7e147ffe0b7e291012bb76026a0c0cd8107fa1b84621",
  "11/img/settings/Personalisation.webp": "3db3b1ef657b96c3d338370b63474e7ee23889454120bf02454c103edb5287d7",
  "11/img/settings/Privacy & security.webp": "dfdb95a32313bd5508137900d8d25c46c625fe0428081ba3d96f5bd23f847943",
  "11/img/settings/System.webp": "80ccc9628799c056260b726f66322c62e4b88e700e7aa2444a90cd3b59a6583f",
  "11/img/settings/Time & language.webp": "9f443a54e0b46055a850b0a586f6508a77684e6e460eeb406a9eb18d05118fda",
  "11/img/settings/update.png": "2f97aa59efff005b68bf0c0edecc9e902998d0928c8f36c993265bc9a10dfe47",
  "11/img/settings/wifi.png": "6c0310deca4845fd0f47167c6f3a7e271c72ed39abe932bcb88beaf9cf43daee",
  "11/img/settings/Windows Update.webp": "dc323ccf21e2ddb349322747255d133444282352d06af3ff7fbdffd40f48a5b5",
  "11/img/wallpaper/dark/img0.jpg": "a003853645101340002a916901c0c867020e6021d48da669138c0ddc21301122",
  "11/img/wallpaper/default/img0.jpg": "86032ef7f2eada028231dfba46237edeb42515640a93b5dfce0cbb2b671bbc4e",
  "11/img/wallpaper/lock.jpg": "dbbc91fbb28281a7e6a328b481899de48283e6cfe976b867adafe247340b1aa1",
  "11/img/wallpaper/ThemeA/img0.jpg": "825516e74600c2cff57c3b72d6cac7ef6bcba5f646c00bab5f96bc50cf46a9ce",
  "11/img/wallpaper/ThemeA/img1.jpg": "9169ebdc4d3ee9cd1b7ae30d4ea305e10fa8dfd078f2125c7b276836144bef02",
  "11/img/wallpaper/ThemeA/img2.jpg": "adb5b8abbfe039be0643e4fd32b043e238f67973ab38918f385984a25efcc969",
  "11/img/wallpaper/ThemeA/img3.jpg": "72c7e52521a84f2a42251286ea1b021ee91347ed5b042956940d494dac90ffa8",
  "11/img/wallpaper/ThemeB/img0.jpg": "6bbc589a451ffb8b57794d671b14c47e03fd6835c107b2f003a73d5d80132f64",
  "11/img/wallpaper/ThemeB/img1.jpg": "539679064d59ee925c22c3d827d557151ea5b6dd75e225401121b8a998bab7ab",
  "11/img/wallpaper/ThemeB/img2.jpg": "0afaf0f359009a931b8d0019f0ea2bd37b0982985a73b999d6ae16eade790ca6",
  "11/img/wallpaper/ThemeB/img3.jpg": "9a3cd4fdb19ea552fd4016b2eb01b0239731e1f1c5ab7e288ff63203ad88ca72",
  "11/img/wallpaper/ThemeC/img0.jpg": "c901568876fe978099d33d88ac8a1ce6af5a2e01d58926f7ccd7877ac417250b",
  "11/img/wallpaper/ThemeC/img1.jpg": "35f181bb15c006f6c859d60403238154bb6ca918bd4c877ea8c7a7b76b211192",
  "11/img/wallpaper/ThemeC/img2.jpg": "2fff4a48c1cc55667d8af3e25d68b406d681313b4b705b4827600197e9b0df79",
  "11/img/wallpaper/ThemeC/img3.jpg": "50a31b4b64e9e8a0b8af1c1265cb9c9003cee836b86020c70f719915d9241905",
  "11/img/wallpaper/ThemeD/img0.jpg": "86b19516bdeabab3f341b6504432444004d6ecd1f665dcc3e9ce05e3141faf2b",
  "11/img/wallpaper/ThemeD/img1.jpg": "c290caed020e69d78de033ac4e1b23b008d5af61fecd1b810cabec8ed8c0b75f",
  "11/img/wallpaper/ThemeD/img2.jpg": "c3ea23f8196dd579e92aaf197e5d49089220eb3e61a4247f6e4d8b887d6bc7e1",
  "11/img/wallpaper/ThemeD/img3.jpg": "bab19428e92ce9ea76c367b17ff98a10be19521514f66ad5001b8c89a08f7040",
  "11/img/windows11.png": "72242732406fd08242032564242fdba40622706f9e5b448b2344c12cb659970f",
  "11/LICENCE.txt": "a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499",
  "11/locales/en/translate.json": "c6f18811aaa61495c9e5b30897c1052f0788852fcc5f854290fa3cb7cdcf338c",
  "11/manifest.json": "c2d9eed42a1319f521f0373f9c97d802d54cfe81c3f6ee995b8b8e6aa1da5410",
  "11/start.html": "57874e50a13428bb52687bdde5c61ac22b516139302f8ca1bf1376fc304690f1",
  "11/style.css": "578f24030c7012f055af5d6d272c5c9b1b0a7f2a1180c193df5b6e08a2cc1013",
  "xp/favicon.ico": "4bb124cbba91265daf091fdf98d37acbb783a0c116cb1dcb268430f15b547f58",
  "xp/LICENCE.txt": "3c27e144cde043ddd87548fa29026569e0a9df4f7718d886bc53c75ea25c43ec",
  "xp/manifest.json": "f332899fe0ebd77095e0458cbef0597d8309db67f099e77ae42879fdf68cd0ce",
  "xp/start.html": "e7225b06a9e8bbea9e52c5ddfc3ce5265e6a2d942d83755aee708cfeb2917fde",
  "xp/static/css/main.ef843974.css": "9741e0a259d8fd122de66a93e17208437c1e5c317db461d4e13045b1e2c78911",
  "xp/static/js/main.daa71b30.js": "e538f329f55180287999dfcd7e873712cdf48be9baeabc8e3b83df660c8925e7",
  "xp/static/js/main.daa71b30.js.LICENSE.txt": "c1642a9c388618a5d9d6979242ca82debfbcecdeef0b0ddf0d48792680a02439",
  "xp/static/media/all-programs.bcaf5973986a068c6a92.ico": "4a344fd4cec7639fd800ec24d324d7af04d96b3425de628bbf3489fdbf8332b6",
  "xp/static/media/error.c8da1695dd177fc9e8ec.wav": "4b51ec1b1b14889bc2c2cdad8c80dafc974d78b9292c3ccb344e44e93383cac4",
  "xp/static/media/find.303b87f499358979b1c66a3da1584e67.svg": "3941c2033da955f6fb47df3b6cc126c0de060bc7331bf0750f888d3486081070",
  "xp/static/media/hills.36ac8733f129e5d86dbd55deac9ac104.svg": "27015b1a49093510c1ad3791d6046c4a2b01aa05d60084677d1cb8c06d296158",
  "xp/static/media/narrator.aeadcf16c506a1b17f3e.ico": "e7be31586baec5bb39bcedf604354b7d3fb6aef3036b9baf3cd7d487b39daed9",
  "xp/static/media/restart.dc491046c84e4c14e552.ico": "f7cad8017aa941c751f70db1e9bcb68c76328156c1026d943ae444f998d49d8e",
  "xp/static/media/restore.13115734763eedd58881.ico": "680ceb5678607f796543d7df768d494065405c4f17f9980b7b35508024c40d9e",
  "xp/static/media/smile.45b54b9d335aea400da0859475daa434.svg": "ce4d42bfe233e8eb5aa713f7e21369ebd4c412b51b806bf0b66edcccd462d6b9",
  "xp/static/media/view-info.5e4c445dd01928577a8f.ico": "b668f5ae04ff2d224baba2b8fa2cbdcf37ff183db25b6fa4eff3de21ef981b5b",
  "xp/static/media/wordmark-small.808aec747171954ca39599a2b71f66d1.svg": "544d0f7b761f9ba9b0395f26f884d3c403fb110cc5cb77f0ea404cc53014c4ee",
  "xp/static/media/wordmark.7afeabee0049e48cef7affd91744d1c0.svg": "495b01ee30d73dce80da250476d51f8da3695299e83dcb5cf0ad40f4cf815cf4",
};


/* ------------------------------------------------------------------ *
 *  helpers                                                            *
 * ------------------------------------------------------------------ */

const sha256 = buf => createHash("sha256").update(buf).digest("hex");
const fileHash = p => sha256(readFileSync(p));
const mb = n => (n / 1048576).toFixed(1) + " MB";

function walk(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { out.push(...walk(p, base)); } else { out.push(relative(base, p)); }
  }
  return out;
}

function run(cmd, args, cwd, env) {
  try {
    execFileSync(cmd, args, {
      cwd, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...(env || {}) },
      maxBuffer: 64 * 1024 * 1024
    });
  } catch (e) {
    const said = [e.stdout, e.stderr].filter(Boolean).map(b => b.toString()).join("\n");
    throw new Error(`${cmd} ${args.join(" ")} failed in ${cwd}\n${said.split("\n").slice(-40).join("\n")}`);
  }
}

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 0) { return; }
  mkdirSync(dirname(dest), { recursive: true });
  process.stdout.write(`    fetching ${url}\n`);
  const res = await fetch(url);
  if (!res.ok) { throw new Error(`${res.status} for ${url}`); }
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

/* ------------------------------------------------------------------ *
 *  patching                                                           *
 * ------------------------------------------------------------------ */

function applyPatches(src, project) {
  for (const p of project.patches) {
    const path = join(src, p.file);
    if (!existsSync(path)) { throw new Error(`${project.id}: ${p.file} is gone from upstream`); }
    const text = readFileSync(path, "utf8");
    const n = text.split(p.from).length - 1;
    if (n !== p.count) {
      throw new Error(
        `${project.id}/${p.file}: expected ${p.count} of\n      ${JSON.stringify(p.from.slice(0, 90))}\n` +
        `    found ${n}. Upstream has changed; read what it does now before touching the count.`);
    }
    writeFileSync(path, text.split(p.from).join(p.to));
  }
  for (const [from, to] of project.copy || []) {
    const dest = join(src, to);
    const want = project.swap && project.swap[to];
    if (want) {
      /* a whole-file replacement only means anything if the file it
         replaces is the one it was written against. The tree is unpacked
         fresh every run, so what is on disk here is upstream's own file. */
      if (!existsSync(dest)) { throw new Error(`${project.id}: ${to} is gone from upstream`); }
      const got = fileHash(dest);
      if (got !== want) {
        throw new Error(`${project.id}/${to}: replacing a file that has changed\n    expected ${want}\n    got      ${got}\n` +
                        `    Read what upstream does now before repointing tools/windows/${from}.`);
      }
    }
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(join(CONF, from), dest);
  }
}

/* ---- generated files ----
   Several of the windows are rewired rather than removed, and these write
   the data they read. Each is deterministic: the same inputs give the same
   bytes, which is what lets the built output be pinned. */

const GENERATE = {
  /* The music app's catalogue: the site's own jukebox, in the shape the app
     already reads. tools/windows/tracks.json is the committed copy of what
     tools/fetch-music.mjs pins, so this builds without the music tree. */
  jukebox(src) {
    const tracks = JSON.parse(readFileSync(join(CONF, "tracks.json"), "utf8"));
    const genres = [];
    for (const t of tracks) {
      let g = genres.filter(x => x.id == t.genre)[0];
      if (!g) { g = { id: t.genre, name: t.genreName, data: [] }; genres.push(g); }
      g.data.push(t.id);
    }
    const songs = tracks.map(t => ({
      song_id: t.id,
      song_name: t.title,
      song_artist: t.artist,
      song_duration: t.seconds,
      song_image: `img/asset/genre-${t.genre}.svg`,
      album_name: t.genreName,
      download_links: [t.file, t.file]
    }));
    const albums = genres.map(g => ({
      id: g.id,
      album_name: g.name,
      album_artist: "The site's own jukebox",
      album_image: `img/asset/genre-${g.id}.svg`,
      year: 2026,
      data: g.data
    }));
    writeFileSync(
      join(src, "src/containers/applications/apps/assets/jukebox.json"),
      JSON.stringify({ songs, albums }, null, 1));

    /* the app's home page: one row of genres, and the same genres again as
       playlists down the sidebar */
    const cards = genres.map(g => ({
      type: "mix", img: `img/asset/genre-${g.id}.svg`,
      name: g.name, desc: `${g.data.length} tracks, all openly licensed`,
      data: g.data
    }));
    const songCards = tracks.slice(0, 8).map(t => ({
      type: "song", img: `img/asset/genre-${t.genre}.svg`,
      name: t.title, desc: t.artist, data: t.id
    }));
    const home = [
      { name: "The jukebox", desc: "Open-licensed music, served from this site", cards },
      { name: "Tracks", desc: "Every one of them credits its composer", cards: songCards }
    ];
    const playlist = genres.map(g => ({
      type: "play", img: `img/asset/genre-${g.id}.svg`,
      name: g.name, desc: "From this site's jukebox", data: g.data
    }));
    writeFileSync(
      join(src, "src/containers/applications/apps/assets/songs.json"),
      JSON.stringify({ home, queue: genres[0].data, playlist }, null, 1));

    /* a cover per genre: the site's ground, one hue */
    const hue = { chill: 205, jazz: 32, classical: 268, ambient: 178, synthwave: 316, orchestral: 12, chiptune: 96 };
    const dir = join(src, "public/img/asset");
    mkdirSync(dir, { recursive: true });
    for (const g of genres) {
      const h = hue[g.id] !== undefined ? hue[g.id] : 210;
      writeFileSync(join(dir, `genre-${g.id}.svg`), cover(h));
    }
    return `${tracks.length} tracks in ${genres.length} genres`;
  },

  /* The store's catalogue: this site's own games. Every url is a path on
     this origin, so an installed one opens in a window on the desktop and
     is still served from here. The icon is the page's own social card. */
  storeCatalogue(src) {
    const pages = JSON.parse(readFileSync(join(CONF, "pages.json"), "utf8"));
    const items = pages
      .filter(g => g.kind === "game")
      .map(g => ({
        name: g.title,
        icon: `/assets/img/og/${g.slug}.jpg`,
        type: "game",
        data: {
          type: "IFrame",
          url: `/${g.slug}/`,
          gallery: [`/assets/img/og/${g.slug}.jpg`],
          desc: g.desc,
          feat: g.tag,
          invert: false
        }
      }));
    writeFileSync(
      join(src, "src/containers/applications/apps/assets/store.json"),
      JSON.stringify(items, null, 1));
    return `${items.length} of this site's games in the store`;
  },

  /* The store's four shelves, which were other people's films and games.
     They are lists of names in the reducer, and the tile art is looked up
     from the name, so pointing them at this site's pages is a matter of
     rewriting the four arrays and letting the social cards do the rest. */
  storeFront(src) {
    const pages = JSON.parse(readFileSync(join(CONF, "pages.json"), "utf8"));
    const games = pages.filter(p => p.kind === "game").map(p => p.slug);
    const tools = pages.filter(p => p.kind === "tool").map(p => p.slug);
    const watch = pages.filter(p => ["simulation", "generative", "physics", "star map", "fractal"]
      .indexOf(p.tag) >= 0).map(p => p.slug);
    /* the same page must not be in two shelves twice over, and a shelf that
       scrolls wants more than it can show */
    const shelf = (list, n, from) => list.filter(x => from.indexOf(x) < 0).slice(0, n);
    const ribbon = games.slice(0, 10);
    const gamerib = shelf(games, 10, ribbon);
    const apprib = shelf(tools, 10, ribbon);
    const movrib = shelf(watch.length ? watch : tools, 10, ribbon.concat(gamerib, apprib));
    const path = join(src, "src/reducers/globals.js");
    let text = readFileSync(path, "utf8");
    for (const [key, list] of [["ribbon", ribbon], ["apprib", apprib], ["gamerib", gamerib], ["movrib", movrib]]) {
      const re = new RegExp(`  ${key}: \\[[^\\]]*\\],`);
      if (!re.test(text)) { throw new Error(`store front: ${key} is not an array in globals.js any more`); }
      text = text.replace(re, `  ${key}: [\n${list.map(x => `    ${JSON.stringify(x)},`).join("\n")}\n  ],`);
    }
    writeFileSync(path, text);

    /* the hero at the top of the front page, which was a film poster */
    writeFileSync(join(src, "public/img/asset/store-home.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 520" width="1600" height="520">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#12305c"/>
      <stop offset="0.55" stop-color="#0a1a34"/>
      <stop offset="1" stop-color="#05070d"/>
    </linearGradient>
  </defs>
  <rect width="1600" height="520" fill="url(#g)"/>
  <g stroke="#4da3ff" stroke-opacity="0.18" fill="none" stroke-width="2">
    <path d="M-40 430 C 300 330, 620 470, 940 360 C 1180 280, 1420 330, 1660 270"/>
    <path d="M-40 470 C 320 380, 640 510, 960 410 C 1200 336, 1440 380, 1660 320"/>
    <path d="M-40 390 C 280 290, 600 430, 920 310 C 1160 222, 1400 280, 1660 220"/>
  </g>
  <text x="72" y="250" fill="#f5f5f7" font-family="Segoe UI, system-ui, sans-serif" font-size="62" font-weight="600">Everything on this site</text>
  <text x="72" y="304" fill="#a1a1a6" font-family="Segoe UI, system-ui, sans-serif" font-size="24">Install one and it opens in a window on this desktop</text>
</svg>
`);
    return `${ribbon.length + apprib.length + gamerib.length + movrib.length} tiles on the store front`;
  },

  /* The widget pane's news is a snapshot of Indian newspapers from July
     2021, every headline linking out and every card painted with a
     photograph from the paper that ran it. The pane is a good thing; the
     data is not ours and its pictures are twenty-odd requests to twenty-odd
     strangers. So the pane reads this site instead, and the picture on each
     card is that page's own social card. */
  siteNews(src) {
    const pages = JSON.parse(readFileSync(join(CONF, "pages.json"), "utf8"));
    const articles = pages.map(it => ({
      source: { id: null, name: it.tag },
      author: null,
      title: it.title,
      description: it.desc,
      url: `/${it.slug}/`,
      urlToImage: `/assets/img/og/${it.slug}.jpg`,
      publishedAt: null,
      content: null
    }));
    writeFileSync(join(src, "src/reducers/news.json"),
      JSON.stringify({ status: "ok", totalResults: articles.length, articles }, null, 1));
    return `${articles.length} of this site's pages in the widget pane`;
  },

  /* "On this day" keeps the Wikipedia text it shipped with, which is a fact
     and is CC BY-SA, and keeps the link to the article. The photographs
     beside it are not ours to serve, so the card falls back to its panel. */
  scrubWidgetImages(src) {
    let n = 0;
    const hist = JSON.parse(readFileSync(join(src, "src/reducers/history.json"), "utf8"));
    const strip = obj => {
      if (!obj || typeof obj != "object") { return; }
      for (const k of Object.keys(obj)) {
        if (["thumbnail", "originalimage"].indexOf(k) >= 0) { delete obj[k]; n++; }
        else { strip(obj[k]); }
      }
    };
    strip(hist);
    writeFileSync(join(src, "src/reducers/history.json"), JSON.stringify(hist, null, 1));
    return `${n} Wikipedia pictures out of the on-this-day card`;
  },

  /* Winamp shipped with twelve demo tracks, each a raw.githubusercontent
     url. The player is real and works, so it is handed the site's own
     jukebox instead of being switched off. */
  winampConfig(src) {
    const tracks = JSON.parse(readFileSync(join(CONF, "tracks.json"), "utf8"));
    const pick = [];
    const seen = {};
    for (const t of tracks) {
      if (seen[t.genre]) { continue; }
      seen[t.genre] = 1;
      pick.push(t);
    }
    const body = pick.map(t => `  {
    metaData: {
      artist: ${JSON.stringify(t.artist)},
      title: ${JSON.stringify(t.title)},
    },
    url: ${JSON.stringify(t.file)},
    duration: ${t.seconds},
  },`).join("\n");
    writeFileSync(join(src, "src/WinXP/apps/Winamp/config.js"),
`/* Written by tools/fetch-windows.mjs.

   Upstream ships twelve demo tracks, each fetched from a raw.githubusercontent
   url at play time. These are the site's own jukebox tracks, served from
   /music/ on this origin and pinned by tools/fetch-music.mjs. Every one is
   openly licensed and credited on /music/. */
export const initialTracks = [
${body}
];
`);
    return `${pick.length} jukebox tracks in Winamp`;
  }
};

/* One cover per genre. No lettering on it: the app draws the name over the
   art itself, and two of them on top of each other is what upstream's
   album art never had to deal with. */
function cover(h) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500" width="500" height="500">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${h} 62% 34%)"/>
      <stop offset="1" stop-color="hsl(${(h + 40) % 360} 48% 12%)"/>
    </linearGradient>
  </defs>
  <rect width="500" height="500" fill="url(#g)"/>
  <g fill="none" stroke="hsl(${h} 70% 78%)" stroke-opacity="0.35" stroke-width="3">
    <circle cx="250" cy="250" r="60"/><circle cx="250" cy="250" r="110"/>
    <circle cx="250" cy="250" r="160"/><circle cx="250" cy="250" r="210"/>
  </g>
  <circle cx="250" cy="250" r="26" fill="hsl(${h} 70% 84%)"/>
</svg>
`;
}

/* ------------------------------------------------------------------ *
 *  after the build                                                    *
 * ------------------------------------------------------------------ */

function prune(dir, patterns) {
  let n = 0;
  for (const rel of walk(dir)) {
    const hit = patterns.some(p =>
      p.startsWith("**/") ? rel.endsWith(p.slice(3).replace("*", ""))
        : p.endsWith("/") ? rel.startsWith(p)
          : rel === p);
    if (hit) { rmSync(join(dir, rel)); n++; }
  }
  return n;
}

/* The policy goes into the document itself rather than into _headers,
   because it belongs to this build and not to the site: a page under
   /windows/ is the one place on here that runs somebody else's code. */
function harden(dir, project) {
  const from = join(dir, "index.html");
  const path = join(dir, "start.html");
  if (!existsSync(from)) { throw new Error(`${project.id}: the build produced no index.html`); }
  let html = readFileSync(from, "utf8");
  if (html.includes("Content-Security-Policy")) {
    throw new Error(`${project.id}: the built document already has a policy of its own`);
  }
  const tag = `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`;
  const at = html.indexOf("<head>");
  if (at < 0) { throw new Error(`${project.id}: no <head> in the built document`); }
  html = html.slice(0, at + 6) + "\n    " + tag + html.slice(at + 6);
  writeFileSync(path, html);
  rmSync(from);
}

/* Every absolute url left in the built output, minus the ones that are
   text rather than a request. A hit here is not automatically a leak, but
   it is the list to read before believing the request log. */
function survey(dir, allowed) {
  const found = {};
  for (const rel of walk(dir)) {
    if (!/\.(js|css|html|json|svg|txt|webmanifest)$/.test(rel)) { continue; }
    const text = readFileSync(join(dir, rel), "utf8");
    for (const m of text.matchAll(/https?:\/\/[a-zA-Z0-9._~:/?#@!$&'()*+,;=%-]{4,}/g)) {
      const url = m[0];
      if (INERT.concat(allowed).some(i => url.startsWith(i))) { continue; }
      const host = url.replace(/^(https?:\/\/[^/]+).*$/, "$1");
      (found[host] = found[host] || new Set()).add(rel);
    }
  }
  return found;
}

/* ------------------------------------------------------------------ *
 *  the fetch                                                          *
 * ------------------------------------------------------------------ */

async function fetchAll() {
  mkdirSync(WORK, { recursive: true });
  const seenSrc = {}, seenOut = {};

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  const manifest = {
    generated: new Date().toISOString(),
    limit: LIMIT, bytes: 0, files: 0, builds: {}
  };
  const leaks = {};

  for (const p of PROJECTS) {
    console.log(`==> ${p.title}  ${p.repo}@${p.sha.slice(0, 10)}  ${p.licence}`);

    const gz = join(WORK, "src", `${p.id}.tar.gz`);
    await download(`https://codeload.github.com/${p.repo}/tar.gz/${p.sha}`, gz);
    const tar = gunzipSync(readFileSync(gz));
    const gotTar = sha256(tar), gotGz = fileHash(gz);
    const want = SOURCE_SHA[p.repo];
    if (want) {
      if (want.tar !== gotTar) {
        throw new Error(`${p.repo}: the archive is not what is pinned\n    expected ${want.tar}\n    got      ${gotTar}`);
      }
      if (want.gz !== gotGz) {
        console.log(`    note: the gzip wrapper differs from the pin, the tar inside matches, so this is GitHub recompressing`);
      }
    } else {
      seenSrc[p.repo] = { tar: gotTar, gz: gotGz };
    }

    /* Every run starts from a tree freshly unpacked out of the pinned
       archive, because the patches rewrite files in place and a second run
       over an already patched file makes every count in the table a lie.
       node_modules is the one thing kept: it is installed once into
       WORK/deps/<id> and linked in, so a rerun is an extract and a build
       rather than another 1,671 packages. */
    const deps = join(WORK, "deps", p.id);
    const src = join(WORK, "build", p.id);
    const tarPath = join(WORK, "src", `${p.id}.tar`);
    writeFileSync(tarPath, tar);

    if (!existsSync(join(deps, "node_modules"))) {
      rmSync(deps, { recursive: true, force: true });
      mkdirSync(deps, { recursive: true });
      run("tar", ["xf", tarPath, "-C", deps, "--strip-components=1"], WORK);
      console.log("    installing");
      run(p.install[0], p.install.slice(1), deps, p.env);
    }

    rmSync(src, { recursive: true, force: true });
    mkdirSync(src, { recursive: true });
    run("tar", ["xf", tarPath, "-C", src, "--strip-components=1"], WORK);
    symlinkSync(join(deps, "node_modules"), join(src, "node_modules"), "dir");

    applyPatches(src, p);
    for (const g of p.generate || []) {
      console.log(`    ${GENERATE[g](src)}`);
    }

    console.log("    building");
    run(p.build[0], p.build.slice(1), src, p.env);

    const built = join(src, p.built);
    const dropped = prune(built, p.prune || []);
    harden(built, p);
    if (p.licenceFile) { cpSync(join(src, p.licenceFile), join(built, "LICENCE.txt")); }

    const off = survey(built, p.inert || []);
    const hosts = Object.keys(off).sort();
    if (hosts.length) {
      leaks[p.id] = off;
      console.log(`    ${hosts.length} absolute host${hosts.length === 1 ? "" : "s"} left in the output:`);
      for (const h of hosts) { console.log(`      ${h}   ${[...off[h]].slice(0, 3).join(" ")}`); }
    } else {
      console.log("    no off-origin url left in the output");
    }

    const dest = join(OUT, p.id);
    cpSync(built, dest, { recursive: true });

    let bytes = 0, files = 0;
    for (const rel of walk(dest)) {
      const size = statSync(join(dest, rel)).size;
      if (size > LIMIT) { throw new Error(`windows/${p.id}/${rel} is ${mb(size)}, over the Pages limit of ${mb(LIMIT)}`); }
      const key = `${p.id}/${rel}`;
      const h = fileHash(join(dest, rel));
      if (HASHES[key] && HASHES[key] !== h) {
        throw new Error(`${key}: hash changed\n    pinned ${HASHES[key]}\n    got    ${h}`);
      }
      if (!HASHES[key]) { seenOut[key] = h; }
      bytes += size; files++;
    }
    manifest.builds[p.id] = {
      title: p.title, repo: p.repo, sha: p.sha, licence: p.licence,
      path: `/windows/${p.id}/`, bytes, files
    };
    manifest.bytes += bytes; manifest.files += files;
    console.log(`    ${files} files, ${mb(bytes)}, ${dropped} pruned`);
  }

  writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));
  console.log(`==> ${manifest.files} files, ${mb(manifest.bytes)}`);

  const unpinned = Object.keys(seenOut).length + Object.keys(seenSrc).length;
  if (unpinned) {
    console.log(`\n${unpinned} hashes are not pinned yet. Run with --hashes and paste the tables in.`);
  }
  if (Object.keys(leaks).length) {
    console.log("\nRead the hosts above before trusting the request log.");
  }
  return manifest;
}

/* --check: is windows/ exactly what the table says? No network, no build.
   deploy.sh runs it, so a missing or altered file stops the deploy. */
function check() {
  let bad = 0, n = 0, total = 0;
  const keys = Object.keys(HASHES);
  if (!keys.length) { console.log("    nothing pinned, run --hashes"); return false; }
  for (const k of keys) {
    const p = join(OUT, k);
    n++;
    if (!existsSync(p)) { console.log(`    MISSING windows/${k}`); bad++; continue; }
    const size = statSync(p).size;
    total += size;
    if (size > LIMIT) { console.log(`    OVERSIZE windows/${k} at ${mb(size)}`); bad++; }
    if (fileHash(p) !== HASHES[k]) { console.log(`    CHANGED windows/${k}`); bad++; }
  }
  for (const p of PROJECTS) {
    const idx = join(OUT, p.id, "start.html");
    if (!existsSync(idx)) { console.log(`    MISSING windows/${p.id}/start.html`); bad++; continue; }
    if (!readFileSync(idx, "utf8").includes(CSP)) {
      console.log(`    windows/${p.id}/start.html does not carry the policy this build was hardened with`);
      bad++;
    }
  }
  if (!existsSync(join(OUT, "manifest.json"))) { console.log("    MISSING windows/manifest.json"); bad++; }
  console.log(`    ${PROJECTS.length} builds, ${n} files, ${mb(total)}, ${bad ? bad + " problems" : "all match"}`);
  return bad === 0;
}

/* Two tables, in the shape they are pasted in above. */
function printHashes() {
  const src = [];
  for (const p of PROJECTS) {
    const gz = join(WORK, "src", `${p.id}.tar.gz`);
    if (!existsSync(gz)) { continue; }
    const tar = gunzipSync(readFileSync(gz));
    src.push(`  "${p.repo}": { tar: "${sha256(tar)}", gz: "${fileHash(gz)}" },`);
  }
  const out = [];
  if (existsSync(OUT)) {
    for (const rel of walk(OUT)) {
      if (rel === "manifest.json") { continue; }
      out.push(`  ${JSON.stringify(rel)}: "${fileHash(join(OUT, rel))}",`);
    }
  }
  console.log("const SOURCE_SHA = {\n" + src.join("\n") + "\n};\n\nconst HASHES = {\n" + out.join("\n") + "\n};");
}

/* Rewrites the two committed snapshots from the live site: the pages the
   store and the widget pane show, and the jukebox tracks the music apps
   play. Run it when the site's own lists have moved, then rerun the fetch
   and repin. Nothing else reads src/data/manifest.json or music/. */
function refreshSnapshots() {
  const manifest = JSON.parse(readFileSync(join(ROOT, "src/data/manifest.json"), "utf8"));
  const cards = existsSync(join(ROOT, "assets/img/og"))
    ? new Set(readdirSync(join(ROOT, "assets/img/og")).filter(f => f.endsWith(".jpg")).map(f => f.slice(0, -4)))
    : new Set();
  /* the three pages that are a whole machine in a frame are left out: a
     store that sells the desktop it is running on costs a visitor a nested
     copy of the whole thing */
  const skip = ["windows.html", "os.html", "console.html"];
  const tag = it => (it.tags || []).filter(t => t != "game" && t != "tool")[0] || it.group || "sayer";
  const rows = [];
  for (const [kind, list] of [["game", manifest.games], ["tool", manifest.tools]]) {
    for (const it of list) {
      const slug = it.url.replace(/\.html$/, "");
      if (skip.indexOf(it.url) >= 0 || !cards.has(slug)) { continue; }
      rows.push({ slug, kind, title: it.title, desc: it.desc, tag: tag(it) });
    }
  }
  rows.sort((a, b) => a.slug.localeCompare(b.slug));
  writeFileSync(join(CONF, "pages.json"), JSON.stringify(rows, null, 1) + "\n");
  console.log(`    tools/windows/pages.json: ${rows.length} pages with a social card`);

  const src = join(ROOT, "music/tracks.json");
  if (!existsSync(src)) {
    console.log("    music/tracks.json is not here, so tracks.json is left as it is");
    return;
  }
  const tracks = JSON.parse(readFileSync(src, "utf8")).map(t => ({
    id: t.id, genre: t.genre, genreName: t.genreName, title: t.title,
    artist: t.artist, seconds: t.seconds, file: t.file, licence: t.licence
  }));
  writeFileSync(join(CONF, "tracks.json"), JSON.stringify(tracks, null, 1) + "\n");
  console.log(`    tools/windows/tracks.json: ${tracks.length} tracks`);
}

if (MODE === "--pages") {
  refreshSnapshots();
} else if (MODE === "--check") {
  process.exit(check() ? 0 : 1);
} else if (MODE === "--hashes") {
  printHashes();
} else {
  await fetchAll();
  console.log("==> done");
}
