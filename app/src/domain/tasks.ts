import { diffDays, isValidLocalDate, isValidLocalTime, nowTime } from './dates'
import { validateRule, type RepeatRule } from './recurrence'
import { MAX_REMINDER_MIN, PRIORITY_RANK, type LocalDate, type Priority, type Subtask, type Task } from './types'

/** Поля, которые пользователь заполняет в форме. */
export interface TaskDraft {
  title: string
  note: string
  date: LocalDate | null
  time: string | null
  startDate: LocalDate | null
  durationMin: number | null
  deadline: LocalDate | null
  categoryId: string | null
  priority: Priority
  reminders: number[]
  subtasks: Subtask[]
  links: string[]
  repeat: RepeatRule | null
}

export function emptyDraft(partial: Partial<TaskDraft> = {}): TaskDraft {
  return {
    title: '',
    note: '',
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
    ...partial,
  }
}

export function draftFromTask(t: Task): TaskDraft {
  const { title, note, date, time, startDate, durationMin, deadline, categoryId, priority, reminders, subtasks, links } = t
  return {
    title, note, date, time, startDate, durationMin, deadline, categoryId, priority,
    reminders: [...(reminders ?? [])],
    subtasks: (subtasks ?? []).map((s) => ({ ...s })),
    links: [...(links ?? [])],
    repeat: t.repeat ? { ...t.repeat, weekdays: [...t.repeat.weekdays], end: { ...t.repeat.end } } : null,
  }
}

export type DraftField = 'title' | 'date' | 'time' | 'repeat' | 'startDate' | 'durationMin' | 'deadline' | 'reminders' | 'links'
export type DraftErrors = Partial<Record<DraftField, string>>

const MAX_DURATION = 30 * 24 * 60

/** Проверка формы. Пустой объект — ошибок нет. Порядок ключей совпадает с порядком полей в форме. */
export function validateDraft(d: TaskDraft): DraftErrors {
  const e: DraftErrors = {}
  const title = d.title.trim()
  if (!title) e.title = 'Введите название'
  else if (title.length > 300) e.title = 'Название длиннее 300 символов'
  if (d.date !== null && !isValidLocalDate(d.date)) e.date = 'Некорректная дата'
  if (d.time !== null) {
    if (!isValidLocalTime(d.time)) e.time = 'Некорректное время'
    else if (d.date === null) e.time = 'Чтобы указать время, выберите дату'
  }
  if (d.startDate !== null && !isValidLocalDate(d.startDate)) e.startDate = 'Некорректная дата начала'
  if (d.durationMin !== null) {
    if (!Number.isInteger(d.durationMin) || d.durationMin <= 0) e.durationMin = 'Длительность должна быть больше нуля'
    else if (d.durationMin > MAX_DURATION) e.durationMin = 'Длительность не больше 30 дней'
  }
  if (d.deadline !== null) {
    if (!isValidLocalDate(d.deadline)) e.deadline = 'Некорректный крайний срок'
    else if (d.startDate && isValidLocalDate(d.startDate) && d.deadline < d.startDate) e.deadline = 'Крайний срок раньше даты начала'
  }
  if (d.repeat) {
    const re = validateRule(d.repeat, d.date)
    if (re) e.repeat = re
  }
  if (d.reminders.some((r) => !Number.isInteger(r) || r < 0 || r > MAX_REMINDER_MIN)) e.reminders = 'Напоминание — не раньше чем за 30 дней'
  else if (d.reminders.length && d.date === null) e.reminders = 'Для напоминания нужна дата'
  if (d.links.some((l) => !isHttpUrl(l))) e.links = 'Ссылка должна начинаться с http:// или https://'
  return e
}

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

/** Очищает форму перед сохранением: обрезает пробелы, убирает пустые подзадачи и повторы напоминаний. */
export function normalizeDraft(d: TaskDraft): TaskDraft {
  return {
    ...d,
    title: d.title.trim(),
    note: d.note.trim(),
    time: d.date === null ? null : d.time,
    reminders: d.date === null ? [] : [...new Set(d.reminders)].sort((a, b) => a - b),
    subtasks: d.subtasks.map((s) => ({ ...s, title: s.title.trim() })).filter((s) => s.title),
    links: d.links.map((l) => l.trim()).filter(Boolean),
  }
}

