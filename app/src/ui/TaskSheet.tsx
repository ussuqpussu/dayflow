import { Dim } from './Dim'
import { catColor } from '../domain/colors'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ValidationError } from '../db/repo'
import { addDays, formatRelative } from '../domain/dates'
import { uuidv7 } from '../domain/id'
import { draftFromTask, emptyDraft, validateDraft, type DraftErrors, type DraftField, type TaskDraft } from '../domain/tasks'
import { expandRange, type Item } from '../domain/expand'
import { parsePhrase } from '../domain/parse'
import { describeRule, mondayIndex, type RepeatFreq, type RepeatRule } from '../domain/recurrence'
import { MAX_REMINDER_MIN, PRIORITIES, REMINDER_OPTIONS, reminderLabel, type Category, type Occurrence, type Task } from '../domain/types'
import type { Scope } from './actions'
import { Icon } from './Icon'
import { ScopeDialog } from './ScopeDialog'
import { repo } from './store'

interface Props {
  task: Item | null
  preset?: Partial<TaskDraft>
  cats: Category[]
  tasks: Task[]
  occs: Occurrence[]
  today: string
  onClose: () => void
  onSaved: (t: Task, created: boolean) => void
}

const FIELD_ORDER: DraftField[] = ['title', 'date', 'time', 'repeat', 'reminders', 'startDate', 'durationMin', 'deadline', 'links']

