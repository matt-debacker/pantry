import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { defaultExpiryDate } from '../../src/inventory/dates'
import { LocalInventoryStore } from '../../src/inventory/store'
import { LocalRecipeStore } from '../../src/recipes/store'
import type { ShoppingItemInput } from '../../src/recipes/types'
import { ShoppingScreen } from '../../src/shopping/ShoppingScreen'

// The real scanner needs a camera; this one "scans" a code nobody knows.
vi.mock('../../src/barcode/ScannerScreen', () => ({
  ScannerScreen: ({ onDetected }: { onDetected: (code: string) => void }) => (
    <button type="button" onClick={() => onDetected('12345670')}>
      Fake scan
    </button>
  ),
}))

afterEach(() => vi.unstubAllGlobals())

/** The Shopping screen with `item` already bought. */
async function setup(item: ShoppingItemInput) {
  window.localStorage.clear()
  const store = new LocalRecipeStore(window.localStorage, 'test')
  const inventory = new LocalInventoryStore(window.localStorage, 'test')
  await store.addToShoppingList([item])
  const [added] = await store.listShoppingList()
  await store.checkShoppingItems([added.id], true)
  return { store, inventory, user: userEvent.setup() }
}

const show = (store: LocalRecipeStore, inventory: LocalInventoryStore) =>
  render(<ShoppingScreen store={store} inventory={inventory} />)

describe('Adding a bought line to the pantry', () => {
  it('fills the add form from the line and takes it off the list once saved', async () => {
    const { store, inventory, user } = await setup({
      name: 'eggs',
      amount: 12,
      unit: null,
      recipeId: null,
    })
    show(store, inventory)
    await user.click(await screen.findByRole('button', { name: 'Add 12 eggs to pantry' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    expect(within(form).getByLabelText('Name')).toHaveValue('eggs')
    expect(within(form).getByLabelText('Quantity')).toHaveValue(12)
    expect(within(form).getByLabelText('Unit')).toHaveValue('count')
    expect(within(form).getByLabelText('Expiry date')).not.toHaveValue('')

    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(await screen.findByText(/The list is empty/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const [batch] = await inventory.listBatches()
    expect(batch).toMatchObject({ quantity: 12, unit: 'count' })
  })

  it("uses a known product's category and last unit when the line has no amount", async () => {
    const { store, inventory, user } = await setup({
      name: 'Milk',
      amount: null,
      unit: null,
      recipeId: null,
    })
    const milk = await inventory.addProduct({ name: 'milk', brand: null, category: 'dairy' })
    await inventory.addBatch({
      productId: milk.id,
      quantity: 2,
      unit: 'L',
      location: 'fridge',
      expiryDate: null,
    })
    show(store, inventory)
    await user.click(await screen.findByRole('button', { name: 'Add Milk to pantry' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    expect(within(form).getByLabelText('Quantity')).toHaveValue(1)
    expect(within(form).getByLabelText('Unit')).toHaveValue('L')
    expect(within(form).getByLabelText('Category')).toHaveValue('dairy')
    expect(within(form).getByLabelText('Expiry date')).toHaveValue(defaultExpiryDate(7))
  })

  it("keeps the line's name and amount when a scanned code isn't known", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ status: 0 }), { status: 200 })),
    )
    const { store, inventory, user } = await setup({
      name: 'yogurt',
      amount: 4,
      unit: null,
      recipeId: null,
    })
    show(store, inventory)
    await user.click(await screen.findByRole('button', { name: 'Add 4 yogurt to pantry' }))
    await user.click(screen.getByRole('button', { name: 'Scan barcode instead' }))
    await user.click(screen.getByRole('button', { name: 'Fake scan' }))
    const form = await screen.findByRole('form', { name: 'Add item' })
    expect(within(form).getByText(/isn’t known yet/)).toBeInTheDocument()
    expect(within(form).getByLabelText('Name')).toHaveValue('yogurt')
    expect(within(form).getByLabelText('Quantity')).toHaveValue(4)
    expect(screen.queryByRole('button', { name: 'Scan barcode instead' })).not.toBeInTheDocument()
  })

  it('offers Add to pantry only on bought lines', async () => {
    const { store, inventory } = await setup({
      name: 'jam',
      amount: null,
      unit: null,
      recipeId: null,
    })
    await store.addToShoppingList([{ name: 'tea', amount: null, unit: null, recipeId: null }])
    show(store, inventory)
    expect(await screen.findByRole('button', { name: 'Add jam to pantry' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add tea to pantry' })).not.toBeInTheDocument()
  })
})
