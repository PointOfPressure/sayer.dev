#!/usr/bin/env python3
"""CircuitVerse's simulator for /circuitverse/, from its own source.

  git clone https://github.com/CircuitVerse/cv-frontend-vue tmp/rip/ext/cv-frontend-vue   (pinned below)
  python3 tools/cvsim-build.py tmp/rip/ext/cv-frontend-vue      (Node 24 from fnm)

Patches the source before building: jQuery is made global before anything
uses it (their entry imported it too late for a standalone build), no Google
Fonts, and a "Sayer" theme (true black, white text) is added and made the
default. Builds simulator v1 for /cv-sim/, copies it to src/standalone/cv-sim/
(deploy.sh mirrors it, /circuitverse/ embeds it) and adds our skin, which
hides the login menu and saving to circuitverse.org. Its calls to /api/v1/...
answer 404 here, so nothing is sent anywhere. MIT: LICENSE and a NOTICE of
the changes go alongside."""
import os, shutil, subprocess, sys
COMMIT = "009b690"
src = os.path.abspath(sys.argv[1])
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, "src/standalone/cv-sim")
node = os.path.expanduser("~/.local/share/fnm/node-versions/v24.21.0/installation/bin")
env = dict(os.environ, PATH=node + ":" + os.environ["PATH"], VITE_BASE="/cv-sim/", VITE_SIM_VERSION="v1")
PATCHED = ["v1/src/simulator/src/setup.js", "v1/src/assets/constants/Navbar/NAVBAR_DATA.json", "v1/src/main.ts", "v1/src/simulator/src/themer/themes.ts", "v1/src/simulator/src/themer/themer.ts", "v1/src/assets/constants/theme.ts"]
subprocess.check_call(["git", "checkout", "--"] + PATCHED, cwd=src)

p = os.path.join(src, "v1/src/main.ts"); s = open(p).read()
s = s.replace('import "./globalVariables";\n\n', "", 1)
s = "// jQuery has to be global before anything that uses it is evaluated\nimport \"./globalVariables\";\n" + s
s = s.replace("\nloadFonts();\n", "\n// no Google Fonts here: the system font is used\n// loadFonts();\n", 1)
open(p, "w").write(s)
subprocess.check_call([sys.executable, os.path.join(root, "tools/cvsim-theme.py"), src])
# the tour does not start by itself: it shades the whole app on a first visit;
# Help still opens it
p = os.path.join(src, "v1/src/simulator/src/setup.js"); s = open(p).read()
a = "    if (!localStorage.tutorials_tour_done && !embed) {"
assert s.count(a) == 1
open(p, "w").write(s.replace(a, "    if (false && !localStorage.tutorials_tour_done && !embed) {"))
# "New Verilog module" needs yosys, a 39 MB WebAssembly file over Pages' 25 MiB
# limit per file, so the menu item goes and yosys is not shipped below.
# Export Verilog only writes text and stays.
p = os.path.join(src, "v1/src/assets/constants/Navbar/NAVBAR_DATA.json"); s = open(p).read()
item = """            {
                "id": "2",
                "item": "new_verilog_module_html",
                "itemid": "newVerilogModule",
                "attributes": []
            },
"""
assert s.count(item) == 1
open(p, "w").write(s.replace(item, ""))

subprocess.check_call(["npm", "install", "--ignore-scripts", "--no-audit", "--no-fund"], cwd=src, env=env)
subprocess.check_call(["npx", "vite", "build"], cwd=src, env=env)
shutil.rmtree(out, ignore_errors=True)
shutil.copytree(os.path.join(src, "dist/simulatorvue/v1"), out, ignore=shutil.ignore_patterns("yosys.core-*.wasm", "yosys-resources-*.tar"))
shutil.copy(os.path.join(src, "LICENSE"), os.path.join(out, "LICENSE.txt"))
shutil.copy(os.path.join(root, "tools/cvsim-skin.css"), os.path.join(out, "sayer-skin.css"))
idx = os.path.join(out, "index.html"); s = open(idx).read()
if "sayer-skin.css" not in s:
    s = s.replace("</head>", '  <link rel="stylesheet" href="/cv-sim/sayer-skin.css" />\n</head>', 1)
    open(idx, "w").write(s)
open(os.path.join(out, "NOTICE.txt"), "w").write(
    "CircuitVerse simulator, github.com/CircuitVerse/cv-frontend-vue at %s, by Satvik Ramaprasad and the\n"
    "CircuitVerse contributors, MIT (LICENSE.txt). Changed for sayer.pages.dev: jQuery is set up before the\n"
    "modules that use it, Google Fonts are not loaded, a \"Sayer\" theme is added and is the default, and\n"
    "sayer-skin.css hides the login menu and saving online; \"New Verilog module\" and the yosys\nsynthesis files it needs are left out (over the host's file size limit). It is served from /cv-sim/.\n" % COMMIT)
print("cv-sim ->", out)
