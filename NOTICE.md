# Third-party code

Everything in this repository is written by hand except what is listed here.
The list is short on purpose, and it is meant to stay that way.

Borrowed *methods*, as opposed to borrowed code, are listed at the bottom.
Nobody is obliged to credit an algorithm, but pretending to have invented one
is a different thing.

## nerdamer

- **Where:** `assets/js/vendor/nerdamer.all.min.js`, vendored unmodified
- **Version:** 1.1.13
- **Licence:** MIT, Copyright (c) 2015 Martin Donk
- **Full text:** `assets/js/vendor/nerdamer.LICENSE.txt`
- **Upstream:** https://github.com/jiggzson/nerdamer
- **Used by:** `src/tools/graphing-calculator.html`, for symbolic integration,
  exact roots and factorisation

Why it is here: the graphing calculator does its own differentiation, root
finding and numeric integration, all of which are tractable to write. Handing
back an antiderivative is not, and a computer algebra system that does it
properly is a project of its own rather than a feature of a tool page.

It is fetched when the visitor presses "Work it out", never on page load, so
the page still weighs what it did before. That matters: at 426 kB it is larger
than the rest of the site put together.

Chosen over Algebrite (also MIT) on a benchmark of twenty antiderivatives,
each checked by the fundamental theorem against an independent numeric
integral rather than by comparing strings: nerdamer solved 19, Algebrite 18,
and nerdamer also does `solve`, `factor` and `simplify`.

One caveat worth recording. `nerdamer.solve` returns rational approximations
dressed up as exact answers, giving 138907099/80198051 for the square root of
three. `nerdamer.solveEquations` is the correct entry point and returns
`sqrt(3)`. Anything periodic still comes back as fraction soup, so results
that do not look genuinely exact are rejected rather than shown.

# Borrowed methods

No code from these, and nothing to install. They are here because the ideas
are not mine and saying so costs nothing.

## Perturbation theory for the Mandelbrot set

- **Where:** `assets/js/fractal/engine.js`
- **Whose:** K. I. Martin, "Superfractalthing Maths", 2013
- **What it is:** iterate one point at high precision, then compute every pixel
  as a small offset from that reference in ordinary single precision. It is
  what makes a deep zoom cost the same as a shallow one.

## Rebasing

- **Where:** `assets/js/fractal/engine.js`, four lines inside the fragment shader
- **Whose:** Zhuoran, on fractalforums.org in 2021, written up by Claude
  Heiland-Allen at https://mathr.co.uk/blog/2022-02-21_deep_zoom_theory_and_practice_again.html
- **What it is:** perturbation goes wrong where a pixel's path strays far from
  the reference, and the old fix was to detect those pixels and re-render them
  against a second reference. Rebasing avoids them instead: when a pixel passes
  nearer the origin than its own offset does, restart the reference index,
  because the offset from Z(0) = 0 is the pixel itself. One reference orbit,
  no glitch detection.

