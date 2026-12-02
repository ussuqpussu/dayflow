import { useState } from 'react'
import { addDays, formatDuration, formatRelative, nowTime } from '../domain/dates'
import { isOverdue } from '../domain/tasks'
import { PRIORITIES, REMINDER_OPTIONS, type Category, type Task, type TaskEvent } from '../domain/types'
import { Icon } from './Icon'
import { CatLabel } from './TaskRow'
import { repo, useTaskEvents } from './store'

interface Props {
  task: Task
  cat: Category | undefined
  today: string
  now: Date
  onBack: () => void
  onEdit: () => void
  onDeleted: (t: Task) => void
  notify: (text: string, undo?: () => void) => void
}

const EVENT_LABEL: Record<TaskEvent['type'], string> = {
  created: 'Создана',
  updated: 'Изменена',
  completed: 'Выполнена',
  reopened: 'Возвращена в работу',
  rescheduled: 'Перенесена',
  cancelled: 'Отменена',
  deleted: 'Удалена в корзину',
  restored: 'Восстановлена',
}
const EVENT_COLOR: Partial<Record<TaskEvent['type'], string>> = {
  completed: 'var(--st-done)',
  rescheduled: 'var(--st-wait)',
  cancelled: 'var(--st-late)',
  deleted: 'var(--st-late)',
}

