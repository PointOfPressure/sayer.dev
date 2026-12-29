#!/usr/bin/env node
/* Fetches the language runtimes that /code-runner/ loads.

   The page is a shell: pick a language, type, press Run. Every language in it
   is somebody else's interpreter or compiler, already ported to the browser and
   published under an open licence, and this script is the list of exactly
   which ones. Each entry names the upstream archive, its version and its
   sha256, the files taken out of it, and the sha256 of every file that lands
   in runtimes/. Nothing here is fetched from a CDN at page load: the visitor
   downloads it from this site, once, and the browser keeps it.

   The output goes to runtimes/<id>-<version>/ at the repository root, which
   deploy.sh mirrors to dist/runtimes/. Not under assets/: build.mjs copies
   assets wholesale into every scratch build, and 200 MB of interpreters has
   no business in there. runtimes/ is not in git for the same reason the Doom
   WAD is not.

   Cloudflare Pages refuses any single file over 25 MiB. Anything bigger is
   gzipped here and expanded in the browser with DecompressionStream, the way
   /doom/ handles its WAD. Ruby's interpreter with its standard library is 30
   MB and clang is 31, so both ship as .gz.

     tools/fetch-runtimes.mjs           fetch, verify, write runtimes/
     tools/fetch-runtimes.mjs --check   verify runtimes/ against the pins, no network
     tools/fetch-runtimes.mjs --hashes  print the pin table for a new version
     tools/fetch-runtimes.mjs --only python,jslibs
                                        fetch and write only those ids; the rest of
                                        runtimes/ and the manifest are left as they are

   The work directory keeps the downloaded archives, so a second run is
   extraction only. WORK=/some/dir overrides it. */
import { createHash } from "crypto";
import { createRequire } from "module";
import { execFileSync } from "child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, copyFileSync, cpSync } from "fs";
import { join, dirname, basename, relative } from "path";
import { gzipSync } from "zlib";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "runtimes");
const WORK = process.env.WORK || "/tmp/runtimes-fetch";
const LIMIT = 25 * 1024 * 1024;
const MODE = process.argv[2] || "";
const ONLY = MODE === "--only" ? String(process.argv[3] || "").split(",").filter(Boolean) : null;

