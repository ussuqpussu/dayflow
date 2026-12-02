import { addDays, formatRelative, nowTime, toLocalDate } from './dates'
import { expandRange, type Item } from './expand'
import type { LocalDate, Occurrence, Task } from './types'

export interface NotifySettings {
  enabled: boolean
  /** Показывать название задачи в уведомлении (иначе нейтральный текст и на сервер не уходит название). */
  showText: boolean
  /** Уведомление о просрочке через overdueAfterMin минут после времени задачи. */
  overdue: boolean
  overdueAfterMin: number
  /** Утренняя сводка «на сегодня N задач». null — выключена. */
  summary: string | null
  /** Тихие часы: напоминания из этого окна переносятся на его конец. */
  quiet: { from: string; to: string } | null
  /** Категории без уведомлений. 'none' — задачи без категории. */
  muted: string[]
}

export const DEFAULT_NOTIFY: NotifySettings = {
  enabled: false,
  showText: true,
  overdue: true,
  overdueAfterMin: 60,
  summary: null,
  quiet: null,
  muted: [],
}

/** «Напомнить позже» для одной задачи (или повторения). */
export interface Snooze {
  id: string
  orig: string | null
  at: number
}

export interface PlannedReminder {
  at: number
  title: string
  body: string
  tag: string
  url: string
  badge: number | null
}

export const SCHEDULE_DAYS = 14
export const MAX_SCHEDULE = 300
/** Время напоминания для задачи без времени. */
const DEFAULT_TIME = '09:00'

/** Момент в местном часовом поясе устройства. Летнее время учитывает Date. */
export function localMs(date: LocalDate, time: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm).getTime()
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/** Если момент попал в тихие часы — переносим на их окончание. Окно может переходить через полночь. */
export function applyQuiet(at: number, quiet: NotifySettings['quiet']): number {
  if (!quiet) return at
  const d = new Date(at)
  const cur = d.getHours() * 60 + d.getMinutes()
  const from = toMin(quiet.from)
  const to = toMin(quiet.to)
  if (from === to) return at
  const overnight = from > to
  const inside = overnight ? cur >= from || cur < to : cur >= from && cur < to
  if (!inside) return at
  const day = toLocalDate(d)
  const endDay = overnight && cur >= from ? addDays(day, 1) : day
  return localMs(endDay, quiet.to)
}

const openUrl = (it: Item) => `/?open=${encodeURIComponent(it.id)}${it.occ ? `&orig=${it.occ.originalDate}` : ''}`

function whenText(it: Item, today: LocalDate): string {
  return `${formatRelative(it.date!, today)}${it.time ? `, ${it.time}` : ''}`
}

/**
 * Расписание напоминаний на ближайшие 14 дней для отправки на сервер.
 * Только будущие моменты, без дублей (тег уникален), не больше 300 штук.
 * Выполненные, пропущенные, удалённые и задачи из выключенных категорий не напоминаются.
 */
export function buildSchedule(tasks: Task[], occs: Occurrence[], s: NotifySettings, now: Date, snoozes: Snooze[] = []): PlannedReminder[] {
  if (!s.enabled) return []
  const today = toLocalDate(now)
  const nowMs = now.getTime()
  const horizon = localMs(addDays(today, SCHEDULE_DAYS), '00:00')
  const items = expandRange(tasks, occs, addDays(today, -1), addDays(today, SCHEDULE_DAYS))
  const active = items.filter((it) => it.status === 'active' && !s.muted.includes(it.categoryId ?? 'none'))
  const out: PlannedReminder[] = []
  const tags = new Set<string>()
  const title = (it: Item) => (s.showText ? it.title : 'Напоминание о задаче')

  // Число на значке к моменту: всё невыполненное с датой не позже этого дня.
  const badgeAt = (ms: number) => {
    const day = toLocalDate(new Date(ms))
    const t = nowTime(new Date(ms))
    return active.filter((it) => it.date! < day || (it.date === day && (!it.time || it.time <= t))).length
  }

  const push = (r: Omit<PlannedReminder, 'at' | 'badge'> & { at: number }) => {
    const at = applyQuiet(r.at, s.quiet)
    if (at <= nowMs || at >= horizon || tags.has(r.tag)) return
    tags.add(r.tag)
    out.push({ ...r, at, badge: badgeAt(at) })
  }

  for (const it of active) {
    const base = localMs(it.date!, it.time ?? DEFAULT_TIME)
    for (const off of it.reminders) {
      push({
        at: base - off * 60_000,
        title: title(it),
        body: off === 0 ? `Сейчас · ${whenText(it, today)}` : `${whenText(it, toLocalDate(new Date(base - off * 60_000)))}`,
        tag: `${it.key}|${off}`,
        url: openUrl(it),
      })
    }
    if (s.overdue && it.time) {
      push({ at: base + s.overdueAfterMin * 60_000, title: s.showText ? `Просрочено: ${it.title}` : 'Задача просрочена', body: 'Отметьте выполнение или перенесите', tag: `${it.key}|late`, url: openUrl(it) })
    }
  }

  for (const z of snoozes) {
    const it = items.find((x) => x.id === z.id && (x.occ?.originalDate ?? null) === z.orig) ?? tasks.find((t) => t.id === z.id)
    if (!it || it.status !== 'active' || it.deletedAt !== null) continue
    push({ at: z.at, title: s.showText ? it.title : 'Напоминание о задаче', body: 'Вы просили напомнить позже', tag: `${z.id}|${z.orig ?? ''}|snooze|${z.at}`, url: `/?open=${encodeURIComponent(z.id)}${z.orig ? `&orig=${z.orig}` : ''}` })
  }

  if (s.summary) {
    for (let i = 0; i < SCHEDULE_DAYS; i++) {
      const day = addDays(today, i)
      const n = active.filter((it) => it.date === day).length
      if (!n) continue
      push({ at: localMs(day, s.summary), title: 'План на день', body: `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'задача' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'задачи' : 'задач'} на сегодня`, tag: `summary|${day}`, url: '/' })
    }
  }

  return out.sort((a, b) => a.at - b.at).slice(0, MAX_SCHEDULE)
}

/** Число для значка на иконке сейчас: просроченные и сегодняшние невыполненные. */
export function badgeCount(tasks: Task[], occs: Occurrence[], now: Date): number {
  const today = toLocalDate(now)
  return expandRange(tasks, occs, addDays(today, -7), today).filter((it) => it.status === 'active').length +
    tasks.filter((t) => t.deletedAt === null && t.status === 'active' && !t.repeat && t.date !== null && t.date < addDays(today, -7)).length
}
