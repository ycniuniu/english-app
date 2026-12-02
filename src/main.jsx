import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.jsx'
import { registerAppShell } from './register-shell.js'
import { initSpeech } from './speech.js'
import './styles.css'

initSpeech()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

registerAppShell({
  prod: import.meta.env.PROD,
  nav: navigator,
  location: window.location,
  isSecureContext: window.isSecureContext,
})
