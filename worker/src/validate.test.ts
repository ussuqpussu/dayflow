import { describe, expect, it } from 'vitest'
import { corsHeaders } from './index'
import { isPushEndpoint, parseSubscribe } from './validate'

const NOW = 1_800_000_000_000
const base = {
  endpoint: 'https://web.push.apple.com/QAbc123',
  keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
}
const rem = (p: object) => ({ at: NOW + 60_000, title: 'DayFlow', body: 'Позвонить Борису', tag: 't1|0', url: '/?open=t1', badge: 2, ...p })

describe('проверка запросов', () => {
  it('только настоящие пуш-сервисы', () => {
    expect(isPushEndpoint('https://web.push.apple.com/x')).toBe(true)
    expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/x')).toBe(true)
    expect(isPushEndpoint('https://evil.example.com/x')).toBe(false)
    expect(isPushEndpoint('http://web.push.apple.com/x')).toBe(false)
  })
  it('прошедшие напоминания и дубли по тегу отбрасываются', () => {
    const r = parseSubscribe({ ...base, reminders: [rem({}), rem({ body: 'дубль' }), rem({ tag: 'old', at: NOW - 1 })] }, NOW)
    expect(r.ok && r.value.reminders.map((x) => x.body)).toEqual(['Позвонить Борису'])
  })
  it('ссылка только внутрь приложения', () => {
    expect(parseSubscribe({ ...base, reminders: [rem({ url: 'https://evil.com' })] }, NOW).ok).toBe(false)
    expect(parseSubscribe({ ...base, reminders: [rem({ url: '//evil.com' })] }, NOW).ok).toBe(false)
  })
  it('слишком далёкое будущее и плохие ключи не принимаются', () => {
    expect(parseSubscribe({ ...base, reminders: [rem({ at: NOW + 50 * 86400000 })] }, NOW).ok).toBe(false)
    expect(parseSubscribe({ ...base, keys: { p256dh: 'x', auth: 'y' }, reminders: [] }, NOW).ok).toBe(false)
  })
  it('CORS только для своего сайта', () => {
    expect(corsHeaders('https://dayflow-cf0.pages.dev', 'https://dayflow-cf0.pages.dev,http://localhost:5173')).not.toBeNull()
    expect(corsHeaders('https://evil.com', 'https://dayflow-cf0.pages.dev')).toBeNull()
    expect(corsHeaders(null, 'https://dayflow-cf0.pages.dev')).toBeNull()
  })
})
