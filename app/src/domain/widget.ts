import { addDays, nowTime, toLocalDate } from './dates'
import { expandRange, type Item } from './expand'
import { compareTasks, isOverdue } from './tasks'
import type { Category, Occurrence, Task } from './types'

/** Сводка для виджета iPhone. Небольшая (до 16 КБ), без заметок и подзадач. */
export interface WidgetData {
  v: 1
  today: string
  counts: { total: number; done: number; left: number; overdue: number }
  tasks: { title: string; date: string; time: string | null; color: string; late: boolean }[]
  week: { date: string; n: number }[]
  /** Адрес приложения для открытия по нажатию. */
  url: string
}

const COLORS: Record<string, string> = {
  c1: '#ffb4a2', c2: '#5e9cff', c3: '#30d158', c4: '#ffd60a', c5: '#bf8cff', c6: '#ff6f91', c7: '#6fd3d6', gray: '#8e8e93',
}

/** Что показать в виджете: просроченные, затем сегодняшние по времени, затем ближайшие 7 дней. */
export function buildWidgetData(tasks: Task[], occs: Occurrence[], cats: Category[], now: Date, showTitles: boolean, url: string, limit = 8): WidgetData {
  const today = toLocalDate(now)
  const t = nowTime(now)
  const items = expandRange(tasks, occs, addDays(today, -7), addDays(today, 7)).filter((x) => x.status !== 'cancelled')
  const catColor = new Map(cats.map((c) => [c.id, COLORS[c.color] ?? COLORS.gray]))
  const todayItems = items.filter((x) => x.date === today)
  const overdue = items.filter((x) => isOverdue(x, today, t))
  const active = items.filter((x) => x.status === 'active')
  const pick = [
    ...overdue.sort(compareTasks),
    ...active.filter((x) => x.date! >= today && !isOverdue(x, today, t)).sort(compareTasks),
  ].slice(0, limit)
  const label = (x: Item, i: number) => (showTitles ? x.title.slice(0, 80) : `Задача ${i + 1}`)
  return {
    v: 1,
    today,
    counts: {
      total: todayItems.length,
      done: todayItems.filter((x) => x.status === 'done').length,
      left: todayItems.filter((x) => x.status === 'active').length,
      overdue: overdue.length,
    },
    tasks: pick.map((x, i) => ({
      title: label(x, i),
      date: x.date!,
      time: x.time,
      color: x.categoryId ? catColor.get(x.categoryId) ?? COLORS.gray : COLORS.gray,
      late: isOverdue(x, today, t),
    })),
    week: Array.from({ length: 7 }, (_, i) => {
      const d = addDays(today, i)
      return { date: d, n: active.filter((x) => x.date === d).length }
    }),
    url,
  }
}
