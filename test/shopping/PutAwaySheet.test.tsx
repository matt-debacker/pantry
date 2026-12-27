import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { defaultExpiryDate } from '@shelftotable/core/inventory/dates'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import type { ShoppingItemInput } from '@shelftotable/core/recipes/types'
import { HouseholdData } from '../../src/household/HouseholdData'
import { ShoppingScreen } from '../../src/shopping/ShoppingScreen'
import { holdNextCall } from '../holdCall'

const item = (
  name: string,
  amount: number | null = null,
  unit: string | null = null,
): ShoppingItemInput => ({ name, amount, unit, recipeId: null })

/** The Shopping screen on its Bought tab, holding `items`. */
async function setup(
  items: ShoppingItemInput[],
  prepare?: (inventory: LocalInventoryStore) => Promise<unknown>,
) {
  window.localStorage.clear()
  const store = new LocalRecipeStore(window.localStorage, 'test')
  const inventory = new LocalInventoryStore(window.localStorage, 'test')
  await prepare?.(inventory)
  await store.addToShoppingList(items)
  const added = await store.listShoppingList()
  await store.checkShoppingItems(
    added.map((i) => i.id),
    true,
  )
  let listChanged = () => {}
  Object.assign(store, {
    subscribeShoppingList: (onChange: () => void) => {
      listChanged = onChange
      return () => {}
    },
  })
  render(
    <HouseholdData store={inventory} recipeStore={store}>
      <ShoppingScreen />
    </HouseholdData>,
  )
  const user = userEvent.setup()
  await user.click(await screen.findByRole('tab', { name: /^Bought/ }))
  return { store, inventory, user, listChanged: () => listChanged() }
}

const openAll = () => screen.findByRole('button', { name: 'Add all to pantry' })
const sheet = () => within(screen.getByRole('dialog', { name: 'Add to pantry' }))
const fieldsOf = (name: string) => within(screen.getByRole('group', { name }))
const listed = async (store: LocalRecipeStore) =>
  (await store.listShoppingList()).map((i) => i.name)

