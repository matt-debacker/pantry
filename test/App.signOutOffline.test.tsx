import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from '../src/App'

const KEY = 'sb-test-auth-token'

// The real Supabase client, so this covers what it does with the saved sign-in when offline.
vi.mock('../src/lib/supabase', async () => {
  const { createClient } = await import('@supabase/supabase-js')
  const { fetchUnlessOffline } = await import('@shelftotable/core/lib/connection')
  return {
    isSupabaseConfigured: true,
    supabase: createClient('http://supabase.test', 'anon', {
      auth: { storageKey: 'sb-test-auth-token' },
      global: { fetch: fetchUnlessOffline },
    }),
  }
})
vi.mock('@shelftotable/core/household/householdClient', () => ({
  supabaseHouseholdClient: () => ({ current: async () => null, create: vi.fn() }),
}))

const saveSignIn = (secondsLeft: number) =>
  localStorage.setItem(
    KEY,
    JSON.stringify({
      access_token: 'a.b.c',
      refresh_token: 'refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + secondsLeft,
      user: { id: 'u1', email: 'alex@example.com' },
    }),
  )

describe('Signing out offline', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Load failed')
      }),
    )
    saveSignIn(3600)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('shows the sign-in screen and forgets the sign-in on this device', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    await vi.waitFor(() => expect(localStorage.getItem(KEY)).toBeNull())
    await vi.waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/logout?scope=local'),
        expect.anything(),
      ),
    )
  })

  it('does not wait for a sign-in that ran out to be renewed, and still forgets it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<App />)
    const button = await screen.findByRole('button', { name: 'Sign out' })
    saveSignIn(-100)
    await user.click(button)

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(localStorage.getItem(KEY)).not.toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })
})
