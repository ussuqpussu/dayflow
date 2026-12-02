import { describe, expect, it, vi } from 'vitest'

vi.mock('../db/db', () => ({ db: {} }))
vi.mock('./push', () => ({ PUSH_API: 'https://dayflow-api.example.workers.dev' }))

describe('скрипт виджета', () => {
  it('вписывает адрес сервера и токен', async () => {
    const { scriptFor } = await import('./widgetSync')
    const s = scriptFor('TOKEN_abc-123_xyz_0123456789abcdefghij')
    expect(s).toContain(`const API = "https://dayflow-api.example.workers.dev"`)
    expect(s).toContain(`const TOKEN = "TOKEN_abc-123_xyz_0123456789abcdefghij"`)
    expect(s).not.toContain('__TOKEN__')
    expect(s).not.toContain('__API__')
    expect(s).toContain(`const SHORTCUT = "Открыть DayFlow"`)
    expect(scriptFor('TOKEN_abc-123_xyz_0123456789abcdefghij', false)).toContain(`const SHORTCUT = ""`)
  })
})
