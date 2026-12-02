/**
 * Сервер напоминаний DayFlow.
 * Приложение присылает подписку Web Push и расписание ближайших напоминаний; cron раз в минуту
 * отправляет те, чьё время пришло. Задачи живут на телефоне — здесь только тексты ближайших напоминаний
 * (или нейтральный текст, если в приложении выключено «Показывать текст задачи»).
 */
import { buildPushPayload, type PushSubscription } from '@block65/webcrypto-web-push'
import { parseEndpoint, parseSubscribe, type DeviceKeys } from './validate'

export interface Env {
  DB: D1Database
  ALLOWED_ORIGINS: string
  VAPID_SUBJECT: string
  VAPID_PUBLIC_KEY: string
  VAPID_PRIVATE_KEY: string
}

const DAY_MS = 24 * 60 * 60 * 1000
/** Напоминание, которое не удалось доставить за 6 часов, уже неактуально. */
const STALE_REMINDER_MS = 6 * 60 * 60 * 1000
/** Устройство, которое полгода не синхронизировалось, считаем удалённым. */
const STALE_DEVICE_MS = 180 * DAY_MS
const TEST_COOLDOWN_MS = 60 * 1000
const MAX_BODY = 256 * 1024
/** Бесплатный тариф: до 50 исходящих запросов за запуск. */
const SEND_LIMIT = 40

interface Row {
  id: number
  title: string
  body: string
  tag: string
  url: string
  badge: number | null
  endpoint: string
  p256dh: string
  auth: string
}

export function corsHeaders(origin: string | null, allowedList: string): Record<string, string> | null {
  const allowed = allowedList.split(',').map((x) => x.trim())
  if (!origin || !allowed.includes(origin)) return null
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

const json = (status: number, body: unknown, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

async function readJson(req: Request): Promise<unknown> {
  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_BODY) return undefined
  try {
    const text = await req.text()
    return text.length > MAX_BODY ? undefined : JSON.parse(text)
  } catch {
    return undefined
  }
}

/** HTTP-статус пуш-сервиса: 201 — принято, 404/410 — подписки больше нет. */
async function sendPush(env: Env, endpoint: string, keys: DeviceKeys, data: { title: string; body: string; tag: string; url: string; badge: number | null }): Promise<number> {
  const sub: PushSubscription = { endpoint, expirationTime: null, keys }
  const payload = await buildPushPayload(
    { data: { ...data }, options: { ttl: 6 * 60 * 60, urgency: 'high' } },
    sub,
    { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY },
  )
  return (await fetch(endpoint, payload)).status
}

const isGone = (s: number) => s === 404 || s === 410

const MAX_WIDGET_BYTES = 16 * 1024
/** Шифротекст синхронизации: сжатые задачи с историей. Строка D1 — до 2 МБ. */
const MAX_VAULT_BYTES = 1536 * 1024
const VAULT_ID_RE = /^[0-9a-f]{64}$/
const VAULT_BLOB_RE = /^[A-Za-z0-9+/]+={0,2}\.[A-Za-z0-9+/]+={0,2}$/
/** Хранилище без обновлений два года считаем брошенным. */
const STALE_VAULT_MS = 730 * DAY_MS

interface VaultRow {
  blob: string
  version: number
  updated_at: number
}

/** GET /api/vault?id=… — зашифрованные данные и их версия. */
async function vaultRead(req: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const id = new URL(req.url).searchParams.get('id') ?? ''
  if (!VAULT_ID_RE.test(id)) return json(400, { error: 'invalid id' }, cors)
  const row = await env.DB.prepare('SELECT blob, version, updated_at FROM vaults WHERE id = ?1').bind(id).first<VaultRow>()
  if (!row) return json(404, { error: 'empty vault' }, cors)
  return json(200, { blob: row.blob, version: row.version, updatedAt: row.updated_at }, cors)
}

/**
 * PUT /api/vault — запись проходит, только если версия на сервере совпала с той, от которой отталкивался клиент.
 * Иначе 409 и свежая версия: клиент сливает изменения и пробует снова. Так два телефона не затирают друг друга.
 */
async function vaultWrite(req: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_VAULT_BYTES + 1024) return json(413, { error: 'too large' }, cors)
  let body: unknown
  try {
    const text = await req.text()
    if (text.length > MAX_VAULT_BYTES + 1024) return json(413, { error: 'too large' }, cors)
    body = JSON.parse(text)
  } catch {
    return json(400, { error: 'invalid body' }, cors)
  }
  const { id, blob, version } = (body ?? {}) as { id?: unknown; blob?: unknown; version?: unknown }
  if (typeof id !== 'string' || !VAULT_ID_RE.test(id)) return json(400, { error: 'invalid id' }, cors)
  if (typeof blob !== 'string' || blob.length > MAX_VAULT_BYTES || !VAULT_BLOB_RE.test(blob)) return json(400, { error: 'invalid blob' }, cors)
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) return json(400, { error: 'invalid version' }, cors)
  const now = Date.now()
  const res = await env.DB.prepare(
    `INSERT INTO vaults (id, blob, version, updated_at) VALUES (?1, ?2, 1, ?3)
     ON CONFLICT (id) DO UPDATE SET blob = excluded.blob, version = vaults.version + 1, updated_at = excluded.updated_at
     WHERE vaults.version = ?4`,
  ).bind(id, blob, now, version).run()
  // Версия не совпала — кто-то записал раньше: отдаём свежие данные для слияния.
  if (res.meta.changes === 0) {
    const cur = await env.DB.prepare('SELECT blob, version, updated_at FROM vaults WHERE id = ?1').bind(id).first<VaultRow>()
    return json(409, { blob: cur?.blob, version: cur?.version ?? 0, updatedAt: cur?.updated_at ?? 0 }, cors)
  }
  return json(200, { version: version + 1, updatedAt: now }, cors)
}

