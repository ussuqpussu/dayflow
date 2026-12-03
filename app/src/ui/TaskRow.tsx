import { useEffect, useRef } from 'react'
import { catColor } from '../domain/colors'
import { formatRelative, nowTime } from '../domain/dates'
import { isOverdue } from '../domain/tasks'
import type { Item } from '../domain/expand'
import type { Category } from '../domain/types'
import { Icon } from './Icon'
import { rememberOrigin } from './motion'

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
}

/** Строка задачи: кружок выполняет одним нажатием, остальная строка открывает подробности. */
export function TaskRow({ task: t, cat, today, now, onToggle, onOpen }: Props) {
  const done = t.status === 'done'
  // Анимация галочки только в момент выполнения, а не при каждом показе списка.
  const wasDone = useRef(done)
  const just = done && !wasDone.current
  useEffect(() => { wasDone.current = done }, [done])
  const late = isOverdue(t, today, nowTime(now))
  const showDate = t.date && t.date !== today
  const subDone = t.subtasks.filter((s) => s.done).length
  return (
    <div className={`task press ${done ? 'isdone' : ''}`} data-key={t.key} onClick={() => { rememberOrigin(t.key); onOpen(t) }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') { rememberOrigin(t.key); onOpen(t) } }}>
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
    </div>
  )
}
