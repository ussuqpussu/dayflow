import type { Table } from 'dexie'
import { db } from '../db/db'
import { TOMBSTONES_KEY } from '../db/repo'
import { fingerprint, mergeSync, type SyncData } from '../domain/merge'
import { PUSH_API } from '../ui/push'
import { createSyncCode, decryptSync, encryptSync, normalizeSyncCode, SyncError, vaultId } from './crypto'

const KEY = 'sync'

export interface SyncSettings {
  enabled: boolean
  code: string | null
  /** Версия хранилища на сервере, от которой мы отталкиваемся. */
  version: number
  lastSync: number | null
  lastError: string | null
}

const DEFAULTS: SyncSettings = { enabled: false, code: null, version: 0, lastSync: null, lastError: null }

export async function readSync(): Promise<SyncSettings> {
  return { ...DEFAULTS, ...((await db.settings.get(KEY))?.value as Partial<SyncSettings> | undefined) }
}

async function writeSync(patch: Partial<SyncSettings>): Promise<void> {
  await db.settings.put({ key: KEY, value: { ...(await readSync()), ...patch } })
}

async function readLocal(): Promise<SyncData> {
  return db.transaction('r', db.tasks, db.categories, db.occurrences, db.events, db.settings, async () => ({
    tasks: await db.tasks.toArray(),
    categories: await db.categories.toArray(),
    occurrences: await db.occurrences.toArray(),
    events: await db.events.toArray(),
    tombstones: ((await db.settings.get(TOMBSTONES_KEY))?.value as Record<string, number> | undefined) ?? {},
  }))
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Записывает результат слияния на телефон одной транзакцией: меняет только то, что отличается. */
async function applyLocal(m: SyncData): Promise<void> {
  await db.transaction('rw', db.tasks, db.categories, db.occurrences, db.events, db.settings, async () => {
    const sync = async <T,>(table: Table<T, string>, next: T[], key: (x: T) => string) => {
      const cur = new Map((await table.toArray()).map((x) => [key(x), x]))
      const put = next.filter((x) => !same(cur.get(key(x)), x))
      const keep = new Set(next.map(key))
      const del = [...cur.keys()].filter((k) => !keep.has(k))
      if (put.length) await table.bulkPut(put)
      if (del.length) await table.bulkDelete(del)
    }
    await sync(db.categories as unknown as Table<SyncData['categories'][number], string>, m.categories, (c) => c.id)
    await sync(db.tasks as unknown as Table<SyncData['tasks'][number], string>, m.tasks, (t) => t.id)
    await sync(db.occurrences as unknown as Table<SyncData['occurrences'][number], string>, m.occurrences, (o) => o.key)
    // История: только добавляем недостающее.
    const k = (e: { taskId: string; type: string; at: number; occurrence?: string; from?: string | null; to?: string | null }) =>
      `${e.taskId}|${e.type}|${e.at}|${e.occurrence ?? ''}|${e.from ?? ''}|${e.to ?? ''}`
    const have = new Set((await db.events.toArray()).map(k))
    const add = m.events.filter((e) => !have.has(k(e)))
    if (add.length) await db.events.bulkAdd(add)
    await db.settings.put({ key: TOMBSTONES_KEY, value: m.tombstones })
  })
}

interface Remote {
  blob: string
  version: number
}

async function getRemote(id: string): Promise<Remote | null> {
  const res = await fetch(`${PUSH_API}/api/vault?id=${id}`)
  if (res.status === 404) return null
  if (!res.ok) throw new SyncError(`Сервер ответил ${res.status}`)
  return (await res.json()) as Remote
}

let running: Promise<SyncResult> | null = null

export interface SyncResult {
  ok: boolean
  pulled: boolean
  pushed: boolean
  error?: string
}

/**
 * Синхронизация. Не блокирует работу: без сети тихо заканчивается и повторится при следующем изменении,
 * открытии приложения или появлении сети. Параллельные вызовы склеиваются в один.
 */
export function syncNow(): Promise<SyncResult> {
  if (running) return running
  running = run().finally(() => {
    running = null
  })
  return running
}

async function run(): Promise<SyncResult> {
  const s = await readSync()
  if (!s.enabled || !s.code || !PUSH_API) return { ok: false, pulled: false, pushed: false }
  if (!navigator.onLine) return { ok: false, pulled: false, pushed: false, error: 'Нет сети' }
  try {
    const id = await vaultId(s.code)
    let remote = await getRemote(id)
    let pulled = false
    let pushed = false
    for (let attempt = 0; attempt < 4; attempt++) {
      const local = await readLocal()
      const remoteData = remote ? await decryptSync(remote.blob, s.code) : null
      const merged = remoteData ? mergeSync(local, remoteData) : local
      if (fingerprint(merged) !== fingerprint(local)) {
        await applyLocal(merged)
        pulled = true
      }
      if (remoteData && fingerprint(merged) === fingerprint(remoteData)) {
        await writeSync({ version: remote!.version, lastSync: Date.now(), lastError: null })
        return { ok: true, pulled, pushed }
      }
      const version = remote?.version ?? 0
      const res = await fetch(`${PUSH_API}/api/vault`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, blob: await encryptSync(merged, s.code), version }),
      })
      if (res.status === 409) {
        // Другой телефон успел записать раньше — сливаем с его данными и пробуем снова.
        remote = (await res.json()) as Remote
        continue
      }
      if (res.status === 413) throw new SyncError('Данных слишком много для облака. Очистите корзину и архив')
      if (!res.ok) throw new SyncError(`Сервер ответил ${res.status}`)
      const saved = (await res.json()) as { version: number }
      pushed = true
      await writeSync({ version: saved.version, lastSync: Date.now(), lastError: null })
      return { ok: true, pulled, pushed }
    }
    throw new SyncError('Не удалось договориться с другим устройством, попробую позже')
  } catch (e) {
    const msg = e instanceof SyncError ? e.message : 'Нет связи с сервером'
    await writeSync({ lastError: msg })
    return { ok: false, pulled: false, pushed: false, error: msg }
  }
}

