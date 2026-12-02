import type { LocalDate, LocalTime } from './types'

const pad = (n: number) => String(n).padStart(2, '0')

/** Местная дата устройства в виде «YYYY-MM-DD». */
export function toLocalDate(d: Date): LocalDate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function parseLocalDate(s: LocalDate): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Сдвиг даты на n дней по календарю (без перевода через миллисекунды, чтобы летнее время не ломало счёт). */
export function addDays(s: LocalDate, n: number): LocalDate {
  const d = parseLocalDate(s)
  d.setDate(d.getDate() + n)
  return toLocalDate(d)
}

/** Разница в календарных днях: b − a. */
export function diffDays(a: LocalDate, b: LocalDate): number {
  const da = parseLocalDate(a)
  const db = parseLocalDate(b)
  return Math.round((Date.UTC(db.getFullYear(), db.getMonth(), db.getDate()) - Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())) / 86400000)
}

export function isValidLocalDate(s: unknown): s is LocalDate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = parseLocalDate(s)
  return toLocalDate(d) === s
}

export function isValidLocalTime(s: unknown): s is LocalTime {
  if (typeof s !== 'string') return false
  const m = /^(\d{2}):(\d{2})$/.exec(s)
  return !!m && Number(m[1]) < 24 && Number(m[2]) < 60
}

export function nowTime(d: Date): LocalTime {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const MONTHS_SHORT = ['янв.', 'февр.', 'марта', 'апр.', 'мая', 'июня', 'июля', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.']
const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']
const WEEKDAYS_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']

export function weekdayShort(s: LocalDate): string {
  return WEEKDAYS_SHORT[parseLocalDate(s).getDay()]
}

/** «Среда, 2 декабря» */
export function formatLong(s: LocalDate): string {
  const d = parseLocalDate(s)
  const w = WEEKDAYS[d.getDay()]
  return `${w[0].toUpperCase()}${w.slice(1)}, ${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`
}

/** Короткая подпись даты относительно сегодня: «сегодня», «вчера», «Пт, 4 дек.», «5 янв. 2027». */
export function formatRelative(s: LocalDate, today: LocalDate): string {
  const n = diffDays(today, s)
  if (n === 0) return 'сегодня'
  if (n === 1) return 'завтра'
  if (n === -1) return 'вчера'
  if (n === 2) return 'послезавтра'
  const d = parseLocalDate(s)
  const t = parseLocalDate(today)
  const base = `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`
  if (n > 0 && n < 7) return `${WEEKDAYS_SHORT[d.getDay()]}, ${base}`
  return d.getFullYear() === t.getFullYear() ? base : `${base} ${d.getFullYear()}`
}

export function formatDuration(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h && m) return `${h} ч ${m} мин`
  return h ? `${h} ч` : `${m} мин`
}

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/** Русское склонение: plural(5, ['задача','задачи','задач']) → «задач». */
export function plural(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return forms[2]
  if (b > 1 && b < 5) return forms[1]
  if (b === 1) return forms[0]
  return forms[2]
}
