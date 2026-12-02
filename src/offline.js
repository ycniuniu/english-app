export const TRANSLATE_OFFLINE_MESSAGE = '当前没有网络，翻译需要联网才能用。'
export const PHOTO_OFFLINE_MESSAGE = '当前没有网络，拍照翻译需要联网才能用。'
export const TRANSLATE_PANEL_OFFLINE_MESSAGE = '当前没有网络。翻译和拍照翻译都要联网，离线时不能用。'

export function isDefinitelyOffline(nav = globalThis.navigator) {
  return Boolean(nav && nav.onLine === false)
}

export function featureCacheMissMessage(feature, { offline = isDefinitelyOffline(), onlineMessage } = {}) {
  if (offline) return `当前没有网络，${feature}还没缓存。联网打开一次后就能离线使用。`
  return onlineMessage || `${feature}没有打开，请再试一次。`
}
