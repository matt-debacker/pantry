import { useCallback, useEffect, useState } from 'react'
import type {
  AppNotification,
  NotificationsClient,
} from '@shelftotable/core/notifications/notificationsClient'
import { onAppFocus } from '../household/onAppFocus'
import { errorText } from '../lib/errorText'
import { platform } from '../platform'

/**
 * The member's notifications and whether their screen is open. They load at the start, whenever
 * the app comes back into view, and when the screen opens, which a tapped push also does. A tapped
 * daily digest is about the pantry instead, so it closes the screen and calls `onDigestTap`, which
 * must stay the same function between renders. Without a client (nobody signed in) there are none.
 */
export function useNotifications(client: NotificationsClient | undefined, onDigestTap: () => void) {
  /** Null until the first load. */
  const [notifications, setNotifications] = useState<AppNotification[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)

  // Someone else signed in: nothing of the last person's may show.
  const [loadedFor, setLoadedFor] = useState(client)
  if (loadedFor !== client) {
    setLoadedFor(client)
    setNotifications(null)
    setError(null)
    setIsOpen(false)
  }

  const reload = useCallback(() => {
    setError(null)
    setAttempt((n) => n + 1)
  }, [])
  const open = useCallback(() => {
    setIsOpen(true)
    reload()
  }, [reload])
  const close = useCallback(() => setIsOpen(false), [])

  useEffect(() => {
    let active = true
    client?.list().then(
      (list) => active && setNotifications(list),
      (err: unknown) => active && setError(errorText(err, 'Could not load your notifications')),
    )
    return () => {
      active = false
    }
  }, [client, attempt])

  useEffect(() => onAppFocus(reload), [reload])
  useEffect(() => {
    if (!client) return
    return platform.nativePush?.onTap((kind) => {
      if (kind !== 'expiry_digest') return open()
      close()
      onDigestTap()
    })
  }, [client, open, close, onDigestTap])

  useEffect(() => {
    const unread = (notifications ?? []).filter((n) => !n.read).map((n) => n.id)
    if (!client || !isOpen || unread.length === 0) return
    client.markRead(unread).then(
      () =>
        setNotifications(
          (list) => list && list.map((n) => (unread.includes(n.id) ? { ...n, read: true } : n)),
        ),
      // They stay unread, and are marked again next time the screen opens.
      () => {},
    )
  }, [client, isOpen, notifications])

  const decline = useCallback(
    async (id: string) => {
      try {
        await client?.remove(id)
        setNotifications((list) => list && list.filter((n) => n.id !== id))
      } catch (err) {
        setError(errorText(err, 'Could not decline the invite'))
      }
    },
    [client],
  )

  return {
    notifications,
    unreadCount: (notifications ?? []).filter((n) => !n.read).length,
    error,
    isOpen,
    open,
    close,
    reload,
    decline,
  }
}
