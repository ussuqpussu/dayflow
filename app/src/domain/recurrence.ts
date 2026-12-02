import { addDays, diffDays, isValidLocalDate, parseLocalDate, plural, toLocalDate } from './dates'
import type { LocalDate } from './types'

export type RepeatFreq = 'day' | 'week' | 'month' | 'year'

/** Правило повторения. Первое повторение — дата задачи (якорь серии). */
export interface RepeatRule {
  freq: RepeatFreq
  /** Каждые N дней / недель / месяцев / лет. */
  interval: number
  /** Для недель: дни недели, 0 = понедельник … 6 = воскресенье. Пусто — день недели якоря. */
  weekdays: number[]
  end: { type: 'never' } | { type: 'until'; date: LocalDate } | { type: 'count'; count: number }
}

export const FREQ_LABEL: Record<RepeatFreq, [string, string, string]> = {
  day: ['день', 'дня', 'дней'],
  week: ['неделю', 'недели', 'недель'],
  month: ['месяц', 'месяца', 'месяцев'],
  year: ['год', 'года', 'лет'],
}

const WD_SHORT = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']

/** День недели с понедельника: 0 = пн … 6 = вс. */
export function mondayIndex(d: LocalDate): number {
  return (parseLocalDate(d).getDay() + 6) % 7
}

export function validateRule(r: RepeatRule, anchor: LocalDate | null): string | null {
  if (!anchor) return 'Для повтора нужна дата'
  if (!Number.isInteger(r.interval) || r.interval < 1 || r.interval > 999) return 'Интервал от 1 до 999'
  if (r.weekdays.some((w) => !Number.isInteger(w) || w < 0 || w > 6)) return 'Некорректный день недели'
  if (r.end.type === 'until') {
    if (!isValidLocalDate(r.end.date)) return 'Некорректная дата окончания'
    if (r.end.date < anchor) return 'Окончание раньше первого повторения'
  }
  if (r.end.type === 'count' && (!Number.isInteger(r.end.count) || r.end.count < 1 || r.end.count > 9999)) return 'Количество повторений от 1 до 9999'
  return null
}

/** Дата N-го месяца от якоря. Если такого числа нет (31 февраля) — последний день месяца. */
function monthStep(anchor: LocalDate, months: number): LocalDate {
  const a = parseLocalDate(anchor)
  const day = a.getDate()
  const target = new Date(a.getFullYear(), a.getMonth() + months, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(day, last))
  return toLocalDate(target)
}

/**
 * Даты повторений серии в диапазоне [from, to] включительно. Учитывает окончание по дате и по количеству.
 * Ничего не хранит: экземпляры вычисляются по правилу, поэтому дубли при обновлении невозможны.
 */
