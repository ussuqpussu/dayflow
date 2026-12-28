import { useMemo, useState } from 'react'
import { addDays, diffDays, formatLong, formatRelative, nowTime, parseLocalDate, plural, weekdayShort } from '../domain/dates'
import { compareTasks, groupTasks, isOverdue, matchesQuery, summarizeDay, type GroupKey } from '../domain/tasks'
import { expandRange, homeItems, type Item } from '../domain/expand'
import type { Category, Occurrence, Task } from '../domain/types'
import { Icon } from './Icon'
import { countActive, matchesFilters, NO_FILTERS, type Filters } from '../domain/filters'
import { FiltersSheet } from './FiltersSheet'
import { ReviewSheet } from './ReviewSheet'
import { TaskRow } from './TaskRow'

interface Props {
  tasks: Task[]
  occs: Occurrence[]
  cats: Category[]
  today: string
  now: Date
  onToggle: (t: Item) => void
  onOpen: (t: Item) => void
  onTomorrow: (t: Item) => void
  /** Перенести все просроченные на сегодня. */
  onOverdueToday: (list: Item[]) => void
  onReminders: () => void
  backupDue: boolean
  backupDays: number | null
  onBackup: () => void
}

const COLLAPSE_KEY = 'dayflow.collapsed'

function readCollapsed(): GroupKey[] {
  try {
    const v = JSON.parse(localStorage.getItem(COLLAPSE_KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

const FILTERS_KEY = 'dayflow.filters'

function readFilters(): Filters {
  try {
    const v = JSON.parse(localStorage.getItem(FILTERS_KEY) ?? 'null') as Partial<Filters> | null
    return v ? { ...NO_FILTERS, ...v } : NO_FILTERS
  } catch {
    return NO_FILTERS
  }
}

/** Плоский список задач под фильтрами, с кнопками «Изменить» и «Сбросить». */
function FilteredList({ items, filters, today, now, row, query, catName, onReset, onEdit }: {
  items: Item[]; filters: Filters; today: string; now: Date; row: (t: Item) => React.ReactNode; query: string
  catName: (id: string | null) => string | undefined; onReset: () => void; onEdit: () => void
}) {
  const list = items.filter((t) => matchesFilters(t, filters, today, now) && matchesQuery(t, query, catName(t.categoryId))).sort(compareTasks)
  return (
    <>
      <div className="row" style={{ margin: '14px 4px 10px' }}>
        <h2>Найдено</h2><span className="muted" style={{ font: '600 17px var(--font-rounded)' }}>{list.length}</span>
        <span className="sp" />
        <button className="pill" onClick={onEdit}>Изменить</button>
        <button className="pill on" onClick={onReset}>Сбросить</button>
      </div>
      {list.length ? <div className="list">{list.map(row)}</div> : <div className="empty"><b>Ничего не найдено</b>Попробуйте ослабить фильтры</div>}
    </>
  )
}

/** С этого часа предлагаем вечерний разбор. */
const REVIEW_FROM_HOUR = 18
const REVIEW_KEY = 'dayflow.review.hidden'

function readReviewHidden(): string | null {
  try {
    return localStorage.getItem(REVIEW_KEY)
  } catch {
    return null
  }
}

function greeting(h: number): string {
  if (h < 5) return 'Доброй ночи!'
  if (h < 12) return 'Доброе утро!'
  if (h < 18) return 'Добрый день!'
  return 'Добрый вечер!'
}

export function Home({ tasks, occs, cats, today, now, onToggle, onOpen, onTomorrow, onOverdueToday, onReminders, backupDue, backupDays, onBackup }: Props) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<GroupKey[]>(readCollapsed)
  const [filters, setFilters] = useState<Filters>(readFilters)
  const [showFilters, setShowFilters] = useState(false)
  const nFilters = countActive(filters)
  const saveFilters = (f: Filters) => {
    setFilters(f)
    try {
      localStorage.setItem(FILTERS_KEY, JSON.stringify(f))
    } catch {
      /* без сохранения */
    }
  }
  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats])

  const items = useMemo(() => homeItems(tasks, occs, today), [tasks, occs, today])
  const visible = useMemo(
    () => items.filter((t) => matchesQuery(t, query, t.categoryId ? catMap.get(t.categoryId)?.name : undefined)),
    [items, query, catMap],
  )
  const groups = useMemo(() => groupTasks(visible, today, now) as { key: GroupKey; title: string; tasks: Item[] }[], [visible, today, now])
  const sum = useMemo(() => summarizeDay(items, today, now), [items, today, now])
  const reminderCount = useMemo(
    () => tasks.filter((t) => t.deletedAt === null && t.status === 'active' && t.reminders.length > 0 && t.date !== null && t.date >= today).length,
    [tasks, today],
  )

  // Лента: неделя с понедельника, в которую попадает сегодня.
  const weekStart = addDays(today, -((parseLocalDate(today).getDay() + 6) % 7))
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const weekItems = useMemo(() => expandRange(tasks, occs, weekStart, addDays(weekStart, 6)), [tasks, occs, weekStart])
  const countOn = (d: string) => weekItems.filter((t) => t.status !== 'cancelled' && t.date === d).length

  const toggleGroup = (k: GroupKey) => {
    const next = collapsed.includes(k) ? collapsed.filter((x) => x !== k) : [...collapsed, k]
    setCollapsed(next)
    try {
      localStorage.setItem(COLLAPSE_KEY, JSON.stringify(next))
    } catch {
      /* без сохранения */
    }
  }

  const row = (t: Item) => <TaskRow key={t.key} task={t} cat={t.categoryId ? catMap.get(t.categoryId) : undefined} today={today} now={now} onToggle={onToggle} onOpen={onOpen} onTomorrow={onTomorrow} />
  // Вечером предлагаем разобрать то, что не успели. «Скрыть» действует до завтра.
  const [review, setReview] = useState(false)
  const [reviewHidden, setReviewHidden] = useState(readReviewHidden)
  const unfinished = useMemo(() => items.filter((t) => t.status === 'active' && (t.date === today || isOverdue(t, today, nowTime(now)))).sort(compareTasks), [items, today, now])
  const offerReview = now.getHours() >= REVIEW_FROM_HOUR && unfinished.length > 0 && reviewHidden !== today
  const hideReview = () => {
    setReviewHidden(today)
    try {
      localStorage.setItem(REVIEW_KEY, today)
    } catch {
      /* без сохранения */
    }
  }
  const pct = sum.total ? Math.round((sum.done / sum.total) * 100) : 0
  const dayTasks = picked
    ? expandRange(tasks, occs, picked, picked).filter((t) => t.status !== 'cancelled' && matchesQuery(t, query)).sort(compareTasks)
    : []

  return (
    <div className="screen">
      <div className="topbar">
        <label className="search">
          <Icon name="search" />
          <span className="sr">Поиск задач</span>
          <input type="search" placeholder="Поиск задач" value={query} onChange={(e) => setQuery(e.target.value)} enterKeyHint="search" />
        </label>
        <button className="round" aria-label={`Фильтры${nFilters ? `: ${nFilters}` : ''}`} onClick={() => setShowFilters(true)}>
          <Icon name="sub" />
          {nFilters > 0 && <span className="badge" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>{nFilters}</span>}
        </button>
        <button className="round" aria-label={`Напоминания: ${reminderCount}`} onClick={onReminders}>
          <Icon name="bell" />
          {reminderCount > 0 && <span className="badge">{reminderCount}</span>}
        </button>
      </div>

      {!query && !nFilters && (
        <>
          {backupDue && (
            <div className="banner" style={{ marginTop: 12 }}>
              <div className="tx">
                <b>{backupDays === null ? 'Сохраните резервную копию' : `Копии не было ${backupDays} ${plural(backupDays, ['день', 'дня', 'дней'])}`}</b>
                Задачи хранятся только на этом устройстве
              </div>
              <button className="wbtn" onClick={onBackup}>Сохранить</button>
            </div>
          )}
          <div className="card hero" style={{ marginTop: 12 }}>
            <div className="date">{formatLong(today)}</div>
            <div className="hi">
              {greeting(now.getHours())}
              <br />
              {sum.total ? `Сегодня ${sum.total} ${plural(sum.total, ['задача', 'задачи', 'задач'])}` : 'На сегодня задач нет'}
            </div>
            <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Выполнено за день">
              <i style={{ width: `${pct}%` }} />
            </div>
            <div className="stats4">
              <div className="tile"><b>{sum.total}</b><span>всего</span></div>
              <div className="tile"><b style={{ color: 'var(--tx-done)' }}>{sum.done}</b><span>готово</span></div>
              <div className="tile"><b>{sum.left}</b><span>осталось</span></div>
              <div className="tile"><b style={{ color: sum.overdue ? 'var(--tx-late)' : undefined }}>{sum.overdue}</b><span>просроч.</span></div>
            </div>
          </div>

          {offerReview && (
            <div className="card review-offer">
              <div className="tx"><b>Разобрать день</b>Не закрыто: {unfinished.length}. Решите, что на завтра</div>
              <button className="pill on" onClick={() => setReview(true)}>Разобрать</button>
              <button className="rx" aria-label="Скрыть до завтра" onClick={hideReview}><Icon name="x" /></button>
            </div>
          )}

          <div className="strip">
            {days.map((d) => {
              const n = countOn(d)
              const on = picked ? picked === d : d === today
              return (
                <button key={d} className={`day ${on ? 'on' : ''}`} onClick={() => setPicked(picked === d || d === today ? null : d)} aria-pressed={on} aria-label={`${formatRelative(d, today)}: ${n} ${plural(n, ['задача', 'задачи', 'задач'])}`}>
                  <small>{weekdayShort(d)}</small>
                  <b>{parseLocalDate(d).getDate()}</b>
                  <div className="dots">{Array.from({ length: Math.min(n, 3) }, (_, i) => <i key={i} />)}</div>
                </button>
              )
            })}
          </div>
        </>
      )}

      {nFilters > 0 ? (
        <FilteredList items={items} filters={filters} today={today} now={now} row={row} query={query} catName={(id) => (id ? catMap.get(id)?.name : undefined)}
          onReset={() => saveFilters(NO_FILTERS)} onEdit={() => setShowFilters(true)} />
      ) : picked && !query ? (
        <>
          <button className="ghead" onClick={() => setPicked(null)}>
            <h2>{formatLong(picked)}</h2>
            <span className="n">{dayTasks.length}</span>
            <span className="chev link" style={{ fontSize: 15 }}>{diffDays(today, picked) !== 0 ? 'Сегодня' : ''}</span>
          </button>
          {dayTasks.length ? <div className="list">{dayTasks.map(row)}</div> : <div className="empty">На этот день задач нет</div>}
        </>
      ) : groups.length === 0 ? (
        <div className="empty">
          <b>{query ? 'Ничего не найдено' : 'Задач пока нет'}</b>
          {query ? 'Попробуйте другое слово' : 'Нажмите «+», чтобы добавить первую'}
        </div>
      ) : (
        groups.map((g) => {
          const closed = collapsed.includes(g.key) && !query
          return (
            <section key={g.key}>
              <div className="gline">
              <button className={`ghead ${closed ? 'closed' : ''}`} onClick={() => toggleGroup(g.key)} aria-expanded={!closed}>
                <h2 className={g.key === 'overdue' ? 'red' : ''}>{g.title}</h2>
                <span className="n">{g.tasks.length}</span>
                <span className="chev"><Icon name="chev" /></span>
              </button>
              {g.key === 'overdue' && !query && <button className="pill" onClick={() => onOverdueToday(g.tasks)}>Всё на сегодня</button>}
              </div>
              {!closed && <div className="list">{g.tasks.map(row)}</div>}
            </section>
          )
        })
      )}
      {review && <ReviewSheet items={unfinished} tasks={tasks} occs={occs} today={today} now={now} onClose={() => setReview(false)} />}
      {showFilters && <FiltersSheet value={filters} cats={cats} onClose={() => setShowFilters(false)} onApply={(f) => { saveFilters(f); setShowFilters(false) }} />}
    </div>
  )
}
