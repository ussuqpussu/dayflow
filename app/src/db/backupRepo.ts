import { buildBackup, type BackupData, type BackupFile } from '../domain/backup'
import type { DayFlowDB } from './db'

const SNAP_PREFIX = 'snapshot:'
const KEEP_SNAPSHOTS = 3
export const LAST_BACKUP_KEY = 'lastBackupAt'

export interface SnapshotInfo {
  key: string
  at: string
  tasks: number
}

/** Резервные копии: выгрузка, автоснимок перед восстановлением, восстановление и откат. */
export function createBackupRepo(db: DayFlowDB, clock: () => number = Date.now) {
  async function readAll(): Promise<BackupData> {
    return db.transaction('r', db.tasks, db.categories, db.occurrences, db.events, async () => ({
      tasks: await db.tasks.toArray(),
      categories: await db.categories.toArray(),
      occurrences: await db.occurrences.toArray(),
      events: await db.events.toArray(),
    }))
  }

  async function exportBackup(): Promise<BackupFile> {
    return buildBackup(await readAll(), db.verno, new Date(clock()))
  }

  async function markBackedUp(): Promise<void> {
    await db.settings.put({ key: LAST_BACKUP_KEY, value: clock() })
  }

  async function lastBackupAt(): Promise<number | null> {
    const v = (await db.settings.get(LAST_BACKUP_KEY))?.value
    return typeof v === 'number' ? v : null
  }

  async function snapshots(): Promise<SnapshotInfo[]> {
    const rows = await db.settings.where('key').startsWith(SNAP_PREFIX).toArray()
    return rows
      .map((r) => {
        const b = r.value as BackupFile
        return { key: r.key, at: b.exportedAt, tasks: b.counts.tasks }
      })
      .sort((a, b) => b.at.localeCompare(a.at))
  }

  /** Сохраняет текущие данные внутри приложения. Хранит последние три снимка. */
  async function takeSnapshot(): Promise<string> {
    const b = await exportBackup()
    const key = `${SNAP_PREFIX}${b.exportedAt}`
    await db.settings.put({ key, value: b })
    const all = await snapshots()
    await db.settings.bulkDelete(all.slice(KEEP_SNAPSHOTS).map((s) => s.key))
    return key
  }

  /**
   * Заменяет все данные данными из копии. Перед этим делает снимок текущих данных.
   * Замена идёт одной транзакцией: при ошибке база остаётся как была.
   */
  async function restore(data: BackupData): Promise<{ snapshotKey: string }> {
    const snapshotKey = await takeSnapshot()
    await db.transaction('rw', db.tasks, db.categories, db.occurrences, db.events, async () => {
      await Promise.all([db.tasks.clear(), db.categories.clear(), db.occurrences.clear(), db.events.clear()])
      await db.categories.bulkAdd(data.categories)
      await db.tasks.bulkAdd(data.tasks)
      await db.occurrences.bulkAdd(data.occurrences)
      await db.events.bulkAdd(data.events.map(({ id: _id, ...e }) => e))
    })
    return { snapshotKey }
  }

  /** Возвращает данные из снимка (откат восстановления). */
  async function restoreSnapshot(key: string): Promise<void> {
    const row = await db.settings.get(key)
    if (!row) throw new Error('Снимок не найден')
    const b = row.value as BackupFile
    await restore(b.data)
  }

  return { exportBackup, markBackedUp, lastBackupAt, snapshots, takeSnapshot, restore, restoreSnapshot }
}

export type BackupRepo = ReturnType<typeof createBackupRepo>
