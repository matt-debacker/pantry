import { useState, type FormEvent } from 'react'
import { inviteCodeFromText } from '../platform/deepLink'
import type { Household, HouseholdClient } from '@shelftotable/core/household/householdClient'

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
  const [pasted, setPasted] = useState('')
  const [codeError, setCodeError] = useState<string | null>(null)

  function join(event: FormEvent) {
    event.preventDefault()
    const code = inviteCodeFromText(pasted)
    if (!code) {
      setCodeError("That doesn't look like an invite code or link.")
      return
    }
    setCodeError(null)
    onInviteCode?.(code)
  }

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
      {onInviteCode && (
        <>
          <h3>Have an invite?</h3>
          <p>Paste the invite code, or the whole link, that someone in the household sent you.</p>
          <form className="item-form" onSubmit={join}>
            <label>
              Invite code or link
              <input
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
              />
            </label>
            {codeError && (
              <p role="alert" className="error">
                {codeError}
              </p>
            )}
            <button type="submit" disabled={!pasted.trim()}>
              Join with invite
            </button>
          </form>
        </>
      )}
    </section>
  )
}
