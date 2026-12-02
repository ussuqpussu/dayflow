import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { emptyDraft } from '../domain/tasks'
import { createDB, type DayFlowDB } from './db'
import { createRepo, ValidationError, type Repo } from './repo'

let db: DayFlowDB
let repo: Repo
let now = 1_000_000

beforeEach(async () => {
  db = createDB(`test-${Math.random()}`)
  await db.open()
  now = 1_000_000
  repo = createRepo(db, () => now)
})

describe('репозиторий задач', () => {
  it('создаёт стандартные категории при первом запуске', async () => {
    const names = (await db.categories.orderBy('order').toArray()).map((c) => c.name)
    expect(names).toEqual(['Работа', 'Проекты', 'Учёба', 'Личное', 'Финансы', 'Покупки', 'Встречи', 'Другое'])
  })

  it('не сохраняет задачу с ошибками', async () => {
    await expect(repo.createTask(emptyDraft({ title: '' }))).rejects.toBeInstanceOf(ValidationError)
    expect(await db.tasks.count()).toBe(0)
  })

  it('создание, выполнение и возврат пишут журнал', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'Позвонить', date: '2026-12-03', time: '15:00' }))
    now += 10
    await repo.setDone(t.id, true)
    expect((await db.tasks.get(t.id))?.status).toBe('done')
    expect((await db.tasks.get(t.id))?.completedAt).toBe(now)
    await repo.setDone(t.id, false)
    expect((await db.tasks.get(t.id))?.completedAt).toBeNull()
    const types = (await db.events.where('taskId').equals(t.id).sortBy('id')).map((e) => e.type)
    expect(types).toEqual(['created', 'completed', 'reopened'])
  })

  it('перенос фиксируется как rescheduled с прежней и новой датой', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'А', date: '2026-12-03', time: '15:00' }))
    await repo.reschedule(t.id, '2026-12-05', '10:00')
    const ev = await db.events.where('type').equals('rescheduled').first()
    expect(ev).toMatchObject({ from: '2026-12-03 15:00', to: '2026-12-05 10:00' })
    expect((await db.tasks.get(t.id))?.version).toBe(2)
    const types = (await db.events.where('taskId').equals(t.id).sortBy('id')).map((e) => e.type)
    expect(types).toEqual(['created', 'rescheduled'])
    await repo.updateTask(t.id, { ...emptyDraft({ title: 'Б', date: '2026-12-05', time: '10:00' }) })
    expect((await db.events.where('taskId').equals(t.id).sortBy('id')).map((e) => e.type)).toEqual(['created', 'rescheduled', 'updated'])
  })

  it('удаление — в корзину, восстановление возвращает', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'А' }))
    await repo.deleteTask(t.id)
    expect((await db.tasks.get(t.id))?.deletedAt).toBe(now)
    await repo.restoreTask(t.id)
    expect((await db.tasks.get(t.id))?.deletedAt).toBeNull()
  })

  it('корзина чистится только через 30 дней', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'А' }))
    await repo.deleteTask(t.id)
    now += 29 * 86400000
    expect(await repo.purgeTrash()).toBe(0)
    now += 2 * 86400000
    expect(await repo.purgeTrash()).toBe(1)
    expect(await db.tasks.get(t.id)).toBeUndefined()
  })

  it('окончательно удалить можно только из корзины', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'А' }))
    await expect(repo.deleteForever(t.id)).rejects.toThrow()
    expect(await db.tasks.get(t.id)).toBeDefined()
  })

  it('удаление категории оставляет задачи без категории', async () => {
    const c = await repo.addCategory('Автошкола', 'c7')
    const t = await repo.createTask(emptyDraft({ title: 'Теория', categoryId: c.id }))
    expect(await repo.deleteCategory(c.id)).toBe(1)
    expect((await db.tasks.get(t.id))?.categoryId).toBeNull()
    expect(await db.categories.get(c.id)).toBeUndefined()
  })

  it('дублирование создаёт новую задачу с невыполненными подзадачами', async () => {
    const t = await repo.createTask(emptyDraft({ title: 'А', subtasks: [{ id: 's', title: 'шаг', done: true }] }))
    const copy = await repo.duplicateTask(t.id)
    expect(copy.id).not.toBe(t.id)
    expect(copy.subtasks[0].done).toBe(false)
    expect(await db.tasks.count()).toBe(2)
  })
})
