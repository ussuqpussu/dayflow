import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { expandRange, homeItems } from '../domain/expand'
import type { RepeatRule } from '../domain/recurrence'
import { emptyDraft, groupTasks } from '../domain/tasks'
import { createDB, type DayFlowDB } from './db'
import { createRepo, type Repo } from './repo'

const daily: RepeatRule = { freq: 'day', interval: 1, weekdays: [], end: { type: 'never' } }
let db: DayFlowDB
let repo: Repo

beforeEach(async () => {
  db = createDB(`occ-${Math.random()}`)
  await db.open()
  repo = createRepo(db, () => Date.now())
})

const load = async () => ({ tasks: await db.tasks.toArray(), occs: await db.occurrences.toArray() })

describe('повторяющиеся задачи', () => {
  it('выполнение одного повторения не закрывает серию', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'Зарядка', date: '2026-12-01', time: '08:00', repeat: daily }))
    await repo.setOccurrenceDone(t.id, '2026-12-02', true)
    const { tasks, occs } = await load()
    expect(tasks[0].status).toBe('active')
    const items = expandRange(tasks, occs, '2026-12-01', '2026-12-04')
    expect(items.map((i) => `${i.date}:${i.status}`)).toEqual(['2026-12-01:active', '2026-12-02:done', '2026-12-03:active', '2026-12-04:active'])
  })

  it('повторное выполнение не создаёт дублей', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'А', date: '2026-12-01', repeat: daily }))
    await repo.setOccurrenceDone(t.id, '2026-12-02', true)
    await repo.setOccurrenceDone(t.id, '2026-12-02', false)
    await repo.setOccurrenceDone(t.id, '2026-12-02', true)
    expect(await db.occurrences.count()).toBe(1)
    const { tasks, occs } = await load()
    expect(expandRange(tasks, occs, '2026-12-02', '2026-12-02')).toHaveLength(1)
  })

  it('пропущенное повторение остаётся просроченным, следующее появляется', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'Таблетки', date: '2026-11-28', time: '09:00', repeat: daily }))
    const { tasks, occs } = await load()
    const items = homeItems(tasks, occs, '2026-12-02')
    const groups = groupTasks(items, '2026-12-02', new Date(2026, 11, 2, 12, 0))
    const map = Object.fromEntries(groups.map((g) => [g.key, g.tasks.map((x) => x.date)]))
    expect(map.overdue).toEqual(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'])
    expect(map.tomorrow).toEqual(['2026-12-03'])
    expect(items.every((i) => i.id === t.id)).toBe(true)
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length)
  })

  it('пропуск и восстановление повторения', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'А', date: '2026-12-01', repeat: daily }))
    await repo.skipOccurrence(t.id, '2026-12-02')
    let { tasks, occs } = await load()
    expect(expandRange(tasks, occs, '2026-12-01', '2026-12-03').map((i) => i.date)).toEqual(['2026-12-01', '2026-12-03'])
    await repo.restoreOccurrence(t.id, '2026-12-02')
    ;({ tasks, occs } = await load())
    expect(expandRange(tasks, occs, '2026-12-01', '2026-12-03')).toHaveLength(3)
  })

  it('перенос одного повторения', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'А', date: '2026-12-01', time: '10:00', repeat: { ...daily, freq: 'week' } }))
    await repo.moveOccurrence(t.id, '2026-12-08', '2026-12-10', '18:00')
    const { tasks, occs } = await load()
    const items = expandRange(tasks, occs, '2026-12-01', '2026-12-20')
    expect(items.map((i) => `${i.date} ${i.time}`)).toEqual(['2026-12-01 10:00', '2026-12-10 18:00', '2026-12-15 10:00'])
    const ev = await db.events.where('type').equals('rescheduled').first()
    expect(ev).toMatchObject({ occurrence: '2026-12-08', from: '2026-12-08 10:00', to: '2026-12-10 18:00' })
  })

  it('правка только этого повторения', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'Планёрка', date: '2026-12-01', time: '10:00', repeat: daily }))
    await repo.editOccurrence(t.id, '2026-12-03', emptyDraft({ title: 'Планёрка с директором', date: '2026-12-03', time: '11:00', repeat: daily }), 'this')
    const { tasks, occs } = await load()
    const items = expandRange(tasks, occs, '2026-12-02', '2026-12-04')
    expect(items.map((i) => `${i.title} ${i.time}`)).toEqual(['Планёрка 10:00', 'Планёрка с директором 11:00', 'Планёрка 10:00'])
  })

  it('правка «это и последующие» делит серию без дублей', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'Спорт', date: '2026-12-01', time: '07:00', repeat: daily }))
    await repo.setOccurrenceDone(t.id, '2026-12-02', true)
    await repo.setOccurrenceDone(t.id, '2026-12-05', true)
    await repo.editOccurrence(t.id, '2026-12-04', emptyDraft({ title: 'Спорт вечером', date: '2026-12-04', time: '19:00', repeat: daily }), 'following')
    const { tasks, occs } = await load()
    expect(tasks).toHaveLength(2)
    const items = expandRange(tasks, occs, '2026-12-01', '2026-12-06')
    expect(items.map((i) => `${i.date} ${i.time}`).sort()).toEqual([
      '2026-12-01 07:00', '2026-12-02 07:00', '2026-12-03 07:00', '2026-12-04 19:00', '2026-12-05 19:00', '2026-12-06 19:00',
    ])
    // Выполнение 5-го относилось к старой серии и убрано вместе с ней.
    expect(occs.map((o) => o.originalDate)).toEqual(['2026-12-02'])
  })

  it('удаление «это и последующие» заканчивает серию, «вся серия» — в корзину', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'А', date: '2026-12-01', repeat: daily }))
    await repo.deleteOccurrence(t.id, '2026-12-03', 'following')
    let { tasks, occs } = await load()
    expect(expandRange(tasks, occs, '2026-12-01', '2026-12-31').map((i) => i.date)).toEqual(['2026-12-01', '2026-12-02'])
    await repo.deleteOccurrence(t.id, '2026-12-02', 'all')
    ;({ tasks, occs } = await load())
    expect(tasks[0].deletedAt).not.toBeNull()
    expect(expandRange(tasks, occs, '2026-12-01', '2026-12-31')).toHaveLength(0)
  })

  it('правка всей серии не сдвигает её начало', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'А', date: '2026-12-01', time: '10:00', repeat: daily }))
    await repo.editOccurrence(t.id, '2026-12-05', emptyDraft({ title: 'Б', date: '2026-12-05', time: '12:00', repeat: daily }), 'all')
    const s = await db.tasks.get(t.id)
    expect(s).toMatchObject({ title: 'Б', date: '2026-12-01', time: '12:00' })
  })
})

describe('миграция базы', () => {
  it('v1 → v2 сохраняет задачи и добавляет repeat = null', async () => {
    const name = `mig-${Math.random()}`
    const v1 = new Dexie(name)
    v1.version(1).stores({ tasks: 'id, status, date, categoryId, deletedAt, updatedAt', categories: 'id, order', events: '++id, taskId, at, type', settings: 'key' })
    await v1.open()
    await v1.table('tasks').add({ id: 'old', title: 'Старая задача', status: 'active', date: '2026-12-01', deletedAt: null })
    v1.close()
    const v2 = createDB(name)
    await v2.open()
    expect(v2.verno).toBe(2)
    expect(await v2.tasks.get('old')).toMatchObject({ title: 'Старая задача', repeat: null })
    expect(await v2.occurrences.count()).toBe(0)
  })
})