const npm = (name, version) => {
  const bare = name.replace(/^@[^/]+\//, "");
  return `https://registry.npmjs.org/${name}/-/${bare}-${version}.tgz`;
};
const gh = (repo, ref, path) => `https://raw.githubusercontent.com/${repo}/${ref}/${path}`;
const CLANG_REF = "648c4a89997a351eef75cdaec3ef5b89d4937dec";
/* The wheels served beside Pyodide, by the file name pyodide-lock.json
   gives them. jsDelivr mirrors the release directory file for file. */
const pyodideCdn = f => `https://cdn.jsdelivr.net/pyodide/v314.0.6/full/${f}`;
const PY_WHEELS = [
  "numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
  "pandas-3.0.2-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
  "python_dateutil-2.9.0.post0-py2.py3-none-any.whl",
  "six-1.17.0-py2.py3-none-any.whl",
  "pytz-2026.1.post1-py2.py3-none-any.whl",
  "matplotlib-3.10.8-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
  "contourpy-1.3.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
  "cycler-0.12.1-py3-none-any.whl",
  "fonttools-4.62.1-py3-none-any.whl",
  "kiwisolver-1.5.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
  "packaging-26.1-py3-none-any.whl",
  "pillow-12.2.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
  "pyparsing-3.3.2-py3-none-any.whl",
  "sympy-1.14.0-py3-none-any.whl",
  "mpmath-1.4.1-py3-none-any.whl",
  "scipy-1.18.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
  "networkx-3.6.1-py3-none-any.whl",
  "decorator-5.2.1-py3-none-any.whl",
  "setuptools-82.0.1-py3-none-any.whl"
];
/* The JavaScript libraries, one ES module each. `entry` is bundled; `umd`
   is copied as it ships, for the one library whose global mode is how it is
   normally written. */
const JSLIBS_VERSION = "2026.09";
const ESBUILD_VERSION = "0.28.2";
const JSLIBS = [
  { id: "lodash", pkg: "lodash-es", version: "4.18.1", entry: "lodash.js", licence: "LICENSE" },
  /* d3's package is a shell whose source imports thirty packages it does not
     carry, so its UMD is the entry and the named exports are read off it */
  { id: "d3", pkg: "d3", version: "7.9.0", entry: "dist/d3.js", named: true, licence: "LICENSE" },
  { id: "three", pkg: "three", version: "0.185.1", entry: "build/three.module.js", licence: "LICENSE" },
  { id: "date-fns", pkg: "date-fns", version: "4.4.0", entry: "index.js", licence: "LICENSE.md" },
  /* chart.js's ES build reaches for a colour package it does not carry;
     its UMD has it built in, and exports the class rather than a namespace */
  { id: "chart.js", pkg: "chart.js", version: "4.5.1", entry: "dist/chart.umd.js", named: true, self: "Chart", licence: "LICENSE.md" },
  /* p5 ships a minified ES build of its own, copied as it is; the unminified
     one carries a development-only require of translation files */
  { id: "p5", pkg: "p5", version: "2.3.2", entry: "lib/p5.esm.min.js", copy: true, umd: "lib/p5.min.js", licence: "license.txt" }
];

/* One entry per runtime. `sources` are downloaded and checked against the
   sha256 pinned for their url in SOURCE_SHA before anything is opened; `files`
   are [path inside the archive, name in runtimes/<dir>/] pairs (a plain file
   source is addressed by the name it was saved under); `after` runs once the
   files are in place, for the runtimes that need something built or patched. */
const RUNTIMES = [
  {
    id: "typescript", version: "5.9.3",
    sources: [{ url: npm("typescript", "5.9.3") }],
    files: [["package/lib/typescript.js", "typescript.js"], ["package/LICENSE.txt", "LICENSE.txt"]],
    /* The checker needs the declarations for the standard library, which the
       package ships as fifty small files chained by reference comments. One
       JSON of them is one request instead of fifty. dom is in there too now,
       because a TypeScript program can run in the page's frame and draw on
       a canvas, and the checker has to know what a canvas is. */
    after(dir, src) {
      const lib = join(src, "package/lib");
      const libs = {};
      for (const f of readdirSync(lib).sort()) {
        if (/^lib\.(es\d+|es\d+\.[a-z0-9]+|decorators|decorators\.legacy|dom|dom\.iterable|dom\.asynciterable)\.d\.ts$/.test(f)) {
          libs[f] = readFileSync(join(lib, f), "utf8");
        }
      }
      writeFileSync(join(dir, "libs.json"), JSON.stringify(libs));
    }
  },
  {
    id: "coffeescript", version: "2.7.0",
    sources: [{ url: npm("coffeescript", "2.7.0") }],
    files: [["package/lib/coffeescript-browser-compiler-modern/coffeescript.js", "coffeescript.js"], ["package/LICENSE", "LICENSE"]]
  },
  {
    /* Pyodide, and beside it the wheels /code-runner/ lets a program import.
       The npm package is the interpreter alone; the wheels are the ones
       Pyodide builds for exactly this release, served by jsDelivr from the
       same distribution, each pinned twice: by the sha256 in SOURCE_SHA below
       and by the sha256 pyodide-lock.json carries, which the browser checks
       again when it installs one. Every wheel is under the Pages limit on
       its own; scipy at 13 MB is the largest. The page loads a wheel the
       first time a program imports it, from this site, and says so. */
    id: "python", version: "314.0.6",
    sources: [
      { url: npm("pyodide", "314.0.6") },
      { url: gh("pyodide/pyodide", "314.0.6", "LICENSE"), name: "LICENSE" },
      ...PY_WHEELS.map(w => ({ url: pyodideCdn(w), name: w }))
    ],
    files: [["package/pyodide.mjs", "pyodide.mjs"], ["package/pyodide.asm.mjs", "pyodide.asm.mjs"],
            ["package/pyodide.asm.wasm", "pyodide.asm.wasm"], ["package/python_stdlib.zip", "python_stdlib.zip"],
            ["package/pyodide-lock.json", "pyodide-lock.json"], ["LICENSE", "LICENSE"],
            ...PY_WHEELS.map(w => [w, w])],
    /* wheels.json: what the page tells the visitor when a wheel is fetched,
       and the list it refuses gracefully from. Every wheel is checked
       against the lock file's own sha256 here as well, so a CDN serving the
       wrong bytes is caught before anything is pinned. */
    after(dir) {
      const lock = JSON.parse(readFileSync(join(dir, "pyodide-lock.json"), "utf8"));
      const byFile = {};
      for (const [name, p] of Object.entries(lock.packages)) { byFile[p.file_name] = { name, p }; }
      const out = {};
      for (const w of PY_WHEELS) {
        const e = byFile[w];
        if (!e) { throw new Error(`python: ${w} is not in pyodide-lock.json`); }
        const got = fileHash(join(dir, w));
        if (got !== e.p.sha256) { throw new Error(`python: ${w} does not match the lock file\n    lock ${e.p.sha256}\n    got  ${got}`); }
        out[e.name] = { version: e.p.version, file: w, size: statSync(join(dir, w)).size,
                        imports: e.p.imports, depends: e.p.depends };
      }
      writeFileSync(join(dir, "wheels.json"), JSON.stringify(out));
    }
  },
  {
    /* The JavaScript libraries the page lets a program import by bare name,
       each built into one ES module by esbuild so `import _ from "lodash"`
       is one request and no bundler in the browser. The versions are pinned
       here and the output is pinned in HASHES, which also pins esbuild: a
       different esbuild writes different bytes, and --check says so. */
    id: "jslibs", version: JSLIBS_VERSION,
    sources: JSLIBS.map(l => ({ url: npm(l.pkg, l.version) })),
    files: [],
    async after(dir, src) {
      const esbuild = await import("esbuild");
      if (esbuild.version !== ESBUILD_VERSION) {
        throw new Error(`jslibs: esbuild ${esbuild.version} is installed and ${ESBUILD_VERSION} is pinned; the bundles would not match HASHES`);
      }
      const meta = {};
      for (const l of JSLIBS) {
        /* each tarball unpacks to package/, so they are extracted one at a
           time into a folder of their own */
        const pkgDir = join(src, l.pkg.replace("/", "__"));
        rmSync(pkgDir, { recursive: true, force: true });
        extract(join(WORK, `jslibs-${JSLIBS_VERSION}-${basename(npm(l.pkg, l.version))}`), pkgDir);
        let entry = join(pkgDir, "package", l.entry);
        if (!existsSync(entry)) { throw new Error(`jslibs: ${l.pkg} has no ${l.entry}`); }
        if (l.named) {
          /* the package says "type": "module", which makes esbuild read its
             UMD as an ES module with nothing exported; a .cjs copy is read
             as what it is */
          copyFileSync(entry, join(pkgDir, "_lib.cjs"));
          const lib = createRequire(import.meta.url)(join(pkgDir, "_lib.cjs"));
          const names = Object.keys(lib).filter(k => /^[A-Za-z_$][\w$]*$/.test(k) && k !== "default").sort();
          entry = join(pkgDir, "_entry.mjs");
          writeFileSync(entry, `import lib from "./_lib.cjs";\nexport default lib;\n` +
            (l.self && !names.includes(l.self) ? `export const ${l.self} = lib;\n` : "") +
            names.map(n => `export const ${n} = lib.${n};`).join("\n") + "\n");
        }
        const outfile = join(dir, l.id + ".mjs");
        if (l.copy) { copyFileSync(entry, outfile); } else await esbuild.build({ entryPoints: [entry], bundle: true, format: "esm", minify: true,
                              target: "es2022", outfile, legalComments: "none", logLevel: "silent",
                              define: { "process.env.NODE_ENV": '"production"' } });
        if (l.umd) {
          const u = join(pkgDir, "package", l.umd);
          if (!existsSync(u)) { throw new Error(`jslibs: ${l.pkg} has no ${l.umd}`); }
          copyFileSync(u, join(dir, l.id + ".js"));
        }
        copyFileSync(join(pkgDir, "package", l.licence), join(dir, `LICENSE.${l.id}`));
        meta[l.id] = { pkg: l.pkg, version: l.version, esm: l.id + ".mjs", umd: l.umd ? l.id + ".js" : null,
                       size: statSync(outfile).size + (l.umd ? statSync(join(dir, l.id + ".js")).size : 0) };
      }
      writeFileSync(join(dir, "libs.json"), JSON.stringify(meta));
    }
  },
  {
    id: "lua", version: "1.16.0",
    sources: [{ url: npm("wasmoon", "1.16.0") }],
    files: [["package/dist/index.js", "wasmoon.js"], ["package/dist/glue.wasm", "glue.wasm"], ["package/LICENSE", "LICENSE"]]
  },
  {
    id: "ruby", version: "2.10.1",
    sources: [
      { url: npm("@ruby/wasm-wasi", "2.10.1") },
      { url: npm("@ruby/3.4-wasm-wasi", "2.10.1") },
      { url: gh("ruby/ruby.wasm", "2.10.1", "LICENSE"), name: "LICENSE" }
    ],
    files: [["package/dist/browser.umd.js", "browser.umd.js"], ["package/dist/ruby+stdlib.wasm", "ruby.wasm"], ["LICENSE", "LICENSE"]]
  },
  {
    id: "php", version: "0.1.0",
    sources: [{ url: npm("php-wasm", "0.1.0") }],
    files: [["package/PhpWeb.mjs", "PhpWeb.mjs"], ["package/PhpBase.mjs", "PhpBase.mjs"], ["package/OutputBuffer.mjs", "OutputBuffer.mjs"],
            ["package/_Event.mjs", "_Event.mjs"], ["package/fsOps.mjs", "fsOps.mjs"], ["package/resolveDependencies.mjs", "resolveDependencies.mjs"],
            ["package/webTransactions.mjs", "webTransactions.mjs"], ["package/php8.4-web.mjs", "php8.4-web.mjs"],
            ["package/e31ec3faf3e2323a2b4a448342b50307765b8217.wasm", "e31ec3faf3e2323a2b4a448342b50307765b8217.wasm"],
            ["package/LICENSE", "LICENSE"], ["package/NOTICE", "NOTICE"]],
    gzip: ["e31ec3faf3e2323a2b4a448342b50307765b8217.wasm"]
  },
  {
    id: "sql", version: "1.14.2",
    sources: [{ url: npm("sql.js", "1.14.2") }],
    files: [["package/dist/sql-wasm.js", "sql-wasm.js"], ["package/dist/sql-wasm.wasm", "sql-wasm.wasm"], ["package/LICENSE", "LICENSE"]]
  },
  {
    id: "r", version: "0.6.0",
    sources: [{ url: npm("webr", "0.6.0") }],
    files: [["package/dist/R.js", "R.js"], ["package/dist/R.wasm", "R.wasm"], ["package/dist/webr.mjs", "webr.mjs"],
            ["package/dist/webr-worker.js", "webr-worker.js"], ["package/dist/libRblas.so", "libRblas.so"],
            ["package/dist/libRlapack.so", "libRlapack.so"], ["package/LICENSE.md", "LICENSE.md"],
            /* the virtual filesystem: R's own library, fetched lazily by the
               runtime as packages are loaded, so it must keep its layout */
            ["package/dist/vfs", "vfs"]],
    /* The ESM build opens with three Node imports (module, url, path) for
       a require() it never calls in a browser, and a browser refuses the
       whole module over the bare specifiers. They become stubs. */
    after(dir) {
      const p = join(dir, "webr.mjs");
      const s = readFileSync(p, "utf8");
      const out = s.replace(/import \{ createRequire \} from 'module';\s*import \{[^}]*\} from "url";\s*import \{[^}]*\} from "path";\s*const require = createRequire\(import\.meta\.url\);\s*var __filename = [^;]*;\s*var __dirname = [^;]*;/,
        'const require = function () { throw new Error("require is not available in a browser"); };\nvar __filename = "";\nvar __dirname = "";');
      if (out === s) { throw new Error("r: the webr.mjs import patch did not apply"); }
      writeFileSync(p, out);
    }
  },
  {
    id: "perl", version: "0.09-beta",
    sources: [{ url: "https://github.com/haukex/webperl/releases/download/v0.09-beta/webperl_prebuilt_v0.09-beta.zip" }],
    files: [["webperl_prebuilt_v0.09-beta/emperl.js", "emperl.js"], ["webperl_prebuilt_v0.09-beta/emperl.wasm", "emperl.wasm"],
            ["webperl_prebuilt_v0.09-beta/emperl.data", "emperl.data"],
            ["webperl_prebuilt_v0.09-beta/LICENSE_gpl.txt", "LICENSE_gpl.txt"], ["webperl_prebuilt_v0.09-beta/LICENSE_artistic.txt", "LICENSE_artistic.txt"]],
    gzip: ["emperl.wasm", "emperl.data"]
  },
  {
    id: "prolog", version: "0.3.4",
    sources: [{ url: npm("tau-prolog", "0.3.4") }],
    files: [["package/modules/core.js", "core.js"], ["package/modules/lists.js", "lists.js"], ["package/modules/format.js", "format.js"],
            ["package/modules/charsio.js", "charsio.js"], ["package/modules/random.js", "random.js"],
            ["package/modules/statistics.js", "statistics.js"], ["package/LICENSE", "LICENSE"]]
  },
  {
    id: "scheme", version: "0.8.3",
    sources: [
      { url: npm("biwascheme", "0.8.3") },
      { url: gh("biwascheme/biwascheme", "v0.8.3", "MIT-LICENSE.txt"), name: "LICENSE" }
    ],
    files: [["package/release/biwascheme.mjs", "biwascheme.mjs"], ["LICENSE", "LICENSE"]]
  },
  {
    id: "lisp", version: "0.9.0-alpha.0",
    sources: [{ url: npm("jscl", "0.9.0-alpha.0") }],
    files: [["package/dist/jscl.js", "jscl.js"], ["package/COPYING", "COPYING"]]
  },
  {
    id: "clojure", version: "0.8.33",
    sources: [
      { url: npm("scittle", "0.8.33") },
      { url: gh("babashka/scittle", "v0.8.33", "LICENSE"), name: "LICENSE" }
    ],
    files: [["package/dist/scittle.js", "scittle.js"], ["LICENSE", "LICENSE"]]
  },
  {
    /* Ben Smith's clang and lld built for WASI, from the demo behind his
       CppCon 2019 talk. The repository carries the binaries themselves, so
       the pin is a commit rather than a release. */
    id: "c", version: CLANG_REF.slice(0, 7),
    sources: ["clang", "lld", "memfs", "sysroot.tar", "shared.js", "LICENSE", "LICENSE.llvm"]
      .map(f => ({ url: gh("binji/wasm-clang", CLANG_REF, f), name: f })),
    files: [["clang", "clang"], ["lld", "lld"], ["memfs", "memfs"], ["sysroot.tar", "sysroot.tar"],
            ["shared.js", "shared.js"], ["LICENSE", "LICENSE"], ["LICENSE.llvm", "LICENSE.llvm"]],
    gzip: ["lld", "sysroot.tar"],
    /* Two WASI calls the demo left as "not implemented" throw the moment a C
       program calls time() or clock(), which is most programs that do
       anything. Both are filled in here. random_get already worked but
       returned nothing, which WASI reads as success only by accident. */
    after(dir) {
      const p = join(dir, "shared.js");
      let s = readFileSync(p, "utf8");
      const clock = `clock_time_get(clock_id, precision, time_out) {
    this.mem.check();
    const ns = BigInt(Date.now()) * 1000000n;
    this.mem.write64(time_out, Number(ns & 0xffffffffn), Number(ns >> 32n));
    return ESUCCESS;
  }`;
      s = s.replace(/clock_time_get\(clock_id, precision, time_out\) \{\s*throw new NotImplemented\('wasi_unstable', 'clock_time_get'\);\s*\}/, clock);
      if (!s.includes("BigInt(Date.now())")) { throw new Error("clang: the clock_time_get patch did not apply"); }
      s = s.replace(/poll_oneoff\(in_ptr, out_ptr, nsubscriptions, nevents_out\) \{\s*throw new NotImplemented\('wasi_unstable', 'poll_oneoff'\);\s*\}/,
        `poll_oneoff(in_ptr, out_ptr, nsubscriptions, nevents_out) {
    this.mem.check();
    this.mem.write32(nevents_out, nsubscriptions);
    return ESUCCESS;
  }`);
      if (!s.includes("write32(nevents_out, nsubscriptions)")) { throw new Error("clang: the poll_oneoff patch did not apply"); }
      s = s.replace(/random_get\(buf, buf_len\) \{\s*const data = new Uint8Array\(this\.mem\.buffer, buf, buf_len\);/,
        "random_get(buf, buf_len) {\n    this.mem.check();\n    const data = new Uint8Array(this.mem.buffer, buf, buf_len);");
      s = s.replace(/(data\[i\] = \(Math\.random\(\) \* 256\) \| 0;\s*\}\s*)\}/, "$1return ESUCCESS;\n  }");
      if (!/random_get[\s\S]{0,300}return ESUCCESS/.test(s)) { throw new Error("clang: the random_get patch did not apply"); }
      writeFileSync(p, s);
    }
  },
  {
    id: "wat", version: "1.0.39",
    sources: [{ url: npm("wabt", "1.0.39") }],
    files: [["package/index.js", "wabt.js"], ["package/LICENSE", "LICENSE"]]
  },
  {
    id: "forth", version: "0.20.1",
    sources: [{ url: npm("waforth", "0.20.1") }],
    files: [["package/dist/index.js", "waforth.js"], ["package/LICENSE.txt", "LICENSE.txt"]]
  },
  {
    id: "basic", version: "1.0.2",
    sources: [{ url: npm("wwwbasic", "1.0.2") }],
    files: [["package/wwwbasic.js", "wwwbasic.js"], ["package/LICENSE", "LICENSE"]]
  }
];

