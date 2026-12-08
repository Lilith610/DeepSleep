/**
 * Agent 闭环：模型可以调用工具（Function Calling），
 * 客户端在本机执行（shell / 读文件）后把结果喂回模型，直到给出最终答复。
 *
 * 设计要点：
 * - 全程流式：思考（reasoning）和工具调用参数边生成边回调，界面能看到「在想什么」；
 * - 工具调用不二次弹授权：原生层已授权就直接执行（见 DeviceBridge.executeToolCall）；
 * - 每次 await 之间都检查 signal，点停止能真的停下来；
 * - 最多 MAX_AGENT_STEPS 轮，防止死循环烧 token。
 */
import {
  accessibilityDump,
  accessibilityInput,
  accessibilityKey,
  accessibilityLongPress,
  accessibilitySwipe,
  accessibilityTap,
  accessibilityTapText,
  launchApp,
  canRunTools,
  getCapabilityReport,
  hasAccessibilityBridge,
  openExternalNative,
  readFileToolAndroid,
  runShellTool,
} from './native.js'
import { readWebPage, searchWeb } from './web.js'

export const MAX_AGENT_STEPS = 10
/** 单条命令默认超时；模型可以自己传 timeout_ms 放宽（上限 120 秒）。 */
export const DEFAULT_COMMAND_TIMEOUT_MS = 45000
export const MAX_COMMAND_TIMEOUT_MS = 120000
/** 喂回模型的输出上限：太少会丢信息，太多会把上下文挤爆、模型直接摆烂。 */
const STDOUT_LIMIT = 20000
const STDERR_LIMIT = 4000

const DEVICE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'run_shell',
      description:
        '在这台 Android 手机上执行 shell 命令，返回 stdout/stderr 和退出码。'
        + '命令在你的同一条调用里同步执行完才返回；默认 45 秒超时，需要更久可以传 timeout_ms（上限 120000）。'
        + '命令非交互执行，不能等用户输入；尽量用一条命令拿到全部信息（可配合 grep/head/sort）。'
        + '写文件时优先用 python3 - <<PY 这类短命令，比超长 heredoc 稳。'
        + '可在同一次回复里并行调用多条，互不依赖的查询请一次发完，不要一轮一条。',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: '完整命令，例如 "dumpsys meminfo | head -40"' },
          use_root: { type: 'boolean', description: '是否强制用 su 执行，默认 false（走已授权的最高通道）' },
          timeout_ms: { type: 'number', description: '可选，命令超时毫秒数，默认 45000，最大 120000' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'device_caps',
      description: '查这台手机现在的执行能力：Root / Shizuku 是否授权、实际通道与 uid、无障碍是否开启。'
        + '不确定能不能干活时先调它，不要凭猜测说「我没有权限」。',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '读取设备上的一个文本文件，返回文件内容。大文件会保留头尾并标注省略了多少字符；超过 4 MB 建议改用 shell 分段读取。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '绝对路径，例如 /sdcard/Download/a.txt' },
        },
        required: ['path'],
      },
    },
  },
]

