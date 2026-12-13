#!/bin/bash
# Headless smoke test for SPACE HULK: PURGE
#   ./_smoke.sh [frames] [render]
set -u
cd "$(dirname "$0")"
python3 tools/build-sprites.py --check || { echo "FAIL — js/sprite-assets.js is out of date"; exit 1; }
FRAMES="${1:-1500}"
RENDER="${2:-6}"
OUT="$TMPDIR/astartes-smoke.html"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
[ -x "$CHROME" ] || CHROME="$(command -v chromium || command -v chromium-browser || command -v google-chrome)"

"$CHROME" --headless=new --disable-gpu --no-sandbox \
  --autoplay-policy=no-user-gesture-required \
  --virtual-time-budget=20000 \
  --dump-dom "file://$PWD/_smoke.html#frames=$FRAMES&render=$RENDER" 2>/dev/null > "$OUT"

python3 - "$OUT" <<'PY'
import sys, re, json, html
d = open(sys.argv[1]).read()
m = re.search(r'<script id="smoke-data"[^>]*>([\s\S]*?)</script>', d)
if not m:
    print("NO RESULT — page did not finish (check for a load-time exception)")
    body = re.search(r'id="ovBody"[^>]*>([\s\S]*?)</div>\s*<div id="ovActions"', d)
    if body: print(html.unescape(re.sub('<[^>]+>', ' ', body.group(1)))[:2000])
    sys.exit(1)
data = json.loads(html.unescape(m.group(1)))
for entry in data['log']:
    print(json.dumps(entry))
errs = data['errors']
assertions = data.get('assertions', 0)
print()
if errs:
    print(f"FAIL — {len(errs)} error(s) across {assertions} assertions")
    for e in errs[:10]:
        print('  ' + e[:400])
    sys.exit(1)
print(f"PASS — no runtime errors ({assertions} assertions)")
PY
