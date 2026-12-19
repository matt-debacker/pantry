import { useState, type FormEvent } from 'react'
import type { Household, HouseholdClient } from '@shelftotable/core/household/householdClient'

/** Shown after the first sign-in, before the person belongs to a household. */
export function CreateHouseholdScreen({
  households,
  onCreated,
}: {
  households: HouseholdClient
  onCreated: (household: Household) => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onCreated(await households.create(name.trim()))
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Could not create the household')
      setBusy(false)
    }
  }

  return (
    <section className="auth">
      <h2>Name your household</h2>
      <p>Everyone you invite later will share this household&apos;s pantry, fridge and freezer.</p>
      <form className="item-form" onSubmit={submit}>
        <label>
          Household name
          <input
            required
            maxLength={100}
            placeholder="The Smiths"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy || !name.trim()}>
          Create household
        </button>
      </form>
    </section>
  )
}
