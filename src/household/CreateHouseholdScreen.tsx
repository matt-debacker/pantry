import { useState, type FormEvent } from 'react'
import type { Household, HouseholdClient } from '@shelftotable/core/household/householdClient'
import { ErrorMessage } from '../ui/ErrorMessage'
import { errorText } from '../lib/errorText'
import { InviteCodeForm } from './InviteCodeForm'

/** Shown after the first sign-in, before the person belongs to a household. */
export function CreateHouseholdScreen({
  households,
  onCreated,
  onInviteCode,
}: {
  households: HouseholdClient
  onCreated: (household: Household) => void
  /** Called with a code the person pasted, to join an existing household instead. */
  onInviteCode?: (code: string) => void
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
      setError(errorText(err, 'Could not create the household'))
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
        <ErrorMessage>{error}</ErrorMessage>
        <button type="submit" className="primary" disabled={busy || !name.trim()}>
          Create household
        </button>
      </form>
      {onInviteCode && <InviteCodeForm onInviteCode={onInviteCode} />}
    </section>
  )
}
