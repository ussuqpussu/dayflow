import { useEffect, useRef, type PointerEvent } from 'react'
import { catColor } from '../domain/colors'
import { addDays, formatRelative, nowTime } from '../domain/dates'
import { isOverdue } from '../domain/tasks'
import type { Item } from '../domain/expand'
import type { Category } from '../domain/types'
import { Icon } from './Icon'
import { EASE, reduced, rememberOrigin } from './motion'

export function CatLabel({ cat }: { cat: Category | undefined }) {
  if (!cat) return null
  return (
    <span className="cat">
      <i style={{ background: catColor(cat.color) }} />
      {cat.name}
    </span>
  )
}

interface Props {
  task: Item
  cat: Category | undefined
  today: string
  now: Date
  onToggle: (t: Item) => void
  onOpen: (t: Item) => void
  /** Перенести на завтра. Если передано, строку можно свайпнуть: вправо — готово, влево — завтра. */
  onTomorrow?: (t: Item) => void
}

/** Дотянули до этой доли ширины строки — действие сработает. */
const COMMIT = 0.32

/** Свайп пальцем по строке. Мышь и край экрана (системный «назад» на iPhone) не трогаем. */
function useRowSwipe(onRight: (() => void) | undefined, onLeft: (() => void) | undefined) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; dx: number; on: boolean } | null>(null)
  const swallow = useRef(false)
  const down = (e: PointerEvent) => {
    swallow.current = false
    if (e.pointerType === 'mouse' || !e.isPrimary || e.clientX < 28) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, on: false }
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    const el = ref.current
    if (!d || !el || d.id !== e.pointerId) return
    const dx = e.clientX - d.x
    if (!d.on) {
      if (Math.abs(dx) < 10) return
      if (Math.abs(e.clientY - d.y) > Math.abs(dx)) { drag.current = null; return }
      d.on = true
      el.setPointerCapture(e.pointerId)
      el.style.transition = 'none'
    }
    d.dx = (dx > 0 && onRight) || (dx < 0 && onLeft) ? dx : 0
    el.style.transform = `translateX(${d.dx}px)`
    el.dataset.armed = String(Math.abs(d.dx) > el.offsetWidth * COMMIT)
  }
  const end = (e: PointerEvent) => {
    const d = drag.current
    const el = ref.current
    drag.current = null
    if (!d?.on || !el) return
    swallow.current = true
    const act = d.dx > 0 ? onRight : onLeft
    const go = e.type === 'pointerup' && act !== undefined && Math.abs(d.dx) > el.offsetWidth * COMMIT
    const ms = reduced() ? 0 : 200
    el.style.transition = `transform ${ms}ms ${EASE}`
    el.style.transform = go ? `translateX(${d.dx > 0 ? 100 : -100}%)` : 'translateX(0)'
    const reset = () => { el.style.transition = ''; el.style.transform = ''; delete el.dataset.armed }
    window.setTimeout(() => {
      if (!go) return reset()
      act!()
      // Строка обычно уходит из списка; если осталась (задача выполнена), возвращаем её на место.
      window.setTimeout(reset, 180)
    }, ms)
  }
  const clickCapture = (e: { preventDefault(): void; stopPropagation(): void }) => {
    if (!swallow.current) return
    swallow.current = false
    e.preventDefault()
    e.stopPropagation()
  }
  return { ref, onPointerDown: down, onPointerMove: move, onPointerUp: end, onPointerCancel: end, onClickCapture: clickCapture }
}

/** Строка задачи: кружок выполняет одним нажатием, остальная строка открывает подробности. */
export function TaskRow({ task: t, cat, today, now, onToggle, onOpen, onTomorrow }: Props) {
  const done = t.status === 'done'
  const canMove = !!onTomorrow && t.status === 'active' && t.date !== addDays(today, 1)
  const swipe = useRowSwipe(onTomorrow ? () => onToggle(t) : undefined, canMove ? () => onTomorrow(t) : undefined)
  // Анимация галочки только в момент выполнения, а не при каждом показе списка.
  const wasDone = useRef(done)
  const just = done && !wasDone.current
  useEffect(() => { wasDone.current = done }, [done])
  const late = isOverdue(t, today, nowTime(now))
  const showDate = t.date && t.date !== today
  const subDone = t.subtasks.filter((s) => s.done).length
  return (
    <div {...swipe} className={`task press ${done ? 'isdone' : ''} ${onTomorrow ? 'swipes' : ''}`} data-key={t.key} onClick={() => { rememberOrigin(t.key); onOpen(t) }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') { rememberOrigin(t.key); onOpen(t) } }}>
      <button
        className={`chk ${done ? 'done' : ''} ${just ? 'just' : ''} ${t.priority === 'urgent' || t.priority === 'high' ? 'p-' + t.priority : ''}`}
        aria-label={done ? `Вернуть в работу: ${t.title}` : `Выполнить: ${t.title}`}
        onClick={(e) => {
          e.stopPropagation()
          onToggle(t)
        }}
      >
        {done && <Icon name="check" />}
      </button>
      <div className="body">
        <div className="t">{t.title}</div>
        <div className="meta">
          {showDate && (
            <span className={late ? 'late' : ''}>
              {formatRelative(t.date!, today)}
              {t.time ? `, ${t.time}` : ''}
            </span>
          )}
          {!showDate && late && <span className="late">просрочено</span>}
          <CatLabel cat={cat} />
          {t.priority === 'urgent' && <span className="flag urgent">Срочно</span>}
          {t.priority === 'high' && <span className="flag high">Высокий</span>}
          {t.note && <Icon name="note" />}
          {t.subtasks.length > 0 && (
            <span className="cat">
              <Icon name="sub" />
              {subDone}/{t.subtasks.length}
            </span>
          )}
          {t.reminders.length > 0 && <Icon name="bell" />}
          {t.repeat && <Icon name="repeat" />}
        </div>
      </div>
      {t.time && !showDate && <div className={`time ${late ? 'late' : ''}`}>{t.time}</div>}
      {onTomorrow && <span className="sw sw-done" aria-hidden="true"><Icon name="check" />{done ? 'Вернуть' : 'Готово'}</span>}
      {canMove && <span className="sw sw-next" aria-hidden="true">Завтра<Icon name="move" /></span>}
    </div>
  )
}