/** DELETE /api/vault — «Удалить данные из облака». */
async function vaultDelete(req: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const body = (await readJson(req)) as { id?: unknown } | undefined
  if (!body || typeof body.id !== 'string' || !VAULT_ID_RE.test(body.id)) return json(400, { error: 'invalid id' }, cors)
  await env.DB.prepare('DELETE FROM vaults WHERE id = ?1').bind(body.id).run()
  return json(200, {}, cors)
}
const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/
/** Виджет, который не обновлялся год, удаляем. */
const STALE_WIDGET_MS = 365 * DAY_MS

export async function sha256hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** POST /api/widget — приложение кладёт сводку для виджета. Токен знает только телефон. */
async function widgetWrite(req: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const body = await readJson(req)
  if (typeof body !== 'object' || body === null) return json(400, { error: 'invalid body' }, cors)
  const { token, data } = body as { token?: unknown; data?: unknown }
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return json(400, { error: 'invalid token' }, cors)
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return json(400, { error: 'invalid data' }, cors)
  const text = JSON.stringify(data)
  if (text.length > MAX_WIDGET_BYTES) return json(413, { error: 'too large' }, cors)
  await env.DB.prepare(
    `INSERT INTO widgets (token_hash, data, updated_at) VALUES (?1, ?2, ?3)
     ON CONFLICT (token_hash) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).bind(await sha256hex(token), text, Date.now()).run()
  return json(200, {}, cors)
}

/** DELETE /api/widget — выключение виджета в приложении. */
async function widgetDelete(req: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const body = (await readJson(req)) as { token?: unknown } | undefined
  if (!body || typeof body.token !== 'string' || !TOKEN_RE.test(body.token)) return json(400, { error: 'invalid token' }, cors)
  await env.DB.prepare('DELETE FROM widgets WHERE token_hash = ?1').bind(await sha256hex(body.token)).run()
  return json(200, {}, cors)
}

/** GET /api/widget?token=… — виджет Scriptable читает сводку. Без CORS: запрос идёт не из браузера. */
async function widgetRead(url: URL, env: Env): Promise<Response> {
  const token = url.searchParams.get('token') ?? ''
  if (!TOKEN_RE.test(token)) return new Response(JSON.stringify({ error: 'invalid token' }), { status: 400, headers: { 'Content-Type': 'application/json' } })
  const row = await env.DB.prepare('SELECT data, updated_at FROM widgets WHERE token_hash = ?1').bind(await sha256hex(token)).first<{ data: string; updated_at: number }>()
  if (!row) return new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } })
  return new Response(JSON.stringify({ updatedAt: row.updated_at, ...JSON.parse(row.data) }), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

const dropDevices = (env: Env, endpoints: string[]) => {
  const list = JSON.stringify(endpoints)
  return [
    env.DB.prepare('DELETE FROM reminders WHERE endpoint IN (SELECT value FROM json_each(?1))').bind(list),
    env.DB.prepare('DELETE FROM devices WHERE endpoint IN (SELECT value FROM json_each(?1))').bind(list),
  ]
}

async function subscribe(req: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const now = Date.now()
  const p = parseSubscribe(await readJson(req), now)
  if (!p.ok) return json(400, { error: p.error }, cors)
  const { endpoint, keys, reminders } = p.value
  // Весь список устройства заменяется одной транзакцией; вставка через json_each — один запрос вместо сотен.
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO devices (endpoint, p256dh, auth, updated_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, updated_at = excluded.updated_at`,
    ).bind(endpoint, keys.p256dh, keys.auth, now),
    env.DB.prepare('DELETE FROM reminders WHERE endpoint = ?1').bind(endpoint),
    env.DB.prepare(
      `INSERT INTO reminders (endpoint, at, title, body, tag, url, badge)
       SELECT ?1, json_extract(value, '$.at'), json_extract(value, '$.title'), json_extract(value, '$.body'),
              json_extract(value, '$.tag'), json_extract(value, '$.url'), json_extract(value, '$.badge')
       FROM json_each(?2)`,
    ).bind(endpoint, JSON.stringify(reminders)),
  ])
  return json(200, { reminders: reminders.length }, cors)
}

