export function registerAppShell({
  prod = false,
  nav = globalThis.navigator,
  location = globalThis.location,
  isSecureContext = globalThis.isSecureContext,
} = {}) {
  if (!prod) return Promise.resolve(false)
  const register = nav?.serviceWorker?.register
  if (typeof register !== 'function') return Promise.resolve(false)
  const protocol = location?.protocol
  const host = location?.hostname
  const secure =
    isSecureContext === true || protocol === 'https:' || host === 'localhost' || host === '127.0.0.1'
  if (!secure) return Promise.resolve(false)

  const call = register.bind(nav.serviceWorker)
  return Promise.resolve()
    .then(() => call('/sw.js', { scope: '/', updateViaCache: 'none' }))
    .then(() => true)
    .catch(() =>
      Promise.resolve()
        .then(() => call('/sw.js', { scope: '/' }))
        .then(() => true)
        .catch(() => false),
    )
}
