#!/bin/sh
# 离线构建 DeepSleep 调试 APK。
# 依赖都在本机，不会下载 Gradle / Android SDK / 依赖：
#   /root/android-toolchain            Gradle 8.7 + Android SDK + Gradle 缓存
#   /usr/lib/jvm/java-17-openjdk-arm64 JDK 17
# 如果改了依赖版本，仍需先联网拉一次；日常改代码直接用本脚本即可。
set -eu

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
OUT="$HERE/app/build/outputs/apk/debug/app-debug.apk"
STABLE="$HERE/../apk/DeepSleep-debug.apk"

cd "$HERE"
sh "$HERE/build.sh" --offline assembleDebug "$@"

[ -f "$OUT" ] || {
  echo "构建结束但找不到 APK：$OUT" >&2
  exit 1
}

mkdir -p "$(dirname "$STABLE")"
cp -f "$OUT" "$STABLE"
echo
echo "APK: $OUT"
echo "稳定副本: $STABLE"
ls -lh "$OUT" "$STABLE"
