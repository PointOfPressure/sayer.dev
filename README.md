# sayer.dev

The source of [sayer.dev](https://sayer.dev): the 3D front page, and more than 200 free tools and games. Plain HTML, CSS and JavaScript, put together by one Node script. No frameworks, no accounts, no ads.

## What's in here

| Path | What it is |
| --- | --- |
| `landing` | The front page: a three.js scene, its models and how they were made |
| `src/games`, `src/tools` | One HTML file for each page |
| `src/pages`, `src/templates` | The other pages, and the shell every page is put into |
| `src/data` | The list of pages and the data behind some of them |
| `src/standalone` | Pages that don't use the shell |
| `assets` | Shared scripts, styles and icons |
| `functions` | The small server parts (Cloudflare Pages Functions) |
| `tools` | Scripts that fetch, check and deploy |

## Build it

You need Node 22 or newer.

```
node tools/get-assets.mjs    # libraries, fonts, pictures and models, about 300 MB
node build.mjs dist          # the site, in dist/
```

To change the front page:

```
cd landing
npm install
python3 build.py             # writes src/standalone/home
```

## What isn't in here

`tools/get-assets.mjs` downloads other people's libraries and the larger files from the live site, and checks each one against `assets-manifest.json`.

A few pages run big things that have their own scripts: `tools/fetch-runtimes.mjs` (languages for the code runner), `tools/fetch-os.mjs` and `tools/fetch-dos.mjs` (old systems and games), `tools/fetch-cores.mjs` (emulators), `tools/fetch-windows.mjs` and `tools/fetch-llm.mjs` (models that run in the browser). The typing test is [Monkeytype](https://github.com/monkeytypegame/monkeytype) with the changes in `src/standalone/monkeytype`.

The music and recordings are not included, because they are not mine to share.

## Licence

My own code is under the [GNU GPL, version 3](LICENSE). You can use it, change it and share it. If you share a changed version, share its source under the same licence.

Libraries, fonts, pictures and data made by other people keep their own licences: see [NOTICE.md](NOTICE.md). Names and logos belong to their owners.
