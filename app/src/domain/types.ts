import type { RepeatRule } from './recurrence'

/** Дата без времени в местном часовом поясе: «2026-12-02». */
export type LocalDate = string
/** Время в местном часовом поясе: «15:30». */
export type LocalTime = string

export type Priority = 'urgent' | 'high' | 'normal' | 'low'
export type TaskStatus = 'active' | 'done' | 'cancelled'

export interface Subtask {
  id: string
  title: string
  done: boolean
}

export interface Task {
  id: string
  title: string
  note: string
  status: TaskStatus
  /** Запланированная дата. null — задача без срока. */
  date: LocalDate | null
  /** Время выполнения. Без даты не используется. */
  time: LocalTime | null
  startDate: LocalDate | null
  /** Планируемая длительность в минутах. */
  durationMin: number | null
  deadline: LocalDate | null
  categoryId: string | null
  priority: Priority
  /** Напоминания: за сколько минут до времени задачи (0 — в момент). */
  reminders: number[]
  subtasks: Subtask[]
  links: string[]
  /** Правило повторения. null — обычная задача. Дата задачи — первое повторение. */
  repeat: RepeatRule | null
  /** Часовой пояс, в котором задача создана. */
  timeZone: string
  createdAt: number
  updatedAt: number
  completedAt: number | null
  /** Мягкое удаление: задача в корзине. */
  deletedAt: number | null
  version: number
}

export interface Category {
  id: string
  name: string
  color: string
  order: number
  /** Стандартная категория из набора по умолчанию. */
  builtIn: boolean
  /** Время последнего изменения — для слияния при синхронизации. */
  updatedAt?: number
}

/**
 * Исключение для одного повторения серии: выполнено, пропущено или перенесено/изменено.
 * Ключ «id задачи|исходная дата» уникален, поэтому одно повторение не может появиться дважды.
 */
export interface Occurrence {
  key: string
  taskId: string
  /** Дата повторения по правилу. */
  originalDate: LocalDate
  status: 'active' | 'done' | 'skipped'
  /** Перенос этого повторения. null — по правилу. */
  date: LocalDate | null
  time: LocalTime | null
  /** Правки только этого повторения. */
  title: string | null
  note: string | null
  completedAt: number | null
  updatedAt: number
}

export const occKey = (taskId: string, originalDate: LocalDate) => `${taskId}|${originalDate}`

export type TaskEventType =
  | 'created'
  | 'updated'
  | 'completed'
  | 'reopened'
  | 'rescheduled'
  | 'cancelled'
  | 'deleted'
  | 'restored'
  | 'skipped'

export interface TaskEvent {
  id?: number
  taskId: string
  type: TaskEventType
  at: number
  /** Для переноса: прежняя и новая дата. */
  from?: string | null
  to?: string | null
  /** Для повторяющихся задач: к какому повторению относится событие. */
  occurrence?: LocalDate
}

export const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'urgent', label: 'Срочный' },
  { value: 'high', label: 'Высокий' },
  { value: 'normal', label: 'Обычный' },
  { value: 'low', label: 'Низкий' },
]

export const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 }

/** Самое раннее напоминание — за 30 дней. */
export const MAX_REMINDER_MIN = 30 * 24 * 60

/** Подпись любого срока напоминания: «За 45 мин», «За 2 ч 30 мин», «За 5 дн.». */
export function reminderLabel(min: number): string {
  const preset = REMINDER_OPTIONS.find((o) => o.value === min)
  if (preset) return preset.label
  if (min <= 0) return 'В момент задачи'
  if (min % 1440 === 0) {
    const d = min / 1440
    return d % 7 === 0 ? `За ${d / 7} нед.` : `За ${d} дн.`
  }
  const h = Math.floor(min / 60)
  const m = min % 60
  if (!h) return `За ${m} мин`
  return m ? `За ${h} ч ${m} мин` : `За ${h} ч`
}

export const REMINDER_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'В момент задачи' },
  { value: 15, label: 'За 15 мин' },
  { value: 30, label: 'За 30 мин' },
  { value: 60, label: 'За 1 час' },
  { value: 180, label: 'За 3 часа' },
  { value: 1440, label: 'За 1 день' },
  { value: 2880, label: 'За 2 дня' },
  { value: 4320, label: 'За 3 дня' },
  { value: 10080, label: 'За неделю' },
]

/** Цвета категорий: ключи CSS-переменных, чтобы цвет менялся вместе с темой. */

export const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { name: 'Работа', color: 'c2', order: 0, builtIn: true },
  { name: 'Проекты', color: 'c5', order: 1, builtIn: true },
  { name: 'Учёба', color: 'c7', order: 2, builtIn: true },
  { name: 'Личное', color: 'c3', order: 3, builtIn: true },
  { name: 'Финансы', color: 'c4', order: 4, builtIn: true },
  { name: 'Покупки', color: 'c1', order: 5, builtIn: true },
  { name: 'Встречи', color: 'c6', order: 6, builtIn: true },
  { name: 'Другое', color: 'gray', order: 7, builtIn: true },
]
