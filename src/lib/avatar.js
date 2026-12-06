/** 本地账号头像：压缩成 256px 的 JPEG dataURL 存 localStorage，避免撑爆存储。 */
const KEY = 'dsc.avatar'

export function loadAvatar() {
  try { return localStorage.getItem(KEY) || '' } catch { return '' }
}

export function saveAvatar(dataUrl) {
  try { localStorage.setItem(KEY, dataUrl || '') } catch { /* ignore */ }
}

export function clearAvatar() {
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
}

/** 把用户选的图片压缩成正方形 JPEG dataURL。 */
export function readAvatarFile(file, size = 256) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) {
      reject(new Error('请选择图片文件'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.onload = () => {
      const image = new Image()
      image.onerror = () => reject(new Error('图片解析失败'))
      image.onload = () => {
        const side = Math.min(image.width, image.height)
        const sx = (image.width - side) / 2
        const sy = (image.height - side) / 2
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(image, sx, sy, side, side, 0, 0, size, size)
        resolve(canvas.toDataURL('image/jpeg', 0.86))
      }
      image.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

/** QQ 加群 / 加好友的深链，优先用 App 唤起，失败退回网页。 */
export const QQ_GROUP = '657052934'
export const QQ_DEVELOPER = '3647054972'

export function qqGroupUrl(uin = QQ_GROUP) {
  return `mqqapi://card/show_pslcard?src_type=internal&version=1&uin=${encodeURIComponent(uin)}&card_type=group&source=qrcode`
}

export function qqFriendUrl(uin = QQ_DEVELOPER) {
  return `mqqapi://card/show_pslcard?src_type=internal&version=1&uin=${encodeURIComponent(uin)}&card_type=person&source=qrcode`
}

/** 打开外部链接：原生桥优先，其次 location，再退化为复制。 */
export function openExternal(url) {
  try {
    if (typeof window.DeepSleepAndroid?.openExternal === 'function') {
      window.DeepSleepAndroid.openExternal(url)
      return 'native'
    }
  } catch { /* ignore */ }
  try {
    window.location.href = url
    return 'location'
  } catch {
    return 'fail'
  }
}
