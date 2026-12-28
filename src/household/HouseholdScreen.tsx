import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import type { Household } from '@shelftotable/core/household/householdClient'
import { platform } from '../platform'
import { initials } from '@shelftotable/core/household/initials'
import { onAppFocus } from './onAppFocus'
import type {
  HouseholdSettingsClient,
  Invite,
  Member,
} from '@shelftotable/core/household/householdSettingsClient'
import { ErrorMessage } from '../ui/ErrorMessage'
import { ErrorToast } from '../ui/ErrorToast'
import { useAttempt } from '../ui/useAttempt'
import { errorText } from '../lib/errorText'
import { InviteCodeForm } from './InviteCodeForm'

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** The household's name, members, invites, and leaving. */
export function HouseholdScreen({
  household,
  userId,
  client,
  onLeft,
  onRenamed,
  onInviteCode,
  besideLeave,
  children,
}: {
  household: Household
  userId: string
  client: HouseholdSettingsClient
  onLeft: () => void
  /** Re-reads the household so the new name shows everywhere. */
  onRenamed: () => void
  /** Called with a code the person pasted, to join a different household. */
  onInviteCode: (code: string) => void
  /** Shown next to "Leave household", such as "Delete account". */
  besideLeave?: ReactNode
  /** More settings, shown above "Leave household". */
  children?: ReactNode
}) {
  // The name being typed, or null when not renaming.
  const [draftName, setDraftName] = useState<string | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  // Kept apart, so a reload that works doesn't hide that the last change failed.
  const [loadError, setLoadError] = useState<string | null>(null)
  const { busy, error, setError, attempt } = useAttempt()
  // The invite code being shown, or null when none is.
  const [code, setCode] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  // Until members load, we can't tell whether leaving would delete the household.
  const [loaded, setLoaded] = useState(false)

  // Each load cancels the one before, so a late answer can't overwrite a newer one.
  const [reload, setReload] = useState(0)
  const load = useCallback(() => setReload((n) => n + 1), [])

  useEffect(() => {
    let active = true
    Promise.all([client.members(household.id), client.invites(household.id)]).then(
      ([m, i]) => {
        if (!active) return
        setMembers(m)
        setInvites(i)
        // Drop a shown code once its invite is cancelled, used or expired.
        setCode((shown) => (i.some((invite) => invite.code === shown) ? shown : null))
        setLoaded(true)
        setLoadError(null)
      },
      (err: unknown) => active && setLoadError(errorText(err, 'Could not load the household')),
    )
    return () => {
      active = false
    }
  }, [client, household.id, reload])

  useEffect(() => {
    const stopLive = client.subscribe(household.id, load)
    const stopFocus = onAppFocus(load)
    return () => {
      stopLive()
      stopFocus()
    }
  }, [client, household.id, load])

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code)
      setNotice('Code copied')
    } catch {
      setNotice("Couldn't copy the code. Press and hold it above to copy it yourself.")
    }
  }

  // Called straight from a tap: some browsers (iOS Safari) refuse the share sheet
  // after a network wait, so creating an invite and sharing it are separate taps.
  async function share(code: string) {
    setCode(code)
    setNotice(null)
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Join ${household.name}`,
          text: `Join ${household.name} on Shelf To Table to share our pantry, fridge and freezer.\nInvite code: ${code}`,
          url: platform.inviteLink(code),
        })
        return
      } catch (err) {
        if ((err as { name?: string } | null)?.name === 'AbortError') return
      }
    }
    await copy(code)
  }

  async function createInvite() {
    await attempt(async () => {
      const invite = await client.createInvite(household.id)
      setCode(invite.code)
      setNotice(null)
      load()
    }, 'Could not create an invite')
  }

  async function inviteByEmail(event: FormEvent) {
    event.preventDefault()
    const address = email.trim()
    if (!/^\S+@\S+$/.test(address)) return setError('Enter an email address')
    await attempt(async () => {
      const invite = await client.inviteByEmail(household.id, address)
      setEmail('')
      setCode(invite.code)
      setNotice(
        `Invited ${address}. They'll get a notification if they already use Shelf To Table with that email. If not, share the code above.`,
      )
      load()
    }, 'Could not send the invite')
  }

  async function cancelInvite(id: string) {
    if (!window.confirm('Cancel this invite? Its code will stop working.')) return
    if (await attempt(() => client.cancelInvite(id), 'Could not cancel the invite')) load()
  }

  async function leave() {
    // Membership isn't live, so count again: a stale list could hide that leaving deletes everything.
    // Busy while counting, so a double tap can't start two confirms.
    let latest: Member[] = []
    if (
      !(await attempt(
        async () => (latest = await client.members(household.id)),
        'Could not check the members',
      ))
    )
      return
    const warning =
      latest.length <= 1
        ? 'You are the only member, so leaving deletes this household and all its items. Leave?'
        : 'Leave this household? You will need a new invite to come back.'
    if (!window.confirm(warning)) return
    if (await attempt(() => client.leave(household.id), 'Could not leave the household')) onLeft()
  }

  async function saveName(event: FormEvent) {
    event.preventDefault()
    const name = (draftName ?? '').trim()
    if (!name) return setError('Enter a name for your household')
    if (name.length > 100) return setError('Keep the name to 100 characters or fewer')
    if (await attempt(() => client.rename(household.id, name), 'Could not rename the household')) {
      setDraftName(null)
      onRenamed()
    }
  }

  const nameOf = (id: string | null) =>
    members.find((m) => m.userId === id)?.displayName ?? 'a former member'

  return (
    <section className="household">
      {draftName === null ? (
        <div className="household-bar">
          <h2>{household.name}</h2>
          <button type="button" onClick={() => setDraftName(household.name)}>
            Rename
          </button>
        </div>
      ) : (
        <form className="household-bar" onSubmit={(event) => void saveName(event)}>
          <label>
            Household name
            <input
              value={draftName}
              maxLength={100}
              autoFocus
              onChange={(event) => setDraftName(event.target.value)}
            />
          </label>
          <button type="submit" className="primary" disabled={busy}>
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              setDraftName(null)
              setError(null)
            }}
          >
            Cancel
          </button>
        </form>
      )}
      <ErrorMessage>{loadError}</ErrorMessage>
      <ErrorToast onDismiss={() => setError(null)}>{error}</ErrorToast>

      <h3>Members</h3>
      <ul className="members">
        {members.map((m) => (
          <li key={m.userId}>
            <span className="avatar" aria-hidden="true">
              {initials(m.displayName)}
            </span>
            <span>
              {m.displayName}
              {m.userId === userId && ' (you)'}
            </span>
          </li>
        ))}
      </ul>

      <h3>Invites</h3>
      <p className="hint">Each invite works once and expires after 7 days.</p>
      <form
        className="household-bar invite-form"
        noValidate
        onSubmit={(event) => void inviteByEmail(event)}
      >
        <label>
          Invite by email
          <input
            type="email"
            value={email}
            autoComplete="off"
            autoCapitalize="none"
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          Invite
        </button>
      </form>
      <button
        type="button"
        className="create-invite"
        disabled={busy}
        onClick={() => void createInvite()}
      >
        Create invite code
      </button>
      {code && (
        <div className="invite-panel">
          <h4>Invite code</h4>
          <p className="invite-code">{code}</p>
          <p className="hint">
            To join, they sign in to Shelf To Table and enter this code under “Have an invite?”.
            It&apos;s on the first screen if they&apos;re new, or on their Household tab.
          </p>
          <div className="actions">
            <button type="button" className="primary" onClick={() => void copy(code)}>
              Copy code
            </button>
            <button type="button" onClick={() => void share(code)}>
              Share
            </button>
          </div>
        </div>
      )}
      {notice && (
        <p role="status" className="invite-notice">
          {notice}
        </p>
      )}
      <ul className="invites">
        {invites.map((invite) => (
          <li key={invite.id}>
            {invite.invitedEmail && <span className="invited-email">{invite.invitedEmail}</span>}
            <span className="meta">
              From {nameOf(invite.createdBy)}, expires {shortDate(invite.expiresAt)}
            </span>
            <div className="actions">
              <button type="button" className="quiet" onClick={() => void share(invite.code)}>
                Share again
              </button>
              <button
                type="button"
                className="quiet danger-text"
                disabled={busy}
                onClick={() => void cancelInvite(invite.id)}
              >
                Cancel invite
              </button>
            </div>
          </li>
        ))}
      </ul>

      <InviteCodeForm onInviteCode={onInviteCode} />

      {children}

      <div className="danger-actions">
        <button
          type="button"
          className="quiet danger-text"
          disabled={busy || !loaded}
          onClick={() => void leave()}
        >
          Leave household
        </button>
        {besideLeave}
      </div>
    </section>
  )
}
