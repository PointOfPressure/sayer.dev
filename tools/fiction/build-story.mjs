/* Compiles the ink stories for the Fiction page to the JSON the page loads.
   The compiler is not shipped with the site, so point this at an inkjs
   install:  npm i --prefix /tmp/ink inkjs
             node tools/fiction/build-story.mjs /tmp/ink/node_modules/inkjs */
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { join, dirname } from "path";
import { pathToFileURL } from "url";
const HERE = dirname(new URL(import.meta.url).pathname), ROOT = join(HERE, "../..");
const ink = process.argv[2];
if (!ink) { console.error("usage: node tools/fiction/build-story.mjs <path to node_modules/inkjs>"); process.exit(1); }
const { Compiler } = await import(pathToFileURL(join(ink, "dist/ink-full.mjs")).href);
const OUT = join(ROOT, "assets/data/fiction");
mkdirSync(OUT, { recursive: true });
for (const name of ["last-bus"]) {
  const src = readFileSync(join(HERE, name + ".ink"), "utf8");
  const c = new Compiler(src);
  const story = c.Compile();
  for (const w of c.warnings || []) { console.warn("warning:", w); }
  if (c.errors && c.errors.length) { c.errors.forEach(e => console.error(e)); process.exit(1); }
  writeFileSync(join(OUT, name + ".json"), story.ToJson());
  console.log("wrote assets/data/fiction/" + name + ".json");
}
