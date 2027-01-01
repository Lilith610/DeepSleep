/**
 * 工作模式产物 → 应用私目录。
 * 浏览器里没有原生桥时全部降级为内存 + 下载，不报错。
 */
import { hasNativeBridge, listAppFiles, writeAppFile, deleteAppFile, readAppFile } from './native.js'

const LS_KEY = 'dsc.workspace.index'

function readIndex() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]') } catch { return [] }
}

function writeIndex(list) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(list.slice(0, 200))) } catch { /* ignore */ }
}

/** 相对路径：把模型给的 path 清洗成安全的名字。 */
export function safeWorkPath(path, fallback = 'untitled.txt') {
  const cleaned = String(path || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((part) => part && part !== '..' && part !== '.')
    .join('/')
  return cleaned || fallback
}

/** 当前工作区里的子目录（一个新的小工作区 / 已有工作区）。 */
export function listWorkspaceFolders() {
  const result = listWorkspace()
  return (result.files || [])
    .filter((item) => item.isDir)
    .map((item) => item.name)
    .filter(Boolean)
}

/** 把一组 dsh-file 产物写入指定工作区；返回写入结果列表。 */
export function saveWorkFiles(files = [], folder = '') {
  const prefix = safeWorkPath(folder || '', '').replace(/\/+$/, '')
  const results = []
  for (const file of files) {
    const rawPath = safeWorkPath(file.path || file.name)
    const path = prefix ? `${prefix}/${rawPath}` : rawPath
    if (hasNativeBridge()) {
      const result = writeAppFile(path, file.content || '')
      results.push({ path, ok: Boolean(result?.ok), error: result?.error })
    } else {
      results.push({ path, ok: false, error: 'NO_BRIDGE' })
    }
  }
  if (results.some((item) => item.ok)) {
    const index = readIndex()
    results.filter((item) => item.ok).forEach((item) => {
      const existing = index.findIndex((entry) => entry.path === item.path)
      const entry = { path: item.path, savedAt: Date.now() }
      if (existing >= 0) index[existing] = entry
      else index.unshift(entry)
    })
    writeIndex(index)
  }
  return results
}

/** 统一列目录：有原生桥用原生，否则用本地索引（只读展示）。 */
export function listWorkspace() {
  if (hasNativeBridge()) {
    const result = listAppFiles()
    if (result?.ok) return result
  }
  const index = readIndex()
  return {
    ok: true,
    root: '浏览器沙盒（仅索引）',
    files: index.map((entry) => ({
      name: entry.path.split('/').pop(),
      path: entry.path,
      size: 0,
      modified: entry.savedAt,
      isDir: false,
      virtual: true,
    })),
  }
}

export function removeWorkspaceFile(path) {
  if (hasNativeBridge()) {
    const result = deleteAppFile(path)
    if (result?.ok) {
      writeIndex(readIndex().filter((entry) => entry.path !== path))
    }
    return result
  }
  writeIndex(readIndex().filter((entry) => entry.path !== path))
  return { ok: true }
}

export function readWorkspaceFile(path) {
  if (hasNativeBridge()) return readAppFile(path)
  const entry = readIndex().find((item) => item.path === path)
  return entry ? { ok: true, content: '' } : { ok: false, error: '文件不在本机' }
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(2)} MB`
}
