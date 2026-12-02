import { deviceTimeZone } from '../domain/dates'
import { uuidv7 } from '../domain/id'
import { draftFromTask as draftOf, normalizeDraft, validateDraft, type DraftErrors, type TaskDraft } from '../domain/tasks'
import type { Category, Task, TaskEvent } from '../domain/types'
import type { DayFlowDB } from './db'

export class ValidationError extends Error {
  readonly errors: DraftErrors
  constructor(errors: DraftErrors) {
    super('Проверьте поля задачи')
    this.errors = errors
  }
}

const TRASH_DAYS = 30

/** Операции с данными. Каждая меняющая операция пишет событие в журнал в той же транзакции. */
export function createRepo(db: DayFlowDB, clock: () => number = Date.now) {
  const log = (e: Omit<TaskEvent, 'id' | 'at'>) => db.events.add({ ...e, at: clock() })

  async function createTask(draft: TaskDraft): Promise<Task> {
    const errors = validateDraft(draft)
    if (Object.keys(errors).length) throw new ValidationError(errors)
    const d = normalizeDraft(draft)
    const now = clock()
    const task: Task = {
      ...d,
      id: uuidv7(now),
      status: 'active',
      timeZone: deviceTimeZone(),
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      deletedAt: null,
      version: 1,
    }
    await db.transaction('rw', db.tasks, db.events, async () => {
      await db.tasks.add(task)
      await log({ taskId: task.id, type: 'created' })
    })
    return task
  }

  async function mustGet(id: string): Promise<Task> {
    const t = await db.tasks.get(id)
    if (!t) throw new Error('Задача не найдена')
    return t
  }

  async function updateTask(id: string, draft: TaskDraft): Promise<Task> {
    const errors = validateDraft(draft)
    if (Object.keys(errors).length) throw new ValidationError(errors)
    const d = normalizeDraft(draft)
    return db.transaction('rw', db.tasks, db.events, async () => {
      const old = await mustGet(id)
      const next: Task = { ...old, ...draftOf({ ...old, ...d }), updatedAt: clock(), version: old.version + 1 }
      await db.tasks.put(next)
      const moved = old.date !== next.date || old.time !== next.time
      if (moved) await log({ taskId: id, type: 'rescheduled', from: fmt(old), to: fmt(next) })
      // «Изменена» пишем, только если поменялось что-то кроме даты и времени.
      const { date: _d1, time: _t1, ...restOld } = draftOf(old)
      const { date: _d2, time: _t2, ...restNew } = draftOf(next)
      if (JSON.stringify(restOld) !== JSON.stringify(restNew)) await log({ taskId: id, type: 'updated' })
      return next
    })
  }

  /** Отметить выполненной или вернуть в работу. Только по действию пользователя. */
  async function setDone(id: string, done: boolean): Promise<void> {
    await db.transaction('rw', db.tasks, db.events, async () => {
      const t = await mustGet(id)
      if (t.deletedAt !== null) return
      const now = clock()
      await db.tasks.put({
        ...t,
        status: done ? 'done' : 'active',
        completedAt: done ? now : null,
        updatedAt: now,
        version: t.version + 1,
      })
      await log({ taskId: id, type: done ? 'completed' : 'reopened' })
    })
  }

  async function cancelTask(id: string): Promise<void> {
    await db.transaction('rw', db.tasks, db.events, async () => {
      const t = await mustGet(id)
      await db.tasks.put({ ...t, status: 'cancelled', updatedAt: clock(), version: t.version + 1 })
      await log({ taskId: id, type: 'cancelled' })
    })
  }

  /** Перенос на другую дату и время. Логируется, чтобы статистика видела «перенесено». */
  async function reschedule(id: string, date: string | null, time: string | null): Promise<void> {
    const t = await mustGet(id)
    await updateTask(id, { ...t, date, time: date ? time : null })
  }

  async function duplicateTask(id: string): Promise<Task> {
    const t = await mustGet(id)
    return createTask({ ...t, title: t.title, subtasks: t.subtasks.map((s) => ({ ...s, id: uuidv7(), done: false })) })
  }

  /** В корзину. Восстановить можно 30 дней. */
  async function deleteTask(id: string): Promise<void> {
    await db.transaction('rw', db.tasks, db.events, async () => {
      const t = await mustGet(id)
      await db.tasks.put({ ...t, deletedAt: clock(), updatedAt: clock(), version: t.version + 1 })
      await log({ taskId: id, type: 'deleted' })
    })
  }

  async function restoreTask(id: string): Promise<void> {
    await db.transaction('rw', db.tasks, db.events, async () => {
      const t = await mustGet(id)
      await db.tasks.put({ ...t, deletedAt: null, updatedAt: clock(), version: t.version + 1 })
      await log({ taskId: id, type: 'restored' })
    })
  }

  /** Окончательно удаляет задачи, пролежавшие в корзине дольше 30 дней. Возвращает их число. */
  async function purgeTrash(): Promise<number> {
    const limit = clock() - TRASH_DAYS * 86400000
    const old = await db.tasks.filter((t) => t.deletedAt !== null && t.deletedAt < limit).primaryKeys()
    await db.tasks.bulkDelete(old)
    return old.length
  }

  async function deleteForever(id: string): Promise<void> {
    const t = await mustGet(id)
    if (t.deletedAt === null) throw new Error('Сначала переместите задачу в корзину')
    await db.tasks.delete(id)
  }

  async function toggleSubtask(taskId: string, subId: string): Promise<void> {
    await db.transaction('rw', db.tasks, async () => {
      const t = await mustGet(taskId)
      const subtasks = t.subtasks.map((s) => (s.id === subId ? { ...s, done: !s.done } : s))
      await db.tasks.put({ ...t, subtasks, updatedAt: clock(), version: t.version + 1 })
    })
  }

  async function addCategory(name: string, color: string): Promise<Category> {
    const n = name.trim()
    if (!n) throw new Error('Введите название категории')
    const order = (await db.categories.count()) + 1
    const c: Category = { id: uuidv7(clock()), name: n, color, order, builtIn: false }
    await db.categories.add(c)
    return c
  }

  async function updateCategory(id: string, patch: Partial<Pick<Category, 'name' | 'color'>>): Promise<void> {
    if (patch.name !== undefined && !patch.name.trim()) throw new Error('Введите название категории')
    await db.categories.update(id, { ...patch, ...(patch.name ? { name: patch.name.trim() } : {}) })
  }

  /** Удаляет категорию. Задачи не удаляются, а остаются «Без категории». */
  async function deleteCategory(id: string): Promise<number> {
    return db.transaction('rw', db.categories, db.tasks, async () => {
      const affected = await db.tasks.where('categoryId').equals(id).toArray()
      const now = clock()
      await db.tasks.bulkPut(affected.map((t) => ({ ...t, categoryId: null, updatedAt: now, version: t.version + 1 })))
      await db.categories.delete(id)
      return affected.length
    })
  }

  return {
    createTask,
    updateTask,
    setDone,
    cancelTask,
    reschedule,
    duplicateTask,
    deleteTask,
    restoreTask,
    purgeTrash,
    deleteForever,
    toggleSubtask,
    addCategory,
    updateCategory,
    deleteCategory,
  }
}

function fmt(t: Pick<Task, 'date' | 'time'>): string | null {
  if (!t.date) return null
  return t.time ? `${t.date} ${t.time}` : t.date
}

export type Repo = ReturnType<typeof createRepo>
