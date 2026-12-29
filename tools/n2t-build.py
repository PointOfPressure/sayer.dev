#!/usr/bin/env python3
"""The nand2tetris web IDE for /nand2tetris/, from its own source.

  git clone https://github.com/nand2tetris/web-ide tmp/rip/ext/web-ide   (pinned below)
  python3 tools/n2t-build.py tmp/rip/ext/web-ide        (needs Node 24, fnm's copy is used)

Patches the source before building: no Google Analytics (the consent banner
never shows and every tracking call does nothing), no service worker, dark
by default, served from /n2t-ide/. Copies the build to src/standalone/n2t-ide/
(deploy.sh mirrors it, /nand2tetris/ embeds it) and adds our skin to every
route's page. MIT: LICENSE and a NOTICE of the changes go alongside."""
import glob, os, shutil, subprocess, sys
COMMIT = "80be8ff"
src = os.path.abspath(sys.argv[1])
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, "src/standalone/n2t-ide")
node = os.path.expanduser("~/.local/share/fnm/node-versions/v24.21.0/installation/bin")
env = dict(os.environ, PATH=node + ":" + os.environ["PATH"], CI="true")

ICONED = ["web/src/pages/compiler.tsx", "web/src/pages/chip.tsx", "web/src/pages/asm.tsx", "web/src/pages/vm.tsx",
          "web/src/shell/test_panel.tsx", "components/src/chips/memory.tsx", "components/src/runbar.tsx"]
PATCHED = ["web/vite.config.ts", "web/src/index.tsx", "web/src/tracking.tsx", "web/src/App.context.ts", "web/src/pico/icon.scss",
           "web/src/App.tsx"] + ICONED
# start from the upstream text every time, so a rerun patches clean files
subprocess.check_call(["git", "checkout", "--"] + PATCHED, cwd=src)
def edit(rel, pairs):
    p = os.path.join(src, rel); s = open(p).read()
    for a, b in pairs:
        if a not in s and b in s: continue
        assert s.count(a) == 1, (rel, a[:60]); s = s.replace(a, b)
    open(p, "w").write(s)
edit("web/vite.config.ts", [('base: "/web-ide/"', 'base: "/n2t-ide/"')])
edit("web/src/index.tsx", [("\n  registerServiceWorker();", "\n  // no service worker here: the page around it is the app\n  // registerServiceWorker();")])
edit("web/src/tracking.tsx", [
 ('export function startTracking() {\n  ReactGA.initialize(GA4_ID);\n  ReactGA.send("pageview");\n}',
  "// sayer.pages.dev: no analytics, so nothing is ever started\nexport function startTracking() {}"),
 ('function trackPage(page: string) {\n  ReactGA.send({ hitType: "pageview", page });\n}', "function trackPage(_page: string) {}"),
 ("  if (stop) return;\n", "  if (stop || !stop) return;\n"),
 ("  const [show, setShow] = useState<boolean>(!haveAsked);", "  const [show, setShow] = useState<boolean>(false && !haveAsked);"),
])
edit("web/src/App.context.ts", [('return isTheme(stored) ? stored : "system";', 'return isTheme(stored) ? stored : "dark";')])
# Monaco from the bundle, set up before anything can create an editor: built,
# the setup ran late and the editor fetched its own copy from jsdelivr
edit("web/src/index.tsx", [('import React from "react";', 'import "./shell/monacoSetup";\nimport React from "react";')])
# the icon font from here, not from Google
FONT = "https://fonts.gstatic.com/s/materialsymbolsoutlined/v380/kJEhBvYX7BgnkSrUwT8OhrdQw4oELdPIeeII9v6oFsI.woff2"
font = os.path.join(src, "web/public/material-symbols-outlined.woff2")
if not os.path.exists(font):
    subprocess.check_call(["curl", "-sL", "-o", font, FONT])
edit("web/src/pico/icon.scss", [(
 '@import url("https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200");',
 "@font-face { font-family: 'Material Symbols Outlined'; font-style: normal; font-weight: 100 700;\n"
 "  src: url(/n2t-ide/material-symbols-outlined.woff2) format('woff2'); }\n"
 ".material-symbols-outlined { font-family: 'Material Symbols Outlined'; font-weight: normal; font-style: normal; font-size: 24px;\n"
 "  line-height: 1; letter-spacing: normal; text-transform: none; display: inline-block; white-space: nowrap; word-wrap: normal;\n"
 "  direction: ltr; -webkit-font-feature-settings: 'liga'; -webkit-font-smoothing: antialiased; }")])

# the swc macro (6.7) hashes ids in plain base64, the catalog compiler (6.10)
# in url-safe base64, so any label with a + or / in its id showed the id
edit("web/src/App.tsx", [("i18n.load(messages);",
  "for (const m of Object.values(messages)) {\n"
  "  for (const k of Object.keys(m)) { const s = k.replace(/-/g, \"+\").replace(/_/g, \"/\"); if (!(s in m)) m[s] = m[k]; }\n"
  "}\ni18n.load(messages);")])
# the emoji buttons become the Material icons upstream left commented out beside them
ICON = '<span className="material-symbols-outlined">%s</span>'
edit("components/src/runbar.tsx", [('{runner.state.running ? "⏸" : "️⏩"}',
  '{runner.state.running ? <span className="material-symbols-outlined">pause</span> : <span className="material-symbols-outlined">fast_forward</span>}')])
EMOJI = [("📂", "folder_open"), ("⬇️", "download"), ("➡️", "play_arrow"), ("⏮", "fast_rewind"), ("⤵️", "move_down"), ("🆑", "delete"), ("↩️", "undo")]
for rel in ICONED:
    p = os.path.join(src, rel); s = open(p).read()
    for e, name in EMOJI:
        s = s.replace(e, ICON % name)
    open(p, "w").write(s)

run = lambda *a: subprocess.check_call(list(a), cwd=src, env=env)
run("npm", "install", "--ignore-scripts", "--no-audit", "--no-fund")
for w in ("projects", "runner", "simulator", "cli"):
    run("npm", "run", "build", "-w", w)
run("node_modules/.bin/tsc", "--build", "components")
run("npm", "run", "postbuild", "-w", "components")
run("npm", "run", "build", "-w", "web")

shutil.rmtree(out, ignore_errors=True)
shutil.copytree(os.path.join(src, "web/build"), out, ignore=shutil.ignore_patterns("service-worker.js"))
shutil.copy(os.path.join(src, "LICENSE"), os.path.join(out, "LICENSE.txt"))
shutil.copy(os.path.join(root, "tools/n2t-skin.css"), os.path.join(out, "sayer-skin.css"))
for page in glob.glob(os.path.join(out, "**/index.html"), recursive=True):
    s = open(page).read()
    if "sayer-skin.css" not in s:
        s = s.replace("</head>", '  <link rel="stylesheet" href="/n2t-ide/sayer-skin.css" />\n</head>', 1)
        open(page, "w").write(s)
open(os.path.join(out, "NOTICE.txt"), "w").write(
    "nand2tetris web IDE, github.com/nand2tetris/web-ide at %s, by David Souther and contributors, MIT (LICENSE.txt).\n"
    "Changed for sayer.pages.dev: Google Analytics and its consent banner, and the service worker, are\n"
    "switched off in the source; Monaco is set up first so it is never fetched from a CDN; the\n"
    "Material Symbols font (Apache-2.0, Google) is served from here; the theme starts dark; the emoji buttons are Material icons; it is served from\n"
    "/n2t-ide/; sayer-skin.css is added over its theme.\n" % COMMIT)
print("n2t ->", out)
