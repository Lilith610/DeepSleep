# DeepSleep

一个移动端优先、本地优先的 DeepSeek 对话迁移与续聊网页应用。导入 DeepSeek 官方导出的 ZIP 后，在浏览器本地恢复会话；填入自己的 API Key，就能从原上下文继续。

应用启动时没有示例对话，打开就是空白对话，并提示导入历史记录。界面采用单列聊天、扁平会话抽屉和独立设置页，尽量接近原生手机客户端。支持简体中文、English、日本語。图标是一条闭眼睡觉的大蓝鲸，蜷成圆形、带着 Zz，用来呼应 DeepSleep 这个名字；主题切换使用一次性 View Transition 圆形扩散，不做持续动画。

## 直接打开

发布文件夹里有两套可直接打开的版本：

1. `index.html`：同目录下有 `styles.css`、`app.js`。
2. `单文件版.html`：所有 HTML、CSS、JS 都内联在一个文件里。部分手机文件管理器无法加载同目录资源时使用。

建议用最新版 Chrome、Edge 或 Safari 打开。首次使用：

1. 点击左上角菜单，再点底部「本地账号」，进入独立设置页，填写 DeepSeek API Key。
2. 导入 DeepSeek 官方 ZIP；也可以先直接开始新对话。
3. 在输入框左侧选择模型，按需打开「深度思考」。
4. 输入 `/` 可以使用快捷指令。

## 功能

- 启动即空白对话；无内置示例数据。
- 扁平化会话抽屉：搜索、置顶、今天 / 7 天内 / 30 天内 / 更早，不再使用卡片式列表。
- 账号入口打开**全屏设置页**，包含 API、外观主题、语言、音乐播放器、数据导入、清空和关于。
- 三语言界面：简体中文 / English / 日本語；在设置页切换，选择会保存在本机。
- 会话多选：会话抽屉顶部进入多选，可批量置顶、取消置顶或删除。
- 聊天模式 / 工作模式切换：
  - 聊天模式：自然对话、连续上下文。
  - 工作模式：回复可切换「结果 / 轨迹」；轨迹中包含任务清单、终端命令、生成文件和文件下载。
  - 命令由模型建议生成，不会在手机上真实执行。
- 模型切换：玻璃分段控件切换 `deepseek-flash` 与 `deepseek-v4-pro`；深度思考通过独立开关控制。
- 内置音乐播放器：支持 iTunes 在线搜索与 30 秒试听、本地音频上传、播放/暂停/切歌/进度/音量与歌曲列表。
- Token 指示：分享按钮旁显示本轮 Token；输入区显示会话总 Token、输入、输出、缓存命中与上下文占用，均使用 Token SVG 图标。
- 快捷指令：输入 `/` 打开指令面板（总结、代码审查、润色、翻译、拆解任务）。
- 文件识别：HTML、代码、纯文本等会在本地直接读取并嵌入上下文，解决 HTML 上传无法识别的问题；图片、PDF、Word、PowerPoint、Excel、EPUB/MOBI 等通过 DeepSeek Files API 解析。
- 工作模式生成的文件支持 App 内预览：HTML/SVG 直接渲染在沙箱 iframe 中，其他文件显示源码，并可下载。
- Token 统计：
  - 每条回答右侧显示本轮 Token。
  - 输入区显示会话总 Token，并拆分输入、输出、缓存命中。
- 回答操作：复制、重新生成、赞/踩反馈、分享。分享面板提供微信、QQ、系统分享和复制文字；微信/QQ 会走系统分享面板，系统不支持时自动复制内容。
- 四套主题：深色 / 浅色 / 跟随系统 / 自定义背景图；切换时使用圆形扩散过渡，并尊重 `prefers-reduced-motion`。
- 聊天 / 工作模式与 Flash / V4 模型使用带液态滑块的玻璃分段控件。
- 官方归档导入：支持 `export_format_version: 3`，也兼容常见 JSON 导出。
- 字体使用系统字体栈，主字号以 rem 定义，跟随浏览器/系统基础字号。
- 流式输出、推理过程、停止生成、重新生成、Markdown / 代码高亮。
- 性能优先：移除全部实时 `backdrop-filter`，彻底取消输入框聚焦状态更新和背景模糊；空闲时没有持续 CSS 动画；流式刷新节流到约 70ms。点开输入框唤起键盘时不再触发玻璃模糊重绘。
- 所有玻璃质感通过静态渐变、双层高光、细环边与短时 transform 过渡完成，不额外增加实时模糊层。
- 主题切换使用一次性的圆形 View Transition，不保留持续动画。