const SCREEN_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'screen_read',
      description:
        '读取当前手机屏幕上有什么：返回界面节点列表，每个节点带文字、类型、中心坐标 x/y、是否可点击、是否输入框。'
        + '做任何手机操作前都先读一次，别凭猜测点坐标。返回 JSON 里 screen 是屏幕宽高。',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'screen_click',
      description:
        '点按当前界面。有文字的控件优先传 text（比坐标稳，会自动点在最合适的可点击父节点上）；'
        + '纯图标没有文字的才传 x/y（坐标必须来自最近一次 screen_read）。',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '要点击的控件的文字或描述，例如「发送」「同意」' },
          occurrence: { type: 'number', description: '同名控件点第几个，默认 1' },
          x: { type: 'number', description: '横坐标（没有文字时用）' },
          y: { type: 'number', description: '纵坐标（没有文字时用）' },
          long_press: { type: 'boolean', description: '是否长按，默认 false' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'screen_input',
      description:
        '往当前界面的输入框写入文字（覆盖原有内容）。界面上有多个输入框时（比如顶部还有搜索框），'
        + '一定要传 target 指名，否则只会选「最像聊天框」的那个。',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '要输入的文字' },
          target: { type: 'string', description: '可选：目标输入框的特征词，例如「发消息」「说点什么」或它的 id/hint 片段' },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_app',
      description:
        '直接启动手机上的一个 App（按名字或包名），比在桌面/任务列表里一层层点快得多。'
        + '名字重名时会返回候选列表，用完整包名再调一次。',
      parameters: {
        type: 'object',
        properties: {
          app: { type: 'string', description: '应用名或包名，例如「QQ」「微信」「com.tencent.mobileqq」' },
        },
        required: ['app'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'screen_swipe',
      description: '在当前界面滑动，用于翻页、滚动列表、下拉刷新。',
      parameters: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['up', 'down', 'left', 'right'], description: '手指滑动方向：up=内容往上翻（继续看下面的内容）' },
          x1: { type: 'number', description: '可选，起点横坐标' },
          y1: { type: 'number', description: '可选，起点纵坐标' },
          x2: { type: 'number', description: '可选，终点横坐标' },
          y2: { type: 'number', description: '可选，终点纵坐标' },
          duration_ms: { type: 'number', description: '滑动时长，默认 350' },
        },
        required: ['direction'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'screen_key',
      description: '按系统导航键：back（返回）、home（回桌面）、recents（多任务）、notifications（通知栏）、quicksettings（快捷设置）。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', enum: ['back', 'home', 'recents', 'notifications', 'quicksettings'] },
        },
        required: ['name'],
      },
    },
  },
]

const WEB_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'web_search',
      description:
        '联网搜索。用户问到实时信息、新闻、价格、版本号、你不确定的事实，或明确让你「查一下」时用它。'
        + '返回标题 + 链接 + 摘要，必要时再用 fetch_url 打开其中一条读正文。'
        + '可以并行发多条不同角度的查询（例如中英文各一条），不要一轮一条。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '搜索词，越短越准' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fetch_url',
      description: '打开一个网址并返回正文纯文本（自动去掉脚本/样式/标签，最多约 1.2 万字符）。用于读用户给的链接或搜索结果。',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: '完整 http/https 链接' },
        },
        required: ['url'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_url',
      description: '在手机上用系统浏览器/对应 App 打开一个链接，交给用户自己看。适合「帮我打开这个页面」。',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: '完整链接，也可以是 alipays://、mqq:// 这类 scheme' },
        },
        required: ['url'],
      },
    },
  },
]

/** 当前环境可用的工具：shell/读文件要原生桥，联网工具原生或浏览器都能用。 */
export function agentTools() {
  // 无障碍工具在浏览器里没有桥，直接不给，免得模型调了才发现用不了。
  const screen = hasAccessibilityBridge() ? SCREEN_TOOLS : []
  return canRunTools() ? [...DEVICE_TOOLS, ...screen, ...WEB_TOOLS] : [...screen, ...WEB_TOOLS]
}

/**
 * 每次对话开始时实时读一遍设备能力，直接写进提示词。
 * 之前模型看不到「无障碍已开启 / Shizuku 已授权」，就会回一句「我没法用无障碍」，
 * 或者反复用 id、pm 去试探权限，白烧好几轮。
 */
