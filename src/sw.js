import { attachShellWorker } from './shell-cache.js'

attachShellWorker(self, {
  cacheName: __KAICOU_CACHE__,
  precache: __KAICOU_PRECACHE__,
  warm: __KAICOU_WARM__,
})
