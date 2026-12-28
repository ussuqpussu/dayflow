import { Dim } from './Dim'
import { useLiveQuery } from 'dexie-react-hooks'
import { mix } from './mix'
import { useRef, useState } from 'react'
import { createBackupRepo } from '../db/backupRepo'
import { db } from '../db/db'
import { checkBackup, toCsv, type CheckResult } from '../domain/backup'
import { plural, toLocalDate } from '../domain/dates'
import { describeRule } from '../domain/recurrence'
import { Icon } from './Icon'

export const backupRepo = createBackupRepo(db)

const REMIND_DAYS = 14

/** Сколько дней прошло с последней копии (null — копий не было). */
export function useBackupAge(): { days: number | null; loaded: boolean } {
  const v = useLiveQuery(async () => ({ at: await backupRepo.lastBackupAt() }), [])
  if (!v) return { days: null, loaded: false }
  return { days: v.at === null ? null : Math.floor((Date.now() - v.at) / 86400000), loaded: true }
}

export function backupOverdue(days: number | null): boolean {
  return days === null || days >= REMIND_DAYS
}

/**
 * Отдаёт файл пользователю. На iPhone в приложении с экрана «Домой» скачивание ссылкой
 * работает не всегда, поэтому сначала пробуем системное окно «Поделиться» → «Сохранить в Файлы».
 */
async function saveFile(name: string, type: string, content: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([content], name, { type })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
      // Окно «Поделиться» недоступно — скачиваем обычным способом.
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}

