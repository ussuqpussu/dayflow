import { addDays, isValidLocalDate, parseLocalDate, toLocalDate } from './dates'
import type { RepeatRule } from './recurrence'
import type { LocalDate } from './types'

/**
 * Локальный разбор русской фразы: «Завтра в 15:00 позвонить Борису», «Каждый понедельник в 10 проверять задачи».
 * Без сети и без AI. Ничего не сохраняет — только предлагает поля для подтверждения.
 */
export interface Parsed {
  title: string
  date: LocalDate | null
  time: string | null
  repeat: RepeatRule | null
  /** Найденные куски текста (для подсветки). */
  spans: [number, number][]
  /** Неоднозначности: пользователь должен выбрать вариант. */
  choices: Choice[]
}

export interface Choice {
  kind: 'time' | 'date'
  question: string
  options: { label: string; value: string }[]
}

const NUM: Record<string, number> = {
  один: 1, одну: 1, одна: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10,
  одиннадцать: 11, двенадцать: 12, пару: 2, несколько: 3,
}
const MONTHS: Record<string, number> = {
  январ: 0, феврал: 1, март: 2, апрел: 3, ма: 4, июн: 5, июл: 6, август: 7, сентябр: 8, октябр: 9, ноябр: 10, декабр: 11,
}
// Дни недели: 0 = пн … 6 = вс. Формы: «понедельник», «в понедельник», «по понедельникам», «пн».
const WEEKDAYS: [RegExp, number][] = [
  [/понедельни\p{L}*|пн/u, 0],
  [/вторни\p{L}*|вт/u, 1],
  [/сред\p{L}*|ср/u, 2],
  [/четверг\p{L}*|чт/u, 3],
  [/пятниц\p{L}*|пт/u, 4],
  [/суббот\p{L}*|сб/u, 5],
  [/воскресень\p{L}*|вс/u, 6],
]
const WD = '(понедельни\\p{L}*|вторни\\p{L}*|сред\\p{L}*|четверг\\p{L}*|пятниц\\p{L}*|суббот\\p{L}*|воскресень\\p{L}*|пн|вт|ср|чт|пт|сб|вс)'
const NUMW = '(\\d{1,3}|один|одну|одна|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|одиннадцать|двенадцать|пару|несколько)'
const B = '(?<![\\p{L}\\d])' // начало слова
const E = '(?![\\p{L}\\d])' // конец слова

const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : NUM[s] ?? NaN)
const wdIndex = (s: string) => WEEKDAYS.find(([re]) => new RegExp(`^(${re.source})$`, 'u').test(s))?.[1] ?? -1
const mondayIdx = (d: LocalDate) => (parseLocalDate(d).getDay() + 6) % 7
const pad = (n: number) => String(n).padStart(2, '0')

