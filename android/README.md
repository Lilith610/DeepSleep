# DeepSleep Android WebView 包装

这个目录是给 Web 版准备的 Android 外壳，使用 Java + XML + WebView。它把 `app.js`、`styles.css`、`index.html` 放进 `app/src/main/assets/www/`，因此可以继续复用 Web UI。

## 已包含

- `MainActivity.java`：WebView、文件选择器、麦克风权限、返回键、系统安全区适配。
- `DeviceBridge.java`：通过 `window.DeepSleepAndroid` 暴露原生桥。
- `AndroidManifest.xml`、`activity_main.xml`、`themes.xml`、`strings.xml`。
- 启动图标（由睡鲸 SVG 生成的各密度 mipmap）。
- Shizuku API 依赖；需要设备上安装 Shizuku 并授权。
- Root 命令桥：使用已授权的 `su` 执行；不会自动执行模型生成的命令，必须在前端确认。

## 构建

1. 用 Android Studio 打开 `Android/` 目录。
2. 等待 Gradle 同步。若无法下载 Shizuku 依赖，可先注释掉 `DeviceBridge` 里的 Shizuku 代码和 `app/build.gradle` 中两条 Shizuku 依赖，再构建仅 Root 版本。
3. 连接手机，点击 Run 安装。
4. 应用会加载 `app/src/main/assets/www/index.html`。

当前发布包已经自动填入 Web 资源；修改 Web 端后重新运行根目录的 `npm run release` 即可同步。

## 权限说明

- 文件选择器使用 Android SAF，不要求读取整个存储；用户手动选择文件。
- `MANAGE_EXTERNAL_STORAGE` 由设置页的「文件访问权限」按钮打开系统授权页。
- Root：需要设备已 Root，并且 Root 管理器给 DeepSleep 授予 `su` 权限。设置页会显示状态。
- Shizuku：先安装并启动 Shizuku，通过无线调试启动服务，然后在 DeepSleep 设置页点击「请求 Shizuku」授权。
- 工作模式终端卡里的「在设备上运行」需要用户二次确认；命令将有现有 Root 或 Shizuku 权限。

## JS 桥协议

Android 注入：

```js
window.DeepSleepAndroid.isAvailable()
window.DeepSleepAndroid.getStatus() // {"root":bool,"shizuku":bool,"storage":bool,"sdk":int}
window.DeepSleepAndroid.requestStorageAccess()
window.DeepSleepAndroid.checkRoot()
window.DeepSleepAndroid.requestShizuku()
window.DeepSleepAndroid.runCommand(command, preferRoot)
window.DeepSleepAndroid.writeTextFile(path, content)
```

异步结果通过：

```js
window.DeepSleepNativeEvent = (jsonString) => { ... }
```

事件类型：`root-check`、`shizuku-permission`、`command-result`。

## 安全提示

- 不要在不信任的模型输出上直接点运行；本工程只提供带用户确认的桥，不替你判断命令安全性。
- 修改系统文件、格式化分区等操作风险极高。请先备份。
- 普通浏览器版无法获得 Root/Shizuku；仍可使用工作模式生成文件并在 App 内预览、下载。
