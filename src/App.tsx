import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabaseAuthClient, type AuthClient } from './auth/authClient'
import { SignInScreen } from './auth/SignInScreen'
import { HouseholdGate } from './household/HouseholdGate'
import { supabaseHouseholdClient, type HouseholdClient } from './household/householdClient'
import { supabaseInviteClient } from './household/inviteClient'
import { JoinInviteScreen } from './household/JoinInviteScreen'
import { capturePendingInvite, clearPendingInvite } from './household/pendingInvite'
import { InventoryScreen } from './inventory/InventoryScreen'
import { LocalInventoryStore, type InventoryStore } from './inventory/store'
import { SupabaseInventoryStore } from './inventory/supabaseStore'
import { isSupabaseConfigured, supabase } from './lib/supabase'

export default function App({ store }: { store?: InventoryStore }) {
  const [session, setSession] = useState<Session | null>(null)
  const [checkedSession, setCheckedSession] = useState(false)
  const [pendingInvite, setPendingInvite] = useState(capturePendingInvite)
  // Bumped after an invite is handled so HouseholdGate reloads the (possibly new) household.
  const [householdKey, setHouseholdKey] = useState(0)
  const finishInvite = useCallback(() => {
    clearPendingInvite()
    setPendingInvite(null)
    setHouseholdKey((n) => n + 1)
  }, [])

  useEffect(() => {
    if (!supabase || store) return
    // Show the sign-in screen even if the stored session can't be read.
    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setSession(null))
      .finally(() => setCheckedSession(true))
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [store])

  const auth = useMemo<AuthClient | null>(
    () => (supabase ? supabaseAuthClient(supabase) : null),
    [],
  )

  const userId = session?.user.id ?? null

  // Rebuilt per signed-in user so signing out and back in as someone else starts clean.
  const households = useMemo<HouseholdClient | null>(
    () => (supabase && userId ? supabaseHouseholdClient(supabase) : null),
    [userId],
  )
  const invites = useMemo(
    () => (supabase && userId ? supabaseInviteClient(supabase) : null),
    [userId],
  )

  const activeStore = useMemo<InventoryStore | null>(() => {
    if (store) return store
    if (!supabase) return new LocalInventoryStore()
    return userId ? new SupabaseInventoryStore(supabase) : null
  }, [store, userId])

  return (
    <main className="app">
      <header className="app-header">
        <h1>Pantry</h1>
        {session && auth && (
          <div className="account">
            <span className="meta">{session.user.email}</span>
            <button
              type="button"
              onClick={() => {
                // An unanswered invite belongs to this person, not whoever signs in next.
                clearPendingInvite()
                setPendingInvite(null)
                void auth.signOut()
              }}
            >
              Sign out
            </button>
          </div>
        )}
      </header>
      {!isSupabaseConfigured && !store && (
        <p role="status" className="notice">
          Supabase is not configured, so items are saved in this browser only. Copy{' '}
          <code>.env.example</code> to <code>.env.local</code> and fill in your project URL and anon
          key to share them with your household.
        </p>
      )}
      {activeStore && invites && pendingInvite ? (
        <JoinInviteScreen invites={invites} code={pendingInvite} onDone={finishInvite} />
      ) : activeStore && households ? (
        <HouseholdGate key={householdKey} households={households}>
          {(household) => (
            <>
              <p className="household-name">{household.name}</p>
              <InventoryScreen store={activeStore} />
            </>
          )}
        </HouseholdGate>
      ) : activeStore ? (
        <InventoryScreen store={activeStore} />
      ) : auth && checkedSession ? (
        <>
          <p>Your household pantry, fridge and freezer in one place.</p>
          {pendingInvite && <p className="notice">Sign in to accept your household invite.</p>}
          <SignInScreen auth={auth} />
        </>
      ) : null}
    </main>
  )
}