export function parsePhrase(input: string, today: LocalDate): Parsed {
  const text = input
  const low = input.toLocaleLowerCase('ru').replaceAll('ё', 'е')
  const spans: [number, number][] = []
  const choices: Choice[] = []
  let date: LocalDate | null = null
  let time: string | null = null
  let repeat: RepeatRule | null = null

  /** Ищет шаблон в ещё не занятой части строки. */
  const take = (re: RegExp): RegExpExecArray | null => {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')
    let m: RegExpExecArray | null
    while ((m = g.exec(low))) {
      const s = m.index
      const e = s + m[0].length
      if (!spans.some(([a, b]) => s < b && a < e)) {
        spans.push([s, e])
        return m
      }
      if (m[0].length === 0) g.lastIndex++
    }
    return null
  }

  // ===== Повторение =====
  let m: RegExpExecArray | null
  if ((m = take(new RegExp(`${B}(каждый|каждую|каждое|по)\\s+${WD}(?:\\s*(?:,|и)\\s*${WD})*${E}`, 'u')))) {
    const days = [...m[0].matchAll(new RegExp(WD, 'gu'))].map((x) => wdIndex(x[1])).filter((x) => x >= 0)
    if (days.length) repeat = { freq: 'week', interval: 1, weekdays: [...new Set(days)].sort((a, b) => a - b), end: { type: 'never' } }
  } else if ((m = take(new RegExp(`${B}(?:каждые|каждый|каждую)\\s+${NUMW}\\s+(дн\\p{L}*|день|недел\\p{L}*|месяц\\p{L}*|год\\p{L}*|лет)${E}`, 'u')))) {
    const n = num(m[1])
    const u = m[2]
    const freq = u.startsWith('д') ? 'day' : u.startsWith('н') ? 'week' : u.startsWith('м') ? 'month' : 'year'
    if (n > 0) repeat = { freq, interval: n, weekdays: [], end: { type: 'never' } }
  } else if ((m = take(new RegExp(`${B}(каждый день|ежедневно|каждую неделю|еженедельно|каждый месяц|ежемесячно|каждый год|ежегодно|раз в неделю|раз в месяц|раз в год)${E}`, 'u')))) {
    const s = m[1]
    const freq = /день|ежедн/.test(s) ? 'day' : /недел/.test(s) ? 'week' : /месяц|ежемес/.test(s) ? 'month' : 'year'
    repeat = { freq, interval: 1, weekdays: [], end: { type: 'never' } }
  } else if ((m = take(new RegExp(`${B}кажд\\p{L}*\\s+(\\d{1,2})(?:-?(?:е|го))?\\s+числ\\p{L}*${E}`, 'u')))) {
    const d = Number(m[1])
    if (d >= 1 && d <= 31) {
      repeat = { freq: 'month', interval: 1, weekdays: [], end: { type: 'never' } }
      // Первое повторение — ближайшее такое число.
      const t = parseLocalDate(today)
      let cand = new Date(t.getFullYear(), t.getMonth(), Math.min(d, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()))
      if (toLocalDate(cand) < today) cand = new Date(t.getFullYear(), t.getMonth() + 1, Math.min(d, new Date(t.getFullYear(), t.getMonth() + 2, 0).getDate()))
      date = toLocalDate(cand)
    }
  }

  // ===== Дата =====
  if (!date) {
    if ((m = take(new RegExp(`${B}(сегодня|завтра|послезавтра)${E}`, 'u')))) {
      date = addDays(today, m[1] === 'сегодня' ? 0 : m[1] === 'завтра' ? 1 : 2)
    } else if ((m = take(new RegExp(`${B}через\\s+(?:${NUMW}\\s+)?(дн\\p{L}*|день|недел\\p{L}*|месяц\\p{L}*|год\\p{L}*|лет)${E}`, 'u')))) {
      const n = m[1] ? num(m[1]) : 1
      const u = m[2]
      if (n > 0) {
        if (u.startsWith('д')) date = addDays(today, n)
        else if (u.startsWith('н')) date = addDays(today, n * 7)
        else {
          const t = parseLocalDate(today)
          const months = u.startsWith('м') ? n : n * 12
          const target = new Date(t.getFullYear(), t.getMonth() + months, 1)
          target.setDate(Math.min(t.getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()))
          date = toLocalDate(target)
        }
      }
    } else if ((m = take(new RegExp(`${B}(\\d{1,2})[./](\\d{1,2})(?:[./](\\d{2,4}))?${E}(?!\\s*(?:км|кг|м|мм|см|л|мл|г|руб|р|₽|%|мин|ч|раз|шт|\\$|€))`, 'u')))) {
      date = buildDate(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : null, today)
    } else if ((m = take(new RegExp(`${B}(\\d{1,2})(?:-?(?:го|е))?\\s+(январ\\p{L}*|феврал\\p{L}*|март\\p{L}*|апрел\\p{L}*|ма[яй]|июн\\p{L}*|июл\\p{L}*|август\\p{L}*|сентябр\\p{L}*|октябр\\p{L}*|ноябр\\p{L}*|декабр\\p{L}*)(?:\\s+(\\d{4}))?${E}`, 'u')))) {
      const key = Object.keys(MONTHS).find((k) => m![2].startsWith(k))!
      date = buildDate(Number(m[1]), MONTHS[key], m[3] ? Number(m[3]) : null, today)
    } else if ((m = take(new RegExp(`${B}(?:(?:в|во|до|к)\\s+(?:(следующ\\p{L}*|эт\\p{L}*)\\s+)?|(следующ\\p{L}*)\\s+)${WD}${E}`, 'u')))) {
      // День недели — только с предлогом («в среду») или «следующий»: «купить среду» не дата.
      const next = m[1] ?? m[2]
      const wd = wdIndex(m[3])
      if (wd >= 0) {
        if (repeat?.freq === 'week' && !repeat.weekdays.length) {
          // «Каждую неделю в пятницу» — день недели относится к повтору.
          repeat = { ...repeat, weekdays: [wd] }
        }
        let diff = (wd - mondayIdx(today) + 7) % 7
        if (next?.startsWith('следующ') && diff === 0) diff = 7
        if (diff === 0 && !next) {
          choices.push({
            kind: 'date',
            question: `«${m[0].trim()}» — сегодня или через неделю?`,
            options: [
              { label: 'Сегодня', value: today },
              { label: 'Через неделю', value: addDays(today, 7) },
            ],
          })
        }
        date = addDays(today, diff)
      }
    }
  }

  // ===== Время =====
  if ((m = take(new RegExp(`${B}(?:в|к|на)?\\s*(\\d{1,2})[:.](\\d{2})${E}(?:\\s*(утра|дня|вечера|ночи))?`, 'u')))) {
    time = buildTime(Number(m[1]), Number(m[2]), m[3])
  } else if ((m = take(new RegExp(`${B}(?:в|к)\\s+(\\d{1,2}|${NUMW.slice(1, -1)})(?:\\s+час\\p{L}*)?(?:\\s+(утра|дня|вечера|ночи))?${E}`, 'u')))) {
    const h = num(m[1])
    if (h >= 0 && h <= 24) {
      if (m[2]) time = buildTime(h, 0, m[2])
      else if (h >= 13 || h === 0 || h === 12 || h >= 8 && h <= 11) time = `${pad(h % 24)}:00`
      else {
        // «в 3» — это 03:00 или 15:00? Сами не решаем.
        choices.push({
          kind: 'time',
          question: `«${m[0].trim()}» — утром или днём?`,
          options: [
            { label: `${pad(h)}:00`, value: `${pad(h)}:00` },
            { label: `${pad(h + 12)}:00`, value: `${pad(h + 12)}:00` },
          ],
        })
        time = `${pad(h + 12)}:00`
      }
    } else spans.pop()
  } else if ((m = take(new RegExp(`${B}(утром|днем|вечером|в полдень|в полночь)${E}`, 'u')))) {
    time = { утром: '09:00', днем: '13:00', вечером: '19:00', 'в полдень': '12:00', 'в полночь': '00:00' }[m[1]] ?? null
  }

  // Повтор без даты — начинаем с сегодня (или ближайшего дня недели).
  if (repeat && !date) {
    if (repeat.freq === 'week' && repeat.weekdays.length) {
      const cur = mondayIdx(today)
      const diffs = repeat.weekdays.map((w) => (w - cur + 7) % 7)
      date = addDays(today, Math.min(...diffs))
    } else date = today
  }

  // Название: текст без найденных кусков и служебных предлогов на стыках.
  const sorted = [...spans].sort((a, b) => a[0] - b[0])
  let title = ''
  let pos = 0
  for (const [s, e] of sorted) {
    title += text.slice(pos, s) + ' '
    pos = e
  }
  title += text.slice(pos)
  title = title
    .replace(/\s+/g, ' ')
    .replace(/(^|\s)(в|во|на|к|до|по)(?=\s*$)/giu, '')
    .replace(/^[\s,.;:—-]+|[\s,.;:—-]+$/g, '')
    .trim()
  if (title) title = title[0].toLocaleUpperCase('ru') + title.slice(1)

  return { title, date, time, repeat, spans: sorted, choices }
}

function buildDate(d: number, month: number, year: number | null, today: LocalDate): LocalDate | null {
  const t = parseLocalDate(today)
  let y = year ?? t.getFullYear()
  let s = `${y}-${pad(month + 1)}-${pad(d)}`
  if (!isValidLocalDate(s)) return null
  // Без года прошедшая дата значит следующий год.
  if (!year && s < today) {
    y += 1
    s = `${y}-${pad(month + 1)}-${pad(d)}`
    if (!isValidLocalDate(s)) return null
  }
  return s
}

function buildTime(h: number, min: number, part: string | undefined): string | null {
  let hh = h
  if (part === 'дня' || part === 'вечера') hh = h < 12 ? h + 12 : h
  else if (part === 'ночи') hh = h === 12 ? 0 : h
  else if (part === 'утра') hh = h === 12 ? 0 : h
  if (hh > 23 || min > 59) return null
  return `${pad(hh)}:${pad(min)}`
}

/** Есть ли в фразе что-то распознанное. */
export function hasParsed(p: Parsed): boolean {
  return p.spans.length > 0
}
