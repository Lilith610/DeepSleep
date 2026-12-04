/**
 * 工作模式协议：
 * 模型在正文外输出 dsh-task / dsh-command / dsh-file 代码块，
 * 客户端把它们整理成任务、终端与文件产物，不执行真实命令。
 */
const WORK_FENCE = /```dsh-(task|command|file|art)([^\n]*)\n([\s\S]*?)```/g
const INCOMPLETE_WORK_FENCE = /```dsh-(?:task|command|file|art)[^\n]*\n[\s\S]*$/

function normalizeTaskStatus(value) {
  const status = String(value || '').toLowerCase()
  if (['done', 'completed', 'complete', 'finished', '完成', '已完成'].includes(status)) return 'done'
  if (['doing', 'working', 'running', '进行中', '处理中'].includes(status)) return 'doing'
  return 'todo'
}

function parseTaskBody(body) {
  const tasks = []
  const lines = body.split(/\n+/).map((line) => line.trim()).filter(Boolean)
  for (const line of lines) {
    let title = ''
    let status = 'todo'
    try {
      const parsed = JSON.parse(line)
      if (parsed && typeof parsed === 'object') {
        title = parsed.title || parsed.task || parsed.name || ''
        status = normalizeTaskStatus(parsed.status)
      }
    } catch {
      const checkbox = /^[-*]\s*\[([ xX~>])\]\s*(.+)$/.exec(line)
      if (checkbox) {
        title = checkbox[2]
        status = checkbox[1].toLowerCase() === 'x' ? 'done' : checkbox[1] === '~' || checkbox[1] === '>' ? 'doing' : 'todo'
      } else {
        const labelled = /^(done|doing|todo|完成|进行中|待办)\s*[:：\-]\s*(.+)$/i.exec(line)
        if (labelled) {
          title = labelled[2]
          status = normalizeTaskStatus(labelled[1])
        } else {
          title = line.replace(/^[-*]\s*/, '')
        }
      }
    }
    if (title) tasks.push({ id: `task-${tasks.length}-${title.slice(0, 20)}`, title, status })
  }
  return tasks
}

function parseFilePath(attrs, body) {
  const attr = /path\s*=\s*["']([^"']+)["']/i.exec(attrs || '')
  if (attr) return attr[1].trim()
  const firstLine = body.split('\n')[0] || ''
  const comment = /(?:\/\/|#|<!--)\s*(?:file|filename|path)\s*[:：]\s*([^\s>]+)/i.exec(firstLine)
  if (comment) return comment[1].trim()
  return 'untitled.txt'
}

export function parseWorkContent(raw = '') {
  const tasks = []
  const commands = []
  const files = []
  const arts = []
  let cleanContent = raw

  cleanContent = cleanContent.replace(WORK_FENCE, (match, type, attrs, body) => {
    if (type === 'task') {
      tasks.push(...parseTaskBody(body))
    } else if (type === 'command') {
      const command = body.trim()
      if (command) commands.push({ id: `cmd-${commands.length}`, command })
    } else if (type === 'art') {
      const body = body.trim()
      try {
        const parsed = JSON.parse(body)
        if (parsed && typeof parsed === 'object') {
          arts.push({ id: `art-${arts.length}`, spec: parsed, raw: body })
        }
      } catch {
        // 模型输出了不完整的 JSON：留一条提示性的纯文本，不阻塞其它内容。
        arts.push({ id: `art-${arts.length}`, spec: null, raw: body, invalid: true })
      }
    } else if (type === 'file') {
      const path = parseFilePath(attrs, body)
      files.push({
        id: `file-${files.length}`,
        path,
        content: body.replace(/^\n+/, '').replace(/\n+$/, ''),
        lines: body.trim().split('\n').length,
      })
    }
    return ''
  })

  if (INCOMPLETE_WORK_FENCE.test(cleanContent)) {
    cleanContent = cleanContent.replace(INCOMPLETE_WORK_FENCE, '')
  }

  // 兼容模型没有遵守协议、但仍写了 Markdown 任务清单的情况。
  if (!tasks.length) {
    const checkboxPattern = /^[-*]\s*\[([ xX~>])\]\s*(.+)$/gm
    let match
    while ((match = checkboxPattern.exec(cleanContent)) !== null) {
      tasks.push({
        id: `task-md-${tasks.length}`,
        title: match[2],
        status: match[1].toLowerCase() === 'x' ? 'done' : match[1] === '~' || match[1] === '>' ? 'doing' : 'todo',
      })
    }
  }

  return {
    cleanContent: cleanContent.replace(/\n{3,}/g, '\n\n').trim(),
    tasks,
    commands,
    files,
    arts,
    hasWork: tasks.length > 0 || commands.length > 0 || files.length > 0 || arts.length > 0,
  }
}

export function downloadWorkFile(file) {
  const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  const name = file.path.split(/[/\\]/).pop() || 'artifact.txt'
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
