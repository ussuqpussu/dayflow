import { describe, expect, it } from 'vitest'
import { emptyDraft } from './tasks'
import type { Task } from './types'
import { buildWidgetData } from './widget'

const NOW = new Date(2026, 11, 2, 12, 0)
let n = 0
const task = (p: Partial<Task>): Task => ({ ...emptyDraft({ title: 'x' }), id: `t${++n}`, status: 'active', timeZone: 'UTC', createdAt: 0, updatedAt: 0, completedAt: null, deletedAt: null, version: 1, ...p } as Task)

describe('сводка для виджета', () => {
  const tasks = [
    task({ title: 'Просрочено вчера', date: '2026-12-01' }),
    task({ title: 'Утром, уже прошло', date: '2026-12-02', time: '09:00' }),
    task({ title: 'Созвон', date: '2026-12-02', time: '15:00' }),
    task({ title: 'Готово', date: '2026-12-02', status: 'done', completedAt: 1 }),
    task({ title: 'Завтра', date: '2026-12-03', time: '10:00' }),
    task({ title: 'Через месяц', date: '2027-01-05' }),
    task({ title: 'Удалено', date: '2026-12-02', deletedAt: 1 }),
  ]
  it('порядок и счётчики', () => {
    const d = buildWidgetData(tasks, [], [], NOW, true, 'https://x/')
    expect(d.tasks.map((x) => x.title)).toEqual(['Просрочено вчера', 'Утром, уже прошло', 'Созвон', 'Завтра'])
    expect(d.tasks.map((x) => x.late)).toEqual([true, true, false, false])
    expect(d.counts).toEqual({ total: 3, done: 1, left: 2, overdue: 2 })
    expect(d.week[0]).toEqual({ date: '2026-12-02', n: 2 })
    expect(d.week[1]).toEqual({ date: '2026-12-03', n: 1 })
  })
  it('без названий — нейтральные подписи', () => {
    const d = buildWidgetData(tasks, [], [], NOW, false, 'https://x/')
    expect(JSON.stringify(d)).not.toContain('Созвон')
    expect(d.tasks[0].title).toBe('Задача 1')
  })
  it('укладывается в 16 КБ даже при длинных названиях', () => {
    const many = Array.from({ length: 200 }, () => task({ title: 'Ж'.repeat(300), date: '2026-12-02' }))
    expect(JSON.stringify(buildWidgetData(many, [], [], NOW, true, 'https://x/')).length).toBeLessThan(16 * 1024)
  })
})
