#!/bin/sh
# アプリのアイコン（mac/Resources/AppIcon.icns）を、SVG から作り直す。
#   scripts/make-icon.sh docs/design/icons/icon-1.svg
# SVG は 1024×1024 で、まわりに余白を取った角丸の地を、自分で描いていること。
set -eu
cd "$(dirname "$0")/.."
SVG="${1:-docs/design/icons/icon-1.svg}"
[ -f "$SVG" ] || { echo "SVG が見つからない: $SVG" >&2; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cp "$SVG" "$WORK/icon.svg"
cat > "$WORK/icon.html" <<'HTML'
<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;background:transparent}img{display:block;width:1024px;height:1024px}</style>
<img src="icon.svg">
HTML

# 絵にするのは、画面を確かめる道具（GardenSnapshot）に任せる
swift build --product GardenSnapshot >/dev/null
"$(swift build --show-bin-path)/GardenSnapshot" --html "$WORK/icon.html" --clear --width 1024 --height 1024 --out "$WORK/icon.png" >/dev/null 2>&1
[ -f "$WORK/icon.png" ] || { echo "絵にできなかった" >&2; exit 1; }

SET="$WORK/AppIcon.iconset"
mkdir "$SET"
for size in 16 32 128 256 512; do
  double=$((size * 2))
  sips -z "$size" "$size" "$WORK/icon.png" --out "$SET/icon_${size}x${size}.png" >/dev/null
  sips -z "$double" "$double" "$WORK/icon.png" --out "$SET/icon_${size}x${size}@2x.png" >/dev/null
done
mkdir -p mac/Resources
iconutil -c icns "$SET" -o mac/Resources/AppIcon.icns
cp "$SVG" mac/Resources/AppIcon.svg
echo "作った: mac/Resources/AppIcon.icns（もと: $SVG）"
