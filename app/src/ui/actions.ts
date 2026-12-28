import type { Item } from '../domain/expand'
import { addDays } from '../domain/dates'
import { planMove } from '../domain/postpone'
import type { Occurrence, Task } from '../domain/types'
import { repo } from './store'

export type Scope = 'this' | 'following' | 'all'

/** Выполнить / вернуть: у повторения — только его, у обычной задачи — задачу. */
export function setDone(it: Item, done: boolean): Promise<void> {
  return it.occ ? repo.setOccurrenceDone(it.id, it.occ.originalDate, done) : repo.setDone(it.id, done)
}

/** Перенос на дату и время. Возвращает функцию отмены. */
export async function move(it: Item, date: string, time: string | null): Promise<() => Promise<void>> {
  const prevDate = it.date
  const prevTime = it.time
  if (it.occ) {
    const orig = it.occ.originalDate
    await repo.moveOccurrence(it.id, orig, date, time)
    return () => repo.moveOccurrence(it.id, orig, prevDate ?? orig, prevTime)
  }
  await repo.reschedule(it.id, date, time)
  return () => repo.reschedule(it.id, prevDate, prevTime)
}

export interface Moment { tasks: Task[]; occs: Occurrence[]; today: string; now: Date }

/** Перенос списка на завтра, сегодня или «без срока». moved — сколько перенесено, skipped — сколько повторений снято. */
export async function postpone(items: Item[], to: 'today' | 'tomorrow' | 'none', m: Moment) {
  const target = to === 'none' ? null : to === 'today' ? m.today : addDays(m.today, 1)
  const ops = planMove(items, target, m.tasks, m.occs, m.today, m.now)
  const undo = await repo.applyMoves(ops)
  const skipped = ops.filter((o) => o.kind === 'skip').length
  return { undo, skipped, moved: ops.length - skipped }
}

/** Удаление. Для повторения нужна область действия. Возвращает функцию отмены, если она возможна. */
export async function remove(it: Item, scope: Scope): Promise<(() => Promise<void>) | null> {
  if (!it.occ) {
    await repo.deleteTask(it.id)
    return () => repo.restoreTask(it.id)
  }
  const orig = it.occ.originalDate
  await repo.deleteOccurrence(it.id, orig, scope)
  if (scope === 'this') return () => repo.restoreOccurrence(it.id, orig)
  if (scope === 'all') return () => repo.restoreTask(it.id)
  // «Это и последующие» меняет правило серии; вернуть можно, отредактировав окончание повтора.
  return null
}

export const SCOPE_TEXT: Record<Scope, string> = {
  this: 'Только это повторение',
  following: 'Это и последующие',
  all: 'Всю серию',
}
