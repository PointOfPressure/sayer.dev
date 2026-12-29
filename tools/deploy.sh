#!/usr/bin/env bash
# Build and deploy the site, without destroying the media on the way.
#
# The trap this exists to close: build.mjs starts by deleting its output
# directory. Pointed at dist/ it takes 9.2 GB of audio with it, and that audio
# is not in git. So the build goes to a scratch directory and is layered on top
# of dist/ instead, and the media is counted before anything is uploaded.
#
#   tools/deploy.sh            build, check, deploy
#   tools/deploy.sh --dry      build and check, stop before uploading
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT=$(pwd)
STAGE=.ogbuild
DRY=${1:-}

# what the media should look like. If a build ever leaves dist/ short of these,
# something has gone wrong and uploading would publish the damage.
MIN_ASMR_PARTS=${MIN_ASMR_PARTS:-1100}
MIN_BREAKCORE=${MIN_BREAKCORE:-20}
# The house mix is 8 MiB parts of about 100 MB of opus, which is thirteen of
# them at two hours eighteen. It is published by ~/Music/personal-mix/publish.py
# and by nothing else, so this is the check that stops /personal/ going live as
# a page with a player and no audio behind it. Ten rather than thirteen because
# the cut moves: it was 2h35 this morning and is 2h18 now, and a floor that
# fails on a shorter mix is a floor that gets raised by hand every time.
MIN_PERSONAL=${MIN_PERSONAL:-10}

echo "==> building to $STAGE"
rm -rf "$STAGE"
node build.mjs "$STAGE"

echo "==> layering onto dist/ (add and overwrite, never delete)"
cp -a "$STAGE"/. dist/

# Layering never deletes, so a page that stops being built stays in dist/ and
# stays live for good. Worse, Pages serves a real file in preference to a
# _redirects rule, so a redirect written for a retired page would never fire.
# Anything with an index.html that the fresh build did not produce goes, except
# the trees build.mjs has never owned.
echo "==> pruning retired pages"
# projects/ is no longer in here: build.mjs writes /projects/ and one page per
# project now, so the prune can see them, and a project that stops being
# featured stops being served instead of staying live for good. The fetched
# code beside those pages is mirrored below and never carries an index.html.
# whole apps built from other people's source, mirrored as trees below
APPS="monkeytype home"
KEEP="asmr breakcore personal msgmock $APPS runtimes music dos os brinetest dusttest orreytest ostest sayertest windowstest"
# maxdepth 3, not 2: a project's page is /projects/<name>/, two levels down,
# and at maxdepth 2 the prune could not see one. It never had to before,
# because projects/ was in the list above and skipped whole. KEEP is matched
# against the first segment of the path, so a whole tree is still protected by
# its own name.
while read -r dir; do
  case " $KEEP " in *" ${dir%%/*} "*) continue;; esac
  [ -d "$STAGE/$dir" ] && continue
  echo "    removing dist/$dir (no longer built)"
  rm -rf "${ROOT:?}/dist/${dir:?}"
done < <(find dist -mindepth 1 -maxdepth 3 -name index.html -printf '%h\n' | sed 's|^dist/||' | grep -v '^dist$' | sort -u)

# assets/ is copied wholesale by build.mjs, so the build is the authority on
# what belongs in it and a mirror is safe. Without this, a renamed or deleted
# asset lingers in the deployment forever.
rsync -a --delete "$STAGE/assets/" dist/assets/

