#!/usr/bin/env python3
"""svg-path-editor for /svg-path/, from its own source.

  git clone https://github.com/Yqnn/svg-path-editor tmp/rip/ext/svg-path-editor   (pinned below)
  cd tmp/rip/ext/svg-path-editor && npm install --ignore-scripts
  python3 tools/svgedit-build.py tmp/rip/ext/svg-path-editor

Patches the source before building: no Google Analytics, no Google Fonts
(the icon font is served from here, the text uses the system font), no
service worker. Builds it for /svgedit/, copies the result to
src/standalone/svgedit/ (deploy.sh mirrors it, the page embeds it) and adds
our skin. Apache-2.0: LICENSE and a NOTICE of the changes go alongside."""
import os, re, shutil, subprocess, sys
COMMIT = "937d75a"
src = os.path.abspath(sys.argv[1])
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, "src/standalone/svgedit")

def patch(rel, fn):
    p = os.path.join(src, rel); s = open(p).read(); t = fn(s)
    if t != s: open(p, "w").write(t)

def index(s):
    s = re.sub(r'\s*<link rel="preconnect" href="https://fonts.gstatic.com">', "", s)
    s = re.sub(r'\s*<link href="https://fonts.googleapis.com[^"]*" rel="stylesheet">', "", s)
    s = re.sub(r'\s*<!-- Global site tag.*?</script>\s*<script>.*?</script>', "", s, flags=re.S)
    if "material-icons.css" not in s:
        s = s.replace("</head>", '  <link rel="stylesheet" href="assets/material-icons.css">\n  <link rel="stylesheet" href="assets/sayer-skin.css">\n</head>')
    return s
patch("src/index.html", index)
patch("src/app/app.module.ts", lambda s: s.replace("enabled: !isDevMode(),", "enabled: false,"))
patch("angular.json", lambda s: s.replace('"serviceWorker": true', '"serviceWorker": false'))
os.makedirs(os.path.join(src, "src/assets/fonts"), exist_ok=True)
font = os.path.join(src, "src/assets/fonts/material-icons.woff2")
if not os.path.exists(font):
    subprocess.check_call(["curl", "-sL", "-o", font, "https://fonts.gstatic.com/s/materialicons/v145/flUhRq6tzZclQEJ-Vdg-IuiaDsNc.woff2"])
open(os.path.join(src, "src/assets/material-icons.css"), "w").write(
    "@font-face { font-family: 'Material Icons'; font-style: normal; font-weight: 400; src: url(fonts/material-icons.woff2) format('woff2'); }\n"
    ".material-icons { font-family: 'Material Icons'; font-weight: normal; font-style: normal; font-size: 24px; line-height: 1;"
    " letter-spacing: normal; text-transform: none; display: inline-block; white-space: nowrap; word-wrap: normal; direction: ltr;"
    " -webkit-font-feature-settings: 'liga'; -webkit-font-smoothing: antialiased; }\n")
open(os.path.join(src, "src/assets/sayer-skin.css"), "w").write(open(os.path.join(root, "tools/svgedit-skin.css")).read())
shutil.rmtree(os.path.join(src, "dist"), ignore_errors=True)
subprocess.check_call(["npx", "ng", "build", "--configuration", "production", "--base-href=/svgedit/"], cwd=src)
built = os.path.join(src, "dist/svg-path-editor")
shutil.rmtree(out, ignore_errors=True)
shutil.copytree(built, out, ignore=shutil.ignore_patterns("ngsw*.json", "ngsw-worker.js", "safety-worker.js", "worker-basic.min.js"))
shutil.copy(os.path.join(src, "LICENSE"), os.path.join(out, "LICENSE.txt"))
open(os.path.join(out, "NOTICE.txt"), "w").write(
    "svg-path-editor, github.com/Yqnn/svg-path-editor at %s, by Yann Armelin, Apache-2.0 (LICENSE.txt;\n"
    "3rdpartylicenses.txt covers what its build bundles). Changed for sayer.pages.dev: Google Analytics,\n"
    "Google Fonts and the service worker are taken out, the icon font is served from here, and\n"
    "assets/sayer-skin.css is added over its theme.\n" % COMMIT)
print("svgedit ->", out)
