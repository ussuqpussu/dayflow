import { useState } from 'react'
import { addDays, formatDuration, formatRelative, nowTime, toLocalDate } from '../domain/dates'
import type { Item } from '../domain/expand'
import { describeRule } from '../domain/recurrence'
import { isOverdue } from '../domain/tasks'
import { PRIORITIES, REMINDER_OPTIONS, type Category, type Occurrence, type TaskEvent } from '../domain/types'
import { move, remove, setDone, type Scope } from './actions'
import { Icon } from './Icon'
import { ScopeDialog } from './ScopeDialog'
import { CatLabel } from './TaskRow'
import { addSnooze, syncSchedule } from './push'
import { repo, useTaskEvents } from './store'

interface Props {
  item: Item
  cat: Category | undefined
  occs: Occurrence[]
  today: string
  now: Date
  /** Открыто по нажатию на уведомление: показать быстрые действия. */
  fromPush?: boolean
  onBack: () => void
  onEdit: () => void
  onGone: () => void
  notify: (text: string, undo?: () => void) => void
}

const EVENT_LABEL: Record<TaskEvent['type'], string> = {
  created: 'Создана',
  updated: 'Изменена',
  completed: 'Выполнена',
  reopened: 'Возвращена в работу',
  rescheduled: 'Перенесена',
  cancelled: 'Отменена',
  deleted: 'Удалена',
  restored: 'Восстановлена',
  skipped: 'Пропущена',
}
const EVENT_COLOR: Partial<Record<TaskEvent['type'], string>> = {
  completed: 'var(--st-done)',
  rescheduled: 'var(--st-wait)',
  skipped: 'var(--st-wait)',
  cancelled: 'var(--st-late)',
  deleted: 'var(--st-late)',
}

function fmtStamp(ms: number, today: string): string {
  const d = new Date(ms)
  return `${formatRelative(toLocalDate(d), today)}, ${nowTime(d)}`
}

function fmtWhen(s: string | null | undefined, today: string): string {
  if (!s) return 'без срока'
  const [date, time] = s.split(' ')
  return `${formatRelative(date, today)}${time ? `, ${time}` : ''}`
}

type Panel = null | 'snooze' | 'move' | 'more' | 'confirm-delete' | 'scope-delete' | 'push' | 'later'