async function unsubscribe(req: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const p = parseEndpoint(await readJson(req))
  if (!p.ok) return json(400, { error: p.error }, cors)
  await env.DB.batch(dropDevices(env, [p.value]))
  return json(200, {}, cors)
}

async function test(req: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const p = parseEndpoint(await readJson(req))
  if (!p.ok) return json(400, { error: p.error }, cors)
  const d = await env.DB.prepare('SELECT p256dh, auth, last_test_at FROM devices WHERE endpoint = ?1')
    .bind(p.value)
    .first<{ p256dh: string; auth: string; last_test_at: number | null }>()
  if (!d) return json(404, { error: 'unknown device' }, cors)
  const now = Date.now()
  if (d.last_test_at !== null && now - d.last_test_at < TEST_COOLDOWN_MS) return json(429, { error: 'too many tests' }, cors)
  await env.DB.prepare('UPDATE devices SET last_test_at = ?1 WHERE endpoint = ?2').bind(now, p.value).run()
  const status = await sendPush(env, p.value, { p256dh: d.p256dh, auth: d.auth }, {
    title: 'Уведомления работают', body: 'DayFlow напомнит о задачах вовремя.', tag: 'test', url: '/', badge: null,
  })
  if (isGone(status)) {
    await env.DB.batch(dropDevices(env, [p.value]))
    return json(410, { error: 'subscription expired' }, cors)
  }
  return status >= 200 && status < 300 ? json(200, {}, cors) : json(502, { error: `push service ${status}` }, cors)
}

