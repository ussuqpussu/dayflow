import { db } from '../db/db'
import { nativeKind, nativePermission, nativeSchedule } from './native'
import { badgeCount, buildSchedule, DEFAULT_NOTIFY, type NotifySettings, type Snooze } from '../domain/reminders'

/** Адрес сервера напоминаний и публичный VAPID-ключ задаются при сборке (.env.production). */
export const PUSH_API = (import.meta.env.VITE_PUSH_API as string | undefined)?.replace(/\/$/, '') ?? ''
export const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? ''

const NOTIFY_KEY = 'notify'
const SNOOZE_KEY = 'snoozes'

export type PushSupport =
  | { ok: true }
  | { ok: false; reason: 'no-server' | 'not-installed' | 'unsupported' | 'denied' }

/** Можно ли включить пуши здесь. На iPhone — только в приложении, установленном на экран «Домой» (iOS 16.4+). */
export function pushSupport(): PushSupport {
  if (nativeKind()) return { ok: true }
  if (!PUSH_API || !VAPID_PUBLIC_KEY) return { ok: false, reason: 'no-server' }
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  if (ios && !standalone) return { ok: false, reason: 'not-installed' }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { ok: false, reason: 'unsupported' }
  if (Notification.permission === 'denied') return { ok: false, reason: 'denied' }
  return { ok: true }
}

export async function readNotify(): Promise<NotifySettings> {
  const v = (await db.settings.get(NOTIFY_KEY))?.value as Partial<NotifySettings> | undefined
  return { ...DEFAULT_NOTIFY, ...v }
}

export async function writeNotify(s: NotifySettings): Promise<void> {
  await db.settings.put({ key: NOTIFY_KEY, value: s })
}

export async function readSnoozes(): Promise<Snooze[]> {
  const v = (await db.settings.get(SNOOZE_KEY))?.value
  return Array.isArray(v) ? (v as Snooze[]).filter((z) => z.at > Date.now()) : []
}

export async function addSnooze(z: Snooze): Promise<void> {
  const list = (await readSnoozes()).filter((x) => !(x.id === z.id && x.orig === z.orig))
  await db.settings.put({ key: SNOOZE_KEY, value: [...list, z] })
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4)
  const raw = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) throw new Error('Приложение ещё не установилось полностью. Закройте и откройте его снова')
  return navigator.serviceWorker.ready
}

/** Включение: разрешение (только по нажатию пользователя) → подписка → первая синхронизация. */
export async function enablePush(): Promise<void> {
  if (nativeKind()) {
    if (!(await nativePermission())) throw new Error('Уведомления запрещены. Разрешите их в настройках системы для DayFlow')
    await writeNotify({ ...(await readNotify()), enabled: true })
    await syncSchedule(true)
    return
  }
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Уведомления запрещены. Разрешите их в Настройках iPhone → DayFlow' : 'Разрешение не выдано')
  const reg = await registration()
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }))
  if (!sub) throw new Error('Не удалось подписаться на уведомления')
  await writeNotify({ ...(await readNotify()), enabled: true })
  await syncSchedule(true)
}

export async function disablePush(): Promise<void> {
  await writeNotify({ ...(await readNotify()), enabled: false })
  if (nativeKind()) return nativeSchedule([])
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    if (sub) {
      await fetch(`${PUSH_API}/api/subscribe`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined)
      await sub.unsubscribe()
    }
  } catch {
    // Без сети: подписка останется на сервере, но расписание пустое и устройство удалится через полгода.
  }
}

export async function sendTest(): Promise<void> {
  if (nativeKind()) {
    return nativeSchedule([{ at: Date.now() + 5000, title: 'DayFlow', body: 'Проверка: уведомления работают', tag: 'test', url: '/', badge: null }]).then(() => {
      // Через 10 секунд возвращаем обычное расписание.
      window.setTimeout(() => void syncSchedule(true), 10000)
    })
  }
  const sub = await (await registration()).pushManager.getSubscription()
  if (!sub) throw new Error('Уведомления не включены')
  const res = await fetch(`${PUSH_API}/api/test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) })
  if (res.status === 429) throw new Error('Подождите минуту перед следующей проверкой')
  if (!res.ok) throw new Error(`Сервер ответил ${res.status}`)
}

let last = ''
let timer: number | undefined

/**
 * Отправляет на сервер расписание на 14 дней. Вызывается при открытии приложения и после изменений (с задержкой).
 * Без сети тихо пропускает — синхронизируется при следующем изменении или открытии.
 */
export async function syncSchedule(force = false): Promise<{ ok: boolean; count: number }> {
  const s = await readNotify()
  const [tasks, occs, snoozes] = await Promise.all([db.tasks.toArray(), db.occurrences.toArray(), readSnoozes()])
  await updateBadge(badgeCount(tasks, occs, new Date()))
  if (nativeKind()) {
    const list = s.enabled ? buildSchedule(tasks, occs, s, new Date(), snoozes) : []
    const key = JSON.stringify(list)
    if (!force && key === last) return { ok: true, count: list.length }
    try {
      await nativeSchedule(list)
      last = key
      return { ok: true, count: list.length }
    } catch {
      return { ok: false, count: 0 }
    }
  }
  if (!s.enabled || !PUSH_API || !('serviceWorker' in navigator)) return { ok: false, count: 0 }
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return { ok: false, count: 0 }
  const reminders = buildSchedule(tasks, occs, s, new Date(), snoozes)
  const json = sub.toJSON()
  const body = JSON.stringify({ endpoint: sub.endpoint, keys: json.keys, reminders })
  if (!force && body === last) return { ok: true, count: reminders.length }
  try {
    const res = await fetch(`${PUSH_API}/api/subscribe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
    if (!res.ok) return { ok: false, count: 0 }
    last = body
    return { ok: true, count: reminders.length }
  } catch {
    return { ok: false, count: 0 }
  }
}

export function scheduleSync(delay = 1500): void {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void syncSchedule(), delay)
}

/** Значок с числом на иконке приложения (iOS 16.4+, нужно разрешение на уведомления). */
export async function updateBadge(n: number): Promise<void> {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  try {
    if (n > 0) await nav.setAppBadge?.(n)
    else await nav.clearAppBadge?.()
  } catch {
    // Значок не поддерживается или нет разрешения — не страшно.
  }
}
