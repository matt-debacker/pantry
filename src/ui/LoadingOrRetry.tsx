import type { ReactNode } from 'react'

/** What a screen shows before its data arrives: Loading, or its error and a Try again button. */
export function LoadingOrRetry({
  loading,
  error,
  onRetry,
}: {
  loading: boolean
  error: ReactNode
  onRetry: () => void
}) {
  return (
    <>
      {error}
      {loading ? (
        <p role="status">Loading…</p>
      ) : (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </>
  )
}
