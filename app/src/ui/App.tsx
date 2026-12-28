import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { expandRange, asItem, type Item } from '../domain/expand'
import type { TaskDraft } from '../domain/tasks'
import { postpone, setDone } from './actions'
import { addDays } from '../domain/dates'
import { deadlinePassed } from '../domain/postpone'
import { Calendar } from './Calendar'
import { Home } from './Home'
import { Stats } from './Stats'
import { Icon } from './Icon'
import { backupOverdue, useBackupAge } from './Backup'
import { More, type MoreSub } from './More'
import { TaskDetails } from './TaskDetails'
import { Layer, type LayerHandle } from './Layer'
import { captureRows, playRows } from './motion'
import { TaskSheet } from './TaskSheet'
import { scheduleSync, syncSchedule } from './push'
import { listenNativeTaps } from './native'
import { scheduleWidgetSync, syncWidget } from './widgetSync'
import { scheduleCloudSync, syncNow } from '../sync/sync'
import { repo, useCategories, useNow, useOccurrences, useTasks } from './store'

type Tab = 'home' | 'cal' | 'stats' | 'more'

interface Toast {
  id: number
  text: string
  undo?: () => void
}

/** Открытая задача: id и, для повторения, его исходная дата. */
interface OpenRef {
  id: string
  orig: string | null
}

