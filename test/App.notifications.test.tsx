import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from '../src/App'
import { platform } from '../src/platform'
import type { AppNotification } from '@shelftotable/core/notifications/notificationsClient'
import { toISODate } from '@shelftotable/core/inventory/dates'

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
  localDate: day(0),
  items: [item('Milk', day(1)), item('Bread', day(-1))],
  read: false,
}
const yesterday: AppNotification = {
  id: 'n1',
  localDate: day(-1),
  items: [item('Eggs', day(-1))],
  read: true,
}
const list = vi.fn(async () => [today, yesterday])
const markRead = vi.fn(async (_ids: string[]) => {})

vi.mock('@shelftotable/core/notifications/notificationsClient', () => ({
  supabaseNotificationsClient: () => ({
    list: () => list(),
    markRead: (ids: string[]) => markRead(ids),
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
    current: async () => ({ id: 'h1', name: 'The Smiths' }),
    create: vi.fn(),
    subscribe: () => () => {},
  }),
}))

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
      onTap: (handler) => {
        tap = handler
        return () => {}
      },
    }
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Add item' }))
    const name = await screen.findByLabelText(/^(Item )?Name/i)
    await user.type(name, 'Half a na')

    act(() => tap())
    const dialog = await screen.findByRole('dialog', { name: 'Notifications' })
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(name).toBeInTheDocument()
    expect(name).toHaveValue('Half a na')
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
    await user.click(await screen.findByRole('button', { name: 'Notifications' }))
    expect(await screen.findByText('No connection')).toBeInTheDocument()
    list.mockResolvedValue([])
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByText(/daily digest on, food/)).toBeInTheDocument())
  })
})