export async function sendDue(env: Env, now = Date.now()): Promise<{ sent: number; gone: number }> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM reminders WHERE at < ?1').bind(now - STALE_REMINDER_MS),
    env.DB.prepare('DELETE FROM reminders WHERE endpoint IN (SELECT endpoint FROM devices WHERE updated_at < ?1)').bind(now - STALE_DEVICE_MS),
    env.DB.prepare('DELETE FROM devices WHERE updated_at < ?1').bind(now - STALE_DEVICE_MS),
    env.DB.prepare('DELETE FROM widgets WHERE updated_at < ?1').bind(now - STALE_WIDGET_MS),
    env.DB.prepare('DELETE FROM vaults WHERE updated_at < ?1').bind(now - STALE_VAULT_MS),
  ])
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.title, r.body, r.tag, r.url, r.badge, d.endpoint, d.p256dh, d.auth
     FROM reminders r JOIN devices d ON d.endpoint = r.endpoint
     WHERE r.at <= ?1 ORDER BY r.at LIMIT ?2`,
  ).bind(now, SEND_LIMIT).all<Row>()
  if (!results.length) return { sent: 0, gone: 0 }
  const done: number[] = []
  const gone = new Set<string>()
  for (const r of results) {
    if (gone.has(r.endpoint)) continue
    let status: number
    try {
      status = await sendPush(env, r.endpoint, { p256dh: r.p256dh, auth: r.auth }, r)
    } catch (e) {
      // Испорченные ключи подписки (DataError) не починятся сами — удаляем устройство, а не повторяем 6 часов.
      if (e instanceof Error && e.name === 'DataError') gone.add(r.endpoint)
      else console.error('push failed', e)
      continue
    }
    if (isGone(status)) gone.add(r.endpoint)
    // 429 и 5xx — временные сбои: напоминание останется до следующего запуска (но не дольше 6 часов).
    else if (status !== 429 && status < 500) done.push(r.id)
  }
  const st = gone.size ? dropDevices(env, [...gone]) : []
  if (done.length) st.push(env.DB.prepare('DELETE FROM reminders WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(done)))
  if (st.length) await env.DB.batch(st)
  return { sent: done.length, gone: gone.size }
}

export default {
  async fetch(req, env): Promise<Response> {
    const cors = corsHeaders(req.headers.get('Origin'), env.ALLOWED_ORIGINS)
    const { pathname } = new URL(req.url)
    if (pathname === '/health') return new Response('ok')
    if (pathname === '/api/widget' && req.method === 'GET') {
      try {
        return await widgetRead(new URL(req.url), env)
      } catch (e) {
        console.error(e)
        return new Response('{"error":"server error"}', { status: 500 })
      }
    }
    if (!cors) return new Response('Forbidden', { status: 403 })
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    try {
      if (pathname === '/api/subscribe' && req.method === 'POST') return await subscribe(req, env, cors)
      if (pathname === '/api/subscribe' && req.method === 'DELETE') return await unsubscribe(req, env, cors)
      if (pathname === '/api/test' && req.method === 'POST') return await test(req, env, cors)
      if (pathname === '/api/widget' && req.method === 'POST') return await widgetWrite(req, env, cors)
      if (pathname === '/api/widget' && req.method === 'DELETE') return await widgetDelete(req, env, cors)
      if (pathname === '/api/vault' && req.method === 'GET') return await vaultRead(req, env, cors)
      if (pathname === '/api/vault' && req.method === 'PUT') return await vaultWrite(req, env, cors)
      if (pathname === '/api/vault' && req.method === 'DELETE') return await vaultDelete(req, env, cors)
    } catch (e) {
      console.error(e)
      return json(500, { error: 'server error' }, cors)
    }
    return json(404, { error: 'not found' }, cors)
  },
  async scheduled(_c, env, ctx): Promise<void> {
    ctx.waitUntil(sendDue(env).then(() => undefined))
  },
} satisfies ExportedHandler<Env>
