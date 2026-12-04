# 外接生成 API 客户端（imagegen）

纯前端、零依赖的图片 / 视频生成客户端层。只负责配置、请求、尺寸换算、轮询和错误翻译，不包含任何 React 组件。

- 逻辑：`src/lib/imagegen.js`
- 预设：`src/lib/genPresets.js`
- localStorage key：`dsc.gen.config`

> 注意：API Key 保存在 localStorage 并由浏览器直接请求服务商，任何能执行 JS 的页面脚本都可能读到它。只建议在个人设备使用，不要把带 key 的构建产物公开部署。

---

## 1. 配置

`loadGenConfig()` 会把存档与当前服务商预设合并，因此缺字段、旧版本存档、损坏的 JSON 都不会抛错，而是回退到默认值。`saveGenConfig(config)` 会先做同样的规范化再写入。

```js
import { loadGenConfig, saveGenConfig, GEN_PRESETS, getPreset } from '../lib/imagegen.js'

saveGenConfig({
  provider: 'siliconflow',
  image: {
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiKey: 'sk-...',
    model: 'Kwai-Kolors/Kolors',
    sizeField: 'image_size', // 'size' | 'image_size' | 'aspect_ratio'
  },
  video: {
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiKey: '', // 留空时自动复用 image.apiKey
    model: 'Wan-AI/Wan2.1-T2V-14B-720P',
  },
  enabled: true, // 总开关；false 时 hasImageGen / hasVideoGen 都返回 false
})
```

localStorage 中的实际内容：

```json
{
  "provider": "siliconflow",
  "image": {
    "baseUrl": "https://api.siliconflow.cn/v1",
    "apiKey": "sk-...",
    "model": "Kwai-Kolors/Kolors",
    "sizeField": "image_size"
  },
  "video": {
    "baseUrl": "https://api.siliconflow.cn/v1",
    "apiKey": "",
    "model": "Wan-AI/Wan2.1-T2V-14B-720P"
  },
  "enabled": true
}
```

`baseUrl` 可以写到 `/v1`，也可以直接粘贴完整端点（`/images/generations`、`/videos/generations`、`/video/submit`），内部会去掉重复路径再拼接。

`GEN_PRESETS` 每项结构：

```js
{
  id, name, note, docs,
  image: { baseUrl, model, sizeField, responseFormat }, // responseFormat: 'url' | 'b64_json'
  video?: { baseUrl, model }
}
```

`getPreset(id)` 找不到时回退到第一个预设（OpenAI）。

---

## 2. 导出的 API

```js
// 配置
loadGenConfig(): GenConfig
saveGenConfig(config): void
GEN_PRESETS: GenPreset[]
getPreset(id): GenPreset

// 图片：一次 await 拿到最终结果
generateImage(
  { prompt, aspect = '1:1', n = 1, seed, negativePrompt },
  { signal }?
): Promise<{ images: Array<{ url?, base64?, mime }>, raw: object }>

// 视频：提交 + 轮询
generateVideo(
  { prompt, aspect = '9:16', duration = 5, imageUrl },
  { onProgress, signal }?
): Promise<{ videoUrl: string, raw: object }>

// 只查询一次任务状态（不循环）
pollVideo({ taskId, provider, onProgress, signal }?)
  : Promise<{ status: 'pending'|'running'|'done'|'failed', videoUrl?, message? }>

// 能力探测
hasImageGen(): boolean
hasVideoGen(): boolean

// 错误翻译
describeGenError(error): string

// 展示与下载
toDisplayUrl(item): string
downloadVideo(videoUrl, { signal }?): Promise<{
  downloadable: boolean,
  blob: Blob | null,
  url: string,        // downloadable=true 时是 blob: URL，否则是原始 URL
  sourceUrl: string,
  mime: string,
  message?: string,
}>
releaseObjectUrl(url): void
```

`toDisplayUrl(item)` 的规则：有 `url` 原样返回；只有 base64 时拼成 `data:<mime>;base64,...`，并按 `mime + base64` 缓存最近 64 条，避免重复拼接大字符串。base64 没有 MIME 时会根据文件头识别 PNG / JPEG / GIF / WebP / BMP。

`generateImage` 的 `aspect` 除了 `1:1`、`4:5`、`3:4`、`16:9`、`9:16`，也接受直接写死的尺寸（如 `'1024x1536'`）和别名 `square` / `portrait` / `landscape`。

