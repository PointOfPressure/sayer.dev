#!/usr/bin/env python3
"""Piskel for /pixel-editor/, from its own build.

  git clone https://github.com/piskelapp/piskel tmp/rip/ext/piskel   (pinned below)
  cd tmp/rip/ext/piskel && npm install --ignore-scripts && npm run build
  python3 tools/piskel-skin.py tmp/rip/ext/piskel/dest/prod

Copies the built app to src/standalone/piskel/ (deploy.sh serves it at
/piskel/, the page embeds it), turns its gold accent white in its stylesheet,
and adds our skin over it: true black, fills instead of outlines, no grey
text. Piskel is Apache-2.0; its LICENSE goes alongside, and NOTICE.txt says
what was changed, as the licence asks."""
import os, re, shutil, sys
COMMIT = "1b58303"
src = sys.argv[1]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, "src/standalone/piskel")
shutil.rmtree(out, ignore_errors=True)
shutil.copytree(src, out, ignore=shutil.ignore_patterns("*.map", "piskelapp-partials"))
shutil.copy(os.path.join(src, "../../LICENSE"), os.path.join(out, "LICENSE.txt"))
for f in os.listdir(os.path.join(out, "css")):
    if f.endswith(".css"):
        p = os.path.join(out, "css", f); s = open(p).read()
        # the accent is the word gold in values; the -gold icon class names stay
        s = re.sub(r"(:[^;{}]*?)\bgold\b", r"\1#f5f5f7", s)
        open(p, "w").write(s)
for f in os.listdir(os.path.join(out, "js")):
    if f.endswith(".js"):
        p = os.path.join(out, "js", f); s = open(p).read()
        # the space round the sprite is painted, not styled
        s = re.sub(r'ZOOMED_OUT_BACKGROUND_COLOR(\s*):(\s*)"#A0A0A0"', r'ZOOMED_OUT_BACKGROUND_COLOR\1:\2"#0e0e10"', s)
        open(p, "w").write(s)
SKIN = """
/* sayer.pages.dev over Piskel: true black, one white accent, fills not
   outlines, no grey text. Piskel's own rules are untouched beneath. */
html, body { background: #000 !important; color: #f5f5f7 !important;
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, system-ui, sans-serif !important; }
#main-wrapper { margin-top: 0 !important; }
.fake-piskelapp-header { display: none !important; }
.tool-icon { background-color: rgba(255,255,255,.075) !important; border-radius: 10px; margin: 2px !important; }
.tool-icon:hover { background-color: rgba(255,255,255,.13) !important; }
.tool-icon.selected { background-color: rgba(255,255,255,.22) !important; }
.tool-icon.selected:before { border: 0 !important; }
.toolbox-container { border: 0 !important; background: #0e0e10 !important; border-radius: 16px; overflow: hidden; }
.toolbox-title { background: transparent !important; color: #f5f5f7 !important; }
.toolbox-buttons { border: 0 !important; background: rgba(255,255,255,.05) !important; }
.button { border: 0 !important; }
.layers-button, .palettes-list-button, .palettes-list-select { background-color: rgba(255,255,255,.09) !important; color: #f5f5f7 !important; }
.layer-item { border: 0 !important; }
.current-layer-item { background: rgba(255,255,255,.1) !important; }
.preview-container { background: #0e0e10 !important; border-radius: 16px; overflow: hidden; }
.preview-contextual-action { border-color: transparent !important; background: rgba(255,255,255,.12) !important; }
.add-frame-action { border: 0 !important; background: rgba(255,255,255,.06) !important; border-radius: 12px; }
.add-frame-action .label, .display-fps, .palettes-list-no-colors, .label { color: #ededf0 !important; }
.preview-tile { border-radius: 10px; }
.tile-overlay { border-radius: 6px; }
.drawer-content { background: #0e0e10 !important; }
#dialog-container { background: #0e0e10 !important; border: 1px solid rgba(255,255,255,.14) !important; border-radius: 20px; }
.size-picker-option { border-color: rgba(255,255,255,.35) !important; }
.layer-item-opacity { color: #f5f5f7 !important; }
.sp-replacer { background: rgba(255,255,255,.08) !important; border: 0 !important; }
input[type=range] { accent-color: #f5f5f7; }
"""
p = os.path.join(out, "sayer-skin.css"); open(p, "w").write(SKIN.lstrip())
idx = os.path.join(out, "index.html"); s = open(idx).read()
s = s.replace("</head>", '  <link rel="stylesheet" href="sayer-skin.css">\n</head>', 1)
open(idx, "w").write(s)
open(os.path.join(out, "NOTICE.txt"), "w").write(
    "Piskel, github.com/piskelapp/piskel at %s, by Julian Descottes and contributors, Apache-2.0 (LICENSE.txt).\n"
    "Changed for sayer.pages.dev: the gold accent in its stylesheet is white, the space round the sprite is #0e0e10, sayer-skin.css is added over it,\n"
    "source maps and the piskelapp.com partials are left out.\n" % COMMIT)
print("piskel ->", out)
