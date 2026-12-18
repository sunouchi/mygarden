#!/bin/sh
# Mac のアプリ（build/MyGarden.app）を組み立てる。
#   scripts/build-app.sh             組み立てて、署名する
#   scripts/build-app.sh --install   そのあと /Applications に入れる
#
# 手元だけの値は Config/local.env に書く（git には入れない）。どちらも省ける。
#   MYGARDEN_SIGN_ID    署名に使う証明書の名前。省くと、手元の「Apple Development」の証明書を探す。
#                       それも無ければ、その場かぎりの署名になる（組み立て直すたびに、macOS が許可を聞き直す）
#   MYGARDEN_BUNDLE_ID  アプリの識別子。省くと local.mygarden.app
set -eu
cd "$(dirname "$0")/.."
if [ -f Config/local.env ]; then . ./Config/local.env; fi

VERSION="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' package.json | head -1)"
BUILD="$(git rev-list --count HEAD 2>/dev/null || echo 1)"
BUNDLE_ID="${MYGARDEN_BUNDLE_ID:-local.mygarden.app}"
APP="build/MyGarden.app"

[ -f web/vendor/editor.js ] || { echo "web/vendor/editor.js が無い。npm install と npm run vendor を先に動かす" >&2; exit 1; }
[ -f mac/Resources/AppIcon.icns ] || { echo "アイコンが無い。scripts/make-icon.sh を先に動かす" >&2; exit 1; }

swift build -c release --product MyGarden
BIN="$(swift build -c release --show-bin-path)/MyGarden"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web"
cp "$BIN" "$APP/Contents/MacOS/MyGarden"
cp mac/Resources/AppIcon.icns "$APP/Contents/Resources/AppIcon.icns"
cp web/index.html web/claude.html "$APP/Contents/Resources/web/"
cp -R web/src web/styles web/vendor "$APP/Contents/Resources/web/"
cp -R sample-vault "$APP/Contents/Resources/sample-vault"
find "$APP" -name .DS_Store -delete
sed -e "s/__VERSION__/$VERSION/" -e "s/__BUILD__/$BUILD/" -e "s/__BUNDLE_ID__/$BUNDLE_ID/" mac/Resources/Info.plist > "$APP/Contents/Info.plist"

SIGN="${MYGARDEN_SIGN_ID:-}"
if [ -z "$SIGN" ]; then
  SIGN="$(security find-identity -v -p codesigning 2>/dev/null | sed -n 's/.*"\(Apple Development[^"]*\)".*/\1/p' | head -1)"
fi
if [ -n "$SIGN" ]; then
  codesign --force --sign "$SIGN" "$APP"
  echo "署名した（手元の証明書）"
else
  codesign --force --sign - "$APP"
  echo "署名した（その場かぎりの署名）"
fi
echo "組み立てた: $APP（版 $VERSION）"

if [ "${1:-}" = "--install" ]; then
  rm -rf "/Applications/MyGarden.app"
  ditto "$APP" "/Applications/MyGarden.app"
  echo "入れた: /Applications/MyGarden.app"
fi
