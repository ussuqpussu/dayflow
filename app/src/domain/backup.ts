import { isValidLocalDate, isValidLocalTime } from './dates'
import type { Category, Occurrence, Task, TaskEvent } from './types'

export const BACKUP_APP = 'dayflow'
export const BACKUP_FORMAT = 1

export interface BackupData {
  tasks: Task[]
  categories: Category[]
  occurrences: Occurrence[]
  events: TaskEvent[]
}

export interface BackupFile {
  app: typeof BACKUP_APP
  format: number
  /** Версия схемы базы, из которой сделана копия. */
  schema: number
  exportedAt: string
  counts: { tasks: number; categories: number; occurrences: number; events: number }
  /** SHA-256 от data в виде JSON — защита от повреждения и ручной правки. */
  checksum: string
  data: BackupData
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function buildBackup(data: BackupData, schema: number, now = new Date()): Promise<BackupFile> {
  return {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    schema,
    exportedAt: now.toISOString(),
    counts: { tasks: data.tasks.length, categories: data.categories.length, occurrences: data.occurrences.length, events: data.events.length },
    checksum: await sha256(JSON.stringify(data)),
    data,
  }
}

export interface CheckResult {
  ok: boolean
  /** Ошибки, из-за которых восстанавливать нельзя. */
  errors: string[]
  /** Исправимые замечания (будут исправлены при восстановлении). */
  warnings: string[]
  /** Данные после проверки и исправлений. Есть только при ok. */
  data?: BackupData
  exportedAt?: string
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const nullable = <T>(v: unknown, f: (x: unknown) => x is T): boolean => v === null || f(v)
const MAX_TASKS = 100_000

/** Проверка задачи. Возвращает текст ошибки или null. */
function checkTask(t: unknown): string | null {
  if (!isObj(t)) return 'не объект'
  if (!isStr(t.id) || !t.id) return 'нет id'
  if (!isStr(t.title) || !t.title.trim()) return 'пустое название'
  if (!['active', 'done', 'cancelled'].includes(t.status as string)) return 'неизвестный статус'
  if (!['urgent', 'high', 'normal', 'low'].includes(t.priority as string)) return 'неизвестный приоритет'
  if (!nullable(t.date, isValidLocalDate)) return 'некорректная дата'
  if (!nullable(t.time, isValidLocalTime)) return 'некорректное время'
  if (!nullable(t.startDate, isValidLocalDate) || !nullable(t.deadline, isValidLocalDate)) return 'некорректные сроки'
  if (!nullable(t.durationMin, isNum)) return 'некорректная длительность'
  if (!isNum(t.createdAt) || !isNum(t.updatedAt)) return 'нет дат создания'
  if (!Array.isArray(t.reminders) || !Array.isArray(t.subtasks) || !Array.isArray(t.links)) return 'повреждены списки'
  if (t.repeat !== null && t.repeat !== undefined) {
    const r = t.repeat
    if (!isObj(r) || !['day', 'week', 'month', 'year'].includes(r.freq as string) || !isNum(r.interval) || !Array.isArray(r.weekdays) || !isObj(r.end)) return 'повреждено правило повторения'
    if (!t.date) return 'у повторяющейся задачи нет даты'
  }
  return null
}

function checkOcc(o: unknown): string | null {
  if (!isObj(o)) return 'не объект'
  if (!isStr(o.key) || !isStr(o.taskId) || !isValidLocalDate(o.originalDate)) return 'нет ключа или даты'
  if (o.key !== `${o.taskId}|${o.originalDate}`) return 'ключ не совпадает с задачей и датой'
  if (!['active', 'done', 'skipped'].includes(o.status as string)) return 'неизвестный статус'
  if (!nullable(o.date, isValidLocalDate) || !nullable(o.time, isValidLocalTime)) return 'некорректный перенос'
  return null
}

/**
 * Проверяет файл копии перед восстановлением. Ничего не меняет в базе.
 * Ошибки в отдельных записях не пропускаются молча: при любой ошибке в задаче восстановление запрещено.
 */
export async function checkBackup(raw: unknown): Promise<CheckResult> {
  const errors: string[] = []
  const warnings: string[] = []
  if (!isObj(raw)) return { ok: false, errors: ['Это не файл копии DayFlow'], warnings }
  if (raw.app !== BACKUP_APP) return { ok: false, errors: ['Файл сделан не в DayFlow'], warnings }
  if (!isNum(raw.format) || raw.format > BACKUP_FORMAT) return { ok: false, errors: ['Копия сделана более новой версией приложения. Обновите приложение'], warnings }
  if (!isObj(raw.data)) return { ok: false, errors: ['В файле нет данных'], warnings }
  const d = raw.data
  for (const k of ['tasks', 'categories', 'occurrences', 'events'] as const) {
    if (!Array.isArray(d[k])) errors.push(`Нет раздела «${k}»`)
  }
  if (errors.length) return { ok: false, errors, warnings }
  if (!isStr(raw.checksum) || (await sha256(JSON.stringify(d))) !== raw.checksum) {
    return { ok: false, errors: ['Файл повреждён или изменён вручную: контрольная сумма не совпадает'], warnings }
  }

  const tasks = d.tasks as unknown[]
  if (tasks.length > MAX_TASKS) return { ok: false, errors: ['Слишком много задач в файле'], warnings }
  const ids = new Set<string>()
  tasks.forEach((t, i) => {
    const e = checkTask(t)
    if (e) errors.push(`Задача №${i + 1}: ${e}`)
    else {
      const id = (t as Task).id
      if (ids.has(id)) errors.push(`Задача №${i + 1}: повторяющийся id`)
      ids.add(id)
    }
  })
  const cats = (d.categories as unknown[]).filter((c, i) => {
    const good = isObj(c) && isStr(c.id) && isStr(c.name) && c.name.trim() !== '' && isStr(c.color)
    if (!good) errors.push(`Категория №${i + 1}: повреждена`)
    return good
  }) as Category[]
  const occs = d.occurrences as unknown[]
  const occKeys = new Set<string>()
  occs.forEach((o, i) => {
    const e = checkOcc(o)
    if (e) errors.push(`Повторение №${i + 1}: ${e}`)
    else if (occKeys.has((o as Occurrence).key)) errors.push(`Повторение №${i + 1}: дубль`)
    else occKeys.add((o as Occurrence).key)
  })
  if (errors.length) return { ok: false, errors: errors.slice(0, 20).concat(errors.length > 20 ? [`…и ещё ${errors.length - 20}`] : []), warnings }

  // Исправимое: ссылки на несуществующие категории и повторения удалённых задач.
  const catIds = new Set(cats.map((c) => c.id))
  let lostCat = 0
  const fixedTasks = (tasks as Task[]).map((t) => {
    const repeat = t.repeat ?? null
    if (t.categoryId && !catIds.has(t.categoryId)) {
      lostCat++
      return { ...t, repeat, categoryId: null }
    }
    return { ...t, repeat }
  })
  if (lostCat) warnings.push(`${lostCat} задач ссылаются на несуществующую категорию — будут «Без категории»`)
  const fixedOccs = (occs as Occurrence[]).filter((o) => ids.has(o.taskId))
  if (fixedOccs.length !== occs.length) warnings.push(`${occs.length - fixedOccs.length} записей о повторениях без задачи будут пропущены`)
  const events = (d.events as unknown[]).filter((e): e is TaskEvent => isObj(e) && isStr(e.taskId) && isStr(e.type) && isNum(e.at))
  if (events.length !== (d.events as unknown[]).length) warnings.push('Часть истории повреждена и будет пропущена')

  return {
    ok: true,
    errors,
    warnings,
    exportedAt: isStr(raw.exportedAt) ? raw.exportedAt : undefined,
    data: { tasks: fixedTasks, categories: cats, occurrences: fixedOccs, events: events.map(({ id: _id, ...e }) => e) },
  }
}

const CSV_HEAD = ['Название', 'Статус', 'Дата', 'Время', 'Категория', 'Приоритет', 'Повтор', 'Заметка', 'Подзадачи', 'Ссылки', 'Создана', 'Выполнена', 'В корзине']
const STATUS_RU = { active: 'в работе', done: 'выполнена', cancelled: 'отменена' } as const
const PRIORITY_RU = { urgent: 'срочный', high: 'высокий', normal: 'обычный', low: 'низкий' } as const

/** Экранирование ячейки CSV. Формулы (= + - @) обезвреживаются, чтобы Excel их не выполнял. */
export function csvCell(v: string): string {
  let s = v
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[";\n\r,]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

/** Читаемый архив задач для Excel/Numbers. Разделитель «;», в начале BOM — чтобы Excel понял кириллицу. */
export function toCsv(data: BackupData, describe: (t: Task) => string): string {
  const cat = new Map(data.categories.map((c) => [c.id, c.name]))
  const stamp = (ms: number | null) => (ms ? new Date(ms).toLocaleString('ru-RU') : '')
  const rows = data.tasks.map((t) =>
    [
      t.title,
      STATUS_RU[t.status],
      t.date ?? '',
      t.time ?? '',
      t.categoryId ? cat.get(t.categoryId) ?? '' : '',
      PRIORITY_RU[t.priority],
      t.repeat ? describe(t) : '',
      t.note,
      t.subtasks.map((s) => `${s.done ? '[x]' : '[ ]'} ${s.title}`).join('\n'),
      t.links.join('\n'),
      stamp(t.createdAt),
      stamp(t.completedAt),
      t.deletedAt ? 'да' : '',
    ].map((c) => csvCell(String(c))).join(';'),
  )
  return '﻿' + [CSV_HEAD.join(';'), ...rows].join('\r\n') + '\r\n'
}