/* sha256 of every archive downloaded, by url. Written by --hashes and pasted
   here; a download that does not match is refused before it is opened. */
const SOURCE_SHA = {
  "https://registry.npmjs.org/typescript/-/typescript-5.9.3.tgz": "10e108c9cf7d5f2879053dff18515fb405abf2ccef63eaaf017d9c571687a1d3",
  "https://registry.npmjs.org/coffeescript/-/coffeescript-2.7.0.tgz": "590e2036bd24d3b54e598b56df2e0737a82c2aa966c1020338508035f3b4721f",
  "https://registry.npmjs.org/pyodide/-/pyodide-314.0.6.tgz": "d78ac549b28a2a58600cd06f44e017024151775f8c6b2d73fab1475400d38ea2",
  "https://raw.githubusercontent.com/pyodide/pyodide/314.0.6/LICENSE": "1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "32959d4137cec8143d75016d029281df3d2e80a232896ed903c2b59e1c44ee9f",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/pandas-3.0.2-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "99cef063109bb03956af3987b2351c4d6615060732597e224e9fc49ecd345392",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/python_dateutil-2.9.0.post0-py2.py3-none-any.whl": "9c1d350424840e15c16450ac0b0d6007e908d266746b61d64760dd77263085af",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/six-1.17.0-py2.py3-none-any.whl": "29edb1e328c61cad6ac21a2ff92c7d274a2b662eb7c12b2d147f04917b765ad6",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/pytz-2026.1.post1-py2.py3-none-any.whl": "c8eaf8e55b79c2a7e765bdce5c1b84e05a43a585a16a00efadd96a0b7913914e",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/matplotlib-3.10.8-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "2d127e0fbdfdd139b90c2eb487950913771846991330460fce3b183ba79d8ddb",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/contourpy-1.3.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "d1270323c10ab24141e40a854dcd407625cb4341c9b83301f1111e7db037b57f",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/cycler-0.12.1-py3-none-any.whl": "70682ba25f1503dde0d9d3d98a889480b42b903a5d863b0a7118bc4173aa02c8",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/fonttools-4.62.1-py3-none-any.whl": "94f246abe8cd46f0695dc9256cde3966bc637b80148fe72a1e7b0e6623d62144",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/kiwisolver-1.5.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "f8b19816e2cf8e36fc2adfabb60ad24dad422dfaffa6087173d829d9924fcc07",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/packaging-26.1-py3-none-any.whl": "f58ad9d3cde3f3051e3bc82df1db19ff0aa940439dfd5f5d470da61c5ea033bf",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/pillow-12.2.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "18b0c6a423b9b9ffe0b6679f8ebe9dc619d557c5647bfda449583d276d79d422",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/pyparsing-3.3.2-py3-none-any.whl": "8c3e4bb64e23a66a4c9effc4a5a09a2aafc1db7d70b8451ba3ba5b7fe6d18dd2",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/sympy-1.14.0-py3-none-any.whl": "28f3303c4409a3c3983409040b9e88b750a70da89cb56968fbf16327f7408f0e",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/mpmath-1.4.1-py3-none-any.whl": "2e52d90a17736922c2724d34d03e2c7547e9a44a212dab154f046d763e8bced9",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/scipy-1.18.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "8512aee3e4b36b5a79523628d97d0d34612a366aecbb5b44a08c7ae45dd50d57",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/networkx-3.6.1-py3-none-any.whl": "adaee63a7a2088b1bad68ceb2486a8e7fa7dc43b8a90d27de91dd36e2f058126",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/decorator-5.2.1-py3-none-any.whl": "70c5b218495d55cd610752b01dc3d9f593dfd720bec271b5bebe4d86b51ae3c0",
  "https://cdn.jsdelivr.net/pyodide/v314.0.6/full/setuptools-82.0.1-py3-none-any.whl": "5dc47f9c9e9da126476870464a9608a63134ed23a2fa587966e5091b736a338f",
  "https://registry.npmjs.org/wasmoon/-/wasmoon-1.16.0.tgz": "7a07cb6d39af10911fabd50740833477b18b47b6f03148f15218edf474c8af56",
  "https://registry.npmjs.org/@ruby/wasm-wasi/-/wasm-wasi-2.10.1.tgz": "1a4f58a452688b3d53d291539d35ea780cf10a40657694501b7169959512b265",
  "https://registry.npmjs.org/@ruby/3.4-wasm-wasi/-/3.4-wasm-wasi-2.10.1.tgz": "2e709bd9eddefe1c5d63e9fc0391a35cce4754e936d8a2f24b8582f6d5c2ea88",
  "https://raw.githubusercontent.com/ruby/ruby.wasm/2.10.1/LICENSE": "90357d3794c968704914d42a52354a83f2d8b10cb43df3b63ef1ca0e5bbc0bf2",
  "https://registry.npmjs.org/php-wasm/-/php-wasm-0.1.0.tgz": "b363674a16c557719098484d846a4f192a95226dd19b0e3cb244c81c24a73d9e",
  "https://registry.npmjs.org/sql.js/-/sql.js-1.14.2.tgz": "9d491337e1850df39362be640c23f9751bf0fbd33fc232c2a580bb87b70d62fd",
  "https://registry.npmjs.org/webr/-/webr-0.6.0.tgz": "5821c8bd87484add59064fa13fa62a65f686032f3f64dacf4b0aa34c4325e959",
  "https://github.com/haukex/webperl/releases/download/v0.09-beta/webperl_prebuilt_v0.09-beta.zip": "5f441249217e90ab378c666f473d4206ab4f44907f6bb0aa8d70834bc38c40dc",
  "https://registry.npmjs.org/tau-prolog/-/tau-prolog-0.3.4.tgz": "1e4e002e9c72db8bb6481717643f50fd42516dce242842659fe9b4014c0aa50a",
  "https://registry.npmjs.org/biwascheme/-/biwascheme-0.8.3.tgz": "7b20db9cef647130490f987fbf01f75eac952a6e24c371e453c6944639cec30f",
  "https://raw.githubusercontent.com/biwascheme/biwascheme/v0.8.3/MIT-LICENSE.txt": "e3dda836c385fbfd1353a112eb853d04dbd812aceb1e56064ec785a2108edca6",
  "https://registry.npmjs.org/jscl/-/jscl-0.9.0-alpha.0.tgz": "6f2d2464df07a5a91c26f10a94e97f756b0dd159081b64ae47223c50f72df32d",
  "https://registry.npmjs.org/scittle/-/scittle-0.8.33.tgz": "760f6eef7112237052ae6ad41389f5ec1595bb79845961016d6ca0fd5934fd05",
  "https://raw.githubusercontent.com/babashka/scittle/v0.8.33/LICENSE": "cc07bd2bd6ba843a9a2865ed891d5a3b5835a64bab6fa90945403ee53965d46f",
  "https://raw.githubusercontent.com/binji/wasm-clang/648c4a89997a351eef75cdaec3ef5b89d4937dec/clang": "2a466f0e990329d3230b869d04fc20803eae96a7feb3a3f6c93e25a77b8aed1d",
  "https://raw.githubusercontent.com/binji/wasm-clang/648c4a89997a351eef75cdaec3ef5b89d4937dec/lld": "36419ed202011765222098d7701218378b67f634d50f0a4625059ae2c9860f48",
  "https://raw.githubusercontent.com/binji/wasm-clang/648c4a89997a351eef75cdaec3ef5b89d4937dec/memfs": "2c72ee42bd9430029dda8c6bafc9f37143f6fe88d5f1ea950a70259ab748bcfe",
  "https://raw.githubusercontent.com/binji/wasm-clang/648c4a89997a351eef75cdaec3ef5b89d4937dec/sysroot.tar": "2435a7b549af30c2be7ec249c405bc2e911ab0c6003012f0909ec3c131bff867",
  "https://raw.githubusercontent.com/binji/wasm-clang/648c4a89997a351eef75cdaec3ef5b89d4937dec/shared.js": "4de0be862bda1a7571c1f0632abe3c62c47a56e734cc6b703155805a4b160b1c",
  "https://raw.githubusercontent.com/binji/wasm-clang/648c4a89997a351eef75cdaec3ef5b89d4937dec/LICENSE": "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
  "https://raw.githubusercontent.com/binji/wasm-clang/648c4a89997a351eef75cdaec3ef5b89d4937dec/LICENSE.llvm": "ebcd9bbf783a73d05c53ba4d586b8d5813dcdf3bbec50265860ccc885e606f47",
  "https://registry.npmjs.org/wabt/-/wabt-1.0.39.tgz": "a10d4f4b15b91de8ab2ccb4700ef12185736f0bc96ee809e53ab17f7ea743fd2",
  "https://registry.npmjs.org/waforth/-/waforth-0.20.1.tgz": "e702b5f2df32a6aefab32a32a4ac3b74bb480a29697f622772981b7daaafa819",
  "https://registry.npmjs.org/wwwbasic/-/wwwbasic-1.0.2.tgz": "59b2531840858e18c724e919916a649a13c24b06966ca1449895ea3e883d18c7",
  "https://registry.npmjs.org/lodash-es/-/lodash-es-4.18.1.tgz": "b0c810e5cd4cd580ed7b18fc71384b9a80c151dc5c85b1729bd656a49e3f16f8",
  "https://registry.npmjs.org/d3/-/d3-7.9.0.tgz": "7e36605710a2ba54846797c8c6d888911341b215ae53257dc32a49a0b824355e",
  "https://registry.npmjs.org/three/-/three-0.185.1.tgz": "a2143f5bf978bd3470a51024b2b6bdd581913ba8f36ff1538d433f3a95adf2df",
  "https://registry.npmjs.org/date-fns/-/date-fns-4.4.0.tgz": "eb106d1e9276213d6144b221c103e4abb7d92186734f7505f5a3860427b41a06",
  "https://registry.npmjs.org/chart.js/-/chart.js-4.5.1.tgz": "f540d98468457ac7a0aabb32006dfb066297e096c5ea063a5d80aa973d1c337a",
  "https://registry.npmjs.org/p5/-/p5-2.3.2.tgz": "bd12c1425f12fb3667589254f8a086fa4ccd6df30b12bdd5e18228b8eef6ee8b",
};

