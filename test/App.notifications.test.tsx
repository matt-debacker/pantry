import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from '../src/App'
import { platform } from '../src/platform'
import type { AppNotification } from '@shelftotable/core/notifications/notificationsClient'
import type { Household } from '@shelftotable/core/household/householdClient'
import { toISODate } from '@shelftotable/core/inventory/dates'

const smiths: Household = { id: 'h1', name: 'The Smiths' }
const day = (offset: number) => {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return toISODate(date)
}
const item = (name: string, expiryDate: string) => ({
  name,
  brand: null,
  expiryDate,
  location: 'fridge' as const,
  quantity: 2,
  unit: 'count',
})
const today: AppNotification = {
  id: 'n2',
  kind: 'expiry_digest',
  localDate: day(0),
  items: [item('Milk', day(1)), item('Bread', day(-1))],
  read: false,
}
const yesterday: AppNotification = {
  id: 'n1',
  kind: 'expiry_digest',
  localDate: day(-1),
  items: [item('Eggs', day(-1))],
  read: true,
}
const invite: AppNotification = {
  id: 'n3',
  kind: 'household_invite',
  householdName: 'The Joneses',
  invitedBy: 'Fay',
  code: 'abc123',
  expiresAt: '2999-01-03T12:00:00Z',
  read: false,
}
const list = vi.fn(async (): Promise<AppNotification[]> => [today, yesterday])
const remove = vi.fn(async (_id: string) => {})
const current = vi.fn(async (): Promise<Household | null> => smiths)
const markRead = vi.fn(async (_ids: string[]) => {})

vi.mock('@shelftotable/core/notifications/notificationsClient', () => ({
  supabaseNotificationsClient: () => ({
    list: () => list(),
    markRead: (ids: string[]) => markRead(ids),
    remove: (id: string) => remove(id),
  }),
}))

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
vi.mock('@shelftotable/core/inventory/supabaseStore', async () => {
  const { LocalInventoryStore } = await import('@shelftotable/core/inventory/store')
  return { SupabaseInventoryStore: LocalInventoryStore }
})
vi.mock('@shelftotable/core/recipes/supabaseStore', async () => {
  const { LocalRecipeStore } = await import('@shelftotable/core/recipes/store')
  return { SupabaseRecipeStore: LocalRecipeStore }
})
vi.mock('@shelftotable/core/household/householdClient', () => ({
  supabaseHouseholdClient: () => ({
    current: () => current(),
    create: vi.fn(),
    subscribe: () => () => {},
  }),
}))

vi.mock('@shelftotable/core/household/inviteClient', () => ({
  supabaseInviteClient: () => ({
    preview: async () => ({
      householdName: 'The Joneses',
      invitedBy: 'Fay',
      status: 'valid',
      alreadyMember: false,
      currentHouseholdName: null,
    }),
    accept: vi.fn(),
  }),
}))

/** Waits for the tabs, as the bell is drawn anew when the household has loaded. */
async function openNotifications(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('button', { name: 'Add' })
  await user.click(screen.getByRole('button', { name: /^Notifications/ }))
}

describe('App notifications', () => {
  afterEach(() => {
    delete platform.nativePush
    vi.clearAllMocks()
  })

  it('counts unread digests on the bell, and lists the food and marks them read when opened', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }))

    const dialog = within(screen.getByRole('dialog', { name: 'Notifications' }))
    expect(dialog.getByText('Today, 2 items')).toBeInTheDocument()
    expect(dialog.getByText('Milk').closest('li')).toHaveTextContent(/2 .*Fridge.*Tomorrow/)
    expect(dialog.getByText('Bread').closest('li')).toHaveTextContent('Expired')
    // Yesterday's food may be gone by now, so it isn't called expired.
    expect(dialog.getByText('Yesterday, 1 item')).toBeInTheDocument()
    expect(dialog.getByText('Eggs').closest('li')).not.toHaveTextContent('Expired')

    expect(markRead).toHaveBeenCalledWith(['n2'])
    list.mockResolvedValue([{ ...today, read: true }, yesterday])
    await user.click(dialog.getByRole('button', { name: 'Close' }))
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument()
  })

  it('opens over a half-typed form when a push is tapped, and leaves the form as it was', async () => {
    let tap = () => {}
    platform.nativePush = {
      register: vi.fn(),
      unregister: vi.fn(),
      permission: async () => 'granted',
      onTap: (handler) => {
        tap = handler
        return () => {}
      },
    }
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Add' }))
    await user.click(
      within(screen.getByRole('dialog', { name: 'Add' })).getByRole('button', { name: 'Add item' }),
    )
    const name = await screen.findByLabelText(/^(Item )?Name/i)
    await user.type(name, 'Half a na')

    act(() => tap())
    const dialog = await screen.findByRole('dialog', { name: 'Notifications' })
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(name).toBeInTheDocument()
    expect(name).toHaveValue('Half a na')
  })

  it('opens an invite from the Notifications screen, without a household', async () => {
    current.mockResolvedValueOnce(null)
    list.mockResolvedValue([invite])
    const user = userEvent.setup()
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Name your household' })).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /^Notifications/ }))
    expect(screen.getByText('Fay invited you to The Joneses')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'View invite' }))
    expect(await screen.findByRole('heading', { name: 'Join The Joneses?' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Not now' }))
  })

  it('declines an invite once confirmed, and says who joined', async () => {
    const joined: AppNotification = {
      id: 'n4',
      kind: 'member_joined',
      name: 'Gus',
      householdName: 'The Smiths',
      joinedAt: new Date().toISOString(),
      read: true,
    }
    list.mockResolvedValue([invite, joined])
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
    const user = userEvent.setup()
    render(<App />)
    await openNotifications(user)
    await user.click(await screen.findByRole('button', { name: 'Decline' }))
    expect(remove).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Decline' }))
    expect(confirm).toHaveBeenLastCalledWith(
      expect.stringContaining('Decline the invite to The Joneses?'),
    )
    expect(remove).toHaveBeenCalledWith('n3')
    await waitFor(() => expect(screen.queryByText(/invited you/)).not.toBeInTheDocument())
    expect(screen.getByText('Gus joined The Smiths')).toBeInTheDocument()
  })

  it('offers to turn on notifications only while iOS hasn’t asked', async () => {
    const register = vi.fn(async () => Promise.reject(new Error('Blocked')))
    platform.nativePush = {
      register,
      unregister: vi.fn(),
      permission: async () => 'prompt',
      onTap: () => () => {},
    }
    const user = userEvent.setup()
    render(<App />)
    await openNotifications(user)
    await user.click(await screen.findByRole('button', { name: 'Turn on notifications' }))
    expect(register).toHaveBeenCalled()
    expect(await screen.findByText('Blocked')).toBeInTheDocument()
  })

  it('says so when a newer list can’t be loaded, and keeps showing the last one', async () => {
    list.mockResolvedValueOnce([today]).mockRejectedValue(new Error('No connection'))
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }))
    expect(await screen.findByText('No connection')).toBeInTheDocument()
    expect(screen.getByText('Milk')).toBeInTheDocument()
  })

  it('offers to try again when they can’t be loaded', async () => {
    list.mockRejectedValue(new Error('No connection'))
    const user = userEvent.setup()
    render(<App />)
    await openNotifications(user)
    expect(await screen.findByText('No connection')).toBeInTheDocument()
    list.mockResolvedValue([])
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() =>
      expect(screen.getByText(/Nothing here yet. Household invites/)).toBeInTheDocument(),
    )
  })
})
