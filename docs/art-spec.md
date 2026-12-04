# AI 视觉脚本规范（art-spec v1）

> 这是给模型看的格式说明。工作模式没有扩散模型，「生成图片 / 视频」时**只输出一段 JSON**，
> 前端用 Canvas 按这份规范实时渲染。照着写就能得到排版干净、有光效和颗粒质感的成品。

## 0. 输出约定

- 只输出**一个**以 `dsh-art` 标记的代码块（三个反引号 + `dsh-art`），里面是完整的 JSON 对象；客户端只识别这种块，不要加注释、不要用 HTML / Markdown。
- 如果用户要的是照片级真实画面，请改用 `{"kind":"image","prompt":"..."}` 走外接生图接口，那不属于本规范。
- 一次生成一张图或一段视频，对应一个 spec。
- 所有文本都是纯文本，可以用 `\n` 手动换行（标题建议 1–3 行，正文让渲染器自动换行）。
- 缺字段、类型不对、未知字段都不会报错：渲染器会补默认值、忽略未知内容。
- 整个 JSON 建议控制在 1.5KB 以内，词藻服务于排版，不要塞长段落。

## 1. 顶层字段

| 字段 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `kind` | `"image"` \| `"video"` | 否 | `"image"` | 视频会额外启用动画与录制 |
| `title` | string | 建议 | `""` | 主标题，大号粗体、负字距、自动换行 |
| `subtitle` | string | 否 | `""` | 副标题，小号、低对比度 |
| `palette` | string[] | 建议 | 品牌蓝紫青 | 3–5 个十六进制色，`palette[0]` 是底色，其余用于光斑、强调色 |
| `background` | string | 否 | `"gradient"` | `gradient` / `mesh` / `noise` / `grid` / `none` |
| `blocks` | object[] | 建议 | `[]` | 内容块，按数组顺序纵向排布，最多 24 个（建议 3–6 个） |
| `effects` | string[] | 否 | `["grain","vignette"]` | `grain` / `bloom` / `vignette` / `scanline` |
| `aspect` | string | 否 | `"1:1"` | `"1:1"` / `"4:5"` / `"16:9"` / `"9:16"` |
| `fps` | number | 否 | `30` | 仅视频，12–60 |
| `duration` | number | 否 | `5` | 仅视频，3–8 秒 |
| `motion` | string | 否 | `"reveal"` | 仅视频：`drift` / `parallax` / `reveal` / `loop` |

### palette 怎么选

- 底色要能撑住白字或黑字：深色系底（如 `#0b0f1a`）配亮色点缀最稳。
- 3 个色就够：**深底 + 一个饱和强调色 + 一个辅助色**。例如 `["#0b1020", "#4d6bfe", "#38d9f5"]`。
- 浅色海报也可以：底色亮度高时文字会自动变深色，例如 `["#f4efe6", "#c98b52", "#1f2937"]`。
- 避免 3 个颜色都接近灰色，会显得脏。

### background 选项

| 值 | 效果 | 适合 |
| --- | --- | --- |
| `gradient` | 柔和斜向渐变 + 光斑 | 通用、最稳 |
| `mesh` | 更多 mesh 光斑，颜色更丰富 | 科技、音乐、潮流 |
| `noise` | 低光斑 + 明显颗粒 | 胶片、纪实 |
| `grid` | 网格 + 光斑 | 数据、工程、未来感 |
| `none` | 纯底色 | 极简、杂志封面 |

### effects 选项

| 值 | 效果 | 备注 |
| --- | --- | --- |
| `grain` | 细颗粒噪点（overlay / soft-light） | 提升质感，默认开 |
| `bloom` | 模糊光斑加亮 | 只在静态图生效，视频会自动跳过 |
| `vignette` | 四角压暗 | 默认开 |
| `scanline` | 细横扫描线 | 屏幕 / 赛博感 |

## 2. 内容块（blocks）

每个块都是一个对象，公共可选字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `type` | string | 必填，见下表 |
| `align` | `"left"` \| `"center"` \| `"right"` | 默认 `left` |
| `color` | hex string | 覆盖该块的主文字色 |
| `accent` | hex string | 覆盖强调色（quote 竖条、list 圆点、shape 填充） |
| `opacity` | number | 0.08–1，整体透明度 |
| `w` | number | shape 宽度占内容区比例，0.02–1 |
| `h` | number | shape 高度比例，0.005–1 |

### `heading` 小标题

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `text` | string | 标题文字 |

### `text` 正文

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `text` | string | 正文，行高 1.7，自动中英文混排换行 |

### `quote` 引语卡片

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `text` | string | 引语内容 |
| `accent` | hex | 左侧竖条颜色 |

### `stat` 数据

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `value` | string | 大数字，如 `"92"`、`"3.2"`、`"98%"`，过长会自动缩字号 |
| `unit` | string | 单位，如 `"°C"`、`"ms"`、`"x"`，小号显示 |
| `label` | string | 数字下方说明 |
| `hint` | string | 更小的补充说明 |

