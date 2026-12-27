import {
  daysUntil,
  expiryStatus,
  shortExpiry,
  toLocalDate,
} from '@shelftotable/core/inventory/dates'
import { formatAmount } from '@shelftotable/core/inventory/reference'
import { LOCATION_LABELS, type Unit } from '@shelftotable/core/inventory/types'
import type { AppNotification } from '@shelftotable/core/notifications/notificationsClient'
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
  units,
  error,
  onRetry,
  onClose,
}: {
  /** Null until they load. */
  notifications: AppNotification[] | null
  units: Unit[]
  error: string | null
  onRetry: () => void
  onClose: () => void
}) {
  return (
    <Sheet
      label="Notifications"
      onClose={onClose}
      closeOn="escape"
      className="notifications-sheet"
      handle={false}
    >
      <header className="notifications-header">
        <h2>Notifications</h2>
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
          <Icon name="cross" />
        </button>
      </header>
      {/* The list below may then be missing what was just announced. */}
      {notifications && error && <ErrorMessage>{error}</ErrorMessage>}
      {!notifications ? (
        <LoadingOrRetry
          loading={!error}
          error={<ErrorMessage>{error}</ErrorMessage>}
          onRetry={onRetry}
        />
      ) : notifications.length === 0 ? (
        <p className="empty">
          Nothing here yet. With the daily digest on, food that is about to expire is listed here.
        </p>
      ) : (
        <ul className="notifications">
          {notifications.map((notification, index) => (
            <li key={notification.id}>
              <Digest digest={notification} units={units} startOpen={index === 0} />
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}

function Digest({
  digest,
  units,
  startOpen,
}: {
  digest: AppNotification
  units: Unit[]
  startOpen: boolean
}) {
  const { items, localDate } = digest
  // Items on an older digest may be long gone, so it gives plain dates, not "Expired" today.
  const isToday = daysUntil(localDate) === 0
  return (
    <details open={startOpen}>
      <summary>
        <span className="notification-title">Food to use soon</span>
        <span className="meta">
          {sentOn(localDate)}, {items.length} {items.length === 1 ? 'item' : 'items'}
        </span>
      </summary>
      <ul className="notification-items">
        {items.map((item, index) => (
          <li key={index}>
            <span>
              {item.name}
              <span className="meta">
                {[
                  item.brand,
                  formatAmount(item.quantity, item.unit, units),
                  LOCATION_LABELS[item.location],
                ]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </span>
            {isToday ? (
              <span className={`badge expiry-${expiryStatus(item.expiryDate)}`}>
                {shortExpiry(item.expiryDate)}
              </span>
            ) : (
              <span className="meta">Expiry {shortDate(item.expiryDate)}</span>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}
