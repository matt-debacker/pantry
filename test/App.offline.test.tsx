import { act, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import App from '../src/App'
import { platform } from '../src/platform'

const OFFLINE = "You're offline. Check your connection and try again."
const NO_ANSWER = "Couldn't connect. Check your connection and try again."
const STORAGE_KEY = 'sb-project-auth-token'

const { holder } = vi.hoisted(() => ({ holder: { supabase: null as unknown } }))
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  get supabase() {
    return holder.supabase
  },
}))
vi.mock('@shelftotable/core/household/householdClient', () => ({
  supabaseHouseholdClient: () => ({ current: async () => null, create: vi.fn() }),
}))

const savedSession = (expiresAt: number) => ({
  access_token: 'old-token',
  refresh_token: 'refresh-token',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: expiresAt,
  user: { id: 'u1', email: 'alex@example.com' },
})
const nowInSeconds = () => Math.floor(Date.now() / 1000)
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** Opens the app with the real Supabase client, since the fix relies on how it reports failures. */
async function openApp({ onLine, signedIn = true }: { onLine: boolean; signedIn?: boolean }) {
  const { createClient } = await import('@supabase/supabase-js')
  const { fetchUnlessOffline } = await import('@shelftotable/core/lib/connection')
  if (signedIn) localStorage.setItem(STORAGE_KEY, JSON.stringify(savedSession(nowInSeconds() - 60)))
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(onLine)
  holder.supabase = createClient('https://project.supabase.co', 'anon-key', {
    global: { fetch: fetchUnlessOffline },
  })
  render(<App />)
}

const signInScreen = () => screen.queryByRole('heading', { name: 'Sign in' })

describe('Opening the app when a saved sign-in has expired', () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  const restart = vi.spyOn(platform, 'restart')

  beforeEach(() => {
    vi.useFakeTimers()
    fetch.mockReset().mockRejectedValue(new TypeError('Load failed'))
    restart.mockReset().mockImplementation(() => {})
    vi.stubGlobal('fetch', fetch)
  })
  afterEach(async () => {
    const client = holder.supabase as { auth: { stopAutoRefresh(): Promise<void> } }
    await client.auth.stopAutoRefresh()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('says the person is offline within a moment, and never asks them to sign in', async () => {
    await openApp({ onLine: false })
    await wait(600)
    expect(screen.getByRole('alert')).toHaveTextContent(OFFLINE)

    // By now Supabase has given up.
    await wait(40_000)
    expect(screen.getByRole('alert')).toHaveTextContent(OFFLINE)
    expect(signInScreen()).not.toBeInTheDocument()
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull()

    act(() => screen.getByRole('button', { name: 'Try again' }).click())
    expect(restart).toHaveBeenCalledTimes(1)
  })

  it('starts again by itself when the connection comes back', async () => {
    await openApp({ onLine: false })
    await wait(600)
    window.dispatchEvent(new Event('online'))
    expect(restart).toHaveBeenCalledTimes(1)
  })

  it('shows it is loading on a poor connection, then offers to try again', async () => {
    await openApp({ onLine: true })
    await wait(600)
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
    await wait(8000)
    expect(screen.getByRole('alert')).toHaveTextContent(NO_ANSWER)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('is still signed in once there is an answer', async () => {
    await openApp({ onLine: false })
    await wait(40_000)
    fetch.mockImplementation(async () =>
      Response.json({ ...savedSession(nowInSeconds() + 3600), access_token: 'new-token' }),
    )
    await wait(90_000)
    expect(screen.getByText('alex@example.com')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('asks for a new sign-in when the server says the saved one is no longer good', async () => {
    fetch.mockImplementation(async () =>
      Response.json({ code: 'refresh_token_not_found', message: 'Not found' }, { status: 400 }),
    )
    await openApp({ onLine: true })
    await wait(600)
    expect(signInScreen()).toBeInTheDocument()
  })

  it('goes straight to sign-in for someone signed out, even offline', async () => {
    await openApp({ onLine: false, signedIn: false })
    await wait(100)
    expect(signInScreen()).toBeInTheDocument()
  })
})
