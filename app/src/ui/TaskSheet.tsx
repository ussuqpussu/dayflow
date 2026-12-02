import { useEffect, useMemo, useRef, useState } from 'react'
import { ValidationError } from '../db/repo'
import { addDays, formatRelative } from '../domain/dates'
import { uuidv7 } from '../domain/id'
import { draftFromTask, emptyDraft, validateDraft, type DraftErrors, type DraftField, type TaskDraft } from '../domain/tasks'
import { PRIORITIES, REMINDER_OPTIONS, type Category, type Task } from '../domain/types'
import { Icon } from './Icon'
import { repo } from './store'

interface Props {
  task: Task | null
  preset?: Partial<TaskDraft>
  cats: Category[]
  tasks: Task[]
  today: string
  onClose: () => void
  onSaved: (t: Task, created: boolean) => void
}

const FIELD_ORDER: DraftField[] = ['title', 'date', 'time', 'reminders', 'startDate', 'durationMin', 'deadline', 'links']

function toMin(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/** Создание и редактирование задачи в нижней шторке. */
export function TaskSheet({ task, preset, cats, tasks, today, onClose, onSaved }: Props) {
  const [d, setD] = useState<TaskDraft>(() => (task ? draftFromTask(task) : emptyDraft(preset)))
  const [errors, setErrors] = useState<DraftErrors>({})
  const [extra, setExtra] = useState(() => !!task && !!(task.startDate || task.durationMin || task.deadline || task.subtasks.length || task.links.length))
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const refs = useRef<Partial<Record<DraftField, HTMLElement | null>>>({})
  const set = <K extends keyof TaskDraft>(k: K, v: TaskDraft[K]) => {
    setD((p) => ({ ...p, [k]: v }))
    if (errors[k as DraftField]) setErrors((e) => ({ ...e, [k]: undefined }))
  }

  useEffect(() => {
    if (!task) refs.current.title?.focus()
  }, [task])

  // Пересечение по времени: предупреждаем, но не запрещаем.
  const overlap = useMemo(() => {
    if (!d.date || !d.time) return null
    const start = toMin(d.time)
    const end = start + (d.durationMin ?? 30)
    return tasks.find((o) => {
      if (o.id === task?.id || o.deletedAt !== null || o.status !== 'active' || o.date !== d.date || !o.time) return false
      const os = toMin(o.time)
      const oe = os + (o.durationMin ?? 30)
      return start < oe && os < end
    })
  }, [d.date, d.time, d.durationMin, tasks, task?.id])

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
    setBusy(true)
    setFailure('')
    try {
      const saved = task ? await repo.updateTask(task.id, d) : await repo.createTask(d)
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
      <div className="dim" onClick={onClose} />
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
        </div>
        {!d.date && <div className="hint">Чтобы поставить напоминание, выберите дату.</div>}
        {err('reminders')}
        <div className="hint">Уведомления на телефон подключаются отдельным этапом (Web Push). Пока напоминания только сохраняются в задаче.</div>

        <div className="sect">Категория</div>
        <div className="chips">
          <button className={`pill ${d.categoryId === null ? 'on' : ''}`} onClick={() => set('categoryId', null)}>Без категории</button>
          {cats.map((c) => (
            <button key={c.id} className={`pill ${d.categoryId === c.id ? 'on' : ''}`} onClick={() => set('categoryId', c.id)}>
              {d.categoryId !== c.id && <i style={{ width: 8, height: 8, borderRadius: '50%', background: `var(--${c.color})` }} />}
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
        {d.date && <div className="hint" style={{ textAlign: 'center', marginTop: 16 }}>Запланировано: {formatRelative(d.date, today)}{d.time ? `, ${d.time}` : ''}</div>}
      </div>
    </>
  )
}
