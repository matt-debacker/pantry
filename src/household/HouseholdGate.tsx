import { useEffect, useState, type ReactNode } from 'react'
import { CreateHouseholdScreen } from './CreateHouseholdScreen'
import type { Household, HouseholdClient } from './householdClient'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; household: Household | null }

/** Shows the household-name screen until the person belongs to a household. */
export function HouseholdGate({
  households,
  children,
}: {
  households: HouseholdClient
  children: (household: Household) => ReactNode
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
          message: err instanceof Error ? err.message : 'Could not load your household',
        }),
    )
    return () => {
      active = false
    }
  }, [households, attempt])

  if (state.status === 'loading') {
    return <p className="meta">Loading your household…</p>
  }
  if (state.status === 'error') {
    return (
      <div className="auth">
        <p role="alert" className="error">
          {state.message}
        </p>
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
      <CreateHouseholdScreen
        households={households}
        onCreated={(household) => setState({ status: 'ready', household })}
      />
    )
  }
  return <>{children(state.household)}</>
}
