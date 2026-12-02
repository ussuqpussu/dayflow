import { describe, expect, it } from 'vitest'
import { uuidv7 } from './id'
import { computeStats, doneHistory, periodRange, previousRange } from './stats'
import type { Occurrence, Task, TaskEvent } from './types'

const T = '2026-12-02'
const ms = (d: string, h = 12) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).getTime()
const task = (p: Partial<Task>): Task => ({
  id: uuidv7(), title: 'x', note: '', status: 'active', date: null, time: null, startDate: null, durationMin: null, deadline: null,
  categoryId: null, priority: 'normal', reminders: [], subtasks: [], links: [], repeat: null, timeZone: 'UTC', createdAt: 0, updatedAt: 0,
  completedAt: null, deletedAt: null, version: 1, ...p,
})

describe('периоды', () => {
  it('неделя с понедельника, месяц, год и предыдущие', () => {
    expect(periodRange('week', T)).toEqual({ from: '2026-11-30', to: '2026-12-06' })
    expect(periodRange('month', T)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(periodRange('year', T)).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(previousRange('month', periodRange('month', T))).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(previousRange('week', periodRange('week', T))).toEqual({ from: '2026-11-23', to: '2026-11-29' })
  })
})

describe('статистика', () => {
  it('считает выполнено, вовремя, просрочено, отменено, перенесено', () => {
    const tasks = [
      task({ date: '2026-11-30', status: 'done', completedAt: ms('2026-11-30') }), // вовремя
      task({ date: '2026-11-30', status: 'done', completedAt: ms('2026-12-01') }), // с опозданием
      task({ date: '2026-12-01' }), // просрочено
      task({ date: '2026-12-03' }), // впереди
      task({ date: '2026-12-01', status: 'cancelled' }),
      task({ date: '2026-12-10' }), // другая неделя
      task({}), // без срока
      task({ date: '2026-12-02', deletedAt: 1 }), // в корзине
    ]
    const events: TaskEvent[] = [
      { taskId: 'a', type: 'rescheduled', at: ms('2026-12-01') },
      { taskId: 'a', type: 'rescheduled', at: ms('2026-11-20') },
    ]
    const s = computeStats(tasks, [], events, 'week', periodRange('week', T), T)
    expect(s).toMatchObject({ total: 4, done: 2, onTime: 1, overdue: 1, cancelled: 1, rescheduled: 1, rate: 50 })
    expect(s.buckets.map((b) => `${b.label}:${b.done}/${b.planned}`)).toEqual(['Пн:2/2', 'Вт:0/1', 'Ср:0/0', 'Чт:0/1', 'Пт:0/0', 'Сб:0/0', 'Вс:0/0'])
  })

  it('повторения считаются по отдельности', () => {
    const s = task({ date: '2026-11-30', repeat: { freq: 'day', interval: 1, weekdays: [], end: { type: 'never' } } })
    const occs: Occurrence[] = [
      { key: `${s.id}|2026-11-30`, taskId: s.id, originalDate: '2026-11-30', status: 'done', date: null, time: null, title: null, note: null, completedAt: ms('2026-11-30'), updatedAt: 0 },
      { key: `${s.id}|2026-12-01`, taskId: s.id, originalDate: '2026-12-01', status: 'skipped', date: null, time: null, title: null, note: null, completedAt: null, updatedAt: 0 },
    ]
    const st = computeStats([s], occs, [], 'week', periodRange('week', T), T)
    // 7 дней минус пропущенный = 6; выполнен 1; просрочено — только 30-е? нет, оно выполнено → просрочено 0 (1-е пропущено)
    expect(st).toMatchObject({ total: 6, done: 1, onTime: 1, overdue: 0 })
  })

  it('по категориям и месяц по неделям', () => {
    const tasks = [task({ date: '2026-12-01', categoryId: 'w' }), task({ date: '2026-12-15', categoryId: 'w', status: 'done', completedAt: ms('2026-12-15') }), task({ date: '2026-12-31' })]
    const s = computeStats(tasks, [], [], 'month', periodRange('month', T), T)
    expect(s.byCategory).toEqual([{ categoryId: 'w', count: 2, done: 1 }, { categoryId: null, count: 1, done: 0 }])
    expect(s.buckets.map((b) => b.label)).toEqual(['1–7', '8–14', '15–21', '22–28', '29–31'])
  })

  it('пустой период — процент не считается', () => {
    expect(computeStats([], [], [], 'year', periodRange('year', T), T).rate).toBeNull()
  })
})

describe('история выполненного', () => {
  it('последнее состояние побеждает: выполнено, потом возвращено — не в истории', () => {
    const a = task({ title: 'А' })
    const b = task({ title: 'Б' })
    const events: TaskEvent[] = [
      { id: 1, taskId: a.id, type: 'completed', at: 1 },
      { id: 2, taskId: a.id, type: 'reopened', at: 2 },
      { id: 3, taskId: b.id, type: 'completed', at: 3 },
      { id: 4, taskId: b.id, type: 'completed', at: 5, occurrence: '2026-12-01' },
    ]
    expect(doneHistory([a, b], events).map((e) => `${e.title}${e.occurrence ? '@' + e.occurrence : ''}`)).toEqual(['Б@2026-12-01', 'Б'])
  })
})
