import type { ReactNode } from 'react'
import { ErrorMessage } from './ErrorMessage'
import { Toast } from './Toast'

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
  if (!children) return null
  return (
    <Toast>
      <ErrorMessage>{children}</ErrorMessage>
      <button type="button" className="quiet danger-text" onClick={onDismiss}>
        Dismiss
      </button>
    </Toast>
  )
}
