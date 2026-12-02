import { catColor } from '../domain/colors'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import type { NotifySettings } from '../domain/reminders'
import type { Category } from '../domain/types'
import { Icon } from './Icon'
import { nativeKind } from './native'
import { disablePush, enablePush, pushSupport, readNotify, sendTest, syncSchedule, writeNotify } from './push'

interface Props {
  cats: Category[]
  onBack: () => void
  notify: (text: string) => void
}

const REASON: Record<string, string> = {
  'no-server': 'Сервер напоминаний ещё не подключён к этой сборке приложения.',
  'not-installed': 'На iPhone уведомления работают только в приложении с экрана «Домой». Откройте сайт в Safari → «Поделиться» → «На экран Домой» и запустите DayFlow оттуда.',
  unsupported: 'Этот браузер не поддерживает веб-уведомления. Нужен iOS 16.4 или новее.',
  denied: 'Уведомления запрещены. Включите их: Настройки iPhone → Уведомления → DayFlow.',
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? '' : 'off'}`} onClick={() => onChange(!on)} />
  )
}

export function NotificationsScreen({ cats, onBack, notify }: Props) {
  const s = useLiveQuery(() => readNotify(), [])
  const [busy, setBusy] = useState(false)
  const support = pushSupport()
  // Автозапуск в .exe: напоминания приходят, только пока DayFlow запущен (можно свёрнутым в трей).
  const [auto, setAuto] = useState(false)
  useEffect(() => { void window.dayflowDesktop?.getAutostart().then(setAuto) }, [])
  if (!s) return <div className="screen"><div className="empty">Загрузка…</div></div>

  const save = async (patch: Partial<NotifySettings>) => {
    await writeNotify({ ...s, ...patch })
    await syncSchedule(true)
  }
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try {
      await fn()
      notify(ok)
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Ошибка')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen">
      <div className="row" style={{ margin: '6px 0 0' }}><button className="back" onClick={onBack}><Icon name="left" />Ещё</button></div>
      <h1 style={{ marginTop: 8 }}>Уведомления</h1>

      {!support.ok ? (
        <div className="card"><div className="row" style={{ alignItems: 'flex-start' }}><Icon name="info" style={{ width: 22, height: 22, color: 'var(--accent)', marginTop: 2 }} /><span style={{ fontSize: 15, lineHeight: 1.45 }}>{REASON[support.reason]}</span></div></div>
      ) : (
        <div className="menu">
          <div className="mi">
            <span className="ico c" style={{ background: 'var(--st-late)' }}><Icon name="bell" /></span>
            Напоминания
            <span className="sp" />
            <Toggle label="Напоминания" on={s.enabled} onChange={(v) => void run(v ? enablePush : disablePush, v ? 'Уведомления включены' : 'Уведомления выключены')} />
          </div>
          {s.enabled && (
            <button className="mi press" disabled={busy} onClick={() => void run(sendTest, nativeKind() ? 'Уведомление придёт через 5 секунд' : 'Проверка отправлена — уведомление придёт в течение минуты')}>
              <span className="ico c" style={{ background: 'var(--c2)' }}><Icon name="check" /></span>
              Прислать проверочное
              <span className="v"><Icon name="right" /></span>
            </button>
          )}
          {nativeKind() === 'desktop' && (
            <div className="mi">
              Запускать вместе с Windows
              <span className="sp" />
              <Toggle label="Запускать вместе с Windows" on={auto} onChange={(v) => void window.dayflowDesktop?.setAutostart(v).then(setAuto)} />
            </div>
          )}
        </div>
      )}

      <div className="sect">Что присылать</div>
      <div className="menu">
        <div className="mi">
          Текст задачи в уведомлении
          <span className="sp" />
          <Toggle label="Текст задачи в уведомлении" on={s.showText} onChange={(v) => void save({ showText: v })} />
        </div>
        <div className="mi">
          О просрочке
          <span className="sp" />
          <Toggle label="О просрочке" on={s.overdue} onChange={(v) => void save({ overdue: v })} />
        </div>
        {s.overdue && (
          <div className="mi">
            Через
            <span className="sp" />
            <span className="chips">
              {[30, 60, 180].map((m) => <button key={m} className={`pill ${s.overdueAfterMin === m ? 'on' : ''}`} onClick={() => void save({ overdueAfterMin: m })}>{m < 60 ? `${m} мин` : `${m / 60} ч`}</button>)}
            </span>
          </div>
        )}
        <div className="mi">
          План на день утром
          <span className="sp" />
          {s.summary && <input className="fin" type="time" value={s.summary} aria-label="Время сводки" onChange={(e) => e.target.value && void save({ summary: e.target.value })} />}
          <Toggle label="План на день" on={!!s.summary} onChange={(v) => void save({ summary: v ? '08:00' : null })} />
        </div>
      </div>
      <div className="hint">
        {s.showText
          ? 'Название задачи уходит на сервер напоминаний вместе со временем.'
          : 'На сервер уходит только время, в уведомлении — «Напоминание о задаче».'}
      </div>

      <div className="sect">Тихие часы</div>
      <div className="menu">
        <div className="mi">
          <span className="ico c" style={{ background: 'var(--c5)' }}><Icon name="moon" /></span>
          Не беспокоить
          <span className="sp" />
          <Toggle label="Тихие часы" on={!!s.quiet} onChange={(v) => void save({ quiet: v ? { from: '23:00', to: '07:30' } : null })} />
        </div>
        {s.quiet && (
          <div className="mi">
            С
            <input className="fin" type="time" value={s.quiet.from} aria-label="Начало тихих часов" onChange={(e) => e.target.value && void save({ quiet: { ...s.quiet!, from: e.target.value } })} />
            до
            <input className="fin" type="time" value={s.quiet.to} aria-label="Конец тихих часов" onChange={(e) => e.target.value && void save({ quiet: { ...s.quiet!, to: e.target.value } })} />
          </div>
        )}
      </div>
      <div className="hint">Напоминания из этого времени придут, когда тихие часы закончатся.</div>

      <div className="sect">Категории</div>
      <div className="menu">
        {[{ id: 'none', name: 'Без категории', color: 'gray' }, ...cats].map((c) => (
          <div key={c.id} className="mi">
            <span className="cat"><i style={{ background: catColor(c.color) }} /></span>
            {c.name}
            <span className="sp" />
            <Toggle label={c.name} on={!s.muted.includes(c.id)} onChange={(v) => void save({ muted: v ? s.muted.filter((x) => x !== c.id) : [...s.muted, c.id] })} />
          </div>
        ))}
      </div>

      <div className="hint" style={{ marginTop: 16 }}>
        Доставку не гарантируем: её может задержать режим фокусирования, экономия заряда или отсутствие сети. Напоминания рассчитываются на 14 дней вперёд и обновляются каждый раз, когда вы открываете приложение.
      </div>
    </div>
  )
}