# /asmr, /breakcore and /personal are hand-built and live only in dist/, so
# nothing here regenerates them and a deploy that runs while one is missing
# takes it off the live site. The first two went missing on 1 Sep and were only
# noticed because a link 404'd. The committed copy under src/standalone is the
# authority now.
echo "==> standalone pages"
fail=0
for p in asmr breakcore personal msgmock; do
  src="src/standalone/$p/index.html"
  [ -s "$src" ] || { echo "    MISSING $src, cannot vouch for /$p/"; fail=1; continue; }
  # every file kept beside it, not just the page: the breakcore mix loads its
  # own vis.js, which lived only in dist/ until it was noticed missing here, and
  # both mixes carry the waveform their scrubber is drawn from
  for f in "src/standalone/$p"/*; do
    [ -f "$f" ] || continue
    dst="dist/$p/$(basename "$f")"
    if ! cmp -s "$f" "$dst"; then
      echo "    restoring $dst from $f"
      mkdir -p "dist/$p"
      cp "$f" "$dst"
    fi
  done
done

# Whole apps built from other people's source (Piskel and the like) sit in
# src/standalone/<name>/ with folders of their own, so each is mirrored as a
# tree rather than copied file by file. Their licences want the code left
# the way it came.
for p in $APPS; do
  [ -s "src/standalone/$p/index.html" ] || { echo "    MISSING src/standalone/$p/index.html, cannot vouch for /$p/"; fail=1; continue; }
  rsync -a --delete "src/standalone/$p/" "dist/$p/"
done

# Several trees are fetched, not authored, and are not in git: /runtimes/ (the
# interpreters /code-runner/ loads), /music/ (the jukebox's licensed tracks),
# /dos/ (the arcade's game bundles), /os/ (v86 and the disk images the machines
# page boots), /llm/, /cores/, /windows/ and /projects/ (every public
# repository, whole, behind the project pages). Each has a
# tools/fetch-<name>.mjs that writes <name>/ from pinned upstream archives and
# checks every file's sha256; --check verifies the tree without downloading. A
# deploy with one missing or altered would ship pages whose every load fails,
# so the check runs first and the tree is mirrored onto dist/ the way assets/
# is: the fetched copy is the authority, and a file that stops being pinned
# stops being served.
echo "==> fetched trees"
mirrored=""
for fetcher in tools/fetch-*.mjs; do
  name=$(basename "$fetcher" .mjs); name=${name#fetch-}
  # fetch-radio.mjs writes music/radio/ and music/radio.json, inside the tree
  # fetch-music.mjs owns, so it has a --check of its own and no tree of its
  # own. Without this it would look for a radio/ directory that does not
  # exist and rsync over the page the build just wrote to dist/radio/.
  tree=$name
  [ "$name" = "radio" ] && tree=music
  if node "$fetcher" --check; then
    case " $mirrored " in *" $tree "*) continue;; esac
    mkdir -p "dist/$tree"
    # --exclude=index.html: /os/ is both a fetched tree and a page, and the
    # mirror was deleting the page the build had just put there. It does the
    # same for /projects/, where every project has a page and only five of the
    # six have code beside it; rsync says "cannot delete non-empty directory"
    # about the sixth and exits 0, which is it declining to delete a page it
    # was told to leave alone.
    rsync -a --delete --exclude=index.html "$tree/" "dist/$tree/"
    mirrored="$mirrored $tree"
  else
    echo "    $name/ is not what $fetcher pins. Run it, then deploy."
    fail=1
  fi
done

echo "==> checking dist/"
for f in dist/asmr/index.html dist/breakcore/index.html dist/personal/index.html dist/index.html dist/sitemap.xml dist/_headers dist/_redirects dist/_routes.json dist/runtimes/manifest.json; do
  [ -s "$f" ] || { echo "    MISSING $f"; fail=1; }
done

asmr=$(find dist/asmr/parts -type f 2>/dev/null | wc -l)
bc=$(find dist/breakcore/audio -type f 2>/dev/null | wc -l)
ph=$(find dist/personal/audio -type f 2>/dev/null | wc -l)
pages=$(find dist -name index.html | wc -l)
cards=$(find dist/assets/img/og -name '*.jpg' 2>/dev/null | wc -l || true)   # a missing dir is a count of nought, not a reason to die silently
echo "    $pages pages, $cards social cards, $asmr asmr parts, $bc breakcore parts, $ph house parts"

if [ "$asmr" -lt "$MIN_ASMR_PARTS" ]; then
  echo "    ASMR is short: $asmr < $MIN_ASMR_PARTS. Run tools/restore-media.mjs first."
  fail=1
fi
if [ "$bc" -lt "$MIN_BREAKCORE" ]; then
  echo "    breakcore is short: $bc < $MIN_BREAKCORE. Run tools/restore-media.mjs first."
  fail=1
fi
if [ "$ph" -lt "$MIN_PERSONAL" ]; then
  echo "    /personal/ is short: $ph < $MIN_PERSONAL. Run ~/Music/personal-mix/publish.py first."
  fail=1
fi
[ "$fail" -eq 0 ] || { echo "==> refusing to deploy"; exit 1; }

if [ "$DRY" = "--dry" ]; then echo "==> --dry, stopping here"; exit 0; fi

echo "==> deploying"
# --yes matters: with a TTY attached (which wrangler needs, or it refuses to
# use the stored OAuth token) a bare npx stops to ask before installing a newer
# wrangler, and sits at that prompt until something kills it.
# --branch=main: wrangler names the deployment after the checked-out branch,
# and a detached worktree is "head", which is a preview at head.sayer.pages.dev
# and not the site. Production is main whatever the tree says (7 Sep).
npx --yes wrangler pages deploy --commit-dirty=true --branch=main

echo "==> verifying"
sleep 12
for u in / /clicker/ /games/ /projects/ /asmr/ /breakcore/ /personal/ /api/plays; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "https://sayer.pages.dev$u")
  echo "    $code  $u"
  [ "$code" = "200" ] || fail=1
done
[ "$fail" -eq 0 ] || { echo "==> something is not answering"; exit 1; }

# Bing, Yandex and Seznam take a push instead of waiting to crawl, and the push
# reads the sitemap that was just uploaded, so it belongs here rather than in a
# step someone has to remember. Three pages went live before anyone noticed it
# had been a separate command all along. A failure here is not worth failing a
# good deploy over.
echo "==> indexnow"
node tools/indexnow.mjs 2>&1 | tail -1 || echo "    indexnow did not go through, run it by hand"

echo "==> live"
