import { describe, expect, it } from 'vitest'
import { asItem } from '../domain/expand'
import { emptyDraft } from '../domain/tasks'
import type { Task } from '../domain/types'
import { freeSlots } from './Calendar'

const t = (time: string, durationMin: number | null): Task =>
  ({ ...emptyDraft({ title: 'x', date: '2026-12-02', time, durationMin }), id: time, status: 'active', timeZone: 'UTC', createdAt: 0, updatedAt: 0, completedAt: null, deletedAt: null, version: 1 }) as Task

describe('свободные окна', () => {
  it('день без задач — одно окно 8:00–22:00', () => {
    expect(freeSlots([])).toEqual([[480, 1320]])
  })
  it('окна между задачами, короче 30 минут не показываются', () => {
    const items = [t('09:00', 60), t('10:15', 45), t('14:00', null)].map(asItem)
    expect(freeSlots(items)).toEqual([[480, 540], [660, 840], [870, 1320]])
  })
})
