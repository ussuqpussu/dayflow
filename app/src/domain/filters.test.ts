import { describe, expect, it } from 'vitest'
import { asItem } from './expand'
import { countActive, matchesFilters, NO_FILTERS, type Filters } from './filters'
import { emptyDraft } from './tasks'
import type { Task } from './types'

const T = '2026-12-02'
const NOW = new Date(2026, 11, 2, 12)
const mk = (p: Partial<Task>) =>
  asItem({ ...emptyDraft({ title: 'x' }), id: Math.random().toString(), status: 'active', timeZone: 'UTC', createdAt: 0, updatedAt: 0, completedAt: null, deletedAt: null, version: 1, ...p } as Task)
const f = (p: Partial<Filters>): Filters => ({ ...NO_FILTERS, ...p })

describe('фильтры', () => {
  const work = mk({ categoryId: 'w', priority: 'urgent', date: '2026-12-01' })
  const done = mk({ status: 'done', date: '2026-12-05' })
  const nocat = mk({ priority: 'low' })
  const cancelled = mk({ status: 'cancelled' })
  const all = [work, done, nocat, cancelled]
  const pick = (x: Filters) => all.filter((t) => matchesFilters(t, x, T, NOW)).map((t) => t === work ? 'work' : t === done ? 'done' : t === nocat ? 'nocat' : 'cancelled')

  it('без фильтров — всё, кроме отменённых', () => expect(pick(NO_FILTERS)).toEqual(['work', 'done', 'nocat']))
  it('статус', () => {
    expect(pick(f({ status: 'active' }))).toEqual(['work', 'nocat'])
    expect(pick(f({ status: 'done' }))).toEqual(['done'])
  })
  it('категория и «Без категории»', () => {
    expect(pick(f({ categories: ['w'] }))).toEqual(['work'])
    expect(pick(f({ categories: ['none'] }))).toEqual(['done', 'nocat'])
  })
  it('приоритет', () => expect(pick(f({ priorities: ['urgent', 'low'] }))).toEqual(['work', 'nocat']))
  it('просрочка', () => expect(pick(f({ overdueOnly: true }))).toEqual(['work']))
  it('даты: без даты не проходит', () => {
    expect(pick(f({ from: '2026-12-02' }))).toEqual(['done'])
    expect(pick(f({ to: '2026-12-02' }))).toEqual(['work'])
  })
  it('счётчик активных фильтров', () => {
    expect(countActive(NO_FILTERS)).toBe(0)
    expect(countActive(f({ status: 'done', categories: ['w'], from: '2026-12-01' }))).toBe(3)
  })
})