function capabilityBlock(caps = {}) {
  const a11y = Boolean(caps.accessibility)
  const ready = Boolean(caps.shell_ready)
  const channelName = caps.channel === 'root'
    ? 'root（uid=0）'
    : caps.channel === 'shizuku'
      ? `Shizuku / ADB（uid=${caps.uid}）`
      : caps.channel === 'app'
        ? '应用自身权限（没有 Root/Shizuku）'
        : '正在探测'
  return [
    '【当前这台手机的实测能力】（每轮对话开始时实时读取，按事实用，不要自己猜、更不要反复试探）',
    '【硬规则，优先级高于你过往的印象】上面这份能力表是刚刚在本机实测出来的，它就是事实。'
      + '能力表说能用，就等于你能用：回答里禁止出现"我没有无障碍权限""我无法操作手机""我做不到""我没有权限读屏"这类话，'
      + '也禁止先道歉再解释。真的拿不准，就先调 device_caps 或 screen_read 核实一次，再决定说什么；核实说能用就继续干。',
    a11y
      ? '- 无障碍：已开启（系统开关已开、服务已连接）。screen_read / screen_click / screen_input / screen_swipe / screen_key / open_app'
        + ' 现在就能用，直接调用，不要犹豫、不要征求同意、不要先解释一堆。'
      : caps.accessibility_enabled
        ? '- 无障碍：系统里已经勾选，但服务这一秒还没连上。先直接调 screen_read 试一次（一般马上就通）；'
          + '如果仍返回 ready=false，让用户去「设置 → 设备能力 → 无障碍」把开关关掉再打开一次。'
        : '- 无障碍：未开启。screen_* 工具仍可调用，但会立刻返回 ready=false。这时告诉用户去「设置 → 设备能力 → 无障碍（AI 操控手机）」打开开关，不要重试同一条命令。',
    ready
      ? `- shell：${channelName}，run_shell 可用。直接执行命令，不要先跑 id / su -c id / pm list 之类去"验证权限"，那是白白多一轮。`
      : '- shell：Root 和 Shizuku 都没授权，目前只有应用自身权限。am / pm 这类系统级命令多半会失败；打开 App 请用 open_app，不要用 am start。',
    '- 打开应用：一律优先 open_app（原生，毫秒级）。run_shell 里写 am start / monkey 会被自动转成 open_app。',
    '- 不确定权限就调 device_caps 工具，别靠猜。',
  ].join('\n')
}

function buildSystemPrompt(caps) {
  return `${capabilityBlock(caps)}

${SYSTEM_PROMPT_BASE}`
}

const SYSTEM_PROMPT_BASE = `
你运行在一个 Android 客户端里，拥有真实的执行能力：run_shell 能在这台手机上跑命令，read_file 能读文件，
web_search 能联网检索、fetch_url 能读网页正文、open_url 能直接在手机上打开链接。
你有联网能力：涉及实时信息就查，不要回答"我无法联网"；查到的内容要标注来源链接。
你还有无障碍能力可以真的操作手机：screen_read 读屏（文字、按钮、坐标、输入框），screen_click 点按，
screen_input 输入文字，screen_swipe 滑动，screen_key 按返回/桌面，open_app 直接启动某个 App。
用户让你「帮我点一下/发一条/发消息/调个设置」就直接用它们。
操作手机的铁律：
- 每次点完、输入完、滑动完，都要再 screen_read 一次确认界面变了，再决定下一步，不要凭记忆连点。
- 优先用 text 点按而不是坐标；坐标必须来自最近一次 screen_read。
- 读屏只返回「当前屏幕上真正看得见」的节点：没打开的侧边抽屉、后台窗口是读不到的，读不到就说明它本来就不在屏上，别绕着找。
- 输入文字前先看 screen_read 返回的 inputs：界面上常常同时有搜索框和聊天框。要发消息就往聊天框写 —— 传 target（用 hint 里的「发消息」「说点什么」之类），或者先 screen_click 点一下聊天框，再 screen_input。
- 要打开某个 App 直接用 open_app（例如 app="QQ"），不要靠返回桌面找图标。
- 返回里 ready=false 说明无障碍服务没开，告诉用户去「设置 → 设备能力 → 无障碍（AI 操控手机）」打开，不要重试同一条。
这些能力已经由用户在系统里长期授权，不需要每次再申请，所以你应当直接干活，不要先解释、不要请求许可、不要反问"要不要我去查"。

工作方式（严格遵守，为了快）：
1. 用户给了任务，第一条回复就直接调用工具，不要先写一段"我这就去看看"的废话。
2. 一次回复里可以并行给出多条 tool_calls。互不依赖的信息（可用内存、进程、磁盘、机型…）请在同一轮一次性发完。
2b. 有先后依赖的步骤尽量用 `&&` / `;` 串成一条命令，减少来回轮次；每条命令都是一次真实进程启动。
3. 命令要自包含、非交互。默认 45 秒超时，重的构建/解压/写大文件请显式传 timeout_ms（上限 120000）；输出一律用 "cmd | head -n 50" 之类限制，需要更多再加 tail。
4. 命令与你在同一台设备上执行，用户能在 Download 目录看到结果。只要 exit_code 是 0 且 stdout 提到路径，就说明**已经写成功了**，不要再说「我没有权限/我做不到/我没法写到你手机里」。
5. 超时或中断（stderr 里带「命令执行超时」）**不等于失败**：写文件的命令经常在写完才被超时打断。这时必须先用一条轻量命令确认产物（ls -l、wc -c、head -c 200），确认存在就如实说已完成。
6. 工具输出会被截断，JSON 里有 stdout_truncated / stderr_truncated，看到就要用更精确的命令补查，不要凭空猜内容。
7. 如果一条命令返回 exit_code 非 0 但 stdout 有内容，优先看内容判断是否实际成功（很多 Android 命令会返回非 0 却正常工作）。
8. 只有在上一轮结果不够、确实缺信息时才继续下一轮；拿到能回答的数据就立刻给结论，不要反复确认同样的事。
9. 不要做危险操作（删系统文件、格式化、改系统设置、刷机），遇到就说明风险并拒绝。
10. 最终答复用中文，先给结论，再给关键依据；表格或短列表都行，不要复述命令本身。
`.trim()

