import { useState, type FormEvent } from 'react'
import { inviteCodeFromText } from '../platform/deepLink'
import { ErrorMessage } from '../ui/ErrorMessage'

/** "Have an invite?": takes a pasted invite code or link, to join another household. */
export function InviteCodeForm({ onInviteCode }: { onInviteCode: (code: string) => void }) {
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
    onInviteCode(code)
  }

  return (
    <>
      <h3>Have an invite?</h3>
      <p className="hint">Paste the invite code, or the whole link, that you were sent.</p>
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
        <ErrorMessage>{codeError}</ErrorMessage>
        <button type="submit" disabled={!pasted.trim()}>
          Join with invite
        </button>
      </form>
    </>
  )
}
