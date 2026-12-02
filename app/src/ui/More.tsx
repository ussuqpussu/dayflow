import { useEffect, useMemo, useState } from 'react'
import { requestPersistentStorage } from '../db/db'
import { formatRelative, toLocalDate } from '../domain/dates'
import { asItem, type Item } from '../domain/expand'
import { compareTasks } from '../domain/tasks'
import { CATEGORY_COLORS, type Category, type Task } from '../domain/types'
import { BackupScreen } from './Backup'
import { Icon } from './Icon'
import { NotificationsScreen } from './Notifications'
import { SyncScreen } from './SyncScreen'
import { WidgetsScreen } from './Widgets'
import { measureViewport } from './viewport'
import { TaskRow } from './TaskRow'
import { ACCENTS, ACCENT_SWATCH, repo, useAppearance, type ThemeChoice } from './store'

export type MoreSub = null | 'all' | 'archive' | 'trash' | 'cats' | 'look' | 'about' | 'backup' | 'notify' | 'widgets' | 'sync'
type Sub = MoreSub

interface Props {
  tasks: Task[]
  cats: Category[]
  today: string
  now: Date
  onToggle: (t: Item) => void
  onOpen: (t: Item) => void
  notify: (text: string, undo?: () => void) => void
  sub: Sub
  setSub: (s: Sub) => void
}

const Back = ({ onClick, title }: { onClick: () => void; title: string }) => (
  <>
    <div className="row" style={{ margin: '6px 0 0' }}><button className="back" onClick={onClick}><Icon name="left" />Ещё</button></div>
    <h1 style={{ marginTop: 8 }}>{title}</h1>
  </>
)

export function More(props: Props) {
  const { tasks, cats, today, now, onToggle, onOpen, notify } = props
  const { sub, setSub } = props
  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats])
  const live = tasks.filter((t) => t.deletedAt === null)
  const trash = tasks.filter((t) => t.deletedAt !== null).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
  const archive = live.filter((t) => t.status !== 'active').sort((a, b) => (b.completedAt ?? b.updatedAt) - (a.completedAt ?? a.updatedAt))
  const row = (t: Task) => <TaskRow key={t.id} task={asItem(t)} cat={t.categoryId ? catMap.get(t.categoryId) : undefined} today={today} now={now} onToggle={onToggle} onOpen={onOpen} />
  const back = () => setSub(null)

  if (sub === 'all') {
    const list = live.filter((t) => t.status !== 'cancelled').sort(compareTasks)
    return <div className="screen"><Back onClick={back} title="Все задачи" />{list.length ? <div className="list">{list.map(row)}</div> : <div className="empty">Задач нет</div>}</div>
  }
  if (sub === 'archive') {
    return <div className="screen"><Back onClick={back} title="Архив" /><div className="hint" style={{ marginBottom: 10 }}>Выполненные и отменённые задачи.</div>{archive.length ? <div className="list">{archive.map(row)}</div> : <div className="empty">Архив пуст</div>}</div>
  }
  if (sub === 'trash') return <Trash tasks={trash} today={today} onBack={back} notify={notify} />
  if (sub === 'cats') return <Categories cats={cats} tasks={live} onBack={back} notify={notify} />
  if (sub === 'look') return <Look onBack={back} />
  if (sub === 'about') return <About onBack={back} />
  if (sub === 'backup') return <BackupScreen onBack={back} notify={notify} />
  if (sub === 'notify') return <NotificationsScreen cats={cats} onBack={back} notify={notify} />
  if (sub === 'widgets') return <WidgetsScreen onBack={back} notify={notify} />
  if (sub === 'sync') return <SyncScreen onBack={back} notify={notify} />

  const mi = (icon: string, color: string, title: string, value: string | number | null, go: Sub) => (
    <button className="mi press" onClick={() => setSub(go)}>
      <span className="ico c" style={{ background: color }}><Icon name={icon} /></span>
      {title}
      <span className="v">{value !== null && value !== '' && <em>{value}</em>}<Icon name="right" /></span>
    </button>
  )
  return (
    <div className="screen">
      <h1>Ещё</h1>
      <div className="menu">
        {mi('list', 'var(--c2)', 'Все задачи', live.filter((t) => t.status === 'active').length, 'all')}
        {mi('archive', 'var(--c4)', 'Архив', archive.length || null, 'archive')}
        {mi('trash', 'var(--gray)', 'Корзина', trash.length || null, 'trash')}
        {mi('folder', 'var(--c5)', 'Категории', cats.length, 'cats')}
      </div>
      <div className="gap" />
      <div className="menu">
        {mi('bell', 'var(--st-late)', 'Уведомления', null, 'notify')}
        {mi('cloud', 'var(--c7)', 'Синхронизация', null, 'sync')}
        {mi('widget', 'var(--c3)', 'Виджеты iPhone', null, 'widgets')}
        {mi('down', 'var(--c3)', 'Резервные копии', null, 'backup')}
        {mi('theme', 'var(--c2)', 'Оформление', null, 'look')}
        {mi('info', 'var(--gray)', 'О приложении', __APP_VERSION__.split(' ')[0], 'about')}
      </div>
    </div>
  )
}

