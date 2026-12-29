#!/usr/bin/env node
/* Fetches the code behind /projects/: the whole of each public repository,
   at a pinned commit, so the site can show it without asking GitHub for
   anything while somebody is reading.

   The projects page used to be six cards and a paragraph each. It is now a
   code browser: a file tree, the file itself with line numbers, the README at
   the root. Nothing on this site loads from anyone else's server at page
   time, and a repository is no exception, so the tree is pulled here, at
   build time, and served from our own origin.

   What lands in projects/, per repository:

     <slug>/tree.json   every path, its size, whether it is text, and where
                        its bytes are in the blob
     <slug>/blob.txt    every text file's bytes, concatenated in path order

   One blob rather than one file per path: minecom alone is 1749 files, and
   a deployment has a file count to keep. The page asks for a byte range and
   gets exactly the file it wants; where the server will not do ranges it
   falls back to the whole blob once and slices it there. A blob is split
   across blob-1.txt, blob-2.txt and so on if it would pass the host's 25 MiB
   per-file limit, which none of them currently do.

   Binary files are listed, with their size, and not served. There is nothing
   to read in a 900 byte structure NBT and 1195 of them would be 3.6 MB of
   nothing.

     tools/fetch-projects.mjs           fetch, verify, write projects/
     tools/fetch-projects.mjs --check   verify projects/ against the pins, no network
     tools/fetch-projects.mjs --hashes  print the pin tables for new commits

   The commit each repository is pinned at lives in src/data/projects.json,
   which is also where the page's names and blurbs are: one table, read by
   this script and by build.mjs, so the cards and the code cannot drift.
   Moving a project forward is a new commit there, this script, then --hashes.

   The star count, the licence and the description are facts about the
   repository rather than about its contents, so they go in
   projects/manifest.json and are not hashed: they change without the code
   changing, and a deploy should not fail because somebody starred a repo.
   If the API cannot be reached the previous manifest's values are kept, and
   the build reads that file, so a page can always be built with GitHub down.

   The work directory keeps the downloaded archives, so a second run is
   extraction only. WORK=/some/dir overrides it. */
import { createHash } from "crypto";
import { execFileSync } from "child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync } from "fs";
import { join, dirname, relative } from "path";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "projects");
const WORK = process.env.WORK || "/tmp/projects-fetch";
const MODE = process.argv[2] || "";

/* Cloudflare Pages will not serve a file over 25 MiB, so a blob is cut just
   under it. A single text file larger than that is listed and not served. */
const PART_MAX = 24 * 1024 * 1024;
const FILE_MAX = 25 * 1024 * 1024;

const DATA = JSON.parse(readFileSync(join(ROOT, "src/data/projects.json"), "utf8"));
const OWNER = DATA.owner;
/* gritmc has no public repository, so it has no code to browse and no entry
   here; its card and its page stay as they were */
const REPOS = DATA.featured.filter(p => p.repo);

/* Names GitHub puts in a checkout that are not the project: the directory the
   archive unpacks into is stripped, and these are dropped outright because
   they are noise in a file tree read by a person. */
const SKIP = new Set([".DS_Store"]);

/* sha256 of every archive downloaded, by url. A commit id is already a hash
   of the tree it names, so this is the second, weaker check: that GitHub
   built the same tarball out of it. Written by --hashes. */