## 数据与隐私

- 对话保存在浏览器 IndexedDB；`file://` 下若 IndexedDB 不可用则自动回退到 localStorage。
- API Key 仅保存在本机 localStorage，不上传到本项目或中间服务器。
- ZIP 解析完全在浏览器内完成。
- 文件会直接上传到 DeepSeek Files API 进行解析；请仅在可信设备上保存 Key。
- 图片附件和文档会由 DeepSeek 服务端解析，具体格式与大小限制取决于 DeepSeek API。

## 开发

```bash
npm install
npm run dev
```

发布构建：

```bash
npm run release
```

生成 `release/DeepSleep/`，包含可直接打开的 HTML/CSS/JS、单文件版、示例归档、预览图与完整源码。

## 工作模式协议

模型在正文外输出三类代码块，客户端解析后渲染为工作轨迹：

````text
```dsh-task
{"title":"任务标题","status":"doing"}
```

```dsh-command
npm run build
```

```dsh-file path="src/example.css"
.glass { background: rgba(255,255,255,.08); }
```
````

工作记录分为「结果」和「轨迹」。终端卡明确标注命令不会自动执行；文件卡支持展开与下载。

## 目录

```text
src/
  App.jsx                    状态、导入、文件上传、流式请求
  components/
    Sidebar.jsx              扁平会话抽屉
    ChatArea.jsx             消息区、模式切换、空状态
    Composer.jsx             输入区、模型切换、文件、指令、Token
    Message.jsx              Markdown、思考、分享、工作轨迹切换
    WorkTrace.jsx            任务、终端与生成文件
    FilePreview.jsx          HTML/SVG 沙箱预览
    MusicPage.jsx            搜索、上传与本地音乐播放器
    TokenIcon.jsx            Token SVG 图标
    SettingsPage.jsx         全屏设置页
    GlowGlass.jsx            轻量静态流光玻璃
  lib/
    api.js                   模型、Files API、流式输出与 usage
    archive.js               官方 v3 ZIP / JSON 解析
    storage.js               IndexedDB / localStorage
    work.js                  工作模式协议解析
  theme/ThemeContext.jsx     主题与系统外观监听
  i18n/I18nContext.jsx       中文 / English / 日本語
  styles.css                 性能优先的移动端样式
public/logo.svg              DeepSleep 睡鱼应用图标
android/
  Java + XML WebView 外壳、Root/Shizuku 桥接与启动图标
samples/
  deepseek_data-sample.zip
```

## 限制

- 非官方工具，与 DeepSeek 官方无隶属关系。
- 普通浏览器版的工作模式不会真正执行终端命令；Android 包装版在用户二次确认且已授权 Root/Shizuku 后，可通过原生桥执行。
- 音乐在线搜索来自 iTunes Search API，仅提供 30 秒试听；本地上传歌曲只在当前会话有效。
- 文件访问权限、Root 和 Shizuku 均需要 Android 原生包装版；纯网页版无法获取这些系统权限。
- 网页无法强制指定微信或 QQ 应用分享，分享面板会调用系统 Web Share；不支持时自动复制文本供粘贴。
- 文件解析依赖 DeepSeek Files API 和网络，需要有效的 API Key；上传文件时会自动使用 `deepseek-flash`。
- 语音输入依赖浏览器 Web Speech API。


## 图标说明

应用图标为社区 DeepSleep 睡觉鲸鱼梗的 SVG 矢量重绘，造型参考：[梗鲸 #088](https://aigengtu.com/zh-Hant/meme/088)。原梗图作者未标注，图标仅作为本项目的品牌识别使用。

## Android 原生包装

发布包另外包含 `Android/` 目录，是一个可导入 Android Studio 的 Java + XML WebView 工程。它提供：

- 文件选择器与麦克风权限；
- Root / Shizuku 状态检测与授权请求；
- 工作模式终端命令的用户确认执行桥；
- 睡鲸图标启动器资源。

普通浏览器版不能获得 Root / Shizuku 权限；这些能力只在 Android 包装版中启用。详细构建方式和安全说明见 `Android/README.md`。

纯手机打包可参考 `Android/BUILD_ON_PHONE.md`：支持 DSH-plugin-android-apk、GitHub Actions、AndroidIDE，以及 WebToApp 仅打包网页版。