### `list` 列表

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `items` | string[] | 列表项，2–6 条最佳；也接受 `"a\nb"` 字符串 |
| `ordered` | boolean | `true` 显示 `01 / 02`，默认圆点 |

### `badge` 标签胶囊

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `text` | string | 单个标签 |
| `items` | string[] | 多个标签，自动换行排列（优先于 `text`） |

### `shape` 几何装饰

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `shape` | string | `line` / `bar` / `circle` / `ring` / `triangle` / `wave` / `dots`，默认 `line` |
| `w` | number | 宽度比例，默认 0.18（`line`、`wave` 默认占满） |
| `h` | number | 高度比例，不同形状有各自默认值 |
| `color` / `accent` | hex | 填充色 |

`shape` 不是留白工具：`line` 当分割线、`bar` 当色块、`circle` / `ring` 当光球，别滥用。

## 3. 渲染器规则（写 spec 时要知道）

- 标题字号最大、正文次之，**自动按顺序纵向排布**，整体垂直居中；放不下时最多缩 12 次字号，所以内容宁少勿多。
- 中英文按字符 + 单词混合换行，行首标点不会掉到下一行。
- 图片默认导出 1080 宽、2 倍像素；视频默认 720 宽实时录制。
- 视频的文字是**逐行上浮 + 淡入**，背景按 `motion` 位移；3–8 秒结束。
- 文字颜色随底色亮度自动切换黑 / 白，不需要手写文字色。
- `bloom` 在视频里会被跳过（性能），静态图会保留。

## 4. 示例一：静态图（4:5 咖啡海报）

```dsh-art
{
  "kind": "image",
  "title": "把夜色\n调成一杯咖啡",
  "subtitle": "DEEP NIGHT ROAST · 03:00 AM",
  "palette": ["#1b120c", "#c98b52", "#f2d6a2", "#6b3f24"],
  "background": "mesh",
  "aspect": "4:5",
  "effects": ["grain", "bloom", "vignette"],
  "blocks": [
    { "type": "badge", "text": "SINCE 2019 · 手冲实验室" },
    { "type": "heading", "text": "深烘 · 曼特宁" },
    {
      "type": "text",
      "text": "当城市安静下来，油脂在 92°C 的水里慢慢展开。苦是底色，回甘是留给深夜的礼物。"
    },
    { "type": "quote", "text": "好咖啡不需要解释，只需要一段不被打扰的时间。" },
    { "type": "stat", "value": "92", "unit": "°C", "label": "冲煮水温", "hint": "1:15 粉水比 · 三段注水" },
    { "type": "shape", "shape": "line", "w": 1 }
  ]
}
```

## 5. 示例二：视频（9:16 竖屏动态海报）

```dsh-art
{
  "kind": "video",
  "title": "LUMEN 01",
  "subtitle": "A quiet study in light and motion",
  "palette": ["#0a1026", "#4d6bfe", "#38d9f5", "#a78bfa"],
  "background": "grid",
  "aspect": "9:16",
  "effects": ["grain", "scanline", "vignette"],
  "fps": 30,
  "duration": 6,
  "motion": "parallax",
  "blocks": [
    { "type": "badge", "items": ["NEW", "2025", "实验影像"] },
    { "type": "heading", "text": "让光，循着轨迹生长" },
    {
      "type": "text",
      "text": "每一帧都由代码计算：光斑视差、颗粒噪点、逐行浮现的文字。"
    },
    { "type": "list", "items": ["零素材 · 纯 Canvas 渲染", "720p / 30fps 实时录制", "3–8 秒完成"] },
    { "type": "stat", "value": "6", "unit": "s", "label": "LOOP LENGTH", "hint": "可调 3–8 秒" },
    { "type": "shape", "shape": "wave", "w": 1 }
  ]
}
```

## 6. 快速模板（直接替换内容）

```dsh-art
{
  "kind": "image",
  "title": "一句话主张",
  "subtitle": "副标题 / 日期 / 英文点缀",
  "palette": ["#0b1020", "#4d6bfe", "#38d9f5"],
  "background": "gradient",
  "aspect": "1:1",
  "effects": ["grain", "vignette"],
  "blocks": [
    { "type": "badge", "text": "标签" },
    { "type": "heading", "text": "小标题" },
    { "type": "text", "text": "两到三行正文，说清一件事。" },
    { "type": "stat", "value": "128", "unit": "%", "label": "关键指标" }
  ]
}
```

## 7. 常见错误

- ❌ 用普通 json 代码块或正文直接贴 JSON——客户端只识别 dsh-art 代码块；块外的寒暄会被忽略，但最好别写。
- ❌ JSON 里加 `//` 注释或尾逗号——标准 JSON 不支持，会解析失败。
- ❌ `"palette": "blue"`——必须是十六进制字符串数组。
- ❌ 一个 `text` 块塞 500 字——会被缩到很小；拆成多个块，或只留金句。
- ❌ 视频里堆 10 个块——6 秒内逐行浮现会来不及读完，视频建议 3–5 个块。
- ❌ 用 `shape` 去模拟图片——没有图片能力，装饰几何即可。
