/**
 * Agent 闭环：模型可以调用工具（Function Calling），
 * 客户端在本机执行（ADB shell / 读文件）后把结果喂回模型，直到给出最终答复。
 *
 * 约束：
 * - 最多 MAX_STEPS 轮，防止死循环烧 token；
 * - 每条命令都会原样记录在 steps 里，界面可见；
 * - 没有 Root / Shizuku 时工具会返回明确错误，模型据此改口，不会假装执行成功。
 */
import { canRunTools, readFileToolAndroid, runShellTool } from './native.js'

export const MAX_AGENT_STEPS = 5

export const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'run_shell',
      description: '在这台 Android 手机上执行一条 shell 命令，返回 stdout/stderr 和退出码。可用于查看系统信息、查询文件、跑脚本。需要用户已授权 Shizuku 或 Root。',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: '要执行的完整命令，例如 "pm list packages | head -20"' },
          use_root: { type: 'boolean', description: '是否强制使用 root（su）执行，默认 false' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '读取设备上的一个文本文件（不超过 512 KB），返回文件内容。',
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

const SYSTEM_PROMPT = `
你现在具备真实执行能力：可以调用 run_shell 在用户手机上执行命令、调用 read_file 读取文件。
规则：
1. 需要事实（设备型号、文件内容、进程、包名、目录列表）时，直接用工具去查，不要凭记忆编造。
2. 工具返回 exit code 不为 0 或 stderr 有内容时，如实说明失败原因，不要声称成功。
3. 一次只调用必要的工具，拿到结果就总结给用户，不要反复执行同样的命令。
4. 不要执行危险操作（删除系统文件、格式化、刷机、修改系统设置），遇到这类需求先说明风险并拒绝。
5. 最终答复用中文，简洁，先给结论再给依据。
`.trim()

function toToolMessage(toolCall, result) {
  const payload = {
    ok: result.code === 0,
    exit_code: result.code,
    stdout: (result.stdout || '').slice(0, 6000),
    stderr: (result.stderr || '').slice(0, 2000),
  }
  return {
    role: 'tool',
    tool_call_id: toolCall.id,
    content: JSON.stringify(payload),
  }
}

async function executeToolCall(toolCall) {
  const name = toolCall.function?.name
  let args = {}
  try {
    args = JSON.parse(toolCall.function?.arguments || '{}')
  } catch {
    return { code: -1, stdout: '', stderr: '工具参数不是合法 JSON', elapsed: 0 }
  }
  if (name === 'run_shell') {
    if (!args.command) return { code: -1, stdout: '', stderr: '缺少 command 参数', elapsed: 0 }
    return runShellTool(String(args.command), Boolean(args.use_root))
  }
  if (name === 'read_file') {
    if (!args.path) return { code: -1, stdout: '', stderr: '缺少 path 参数', elapsed: 0 }
    return readFileToolAndroid(String(args.path))
  }
  return { code: -1, stdout: '', stderr: `未知工具：${name}`, elapsed: 0 }
}

/**
 * @param {object} options
 * @param {(messages:any[], opts:object)=>Promise<object>} options.requestChat 非流式请求，返回 { content, toolCalls, usage }
 * @param {any[]} options.messages 初始消息（含 system）
 * @param {(step:object)=>void} [options.onStep] 每执行完一条工具回调
 * @param {(round:number)=>void} [options.onRound] 每一轮开始
 * @param {number} [options.maxSteps]
 * @param {AbortSignal} [options.signal]
 */
export async function runAgentLoop({
  requestChat,
  messages,
  onStep,
  onRound,
  maxSteps = MAX_AGENT_STEPS,
  signal,
}) {
  const history = [
    ...messages,
    ...(messages.some((message) => message.role === 'system')
      ? []
      : [{ role: 'system', content: SYSTEM_PROMPT }]),
  ].map((message) => (
    message.role === 'system'
      ? { ...message, content: `${message.content}\n\n${SYSTEM_PROMPT}` }
      : message
  ))

  const steps = []
  let last = { content: '', usage: null, toolCalls: [] }

  for (let round = 0; round < maxSteps; round += 1) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    onRound?.(round + 1)
    const result = await requestChat(history, { tools: canRunTools() ? AGENT_TOOLS : undefined, signal })
    last = result
    const toolCalls = result.toolCalls || []
    if (!toolCalls.length) {
      return { content: result.content || '', steps, usage: result.usage || null, rounds: round + 1 }
    }

    history.push({
      role: 'assistant',
      content: result.content || '',
      tool_calls: toolCalls,
    })

    for (const toolCall of toolCalls) {
      const startedAt = Date.now()
      const execResult = await executeToolCall(toolCall)
      const step = {
        id: toolCall.id,
        name: toolCall.function?.name || '',
        args: toolCall.function?.arguments || '',
        code: execResult.code,
        stdout: execResult.stdout || '',
        stderr: execResult.stderr || '',
        elapsed: execResult.elapsed || (Date.now() - startedAt),
      }
      steps.push(step)
      onStep?.(step)
      history.push(toToolMessage(toolCall, execResult))
    }
  }

  // 达到上限：把已有信息整理成答复，避免无限循环。
  return {
    content: last.content
      || `已经连续调用了 ${maxSteps} 轮工具，为避免继续消耗 token 先停在这里。需要我接着查可以再发一条消息。`,
    steps,
    usage: last.usage || null,
    rounds: maxSteps,
    limitReached: true,
  }
}
