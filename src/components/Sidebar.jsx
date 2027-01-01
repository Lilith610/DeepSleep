import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  FileArchive,
  ListChecks,
  MoreHorizontal,
  Pin,
  PinOff,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { cn, formatShortDate, groupSessions } from '../lib/utils.js'
import { useI18n } from '../i18n/I18nContext.jsx'
import { loadAvatar } from '../lib/avatar.js'
import { useAccountName } from '../lib/account.js'

function SessionRow({ session, index = 0, active, onSelect, onTogglePin, onDelete, selectMode, selected, onToggleSelect, t }) {
  const [actionsOpen, setActionsOpen] = useState(false)
  const stop = (event) => {
    event.stopPropagation()
    event.preventDefault()
  }
  return (
    <div
      className={cn('session-row-wrap', active && 'is-active', selectMode && 'is-selecting')}
      style={{ '--i': Math.min(index, 14) }}
    >
      <div
        className="session-row"
        onClick={() => (selectMode ? onToggleSelect(session.id) : onSelect(session.id))}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            selectMode ? onToggleSelect(session.id) : onSelect(session.id)
          }
        }}
        aria-current={active ? 'page' : undefined}
        aria-selected={selectMode ? selected : undefined}
      >
        {selectMode && (
          <span className={cn('session-select-check', selected && 'is-checked')}>
            {selected && <Check size={11} strokeWidth={2.4} />}
          </span>
        )}
        <span className="session-row-title">{session.title || t('未命名对话')}</span>
        <span className="session-row-meta">{active ? '' : formatShortDate(session.updatedAt)}</span>
        {!selectMode && (
          <button
            type="button"
            className="session-row-more"
            title={t('更多操作')}
            aria-label={t('更多操作')}
            onClick={(event) => { stop(event); setActionsOpen((value) => !value) }}
          >
            <MoreHorizontal size={15} />
          </button>
        )}
      </div>
      {!selectMode && actionsOpen && (
        <div className="session-row-actions" onClick={stop}>
          <button
            type="button"
            onClick={(event) => { stop(event); setActionsOpen(false); onTogglePin(session.id) }}
          >
            {session.pinned ? <PinOff size={12} /> : <Pin size={12} />}
            {session.pinned ? t('取消置顶') : t('置顶')}
          </button>
          <button
            type="button"
            className="is-danger"
            onClick={(event) => { stop(event); setActionsOpen(false); onDelete(session.id) }}
          >
            <Trash2 size={12} />
            {t('删除')}
          </button>
        </div>
      )}
    </div>
  )
}

