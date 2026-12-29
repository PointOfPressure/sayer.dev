# Adds a "Sayer" theme to CircuitVerse and makes it the default.
import sys, os
src = sys.argv[1]
THEME = '''  "Sayer": {
    "--text-navbar--alt": "#fff",
    "--br-secondary": "#2a2a2e",
    "--cus-radio_label": "#0e0e10",
    "--primary": "#0e0e10",
    "--text-lite": "#f5f5f7",
    "--text-dark": "#fff",
    "--text-panel": "#f5f5f7",
    "--bg-navbar": "#000",
    "--br-circuit": "#0e0e10",
    "--br-primary": "#26262b",
    "--br-circuit-cur": "#f5f5f7",
    "--bg-circuit": "#1c1c1f",
    "--bg-primary-moz": "#0e0e10f2",
    "--bg-primary-chr": "#0e0e10f2",
    "--bg-tabs": "#1c1c1f",
    "--bg-icons": "#1c1c1f",
    "--bg-text": "#2a2a2e",
    "--bg-secondary": "#2a2a2e",
    "--canvas-fill": "#000",
    "--canvas-stroke": "#1c1c1f",
    "--context-text": "#f5f5f7",
    "--bg-toggle-btn-primary": "#1c1c1f",
    "--primary-btn-hov": "#0974e0",
    "--btn-danger": "#ff453a",
    "--btn-danger-darken": "#d93a30",
    "--qp-br-tl": "#1c1c1f",
    "--qp-br-rd": "#1c1c1f",
    "--qp-box-shadow-1": "#0e0e10",
    "--qp-box-shadow-2": "#000",
    "--cus-btn-hov--bg": "#2a2a2e",
    "--cus-btn-hov-text": "#fff",
    "--node": "#0a84ff",
    "--stroke": "#f5f5f7",
    "--fill": "#0e0e10",
    "--hover-and-sel": "#ffd60a",
    "--wire-draw": "#8e8e93",
    "--wire-cnt": "#30d158",
    "--wire-pow": "#a6f4c5",
    "--wire-sel": "#0a84ff",
    "--wire-lose": "#ff453a",
    "--mini-map": "#30d158",
    "--mini-map-stroke": "#1f8a3c",
    "--input-text": "#30d158",
    "--output-rect": "#0a84ff",
    "--secondary-stroke": "#ff453a",
    "--text": "#f5f5f7",
    "--wire-norm": "#d1d1d6",
    "--node-norm": "#ffd60a",
    "--splitter": "#0a84ff",
    "--disable": "#48484a",
    "--table-head-dark": "#000",
  },
'''
p = os.path.join(src, "v1/src/simulator/src/themer/themes.ts"); s = open(p).read()
if '"Sayer"' not in s:
    i = s.index('  "Default Theme": {')
    s = s[:i] + THEME + s[i:]
    open(p, "w").write(s)
p = os.path.join(src, "v1/src/simulator/src/themer/themer.ts"); s = open(p).read()
s = s.replace('const theme = localStorage.getItem("theme") || "Default Theme";', 'const theme = localStorage.getItem("theme") || "Sayer";')
open(p, "w").write(s)
p = os.path.join(src, "v1/src/assets/constants/theme.ts"); s = open(p).read()
s = s.replace('default: "Default Theme",', 'default: "Sayer",')
open(p, "w").write(s)
print("ok")
