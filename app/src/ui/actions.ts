import type { Item } from '../domain/expand'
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
