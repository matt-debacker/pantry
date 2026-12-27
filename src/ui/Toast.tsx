import type { CSSProperties, ReactNode } from 'react'
import { useCoveredHeight } from './useCoveredHeight'

/** A box that floats above the tab bar, or above the keyboard while that is open. */
export function Toast({ className, children }: { className?: string; children: ReactNode }) {
  const covered = useCoveredHeight()
  return (
    <div
      className={className ? `toast ${className}` : 'toast'}
      style={{ '--covered-height': `${covered}px` } as CSSProperties}
    >
      {children}
    </div>
  )
}
