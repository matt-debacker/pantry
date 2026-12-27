import { useState } from 'react'
import type {
  AccountClient,
  DeleteAccountDone,
  HouseholdShare,
} from '@shelftotable/core/household/accountClient'
import type { Household } from '@shelftotable/core/household/householdClient'
import type { AppleCredential } from '../platform/platform'
import { ErrorMessage } from '../ui/ErrorMessage'
import { errorText } from '../lib/errorText'

const NO_HOUSEHOLD: HouseholdShare = { shared: false, ownRecipes: 0 }

/** "Delete account", which says what will go and asks before doing it. */
export function DeleteAccountSection({
  client,
  userId,
  household,
  askApple,
  onDeleted,
}: {
  client: AccountClient
  userId: string
  household: Household | null
  /**
   * Set for people who use Sign in with Apple, where its sheet can be shown. The sheet confirms
   * it's them and lets the server end the app's access to their Apple Account.
   */
  askApple?: () => Promise<AppleCredential | null>
  onDeleted: (done: DeleteAccountDone) => void
}) {
  // What deleting would leave behind; null until the person asks to delete.
  const [share, setShare] = useState<HouseholdShare | null>(null)
  const [alsoRecipes, setAlsoRecipes] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(errorText(err, fallback))
    } finally {
      setBusy(false)
    }
  }

  const open = () =>
    run(async () => {
      setAlsoRecipes(false)
      setShare(household ? await client.householdShare(household.id, userId) : NO_HOUSEHOLD)
    }, 'Could not check your household')

  const confirm = () =>
    run(async () => {
      let appleCode: string | undefined
      if (askApple) {
        const credential = await askApple()
        // They closed Apple's sheet, so they haven't confirmed.
        if (!credential) return
        appleCode = credential.authorizationCode
      }
      onDeleted(await client.deleteAccount({ alsoRecipes, appleCode }))
    }, 'Could not delete your account')

  if (!share) {
    return (
      <div className="delete-account">
        <ErrorMessage>{error}</ErrorMessage>
        <button
          type="button"
          className="quiet danger-text"
          disabled={busy}
          onClick={() => void open()}
        >
          Delete account
        </button>
      </div>
    )
  }

  return (
    <section className="delete-account panel" aria-labelledby="delete-account-title">
      <h3 id="delete-account-title">Delete your account?</h3>
      <p>
        This deletes your sign-in, your name and your notification settings for good.
        {household && !share.shared && (
          <>
            {' '}
            You are the only member of <strong>{household.name}</strong>, so it goes too, with all
            its items, recipes and cook history.
          </>
        )}
        {household && share.shared && (
          <>
            {' '}
            <strong>{household.name}</strong> stays for its other members. The items, recipes and
            cook history you added stay too, without your name.
          </>
        )}
      </p>
      {share.shared && share.ownRecipes > 0 && (
        <label className="check-row">
          <input
            type="checkbox"
            checked={alsoRecipes}
            disabled={busy}
            onChange={(event) => setAlsoRecipes(event.target.checked)}
          />
          <span>
            Also delete recipes I added ({share.ownRecipes})
            <span className="hint">
              They disappear for everyone in the household, with their cook history.
            </span>
          </span>
        </label>
      )}
      {askApple && <p className="hint">Apple will ask you to confirm it’s you.</p>}
      <ErrorMessage>{error}</ErrorMessage>
      <div className="actions">
        <button type="button" className="danger" disabled={busy} onClick={() => void confirm()}>
          {busy ? 'Deleting…' : 'Delete my account'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setShare(null)
            setError(null)
          }}
        >
          Keep my account
        </button>
      </div>
    </section>
  )
}
