import type { CSSProperties, ReactNode } from 'react'
import { ErrorMessage } from './ErrorMessage'
import { useCoveredHeight } from './useCoveredHeight'

/**
 * An error that floats above the tab bar, or above the keyboard while that is open, for actions
 * made far down a scrolled screen. It stays until dismissed, so it can't be missed. Shows nothing
 * when there is none.
 */
export function ErrorToast({
  children,
  onDismiss,
}: {
  children: ReactNode
  onDismiss: () => void
}) {
  const covered = useCoveredHeight()
  if (!children) return null
  return (
    <div className="toast" style={{ '--covered-height': `${covered}px` } as CSSProperties}>
      <ErrorMessage>{children}</ErrorMessage>
      <button type="button" className="quiet danger-text" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  )
}
