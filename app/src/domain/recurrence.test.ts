import { describe, expect, it } from 'vitest'
import { addDays } from './dates'
import { describeRule, endBefore, nextOccurrence, occurrencesBetween, previousOccurrence, validateRule, type RepeatRule } from './recurrence'

const rule = (p: Partial<RepeatRule>): RepeatRule => ({ freq: 'day', interval: 1, weekdays: [], end: { type: 'never' }, ...p })

describe('повторения', () => {
  it('каждый день', () => {
    expect(occurrencesBetween('2026-12-01', rule({}), '2026-12-01', '2026-12-04')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'])
  })
  it('каждые 3 дня, диапазон позже якоря', () => {
    expect(occurrencesBetween('2026-12-01', rule({ interval: 3 }), '2026-12-05', '2026-12-12')).toEqual(['2026-12-07', '2026-12-10'])
  })
  it('по пн и чт, раз в 2 недели', () => {
    // 2026-12-07 — понедельник
    const r = rule({ freq: 'week', interval: 2, weekdays: [0, 3] })
    expect(occurrencesBetween('2026-12-07', r, '2026-12-01', '2026-12-31')).toEqual(['2026-12-07', '2026-12-10', '2026-12-21', '2026-12-24'])
  })
  it('неделя без выбранных дней — день недели якоря', () => {
    expect(occurrencesBetween('2026-12-02', rule({ freq: 'week' }), '2026-12-01', '2026-12-20')).toEqual(['2026-12-02', '2026-12-09', '2026-12-16'])
  })
  it('31-е число: в коротком месяце — последний день', () => {
    const r = rule({ freq: 'month' })
    expect(occurrencesBetween('2026-01-31', r, '2026-01-01', '2026-05-31')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'])
  })
  it('29 февраля каждый год', () => {
    expect(occurrencesBetween('2028-02-29', rule({ freq: 'year' }), '2028-01-01', '2033-01-01')).toEqual(['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'])
  })
  it('окончание по дате и по количеству', () => {
    expect(occurrencesBetween('2026-12-01', rule({ end: { type: 'until', date: '2026-12-03' } }), '2026-11-01', '2027-01-01')).toHaveLength(3)
    expect(occurrencesBetween('2026-12-01', rule({ interval: 2, end: { type: 'count', count: 3 } }), '2026-11-01', '2027-01-01')).toEqual(['2026-12-01', '2026-12-03', '2026-12-05'])
  })
  it('количество учитывается и когда диапазон начинается позже якоря', () => {
    const cases: RepeatRule[] = [
      rule({ interval: 2, end: { type: 'count', count: 10 } }),
      rule({ freq: 'week', weekdays: [1, 4, 6], end: { type: 'count', count: 10 } }),
      rule({ freq: 'week', interval: 3, end: { type: 'count', count: 7 } }),
      rule({ freq: 'month', end: { type: 'count', count: 5 } }),
      rule({ freq: 'year', interval: 2, end: { type: 'count', count: 3 } }),
    ]
    for (const r of cases) {
      const all = occurrencesBetween('2026-12-03', r, '2026-12-03', '2040-01-01')
      for (let skip = 0; skip < 400; skip += 13) {
        const from = addDays('2026-12-03', skip)
        expect(occurrencesBetween('2026-12-03', r, from, '2040-01-01')).toEqual(all.filter((d) => d >= from))
      }
    }
  })
  it('совпадает с полным перебором для любых окон', () => {
    const rules = [rule({ interval: 5 }), rule({ freq: 'week', interval: 2, weekdays: [0, 2, 6] }), rule({ freq: 'month', interval: 3 }), rule({ freq: 'year' })]
    for (const r of rules) {
      const all = occurrencesBetween('2026-01-31', r, '2026-01-31', '2032-12-31')
      for (let i = 0; i < 2000; i += 37) {
        const from = addDays('2026-01-01', i)
        const to = addDays(from, 45)
        expect(occurrencesBetween('2026-01-31', r, from, to)).toEqual(all.filter((d) => d >= from && d <= to))
      }
    }
  })
  it('переход на летнее время не сдвигает даты', () => {
    expect(occurrencesBetween('2026-03-27', rule({}), '2026-03-27', '2026-03-31')).toEqual(['2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31'])
  })
  it('следующее и предыдущее', () => {
    const r = rule({ freq: 'week', weekdays: [0] })
    expect(nextOccurrence('2026-12-07', r, '2026-12-08')).toBe('2026-12-14')
    expect(previousOccurrence('2026-12-07', r, '2026-12-14')).toBe('2026-12-07')
    expect(nextOccurrence('2026-12-07', { ...r, end: { type: 'count', count: 1 } }, '2026-12-08')).toBeNull()
    expect(nextOccurrence('2026-01-01', rule({ freq: 'year', interval: 5 }), '2026-01-02')).toBe('2031-01-01')
  })
  it('обрезка серии перед датой', () => {
    const r = endBefore(rule({}), '2026-12-01', '2026-12-05')
    expect(occurrencesBetween('2026-12-01', r, '2026-12-01', '2026-12-31')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'])
  })
  it('проверка правила', () => {
    expect(validateRule(rule({ interval: 0 }), '2026-12-01')).toBeTruthy()
    expect(validateRule(rule({ end: { type: 'until', date: '2026-11-01' } }), '2026-12-01')).toBeTruthy()
    expect(validateRule(rule({}), null)).toBeTruthy()
    expect(validateRule(rule({}), '2026-12-01')).toBeNull()
  })
  it('описание', () => {
    expect(describeRule(rule({}), '2026-12-01')).toBe('Каждый день')
    expect(describeRule(rule({ interval: 2 }), null)).toBe('Каждые 2 дня')
    expect(describeRule(rule({ interval: 5 }), null)).toBe('Каждые 5 дней')
    expect(describeRule(rule({ freq: 'week', weekdays: [3, 0] }), null)).toBe('Каждую неделю, пн, чт')
    expect(describeRule(rule({ freq: 'month', end: { type: 'count', count: 10 } }), null)).toBe('Каждый месяц, 10 раз')
  })
})
