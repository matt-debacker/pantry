import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabaseAuthClient, type AuthClient } from './auth/authClient'
import { SignInScreen } from './auth/SignInScreen'
import { HouseholdGate } from './household/HouseholdGate'
import { supabaseHouseholdClient, type HouseholdClient } from './household/householdClient'
import { HouseholdScreen } from './household/HouseholdScreen'
import { supabaseHouseholdSettingsClient } from './household/householdSettingsClient'
import { supabaseInviteClient } from './household/inviteClient'
import { JoinInviteScreen } from './household/JoinInviteScreen'
import { capturePendingInvite, clearPendingInvite } from './household/pendingInvite'
import { InventoryScreen } from './inventory/InventoryScreen'
import { LocalInventoryStore, type InventoryStore } from './inventory/store'
import { SupabaseInventoryStore } from './inventory/supabaseStore'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { RecipesScreen } from './recipes/RecipesScreen'
import { LocalRecipeStore, type RecipeStore } from './recipes/store'
import { SupabaseRecipeStore } from './recipes/supabaseStore'

type Tab = 'pantry' | 'recipes'

/** The Pantry | Recipes switch and the screen it picks. */
function MainScreens({ store, recipes }: { store: InventoryStore; recipes: RecipeStore }) {
  const [tab, setTab] = useState<Tab>('pantry')
  return (
    <>
      <nav className="tabs" aria-label="Sections">
        {(['pantry', 'recipes'] as const).map((name) => (
          <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>
            {name === 'pantry' ? 'Pantry' : 'Recipes'}
          </button>
        ))}
      </nav>
      {tab === 'pantry' ? (
        <InventoryScreen store={store} />
      ) : (
        <RecipesScreen store={recipes} inventory={store} />
      )}
    </>
  )
}

export default function App({
  store,
  recipeStore,
}: {
  store?: InventoryStore
  recipeStore?: RecipeStore
}) {
  const [session, setSession] = useState<Session | null>(null)
  const [checkedSession, setCheckedSession] = useState(false)
  // The household whose settings are open, so a different household starts on its items.
  const [openHousehold, setOpenHousehold] = useState<string | null>(null)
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
  const settings = useMemo(() => (supabase ? supabaseHouseholdSettingsClient(supabase) : null), [])
  const invites = useMemo(
    () => (supabase && userId ? supabaseInviteClient(supabase) : null),
    [userId],
  )

  const activeStore = useMemo<InventoryStore | null>(() => {
    if (store) return store
    if (!supabase) return new LocalInventoryStore()
    return userId ? new SupabaseInventoryStore(supabase) : null
  }, [store, userId])

  const activeRecipes = useMemo<RecipeStore | null>(() => {
    if (recipeStore) return recipeStore
    if (store || !supabase) return new LocalRecipeStore()
    return userId ? new SupabaseRecipeStore(supabase) : null
  }, [recipeStore, store, userId])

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
          {(household, refresh) => (
            <>
              <div className="household-bar">
                <p className="household-name">{household.name}</p>
                <button
                  type="button"
                  aria-pressed={openHousehold === household.id}
                  onClick={() =>
                    setOpenHousehold((id) => (id === household.id ? null : household.id))
                  }
                >
                  Household
                </button>
              </div>
              {openHousehold === household.id && settings && userId ? (
                <HouseholdScreen
                  household={household}
                  userId={userId}
                  client={settings}
                  onLeft={() => {
                    setOpenHousehold(null)
                    refresh()
                  }}
                  onRenamed={refresh}
                />
              ) : activeRecipes ? (
                <MainScreens store={activeStore} recipes={activeRecipes} />
              ) : null}
            </>
          )}
        </HouseholdGate>
      ) : activeStore && activeRecipes ? (
        <MainScreens store={activeStore} recipes={activeRecipes} />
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
