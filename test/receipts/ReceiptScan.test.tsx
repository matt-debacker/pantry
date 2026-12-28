import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { defaultExpiryDate, toISODate } from '@shelftotable/core/inventory/dates'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import type { ReceiptReply, ReceiptResult } from '@shelftotable/core/receipts/receiptClient'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import type { SuggestClient } from '@shelftotable/core/recipes/suggestClient'
import type { ScanReceipt } from '../../src/receipts/ReceiptScan'
import { shrinkPhoto } from '../../src/recipes/shrinkPhoto'
import { ScreenWithAdd } from '../inventory/ScreenWithAdd'

// jsdom can't draw pictures.
vi.mock('../../src/recipes/shrinkPhoto', () => ({ shrinkPhoto: vi.fn() }))

const yesterday = new Date(Date.now() - 86_400_000)

const line = {
  quantity: 1,
  unit: null,
  packageSize: null,
  packageUnit: null,
  isFood: true,
  unsure: false,
}
const receipt: ReceiptReply = {
  store: 'Corner Market',
  purchasedOn: toISODate(yesterday),
  lines: [
    {
      ...line,
      receiptText: 'WHL MLK 2L',
      name: 'Whole milk',
      category: 'dairy',
      packageSize: 2,
      packageUnit: 'L',
    },
    { ...line, receiptText: 'RICE', name: 'Rice', category: 'dry_goods' },
    { ...line, receiptText: '··· CHP 150G', name: '', category: null, unsure: true },
    { ...line, receiptText: 'DISH SOAP', name: 'Dish soap', category: null, isFood: false },
  ],
}

async function open({
  on = true,
  scan = vi.fn<ScanReceipt>(async () => ({ receipt })),
  list = [] as string[],
} = {}) {
  window.localStorage.clear()
  vi.mocked(shrinkPhoto)
    .mockReset()
    .mockImplementation(async (file) => `data:image/jpeg;base64,/9j/${file.name}`)
  const store = new LocalInventoryStore(window.localStorage, 'test')
  const recipeStore = new LocalRecipeStore(window.localStorage, 'test')
  await recipeStore.addToShoppingList(
    list.map((name) => ({ name, amount: null, unit: null, recipeId: null })),
  )
  const suggest = {
    isOn: vi.fn(async () => on),
    setOn: vi.fn(async () => {}),
    suggest: vi.fn<SuggestClient['suggest']>(),
  }
  render(<ScreenWithAdd store={store} scanReceipt={scan} suggest={suggest} />)
  const user = userEvent.setup()
  await screen.findByText(/Your pantry is empty/)
  await user.click(screen.getByRole('button', { name: 'Pick receipt scan' }))
  return { store, recipeStore, suggest, scan, user }
}

type User = ReturnType<typeof userEvent.setup>

const pick = async (user: User, names = ['1'], from = 'camera') =>
  user.upload(
    await screen.findByLabelText(`Photo from the ${from}`),
    names.map((name) => new File(['x'], name, { type: 'image/jpeg' })),
  )

async function readIt(user: User) {
  await pick(user)
  await user.click(await screen.findByRole('button', { name: 'Read receipt' }))
}

const check = () => screen.findByRole('form', { name: 'Check your receipt' })

