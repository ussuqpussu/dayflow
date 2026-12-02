import { useEffect, useMemo, useRef, useState } from 'react'
import type { TaskDraft } from '../domain/tasks'
import type { Task } from '../domain/types'
import { Home } from './Home'
import { Icon } from './Icon'
import { More } from './More'
import { TaskDetails } from './TaskDetails'
import { TaskSheet } from './TaskSheet'
import { repo, useCategories, useNow, useTasks } from './store'

type Tab = 'home' | 'cal' | 'stats' | 'more'

interface Toast {
  id: number
  text: string
  undo?: () => void
}

export function App() {
  const tasks = useTasks()
  const cats = useCategories()
  const { now, today } = useNow()
  const [tab, setTab] = useState<Tab>('home')
  const [openId, setOpenId] = useState<string | null>(null)
  const [sheet, setSheet] = useState<null | { taskId: string | null; preset?: Partial<TaskDraft> }>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const timer = useRef<number | undefined>(undefined)

  // Чистим корзину от задач старше 30 дней при запуске.
  useEffect(() => { void repo.purgeTrash() }, [])

  const notify = (text: string, undo?: () => void) => {
    window.clearTimeout(timer.current)
    setToast({ id: Date.now(), text, undo })
    timer.current = window.setTimeout(() => setToast(null), 5000)
  }

  const byId = useMemo(() => new Map((tasks ?? []).map((t) => [t.id, t])), [tasks])
  const open = openId ? byId.get(openId) : undefined
  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats])

  const toggle = (t: Task) => {
    const done = t.status !== 'done'
    repo.setDone(t.id, done).then(
      () => notify(done ? `Выполнено: ${t.title}` : 'Возвращена в работу', () => void repo.setDone(t.id, !done)),
      (e: Error) => notify(`Ошибка: ${e.message}`),
    )
  }

  if (!tasks) return <div className="screen"><div className="empty">Загрузка…</div></div>

  let content
  if (open) {
    content = (
      <TaskDetails
        task={open}
        cat={open.categoryId ? catMap.get(open.categoryId) : undefined}
        today={today}
        now={now}
        onBack={() => setOpenId(null)}
        onEdit={() => setSheet({ taskId: open.id })}
        onDeleted={(t) => { setOpenId(null); notify('Задача в корзине', () => void repo.restoreTask(t.id)) }}
        notify={notify}
      />
    )
  } else if (tab === 'home') {
    content = <Home tasks={tasks} cats={cats} today={today} now={now} onToggle={toggle} onOpen={(t) => setOpenId(t.id)} onReminders={() => setTab('more')} />
  } else if (tab === 'more') {
    content = <More tasks={tasks} cats={cats} today={today} now={now} onToggle={toggle} onOpen={(t) => setOpenId(t.id)} notify={notify} />
  } else {
    content = (
      <div className="screen">
        <h1>{tab === 'cal' ? 'Календарь' : 'Статистика'}</h1>
        <div className="card empty">
          <b>Будет на следующем этапе</b>
          {tab === 'cal' ? 'Календарь (месяц, неделя, день) и повторяющиеся задачи — этап 3.' : 'Статистика по журналу выполнения — отдельный этап.'}
        </div>
      </div>
    )
  }

  const tabBtn = (id: Tab, icon: string, label: string) => (
    <button className={`tab ${tab === id && !open ? 'on' : ''}`} onClick={() => { setOpenId(null); setTab(id) }} aria-current={tab === id && !open ? 'page' : undefined}>
      <Icon name={icon} />{label}
    </button>
  )

  return (
    <>
      <main>{content}</main>
      <nav className="tabbar" aria-label="Разделы">
        {tabBtn('home', 'list', 'Главная')}
        {tabBtn('cal', 'cal', 'Календарь')}
        <button className="fab" aria-label="Новая задача" onClick={() => setSheet({ taskId: null, preset: { date: today } })}><Icon name="plus" /></button>
        {tabBtn('stats', 'chart', 'Статистика')}
        {tabBtn('more', 'dots', 'Ещё')}
      </nav>
      {sheet && (
        <TaskSheet
          key={sheet.taskId ?? 'new'}
          task={sheet.taskId ? byId.get(sheet.taskId) ?? null : null}
          preset={sheet.preset}
          cats={cats}
          tasks={tasks}
          today={today}
          onClose={() => setSheet(null)}
          onSaved={(t, created) => { setSheet(null); notify(created ? `Создано: ${t.title}` : 'Сохранено') }}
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
