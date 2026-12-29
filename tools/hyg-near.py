#!/usr/bin/env python3
"""The stars within 25 parsecs (about 81 light years) of the Sun, for /observatory/.

  curl -sLO https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv
  python3 tools/hyg-near.py hygdata_v41.csv

Writes assets/data/hyg-near.json: one row per star, positions in light years
on the catalogue's own x/y/z axes (x to the vernal equinox, z to the north
celestial pole). From the HYG database v4.1 by David Nash, astronexus.com,
CC BY-SA 4.0; the file is a subset of it under the same licence."""
import csv, json, os, sys
LY = 3.26156
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rows = []
GREEK = {"Alp": "α", "Bet": "β", "Gam": "γ", "Del": "δ", "Eps": "ε", "Zet": "ζ", "Eta": "η", "The": "θ", "Iot": "ι", "Kap": "κ",
         "Lam": "λ", "Mu": "μ", "Nu": "ν", "Xi": "ξ", "Omi": "ο", "Pi": "π", "Rho": "ρ", "Sig": "σ", "Tau": "τ", "Ups": "υ",
         "Phi": "φ", "Chi": "χ", "Psi": "ψ", "Ome": "ω"}
for r in csv.DictReader(open(sys.argv[1])):
    if not r["dist"]: continue
    d = float(r["dist"])
    if d > 25: continue
    if r["proper"]: name = r["proper"]
    elif r["bayer"] and r["con"]: name = GREEK.get(r["bayer"].split("-")[0], r["bayer"]) + " " + r["con"]
    elif r["flam"] and r["con"]: name = r["flam"] + " " + r["con"]
    elif r["gl"]: name = r["gl"].replace("Gl ", "Gliese ").replace("NN ", "NN ")
    elif r["hip"]: name = "HIP " + r["hip"]
    elif r["hd"]: name = "HD " + r["hd"]
    else: name = "HYG " + r["id"]
    ci = float(r["ci"]) if r["ci"] else None
    rows.append([name, round(float(r["x"]) * LY, 3), round(float(r["y"]) * LY, 3), round(float(r["z"]) * LY, 3),
                 round(float(r["mag"]), 2), round(float(r["absmag"]), 2), (r["spect"] or "")[:12],
                 None if ci is None else round(ci, 3), r["con"] or "", round(float(r["lum"] or 0), 5), 1 if r["proper"] else 0])
rows.sort(key=lambda x: x[5])
out = {"source": "HYG database v4.1, David Nash, astronexus.com, CC BY-SA 4.0. Stars within 25 parsecs.",
       "fields": ["name", "x_ly", "y_ly", "z_ly", "mag", "absmag", "spect", "ci", "con", "lum", "proper"], "stars": rows}
os.makedirs(os.path.join(root, "assets/data"), exist_ok=True)
p = os.path.join(root, "assets/data/hyg-near.json")
json.dump(out, open(p, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(rows), "stars ->", p, os.path.getsize(p), "bytes")
