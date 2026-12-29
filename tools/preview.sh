#!/usr/bin/env bash
# Put a page that is still being written on the live site at its own address,
# so he can watch it develop and say what he thinks while it is happening.
#
#   tools/preview.sh brine brinetest
#
# Takes the working tree as it stands, renders one page through the normal
# build, and drops it at dist/<slug>/ with a noindex on it. Nothing else about
# the deployment changes. The slug has to be in deploy.sh's KEEP list or the
# next real deploy prunes it.
set -euo pipefail
cd "$(dirname "$0")/.."

PAGE=${1:?which page, e.g. brine}
SLUG=${2:-${PAGE}test}
STAGE=.preview-build

echo "==> building $PAGE"
rm -rf "$STAGE"
node build.mjs "$STAGE" >/dev/null

# assets too, or a page that references a script written since the last real
# deploy points at a file that is not there: the baked art 404'd this way and
# came back as the 404 page with the wrong type, which the browser refuses to
# execute
echo "==> assets"
rsync -a "$STAGE/assets/" dist/assets/

SRC="$STAGE/$PAGE/index.html"
[ -s "$SRC" ] || { echo "    $PAGE did not build"; exit 1; }

echo "==> writing dist/$SLUG/"
mkdir -p "dist/$SLUG"
# noindex, and the canonical taken off, so a page that is half written does not
# turn up in a search or get treated as the real one
sed -e 's|<link rel="canonical"[^>]*>||' \
    -e 's|</title>|</title>\n<meta name="robots" content="noindex, nofollow">|' \
    "$SRC" > "dist/$SLUG/index.html"

echo "==> deploying"
npx --yes wrangler pages deploy --commit-dirty=true 2>&1 | tail -3

sleep 8
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "https://sayer.pages.dev/$SLUG/")
echo "    $code  https://sayer.pages.dev/$SLUG/"
rm -rf "$STAGE"