Both are published and freely described, and there are existing versions,
including in the browser: Heiland-Allen's own Fraktaler 3
(https://fraktaler.mathr.co.uk/) is a C++ program that also compiles to
WebAssembly, and with BLA and arbitrary precision it goes far deeper than this
does. What none of them are is an embeddable backend. They are whole
applications carrying their own interface, so there was nothing to call; the
code here is written from scratch against the descriptions.

Corrected 2026-08-16. The first version of this file said every implementation
was a desktop program, which was not true and was not checked hard enough
before it was published.

## Double-double arithmetic

- **Where:** `assets/js/fractal/dd.js`
- **Whose:** Dekker (1971) and Knuth, by way of Hida, Li and Bailey's QD library
- **What it is:** the error-free transformations that let a pair of doubles act
  as one 32-digit number. Standard textbook algorithms, written out here rather
  than pulled in, because the whole set needed is about a hundred lines.


# Libraries

Fetched by `tools/get-assets.mjs` into `assets/js/vendor`, each in its own folder with its own licence. The GPL in LICENSE covers my own code, not these.

| Library | Licence | Licence file in its folder |
| --- | --- | --- |
| age | BSD | `LICENSE`, `LICENSE-bundled` |
| ajv | MIT | `LICENSE`, `LICENSE-ajv-formats` |
| apple-cursor | see its file | `NOTICE.txt`, `LICENSE` |
| astronomy | MIT | `LICENSE.txt` |
| bg-removal | MIT | `LICENSE.ndarray.txt`, `LICENSE.zod.txt`, `LICENSE.onnxruntime.txt` |
| blurhash | MIT | `LICENSE.md` |
| brotli | Apache-2.0 | `LICENSE`, `LICENSE-brotli` |
| capstone | BSD-3-Clause and MIT | `LICENSE`, `LICENSE-capstone.txt` |
| colorjs | MIT | `LICENSE` |
| compromise | MIT | `LICENSE`, `LICENSE-compromise-dates` |
| cron | MIT | `LICENSES.txt` |
| cubing | MPL-2.0 | `LICENSES.txt` |
| culori | MIT | `LICENSE` |
| d3-delaunay | ISC | `LICENSE` |
| date-holidays | ISC | `LICENSE`, `LICENSE-bundled` |
| delaunator | ISC | `LICENSE`, `LICENSE.robust-predicates` |
| duckdb | MIT | `LICENSE`, `LICENSE-apache-arrow.txt` |
| elk | EPL-2.0 | `LICENSE.md` |
| emojibase | MIT | `LICENSE` |
| exifr | MIT | `LICENSE` |
| fairy | GPL | `Copying.txt` |
| fflate | MIT | `LICENSE` |
| fftjs | MIT | `LICENSE` |
| file-type | BSD | `LICENSES.txt` |
| fili | MIT | `LICENSE.md` |
| franc | MIT | `LICENSE` |
| geo | BSD | `LICENSE-togeojson`, `LICENSE-turf` |
| gifenc | see its file | `NOTICE.txt`, `LICENSE.md` |
| gifuct | MIT | `LICENSE`, `LICENSE.js-binary-schema-parser` |
| glpk | GPL | `LICENSE` |
| gltf-transform | see its file | `NOTICE.txt`, `LICENSE.md` |
| go-board | MIT | `LICENSE` |
| graphviz | Apache-2.0 | `LICENSE`, `LICENSE-graphviz` |
| harfbuzz | MIT | `LICENSE` |
| harper | Apache-2.0 | `LICENSE` |
| highs | MIT | `LICENSE` |
| ical | MPL-2.0 | `LICENSE` |
| inkjs | MIT | `LICENSE.md` |
| jsbarcode | MIT | `LICENSE.txt` |
| jsdiff | BSD | `LICENSE.txt` |
| jsfxr | Unlicense | `UNLICENSE` |
| jslpsolver | Unlicense | `LICENSE` |
| jsquash | Apache-2.0 | `avif/LICENSE`, `oxipng/LICENSE.codec.md`, `oxipng/LICENSE` |
| katex | MIT | `LICENSE` |
| keystone | GPL | `LICENSE` |
| kokoro | GPL | `COPYING-espeak-ng.txt`, `LICENSE`, `LICENSE-phonemizer` |
| leaflet | BSD | `LICENSE` |
| magika | Apache-2.0 | `LICENSE` |
| markdown-it | BSD | `LICENSES.txt` |
| mediabunny | MPL-2.0 | `LICENSE` |
| meshoptimizer | MIT | `LICENSE.md` |
| meyda | MIT | `LICENSE` |
| n2t | MIT | `LICENSE`, `NOTICE` |
| openpgp | LGPL-3.0 | `LICENSE` |
| opentype | MIT | `LICENSE` |
| otpauth | MIT | `LICENSE`, `LICENSE-noble-hashes` |
| papaparse | MIT | `LICENSE.txt` |
| pathfinding | MIT | `LICENSE`, `LICENSE-heap` |
| pdf-lib | MIT | `LICENSE.md` |
| pdfjs | Apache-2.0 | `LICENSE`, `iccs/LICENSE`, `cmaps/LICENSE` |
| perfect-freehand | MIT | `LICENSE` |
| pglite | Apache-2.0 | `LICENSE` |
| photon | Apache-2.0 | `LICENSE.md` |
| pica | MIT | `LICENSE.txt` |
| pitchy | MIT | `LICENSE-fft.js`, `LICENSE` |
| pixelmatch | ISC | `LICENSE` |
| poisson-disk-sampling | MIT | `LICENSE` |
| pokersolver | MIT | `LICENSE.md` |
| prettier | MIT | `LICENSE` |
| proj4 | MIT | `LICENSE.md`, `LICENSE-bundled`, `ostn15/LICENCE` |
| qrcodegen | MIT | in the files |
| rapier | Apache-2.0 | `LICENSE` |
| rdkit | BSD | `LICENSE.txt` |
| resvg | MPL-2.0 | `LICENSE` |
| rot | BSD | `LICENSE.txt` |
| rough | MIT | `LICENSE` |
| rrule | BSD | `LICENCE`, `LICENSE-tslib` |
| ruff | MIT | `LICENSE` |
| satellite | MIT | `LICENSE.md` |
| shamir | Apache-2.0 | `LICENSE` |
| sqlite | Apache-2.0 | `LICENSE.txt` |
| stellarium | AGPL-3.0 | `LICENSE-AGPL-3.0.txt` |
| stockfish | GPL | `COPYING.txt` |
| svgo | MIT | `LICENSE` |
| svgpath | see its file | `NOTICE.txt`, `LICENSE.txt` |
| temporal | MIT | `LICENSE` |
| tesseract | Apache-2.0 | `LICENSE.md`, `core/LICENSE` |
| three | MIT | `LICENSE` |
| thumbhash | MIT | `LICENSE.md` |
| tonal | MIT | `LICENSE` |
| transformers | MIT | `LICENSE-onnxruntime`, `LICENSE` |
| trystero | MIT | `LICENSE` |
| ts-fsrs | MIT | `LICENSE.txt` |
| utif | MIT | `LICENSE.pako`, `LICENSE` |
| wavefunctioncollapse | MIT | `LICENSE` |
| woff2 | MIT | `LICENSE` |
| x509 | MIT | `LICENSE`, `LICENSE-bundled` |
| xterm | MIT | `LICENSE.txt` |
| zipjs | BSD | `LICENSE` |
| zstd | BSD | `LICENSE-zstd`, `LICENSE` |
| zxing | MIT | `LICENSE` |

# Pictures, fonts and data

- **The front page:** chess pieces from the Staunty set by sadsnake1, CC BY-NC-SA 4.0. The Tint island uses block textures from Pixel Perfection Legacy by Nova_Wostra, continuing XSSheep's Pixel Perfection, some changed for Tint, CC BY-SA 4.0. The font is Inter, OFL-1.1, and Sora in the Sunset panel, OFL-1.1. The handwriting on the Workings sheet is set in Caveat, OFL-1.1. The Web Horizon screenshots are MIT: the Pixel Dusk shader pack, from horizon-rust/horizon-mods, and Create for Horizon by Javadef, with textures from Create by the Create Team.
- **The night sky:** from Stellarium, see `assets/js/vendor/stellarium` and `assets/sky`.
- **Star list:** the HYG database, see `assets/data/hyg-LICENSE.md`.
- **Fonts in Type Lab:** see `assets/fonts/type-lab/LICENCES.txt`.
- **Sound effects:** see the licence files in `assets/sfx`.
- **Doom:** `assets/doom` is doomgeneric by ozkl, from id Software's Doom source, GPL-2.0, built by `tools/build-doom.sh`. The game data is not in here.
- **Typing test:** Monkeytype by Miodec and contributors, GPL-3.0, with my changes in `src/standalone/monkeytype/sayer.patch`.
- **Discord's icons** used by Action Mock are Discord's own (`assets/data/discord-icons.NOTICE.txt`), fetched and not licensed here. Message Mock draws other companies' apps; their designs belong to them.
- **Logos and product names** are trademarks of their owners and are only used to refer to them.