/** Новый код: данные этого телефона становятся первыми в облаке. */
export async function startSync(): Promise<string> {
  if (!PUSH_API) throw new SyncError('Сервер DayFlow не подключён к этой сборке')
  const code = createSyncCode()
  await writeSync({ enabled: true, code, version: 0, lastError: null })
  const r = await syncNow()
  if (!r.ok) throw new SyncError(r.error ?? 'Не удалось сохранить данные в облако')
  return code
}

/** Подключение по коду с другого устройства: задачи обоих телефонов объединяются. */
export async function connectSync(input: string): Promise<void> {
  if (!PUSH_API) throw new SyncError('Сервер DayFlow не подключён к этой сборке')
  const code = normalizeSyncCode(input)
  if (!code) throw new SyncError('Код — 24 символа: буквы и цифры, например ABCDEF-GHJKLM-NPQRST-UVWXYZ')
  const remote = await getRemote(await vaultId(code))
  if (!remote) throw new SyncError('По этому коду в облаке ничего нет. Проверьте код')
  await decryptSync(remote.blob, code)
  await writeSync({ enabled: true, code, version: 0, lastError: null })
  const r = await syncNow()
  if (!r.ok) throw new SyncError(r.error ?? 'Не удалось синхронизировать')
}

/** Выключить на этом телефоне. Данные в облаке и на других телефонах остаются. */
export async function stopSync(): Promise<void> {
  await writeSync({ enabled: false, code: null, version: 0, lastSync: null, lastError: null })
}

/** Удалить данные из облака и выключить синхронизацию. Задачи на телефонах остаются. */
export async function deleteCloud(): Promise<void> {
  const s = await readSync()
  if (s.code) {
    const res = await fetch(`${PUSH_API}/api/vault`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: await vaultId(s.code) }),
    })
    if (!res.ok) throw new SyncError('Не удалось удалить данные из облака. Проверьте сеть')
  }
  await stopSync()
}

let timer: number | undefined
export function scheduleCloudSync(delay = 4000): void {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void syncNow(), delay)
}
