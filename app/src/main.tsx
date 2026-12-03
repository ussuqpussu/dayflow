import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { requestPersistentStorage } from './db/db'
import './styles/tokens.css'
import './styles/app.css'
import { App } from './ui/App'
import { initAppearance } from './ui/store'
import { initViewportFix } from './ui/viewport'
import { nativeKind } from './ui/native'

initAppearance()
initViewportFix()
void requestPersistentStorage()
// В .exe и .apk файлы уже лежат на устройстве: кэш service worker там не нужен и мешал бы обновлениям.
if ('serviceWorker' in navigator && import.meta.env.PROD && !nativeKind()) registerSW({ immediate: true })

// Строки списка появляются по очереди только при запуске.
document.documentElement.classList.add('intro')
window.setTimeout(() => document.documentElement.classList.remove('intro'), 1200)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
