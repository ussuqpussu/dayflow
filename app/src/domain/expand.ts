import { addDays } from './dates'
import { occurrencesBetween } from './recurrence'
import { occKey, type LocalDate, type Occurrence, type Task } from './types'

/**
 * Элемент для показа: обычная задача или одно повторение серии.
 * У повторения дата, время, статус и правки взяты из исключения, остальное — из серии.
 */
export type Item = Task & {
  /** Уникальный ключ строки: id задачи или «id|исходная дата». */
  key: string
  occ: null | { originalDate: LocalDate }
}

export function asItem(t: Task): Item {
  return { ...t, key: t.id, occ: null }
}

function makeOcc(t: Task, originalDate: LocalDate, ex: Occurrence | undefined): Item {
  const done = ex?.status === 'done'
  return {
    ...t,
    key: occKey(t.id, originalDate),
    occ: { originalDate },
    date: ex?.date ?? originalDate,
    time: ex?.time ?? t.time,
    title: ex?.title ?? t.title,
    note: ex?.note ?? t.note,
    status: done ? 'done' : 'active',
    completedAt: done ? ex?.completedAt ?? null : null,
    // У повторений крайний срок и начало серии не действуют.
    deadline: null,
    startDate: null,
    subtasks: done ? t.subtasks.map((s) => ({ ...s, done: true })) : t.subtasks.map((s) => ({ ...s, done: false })),
  }
}

/** Все повторения серий и обычные задачи с датой в диапазоне [from, to]. Задачи без даты не входят. */
export function expandRange(tasks: Task[], occs: Occurrence[], from: LocalDate, to: LocalDate): Item[] {
  const byTask = groupOccs(occs)
  const out: Item[] = []
  for (const t of tasks) {
    if (t.deletedAt !== null) continue
    if (!t.repeat || !t.date) {
      if (t.date && t.date >= from && t.date <= to) out.push(asItem(t))
      continue
    }
    out.push(...seriesItems(t, byTask.get(t.id), from, to))
  }
  return out
}

function groupOccs(occs: Occurrence[]): Map<string, Map<LocalDate, Occurrence>> {
  const m = new Map<string, Map<LocalDate, Occurrence>>()
  for (const o of occs) {
    let inner = m.get(o.taskId)
    if (!inner) m.set(o.taskId, (inner = new Map()))
    inner.set(o.originalDate, o)
  }
  return m
}

function seriesItems(t: Task, ex: Map<LocalDate, Occurrence> | undefined, from: LocalDate, to: LocalDate): Item[] {
  const out: Item[] = []
  const seen = new Set<LocalDate>()
  // Берём окно шире на 60 дней: повторение могли перенести в диапазон из-за его пределов.
  for (const d of occurrencesBetween(t.date!, t.repeat!, addDays(from, -60), addDays(to, 60))) {
    seen.add(d)
    const e = ex?.get(d)
    if (e?.status === 'skipped') continue
    const item = makeOcc(t, d, e)
    if (item.date! >= from && item.date! <= to) out.push(item)
  }
  // Перенесённые повторения, чья исходная дата дальше запаса.
  if (ex) {
    for (const e of ex.values()) {
      if (seen.has(e.originalDate) || e.status === 'skipped' || !e.date) continue
      if (e.date >= from && e.date <= to && occurrencesBetween(t.date!, t.repeat!, e.originalDate, e.originalDate).length) out.push(makeOcc(t, e.originalDate, e))
    }
  }
  return out
}

const MISSED_DAYS = 7

/**
 * Элементы для Главной: обычные задачи целиком, а у серий — пропущенные за последнюю неделю,
 * сегодняшние и одно ближайшее будущее повторение (чтобы ежедневная задача не забивала список).
 */
export function homeItems(tasks: Task[], occs: Occurrence[], today: LocalDate): Item[] {
  const byTask = groupOccs(occs)
  const out: Item[] = []
  for (const t of tasks) {
    if (t.deletedAt !== null) continue
    if (!t.repeat || !t.date) {
      out.push(asItem(t))
      continue
    }
    const items = seriesItems(t, byTask.get(t.id), addDays(today, -MISSED_DAYS), addDays(today, 800)).sort((a, b) =>
      a.date! === b.date! ? (a.time ?? '').localeCompare(b.time ?? '') : a.date! < b.date! ? -1 : 1,
    )
    let futureShown = false
    for (const it of items) {
      if (it.date! <= today) {
        out.push(it)
      } else if (!futureShown) {
        out.push(it)
        futureShown = true
      }
    }
  }
  return out
}
