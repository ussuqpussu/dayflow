import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { homeItems, type Item } from '../domain/expand'
import { planMove } from '../domain/postpone'
import type { RepeatRule } from '../domain/recurrence'
import { emptyDraft, isOverdue } from '../domain/tasks'
import { createDB, type DayFlowDB } from './db'
import { createRepo, type Repo } from './repo'

const daily: RepeatRule = { freq: 'day', interval: 1, weekdays: [], end: { type: 'never' } }
const every3: RepeatRule = { ...daily, interval: 3 }
const today = '2026-12-10'
const now = new Date(2026, 11, 10, 18, 30)
let db: DayFlowDB
let repo: Repo

beforeEach(async () => {
  db = createDB(`post-${Math.random()}`)
  await db.open()
  repo = createRepo(db, () => now.getTime())
})

const load = async () => {
  const tasks = await db.tasks.toArray()
  const occs = await db.occurrences.toArray()
  const items = homeItems(tasks, occs, today)
  return { tasks, occs, items, late: items.filter((i) => isOverdue(i, today, '18:30')) }
}
const run = async (pick: (s: { items: Item[]; late: Item[] }) => Item[], target: string | null) => {
  const s = await load()
  return repo.applyMoves(planMove(pick(s), target, s.tasks, s.occs, today, now))
}

describe('перенос задач', () => {
  it('просроченные уходят на сегодня, прошедшее время снимается, будущее остаётся', async () => {
    await repo.createTask(emptyDraft({ title: 'утро', date: '2026-12-08', time: '09:00' }))
    await repo.createTask(emptyDraft({ title: 'вечер', date: '2026-12-08', time: '21:00' }))
    await run((s) => s.late, today)
    const { items, late } = await load()
    expect(late).toEqual([])
    expect(items.map((i) => [i.title, i.date, i.time]).sort()).toEqual([['вечер', today, '21:00'], ['утро', today, null]])
  })

  it('ежедневная серия не задваивается: пропущенные снимаются, сегодняшнее остаётся', async () => {
    await repo.createTask(emptyDraft({ title: 'Зарядка', date: '2026-12-07', repeat: daily }))
    expect((await load()).late).toHaveLength(3)
    await run((s) => s.late, today)
    const { items, late } = await load()
    expect(late).toEqual([])
    expect(items.filter((i) => i.date === today)).toHaveLength(1)
  })

  it('редкая серия: на сегодня переезжает только последнее пропущенное, прошедшее время сдвигается', async () => {
    await repo.createTask(emptyDraft({ title: 'Полив', date: '2026-12-05', time: '08:00', repeat: every3 }))
    await run((s) => s.late, today)
    const { items, late } = await load()
    expect(late).toEqual([])
    expect(items.filter((i) => i.date === today).map((i) => i.time)).toEqual(['19:00'])
  })

  it('отмена возвращает дату, время, напоминания и повторения', async () => {
    await repo.createTask(emptyDraft({ title: 'а', date: '2026-12-08', time: '09:00', reminders: [15] }))
    await repo.createTask(emptyDraft({ title: 'б', date: '2026-12-05', time: '08:00', repeat: every3 }))
    const view = async () => (await load()).items.map((i) => [i.title, i.date, i.time, i.reminders])
    const before = await view()
    const undo = await run((s) => s.late, null)
    expect(await view()).not.toEqual(before)
    await undo()
    expect(await view()).toEqual(before)
    expect(await db.events.where('type').equals('rescheduled').count()).toBe(0)
  })
})