/* sha256 of every file that ships, keyed by its path under runtimes/. Written
   by --hashes, pasted here, and what --check and the deploy guard verify. A
   file over the Pages limit is listed by its .gz name because that is what
   ships. */
const HASHES = {
  "typescript-5.9.3/libs.json": "381188236a93bfb5242a61f16c1ae6dda5e1ce0858c1a3961ec1835e19c97c15",
  "typescript-5.9.3/LICENSE.txt": "a7d00bfd54525bc694b6e32f64c7ebcf5e6b7ae3657be5cc12767bce74654a47",
  "typescript-5.9.3/typescript.js": "3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675",
  "coffeescript-2.7.0/coffeescript.js": "e34c722347161b48c0837554232b12a31491c52524a269b4d00b5cf7c7ea45f0",
  "coffeescript-2.7.0/LICENSE": "60420192e9975ae2066b774095a314c16b9fb91bf2a66d020111590eb2ea2d5a",
  "python-314.0.6/LICENSE": "1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5",
  "python-314.0.6/pyodide-lock.json": "3fdaef09e9e365c85e002737720f8d0ab8f278c1c244a2dde6a37663cf488ad4",
  "python-314.0.6/pyodide.asm.mjs": "2ac5eba365ec12839c75c03b39b3be1dd63b798852cc460b014b52238be042f7",
  "python-314.0.6/pyodide.asm.wasm": "3a0a00dfeaa348ac20f9ef09904233d32d33f644339662d4af368f8a2010f37a",
  "python-314.0.6/pyodide.mjs": "69e3f6ccec3e14b465df60be577ca62f536251406b9a00cce019eac5252a2495",
  "python-314.0.6/python_stdlib.zip": "80c5be6babfe03297069703410c3c29404dcf2525d2b128746bae5536f94831f",
  "python-314.0.6/wheels.json": "0da084edae5388271384c9bea6d57740f018364c06e0f8784f238c7e36440873",
  "python-314.0.6/numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "32959d4137cec8143d75016d029281df3d2e80a232896ed903c2b59e1c44ee9f",
  "python-314.0.6/pandas-3.0.2-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "99cef063109bb03956af3987b2351c4d6615060732597e224e9fc49ecd345392",
  "python-314.0.6/python_dateutil-2.9.0.post0-py2.py3-none-any.whl": "9c1d350424840e15c16450ac0b0d6007e908d266746b61d64760dd77263085af",
  "python-314.0.6/six-1.17.0-py2.py3-none-any.whl": "29edb1e328c61cad6ac21a2ff92c7d274a2b662eb7c12b2d147f04917b765ad6",
  "python-314.0.6/pytz-2026.1.post1-py2.py3-none-any.whl": "c8eaf8e55b79c2a7e765bdce5c1b84e05a43a585a16a00efadd96a0b7913914e",
  "python-314.0.6/matplotlib-3.10.8-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "2d127e0fbdfdd139b90c2eb487950913771846991330460fce3b183ba79d8ddb",
  "python-314.0.6/contourpy-1.3.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "d1270323c10ab24141e40a854dcd407625cb4341c9b83301f1111e7db037b57f",
  "python-314.0.6/cycler-0.12.1-py3-none-any.whl": "70682ba25f1503dde0d9d3d98a889480b42b903a5d863b0a7118bc4173aa02c8",
  "python-314.0.6/fonttools-4.62.1-py3-none-any.whl": "94f246abe8cd46f0695dc9256cde3966bc637b80148fe72a1e7b0e6623d62144",
  "python-314.0.6/kiwisolver-1.5.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "f8b19816e2cf8e36fc2adfabb60ad24dad422dfaffa6087173d829d9924fcc07",
  "python-314.0.6/packaging-26.1-py3-none-any.whl": "f58ad9d3cde3f3051e3bc82df1db19ff0aa940439dfd5f5d470da61c5ea033bf",
  "python-314.0.6/pillow-12.2.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "18b0c6a423b9b9ffe0b6679f8ebe9dc619d557c5647bfda449583d276d79d422",
  "python-314.0.6/pyparsing-3.3.2-py3-none-any.whl": "8c3e4bb64e23a66a4c9effc4a5a09a2aafc1db7d70b8451ba3ba5b7fe6d18dd2",
  "python-314.0.6/sympy-1.14.0-py3-none-any.whl": "28f3303c4409a3c3983409040b9e88b750a70da89cb56968fbf16327f7408f0e",
  "python-314.0.6/mpmath-1.4.1-py3-none-any.whl": "2e52d90a17736922c2724d34d03e2c7547e9a44a212dab154f046d763e8bced9",
  "python-314.0.6/scipy-1.18.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl": "8512aee3e4b36b5a79523628d97d0d34612a366aecbb5b44a08c7ae45dd50d57",
  "python-314.0.6/networkx-3.6.1-py3-none-any.whl": "adaee63a7a2088b1bad68ceb2486a8e7fa7dc43b8a90d27de91dd36e2f058126",
  "python-314.0.6/decorator-5.2.1-py3-none-any.whl": "70c5b218495d55cd610752b01dc3d9f593dfd720bec271b5bebe4d86b51ae3c0",
  "python-314.0.6/setuptools-82.0.1-py3-none-any.whl": "5dc47f9c9e9da126476870464a9608a63134ed23a2fa587966e5091b736a338f",
  "lua-1.16.0/glue.wasm": "95f3f19ddb740125883bc41d5ec670cd0828e7b58c8bdad385323cbff497b55c",
  "lua-1.16.0/LICENSE": "9ed9226c0138819a0859cf3c55a3414b4a186a17a4eaf4b5a51ceed7937615ac",
  "lua-1.16.0/wasmoon.js": "dc2dcf019449008bb224370052473dc760db28b3ba14fc604e1ca3e8646af35d",
  "ruby-2.10.1/browser.umd.js": "43d796d63912dc7bf45b0a442c2d05a1419249eacee6c188ea9460b31e41c779",
  "ruby-2.10.1/LICENSE": "90357d3794c968704914d42a52354a83f2d8b10cb43df3b63ef1ca0e5bbc0bf2",
  "ruby-2.10.1/ruby.wasm.gz": "7fd753e801bf2cc58111149d8c77539b941480e848274b51a39c4dcef2d2bb13",
  "php-0.1.0/_Event.mjs": "bbfd97aa6bfd6820733a2be211db73c8e7075ea5e2dbaa1ae29fba3d7a328d00",
  "php-0.1.0/e31ec3faf3e2323a2b4a448342b50307765b8217.wasm.gz": "f14aeb93b5c962ee1e84efcc588ae036485f54af7a42a4a24ce76e066131d0f9",
  "php-0.1.0/fsOps.mjs": "a60922a7d71121fe0dc870e669c8f89f6b5f2e7c0537ca04858d27bd68035d48",
  "php-0.1.0/LICENSE": "becde03a3c8b9b2e3d58c7b65ca7ffd9e18e98162396cc374052983c1faaa47c",
  "php-0.1.0/NOTICE": "5e1a0040244a664fcfc01916d23402f9d203a82e5b9c1429e81dea533ecde36d",
  "php-0.1.0/OutputBuffer.mjs": "fdf73a3e360c715bdc8f745b5aa148dbfdf2a9c5808c18cf2e422ecf97061785",
  "php-0.1.0/php8.4-web.mjs": "32412e067b635aca6ef29f0a117dfd164736ebfdf5725c68bf92af9cd29ca0e7",
  "php-0.1.0/PhpBase.mjs": "d748ee69b4828dc16dc9562b104a44b0eb0136c794c0f641d43bdc9d065e6101",
  "php-0.1.0/PhpWeb.mjs": "b981eb4bf99fbd0d5842cc0834f1a505033e9d0a7f9e7e099ae110e18e5943c7",
  "php-0.1.0/resolveDependencies.mjs": "f70c7f469d6d47ee268421e976e0f3e536f418f6b1bc8988b0c77d1c912ed08b",
  "php-0.1.0/webTransactions.mjs": "16d33557bbb41203a4aecbed0f73e03eae063e1c379ebbf57123a55c87e1f92a",
  "sql-1.14.2/LICENSE": "60a3f6e4d7b29b4321359e683b36cf198d24f58e24582070f56e6fa89d5ee2be",
  "sql-1.14.2/sql-wasm.js": "f1c84000dbc856c9d87f4f3aabc4d3654bd436165db4be3da13751db3a9c20d7",
  "sql-1.14.2/sql-wasm.wasm": "38c14f6e379210bc942bdc4ebca44e7bfdb4318ecc1c72ca666a28fdce96670a",
  "r-0.6.0/libRblas.so": "d831496cc1d1e2748519439a0ea509ba966b56db10d13132db52331a270aac74",
  "r-0.6.0/libRlapack.so": "df8ca333754f0dd95715df437f6e6d633e4ffbff0176bcb11c15fe3e5dd4e387",
  "r-0.6.0/LICENSE.md": "0ac1bff20e1329e244669e318269e6b40f327aecc78c3f18376ac59e923dde23",
  "r-0.6.0/R.js": "162adb529111d739b37ef1b9f889eb7afbe4fb3288f8a58166cd6d0b04fd7376",
  "r-0.6.0/R.wasm": "5df459fb222d332e358cf08e4019c0e114398579ed8c62242bfcceeda81222ba",
  "r-0.6.0/vfs/etc/fonts/fonts.conf": "a93efbf9eec83d72a463f1d52f54043a8afa6ae7cc05609deda73232525e7bc0",
  "r-0.6.0/vfs/etc/ssl/cert.pem": "86a1f3366afac7c6f8ae9f3c779ac221129328c43f0ab2b8817eb2f362a5025c",
  "r-0.6.0/vfs/usr/lib/R/doc.data.gz": "03ad1b51acd51665a5ad8e4b1a3ffa570434ca0f2a51d432b294e4b5500ea90f",
  "r-0.6.0/vfs/usr/lib/R/doc.js.metadata": "fa7537b51ccab64e17407933e926211d706f7e87ecc7db018e44e663c07d93a2",
  "r-0.6.0/vfs/usr/lib/R/library/base/demo.data.gz": "5dc1fc84cb1d61e4d5311b8e01458014dab1c434c2b6d93deca3eaa9b50752e2",
  "r-0.6.0/vfs/usr/lib/R/library/base/demo.js.metadata": "bfc597e88f9b97b8eec9fd36227ef0d079fdf1c32e8bea84c3b1e77fb7a6b05c",
  "r-0.6.0/vfs/usr/lib/R/library/base/help.data.gz": "7c5dec2357f9e36fa4d348a8fef8477994cd56089009247e5908d918a6fb1a09",
  "r-0.6.0/vfs/usr/lib/R/library/base/help.js.metadata": "a4cc3075fc1bd2bdd4826ee04efa616d569cd7e07886b8c98531a23406fc0a25",
  "r-0.6.0/vfs/usr/lib/R/library/base/html.data.gz": "1f4e82a2633bf1cc134d3dbc6222003492de2fe207ddecccd6e3ab5d4f46f30c",
  "r-0.6.0/vfs/usr/lib/R/library/base/html.js.metadata": "4826bdd7ba15568d7ab5226c92b1d742bcd3f4ce853300f55bf205a5f8e22d02",
  "r-0.6.0/vfs/usr/lib/R/library/compiler/help.data.gz": "c8e850b5b5e1a04aaf29ef42d50f805473f56c988abcf60ffcb375195f7bcddc",
  "r-0.6.0/vfs/usr/lib/R/library/compiler/help.js.metadata": "1afd086c4166f184ec0db0943352c4c5885a33e1b8fb70e537241da712288534",
  "r-0.6.0/vfs/usr/lib/R/library/compiler/html.data.gz": "6d157ac6c76a2f2b15a989ffdbc8c1a465b91811a654aa6fb1573d783109e30c",
  "r-0.6.0/vfs/usr/lib/R/library/compiler/html.js.metadata": "98d18997c393881d285172dcb2414da928192520af6aba215667f0a93b0da54d",
  "r-0.6.0/vfs/usr/lib/R/library/datasets/help.data.gz": "de58c6303b01b5fe83fca73a5d205e7448ffa16a56cf0a1086d776fdc60bb4dd",
  "r-0.6.0/vfs/usr/lib/R/library/datasets/help.js.metadata": "a5cb9f65838dad1ad72e662675d28dafb75b8769c02d9537fac7569a295b7c16",
  "r-0.6.0/vfs/usr/lib/R/library/datasets/html.data.gz": "6f1eb6811cd3432e9764e75b0d418e3ed2455835a58f725ba18d0b2b8e1ed94d",
  "r-0.6.0/vfs/usr/lib/R/library/datasets/html.js.metadata": "c9c5e5bafee1c03be04d2867f44923e0fa74791bbc51ccbb8d3ff5579bb5e211",
  "r-0.6.0/vfs/usr/lib/R/library/graphics/demo.data.gz": "3e60f0210cb48d0c40a8c56436af980e2a71f0016ea66b7d95f1932ffea24762",
  "r-0.6.0/vfs/usr/lib/R/library/graphics/demo.js.metadata": "1128fef779f40452d0dd2b27b3974175fb4a341c3418d953d8b33540575117fd",
  "r-0.6.0/vfs/usr/lib/R/library/graphics/help.data.gz": "8522582e2b3a3577c24f174bcccc7d75bebb9128131157d7b3712d28255baf71",
  "r-0.6.0/vfs/usr/lib/R/library/graphics/help.js.metadata": "f389834ad81b4db9bb4e8e89c254bb8c886da36b5c458cd661a1a4d5710809f1",
  "r-0.6.0/vfs/usr/lib/R/library/graphics/html.data.gz": "99d1c6a3224b704237d427057549a1a9b863033bbf2e8c086fc6e200553621bb",
  "r-0.6.0/vfs/usr/lib/R/library/graphics/html.js.metadata": "bb82dd2024e800abf3d390c3f21f44e189ebe3df567a0de974e95206f7edef7d",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/afm.data.gz": "bb0d88c8492ba397470152d6d90d82e055092dad73e1e864fe6b2ebf0b2bd52a",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/afm.js.metadata": "3e88061dfecc14c6cd1386be85d4fef59fe1f964312db41903e471ed74e7cf02",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/demo.data.gz": "89433796693b081e65e8ae3214f4b8823c564a2fe8bf0f900956adf55fb16f2c",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/demo.js.metadata": "2a51924eaee18cbe41bfe8f11ae70f083748d97ef5cbbb77bd3c3a133eaad471",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/enc.data.gz": "73fcd21310a54e033f151f6c887001c55d348ff26e2e4d32a0be0ad48c3a4fd7",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/enc.js.metadata": "fd6fb479b499da19fe442318ac147bdda2557a087ff19acda5a220fbe6686617",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/fonts.data.gz": "4dca57d1a4a8b8ab530fa67b019193e6b3457d4066506a67284179f58bb50a72",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/fonts.js.metadata": "a59f1e81fa5a21f6b6fb91b6a51ad9944cff3283d5891c9427a3702573b6d65c",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/help.data.gz": "cd5bb1d9e3da614ecfd34d493b5370c98e3e3e93dd625fac1f753c6c6a67d3a0",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/help.js.metadata": "c639cb7c72cac13497dc29f0147f311a5206c9dc249885b0e2d11daa44e00106",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/html.data.gz": "de1205804774e7d7db07966467a2d0ea66734550583ad4549935d4356cffd9bb",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/html.js.metadata": "3a2b36bad1509df1912e194322e133c7f362ae7cade8c178e9fbfe88da0a0c83",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/libs.data.gz": "558a09f14c830848510b6279c1141802d392fe2d0aaf66eca174faa03dc7bb1d",
  "r-0.6.0/vfs/usr/lib/R/library/grDevices/libs.js.metadata": "f4b2da4dd2f93011eaa259f8dddc23c63dd144fecc8322fab7885341952e2b7b",
  "r-0.6.0/vfs/usr/lib/R/library/grid/doc.data.gz": "c40b85e70ad49170e7aca3041bd518a1f7ce5c5510f5f46b49807a4c4715d869",
  "r-0.6.0/vfs/usr/lib/R/library/grid/doc.js.metadata": "14924ac9389ed973b16d0f3e5cb30e49b6629db3f2f4c8e0ab36908bec1bac0b",
  "r-0.6.0/vfs/usr/lib/R/library/grid/help.data.gz": "3d8a87877c069f47a6ffc590043975e26d26b112addd7bcabdcab576f7a9c74e",
  "r-0.6.0/vfs/usr/lib/R/library/grid/help.js.metadata": "66a56f27efa45f11c3fe20b63215761527a18014531159bc7d1af159d9bf0a87",
  "r-0.6.0/vfs/usr/lib/R/library/grid/html.data.gz": "8ab236a697ca624dd74b1fce1eab0852e8d6fcab4e441ec09fe57e56849b77d1",
  "r-0.6.0/vfs/usr/lib/R/library/grid/html.js.metadata": "3d28487a22ea049d3c6329a9cebb0d310e3d4206647a517cb40ab21bc5662e1d",
  "r-0.6.0/vfs/usr/lib/R/library/methods/help.data.gz": "d727dc6b7422dedf18caf153144c78b6e2966d7a5a42c4c9f6f6cf16a8a0683e",
  "r-0.6.0/vfs/usr/lib/R/library/methods/help.js.metadata": "f8803bd5a9ceffbdf2857cba27d965f380a97801f97b51d300ac39ee239c5056",
  "r-0.6.0/vfs/usr/lib/R/library/methods/html.data.gz": "12cbbb4eb9d878d130a0713e1ad24a4a5a1dbe5b623347a838c4d9d7f334b0bd",
  "r-0.6.0/vfs/usr/lib/R/library/methods/html.js.metadata": "a63e96038c66042226f488d3ac8f54cbea74bda22febf593965e2bede552c73a",
  "r-0.6.0/vfs/usr/lib/R/library/parallel.data.gz": "25256757440bb6dd77b2cbdd5668b85aed5d2b8ebae58d039408f1d8b4fe5b95",
  "r-0.6.0/vfs/usr/lib/R/library/parallel.js.metadata": "82f79a072159d48f4c9d2b984ee7660c7c15327d14534d9e89b3271268b0a768",
  "r-0.6.0/vfs/usr/lib/R/library/splines/help.data.gz": "019301cba92c42cb85448f37a081e09f13684a2d62bc28122b6d2832a8666da5",
  "r-0.6.0/vfs/usr/lib/R/library/splines/help.js.metadata": "6c6e828305347cb9bc7c1cba42a2d4a60509f95f4375919b8d7143b602b4e862",
  "r-0.6.0/vfs/usr/lib/R/library/splines/html.data.gz": "1f35815050129826f06bb9c71377ef98745648e028702ed326d56dee2288c2df",
  "r-0.6.0/vfs/usr/lib/R/library/splines/html.js.metadata": "55921a910bdb3d7cb2d2db24dff9e57ddbe4d5670fc54c3ce0c70da6112d6cef",
  "r-0.6.0/vfs/usr/lib/R/library/stats/demo.data.gz": "761adcd4b49ca859057e1a96774308a5fd3b6f35e00d2dac6d17731ee91f5050",
  "r-0.6.0/vfs/usr/lib/R/library/stats/demo.js.metadata": "7e537450a6855a02f5491cf22f48abed526bb1d4d2fd15d3e34725ab3667db5f",
  "r-0.6.0/vfs/usr/lib/R/library/stats/doc.data.gz": "d24e1da1a4da7cf531f9d963a5fbfb42fab39270ef182283c23d88d666a607cf",
  "r-0.6.0/vfs/usr/lib/R/library/stats/doc.js.metadata": "671b514c960e5f91023a8003a690918ae84ac97a4c3bc123f391e51b582c0c66",
  "r-0.6.0/vfs/usr/lib/R/library/stats/help.data.gz": "8fa48d1e3803dd508e24bde959313a24fa91ebe73f779272c6aca31ed6134a33",
  "r-0.6.0/vfs/usr/lib/R/library/stats/help.js.metadata": "84619108c7ab023343c1e5e95d5979fccf426e43080c7fd90672f44ab3653ea0",
  "r-0.6.0/vfs/usr/lib/R/library/stats/html.data.gz": "4e14ef0067001e22cb25167c7f51cf665ce89f16fe6d80c1c4121075bff5520a",
  "r-0.6.0/vfs/usr/lib/R/library/stats/html.js.metadata": "9ea60d805483f4ebfb197957da1c7c360a00c92d4b33fcc7fda42f9ee626cd7d",
  "r-0.6.0/vfs/usr/lib/R/library/stats4/help.data.gz": "8a18b51cbfe3991f3f33be831bc7a7b2676f62c4a012bff73450afde182b159f",
  "r-0.6.0/vfs/usr/lib/R/library/stats4/help.js.metadata": "a03f6116d3f6703f88f9209864709946362e51cbf328c14d3c9c7e3d39a40d4e",
  "r-0.6.0/vfs/usr/lib/R/library/stats4/html.data.gz": "eab7a939a8d57c5792e98a13b94222d29b43f2fbc4e0b4d449e6fad96f401da5",
  "r-0.6.0/vfs/usr/lib/R/library/stats4/html.js.metadata": "c34ccf9f0de1ad19d6aea15b3f56e6f65c8967bd8c9a9e39461788daa5c1d15e",
  "r-0.6.0/vfs/usr/lib/R/library/tcltk.data.gz": "fd62d4cf44534ca784cbc0ab26e65eb1c6f882269709fced5a1ac459f8550026",
  "r-0.6.0/vfs/usr/lib/R/library/tcltk.js.metadata": "785dc003a43233094a6845f5804fa097fb680ccae0c0aad6fd0784e9582f0ab9",
  "r-0.6.0/vfs/usr/lib/R/library/tools/help.data.gz": "4ad0e607507c22a91860857865192a7b560270168f3be8c75d9394c5689364d8",
  "r-0.6.0/vfs/usr/lib/R/library/tools/help.js.metadata": "761f3e2cd8ecc194410a039da7fa7565a68b17c8b271306e927c0f8b4d0eef27",
  "r-0.6.0/vfs/usr/lib/R/library/tools/html.data.gz": "13242d7e18ab7412609925428c651e07615146a78137e1bc7f117d1add62e47f",
  "r-0.6.0/vfs/usr/lib/R/library/tools/html.js.metadata": "d93471df33f8c83582f3c217fdaad9c0947996bc87c19e2261828e01bcb668c3",
  "r-0.6.0/vfs/usr/lib/R/library/tools/misc.data.gz": "7042f04844026fbc281f4789abf8ac5bf0751d1ce70bb602a8db8d60f2ac68cf",
  "r-0.6.0/vfs/usr/lib/R/library/tools/misc.js.metadata": "5c6bd36201d2f620052f3ba437224496ea98919a8a05dcee6b44aa99547eb5a6",
  "r-0.6.0/vfs/usr/lib/R/library/translations/DESCRIPTION": "ba7da3ac60466f5f466c4f706f50bcafbb924f94b0888d333bb410451b41afd2",
  "r-0.6.0/vfs/usr/lib/R/library/translations.data.gz": "c8cac5071b8691cb1c960389b370b5007c5b8df752d98a5860bce505c234b9c2",
  "r-0.6.0/vfs/usr/lib/R/library/translations.js.metadata": "f62b1fa37f7cdff9aa0c9b7046366254411b7df6bb35d2017cbb531fd6ee3d4a",
  "r-0.6.0/vfs/usr/lib/R/library/utils/doc.data.gz": "4018e722537fa83c70d5f031d4aa391ed68dc00b63a9888aef565899c789caf9",
  "r-0.6.0/vfs/usr/lib/R/library/utils/doc.js.metadata": "189fd98b3cda5d4a11c7da6780649ddecce9a5fd5b9d472a075f49909a6956c3",
  "r-0.6.0/vfs/usr/lib/R/library/utils/help.data.gz": "be06c8a1d69d4b0b82b09afc24ade14fe0afd68053c19f87af1f6d17d9842cbf",
  "r-0.6.0/vfs/usr/lib/R/library/utils/help.js.metadata": "7bbdaa8dd24135fa73ec05ef1120e94f50bca25fcef31244a3ba3d51dd0c4478",
  "r-0.6.0/vfs/usr/lib/R/library/utils/html.data.gz": "33f6fe57dad92319af190f3ea06ee79104e850c86043cc45c11c7513de9cc066",
  "r-0.6.0/vfs/usr/lib/R/library/utils/html.js.metadata": "9237b38d0bb9cd04c6f305f9b69b7d06b2dcaf982050e3d3e374e6cdfe0706a1",
  "r-0.6.0/vfs/usr/lib/R/library/utils/misc.data.gz": "33ddc6d1a7b594c7d0824dc12aa15cfce859b66b9d7134c228ee349b48027b56",
  "r-0.6.0/vfs/usr/lib/R/library/utils/misc.js.metadata": "7e248a6c0ce276772fe22eb83d49128393be9e674e322ab0ce57905e83e6709b",
  "r-0.6.0/vfs/usr/lib/R/library/webr/help.data.gz": "13f814b4ca4b8ad4ae07f43a5e09ed90274233d8758a3c5ec0e6dac3ba56799c",
  "r-0.6.0/vfs/usr/lib/R/library/webr/help.js.metadata": "bbec147dbb13908d360940507e158e7507cda52f169f365821dcdc3414513794",
  "r-0.6.0/vfs/usr/lib/R/library/webr/html.data.gz": "e16b557a8417ec2bfb11c3a03ab8b28638464217877ad6bdd26f45263a14cb79",
  "r-0.6.0/vfs/usr/lib/R/library/webr/html.js.metadata": "820fc44428d2f719881725341ba13650436e989c53191e2d6da1f2493f7ea131",
  "r-0.6.0/vfs/usr/lib/R/share.data.gz": "79258e504395be06aefa3d9ed482bcd9c26efb27791a243f851ead183ac28d41",
  "r-0.6.0/vfs/usr/lib/R/share.js.metadata": "3ccaab3b787ae8e377bb56fad19764772e6f1ddf90d47f10fbaef58921c7e9e2",
  "r-0.6.0/vfs/usr/share/fonts/NotoSans-Bold.ttf": "87cb2d84472a7d66da659ee47b6cdb9552326e8c128245231f191b6ac72529d9",
  "r-0.6.0/vfs/usr/share/fonts/NotoSans-BoldItalic.ttf": "3d367743f371f28671d2764e911a53d7c20ec9b6aa8791d059e7090389fc52a5",
  "r-0.6.0/vfs/usr/share/fonts/NotoSans-Italic.ttf": "678288f868807d4d64a6f3b51466871d117d915780381ce9d0ed4b3bcbd06d37",
  "r-0.6.0/vfs/usr/share/fonts/NotoSans-Regular.ttf": "f3961a9cde016d41a4879aecda1474d3a36d6bf54fa0e4643de029cc2248b0e8",
  "r-0.6.0/vfs/usr/share/fonts/NotoSansMono-Bold.ttf": "1100772b2f79c102402a1011df5e2226517d0f40ac553a25fb12fdbad8c11b85",
  "r-0.6.0/vfs/usr/share/fonts/NotoSansMono-Regular.ttf": "87f8ce0522a6c99b743ee5fc75b4073cfdd575639119672828b7b9944b65b4f4",
  "r-0.6.0/vfs/usr/share/fonts/NotoSerif-Bold.ttf": "24ad531e6b05ddad8c3d89572d2c93eb86a6b74e652ce7ee3c3e171de68e84c3",
  "r-0.6.0/vfs/usr/share/fonts/NotoSerif-BoldItalic.ttf": "1bc4f86502eaa368718f6192bee022ea9a703d5af1c18b7d291212657b63074a",
  "r-0.6.0/vfs/usr/share/fonts/NotoSerif-Italic.ttf": "c4b3c971741ecdb40f5a443bce754e8fe91efe761b6ea10c92be7c3597cdadc4",
  "r-0.6.0/vfs/usr/share/fonts/NotoSerif-Regular.ttf": "a15cfbbc1539d707115111d672d590a3d70d4f74b4c0a315956da20ae19a14e1",
  "r-0.6.0/vfs/usr/share/gdal.data.gz": "8adcaf12f15dabb964cb3363defa02bdc9e730a17b10460946944885bcf699af",
  "r-0.6.0/vfs/usr/share/gdal.js.metadata": "de403ded38013ab57931a862d14bcdc33b09997c70de1587ec6719f94360ab25",
  "r-0.6.0/vfs/usr/share/proj.data.gz": "14e3893991c408324d43605abbe6c4cae18607fe27655e78654bec4565799e13",
  "r-0.6.0/vfs/usr/share/proj.js.metadata": "adc4c33a8c963b5059402a2132c59811016cc9c48286b6bd43e68b347a5f4c0c",
  "r-0.6.0/vfs/usr/share/udunits.data.gz": "fc1de0c9cb5c827fef22ed148ffc28eab70a99d3cc9aa9990e37aaf38e5c1757",
  "r-0.6.0/vfs/usr/share/udunits.js.metadata": "9f8ac349f1d68c23e4d2a4790e328ab3ecc38cd84ef993592170b7d19ef1b6a6",
  "r-0.6.0/vfs/var/cache/fontconfig/3830d5c3ddfd5cd38a049b759396e72e-le32d8.cache-9": "48cd35d8c3d7a4456f05bbf3c10bac83de082d354b2ec02c8a80e325ac3f0839",
  "r-0.6.0/vfs/var/cache/fontconfig/CACHEDIR.TAG": "05e7633fb31bf1f6f8d89020c16b9f24587fdf7638e951c9745b192f5fc3b682",
  "r-0.6.0/webr-worker.js": "c64282f5e15b51ef473e26548203313f868208c8988b2c7bdfc22c5730de418b",
  "r-0.6.0/webr.mjs": "412294879bb75806595891af80c52138b585d8cca840d71ca2c1db9921ddaddf",
  "perl-0.09-beta/emperl.data.gz": "22a01b26b41b515fd9be927e639dafa4846529c6e25fda2d74663a9b4f34ba2c",
  "perl-0.09-beta/emperl.js": "b60e3c04874c6ef5278001257b4c8a9f4c7e69ca3d6b268d9639723234844784",
  "perl-0.09-beta/emperl.wasm.gz": "1375fdda3204cbcb9f21d182a0706bf8bac7acc1267366e87bccf9ac29310ca0",
  "perl-0.09-beta/LICENSE_artistic.txt": "435a788b2de9aaae9c640e7c0ab7b317b41323522e8641bcda000607892abf1f",
  "perl-0.09-beta/LICENSE_gpl.txt": "0166b8b8e96a6b153da26ece157ebbd9ffad5423670f611fae80fefacb6da7f5",
  "prolog-0.3.4/charsio.js": "fbceeb8c8db20998f20a0652aeb6a0dab7fd2b5762f94ba48525d8bf03f7fd7a",
  "prolog-0.3.4/core.js": "696c4117abffb1d11ac56f17727ee5790785ece21e8da66573449b016d8016a5",
  "prolog-0.3.4/format.js": "295438443d84a6c114e4dd33f034286d89989c1bda0d4180084a358a346d445b",
  "prolog-0.3.4/LICENSE": "4842ce0dcf4db9c72786d31b4452e589d76a9182a6214fb71e3a4f6841053cb0",
  "prolog-0.3.4/lists.js": "6268ac8c67b2f5c20134a8b6717e63db80aef17ba32e851107cbc8e5eb8adf42",
  "prolog-0.3.4/random.js": "8ea51f2926d3c65ce998d803aca4687a71c25bb3cd3b2d5ab19c4e4c2b0403f0",
  "prolog-0.3.4/statistics.js": "ca684439997ada4b68f25d0b0eb726934b10c92e4243d77d703fcfaeb11f3291",
  "scheme-0.8.3/biwascheme.mjs": "e34e2f7dcdb2e128d7457a2481c009bdb17d5d732af7de54fdc6cdf6b9b6f16b",
  "scheme-0.8.3/LICENSE": "e3dda836c385fbfd1353a112eb853d04dbd812aceb1e56064ec785a2108edca6",
  "lisp-0.9.0-alpha.0/COPYING": "8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903",
  "lisp-0.9.0-alpha.0/jscl.js": "46cd71f39cea4257c56dc5c9ae6fa990d2e0a5e9ee98f42f743261b6f3b3dd66",
  "clojure-0.8.33/LICENSE": "cc07bd2bd6ba843a9a2865ed891d5a3b5835a64bab6fa90945403ee53965d46f",
  "clojure-0.8.33/scittle.js": "e04a33ff90947057772f42e683314e9c9f8671ebb922398208b4ad1c76991373",
  "c-648c4a8/clang.gz": "4b454f6b421ae8d28d14d69c1957aaf8516049c02d1f93f29193af84502c8778",
  "c-648c4a8/LICENSE": "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
  "c-648c4a8/LICENSE.llvm": "ebcd9bbf783a73d05c53ba4d586b8d5813dcdf3bbec50265860ccc885e606f47",
  "c-648c4a8/lld.gz": "e1da2a0166cf6fe4ed8b18fb46de565d07dd7f252176ecf1948bbca3eef83340",
  "c-648c4a8/memfs": "2c72ee42bd9430029dda8c6bafc9f37143f6fe88d5f1ea950a70259ab748bcfe",
  "c-648c4a8/shared.js": "57a5c60fc73c9b886116daaf1f8dbe9a4dcb5f087d7bdc2ea1df232e4ebcb0f5",
  "c-648c4a8/sysroot.tar.gz": "9ba7e60b92b824c45f9b3a983dfa2f4d4feed627f276c6369d7518c15f133cf4",
  "wat-1.0.39/LICENSE": "1d2c1da880eb3805f6033e90d80205a8e44e826c5747ecf23853f4a33e909850",
  "wat-1.0.39/wabt.js": "cecf06ab5c65c3b7c05bafe601bbba61a45e4939889c5c51351e8817ac06f48d",
  "forth-0.20.1/LICENSE.txt": "5e17ab08946a248b3ca46dcb1a3bac9cf209495946c9933b68dd4a5d0155ad11",
  "forth-0.20.1/waforth.js": "cd2c53366c653a176f82d596d8414acf1954c1bb40826e4f7f0c58e094ca5774",
  "basic-1.0.2/LICENSE": "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
  "basic-1.0.2/wwwbasic.js": "bfd588a19caa25dc1b4d9ca77285bd5eb5d479c6503f87b6cb390029bbd9d686",
  "jslibs-2026.09/chart.js.mjs": "552b47e59ebeb85350c3ab23f06759db65b46bca451fa9d41ab7f578bc603690",
  "jslibs-2026.09/d3.mjs": "72c2f21b1a2358bba11d06b71c90cc5a78c55c1d36092c126c3fb95bd9701211",
  "jslibs-2026.09/date-fns.mjs": "76c159de6bc698123c655be1f5a916a1d6c8fff839e75b83cf1afc0b3499ed5d",
  "jslibs-2026.09/libs.json": "a1864d04f72ee33cbfb338bc78117208eaa8cb830feb82af68591ea588b51273",
  "jslibs-2026.09/LICENSE.chart.js": "41a84aa2caba645f966a18d9c2056b73e6d3a81d80bc0046bc0011a2634d4cce",
  "jslibs-2026.09/LICENSE.d3": "3e6849627f74ff73c257a3ae1efb574015d94fc1035c05ec3c15805165efcbc4",
  "jslibs-2026.09/LICENSE.date-fns": "8d3951c38967b964b1fe259bfd200c2647cc04c858b55a4414e3122a60f1ef4b",
  "jslibs-2026.09/LICENSE.lodash": "f71e8ed126b46346494aad5486874cd8f0aafe95092ed67d2e3cb6110f939abc",
  "jslibs-2026.09/LICENSE.p5": "eb2f25f8f165d5f20682c1ce7e99ce69144ecfd80fbed8c17dfd327ecd8b6cb6",
  "jslibs-2026.09/LICENSE.three": "8b378ebe60e2fe500158cb0ac71cb5e8b7d92953c2abcc63a0eb90499653b5bc",
  "jslibs-2026.09/lodash.mjs": "1bf3a476f638302123a7c2d7e968e1b23b4e45a2d14799cca20836b35a84100e",
  "jslibs-2026.09/p5.js": "87adc350e8ec0e9bced22d4f03c181bdd208dc997d3956ab3ec2e90537643c9a",
  "jslibs-2026.09/p5.mjs": "78062f4b654ec2d7eab8391cb9f960720e90a379789974f27b6fc4aed94fae21",
  "jslibs-2026.09/three.mjs": "885a4362aa28636896a70fd5391909a9a7a37bc2f27fb23e6d8c688af2a1c9fd",
};

