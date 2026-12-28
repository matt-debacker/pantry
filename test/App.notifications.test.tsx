import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from '../src/App'
import { platform } from '../src/platform'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import type { AppNotification } from '@shelftotable/core/notifications/notificationsClient'
import type { Household } from '@shelftotable/core/household/householdClient'
import { toISODate } from '@shelftotable/core/inventory/dates'

const smiths: Household = { id: 'h1', name: 'The Smiths' }
const day = (offset: number) => {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return toISODate(date)
}
const joined: AppNotification = {
  id: 'n4',
  kind: 'member_joined',
  name: 'Gus',
  householdName: 'The Smiths',
  joinedAt: new Date().toISOString(),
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
const list = vi.fn(async (): Promise<AppNotification[]> => [invite, joined])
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
  return {
    SupabaseInventoryStore: class extends LocalInventoryStore {
      constructor() {
        super(window.localStorage)
      }
    },
  }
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

vi.mock('@shelftotable/core/household/householdSettingsClient', () => ({
  supabaseHouseholdSettingsClient: () => ({
    members: async () => [],
    invites: async () => [],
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

/** A phone on which a notification can be tapped, with the `kind` the server put on it. */
function tappablePhone() {
  const phone = { tap: (_kind?: string) => {} }
  platform.nativePush = {
    register: vi.fn(),
    unregister: vi.fn(),
    permission: async () => 'granted',
    onTap: (handler) => {
      phone.tap = handler
      return () => {}
    },
  }
  return phone
}

const tapDigest = (phone: ReturnType<typeof tappablePhone>) =>
  act(async () => phone.tap('expiry_digest'))

/** Puts a batch of milk in the pantry that expires in `days`. */
function stockMilk(days: number) {
  const local = new LocalInventoryStore(window.localStorage)
  return local.addProduct({ name: 'Milk', category: 'dairy', brand: null }).then((product) =>
    local.addBatch({
      productId: product.id,
      quantity: 1,
      unit: 'count',
      location: 'fridge',
      expiryDate: day(days),
    }),
  )
}

const useSoon = () => screen.getByRole('button', { name: /^Use soon/ })

async function addSheetItemName(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Add' }))
  await user.click(
    within(screen.getByRole('dialog', { name: 'Add' })).getByRole('button', { name: 'Add item' }),
  )
  const name = await screen.findByLabelText(/^(Item )?Name/i)
  await user.type(name, 'Half a na')
  return name
}

/** Waits for the tabs, as the bell is drawn anew when the household has loaded. */
async function openNotifications(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('button', { name: 'Add' })
  await user.click(screen.getByRole('button', { name: /^Notifications/ }))
}

describe('App notifications', () => {
  afterEach(() => {
    window.localStorage.clear()
    delete platform.nativePush
    vi.clearAllMocks()
  })

  it('counts unread notifications on the bell, and marks them read when opened', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }))

    expect(screen.getByText('Fay invited you to The Joneses')).toBeInTheDocument()
    expect(markRead).toHaveBeenCalledWith(['n3'])
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument()
  })

  it('opens over a half-typed form when an invite push is tapped, and leaves the form', async () => {
    const phone = tappablePhone()
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Add' })
    const name = await addSheetItemName(user)

    act(() => phone.tap())
    const dialog = await screen.findByRole('dialog', { name: 'Notifications' })
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(name).toHaveValue('Half a na')
  })

  it('goes to the Pantry page with Use soon open when a digest push is tapped', async () => {
    await stockMilk(1)
    const phone = tappablePhone()
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: /^Use soon/ })
    expect(useSoon()).toHaveAttribute('aria-expanded', 'false')
    await user.click(screen.getByRole('button', { name: 'Recipes' }))
    await user.click(screen.getByRole('button', { name: /^Notifications/ }))

    await tapDigest(phone)
    expect(screen.getByRole('heading', { level: 1, name: 'Pantry' })).toBeInTheDocument()
    expect(useSoon()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('Nothing needs using soon.')).not.toBeInTheDocument()

    // Already on the page: closed by hand, the next tap opens it again.
    await user.click(useSoon())
    await tapDigest(phone)
    expect(useSoon()).toHaveAttribute('aria-expanded', 'true')
  })

  it('says so when everything was used up since the digest was sent', async () => {
    await stockMilk(30)
    const phone = tappablePhone()
    render(<App />)
    await screen.findByText('Milk')

    await tapDigest(phone)
    expect(await screen.findByText('Nothing needs using soon.')).toBeInTheDocument()
  })

  it('leaves an open form in front when a digest push is tapped', async () => {
    await stockMilk(1)
    const phone = tappablePhone()
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: /^Use soon/ })
    const name = await addSheetItemName(user)

    await tapDigest(phone)
    expect(name).toHaveValue('Half a na')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(useSoon()).toHaveAttribute('aria-expanded', 'true')
  })

  it('stays on a tab with something typed when a digest push is tapped', async () => {
    await stockMilk(1)
    const phone = tappablePhone()
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Add' })
    await user.click(screen.getByRole('button', { name: 'Shopping' }))
    const item = await screen.findByRole('textbox')
    await user.type(item, 'Brea')

    await tapDigest(phone)
    expect(item).toHaveValue('Brea')
    await user.click(screen.getByRole('button', { name: 'Pantry' }))
    expect(useSoon()).toHaveAttribute('aria-expanded', 'true')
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

  it('leaves a recipe form in front, and leaves Household for the Pantry page', async () => {
    await stockMilk(1)
    const phone = tappablePhone()
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Add' })
    // Household always shows its join-with-code form, which nothing is being typed into.
    await user.click(screen.getByRole('button', { name: 'Household' }))
    await tapDigest(phone)
    expect(screen.getByRole('heading', { level: 1, name: 'Pantry' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'New recipe' }))
    await tapDigest(phone)
    expect(screen.getByRole('heading', { level: 1, name: 'Recipes' })).toBeInTheDocument()
  })

  it('declines an invite once confirmed, and says who joined', async () => {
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
    list.mockResolvedValueOnce([invite]).mockRejectedValue(new Error('No connection'))
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }))
    expect(await screen.findByText('No connection')).toBeInTheDocument()
    expect(screen.getByText('Fay invited you to The Joneses')).toBeInTheDocument()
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