const SOURCE_SHA = {
  "https://codeload.github.com/pointofpressure/cg100-plus/tar.gz/b1d8fb65349b1072a4d77a45611601fb76568245": "183b1432f4e8afc51eac6f10358fa2b354013e201ae0eb35660fe447d9c75b53",
  "https://codeload.github.com/pointofpressure/casio-unlocked/tar.gz/530a9fbe961f2d9b4072278ca6d8f29f8e4822b9": "180a917cb616e32930daf1764185decbf24ad8cb7e8606a891542ddddbe28822",
  "https://codeload.github.com/pointofpressure/cg100-sdk/tar.gz/b294b1032dbcadb77f0f2c07863f2eb0553f7a96": "50cf9e722ee249599b5a8712c5651e74efea8369d4b3924e7b0d0d0a1479ee40",
  "https://codeload.github.com/pointofpressure/v1-client/tar.gz/87c6309e2972350191fa4c5556dc4f29225f3bef": "b6747e2353bae127d013d0d8c81b34193b153eeca4463e4b593a618097d86ea2",
  "https://codeload.github.com/pointofpressure/duelkit/tar.gz/a769d89da1e23e6937d9e8f022e997710694f717": "963b7042c8a73992884a2207e5b06f972e9407d8d9bfc78a5fc5f60df2d6543d",
  "https://codeload.github.com/pointofpressure/Feathercord/tar.gz/1785766a16b41211c694753d4e3b2b78e865468f": "5ebbedd38ac80e114db3de79fc33795150f0afb477dc2da25f5c5fcc9e4770d6",
  "https://codeload.github.com/pointofpressure/chaser/tar.gz/eac5245c8d1b4050b230a01fcb84259da1cc3e21": "48357b86d25da3fc0427997889d7e2dd11dee8946c4533da49d2240bbdc4af5b",
  "https://codeload.github.com/pointofpressure/claude-os/tar.gz/a2a3cff76abaaccb7ce70ebc2a35769abf461a6d": "8bbe02e20828544abcf5d3535cc3d904629107e7f5cd3bdfbc9e94d5583336ec",
  "https://codeload.github.com/pointofpressure/maths-toolkit-cg100/tar.gz/06187676d4d1ec37eb5047b938bc2649ea0d8ef8": "97a4813e4b969f0221c121cc32fca71e9a0dc4ec7030f31acd894b111e84e7e9",
  "https://codeload.github.com/pointofpressure/gritmc/tar.gz/dc5ee31621b70ceaacbad149f586859d968f0511": "ec04dabb1376a09ed3188017093e266a7abb0fbdd1aab7cebb7b0d4c7265e270",
  "https://codeload.github.com/pointofpressure/minecom/tar.gz/63f3b53623ef908e93c98c357064a2e5b933595c": "d9330a17e505a1959b357881978fa44a1b9ae51b816717ff2765fcfbbed8db1c",
};

/* sha256 of every file that ships, keyed by its path under projects/.
   manifest.json is not in here: see the note at the top. */
const HASHES = {
  "casio-unlocked/blob.txt": "dbc89f10f68efafdd1d0e09e11a312adf425e4213f23360c61f636623eef9122",
  "casio-unlocked/tree.json": "dc9f3ad92cd2758a14842a951a2dbea6d17110558d493e98798e137bdc8ba975",
  "cg100/blob.txt": "e593107ec7915ca0b4b27ed74364d4416bb60b4de4bc7ab5c5268aed1001053c",
  "cg100/tree.json": "0db8c5010a71e23df8a25c800fa1da876d549e203c851c95bddc399d0a8bfd07",
  "cg100-sdk/blob.txt": "2c9ada7893ed01f6d1434bf59c925c88ee99996e760f5ea16d66cbcc7caf7900",
  "cg100-sdk/tree.json": "251931d9be0172866e3b84f7984af8f1a76a3b1467c2f006da380ec5d4e56730",
  "chaser/blob.txt": "71dfb3363c658ba91614557fc9192ba8efc28a742b40a344976ec1bc3f6d05ec",
  "chaser/tree.json": "cb1d45fce1d332877f3da1784891693b170a8441cbfe93234f4a40b89ff59150",
  "claude-os/blob.txt": "f592c3165fef2d4e3ddfb31694cf823fe0aaa806822051f3850cdc49f2dca249",
  "claude-os/tree.json": "0255fc4c7ed112a00a23f8d80e8ff7c648ddf41ca7b8d5360069e7e43b259ab2",
  "duelkit/blob.txt": "490267912130cb045f3ef27d9a80a0d868eb0f519547dd92a142aa6062ca9ecd",
  "duelkit/tree.json": "44237fc5e09d1acc7ea8c5951110080537aea81495d168b07dd1366e1c96814a",
  "feathercord/blob.txt": "500a81a45a56163dde803f65ccdec3bafde01327772c205c8fa151d7d5202529",
  "feathercord/tree.json": "6c890b27c346d85b49e5ef5bc93d62be4a2fb6ea5de85beb53df5948a8ba9e3f",
  "gritmc/blob-1.txt": "6be811f472cae6e94fa887f3cdfc33236c0af82a766243701da41c32a4d86726",
  "gritmc/blob-2.txt": "45e0bb8228155869180c12ac22afd4a660805e5098b43c7b417d6248144641d8",
  "gritmc/blob.txt": "c2260f795569979ca2aef58bdf00ca73bdc8d3de18b583e53bfeb8efc1fe20ca",
  "gritmc/tree.json": "47561c505ab441fb2df666be4f745cc0937073731cdcdc6e1c0c6ca618f402dc",
  "maths-toolkit/blob.txt": "495fd1d028e1a3aba67ecebbb96a7402732394cce22df1c02977786010775240",
  "maths-toolkit/tree.json": "ce2522aae27e5fd8b49a6a208d14bd7a24b163cd6d69cb3dead44123b064edb9",
  "minecom/blob.txt": "d976c82dd5f2680da4c24396179c2484904f05e9587f6d757b4a9b3ab0f5e4ce",
  "minecom/tree.json": "b38a6e6c1c92e20bcae5b6d665f341a36aa7d501b8c13d70c3c86da9bfce7ec1",
  "v1-client/blob.txt": "26c4c59a1cde28266ff87d9ac7c1dd49a5d4595ace10af7f250a269ee992b389",
  "v1-client/tree.json": "8a9160066a0d0623e7305e03c0ecd574336fee8e3c5f4aa75221736421e0b1ee",
};

