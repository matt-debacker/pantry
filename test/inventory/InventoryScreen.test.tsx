import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { defaultExpiryDate } from '@shelftotable/core/inventory/dates'
import { holdNextCall } from '../holdCall'
import { ScreenWithAdd } from './ScreenWithAdd'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import type { StockForm } from '../../src/inventory/useInventory'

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
  render(<ScreenWithAdd store={store} />)
  return { store, user: userEvent.setup() }
}

/** Expands a product's row and returns the batch with this label. */
async function openBatch(user: ReturnType<typeof userEvent.setup>, label: string) {
  const toggle = await screen.findByRole('button', { name: label.split(',')[0], expanded: false })
  await user.click(toggle)
  return screen.findByRole('listitem', { name: label })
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
    expect(await screen.findByText(/Your pantry is empty/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'Yogurt')
    await user.clear(within(form).getByLabelText('Quantity'))
    await user.type(within(form).getByLabelText('Quantity'), '500')
    await user.selectOptions(within(form).getByLabelText('Unit'), 'g')
    await user.click(within(form).getByRole('radio', { name: 'Fridge' }))
    await user.selectOptions(within(form).getByLabelText('Category'), 'dairy')

    const expected = new Date()
    expected.setDate(expected.getDate() + 7)
    const expiry = within(form).getByLabelText('Expiry date') as HTMLInputElement
    expect(new Date(expiry.value + 'T00:00').toDateString()).toBe(expected.toDateString())

    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(await screen.findByRole('heading', { name: 'Yogurt' })).toBeInTheDocument()
    expect(screen.getByText('7 days')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Yogurt' }))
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

  describe('suggested category and expiry date', () => {
    async function openForm(seed: ItemInput[] = []) {
      const { store, user } = await setup(seed)
      await user.click(await screen.findByRole('button', { name: 'Open add form' }))
      const form = within(screen.getByRole('form', { name: 'Add item' }))
      return {
        store,
        user,
        form,
        name: form.getByLabelText('Name'),
        category: form.getByLabelText('Category'),
        expiry: form.getByLabelText('Expiry date'),
      }
    }

    it('come from the name of a new item', async () => {
      const { user, name, category, expiry } = await openForm()
      await user.type(name, 'Chicken breast')
      expect(category).toHaveValue('meat_fish')
      expect(expiry).toHaveValue(defaultExpiryDate(3))
    })

    it('wait for the person to choose when the name settles nothing', async () => {
      const { store, user, form, name, category, expiry } = await openForm()
      await user.type(name, 'Lasagne')
      expect(category).toHaveValue('')
      expect(expiry).toHaveValue('')
      expect(form.getByText('Choose a category to get a suggested date.')).toBeInTheDocument()

      await user.click(form.getByRole('button', { name: 'Add item' }))
      expect(form.getByRole('alert')).toHaveTextContent('Choose a category.')
      expect(category).toHaveFocus()
      expect(await store.listBatches()).toHaveLength(0)

      await user.selectOptions(category, 'other')
      expect(form.queryByRole('alert')).not.toBeInTheDocument()
      expect(expiry).toHaveValue(defaultExpiryDate(30))
    })

    it('never replace a category or date the person set', async () => {
      const { user, name, category, expiry } = await openForm([rice])
      await user.selectOptions(category, 'frozen')
      await user.type(name, 'Chicken breast')
      expect(category).toHaveValue('frozen')
      await user.clear(expiry)
      await user.type(expiry, '2031-05-01')
      await user.clear(name)
      await user.type(name, 'Rice')
      expect(category).toHaveValue('frozen')
      expect(expiry).toHaveValue('2031-05-01')
    })

    it('stay as saved when editing an item, even one saved as Other', async () => {
      const { user } = await setup([
        { ...rice, name: 'Chicken breast', category: 'other', expiryDate: null },
      ])
      const batch = await openBatch(user, 'Chicken breast, 2 kg')
      await user.click(within(batch).getByRole('button', { name: /^Edit/ }))
      const form = within(screen.getByRole('form', { name: 'Edit Chicken breast' }))
      expect(form.getByLabelText('Category')).toHaveValue('other')
      expect(form.getByLabelText('Expiry date')).toHaveValue('')
    })

    it('follow the item a batch is renamed to, so that item keeps its category', async () => {
      const { store, user } = await setup([rice, milk])
      const batch = await openBatch(user, 'Rice, 2 kg')
      await user.click(within(batch).getByRole('button', { name: /^Edit/ }))
      const form = within(screen.getByRole('form', { name: 'Edit Rice' }))
      await user.clear(form.getByLabelText('Name'))
      await user.type(form.getByLabelText('Name'), 'Milk')
      expect(form.getByLabelText('Category')).toHaveValue('dairy')
      await user.click(form.getByRole('button', { name: 'Save changes' }))
      await screen.findAllByText('2 batches')
      const products = await store.listProducts()
      expect(products.find((p) => p.name === 'Milk')?.category).toBe('dairy')
    })
  })

  it('shows separate batches of the same product together', async () => {
    const { user } = await setup([rice, { ...rice, quantity: 1, expiryDate: '2029-06-01' }])
    expect(await screen.findByText('3 kg')).toBeInTheDocument()
    expect(screen.getByText('2 batches')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Rice' }))
    const batches = screen.getAllByRole('listitem', { name: /^Rice,/ })
    expect(batches.map((b) => b.getAttribute('aria-label'))).toEqual(['Rice, 1 kg', 'Rice, 2 kg'])
  })

  it('adds a second batch to the existing product instead of a duplicate', async () => {
    const { store, user } = await setup([rice])
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'rice')
    expect(within(form).getByLabelText('Category')).toHaveValue('dry_goods')
    expect(within(form).getByText('Adds a batch to an existing product')).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Add item' }))

    expect(await screen.findByText(/2 batches/)).toBeInTheDocument()
    expect(await store.listProducts()).toHaveLength(1)
    expect(await store.listBatches()).toHaveLength(2)
  })

  it('opens on the name without suggesting any', async () => {
    const { user } = await setup([rice])
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const name = within(screen.getByRole('form', { name: 'Add item' })).getByLabelText('Name')
    expect(name).toHaveFocus()
    expect(name).not.toHaveAttribute('list')
    // Otherwise iOS can offer names from the person's contacts.
    expect(name).toHaveAttribute('autocomplete', 'off')
  })

  it('offers inventory units grouped by kind', async () => {
    const { user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const picker = screen.getByLabelText('Unit')
    const groups = picker.querySelectorAll('optgroup')
    expect([...groups].map((g) => g.label)).toEqual(['Count', 'Weight', 'Volume'])
    const labelsIn = (i: number) =>
      within(groups[i] as HTMLElement)
        .getAllByRole('option')
        .map((o) => o.textContent)
    expect(labelsIn(0)).toContain('bags')
    expect(labelsIn(1).slice(0, 2)).toEqual(['oz', 'lb'])
    expect(labelsIn(2)).toContain('fl oz')
    expect(labelsIn(2)).not.toContain('tsp')
    expect(labelsIn(2)).not.toContain('tbsp')
  })

  it('shows a singular unit for exactly one', async () => {
    const beans = { ...rice, name: 'Beans', unit: 'cans', category: 'canned' }
    const { user } = await setup([
      { ...beans, quantity: 1 },
      { ...beans, quantity: 2, expiryDate: '2031-01-01' },
    ])
    expect(await screen.findByText('3 cans')).toBeInTheDocument()
    expect(await openBatch(user, 'Beans, 1 can')).toBeInTheDocument()
    expect(screen.getByRole('listitem', { name: 'Beans, 2 cans' })).toBeInTheDocument()
  })

  it('defaults a known product to the unit of its newest batch', async () => {
    const tea = { ...rice, name: 'Tea', unit: 'bags', category: 'beverages' }
    const { user } = await setup([tea])
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    expect(within(form).getByLabelText('Unit')).toHaveValue('count')
    await user.type(within(form).getByLabelText('Name'), 'tea')
    expect(within(form).getByLabelText('Unit')).toHaveValue('bags')
    // Typing on past the match goes back to the default.
    await user.type(within(form).getByLabelText('Name'), ' towels')
    expect(within(form).getByLabelText('Unit')).toHaveValue('count')
  })

  it('keeps a unit the user picked when the name matches a product', async () => {
    const tea = { ...rice, name: 'Tea', unit: 'bags', category: 'beverages' }
    const { user } = await setup([tea])
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.selectOptions(within(form).getByLabelText('Unit'), 'boxes')
    await user.type(within(form).getByLabelText('Name'), 'Tea')
    expect(within(form).getByLabelText('Unit')).toHaveValue('boxes')
  })

  it('prefers a filled-in pack over the unit a product was last stocked in', async () => {
    const { user } = await setup([{ ...rice, name: 'Tea', unit: 'count' }])
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.click(within(form).getByRole('button', { name: 'Add package contents' }))
    await user.type(within(form).getByLabelText('holds'), '50')
    await user.type(within(form).getByLabelText('Name'), 'Tea')
    expect(within(form).getByLabelText('Unit')).toHaveValue('boxes')
  })

  it("defaults to a saved product's pack unit", async () => {
    const { store, user } = await setup()
    await store.addProduct({
      name: 'Coffee',
      category: 'beverages',
      brand: null,
      pack: { unit: 'boxes', amount: 10, contentsUnit: 'pods' },
    })
    cleanup()
    render(<ScreenWithAdd store={store} />)
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'Coffee')
    expect(within(form).getByLabelText('Unit')).toHaveValue('boxes')
  })

  it('folds package contents away below the expiry date until asked for', async () => {
    const { user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    expect(within(form).queryByLabelText('holds')).not.toBeInTheDocument()

    const open = within(form).getByRole('button', { name: 'Add package contents' })
    const expiry = within(form).getByLabelText('Expiry date')
    expect(expiry.compareDocumentPosition(open)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    await user.click(open)
    expect(open).not.toBeInTheDocument()
    expect(within(form).getByLabelText('holds')).toHaveFocus()
    expect(expiry.compareDocumentPosition(within(form).getByLabelText('holds'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })

  it('saves, shows and changes what one package of a product holds', async () => {
    const { store, user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    let form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'Tea')
    await user.click(within(form).getByRole('button', { name: 'Add package contents' }))
    await user.type(within(form).getByLabelText('holds'), '20')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    await screen.findByRole('heading', { name: 'Tea' })
    expect((await store.listProducts())[0].pack).toEqual({
      unit: 'boxes',
      amount: 20,
      contentsUnit: 'bags',
    })

    // Adding it again shows the saved pack; clearing the amount removes it.
    await user.click(screen.getByRole('button', { name: 'Open add form' }))
    form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'tea')
    expect(within(form).getByLabelText('holds')).toHaveValue(20)
    await user.clear(within(form).getByLabelText('holds'))
    // It stays open, so another amount can be typed.
    expect(within(form).getByLabelText('holds')).toHaveFocus()
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(await screen.findByText(/2 batches/)).toBeInTheDocument()
    expect((await store.listProducts())[0].pack).toBeNull()
  })

  it("shows the product's pack when editing a batch", async () => {
    const { store, user } = await setup([{ ...rice, name: 'Tea', unit: 'bags' }])
    const [tea] = await store.listProducts()
    await store.updateProduct(tea.id, { pack: { unit: 'boxes', amount: 20, contentsUnit: 'bags' } })
    // Reload so the screen reads the updated product.
    cleanup()
    render(<ScreenWithAdd store={store} />)

    const batch = await openBatch(user, 'Tea, 2 bags')
    await user.click(within(batch).getByRole('button', { name: 'Edit' }))
    const form = screen.getByRole('form', { name: 'Edit Tea' })
    expect(within(form).getByLabelText('holds')).toHaveValue(20)
    expect(within(form).getByLabelText('Each')).toHaveValue('boxes')
  })

  it('counts the batch in packs once a pack is filled in', async () => {
    const { store, user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'Tea')
    expect(within(form).getByLabelText('Unit')).toHaveValue('count')
    // An amount that isn't above 0 yet doesn't count as a pack.
    await user.click(within(form).getByRole('button', { name: 'Add package contents' }))
    await user.type(within(form).getByLabelText('holds'), '0')
    expect(within(form).getByLabelText('Unit')).toHaveValue('count')
    await user.clear(within(form).getByLabelText('holds'))
    await user.type(within(form).getByLabelText('holds'), '50')
    expect(within(form).getByLabelText('Unit')).toHaveValue('boxes')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))

    expect(await screen.findByText('1 box (50 bags)')).toBeInTheDocument()
    expect((await store.listBatches())[0].unit).toBe('boxes')
  })

  it('keeps packs as the unit when the pack is filled in before the name', async () => {
    const { user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.click(within(form).getByRole('button', { name: 'Add package contents' }))
    await user.type(within(form).getByLabelText('holds'), '50')
    await user.type(within(form).getByLabelText('Name'), 'Tea')
    expect(within(form).getByLabelText('Unit')).toHaveValue('boxes')
    // Clearing the pack goes back to the default.
    await user.clear(within(form).getByLabelText('holds'))
    expect(within(form).getByLabelText('Unit')).toHaveValue('count')
  })

  it('keeps a picked unit when a pack is filled in', async () => {
    const { user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.selectOptions(within(form).getByLabelText('Unit'), 'bags')
    await user.click(within(form).getByRole('button', { name: 'Add package contents' }))
    await user.type(within(form).getByLabelText('holds'), '50')
    expect(within(form).getByLabelText('Unit')).toHaveValue('bags')
  })

  it('refuses a package that holds itself or nothing', async () => {
    const { user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'Tea')
    await user.click(within(form).getByRole('button', { name: 'Add package contents' }))
    await user.type(within(form).getByLabelText('holds'), '0')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/how many each package holds/)

    await user.clear(within(form).getByLabelText('holds'))
    await user.type(within(form).getByLabelText('holds'), '20')
    await user.selectOptions(within(form).getByLabelText('of'), 'boxes')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/different unit/)
  })

  it("shows a shared product's pack and doesn't check the draft it replaced", async () => {
    window.localStorage.clear()
    const store = new LocalInventoryStore(window.localStorage, 'test')
    const shared = await store.addProduct({ name: 'Coffee', category: 'beverages', brand: null })
    const pack = { unit: 'boxes', amount: 10, contentsUnit: 'pods' }
    // The local store has no shared catalogue, so make this product look shared.
    await store.updateProduct(shared.id, { householdId: null, pack } as never)
    render(<ScreenWithAdd store={store} />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.click(within(form).getByRole('button', { name: 'Add package contents' }))
    await user.type(within(form).getByLabelText('holds'), '0')
    await user.selectOptions(within(form).getByLabelText('Category'), 'snacks')
    await user.type(within(form).getByLabelText('Name'), 'Coffee')
    expect(within(form).getByLabelText('holds')).toHaveValue(10)
    // Its category is read-only too, even after picking another one.
    expect(within(form).getByLabelText('Category')).toHaveValue('beverages')
    expect(within(form).getByLabelText('Category')).toBeDisabled()
    expect(within(form).getByLabelText('holds')).toBeDisabled()
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(await screen.findByText(/^Coffee$/)).toBeInTheDocument()
    expect((await store.listProducts())[0].pack).toEqual(pack)

    // Moving on from the shared name doesn't carry its pack to a new product.
    await user.click(screen.getByRole('button', { name: 'Open add form' }))
    const next = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(next).getByLabelText('Name'), 'Coffee')
    await user.type(within(next).getByLabelText('Name'), ' beans')
    expect(within(next).queryByLabelText('holds')).not.toBeInTheDocument()
  })

  it("doesn't keep a typed pack's unit for a shared product without a pack", async () => {
    window.localStorage.clear()
    const store = new LocalInventoryStore(window.localStorage, 'test')
    const shared = await store.addProduct({ name: 'Salt', category: 'dry_goods', brand: null })
    await store.updateProduct(shared.id, { householdId: null } as never)
    render(<ScreenWithAdd store={store} />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.click(within(form).getByRole('button', { name: 'Add package contents' }))
    await user.type(within(form).getByLabelText('holds'), '50')
    await user.type(within(form).getByLabelText('Name'), 'Salt')
    // Its pack can't be changed here, so there's nothing to show or open.
    expect(within(form).queryByLabelText('holds')).not.toBeInTheDocument()
    expect(within(form).queryByRole('button', { name: /package contents/ })).not.toBeInTheDocument()
    expect(within(form).getByLabelText('Unit')).toHaveValue('count')
  })

  it('refuses a package size for units that already convert', async () => {
    const { user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'Flour')
    await user.click(within(form).getByRole('button', { name: 'Add package contents' }))
    await user.selectOptions(within(form).getByLabelText('Each'), 'kg')
    await user.type(within(form).getByLabelText('holds'), '1000')
    await user.selectOptions(within(form).getByLabelText('of'), 'g')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/already convert/)
  })

  it('filters by location and search', async () => {
    const { user } = await setup([rice, milk])
    await screen.findByRole('heading', { name: 'Rice' })

    await user.click(screen.getByRole('button', { name: /^Fridge/ }))
    expect(screen.queryByRole('heading', { name: 'Rice' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Milk' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^All/ }))
    await user.type(screen.getByLabelText('Search items'), 'ric')
    expect(screen.getByRole('heading', { name: 'Rice' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Milk' })).not.toBeInTheDocument()
  })

  it('subtracts an amount with "Used some"', async () => {
    const { store, user } = await setup([rice])
    const batch = await openBatch(user, 'Rice, 2 kg')
    await user.click(within(batch).getByRole('button', { name: 'Used some' }))
    await user.type(within(batch).getByLabelText('Amount used (kg)'), '0.5')
    await user.click(within(batch).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('listitem', { name: 'Rice, 1.5 kg' })).toBeInTheDocument()
    expect((await store.listBatches())[0].quantity).toBe(1.5)
  })

  it('lets "Used some" take bags off a box of bags', async () => {
    const { store, user } = await setup([{ ...rice, name: 'Tea', quantity: 1, unit: 'boxes' }])
    const [tea] = await store.listProducts()
    await store.updateProduct(tea.id, { pack: { unit: 'boxes', amount: 50, contentsUnit: 'bags' } })
    // Reload so the screen reads the updated product.
    cleanup()
    render(<ScreenWithAdd store={store} />)

    const batch = await openBatch(user, 'Tea, 1 box (50 bags)')
    await user.click(within(batch).getByRole('button', { name: 'Used some' }))
    expect(within(batch).getByLabelText('Unit used')).toHaveValue('bags')
    await user.type(within(batch).getByLabelText('Amount used'), '1')
    await user.click(within(batch).getByRole('button', { name: 'Save' }))

    expect(
      await screen.findByRole('listitem', { name: 'Tea, 0.98 boxes (49 bags)' }),
    ).toBeInTheDocument()
    expect((await store.listBatches())[0].quantity).toBe(0.98)
  })

  it('removes the batch when "Used some" uses all of it', async () => {
    const { store, user } = await setup([milk])
    const batch = await openBatch(user, 'Milk, 1 L')
    await user.click(within(batch).getByRole('button', { name: 'Used some' }))
    await user.type(within(batch).getByLabelText('Amount used (L)'), '1')
    await user.click(within(batch).getByRole('button', { name: 'Save' }))

    expect(await screen.findByText(/Your pantry is empty/)).toBeInTheDocument()
    expect(await store.listBatches()).toHaveLength(0)
  })

  it('spills "Used some" into the next batch when one runs out', async () => {
    const { store, user } = await setup([
      { ...rice, quantity: 1, expiryDate: '2030-01-01' },
      { ...rice, quantity: 500, unit: 'g', expiryDate: '2031-01-01' },
    ])
    const batch = await openBatch(user, 'Rice, 1 kg')
    await user.click(within(batch).getByRole('button', { name: 'Used some' }))
    await user.type(within(batch).getByLabelText('Amount used (kg)'), '1.2')
    await user.click(within(batch).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('listitem', { name: 'Rice, 300 g' })).toBeInTheDocument()
    expect(screen.queryByRole('listitem', { name: 'Rice, 1 kg' })).not.toBeInTheDocument()
    expect((await store.listBatches()).map((b) => b.quantity)).toEqual([300])
  })

  describe('when "Used some" is more than there is', () => {
    const yogurt: ItemInput = { ...milk, name: 'Yogurt', quantity: 32, unit: 'oz' }

    async function enter(user: ReturnType<typeof userEvent.setup>, label: string, amount: string) {
      const batch = await openBatch(user, label)
      await user.click(within(batch).getByRole('button', { name: 'Used some' }))
      await user.type(within(batch).getByLabelText(/^Amount used/), amount)
      await user.click(within(batch).getByRole('button', { name: 'Save' }))
      return batch
    }

    it('says how much there is and lets the amount be corrected', async () => {
      const { store, user } = await setup([yogurt])
      const batch = await enter(user, 'Yogurt, 32 oz', '50')

      expect(within(batch).getByRole('alert')).toHaveTextContent('You only have 32 oz.')
      expect((await store.listBatches())[0].quantity).toBe(32)

      await user.click(within(batch).getByRole('button', { name: 'Change amount' }))
      expect(within(batch).queryByRole('alert')).not.toBeInTheDocument()
      const input = within(batch).getByLabelText('Amount used (oz)')
      expect(input).toHaveValue(50)
      await user.clear(input)
      await user.type(input, '5')
      await user.click(within(batch).getByRole('button', { name: 'Save' }))
      expect(await screen.findByRole('listitem', { name: 'Yogurt, 27 oz' })).toBeInTheDocument()
    })

    it('uses it all when asked to', async () => {
      const { store, user } = await setup([yogurt])
      const batch = await enter(user, 'Yogurt, 32 oz', '50')
      await user.click(within(batch).getByRole('button', { name: 'Yes' }))

      expect(await screen.findByText(/Your pantry is empty/)).toBeInTheDocument()
      expect(await store.listBatches()).toHaveLength(0)
    })

    it('keeps the stock when the amount is changed and then cancelled', async () => {
      const { store, user } = await setup([yogurt])
      const batch = await enter(user, 'Yogurt, 32 oz', '50')
      await user.click(within(batch).getByRole('button', { name: 'Change amount' }))
      await user.click(within(batch).getByRole('button', { name: 'Cancel' }))
      await user.click(within(batch).getByRole('button', { name: 'Used some' }))

      expect(within(batch).queryByRole('alert')).not.toBeInTheDocument()
      expect((await store.listBatches())[0].quantity).toBe(32)
    })

    it('counts every batch, including ones the location filter hides', async () => {
      const { store, user } = await setup([
        { ...rice, quantity: 1 },
        { ...rice, quantity: 500, unit: 'g', location: 'freezer' },
      ])
      await screen.findByRole('heading', { name: 'Rice' })
      await user.click(screen.getByRole('button', { name: /^Pantry/ }))
      const batch = await enter(user, 'Rice, 1 kg', '1.6')
      expect(within(batch).getByRole('alert')).toHaveTextContent('You only have 1.5 kg.')

      await user.click(within(batch).getByRole('button', { name: 'Change amount' }))
      const input = within(batch).getByLabelText('Amount used (kg)')
      await user.clear(input)
      await user.type(input, '1.2')
      await user.click(within(batch).getByRole('button', { name: 'Save' }))
      await screen.findByText('No items match.')
      expect((await store.listBatches()).map((b) => b.quantity)).toEqual([300])
    })

    it('says when batches in other units are not counted', async () => {
      const { store, user } = await setup([
        { ...rice, quantity: 1 },
        { ...rice, quantity: 3, unit: 'cans' },
      ])
      const batch = await enter(user, 'Rice, 1 kg', '2')
      expect(within(batch).getByRole('alert')).toHaveTextContent(
        'You only have 1 kg, not counting batches in other units.',
      )
      await user.click(within(batch).getByRole('button', { name: 'Yes' }))
      expect(await screen.findByRole('listitem', { name: 'Rice, 3 cans' })).toBeInTheDocument()
      expect(await store.listBatches()).toHaveLength(1)
    })

    it('accepts exactly the amount shown when it was rounded', async () => {
      // A third of a box of 3 is stored as 0.333, which is 0.999 bags.
      const { store, user } = await setup([
        { ...rice, name: 'Tea', quantity: 0.333, unit: 'boxes' },
      ])
      const [tea] = await store.listProducts()
      await store.updateProduct(tea.id, {
        pack: { unit: 'boxes', amount: 3, contentsUnit: 'bags' },
      })
      cleanup()
      render(<ScreenWithAdd store={store} />)
      await enter(user, 'Tea, 0.333 boxes (0.999 bags)', '1')

      expect(await screen.findByText(/Your pantry is empty/)).toBeInTheDocument()
    })
  })

  it('shows the error and keeps the stock when "Used some" fails', async () => {
    const { store, user } = await setup([rice])
    vi.spyOn(store, 'useSome').mockRejectedValueOnce(new Error('Network down'))
    const batch = await openBatch(user, 'Rice, 2 kg')
    await user.click(within(batch).getByRole('button', { name: 'Used some' }))
    await user.type(within(batch).getByLabelText('Amount used (kg)'), '0.5')
    await user.click(within(batch).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    expect(screen.getByRole('listitem', { name: 'Rice, 2 kg' })).toBeInTheDocument()
    expect((await store.listBatches())[0].quantity).toBe(2)
  })

  it.each([
    ['Used it up', ['Used it up']],
    ['Delete', ['Delete', 'Yes, delete']],
  ])('announces a failed "%s" over the list until it is dismissed', async (_, taps) => {
    const { store, user } = await setup([rice])
    vi.spyOn(store, 'removeBatch').mockRejectedValueOnce(new Error('Network down'))
    const batch = await openBatch(user, 'Rice, 2 kg')
    for (const name of taps) await user.click(within(batch).getByRole('button', { name }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Network down')
    // Structure only: index.css isn't loaded here, so where .toast sits needs a check in a browser.
    expect(alert.parentElement).toHaveClass('toast')
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(await names(store)).toEqual(['Rice'])
  })

  it('dismisses the error when the reload after a failed change fails too', async () => {
    const { store, user } = await setup([rice])
    const batch = await openBatch(user, 'Rice, 2 kg')
    vi.spyOn(store, 'removeBatch').mockRejectedValue(new Error('Network down'))
    vi.spyOn(store, 'listBatches').mockRejectedValue(new Error('Could not load'))
    await user.click(within(batch).getByRole('button', { name: 'Used it up' }))

    expect(await screen.findByText('Network down')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('announces the same error again when the next try fails too', async () => {
    const { store, user } = await setup([rice])
    vi.spyOn(store, 'removeBatch').mockRejectedValue(new Error('Network down'))
    const batch = await openBatch(user, 'Rice, 2 kg')
    await user.click(within(batch).getByRole('button', { name: 'Used it up' }))
    const first = await screen.findByRole('alert')

    await user.click(within(batch).getByRole('button', { name: 'Used it up' }))
    await vi.waitFor(() => expect(screen.getByRole('alert')).not.toBe(first))
    expect(screen.getByRole('alert')).toHaveTextContent('Network down')
  })

  it('removes the batch with "Used it up"', async () => {
    const { store, user } = await setup([rice, milk])
    const batch = await openBatch(user, 'Milk, 1 L')
    await user.click(within(batch).getByRole('button', { name: 'Used it up' }))

    expect(await screen.findByRole('heading', { name: 'Rice' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Milk' })).not.toBeInTheDocument()
    expect(await names(store)).toEqual(['Rice'])
  })

  it('puts a used up batch back with Undo', async () => {
    const { store, user } = await setup([rice, milk])
    const before = await store.listBatches()
    const batch = await openBatch(user, 'Milk, 1 L')
    await user.click(within(batch).getByRole('button', { name: 'Used it up' }))
    expect(await screen.findByText('Removed Milk.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('heading', { name: 'Milk' })).toBeInTheDocument()
    expect(screen.queryByText('Removed Milk.')).not.toBeInTheDocument()
    // Same amount, unit, location, expiry date and identity; no copy of the product left over.
    expect(await store.listBatches()).toEqual(expect.arrayContaining(before))
    expect(await store.listBatches()).toHaveLength(2)
  })

  it('offers no Undo when "Used it up" fails', async () => {
    const { store, user } = await setup([rice])
    vi.spyOn(store, 'removeBatch').mockRejectedValueOnce(new Error('Network down'))
    const batch = await openBatch(user, 'Rice, 2 kg')
    await user.click(within(batch).getByRole('button', { name: 'Used it up' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })

  it('edits an item', async () => {
    const { store, user } = await setup([milk])
    const batch = await openBatch(user, 'Milk, 1 L')
    await user.click(within(batch).getByRole('button', { name: 'Edit' }))

    const form = screen.getByRole('form', { name: 'Edit Milk' })
    expect(within(form).queryByText(/Adds a batch/)).not.toBeInTheDocument()
    await user.clear(within(form).getByLabelText('Name'))
    await user.type(within(form).getByLabelText('Name'), 'Oat milk')
    await user.click(within(form).getByRole('radio', { name: 'Pantry' }))
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('heading', { name: 'Oat milk' })).toBeInTheDocument()
    expect(await names(store)).toEqual(['Oat milk'])
    expect((await store.listBatches())[0].location).toBe('pantry')
    expect((await store.listProducts()).map((p) => p.name)).toEqual(['Oat milk'])
  })

  describe('changing the name in the edit form', () => {
    async function editName(
      user: ReturnType<typeof userEvent.setup>,
      label: string,
      newName: string,
    ) {
      const batch = await openBatch(user, label)
      await user.click(within(batch).getByRole('button', { name: /^Edit/ }))
      const form = within(screen.getByRole('form', { name: /^Edit/ }))
      expect(form.queryByText(/Saving renames/)).not.toBeInTheDocument()
      await user.clear(form.getByLabelText('Name'))
      await user.type(form.getByLabelText('Name'), newName)
      return form
    }

    it('renames the item, keeping its barcode, brand and every batch', async () => {
      const { store, user } = await setup([
        { ...milk, name: 'Carots' },
        { ...milk, name: 'Carots', quantity: 3 },
      ])
      const [before] = await store.listProducts()
      await store.updateProduct(before.id, { barcode: '96385074', brand: 'Farm' })
      cleanup()
      render(<ScreenWithAdd store={store} />)

      const form = await editName(user, 'Carots, 1 L', 'Carrots')
      expect(form.getByText('Saving renames “Carots” to “Carrots” everywhere.')).toBeInTheDocument()
      await user.click(form.getByRole('button', { name: 'Save changes' }))

      expect(await screen.findByRole('heading', { name: 'Carrots' })).toBeInTheDocument()
      expect(await store.listProducts()).toEqual([
        { ...before, name: 'Carrots', barcode: '96385074', brand: 'Farm' },
      ])
      expect(await names(store)).toEqual(['Carrots', 'Carrots'])
    })

    it('saves a change of capitals only', async () => {
      const { store, user } = await setup([{ ...rice, name: 'Spinach' }])
      const form = await editName(user, 'Spinach, 2 kg', 'SPINACH')
      expect(
        form.getByText('Saving renames “Spinach” to “SPINACH” everywhere.'),
      ).toBeInTheDocument()
      await user.click(form.getByRole('button', { name: 'Save changes' }))
      expect(await screen.findByRole('heading', { name: 'SPINACH' })).toBeInTheDocument()
      expect((await store.listProducts()).map((p) => p.name)).toEqual(['SPINACH'])
    })

    it("moves the stock when it's another item's name", async () => {
      const { store, user } = await setup([rice, milk])
      const form = await editName(user, 'Rice, 2 kg', 'milk')
      expect(form.queryByText(/Adds a batch/)).not.toBeInTheDocument()
      expect(form.queryByText(/Saving renames/)).not.toBeInTheDocument()
      await user.click(form.getByRole('button', { name: 'Save changes' }))
      await screen.findAllByText('2 batches')
      expect(await names(store)).toEqual(['Milk', 'Milk'])
      expect((await store.listProducts()).map((p) => p.name)).toEqual(['Rice', 'Milk'])
    })

    it('gives the household its own item when the product is shared', async () => {
      const { store, user } = await setup([rice])
      const listAll = store.listProducts.bind(store)
      store.listProducts = async () =>
        (await listAll()).map((p) => (p.name === 'Rice' ? { ...p, householdId: null } : p))
      cleanup()
      render(<ScreenWithAdd store={store} />)

      const form = await editName(user, 'Rice, 2 kg', 'Brown rice')
      expect(form.queryByText(/Saving renames/)).not.toBeInTheDocument()
      await user.click(form.getByRole('button', { name: 'Save changes' }))
      expect(await screen.findByRole('heading', { name: 'Brown rice' })).toBeInTheDocument()
      expect((await store.listProducts()).map((p) => p.name)).toEqual(['Rice', 'Brown rice'])
    })

    it('edits the right item when two share a name', async () => {
      const { store, user } = await setup([milk])
      const other = await store.addProduct({ name: 'Milk', category: 'beverages', brand: 'Oaty' })
      const [batch] = await store.listBatches()
      await store.updateBatch(batch.id, { productId: other.id })
      cleanup()
      render(<ScreenWithAdd store={store} />)

      const form = await editName(user, 'Milk, 1 L', 'Milk')
      expect(form.getByLabelText('Category')).toHaveValue('beverages')
      await user.click(form.getByRole('button', { name: 'Save changes' }))
      await screen.findByRole('heading', { name: 'Milk' })
      expect((await store.listBatches())[0].productId).toBe(other.id)
    })
  })

  it('adds an item once when Add item is tapped twice during a slow save', async () => {
    const { store, user } = await setup([milk])
    const { release } = holdNextCall(store, 'addBatch')
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = within(screen.getByRole('form', { name: 'Add item' }))
    await user.type(form.getByLabelText('Name'), 'Milk')
    await user.dblClick(form.getByRole('button', { name: 'Add item' }))

    const saving = form.getByRole('button', { name: 'Saving…' })
    expect(saving).toBeDisabled()
    expect(form.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await user.click(saving)
    // Return in a field sends the form too.
    await user.type(form.getByLabelText('Name'), '{Enter}')

    release()
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await names(store)).toEqual(['Milk', 'Milk'])
  })

  it('saves an edit once, and can try again with what was typed when it fails', async () => {
    const { store, user } = await setup([milk])
    const { calls, fail } = holdNextCall(store, 'updateBatch')
    const batch = await openBatch(user, 'Milk, 1 L')
    await user.click(within(batch).getByRole('button', { name: 'Edit' }))
    const form = within(screen.getByRole('form', { name: 'Edit Milk' }))
    await user.clear(form.getByLabelText('Quantity'))
    await user.type(form.getByLabelText('Quantity'), '3')
    await user.dblClick(form.getByRole('button', { name: 'Save changes' }))
    expect(form.getByRole('button', { name: 'Saving…' })).toBeDisabled()

    fail(new Error('Network down'))
    const save = await form.findByRole('button', { name: 'Save changes' })
    expect(calls).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toHaveTextContent('Network down')
    // Pinned with the buttons, so it's in view however far the sheet is scrolled.
    expect(screen.getByRole('alert').parentElement).toBe(save.parentElement)
    expect(form.getByLabelText('Quantity')).toHaveValue(3)

    await user.click(save)
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await store.listBatches())[0].quantity).toBe(3)
  })

  it('shows a failed add beside the buttons, but not an older error from the list', async () => {
    const { store, user } = await setup([milk])
    store.useSome = () => Promise.reject(new Error('Offline'))
    store.addBatch = () => Promise.reject(new Error('Network down'))
    const batch = await openBatch(user, 'Milk, 1 L')
    await user.click(within(batch).getByRole('button', { name: 'Used some' }))
    await user.type(within(batch).getByLabelText('Amount used (L)'), '0.5')
    await user.click(within(batch).getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')

    await user.click(screen.getByRole('button', { name: 'Open add form' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    const form = within(screen.getByRole('form', { name: 'Add item' }))
    await user.type(form.getByLabelText('Name'), 'Milk')
    await user.click(form.getByRole('button', { name: 'Add item' }))
    const alert = await form.findByRole('alert')
    expect(alert).toHaveTextContent('Network down')
    expect(alert.parentElement).toBe(form.getByRole('button', { name: 'Add item' }).parentElement)
  })

  it('deletes an item after confirming', async () => {
    const { store, user } = await setup([milk])
    const batch = await openBatch(user, 'Milk, 1 L')
    await user.click(within(batch).getByRole('button', { name: 'Delete' }))
    await user.click(within(batch).getByRole('button', { name: 'Yes, delete' }))

    expect(await screen.findByText(/Your pantry is empty/)).toBeInTheDocument()
    expect(await store.listBatches()).toHaveLength(0)
  })

  describe('suggested location', () => {
    async function openForm(seed: ItemInput[] = []) {
      const { store, user } = await setup(seed)
      const open = async () => {
        await user.click(await screen.findByRole('button', { name: 'Open add form' }))
        const form = within(screen.getByRole('form', { name: 'Add item' }))
        return {
          form,
          name: form.getByLabelText('Name'),
          category: form.getByLabelText('Category'),
          place: (name: string) => form.getByRole('radio', { name }),
        }
      }
      return { store, user, open, ...(await open()) }
    }

    it('is the usual place for the category, guessed or picked', async () => {
      const { user, name, category, place } = await openForm()
      expect(place('Pantry')).toBeChecked()
      await user.type(name, 'Yogurt')
      expect(place('Fridge')).toBeChecked()
      await user.selectOptions(category, 'frozen')
      expect(place('Freezer')).toBeChecked()
      await user.selectOptions(category, 'canned')
      expect(place('Pantry')).toBeChecked()
    })

    it('is where a known item was last kept, whatever its category', async () => {
      const { user, name, category, place } = await openForm([{ ...milk, location: 'freezer' }])
      await user.type(name, 'milk')
      expect(place('Freezer')).toBeChecked()
      await user.selectOptions(category, 'beverages')
      expect(place('Freezer')).toBeChecked()
    })

    it('remembers the place after the item is used up', async () => {
      const { store, user, form, name, place, open } = await openForm()
      await user.type(name, 'Bread')
      await user.click(place('Freezer'))
      await user.click(form.getByRole('button', { name: 'Add item' }))
      await screen.findByRole('heading', { name: 'Bread' })
      const [batch] = await store.listBatches()
      await store.useSome(batch.id, 1)
      expect(await store.listBatches()).toHaveLength(0)

      const again = await open()
      await user.type(again.name, 'Bread')
      expect(again.place('Freezer')).toBeChecked()
    })

    it('never replaces a picked place, even one that was already selected', async () => {
      const { user, name, category, place } = await openForm()
      await user.click(place('Pantry'))
      await user.type(name, 'Yogurt')
      expect(place('Pantry')).toBeChecked()
      await user.selectOptions(category, 'frozen')
      expect(place('Pantry')).toBeChecked()
    })

    it('leaves the place of an item being edited alone', async () => {
      const { user } = await setup([{ ...milk, location: 'pantry' }])
      await user.click(await screen.findByRole('button', { name: 'Milk' }))
      await user.click(screen.getByRole('button', { name: /^Edit/ }))
      const form = within(screen.getByRole('form', { name: 'Edit Milk' }))
      await user.selectOptions(form.getByLabelText('Category'), 'frozen')
      expect(form.getByRole('radio', { name: 'Pantry' })).toBeChecked()
    })
  })

  it('rejects an empty name', async () => {
    const { user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const form = screen.getByRole('form', { name: 'Add item' })
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Enter a name.')
  })
})

describe('InventoryScreen add sheet', () => {
  it('opens the add form in a sheet over the list that only its buttons close', async () => {
    const { user } = await setup([rice])
    await user.click(await screen.findByRole('button', { name: 'Open add form' }))
    const sheet = screen.getByRole('dialog', { name: 'Add item' })
    expect(within(sheet).getByRole('radio', { name: 'Pantry' })).toBeChecked()
    expect(screen.getByRole('heading', { name: 'Rice' })).toBeInTheDocument()

    // A stray Escape or tap outside keeps what was typed.
    await user.type(within(sheet).getByLabelText('Name'), 'Tea')
    await user.keyboard('{Escape}')
    await user.click(document.querySelector('.sheet-backdrop')!)
    expect(within(sheet).getByLabelText('Name')).toHaveValue('Tea')

    await user.click(within(sheet).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: 'Add item' })).not.toBeInTheDocument()
  })
})

describe('InventoryScreen after adding an item', () => {
  /** Adds an item named like something the category guess knows, in its usual place. */
  async function add(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByRole('button', { name: 'Open add form' }))
    const form = within(screen.getByRole('form', { name: 'Add item' }))
    await user.type(form.getByLabelText('Name'), name)
    await user.click(form.getByRole('button', { name: 'Add item' }))
  }

  it('says what was added, in a live region that was there before', async () => {
    const { user } = await setup([rice])
    await screen.findByRole('heading', { name: 'Rice' })
    await user.click(screen.getByRole('button', { name: 'Open add form' }))
    const region = document.querySelector('[aria-live="polite"]')
    expect(region).toBeEmptyDOMElement()
    const form = within(screen.getByRole('form', { name: 'Add item' }))
    // The saved item's own spelling is used.
    await user.type(form.getByLabelText('Name'), 'rice')
    await user.click(form.getByRole('button', { name: 'Add item' }))
    expect(await screen.findByText('Added Rice.')).toBeInTheDocument()
    expect(region).toHaveTextContent('Added Rice.')
  })

  it('clears a search that would hide the item, and scrolls to it', async () => {
    const scrolled: string[] = []
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this.id)
    }
    try {
      const { store, user } = await setup([rice, milk])
      await user.type(await screen.findByLabelText('Search items'), 'ric')
      await add(user, 'Chicken breast')
      expect(await screen.findByRole('heading', { name: 'Chicken breast' })).toBeInTheDocument()
      expect(screen.getByLabelText('Search items')).toHaveValue('')
      const product = (await store.listProducts()).find((p) => p.name === 'Chicken breast')!
      expect(scrolled).toEqual([`row-${product.id}`])
      expect(document.getElementById(`row-${product.id}`)).toHaveClass('just-added')
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView
    }
  })

  it('keeps a search and filters that show the item', async () => {
    const { user } = await setup([rice, milk])
    await user.type(await screen.findByLabelText('Search items'), 'chick')
    await user.click(screen.getByRole('button', { name: /^Fridge/ }))
    await add(user, 'Chicken breast')
    expect(await screen.findByRole('heading', { name: 'Chicken breast' })).toBeInTheDocument()
    expect(screen.getByLabelText('Search items')).toHaveValue('chick')
    expect(screen.getByRole('button', { name: /^Fridge/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('takes off a location or category filter that would hide the item', async () => {
    const { user } = await setup([rice, milk, { ...rice, name: 'Soap', category: 'other' }])
    await user.click(await screen.findByRole('button', { name: /^Pantry/ }))
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await user.click(screen.getByRole('button', { name: 'Other' }))
    await user.click(screen.getByRole('button', { name: 'Done' }))
    await add(user, 'Chicken breast')
    expect(await screen.findByRole('heading', { name: 'Chicken breast' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Filter' })).toBeInTheDocument()
  })

  it('says nothing was added, and keeps the search, when saving fails', async () => {
    const { store, user } = await setup([rice])
    await user.type(await screen.findByLabelText('Search items'), 'ric')
    vi.spyOn(store, 'addBatch').mockRejectedValueOnce(new Error('Network down'))
    await add(user, 'Chicken breast')
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    expect(screen.queryByText(/^Added/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Search items')).toHaveValue('ric')
  })
})

describe('InventoryScreen pantry view', () => {
  const cheese: ItemInput = {
    ...milk,
    name: 'Cheddar',
    location: 'freezer',
    expiryDate: '2030-02-01',
  }
  const peas: ItemInput = { ...milk, name: 'Peas', category: 'frozen', location: 'freezer' }

  it('puts the soonest expiry first across categories, starting with expired items', async () => {
    await setup([
      { ...rice, name: 'Garlic', category: 'produce', expiryDate: daysFromNow(20) },
      { ...rice, expiryDate: null },
      { ...milk, name: 'Yogurt', expiryDate: daysFromNow(-2) },
      { ...milk, expiryDate: daysFromNow(30) },
    ])
    const list = await screen.findByRole('region', { name: 'Soonest expiry' })
    expect(list).toHaveTextContent('Soonest expiry · 4')
    const rows = within(list).getAllByRole('heading', { level: 4 })
    expect(rows.map((row) => row.textContent)).toEqual(['Yogurt', 'Garlic', 'Milk', 'Rice'])
  })

  it('shows one compact row per product, sectioned by category when sorted by name', async () => {
    const { user } = await setup([rice, milk, cheese])
    const sheet = await openFilters(user)
    await user.click(sheet.getByRole('radio', { name: 'Name' }))
    await user.click(sheet.getByRole('button', { name: 'Done' }))
    expect(await screen.findByRole('region', { name: 'Dairy' })).toHaveTextContent('Dairy · 2')
    expect(screen.getByRole('region', { name: 'Dry goods' })).toHaveTextContent('Dry goods · 1')
    // Compact rows hide the batch actions until opened.
    expect(screen.queryByRole('button', { name: 'Used some' })).not.toBeInTheDocument()
  })

  it('opens one row at a time', async () => {
    const { user } = await setup([rice, milk])
    await user.click(await screen.findByRole('button', { name: 'Rice' }))
    expect(screen.getByRole('listitem', { name: 'Rice, 2 kg' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Milk' }))
    expect(screen.queryByRole('listitem', { name: 'Rice, 2 kg' })).not.toBeInTheDocument()
    expect(screen.getByRole('listitem', { name: 'Milk, 1 L' })).toBeInTheDocument()
  })

  const openFilters = async (user: Awaited<ReturnType<typeof setup>>['user']) => {
    await user.click(await screen.findByRole('button', { name: /^Filter/ }))
    return within(screen.getByRole('dialog', { name: 'Filter and sort' }))
  }

  it('counts products on the location tabs and lists categories for that location', async () => {
    const { user } = await setup([rice, milk, cheese, peas])
    expect(await screen.findByRole('button', { name: 'All 4' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Freezer 2' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Freezer/ }))
    let sheet = await openFilters(user)
    const pills = within(sheet.getByRole('group', { name: 'Category' }))
    expect(pills.getByRole('button', { name: 'Dairy' })).toBeInTheDocument()
    expect(pills.getByRole('button', { name: 'Frozen' })).toBeInTheDocument()
    expect(pills.queryByRole('button', { name: 'Dry goods' })).not.toBeInTheDocument()
    await user.click(sheet.getByRole('button', { name: 'Done' }))
    // The pantry holds one category, so there is nothing to narrow.
    await user.click(screen.getByRole('button', { name: /^Pantry/ }))
    sheet = await openFilters(user)
    expect(sheet.queryByRole('group', { name: 'Category' })).not.toBeInTheDocument()
    expect(sheet.getByRole('group', { name: 'Sort by' })).toBeInTheDocument()
  })

  it('narrows to one category straight away and says so on the Filter button', async () => {
    const { user } = await setup([rice, milk, cheese])
    let sheet = await openFilters(user)
    expect(sheet.queryByRole('button', { name: 'Clear filter' })).not.toBeInTheDocument()
    await user.click(sheet.getByRole('button', { name: 'Dairy' }))
    expect(screen.queryByRole('heading', { name: 'Rice' })).not.toBeInTheDocument()
    await user.click(sheet.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Filter, 1 on: Dairy' })).toHaveFocus()

    sheet = await openFilters(user)
    await user.click(sheet.getByRole('button', { name: 'Clear filter' }))
    expect(screen.getByRole('heading', { name: 'Rice' })).toBeInTheDocument()
    // The button that was tapped is gone, so focus stays in the sheet.
    expect(sheet.getByRole('heading', { name: 'Filter and sort' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Filter' })).toBeInTheDocument()
  })

  it('still shows a category that is on when it is the only one in the location', async () => {
    const { user } = await setup([rice, milk])
    let sheet = await openFilters(user)
    await user.click(sheet.getByRole('button', { name: 'Dairy' }))
    await user.click(sheet.getByRole('button', { name: 'Done' }))
    await user.click(screen.getByRole('button', { name: /^Fridge/ }))
    sheet = await openFilters(user)
    expect(sheet.getByRole('button', { name: 'Dairy' })).toHaveAttribute('aria-pressed', 'true')
    expect(sheet.getByRole('button', { name: 'Clear filter' })).toBeInTheDocument()
  })

  it('offers to clear the filters when nothing matches', async () => {
    const { user } = await setup([rice, milk, cheese])
    const sheet = await openFilters(user)
    await user.click(sheet.getByRole('button', { name: 'Dairy' }))
    await user.click(sheet.getByRole('button', { name: 'Done' }))
    await user.type(screen.getByLabelText('Search items'), 'zzz')
    expect(screen.getByText('No items match.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByRole('heading', { name: 'Rice' })).toBeInTheDocument()
    expect(screen.getByLabelText('Search items')).toHaveValue('')
  })

  it('sorts by name and remembers the filters on this device', async () => {
    const { user } = await setup([rice, milk, cheese])
    await user.click(await screen.findByRole('button', { name: /^Freezer/ }))
    let sheet = await openFilters(user)
    await user.click(sheet.getByRole('radio', { name: 'Name' }))
    expect(JSON.parse(window.localStorage.getItem('pantry.inventoryFilters')!)).toEqual({
      location: 'freezer',
      category: 'all',
      sort: 'name',
    })
    cleanup()
    render(<ScreenWithAdd store={new LocalInventoryStore(window.localStorage, 'test')} />)
    expect(await screen.findByRole('button', { name: /^Freezer/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Location and sort don't count as filters on the button.
    expect(screen.getByRole('button', { name: 'Filter' })).toBeInTheDocument()
    sheet = await openFilters(user)
    expect(sheet.getByRole('radio', { name: 'Name' })).toBeChecked()
  })

  it('shows a combined total for batches in convertible units', async () => {
    await setup([
      { ...rice, name: 'Flour', unit: 'lb', quantity: 1 },
      { ...rice, name: 'Flour', unit: 'oz', quantity: 8 },
    ])
    expect(await screen.findByText('1.5 lb')).toBeInTheDocument()
  })

  function daysFromNow(days: number) {
    const d = new Date()
    d.setDate(d.getDate() + days)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  it('sums up urgent items in a closed Use soon strip that opens to list them', async () => {
    const { user } = await setup([
      { ...milk, expiryDate: daysFromNow(1) },
      { ...peas, expiryDate: daysFromNow(-2) },
      rice,
    ])
    const strip = await screen.findByRole('region', { name: 'Use soon' })
    const toggle = within(strip).getByRole('button', { name: 'Use soon · 1 expired, 1 expiring' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(strip).queryAllByRole('listitem')).toHaveLength(0)

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const entries = within(strip).getAllByRole('listitem')
    expect(entries[0]).toHaveTextContent('Peas')
    expect(entries[0]).toHaveTextContent('Expired 2 days ago')
    expect(entries[1]).toHaveTextContent('Milk')
    expect(within(strip).queryByText('Rice')).not.toBeInTheDocument()

    await user.click(toggle)
    expect(within(strip).queryAllByRole('listitem')).toHaveLength(0)
  })

  it('remembers whether the Use soon strip was left open', async () => {
    const { store, user } = await setup([{ ...milk, expiryDate: daysFromNow(1) }])
    const toggle = () => screen.findByRole('button', { name: /^Use soon/ })
    const reopenScreen = () => {
      cleanup()
      render(<ScreenWithAdd store={store} />)
    }
    await user.click(await toggle())
    reopenScreen()
    expect(await toggle()).toHaveAttribute('aria-expanded', 'true')

    await user.click(await toggle())
    reopenScreen()
    expect(await toggle()).toHaveAttribute('aria-expanded', 'false')
  })

  it('shows where each item lives and badges only urgent expiry dates', async () => {
    await setup([{ ...milk, expiryDate: daysFromNow(1) }, rice])
    const row = (name: string) => screen.getByRole('heading', { name }).closest('li')!
    await screen.findByRole('heading', { name: 'Milk' })
    expect(row('Milk').querySelector('.tile-fridge')).not.toBeNull()
    expect(within(row('Milk')).getByText('Tomorrow')).toHaveClass('badge', 'expiry-soon')
    expect(row('Rice').querySelector('.tile-pantry')).not.toBeNull()
    expect(row('Rice').querySelector('.badge')).toBeNull()
  })

  it('opens the product in the list when a Use soon entry is tapped', async () => {
    const { user } = await setup([{ ...milk, expiryDate: daysFromNow(1) }, cheese])
    await user.click(await screen.findByRole('button', { name: /^Pantry/ }))
    await user.click(screen.getByRole('button', { name: /^Use soon/ }))
    await user.click(screen.getByRole('button', { name: /^Milk/ }))
    expect(screen.getByRole('listitem', { name: 'Milk, 1 L' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('hides the Use soon strip when nothing is urgent', async () => {
    await setup([rice])
    await screen.findByRole('heading', { name: 'Rice' })
    expect(screen.queryByRole('region', { name: 'Use soon' })).not.toBeInTheDocument()
  })

  it('shows everything when the saved category has no stock in this location', async () => {
    window.localStorage.clear()
    window.localStorage.setItem(
      'pantry.inventoryFilters',
      JSON.stringify({ location: 'pantry', category: 'dairy', sort: 'expiry' }),
    )
    const store = new LocalInventoryStore(window.localStorage, 'test')
    const product = await store.addProduct({ name: 'Rice', category: 'dry_goods', brand: null })
    await store.addBatch({
      productId: product.id,
      quantity: 1,
      unit: 'kg',
      location: 'pantry',
      expiryDate: null,
    })
    render(<ScreenWithAdd store={store} />)
    expect(await screen.findByRole('heading', { name: 'Rice' })).toBeInTheDocument()
  })
})