const sha256 = buf => createHash("sha256").update(buf).digest("hex");
const fileHash = p => sha256(readFileSync(p));
const mb = n => (n / 1048576).toFixed(1) + " MB";

function walk(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { out.push(...walk(p, base)); } else { out.push(relative(base, p)); }
  }
  return out;
}

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 0) { return; }
  process.stdout.write(`    fetching ${url}\n`);
  const res = await fetch(url);
  if (!res.ok) { throw new Error(`${res.status} for ${url}`); }
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

function extract(archive, into) {
  mkdirSync(into, { recursive: true });
  if (/\.tgz$|\.tar\.gz$/.test(archive)) { execFileSync("tar", ["xzf", archive, "-C", into]); }
  else if (/\.zip$/.test(archive)) { execFileSync("unzip", ["-o", "-q", archive, "-d", into]); }
  else { copyFileSync(archive, join(into, basename(archive))); }
}

async function fetchAll() {
  mkdirSync(WORK, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  const seen = {};
  const manifestPath = join(OUT, "manifest.json");
  const manifest = { generated: new Date().toISOString(), limit: LIMIT, runtimes: {} };
  if (ONLY && existsSync(manifestPath)) {
    manifest.runtimes = JSON.parse(readFileSync(manifestPath, "utf8")).runtimes || {};
  }
  const todo = ONLY ? RUNTIMES.filter(rt => ONLY.includes(rt.id)) : RUNTIMES;
  if (ONLY && todo.length !== ONLY.length) { throw new Error(`--only: unknown id in ${ONLY.join(",")}`); }

  for (const rt of todo) {
    const dirName = `${rt.id}-${rt.version}`;
    const dir = join(OUT, dirName);
    const src = join(WORK, dirName);
    console.log(`==> ${rt.id} ${rt.version}`);
    rmSync(src, { recursive: true, force: true });
    mkdirSync(src, { recursive: true });

    for (const s of rt.sources) {
      const name = s.name || basename(new URL(s.url).pathname);
      const saved = join(WORK, `${rt.id}-${rt.version}-${name}`);
      await download(s.url, saved);
      const got = fileHash(saved);
      const want = SOURCE_SHA[s.url];
      if (want && got !== want) {
        throw new Error(`${rt.id}: ${s.url}\n    expected ${want}\n    got      ${got}\n    Delete ${saved} and rerun if the download was cut short.`);
      }
      if (!want) { seen[s.url] = got; }
      if (s.name) { copyFileSync(saved, join(src, s.name)); }
      else if (!rt.after || rt.files.length) { extract(saved, src); }
    }

    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const [from, to] of rt.files) {
      const f = join(src, from);
      if (!existsSync(f)) { throw new Error(`${rt.id}: ${from} is not in the archive`); }
      if (statSync(f).isDirectory()) { cpSync(f, join(dir, to), { recursive: true }); }
      else { copyFileSync(f, join(dir, to)); }
    }
    if (rt.after) { await rt.after(dir, src); }

    const files = {};
    let total = 0;
    for (const rel of walk(dir)) {
      let p = join(dir, rel), name = rel;
      let size = statSync(p).size;
      /* Over the limit it has to be gzipped. Under it, a runtime whose bytes
         the page hands over itself is gzipped anyway: Pages compresses text
         on the way out but not a 19 MB linker, and a third of the download
         is worth the DecompressionStream. Only files the page fetches by
         hand can go on the list; a runtime that fetches its own files by
         name would not find them. */
      if (size > LIMIT || (rt.gzip || []).includes(rel)) {
        const gz = gzipSync(readFileSync(p), { level: 9 });
        writeFileSync(p + ".gz", gz);
        rmSync(p);
        console.log(`    ${rel}: ${mb(size)}${size > LIMIT ? " is over the Pages limit" : ""}, shipping ${mb(gz.length)} gzipped`);
        p += ".gz"; name += ".gz"; size = gz.length;
      }
      const key = `${dirName}/${name}`;
      const h = fileHash(p);
      if (HASHES[key] && HASHES[key] !== h) { throw new Error(`${key}: hash changed\n    pinned ${HASHES[key]}\n    got    ${h}`); }
      if (!HASHES[key]) { seen[key] = h; }
      files[name] = { size, sha256: h };
      total += size;
    }
    manifest.runtimes[rt.id] = { version: rt.version, dir: dirName, bytes: total, files };
    console.log(`    ${Object.keys(files).length} files, ${mb(total)}`);
  }

  /* anything in runtimes/ that this table did not write is an old version */
  for (const d of ONLY ? [] : readdirSync(OUT)) {
    if (d === "manifest.json") { continue; }
    if (!RUNTIMES.some(rt => `${rt.id}-${rt.version}` === d)) {
      console.log(`==> removing runtimes/${d}, no longer pinned`);
      rmSync(join(OUT, d), { recursive: true, force: true });
    }
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));

  const unpinned = Object.keys(seen);
  if (unpinned.length) {
    console.log(`\n${unpinned.length} hashes are not pinned yet. Run with --hashes and paste the table in.`);
  }
  return manifest;
}

