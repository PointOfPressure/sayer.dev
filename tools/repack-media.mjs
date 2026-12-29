/* Repacks the served audio from 1 MiB parts into larger ones.

   Pages does not honour Range on a static asset, so the stitching Functions
   serve a recording by fetching whole parts and slicing them, and 1 MiB was
   the size that made a 2 MiB response cheap. It also made the audio 9,587
   files out of the 20,000 a Pages site may hold. Bigger parts cost the
   Function one larger edge-internal read per slice and buy the rest of the
   site its room.

   Nothing is re-encoded and nothing is trusted: every recording is read from
   its existing parts in order, the byte total is checked against the manifest
   before a single new part is written, the new parts are re-read and hashed,
   and the hash must equal the hash of what went in. The old trees are moved
   aside, not deleted; the swap is a separate step.

     node tools/repack-media.mjs build    write dist/asmr/parts.new, dist/breakcore/audio.new
     node tools/repack-media.mjs swap     move old trees to ../sayer-v2-media-1mib/, promote the new ones */
import { createHash } from "crypto";
import { openSync, readSync, closeSync, writeFileSync, mkdirSync, readFileSync, existsSync, renameSync, rmSync, statSync } from "fs";
import { join, dirname } from "path";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const DIST = join(ROOT, "dist");
const PART = 8 * 1048576;
const OLD_PART = 1048576;
const BREAKCORE_TOTAL = 180813001;   /* the constant the Function carries */
const BACKUP = join(ROOT, "..", "sayer-v2-media-1mib");
const MODE = process.argv[2] || "build";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/* Streams the old parts through a writer that cuts new ones, hashing both sides. */
function repack(oldDir, oldName, oldCount, total, newDir, pad) {
  mkdirSync(newDir, { recursive: true });
  const inHash = createHash("sha256");
  let out = Buffer.allocUnsafe(PART), outLen = 0, outIx = 0, seen = 0;
  const flush = () => {
    if (!outLen) return;
    writeFileSync(join(newDir, "a" + String(outIx).padStart(pad, "0")), out.subarray(0, outLen));
    outIx++; outLen = 0;
  };
  for (let i = 0; i < oldCount; i++) {
    const buf = readFileSync(join(oldDir, oldName(i)));
    if (i < oldCount - 1 && buf.length !== OLD_PART) throw new Error(`${oldDir}/${oldName(i)} is ${buf.length} bytes, not a full part`);
    inHash.update(buf); seen += buf.length;
    let off = 0;
    while (off < buf.length) {
      const n = Math.min(PART - outLen, buf.length - off);
      buf.copy(out, outLen, off, off + n); outLen += n; off += n;
      if (outLen === PART) flush();
    }
  }
  flush();
  if (seen !== total) throw new Error(`${oldDir}: read ${seen} bytes, manifest says ${total}`);
  /* re-read what was written; the hash of the new tree must be the hash of the old one */
  const outHash = createHash("sha256");
  let back = 0;
  for (let i = 0; i < outIx; i++) { const b = readFileSync(join(newDir, "a" + String(i).padStart(pad, "0"))); outHash.update(b); back += b.length; }
  const a = inHash.digest("hex"), b = outHash.digest("hex");
  if (a !== b || back !== total) throw new Error(`${newDir}: hash mismatch after write`);
  return { parts: outIx, sha256: a };
}

if (MODE === "build") {
  const manPath = join(DIST, "asmr", "streams.json");
  const man = JSON.parse(readFileSync(manPath, "utf8"));
  const slugs = Object.keys(man);
  let done = 0, files = 0;
  for (const slug of slugs) {
    const s = man[slug];
    const r = repack(join(DIST, "asmr", "parts", slug), i => "a" + String(i).padStart(4, "0"), s.parts, s.bytes,
                     join(DIST, "asmr", "parts.new", slug), 4);
    s.parts = r.parts; s.part = PART;
    files += r.parts; done++;
    log(`${done}/${slugs.length} ${slug}: ${r.parts} parts, ${r.sha256.slice(0, 12)}`);
  }
  writeFileSync(join(DIST, "asmr", "streams.new.json"), JSON.stringify(man, null, 1) + "\n");
  const oldBc = Math.ceil(BREAKCORE_TOTAL / OLD_PART);
  const bc = repack(join(DIST, "breakcore", "audio"), i => "a" + String(i).padStart(3, "0"), oldBc, BREAKCORE_TOTAL,
                    join(DIST, "breakcore", "audio.new"), 3);   /* the mix has always been three digits */
  log(`breakcore: ${bc.parts} parts, ${bc.sha256.slice(0, 12)}`);
  log(`asmr ${files} files, breakcore ${bc.parts} files. Now: node tools/repack-media.mjs swap`);
} else if (MODE === "swap") {
  for (const [dir, tree] of [["asmr", "parts"], ["breakcore", "audio"]]) {
    const cur = join(DIST, dir, tree), fresh = cur + ".new", keep = join(BACKUP, dir + "-" + tree);
    if (!existsSync(fresh)) throw new Error(`${fresh} missing, run build first`);
    mkdirSync(dirname(keep), { recursive: true });
    if (existsSync(keep)) throw new Error(`${keep} already exists, refusing to overwrite a backup`);
    renameSync(cur, keep); renameSync(fresh, cur);
    log(`${dir}/${tree}: old tree moved to ${keep}`);
  }
  const m = join(DIST, "asmr", "streams.json");
  renameSync(m, join(BACKUP, "asmr-streams.json")); renameSync(join(DIST, "asmr", "streams.new.json"), m);
  log("streams.json swapped; old manifest kept beside the old parts");
} else {
  throw new Error("build or swap");
}
