import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InventoryScreen } from './InventoryScreen'
import { LocalInventoryStore } from './store'
import type { StockForm } from './useInventory'

type ItemInput = StockForm

async function setup(seed: ItemInput[] = []) {
  window.localStorage.clear()
  const store = new LocalInventoryStore(window.localStorage, 'test')
  for (const { name, category, ...batch } of seed) {
    const products = await store.listProducts()
    const product =
      products.find((p) => p.name === name) ??
      (await store.addProduct({ name, category, brand: null }))
    await store.addBatch({ ...batch, productId: product.id })
  }
  render(<InventoryScreen store={store} />)
  return { store, user: userEvent.setup() }
}

async function names(store: LocalInventoryStore) {
  const products = await store.listProducts()
  return (await store.listBatches()).map((b) => products.find((p) => p.id === b.productId)!.name)
}

const rice: ItemInput = {
  name: 'Rice',
  quantity: 2,
  unit: 'kg',
  location: 'pantry',
  category: 'dry_goods',
  expiryDate: '2030-01-01',
}
const milk: ItemInput = {
  name: 'Milk',
  quantity: 1,
  unit: 'L',
  location: 'fridge',
  category: 'dairy',
  expiryDate: '2030-01-01',
}

describe('InventoryScreen', () => {
  it('adds an item with the expiry pre-filled from its category', async () => {
    const { store, user } = await setup()
    expect(await screen.findByText(/Nothing here yet/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add item' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'Yogurt')
    await user.clear(within(form).getByLabelText('Quantity'))
    await user.type(within(form).getByLabelText('Quantity'), '500')
    await user.selectOptions(within(form).getByLabelText('Unit'), 'g')
    await user.selectOptions(within(form).getByLabelText('Location'), 'fridge')
    await user.selectOptions(within(form).getByLabelText('Category'), 'dairy')

    const expected = new Date()
    expected.setDate(expected.getDate() + 7)
    const expiry = within(form).getByLabelText('Expiry date') as HTMLInputElement
    expect(new Date(expiry.value + 'T00:00').toDateString()).toBe(expected.toDateString())

    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(await screen.findByRole('heading', { name: 'Yogurt' })).toBeInTheDocument()
    expect(screen.getByText('Expires in 7 days')).toBeInTheDocument()

    const [product] = await store.listProducts()
    expect(product).toMatchObject({ name: 'Yogurt', category: 'dairy' })
    const [batch] = await store.listBatches()
    expect(batch).toMatchObject({
      productId: product.id,
      quantity: 500,
      unit: 'g',
      location: 'fridge',
    })
  })

  it('shows separate batches of the same product together', async () => {
    await setup([rice, { ...rice, quantity: 1, expiryDate: '2029-06-01' }])
    expect(await screen.findByText(/2 batches, 3 kg/)).toBeInTheDocument()
    const batches = screen.getAllByRole('listitem', { name: /^Rice,/ })
    expect(batches.map((b) => b.getAttribute('aria-label'))).toEqual(['Rice, 1 kg', 'Rice, 2 kg'])
  })

  it('adds a second batch to the existing product instead of a duplicate', async () => {
    const { store, user } = await setup([rice])
    await user.click(await screen.findByRole('button', { name: 'Add item' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'rice')
    expect(within(form).getByLabelText('Category')).toHaveValue('dry_goods')
    expect(within(form).getByText('Adds a batch to an existing product')).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Add item' }))

    expect(await screen.findByText(/2 batches/)).toBeInTheDocument()
    expect(await store.listProducts()).toHaveLength(1)
    expect(await store.listBatches()).toHaveLength(2)
  })

  it('only offers inventory units', async () => {
    const { user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Add item' }))
    const options = within(screen.getByLabelText('Unit')).getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual([
      'g',
      'kg',
      'ml',
      'L',
      'cups',
      'cans',
      'count',
    ])
  })

  it('filters by location and search', async () => {
    const { user } = await setup([rice, milk])
    await screen.findByRole('heading', { name: 'Rice' })

    await user.click(screen.getByRole('button', { name: 'Fridge' }))
    expect(screen.queryByRole('heading', { name: 'Rice' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Milk' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'All' }))
    await user.type(screen.getByLabelText('Search items'), 'ric')
    expect(screen.getByRole('heading', { name: 'Rice' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Milk' })).not.toBeInTheDocument()
  })

  it('subtracts an amount with "Used some"', async () => {
    const { store, user } = await setup([rice])
    const batch = await screen.findByRole('listitem', { name: 'Rice, 2 kg' })
    await user.click(within(batch).getByRole('button', { name: 'Used some' }))
    await user.type(within(batch).getByLabelText('Amount used (kg)'), '0.5')
    await user.click(within(batch).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('listitem', { name: 'Rice, 1.5 kg' })).toBeInTheDocument()
    expect((await store.listBatches())[0].quantity).toBe(1.5)
  })

  it('removes the batch when "Used some" uses all of it', async () => {
    const { store, user } = await setup([milk])
    const batch = await screen.findByRole('listitem', { name: 'Milk, 1 L' })
    await user.click(within(batch).getByRole('button', { name: 'Used some' }))
    await user.type(within(batch).getByLabelText('Amount used (L)'), '1')
    await user.click(within(batch).getByRole('button', { name: 'Save' }))

    expect(await screen.findByText(/Nothing here yet/)).toBeInTheDocument()
    expect(await store.listBatches()).toHaveLength(0)
  })

  it('spills "Used some" into the next batch when one runs out', async () => {
    const { store, user } = await setup([
      { ...rice, quantity: 1, expiryDate: '2030-01-01' },
      { ...rice, quantity: 500, unit: 'g', expiryDate: '2031-01-01' },
    ])
    const batch = await screen.findByRole('listitem', { name: 'Rice, 1 kg' })
    await user.click(within(batch).getByRole('button', { name: 'Used some' }))
    await user.type(within(batch).getByLabelText('Amount used (kg)'), '1.2')
    await user.click(within(batch).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('listitem', { name: 'Rice, 300 g' })).toBeInTheDocument()
    expect(screen.queryByRole('listitem', { name: 'Rice, 1 kg' })).not.toBeInTheDocument()
    expect((await store.listBatches()).map((b) => b.quantity)).toEqual([300])
  })

  it('shows what was saved when a spill-over write fails partway', async () => {
    const { store, user } = await setup([
      { ...rice, quantity: 1, expiryDate: '2030-01-01' },
      { ...rice, quantity: 1, expiryDate: '2031-01-01' },
    ])
    vi.spyOn(store, 'updateBatch').mockRejectedValueOnce(new Error('Network down'))
    const [first] = await screen.findAllByRole('listitem', { name: 'Rice, 1 kg' })
    await user.click(within(first).getByRole('button', { name: 'Used some' }))
    await user.type(within(first).getByLabelText('Amount used (kg)'), '1.5')
    await user.click(within(first).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    // The first batch was removed before the second write failed; the list shows that.
    expect(await screen.findAllByRole('listitem', { name: 'Rice, 1 kg' })).toHaveLength(1)
    expect(await store.listBatches()).toHaveLength(1)
  })

  it('removes the batch with "Used it up"', async () => {
    const { store, user } = await setup([rice, milk])
    const batch = await screen.findByRole('listitem', { name: 'Milk, 1 L' })
    await user.click(within(batch).getByRole('button', { name: 'Used it up' }))

    expect(await screen.findByRole('heading', { name: 'Rice' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Milk' })).not.toBeInTheDocument()
    expect(await names(store)).toEqual(['Rice'])
  })

  it('edits an item', async () => {
    const { store, user } = await setup([milk])
    const batch = await screen.findByRole('listitem', { name: 'Milk, 1 L' })
    await user.click(within(batch).getByRole('button', { name: 'Edit' }))

    const form = screen.getByRole('form', { name: 'Edit Milk' })
    await user.clear(within(form).getByLabelText('Name'))
    await user.type(within(form).getByLabelText('Name'), 'Oat milk')
    await user.selectOptions(within(form).getByLabelText('Location'), 'pantry')
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('heading', { name: 'Oat milk' })).toBeInTheDocument()
    expect(await names(store)).toEqual(['Oat milk'])
    expect((await store.listBatches())[0].location).toBe('pantry')
    // The batch moved to a new product; the old one is kept for other batches and history.
    expect((await store.listProducts()).map((p) => p.name)).toEqual(['Milk', 'Oat milk'])
  })

  it('deletes an item after confirming', async () => {
    const { store, user } = await setup([milk])
    const batch = await screen.findByRole('listitem', { name: 'Milk, 1 L' })
    await user.click(within(batch).getByRole('button', { name: 'Delete' }))
    await user.click(within(batch).getByRole('button', { name: 'Yes, delete' }))

    expect(await screen.findByText(/Nothing here yet/)).toBeInTheDocument()
    expect(await store.listBatches()).toHaveLength(0)
  })

  it('rejects an empty name', async () => {
    const { user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Add item' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Enter a name.')
  })
})