export function isOverdue(t: Task, today: LocalDate, now: string): boolean {
  if (t.status !== 'active' || t.deletedAt !== null) return false
  const due = t.deadline ?? t.date
  if (!due) return false
  if (due < today) return true
  // Задача на сегодня со временем просрочена, когда время прошло (крайний срок — до конца дня).
  return !t.deadline && due === today && t.time !== null && t.time < now
}

export type GroupKey = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'nodate'

export const GROUP_TITLES: Record<GroupKey, string> = {
  overdue: 'Просроченные',
  today: 'Сегодня',
  tomorrow: 'Завтра',
  week: 'Ближайшие 7 дней',
  later: 'Позже',
  nodate: 'Без срока',
}

export interface TaskGroup {
  key: GroupKey
  title: string
  tasks: Task[]
}

/** Порядок внутри группы: невыполненные выше, затем по дате и времени, затем по приоритету. */
export function compareTasks(a: Task, b: Task): number {
  const doneA = a.status === 'active' ? 0 : 1
  const doneB = b.status === 'active' ? 0 : 1
  if (doneA !== doneB) return doneA - doneB
  const da = a.date ?? '9999-99-99'
  const db = b.date ?? '9999-99-99'
  if (da !== db) return da < db ? -1 : 1
  const ta = a.time ?? '99:99'
  const tb = b.time ?? '99:99'
  if (ta !== tb) return ta < tb ? -1 : 1
  const pr = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
  if (pr) return pr
  return a.createdAt - b.createdAt
}

/**
 * Группы Главной. Выполненные показываются только в «Сегодня» (то, что закрыто сегодня),
 * отменённые и удалённые не показываются.
 */
export function groupTasks(tasks: Task[], today: LocalDate, nowDate: Date): TaskGroup[] {
  const now = nowTime(nowDate)
  const buckets: Record<GroupKey, Task[]> = { overdue: [], today: [], tomorrow: [], week: [], later: [], nodate: [] }
  for (const t of tasks) {
    if (t.deletedAt !== null || t.status === 'cancelled') continue
    if (t.status === 'done') {
      if (t.completedAt && sameLocalDay(t.completedAt, nowDate) && t.date === today) buckets.today.push(t)
      continue
    }
    if (isOverdue(t, today, now)) {
      buckets.overdue.push(t)
      continue
    }
    if (!t.date) {
      buckets.nodate.push(t)
      continue
    }
    const n = diffDays(today, t.date)
    if (n <= 0) buckets.today.push(t)
    else if (n === 1) buckets.tomorrow.push(t)
    else if (n <= 7) buckets.week.push(t)
    else buckets.later.push(t)
  }
  return (Object.keys(buckets) as GroupKey[])
    .map((key) => ({ key, title: GROUP_TITLES[key], tasks: buckets[key].sort(compareTasks) }))
    .filter((g) => g.tasks.length > 0)
}

function sameLocalDay(ms: number, d: Date): boolean {
  const a = new Date(ms)
  return a.getFullYear() === d.getFullYear() && a.getMonth() === d.getMonth() && a.getDate() === d.getDate()
}

export interface DaySummary {
  total: number
  done: number
  left: number
  overdue: number
}

/** Сводка дня: задачи на сегодня (включая выполненные сегодня) и все просроченные. */
export function summarizeDay(tasks: Task[], today: LocalDate, nowDate: Date): DaySummary {
  const now = nowTime(nowDate)
  let total = 0
  let done = 0
  let overdue = 0
  for (const t of tasks) {
    if (t.deletedAt !== null || t.status === 'cancelled') continue
    if (isOverdue(t, today, now)) overdue++
    if (t.date !== today) continue
    total++
    if (t.status === 'done') done++
  }
  return { total, done, left: total - done, overdue }
}

/** Поиск без учёта регистра и «ё/е» по названию, заметке, подзадачам и названию категории. */
export function matchesQuery(t: Task, query: string, categoryName?: string): boolean {
  const q = fold(query.trim())
  if (!q) return true
  const hay = fold([t.title, t.note, categoryName ?? '', ...t.subtasks.map((s) => s.title)].join('\n'))
  return hay.includes(q)
}

function fold(s: string): string {
  return s.toLocaleLowerCase('ru').replaceAll('ё', 'е')
}
