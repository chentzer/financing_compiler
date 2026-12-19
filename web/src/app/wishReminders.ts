import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { WishItem } from '../data/Backend'

/** A deadline this many days away (or fewer) counts as near. */
export const DUE_DAYS = 7

/** Whole days from today to a YYYY-MM-DD deadline (0 = today, negative = passed); null without one. */
export function daysLeft(deadline: string, today = new Date()): number | null {
  const m = deadline.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return null
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((new Date(+m[1], +m[2] - 1, +m[3]).getTime() - start.getTime()) / 864e5)
}

export const dueSoon = (w: WishItem) => {
  const d = daysLeft(w.deadline)
  return d !== null && d >= 0 && d <= DUE_DAYS
}

const native = Capacitor.isNativePlatform()

if (native) {
  // Tapping a reminder opens the wishlist.
  LocalNotifications.addListener('localNotificationActionPerformed', () => {
    location.hash = '#/wishlist'
  }).catch(() => undefined)
}

/** Android asks once for permission to show notifications (call when a deadline is saved). */
export async function askReminderPermission(): Promise<void> {
  if (!native) return
  try {
    if ((await LocalNotifications.checkPermissions()).display === 'prompt') await LocalNotifications.requestPermissions()
  } catch {
    /* no reminders, the in-app "due soon" still shows */
  }
}

/** Android: notifications at 9 am a week before an item's deadline and on the day. Re-planned every time the list loads. */
export async function planWishReminders(items: WishItem[]): Promise<void> {
  if (!native) return
  try {
    if ((await LocalNotifications.checkPermissions()).display !== 'granted') return
    const old = (await LocalNotifications.getPending()).notifications.filter((n) => n.extra?.wish)
    if (old.length) await LocalNotifications.cancel({ notifications: old.map((n) => ({ id: n.id })) })
    const now = Date.now()
    const notifications = items.flatMap((w) => {
      const m = w.deadline.match(/^(\d{4})-(\d{2})-(\d{2})$/)
      if (!m) return []
      const at = (daysBefore: number) => new Date(+m[1], +m[2] - 1, +m[3] - daysBefore, 9)
      return [
        { id: noteId(w.key), at: at(DUE_DAYS), title: 'Wishlist: one week left', body: `${w.item}: buy by ${w.deadline}` },
        { id: noteId(`${w.key}#day`), at: at(0), title: 'Wishlist: deadline today', body: `${w.item}: today is the day to buy it` },
      ]
        .filter((n) => n.at.getTime() > now) // a time already gone is skipped; the app still shows it as due
        .map(({ at, ...n }) => ({ ...n, schedule: { at, allowWhileIdle: true }, extra: { wish: w.key } }))
    })
    if (notifications.length) await LocalNotifications.schedule({ notifications })
  } catch {
    /* reminders never break the list */
  }
}

/** A stable positive 32-bit id per item key. */
function noteId(key: string): number {
  let h = 0
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) | 0
  return (Math.abs(h) % 2_000_000_000) + 1
}
