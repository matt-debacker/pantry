import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { defaultExpiryDate } from '@shelftotable/core/inventory/dates'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import type { ShoppingItemInput } from '@shelftotable/core/recipes/types'
import { HouseholdData } from '../../src/household/HouseholdData'
import { ShoppingScreen } from '../../src/shopping/ShoppingScreen'
import { holdNextCall } from '../holdCall'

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

/** Renders the screen on its Bought tab. */
async function show(store: LocalRecipeStore, inventory: LocalInventoryStore) {
  render(
    <HouseholdData store={inventory} recipeStore={store}>
      <ShoppingScreen />
    </HouseholdData>,
  )
  await userEvent.click(await screen.findByRole('tab', { name: /^Bought/ }))
}

describe('Adding a bought line to the pantry', () => {
  it('fills the add form from the line and takes it off the list once saved', async () => {
    const { store, inventory, user } = await setup({
      name: 'eggs',
      amount: 12,
      unit: null,
      recipeId: null,
    })
    await show(store, inventory)
    await user.click(await screen.findByRole('button', { name: 'Add 12 eggs to pantry' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    expect(within(form).getByLabelText('Name')).toHaveValue('eggs')
    expect(within(form).getByLabelText('Quantity')).toHaveValue(12)
    expect(within(form).getByLabelText('Unit')).toHaveValue('count')
    expect(within(form).getByRole('radio', { name: 'Fridge' })).toBeChecked()
    expect(within(form).getByLabelText('Expiry date')).not.toHaveValue('')

    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(await screen.findByText(/Nothing bought yet/)).toBeInTheDocument()
    expect(screen.getByText('Added eggs to the pantry.')).toBeInTheDocument()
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
      location: 'freezer',
      expiryDate: null,
    })
    await show(store, inventory)
    await user.click(await screen.findByRole('button', { name: 'Add Milk to pantry' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    expect(within(form).getByLabelText('Quantity')).toHaveValue(1)
    expect(within(form).getByLabelText('Unit')).toHaveValue('L')
    expect(within(form).getByLabelText('Category')).toHaveValue('dairy')
    expect(within(form).getByRole('radio', { name: 'Freezer' })).toBeChecked()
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
    await show(store, inventory)
    await user.click(await screen.findByRole('button', { name: 'Add 4 yogurt to pantry' }))
    await user.click(screen.getByRole('button', { name: 'Scan barcode instead' }))
    await user.click(screen.getByRole('button', { name: 'Fake scan' }))
    const form = await screen.findByRole('form', { name: 'Add item' })
    expect(within(form).getByText(/isn’t known yet/)).toBeInTheDocument()
    expect(within(form).getByLabelText('Name')).toHaveValue('yogurt')
    expect(within(form).getByLabelText('Quantity')).toHaveValue(4)
    expect(screen.queryByRole('button', { name: 'Scan barcode instead' })).not.toBeInTheDocument()
  })

  it("keeps the list's unit with its amount when a scan finds a known product", async () => {
    const { store, inventory, user } = await setup({
      name: 'milk',
      amount: 2,
      unit: 'L',
      recipeId: null,
    })
    const milk = await inventory.addProduct({
      name: 'Oat milk',
      brand: null,
      category: 'dairy',
      barcode: '12345670',
    })
    await inventory.addBatch({
      productId: milk.id,
      quantity: 1,
      unit: 'count',
      location: 'fridge',
      expiryDate: null,
    })
    await show(store, inventory)
    await user.click(await screen.findByRole('button', { name: 'Add 2 L milk to pantry' }))
    await user.click(screen.getByRole('button', { name: 'Scan barcode instead' }))
    await user.click(screen.getByRole('button', { name: 'Fake scan' }))
    const form = await screen.findByRole('form', { name: 'Add item' })
    expect(within(form).getByLabelText('Name')).toHaveValue('Oat milk')
    expect(within(form).getByLabelText('Quantity')).toHaveValue(2)
    expect(within(form).getByLabelText('Unit')).toHaveValue('L')
  })

  it('closes once the item is saved, even if taking it off the list fails', async () => {
    const { store, inventory, user } = await setup({
      name: 'jam',
      amount: null,
      unit: null,
      recipeId: null,
    })
    store.removeShoppingItems = () => Promise.reject(new Error('Offline'))
    await show(store, inventory)
    await user.click(await screen.findByRole('button', { name: 'Add jam to pantry' }))
    await user.click(screen.getByRole('button', { name: 'Add item' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await inventory.listBatches()).toHaveLength(1)
  })

  it('stays open with the error beside the buttons when the add fails', async () => {
    const { store, inventory, user } = await setup({
      name: 'jam',
      amount: null,
      unit: null,
      recipeId: null,
    })
    inventory.addBatch = () => Promise.reject(new Error('Network down'))
    await show(store, inventory)
    await user.click(await screen.findByRole('button', { name: 'Add jam to pantry' }))
    const form = within(screen.getByRole('form', { name: 'Add item' }))
    await user.click(form.getByRole('button', { name: 'Add item' }))
    const alert = await form.findByRole('alert')
    expect(alert).toHaveTextContent('Network down')
    expect(alert.parentElement).toBe(form.getByRole('button', { name: 'Add item' }).parentElement)
  })

  it('adds the item once when tapped twice during a slow save', async () => {
    const { store, inventory, user } = await setup({
      name: 'jam',
      amount: null,
      unit: null,
      recipeId: null,
    })
    const { release } = holdNextCall(inventory, 'addBatch')
    await show(store, inventory)
    await user.click(await screen.findByRole('button', { name: 'Add jam to pantry' }))
    await user.dblClick(screen.getByRole('button', { name: 'Add item' }))
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    // Scanning now would open a fresh form that could add the item again.
    expect(screen.getByRole('button', { name: 'Scan barcode instead' })).toBeDisabled()

    release()
    expect(await screen.findByText(/Nothing bought yet/)).toBeInTheDocument()
    expect(await inventory.listBatches()).toHaveLength(1)
  })

  it("starts from 1 in the usual unit when the line's unit isn't used for the pantry", async () => {
    const { store, inventory, user } = await setup({
      name: 'honey',
      amount: 2,
      unit: 'tbsp',
      recipeId: null,
    })
    await show(store, inventory)
    await user.click(await screen.findByRole('button', { name: 'Add 2 tbsp honey to pantry' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    expect(within(form).getByLabelText('Quantity')).toHaveValue(1)
    expect(within(form).getByLabelText('Unit')).toHaveValue('count')
  })

  it('offers Add to pantry only on bought lines', async () => {
    const { store, inventory } = await setup({
      name: 'jam',
      amount: null,
      unit: null,
      recipeId: null,
    })
    await store.addToShoppingList([{ name: 'tea', amount: null, unit: null, recipeId: null }])
    await show(store, inventory)
    expect(await screen.findByRole('button', { name: 'Add jam to pantry' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add tea to pantry' })).not.toBeInTheDocument()
  })
})
