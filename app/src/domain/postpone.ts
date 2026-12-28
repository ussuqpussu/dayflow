import { nowTime } from './dates'
import { expandRange, type Item } from './expand'
import type { LocalDate, Occurrence, Task } from './types'

/** Одно действие переноса. skip — пропустить повторение, потому что на нужный день у серии уже есть своё. */
export type MoveOp =
  | { kind: 'task'; id: string; date: LocalDate | null; time: string | null }
  | { kind: 'occ'; id: string; orig: LocalDate; date: LocalDate; time: string | null }
  | { kind: 'skip'; id: string; orig: LocalDate }

/** Ближайший целый час: время уже прошло, а у повторения его нельзя убрать, только сдвинуть. */
function nextHour(now: Date): string {
  const h = now.getHours() + 1
  return h > 23 ? '23:59' : `${String(h).padStart(2, '0')}:00`
}

/**
 * План переноса на target (null — «без срока»).
 * - Время сохраняется. Если переносим на сегодня, а время уже прошло, задача остаётся без времени.
 * - Повторение не должно встать рядом с таким же: если у серии в этот день уже есть своё, пропущенное снимается.
 */
export function planMove(items: Item[], target: LocalDate | null, tasks: Task[], occs: Occurrence[], today: LocalDate, now: Date): MoveOp[] {
  const ops: MoveOp[] = []
  const taken = new Set<string>()
  const cur = nowTime(now)
  // Сначала свежие: из нескольких пропущенных повторений переезжает последнее, остальные снимаются.
  const sorted = [...items].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
  for (const it of sorted) {
    const past = target === today && it.time !== null && it.time < cur
    if (!it.occ) {
      ops.push({ kind: 'task', id: it.id, date: target, time: target === null || past ? null : it.time })
      continue
    }
    const orig = it.occ.originalDate
    const series = tasks.find((t) => t.id === it.id)
    const busy = target !== null && series !== undefined && expandRange([series], occs, target, target).some((x) => x.key !== it.key)
    if (target === null || busy || taken.has(it.id)) {
      ops.push({ kind: 'skip', id: it.id, orig })
      continue
    }
    taken.add(it.id)
    ops.push({ kind: 'occ', id: it.id, orig, date: target, time: past ? nextHour(now) : it.time })
  }
  return ops
}

/** Крайний срок раньше нового дня: перенос не уберёт задачу из просроченных. */
export const deadlinePassed = (it: Item, target: LocalDate) => it.deadline !== null && it.deadline < target