export function occurrencesBetween(anchor: LocalDate, rule: RepeatRule, from: LocalDate, to: LocalDate, limit = 1000): LocalDate[] {
  const out: LocalDate[] = []
  const until = rule.end.type === 'until' ? rule.end.date : null
  const maxCount = rule.end.type === 'count' ? rule.end.count : Infinity
  const last = until && until < to ? until : to
  if (last < anchor || last < from) return out
  let n = 0 // номер повторения от начала серии (для окончания по количеству)
  const push = (d: LocalDate) => {
    n++
    if (n > maxCount) return false
    if (d > last) return false
    if (d >= from && d >= anchor) out.push(d)
    return out.length < limit
  }

  if (rule.freq === 'day') {
    // Пропускаем сразу к началу диапазона, считая пропущенные повторения.
    let k = from > anchor ? Math.floor(diffDays(anchor, from) / rule.interval) : 0
    n = k
    for (;;) {
      if (!push(addDays(anchor, k * rule.interval))) break
      k++
    }
    return out
  }

  if (rule.freq === 'week') {
    const days = (rule.weekdays.length ? [...new Set(rule.weekdays)] : [mondayIndex(anchor)]).sort((a, b) => a - b)
    const weekStart = addDays(anchor, -mondayIndex(anchor))
    let w = 0
    if (from > anchor) {
      const weeks = Math.floor(diffDays(weekStart, from) / 7 / rule.interval)
      // Сколько повторений было до пропущенных недель: первая неделя — только дни не раньше якоря.
      if (weeks > 0) {
        const firstWeek = days.filter((d) => addDays(weekStart, d) >= anchor).length
        n = firstWeek + (weeks - 1) * days.length
        w = weeks
      }
    }
    for (;;) {
      const ws = addDays(weekStart, w * rule.interval * 7)
      if (ws > last) break
      for (const d of days) {
        const date = addDays(ws, d)
        if (date < anchor) continue
        if (!push(date)) return out
      }
      w++
    }
    return out
  }

  const stepMonths = rule.freq === 'month' ? rule.interval : rule.interval * 12
  let k = 0
  if (from > anchor) {
    const a = parseLocalDate(anchor)
    const f = parseLocalDate(from)
    const months = (f.getFullYear() - a.getFullYear()) * 12 + f.getMonth() - a.getMonth()
    k = Math.max(0, Math.floor(months / stepMonths) - 1)
    n = k
  }
  for (;;) {
    if (!push(monthStep(anchor, k * stepMonths))) break
    k++
  }
  return out
}

/** Следующее повторение не раньше даты from (или null, если серия закончилась). */
export function nextOccurrence(anchor: LocalDate, rule: RepeatRule, from: LocalDate): LocalDate | null {
  // Год с запасом покрывает любые интервалы до 999 дней только частично, поэтому ищем окнами.
  let start = from
  for (let i = 0; i < 40; i++) {
    const end = addDays(start, 366)
    const found = occurrencesBetween(anchor, rule, start, end, 1)
    if (found.length) return found[0]
    if (rule.end.type === 'until' && rule.end.date < end) return null
    start = addDays(end, 1)
  }
  return null
}

/** Последнее повторение строго раньше даты before (или null). */
export function previousOccurrence(anchor: LocalDate, rule: RepeatRule, before: LocalDate): LocalDate | null {
  if (before <= anchor) return null
  const from = addDays(before, -400)
  const list = occurrencesBetween(anchor, rule, from < anchor ? anchor : from, addDays(before, -1))
  return list.length ? list[list.length - 1] : null
}

/** «Каждую неделю, пн и чт», «Каждые 2 месяца», «Каждый день, 10 раз». */
export function describeRule(r: RepeatRule, anchor: LocalDate | null): string {
  let s: string
  if (r.interval === 1) {
    s = { day: 'Каждый день', week: 'Каждую неделю', month: 'Каждый месяц', year: 'Каждый год' }[r.freq]
  } else {
    const n = r.interval
    const one = n % 10 === 1 && n % 100 !== 11
    const word = plural(n, FREQ_LABEL[r.freq])
    s = `${one ? (r.freq === 'week' ? 'Каждую' : 'Каждый') : 'Каждые'} ${n} ${word}`
  }
  if (r.freq === 'week') {
    const days = r.weekdays.length ? [...r.weekdays].sort((a, b) => a - b) : anchor ? [mondayIndex(anchor)] : []
    if (days.length) s += `, ${days.map((d) => WD_SHORT[d]).join(', ')}`
  }
  if (r.end.type === 'until') {
    const d = parseLocalDate(r.end.date)
    s += `, до ${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`
  } else if (r.end.type === 'count') s += `, ${r.end.count} раз`
  return s
}

/** Обрезает серию так, чтобы последнее повторение было строго раньше даты (для «это и последующие»). */
export function endBefore(rule: RepeatRule, anchor: LocalDate, date: LocalDate): RepeatRule {
  const prev = previousOccurrence(anchor, rule, date)
  if (!prev) return { ...rule, end: { type: 'count', count: 0 } }
  return { ...rule, end: { type: 'until', date: prev } }
}
