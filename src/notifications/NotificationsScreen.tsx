import { useEffect, useState, type ReactNode } from 'react'
import { daysUntil, toISODate, toLocalDate } from '@shelftotable/core/inventory/dates'
import type { AppNotification } from '@shelftotable/core/notifications/notificationsClient'
import { errorText } from '../lib/errorText'
import { platform } from '../platform'
import { ErrorMessage } from '../ui/ErrorMessage'
import { Icon } from '../ui/icons'
import { LoadingOrRetry } from '../ui/LoadingOrRetry'
import { Sheet } from '../ui/Sheet'

const shortDate = (isoDate: string) =>
  toLocalDate(isoDate).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

function sentOn(localDate: string): string {
  const days = daysUntil(localDate)
  return days === 0 ? 'Today' : days === -1 ? 'Yesterday' : shortDate(localDate)
}

/** The bell that opens the screen, with how many notifications are unread. */
export function NotificationsBell({ unread, onOpen }: { unread: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="icon-button bell"
      aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
      onClick={onOpen}
    >
      <Icon name="bell" />
      {unread > 0 && (
        <span className="bell-count" aria-hidden="true">
          {unread}
        </span>
      )}
    </button>
  )
}

/** Everything the app has told the member, over whatever they were doing, so nothing typed is lost. */
export function NotificationsScreen({
  notifications,
  error,
  reload,
  close,
  decline,
  onViewInvite,
  onTurnOnPush,
}: {
  /** Null until they load. */
  notifications: AppNotification[] | null
  error: string | null
  reload: () => void
  close: () => void
  decline: (id: string) => Promise<void>
  /** Opens the page where the member joins the invite's household. */
  onViewInvite: (code: string) => void
  /** Lets this phone show notifications. */
  onTurnOnPush?: () => Promise<void>
}) {
  return (
    <Sheet
      label="Notifications"
      onClose={close}
      closeOn="escape"
      className="notifications-sheet"
      handle={false}
    >
      <header className="notifications-header">
        <h2>Notifications</h2>
        <button type="button" className="icon-button" aria-label="Close" onClick={close}>
          <Icon name="cross" />
        </button>
      </header>
      {onTurnOnPush && <PushOffer onTurnOn={onTurnOnPush} />}
      {/* The list below may then be missing what was just announced. */}
      {notifications && error && <ErrorMessage>{error}</ErrorMessage>}
      {!notifications ? (
        <LoadingOrRetry
          loading={!error}
          error={<ErrorMessage>{error}</ErrorMessage>}
          onRetry={reload}
        />
      ) : notifications.length === 0 ? (
        <p className="empty">
          Nothing here yet. Household invites show up here, and so does news of someone joining.
        </p>
      ) : (
        <ul className="notifications">
          {notifications.map((n) => (
            <li key={n.id}>
              {n.kind === 'member_joined' ? (
                <Notice
                  title={`${n.name} joined ${n.householdName}`}
                  detail={sentOn(toISODate(new Date(n.joinedAt)))}
                />
              ) : (
                <Notice
                  title={`${n.invitedBy ?? 'Someone'} invited you to ${n.householdName}`}
                  detail={`Expires ${shortDate(toISODate(new Date(n.expiresAt)))}`}
                >
                  <div className="actions">
                    <button type="button" className="primary" onClick={() => onViewInvite(n.code)}>
                      View invite
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `Decline the invite to ${n.householdName}? Its code still works if you change your mind.`,
                          )
                        )
                          void decline(n.id)
                      }}
                    >
                      Decline
                    </button>
                  </div>
                </Notice>
              )}
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}

function Notice({
  title,
  detail,
  children,
}: {
  title: string
  detail: string
  children?: ReactNode
}) {
  return (
    <div className="notification-notice">
      <span className="notification-title">{title}</span>
      <span className="meta">{detail}</span>
      {children}
    </div>
  )
}

/** Offers to turn on notifications while iOS hasn't asked yet. After that, only Settings can. */
function PushOffer({ onTurnOn }: { onTurnOn: () => Promise<void> }) {
  const [canAsk, setCanAsk] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    platform.nativePush?.permission().then(
      (permission) => active && setCanAsk(permission === 'prompt'),
      () => {},
    )
    return () => {
      active = false
    }
  }, [])
  if (!canAsk && !error) return null
  return (
    <div className="notice push-offer">
      <span>Get household invites on this phone even when the app is closed.</span>
      <ErrorMessage>{error}</ErrorMessage>
      <button
        type="button"
        onClick={() => {
          setError(null)
          onTurnOn().then(
            () => setCanAsk(false),
            (err: unknown) => setError(errorText(err, 'Could not turn on notifications')),
          )
        }}
      >
        Turn on notifications
      </button>
    </div>
  )
}
