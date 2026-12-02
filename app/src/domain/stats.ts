import { addDays, parseLocalDate, toLocalDate } from './dates'
import { expandRange, type Item } from './expand'
import type { LocalDate, Occurrence, Task, TaskEvent } from './types'

export type Period = 'week' | 'month' | 'year'

export interface Range {
  from: LocalDate
  to: LocalDate
}

/** Текущая неделя (с понедельника), месяц или год, в который попадает дата. */
export function periodRange(p: Period, day: LocalDate): Range {
  const d = parseLocalDate(day)
  if (p === 'week') {
    const from = addDays(day, -((d.getDay() + 6) % 7))
    return { from, to: addDays(from, 6) }
  }
  if (p === 'month') return { from: toLocalDate(new Date(d.getFullYear(), d.getMonth(), 1)), to: toLocalDate(new Date(d.getFullYear(), d.getMonth() + 1, 0)) }
  return { from: `${d.getFullYear()}-01-01`, to: `${d.getFullYear()}-12-31` }
}

/** Предыдущий период той же длины по календарю. */
export function previousRange(p: Period, r: Range): Range {
  return periodRange(p, addDays(r.from, -1))
}

export interface Bucket {
  label: string
  from: LocalDate
  to: LocalDate
  planned: number
  done: number
}

export interface Stats {
  total: number
  done: number
  onTime: number
  overdue: number
  cancelled: number
  rescheduled: number
  /** Процент выполнения от задач без отменённых; null — задач не было. */
  rate: number | null
  buckets: Bucket[]
  byCategory: { categoryId: string | null; count: number; done: number }[]
}

const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

function buckets(p: Period, r: Range): Bucket[] {
  const out: Bucket[] = []
  if (p === 'week') {
    for (let i = 0; i < 7; i++) {
      const d = addDays(r.from, i)
      out.push({ label: WD[i], from: d, to: d, planned: 0, done: 0 })
    }
  } else if (p === 'month') {
    // Недели месяца: 1–7, 8–14, 15–21, 22–28, 29–конец.
    let start = r.from
    while (start <= r.to) {
      const end = addDays(start, 6) > r.to ? r.to : addDays(start, 6)
      out.push({ label: `${parseLocalDate(start).getDate()}–${parseLocalDate(end).getDate()}`, from: start, to: end, planned: 0, done: 0 })
      start = addDays(end, 1)
    }
  } else {
    const y = parseLocalDate(r.from).getFullYear()
    for (let m = 0; m < 12; m++) {
      out.push({ label: MON[m], from: toLocalDate(new Date(y, m, 1)), to: toLocalDate(new Date(y, m + 1, 0)), planned: 0, done: 0 })
    }
  }
  return out
}

/** Выполнено вовремя: отметка не позже дня задачи (или крайнего срока, если он есть). */
function isOnTime(it: Item): boolean {
  if (!it.completedAt || !it.date) return false
  const doneDay = toLocalDate(new Date(it.completedAt))
  return doneDay <= (it.deadline ?? it.date)
}

/**
 * Статистика за период по задачам с датой в этом периоде (повторения считаются по отдельности).
 * Задачи без срока не входят: у них нет дня, к которому их отнести.
 */
export function computeStats(tasks: Task[], occs: Occurrence[], events: TaskEvent[], p: Period, r: Range, today: LocalDate): Stats {
  const items = expandRange(tasks, occs, r.from, r.to)
  // Отменённые задачи expandRange не скрывает — считаем их отдельно.
  const bs = buckets(p, r)
  const cats = new Map<string | null, { count: number; done: number }>()
  let total = 0
  let done = 0
  let onTime = 0
  let overdue = 0
  let cancelled = 0
  for (const it of items) {
    if (it.status === 'cancelled') {
      cancelled++
      continue
    }
    total++
    const isDone = it.status === 'done'
    if (isDone) {
      done++
      if (isOnTime(it)) onTime++
    } else if ((it.deadline ?? it.date!) < today) overdue++
    const b = bs.find((x) => it.date! >= x.from && it.date! <= x.to)
    if (b) {
      b.planned++
      if (isDone) b.done++
    }
    const c = cats.get(it.categoryId) ?? { count: 0, done: 0 }
    c.count++
    if (isDone) c.done++
    cats.set(it.categoryId, c)
  }
  const fromMs = parseLocalDate(r.from).getTime()
  const toMs = parseLocalDate(addDays(r.to, 1)).getTime()
  const rescheduled = events.filter((e) => e.type === 'rescheduled' && e.at >= fromMs && e.at < toMs).length
  return {
    total,
    done,
    onTime,
    overdue,
    cancelled,
    rescheduled,
    rate: total ? Math.round((done / total) * 100) : null,
    buckets: bs,
    byCategory: [...cats.entries()].map(([categoryId, v]) => ({ categoryId, ...v })).sort((a, b) => b.count - a.count),
  }
}

export interface DoneEntry {
  key: string
  title: string
  at: number
  occurrence?: LocalDate
}

/** История выполненного: последние отметки «выполнено» из журнала (без тех, что потом вернули в работу). */
export function doneHistory(tasks: Task[], events: TaskEvent[], limit = 30): DoneEntry[] {
  const titles = new Map(tasks.map((t) => [t.id, t.title]))
  const latest = new Map<string, TaskEvent>()
  for (const e of [...events].sort((a, b) => a.at - b.at || (a.id ?? 0) - (b.id ?? 0))) {
    if (e.type !== 'completed' && e.type !== 'reopened') continue
    latest.set(`${e.taskId}|${e.occurrence ?? ''}`, e)
  }
  return [...latest.entries()]
    .filter(([, e]) => e.type === 'completed' && titles.has(e.taskId))
    .map(([key, e]) => ({ key, title: titles.get(e.taskId)!, at: e.at, occurrence: e.occurrence }))
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
}
