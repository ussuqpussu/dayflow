import { describe, expect, it } from 'vitest'
import { EMPTY_SYNC } from '../domain/merge'
import { emptyDraft } from '../domain/tasks'
import { createSyncCode, decryptSync, encryptSync, normalizeSyncCode, vaultId } from './crypto'

describe('шифрование синхронизации', () => {
  it('код: формат, нормализация, отклонение мусора', () => {
    const c = createSyncCode()
    expect(c).toMatch(/^[A-HJ-NP-Z2-9]{6}(-[A-HJ-NP-Z2-9]{6}){3}$/)
    expect(normalizeSyncCode(c.toLowerCase().replace(/-/g, ' '))).toBe(c)
    expect(normalizeSyncCode('ABC')).toBeNull()
    expect(normalizeSyncCode('O'.repeat(24))).toBeNull()
  })

  it('шифрует и расшифровывает, сервер не видит текста', async () => {
    const code = createSyncCode()
    const data = { ...EMPTY_SYNC, tasks: [{ ...emptyDraft({ title: 'Секретная задача' }), id: 'a' } as never] }
    const blob = await encryptSync(data, code)
    expect(blob).toMatch(/^[A-Za-z0-9+/]+={0,2}\.[A-Za-z0-9+/]+={0,2}$/)
    expect(atob(blob.split('.')[1])).not.toContain('Секретная')
    expect((await decryptSync(blob, code)).tasks[0].title).toBe('Секретная задача')
  })

  it('чужой код не подходит', async () => {
    const blob = await encryptSync(EMPTY_SYNC, createSyncCode())
    await expect(decryptSync(blob, createSyncCode())).rejects.toThrow('Код не подходит')
  })

  it('адрес хранилища зависит от кода и не совпадает с ключом', async () => {
    const c = createSyncCode()
    expect(await vaultId(c)).toMatch(/^[0-9a-f]{64}$/)
    expect(await vaultId(c)).toBe(await vaultId(c))
    expect(await vaultId(c)).not.toBe(await vaultId(createSyncCode()))
  })

  it('тысяча задач сжимается и укладывается в лимит сервера', async () => {
    const tasks = Array.from({ length: 1000 }, (_, i) => ({ ...emptyDraft({ title: `Задача номер ${i} с заметкой`, note: 'Позвонить и уточнить детали проекта' }), id: `id-${i}`, status: 'active', createdAt: i, updatedAt: i, version: 1 }) as never)
    const blob = await encryptSync({ ...EMPTY_SYNC, tasks }, createSyncCode())
    expect(blob.length).toBeLessThan(1536 * 1024)
  })
})
