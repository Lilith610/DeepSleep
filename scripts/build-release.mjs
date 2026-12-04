import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { readdirSync, cpSync, existsSync } from 'node:fs'
import path from 'node:path'

const root = process.cwd()
execFileSync('npm', ['run', 'build'], { stdio: 'inherit', cwd: root })

const dist = path.join(root, 'dist')
const assets = path.join(dist, 'assets')
const jsFile = readdirSync(assets).find((name) => /^index-.*\.js$/.test(name))
const cssFile = readdirSync(assets).find((name) => /^index-.*\.css$/.test(name))
if (!jsFile || !cssFile) throw new Error('构建产物缺失')

const bundlePath = path.join(root, '.release-app.js')
execFileSync(path.join(root, 'node_modules/esbuild/bin/esbuild'), [
  path.join(assets, jsFile),
  '--bundle',
  '--format=iife',
  '--minify',
  `--outfile=${bundlePath}`,
], { stdio: 'inherit' })

const jsRaw = (await readFile(bundlePath, 'utf8')).replaceAll('</script', '<\\/script')
const css = await readFile(path.join(assets, cssFile), 'utf8')
const logoSvg = await readFile(path.join(dist, 'logo.svg'), 'utf8')

const releaseRoot = path.join(root, 'release', 'DeepSleep')
await rm(releaseRoot, { recursive: true, force: true })
await mkdir(releaseRoot, { recursive: true })

// 1) Direct-open HTML + CSS + JS folder. Plain scripts, no build server required.
await writeFile(path.join(releaseRoot, 'styles.css'), css)
await writeFile(path.join(releaseRoot, 'app.js'), jsRaw)
await writeFile(path.join(releaseRoot, 'logo.svg'), logoSvg)
const splitHtml = `<!doctype html>
<html lang="zh-CN" data-theme="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content" />
    <meta name="theme-color" content="#171717" />
    <meta name="description" content="DeepSleep — 本地优先的 DeepSeek 对话续聊客户端。" />
    <link rel="icon" type="image/svg+xml" href="./logo.svg" />
    <link rel="stylesheet" href="./styles.css" />
    <title>DeepSleep</title>
  </head>
  <body>
    <div id="root"></div>
    <script src="./app.js"></script>
  </body>
</html>
`
await writeFile(path.join(releaseRoot, 'index.html'), splitHtml)

// 2) Single-file fallback, useful when a file manager cannot load sibling assets.
const logoUri = `data:image/svg+xml;base64,${Buffer.from(logoSvg).toString('base64')}`
const singleHtml = splitHtml
  .replace('<link rel="stylesheet" href="./styles.css" />', () => `<style>${css}</style>`)
  .replace('<link rel="icon" type="image/svg+xml" href="./logo.svg" />', `<link rel="icon" type="image/svg+xml" href="${logoUri}" />`)
  .replace('<script src="./app.js"></script>', () => `<script>${jsRaw}</script>`)
await writeFile(path.join(releaseRoot, '单文件版.html'), singleHtml)

// 3) Sample archive and guide.
cpSync(path.join(root, 'samples/deepseek_data-sample.zip'), path.join(releaseRoot, '示例数据.zip'))
await writeFile(path.join(releaseRoot, '使用说明.txt'), `DeepSleep
================================

在手机上直接打开
1. 点开 index.html，即可使用完整界面。
2. 如果文件管理器无法加载同目录的样式或脚本，点开「单文件版.html」。
3. 首次使用：左上角菜单 → 底部「本地账号」，打开独立设置页，填写 DeepSeek API Key。
4. 点击「导入 DeepSeek ZIP」，选择官方导出包；也可以在侧边栏顶部点导入按钮。
5. 想先体验导入流程，可以选「示例数据.zip」；应用启动时不会自动加载任何示例。
6. 顶部标题右侧的「聊天 / 工作」可以切换模式。工作模式支持「结果 / 轨迹」，
   轨迹里包含任务清单、终端命令与可下载的文件；HTML/SVG 文件可以直接预览。
7. 输入框左侧可以切换模型；输入 / 可以使用快捷指令。上传 HTML、代码、文本时
   会本地识别并加入上下文；图片、PDF、Word、PPT、Excel、电子书会通过 Files API 解析。
8. 设置页可以切换中文 / English / 日本語，也可以打开内置音乐播放器。
9. Android 原生包装在 Android/ 目录，提供文件权限、Root/Shizuku 请求和命令执行桥。
10. 纯手机打包请看 Android/BUILD_ON_PHONE.md：DSH-plugin-android-apk、
    GitHub Actions 云构建、AndroidIDE。Android 工程里的 .github 工作流可直接用。

说明
- 对话保存在浏览器本地，不上传服务器。
- API Key 仅保存在当前浏览器。
- 支持 DeepSeek 官方 export_format_version 3 归档，并兼容常见 JSON 导出。
- 文件可能由 DeepSeek Files API 解析，需网络和有效 API Key；二进制文件解析时自动使用 Flash 模型。
- 分享微信/QQ 会调起系统分享面板；系统不支持时会自动复制内容。
- 音乐在线试听来自 iTunes Search API；本地上传歌曲仅本次会话有效。
- Android 原生包装使用 Java/XML/WebView，详细构建与安全说明见 Android/README.md。
- 建议使用最新版 Chrome / Edge / Safari。部分手机自带文件预览器不支持脚本，请用浏览器打开。

源码与二次开发在「源码」目录，运行方式见其中的 README.md。
`)
if (existsSync(path.join(root, 'package-lock.json'))) cpSync(path.join(root, 'package-lock.json'), path.join(releaseRoot, '源码', 'package-lock.json'))
const sourceDir = path.join(releaseRoot, '源码')
await mkdir(sourceDir, { recursive: true })
for (const item of ['src', 'scripts', 'samples', 'public', 'android']) {
  cpSync(path.join(root, item), path.join(sourceDir, item), { recursive: true })
}
for (const item of ['package.json', 'vite.config.js', 'tailwind.config.js', 'postcss.config.js', 'README.md']) {
  cpSync(path.join(root, item), path.join(sourceDir, item))
}
if (existsSync(path.join(root, 'docs'))) {
  await mkdir(path.join(releaseRoot, '预览'), { recursive: true })
  const previewLabels = {
    'preview-empty.png': '空白对话.png',
    'preview-chat.png': '对话与Token.png',
    'preview-work.png': '工作轨迹.png',
    'preview-file.png': '文件预览.png',
    'preview-music.png': '音乐播放器.png',
    'preview-settings.png': '设置页.png',
    'preview-sidebar.png': '多选会话.png',
  }
  for (const [name, label] of Object.entries(previewLabels)) {
    if (existsSync(path.join(root, 'docs', name))) {
      cpSync(path.join(root, 'docs', name), path.join(releaseRoot, '预览', label))
    }
  }
}
// Android WebView wrapper with the same built web assets.
await mkdir(path.join(releaseRoot, 'Android', 'app', 'src', 'main', 'assets', 'www'), { recursive: true })
cpSync(path.join(root, 'android'), path.join(releaseRoot, 'Android'), { recursive: true })
for (const name of ['index.html', 'app.js', 'styles.css', 'logo.svg']) {
  cpSync(path.join(releaseRoot, name), path.join(releaseRoot, 'Android', 'app', 'src', 'main', 'assets', 'www', name))
}
// Source entry HTML (not the built root one).
cpSync(path.join(root, 'index.html'), path.join(sourceDir, 'index.html'))
await rm(bundlePath, { force: true })
console.log('release/DeepSleep ready')
