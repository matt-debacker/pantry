import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from '../src/App'

const smiths = { id: 'h1', name: 'The Smiths' }
const current = vi.fn(async () => smiths as typeof smiths | null)
const leave = vi.fn(async () => {})

vi.mock('../src/lib/supabase', () => ({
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

const registerPhoneIfWanted = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../src/digest/registerPhone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/digest/registerPhone')>()),
  registerPhoneIfWanted,
}))

vi.mock('@shelftotable/core/inventory/supabaseStore', async () => {
  const { LocalInventoryStore } = await import('@shelftotable/core/inventory/store')
  return { SupabaseInventoryStore: LocalInventoryStore }
})

vi.mock('@shelftotable/core/recipes/supabaseStore', async () => {
  const { LocalRecipeStore } = await import('@shelftotable/core/recipes/store')
  return { SupabaseRecipeStore: LocalRecipeStore }
})

vi.mock('@shelftotable/core/household/householdClient', () => ({
  supabaseHouseholdClient: () => ({ current, create: vi.fn(), subscribe: () => () => {} }),
}))

vi.mock('@shelftotable/core/household/inviteClient', () => ({
  supabaseInviteClient: () => ({
    preview: vi.fn(async () => ({
      householdId: 'h2',
      householdName: 'The Joneses',
      invitedBy: 'Sam',
      status: 'valid',
      alreadyMember: false,
      currentHouseholdName: 'The Smiths',
    })),
    accept: vi.fn(),
  }),
}))

vi.mock('@shelftotable/core/household/householdSettingsClient', () => ({
  supabaseHouseholdSettingsClient: () => ({
    members: vi.fn(async () => [{ userId: 'u1', displayName: 'Alex' }]),
    invites: vi.fn(async () => []),
    createInvite: vi.fn(),
    inviteByEmail: vi.fn(),
    cancelInvite: vi.fn(),
    rename: vi.fn(async () => {}),
    leave,
    subscribe: () => () => {},
  }),
}))

const setAi = vi.hoisted(() => vi.fn(async () => {}))
const aiOn = vi.hoisted(() => vi.fn(async () => false))
vi.mock('@shelftotable/core/recipes/suggestClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@shelftotable/core/recipes/suggestClient')>()),
  supabaseSuggestClient: () => ({ isOn: aiOn, setOn: setAi, suggest: vi.fn() }),
}))

describe('App household screen', () => {
  afterEach(() => current.mockResolvedValue(smiths))

  it('shows the household name once on its tab, and the new one after renaming', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Household' }))
    await user.click(await screen.findByRole('button', { name: 'Rename' }))
    const input = screen.getByLabelText('Household name')
    await user.clear(input)
    await user.type(input, 'The Joneses')
    current.mockResolvedValue({ id: 'h1', name: 'The Joneses' })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    // findByText fails if there is more than one.
    expect(await screen.findByText('The Joneses')).toBeInTheDocument()
    // Still the same household, so it stays on the Household tab.
    expect(screen.getByRole('button', { name: 'Household' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('starts a different household on its Pantry tab', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Household' }))
    await user.click(await screen.findByRole('button', { name: 'Rename' }))
    current.mockResolvedValue({ id: 'h2', name: 'The Joneses' })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(
      await screen.findByText('The Joneses', { selector: '.household-name' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pantry' })).toHaveAttribute('aria-current', 'page')
  })

  it('warns about leaving before joining with a code typed on the Household tab', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Household' }))
    await user.type(
      await screen.findByLabelText('Invite code or link'),
      '0123456789abcdef0123456789abcdef',
    )
    await user.click(screen.getByRole('button', { name: 'Join with invite' }))
    expect(await screen.findByRole('heading', { name: 'Join The Joneses?' })).toBeInTheDocument()
    expect(screen.getByText(/You'll leave The Smiths/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Not now' }))
    expect(await screen.findByRole('button', { name: 'Household' })).toBeInTheDocument()
  })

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

  it('turns AI suggestions on for the Recipes tab, which points here while they are off', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Recipes' }))
    await user.click(await screen.findByRole('tab', { name: 'What can I cook?' }))
    await user.click(await screen.findByRole('button', { name: 'Go to Household' }))
    const toggle = await screen.findByRole('checkbox', { name: 'Use AI for recipes and receipts' })
    expect(toggle).not.toBeChecked()
    await user.click(toggle)
    expect(setAi).toHaveBeenCalledWith(true)
    expect(toggle).toBeChecked()
  })

  it('keeps each household’s recipe idea tags apart', async () => {
    aiOn.mockResolvedValue(true)
    window.localStorage.setItem('pantry.ideaTags.h1', '["Thai"]')
    const user = userEvent.setup()
    render(<App />)
    const showsTags = async (tags: string) => {
      await user.click(await screen.findByRole('button', { name: 'Recipes' }))
      await user.click(await screen.findByRole('tab', { name: 'What can I cook?' }))
      expect(await screen.findByRole('button', { name: `Tags ${tags}` })).toBeInTheDocument()
    }
    await showsTags('Thai')

    // Renaming reads the household again, which now answers with another one.
    await user.click(screen.getByRole('button', { name: 'Household' }))
    await user.click(await screen.findByRole('button', { name: 'Rename' }))
    current.mockResolvedValue({ id: 'h2', name: 'The Joneses' })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('The Joneses', { selector: '.household-name' })

    await showsTags('None')
    aiOn.mockResolvedValue(false)
    window.localStorage.removeItem('pantry.ideaTags.h1')
  })

  it('registers the phone for the digest once signed in, and carries on if that fails', async () => {
    registerPhoneIfWanted.mockClear().mockRejectedValueOnce(new Error('Blocked'))
    render(<App />)
    expect(
      await screen.findByText('The Smiths', { selector: '.household-name' }),
    ).toBeInTheDocument()
    expect(registerPhoneIfWanted).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps the account and Sign out on the Household tab', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(
      await screen.findByText('The Smiths', { selector: '.household-name' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Household' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Household' })).toBeInTheDocument()
    expect(screen.getByText('alex@example.com')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('puts "Delete account" right after "Leave household", below Sign out', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Household' }))
    await screen.findByText('Alex (you)')
    const names = screen.getAllByRole('button').map((button) => button.textContent)
    const signOut = names.indexOf('Sign out')
    expect(names.slice(signOut, signOut + 3)).toEqual([
      'Sign out',
      'Leave household',
      'Delete account',
    ])
  })
})