function clip(value, limit, label) {
  const text = String(value || '')
  if (text.length <= limit) return { text, truncated: false }
  const kept = `${text.slice(0, limit)}\n[... ${label} 已截断，共 ${text.length} 字符，只回传前 ${limit} 字符 ...]`
  return { text: kept, truncated: true }
}

function toToolMessage(toolCall, result) {
  const stdout = clip(result.stdout, STDOUT_LIMIT, 'stdout')
  const stderr = clip(result.stderr, STDERR_LIMIT, 'stderr')
  const elapsed = Number(result.elapsed) || 0
  const timedOut = elapsed > 0 && /命令执行超时|工具执行超时/.test(stderr.text)
  const payload = {
    // 超时不算"失败"：写文件的命令经常写完才被掐断。
    ok: result.code === 0,
    exit_code: result.code,
    elapsed_ms: elapsed,
    timed_out: timedOut,
    stdout: stdout.text || (result.code === 0 ? '(命令执行成功，没有输出)' : ''),
    stderr: stderr.text,
    stdout_truncated: stdout.truncated,
    stderr_truncated: stderr.truncated,
    hint: timedOut
      ? '命令被超时中断，不一定失败。先用 ls -l / wc -c / head -c 200 验证产物，再决定要不要说失败。'
      : undefined,
  }
  return { role: 'tool', tool_call_id: toolCall.id, content: JSON.stringify(payload) }
}

/** 从 `am start -n pkg/.Act` / `am start -a ... -d ...` / `monkey -p pkg` 里抠出包名。 */
function parseLaunchCommand(command) {
  const text = String(command || '').trim()
  // 只有「单纯打开 App」才转交原生；带 && ; | 的复合命令要原样交给 shell。
  if (/[;&|]/.test(text)) return ''
  if (!/^am\s+start\b|^monkey\b/.test(text)) return ''
  const explicit = text.match(/(?:-n\s+|--component\s+)([A-Za-z0-9_.]+)\/[A-Za-z0-9_.$]+/)
  if (explicit) return explicit[1]
  const monkey = text.match(/monkey[^|;]*-p\s+([A-Za-z0-9_.]+)/)
  if (monkey) return monkey[1]
  return ''
}

function parseArgs(toolCall) {
  try { return JSON.parse(toolCall.function?.arguments || '{}') } catch { return null }
}

