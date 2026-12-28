import { Dim } from './Dim'
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { formatRelative, nowTime, toLocalDate } from '../domain/dates'
import { connectSync, deleteCloud, readSync, startSync, stopSync, syncNow } from '../sync/sync'
import { Icon } from './Icon'

interface Props {
  onBack: () => void
  notify: (text: string) => void
}

type Dialog = null | 'connect' | 'stop' | 'delete'

/** «Ещё → Синхронизация»: включение, код для второго телефона, статус, выключение и удаление из облака. */
export function SyncScreen({ onBack, notify }: Props) {
  const s = useLiveQuery(() => readSync(), [])
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [showCode, setShowCode] = useState(false)
  if (!s) return <div className="screen"><div className="empty">Загрузка…</div></div>

  const run = async (fn: () => Promise<unknown>, ok: string, onFail?: (m: string) => void) => {
    setBusy(true)
    try {
      await fn()
      notify(ok)
      return true
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Ошибка'
      if (onFail) onFail(m)
      else notify(m)
      return false
    } finally {
      setBusy(false)
    }
  }

  const today = toLocalDate(new Date())
  const last = s.lastSync ? `${formatRelative(toLocalDate(new Date(s.lastSync)), today)}, ${nowTime(new Date(s.lastSync))}` : 'ещё не было'

  return (
    <div className="screen">
      <div className="row" style={{ margin: '6px 0 0' }}><button className="back" onClick={onBack}><Icon name="left" />Ещё</button></div>
      <h1 style={{ marginTop: 8 }}>Синхронизация</h1>

      {!s.enabled ? (
        <>
          <div className="card" style={{ fontSize: 15, lineHeight: 1.5 }}>
            Задачи можно держать одинаковыми на нескольких устройствах — например, на iPhone и iPad.
            Данные шифруются на устройстве секретным кодом; сервер хранит только шифротекст и прочитать задачи не может.
          </div>
          <div className="gap" />
          <div className="menu">
            <button className="mi press" disabled={busy} onClick={() => void run(async () => { await startSync(); setShowCode(true) }, 'Синхронизация включена')}>
              <span className="ico c" style={{ background: 'var(--c7)' }}><Icon name="cloud" /></span>
              Включить на этом устройстве
              <span className="v"><Icon name="right" /></span>
            </button>
            <button className="mi press" disabled={busy} onClick={() => { setDialog('connect'); setError(''); setInput('') }}>
              <span className="ico c" style={{ background: 'var(--c2)' }}><Icon name="link" /></span>
              Подключить по коду
              <span className="v"><Icon name="right" /></span>
            </button>
          </div>
          <div className="hint">«Подключить по коду» — если синхронизация уже включена на другом устройстве: задачи обоих объединятся.</div>
        </>
      ) : (
        <>
          <div className="card" style={{ padding: '6px 16px' }}>
            <div className="kv"><span className="muted">Состояние</span><span style={{ color: s.lastError ? 'var(--tx-late)' : 'var(--tx-done)' }}>{s.lastError ?? 'включена'}</span></div>
            <div className="kv"><span className="muted">Последняя синхронизация</span><span>{last}</span></div>
          </div>
          <div className="gap" />
          <div className="menu">
            <button className="mi press" disabled={busy} onClick={() => void run(async () => { const r = await syncNow(); if (!r.ok) throw new Error(r.error ?? 'Не удалось') }, 'Синхронизировано')}>
              <span className="ico c" style={{ background: 'var(--c7)' }}><Icon name="repeat" /></span>
              Синхронизировать сейчас
              <span className="v"><Icon name="right" /></span>
            </button>
            <button className="mi press" onClick={() => setShowCode(!showCode)}>
              <span className="ico c" style={{ background: 'var(--c5)' }}><Icon name="eye" /></span>
              {showCode ? 'Скрыть код' : 'Показать код для другого устройства'}
              <span className="v"><Icon name="right" /></span>
            </button>
          </div>
          {showCode && s.code && (
            <div className="card" style={{ marginTop: 10, textAlign: 'center' }}>
              <div className="muted small">Код синхронизации</div>
              <div style={{ font: '700 22px ui-monospace, Menlo, monospace', letterSpacing: 1, margin: '8px 0', overflowWrap: 'anywhere' }}>{s.code}</div>
              <button className="btn ghost" onClick={() => navigator.clipboard.writeText(s.code!).then(() => notify('Код скопирован'), () => notify('Не удалось скопировать'))}>Скопировать</button>
              <div className="hint">Кто знает код, видит все задачи. Не отправляйте его другим людям. Сохраните код — без него данные в облаке не открыть.</div>
            </div>
          )}
          <div className="gap" />
          <div className="menu">
            <button className="mi press" onClick={() => setDialog('stop')}>Выключить на этом устройстве</button>
            <button className="mi press red" onClick={() => setDialog('delete')}>Удалить данные из облака</button>
          </div>
          <div className="hint">Синхронизация идёт сама: при изменениях, при открытии приложения и когда появляется сеть. Облако не заменяет резервные копии — сохраняйте их в «Резервных копиях».</div>
        </>
      )}

      {dialog === 'connect' && (
        <>
          <Dim onClose={() => setDialog(null)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Подключить по коду">
            <div className="grab" />
            <div className="shead">
              <button className="link" onClick={() => setDialog(null)}>Отмена</button>
              <b>Код синхронизации</b>
              <button className="btn" disabled={busy || !input.trim()}
                onClick={() => void run(() => connectSync(input), 'Подключено, задачи объединены', setError).then((ok) => ok && setDialog(null))}>
                Готово
              </button>
            </div>
            <input className={`fin wide ${error ? 'invalid' : ''}`} style={{ width: '100%', padding: 14, fontSize: 18, textTransform: 'uppercase', letterSpacing: 1 }}
              placeholder="ABCDEF-GHJKLM-NPQRST-UVWXYZ" value={input} onChange={(e) => { setInput(e.target.value); setError('') }} autoCapitalize="characters" autoCorrect="off" spellCheck={false} aria-invalid={!!error} />
            {error && <div className="err" role="alert">{error}</div>}
            <div className="hint">Код показан на другом устройстве: «Ещё → Синхронизация → Показать код». Задачи этого телефона не пропадут — они объединятся с облачными.</div>
          </div>
        </>
      )}
      {dialog === 'stop' && (
        <>
          <div className="dim alert-dim" onClick={() => setDialog(null)} />
          <div className="alert" role="alertdialog" aria-modal="true">
            <b>Выключить синхронизацию?</b>
            <p>Задачи на этом устройстве останутся. Данные в облаке и на других устройствах не тронутся. Чтобы включить снова, понадобится код.</p>
            <button className="btn" onClick={() => void run(stopSync, 'Синхронизация выключена').then(() => setDialog(null))}>Выключить</button>
            <button className="btn ghost" onClick={() => setDialog(null)}>Отмена</button>
          </div>
        </>
      )}
      {dialog === 'delete' && (
        <>
          <div className="dim alert-dim" onClick={() => setDialog(null)} />
          <div className="alert" role="alertdialog" aria-modal="true">
            <b>Удалить данные из облака?</b>
            <p>Зашифрованная копия на сервере удалится, синхронизация выключится на всех устройствах. Задачи на телефонах останутся.</p>
            <button className="btn danger" disabled={busy} onClick={() => void run(deleteCloud, 'Данные в облаке удалены').then(() => setDialog(null))}>Удалить</button>
            <button className="btn ghost" onClick={() => setDialog(null)}>Отмена</button>
          </div>
        </>
      )}
    </div>
  )
}
