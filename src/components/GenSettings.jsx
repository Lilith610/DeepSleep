import React, { useEffect, useMemo, useState } from 'react'
import { Check, Image as ImageIcon, KeyRound, Sparkles, Video, X } from 'lucide-react'
import { useI18n } from '../i18n/I18nContext.jsx'
import {
  GEN_PRESETS,
  getPreset,
  loadGenConfig,
  saveGenConfig,
} from '../lib/imagegen.js'
import '../app-gen.css'

const EMPTY_KEY = ''

/** 切换服务商时把地址与模型回填成该服务商的默认值，保留已填的 Key。 */
function applyPreset(current, providerId) {
  const preset = getPreset(providerId)
  return {
    ...current,
    provider: providerId,
    image: {
      ...current.image,
      baseUrl: preset.image.baseUrl,
      model: preset.image.model,
      sizeField: preset.image.sizeField,
    },
    video: {
      ...current.video,
      baseUrl: preset.video?.baseUrl || '',
      model: preset.video?.model || '',
      apiKey: current.video.apiKey || current.image.apiKey,
    },
  }
}

export default function GenSettings({ notify }) {
  const { t } = useI18n()
  const [config, setConfig] = useState(() => loadGenConfig())
  const [dirty, setDirty] = useState(false)
  const [reveal, setReveal] = useState(false)

  useEffect(() => {
    setConfig(loadGenConfig())
  }, [])

  const preset = useMemo(() => getPreset(config.provider), [config.provider])
  const imageReady = Boolean(config.image.apiKey && config.image.baseUrl && config.image.model)
  const videoReady = Boolean(config.video.model && (config.video.apiKey || config.image.apiKey))

  const patch = (section, key, value) => {
    setConfig((current) => {
      const next = { ...current, [section]: { ...current[section], [key]: value } }
      if (section === 'image' && key === 'apiKey' && !current.video.apiKey) {
        next.video = { ...next.video, apiKey: value }
      }
      return next
    })
    setDirty(true)
  }

  const changeProvider = (providerId) => {
    setConfig((current) => applyPreset(current, providerId))
    setDirty(true)
  }

  const save = () => {
    const next = { ...config, video: { ...config.video, apiKey: config.video.apiKey || config.image.apiKey } }
    saveGenConfig(next)
    setConfig(next)
    setDirty(false)
    notify?.(t('生成能力配置已保存'), 'success')
  }

  const clear = () => {
    const next = { ...config, image: { ...config.image, apiKey: EMPTY_KEY }, video: { ...config.video, apiKey: EMPTY_KEY } }
    saveGenConfig(next)
    setConfig(next)
    setDirty(false)
    notify?.(t('已清除生成 API Key'), 'info')
  }

  return (
    <section className="settings-section gen-section">
      <div className="settings-label"><Sparkles size={13} />{t('生成能力 · 图片与视频')}</div>

      <p className="gen-note">
        {t('填了 Key 之后，工作模式里要求「画一张 / 生成视频」会直接调用你配置的接口出图；没填则退回本地 Canvas 渲染的设计稿。Key 只存在这台设备的本地存储里。')}
      </p>

      <div className="gen-row">
        <span className="gen-label">{t('服务商')}</span>
        <div className="gen-providers">
          {GEN_PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`gen-chip ${config.provider === item.id ? 'is-active' : ''}`}
              onClick={() => changeProvider(item.id)}
            >
              {t(item.name)}
            </button>
          ))}
        </div>
        <p className="gen-hint">{t(preset.note)}</p>
      </div>

      <div className="gen-row">
        <label className="gen-label" htmlFor="gen-key"><KeyRound size={12} />{t('API Key')}</label>
        <div className="gen-input-wrap">
          <input
            id="gen-key"
            className="gen-input"
            type={reveal ? 'text' : 'password'}
            value={config.image.apiKey}
            placeholder="sk-..."
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => patch('image', 'apiKey', event.target.value)}
          />
          <button type="button" className="gen-eye" onClick={() => setReveal((value) => !value)} aria-label={t('显示或隐藏')}>
            {reveal ? <X size={13} /> : <Check size={13} />}
          </button>
        </div>
      </div>

      <div className="gen-grid">
        <div className="gen-row">
          <span className="gen-label"><ImageIcon size={12} />{t('图片接口')}</span>
          <input
            className="gen-input"
            value={config.image.baseUrl}
            placeholder="https://api.example.com/v1"
            spellCheck={false}
            onChange={(event) => patch('image', 'baseUrl', event.target.value)}
          />
          <input
            className="gen-input"
            value={config.image.model}
            placeholder={t('模型名，例如 Kwai-Kolors/Kolors')}
            spellCheck={false}
            onChange={(event) => patch('image', 'model', event.target.value)}
          />
        </div>
        <div className="gen-row">
          <span className="gen-label"><Video size={12} />{t('视频接口')}</span>
          <input
            className="gen-input"
            value={config.video.baseUrl}
            placeholder={t('留空则沿用图片接口')}
            spellCheck={false}
            onChange={(event) => patch('video', 'baseUrl', event.target.value)}
          />
          <input
            className="gen-input"
            value={config.video.model}
            placeholder={t('模型名，例如 Wan-AI/Wan2.1-T2V-14B')}
            spellCheck={false}
            onChange={(event) => patch('video', 'model', event.target.value)}
          />
        </div>
      </div>

      <div className="gen-status">
        <span className={`gen-dot ${imageReady ? 'is-on' : ''}`} />
        <span>{imageReady ? t('图片生成已就绪') : t('未配置图片生成')}</span>
        <span className={`gen-dot ${videoReady ? 'is-on' : ''}`} />
        <span>{videoReady ? t('视频生成已就绪') : t('未配置视频生成')}</span>
      </div>

      <div className="gen-actions">
        <button type="button" className="gen-btn is-primary" onClick={save} disabled={!dirty}>{t('保存')}</button>
        <button type="button" className="gen-btn" onClick={clear}>{t('清除 Key')}</button>
      </div>

      <p className="gen-foot">
        {t('注意：远程生成按服务商计价，长视频和批量出图费用不低；接口需允许浏览器跨域（CORS），否则请改用中转网关。')}
      </p>
    </section>
  )
}
