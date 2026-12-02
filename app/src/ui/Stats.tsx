import { catColor } from '../domain/colors'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { db } from '../db/db'
import { formatRelative, nowTime, parseLocalDate, plural, toLocalDate } from '../domain/dates'
import { computeStats, doneHistory, periodRange, previousRange, type Period, type Range } from '../domain/stats'
import type { Category, Occurrence, Task } from '../domain/types'

interface Props {
  tasks: Task[]
  occs: Occurrence[]
  cats: Category[]
  today: string
}

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']

function rangeTitle(p: Period, r: Range): string {
  const a = parseLocalDate(r.from)
  const b = parseLocalDate(r.to)
  if (p === 'year') return String(a.getFullYear())
  if (p === 'month') return `${MONTHS[a.getMonth()][0].toUpperCase()}${MONTHS[a.getMonth()].slice(1)} ${a.getFullYear()}`
  return `${a.getDate()} ${MONTHS[a.getMonth()].slice(0, 3)}. – ${b.getDate()} ${MONTHS[b.getMonth()].slice(0, 3)}.`
}

export function Stats({ tasks, occs, cats, today }: Props) {
  const events = useLiveQuery(() => db.events.toArray(), []) ?? []
  const [period, setPeriod] = useState<Period>('week')
  const [anchor, setAnchor] = useState(today)
  const [picked, setPicked] = useState<number | null>(null)
  const range = periodRange(period, anchor)
  const prev = previousRange(period, range)
  const s = useMemo(() => computeStats(tasks, occs, events, period, range, today), [tasks, occs, events, period, range.from, today]) // eslint-disable-line react-hooks/exhaustive-deps
  const ps = useMemo(() => computeStats(tasks, occs, events, period, prev, today), [tasks, occs, events, period, prev.from, today]) // eslint-disable-line react-hooks/exhaustive-deps
  const history = useMemo(() => doneHistory(tasks, events, 15), [tasks, events])
  const catMap = new Map(cats.map((c) => [c.id, c]))
  const isCurrent = today >= range.from && today <= range.to
  const curIdx = s.buckets.findIndex((b) => today >= b.from && today <= b.to)
  const sel = picked ?? (isCurrent ? curIdx : s.buckets.length - 1)
  const selB = s.buckets[sel]
  const maxPlanned = Math.max(1, ...s.buckets.map((b) => b.planned))
  const delta = s.rate !== null && ps.rate !== null ? s.rate - ps.rate : null

  const shift = (dir: number) => {
    setPicked(null)
    const d = parseLocalDate(range.from)
    if (period === 'week') d.setDate(d.getDate() + dir * 7)
    else if (period === 'month') d.setMonth(d.getMonth() + dir)
    else d.setFullYear(d.getFullYear() + dir)
    setAnchor(toLocalDate(d))
  }

  return (
    <div className="screen">
      <h1>Статистика</h1>
      <div className="seg" role="tablist">
        {([['week', 'Неделя'], ['month', 'Месяц'], ['year', 'Год']] as [Period, string][]).map(([p, t]) => (
          <button key={p} role="tab" aria-selected={period === p} className={period === p ? 'on' : ''} onClick={() => { setPeriod(p); setPicked(null) }}>{t}</button>
        ))}
      </div>
      <div className="mhead">
        <button aria-label="Предыдущий период" onClick={() => shift(-1)}>‹</button>
        <b>{rangeTitle(period, range)}</b>
        <button aria-label="Следующий период" onClick={() => shift(1)} disabled={isCurrent} style={{ opacity: isCurrent ? 0.3 : 1 }}>›</button>
      </div>

      <div className="card">
        <div className="muted" style={{ fontSize: 15 }}>Выполнено</div>
        <div className="row" style={{ alignItems: 'baseline', margin: '6px 0 4px', gap: 10 }}>
          <span className="big">{s.rate === null ? '—' : `${s.rate}%`}</span>
          {delta !== null && (
            <span className="delta" style={{ color: delta >= 0 ? 'var(--tx-done)' : 'var(--tx-late)' }}>
              {delta === 0 ? '= как в прошлом периоде' : `${delta > 0 ? '▲' : '▼'} было ${ps.rate}%`}
            </span>
          )}
        </div>
        <div className="muted small">
          {s.total ? `${s.done} из ${s.total} ${plural(s.total, ['задачи', 'задач', 'задач'])}` : 'В этом периоде задач с датой нет'}
          {ps.total > 0 && ` · в прошлом: ${ps.done} из ${ps.total}`}
        </div>
        {s.byCategory.length > 0 && (
          <div className="sharebar" aria-hidden="true">
            {s.byCategory.map((c) => <i key={c.categoryId ?? 'none'} style={{ flex: c.count, background: catColor(c.categoryId ? catMap.get(c.categoryId)?.color : null) }} />)}
          </div>
        )}
      </div>

      <div className="gap" />
      <div className="card">
        <div className="ctitle"><h3>По {period === 'week' ? 'дням' : period === 'month' ? 'неделям' : 'месяцам'}</h3></div>
        {selB && <span className="capsel">{period === 'week' ? formatRelative(selB.from, today) : selB.label} · {selB.done} из {selB.planned}</span>}
        <div className="vbars" role="list">
          {s.buckets.map((b, i) => (
            <button key={b.from} role="listitem" className={i === sel ? 'on' : ''} onClick={() => setPicked(i)} aria-label={`${b.label}: выполнено ${b.done} из ${b.planned}`}>
              <i style={{ height: `${Math.max(6, (b.planned / maxPlanned) * 100)}%` }}><em style={{ height: b.planned ? `${(b.done / b.planned) * 100}%` : 0 }} /></i>
              <small>{b.label}</small>
            </button>
          ))}
        </div>
        <div className="hint">Высота столбика — сколько было запланировано, заливка — сколько выполнено.</div>
      </div>

      <div className="gap" />
      <div className="two">
        <div className="card"><span>Вовремя</span><b style={{ color: 'var(--tx-done)' }}>{s.onTime}</b></div>
        <div className="card"><span>Просрочено</span><b style={{ color: s.overdue ? 'var(--tx-late)' : undefined }}>{s.overdue}</b></div>
        <div className="card"><span>Перенесено</span><b style={{ color: s.rescheduled ? 'var(--tx-wait)' : undefined }}>{s.rescheduled}</b></div>
        <div className="card"><span>Отменено</span><b>{s.cancelled}</b></div>
      </div>

      {s.byCategory.length > 0 && (
        <>
          <div className="gap" />
          <div className="card">
            <div className="ctitle"><h3>По категориям</h3></div>
            {s.byCategory.map((c) => {
              const cat = c.categoryId ? catMap.get(c.categoryId) : undefined
              const pct = Math.round((c.count / s.total) * 100)
              return (
                <div key={c.categoryId ?? 'none'} className="catrow">
                  <div className="row">
                    <span className="cat"><i style={{ background: catColor(cat?.color) }} />{cat?.name ?? 'Без категории'}</span>
                    <span className="sp" />
                    <span className="muted">{c.done} из {c.count} · {pct}%</span>
                  </div>
                  <div className="bar"><i style={{ width: `${pct}%`, background: catColor(cat?.color) }} /></div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {s.overdue > 0 && (
        <>
          <h2 style={{ margin: '20px 4px 10px' }}>Стоит проверить</h2>
          <div className="banner red"><div className="tx"><b>{s.overdue} {plural(s.overdue, ['задача просрочена', 'задачи просрочены', 'задач просрочено'])}</b>Отметьте их выполненными или перенесите.</div></div>
        </>
      )}

      <div className="gap" />
      <div className="card">
        <div className="ctitle"><h3>Недавно выполнено</h3></div>
        {history.length === 0 ? <div className="muted small">Пока ничего</div> : history.map((h) => {
          const d = new Date(h.at)
          return (
            <div key={h.key} className="kv">
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{h.title}{h.occurrence ? <span className="muted"> · за {formatRelative(h.occurrence, today)}</span> : null}</span>
              <span className="muted" style={{ whiteSpace: 'nowrap' }}>{formatRelative(toLocalDate(d), today)}, {nowTime(d)}</span>
            </div>
          )
        })}
      </div>
      <div className="hint">Статистика для понимания своей продуктивности: без очков и достижений. Задачи без срока сюда не входят.</div>
    </div>
  )
}
