import { describe, expect, it } from 'vitest'
import { addDays, diffDays, formatRelative, isValidLocalDate, isValidLocalTime, plural } from './dates'
import { uuidv7 } from './id'
import { emptyDraft, groupTasks, isOverdue, matchesQuery, normalizeDraft, summarizeDay, validateDraft } from './tasks'
import type { Task } from './types'

const TODAY = '2026-12-02'
const NOW = new Date(2026, 11, 2, 10, 20)

function task(p: Partial<Task>): Task {
  return {
    id: uuidv7(),
    title: 'Задача',
    note: '',
    status: 'active',
    date: null,
    time: null,
    startDate: null,
    durationMin: null,
    deadline: null,
    categoryId: null,
    priority: 'normal',
    reminders: [],
    subtasks: [],
    links: [],
    repeat: null,
    timeZone: 'Europe/Moscow',
    createdAt: 1,
    updatedAt: 1,
    completedAt: null,
    deletedAt: null,
    version: 1,
    ...p,
  }
}

describe('даты', () => {
  it('сдвиг через конец месяца и года', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
  it('переход на летнее время не сбивает счёт дней', () => {
    // В Европе переход 29 марта 2026: сутки короче, но это всё равно один день.
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29')
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30')
    expect(diffDays('2026-03-28', '2026-03-30')).toBe(2)
  })
  it('проверка формата даты и времени', () => {
    expect(isValidLocalDate('2026-02-29')).toBe(false)
    expect(isValidLocalDate('2028-02-29')).toBe(true)
    expect(isValidLocalTime('24:00')).toBe(false)
    expect(isValidLocalTime('23:59')).toBe(true)
    expect(isValidLocalTime('9:00')).toBe(false)
  })
  it('относительные подписи', () => {
    expect(formatRelative(TODAY, TODAY)).toBe('сегодня')
    expect(formatRelative('2026-12-01', TODAY)).toBe('вчера')
    expect(formatRelative('2026-12-04', TODAY)).toBe('послезавтра')
    expect(formatRelative('2026-12-05', TODAY)).toBe('Сб, 5 дек.')
    expect(formatRelative('2027-01-05', TODAY)).toBe('5 янв. 2027')
  })
  it('склонение', () => {
    expect(plural(1, ['задача', 'задачи', 'задач'])).toBe('задача')
    expect(plural(3, ['задача', 'задачи', 'задач'])).toBe('задачи')
    expect(plural(11, ['задача', 'задачи', 'задач'])).toBe('задач')
    expect(plural(22, ['задача', 'задачи', 'задач'])).toBe('задачи')
  })
})

describe('валидация', () => {
  it('пустое название — ошибка', () => {
    expect(validateDraft(emptyDraft({ title: '   ' })).title).toBeTruthy()
  })
  it('крайний срок раньше начала', () => {
    const e = validateDraft(emptyDraft({ title: 'А', startDate: '2026-12-05', deadline: '2026-12-04' }))
    expect(e.deadline).toBe('Крайний срок раньше даты начала')
  })
  it('отрицательная и нулевая длительность запрещены', () => {
    expect(validateDraft(emptyDraft({ title: 'А', durationMin: -5 })).durationMin).toBeTruthy()
    expect(validateDraft(emptyDraft({ title: 'А', durationMin: 0 })).durationMin).toBeTruthy()
    expect(validateDraft(emptyDraft({ title: 'А', durationMin: 120 })).durationMin).toBeUndefined()
  })
  it('некорректное время и время без даты', () => {
    expect(validateDraft(emptyDraft({ title: 'А', date: TODAY, time: '25:00' })).time).toBeTruthy()
    expect(validateDraft(emptyDraft({ title: 'А', time: '10:00' })).time).toBeTruthy()
  })
  it('напоминание без даты и плохая ссылка', () => {
    expect(validateDraft(emptyDraft({ title: 'А', reminders: [15] })).reminders).toBeTruthy()
    expect(validateDraft(emptyDraft({ title: 'А', links: ['javascript:alert(1)'] })).links).toBeTruthy()
  })
  it('нормализация убирает пустое и повторы', () => {
    const d = normalizeDraft(
      emptyDraft({ title: '  Купить  ', date: TODAY, reminders: [15, 0, 15], subtasks: [{ id: 'a', title: ' ', done: false }], links: [' '] }),
    )
    expect(d.title).toBe('Купить')
    expect(d.reminders).toEqual([0, 15])
    expect(d.subtasks).toEqual([])
    expect(d.links).toEqual([])
  })
})

describe('группы Главной', () => {
  it('раскладывает по группам', () => {
    const groups = groupTasks(
      [
        task({ title: 'вчера', date: '2026-12-01' }),
        task({ title: 'сегодня утром прошло', date: TODAY, time: '09:00' }),
        task({ title: 'сегодня позже', date: TODAY, time: '15:00' }),
        task({ title: 'завтра', date: '2026-12-03' }),
        task({ title: 'через неделю', date: '2026-12-09' }),
        task({ title: 'позже', date: '2026-12-20' }),
        task({ title: 'без срока' }),
        task({ title: 'удалена', date: TODAY, deletedAt: 5 }),
        task({ title: 'отменена', date: TODAY, status: 'cancelled' }),
      ],
      TODAY,
      NOW,
    )
    const map = Object.fromEntries(groups.map((g) => [g.key, g.tasks.map((t) => t.title)]))
    expect(map).toEqual({
      overdue: ['вчера', 'сегодня утром прошло'],
      today: ['сегодня позже'],
      tomorrow: ['завтра'],
      week: ['через неделю'],
      later: ['позже'],
      nodate: ['без срока'],
    })
  })
  it('выполненная сегодня видна в «Сегодня» внизу', () => {
    const done = task({ title: 'готово', date: TODAY, time: '08:00', status: 'done', completedAt: NOW.getTime() })
    const groups = groupTasks([done, task({ title: 'дальше', date: TODAY, time: '18:00' })], TODAY, NOW)
    expect(groups[0].tasks.map((t) => t.title)).toEqual(['дальше', 'готово'])
  })
  it('крайний срок важнее даты для просрочки', () => {
    const t = task({ date: '2026-11-30', deadline: '2026-12-05' })
    expect(isOverdue(t, TODAY, '10:20')).toBe(false)
  })
  it('сводка дня', () => {
    const s = summarizeDay(
      [
        task({ date: TODAY, status: 'done', completedAt: 1 }),
        task({ date: TODAY, time: '18:00' }),
        task({ date: '2026-11-30' }),
      ],
      TODAY,
      NOW,
    )
    expect(s).toEqual({ total: 2, done: 1, left: 1, overdue: 1 })
  })
})

describe('поиск', () => {
  it('без учёта регистра и ё/е, по подзадачам и категории', () => {
    const t = task({ title: 'Ёлка', subtasks: [{ id: '1', title: 'Гирлянда', done: false }] })
    expect(matchesQuery(t, 'елка')).toBe(true)
    expect(matchesQuery(t, 'гирл')).toBe(true)
    expect(matchesQuery(t, 'личн', 'Личное')).toBe(true)
    expect(matchesQuery(t, 'работа', 'Личное')).toBe(false)
  })
})

describe('uuid v7', () => {
  it('формат и сортировка по времени', () => {
    const a = uuidv7(1000)
    const b = uuidv7(2000)
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(a < b).toBe(true)
  })
})

import { reminderLabel } from './types'
describe('подписи напоминаний', () => {
  it('готовые и свои сроки', () => {
    expect(reminderLabel(0)).toBe('В момент задачи')
    expect(reminderLabel(15)).toBe('За 15 мин')
    expect(reminderLabel(45)).toBe('За 45 мин')
    expect(reminderLabel(150)).toBe('За 2 ч 30 мин')
    expect(reminderLabel(120)).toBe('За 2 ч')
    expect(reminderLabel(5 * 1440)).toBe('За 5 дн.')
    expect(reminderLabel(14 * 1440)).toBe('За 2 нед.')
  })
  it('свой срок дальше 30 дней не сохраняется', () => {
    expect(validateDraft(emptyDraft({ title: 'А', date: '2026-12-10', reminders: [31 * 1440] })).reminders).toBeTruthy()
    expect(validateDraft(emptyDraft({ title: 'А', date: '2026-12-10', reminders: [45] })).reminders).toBeUndefined()
  })
})