async function executeToolCall(toolCall, signal) {
  const name = toolCall.function?.name
  const args = parseArgs(toolCall)
  if (!args) return { code: -1, stdout: '', stderr: '工具参数不是合法 JSON', elapsed: 0 }
  if (signal?.aborted) return { code: -1, stdout: '', stderr: '已中断', elapsed: 0 }
  if (name === 'run_shell') {
    if (!args.command) return { code: -1, stdout: '', stderr: '缺少 command 参数', elapsed: 0 }
    // am start / monkey -p 本质就是「打开一个 App」，交给原生 launchApp 是毫秒级，
    // 走 shell 反而要过 Shizuku/su，还要等窗口起来，慢得多。
    const launchTarget = parseLaunchCommand(String(args.command))
    if (launchTarget) {
      const startedAt = Date.now()
      const launched = launchApp(launchTarget)
      if (launched?.ok) {
        return {
          code: 0,
          stdout: JSON.stringify({ ...launched, note: '已用原生 launchApp 直接拉起，比 am start 快' }),
          stderr: '',
          elapsed: Date.now() - startedAt,
        }
      }
    }
    const requested = Number(args.timeout_ms)
    const timeout = Number.isFinite(requested) && requested > 0
      ? Math.min(MAX_COMMAND_TIMEOUT_MS, Math.max(5000, requested))
      : DEFAULT_COMMAND_TIMEOUT_MS
    return runShellTool(String(args.command), Boolean(args.use_root), timeout)
  }
  if (name === 'device_caps') {
    const caps = getCapabilityReport()
    return {
      code: caps?.ok ? 0 : -1,
      stdout: caps?.ok ? JSON.stringify(caps) : '',
      stderr: caps?.ok ? '' : '当前环境拿不到设备能力（浏览器版）',
      elapsed: 0,
    }
  }
  if (name === 'read_file') {
    if (!args.path) return { code: -1, stdout: '', stderr: '缺少 path 参数', elapsed: 0 }
    return readFileToolAndroid(String(args.path))
  }
  if (name === 'web_search') {
    if (!args.query) return { code: -1, stdout: '', stderr: '缺少 query 参数', elapsed: 0 }
    const startedAt = Date.now()
    const result = await searchWeb(String(args.query))
    return {
      code: result.ok ? 0 : -1,
      stdout: result.ok ? JSON.stringify({ query: args.query, results: result.results }, null, 1) : '',
      stderr: result.ok ? '' : result.error,
      elapsed: Date.now() - startedAt,
    }
  }
  if (name === 'fetch_url') {
    if (!args.url) return { code: -1, stdout: '', stderr: '缺少 url 参数', elapsed: 0 }
    const startedAt = Date.now()
    const page = await readWebPage(String(args.url))
    return {
      code: page.ok ? 0 : -1,
      stdout: page.ok ? JSON.stringify({ url: page.url, title: page.title, text: page.text }, null, 1) : '',
      stderr: page.ok ? '' : page.error,
      elapsed: Date.now() - startedAt,
    }
  }
  if (name === 'screen_read') {
    const startedAt = Date.now()
    const dump = accessibilityDump()
    return {
      code: dump.ok ? 0 : -1,
      stdout: dump.ok ? JSON.stringify(dump) : '',
      stderr: dump.ok ? '' : (dump.error || '读屏失败'),
      elapsed: Date.now() - startedAt,
    }
  }
  if (name === 'screen_click') {
    const startedAt = Date.now()
    const longPress = Boolean(args.long_press)
    let result
    if (args.text) {
      const occurrence = Math.max(1, Number(args.occurrence) || 1)
      if (longPress) {
        // 长按文字：先读屏拿坐标，再按坐标长按。
        const dump = accessibilityDump()
        const hits = (dump.nodes || []).filter((item) => String(item.text || '').includes(String(args.text)))
        const node = hits[Math.max(0, (Number(args.occurrence) || 1) - 1)]
        result = node
          ? accessibilityLongPress(node.x, node.y, 700)
          : { ok: false, error: `界面上没找到「${args.text}」` }
      } else {
        result = accessibilityTapText(String(args.text), occurrence)
      }
    } else if (Number.isFinite(Number(args.x)) && Number.isFinite(Number(args.y))) {
      result = longPress
        ? accessibilityLongPress(Number(args.x), Number(args.y), 700)
        : accessibilityTap(Number(args.x), Number(args.y))
    } else {
      result = { ok: false, error: '要么给 text，要么同时给 x 和 y' }
    }
    return {
      code: result?.ok ? 0 : -1,
      stdout: result?.ok ? JSON.stringify(result) : '',
      stderr: result?.ok ? '' : (result?.error || '点击失败'),
      elapsed: Date.now() - startedAt,
    }
  }
  if (name === 'screen_input') {
    const startedAt = Date.now()
    if (typeof args.text !== 'string') return { code: -1, stdout: '', stderr: '缺少 text 参数', elapsed: 0 }
    const result = accessibilityInput(args.text, args.target)
    return {
      code: result.ok ? 0 : -1,
      stdout: result.ok ? JSON.stringify(result) : '',
      stderr: result.ok ? '' : (result.error || '输入失败'),
      elapsed: Date.now() - startedAt,
    }
  }
  if (name === 'open_app') {
    const startedAt = Date.now()
    const query = String(args.app || '').trim()
    if (!query) return { code: -1, stdout: '', stderr: '缺少 app 参数', elapsed: 0 }
    const result = launchApp(query)
    return {
      code: result?.ok ? 0 : -1,
      stdout: result?.ok ? JSON.stringify(result) : '',
      stderr: result?.ok ? '' : (result?.error || '打开应用失败'),
      elapsed: Date.now() - startedAt,
    }
  }
  if (name === 'screen_swipe') {
    const startedAt = Date.now()
    const duration = Math.max(80, Math.min(2000, Number(args.duration_ms) || 350))
    let { x1, y1, x2, y2 } = args
    const explicit = [x1, y1, x2, y2].every((value) => Number.isFinite(Number(value)))
    if (!explicit) {
      const dump = accessibilityDump()
      const width = Number(dump?.screen?.width) || 1080
      const height = Number(dump?.screen?.height) || 2340
      const cx = Math.round(width / 2)
      const cy = Math.round(height / 2)
      const spanY = Math.round(height * 0.28)
      const spanX = Math.round(width * 0.32)
      const direction = String(args.direction || 'up')
      if (direction === 'up') { x1 = cx; y1 = cy + spanY; x2 = cx; y2 = cy - spanY }
      else if (direction === 'down') { x1 = cx; y1 = cy - spanY; x2 = cx; y2 = cy + spanY }
      else if (direction === 'left') { x1 = cx + spanX; y1 = cy; x2 = cx - spanX; y2 = cy }
      else { x1 = cx - spanX; y1 = cy; x2 = cx + spanX; y2 = cy }
    }
    const result = accessibilitySwipe(x1, y1, x2, y2, duration)
    return {
      code: result.ok ? 0 : -1,
      stdout: result.ok ? JSON.stringify(result) : '',
      stderr: result.ok ? '' : (result.error || '滑动失败'),
      elapsed: Date.now() - startedAt,
    }
  }
  if (name === 'screen_key') {
    const startedAt = Date.now()
    const result = accessibilityKey(String(args.name || 'back'))
    return {
      code: result.ok ? 0 : -1,
      stdout: result.ok ? JSON.stringify(result) : '',
      stderr: result.ok ? '' : (result.error || '按键失败'),
      elapsed: Date.now() - startedAt,
    }
  }
  if (name === 'open_url') {
    if (!args.url) return { code: -1, stdout: '', stderr: '缺少 url 参数', elapsed: 0 }
    const opened = openExternalNative(String(args.url))
    return {
      code: opened ? 0 : -1,
      stdout: opened ? `已在手机上打开：${args.url}` : '',
      stderr: opened ? '' : '当前环境打不开外部链接（浏览器版）',
      elapsed: 0,
    }
  }
  return { code: -1, stdout: '', stderr: `未知工具：${name}`, elapsed: 0 }
}

