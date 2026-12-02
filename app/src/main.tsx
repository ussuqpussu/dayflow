import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { requestPersistentStorage } from './db/db'
import './styles/tokens.css'
import './styles/app.css'
import { App } from './ui/App'
import { initAppearance } from './ui/store'
import { initViewportFix } from './ui/viewport'

initAppearance()
initViewportFix()
void requestPersistentStorage()
if ('serviceWorker' in navigator && import.meta.env.PROD) registerSW({ immediate: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