export function TaskDetails({ item: t, cat, occs, today, now, fromPush, onBack, onEdit, onGone, notify }: Props) {
  const events = useTaskEvents(t.id)
  const [panel, setPanel] = useState<Panel>(fromPush && t.status === 'active' ? 'push' : null)
  const [moveDate, setMoveDate] = useState(t.date ?? today)
  const [moveTime, setMoveTime] = useState(t.time ?? '')
  const late = isOverdue(t, today, nowTime(now))
  const done = t.status === 'done'
  const series = !!t.repeat
  const skipped = series ? occs.filter((o) => o.taskId === t.id && o.status === 'skipped').sort((a, b) => a.originalDate.localeCompare(b.originalDate)) : []
  const shownEvents = t.occ ? events.filter((e) => !e.occurrence || e.occurrence === t.occ?.originalDate) : events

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

  async function doMove(date: string, time: string | null, label: string) {
    try {
      const undo = await move(t, date, time)
      setPanel(null)
      notify(label, () => void undo())
      if (t.occ) onBack()
    } catch (e) {
      notify(e instanceof Error ? `Ошибка: ${e.message}` : 'Ошибка')
    }
  }

  async function doRemove(scope: Scope) {
    try {
      const undo = await remove(t, scope)
      setPanel(null)
      onGone()
      const text = !t.occ ? 'Задача в корзине' : scope === 'this' ? 'Повторение пропущено' : scope === 'following' ? 'Серия завершена до этой даты' : 'Серия в корзине'
      notify(text, undo ? () => void undo() : undefined)
    } catch (e) {
      notify(e instanceof Error ? `Ошибка: ${e.message}` : 'Ошибка')
    }
  }

  const plusHour = () => {
    const d = new Date(now.getTime() + 3600_000)
    return doMove(toLocalDate(d), nowTime(d), 'Отложено на час')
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
          {t.repeat && <span className="cat"><Icon name="repeat" />{describeRule(t.repeat, t.occ ? null : t.date)}</span>}
        </div>
      </div>
      <div className="gap" />

      {series && !t.occ && t.deletedAt === null && (
        <div className="hint" style={{ marginBottom: 8 }}>Это вся серия. Чтобы отметить или перенести конкретный день, откройте его на Главной или в Календаре.</div>
      )}
      {t.deletedAt === null && t.status !== 'cancelled' && !(series && !t.occ) && (
        <div className="acts">
          <button className="act main" onClick={() => run(() => setDone(t, !done), done ? 'Возвращена в работу' : 'Выполнено', () => setDone(t, done))}>
            <Icon name={done ? 'repeat' : 'check'} />{done ? 'Вернуть' : 'Выполнить'}
          </button>
          <button className="act" onClick={() => setPanel(panel === 'snooze' ? null : 'snooze')} disabled={done || !t.date}><Icon name="snooze" />Отложить</button>
          <button className="act" onClick={() => setPanel(panel === 'move' ? null : 'move')}><Icon name="move" />Перенести</button>
          <button className="act" onClick={() => setPanel(panel === 'more' ? null : 'more')}><Icon name="dots" />Ещё</button>
        </div>
      )}

      {panel === 'snooze' && (
        <div className="card" style={{ marginTop: 10 }}>
          <div className="chips">
            <button className="pill" onClick={plusHour}>+1 час</button>
            <button className="pill" onClick={() => doMove(today, '19:00', 'Отложено на вечер')}>Вечером</button>
            <button className="pill" onClick={() => doMove(addDays(today, 1), t.time, 'Отложено на завтра')}>Завтра</button>
            {!t.occ && <button className="pill" onClick={() => doMove(addDays(today, 7), t.time, 'Отложено на неделю')}>Через неделю</button>}
          </div>
          {t.occ && <div className="hint">Переносится только это повторение, остальные — по расписанию.</div>}
        </div>
      )}
      {panel === 'move' && (
        <div className="card" style={{ marginTop: 10 }}>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <input className="fin" type="date" value={moveDate} onChange={(e) => setMoveDate(e.target.value)} aria-label="Новая дата" />
            <input className="fin" type="time" value={moveTime} onChange={(e) => setMoveTime(e.target.value)} aria-label="Новое время" />
            <span className="sp" />
            <button className="btn" disabled={!moveDate} onClick={() => doMove(moveDate, moveTime || null, t.occ ? 'Повторение перенесено' : 'Задача перенесена')}>Перенести</button>
          </div>
        </div>
      )}
      {panel === 'more' && (
        <div className="menu" style={{ marginTop: 10 }}>
          <button className="mi press" onClick={onEdit}><Icon name="edit" style={{ width: 22, height: 22, color: 'var(--accent)' }} />Редактировать</button>
          {t.occ && (
            <button className="mi press" onClick={() => run(() => repo.skipOccurrence(t.id, t.occ!.originalDate).then(onGone), 'Повторение пропущено', () => repo.restoreOccurrence(t.id, t.occ!.originalDate))}>
              <Icon name="snooze" style={{ width: 22, height: 22, color: 'var(--accent)' }} />Пропустить это повторение
            </button>
          )}
          <button className="mi press" onClick={() => run(() => repo.duplicateTask(t.id), 'Создана копия')}><Icon name="copy" style={{ width: 22, height: 22, color: 'var(--accent)' }} />Дублировать</button>
          {!t.occ && (
            <button className="mi press" onClick={() => run(() => repo.cancelTask(t.id), 'Задача отменена', () => repo.setDone(t.id, false))}><Icon name="x" style={{ width: 22, height: 22, color: 'var(--accent)' }} />Отменить задачу</button>
          )}
          <button className="mi press red" onClick={() => setPanel(t.occ ? 'scope-delete' : 'confirm-delete')}><Icon name="trash" style={{ width: 22, height: 22 }} />Удалить</button>
        </div>
      )}
      {t.status === 'cancelled' && t.deletedAt === null && (
        <button className="btn ghost" style={{ width: '100%' }} onClick={() => run(() => repo.setDone(t.id, false), 'Задача возвращена в работу')}>Вернуть в работу</button>
      )}

      <div className="gap" />
      <div className="card" style={{ padding: '6px 16px' }}>
        <div className="kv"><span className="muted">Когда</span><span>{t.date ? `${formatRelative(t.date, today)}${t.time ? `, ${t.time}` : ''}` : 'Без срока'}</span></div>
        {t.occ && t.occ.originalDate !== t.date && <div className="kv"><span className="muted">По расписанию</span><span>{formatRelative(t.occ.originalDate, today)}</span></div>}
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
              <button key={s.id} className={`ck ${s.done ? 'd' : ''}`} disabled={!!t.occ} onClick={() => void repo.toggleSubtask(t.id, s.id)}>
                <span className={`chk ${s.done ? 'done' : ''}`}>{s.done && <Icon name="check" />}</span><span>{s.title}</span>
              </button>
            ))}
            {t.occ && <div className="hint">У повторяющейся задачи пункты отмечаются вместе с повторением.</div>}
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

      {skipped.length > 0 && (
        <>
          <div className="gap" />
          <div className="card" style={{ padding: '14px 16px 8px' }}>
            <h2 style={{ fontSize: 17, marginBottom: 4 }}>Пропущенные повторения</h2>
            {skipped.map((o) => (
              <div key={o.key} className="kv" style={{ alignItems: 'center' }}>
                <span>{formatRelative(o.originalDate, today)}</span>
                <button className="pill on" onClick={() => run(() => repo.restoreOccurrence(t.id, o.originalDate), 'Повторение восстановлено')}>Вернуть</button>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="gap" />
      <div className="card hist" style={{ padding: '14px 16px 8px' }}>
        <h2 style={{ fontSize: 17, marginBottom: 4 }}>История{t.occ ? ' повторения' : ''}</h2>
        {shownEvents.length === 0 && <div className="muted small" style={{ padding: '8px 0' }}>Пока ничего</div>}
        {shownEvents.map((e) => (
          <div key={e.id} className="h">
            <i style={{ background: EVENT_COLOR[e.type] ?? 'var(--label-3)' }} />
            <span style={{ color: 'var(--label)', marginLeft: 0, fontSize: 14, whiteSpace: 'normal' }}>
              {EVENT_LABEL[e.type]}
              {e.type === 'rescheduled' && ` с ${fmtWhen(e.from, today)} на ${fmtWhen(e.to, today)}`}
              {!t.occ && e.occurrence && e.type !== 'rescheduled' && ` (повторение ${formatRelative(e.occurrence, today)})`}
            </span>
            <span>{fmtStamp(e.at, today)}</span>
          </div>
        ))}
      </div>

      {(panel === 'push' || panel === 'later') && (
        <>
          <div className="dim" onClick={() => setPanel(null)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Действия по напоминанию">
            <div className="grab" />
            <div style={{ textAlign: 'center', margin: '4px 0 14px' }}>
              <div className="muted small">Напоминание{t.date ? ` · ${formatRelative(t.date, today)}${t.time ? `, ${t.time}` : ''}` : ''}</div>
              <h2 style={{ marginTop: 4, overflowWrap: 'anywhere' }}>{t.title}</h2>
            </div>
            {panel === 'push' ? (
              <div className="acts" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <button className="act main" style={{ padding: '16px 0' }} onClick={() => run(() => setDone(t, true), 'Выполнено', () => setDone(t, false))}><Icon name="check" />Выполнена</button>
                <button className="act" style={{ padding: '16px 0' }} onClick={() => setPanel(null)}><Icon name="x" />Не выполнена</button>
                <button className="act" style={{ padding: '16px 0' }} onClick={() => setPanel('move')}><Icon name="move" />Перенести</button>
                <button className="act" style={{ padding: '16px 0' }} onClick={() => setPanel('later')}><Icon name="snooze" />Напомнить позже</button>
              </div>
            ) : (
              <div className="chips" style={{ justifyContent: 'center' }}>
                {([[15, '+15 мин'], [60, '+1 час'], [180, '+3 часа'], [24 * 60, 'Завтра']] as [number, string][]).map(([m, label]) => (
                  <button key={m} className="pill" onClick={() => run(async () => {
                    await addSnooze({ id: t.id, orig: t.occ?.originalDate ?? null, at: now.getTime() + m * 60_000 })
                    await syncSchedule(true)
                  }, `Напомню ${label === 'Завтра' ? 'завтра' : `через ${label.slice(1)}`}`)}>{label}</button>
                ))}
              </div>
            )}
            {panel === 'later' && <div className="hint" style={{ textAlign: 'center' }}>Нужны включённые уведомления и интернет, чтобы напоминание дошло до сервера.</div>}
          </div>
        </>
      )}
      {panel === 'confirm-delete' && (
        <>
          <div className="dim alert-dim" onClick={() => setPanel(null)} />
          <div className="alert" role="alertdialog" aria-modal="true">
            <b>Удалить задачу?</b>
            <p>Она попадёт в корзину. Восстановить можно в течение 30 дней в разделе «Ещё → Корзина».</p>
            <button className="btn danger" onClick={() => doRemove('all')}>Удалить</button>
            <button className="btn ghost" onClick={() => setPanel(null)}>Отмена</button>
          </div>
        </>
      )}
      {panel === 'scope-delete' && (
        <ScopeDialog danger title="Удалить повторяющуюся задачу" text="Удалить только это повторение, его и следующие или всю серию? Серия попадёт в корзину на 30 дней."
          onPick={(s) => void doRemove(s)} onCancel={() => setPanel(null)} />
      )}
    </div>
  )
}
