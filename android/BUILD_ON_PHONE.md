# 纯手机打包方案

## 方案一：DSH-plugin-android-apk（最推荐）

DSH 插件市场插件：`memories-coder/DSH-plugin-android-apk`。

在 DSH 中安装并重启后，对 Agent 说：

```
用 build_android_apk 构建 /sdcard/Download/DeepSleep/Android，variant=debug
```

如果工具参数支持，等价于：

```json
{
  "project": "/sdcard/Download/DeepSleep/Android",
  "variant": "debug",
  "clean": true,
  "apkOutputDir": "/sdcard/Download/DeepSleep-APK"
}
```

插件会自动准备 JDK/Android SDK/Gradle，首次约需下载 500MB 左右，之后缓存复用。构建完成后 APK 会出现在指定输出目录。

注意：插件文档提到 Termux aarch64 已端到端验证过，但使用的是预装 JDK 21 + SDK 34.0.4。如果手机缺少可用的 aarch64 Android SDK，可能会卡在 aapt2/SDK。此时改用方案二。

## 方案二：GitHub Actions 云端构建

1. 新建一个 GitHub 仓库。
2. 把 `Android/` 目录里的全部内容上传到仓库根目录（不是上传外层文件夹）。
3. 仓库里已经包含 `.github/workflows/build-apk.yml`。
4. 进入 Actions → Build DeepSleep APK → Run workflow。
5. 等待构建完成，下载 `DeepSleep-debug-apk` 工件，解压安装。

云端 runner 会自动安装 Java 17、Android SDK 35 和构建工具，不需要电脑。

## 方案三：AndroidIDE

1. 在手机上安装 AndroidIDE（开源 Android Gradle 构建环境）。
2. 打开 `/sdcard/Download/DeepSleep/Android`。
3. 等待 Gradle Sync，选择 `assembleDebug` 构建。
4. APK 路径：`app/build/outputs/apk/debug/app-debug.apk`。

## 方案四：WebToApp 只打包网页

如果只用网页版，可以在 WebToApp 中导入 `index.html` 所在文件夹或 ZIP。它不会带上 `Android/` 里的 Java 权限桥，因此：
- 网页版功能可用；
- Root / Shizuku / 原生命令执行不可用；
- 需要在 WebToApp 里开启本地文件读取、JS、DOM Storage、文件选择器，否则页面可能空白。

无法在“即将生成 dex”时把自定义 Java 文件塞进 WebToApp 的模板里；dex 是编译产物，通用封装工具也不暴露这个阶段。必须使用一个允许导入完整 Android 项目的构建器（插件、AndroidIDE 或云端 CI）。
