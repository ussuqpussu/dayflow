import type { Category, Occurrence, Task, TaskEvent } from './types'

/** Всё, что синхронизируется между устройствами. */
export interface SyncData {
  tasks: Task[]
  categories: Category[]
  occurrences: Occurrence[]
  events: TaskEvent[]
  /** Метки окончательного удаления: task:<id>, cat:<id>, occ:<ключ> → когда удалено. */
  tombstones: Record<string, number>
}

export const EMPTY_SYNC: SyncData = { tasks: [], categories: [], occurrences: [], events: [], tombstones: {} }

/** Из двух версий записи побеждает более позднее изменение; при равенстве — более высокая версия, затем локальная. */
function newer<T extends { updatedAt?: number; version?: number }>(a: T, b: T): T {
  const ua = a.updatedAt ?? 0
  const ub = b.updatedAt ?? 0
  if (ua !== ub) return ua > ub ? a : b
  return (b.version ?? 0) > (a.version ?? 0) ? b : a
}

function byKey<T>(local: T[], remote: T[], key: (x: T) => string): Map<string, T> {
  const m = new Map<string, T>()
  for (const x of local) m.set(key(x), x)
  for (const x of remote) {
    const k = key(x)
    const cur = m.get(k)
    m.set(k, cur ? newer(cur as never, x as never) : x)
  }
  return m
}

const eventKey = (e: TaskEvent) => `${e.taskId}|${e.type}|${e.at}|${e.occurrence ?? ''}|${e.from ?? ''}|${e.to ?? ''}`

/**
 * Слияние данных двух устройств. Чистая функция: не трогает базу.
 * local — этот телефон, remote — расшифрованные данные из облака.
 */
export function mergeSync(local: SyncData, remote: SyncData): SyncData {
  // Метки удаления: объединение, более поздняя побеждает.
  const tombstones: Record<string, number> = { ...local.tombstones }
  for (const [k, at] of Object.entries(remote.tombstones)) tombstones[k] = Math.max(tombstones[k] ?? 0, at)
  const dead = (k: string) => k in tombstones

  // Категории. Стандартные создаются на каждом телефоне со своими id — склеиваем их по названию.
  const catMap = byKey(local.categories, remote.categories, (c) => c.id)
  const remap = new Map<string, string>()
  const builtInByName = new Map<string, Category>()
  for (const c of [...catMap.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!c.builtIn) continue
    const twin = builtInByName.get(c.name)
    if (twin) remap.set(c.id, twin.id)
    else builtInByName.set(c.name, c)
  }
  const categories = [...catMap.values()]
    .filter((c) => !remap.has(c.id) && !dead(`cat:${c.id}`))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  const liveCats = new Set(categories.map((c) => c.id))

  // Задачи: побеждает последнее изменение; удалённые навсегда не возвращаются.
  const tasks = [...byKey(local.tasks, remote.tasks, (t) => t.id).values()]
    .filter((t) => !dead(`task:${t.id}`))
    .map((t) => {
      const cat = t.categoryId ? remap.get(t.categoryId) ?? t.categoryId : null
      const categoryId = cat && liveCats.has(cat) ? cat : null
      return categoryId === t.categoryId ? t : { ...t, categoryId }
    })
    .sort((a, b) => a.id.localeCompare(b.id))
  const liveTasks = new Set(tasks.map((t) => t.id))

  // Исключения повторений: последнее изменение; снятое после изменения — не возвращается.
  const occurrences = [...byKey(local.occurrences, remote.occurrences, (o) => o.key).values()]
    .filter((o) => liveTasks.has(o.taskId))
    .filter((o) => !(tombstones[`occ:${o.key}`] >= o.updatedAt))
    .sort((a, b) => a.key.localeCompare(b.key))

  // История: объединение без дублей.
  const seen = new Set<string>()
  const events: TaskEvent[] = []
  for (const e of [...local.events, ...remote.events]) {
    if (!liveTasks.has(e.taskId)) continue
    const k = eventKey(e)
    if (seen.has(k)) continue
    seen.add(k)
    const { id: _id, ...rest } = e
    events.push(rest)
  }
  events.sort((a, b) => a.at - b.at || eventKey(a).localeCompare(eventKey(b)))

  return { tasks, categories, occurrences, events, tombstones }
}

/** Отпечаток данных без локальных номеров событий: совпал — значит, синхронизировать нечего. */
export function fingerprint(d: SyncData): string {
  const norm = {
    tasks: [...d.tasks].sort((a, b) => a.id.localeCompare(b.id)),
    categories: [...d.categories].sort((a, b) => a.id.localeCompare(b.id)),
    occurrences: [...d.occurrences].sort((a, b) => a.key.localeCompare(b.key)),
    events: d.events.map(eventKey).sort(),
    tombstones: Object.keys(d.tombstones).sort().map((k) => `${k}=${d.tombstones[k]}`),
  }
  const text = JSON.stringify(norm)
  let h = 5381
  for (let i = 0; i < text.length; i++) h = (h * 33) ^ text.charCodeAt(i)
  return `${(h >>> 0).toString(36)}:${text.length.toString(36)}`
}
