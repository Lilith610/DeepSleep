import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import path from 'node:path'

const dist = path.resolve('dist')
const assets = path.join(dist, 'assets')
const jsFile = readdirSync(assets).find((name) => /^index-.*\.js$/.test(name))
const cssFile = readdirSync(assets).find((name) => /^index-.*\.css$/.test(name))
if (!jsFile || !cssFile) throw new Error('请先运行 vite build 生成 dist')

const jsPath = path.join(assets, jsFile)
const cssPath = path.join(assets, cssFile)
// vite 产物已经是单文件 IIFE，直接内联即可。
// 之前用 esbuild 二次 --format=iife 重打包会打乱顶层 const 的初始化顺序，
// 在部分 WebView 上触发 "Cannot access 'xx' before initialization"。

const sourceHtml = await readFile(path.join(dist, 'index.html'), 'utf8')
const css = await readFile(cssPath, 'utf8')
const js = (await readFile(jsPath, 'utf8')).replaceAll('</script', '<\\/script')
const logo = await readFile(path.join(dist, 'logo.svg'), 'utf8')
const logoUri = `data:image/svg+xml;base64,${Buffer.from(logo).toString('base64')}`

const overlay = String.raw`(function () {
  function show(message) {
    try {
      var box = document.getElementById('ds-crash');
      if (!box) {
        box = document.createElement('pre');
        box.id = 'ds-crash';
        box.style.cssText = 'position:fixed;inset:0;z-index:99999;margin:0;padding:18px;'
          + 'background:#101216;color:#ff8b8b;font:12px/1.6 ui-monospace,monospace;'
          + 'white-space:pre-wrap;overflow:auto;';
        document.body.appendChild(box);
      }
      box.textContent = 'DeepSleep 启动失败\n\n' + message + '\n\n把这段截图发给我就能定位。';
    } catch (e) { /* ignore */ }
  }
  window.addEventListener('error', function (event) {
    var target = event.target;
    if (target && target !== window && target.tagName) {
      show('资源加载失败：' + target.tagName + ' ' + (target.src || target.href || ''));
      return;
    }
    var stack = (event.error && event.error.stack) || '';
    try { console.error('[ds-crash] ' + (event.message || '') + '\n' + stack + '\nUA=' + navigator.userAgent); } catch (e) {}
    show((event.message || '未知错误') + '\n' + stack);
  }, true);
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    show('未处理的 Promise 异常：' + ((reason && (reason.stack || reason.message)) || reason));
  });
})();`

let html = sourceHtml
  .replace(/<link rel="stylesheet"[^>]*>/, '')
  .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" type="image/svg+xml" href="${logoUri}" />`)
  .replace(/<script type="module"[^>]*><\/script>/, '')
  .replace('</head>', () => `  <style>${css}</style>\n  </head>`)
  .replace('<div id="root"></div>', () => `<div id="root"></div>
    <script>${overlay}</script>
    <script type="module">${js}</script>`)

html = html.replace(/<link rel="modulepreload"[^>]*>/g, '')
await mkdir('standalone', { recursive: true })
await writeFile(path.join('standalone', 'DeepSleep.html'), html)
console.log('standalone/DeepSleep.html')
