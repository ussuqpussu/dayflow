import type { PlannedReminder } from '../domain/reminders'

/**
 * Напоминания в установленных версиях: .exe (Electron) и .apk (Capacitor).
 * Там нет веб-пушей, поэтому расписание ставится на самом устройстве и приходит без сервера.
 */
interface DesktopBridge {
  schedule(list: PlannedReminder[]): Promise<void>
  permission(): Promise<boolean>
  getAutostart(): Promise<boolean>
  setAutostart(on: boolean): Promise<boolean>
}

declare global {
  interface Window {
    dayflowDesktop?: DesktopBridge
    Capacitor?: { isNativePlatform(): boolean }
  }
}

export type NativeKind = 'desktop' | 'android' | null

export function nativeKind(): NativeKind {
  if (typeof window === 'undefined') return null
  if (window.dayflowDesktop) return 'desktop'
  if (window.Capacitor?.isNativePlatform()) return 'android'
  return null
}

/** Номер уведомления для Android: 32-битное число из метки. */
function numId(tag: string): number {
  let h = 0
  for (let i = 0; i < tag.length; i++) h = (Math.imul(h, 31) + tag.charCodeAt(i)) | 0
  return Math.abs(h) || 1
}

export async function nativePermission(): Promise<boolean> {
  const kind = nativeKind()
  if (kind === 'desktop') return window.dayflowDesktop!.permission()
  if (kind === 'android') {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const p = await LocalNotifications.requestPermissions()
    return p.display === 'granted'
  }
  return false
}

/** Заменяет всё запланированное новым списком. Пустой список — снять все напоминания. */
export async function nativeSchedule(list: PlannedReminder[]): Promise<void> {
  const kind = nativeKind()
  if (kind === 'desktop') return window.dayflowDesktop!.schedule(list)
  if (kind !== 'android') return
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  const pending = await LocalNotifications.getPending()
  if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) })
  const now = Date.now()
  const items = list.filter((r) => r.at > now)
  if (!items.length) return
  await LocalNotifications.schedule({
    notifications: items.map((r) => ({
      id: numId(r.tag),
      title: r.title,
      body: r.body,
      schedule: { at: new Date(r.at), allowWhileIdle: true },
      extra: { url: r.url },
    })),
  })
}

/** Нажатие на уведомление в Android открывает задачу. */
export async function listenNativeTaps(open: (url: string) => void): Promise<void> {
  if (nativeKind() !== 'android') return
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  await LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
    const url = (e.notification.extra as { url?: string } | undefined)?.url
    if (url) open(url)
  })
}