function Trash({ tasks, today, onBack, notify }: { tasks: Task[]; today: string; onBack: () => void; notify: Props['notify'] }) {
  const [confirm, setConfirm] = useState<Task | null>(null)
  return (
    <div className="screen">
      <Back onClick={onBack} title="Корзина" />
      <div className="hint" style={{ marginBottom: 10 }}>Задачи хранятся здесь 30 дней, потом удаляются окончательно.</div>
      {tasks.length === 0 ? <div className="empty">Корзина пуста</div> : (
        <div className="list">
          {tasks.map((t) => (
            <div key={t.id} className="task">
              <div className="body"><div className="t">{t.title}</div><div className="meta">удалена {t.deletedAt ? formatRelative(toLocalDate(new Date(t.deletedAt)), today) : ''}</div></div>
              <button className="pill on" onClick={() => repo.restoreTask(t.id).then(() => notify('Задача восстановлена'))}>Вернуть</button>
              <button className="pill" aria-label="Удалить навсегда" onClick={() => setConfirm(t)}><Icon name="trash" /></button>
            </div>
          ))}
        </div>
      )}
      {confirm && (
        <>
          <div className="dim alert-dim" onClick={() => setConfirm(null)} />
          <div className="alert" role="alertdialog" aria-modal="true">
            <b>Удалить навсегда?</b>
            <p>«{confirm.title}» удалится без возможности восстановления.</p>
            <button className="btn danger" onClick={() => repo.deleteForever(confirm.id).then(() => { setConfirm(null); notify('Удалено навсегда') })}>Удалить</button>
            <button className="btn ghost" onClick={() => setConfirm(null)}>Отмена</button>
          </div>
        </>
      )}
    </div>
  )
}

