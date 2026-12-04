/**
 * 朗读控制器：全局单例，关掉长按面板/切面板都不会中断朗读。
 *
 * DeepSeek 客户端里的「四种音色」是服务端合成，没有开源实现，
 * 这里用系统 TTS（原生 TextToSpeech / 浏览器 speechSynthesis）按
 * 音高、语速、音色偏好调出接近的四种风格。
 */
import { speakText, stopSpeaking } from './native.js'

export const VOICES = [
  { id: 'warm', label: '温柔', pitch: 1.06, rate: 0.94, prefer: 'female' },
  { id: 'clear', label: '知性', pitch: 0.98, rate: 1.0, prefer: 'female' },
  { id: 'deep', label: '磁性', pitch: 0.82, rate: 0.96, prefer: 'male' },
  { id: 'lively', label: '活泼', pitch: 1.18, rate: 1.08, prefer: 'female' },
]

const KEY = 'dsc.voiceId'

export function getVoiceId() {
  try {
    const saved = localStorage.getItem(KEY)
    if (VOICES.some((voice) => voice.id === saved)) return saved
  } catch { /* ignore */ }
  return VOICES[0].id
}

export function setVoiceId(id) {
  if (!VOICES.some((voice) => voice.id === id)) return getVoiceId()
  try { localStorage.setItem(KEY, id) } catch { /* ignore */ }
  return id
}

export function getVoice(id) {
  return VOICES.find((voice) => voice.id === id) || VOICES[0]
}

/* ------------------------------- 状态订阅 ------------------------------- */

let state = { speaking: false, messageId: '', text: '' }
const listeners = new Set()

function emit(next) {
  state = next
  listeners.forEach((listener) => {
    try { listener(state) } catch { /* ignore */ }
  })
}

export function subscribeSpeech(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getSpeechState() {
  return state
}

export function stopSpeech() {
  stopSpeaking()
  emit({ speaking: false, messageId: '', text: '' })
}

/** 朗读；同一段文字再次调用就是停止（开关式）。 */
export function toggleSpeech(text, messageId, voiceId = getVoiceId()) {
  if (!text || !text.trim()) return false
  if (state.speaking && state.messageId === messageId) {
    stopSpeech()
    return false
  }
  const voice = getVoice(voiceId)
  const ok = speakText(text, { pitch: voice.pitch, rate: voice.rate, prefer: voice.prefer })
  if (ok) emit({ speaking: true, messageId, text })
  else emit({ speaking: false, messageId: '', text: '' })
  return ok
}

/** 换音色时如果正在朗读，自动用新音色重读。 */
export function reSpeakWithVoice(voiceId) {
  const id = setVoiceId(voiceId)
  if (state.speaking && state.text) {
    const messageId = state.messageId
    const text = state.text
    stopSpeaking()
    const voice = getVoice(id)
    const ok = speakText(text, { pitch: voice.pitch, rate: voice.rate, prefer: voice.prefer })
    emit({ speaking: ok, messageId, text: ok ? text : '' })
  }
  return id
}