describe('Scan receipt', () => {
  it('says where the photos go, takes up to three, and reads them in order', async () => {
    const { scan, user } = await open()
    expect(await screen.findByText(/Your photos go to Anthropic/)).toBeVisible()
    await pick(user, ['1'])
    await pick(user, ['2', '3', '4'], 'library')
    expect(await screen.findByRole('alert')).toHaveTextContent('the rest were left out')
    const photos = within(screen.getByRole('list', { name: 'Receipt photos' }))
    expect(photos.getAllByRole('img')).toHaveLength(3)
    expect(photos.queryByRole('button', { name: 'Add photo' })).toBeNull()
    await user.click(photos.getByRole('button', { name: 'Remove photo 2' }))
    expect(photos.getByRole('button', { name: 'Add photo' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Read receipt' }))
    await check()
    expect(scan).toHaveBeenCalledWith(
      ['data:image/jpeg;base64,/9j/1', 'data:image/jpeg;base64,/9j/3'],
      expect.objectContaining({ units: expect.any(Array) }),
    )
  })

  it('adds the ticked rows once what is missing is filled in, and clears the list', async () => {
    const { store, recipeStore, user } = await open({ list: ['milk', 'Bread', 'Rice'] })
    await recipeStore.checkShoppingItems([(await recipeStore.listShoppingList())[2].id], true)
    await readIt(user)
    const form = await check()
    expect(screen.getByRole('heading', { name: 'Check your receipt' })).toHaveFocus()
    expect(form).toHaveTextContent('Corner Market, bought')
    expect(form).toHaveTextContent('2 L · Fridge · 6 days')
    expect(within(form).getAllByText('On your list')).toHaveLength(2)
    expect(within(form).getByRole('checkbox', { name: 'Add Dish soap' })).not.toBeChecked()

    // The line that couldn't be read is open, says what was printed, and holds up the save.
    const unread = within(form).getByRole('group', { name: '··· CHP 150G' })
    await user.click(screen.getByRole('button', { name: 'Add 3 items' }))
    expect(within(unread).getByLabelText('Name')).toHaveFocus()
    expect(unread).toHaveTextContent('Enter a name, or untick this line.')
    expect(await store.listBatches()).toHaveLength(0)
    await user.type(within(unread).getByLabelText('Name'), 'Potato chips')
    // The name settles the category, and with it the date.
    const chips = within(form).getByRole('group', { name: 'Potato chips' })
    expect(within(chips).getByLabelText('Category')).toHaveValue('snacks')
    expect(within(chips).getByLabelText('Expiry date')).toHaveValue(
      defaultExpiryDate(90, yesterday),
    )

    expect(screen.getByRole('checkbox', { name: /Take 2 items off/ })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Add 3 items' }))
    expect(
      await screen.findByText('Added 3 items to the pantry. Took 2 off your shopping list.'),
    ).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Whole milk' })).toBeVisible()
    expect((await store.listBatches()).map((b) => [b.quantity, b.unit, b.location])).toEqual([
      [2, 'L', 'fridge'],
      [1, 'count', 'pantry'],
      [1, 'count', 'pantry'],
    ])
    expect((await recipeStore.listShoppingList()).map((i) => i.name)).toEqual(['Bread'])
  })

  it('remembers a fix for the next receipt', async () => {
    const { user } = await open()
    await readIt(user)
    const form = await check()
    await user.click(within(form).getByRole('button', { name: 'Change Rice' }))
    const rice = within(form).getByRole('group', { name: 'Rice' })
    await user.clear(within(rice).getByLabelText('Name'))
    await user.type(
      within(form).getByRole('group', { name: 'RICE' }).querySelector('input')!,
      'Basmati',
    )
    // Claude's category was about another name, so this one is asked for.
    const basmati = within(form).getByRole('group', { name: 'Basmati' })
    expect(within(basmati).getByLabelText('Category')).toHaveValue('')
    await user.selectOptions(within(basmati).getByLabelText('Category'), 'dry_goods')
    await user.click(within(form).getByRole('checkbox', { name: 'Add ··· CHP 150G' }))
    await user.click(screen.getByRole('button', { name: 'Add 2 items' }))
    await screen.findByText('Added 2 items to the pantry.')

    await user.click(screen.getByRole('button', { name: 'Pick receipt scan' }))
    await readIt(user)
    const next = await check()
    expect(within(next).getByRole('checkbox', { name: 'Add Basmati' })).toBeChecked()
    expect(within(next).queryByRole('checkbox', { name: 'Add Rice' })).toBeNull()
  })

  it('opens a non-food row that is ticked, for its category', async () => {
    const { user } = await open()
    await readIt(user)
    const form = await check()
    await user.click(within(form).getByRole('checkbox', { name: 'Add Dish soap' }))
    const soap = within(form).getByRole('group', { name: 'Dish soap' })
    expect(within(soap).getByLabelText('Category')).toHaveValue('')
  })

  it('keeps the receipt when saving fails, with nothing half added', async () => {
    const { store, recipeStore, user } = await open({ list: ['milk'] })
    await readIt(user)
    const form = await check()
    await user.click(within(form).getByRole('checkbox', { name: 'Add ··· CHP 150G' }))
    vi.spyOn(store, 'addReceipt').mockRejectedValueOnce(new Error('No luck'))
    await user.click(screen.getByRole('button', { name: 'Add 2 items' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('No luck')
    expect(await recipeStore.listShoppingList()).toHaveLength(1)
    await user.click(screen.getByRole('checkbox', { name: /Take 1 item off/ }))
    await user.click(screen.getByRole('button', { name: 'Add 2 items' }))
    expect(await screen.findByText('Added 2 items to the pantry.')).toBeVisible()
    expect(await recipeStore.listShoppingList()).toHaveLength(1)
  })

  it('can still be checked when the remembered lines cannot be loaded', async () => {
    const { store, user } = await open()
    vi.spyOn(store, 'listReceiptMatches').mockRejectedValue(new Error('No table'))
    await readIt(user)
    expect(await check()).toBeVisible()
  })

  it('sends nothing while the household has AI off, and points to the setting', async () => {
    const { user } = await open({ on: false })
    expect(await screen.findByText(/Turn on AI in the Household tab/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Take photo' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Go to Household' }))
    await user.click(screen.getByRole('checkbox', { name: 'Use AI for recipes and receipts' }))
    expect(await screen.findByRole('button', { name: 'Take photo' })).toBeVisible()
  })

  it('starts over with new photos, or by hand, when no items were found', async () => {
    const scan = vi.fn<ScanReceipt>(async () => ({ error: 'no_items' }))
    const { user } = await open({ scan })
    await readIt(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('any items in this photo')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    await pick(user, ['2'])
    expect(await screen.findAllByRole('img')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Read receipt' }))
    expect(scan.mock.lastCall?.[0]).toEqual(['data:image/jpeg;base64,/9j/2'])
    await user.click(await screen.findByRole('button', { name: 'Add by hand' }))
    expect(screen.getByRole('form', { name: 'Add item' })).toBeVisible()
  })

  it('can send the same photos again after a connection problem', async () => {
    const scan = vi.fn<ScanReceipt>(async () => ({ receipt }))
    scan.mockResolvedValueOnce({ error: 'unavailable' })
    const { user } = await open({ scan })
    await readIt(user)
    await user.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await check()).toBeVisible()
    expect(shrinkPhoto).toHaveBeenCalledTimes(1)
  })

  it('goes back to the photos on Cancel, and ignores the answer that follows', async () => {
    let finish: (result: ReceiptResult) => void = () => {}
    const { user } = await open({
      scan: vi.fn<ScanReceipt>(() => new Promise((resolve) => (finish = resolve))),
    })
    await readIt(user)
    expect(screen.getByText('Reading the receipt…')).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Reading the receipt.')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await act(async () => finish({ receipt }))
    expect(screen.getByRole('button', { name: 'Read receipt' })).toBeVisible()
  })

  it('keeps the other photos when one cannot be opened', async () => {
    const { user } = await open()
    await pick(user)
    vi.mocked(shrinkPhoto).mockRejectedValueOnce(new Error('bad'))
    await pick(user, ['2'], 'library')
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t open that photo')
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(1))
  })
})
