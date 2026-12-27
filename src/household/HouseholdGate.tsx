import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { CreateHouseholdScreen } from './CreateHouseholdScreen'
import { onAppFocus } from './onAppFocus'
import type { Household, HouseholdClient } from '@shelftotable/core/household/householdClient'
import { ErrorMessage } from '../ui/ErrorMessage'
import { errorText } from '../lib/errorText'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; household: Household | null }

/** Shows the household-name screen until the person belongs to a household. */
export function HouseholdGate({
  households,
  header,
  onInviteCode,
  footer,
  children,
}: {
  households: HouseholdClient
  /** Shown above the loading, error and create screens; the household's own screens bring theirs. */
  header?: ReactNode
  /** Lets someone without a household paste an invite code instead of creating one. */
  onInviteCode?: (code: string) => void
  /** Shown below the create screen. */
  footer?: ReactNode
  /** `refresh` re-checks the household, for example after renaming or leaving it. */
  children: (household: Household, refresh: () => void) => ReactNode
}) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    households.current().then(
      (household) => active && setState({ status: 'ready', household }),
      (err: unknown) =>
        active &&
        setState({
          status: 'error',
          message: errorText(err, 'Could not load your household'),
        }),
    )
    return () => {
      active = false
    }
  }, [households, attempt])

  // Re-check quietly on any change, so leaving on another device or a rename shows up here.
  // Each check cancels the one before, so a late answer can't overwrite a newer one.
  // Background checks (focus, live events) keep the last good screen if they fail;
  // a check the person asked for, such as after leaving, shows the error.
  const [check, setCheck] = useState({ n: 0, showErrors: false })
  const refresh = useCallback(
    () => setCheck((c) => ({ n: c.n + 1, showErrors: false })),
    [setCheck],
  )
  const recheck = useCallback(() => setCheck((c) => ({ n: c.n + 1, showErrors: true })), [setCheck])
  useEffect(() => {
    if (check.n === 0) return
    let active = true
    households.current().then(
      (household) => active && setState({ status: 'ready', household }),
      (err: unknown) =>
        active &&
        check.showErrors &&
        setState({
          status: 'error',
          message: errorText(err, 'Could not load your household'),
        }),
    )
    return () => {
      active = false
    }
  }, [households, check])

  useEffect(() => households.subscribe?.(refresh), [households, refresh])
  // Membership isn't sent live, so leaving on another device shows up on return.
  useEffect(() => onAppFocus(refresh), [refresh])

  if (state.status === 'loading') {
    return (
      <>
        {header}
        <p className="meta">Loading your household…</p>
      </>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="auth">
        {header}
        <ErrorMessage>{state.message}</ErrorMessage>
        <button
          type="button"
          onClick={() => {
            setState({ status: 'loading' })
            setAttempt((n) => n + 1)
          }}
        >
          Try again
        </button>
      </div>
    )
  }
  if (!state.household) {
    return (
      <>
        {header}
        <CreateHouseholdScreen
          households={households}
          onCreated={(household) => setState({ status: 'ready', household })}
          onInviteCode={onInviteCode}
        />
        {footer}
      </>
    )
  }
  return <>{children(state.household, recheck)}</>
}