const sha256 = buf => createHash("sha256").update(buf).digest("hex");
const fileHash = p => sha256(readFileSync(p));
const mb = n => (n / 1048576).toFixed(2) + " MB";

function slug(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function walk(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = join(dir, e.name);
    if (e.isSymbolicLink()) { continue; }
    if (e.isDirectory()) { out.push(...walk(p, base)); }
    else if (e.isFile() && !SKIP.has(e.name)) { out.push(relative(base, p)); }
  }
  return out;
}

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 0) { return; }
  process.stdout.write(`    fetching ${url}\n`);
  const res = await fetch(url, { headers: { "User-Agent": "sayer-site" } });
  if (!res.ok) { throw new Error(`${res.status} for ${url}`); }
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

/* The two facts about a repository that are not in its tree. A failure here
   is not fatal: whatever the last run recorded is kept. */
async function meta(repo) {
  const url = `https://api.github.com/repos/${OWNER}/${repo}`;
  const res = await fetch(url, {
    headers: { "Accept": "application/vnd.github+json", "User-Agent": "sayer-site" }
  });
  if (!res.ok) { throw new Error(`${res.status} from ${url}`); }
  const d = await res.json();
  const lic = d.license && d.license.spdx_id;
  return {
    stars: d.stargazers_count || 0,
    forks: d.forks_count || 0,
    licence: lic && lic !== "NOASSERTION" ? lic : null,
    licenceName: (d.license && d.license.name) || null,
    description: d.description || "",
    branch: d.default_branch || "main"
  };
}

/* The date of the pinned commit, so the page can say when the snapshot was
   taken rather than when the build ran. */
async function commitDate(repo, commit) {
  const res = await fetch(`https://api.github.com/repos/${OWNER}/${repo}/commits/${commit}`, {
    headers: { "Accept": "application/vnd.github+json", "User-Agent": "sayer-site" }
  });
  if (!res.ok) { throw new Error(`${res.status} for the commit`); }
  const d = await res.json();
  return (d.commit.committer.date || "").slice(0, 10);
}

/* Text or not. A NUL byte in the first 8 kB is the usual test and it is the
   right one here: what it is protecting against is putting a compiled class
   file or a structure NBT on the page as though it were source. A file that
   is not valid UTF-8 is binary too, because it cannot be shown. */
function isText(buf) {
  const head = buf.subarray(0, 8192);
  if (head.includes(0)) { return false; }
  try { new TextDecoder("utf-8", { fatal: true }).decode(buf); return true; }
  catch { return false; }
}

/* Which language a file is, by extension, for the bar on the repository page.
   Nothing is claimed that the file names do not say: an extension this does
   not know is counted under "other" rather than guessed at. */
const LANG = {
  rs: "Rust", java: "Java", py: "Python", js: "JavaScript", mjs: "JavaScript",
  cjs: "JavaScript", ts: "TypeScript", tsx: "TypeScript", jsx: "JavaScript",
  cs: "C#", c: "C", h: "C", cpp: "C++", cc: "C++", hpp: "C++", go: "Go",
  rb: "Ruby", php: "PHP", swift: "Swift", kt: "Kotlin", lua: "Lua",
  sh: "Shell", bash: "Shell", zsh: "Shell", ps1: "PowerShell",
  html: "HTML", htm: "HTML", css: "CSS", scss: "CSS", xml: "XML",
  json: "JSON", yml: "YAML", yaml: "YAML", toml: "TOML", ini: "INI",
  md: "Markdown", sql: "SQL", csproj: "XML", svg: "SVG", txt: "Text"
};
const extOf = p => { const m = /\.([A-Za-z0-9_+-]+)$/.exec(p); return m ? m[1].toLowerCase() : ""; };

/* The README the repository view opens on: the root one, in the case the
   repository actually spells it. */
