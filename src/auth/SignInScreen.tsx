import { useState, type FormEvent } from 'react'
import type { AuthClient } from './authClient'
import { AppleButton } from './AppleButton'
import { platform } from '../platform'
import { ErrorMessage } from '../ui/ErrorMessage'
import { errorText } from '../lib/errorText'

/**
 * Apple (in the iOS app), and where the platform offers them, email link (with a typed-in code as
 * backup) or Google. The code's length is a project setting, so 6 to 10 digits are accepted.
 */
export function SignInScreen({ auth }: { auth: AuthClient }) {
  const [email, setEmail] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function attempt(action: () => Promise<void>, fallback: string) {
    setBusy(true)
    setError(null)
    try {
      await action()
      return true
    } catch (err) {
      setError(errorText(err, fallback))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function sendLink(event: FormEvent) {
    event.preventDefault()
    const address = email.trim()
    if (await attempt(() => auth.sendEmailLink(address), 'Could not send the sign-in email')) {
      setSentTo(address)
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault()
    if (!sentTo) return
    await attempt(
      () => auth.verifyEmailCode(sentTo, code.trim()),
      'That code did not work. Check it or send a new email.',
    )
  }

  if (sentTo) {
    return (
      <section className="auth">
        <h2>Check your email</h2>
        <p>
          We sent a sign-in link to <strong>{sentTo}</strong>. Tap it on this device, or type the
          code from the email here.
        </p>
        <form className="item-form" onSubmit={verify}>
          <label>
            Code
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6,10}"
              maxLength={10}
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <ErrorMessage>{error}</ErrorMessage>
          <div className="actions">
            <button type="submit" className="primary" disabled={busy}>
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setSentTo(null)
                setCode('')
                setError(null)
              }}
            >
              Use a different email
            </button>
          </div>
        </form>
      </section>
    )
  }

  const { signInWithApple } = auth
  return (
    <section className="auth">
      <h2>Sign in</h2>
      {signInWithApple && (
        <AppleButton
          disabled={busy}
          onClick={() => void attempt(signInWithApple, 'Could not sign in with Apple')}
        />
      )}
      {platform.offersEmailAndGoogle && (
        <>
          {signInWithApple && <p className="divider">or</p>}
          <form className="item-form" onSubmit={sendLink}>
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <button type="submit" className="primary wide" disabled={busy}>
              Email me a sign-in link
            </button>
          </form>
          <p className="divider">or</p>
          <button
            type="button"
            className="google wide"
            disabled={busy}
            onClick={() =>
              void attempt(() => auth.signInWithGoogle(), 'Could not start Google sign-in')
            }
          >
            Continue with Google
          </button>
        </>
      )}
      <ErrorMessage>{error}</ErrorMessage>
    </section>
  )
}