function Categories({ cats, tasks, onBack, notify }: { cats: Category[]; tasks: Task[]; onBack: () => void; notify: Props['notify'] }) {
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>('c2')
  const [edit, setEdit] = useState<Category | null>(null)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<Category | null>(null)
  const count = (id: string) => tasks.filter((t) => t.categoryId === id).length

  async function add() {
    if (!name.trim()) return setError('Введите название')
    await repo.addCategory(name, color)
    setName('')
    setError('')
  }
  return (
    <div className="screen">
      <Back onClick={onBack} title="Категории" />
      <div className="menu">
        {cats.map((c) => (
          <button key={c.id} className="mi press" onClick={() => setEdit({ ...c })}>
            <span className="ico c" style={{ background: `var(--${c.color})` }}><Icon name="tag" /></span>
            {c.name}
            <span className="v">{count(c.id) > 0 && <em>{count(c.id)}</em>}<Icon name="right" /></span>
          </button>
        ))}
      </div>
      <div className="sect">Новая категория</div>
      <div className="card">
        <input className={`fin wide ${error ? 'invalid' : ''}`} style={{ width: '100%', padding: 12, fontSize: 16 }} placeholder="Например, Автошкола" value={name}
          onChange={(e) => { setName(e.target.value); setError('') }} maxLength={40} aria-invalid={!!error} />
        {error && <div className="err">{error}</div>}
        <div className="swatches" style={{ margin: '14px 0' }}>
          {CATEGORY_COLORS.map((c) => <button key={c} className={color === c ? 'on' : ''} style={{ background: `var(--${c})` }} aria-label={`Цвет ${c}`} onClick={() => setColor(c)} />)}
        </div>
        <button className="btn" style={{ width: '100%' }} onClick={add}>Добавить</button>
      </div>

      {edit && (
        <>
          <div className="dim" onClick={() => setEdit(null)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Категория">
            <div className="grab" />
            <div className="shead">
              <button className="link" onClick={() => setEdit(null)}>Отмена</button><b>Категория</b>
              <button className="btn" onClick={() => repo.updateCategory(edit.id, { name: edit.name, color: edit.color }).then(() => setEdit(null)).catch((e: Error) => setError(e.message))}>Готово</button>
            </div>
            <div className="card">
              <input className="fin wide" style={{ width: '100%', padding: 12, fontSize: 16 }} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={40} />
              <div className="swatches" style={{ marginTop: 14 }}>
                {CATEGORY_COLORS.map((c) => <button key={c} className={edit.color === c ? 'on' : ''} style={{ background: `var(--${c})` }} aria-label={`Цвет ${c}`} onClick={() => setEdit({ ...edit, color: c })} />)}
              </div>
            </div>
            <div className="gap" />
            <button className="btn ghost" style={{ width: '100%', color: 'var(--tx-late)' }} onClick={() => setConfirm(edit)}>Удалить категорию</button>
          </div>
        </>
      )}
      {confirm && (
        <>
          <div className="dim alert-dim" onClick={() => setConfirm(null)} />
          <div className="alert" role="alertdialog" aria-modal="true">
            <b>Удалить «{confirm.name}»?</b>
            <p>{count(confirm.id) ? `${count(confirm.id)} задач(и) останутся, но без категории.` : 'Задач в этой категории нет.'}</p>
            <button className="btn danger" onClick={() => repo.deleteCategory(confirm.id).then(() => { setConfirm(null); setEdit(null); notify('Категория удалена') })}>Удалить</button>
            <button className="btn ghost" onClick={() => setConfirm(null)}>Отмена</button>
          </div>
        </>
      )}
    </div>
  )
}

function Look({ onBack }: { onBack: () => void }) {
  const [a, update] = useAppearance()
  const themes: { v: ThemeChoice; t: string }[] = [{ v: 'light', t: 'Светлая' }, { v: 'dark', t: 'Тёмная' }, { v: 'auto', t: 'Авто' }]
  return (
    <div className="screen">
      <Back onClick={onBack} title="Оформление" />
      <div className="card">
        <div className="seg" role="radiogroup" aria-label="Тема">
          {themes.map((x) => <button key={x.v} className={a.theme === x.v ? 'on' : ''} role="radio" aria-checked={a.theme === x.v} onClick={() => update({ theme: x.v })}>{x.t}</button>)}
        </div>
        <div className="sect" style={{ margin: '18px 0 10px' }}>Акцентный цвет</div>
        <div className="swatches" role="radiogroup" aria-label="Акцент">
          {ACCENTS.map((x) => <button key={x} className={a.accent === x ? 'on' : ''} role="radio" aria-checked={a.accent === x} aria-label={x} style={{ background: ACCENT_SWATCH[x] }} onClick={() => update({ accent: x })} />)}
        </div>
      </div>
    </div>
  )
}

function About({ onBack }: { onBack: () => void }) {
  const [persist, setPersist] = useState<boolean | null>(null)
  useEffect(() => { void requestPersistentStorage().then(setPersist) }, [])
  const standalone = typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)
  return (
    <div className="screen">
      <Back onClick={onBack} title="О приложении" />
      <div className="card" style={{ padding: '6px 16px' }}>
        <div className="kv"><span className="muted">Версия</span><span>{__APP_VERSION__}</span></div>
        <div className="kv"><span className="muted">Данные</span><span>на этом устройстве</span></div>
        <div className="kv"><span className="muted">Защита от автоочистки</span><span>{persist === null ? '…' : persist ? 'включена' : 'нет'}</span></div>
        <div className="kv"><span className="muted">Установлено на экран «Домой»</span><span>{standalone ? 'да' : 'нет'}</span></div>
      </div>
      {!standalone && <div className="hint">Чтобы Safari не стёр данные, установите приложение: «Поделиться» → «На экран Домой».</div>}
      <ViewportDiag />
    </div>
  )
}