`seed`、`negativePrompt` 只在支持它们的服务商（硅基流动、自定义网关）上发送，其他服务商静默忽略，不会破坏请求。

---

## 3. 各服务商差异

| provider | 图片 Base URL | 默认图片模型 | 尺寸字段 | 返回形式 | 视频协议 |
| --- | --- | --- | --- | --- | --- |
| `openai` | `https://api.openai.com/v1` | `gpt-image-1` | `size` | `data[].b64_json`（gpt-image 固定 base64） | 不支持 |
| `siliconflow` | `https://api.siliconflow.cn/v1` | `Kwai-Kolors/Kolors` | `image_size` | `images[].url` | `/video/submit` + `/video/status` |
| `zhipu` | `https://open.bigmodel.cn/api/paas/v4` | `cogview-3-flash` | `size` | `data[].url` | `/videos/generations` + `/async-result/{id}` |
| `modelscope` | `https://api-inference.modelscope.cn/v1` | `Qwen/Qwen-Image` | `size` | 同步 `data[]` 或异步任务 | `/videos/generations` + `/tasks/{id}` |
| `custom` | 自填 | 自填 | 默认 `size`，可改 | 按 OpenAI 兼容格式解析 | 先试 `/video/submit`，再试 `/videos/generations` |

### 3.1 OpenAI / OpenAI 兼容网关

请求：

```http
POST {baseUrl}/images/generations
Authorization: Bearer <key>
Content-Type: application/json

{ "model": "gpt-image-1", "prompt": "...", "size": "1024x1024", "n": 1 }
```

- `gpt-image-1` 固定返回 base64，不传 `response_format`；`dall-e-*` 才带 `response_format`。
- `dall-e-3` 只支持 `1024x1024`、`1792x1024`、`1024x1792`，代码会按模型名自动换成这组尺寸；同时 `n` 会被夹取为 1。
- 官方接口通常不允许浏览器跨域，直接在前端调用容易得到 CORS 失败；建议用允许 CORS 的兼容网关，把 `baseUrl` 指到网关并选 `custom`。
- 没有视频能力；`hasVideoGen()` 返回 `false`。

### 3.2 硅基流动（SiliconFlow）

图片：

```http
POST {baseUrl}/images/generations
{ "model": "Kwai-Kolors/Kolors", "prompt": "...", "image_size": "1024x1024", "batch_size": 1 }
```

- 尺寸字段是 `image_size`，**不是** `size`；数量字段是 `batch_size`，**不是** `n`。
- 返回 `{ "images": [{ "url": "..." }] }`，不是 OpenAI 的 `data[]`（解析器两种都兼容）。
- 支持 `negative_prompt` 和 `seed`。
- `image_size` 只接受若干固定值，代码已按比例映射：`1:1 → 1024x1024`、`4:5 / 3:4 → 960x1280`、`16:9 → 1280x720`、`9:16 → 720x1280`。

视频：

```http
POST {baseUrl}/video/submit
{ "model": "Wan-AI/Wan2.1-T2V-14B-720P", "prompt": "...", "image_size": "720x1280" }

POST {baseUrl}/video/status
{ "requestId": "..." }
```

- 状态值：`InQueue` / `InProgress` / `Succeed` / `Failed`。
- 视频地址在 `results.videos[0].url`。
- 官方文档的查询接口是 **POST** `/video/status`（body 传 `requestId`）；旧部署可能只支持 GET `?requestId=`，代码在 404/405 时会自动回退一次。
- 提交参数只支持 `image_size` 的 `1280x720` / `720x1280` / `960x960` 三档，**没有 duration 参数**，`duration` 会被忽略。
- 视频结果 URL 有时效，生成后请尽快下载或转存。

### 3.3 智谱（Zhipu / BigModel）

图片：

```http
POST {baseUrl}/images/generations
{ "model": "cogview-3-flash", "prompt": "...", "size": "1024x1024" }
```

- 返回 `data[].url`。
- 一次固定 1 张，`n` 会被忽略。
- 支持尺寸：`1024x1024`、`768x1344`、`864x1152`、`1344x768`、`1152x864`、`1440x720`、`720x1440`，代码已映射到这套值。

