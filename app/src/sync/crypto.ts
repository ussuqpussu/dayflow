/**
 * Шифрование для синхронизации. Данные шифруются на телефоне ключом из секретного кода;
 * сервер получает только шифротекст и адрес хранилища, из которых ни код, ни ключ не восстановить.
 */
import type { SyncData } from '../domain/merge'

/** Алфавит кода без похожих символов (0/O, 1/I). */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
/** 24 символа по 5 бит — 120 бит случайности. */
export const CODE_LENGTH = 24
const GROUP = 6

export class SyncError extends Error {}

export function createSyncCode(): string {
  // 256 делится на 32 без остатка — равномерное распределение символов.
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  return format([...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join(''))
}

/** Приводит введённый код к виду «ABCDEF-GHJKLM-…»; null — код неверной длины или с чужими символами. */
export function normalizeSyncCode(value: string): string | null {
  const s = value.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (s.length !== CODE_LENGTH || ![...s].every((c) => ALPHABET.includes(c))) return null
  return format(s)
}

const format = (s: string) => (s.match(new RegExp(`.{1,${GROUP}}`, 'g')) ?? []).join('-')

function ascii(s: string): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(new ArrayBuffer(s.length))
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i)
  return b
}

async function hkdf(code: string, info: string): Promise<ArrayBuffer> {
  const material = await crypto.subtle.importKey('raw', ascii(code.replace(/-/g, '')), 'HKDF', false, ['deriveBits'])
  return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: ascii('dayflow-sync'), info: ascii(info) }, material, 256)
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

/** Адрес хранилища на сервере: 64 шестнадцатеричных символа. */
export async function vaultId(code: string): Promise<string> {
  return hex(await hkdf(code, 'vault-id'))
}

async function key(code: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', await hkdf(code, 'vault-key'), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/** base64 порциями: String.fromCharCode(...огромный массив) падает на больших данных. */
function toB64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

function fromB64(v: string): Uint8Array<ArrayBuffer> {
  const bin = atob(v)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function pipe(data: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer()
  return new Uint8Array(buf)
}

/** «iv.шифротекст» в base64. Внутри — сжатый JSON с версией формата. */
export async function encryptSync(data: SyncData, code: string): Promise<string> {
  const plain = new TextEncoder().encode(JSON.stringify({ f: 1, data }))
  const packed = await pipe(new Uint8Array(plain), new CompressionStream('gzip'))
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(code), packed)
  return `${toB64(iv)}.${toB64(new Uint8Array(ct))}`
}

export async function decryptSync(blob: string, code: string): Promise<SyncData> {
  const [ivPart, dataPart] = blob.split('.')
  if (!ivPart || !dataPart) throw new SyncError('Данные в облаке повреждены')
  let packed: ArrayBuffer
  try {
    packed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(ivPart) }, await key(code), fromB64(dataPart))
  } catch {
    throw new SyncError('Код не подходит к данным в облаке')
  }
  try {
    const json = JSON.parse(new TextDecoder().decode(await pipe(new Uint8Array(packed), new DecompressionStream('gzip'))))
    if (json?.f !== 1 || typeof json.data !== 'object') throw new Error()
    const d = json.data as SyncData
    if (!Array.isArray(d.tasks) || !Array.isArray(d.categories) || !Array.isArray(d.occurrences) || !Array.isArray(d.events)) throw new Error()
    return { ...d, tombstones: d.tombstones ?? {} }
  } catch {
    throw new SyncError('Данные в облаке повреждены или от более новой версии приложения')
  }
}