/** Замеры экрана для поиска ошибок раскладки на iPhone. */
function ViewportDiag() {
  const [v] = useState(() => measureViewport())
  const [guides, setGuides] = useState(false)
  return (
    <>
      <div className="sect">Диагностика экрана</div>
      <div className="card" style={{ padding: '6px 16px', fontVariantNumeric: 'tabular-nums' }}>
        <div className="kv"><span className="muted">Экран</span><span>{v.screenH}</span></div>
        <div className="kv"><span className="muted">Окно / видимая область</span><span>{v.innerH} / {v.visualH}</span></div>
        <div className="kv"><span className="muted">Область для панелей</span><span>{v.fixedH}</span></div>
        <div className="kv"><span className="muted">Отступы сверху / снизу</span><span>{v.safeTop} / {v.safeBottom}</span></div>
        <div className="kv"><span className="muted">Поправка снизу</span><span>{v.gap}</span></div>
      </div>
      <button className="btn ghost" style={{ width: '100%', marginTop: 10 }} onClick={() => setGuides(!guides)}>
        {guides ? 'Скрыть границы' : 'Показать границы экрана'}
      </button>
      <div className="hint">Если внизу видна чёрная полоса — нажмите кнопку и пришлите скриншот всего экрана.</div>
      {guides && (
        <>
          {/* Красная — низ области для «прибитых» элементов, жёлтая — низ 100dvh, голубая — низ 100lvh, зелёная — низ документа. */}
          <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, height: 6, background: '#ff3b30', zIndex: 99, pointerEvents: 'none' }} />
          <div style={{ position: 'absolute', left: '25%', width: '15%', top: 'calc(100dvh - 6px)', height: 6, background: '#ffd60a', zIndex: 99, pointerEvents: 'none' }} />
          <div style={{ position: 'absolute', left: '45%', width: '15%', top: 'calc(100lvh - 6px)', height: 6, background: '#64d2ff', zIndex: 99, pointerEvents: 'none' }} />
          <div style={{ position: 'fixed', left: 0, top: 0, bottom: 0, width: 6, background: '#30d158', zIndex: 99, pointerEvents: 'none' }} />
          <div style={{ position: 'fixed', right: 8, top: '40%', zIndex: 99, background: '#000', color: '#fff', font: '600 12px -apple-system', padding: 8, borderRadius: 8, pointerEvents: 'none', whiteSpace: 'pre' }}>
            {`экран ${v.screenH}\nокно ${window.innerHeight}\nclient ${document.documentElement.clientHeight}\nfixed ${v.fixedH}\nsafe ${v.safeTop}/${v.safeBottom}\nвид ${matchMedia('(display-mode: standalone)').matches ? 'standalone' : matchMedia('(display-mode: fullscreen)').matches ? 'fullscreen' : 'browser'}`}
          </div>
        </>
      )}
    </>
  )
}