视频：

```http
POST {baseUrl}/videos/generations
{ "model": "cogvideox-3", "prompt": "...", "size": "1080x1920", "duration": 5 }

GET {baseUrl}/async-result/{id}
```

- 提交返回 `id`；查询返回 `task_status`：`SUCCESS` / `FAIL` / `PROCESSING`。
- 视频地址在 `video_result[].url`。
- CogVideoX-3 只支持 5 秒或 10 秒，代码会把 `duration >= 8` 归一到 10，其余归一到 5。
- 图片接口和视频接口共用同一个 Base URL 和 Key。

### 3.4 魔搭 ModelScope

图片：

```http
POST {baseUrl}/images/generations
Authorization: Bearer <key>
X-ModelScope-Async-Mode: true

{ "model": "Qwen/Qwen-Image", "prompt": "...", "size": "1024x1024" }
```

- 必须带 `X-ModelScope-Async-Mode: true`；否则容易被拒绝。
- 提交可能直接返回图片，也可能只返回任务 ID。任务 ID 可能在响应体（`task_id` / `data.task_id`），也可能在响应头 `X-ModelScope-Task-Id`。
- 异步时查询 `GET {baseUrl}/tasks/{task_id}`，同样带异步头；图片结果在 `output_images`，视频在 `output_videos`。
- `generateImage` 内部会帮你轮询（2 秒 → 3 秒 → 5 秒，最多 3 分钟），调用方仍然只 `await` 一次。
- 免费额度有并发 / 频率限制，429 很常见。

视频：

```http
POST {baseUrl}/videos/generations
{ "model": "Wan-AI/Wan2.1-T2V-14B", "prompt": "...", "size": "720x1280" }
```

- 同样的异步模式和 `/tasks/{id}` 查询。
- `duration` 未发送。

### 3.5 自定义 / 兼容网关（custom）

- 默认按 OpenAI 兼容格式：`POST {baseUrl}/images/generations`，body 含 `model`、`prompt`、`size`、`n`、`response_format`。
- 如果网关要求 `image_size` 或 `aspect_ratio`，把配置里的 `image.sizeField` 改成对应值即可，不需要改代码。
- 图片数量上限按 4 处理。
- 视频会先尝试 `POST {baseUrl}/video/submit`（硅基流动风格），如果返回 404/405 再尝试 `POST {baseUrl}/videos/generations`（智谱风格）；任务 ID 会带 `sf:` / `zp:` 前缀，`pollVideo` 能据此判断查询方式。
- 网关需要正确响应 CORS 预检（`OPTIONS`），否则浏览器端一定失败。

---

## 4. 尺寸换算

换算流程：

1. 把 `aspect` 归一化（`square` / `portrait` / `landscape` 等别名会转换）。
2. 优先查该服务商的固定尺寸表；不在表里的比例按短边 1024（视频 1280）等比计算。
3. 长边超过服务商 `maxSide` 时等比缩回；所有边长取 8 的倍数，最小 256。
4. 显式传入 `'1024x1536'` 这样的尺寸时，同样会被夹取，不会被原样透传。

图片各比例实际发送值：

| aspect | openai (gpt-image-1) | openai (dall-e-3) | siliconflow | zhipu | modelscope / custom |
| --- | --- | --- | --- | --- | --- |
| `1:1` | 1024x1024 | 1024x1024 | 1024x1024 | 1024x1024 | 1024x1024 |
| `4:5` | 1024x1536 | 1024x1792 | 960x1280 | 864x1152 | 1024x1280 |
| `3:4` | 1024x1536 | 1024x1792 | 960x1280 | 864x1152 | 1024x1368 |
| `16:9` | 1536x1024 | 1792x1024 | 1280x720 | 1440x720 | 1536x864 |
| `9:16` | 1024x1536 | 1024x1792 | 720x1280 | 720x1440 | 864x1536 |

视频各比例实际发送值：

| aspect | siliconflow / modelscope | zhipu / custom |
| --- | --- | --- |
| `1:1` | 960x960 | 1080x1080 |
| `4:5` | 720x1280 | 1080x1350 |
| `3:4` | 720x1280 | 1080x1440 |
| `16:9` | 1280x720 | 1920x1080 |
| `9:16` | 720x1280 | 1080x1920 |

