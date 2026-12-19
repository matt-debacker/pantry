import { useEffect, useState } from 'react'
import type { InviteClient, InvitePreview } from '@shelftotable/core/household/inviteClient'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; preview: InvitePreview | null }

const problems = {
  used: 'This invite link has already been used.',
  cancelled: 'This invite link was cancelled.',
  expired: 'This invite link has expired.',
}

const message = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback

/**
 * Asks whether to join the household from an invite link. Calls `onDone` once
 * the person joins, says not now, or the link can't be used, so the app can
 * forget the code and load their household.
 */
export function JoinInviteScreen({
  invites,
  code,
  onDone,
}: {
  invites: InviteClient
  code: string
  onDone: () => void
}) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    invites.preview(code).then(
      (preview) => {
        if (!active) return
        if (preview?.alreadyMember) onDone()
        else setState({ status: 'ready', preview })
      },
      (err: unknown) =>
        active && setState({ status: 'error', message: message(err, 'Could not load the invite') }),
    )
    return () => {
      active = false
    }
  }, [invites, code, attempt, onDone])

  async function join() {
    setBusy(true)
    setError(null)
    try {
      await invites.accept(code)
      onDone()
    } catch (err) {
      setError(message(err, 'Could not join the household'))
      setBusy(false)
    }
  }

  if (state.status === 'loading') {
    return <p className="meta">Loading your invite…</p>
  }
  if (state.status === 'error') {
    return (
      <section className="auth">
        <p role="alert" className="error">
          {state.message}
        </p>
        <div className="actions">
          <button
            type="button"
            onClick={() => {
              setState({ status: 'loading' })
              setAttempt((n) => n + 1)
            }}
          >
            Try again
          </button>
          <button type="button" onClick={onDone}>
            Not now
          </button>
        </div>
      </section>
    )
  }

  const { preview } = state
  const problem = !preview
    ? "This invite link isn't valid."
    : preview.status === 'valid'
      ? null
      : problems[preview.status]
  if (!preview || problem) {
    return (
      <section className="auth">
        <h2>Household invite</h2>
        <p role="alert">{problem} Ask for a new one.</p>
        <button type="button" className="primary" onClick={onDone}>
          Continue
        </button>
      </section>
    )
  }

  const { householdName, currentHouseholdName } = preview
  return (
    <section className="auth">
      <h2>Join {householdName}?</h2>
      {preview.invitedBy && <p>Invited by {preview.invitedBy}</p>}
      {currentHouseholdName && (
        <p className="notice">
          You'll leave {currentHouseholdName} and join {householdName}. If you're the only member of{' '}
          {currentHouseholdName}, it and its items will be deleted.
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void join()}>
          Join
        </button>
        <button type="button" disabled={busy} onClick={onDone}>
          Not now
        </button>
      </div>
    </section>
  )
}
