import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReceiptResult } from '@shelftotable/core/receipts/receiptClient'
import App from '../../src/App'

vi.mock('../../src/lib/supabase', () => ({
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
        super(window.localStorage, 'test')
      }
    },
  }
})

vi.mock('@shelftotable/core/recipes/supabaseStore', async () => {
  const { LocalRecipeStore } = await import('@shelftotable/core/recipes/store')
  return {
    SupabaseRecipeStore: class extends LocalRecipeStore {
      constructor() {
        super(window.localStorage, 'test')
      }
    },
  }
})

vi.mock('@shelftotable/core/household/householdClient', () => ({
  supabaseHouseholdClient: () => ({
    current: async () => ({ id: 'h1', name: 'The Smiths' }),
    subscribe: () => () => {},
  }),
}))

vi.mock('@shelftotable/core/recipes/suggestClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@shelftotable/core/recipes/suggestClient')>()),
  supabaseSuggestClient: () => ({ isOn: async () => true, setOn: vi.fn(), suggest: vi.fn() }),
}))

const scanReceipt = vi.hoisted(() => vi.fn<() => Promise<ReceiptResult>>())
vi.mock('@shelftotable/core/receipts/receiptClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@shelftotable/core/receipts/receiptClient')>()),
  scanReceipt,
}))

vi.mock('../../src/recipes/shrinkPhoto', () => ({
  shrinkPhoto: async () => 'data:image/jpeg;base64,/9j/',
}))

const result: ReceiptResult = {
  receipt: {
    store: null,
    purchasedOn: null,
    lines: [
      {
        receiptText: 'RICE',
        name: 'Rice',
        quantity: 1,
        unit: null,
        packageSize: null,
        packageUnit: null,
        category: 'dry_goods',
        isFood: true,
        unsure: false,
      },
    ],
  },
}

describe('A receipt in the app', () => {
  it('is still there after a look at another tab, also when it was read meanwhile', async () => {
    let finish: (result: ReceiptResult) => void = () => {}
    scanReceipt.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    render(<App />)
    const scan = async () => {
      await user.click(await screen.findByRole('button', { name: 'Add' }))
      await user.click(
        within(screen.getByRole('dialog', { name: 'Add' })).getByRole('button', {
          name: 'Scan receipt',
        }),
      )
    }
    await scan()
    await user.upload(
      await screen.findByLabelText('Photo from the camera'),
      new File(['x'], 'receipt.jpg', { type: 'image/jpeg' }),
    )
    await user.click(await screen.findByRole('button', { name: 'Read receipt' }))

    await user.click(screen.getByRole('button', { name: 'Shopping' }))
    expect(screen.queryByText('Reading the receipt…')).not.toBeVisible()
    finish(result)
    await user.click(screen.getByRole('button', { name: 'Pantry' }))
    expect(await screen.findByRole('form', { name: 'Check your receipt' })).toBeVisible()

    // Another pick on this tab would take its place, so it asks first.
    await scan()
    expect(confirm).toHaveBeenCalledWith(
      'Discard this receipt? Nothing from it is in the pantry yet.',
    )
    expect(screen.getByRole('form', { name: 'Check your receipt' })).toBeVisible()
    confirm.mockReturnValue(true)
    await scan()
    expect(await screen.findByRole('button', { name: 'Take photo' })).toBeVisible()

    // With nothing to lose there is nothing to ask.
    confirm.mockClear()
    await scan()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Take photo' })).toBeVisible())
    expect(confirm).not.toHaveBeenCalled()
  })
})