function fmtStamp(ms: number, today: string): string {
  const d = new Date(ms)
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${formatRelative(day, today)}, ${nowTime(d)}`
}

function fmtWhen(s: string | null | undefined, today: string): string {
  if (!s) return 'без срока'
  const [date, time] = s.split(' ')
  return `${formatRelative(date, today)}${time ? `, ${time}` : ''}`
}

type Panel = null | 'snooze' | 'move' | 'more' | 'confirm-delete'

export function TaskDetails({ task: t, cat, today, now, onBack, onEdit, onDeleted, notify }: Props) {
  const events = useTaskEvents(t.id)
  const [panel, setPanel] = useState<Panel>(null)
  const [moveDate, setMoveDate] = useState(t.date ?? today)
  const [moveTime, setMoveTime] = useState(t.time ?? '')
  const late = isOverdue(t, today, nowTime(now))
  const done = t.status === 'done'

  const status =
    t.status === 'done' ? { text: 'Выполнена', c: 'var(--st-done)', tx: 'var(--tx-done)' }
    : t.status === 'cancelled' ? { text: 'Отменена', c: 'var(--label-3)', tx: 'var(--label-2)' }
    : late ? { text: 'Просрочена', c: 'var(--st-late)', tx: 'var(--tx-late)' }
    : { text: t.date ? `Ожидает · ${formatRelative(t.date, today)}` : 'Ожидает · без срока', c: 'var(--st-wait)', tx: 'var(--tx-wait)' }

  async function run(fn: () => Promise<unknown>, text: string, undo?: () => Promise<unknown>) {
    try {
      await fn()
      setPanel(null)
      notify(text, undo ? () => void undo() : undefined)
    } catch (e) {
      notify(e instanceof Error ? `Ошибка: ${e.message}` : 'Ошибка')
    }
  }

  const prev = { date: t.date, time: t.time }
  const snooze = (date: string, time: string | null, label: string) =>
    run(() => repo.reschedule(t.id, date, time), `Отложено: ${label}`, () => repo.reschedule(t.id, prev.date, prev.time))

  const plusHour = () => {
    const d = new Date(now.getTime() + 3600_000)
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return snooze(day, nowTime(d), 'на час')
  }

  return (
    <div className="screen">
      <div className="row" style={{ margin: '6px 0 6px' }}>
        <button className="back" onClick={onBack}><Icon name="left" />Назад</button>
        <span className="sp" />
        {t.deletedAt === null && <button className="link" style={{ fontSize: 17 }} onClick={onEdit}>Изменить</button>}
      </div>
      <div style={{ padding: '4px 4px 0' }}>
        <span className="status-chip" style={{ background: `color-mix(in srgb, ${status.c} 16%, transparent)`, color: status.tx }}>
          <i style={{ background: status.c }} />{status.text}
        </span>
        <h1 style={{ margin: '10px 0 6px', fontSize: 28, overflowWrap: 'anywhere' }}>{t.title}</h1>
        <div className="meta" style={{ fontSize: 14 }}>
          <CatLabel cat={cat} />
          {!cat && <span>Без категории</span>}
          {t.priority !== 'normal' && <span className={`flag ${t.priority === 'urgent' ? 'urgent' : t.priority === 'high' ? 'high' : ''}`}>{PRIORITIES.find((p) => p.value === t.priority)?.label}</span>}
        </div>
      </div>
      <div className="gap" />

      {t.deletedAt === null && t.status !== 'cancelled' && (
        <div className="acts">
          <button className="act main" onClick={() => run(() => repo.setDone(t.id, !done), done ? 'Возвращена в работу' : 'Выполнено', () => repo.setDone(t.id, done))}>
            <Icon name={done ? 'repeat' : 'check'} />{done ? 'Вернуть' : 'Выполнить'}
          </button>
          <button className="act" onClick={() => setPanel(panel === 'snooze' ? null : 'snooze')} disabled={done}><Icon name="snooze" />Отложить</button>
          <button className="act" onClick={() => setPanel(panel === 'move' ? null : 'move')}><Icon name="move" />Перенести</button>
          <button className="act" onClick={() => setPanel(panel === 'more' ? null : 'more')}><Icon name="dots" />Ещё</button>
        </div>
      )}

      {panel === 'snooze' && (
        <div className="card" style={{ marginTop: 10 }}>
          <div className="chips">
            <button className="pill" onClick={plusHour}>+1 час</button>
            <button className="pill" onClick={() => snooze(today, '19:00', 'на вечер')}>Вечером</button>
            <button className="pill" onClick={() => snooze(addDays(today, 1), t.time, 'на завтра')}>Завтра</button>
            <button className="pill" onClick={() => snooze(addDays(today, 7), t.time, 'на неделю')}>Через неделю</button>
          </div>
        </div>
      )}
      {panel === 'move' && (
        <div className="card" style={{ marginTop: 10 }}>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <input className="fin" type="date" value={moveDate} onChange={(e) => setMoveDate(e.target.value)} aria-label="Новая дата" />
            <input className="fin" type="time" value={moveTime} onChange={(e) => setMoveTime(e.target.value)} aria-label="Новое время" />
            <span className="sp" />
            <button className="btn" disabled={!moveDate}
              onClick={() => run(() => repo.reschedule(t.id, moveDate, moveTime || null), 'Задача перенесена', () => repo.reschedule(t.id, prev.date, prev.time))}>
              Перенести
            </button>
          </div>
        </div>
      )}
      {panel === 'more' && (
        <div className="menu" style={{ marginTop: 10 }}>
          <button className="mi press" onClick={onEdit}><Icon name="edit" style={{ width: 22, height: 22, color: 'var(--accent)' }} />Редактировать</button>
          <button className="mi press" onClick={() => run(() => repo.duplicateTask(t.id), 'Создана копия')}><Icon name="copy" style={{ width: 22, height: 22, color: 'var(--accent)' }} />Дублировать</button>
          <button className="mi press" onClick={() => run(() => repo.cancelTask(t.id), 'Задача отменена', () => repo.setDone(t.id, false))}><Icon name="x" style={{ width: 22, height: 22, color: 'var(--accent)' }} />Отменить задачу</button>
          <button className="mi press red" onClick={() => setPanel('confirm-delete')}><Icon name="trash" style={{ width: 22, height: 22 }} />Удалить</button>
        </div>
      )}
      {t.status === 'cancelled' && t.deletedAt === null && (
        <button className="btn ghost" style={{ width: '100%' }} onClick={() => run(() => repo.setDone(t.id, false), 'Задача возвращена в работу')}>Вернуть в работу</button>
      )}

      <div className="gap" />
      <div className="card" style={{ padding: '6px 16px' }}>
        <div className="kv"><span className="muted">Когда</span><span>{t.date ? `${formatRelative(t.date, today)}${t.time ? `, ${t.time}` : ''}` : 'Без срока'}</span></div>
        {t.startDate && <div className="kv"><span className="muted">Начало</span><span>{formatRelative(t.startDate, today)}</span></div>}
        {t.durationMin && <div className="kv"><span className="muted">Длительность</span><span>{formatDuration(t.durationMin)}</span></div>}
        {t.deadline && <div className="kv"><span className="muted">Крайний срок</span><span style={{ color: late ? 'var(--tx-late)' : undefined }}>{formatRelative(t.deadline, today)}</span></div>}
        <div className="kv"><span className="muted">Напоминания</span><span>{t.reminders.length ? t.reminders.map((r) => REMINDER_OPTIONS.find((o) => o.value === r)?.label ?? `за ${r} мин`).join(', ') : 'нет'}</span></div>
        <div className="kv"><span className="muted">Создана</span><span>{fmtStamp(t.createdAt, today)}</span></div>
      </div>

      {t.note && (
        <>
          <div className="gap" />
          <div className="card"><h2 style={{ fontSize: 17 }}>Заметка</h2><p style={{ marginTop: 6, fontSize: 15, lineHeight: 1.4, color: 'var(--label-2)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t.note}</p></div>
        </>
      )}

      {t.subtasks.length > 0 && (
        <>
          <div className="gap" />
          <div className="card" style={{ padding: '14px 16px 8px' }}>
            <div className="row"><h2 style={{ fontSize: 17 }}>Чек-лист</h2><span className="sp" /><span className="muted small">{t.subtasks.filter((s) => s.done).length} из {t.subtasks.length}</span></div>
            {t.subtasks.map((s) => (
              <button key={s.id} className={`ck ${s.done ? 'd' : ''}`} onClick={() => void repo.toggleSubtask(t.id, s.id)}>
                <span className={`chk ${s.done ? 'done' : ''}`}>{s.done && <Icon name="check" />}</span><span>{s.title}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {t.links.length > 0 && (
        <>
          <div className="gap" />
          <div className="card" style={{ padding: '10px 16px' }}>
            {t.links.map((l) => (
              <a key={l} className="ck link" href={l} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', overflowWrap: 'anywhere' }}>
                <Icon name="link" style={{ width: 18, height: 18 }} />{l}
              </a>
            ))}
          </div>
        </>
      )}

      <div className="gap" />
      <div className="card hist" style={{ padding: '14px 16px 8px' }}>
        <h2 style={{ fontSize: 17, marginBottom: 4 }}>История</h2>
        {events.map((e) => (
          <div key={e.id} className="h">
            <i style={{ background: EVENT_COLOR[e.type] ?? 'var(--label-3)' }} />
            {EVENT_LABEL[e.type]}
            {e.type === 'rescheduled' && ` с ${fmtWhen(e.from, today)} на ${fmtWhen(e.to, today)}`}
            <span>{fmtStamp(e.at, today)}</span>
          </div>
        ))}
      </div>

      {panel === 'confirm-delete' && (
        <>
          <div className="dim alert-dim" onClick={() => setPanel(null)} />
          <div className="alert" role="alertdialog" aria-modal="true">
            <b>Удалить задачу?</b>
            <p>Она попадёт в корзину. Восстановить можно в течение 30 дней в разделе «Ещё → Корзина».</p>
            <button className="btn danger" onClick={() => repo.deleteTask(t.id).then(() => onDeleted(t))}>Удалить</button>
            <button className="btn ghost" onClick={() => setPanel(null)}>Отмена</button>
          </div>
        </>
      )}
    </div>
  )
}
