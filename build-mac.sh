#!/bin/bash
# Builds dist/Peegify.app for Apple silicon and Intel with the compiler from Xcode's command line tools. Nothing to install besides those.
#   ./build-mac.sh          the app, and dist/Peegify-<version>-mac.zip with its checksum
#   ./build-mac.sh --test   dist/test/Peegify.app, which tests/mac/run.sh can drive
set -euo pipefail
cd "$(dirname "$0")"
version=$(sed -nE 's/.*const string Version = "([0-9.]+)".*/\1/p' src/host/Program.cs)
flags=(-swift-version 5 -O); out=dist
if [ "${1:-}" = --test ]; then flags=(-swift-version 5 -Onone -D TESTING); out=dist/test; fi
app=$out/Peegify.app; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
rm -rf "$app"; mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

for arch in arm64 x86_64; do swiftc "${flags[@]}" -target "$arch-apple-macos13.0" -module-name Peegify src/mac/*.swift -o "$tmp/$arch"; done
lipo -create "$tmp/arm64" "$tmp/x86_64" -output "$app/Contents/MacOS/Peegify"

cp -R src/ui "$app/Contents/Resources/ui"
mkdir "$tmp/icon.iconset"
for s in 16 32 128 256; do
  sips -z $s $s src/ui/img/icon.png --out "$tmp/icon.iconset/icon_${s}x${s}.png" >/dev/null
  [ $s = 256 ] || sips -z $((s * 2)) $((s * 2)) src/ui/img/icon.png --out "$tmp/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$tmp/icon.iconset" -o "$app/Contents/Resources/Peegify.icns"
sed "s/@VERSION@/$version/g" src/mac/Info.plist > "$app/Contents/Info.plist"
plutil -lint -s "$app/Contents/Info.plist"
# signed without an Apple account: enough for Apple silicon to run it, but macOS asks before the first start
codesign --force --sign - --identifier com.emboots.peegify "$app"
codesign --verify --deep --strict "$app"
echo "Built $app ($version)"

if [ $out = dist ]; then
  zip=Peegify-$version-mac.zip; rm -f "dist/$zip"
  ditto -c -k --keepParent "$app" "dist/$zip"
  (cd dist && shasum -a 256 "$zip" | tee SHA256SUMS-mac.txt)
fi
