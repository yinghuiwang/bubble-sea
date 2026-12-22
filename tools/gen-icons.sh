#!/bin/sh
# 生成 PWA 应用图标：用无头 Chrome 把 tools/icon.html 截成 1024×1024，再缩成各个尺寸（需要 macOS 的 Google Chrome 和 sips）
set -e
cd "$(dirname "$0")/.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
TMP="$(mktemp -d)"
"$CHROME" --headless=new --hide-scrollbars --force-device-scale-factor=1 --window-size=1024,1024 \
  --user-data-dir="$TMP/profile" --virtual-time-budget=3000 \
  --screenshot="$TMP/icon-1024.png" "file://$PWD/tools/icon.html" >/dev/null 2>&1
mkdir -p icons
for size in 512 192 180 32; do
  sips -s format png -z "$size" "$size" "$TMP/icon-1024.png" --out "icons/icon-$size.png" >/dev/null
done
rm -rf "$TMP"
ls -la icons
