/**
 * Проверка запросов от приложения. Сервер открыт в интернет, поэтому принимает только адреса
 * настоящих пуш-сервисов, ограничивает размеры и не принимает напоминания из прошлого.
 */
export const MAX_REMINDERS = 300
export const MAX_TEXT = 200
export const MAX_TAG = 160
export const MAX_URL = 300
/** Клиент шлёт расписание на 14 дней вперёд; с запасом принимаем 40. */
export const MAX_AHEAD_MS = 40 * 24 * 60 * 60 * 1000

const PUSH_HOSTS = new Set(['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com'])
const PUSH_HOST_SUFFIXES = ['.push.apple.com', '.notify.windows.com']
const B64URL = /^[A-Za-z0-9_-]+={0,2}$/

export interface DeviceKeys {
  p256dh: string
  auth: string
}

export interface Reminder {
  at: number
  title: string
  body: string
  tag: string
  /** Путь внутри приложения, который откроется по нажатию (например, «/?open=…»). */
  url: string
  /** Число на значке приложения после показа. */
  badge: number | null
}

export interface SubscribeRequest {
  endpoint: string
  keys: DeviceKeys
  reminders: Reminder[]
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }
const fail = (error: string): Parsed<never> => ({ ok: false, error })
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max

export function isPushEndpoint(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 1024) return false
  let url: URL
  try {
    url = new URL(v)
  } catch {
    return false
  }
  return url.protocol === 'https:' && (PUSH_HOSTS.has(url.hostname) || PUSH_HOST_SUFFIXES.some((s) => url.hostname.endsWith(s)))
}

const isKey = (v: unknown, min: number, max: number): v is string => typeof v === 'string' && v.length >= min && v.length <= max && B64URL.test(v)

/** Ссылка только внутрь приложения: начинается с «/», без схемы и без «//». */
const isAppPath = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_URL && v.startsWith('/') && !v.startsWith('//')

export function parseEndpoint(body: unknown): Parsed<string> {
  if (!isRecord(body) || !isPushEndpoint(body.endpoint)) return fail('invalid endpoint')
  return { ok: true, value: body.endpoint }
}

export function parseSubscribe(body: unknown, now: number): Parsed<SubscribeRequest> {
  if (!isRecord(body)) return fail('invalid body')
  if (!isPushEndpoint(body.endpoint)) return fail('invalid endpoint')
  const { keys, reminders } = body
  if (!isRecord(keys) || !isKey(keys.p256dh, 80, 100) || !isKey(keys.auth, 16, 32)) return fail('invalid keys')
  if (!Array.isArray(reminders) || reminders.length > MAX_REMINDERS) return fail('invalid reminders')
  const out: Reminder[] = []
  const tags = new Set<string>()
  for (const r of reminders) {
    if (
      !isRecord(r) ||
      typeof r.at !== 'number' ||
      !Number.isSafeInteger(r.at) ||
      r.at > now + MAX_AHEAD_MS ||
      !isText(r.title, MAX_TEXT) ||
      !isText(r.body, MAX_TEXT) ||
      !isText(r.tag, MAX_TAG) ||
      !isAppPath(r.url) ||
      !(r.badge === null || r.badge === undefined || (Number.isInteger(r.badge) && (r.badge as number) >= 0 && (r.badge as number) < 10000))
    ) {
      return fail('invalid reminder')
    }
    // Прошедшие и повторяющиеся по тегу пропускаем: иначе при повторной синхронизации уведомление пришло бы дважды.
    if (r.at <= now || tags.has(r.tag)) continue
    tags.add(r.tag)
    out.push({ at: r.at, title: r.title, body: r.body, tag: r.tag, url: r.url, badge: (r.badge as number | null | undefined) ?? null })
  }
  return { ok: true, value: { endpoint: body.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, reminders: out } }
}
