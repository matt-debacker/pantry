import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { defaultExpiryDate } from '@shelftotable/core/inventory/dates'
import { ScreenWithAdd } from './ScreenWithAdd'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'

// The real scanner needs a camera; this one "scans" whatever code the test types.
vi.mock('../../src/barcode/ScannerScreen', () => ({
  ScannerScreen: ({ onDetected }: { onDetected: (code: string) => void }) => (
    <button type="button" onClick={() => onDetected((window as { nextCode?: string }).nextCode!)}>
      Fake scan
    </button>
  ),
}))

function offRespond(body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
  )
}

async function scan(user: ReturnType<typeof userEvent.setup>, code: string) {
  ;(window as { nextCode?: string }).nextCode = code
  await user.click(screen.getByRole('button', { name: 'Open scanner' }))
  await user.click(screen.getByRole('button', { name: 'Fake scan' }))
  return screen.findByRole('form', { name: 'Add item' })
}

async function setup() {
  window.localStorage.clear()
  const store = new LocalInventoryStore(window.localStorage, 'scan-test')
  render(<ScreenWithAdd store={store} />)
  await screen.findByText(/Your pantry is empty/)
  return { store, user: userEvent.setup() }
}

afterEach(() => vi.unstubAllGlobals())

describe('InventoryScreen scanning', () => {
  it('fills the add form from Open Food Facts and saves the barcode', async () => {
    offRespond({
      status: 1,
      product: {
        product_name: 'Oat milk',
        brands: 'Oatly',
        product_quantity: 1000,
        product_quantity_unit: 'ml',
        categories_tags: ['en:beverages', 'en:plant-based-milks'],
      },
    })
    const { store, user } = await setup()
    const form = await scan(user, '7394376616228')

    expect(within(form).getByText(/Filled in from Open Food Facts/)).toBeInTheDocument()
    expect(within(form).getByText('Oatly, each package is 1 L (33.8 fl oz)')).toBeInTheDocument()
    expect(within(form).getByLabelText('Name')).toHaveValue('Oat milk')
    expect(within(form).getByLabelText('Category')).toHaveValue('dairy')
    expect(within(form).getByRole('radio', { name: 'Fridge' })).toBeChecked()
    // Dairy's usual shelf life is 7 days.
    expect(within(form).getByLabelText('Expiry date')).toHaveValue(defaultExpiryDate(7))
    await user.click(within(form).getByRole('button', { name: 'Add item' }))

    expect(await screen.findByRole('heading', { name: 'Oat milk' })).toBeInTheDocument()
    expect(await store.findByBarcode('7394376616228')).toMatchObject({
      name: 'Oat milk',
      brand: 'Oatly',
      packageSize: 1,
      packageUnit: 'L',
    })
  })

  it('fills and saves what one package holds from the label', async () => {
    offRespond({
      status: 1,
      product: { product_name: 'English breakfast', quantity: '20 tea bags (40 g)' },
    })
    const { store, user } = await setup()
    const form = await scan(user, '5000208075542')

    const pack = within(form).getByRole('group', { name: 'Package contents (optional)' })
    expect(within(pack).getByLabelText('Each')).toHaveValue('boxes')
    expect(within(pack).getByLabelText('holds')).toHaveValue(20)
    expect(within(pack).getByLabelText('of')).toHaveValue('bags')
    expect(within(form).getByLabelText('Unit')).toHaveValue('boxes')
    // Neither the label nor the name settles the category, so nothing is suggested until it's chosen.
    expect(within(form).getByLabelText('Category')).toHaveValue('')
    expect(within(form).getByLabelText('Expiry date')).toHaveValue('')
    await user.selectOptions(within(form).getByLabelText('Category'), 'beverages')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))

    await screen.findByRole('heading', { name: 'English breakfast' })
    expect((await store.findByBarcode('5000208075542'))?.pack).toEqual({
      unit: 'boxes',
      amount: 20,
      contentsUnit: 'bags',
    })
  })

  it('guesses the category from the name when Open Food Facts has none that fits', async () => {
    offRespond({ status: 1, product: { product_name: 'Chicken breast' } })
    const { user } = await setup()
    const form = await scan(user, '5000208075542')
    expect(within(form).getByLabelText('Category')).toHaveValue('meat_fish')
    expect(within(form).getByLabelText('Expiry date')).toHaveValue(defaultExpiryDate(3))
  })

  it("keeps a saved item's category when Open Food Facts files it elsewhere", async () => {
    offRespond({
      status: 1,
      product: { product_name: 'Oat drink', categories_tags: ['en:beverages'] },
    })
    const { store, user } = await setup()
    await store.addProduct({ name: 'Oat drink', category: 'dairy', brand: null })
    cleanup()
    render(<ScreenWithAdd store={store} />)
    const form = await scan(user, '7394376616228')
    expect(within(form).getByLabelText('Category')).toHaveValue('dairy')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    await screen.findByRole('heading', { name: 'Oat drink' })
    expect(await store.findByBarcode('7394376616228')).toMatchObject({ category: 'dairy' })
  })

  it('starts a saved item where it was last kept, even when renamed', async () => {
    const { store, user } = await setup()
    const product = await store.addProduct({
      name: 'Oat drink',
      category: 'dairy',
      brand: null,
      barcode: '7394376616228',
    })
    const batch = await store.addBatch({
      productId: product.id,
      quantity: 1,
      unit: 'L',
      location: 'pantry',
      expiryDate: null,
    })
    await store.removeBatch(batch.id)
    cleanup()
    render(<ScreenWithAdd store={store} />)
    const form = await scan(user, '7394376616228')
    expect(within(form).getByRole('radio', { name: 'Pantry' })).toBeChecked()
    await user.type(within(form).getByLabelText('Name'), ' barista')
    expect(within(form).getByRole('radio', { name: 'Pantry' })).toBeChecked()
  })

  it('keeps the category when Open Food Facts has no name for the code', async () => {
    offRespond({ status: 1, product: { categories_tags: ['en:beverages', 'en:black-teas'] } })
    const { store, user } = await setup()
    const form = await scan(user, '0742676400288')

    expect(within(form).getByText(/knows this barcode but not its name/)).toBeInTheDocument()
    expect(within(form).getByLabelText('Name')).toHaveValue('')
    expect(within(form).getByLabelText('Category')).toHaveValue('beverages')
    await user.type(within(form).getByLabelText('Name'), 'Sage black tea')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))

    await screen.findByRole('heading', { name: 'Sage black tea' })
    expect(await store.findByBarcode('0742676400288')).toMatchObject({ name: 'Sage black tea' })
  })

  it('remembers a code entered by hand and finds it on the next scan', async () => {
    offRespond({ status: 0 })
    const { store, user } = await setup()
    let form = await scan(user, '96385074')
    expect(within(form).getByText(/isn’t known yet/)).toBeInTheDocument()
    await user.type(within(form).getByLabelText('Name'), 'Grandma’s jam')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    await screen.findByRole('heading', { name: 'Grandma’s jam' })

    const fetchCalls = vi.mocked(fetch).mock.calls.length
    form = await scan(user, '96385074')
    expect(within(form).getByText('Found in your saved items.')).toBeInTheDocument()
    expect(within(form).getByLabelText('Name')).toHaveValue('Grandma’s jam')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    expect(await screen.findByText(/2 batches/)).toBeInTheDocument()

    expect(vi.mocked(fetch).mock.calls.length).toBe(fetchCalls)
    expect(await store.listProducts()).toHaveLength(1)
  })

  it('defaults a scanned saved item to the unit of its newest batch', async () => {
    offRespond({ status: 0 })
    const { user } = await setup()
    let form = await scan(user, '96385074')
    await user.type(within(form).getByLabelText('Name'), 'Grandma’s jam')
    await user.selectOptions(within(form).getByLabelText('Unit'), 'jars')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    await screen.findByRole('heading', { name: 'Grandma’s jam' })

    form = await scan(user, '96385074')
    expect(within(form).getByLabelText('Unit')).toHaveValue('jars')
    // Fixing the scanned name keeps the unit the scan chose.
    await user.type(within(form).getByLabelText('Name'), ' (plum)')
    expect(within(form).getByLabelText('Unit')).toHaveValue('jars')
  })

  it('renames a saved item when its scanned name is edited', async () => {
    offRespond({ status: 0 })
    const { store, user } = await setup()
    let form = await scan(user, '96385074')
    await user.type(within(form).getByLabelText('Name'), 'Jam')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    await screen.findByRole('heading', { name: 'Jam' })

    form = await scan(user, '96385074')
    await user.clear(within(form).getByLabelText('Name'))
    await user.type(within(form).getByLabelText('Name'), 'Strawberry jam')
    expect(
      within(form).getByText('Saving renames “Jam” to “Strawberry jam” everywhere.'),
    ).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Add item' }))

    expect(await screen.findByRole('heading', { name: /^Strawberry jam/ })).toBeInTheDocument()
    expect(screen.getByText(/2 batches/)).toBeInTheDocument()
    expect((await store.listProducts()).map((p) => [p.name, p.barcode])).toEqual([
      ['Strawberry jam', '96385074'],
    ])
  })

  it('adds to the other item when a scanned name is changed to it', async () => {
    offRespond({ status: 0 })
    const { store, user } = await setup()
    await user.click(screen.getByRole('button', { name: 'Open add form' }))
    let form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'Honey')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    form = await scan(user, '96385074')
    await user.type(within(form).getByLabelText('Name'), 'Jam')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    await screen.findByRole('heading', { name: 'Jam' })

    form = await scan(user, '96385074')
    await user.clear(within(form).getByLabelText('Name'))
    await user.type(within(form).getByLabelText('Name'), 'Honey')
    expect(within(form).queryByText(/Saving renames/)).not.toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Add item' }))

    await screen.findByRole('heading', { name: 'Honey' })
    expect(screen.getByText('2 batches')).toBeInTheDocument()
    expect((await store.listProducts()).map((p) => [p.name, p.barcode])).toEqual([
      ['Honey', null],
      ['Jam', '96385074'],
    ])
  })

  it('attaches a scanned code to an item already added by name', async () => {
    offRespond({ status: 0 })
    const { store, user } = await setup()
    await user.click(screen.getByRole('button', { name: 'Open add form' }))
    let form = screen.getByRole('form', { name: 'Add item' })
    await user.type(within(form).getByLabelText('Name'), 'Rice')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    await screen.findByRole('heading', { name: 'Rice' })

    form = await scan(user, '3017624010701')
    await user.type(within(form).getByLabelText('Name'), 'Rice')
    await user.click(within(form).getByRole('button', { name: 'Add item' }))
    await screen.findByText(/2 batches/)
    expect(await store.listProducts()).toHaveLength(1)
    expect((await store.listProducts())[0].barcode).toBe('3017624010701')
  })

  it('falls back to manual entry when the lookup is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const { user } = await setup()
    const form = await scan(user, '3017624010701')
    expect(within(form).getByText(/Couldn’t look this barcode up/)).toBeInTheDocument()
    expect(within(form).getByLabelText('Name')).toHaveValue('')
  })

  it('still opens the form when the lookup fails unexpectedly', async () => {
    // A malformed reply (a number where text belongs) makes the lookup itself throw.
    offRespond({ status: 1, product: { product_name: 5 } })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { user } = await setup()
    const form = await scan(user, '3017624010701')
    expect(within(form).getByText(/Couldn’t look this barcode up/)).toBeInTheDocument()
    expect(warn).toHaveBeenCalledWith('Barcode lookup failed', expect.any(TypeError))
    warn.mockRestore()
  })
})
