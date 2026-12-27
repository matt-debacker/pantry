import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from '../src/App'

type AuthListener = (event: string, session: unknown) => void
const mocks = vi.hoisted(() => {
  const calls: string[] = []
  return {
    calls,
    listener: (() => {}) as AuthListener,
    session: { user: { id: 'u1', email: 'alex@example.com' } } as unknown,
    sessionError: null as unknown,
    finishForgetting: () => {},
  }
})

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: mocks.session }, error: mocks.sessionError }),
      onAuthStateChange: (listener: AuthListener) => {
        mocks.listener = listener
        return { data: { subscription: { unsubscribe: () => {} } } }
      },
      signOut: async () => {
        mocks.calls.push('signOut')
        // As in Supabase, someone who signed in meanwhile stays signed in.
        if (mocks.session !== alex) return { error: null }
        mocks.session = null
        mocks.listener('SIGNED_OUT', null)
        return { error: null }
      },
    },
  },
}))
vi.mock('@shelftotable/core/household/householdClient', () => ({
  supabaseHouseholdClient: () => ({ current: async () => null, create: vi.fn() }),
}))
vi.mock('../src/digest/registerPhone', () => ({
  registerPhone: async () => {},
  registerPhoneIfDigestIsOn: async () => {},
  forgetPhone: () => {
    mocks.calls.push('forgetPhone')
    return new Promise<void>((resolve) => (mocks.finishForgetting = resolve))
  },
  silencePhone: async () => {
    mocks.calls.push('silencePhone')
  },
}))

const alex = { user: { id: 'u1', email: 'alex@example.com' } }

beforeEach(() => {
  mocks.calls.length = 0
  mocks.session = alex
  mocks.sessionError = null
})

describe('The digest on a signed-out phone', () => {
  it('takes the phone off the account before the session ends, then silences it', async () => {
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    // The screen doesn't wait for the server.
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(mocks.calls).toEqual(['forgetPhone', 'silencePhone'])
    await act(async () => mocks.finishForgetting())
    expect(mocks.calls).toEqual(['forgetPhone', 'silencePhone', 'signOut'])
  })

  it('stays on the sign-in screen when the old sign-in is renewed on the way out', async () => {
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    act(() => mocks.listener('TOKEN_REFRESHED', alex))
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    await act(async () => mocks.finishForgetting())
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('lets in someone who signed in before signing out had finished', async () => {
    const sam = { user: { id: 'u2', email: 'sam@example.com' } }
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    mocks.session = sam
    act(() => mocks.listener('SIGNED_IN', sam))
    await act(async () => mocks.finishForgetting())
    expect(await screen.findByText('sam@example.com')).toBeInTheDocument()
  })

  it('silences a phone whose session ended some other way', async () => {
    render(<App />)
    await screen.findByRole('button', { name: 'Sign out' })
    act(() => mocks.listener('SIGNED_OUT', null))
    expect(mocks.calls).toEqual(['silencePhone'])
  })

  it('silences a phone that opens already signed out', async () => {
    mocks.session = null
    render(<App />)
    await waitFor(() => expect(mocks.calls).toEqual(['silencePhone']))
  })

  it('leaves the phone alone when a saved sign-in just can’t be renewed yet', async () => {
    const { AuthRetryableFetchError } = await import('@supabase/supabase-js')
    mocks.session = null
    mocks.sessionError = new AuthRetryableFetchError('offline', 0)
    render(<App />)
    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument()
    expect(mocks.calls).toEqual([])
  })
})
