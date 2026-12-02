import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { db } from '../db/db'
import { createRepo } from '../db/repo'
import { toLocalDate } from '../domain/dates'
import type { Category, Occurrence, Task, TaskEvent } from '../domain/types'

export const repo = createRepo(db)

/** Все задачи из базы; обновляются сами при любом изменении. undefined — база ещё открывается. */
export function useTasks(): Task[] | undefined {
  return useLiveQuery(() => db.tasks.toArray(), [])
}

export function useOccurrences(): Occurrence[] | undefined {
  return useLiveQuery(() => db.occurrences.toArray(), [])
}

export function useCategories(): Category[] {
  return useLiveQuery(() => db.categories.orderBy('order').toArray(), []) ?? []
}

export function useTaskEvents(taskId: string | null): TaskEvent[] {
  return useLiveQuery(() => (taskId ? db.events.where('taskId').equals(taskId).reverse().sortBy('at') : []), [taskId]) ?? []
}

/** Текущий момент; обновляется раз в минуту и при возвращении в приложение (смена даты, часового пояса). */
export function useNow(): { now: Date; today: string } {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date())
    const id = window.setInterval(tick, 60_000)
    const vis = () => document.visibilityState === 'visible' && tick()
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [])
  return { now, today: toLocalDate(now) }
}

export type ThemeChoice = 'auto' | 'light' | 'dark'
export const ACCENTS = ['sky', 'peach', 'mint', 'dusk', 'lime', 'garnet', 'ocean', 'sand', 'graphite'] as const
export type Accent = (typeof ACCENTS)[number]
export const ACCENT_SWATCH: Record<Accent, string> = {
  sky: '#a8cdff', peach: '#ffb4a2', mint: '#7ee0c3', dusk: '#d8b4fe', lime: '#d4f46a',
  garnet: '#ff9aa2', ocean: '#7fd7e8', sand: '#e8c39e', graphite: '#d8d8dd',
}

interface Appearance {
  theme: ThemeChoice
  accent: Accent
}

const KEY = 'dayflow.appearance'

function readAppearance(): Appearance {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Appearance>
    return {
      theme: v.theme === 'light' || v.theme === 'dark' ? v.theme : 'auto',
      accent: ACCENTS.includes(v.accent as Accent) ? (v.accent as Accent) : 'sky',
    }
  } catch {
    return { theme: 'auto', accent: 'sky' }
  }
}

export function applyAppearance(a: Appearance): void {
  const el = document.documentElement
  if (a.theme === 'auto') delete el.dataset.theme
  else el.dataset.theme = a.theme
  el.dataset.accent = a.accent
}

let current: Appearance | null = null
const listeners = new Set<() => void>()

function getAppearance(): Appearance {
  if (!current) current = readAppearance()
  return current
}

/** Тема и акцент. Хранятся на устройстве (это настройка вида, а не данные задач). Общие для всех экранов. */
export function useAppearance(): [Appearance, (patch: Partial<Appearance>) => void] {
  const a = useSyncExternalStore((cb) => {
    listeners.add(cb)
    return () => listeners.delete(cb)
  }, getAppearance)
  const update = (patch: Partial<Appearance>) => {
    current = { ...getAppearance(), ...patch }
    applyAppearance(current)
    try {
      localStorage.setItem(KEY, JSON.stringify(current))
    } catch {
      // Хранилище недоступно (приватный режим) — настройка действует до перезапуска.
    }
    listeners.forEach((l) => l())
  }
  return [a, update]
}

export function initAppearance(): void {
  applyAppearance(readAppearance())
}
