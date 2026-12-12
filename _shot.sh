#!/bin/bash
# Screenshot the chrome for visual review.
#   ./_shot.sh [screen] [out.png] [w] [h] [extra-hash]
#     screen: title | levels | briefing | pause | dead | clear | play
#     extra : hash params appended after the screen, e.g. "zoom=3", "deck=2"
#             or "deck=0&lab=1&focus=1", or "" for a fresh save (default fakes
#             a late-campaign save). Play view flags: lab, focus, boss.
set -u
cd "$(dirname "$0")"
SCREEN="${1:-title}"
OUT="${2:-$TMPDIR/danktide-$SCREEN.png}"
W="${3:-1440}"
H="${4:-810}"
EXTRA="${5-saved=1}"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
[ -x "$CHROME" ] || CHROME="$(command -v chromium || command -v chromium-browser || command -v google-chrome)"

HASH="screen=$SCREEN"
[ -n "$EXTRA" ] && HASH="$HASH&$EXTRA"

"$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
  --autoplay-policy=no-user-gesture-required \
  --window-size="$W,$H" --force-device-scale-factor=1 \
  --virtual-time-budget=3000 \
  --screenshot="$OUT" "file://$PWD/_shot.html#$HASH" 2>/dev/null

echo "$OUT"
