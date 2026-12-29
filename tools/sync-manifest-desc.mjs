#!/usr/bin/env node
/* One source of truth for a page's description: the page.

   build.mjs compares each page's `desc:` comment against the manifest entry
   and warns when they disagree, which means the description was being kept in
   two places and had to be edited twice. This copies the page's own line into
   the manifest so the page wins, every time, and the warning can only ever
   mean "a page changed, run this".

   Run with --check to report drift without writing (what CI would want). */

import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST = join(ROOT, "src/data/manifest.json");
const check = process.argv.includes("--check");

const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));

function pageDesc(kind, url) {
  const file = join(ROOT, "src", kind, url);
  let text;
  try { text = readFileSync(file, "utf8"); } catch { return null; }
  /* the desc line lives in the leading HTML comment, one line, before the
     first `-->`; anything after that is the page itself */
  const head = text.slice(0, text.indexOf("-->"));
  const m = head.match(/^desc:\s*(.+)$/m);
  return m ? m[1].trim() : null;
}

let changed = 0;
const drift = [];
for (const kind of ["games", "tools"]) {
  for (const item of manifest[kind]) {
    const desc = pageDesc(kind, item.url);
    if (desc === null) { continue; }
    if (desc !== item.desc) {
      drift.push(item.url.replace(/\.html$/, ""));
      item.desc = desc;
      changed++;
    }
  }
}

if (check) {
  console.log(drift.length
    ? `drift in ${drift.length}: ${drift.join(", ")}`
    : "manifest descriptions match every page");
  process.exit(drift.length ? 1 : 0);
}

if (changed) {
  /* 1-space indent and a trailing newline, matching the file as committed */
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1) + "\n");
  console.log(`synced ${changed}: ${drift.join(", ")}`);
} else {
  console.log("nothing to sync");
}