export function App() {
  const tasks = useTasks()
  const occs = useOccurrences()
  const cats = useCategories()
  const { now, today } = useNow()
  const [tab, setTab] = useState<Tab>('home')
  const [open, setOpen] = useState<OpenRef | null>(null)
  const [sheet, setSheet] = useState<null | { ref: OpenRef | null; preset?: Partial<TaskDraft> }>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const [calSel, setCalSel] = useState(today)
  const [moreSub, setMoreSub] = useState<MoreSub>(null)
  const backupAge = useBackupAge()
  const timer = useRef<number | undefined>(undefined)

  // Чистим корзину от задач старше 30 дней при запуске.
  useEffect(() => { void repo.purgeTrash() }, [])

  // Открытие задачи из уведомления: ?open=<id>&orig=<дата повторения>.
  const [fromPush, setFromPush] = useState(false)
  useEffect(() => {
    const openFromUrl = (href: string) => {
      const u = new URL(href, location.origin)
      const id = u.searchParams.get('open')
      if (!id) return
      setOpen({ id, orig: u.searchParams.get('orig') })
      setFromPush(true)
      history.replaceState(null, '', import.meta.env.BASE_URL)
    }
    openFromUrl(location.href)
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'open' && typeof e.data.url === 'string') openFromUrl(e.data.url)
    }
    navigator.serviceWorker?.addEventListener('message', onMsg)
    // .exe присылает нажатие на уведомление через postMessage, .apk — через плагин уведомлений.
    const onWinMsg = (e: MessageEvent) => {
      if (e.source === window) onMsg(e)
    }
    window.addEventListener('message', onWinMsg)
    void listenNativeTaps(openFromUrl)
    const onVis = () => {
      if (document.visibilityState !== 'visible') return
      void syncNow()
      void syncSchedule()
      void syncWidget()
    }
    document.addEventListener('visibilitychange', onVis)
    const onOnline = () => void syncNow()
    window.addEventListener('online', onOnline)
    void syncNow()
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onMsg)
      window.removeEventListener('message', onWinMsg)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('online', onOnline)
    }
  }, [])

  // Строки после выполнения задачи плавно переезжают на новые места.
  useLayoutEffect(() => { playRows() }, [tasks, occs])
  const layer = useRef<LayerHandle>(null)

  // Любое изменение задач пересчитывает расписание напоминаний и значок (с задержкой, без лишних запросов).
  useEffect(() => {
    if (tasks && occs) {
      scheduleSync()
      scheduleWidgetSync()
      scheduleCloudSync()
    }
  }, [tasks, occs])

  const notify = (text: string, undo?: () => void) => {
    window.clearTimeout(timer.current)
    setToast({ id: Date.now(), text, undo })
    timer.current = window.setTimeout(() => setToast(null), 5000)
  }

  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats])

  /** Находит актуальное состояние элемента (после правок в базе). */
  const resolve = (ref: OpenRef | null): Item | null => {
    if (!ref || !tasks || !occs) return null
    const t = tasks.find((x) => x.id === ref.id)
    if (!t) return null
    if (!ref.orig || !t.repeat) return asItem(t)
    const exact = expandRange([t], occs, ref.orig, ref.orig).find((x) => x.occ?.originalDate === ref.orig)
    if (exact) return exact
    // Повторение перенесено на другую дату — ищем его по исходной дате в широком окне.
    const ex = occs.find((o) => o.taskId === t.id && o.originalDate === ref.orig)
    if (ex?.date) return expandRange([t], occs, ex.date, ex.date).find((x) => x.occ?.originalDate === ref.orig) ?? null
    return null
  }

  const refOf = (it: Item): OpenRef => ({ id: it.id, orig: it.occ?.originalDate ?? null })
  const openItem = (it: Item) => setOpen(refOf(it))

  const toggle = (it: Item) => {
    if (it.repeat && !it.occ) return openItem(it)
    const done = it.status !== 'done'
    captureRows()
    setDone(it, done).then(
      () => notify(done ? `Выполнено: ${it.title}` : 'Возвращена в работу', () => void setDone(it, !done)),
      (e: Error) => notify(`Ошибка: ${e.message}`),
    )
  }

  const fail = (e: Error) => notify(`Ошибка: ${e.message}`)

  const toTomorrow = (it: Item) => {
    if (!tasks || !occs) return
    captureRows()
    postpone([it], 'tomorrow', { tasks, occs, today, now: new Date() }).then(({ undo, skipped }) => {
      const text = skipped ? `Пропущено: ${it.title}. Завтра оно и так есть` : deadlinePassed(it, addDays(today, 1)) ? `На завтра: ${it.title}. Крайний срок раньше` : `На завтра: ${it.title}`
      notify(text, () => void undo())
    }, fail)
  }

  /** Все просроченные на сегодня. Те, у кого прошёл крайний срок, остаются: перенос даты его не изменит. */
  const overdueToday = (list: Item[]) => {
    if (!tasks || !occs) return
    const movable = list.filter((it) => !deadlinePassed(it, today))
    const stuck = list.length - movable.length
    if (!movable.length) return notify('У этих задач прошёл крайний срок. Измените его в самой задаче')
    captureRows()
    postpone(movable, 'today', { tasks, occs, today, now: new Date() }).then(({ undo, moved, skipped }) => {
      const parts = [`Перенесено: ${moved}`]
      if (skipped) parts.push(`снято повторов: ${skipped}`)
      if (stuck) parts.push(`с прошедшим крайним сроком: ${stuck}`)
      notify(parts.join(', '), () => void undo())
    }, fail)
  }

  // Клавиши на ПК: Ctrl+N — новая задача, Ctrl+1…4 — разделы. Не мешают вводу в открытой шторке.
  useEffect(() => {
    const tabs: Tab[] = ['home', 'cal', 'stats', 'more']
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('.sheet')) return
      const k = e.key.toLowerCase()
      if (k === 'n' || k === 'т') {
        e.preventDefault()
        setSheet({ ref: null, preset: { date: today } })
      } else if (['1', '2', '3', '4'].includes(k)) {
        e.preventDefault()
        setOpen(null)
        setTab(tabs[Number(k) - 1])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [today])

  // Окно шире 1200 px: список и открытая задача рядом, как в почте.
  const split = useSyncExternalStore(
    (cb) => { const mq = matchMedia('(min-width: 1200px)'); mq.addEventListener('change', cb); return () => mq.removeEventListener('change', cb) },
    () => matchMedia('(min-width: 1200px)').matches,
  )

  if (!tasks || !occs) return <div className="screen"><div className="empty">Загрузка…</div></div>

  const opened = resolve(open)
  let content
  let detail = null
  // Рядом со списком задача открывается только на Главной и в Календаре.
  const paired = split && (tab === 'home' || tab === 'cal')
  if (open && opened) {
    detail = (
      <TaskDetails
        key={opened.key}
        item={opened}
        cat={opened.categoryId ? catMap.get(opened.categoryId) : undefined}
        occs={occs}
        today={today}
        now={now}
        fromPush={fromPush}
        onBack={() => { if (paired || !layer.current) { setOpen(null); setFromPush(false) } else layer.current.close() }}
        onEdit={() => setSheet({ ref: refOf(opened) })}
        onGone={() => { if (paired || !layer.current) { setOpen(null); setFromPush(false) } else layer.current.close() }}
        notify={notify}
      />
    )
  }
  if (tab === 'home') {
    content = <Home tasks={tasks} occs={occs} cats={cats} today={today} now={now} onToggle={toggle} onOpen={openItem} onTomorrow={toTomorrow} onOverdueToday={overdueToday} onReminders={() => { setMoreSub('notify'); setTab('more') }}
      backupDue={backupAge.loaded && backupOverdue(backupAge.days) && tasks.some((t) => t.deletedAt === null)}
      backupDays={backupAge.days} onBackup={() => { setMoreSub('backup'); setTab('more') }} />
  } else if (tab === 'cal') {
    content = (
      <Calendar tasks={tasks} occs={occs} cats={cats} today={today} now={now} onToggle={toggle} onOpen={openItem} onTomorrow={toTomorrow}
        onCreate={(date, time) => setSheet({ ref: null, preset: { date, time } })} sel={calSel} setSel={setCalSel} />
    )
  } else if (tab === 'more') {
    content = <More tasks={tasks} cats={cats} today={today} now={now} onToggle={toggle} onOpen={openItem} notify={notify} sub={moreSub} setSub={setMoreSub} />
  } else {
    content = <Stats tasks={tasks} occs={occs} cats={cats} today={today} />
  }

  const tabBtn = (id: Tab, icon: string, label: string) => (
    <button className={`tab ${tab === id ? 'on' : ''}`} onClick={() => { setOpen(null); if (id === 'more' && tab === 'more') setMoreSub(null); setTab(id) }} aria-current={tab === id ? 'page' : undefined}>
      <Icon name={icon} />{label}
    </button>
  )

  const sheetItem = sheet?.ref ? resolve(sheet.ref) : null


  return (
    <>
      {paired ? (
        <main className="split">
          <div className="split-list"><div className="tabview" key={tab}>{content}</div></div>
          <aside className="split-pane" aria-label="Задача">
            {detail ?? <div className="pane-empty"><Icon name="list" /><b>Задача не выбрана</b><span>Нажмите на задачу в списке, чтобы увидеть подробности</span></div>}
          </aside>
        </main>
      ) : (
        <main><div className="tabview" key={tab}>{content}</div></main>
      )}
      {detail && !paired && open && (
        <Layer key={`${open.id}|${open.orig ?? ''}`} ref={layer} label="Задача" onClose={() => { setOpen(null); setFromPush(false) }}>{detail}</Layer>
      )}
      <nav className="tabbar" aria-label="Разделы">
        <div className="side-brand" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={28} height={28} />DayFlow</div>
        {tabBtn('home', 'list', 'Главная')}
        {tabBtn('cal', 'cal', 'Календарь')}
        <button className="fab" aria-label="Новая задача" onClick={() => setSheet({ ref: null, preset: { date: today } })}><Icon name="plus" /><span className="fab-l">Новая задача</span><kbd>Ctrl+N</kbd></button>
        {tabBtn('stats', 'chart', 'Статистика')}
        {tabBtn('more', 'dots', 'Ещё')}
      </nav>
      {sheet && (
        <TaskSheet
          key={sheetItem?.key ?? 'new'}
          task={sheetItem}
          preset={sheet.preset}
          cats={cats}
          tasks={tasks}
          occs={occs}
          today={today}
          onClose={() => setSheet(null)}
          onSaved={(t, created) => {
            setSheet(null)
            notify(created ? `Создано: ${t.title}` : 'Сохранено')
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          <span>{toast.text}</span>
          {toast.undo && <button className="btn" onClick={() => { toast.undo?.(); setToast(null) }}>Отменить</button>}
        </div>
      )}
    </>
  )
}
