import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from './App'

const smiths = { id: 'h1', name: 'The Smiths' }
const current = vi.fn(async () => smiths as typeof smiths | null)
const leave = vi.fn(async () => {})

vi.mock('./lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: 'u1', email: 'alex@example.com' } } },
      })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}))

vi.mock('./inventory/supabaseStore', async () => {
  const { LocalInventoryStore } = await import('./inventory/store')
  return { SupabaseInventoryStore: LocalInventoryStore }
})

vi.mock('./household/householdClient', () => ({
  supabaseHouseholdClient: () => ({ current, create: vi.fn(), subscribe: () => () => {} }),
}))

vi.mock('./household/householdSettingsClient', () => ({
  supabaseHouseholdSettingsClient: () => ({
    members: vi.fn(async () => [{ userId: 'u1', displayName: 'Alex' }]),
    invites: vi.fn(async () => []),
    createInvite: vi.fn(),
    cancelInvite: vi.fn(),
    rename: vi.fn(),
    leave,
    subscribe: () => () => {},
  }),
}))

describe('App household screen', () => {
  it('opens the Household screen and returns to the create screen after leaving', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Household' }))
    expect(await screen.findByText('Alex (you)')).toBeInTheDocument()

    current.mockResolvedValue(null)
    await user.click(screen.getByRole('button', { name: 'Leave household' }))
    expect(leave).toHaveBeenCalledWith('h1')
    expect(await screen.findByLabelText('Household name')).toBeInTheDocument()
  })
})
