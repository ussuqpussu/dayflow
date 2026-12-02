import { nowTime } from './dates'
import type { Item } from './expand'
import { isOverdue } from './tasks'
import type { LocalDate, Priority } from './types'

export interface Filters {
  /** active — в работе, done — выполненные, all — все (кроме отменённых и удалённых). */
  status: 'active' | 'done' | 'all'
  /** Пусто — все категории. 'none' — «Без категории». */
  categories: string[]
  priorities: Priority[]
  overdueOnly: boolean
  from: LocalDate | null
  to: LocalDate | null
}

export const NO_FILTERS: Filters = { status: 'all', categories: [], priorities: [], overdueOnly: false, from: null, to: null }

export function countActive(f: Filters): number {
  return (
    (f.status !== 'all' ? 1 : 0) + (f.categories.length ? 1 : 0) + (f.priorities.length ? 1 : 0) + (f.overdueOnly ? 1 : 0) + (f.from || f.to ? 1 : 0)
  )
}

/** Подходит ли задача под фильтры. Задачи без даты не проходят фильтр по датам. */
export function matchesFilters(t: Item, f: Filters, today: LocalDate, now: Date): boolean {
  if (t.status === 'cancelled') return false
  if (f.status === 'active' && t.status !== 'active') return false
  if (f.status === 'done' && t.status !== 'done') return false
  if (f.categories.length && !f.categories.includes(t.categoryId ?? 'none')) return false
  if (f.priorities.length && !f.priorities.includes(t.priority)) return false
  if (f.overdueOnly && !isOverdue(t, today, nowTime(now))) return false
  if (f.from || f.to) {
    if (!t.date) return false
    if (f.from && t.date < f.from) return false
    if (f.to && t.date > f.to) return false
  }
  return true
}
