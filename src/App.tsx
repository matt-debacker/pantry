import { isSupabaseConfigured } from './lib/supabase'

export default function App() {
  return (
    <main className="app">
      <h1>Pantry</h1>
      <p>Your household pantry, fridge and freezer in one place.</p>
      {!isSupabaseConfigured && (
        <p role="status" className="notice">
          Supabase is not configured. Copy <code>.env.example</code> to <code>.env.local</code> and
          fill in your project URL and anon key.
        </p>
      )}
    </main>
  )
}