export default function Sidebar({
  sessions,
  activeId,
  open,
  onClose,
  onSelect,
  onImport,
  onOpenSettings,
  onTogglePin,
  onDelete,
  onBulkDelete,
  onBulkPin,
  onOpenHit,
  apiReady,
}) {
  const { t } = useI18n()
  const [avatar, setAvatar] = useState(loadAvatar)
  const [accountName] = useAccountName()
  useEffect(() => {
    const refresh = () => setAvatar(loadAvatar())
    window.addEventListener('dsc-avatar-changed', refresh)
    return () => window.removeEventListener('dsc-avatar-changed', refresh)
  }, [])
  const [query, setQuery] = useState('')
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const searchRef = useRef(null)

  const toggleSelect = (id) => {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const exitSelectMode = () => {
    setSelectMode(false)
    setSelectedIds(new Set())
  }

  React.useEffect(() => {
    setSelectedIds((current) => {
      if (!current.size) return current
      const valid = new Set(sessions.map((session) => session.id))
      return new Set([...current].filter((id) => valid.has(id)))
    })
  }, [sessions])

  // 全文检索：逐条消息匹配，带上下文片段，点进去能定位到那一条。
  const hits = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (keyword.length < 1) return null
    const results = []
    for (const session of sessions) {
      const titleHit = (session.title || '').toLowerCase().includes(keyword)
      for (const message of session.messages || []) {
        const content = message.content || ''
        const index = content.toLowerCase().indexOf(keyword)
        if (index < 0) {
          if (titleHit && message.role === 'user' && content) {
            results.push({
              sessionId: session.id,
              messageId: message.id,
              title: session.title || '未命名对话',
              role: message.role,
              before: '',
              match: '',
              after: content.slice(0, 70),
              createdAt: message.createdAt,
            })
          }
          continue
        }
        const start = Math.max(0, index - 28)
        const end = Math.min(content.length, index + keyword.length + 56)
        results.push({
          sessionId: session.id,
          messageId: message.id,
          title: session.title || '未命名对话',
          role: message.role,
          before: `${start > 0 ? '…' : ''}${content.slice(start, index)}`,
          match: content.slice(index, index + keyword.length),
          after: `${content.slice(index + keyword.length, end)}${end < content.length ? '…' : ''}`,
          createdAt: message.createdAt,
        })
        if (results.length >= 80) break
      }
      if (results.length >= 80) break
    }
    return results
  }, [sessions, query])

  const { pinned, groups } = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    const filtered = keyword
      ? sessions.filter((session) => session.title?.toLowerCase().includes(keyword))
      : sessions
    const workByWorkspace = new Map()
    const loose = []
    for (const session of filtered) {
      if (!session.pinned && session.workspace) {
        const name = String(session.workspace)
        if (!workByWorkspace.has(name)) workByWorkspace.set(name, [])
        workByWorkspace.get(name).push(session)
      } else {
        loose.push(session)
      }
    }
    const base = groupSessions(loose)
    const workGroups = [...workByWorkspace.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'zh-Hans-CN'))
      .map(([name, list]) => [`工作区 · ${name}`, list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))])
    return { pinned: base.pinned, groups: [...workGroups, ...base.groups] }
  }, [sessions, query])

  const visibleIds = [...pinned, ...groups.flatMap(([, list]) => list)].map((session) => session.id)
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id))
  const selectedSessions = sessions.filter((session) => selectedIds.has(session.id))
  const allPinned = selectedSessions.length > 0 && selectedSessions.every((session) => session.pinned)

  React.useEffect(() => {
    const handler = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const pickSession = (id) => {
    onSelect(id)
    onClose?.()
  }

  return (
    <>
      {open && <button type="button" className="mobile-scrim" onClick={onClose} aria-label="关闭侧边栏" />}
      <aside className={cn('sidebar', open && 'is-open')} aria-label="对话列表">
        <div className="sidebar-inner">
          <div className="sidebar-search-row">
            <div className="search-box">
              <Search size={16} strokeWidth={1.6} />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('搜索对话内容...')}
                aria-label={t('搜索对话')}
              />
              {query ? (
                <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label={t('清除搜索')}>
                  <X size={12} />
                </button>
              ) : null}
            </div>
            <button type="button" className="sidebar-import-button" title={t('导入 DeepSeek 数据')} onClick={onImport}>
              <FileArchive size={17} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              className={cn('sidebar-import-button', selectMode && 'is-active')}
              title={selectMode ? t('退出多选') : t('多选对话')}
              onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
            >
              <ListChecks size={17} strokeWidth={1.5} />
            </button>
          </div>

          {selectMode && (
            <div className="sidebar-select-bar">
              <span>{t('已选择 {n} 项', { n: selectedIds.size })}</span>
              <button
                type="button"
                onClick={() => setSelectedIds(allSelected ? new Set() : new Set(visibleIds))}
              >
                {allSelected ? t('取消全选') : t('全选')}
              </button>
              <button type="button" onClick={exitSelectMode}>{t('完成')}</button>
            </div>
          )}

          <div className="sidebar-scroll">
            {hits && (
              <section className="session-section search-hits">
                <div className="section-heading">
                  <span>{t('消息内容')}</span>
                  <span className="section-count">{hits.length}</span>
                </div>
                <div className="search-hit-list">
                  {hits.map((hit) => (
                    <button
                      type="button"
                      key={`${hit.sessionId}-${hit.messageId}`}
                      className="search-hit"
                      onClick={() => {
                        onOpenHit?.(hit.sessionId, hit.messageId)
                        onClose?.()
                      }}
                    >
                      <span className="search-hit-head">
                        <span className="search-hit-title">{hit.title}</span>
                        <span className="search-hit-role">{hit.role === 'user' ? t('我') : 'AI'}</span>
                      </span>
                      <span className="search-hit-text">
                        {hit.before}
                        {hit.match ? <mark>{hit.match}</mark> : null}
                        {hit.after}
                      </span>
                    </button>
                  ))}
                </div>
                {!hits.length && (
                  <p className="search-hit-empty">{t('没有找到包含该关键词的消息')}</p>
                )}
              </section>
            )}

            {pinned.length > 0 && (
              <section className="session-section pinned-section">
                <div className="section-heading">
                  <span>{t('置顶')}</span>
                  <button type="button" className="section-tool" title={t('多选对话')} onClick={() => setSelectMode(true)}>
                    <SlidersHorizontal size={14} strokeWidth={1.5} />
                  </button>
                </div>
                <div className="session-list">
                  {pinned.map((session, index) => (
                    <SessionRow
                      key={session.id}
                      index={index}
                      session={session}
                      active={session.id === activeId}
                      onSelect={pickSession}
                      onTogglePin={onTogglePin}
                      onDelete={onDelete}
                      selectMode={selectMode}
                      selected={selectedIds.has(session.id)}
                      onToggleSelect={toggleSelect}
                      t={t}
                    />
                  ))}
                </div>
              </section>
            )}

            {groups.map(([label, list]) => (
              <section className="session-section" key={label}>
                <div className="section-heading">
                  <span>{t(label)}</span>
                  <span className="section-count">{list.length}</span>
                </div>
                <div className="session-list">
                  {list.map((session, index) => (
                    <SessionRow
                      key={session.id}
                      index={(pinned?.length || 0) + index}
                      session={session}
                      active={session.id === activeId}
                      onSelect={pickSession}
                      onTogglePin={onTogglePin}
                      onDelete={onDelete}
                      selectMode={selectMode}
                      selected={selectedIds.has(session.id)}
                      onToggleSelect={toggleSelect}
                      t={t}
                    />
                  ))}
                </div>
              </section>
            ))}

            {!sessions.length && (
              <div className="sidebar-empty">
                <p>{t('还没有对话')}</p>
                <span>{t('导入 DeepSeek 历史记录，或直接在右侧开始。')}</span>
                <button type="button" onClick={onImport}>{t('导入数据')}</button>
              </div>
            )}

            {sessions.length > 0 && !pinned.length && !groups.length && !hits?.length && (
              <div className="sidebar-empty">
                <p>{t('没有找到相关对话')}</p>
                <span>{t('换一个关键词试试。')}</span>
              </div>
            )}
          </div>

          {selectMode && selectedIds.size > 0 && (
            <div className="sidebar-bulk-bar">
              <button type="button" onClick={() => onBulkPin([...selectedIds], !allPinned)}>
                {allPinned ? <PinOff size={14} /> : <Pin size={14} />}
                {allPinned ? t('取消置顶') : t('置顶')}
              </button>
              <button type="button" className="is-danger" onClick={() => onBulkDelete([...selectedIds])}>
                <Trash2 size={14} />{t('删除')}
              </button>
            </div>
          )}

          <div className="sidebar-footer">
            <button type="button" className="user-row" onClick={() => { onOpenSettings(); onClose?.() }}>
              <div className="avatar">
                {avatar ? <img src={avatar} alt="" /> : 'D'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="user-name">{accountName}</div>
                <div className="user-sub">{apiReady ? t('DeepSeek API 已连接') : t('点击配置 API Key')}</div>
              </div>
              <MoreHorizontal size={16} className="text-[var(--text-muted)]" />
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}
