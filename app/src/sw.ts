/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute, type PrecacheEntry } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (PrecacheEntry | string)[] }

// Кэш приложения: после первого открытия оно работает без сети. Данные лежат в IndexedDB и обновлением не затрагиваются.
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()
// Страница о приложении (about/) — отдельный сайт, её service worker не перехватывает.
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/\/about\//] }))

void self.skipWaiting()
clientsClaim()

interface Payload {
  title: string
  body: string
  tag?: string
  url?: string
  badge?: number | null
}

function read(data: PushMessageData | null): Payload {
  try {
    const v = data?.json() as Partial<Payload> | undefined
    if (v && typeof v.title === 'string') {
      return {
        title: v.title,
        body: typeof v.body === 'string' ? v.body : '',
        tag: typeof v.tag === 'string' ? v.tag : undefined,
        url: typeof v.url === 'string' && v.url.startsWith('/') && !v.url.startsWith('//') ? v.url : '/',
        badge: typeof v.badge === 'number' ? v.badge : null,
      }
    }
  } catch {
    // Не JSON — показываем текст как есть.
  }
  return { title: 'DayFlow', body: data?.text() ?? '', url: '/' }
}

self.addEventListener('push', (event) => {
  const p = read(event.data)
  const nav = self.navigator as WorkerNavigator & { setAppBadge?: (n?: number) => Promise<void> }
  // Каждый пуш обязан показать уведомление: за «тихие» пуши iOS отзывает подписку.
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(p.title, { body: p.body, tag: p.tag, icon: 'icon-192-v3.png', data: { url: p.url } }),
      p.badge ? nav.setAppBadge?.(p.badge).catch(() => undefined) : Promise.resolve(),
    ]),
  )
})

// Нажатие открывает приложение на нужной задаче. Кнопок прямо в уведомлении iOS не показывает.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  // Пути в уведомлениях считаются от папки приложения: «/?open=…» → «<scope>?open=…» (сайт может жить в подпапке).
  const path = (event.notification.data as { url?: string } | null)?.url ?? '/'
  const url = new URL(path.replace(/^\/+/, ''), self.registration.scope).href
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const win = wins.find((c) => c.url.startsWith(self.registration.scope))
      if (win) {
        await win.focus()
        win.postMessage({ type: 'open', url })
      } else await self.clients.openWindow(url)
    })(),
  )
})
