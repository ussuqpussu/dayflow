import { catColor } from '../domain/colors'
import { mix } from './mix'
import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, formatLong, nowTime, parseLocalDate, plural, toLocalDate, weekdayShort } from '../domain/dates'
import { expandRange, type Item } from '../domain/expand'
import { compareTasks, isOverdue } from '../domain/tasks'
import type { Category, Occurrence, Task } from '../domain/types'
import { Icon } from './Icon'
import { TaskRow } from './TaskRow'

type Mode = 'month' | 'week' | 'day'

interface Props {
  tasks: Task[]
  occs: Occurrence[]
  cats: Category[]
  today: string
  now: Date
  onToggle: (t: Item) => void
  onOpen: (t: Item) => void
  onTomorrow: (t: Item) => void
  onCreate: (date: string, time: string | null) => void
  /** Выбранная дата живёт в App, чтобы не сбрасываться при открытии задачи. */
  sel: string
  setSel: (d: string) => void
}

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const MODE_KEY = 'dayflow.calMode'

const mondayOf = (d: string) => addDays(d, -((parseLocalDate(d).getDay() + 6) % 7))
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const DEFAULT_DUR = 30

function readMode(): Mode {
  try {
    const v = localStorage.getItem(MODE_KEY)
    return v === 'week' || v === 'day' ? v : 'month'
  } catch {
    return 'month'
  }
}

export function Calendar({ tasks, occs, cats, today, now, onToggle, onOpen, onTomorrow, onCreate, sel, setSel }: Props) {
  const [mode, setModeState] = useState<Mode>(readMode)
  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats])
  const setMode = (m: Mode) => {
    setModeState(m)
    try {
      localStorage.setItem(MODE_KEY, m)
    } catch {
      /* без сохранения */
    }
  }

  const color = (t: Item) => (t.categoryId ? catColor(catMap.get(t.categoryId)?.color) : 'var(--gray)')
  const row = (t: Item) => <TaskRow key={t.key} task={t} cat={t.categoryId ? catMap.get(t.categoryId) : undefined} today={today} now={now} onToggle={onToggle} onOpen={onOpen} onTomorrow={onTomorrow} />

  const step = (dir: number) => {
    if (mode === 'day') setSel(addDays(sel, dir))
    else if (mode === 'week') setSel(addDays(sel, dir * 7))
    else {
      const d = parseLocalDate(sel)
      const target = new Date(d.getFullYear(), d.getMonth() + dir, 1)
      setSel(toLocalDate(target))
    }
  }

  const selD = parseLocalDate(sel)
  const title =
    mode === 'month' ? `${MONTHS[selD.getMonth()]} ${selD.getFullYear()}`
    : mode === 'week' ? weekTitle(mondayOf(sel))
    : formatLong(sel)

  return (
    <div className="screen">
      <div className="row" style={{ margin: '14px 4px 14px' }}>
        <h1 style={{ margin: 0 }}>Календарь</h1>
        <span className="sp" />
        <button className="pill on" onClick={() => setSel(today)}><Icon name="cal" />Сегодня</button>
      </div>
      <div className="seg" role="tablist" aria-label="Вид календаря">
        {([['month', 'Месяц'], ['week', 'Неделя'], ['day', 'День']] as [Mode, string][]).map(([m, t]) => (
          <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{t}</button>
        ))}
      </div>
      <div className="mhead">
        <button aria-label="Назад" onClick={() => step(-1)}><Icon name="left" /></button>
        <b>{title}</b>
        <button aria-label="Вперёд" onClick={() => step(1)}><Icon name="right" /></button>
      </div>

      {mode === 'month' && <Month {...{ tasks, occs, sel, setSel, today, now, color }} onDayOpen={(d) => { setSel(d); setMode('day') }} />}
      {mode === 'week' && <Week {...{ tasks, occs, sel, today, now, color, onOpen, onCreate }} onDayOpen={(d) => { setSel(d); setMode('day') }} />}
      {mode === 'day' && <Day {...{ tasks, occs, sel, today, now, color, onOpen, onCreate, row }} />}

      {mode === 'month' && <DayList {...{ tasks, occs, sel, today, row, onCreate }} />}
    </div>
  )
}

