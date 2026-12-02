import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { buildBackup, checkBackup, csvCell, toCsv, type BackupFile } from '../domain/backup'
import { emptyDraft } from '../domain/tasks'
import { createBackupRepo, type BackupRepo } from './backupRepo'
import { createDB, type DayFlowDB } from './db'
import { createRepo, type Repo } from './repo'

let db: DayFlowDB
let repo: Repo
let backup: BackupRepo
let now = Date.UTC(2026, 11, 2, 10)

beforeEach(async () => {
  db = createDB(`bk-${Math.random()}`)
  await db.open()
  repo = createRepo(db, () => now)
  backup = createBackupRepo(db, () => now)
})

async function seed() {
  const cats = await db.categories.toArray()
  const work = cats.find((c) => c.name === 'Работа')!
  const t = await repo.createTask(emptyDraft({ title: 'Позвонить Борису', date: '2026-12-03', time: '15:00', categoryId: work.id, note: 'по поводу «Севера»' }))
  const s = await repo.createTask(emptyDraft({ title: 'Зарядка', date: '2026-12-01', repeat: { freq: 'day', interval: 1, weekdays: [], end: { type: 'never' } } }))
  await repo.setOccurrenceDone(s.id, '2026-12-02', true)
  return { t, s }
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x))

describe('резервные копии', () => {
  it('экспорт → восстановление в пустую базу даёт те же данные', async () => {
    await seed()
    const file = clone(await backup.exportBackup())
    expect(file.counts).toMatchObject({ tasks: 2, categories: 8, occurrences: 1 })

    const db2 = createDB(`bk2-${Math.random()}`)
    await db2.open()
    const check = await checkBackup(file)
    expect(check.ok).toBe(true)
    await createBackupRepo(db2).restore(check.data!)
    expect(await db2.tasks.toArray()).toEqual(await db.tasks.toArray())
    expect(await db2.occurrences.toArray()).toEqual(await db.occurrences.toArray())
    expect(await db2.categories.count()).toBe(8)
    expect(await db2.events.count()).toBe(await db.events.count())
  })

  it('повреждённый или изменённый файл не принимается', async () => {
    await seed()
    const file = clone(await backup.exportBackup())
    file.data.tasks[0].title = 'Подменено'
    const r = await checkBackup(file)
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toMatch(/контрольная сумма/)
    expect((await checkBackup({ hello: 1 })).ok).toBe(false)
    expect((await checkBackup('текст')).ok).toBe(false)
    expect((await checkBackup({ ...file, format: 99 })).errors[0]).toMatch(/новой версией/)
  })

  it('битая задача внутри файла — восстановление запрещено, а не молча пропущено', async () => {
    const data = { tasks: [{ id: 'x', title: '', status: 'active' }], categories: [], occurrences: [], events: [] }
    const file = await buildBackup(data as never, 2)
    const r = await checkBackup(clone(file))
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toMatch(/Задача №1/)
  })

  it('ссылка на удалённую категорию исправляется с предупреждением', async () => {
    const { t } = await seed()
    const file = clone(await backup.exportBackup())
    file.data.categories = file.data.categories.filter((c: { id: string }) => c.id !== t.categoryId)
    const fixed = await buildBackup(file.data, 2)
    const r = await checkBackup(clone(fixed))
    expect(r.ok).toBe(true)
    expect(r.warnings[0]).toMatch(/Без категории/)
    expect(r.data!.tasks.find((x) => x.id === t.id)!.categoryId).toBeNull()
  })

  it('перед восстановлением делается снимок, к нему можно откатиться', async () => {
    const { t } = await seed()
    const empty = await buildBackup({ tasks: [], categories: [], occurrences: [], events: [] }, 2)
    const { snapshotKey } = await backup.restore((await checkBackup(clone(empty))).data!)
    expect(await db.tasks.count()).toBe(0)
    now += 1000
    await backup.restoreSnapshot(snapshotKey)
    expect((await db.tasks.get(t.id))?.title).toBe('Позвонить Борису')
    expect(await db.occurrences.count()).toBe(1)
  })

  it('хранится не больше трёх снимков', async () => {
    for (let i = 0; i < 5; i++) {
      now += 1000
      await backup.takeSnapshot()
    }
    expect(await backup.snapshots()).toHaveLength(3)
  })

  it('метка последней копии', async () => {
    expect(await backup.lastBackupAt()).toBeNull()
    await backup.markBackedUp()
    expect(await backup.lastBackupAt()).toBe(now)
  })
})

describe('CSV', () => {
  it('экранирует кавычки, переносы и обезвреживает формулы', () => {
    expect(csvCell('просто')).toBe('просто')
    expect(csvCell('а;б')).toBe('"а;б"')
    expect(csvCell('сказал "да"')).toBe('"сказал ""да"""')
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('-5')).toBe("'-5")
  })
  it('архив с заголовком и BOM', async () => {
    await seed()
    const file: BackupFile = await backup.exportBackup()
    const csv = toCsv(file.data, () => 'Каждый день')
    expect(csv.startsWith('﻿Название;Статус;Дата')).toBe(true)
    expect(csv).toContain('Позвонить Борису;в работе;2026-12-03;15:00;Работа;обычный;;по поводу «Севера»')
    expect(csv).toContain('Зарядка;в работе;2026-12-01;;;обычный;Каждый день')
  })
})
