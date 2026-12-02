export function isDefinitelyOffline(nav = globalThis.navigator) {
  return Boolean(nav && nav.onLine === false)
}

export function featureCacheMissMessage(feature, { offline = isDefinitelyOffline(), onlineMessage } = {}) {
  if (offline) return `当前没有网络，${feature}还没缓存。联网打开一次后就能离线使用。`
  return onlineMessage || `${feature}没有打开，请再试一次。`
}
