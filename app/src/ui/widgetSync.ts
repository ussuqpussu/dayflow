import { db } from '../db/db'
import { buildWidgetData } from '../domain/widget'
import { PUSH_API } from './push'
import scriptSource from '../../../widgets/DayFlow.js?raw'

const KEY = 'widget'

export interface WidgetSettings {
  enabled: boolean
  token: string | null
  showTitles: boolean
  lastSync: number | null
}

const DEFAULTS: WidgetSettings = { enabled: false, token: null, showTitles: true, lastSync: null }

export async function readWidget(): Promise<WidgetSettings> {
  return { ...DEFAULTS, ...((await db.settings.get(KEY))?.value as Partial<WidgetSettings> | undefined) }
}

async function write(s: WidgetSettings): Promise<void> {
  await db.settings.put({ key: KEY, value: s })
}

function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const appUrl = () => new URL(import.meta.env.BASE_URL, location.origin).href

/** Текст скрипта для Scriptable с вписанными адресом сервера и личным токеном. */
export function scriptFor(token: string): string {
  return scriptSource.replace("'__API__'", JSON.stringify(PUSH_API)).replace("'__TOKEN__'", JSON.stringify(token))
}

export async function enableWidget(): Promise<WidgetSettings> {
  if (!PUSH_API) throw new Error('Сервер DayFlow не подключён к этой сборке')
  const cur = await readWidget()
  const next = { ...cur, enabled: true, token: cur.token ?? newToken() }
  await write(next)
  await syncWidget(true)
  return next
}

export async function disableWidget(): Promise<void> {
  const cur = await readWidget()
  if (cur.token) {
    await fetch(`${PUSH_API}/api/widget`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: cur.token }) }).catch(() => undefined)
  }
  // Токен сбрасываем: старый скрипт перестанет получать данные.
  await write({ ...cur, enabled: false, token: null, lastSync: null })
}

export async function setShowTitles(v: boolean): Promise<void> {
  await write({ ...(await readWidget()), showTitles: v })
  await syncWidget(true)
}

let last = ''
/** Причина последней неудачи: показываем её человеку вместо общего «нет связи». */
export let lastWidgetError = ''
let timer: number | undefined

/** Отправляет сводку на сервер. Без сети тихо пропускает — отправит при следующем изменении или открытии. */
export async function syncWidget(force = false): Promise<boolean> {
  const s = await readWidget()
  if (!s.enabled || !s.token || !PUSH_API) { lastWidgetError = !PUSH_API ? 'В сборке не указан адрес сервера' : 'Виджет выключен'; return false }
  const [tasks, occs, cats] = await Promise.all([db.tasks.toArray(), db.occurrences.toArray(), db.categories.toArray()])
  const data = buildWidgetData(tasks, occs, cats, new Date(), s.showTitles, appUrl())
  const body = JSON.stringify({ token: s.token, data })
  if (!force && body === last) return true
  try {
    const res = await fetch(`${PUSH_API}/api/widget`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      lastWidgetError = `Сервер ответил ${res.status}${text ? `: ${text.slice(0, 80)}` : ''}`
      return false
    }
    lastWidgetError = ''
    last = body
    await write({ ...s, lastSync: Date.now() })
    return true
  } catch (e) {
    lastWidgetError = `Нет связи с сервером${e instanceof Error && e.message ? ` (${e.message})` : ''}`
    return false
  }
}

export function scheduleWidgetSync(delay = 2000): void {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void syncWidget(), delay)
}