function weekTitle(mon: string): string {
  const a = parseLocalDate(mon)
  const b = parseLocalDate(addDays(mon, 6))
  const m = (d: Date) => MONTHS[d.getMonth()].slice(0, 3).toLowerCase() + '.'
  return a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ${m(b)}` : `${a.getDate()} ${m(a)} – ${b.getDate()} ${m(b)}`
}

function useRange(tasks: Task[], occs: Occurrence[], from: string, to: string) {
  return useMemo(() => {
    const byDay = new Map<string, Item[]>()
    for (const it of expandRange(tasks, occs, from, to)) {
      if (it.status === 'cancelled') continue
      const list = byDay.get(it.date!) ?? []
      list.push(it)
      byDay.set(it.date!, list)
    }
    for (const list of byDay.values()) list.sort(compareTasks)
    return byDay
  }, [tasks, occs, from, to])
}

interface MonthProps {
  tasks: Task[]
  occs: Occurrence[]
  sel: string
  setSel: (d: string) => void
  today: string
  now: Date
  color: (t: Item) => string
  onDayOpen: (d: string) => void
}

function Month({ tasks, occs, sel, setSel, today, now, onDayOpen }: MonthProps) {
  const d = parseLocalDate(sel)
  const first = toLocalDate(new Date(d.getFullYear(), d.getMonth(), 1))
  const start = mondayOf(first)
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  const weeks = Math.ceil((((parseLocalDate(first).getDay() + 6) % 7) + daysInMonth) / 7)
  const end = addDays(start, weeks * 7 - 1)
  const byDay = useRange(tasks, occs, start, end)
  const t = nowTime(now)
  const lastTap = useRef<{ d: string; at: number } | null>(null)

  return (
    <div className="card" style={{ padding: '10px 8px 6px' }}>
      <div className="grid7">
        {WD.map((w) => <div key={w} className="wd">{w}</div>)}
        {Array.from({ length: weeks * 7 }, (_, i) => {
          const day = addDays(start, i)
          const out = parseLocalDate(day).getMonth() !== d.getMonth()
          const list = byDay.get(day) ?? []
          const late = list.some((x) => isOverdue(x, today, t))
          const allDone = list.length > 0 && list.every((x) => x.status === 'done')
          const dot = late ? 'var(--st-late)' : allDone ? 'var(--st-done)' : 'var(--accent)'
          return (
            <button
              key={day}
              className={`mc ${out ? 'out' : ''} ${day === today ? 'today' : ''} ${day === sel ? 'sel' : ''}`}
              aria-label={`${parseLocalDate(day).getDate()} ${MONTHS[parseLocalDate(day).getMonth()]}: ${list.length} ${plural(list.length, ['задача', 'задачи', 'задач'])}`}
              aria-pressed={day === sel}
              onClick={() => {
                // Двойное нажатие открывает день на шкале времени.
                const prev = lastTap.current
                if (prev && prev.d === day && Date.now() - prev.at < 350) onDayOpen(day)
                lastTap.current = { d: day, at: Date.now() }
                setSel(day)
              }}
            >
              <b>{parseLocalDate(day).getDate()}</b>
              <span className="d">{list.length > 0 && <i style={{ background: dot }} />}{list.length > 1 && <i style={{ background: dot }} />}{list.length > 2 && <i style={{ background: dot }} />}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function DayList({ tasks, occs, sel, today, row, onCreate }: { tasks: Task[]; occs: Occurrence[]; sel: string; today: string; row: (t: Item) => React.ReactNode; onCreate: (d: string, t: string | null) => void }) {
  const byDay = useRange(tasks, occs, sel, sel)
  const list = byDay.get(sel) ?? []
  const left = list.filter((t) => t.status === 'active').length
  return (
    <>
      <div className="ghead" style={{ marginTop: 16 }}>
        <h2>{sel === today ? 'Сегодня' : formatLong(sel)}</h2>
        <span className="n">· {list.length} {plural(list.length, ['задача', 'задачи', 'задач'])}{list.length ? `, осталось ${left}` : ''}</span>
      </div>
      {list.length > 0 && <div className="list">{list.map(row)}</div>}
      <button className="btn ghost" style={{ width: '100%', display: 'flex', justifyContent: 'center', gap: 6 }} onClick={() => onCreate(sel, null)}>
        <Icon name="plus" style={{ width: 20, height: 20 }} />Задача на {sel === today ? 'сегодня' : formatLong(sel).toLowerCase()}
      </button>
    </>
  )
}

interface GridProps {
  tasks: Task[]
  occs: Occurrence[]
  sel: string
  today: string
  now: Date
  color: (t: Item) => string
  onOpen: (t: Item) => void
  onCreate: (d: string, t: string | null) => void
}

const HOUR_H = 48
const W_FROM = 7
const W_TO = 23

function Week({ tasks, occs, sel, today, now, color, onOpen, onCreate, onDayOpen }: GridProps & { onDayOpen: (d: string) => void }) {
  const mon = mondayOf(sel)
  const days = Array.from({ length: 7 }, (_, i) => addDays(mon, i))
  const byDay = useRange(tasks, occs, mon, addDays(mon, 6))
  const hours = Array.from({ length: W_TO - W_FROM }, (_, i) => W_FROM + i)
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const allDay = days.map((d) => (byDay.get(d) ?? []).filter((t) => !t.time))

  return (
    <div className="card" style={{ padding: '10px 4px 8px' }}>
      <div className="wgrid" style={{ gridTemplateColumns: '34px repeat(7, minmax(0, 1fr))' }}>
        <div />
        {days.map((d) => (
          <button key={d} className={`wcol ${d === today ? 'sel' : ''}`} onClick={() => onDayOpen(d)} aria-label={`Открыть ${formatLong(d)}`}>
            <small>{weekdayShort(d)}</small>
            <b>{parseLocalDate(d).getDate()}</b>
          </button>
        ))}
        {allDay.some((l) => l.length) && (
          <>
            <div className="hh" style={{ height: 'auto', transform: 'none', paddingTop: 4 }}>весь<br />день</div>
            {allDay.map((list, i) => (
              <div key={i} style={{ padding: '2px 1px', display: 'grid', gap: 2, alignContent: 'start' }}>
                {list.slice(0, 2).map((t) => (
                  <button key={t.key} className="ev-chip" style={{ borderColor: color(t), opacity: t.status === 'done' ? 0.5 : 1 }} onClick={() => onOpen(t)}>{t.title}</button>
                ))}
                {list.length > 2 && <small className="muted" style={{ fontSize: 10, textAlign: 'center' }}>+{list.length - 2}</small>}
              </div>
            ))}
          </>
        )}
      </div>
      <div className="wgrid" style={{ gridTemplateColumns: '34px repeat(7, minmax(0, 1fr))', position: 'relative' }}>
        {hours.map((h) => (
          <div key={h} style={{ display: 'contents' }}>
            <div className="hh">{h}:00</div>
            {days.map((d) => (
              <button key={d} className="cell" aria-label={`Создать задачу ${formatLong(d)} в ${h}:00`} onClick={() => onCreate(d, fromMin(h * 60))} />
            ))}
          </div>
        ))}
        {days.map((d, col) =>
          layout((byDay.get(d) ?? []).filter((t) => t.time)).map(({ t, lane, lanes }) => {
            const s = Math.max(toMin(t.time!), W_FROM * 60)
            const e = Math.min(toMin(t.time!) + (t.durationMin ?? DEFAULT_DUR), W_TO * 60)
            if (e <= W_FROM * 60 || s >= W_TO * 60) return null
            const colW = `((100% - 34px) / 7)`
            return (
              <button key={t.key} className="ev" onClick={() => onOpen(t)}
                style={{
                  left: `calc(34px + ${colW} * ${col} + ${colW} / ${lanes} * ${lane} + 1px)`,
                  width: `calc(${colW} / ${lanes} - 2px)`,
                  top: ((s - W_FROM * 60) / 60) * HOUR_H + 1,
                  height: Math.max(((e - s) / 60) * HOUR_H - 2, 16),
                  borderColor: color(t),
                  background: mix(color(t), 22),
                  opacity: t.status === 'done' ? 0.55 : 1,
                  textDecoration: t.status === 'done' ? 'line-through' : undefined,
                }}>
                {t.title}
              </button>
            )
          }),
        )}
        {days.includes(today) && nowMin >= W_FROM * 60 && nowMin < W_TO * 60 && (
          <div className="nowline" style={{ top: ((nowMin - W_FROM * 60) / 60) * HOUR_H, left: `calc(34px + ((100% - 34px) / 7) * ${days.indexOf(today)})`, width: 'calc((100% - 34px) / 7)', right: 'auto' }} />
        )}
      </div>
      <div className="hint" style={{ textAlign: 'center' }}>Нажмите на пустое место, чтобы создать задачу на это время</div>
    </div>
  )
}

/** Раскладка пересекающихся задач по колонкам. */
function layout(list: Item[]): { t: Item; lane: number; lanes: number }[] {
  const items = [...list].sort((a, b) => toMin(a.time!) - toMin(b.time!))
  const res: { t: Item; lane: number; lanes: number; s: number; e: number }[] = []
  let cluster: typeof res = []
  let clusterEnd = -1
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((c) => c.lane + 1))
    for (const c of cluster) c.lanes = lanes
    cluster = []
  }
  for (const t of items) {
    const s = toMin(t.time!)
    const e = s + (t.durationMin ?? DEFAULT_DUR)
    if (s >= clusterEnd) flush()
    const used = new Set(cluster.filter((c) => c.e > s).map((c) => c.lane))
    let lane = 0
    while (used.has(lane)) lane++
    const r = { t, lane, lanes: 1, s, e }
    cluster.push(r)
    res.push(r)
    clusterEnd = Math.max(clusterEnd, e)
  }
  flush()
  return res
}

const D_FROM = 0
const D_TO = 24
const D_HOUR = 60
const FREE_FROM = 8 * 60
const FREE_TO = 22 * 60

function Day({ tasks, occs, sel, today, now, color, onOpen, onCreate, row }: GridProps & { row: (t: Item) => React.ReactNode }) {
  const byDay = useRange(tasks, occs, sel, sel)
  const list = byDay.get(sel) ?? []
  const timed = list.filter((t) => t.time)
  const untimed = list.filter((t) => !t.time)
  const scroller = useRef<HTMLDivElement>(null)
  const nowMin = now.getHours() * 60 + now.getMinutes()

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const first = timed.length ? Math.min(...timed.map((t) => toMin(t.time!))) : 8 * 60
    el.scrollTop = Math.max(0, ((Math.min(first, sel === today ? nowMin : first) - 60) / 60) * D_HOUR)
    // Прокручиваем при смене дня, а не на каждое изменение задач.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel])

  const placed = layout(timed)
  const overlaps = placed.filter((p) => p.lanes > 1)
  const free = freeSlots(timed)

  return (
    <>
      {overlaps.length > 0 && (
        <div className="warn" style={{ marginTop: 0, marginBottom: 10 }}>
          <Icon name="warn" />Пересекаются по времени: {overlaps.map((p) => `«${p.t.title}»`).slice(0, 3).join(', ')}
        </div>
      )}
      {untimed.length > 0 && (
        <>
          <div className="sect" style={{ marginTop: 0 }}>Без времени</div>
          <div className="list">{untimed.map(row)}</div>
        </>
      )}
      <div className="card" style={{ padding: '12px 10px 4px 6px' }}>
        <div ref={scroller} style={{ height: 'min(60dvh, 560px)', overflowY: 'auto', position: 'relative' }}>
          <div className="dline" style={{ position: 'relative', height: (D_TO - D_FROM) * D_HOUR }}>
            {Array.from({ length: D_TO - D_FROM }, (_, i) => (
              <div key={i} style={{ display: 'contents' }}>
                <div className="hh">{String(D_FROM + i).padStart(2, '0')}:00</div>
                <button className="cell" aria-label={`Создать задачу в ${D_FROM + i}:00`} onClick={() => onCreate(sel, fromMin((D_FROM + i) * 60))} />
              </div>
            ))}
            {free.map(([s, e]) => (
              <button key={s} className="free" style={{ left: 52, right: 4, top: (s / 60) * D_HOUR + 3, height: ((e - s) / 60) * D_HOUR - 6 }} onClick={() => onCreate(sel, fromMin(s))}>
                <Icon name="plus" />Свободно {fromMin(s)} – {fromMin(e)}
              </button>
            ))}
            {placed.map(({ t, lane, lanes }) => {
              const s = toMin(t.time!)
              const dur = t.durationMin ?? DEFAULT_DUR
              return (
                <button key={t.key} className="dev" onClick={() => onOpen(t)}
                  style={{
                    left: `calc(52px + (100% - 56px) / ${lanes} * ${lane})`,
                    width: `calc((100% - 56px) / ${lanes} - 4px)`,
                    top: (s / 60) * D_HOUR + 2,
                    height: Math.max((Math.min(dur, 24 * 60 - s) / 60) * D_HOUR - 4, 26),
                    borderColor: color(t),
                    background: mix(color(t), 22, 'var(--surface)'),
                    opacity: t.status === 'done' ? 0.6 : 1,
                  }}>
                  <span style={{ textDecoration: t.status === 'done' ? 'line-through' : undefined }}>{t.title}</span>
                  <small>{t.time} – {fromMin(Math.min(s + dur, 24 * 60 - 1))}{t.durationMin ? '' : ' · длительность не задана'}</small>
                </button>
              )
            })}
            {sel === today && <div className="nowline" style={{ top: (nowMin / 60) * D_HOUR, left: 46 }} />}
          </div>
        </div>
      </div>
      {list.length === 0 && <div className="hint" style={{ textAlign: 'center' }}>На этот день задач нет. Нажмите на время, чтобы добавить.</div>}
    </>
  )
}

/** Свободные окна от 30 минут в пределах 8:00–22:00. */
export function freeSlots(timed: Item[]): [number, number][] {
  const busy = timed
    .filter((t) => t.status === 'active')
    .map((t) => [toMin(t.time!), toMin(t.time!) + (t.durationMin ?? DEFAULT_DUR)] as [number, number])
    .sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  let cur = FREE_FROM
  for (const [s, e] of busy) {
    if (s - cur >= 30 && s > FREE_FROM) out.push([cur, Math.min(s, FREE_TO)])
    cur = Math.max(cur, e)
    if (cur >= FREE_TO) break
  }
  if (FREE_TO - cur >= 30) out.push([cur, FREE_TO])
  return out.filter(([s, e]) => e - s >= 30)
}
