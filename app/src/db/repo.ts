import { deviceTimeZone } from '../domain/dates'
import { uuidv7 } from '../domain/id'
import { draftFromTask as draftOf, normalizeDraft, validateDraft, type DraftErrors, type TaskDraft } from '../domain/tasks'
import { endBefore } from '../domain/recurrence'
import { occKey, type Category, type LocalDate, type Occurrence, type Task, type TaskEvent } from '../domain/types'
import type { MoveOp } from '../domain/postpone'
import type { DayFlowDB } from './db'

export const TOMBSTONES_KEY = 'tombstones'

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

  /**
   * Метки окончательного удаления для синхронизации: без них запись, удалённая здесь,
   * вернулась бы с другого телефона. Ключи: task:<id>, cat:<id>, occ:<ключ повторения>.
   */
  async function tomb(keys: string[]): Promise<void> {
    if (!keys.length) return
    const cur = ((await db.settings.get(TOMBSTONES_KEY))?.value as Record<string, number> | undefined) ?? {}
    const at = clock()
    for (const k of keys) cur[k] = at
    await db.settings.put({ key: TOMBSTONES_KEY, value: cur })
  }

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
    await db.transaction('rw', db.tasks, db.settings, async () => {
      await db.tasks.bulkDelete(old)
      await tomb(old.map((id) => `task:${id}`))
    })
    return old.length
  }

  async function deleteForever(id: string): Promise<void> {
    const t = await mustGet(id)
    if (t.deletedAt === null) throw new Error('Сначала переместите задачу в корзину')
    await db.transaction('rw', db.tasks, db.settings, async () => {
      await db.tasks.delete(id)
      await tomb([`task:${id}`])
    })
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
    const c: Category = { id: uuidv7(clock()), name: n, color, order, builtIn: false, updatedAt: clock() }
    await db.categories.add(c)
    return c
  }

  async function updateCategory(id: string, patch: Partial<Pick<Category, 'name' | 'color'>>): Promise<void> {
    if (patch.name !== undefined && !patch.name.trim()) throw new Error('Введите название категории')
    await db.categories.update(id, { ...patch, ...(patch.name ? { name: patch.name.trim() } : {}), updatedAt: clock() })
  }

  /** Удаляет категорию. Задачи не удаляются, а остаются «Без категории». */
  async function deleteCategory(id: string): Promise<number> {
    return db.transaction('rw', db.categories, db.tasks, db.settings, async () => {
      const affected = await db.tasks.where('categoryId').equals(id).toArray()
      const now = clock()
      await db.tasks.bulkPut(affected.map((t) => ({ ...t, categoryId: null, updatedAt: now, version: t.version + 1 })))
      await db.categories.delete(id)
      await tomb([`cat:${id}`])
      return affected.length
    })
  }

  // ===== Повторения =====

  async function getOcc(taskId: string, originalDate: LocalDate): Promise<Occurrence> {
    const key = occKey(taskId, originalDate)
    return (
      (await db.occurrences.get(key)) ?? {
        key, taskId, originalDate, status: 'active', date: null, time: null, title: null, note: null, completedAt: null, updatedAt: clock(),
      }
    )
  }

  async function mustSeries(taskId: string): Promise<Task> {
    const t = await mustGet(taskId)
    if (!t.repeat || !t.date) throw new Error('Задача не повторяется')
    return t
  }

  /** Выполнить или вернуть одно повторение. Серия остаётся активной. */
  async function setOccurrenceDone(taskId: string, originalDate: LocalDate, done: boolean): Promise<void> {
    await db.transaction('rw', db.tasks, db.occurrences, db.events, async () => {
      await mustSeries(taskId)
      const o = await getOcc(taskId, originalDate)
      await db.occurrences.put({ ...o, status: done ? 'done' : 'active', completedAt: done ? clock() : null, updatedAt: clock() })
      await log({ taskId, type: done ? 'completed' : 'reopened', occurrence: originalDate })
    })
  }

  /** Пропустить одно повторение. Его можно вернуть через restoreOccurrence. */
  async function skipOccurrence(taskId: string, originalDate: LocalDate): Promise<void> {
    await db.transaction('rw', db.tasks, db.occurrences, db.events, async () => {
      await mustSeries(taskId)
      const o = await getOcc(taskId, originalDate)
      await db.occurrences.put({ ...o, status: 'skipped', updatedAt: clock() })
      await log({ taskId, type: 'skipped', occurrence: originalDate })
    })
  }

  /** Вернуть повторение к правилу: снять пропуск, выполнение, перенос и правки. */
  async function restoreOccurrence(taskId: string, originalDate: LocalDate): Promise<void> {
    await db.transaction('rw', db.occurrences, db.events, db.settings, async () => {
      await db.occurrences.delete(occKey(taskId, originalDate))
      await tomb([`occ:${occKey(taskId, originalDate)}`])
      await log({ taskId, type: 'restored', occurrence: originalDate })
    })
  }

  /** Перенести одно повторение. Остальные остаются по расписанию. */
  async function moveOccurrence(taskId: string, originalDate: LocalDate, date: LocalDate, time: string | null): Promise<void> {
    await db.transaction('rw', db.tasks, db.occurrences, db.events, async () => {
      const t = await mustSeries(taskId)
      const o = await getOcc(taskId, originalDate)
      const fromWhen = fmt({ date: o.date ?? originalDate, time: o.time ?? t.time })
      await db.occurrences.put({ ...o, date: date === originalDate ? null : date, time: time === t.time ? null : time, updatedAt: clock() })
      await log({ taskId, type: 'rescheduled', from: fromWhen, to: fmt({ date, time }), occurrence: originalDate })
    })
  }

  /**
   * Изменить повторение.
   * this — только это повторение (дата, время, название, заметка);
   * following — серия делится: старая заканчивается до этой даты, с неё начинается новая с правками;
   * all — меняется вся серия.
   */
  async function editOccurrence(taskId: string, originalDate: LocalDate, draft: TaskDraft, scope: 'this' | 'following' | 'all'): Promise<Task> {
    const errors = validateDraft(draft)
    if (Object.keys(errors).length) throw new ValidationError(errors)
    const d = normalizeDraft(draft)
    const t = await mustSeries(taskId)
    if (scope === 'all' || (scope === 'following' && originalDate <= t.date!)) {
      // Якорь серии не сдвигаем при правке «всей серии» из повторения: иначе съедут все исключения.
      return updateTask(taskId, scope === 'all' ? { ...d, date: t.date } : d)
    }
    if (scope === 'this') {
      await db.transaction('rw', db.tasks, db.occurrences, db.events, async () => {
        const o = await getOcc(taskId, originalDate)
        const date = d.date ?? originalDate
        const moved = date !== (o.date ?? originalDate) || d.time !== (o.time ?? t.time)
        await db.occurrences.put({
          ...o,
          date: date === originalDate ? null : date,
          time: d.time === t.time ? null : d.time,
          title: d.title === t.title ? null : d.title,
          note: d.note === t.note ? null : d.note,
          updatedAt: clock(),
        })
        if (moved) await log({ taskId, type: 'rescheduled', from: fmt({ date: o.date ?? originalDate, time: o.time ?? t.time }), to: fmt({ date, time: d.time }), occurrence: originalDate })
        else await log({ taskId, type: 'updated', occurrence: originalDate })
      })
      return t
    }
    // following: старая серия до этой даты, новая — с этой даты.
    return db.transaction('rw', db.tasks, db.occurrences, db.events, db.settings, async () => {
      const now = clock()
      await db.tasks.put({ ...t, repeat: endBefore(t.repeat!, t.date!, originalDate), updatedAt: now, version: t.version + 1 })
      await log({ taskId, type: 'updated' })
      // Исключения с этой даты и позже относились к старой серии — убираем их.
      const dropped = await db.occurrences.where('taskId').equals(taskId).filter((o) => o.originalDate >= originalDate).primaryKeys()
      await db.occurrences.bulkDelete(dropped)
      await tomb(dropped.map((k) => `occ:${k}`))
      const created: Task = {
        ...d,
        date: d.date ?? originalDate,
        id: uuidv7(now),
        status: 'active',
        timeZone: t.timeZone,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        deletedAt: null,
        version: 1,
      }
      await db.tasks.add(created)
      await log({ taskId: created.id, type: 'created' })
      return created
    })
  }

  /** Удалить повторение: только это (пропуск), это и последующие (серия заканчивается раньше) или всю серию (в корзину). */
  async function deleteOccurrence(taskId: string, originalDate: LocalDate, scope: 'this' | 'following' | 'all'): Promise<void> {
    const t = await mustSeries(taskId)
    if (scope === 'all' || (scope === 'following' && originalDate <= t.date!)) return deleteTask(taskId)
    if (scope === 'this') return skipOccurrence(taskId, originalDate)
    await db.transaction('rw', db.tasks, db.events, async () => {
      await db.tasks.put({ ...t, repeat: endBefore(t.repeat!, t.date!, originalDate), updatedAt: clock(), version: t.version + 1 })
      await log({ taskId, type: 'deleted', occurrence: originalDate })
    })
  }

  /**
   * Перенос нескольких задач одним действием. Возвращает отмену: она трогает только дату, время,
   * напоминания и статус повторения, поэтому правки, сделанные после переноса, не теряются.
   */
  async function applyMoves(ops: MoveOp[]): Promise<() => Promise<void>> {
    const tasksBefore: Task[] = []
    const occsBefore: Occurrence[] = []
    const eventIds: number[] = []
    await db.transaction('rw', db.tasks, db.occurrences, db.events, async () => {
      for (const op of ops) {
        const t = await mustGet(op.id)
        if (op.kind === 'task') {
          tasksBefore.push(t)
          const next = { ...t, date: op.date, time: op.time, reminders: op.date === null ? [] : t.reminders, updatedAt: clock(), version: t.version + 1 }
          await db.tasks.put(next)
          eventIds.push((await log({ taskId: t.id, type: 'rescheduled', from: fmt(t), to: fmt(next) })) as number)
          continue
        }
        const o = await getOcc(op.id, op.orig)
        occsBefore.push(o)
        if (op.kind === 'skip') {
          await db.occurrences.put({ ...o, status: 'skipped', updatedAt: clock() })
          eventIds.push((await log({ taskId: t.id, type: 'skipped', occurrence: op.orig })) as number)
        } else {
          await db.occurrences.put({ ...o, date: op.date === op.orig ? null : op.date, time: op.time === t.time ? null : op.time, updatedAt: clock() })
          eventIds.push((await log({
            taskId: t.id, type: 'rescheduled', occurrence: op.orig,
            from: fmt({ date: o.date ?? op.orig, time: o.time ?? t.time }), to: fmt({ date: op.date, time: op.time }),
          })) as number)
        }
      }
    })
    return () =>
      db.transaction('rw', db.tasks, db.occurrences, db.events, async () => {
        for (const old of tasksBefore) {
          const t = await db.tasks.get(old.id)
          if (t) await db.tasks.put({ ...t, date: old.date, time: old.time, reminders: old.reminders, updatedAt: clock(), version: t.version + 1 })
        }
        for (const old of occsBefore) {
          const o = await getOcc(old.taskId, old.originalDate)
          await db.occurrences.put({ ...o, status: old.status, date: old.date, time: old.time, updatedAt: clock() })
        }
        await db.events.bulkDelete(eventIds)
      })
  }

  return {
    applyMoves,
    setOccurrenceDone,
    skipOccurrence,
    restoreOccurrence,
    moveOccurrence,
    editOccurrence,
    deleteOccurrence,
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