function toMin(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/** Создание и редактирование задачи в нижней шторке. */
export function TaskSheet({ task, preset, cats, tasks, occs, today, onClose, onSaved }: Props) {
  const [d, setD] = useState<TaskDraft>(() => (task ? draftFromTask(task) : emptyDraft(preset)))
  const [errors, setErrors] = useState<DraftErrors>({})
  const [extra, setExtra] = useState(() => !!task && !!(task.startDate || task.durationMin || task.deadline || task.subtasks.length || task.links.length))
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [askScope, setAskScope] = useState(false)
  const [customOpen, setCustomOpen] = useState(false)
  const [customN, setCustomN] = useState('')
  const [customUnit, setCustomUnit] = useState(60)
  const customMin = Math.round(Number(customN) * customUnit)
  const customValid = customN !== '' && Number.isFinite(customMin) && customMin > 0 && customMin <= MAX_REMINDER_MIN
  const refs = useRef<Partial<Record<DraftField, HTMLElement | null>>>({})
  const set = <K extends keyof TaskDraft>(k: K, v: TaskDraft[K]) => {
    setD((p) => ({ ...p, [k]: v }))
    if (errors[k as DraftField]) setErrors((e) => ({ ...e, [k]: undefined }))
  }

  // Курсор в название сами не ставим: на iPhone клавиатура выезжает одновременно со шторкой и сдвигает экран.

  // Пересечение по времени: предупреждаем, но не запрещаем.
  const overlap = useMemo(() => {
    if (!d.date || !d.time) return null
    const start = toMin(d.time)
    const end = start + (d.durationMin ?? 30)
    return expandRange(tasks, occs, d.date, d.date).find((o) => {
      if (o.key === task?.key || o.status !== 'active' || !o.time) return false
      const os = toMin(o.time)
      const oe = os + (o.durationMin ?? 30)
      return start < oe && os < end
    })
  }, [d.date, d.time, d.durationMin, tasks, occs, task?.key])

  async function save() {
    const e = validateDraft(d)
    const first = FIELD_ORDER.find((k) => e[k])
    if (first) {
      setErrors(e)
      // Фокус ставим сразу, пока идёт нажатие: иначе iOS не откроет клавиатуру.
      const el = refs.current[first]
      if (el) el.focus()
      else {
        setExtra(true)
        requestAnimationFrame(() => refs.current[first]?.focus())
      }
      return
    }
    if (task?.occ) {
      setAskScope(true)
      return
    }
    await persist()
  }

  async function persist(scope?: Scope) {
    setAskScope(false)
    setBusy(true)
    setFailure('')
    try {
      const saved = task?.occ && scope
        ? await repo.editOccurrence(task.id, task.occ.originalDate, d, scope)
        : task ? await repo.updateTask(task.id, d) : await repo.createTask(d)
      onSaved(saved, !task)
    } catch (err) {
      if (err instanceof ValidationError) setErrors(err.errors)
      else setFailure(err instanceof Error ? `Не удалось сохранить: ${err.message}` : 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  const reg = (k: DraftField) => (el: HTMLElement | null) => {
    refs.current[k] = el
  }
  const err = (k: DraftField) => errors[k] && <div className="err" role="alert">{errors[k]}</div>
  const tomorrow = addDays(today, 1)

  return (
    <>
      <Dim onClose={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={task ? 'Редактирование задачи' : 'Новая задача'}>
        <div className="grab" />
        <div className="shead">
          <button className="link" onClick={onClose}>Отмена</button>
          <b>{task ? 'Редактирование' : 'Новая задача'}</b>
          <button className="btn" onClick={save} disabled={busy}>{task ? 'Готово' : 'Создать'}</button>
        </div>

        <div className={`card ${errors.title ? 'invalid' : ''}`} style={{ padding: '12px 16px' }}>
          <input
            ref={reg('title')}
            className="title-in"
            placeholder="Что нужно сделать?"
            value={d.title}
            onChange={(e) => set('title', e.target.value)}
            aria-invalid={!!errors.title}
            enterKeyHint="done"
            maxLength={300}
          />
          <textarea className="note-in" placeholder="Заметка" value={d.note} onChange={(e) => set('note', e.target.value)} rows={2} />
        </div>
        {err('title')}
        {!task && <QuickParse text={d.title} today={today} onApply={(patch) => setD((p) => ({ ...p, ...patch }))} />}

        <div className="sect">Когда</div>
        <div className="chips">
          <button className={`pill ${d.date === today ? 'on' : ''}`} onClick={() => set('date', today)}>Сегодня</button>
          <button className={`pill ${d.date === tomorrow ? 'on' : ''}`} onClick={() => set('date', tomorrow)}>Завтра</button>
          <button className={`pill ${d.date === null ? 'on' : ''}`} onClick={() => setD((p) => ({ ...p, date: null, time: null, reminders: [] }))}>Без срока</button>
        </div>
        <div className="gap" />
        <div className="fields">
          <label className={`field ${errors.date ? 'invalid' : ''}`}>
            <span className="ico" style={{ color: 'var(--accent)' }}><Icon name="cal" /></span>
            Дата
            <span className="v">
              <input ref={reg('date')} className="fin" type="date" value={d.date ?? ''} onChange={(e) => set('date', e.target.value || null)} aria-invalid={!!errors.date} />
            </span>
          </label>
          <label className={`field ${errors.time ? 'invalid' : ''}`}>
            <span className="ico" style={{ color: 'var(--accent)' }}><Icon name="clock" /></span>
            Время
            <span className="v">
              {d.time && <button className="link" onClick={(e) => { e.preventDefault(); set('time', null) }} aria-label="Убрать время"><Icon name="x" style={{ width: 16, height: 16 }} /></button>}
              <input ref={reg('time')} className="fin" type="time" value={d.time ?? ''} onChange={(e) => set('time', e.target.value || null)} disabled={!d.date} aria-invalid={!!errors.time} />
            </span>
          </label>
        </div>
        {err('date')}
        {err('time')}
        {overlap && (
          <div className="warn"><Icon name="warn" />Пересекается с «{overlap.title}» в {overlap.time}</div>
        )}

        <div className="sect">Повторение</div>
        <div ref={reg('repeat')} tabIndex={-1} className={errors.repeat ? 'invalid' : ''}>
          <RepeatEditor value={d.repeat} anchor={d.date} onChange={(r) => set('repeat', r)} />
        </div>
        {err('repeat')}
        {task?.occ && <div className="hint">Это повторение от {formatRelative(task.occ.originalDate, today)}. При сохранении спрошу, к каким повторениям применить.</div>}

        <div className="sect">Напоминания</div>
        <div className={`chips ${errors.reminders ? 'invalid' : ''}`} ref={reg('reminders')} tabIndex={-1}>
          {REMINDER_OPTIONS.map((r) => {
            const on = d.reminders.includes(r.value)
            return (
              <button key={r.value} className={`pill ${on ? 'on' : ''}`} disabled={!d.date} aria-pressed={on}
                onClick={() => set('reminders', on ? d.reminders.filter((x) => x !== r.value) : [...d.reminders, r.value])}>
                {r.label}
              </button>
            )
          })}
          {d.reminders.filter((r) => !REMINDER_OPTIONS.some((o) => o.value === r)).map((r) => (
            <button key={r} className="pill on" aria-label={`Убрать: ${reminderLabel(r)}`} onClick={() => set('reminders', d.reminders.filter((x) => x !== r))}>
              {reminderLabel(r)} <Icon name="x" style={{ width: 14, height: 14 }} />
            </button>
          ))}
          <button className={`pill ${customOpen ? 'on' : ''}`} disabled={!d.date} onClick={() => setCustomOpen(!customOpen)}>
            <Icon name="plus" style={{ width: 15, height: 15 }} />Свой срок
          </button>
        </div>
        {customOpen && d.date && (
          <div className="tile custom-rem">
            <span>За</span>
            <input className="fin" type="number" inputMode="numeric" min={1} aria-label="Сколько" value={customN}
              onChange={(e) => setCustomN(e.target.value)} />
            <select className="fin" aria-label="Единица" value={customUnit} onChange={(e) => setCustomUnit(Number(e.target.value))}>
              <option value={1}>мин</option>
              <option value={60}>ч</option>
              <option value={1440}>дн.</option>
              <option value={10080}>нед.</option>
            </select>
            <span>до задачи</span>
            <span className="sp" />
            <button className="btn" disabled={!customValid} onClick={() => {
              const v = Math.round(Number(customN) * customUnit)
              if (!d.reminders.includes(v)) set('reminders', [...d.reminders, v])
              setCustomOpen(false)
              setCustomN('')
            }}>Добавить</button>
          </div>
        )}
        {customOpen && customN !== '' && !customValid && <div className="err">Укажите срок больше нуля и не раньше чем за 30 дней</div>}
        {!d.date && <div className="hint">Чтобы поставить напоминание, выберите дату.</div>}
        {err('reminders')}
        {d.reminders.length > 0 && <div className="hint">Придут на телефон, если включены «Ещё → Уведомления».</div>}

        <div className="sect">Категория</div>
        <div className="chips">
          <button className={`pill ${d.categoryId === null ? 'on' : ''}`} onClick={() => set('categoryId', null)}>Без категории</button>
          {cats.map((c) => (
            <button key={c.id} className={`pill ${d.categoryId === c.id ? 'on' : ''}`} onClick={() => set('categoryId', c.id)}>
              {d.categoryId !== c.id && <i style={{ width: 8, height: 8, borderRadius: '50%', background: catColor(c.color) }} />}
              {c.name}
            </button>
          ))}
        </div>

        <div className="sect">Приоритет</div>
        <div className="chips">
          {PRIORITIES.map((p) => (
            <button key={p.value} className={`pill ${d.priority === p.value ? 'on' : ''}`} onClick={() => set('priority', p.value)}>{p.label}</button>
          ))}
        </div>

        <button className={`more ${extra ? 'open' : ''}`} onClick={() => setExtra(!extra)} aria-expanded={extra}>
          {extra ? 'Скрыть дополнительные параметры' : 'Ещё: начало, длительность, срок, подзадачи, ссылки'} <Icon name="chev" />
        </button>

        {extra && (
          <>
            <div className="sect">Сроки</div>
            <div className="fields">
              <label className={`field ${errors.startDate ? 'invalid' : ''}`}>
                <span className="ico"><Icon name="play" /></span>Начало
                <span className="v"><input ref={reg('startDate')} className="fin" type="date" value={d.startDate ?? ''} onChange={(e) => set('startDate', e.target.value || null)} /></span>
              </label>
              <label className={`field ${errors.durationMin ? 'invalid' : ''}`}>
                <span className="ico"><Icon name="hour" /></span>Длительность, мин
                <span className="v">
                  <input ref={reg('durationMin')} className="fin" type="number" inputMode="numeric" min={1} step={5} style={{ width: 90 }} placeholder="—"
                    value={d.durationMin ?? ''} onChange={(e) => set('durationMin', e.target.value === '' ? null : Number(e.target.value))} aria-invalid={!!errors.durationMin} />
                </span>
              </label>
              <label className={`field ${errors.deadline ? 'invalid' : ''}`}>
                <span className="ico" style={{ color: 'var(--tx-late)' }}><Icon name="dead" /></span>Крайний срок
                <span className="v"><input ref={reg('deadline')} className="fin" type="date" value={d.deadline ?? ''} onChange={(e) => set('deadline', e.target.value || null)} aria-invalid={!!errors.deadline} /></span>
              </label>
            </div>
            {err('startDate')}
            {err('durationMin')}
            {err('deadline')}
            <div className="hint">Если поля пустые, задача работает по одной дате и времени.</div>

            <div className="sect">Подзадачи</div>
            <div className="tile" style={{ padding: '4px 14px' }}>
              {d.subtasks.map((s, i) => (
                <div key={s.id} className="ck">
                  <button className={`chk ${s.done ? 'done' : ''}`} aria-label="Отметить подзадачу"
                    onClick={() => set('subtasks', d.subtasks.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))}>
                    {s.done && <Icon name="check" />}
                  </button>
                  <input className="fin wide" value={s.title} placeholder="Подзадача"
                    onChange={(e) => set('subtasks', d.subtasks.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                  <button aria-label="Удалить подзадачу" className="muted" onClick={() => set('subtasks', d.subtasks.filter((_, j) => j !== i))}><Icon name="x" style={{ width: 18, height: 18 }} /></button>
                </div>
              ))}
              <button className="ck link" onClick={() => set('subtasks', [...d.subtasks, { id: uuidv7(), title: '', done: false }])}>
                <Icon name="plus" style={{ width: 20, height: 20 }} />Добавить подзадачу
              </button>
            </div>

            <div className="sect">Ссылки</div>
            <div className={`tile ${errors.links ? 'invalid' : ''}`} style={{ padding: '4px 14px' }}>
              {d.links.map((l, i) => (
                <div key={i} className="ck">
                  <Icon name="link" style={{ width: 18, height: 18, color: 'var(--accent)' }} />
                  <input ref={i === 0 ? reg('links') : undefined} className="fin wide" type="url" inputMode="url" value={l} placeholder="https://"
                    onChange={(e) => set('links', d.links.map((x, j) => (j === i ? e.target.value : x)))} />
                  <button aria-label="Удалить ссылку" className="muted" onClick={() => set('links', d.links.filter((_, j) => j !== i))}><Icon name="x" style={{ width: 18, height: 18 }} /></button>
                </div>
              ))}
              <button className="ck link" onClick={() => set('links', [...d.links, ''])}><Icon name="plus" style={{ width: 20, height: 20 }} />Добавить ссылку</button>
            </div>
            {err('links')}
          </>
        )}
        {failure && <div className="err" role="alert">{failure}</div>}
        {askScope && (
          <ScopeDialog
            title="Изменить повторяющуюся задачу"
            text="Применить изменения только к этому повторению, к нему и следующим или ко всей серии?"
            onPick={(sc) => void persist(sc)}
            onCancel={() => setAskScope(false)}
          />
        )}
      </div>
    </>
  )
}

const FREQS: { v: RepeatFreq | null; t: string }[] = [
  { v: null, t: 'Нет' },
  { v: 'day', t: 'День' },
  { v: 'week', t: 'Неделя' },
  { v: 'month', t: 'Месяц' },
  { v: 'year', t: 'Год' },
]
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const UNIT: Record<RepeatFreq, string> = { day: 'дн.', week: 'нед.', month: 'мес.', year: 'г.' }

/** Настройка повторения: частота, интервал, дни недели, окончание. */
function RepeatEditor({ value: r, anchor, onChange }: { value: RepeatRule | null; anchor: string | null; onChange: (r: RepeatRule | null) => void }) {
  const pick = (f: RepeatFreq | null) =>
    onChange(f ? { freq: f, interval: r?.interval ?? 1, weekdays: f === 'week' ? r?.weekdays ?? [] : [], end: r?.end ?? { type: 'never' } } : null)
  const anchorWd = anchor ? mondayIndex(anchor) : null
  return (
    <div className="tile">
      <div className="chips">
        {FREQS.map((f) => (
          <button key={f.t} className={`pill ${(r?.freq ?? null) === f.v ? 'on' : ''}`} onClick={() => pick(f.v)} disabled={!anchor && f.v !== null}>{f.t}</button>
        ))}
      </div>
      {!anchor && <div className="hint">Чтобы задача повторялась, выберите дату первого повторения.</div>}
      {r && (
        <>
          <div className="row" style={{ marginTop: 12, fontSize: 15 }}>
            Каждые
            <input className="fin" type="number" inputMode="numeric" min={1} max={999} style={{ width: 70 }} aria-label="Интервал"
              value={Number.isNaN(r.interval) ? '' : r.interval} onChange={(e) => onChange({ ...r, interval: e.target.value === '' ? NaN : Number(e.target.value) })} />
            {UNIT[r.freq]}
          </div>
          {r.freq === 'week' && (
            <div className="chips" style={{ marginTop: 10 }}>
              {WD.map((w, i) => {
                const on = r.weekdays.length ? r.weekdays.includes(i) : i === anchorWd
                return (
                  <button key={w} className={`pill ${on ? 'on' : ''}`} style={{ width: 40, padding: '7px 0', justifyContent: 'center' }} aria-pressed={on}
                    onClick={() => {
                      const cur = r.weekdays.length ? r.weekdays : anchorWd !== null ? [anchorWd] : []
                      const next = on ? cur.filter((x) => x !== i) : [...cur, i]
                      onChange({ ...r, weekdays: next.length ? next.sort((a, b) => a - b) : cur })
                    }}>
                    {w}
                  </button>
                )
              })}
            </div>
          )}
          <div className="chips" style={{ marginTop: 12 }}>
            <button className={`pill ${r.end.type === 'never' ? 'on' : ''}`} onClick={() => onChange({ ...r, end: { type: 'never' } })}>Бессрочно</button>
            <button className={`pill ${r.end.type === 'until' ? 'on' : ''}`} onClick={() => onChange({ ...r, end: { type: 'until', date: r.end.type === 'until' ? r.end.date : addDays(anchor ?? '', 30) } })}>До даты</button>
            <button className={`pill ${r.end.type === 'count' ? 'on' : ''}`} onClick={() => onChange({ ...r, end: { type: 'count', count: r.end.type === 'count' ? r.end.count : 10 } })}>Количество</button>
          </div>
          {r.end.type === 'until' && (
            <div className="row" style={{ marginTop: 10, fontSize: 15 }}>
              Последнее не позже
              <input className="fin" type="date" value={r.end.date} aria-label="Дата окончания" onChange={(e) => onChange({ ...r, end: { type: 'until', date: e.target.value } })} />
            </div>
          )}
          {r.end.type === 'count' && (
            <div className="row" style={{ marginTop: 10, fontSize: 15 }}>
              Всего повторений
              <input className="fin" type="number" inputMode="numeric" min={1} style={{ width: 80 }} aria-label="Количество повторений"
                value={Number.isNaN(r.end.count) ? '' : r.end.count} onChange={(e) => onChange({ ...r, end: { type: 'count', count: e.target.value === '' ? NaN : Number(e.target.value) } })} />
            </div>
          )}
          <div className="hint" style={{ marginTop: 10 }}>{describeRule(r, anchor)}</div>
        </>
      )}
    </div>
  )
}

/**
 * Подсказка быстрого ввода: показывает, что распознано в названии, и применяет только после нажатия.
 * Если есть неоднозначность (например, «в 3»), сначала нужно выбрать вариант.
 */
function QuickParse({ text, today, onApply }: { text: string; today: string; onApply: (p: Partial<TaskDraft>) => void }) {
  const parsed = useMemo(() => parsePhrase(text, today), [text, today])
  const [picked, setPicked] = useState<Record<number, string>>({})
  useEffect(() => setPicked({}), [text])
  if (!parsed.spans.length || (!parsed.date && !parsed.time && !parsed.repeat)) return null
  const unresolved = parsed.choices.some((_, i) => picked[i] === undefined)
  let date = parsed.date
  let time = parsed.time
  parsed.choices.forEach((c, i) => {
    if (picked[i] === undefined) return
    if (c.kind === 'time') time = picked[i]
    else date = picked[i]
  })
  const timeOpen = parsed.choices.some((c, i) => c.kind === 'time' && picked[i] === undefined)
  const dateOpen = parsed.choices.some((c, i) => c.kind === 'date' && picked[i] === undefined)
  const parts = [
    date && !dateOpen && formatRelative(date, today),
    !timeOpen && time,
    parsed.repeat && describeRule(parsed.repeat, date),
  ].filter(Boolean)
  return (
    <div className="card" style={{ marginTop: 10, padding: '12px 14px', background: 'var(--tint)' }}>
      <div className="muted small" style={{ fontWeight: 600 }}>Распознано</div>
      <div style={{ fontSize: 15, margin: '4px 0 2px', fontWeight: 600 }}>{parsed.title || 'Без названия'}</div>
      <div className="chips" style={{ marginTop: 6 }}>
        {parts.map((x) => <span key={x as string} className="pill on" style={{ fontSize: 13, padding: '5px 10px' }}>{x}</span>)}
      </div>
      {parsed.choices.map((c, i) => (
        <div key={i} style={{ marginTop: 10 }}>
          <div className="small" style={{ color: 'var(--tx-wait)', fontWeight: 600 }}>{c.question}</div>
          <div className="chips" style={{ marginTop: 6 }}>
            {c.options.map((o) => (
              <button key={o.value} className={`pill ${picked[i] === o.value ? 'on' : ''}`} onClick={() => setPicked((p) => ({ ...p, [i]: o.value }))}>{o.label}</button>
            ))}
          </div>
        </div>
      ))}
      <button className="btn" style={{ width: '100%', marginTop: 12, padding: 10 }} disabled={unresolved || !parsed.title}
        onClick={() => onApply({ title: parsed.title, date, time: date ? time : null, ...(parsed.repeat ? { repeat: parsed.repeat } : {}) })}>
        {unresolved ? 'Сначала выберите вариант' : 'Применить'}
      </button>
    </div>
  )
}
