#!/usr/bin/env bash
# Rebuilds assets/doom from source.
#
# /doom/ runs id Software's Doom engine, not an imitation of it. The engine is
# GPL, so compiling and shipping it is fine as long as the source stays
# available, which is what this script is for: it names the exact upstream and
# the exact flags, so anyone can produce the same binary.
#
# The game data is the other half, and the half people get wrong. doom.wad and
# doom2.wad are still commercial and are not in this repository and never will
# be. Freedoom is a complete free replacement under a BSD licence, and that is
# what ships. Anyone who owns Doom can load their own WAD in the page instead,
# read locally, never uploaded.
#
#   tools/build-doom.sh
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
WORK=${WORK:-/tmp/doom-build}
OUT="$ROOT/assets/doom"

DG_REPO=https://github.com/ozkl/doomgeneric.git
FD_VERSION=0.13.0
FD_URL="https://github.com/freedoom/freedoom/releases/download/v${FD_VERSION}/freedoom-${FD_VERSION}.zip"

if [ ! -f "$HOME/emsdk/emsdk_env.sh" ]; then
  echo "Emscripten is missing. Install it with:"
  echo "  git clone --depth 1 https://github.com/emscripten-core/emsdk.git ~/emsdk"
  echo "  cd ~/emsdk && ./emsdk install latest && ./emsdk activate latest"
  exit 1
fi
# shellcheck disable=SC1091
source "$HOME/emsdk/emsdk_env.sh" >/dev/null 2>&1

mkdir -p "$WORK" "$OUT"

echo "==> engine"
[ -d "$WORK/doomgeneric" ] || git clone --depth 1 "$DG_REPO" "$WORK/doomgeneric"
cd "$WORK/doomgeneric/doomgeneric"

# Two changes to the shipped makefile, both because it assumes a desktop build:
#   sdl2-config does not exist under emscripten, which provides SDL through
#   its own ports flags; and the WAD is loaded at runtime rather than baked in
#   with --preload-file, so the 29 MB only downloads when someone presses play
#   and a visitor using their own WAD never downloads it at all.
sed -i 's|SDL_CFLAGS = .*|SDL_CFLAGS = -sUSE_SDL=2 -sUSE_SDL_MIXER=2|' Makefile.emscripten
sed -i 's|SDL_LIBS = .*|SDL_LIBS = -sUSE_SDL=2 -sUSE_SDL_MIXER=2|' Makefile.emscripten
sed -i "s|^LDFLAGS+=.*|LDFLAGS+=-sALLOW_MEMORY_GROWTH=1 -sEXPORTED_RUNTIME_METHODS=['FS','callMain'] -sFORCE_FILESYSTEM=1 -sINVOKE_RUN=0|" Makefile.emscripten
sed -i 's|-o $(OUTPUT).html|-o $(OUTPUT).js|' Makefile.emscripten

# Vanilla Doom predates WASD, so the shipped key table has arrows only and
# pressing W does nothing whatsoever. A and D strafe rather than turn.
python3 - doomgeneric_emscripten.c <<'PATCH'
import sys
p = sys.argv[1]
s = open(p, encoding="utf-8").read()
if "SDLK_w" not in s:
    add = """    case SDLK_w:
      key = KEY_UPARROW;
      break;
    case SDLK_s:
      key = KEY_DOWNARROW;
      break;
    case SDLK_a:
      key = KEY_STRAFE_L;
      break;
    case SDLK_d:
      key = KEY_STRAFE_R;
      break;
    case SDLK_q:
      key = KEY_LEFTARROW;
      break;
    case SDLK_e:
      key = KEY_RIGHTARROW;
      break;
    default:"""
    s = s.replace("    default:", add, 1)
    open(p, "w", encoding="utf-8").write(s)
PATCH

# The port also shipped with no mouse handling whatsoever, so the camera could
# only be turned with the keyboard. Doom has always understood ev_mouse;
# nothing was posting one.
python3 "$ROOT/tools/doom-mouse-patch.py" doomgeneric_emscripten.c

make -f Makefile.emscripten clean >/dev/null 2>&1 || true
make -f Makefile.emscripten
cp doomgeneric.js doomgeneric.wasm "$OUT/"
cp "$WORK/doomgeneric/LICENSE" "$OUT/LICENSE-doomgeneric-GPL2.txt"

echo "==> game data"
if [ ! -f "$OUT/freedoom1.wad.gz" ]; then
  curl -sL --max-time 600 -o "$WORK/freedoom.zip" "$FD_URL"
  ( cd "$WORK" && unzip -o -q freedoom.zip )
  # Pages refuses a file over 25 MiB and the WAD is 27.5. Gzipped it is 9.8,
  # which also makes it a third of the download; the page expands it with
  # DecompressionStream before handing it to the engine.
  gzip -9 -c "$WORK/freedoom-${FD_VERSION}/freedoom1.wad" > "$OUT/freedoom1.wad.gz"
  cp "$WORK/freedoom-${FD_VERSION}/COPYING.txt" "$OUT/LICENSE-freedoom-BSD.txt"
fi

echo "==> done"
ls -la "$OUT"
