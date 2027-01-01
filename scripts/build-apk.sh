#!/bin/sh
# 手机端（arm64）打包脚本：环境变量 + aapt2 覆盖都已内置，直接跑即可。
set -eu
cd "$(dirname "$0")/../android"

export LANG=C.UTF-8
export LC_ALL=C.UTF-8
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-arm64
export ANDROID_HOME=/root/android-toolchain/android-sdk
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export GRADLE_USER_HOME=/root/android-toolchain/gradle-user-home

# 1) 先构建前端（改了 src 才需要）
if [ "${SKIP_WEB:-0}" != "1" ]; then
  ( cd .. && node node_modules/vite/bin/vite.js build && node scripts/build-standalone.mjs
    # 必须是「单文件、经典 script」，file:// 下 ES module + crossorigin 会被 CORS 挡掉（会白/黑屏）
    rm -rf android/app/src/main/assets/www
    mkdir -p android/app/src/main/assets/www
    cp standalone/DeepSleep.html android/app/src/main/assets/www/index.html
    cp dist/logo.svg android/app/src/main/assets/www/logo.svg
    cp -r dist/live2d android/app/src/main/assets/www/live2d
    # 原生音乐播放器页面（MusicActivity 从 assets/www 加载），别被上面的清理吃掉
    cp public/music.html android/app/src/main/assets/www/music.html
    cp public/qrcode.min.js android/app/src/main/assets/www/qrcode.min.js )
fi

# 2) 编译 APK
./gradlew assembleDebug --no-daemon --console=plain "$@"

# 3) 收产物
mkdir -p ../apk
cp app/build/outputs/apk/debug/app-debug.apk ../apk/DeepSleep-debug.apk
cp ../apk/DeepSleep-debug.apk "/root/手机存储/Download/DeepSleep-debug.apk" 2>/dev/null || true
echo "APK: ../apk/DeepSleep-debug.apk"