function findReadme(paths) {
  return paths.find(p => /^readme(\.md|\.markdown|\.txt|)$/i.test(p)) || null;
}

function buildTree(dir, p) {
  const rel = walk(dir);
  const files = [];
  const parts = [];
  const langs = {};
  let cur = [], curLen = 0, curIdx = 0;
  let textBytes = 0, binBytes = 0, binCount = 0, skipped = 0;

  for (const path of rel) {
    const full = join(dir, path);
    const size = statSync(full).size;
    if (size > FILE_MAX) {
      files.push([path, size, "l", -1, -1]);
      skipped++;
      continue;
    }
    const buf = readFileSync(full);
    if (!isText(buf)) {
      files.push([path, size, "b", -1, -1]);
      binBytes += size; binCount++;
      continue;
    }
    if (curLen + size > PART_MAX && curLen > 0) {
      parts.push(Buffer.concat(cur)); cur = []; curLen = 0; curIdx++;
    }
    files.push([path, size, "t", curIdx, curLen]);
    cur.push(buf); curLen += size;
    textBytes += size;
    const lang = LANG[extOf(path)] || "Other";
    langs[lang] = (langs[lang] || 0) + size;
  }
  if (cur.length || !parts.length) { parts.push(Buffer.concat(cur)); }

  return {
    tree: {
      name: p.name,
      repo: p.repo,
      owner: OWNER,
      branch: p.branch || "main",
      commit: p.commit,
      parts: parts.map((_, i) => (i ? `blob-${i}.txt` : "blob.txt")),
      readme: findReadme(rel),
      files,
      /* counted here rather than in the page, so the figures on the page and
         the bytes actually served are the same arithmetic */
      totals: {
        files: files.length, text: files.length - binCount - skipped,
        binary: binCount, oversize: skipped,
        textBytes, binBytes, bytes: textBytes + binBytes
      },
      langs: Object.entries(langs).sort((a, b) => b[1] - a[1])
    },
    blobs: parts
  };
}

async function fetchAll() {
  mkdirSync(WORK, { recursive: true });
  mkdirSync(OUT, { recursive: true });

  const prev = existsSync(join(OUT, "manifest.json"))
    ? JSON.parse(readFileSync(join(OUT, "manifest.json"), "utf8")) : { repos: {} };
  const manifest = { generated: new Date().toISOString(), owner: OWNER, repos: {} };
  const seenSrc = {}, seenOut = {};
  const shipped = {};

  const record = (rel, buf) => {
    const p = join(OUT, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, buf);
    if (buf.length > FILE_MAX) { throw new Error(`${rel} is ${mb(buf.length)}, over the Pages limit`); }
    const h = sha256(buf);
    if (HASHES[rel] && HASHES[rel] !== h) {
      throw new Error(`${rel}: hash changed\n    pinned ${HASHES[rel]}\n    got    ${h}`);
    }
    if (!HASHES[rel]) { seenOut[rel] = h; }
    shipped[rel] = h;
  };

  for (const p of REPOS) {
    const id = slug(p.name);
    console.log(`==> ${id}: ${OWNER}/${p.repo} at ${p.commit.slice(0, 7)}`);
    const url = `https://codeload.github.com/${OWNER}/${p.repo}/tar.gz/${p.commit}`;
    const saved = join(WORK, `${p.repo}-${p.commit.slice(0, 12)}.tar.gz`);
    await download(url, saved);
    const got = fileHash(saved);
    const want = SOURCE_SHA[url];
    if (want && got !== want) {
      throw new Error(`${id}: ${url}\n    expected ${want}\n    got      ${got}\n` +
        `    Delete ${saved} and rerun if the download was cut short.`);
    }
    if (!want) { seenSrc[url] = got; }

    const src = join(WORK, `src-${id}`);
    rmSync(src, { recursive: true, force: true });
    mkdirSync(src, { recursive: true });
    /* --strip-components=1: GitHub wraps the tree in <repo>-<commit>/ */
    execFileSync("tar", ["xzf", saved, "-C", src, "--strip-components=1"]);

    const { tree, blobs } = buildTree(src, p);
    record(`${id}/tree.json`, Buffer.from(JSON.stringify(tree)));
    blobs.forEach((b, i) => record(`${id}/${tree.parts[i]}`, b));

    const old = prev.repos[id] || {};
    let m = { stars: old.stars || 0, forks: old.forks || 0, licence: old.licence || null,
              licenceName: old.licenceName || null, description: old.description || "",
              branch: p.branch || "main" };
    let date = old.date || "";
    try { m = await meta(p.repo); } catch (e) { console.log(`    the API said ${e.message}, keeping what was recorded`); }
    /* GitHub reports a licence it does not know (PolyForm) as NOASSERTION */
    if (p.licence) { m.licence = p.licence; m.licenceName = p.licence; }
    try { date = await commitDate(p.repo, p.commit); } catch (e) { /* keep the old one */ }

    manifest.repos[id] = {
      name: p.name, repo: p.repo, url: `https://github.com/${OWNER}/${p.repo}`,
      commit: p.commit, branch: m.branch, date,
      stars: m.stars, forks: m.forks, licence: m.licence, licenceName: m.licenceName,
      description: m.description,
      files: tree.totals.files, textFiles: tree.totals.text, binaryFiles: tree.totals.binary,
      bytes: tree.totals.bytes, textBytes: tree.totals.textBytes,
      parts: tree.parts.length, langs: tree.langs
    };
    console.log(`    ${tree.totals.files} files (${tree.totals.text} text, ${tree.totals.binary} binary), ` +
      `${mb(tree.totals.textBytes)} served in ${tree.parts.length} blob${tree.parts.length === 1 ? "" : "s"}, ` +
      `${m.stars} star${m.stars === 1 ? "" : "s"}, ${m.licence || "no licence"}`);
  }

  /* anything under projects/ this run did not write is a repository that has
     stopped being featured, or the leavings of an older commit */
  const keep = new Set([...Object.keys(shipped).map(k => k.split("/")[0]), "manifest.json"]);
  for (const d of readdirSync(OUT)) {
    if (!keep.has(d)) {
      console.log(`==> removing projects/${d}, no longer pinned`);
      rmSync(join(OUT, d), { recursive: true, force: true });
    }
  }
  for (const id of Object.keys(shipped).map(k => k.split("/")[0])) {
    for (const f of readdirSync(join(OUT, id))) {
      if (!shipped[`${id}/${f}`]) {
        console.log(`==> removing projects/${id}/${f}, no longer written`);
        rmSync(join(OUT, id, f), { force: true });
      }
    }
  }
  writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));

  const unpinned = Object.keys(seenSrc).length + Object.keys(seenOut).length;
  if (unpinned) {
    console.log(`\n${unpinned} hashes are not pinned yet. Run with --hashes and paste the tables in.`);
  }
  return manifest;
}

