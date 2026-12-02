import Dexie, { type EntityTable } from 'dexie'
import { uuidv7 } from '../domain/id'
import { DEFAULT_CATEGORIES, type Category, type Occurrence, type Task, type TaskEvent } from '../domain/types'

export interface Setting {
  key: string
  value: unknown
}

export type DayFlowDB = Dexie & {
  tasks: EntityTable<Task, 'id'>
  categories: EntityTable<Category, 'id'>
  events: EntityTable<TaskEvent, 'id'>
  settings: EntityTable<Setting, 'key'>
  occurrences: EntityTable<Occurrence, 'key'>
}

/**
 * Схема базы. Новые версии добавляются ниже через db.version(N).stores(...).upgrade(...),
 * старые версии не удаляются: Dexie сам переводит базу по цепочке, данные не стираются.
 */
export function createDB(name = 'dayflow'): DayFlowDB {
  const db = new Dexie(name) as DayFlowDB
  db.version(1).stores({
    tasks: 'id, status, date, categoryId, deletedAt, updatedAt',
    categories: 'id, order',
    events: '++id, taskId, at, type',
    settings: 'key',
  })
  // v2: повторяющиеся задачи. Поле repeat у старых задач = null; исключения повторений — отдельная таблица.
  db.version(2)
    .stores({
      tasks: 'id, status, date, categoryId, deletedAt, updatedAt',
      categories: 'id, order',
      events: '++id, taskId, at, type',
      settings: 'key',
      occurrences: 'key, taskId, originalDate',
    })
    .upgrade(async (tx) => {
      await tx.table('tasks').toCollection().modify((t: Partial<Task>) => {
        if (t.repeat === undefined) t.repeat = null
      })
    })
  db.on('populate', async (tx) => {
    await tx.table('categories').bulkAdd(DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uuidv7() })))
  })
  return db
}

export const db = createDB()

/** Просит браузер не очищать данные сайта (Safari без этого может стереть их через 7 дней без заходов). */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}
