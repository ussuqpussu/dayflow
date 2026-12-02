import { describe, expect, it } from 'vitest'
import { emptyDraft } from './tasks'
import type { Occurrence, Task } from './types'
import { applyQuiet, badgeCount, buildSchedule, DEFAULT_NOTIFY, localMs, type NotifySettings } from './reminders'

const NOW = new Date(2026, 11, 2, 10, 0) // ср, 2 дек, 10:00
const S: NotifySettings = { ...DEFAULT_NOTIFY, enabled: true, overdue: false }
let n = 0
const task = (p: Partial<Task>): Task => ({
  ...emptyDraft({ title: 'Задача' }), id: `t${++n}`, status: 'active', timeZone: 'Europe/Moscow', createdAt: 0, updatedAt: 0, completedAt: null, deletedAt: null, version: 1, ...p,
} as Task)
const fmt = (ms: number) => { const d = new Date(ms); return `${d.getDate()}.${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

describe('расписание напоминаний', () => {
  it('выключено — пусто', () => {
    expect(buildSchedule([task({ date: '2026-12-02', time: '15:00', reminders: [0] })], [], DEFAULT_NOTIFY, NOW)).toEqual([])
  })
  it('несколько напоминаний на задачу, прошедшие не отправляются', () => {
    const t = task({ title: 'Созвон', date: '2026-12-02', time: '11:00', reminders: [0, 15, 120] })
    const r = buildSchedule([t], [], S, NOW)
    expect(r.map((x) => fmt(x.at))).toEqual(['2.12 10:45', '2.12 11:00'])
    expect(r[0]).toMatchObject({ title: 'Созвон', tag: `${t.id}|15`, url: `/?open=${t.id}` })
  })
  it('задача без времени — в 9:00 дня задачи', () => {
    const r = buildSchedule([task({ date: '2026-12-03', reminders: [0, 1440] })], [], S, NOW)
    // «за день» = 2.12 09:00 уже прошло
    expect(r.map((x) => fmt(x.at))).toEqual(['3.12 09:00'])
  })
  it('выполненные, удалённые и приглушённые категории не напоминаются', () => {
    const r = buildSchedule([
      task({ date: '2026-12-02', time: '15:00', reminders: [0], status: 'done' }),
      task({ date: '2026-12-02', time: '15:00', reminders: [0], deletedAt: 1 }),
      task({ date: '2026-12-02', time: '15:00', reminders: [0], categoryId: 'm' }),
    ], [], { ...S, muted: ['m'] }, NOW)
    expect(r).toEqual([])
  })
  it('без текста — нейтральный заголовок', () => {
    const r = buildSchedule([task({ title: 'Секрет', date: '2026-12-02', time: '15:00', reminders: [0] })], [], { ...S, showText: false }, NOW)
    expect(r[0].title).toBe('Напоминание о задаче')
    expect(JSON.stringify(r)).not.toContain('Секрет')
  })
  it('повторяющаяся задача: по напоминанию на каждое повторение, выполненное пропускается, теги разные', () => {
    const t = task({ title: 'Зарядка', date: '2026-12-01', time: '08:00', reminders: [0], repeat: { freq: 'day', interval: 1, weekdays: [], end: { type: 'never' } } })
    const occ: Occurrence = { key: `${t.id}|2026-12-03`, taskId: t.id, originalDate: '2026-12-03', status: 'done', date: null, time: null, title: null, note: null, completedAt: 1, updatedAt: 1 }
    const r = buildSchedule([t], [occ], S, NOW)
    expect(r[0].tag).toBe(`${t.id}|2026-12-04|0`)
    expect(r).toHaveLength(12) // 4..15 декабря: 3-е выполнено, 2-е уже прошло
    expect(new Set(r.map((x) => x.tag)).size).toBe(r.length)
    expect(r[0].url).toBe(`/?open=${t.id}&orig=2026-12-04`)
  })
  it('просрочка через час после времени задачи', () => {
    const r = buildSchedule([task({ title: 'Отчёт', date: '2026-12-02', time: '12:00' })], [], { ...S, overdue: true }, NOW)
    expect(r.map((x) => `${fmt(x.at)} ${x.title}`)).toEqual(['2.12 13:00 Просрочено: Отчёт'])
  })
  it('утренняя сводка только в дни с задачами', () => {
    const r = buildSchedule([task({ date: '2026-12-03' }), task({ date: '2026-12-03' })], [], { ...S, summary: '08:00' }, NOW)
    expect(r.map((x) => `${fmt(x.at)} ${x.body}`)).toEqual(['3.12 08:00 2 задачи на сегодня'])
  })
  it('напомнить позже', () => {
    const t = task({ title: 'Позвонить', date: '2026-12-02' })
    const at = NOW.getTime() + 15 * 60_000
    const r = buildSchedule([t], [], S, NOW, [{ id: t.id, orig: null, at }])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ at, title: 'Позвонить', body: 'Вы просили напомнить позже' })
  })
  it('не дальше 14 дней и не больше 300', () => {
    const t = task({ date: '2026-12-02', time: '12:00', reminders: [0, 15, 30, 60], repeat: { freq: 'day', interval: 1, weekdays: [], end: { type: 'never' } } })
    const r = buildSchedule([t], [], S, NOW)
    expect(r.every((x) => x.at < localMs('2026-12-16', '00:00'))).toBe(true)
    expect(r.length).toBeLessThanOrEqual(300)
  })
})

describe('тихие часы', () => {
  const q = { from: '23:00', to: '07:30' }
  it('через полночь: ночью переносится на утро', () => {
    expect(fmt(applyQuiet(localMs('2026-12-02', '23:30'), q))).toBe('3.12 07:30')
    expect(fmt(applyQuiet(localMs('2026-12-03', '02:00'), q))).toBe('3.12 07:30')
    expect(fmt(applyQuiet(localMs('2026-12-03', '08:00'), q))).toBe('3.12 08:00')
  })
  it('днём: окно внутри одного дня', () => {
    expect(fmt(applyQuiet(localMs('2026-12-03', '13:30'), { from: '13:00', to: '14:00' }))).toBe('3.12 14:00')
  })
  it('оба напоминания из тихих часов переносятся на утро', () => {
    const t = task({ date: '2026-12-02', time: '23:30', reminders: [0, 15] })
    const r = buildSchedule([t], [], { ...S, quiet: q }, NOW)
    expect(r.map((x) => fmt(x.at))).toEqual(['3.12 07:30', '3.12 07:30'])
  })
})

describe('значок', () => {
  it('просроченные и сегодняшние', () => {
    expect(badgeCount([task({ date: '2026-12-01' }), task({ date: '2026-12-02' }), task({ date: '2026-12-03' }), task({ date: '2026-11-01' }), task({ date: '2026-12-02', status: 'done' })], [], NOW)).toBe(3)
  })
})