/* --check: is projects/ exactly what the table says? No network. Used by
   deploy.sh, so a missing or altered file stops the deploy. */
function check() {
  let bad = 0, n = 0, total = 0;
  const keys = Object.keys(HASHES);
  if (!keys.length) { console.log("    nothing pinned, run --hashes"); return false; }
  for (const k of keys) {
    const p = join(OUT, k);
    n++;
    if (!existsSync(p)) { console.log(`    MISSING projects/${k}`); bad++; continue; }
    total += statSync(p).size;
    if (fileHash(p) !== HASHES[k]) { console.log(`    CHANGED projects/${k}`); bad++; }
  }
  if (!existsSync(join(OUT, "manifest.json"))) { console.log("    MISSING projects/manifest.json"); bad++; }
  for (const p of REPOS) {
    if (!HASHES[`${slug(p.name)}/tree.json`]) { console.log(`    ${slug(p.name)}: not pinned, run --hashes`); bad++; }
  }
  console.log(`    ${REPOS.length} repositories, ${n} files, ${mb(total)}, ${bad ? bad + " problems" : "all match"}`);
  return bad === 0;
}

/* Two tables, in the shape they are pasted in above. */
function printHashes() {
  const src = [], out = [];
  for (const p of REPOS) {
    const url = `https://codeload.github.com/${OWNER}/${p.repo}/tar.gz/${p.commit}`;
    const saved = join(WORK, `${p.repo}-${p.commit.slice(0, 12)}.tar.gz`);
    if (existsSync(saved)) { src.push(`  "${url}": "${fileHash(saved)}",`); }
  }
  if (existsSync(OUT)) {
    for (const rel of walk(OUT)) {
      if (rel === "manifest.json") { continue; }
      out.push(`  "${rel}": "${fileHash(join(OUT, rel))}",`);
    }
  }
  console.log("const SOURCE_SHA = {\n" + src.join("\n") + "\n};\n\nconst HASHES = {\n" + out.join("\n") + "\n};");
}

if (MODE === "--check") {
  process.exit(check() ? 0 : 1);
} else if (MODE === "--hashes") {
  printHashes();
} else {
  await fetchAll();
  console.log("==> done");
}
