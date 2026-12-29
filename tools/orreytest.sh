#!/usr/bin/env bash
# The homepage with one of the orrery's cheaper variants switched on, at its
# own address, so he can look at the real one and the variant side by side
# and say which ships. Same shape as preview.sh, without the deploy: the
# page lands in dist/orreytest/ and goes up with the next real deploy.
#
#   tools/orreytest.sh lite            # every variant at once
#   tools/orreytest.sh march,glow1     # any comma separated set
#
# The variants are named in assets/js/orrery.js under VAR: march (72 outer
# and 24 inner steps on the centre instead of 120 and 34), glow1 (one glow
# octave), nodisp (no per channel split of the exit ray), dpr15 (the target
# at 1.5x the display instead of 2x), onebounce (a ray past the critical
# angle stops at the first face), exact (fewer bodies solve their real exit
# face). The slug is in deploy.sh's KEEP list.
set -euo pipefail
cd "$(dirname "$0")/.."

VARIANT=${1:-lite}
SLUG=orreytest
STAGE=.preview-build

echo "==> building"
rm -rf "$STAGE"
node build.mjs "$STAGE" >/dev/null
echo "==> assets"
mkdir -p dist/assets
rsync -a "$STAGE/assets/" dist/assets/

SRC="$STAGE/index.html"
[ -s "$SRC" ] || { echo "    the homepage did not build"; exit 1; }

echo "==> writing dist/$SLUG/ with data-orr=\"$VARIANT\""
mkdir -p "dist/$SLUG"
# noindex, no canonical, the variant named on <html>, and one line at the top
# of the body saying what is different
sed -e 's|<link rel="canonical"[^>]*>||' \
    -e 's|</title>|</title>\n<meta name="robots" content="noindex, nofollow">|' \
    -e "s|<html lang=\"en\">|<html lang=\"en\" data-orr=\"$VARIANT\">|" \
    -e "s|<body>|<body>\n<p style=\"position:fixed;left:50%;bottom:8px;transform:translateX(-50%);z-index:20;margin:0;font-size:11px;color:#8a8a8f;pointer-events:none\">orrery variant: $VARIANT. The homepage itself is unchanged.</p>|" \
    "$SRC" > "dist/$SLUG/index.html"
grep -q "data-orr=\"$VARIANT\"" "dist/$SLUG/index.html" || { echo "    the html tag was not marked"; exit 1; }
rm -rf "$STAGE"
echo "    dist/$SLUG/index.html"
