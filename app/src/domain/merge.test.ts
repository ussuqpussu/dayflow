import { describe, expect, it } from 'vitest'
import { EMPTY_SYNC, fingerprint, mergeSync, type SyncData } from './merge'
import { emptyDraft } from './tasks'
import type { Category, Occurrence, Task } from './types'

const task = (id: string, p: Partial<Task> = {}): Task =>
  ({ ...emptyDraft({ title: id }), id, status: 'active', timeZone: 'UTC', createdAt: 1, updatedAt: 1, completedAt: null, deletedAt: null, version: 1, ...p }) as Task
const cat = (id: string, name: string, p: Partial<Category> = {}): Category => ({ id, name, color: 'c2', order: 0, builtIn: true, ...p })
const occ = (taskId: string, d: string, p: Partial<Occurrence> = {}): Occurrence => ({
  key: `${taskId}|${d}`, taskId, originalDate: d, status: 'done', date: null, time: null, title: null, note: null, completedAt: 1, updatedAt: 10, ...p,
})
const data = (p: Partial<SyncData>): SyncData => ({ ...EMPTY_SYNC, ...p })

describe('слияние при синхронизации', () => {
  it('задачи с двух телефонов объединяются', () => {
    const m = mergeSync(data({ tasks: [task('a')] }), data({ tasks: [task('b')] }))
    expect(m.tasks.map((t) => t.id)).toEqual(['a', 'b'])
  })

  it('побеждает более позднее изменение, а не телефон целиком', () => {
    const local = data({ tasks: [task('a', { title: 'А-новое', updatedAt: 5 }), task('b', { title: 'Б-старое', updatedAt: 1 })] })
    const remote = data({ tasks: [task('a', { title: 'А-старое', updatedAt: 2 }), task('b', { title: 'Б-новое', updatedAt: 9 })] })
    expect(mergeSync(local, remote).tasks.map((t) => t.title)).toEqual(['А-новое', 'Б-новое'])
  })

  it('удалённая навсегда задача не возвращается с другого телефона', () => {
    const local = data({ tombstones: { 'task:a': 100 } })
    const remote = data({ tasks: [task('a', { updatedAt: 50 })], occurrences: [occ('a', '2026-12-01')] })
    const m = mergeSync(local, remote)
    expect(m.tasks).toEqual([])
    expect(m.occurrences).toEqual([])
    expect(m.tombstones['task:a']).toBe(100)
  })

  it('корзина (мягкое удаление) синхронизируется как обычное изменение', () => {
    const m = mergeSync(data({ tasks: [task('a', { deletedAt: 7, updatedAt: 7 })] }), data({ tasks: [task('a', { updatedAt: 3 })] }))
    expect(m.tasks[0].deletedAt).toBe(7)
  })

  it('снятое исключение повторения не возвращается, а новое — сохраняется', () => {
    const local = data({ tasks: [task('s')], tombstones: { 'occ:s|2026-12-01': 20 } })
    const remote = data({ tasks: [task('s')], occurrences: [occ('s', '2026-12-01', { updatedAt: 10 }), occ('s', '2026-12-02', { updatedAt: 30 })] })
    expect(mergeSync(local, remote).occurrences.map((o) => o.originalDate)).toEqual(['2026-12-02'])
    // Отметили снова уже после снятия — остаётся.
    const again = data({ tasks: [task('s')], occurrences: [occ('s', '2026-12-01', { updatedAt: 25 })] })
    expect(mergeSync(local, again).occurrences).toHaveLength(1)
  })

  it('стандартные категории двух телефонов склеиваются, задачи переезжают', () => {
    const local = data({ categories: [cat('a1', 'Работа'), cat('a2', 'Учёба')], tasks: [task('t1', { categoryId: 'a1' })] })
    const remote = data({ categories: [cat('b1', 'Работа'), cat('b2', 'Учёба'), cat('b3', 'Автошкола', { builtIn: false })], tasks: [task('t2', { categoryId: 'b1' })] })
    const m = mergeSync(local, remote)
    expect(m.categories.map((c) => c.name).sort()).toEqual(['Автошкола', 'Работа', 'Учёба'])
    const work = m.categories.find((c) => c.name === 'Работа')!.id
    expect(m.tasks.map((t) => t.categoryId)).toEqual([work, work])
  })

  it('удалённая категория не возвращается, задачи остаются без категории', () => {
    const local = data({ tombstones: { 'cat:x': 5 } })
    const remote = data({ categories: [cat('x', 'Своя', { builtIn: false })], tasks: [task('t', { categoryId: 'x' })] })
    const m = mergeSync(local, remote)
    expect(m.categories).toEqual([])
    expect(m.tasks[0].categoryId).toBeNull()
  })

  it('переименование категории: побеждает позднее', () => {
    const m = mergeSync(
      data({ categories: [cat('c', 'Старое', { builtIn: false, updatedAt: 1 })] }),
      data({ categories: [cat('c', 'Новое', { builtIn: false, updatedAt: 2 })] }),
    )
    expect(m.categories[0].name).toBe('Новое')
  })

  it('история объединяется без дублей', () => {
    const e = { taskId: 'a', type: 'completed' as const, at: 5 }
    const m = mergeSync(data({ tasks: [task('a')], events: [{ ...e, id: 1 }] }), data({ tasks: [task('a')], events: [e, { taskId: 'a', type: 'created', at: 1 }] }))
    expect(m.events.map((x) => x.type)).toEqual(['created', 'completed'])
    expect(m.events.every((x) => x.id === undefined)).toBe(true)
  })

  it('слияние идемпотентно и симметрично по результату', () => {
    const a = data({ tasks: [task('a', { updatedAt: 3 }), task('b')], tombstones: { 'task:z': 1 } })
    const b = data({ tasks: [task('a', { updatedAt: 4, title: 'x' }), task('c')] })
    const ab = mergeSync(a, b)
    expect(fingerprint(mergeSync(ab, b))).toBe(fingerprint(ab))
    expect(fingerprint(mergeSync(b, a))).toBe(fingerprint(ab))
  })

  it('отпечаток не зависит от порядка и локальных номеров событий', () => {
    const x = data({ tasks: [task('a'), task('b')], events: [{ id: 7, taskId: 'a', type: 'created', at: 1 }] })
    const y = data({ tasks: [task('b'), task('a')], events: [{ taskId: 'a', type: 'created', at: 1 }] })
    expect(fingerprint(x)).toBe(fingerprint(y))
  })
})
