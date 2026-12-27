import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from '../src/App'

type AuthListener = (event: string, session: unknown) => void
const { deleteAccount, signOut, auth } = vi.hoisted(() => ({
  auth: { listener: (() => {}) as AuthListener },
  deleteAccount: vi.fn(),
  signOut: vi.fn(async () => ({ error: new Error('offline') })),
}))

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      // Signing out drops the saved sign-in even when the server can't be told.
      getSession: async () => ({
        data: {
          session: signOut.mock.calls.length
            ? null
            : { user: { id: 'u1', email: 'alex@example.com' } },
        },
      }),
      onAuthStateChange: (listener: AuthListener) => {
        auth.listener = listener
        return { data: { subscription: { unsubscribe: () => {} } } }
      },
      signOut,
    },
  },
}))
vi.mock('@shelftotable/core/household/householdClient', () => ({
  supabaseHouseholdClient: () => ({ current: async () => null, create: vi.fn() }),
}))
vi.mock('@shelftotable/core/household/accountClient', () => ({
  supabaseAccountClient: () => ({ householdShare: vi.fn(), deleteAccount }),
}))

describe('Deleting an account', () => {
  it('returns to the sign-in screen, even when signing out fails, and says what is left', async () => {
    deleteAccount.mockResolvedValue({ deleted: true, appleAccessLeft: true })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Delete account' }))
    await user.click(await screen.findByRole('button', { name: 'Delete my account' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/Your account is deleted.*Apple Account/)
    expect(signOut).toHaveBeenCalled()

    // The next person to sign in and out here doesn't see it.
    act(() => auth.listener('SIGNED_IN', { user: { id: 'u2', email: 'sam@example.com' } }))
    act(() => auth.listener('SIGNED_OUT', null))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
