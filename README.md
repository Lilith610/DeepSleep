<div align="center">

# DeepSleep

**本地优先的 DeepSeek 对话迁移与续聊客户端**

纯前端 · 数据只在本机 · 支持 Android WebView 打包

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![platform](https://img.shields.io/badge/platform-Android%20%7C%20Web-4d6bfe)

</div>


## 📥 直接下载安装

[![下载 APK](https://img.shields.io/badge/下载-APK%20v1.0.0-4d6bfe?style=for-the-badge&logo=android)](https://github.com/Lilith610/DeepSleep/releases/latest/download/DeepSleep.apk)

- **安卓安装包（直接下载）**：<https://github.com/Lilith610/DeepSleep/releases/latest/download/DeepSleep.apk>
- **历史版本**：<https://github.com/Lilith610/DeepSleep/releases>
- 安装提示：debug 签名，可直接覆盖安装；首次安装需在系统里允许「安装未知来源应用」。
- 数据都存在本机，覆盖安装不会丢对话；卸载会连同应用私目录一起清除。

> 只想在电脑/浏览器上用？用 `npm run dev` 起本地服务，或打开 `release/DeepSleep/单文件版.html`。

## 它是什么

DeepSleep 是一个跑在浏览器 / Android WebView 里的 DeepSeek 客户端。核心解决三件事：

1. **把官方导出的历史对话搬回来**，在本机继续聊，不经过任何中间服务器；
2. **聊天 + 工作两种模式**，工作模式下可以调用手机上的 shell（Root / Shizuku / 应用权限三级降级）；
3. **手机上也能舒服地管理对话**：全文搜索、版本回溯、长按菜单、分享长图、音乐播放器。

> 非官方项目，与 DeepSeek 官方无关。

## 截图

| 首页 | 对话（含工具执行记录） | 长按菜单 |
| --- | --- | --- |
| ![](docs/screenshots/01-home.png) | ![](docs/screenshots/06-agent.png) | ![](docs/screenshots/03-longpress.png) |

| 设置 | 关于 · 反馈与共建 | 音乐播放器 |
| --- | --- | --- |
| ![](docs/screenshots/04-settings.png) | ![](docs/screenshots/05-about.png) | ![](docs/screenshots/07-music.png) |

## 功能

### 对话
- 导入 DeepSeek 官方 `export_format_version 3` ZIP，本地解析，不上传
- **全文搜索**：逐条消息匹配，点结果直接定位并高亮那条消息
- **长按 / 右键菜单**：复制、选择文本、修改、引用、分享、重新生成、喜欢 / 不喜欢、朗读、本轮用量
- **消息编辑与多版本**：改过的消息保留 `‹ 2/3 ›` 版本切换，标「已修改 N 次」
- **分享**：`navigator.share` → 原生 Intent → 剪贴板；也支持生成 Canvas 长图（分享或保存）
- **参考来源**：从回答里提取链接，折叠展示域名与标题
- **朗读**：原生 TTS，四种音色（温柔 / 知性 / 磁性 / 活泼，音高与语速预设），关闭菜单继续朗读
- 中断：生成中发送键变停止键；切到别的对话会自动中断上一条并允许继续提问

### 工作模式 / Agent
- 模型可调用工具：`run_shell`（执行命令，分别捕获 stdout/stderr）、`read_file`
- 前端 Agent 循环：解析 `tool_calls` → 本机执行 → 结果回灌 → 继续请求，**最多 5 轮**防止烧 token
- 执行通道降级：`root` → `Shizuku` → `su` → **应用权限 shell**，每条结果标注真实通道
- Shizuku 已连接但未授权时会主动弹授权框并提示「点允许后重试」
- 工作模式产物自动落进应用私目录 `files/workspace`，设置页可查看 / 预览 / 删除 / 导出

### 视觉工坊
- 模型输出 `dsh-art` JSON → Canvas 渲染成图片；`video` 类型可用 `MediaRecorder` 录成 webm
- 需要照片级图片时走外接生成 API（OpenAI 兼容 / 硅基流动 / 智谱 / 魔搭 / 自定义），无 Key 时退回本地渲染

### 音乐
- 搜索、试听、本地上传、收藏、最近搜索 / 最近播放、下载
- LRC 滚动歌词（点击行 seek）
- MediaSession：通知栏歌词、进度拖动、上一首 / 下一首
- 播放模式：顺序 / 单曲循环 / 随机，网页与原生播放服务双向同步（通知栏有独立模式按钮）

### 外观
- 深色 / 浅色 / 跟随系统 / 自定义背景
- 分段滑块：`translate3d` 位移 + 弹性缓动，只动合成层
- 液态玻璃强度滑杆 0–24px：0 时彻底移除 `backdrop-filter`；强度会派生高光、边缘折射、饱和度的层次
- 中文 / English / 日本語

## 本地运行

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # 产出 dist/
npm run release    # 产出 release/DeepSleep（含单文件版 index.html）
```

浏览器里就能用全部对话功能；`shell` / 私目录 / TTS / 通知栏这些需要 Android 壳。

## 构建 Android APK

要求：JDK 17、Android SDK（compileSdk 35 / build-tools 34+）、Gradle 8.7。

```bash
cd android
# 1) 让 Gradle 找到 SDK 与 JDK
export JAVA_HOME=/path/to/jdk-17
export ANDROID_HOME=/path/to/android-sdk
export GRADLE_USER_HOME=/path/to/gradle-home
export LANG=C.UTF-8            # 路径里有中文时必须，否则 JVM 读路径报错

# 2) WebView 不认 type="module"，必须先打成普通脚本再塞进 assets
cd .. && npm run release && cd android
rm -rf app/src/main/assets/www && mkdir -p app/src/main/assets/www
cp ../release/DeepSleep/{index.html,app.js,styles.css,logo.svg} app/src/main/assets/www/

# 3) 构建
./gradlew assembleDebug          # 产物：app/build/outputs/apk/debug/app-debug.apk
```

几个踩过的坑，写在这免得再踩：

- **arm64 上 aapt2 不兼容**：SDK 自带的 aapt2 是 x86_64，真机/termux 上跑不了。
  在 `android/gradle.properties` 里加：
  ```properties
  android.aapt2FromMavenOverride=/path/to/aapt2   # 换成可执行的 arm64 aapt2
  ```
  并 `chmod +x` 它。
- **中文路径**：`LANG=C.UTF-8` + `-Dfile.encoding=UTF-8`，否则 Gradle 报 `Malformed input ... unmappable characters`。
- **WebView 黑屏**：`<script type="module">` 在 `file://` 下会被 CORS 拦掉，必须用 iife 包（`npm run release` 已经处理），只拷 `dist/` 会白屏。
- **Gradle wrapper 启动失败**（`Could not find or load main class org.gradle.wrapper.GradleWrapperMain`）：直接用发行版里的 `GradleMain`：
  ```bash
  java -Dorg.gradle.appname=gradle -classpath "$GRADLE_HOME/lib/*" org.gradle.launcher.GradleMain assembleDebug
  ```
- **闪退排查**：`adb logcat -d -b crash`。之前踩过一次 `ForegroundServiceDidNotStartInTimeException`——对没在播放的音乐服务调 `startForegroundService` 就会这样，只有「开始播放」才允许拉起服务。

## 权限与隐私

- API Key、对话、头像、音乐偏好全部存在本机（`localStorage` + `IndexedDB`），不上传任何服务器
- Shell 能力默认关闭：需要显式授权 Shizuku 或 Root；未授权时工具会返回明确错误，不会假装成功
- 不会在未经确认的情况下执行模型生成的命令以外的危险操作
- 短信、通讯录等敏感数据不做任何读取

## 目录结构

```
src/                React 源码（组件 / 逻辑 / i18n / 主题）
android/            WebView 壳（Java + Gradle），DeviceBridge 是 JS ↔ 原生桥
scripts/            构建脚本（vite 构建 + 单文件打包）
docs/               文档与截图
samples/            示例导入数据
```

## 反馈与共建

- QQ 群：**657052934**
- 开发者 QQ：**3647054972**
- 想自己改：fork 之后按上面的构建步骤来，`android/build.sh` 里有一份可直接用的构建脚本模板

## License

[MIT](LICENSE) © DeepSleep contributors


## 公告与更新提醒（announcements.json）

App 每 6 小时在后台拉一次仓库根目录的 `announcements.json`，新条目会直接发系统通知，
**App 没打开也能收到**；下次打开 App 还会弹一次卡片。

发公告只需要改这个文件再 push：

```json
{
  "items": [
    {
      "id": "2026-12-07-notice-online",
      "title": "标题",
      "body": "正文，支持换行",
      "url": "https://github.com/Lilith610/DeepSleep",
      "kind": "notice"
    }
  ]
}
```

- `id` 唯一即可，改过内容的旧 id 不会重复打扰（想重推就换新 id）。
- `kind` 写 `notice` 是普通公告，写 `update` 会显示成「版本更新」。
- GitHub release 比本地版本新时，也会自动生成一条更新通知，不用手写。

## 语音输入

安卓 WebView 没有浏览器语音接口，所以走原生：优先系统 SpeechRecognizer / 系统语音面板；
设备没有识别服务时，改用「录音 + 在线转写」，转写配置在聊天框点麦克风时填一次（只存本机，
OpenAI 兼容的 `/audio/transcriptions`，默认硅基流动 SenseVoice）。


## 无障碍能力（AI 读屏 + 操控手机）

设置 → 设备能力 → 「开启无障碍（读屏+操控）」会跳到系统无障碍页面，
把「DeepSleep AI 操控」的开关打开（只需一次，系统设置里也能随时关）。

开启后 AI 多了五个工具：

| 工具 | 作用 |
| --- | --- |
| `screen_read` | 读当前界面：文字、按钮、输入框、中心坐标、屏幕宽高 |
| `screen_click` | 按文字点（找不到再按坐标），支持 `long_press` 长按 |
| `screen_input` | 往输入框写文字（会覆盖原内容） |
| `screen_swipe` | 按 `up/down/left/right` 滑动翻页 |
| `screen_key` | 返回 / 桌面 / 多任务 / 通知栏 / 快捷设置 |

规则：每次操作后都会再读一次屏确认，不凭记忆连点；没开无障碍时工具直接返回
`ready:false` 并告诉用户去哪儿开，不会假装成功。服务本身不常驻监听事件，只在被调用时读屏。

读屏只返回**当前屏幕上真正可见**的节点：节点不可见、整棵子树不可见、坐标完全在屏幕外
（比如还没展开的侧边抽屉）都会被跳过，所以不会把抽屉里没打开的会话读出来。

输入框有好几个时（顶部搜索框 + 底部聊天框），`screen_input` 会优先挑聊天框：搜索类输入框压分，
屏幕下半部分、更宽的、带「发消息 / 说点什么」提示的加分；也可以传 `target` 直接指名。
另外还有 `open_app`：按名字或包名直接启动 App（重名会返回候选），不用一路点图标。