如果服务商报尺寸不合法，把 `aspect` 换成它支持的固定比例即可，或在自定义配置里直接传 `'1024x1024'` 这类尺寸。

---

## 5. curl 示例

### OpenAI 图片

```bash
curl https://api.openai.com/v1/images/generations \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"gpt-image-1","prompt":"一只戴着宇航头盔的橘猫","size":"1024x1024","n":1}'
```

### 硅基流动图片

```bash
curl https://api.siliconflow.cn/v1/images/generations \
  -H "Authorization: Bearer $SILICONFLOW_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"Kwai-Kolors/Kolors","prompt":"赛博朋克夜市","image_size":"1024x1024","batch_size":1}'
```

### 硅基流动视频（提交 + 查询）

```bash
curl -X POST https://api.siliconflow.cn/v1/video/submit \
  -H "Authorization: Bearer $SILICONFLOW_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"Wan-AI/Wan2.1-T2V-14B-720P","prompt":"海浪拍打礁石，黄昏","image_size":"1280x720"}'

curl -X POST https://api.siliconflow.cn/v1/video/status \
  -H "Authorization: Bearer $SILICONFLOW_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"requestId":"<上一步返回的 requestId>"}'
```

### 智谱图片

```bash
curl https://open.bigmodel.cn/api/paas/v4/images/generations \
  -H "Authorization: Bearer $ZHIPU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"cogview-3-flash","prompt":"水墨山水","size":"1024x1024"}'
```

### 智谱视频（提交 + 查询）

```bash
curl -X POST https://open.bigmodel.cn/api/paas/v4/videos/generations \
  -H "Authorization: Bearer $ZHIPU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"cogvideox-3","prompt":"一只猫在窗台看雨","size":"1080x1920","duration":5}'

curl https://open.bigmodel.cn/api/paas/v4/async-result/<任务 id> \
  -H "Authorization: Bearer $ZHIPU_API_KEY"
```

### 魔搭 ModelScope 图片（异步 + 查询）

```bash
curl -X POST https://api-inference.modelscope.cn/v1/images/generations \
  -H "Authorization: Bearer $MODELSCOPE_API_KEY" \
  -H "X-ModelScope-Async-Mode: true" \
  -H "Content-Type: application/json" \
  -d '{"model":"Qwen/Qwen-Image","prompt":"雨后的江南小镇","size":"1024x1024"}'

curl https://api-inference.modelscope.cn/v1/tasks/<task_id> \
  -H "Authorization: Bearer $MODELSCOPE_API_KEY" \
  -H "X-ModelScope-Async-Mode: true"
```

### 自定义兼容网关

```bash
curl https://your-gateway.example.com/v1/images/generations \
  -H "Authorization: Bearer $GATEWAY_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"flux-schnell","prompt":"未来城市","size":"1024x1024","n":1,"response_format":"url"}'
```

---

## 6. 错误映射

所有错误都继承自 `Error`（`GenError`），带 `code`、`status`、`detail` 字段；`describeGenError()` 会返回下面的中文说明，并在有服务端信息时追加「服务端信息：...」。

