import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { formatRelative, nowTime, toLocalDate } from '../domain/dates'
import { Icon } from './Icon'
import { disableWidget, enableWidget, readWidget, scriptFor, setOpenShortcut, setShowTitles, SHORTCUT_NAME, syncWidget } from './widgetSync'

interface Props {
  onBack: () => void
  notify: (text: string) => void
}

/** «Ещё → Виджеты iPhone»: включение, скрипт для Scriptable и инструкция. */
export function WidgetsScreen({ onBack, notify }: Props) {
  const s = useLiveQuery(() => readWidget(), [])
  const [busy, setBusy] = useState(false)
  if (!s) return <div className="screen"><div className="empty">Загрузка…</div></div>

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

  const copy = async () => {
    if (!s.token) return
    try {
      await navigator.clipboard.writeText(scriptFor(s.token, s.openShortcut))
      notify('Скрипт скопирован')
    } catch {
      notify('Не удалось скопировать. Разрешите доступ к буферу обмена')
    }
  }

  const today = toLocalDate(new Date())
  const synced = s.lastSync ? `${formatRelative(toLocalDate(new Date(s.lastSync)), today)}, ${nowTime(new Date(s.lastSync))}` : 'ещё нет'

  return (
    <div className="screen">
      <div className="row" style={{ margin: '6px 0 0' }}><button className="back" onClick={onBack}><Icon name="left" />Ещё</button></div>
      <h1 style={{ marginTop: 8 }}>Виджеты iPhone</h1>

      <div className="menu">
        <div className="mi">
          <span className="ico c" style={{ background: 'var(--c3)' }}><Icon name="widget" /></span>
          Данные для виджета
          <span className="sp" />
          <button role="switch" aria-checked={s.enabled} aria-label="Данные для виджета" className={`toggle ${s.enabled ? '' : 'off'}`} disabled={busy}
            onClick={() => void run(s.enabled ? disableWidget : enableWidget, s.enabled ? 'Виджет отключён' : 'Виджет включён')} />
        </div>
        {s.enabled && (
          <>
            <div className="mi">
              Названия задач в виджете
              <span className="sp" />
              <button role="switch" aria-checked={s.showTitles} aria-label="Названия задач в виджете" className={`toggle ${s.showTitles ? '' : 'off'}`} onClick={() => void setShowTitles(!s.showTitles)} />
            </div>
            <div className="mi">
              Нажатие открывает приложение
              <span className="sp" />
              <button role="switch" aria-checked={s.openShortcut} aria-label="Нажатие открывает приложение" className={`toggle ${s.openShortcut ? '' : 'off'}`} onClick={() => void setOpenShortcut(!s.openShortcut)} />
            </div>
            <button className="mi press" disabled={busy} onClick={() => void run(() => syncWidget(true).then((ok) => { if (!ok) throw new Error('Нет связи с сервером') }), 'Виджет обновлён')}>
              Обновить сейчас
              <span className="v"><em>{synced}</em><Icon name="right" /></span>
            </button>
          </>
        )}
      </div>
      <div className="hint">
        Виджет показывает ближайшие задачи и счётчики. Сводка уходит на ваш сервер DayFlow по личному ключу; заметки и подзадачи не передаются.
        Выключение удаляет сводку с сервера, и старый скрипт перестаёт работать.
      </div>

      {s.enabled && s.token && (
        <>
          <div className="sect">Как поставить виджет</div>
          <div className="card" style={{ fontSize: 15, lineHeight: 1.5 }}>
            <ol style={{ paddingLeft: 20, display: 'grid', gap: 8 }}>
              <li>Установите бесплатное приложение <b>Scriptable</b> из App Store.</li>
              <li>Нажмите «Скопировать скрипт» ниже.</li>
              <li>В Scriptable нажмите «+», вставьте текст, назовите скрипт <b>DayFlow</b>.</li>
              <li>На экране «Домой» зажмите пустое место → «Изменить» → «Добавить виджет» → <b>Scriptable</b>, выберите размер.</li>
              <li>Зажмите виджет → «Изменить виджет» → Script: <b>DayFlow</b>.</li>
            </ol>
            <button className="btn" style={{ width: '100%', marginTop: 14 }} onClick={copy}>Скопировать скрипт</button>
          </div>
          {s.openShortcut ? (
            <>
              <div className="sect">Чтобы нажатие открывало DayFlow, а не Safari</div>
              <div className="card" style={{ fontSize: 15, lineHeight: 1.5 }}>
                <ol style={{ paddingLeft: 20, display: 'grid', gap: 8 }}>
                  <li>Откройте приложение <b>Команды</b> → «+».</li>
                  <li>Добавьте действие <b>«Открыть приложение»</b> и выберите в списке <b>DayFlow</b>.</li>
                  <li>Назовите команду точно: <b>{SHORTCUT_NAME}</b>.</li>
                  <li>Скопируйте скрипт заново (кнопка выше) и вставьте в Scriptable вместо старого.</li>
                </ol>
                <div className="hint" style={{ margin: '10px 0 0' }}>
                  Если DayFlow нет в списке «Открыть приложение» — так iOS не умеет на вашей версии. Тогда выключите переключатель «Нажатие открывает приложение»: виджет будет открывать сайт в Safari.
                </div>
              </div>
            </>
          ) : (
            <div className="hint">Нажатие откроет сайт DayFlow в Safari: iOS не даёт открыть приложение с экрана «Домой» по ссылке.</div>
          )}
          <div className="hint">
            Для экрана блокировки — то же самое в настройках экрана блокировки. Обновление решает iOS: обычно раз в 15–60 минут. Отметить задачу в виджете нельзя — нажатие откроет DayFlow.
          </div>
        </>
      )}
    </div>
  )
}
