/** 看板娘（大肥鱼）设置：开关、大小、自定义形象。全部存 localStorage，不动服务器。 */
import { useEffect, useState } from 'react'

const KEY = 'dsc.mascot'
const EVENT = 'dsc:mascot-changed'
/** 自定义形象上限：localStorage 一般 5MB，留一半给对话数据。 */
export const MASCOT_CUSTOM_MAX = 1.6 * 1024 * 1024

export const DEFAULT_MASCOT = {
  enabled: true,
  size: 1,
  mode: 'official',
  customSrc: '',
  customName: '',
  customModel: '',
}

export function loadMascotConfig() {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_MASCOT }
    const parsed = JSON.parse(raw)
    return {
      enabled: parsed.enabled !== false,
      size: clampSize(parsed.size),
      mode: parsed.mode === 'image' || parsed.mode === 'custom' ? parsed.mode : 'official',
      customSrc: typeof parsed.customSrc === 'string' ? parsed.customSrc : '',
      customName: typeof parsed.customName === 'string' ? parsed.customName : '',
      customModel: typeof parsed.customModel === 'string' ? parsed.customModel : '',
    }
  } catch {
    return { ...DEFAULT_MASCOT }
  }
}

export function saveMascotConfig(next) {
  const config = {
    enabled: next?.enabled !== false,
    size: clampSize(next?.size),
    mode: next?.mode === 'image' || next?.mode === 'custom' ? next.mode : 'official',
    customSrc: typeof next?.customSrc === 'string' ? next.customSrc : '',
    customName: typeof next?.customName === 'string' ? next.customName : '',
    customModel: typeof next?.customModel === 'string' ? next.customModel : '',
  }
  try { localStorage.setItem(KEY, JSON.stringify(config)) } catch { /* ignore */ }
  try { window.dispatchEvent(new CustomEvent(EVENT)) } catch { /* ignore */ }
  return config
}

export function clampSize(value) {
  const size = Number(value)
  if (!Number.isFinite(size)) return 1
  return Math.min(1.4, Math.max(0.6, Math.round(size * 100) / 100))
}

/** 把用户选的图片读成 dataURL；GIF / APNG / WebP 保留原始动画，其它压缩成 512px PNG。 */
export function readMascotFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) {
      reject(new Error('请选择图片文件（PNG / GIF / WebP）'))
      return
    }
    const animated = /gif|apng|webp/i.test(file.type) || /\.(gif|apng|webp)$/i.test(file.name || '')
    if (animated && file.size > MASCOT_CUSTOM_MAX) {
      reject(new Error('动图太大了，请控制在 1.5MB 以内'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.onload = () => {
      if (animated) {
        resolve(String(reader.result))
        return
      }
      const image = new Image()
      image.onerror = () => reject(new Error('图片解析失败'))
      image.onload = () => {
        const max = 512
        const scale = Math.min(1, max / Math.max(image.width, image.height))
        const width = Math.max(1, Math.round(image.width * scale))
        const height = Math.max(1, Math.round(image.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(image, 0, 0, width, height)
        resolve(canvas.toDataURL('image/png'))
      }
      image.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

/** 订阅配置变化，返回 [config, update]。 */
export function useMascotConfig() {
  const [config, setConfig] = useState(loadMascotConfig)
  useEffect(() => {
    const sync = () => setConfig(loadMascotConfig())
    window.addEventListener(EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  return [config, (patch) => saveMascotConfig({ ...loadMascotConfig(), ...patch })]
}

/* --------------------- 自定义 Live2D 模型（zip 存在 IndexedDB） --------------------- */

const MODEL_KEY = 'dsc.mascot.model'
export const MASCOT_MODEL_MAX = 24 * 1024 * 1024

/**
 * 校验一个 zip 到底是不是能用的 Live2D 模型包。
 * 之前随便什么压缩包都能存进去，播放器一加载就整个报错；现在上传前先说清楚。
 */
export async function inspectLive2DZip(buffer) {
  let zip
  try {
    const { default: JSZip } = await import('jszip')
    zip = await JSZip.loadAsync(buffer)
  } catch {
    return { ok: false, reason: '这个文件解压不了，不是 zip 压缩包' }
  }
  const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir)
  if (!names.length) return { ok: false, reason: '压缩包是空的' }
  const modelPath = names.find((name) => /\.model3\.json$/i.test(name))
    || names.find((name) => /(^|\/)model\.json$/i.test(name))
  if (!modelPath) {
    return { ok: false, reason: '包里找不到 .model3.json / model.json，这不是 Live2D 模型（看起来像普通资源包）' }
  }
  const moc = names.find((name) => /\.moc3$/i.test(name)) || names.find((name) => /\.moc$/i.test(name))
  if (!moc) return { ok: false, reason: '缺少 .moc3 模型文件，这个包不完整' }
  let json
  try {
    json = JSON.parse(await zip.file(modelPath).async('string'))
  } catch {
    return { ok: false, reason: '模型 json 解析失败，压缩包可能损坏' }
  }
  const textures = Array.isArray(json?.textures) ? json.textures : []
  if (textures.length) {
    const base = modelPath.includes('/') ? modelPath.slice(0, modelPath.lastIndexOf('/') + 1) : ''
    const missing = textures.filter((texture) => {
      const clean = String(texture).replace(/^\.\//, '')
      return !zip.file(base + clean) && !zip.file(clean)
    })
    if (missing.length === textures.length) {
      return { ok: false, reason: '模型里写的贴图一张都找不到，可能不是这套模型的包' }
    }
  }
  return { ok: true, modelPath, textures: textures.length }
}

export async function saveMascotModel(buffer, name) {
  const { saveAux } = await import('./storage.js')
  return saveAux(MODEL_KEY, { name: name || '', buffer })
}

export async function loadMascotModel() {
  const { loadAux } = await import('./storage.js')
  const value = await loadAux(MODEL_KEY)
  return value && value.buffer ? value : null
}

export async function clearMascotModel() {
  const { removeAux } = await import('./storage.js')
  return removeAux(MODEL_KEY)
}
