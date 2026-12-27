import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from '../src/App'

const { deleteAccount, signOut } = vi.hoisted(() => ({
  deleteAccount: vi.fn(),
  signOut: vi.fn(async () => ({ error: new Error('offline') })),
}))

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: 'u1', email: 'alex@example.com' } } },
      }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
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
  })
})