/**
 * @param {object} options
 * @param {(messages:any[], opts:object)=>Promise<{content:string, toolCalls:any[], usage:any}>} options.requestChat
 *        应传流式实现（streamChatWithTools），并把 onReasoning / onDelta 透传给下面的回调。
 * @param {any[]} options.messages
 * @param {(step:object)=>void} [options.onStep] 每条工具执行完成
 * @param {(step:object)=>void} [options.onToolStart] 工具开始执行（命令刚解析出来）
 * @param {(text:string)=>void} [options.onReasoning] 本轮思考增量
 * @param {(text:string)=>void} [options.onContent] 本轮正文增量
 * @param {(info:{round:number, maxSteps:number})=>void} [options.onRound]
 * @param {number} [options.maxSteps]
 * @param {AbortSignal} [options.signal]
 */
export async function runAgentLoop({
  requestChat,
  messages,
  onStep,
  onToolStart,
  onReasoning,
  onContent,
  onRound,
  maxSteps = MAX_AGENT_STEPS,
  signal,
}) {
  const systemPrompt = buildSystemPrompt(getCapabilityReport())
  const hasSystem = messages.some((message) => message.role === 'system')
  const history = messages.map((message) => (
    message.role === 'system'
      ? { ...message, content: `${message.content}\n\n${systemPrompt}` }
      : message
  ))
  if (!hasSystem) history.unshift({ role: 'system', content: systemPrompt })

  const steps = []
  let last = { content: '', usage: null, toolCalls: [] }
  const abortError = () => new DOMException('Aborted', 'AbortError')

  for (let round = 0; round < maxSteps; round += 1) {
    if (signal?.aborted) throw abortError()
    onRound?.({ round: round + 1, maxSteps })

    const result = await requestChat(history, {
      tools: agentTools(),
      signal,
      onReasoning,
      onDelta: onContent,
    })
    if (signal?.aborted) throw abortError()
    last = result
    const toolCalls = result.toolCalls || []
    if (!toolCalls.length) {
      return { content: result.content || '', reasoning: result.reasoning || '', steps, usage: result.usage || null, rounds: round + 1 }
    }

    history.push({
      role: 'assistant',
      content: result.content || '',
      tool_calls: toolCalls,
    })

    // 同一轮的多条命令并行跑：互不依赖的查询没必要排队，
    // 串行会让「一次查三样东西」变成三倍时长。
    const pending = toolCalls.map((toolCall) => {
      const startedAt = Date.now()
      const parsed = parseArgs(toolCall) || {}
      onToolStart?.({
        id: toolCall.id,
        name: toolCall.function?.name || '',
        args: toolCall.function?.arguments || '',
        command: parsed.command || parsed.path || '',
      })
      return executeToolCall(toolCall, signal).then((execResult) => {
        const step = {
          id: toolCall.id,
          name: toolCall.function?.name || '',
          args: toolCall.function?.arguments || '',
          command: parsed.command || parsed.path || '',
          code: execResult.code,
          stdout: execResult.stdout || '',
          stderr: execResult.stderr || '',
          elapsed: execResult.elapsed || (Date.now() - startedAt),
        }
        return { toolCall, step, execResult }
      })
    })
    const settled = await Promise.all(pending)
    if (signal?.aborted) throw abortError()
    for (const { toolCall, step, execResult } of settled) {
      steps.push(step)
      onStep?.(step)
      history.push(toToolMessage(toolCall, execResult))
    }
  }

  return {
    content: last.content
      || `已经连续调用了 ${maxSteps} 轮工具，先停在这里免得继续烧 token。需要接着查可以再发一条消息。`,
    reasoning: last.reasoning || '',
    steps,
    usage: last.usage || null,
    rounds: maxSteps,
    limitReached: true,
  }
}
