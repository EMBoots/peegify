#!/bin/bash
# Tests on a Mac: ./tests/mac/run.sh. Uses a stand-in for Spotify, so none has to be installed. Pictures end up in dist/test/shots.
set -uo pipefail
cd "$(dirname "$0")/../.."
./build-mac.sh --test || exit 1
t=$PWD/dist/test; rm -rf "$t/data" "$t/shots" "$t/Fake.app"; mkdir -p "$t/data" "$t/shots" "$t/Fake.app/Contents/MacOS"
cp tests/mac/spotify_cli "$t/Fake.app/Contents/MacOS/"; chmod +x "$t/Fake.app/Contents/MacOS/spotify_cli"
swiftc tests/mac/standin.swift -o "$t/Fake.app/Contents/MacOS/standin" || exit 1
plutil -create xml1 "$t/Fake.app/Contents/Info.plist"
for kv in CFBundleIdentifier=com.emboots.standin CFBundleName=Stand-in CFBundleExecutable=standin CFBundlePackageType=APPL CFBundleVersion=1; do
  plutil -insert "${kv%%=*}" -string "${kv#*=}" "$t/Fake.app/Contents/Info.plist"; done
trap 'pkill -x standin' EXIT
{ echo "const SHOTS = '$t/shots';"; cat tests/mac/page.js; } > "$t/page.js"
PEEGIFY_DATA="$t/data" PEEGIFY_SPOTIFY="$t/Fake.app" PEEGIFY_TEST="$t/page.js" "$t/Peegify.app/Contents/MacOS/Peegify" > "$t/out.txt" 2>&1 & app=$!
for _ in $(seq 1 210); do kill -0 $app 2>/dev/null || break; sleep 1; done
kill $app 2>/dev/null && echo "FAIL it was still running after 210 seconds" >> "$t/out.txt"

# no Spotify at all, and a Spotify that its own tool cannot reach
start() { PEEGIFY_DATA="$t/data" PEEGIFY_SPOTIFY="$1" PEEGIFY_TEST="$t/start.js" "$t/Peegify.app/Contents/MacOS/Peegify" 2>&1 & wait $!; }
says() { cat > "$t/start.js" <<J
let id = 1e6; const call = (method, ...args) => chrome.webview.postMessage({ id: ++id, method, args }), says = () => document.querySelector('#splash')?.innerText || '';
for (const end = Date.now() + 45000; Date.now() < end && !/$2/.test(says());) await new Promise(r => setTimeout(r, 200));
call('test.check', '$1: ' + says().replace(/\\s+/g, ' ').trim(), /$2/.test(says())); await new Promise(r => setTimeout(r, 300));
J
}
says "without Spotify" "needs the Spotify desktop app"; start "$t/None.app" | grep "without Spotify" >> "$t/out.txt" || echo "FAIL no word about a missing Spotify" >> "$t/out.txt"
says "Spotify out of reach" "Restart Spotify"; FAKE_LOST=1 start "$t/Fake.app" | grep "out of reach" >> "$t/out.txt" || echo "FAIL no word about a lost Spotify" >> "$t/out.txt"

# the swap of an update: the new copy ends up in place, and a failing one leaves the old copy there
script=$(sed -n '/static let script = """/,/^        """/p' src/mac/Updates.swift | sed '1d;$d')
u=$t/swap; rm -rf "$u"; mkdir -p "$u/A.app" "$u/new/A.app"; echo old > "$u/A.app/v"; echo new > "$u/new/A.app/v"
sh -c "$script" sh 999999 "$u/A.app" "$u/new/A.app" quiet
[ "$(cat "$u/A.app/v")" = new ] && [ ! -e "$u/A.app.old" ] && echo "ok   an update replaces the old copy" >> "$t/out.txt" || echo "FAIL an update replaces the old copy" >> "$t/out.txt"
sh -c "$script" sh 999999 "$u/A.app" "$u/missing.app" quiet 2>/dev/null
[ "$(cat "$u/A.app/v")" = new ] && echo "ok   a failing update keeps the copy you have" >> "$t/out.txt" || echo "FAIL a failing update keeps the copy you have" >> "$t/out.txt"
cat "$t/out.txt"; [ -f "$t/data/log.txt" ] && cat "$t/data/log.txt"
grep -q '^END' "$t/out.txt" && ! grep -q '^FAIL' "$t/out.txt"
