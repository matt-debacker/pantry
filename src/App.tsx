import { useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { InventoryScreen } from './items/InventoryScreen'
import { LocalItemStore, type ItemStore } from './items/store'
import { SupabaseItemStore } from './items/supabaseStore'
import { isSupabaseConfigured, supabase } from './lib/supabase'

export default function App({ store }: { store?: ItemStore }) {
  const [session, setSession] = useState<Session | null>(null)

  useEffect(() => {
    if (!supabase || store) return
    void supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [store])

  const activeStore = useMemo<ItemStore | null>(() => {
    if (store) return store
    if (!supabase) return new LocalItemStore()
    return session ? new SupabaseItemStore(supabase) : null
  }, [store, session])

  return (
    <main className="app">
      <h1>Pantry</h1>
      <p>Your household pantry, fridge and freezer in one place.</p>
      {!isSupabaseConfigured && !store && (
        <p role="status" className="notice">
          Supabase is not configured, so items are saved in this browser only. Copy{' '}
          <code>.env.example</code> to <code>.env.local</code> and fill in your project URL and anon
          key to share them with your household.
        </p>
      )}
      {activeStore ? (
        <InventoryScreen store={activeStore} />
      ) : (
        <p role="status" className="notice">
          Sign in to see your household&apos;s items.
        </p>
      )}
    </main>
  )
}
