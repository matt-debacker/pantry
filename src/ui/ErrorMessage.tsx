import type { ReactNode } from 'react'

/** An error, read out by screen readers as it appears. Shows nothing when there is none. */
export function ErrorMessage({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="error">
      {children}
    </p>
  )
}