describe('Adding all bought items to the pantry', () => {
  it('suggests what the add form would, and takes added items off the list', async () => {
    const { store, inventory, user } = await setup(
      [item('Butter'), item('olive oil', 2, 'L'), item('Bread')],
      async (inv) => {
        const bread = await inv.addProduct({ name: 'bread', brand: null, category: 'bakery' })
        await inv.addBatch({
          productId: bread.id,
          quantity: 1,
          unit: 'loaves',
          location: 'freezer',
          expiryDate: null,
        })
      },
    )
    await user.click(await openAll())

    const butter = fieldsOf('Butter')
    expect(butter.getByLabelText('Quantity')).toHaveValue(1)
    expect(butter.getByLabelText('Location')).toHaveValue('fridge')
    expect(butter.getByLabelText('Expiry date')).toHaveValue(defaultExpiryDate(7))
    expect(butter.queryByLabelText('Category')).not.toBeInTheDocument()
    expect(fieldsOf('olive oil').getByLabelText('Qty (L)')).toHaveValue(2)
    // Where it was last kept, in the unit it was last counted in.
    expect(fieldsOf('Bread').getByLabelText('Location')).toHaveValue('freezer')
    expect(fieldsOf('Bread').getByLabelText('Qty (loaves)')).toHaveValue(1)

    await user.selectOptions(butter.getByLabelText('Location'), 'freezer')
    await user.clear(butter.getByLabelText('Expiry date'))
    await user.click(screen.getByRole('button', { name: 'Add 3 items' }))

    expect(await screen.findByText('Added 3 items to the pantry.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(async () => expect(await listed(store)).toEqual([]))
    const batches = await inventory.listBatches()
    expect(batches).toHaveLength(4)
    expect(batches).toContainEqual(
      expect.objectContaining({
        quantity: 1,
        location: 'freezer',
        expiryDate: null,
        unit: 'count',
      }),
    )
    expect(batches).toContainEqual(
      expect.objectContaining({ quantity: 2, unit: 'L', location: 'pantry' }),
    )
  })

  it('keeps unticked items on the list', async () => {
    const { store, user } = await setup([item('milk'), item('paper towels')])
    await user.click(await openAll())
    await user.click(sheet().getByRole('checkbox', { name: 'paper towels' }))
    expect(screen.getByText('Stays on the list')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'paper towels' })).not.toBeInTheDocument()

    await user.click(sheet().getByRole('checkbox', { name: 'milk' }))
    expect(screen.getByRole('button', { name: 'Add 0 items' })).toBeDisabled()
    await user.click(sheet().getByRole('checkbox', { name: 'milk' }))
    await user.click(screen.getByRole('button', { name: 'Add 1 item' }))

    expect(await screen.findByText('Added 1 item to the pantry.')).toBeInTheDocument()
    await waitFor(async () => expect(await listed(store)).toEqual(['paper towels']))
    // The one left has its own button.
    expect(screen.queryByRole('button', { name: 'Add all to pantry' })).not.toBeInTheDocument()
  })

  it('asks for a category it cannot guess, and for a real quantity', async () => {
    const { inventory, user } = await setup([item('milk'), item('harissa')])
    await user.click(await openAll())
    const harissa = fieldsOf('harissa')
    expect(harissa.getByLabelText('Expiry date')).toHaveValue('')

    await user.click(screen.getByRole('button', { name: 'Add 2 items' }))
    expect(harissa.getByRole('alert')).toHaveTextContent('Choose a category.')
    expect(harissa.getByLabelText('Category')).toHaveFocus()

    await user.selectOptions(harissa.getByLabelText('Category'), 'condiments')
    expect(harissa.queryByRole('alert')).not.toBeInTheDocument()
    expect(harissa.getByLabelText('Expiry date')).toHaveValue(defaultExpiryDate(180))

    await user.clear(fieldsOf('milk').getByLabelText('Quantity'))
    await user.click(screen.getByRole('button', { name: 'Add 2 items' }))
    expect(fieldsOf('milk').getByRole('alert')).toHaveTextContent('Enter a quantity above 0.')
    expect(fieldsOf('milk').getByLabelText('Quantity')).toHaveFocus()
    expect(await inventory.listBatches()).toHaveLength(0)
  })

  it('keeps only the items that failed, so trying again adds nothing twice', async () => {
    const { store, inventory, user } = await setup([item('milk'), item('eggs'), item('butter')])
    const addBatch = inventory.addBatch.bind(inventory)
    let calls = 0
    vi.spyOn(inventory, 'addBatch').mockImplementation(async (batch) => {
      if (++calls === 2) throw new Error('No luck.')
      return addBatch(batch)
    })
    await user.click(await openAll())
    await user.click(screen.getByRole('button', { name: 'Add 3 items' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Added 2 items, but not the rest. No luck.',
    )
    expect(screen.queryByRole('group', { name: 'milk' })).not.toBeInTheDocument()
    await waitFor(async () => expect(await listed(store)).toEqual(['eggs']))

    await user.click(screen.getByRole('button', { name: 'Add 1 item' }))
    expect(await screen.findByText('Added 1 item to the pantry.')).toBeInTheDocument()
    expect(await inventory.listBatches()).toHaveLength(3)
    expect(await inventory.listProducts()).toHaveLength(3)
  })

  it('keeps saved items out of the sheet even when taking them off the list fails', async () => {
    const { store, inventory, user } = await setup([item('milk'), item('eggs')])
    vi.spyOn(inventory, 'addBatch').mockRejectedValueOnce(new Error('No luck.'))
    vi.spyOn(store, 'removeShoppingItems').mockRejectedValueOnce(new Error('Offline'))
    await user.click(await openAll())
    await user.click(screen.getByRole('button', { name: 'Add 2 items' }))

    expect(await screen.findByRole('button', { name: 'Add 1 item' })).toBeEnabled()
    expect(await listed(store)).toEqual(['milk', 'eggs'])
    expect(screen.queryByRole('group', { name: 'eggs' })).not.toBeInTheDocument()
  })

  it('saves two lines of the same new food as one product', async () => {
    const { inventory, user } = await setup([item('flour', 2, 'kg'), item('Flour')])
    await user.click(await openAll())
    await user.click(screen.getByRole('button', { name: 'Add 2 items' }))
    expect(await screen.findByText('Added 2 items to the pantry.')).toBeInTheDocument()
    expect(await inventory.listProducts()).toHaveLength(1)
    expect(await inventory.listBatches()).toHaveLength(2)
  })

  it('adds everything once when tapped twice during a slow save', async () => {
    const { inventory, user } = await setup([item('milk'), item('eggs')])
    const save = holdNextCall(inventory, 'addBatch')
    await user.click(await openAll())
    await user.dblClick(screen.getByRole('button', { name: 'Add 2 items' }))
    expect(screen.getByRole('button', { name: 'Adding…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await act(async () => save.release())
    expect(await screen.findByText('Added 2 items to the pantry.')).toBeInTheDocument()
    expect(await inventory.listBatches()).toHaveLength(2)
  })

  it('follows the list on other phones: removed items go, newly bought ones wait', async () => {
    const { store, user, listChanged } = await setup([item('milk'), item('eggs'), item('jam')])
    await user.click(await openAll())
    const [milk] = await store.listShoppingList()
    await store.removeShoppingItems([milk.id])
    await store.addToShoppingList([item('tea')])
    const tea = (await store.listShoppingList()).find((i) => i.name === 'tea')!
    await store.checkShoppingItems([tea.id], true)
    act(() => listChanged())

    expect(await screen.findByRole('button', { name: 'Add 2 items' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'tea' })).not.toBeInTheDocument()
  })
})
