import React, { useState } from 'react'
import {
  Check,
  ChevronDown,
  Circle,
  Download,
  Eye,
  FileCode2,
  ListTodo,
  Loader2,
  Terminal,
} from 'lucide-react'
import { cn } from '../lib/utils.js'
import { downloadWorkFile } from '../lib/work.js'
import { useI18n } from '../i18n/I18nContext.jsx'
import { hasNativeBridge, onNativeEvent, runNativeCommand } from '../lib/native.js'
import FilePreview from './FilePreview.jsx'

function StatusIcon({ status }) {
  if (status === 'done') {
    return (
      <span className="work-status is-done"><Check size={10} strokeWidth={2.4} /></span>
    )
  }
  if (status === 'doing') {
    return (
      <span className="work-status is-doing"><Loader2 size={10} className="animate-spin" /></span>
    )
  }
  return (
    <span className="work-status"><Circle size={8} strokeWidth={1.6} /></span>
  )
}

export default function WorkTrace({ tasks = [], commands = [], files = [], streaming = false }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(true)
  const [previewFile, setPreviewFile] = useState(null)
  const [nativeEvent, setNativeEvent] = useState(null)
  const nativeReady = hasNativeBridge()
  const total = tasks.length + commands.length + files.length
  React.useEffect(() => {
    if (!nativeReady) return undefined
    const handler = (payload) => {
      try {
        const data = typeof payload === 'string' ? JSON.parse(payload) : payload
        setNativeEvent(data)
      } catch { /* ignore */ }
    }
    return onNativeEvent(handler)
  }, [nativeReady])

  if (!total) return null

  const doneCount = tasks.filter((task) => task.status === 'done').length

  return (
    <div className="work-trace">
      <button type="button" className="work-trace-head" data-open={open} onClick={() => setOpen((value) => !value)}>
        <span className="work-trace-icon"><Terminal size={13} strokeWidth={1.6} /></span>
        <span className="work-trace-title">{t('工作记录')}</span>
        <span className="work-trace-summary">
          {tasks.length ? `${doneCount}/${tasks.length} ${t('任务')}` : ''}
          {tasks.length && (commands.length || files.length) ? ' · ' : ''}
          {commands.length ? `${commands.length} ${t('命令')}` : ''}
          {commands.length && files.length ? ' · ' : ''}
          {files.length ? `${files.length} ${t('文件')}` : ''}
        </span>
        {streaming && <Loader2 size={11} className="animate-spin text-[var(--text-muted)]" />}
        <ChevronDown size={13} className={cn('work-trace-chevron', open && 'is-open')} />
      </button>

      {open && (
        <div className="work-trace-body">
          {tasks.length > 0 && (
            <section className="work-panel">
              <div className="work-panel-head">
                <ListTodo size={12} strokeWidth={1.6} />
                <span>{t('任务')}</span>
                <span className="work-panel-count">{doneCount}/{tasks.length}</span>
              </div>
              <div className="work-task-list">
                {tasks.map((task) => (
                  <div className={cn('work-task', `is-${task.status}`)} key={task.id}>
                    <StatusIcon status={task.status} />
                    <span>{task.title}</span>
                    {task.status === 'doing' && <span className="work-task-hint">{t('进行中')}</span>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {commands.length > 0 && (
            <section className="work-terminal">
              <div className="work-terminal-head">
                <span className="terminal-dots"><i /><i /><i /></span>
                <Terminal size={11} strokeWidth={1.6} />
                <span>{t('终端')}</span>
                <span className="work-terminal-note">命令建议 · 不会自动执行</span>
              </div>
              <div className="work-terminal-body">
                {commands.map((command) => (
                  <div className="work-command-line" key={command.id}>
                    <pre><span className="terminal-prompt">$</span> {command.command}</pre>
                    {nativeReady && (
                      <button
                        type="button"
                        className="work-run-command"
                        onClick={() => {
                          if (window.confirm(`${t('在设备上执行此命令？需要已授权的 Root 或 Shizuku。')}\n\n${command.command}`)) {
                            runNativeCommand(command.command, false)
                          }
                        }}
                      >
                        {t('在设备上运行')}
                      </button>
                    )}
                  </div>
                ))}
                {nativeEvent?.type === 'command-result' && (
                  <pre className="work-command-result">{nativeEvent.output || `exit ${nativeEvent.code}`}</pre>
                )}
              </div>
            </section>
          )}

          {files.length > 0 && (
            <section className="work-files">
              <div className="work-panel-head">
                <FileCode2 size={12} strokeWidth={1.6} />
                <span>{t('生成的文件')}</span>
                <span className="work-panel-count">{files.length}</span>
              </div>
              {files.map((file) => (
                <details className="work-file" key={file.id}>
                  <summary>
                    <FileCode2 size={13} strokeWidth={1.5} />
                    <span className="work-file-path">{file.path}</span>
                    <span className="work-file-lines">{file.lines} 行</span>
                    <ChevronDown size={12} className="work-file-chevron" />
                  </summary>
                  <div className="work-file-toolbar">
                    <span>{t('生成的文件')}</span>
                    <button type="button" onClick={() => setPreviewFile(file)}>
                      <Eye size={11} />{t('预览')}
                    </button>
                    <button type="button" onClick={() => downloadWorkFile(file)}>
                      <Download size={11} />{t('下载')}
                    </button>
                  </div>
                  <pre className="work-file-code">{file.content}</pre>
                </details>
              ))}
            </section>
          )}
        </div>
      )}
      {previewFile && <FilePreview file={previewFile} onClose={() => setPreviewFile(null)} />}
    </div>
  )
}