/* --check: is runtimes/ exactly what the table says? No network. Used by
   deploy.sh, so a missing or altered runtime stops the deploy. */
function check() {
  let bad = 0, n = 0, total = 0;
  for (const rt of RUNTIMES) {
    const dirName = `${rt.id}-${rt.version}`;
    const keys = Object.keys(HASHES).filter(k => k.startsWith(dirName + "/"));
    if (!keys.length) { console.log(`    ${rt.id}: nothing pinned for it, run --hashes`); bad++; continue; }
    for (const k of keys) {
      const p = join(OUT, k);
      n++;
      if (!existsSync(p)) { console.log(`    MISSING runtimes/${k}`); bad++; continue; }
      total += statSync(p).size;
      if (fileHash(p) !== HASHES[k]) { console.log(`    CHANGED runtimes/${k}`); bad++; }
    }
  }
  console.log(`    ${RUNTIMES.length} runtimes, ${n} files, ${mb(total)}, ${bad ? bad + " problems" : "all match"}`);
  return bad === 0;
}

/* Two tables, in the shape they are pasted in above. */
function printHashes() {
  const src = [], out = [];
  for (const rt of RUNTIMES) {
    for (const s of rt.sources) {
      const name = s.name || basename(new URL(s.url).pathname);
      const saved = join(WORK, `${rt.id}-${rt.version}-${name}`);
      if (existsSync(saved)) { src.push(`  "${s.url}": "${fileHash(saved)}",`); }
    }
    const dir = join(OUT, `${rt.id}-${rt.version}`);
    if (!existsSync(dir)) { continue; }
    for (const rel of walk(dir)) {
      out.push(`  "${rt.id}-${rt.version}/${rel}": "${fileHash(join(dir, rel))}",`);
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