| code | 触发场景 | 中文提示 |
| --- | --- | --- |
| `DISABLED` | `enabled === false` | 外接生成功能已关闭，请先在设置中开启。 |
| `UNSUPPORTED` | 服务商没有该能力 | 当前服务商不支持这项生成能力，请切换服务商。 |
| `NO_KEY` | 未配置 key | 尚未配置 API Key，请先在设置中填写。 |
| `NO_CONFIG` | baseUrl / model 为空 | 生成接口配置不完整，请检查 Base URL 和模型名称。 |
| `NO_PROMPT` | 提示词为空 | 请先输入提示词。 |
| `BAD_ARGUMENT` | 缺少任务 ID 等 | 调用参数不完整。 |
| `STORAGE` | localStorage 写入失败 | 配置保存失败：浏览器禁用了 localStorage，或存储空间已满。 |
| `AUTH` | HTTP 401 | API Key 无效或已过期，请重新填写。 |
| `QUOTA` | HTTP 402 | 账户余额不足或额度已用尽，请充值后再试。 |
| `FORBIDDEN` | HTTP 403 | 当前 API Key 没有该模型或接口的权限。 |
| `RATE_LIMIT` | HTTP 429 | 请求太频繁或触发限流，请稍后再试。 |
| `BAD_REQUEST` | HTTP 400 / 405 / 409 / 422 | 请求参数被服务端拒绝，请检查模型名、尺寸和提示词。 |
| `NOT_FOUND` | HTTP 404 | 接口地址不存在，请检查 Base URL 是否包含正确的版本路径（如 `/v1`）。 |
| `TOO_LARGE` | HTTP 413 | 请求内容过大，请降低图片数量或尺寸。 |
| `TIMEOUT` | 图片 90s / 视频提交 30s / 轮询 30s / 总轮询 10 分钟 | 请求超时，请检查网络后重试。 |
| `CORS` | fetch 抛 `TypeError`（浏览器读不到响应） | 该接口不允许浏览器跨域，请换用支持 CORS 的网关。 |
| `NETWORK` | `navigator.onLine === false` | 网络连接失败，请检查网络或代理设置。 |
| `SERVER` | HTTP 5xx | 服务端暂时异常，请稍后重试。 |
| `BAD_RESPONSE` | 成功状态但不是 JSON | 接口返回的不是合法 JSON，请确认 Base URL 指向的是 API 而不是网页。 |
| `NO_RESULT` | 成功但没有图片 / 视频 | 接口调用成功，但没有解析到图片或视频。 |
| `TASK_FAILED` | 异步任务失败 | 生成任务失败（附服务端原因）。 |
| `UNKNOWN` | 其他 | 生成失败，请稍后重试。 |

取消操作会抛出 `name === 'AbortError'` 的错误，`describeGenError()` 返回「操作已取消。」，与浏览器 `fetch` 的行为一致。

HTTP 状态映射优先看状态码；`error.message` / `message` / `msg` / `detail` / `errors.message` 会被提取为 `detail` 一并展示。

---

## 7. 轮询、取消与下载

`generateVideo` 内部流程：

1. 提交任务（30 秒超时），先回调 `onProgress(0.02)` 和 `onProgress(0.05)`。
2. 查询一次状态；未完成时间隔依次为 2 秒、5 秒、8 秒、8 秒……。
3. 每次查询后回调进度：优先用服务商返回的 `progress`，否则按已等待时长估算，封顶 0.95。
4. 完成时回调 `onProgress(1)`，返回 `{ videoUrl, raw }`；失败抛 `TASK_FAILED`；超过 10 分钟抛 `TIMEOUT`。
5. 外部 `AbortSignal` 在提交、轮询、退避等待的任一阶段都能立即取消。

```js
const controller = new AbortController()

try {
  const { videoUrl } = await generateVideo(
    { prompt: '夜晚的海边公路', aspect: '9:16', duration: 5 },
    {
      signal: controller.signal,
      onProgress: (value) => console.log(`${Math.round(value * 100)}%`),
    },
  )

  const file = await downloadVideo(videoUrl)
  // file.downloadable === true  → file.url 是 blob: URL，可触发下载
  // file.downloadable === false → 回退为原始 URL，可直接给 <video src>
} catch (error) {
  console.warn(describeGenError(error))
}

// 取消
controller.abort()
```

`downloadVideo` 只在 CORS 允许时返回 Blob；不允许时不抛错，而是返回 `{ downloadable: false, url: 原始视频地址 }`，并带一条中文 `message`，UI 可以直接把原始地址塞进 `<video src>` 播放。

如果创建了 blob URL，组件卸载时调用 `releaseObjectUrl(file.url)` 释放内存。

---

## 8. 接入示例

```jsx
import { useEffect, useState } from 'react'
import {
  describeGenError,
  generateImage,
  hasImageGen,
  toDisplayUrl,
} from '../lib/imagegen.js'

export function useImageGen() {
  const [images, setImages] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(prompt, aspect) {
    if (!hasImageGen()) {
      setError('请先在设置中配置图片生成 API Key')
      return
    }
    setBusy(true)
    setError('')
    try {
      const { images: result } = await generateImage({ prompt, aspect })
      setImages(result.map(toDisplayUrl))
    } catch (err) {
      setError(describeGenError(err))
    } finally {
      setBusy(false)
    }
  }

  return { images, error, busy, run }
}
```

> UI 自己的提交按钮、下拉框、进度条、下载按钮不在本库范围内。