function fmtAt(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '?' : d.toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

interface Props {
  onBack: () => void
  notify: (text: string, undo?: () => void) => void
}

export function BackupScreen({ onBack, notify }: Props) {
  const { days } = useBackupAge()
  const snaps = useLiveQuery(() => backupRepo.snapshots(), []) ?? []
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [check, setCheck] = useState<CheckResult | null>(null)
  const [confirmSnap, setConfirmSnap] = useState<string | null>(null)

  async function exportJson() {
    setBusy(true)
    try {
      const b = await backupRepo.exportBackup()
      const res = await saveFile(`dayflow-${toLocalDate(new Date())}.json`, 'application/json', JSON.stringify(b, null, 1))
      if (res === 'cancelled') return notify('Сохранение отменено')
      await backupRepo.markBackedUp()
      notify(`Копия сохранена: ${b.counts.tasks} ${plural(b.counts.tasks, ['задача', 'задачи', 'задач'])}`)
    } catch (e) {
      notify(e instanceof Error ? `Не удалось сохранить: ${e.message}` : 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  async function exportCsv() {
    setBusy(true)
    try {
      const b = await backupRepo.exportBackup()
      const csv = toCsv(b.data, (t) => (t.repeat ? describeRule(t.repeat, t.date) : ''))
      const res = await saveFile(`dayflow-${toLocalDate(new Date())}.csv`, 'text/csv', csv)
      if (res !== 'cancelled') notify('Таблица сохранена. Это архив для чтения: восстановить из CSV нельзя')
    } catch (e) {
      notify(e instanceof Error ? `Не удалось сохранить: ${e.message}` : 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  async function onFile(f: File | undefined) {
    if (!f) return
    if (f.size > 50 * 1024 * 1024) return setCheck({ ok: false, errors: ['Файл больше 50 МБ — это не копия DayFlow'], warnings: [] })
    let raw: unknown
    try {
      raw = JSON.parse(await f.text())
    } catch {
      return setCheck({ ok: false, errors: ['Файл не читается: это не JSON'], warnings: [] })
    }
    setCheck(await checkBackup(raw))
  }

  async function doRestore() {
    if (!check?.data) return
    setBusy(true)
    try {
      const { snapshotKey } = await backupRepo.restore(check.data)
      setCheck(null)
      notify('Данные восстановлены из копии', () => void backupRepo.restoreSnapshot(snapshotKey))
    } catch (e) {
      notify(e instanceof Error ? `Не удалось восстановить, данные не изменены: ${e.message}` : 'Не удалось восстановить, данные не изменены')
    } finally {
      setBusy(false)
    }
  }

  const ageText = days === null ? 'ещё не сохраняли' : days === 0 ? 'сегодня' : `${days} ${plural(days, ['день', 'дня', 'дней'])} назад`

  return (
    <div className="screen">
      <div className="row" style={{ margin: '6px 0 0' }}><button className="back" onClick={onBack}><Icon name="left" />Ещё</button></div>
      <h1 style={{ marginTop: 8 }}>Резервные копии</h1>

      <div className="card" style={{ padding: '6px 16px' }}>
        <div className="kv"><span className="muted">Последняя копия в файл</span><span style={{ color: backupOverdue(days) ? 'var(--tx-late)' : undefined }}>{ageText}</span></div>
      </div>
      <div className="hint">Данные хранятся только на этом устройстве. Сохраняйте копию в «Файлы» или iCloud хотя бы раз в две недели.</div>

      <div className="gap" />
      <div className="menu">
        <button className="mi press" onClick={exportJson} disabled={busy}>
          <span className="ico c" style={{ background: 'var(--c3)' }}><Icon name="down" /></span>
          Сохранить копию
          <span className="v"><em>JSON</em><Icon name="right" /></span>
        </button>
        <button className="mi press" onClick={() => fileInput.current?.click()} disabled={busy}>
          <span className="ico c" style={{ background: 'var(--c1)' }}><Icon name="up" /></span>
          Восстановить из копии
          <span className="v"><Icon name="right" /></span>
        </button>
        <button className="mi press" onClick={exportCsv} disabled={busy}>
          <span className="ico c" style={{ background: 'var(--c2)' }}><Icon name="list" /></span>
          Таблица для Excel
          <span className="v"><em>CSV</em><Icon name="right" /></span>
        </button>
      </div>
      <input ref={fileInput} type="file" accept=".json,application/json" hidden
        onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = '' }} />

      {snaps.length > 0 && (
        <>
          <div className="sect">Снимки перед восстановлением</div>
          <div className="menu">
            {snaps.map((s) => (
              <div key={s.key} className="mi">
                <span className="ico c" style={{ background: 'var(--gray)' }}><Icon name="archive" /></span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  {fmtAt(s.at)}
                  <span className="muted small" style={{ display: 'block' }}>{s.tasks} {plural(s.tasks, ['задача', 'задачи', 'задач'])}</span>
                </span>
                <button className="pill on" onClick={() => setConfirmSnap(s.key)}>Вернуть</button>
              </div>
            ))}
          </div>
          <div className="hint">Приложение само сохраняет данные перед каждым восстановлением. Хранятся три последних снимка.</div>
        </>
      )}

      {check && (
        <>
          <Dim onClose={() => setCheck(null)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Восстановление">
            <div className="grab" />
            <div className="shead">
              <button className="link" onClick={() => setCheck(null)}>Отмена</button>
              <b>Восстановление</b>
              <span style={{ width: 60 }} />
            </div>
            {!check.ok ? (
              <div className="card">
                <h2 style={{ color: 'var(--tx-late)', fontSize: 18 }}>Этот файл восстановить нельзя</h2>
                <ul style={{ margin: '10px 0 0 18px', fontSize: 15, lineHeight: 1.5 }}>{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>
                <div className="hint">Ваши текущие данные не изменены.</div>
              </div>
            ) : (
              <>
                <div className="card" style={{ padding: '6px 16px' }}>
                  <div className="kv"><span className="muted">Копия от</span><span>{check.exportedAt ? fmtAt(check.exportedAt) : '?'}</span></div>
                  <div className="kv"><span className="muted">Задач</span><span>{check.data!.tasks.filter((t) => t.deletedAt === null).length}</span></div>
                  <div className="kv"><span className="muted">Категорий</span><span>{check.data!.categories.length}</span></div>
                  <div className="kv"><span className="muted">Проверка файла</span><span style={{ color: 'var(--tx-done)' }}>пройдена</span></div>
                </div>
                {check.warnings.map((w) => <div key={w} className="warn"><Icon name="warn" />{w}</div>)}
                <div className="warn" style={{ background: mix('var(--st-late)', 14), color: 'var(--tx-late)' }}>
                  <Icon name="warn" />Все текущие задачи будут заменены задачами из копии. Перед этим я сохраню снимок, и его можно будет вернуть.
                </div>
                <div className="gap" />
                <button className="btn danger" style={{ width: '100%' }} onClick={doRestore} disabled={busy}>Заменить данные</button>
              </>
            )}
          </div>
        </>
      )}

      {confirmSnap && (
        <>
          <div className="dim alert-dim" onClick={() => setConfirmSnap(null)} />
          <div className="alert" role="alertdialog" aria-modal="true">
            <b>Вернуть этот снимок?</b>
            <p>Текущие данные заменятся данными снимка. Перед этим сохранится новый снимок.</p>
            <button className="btn danger" disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await backupRepo.restoreSnapshot(confirmSnap)
                  notify('Данные из снимка возвращены')
                } catch (e) {
                  notify(e instanceof Error ? `Ошибка: ${e.message}` : 'Ошибка')
                } finally {
                  setBusy(false)
                  setConfirmSnap(null)
                }
              }}>
              Вернуть
            </button>
            <button className="btn ghost" onClick={() => setConfirmSnap(null)}>Отмена</button>
          </div>
        </>
      )}
    </div>
  )
}
