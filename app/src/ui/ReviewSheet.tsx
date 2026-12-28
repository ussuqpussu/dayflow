import { useState } from 'react'
import { formatRelative, nowTime } from '../domain/dates'
import type { Item } from '../domain/expand'
import { isOverdue } from '../domain/tasks'
import type { Occurrence, Task } from '../domain/types'
import { postpone, setDone } from './actions'
import { Dim } from './Dim'
import { Icon } from './Icon'

interface Props {
  items: Item[]
  tasks: Task[]
  occs: Occurrence[]
  today: string
  now: Date
  onClose: () => void
}

/** Вечерний разбор: по каждой незакрытой задаче одно нажатие — сделано, на завтра или без срока. */
export function ReviewSheet({ items, tasks, occs, today, now, onClose }: Props) {
  // Разобранное скрываем сразу: задача с прошедшим крайним сроком и после переноса осталась бы в списке.
  const [handled, setHandled] = useState<string[]>([])
  const [last, setLast] = useState<{ keys: string[]; text: string; undo: () => Promise<void> } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const left = items.filter((t) => !handled.includes(t.key))

  const act = async (list: Item[], text: string, fn: () => Promise<() => Promise<void>>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const undo = await fn()
      const keys = list.map((t) => t.key)
      setHandled((h) => [...h, ...keys])
      setLast({ keys, text, undo })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не получилось. Попробуйте ещё раз')
    } finally {
      setBusy(false)
    }
  }
  const done = (t: Item) => act([t], `Готово: ${t.title}`, async () => { await setDone(t, true); return () => setDone(t, false) })
  const move = (list: Item[], to: 'tomorrow' | 'none', text: string) =>
    act(list, text, async () => (await postpone(list, to, { tasks, occs, today, now: new Date() })).undo)
  const undoLast = async () => {
    if (!last || busy) return
    setBusy(true)
    try {
      await last.undo()
      setHandled((h) => h.filter((k) => !last.keys.includes(k)))
      setLast(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не получилось отменить')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Dim onClose={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Разбор дня">
        <div className="grab" />
        <div className="shead">
          <b>Разбор дня</b>
          <button className="btn" onClick={onClose}>Закрыть</button>
        </div>
        {last && (
          <div className="review-last" role="status">
            <span>{last.text}</span>
            <button className="link" disabled={busy} onClick={() => void undoLast()}>Отменить</button>
          </div>
        )}
        {error && <div className="err" role="alert">{error}</div>}
        {left.length === 0 ? (
          <div className="empty"><b>День разобран</b>Незакрытых задач не осталось</div>
        ) : (
          <>
            {left.map((t) => (
              <div className="card review-item" key={t.key}>
                <div className="t">{t.title}</div>
                <div className={`small ${isOverdue(t, today, nowTime(now)) ? 'late' : 'muted'}`}>
                  {t.date ? formatRelative(t.date, today) : 'без даты'}{t.time ? `, ${t.time}` : ''}{t.deadline ? ` · крайний срок ${formatRelative(t.deadline, today)}` : ''}
                </div>
                <div className="review-acts">
                  <button className="pill" disabled={busy} onClick={() => void done(t)}><Icon name="check" />Готово</button>
                  <button className="pill" disabled={busy} onClick={() => void move([t], 'tomorrow', `На завтра: ${t.title}`)}>Завтра</button>
                  <button className="pill" disabled={busy} onClick={() => void move([t], 'none', `${t.occ ? 'Пропущено' : 'Без срока'}: ${t.title}`)}>{t.occ ? 'Пропустить' : 'Без срока'}</button>
                </div>
              </div>
            ))}
            {left.length > 1 && (
              <button className="btn review-all" disabled={busy} onClick={() => void move(left, 'tomorrow', `На завтра: ${left.length}`)}>Всё оставшееся на завтра</button>
            )}
          </>
        )}
      </div>
    </>
  )
}
