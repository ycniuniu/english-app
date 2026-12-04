import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.jsx'
import { bootCloudSync } from './cloud-sync.js'
import { initSpeech } from './speech.js'
import './styles.css'

function paintSyncing() {
  const root = document.getElementById('root')
  if (!root) return
  const note = document.createElement('p')
  note.textContent = '正在核对云端备份…'
  note.setAttribute('role', 'status')
  note.style.cssText = 'margin:0;padding:24px 16px;font:16px/1.5 sans-serif;color:#231c15;'
  root.replaceChildren(note)
}

async function start() {
  const fileMode = typeof location !== 'undefined' && location.protocol === 'file:'
  const online = typeof navigator === 'undefined' || navigator.onLine !== false
  if (!fileMode && online) {
    paintSyncing()
    try {
      await bootCloudSync()
    } catch {
      // Keep the records already on this device.
    }
  }
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

initSpeech()
start()
