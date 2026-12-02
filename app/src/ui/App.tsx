import { useEffect, useMemo, useRef, useState } from 'react'
import { expandRange, asItem, type Item } from '../domain/expand'
import type { TaskDraft } from '../domain/tasks'
import { setDone } from './actions'
import { Calendar } from './Calendar'
import { Home } from './Home'
import { Icon } from './Icon'
import { backupOverdue, useBackupAge } from './Backup'
import { More, type MoreSub } from './More'
import { TaskDetails } from './TaskDetails'
import { TaskSheet } from './TaskSheet'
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
    setDone(it, done).then(
      () => notify(done ? `Выполнено: ${it.title}` : 'Возвращена в работу', () => void setDone(it, !done)),
      (e: Error) => notify(`Ошибка: ${e.message}`),
    )
  }

  if (!tasks || !occs) return <div className="screen"><div className="empty">Загрузка…</div></div>

  const opened = resolve(open)
  let content
  if (open && opened) {
    content = (
      <TaskDetails
        key={opened.key}
        item={opened}
        cat={opened.categoryId ? catMap.get(opened.categoryId) : undefined}
        occs={occs}
        today={today}
        now={now}
        onBack={() => setOpen(null)}
        onEdit={() => setSheet({ ref: refOf(opened) })}
        onGone={() => setOpen(null)}
        notify={notify}
      />
    )
  } else if (tab === 'home') {
    content = <Home tasks={tasks} occs={occs} cats={cats} today={today} now={now} onToggle={toggle} onOpen={openItem} onReminders={() => setTab('more')}
      backupDue={backupAge.loaded && backupOverdue(backupAge.days) && tasks.some((t) => t.deletedAt === null)}
      backupDays={backupAge.days} onBackup={() => { setMoreSub('backup'); setTab('more') }} />
  } else if (tab === 'cal') {
    content = (
      <Calendar tasks={tasks} occs={occs} cats={cats} today={today} now={now} onToggle={toggle} onOpen={openItem}
        onCreate={(date, time) => setSheet({ ref: null, preset: { date, time } })} sel={calSel} setSel={setCalSel} />
    )
  } else if (tab === 'more') {
    content = <More tasks={tasks} cats={cats} today={today} now={now} onToggle={toggle} onOpen={openItem} notify={notify} sub={moreSub} setSub={setMoreSub} />
  } else {
    content = (
      <div className="screen">
        <h1>Статистика</h1>
        <div className="card empty">
          <b>Будет на следующем этапе</b>
          Статистика по журналу выполнения — отдельный этап.
        </div>
      </div>
    )
  }

  const tabBtn = (id: Tab, icon: string, label: string) => (
    <button className={`tab ${tab === id && !opened ? 'on' : ''}`} onClick={() => { setOpen(null); if (id === 'more' && tab === 'more') setMoreSub(null); setTab(id) }} aria-current={tab === id && !opened ? 'page' : undefined}>
      <Icon name={icon} />{label}
    </button>
  )

  const sheetItem = sheet?.ref ? resolve(sheet.ref) : null

  return (
    <>
      <main>{content}</main>
      <nav className="tabbar" aria-label="Разделы">
        {tabBtn('home', 'list', 'Главная')}
        {tabBtn('cal', 'cal', 'Календарь')}
        <button className="fab" aria-label="Новая задача" onClick={() => setSheet({ ref: null, preset: { date: today } })}><Icon name="plus" /></button>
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
