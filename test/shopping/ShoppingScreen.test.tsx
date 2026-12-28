import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore, type RecipeStore } from '@shelftotable/core/recipes/store'
import type { ShoppingItemInput } from '@shelftotable/core/recipes/types'
import { HouseholdData } from '../../src/household/HouseholdData'
import { ShoppingScreen } from '../../src/shopping/ShoppingScreen'
import { holdNextCall } from '../holdCall'

/** The screen over a list holding `items`; a recipeId of 'pancakes' is a saved recipe's. */
async function setup(items: ShoppingItemInput[] = []) {
  window.localStorage.clear()
  const store = new LocalRecipeStore(window.localStorage, 'test')
  const inventory = new LocalInventoryStore(window.localStorage, 'test')
  const recipe = await store.saveRecipe(null, { title: 'Pancakes', steps: [], ingredients: [] })
  await store.addToShoppingList(items.map((i) => ({ ...i, recipeId: i.recipeId && recipe.id })))
  render(
    <HouseholdData store={inventory} recipeStore={store}>
      <ShoppingScreen />
    </HouseholdData>,
  )
  return { store, recipe, user: userEvent.setup() }
}

describe('ShoppingScreen', () => {
  it('adds a one-off item and shows recipe items with their recipe', async () => {
    const { user } = await setup([{ name: 'flour', amount: 2, unit: 'cups', recipeId: 'pancakes' }])

    await user.type(await screen.findByLabelText('Item to buy'), '  bread {Enter}')
    await screen.findByRole('checkbox', { name: 'bread' })
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'bread',
      '2 cups flourFor Pancakes',
    ])
    expect(screen.getByLabelText('Item to buy')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
  })

  /** Each group's heading, then its lines. */
  const groups = () =>
    screen.getAllByRole('heading', { level: 2 }).map((heading) => [
      heading.textContent,
      ...within(heading.parentElement!)
        .getAllByRole('checkbox')
        .map((box) => box.getAttribute('aria-label')),
    ])
  const oneOff = (name: string) => ({ name, amount: null, unit: null, recipeId: null })

  it('groups items to buy by category, in the order added, with unknown ones last', async () => {
    await setup(['paper towels', 'milk', 'onions', 'vegetable stock', 'bananas'].map(oneOff))
    await screen.findByRole('checkbox', { name: 'milk' })
    expect(groups()).toEqual([
      ['Produce · 2', 'onions', 'bananas'],
      ['Dairy · 1', 'milk'],
      ['Other · 2', 'paper towels', 'vegetable stock'],
    ])
    expect(screen.getByRole('region', { name: 'Produce' })).toBeInTheDocument()
  })

  it('takes a category from the pantry product before guessing one', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    await inventory.addProduct({ name: 'Milk', category: 'beverages', brand: null })
    await store.addToShoppingList([oneOff('milk')])
    render(
      <HouseholdData store={inventory} recipeStore={store}>
        <ShoppingScreen />
      </HouseholdData>,
    )
    expect(await screen.findByRole('heading', { name: 'Beverages · 1' })).toBeInTheDocument()
    expect(groups()).toEqual([['Beverages · 1', 'milk']])
  })

  it('drops a group once its last item is bought, and leaves Bought ungrouped', async () => {
    const { user } = await setup(['milk', 'onions'].map(oneOff))
    await user.click(await screen.findByRole('checkbox', { name: 'milk' }))
    expect(groups()).toEqual([['Produce · 1', 'onions']])

    await user.click(screen.getByRole('tab', { name: 'Bought (1)' }))
    expect(screen.getByRole('checkbox', { name: 'milk' })).toBeChecked()
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
  })

  it('says which group a new item joined', async () => {
    const { user } = await setup()
    const field = await screen.findByLabelText('Item to buy')
    await user.type(field, '2 lb apples{Enter}')
    expect(await screen.findByText('2 lb apples added to Produce.')).toBeInTheDocument()
    await user.type(field, 'paper towels{Enter}')
    expect(await screen.findByText('paper towels added to Other.')).toBeInTheDocument()
    expect(screen.queryByText(/apples added/)).not.toBeInTheDocument()
  })

  it('keeps the input focused after adding, so the keyboard stays open', async () => {
    const { user } = await setup()
    const field = await screen.findByLabelText('Item to buy')
    await user.type(field, 'bread')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(field).toHaveFocus()
    await screen.findByRole('checkbox', { name: 'bread' })
    await user.type(field, 'milk{Enter}')
    await screen.findByRole('checkbox', { name: 'milk' })
    expect(field).toHaveFocus()
  })

  it('keeps the next item, typed while the last one is saving', async () => {
    const { store, user } = await setup()
    const field = await screen.findByLabelText('Item to buy')
    const save = holdNextCall(store, 'addToShoppingList')
    await user.type(field, 'bread{Enter}')
    await user.clear(field)
    await user.type(field, 'milk')
    await act(async () => save.release())
    await screen.findByRole('checkbox', { name: 'bread' })
    expect(field).toHaveValue('milk')
  })

  it('says so when a one-off is already on the list', async () => {
    const { store, user } = await setup([
      { name: 'bread', amount: null, unit: null, recipeId: null },
    ])
    await user.type(await screen.findByLabelText('Item to buy'), 'Bread{Enter}')
    expect(await screen.findByRole('status')).toHaveTextContent('Bread is already on the list.')
    expect(screen.getByLabelText('Item to buy')).toHaveValue('')
    expect(await store.listShoppingList()).toHaveLength(1)
  })

  it('reads a typed amount and unit', async () => {
    const { store, user } = await setup()
    await user.type(await screen.findByLabelText('Item to buy'), '2 lb apples{Enter}')
    expect(await screen.findByRole('checkbox', { name: '2 lb apples' })).toBeInTheDocument()
    expect(await store.listShoppingList()).toMatchObject([
      { name: 'apples', amount: 2, unit: 'lb', recipeId: null },
    ])
  })

  it('points to the line already listed when another amount is typed', async () => {
    const { store, user } = await setup([{ name: 'apples', amount: 2, unit: 'lb', recipeId: null }])
    const field = await screen.findByLabelText('Item to buy')
    await user.type(field, '3 lb Apples{Enter}')
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Already on the list: 2 lb apples. Tap it to change the amount.',
    )
    await user.type(field, '2 lb apples{Enter}')
    expect(await screen.findByText('2 lb apples is already on the list.')).toBeInTheDocument()
    expect(await store.listShoppingList()).toHaveLength(1)
  })

  const tab = (name: 'To buy' | 'Bought') =>
    screen.getByRole('tab', { name: new RegExp(`^${name}`) })
  const names = () => screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label'))

  it('checks items off into Bought, back again, and clears them', async () => {
    const { store, user } = await setup([
      { name: 'milk', amount: null, unit: null, recipeId: null },
      { name: 'yogurt', amount: null, unit: null, recipeId: null },
    ])
    await user.click(await screen.findByRole('checkbox', { name: 'milk' }))
    expect(names()).toEqual(['yogurt'])
    expect(tab('To buy')).toHaveTextContent('To buy (1)')
    expect(tab('Bought')).toHaveTextContent('Bought (1)')

    await user.click(screen.getByRole('checkbox', { name: 'yogurt' }))
    expect(await screen.findByText(/Nothing left to buy/)).toBeInTheDocument()
    await user.click(tab('Bought'))
    expect(screen.queryByLabelText('Item to buy')).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'yogurt' }))
    expect(names()).toEqual(['milk'])
    expect(tab('To buy')).toHaveTextContent('To buy (1)')

    await user.click(screen.getByRole('button', { name: 'Clear bought' }))
    expect(await screen.findByText(/Nothing bought yet/)).toBeInTheDocument()
    expect(await store.listShoppingList()).toMatchObject([{ name: 'yogurt' }])
  })

  it('says where a ticked item went, and puts it back with Undo', async () => {
    const { store, user } = await setup([milk])
    await user.click(await screen.findByRole('checkbox', { name: 'milk' }))
    expect(screen.getByText('milk marked as bought.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('checkbox', { name: 'milk' })).not.toBeChecked()
    expect(await store.listShoppingList()).toMatchObject([{ checkedAt: null }])

    await user.click(box())
    await user.click(tab('Bought'))
    await user.click(box())
    expect(screen.getByText('milk moved back to To buy.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('checkbox', { name: 'milk' })).toBeChecked()
  })

  it('removes one line, or every line still to buy, and brings them back with Undo', async () => {
    const { store, user } = await setup([
      { name: 'milk', amount: null, unit: null, recipeId: null },
      { name: 'bread', amount: null, unit: null, recipeId: null },
      { name: 'tea', amount: null, unit: null, recipeId: null },
      { name: 'jam', amount: null, unit: null, recipeId: null },
    ])
    await user.click(await screen.findByRole('checkbox', { name: 'jam' }))

    await user.click(screen.getByRole('button', { name: 'Remove bread from the list' }))
    expect(await screen.findByText('Removed bread.')).toBeInTheDocument()
    expect(names()).toEqual(['milk', 'tea'])
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('checkbox', { name: 'bread' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(await screen.findByText('Removed 3 items.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear all' })).not.toBeInTheDocument()
    expect(await store.listShoppingList()).toMatchObject([{ name: 'jam' }])
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('checkbox', { name: 'milk' })).toBeInTheDocument()
    expect(await store.listShoppingList()).toHaveLength(4)
  })

  it('takes a removed line off at once, and brings it back when saving fails', async () => {
    const { store, user } = await setup([milk])
    const save = holdNextCall(store, 'removeShoppingItems')
    await user.click(await screen.findByRole('button', { name: 'Remove milk from the list' }))
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()

    await act(async () => save.fail(new Error('Offline')))
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    expect(box()).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })

  it('goes to the new item field when the Add sheet asks, even from Bought', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    const screenFor = (id?: number) => (
      <HouseholdData store={inventory} recipeStore={store}>
        <ShoppingScreen request={id ? { id, action: 'listItem' } : null} />
      </HouseholdData>
    )
    const { rerender } = render(screenFor())
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: /^Bought/ }))
    rerender(screenFor(1))
    expect(screen.getByLabelText('Item to buy')).toHaveFocus()
  })

  it('moves between the tabs with the arrow keys', async () => {
    const { user } = await setup()
    await screen.findByRole('tablist', { name: 'Shopping list' })
    tab('To buy').focus()
    await user.keyboard('{ArrowRight}')
    expect(tab('Bought')).toHaveFocus()
    expect(tab('Bought')).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowRight}')
    expect(tab('To buy')).toHaveAttribute('aria-selected', 'true')
  })

  it('brings cleared lines back, still bought, with Undo', async () => {
    const { store, user } = await setup([
      { name: 'egg', amount: 2, unit: null, recipeId: 'pancakes' },
      { name: 'egg', amount: 1, unit: null, recipeId: null },
      { name: 'milk', amount: null, unit: null, recipeId: null },
    ])
    await user.click(await screen.findByRole('checkbox', { name: /3 egg/ }))
    await user.click(screen.getByRole('checkbox', { name: 'milk' }))
    await screen.findByText(/Nothing left to buy/)
    const before = await store.listShoppingList()
    await user.click(tab('Bought'))

    await user.click(screen.getByRole('button', { name: 'Clear bought' }))
    expect(await screen.findByText('Removed 2 bought items.')).toBeInTheDocument()
    expect(await store.listShoppingList()).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('list', { name: 'Bought' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    const after = await store.listShoppingList()
    expect(after).toHaveLength(before.length)
    expect(after).toEqual(expect.arrayContaining(before))
  })

  it('brings a line back as a one-off when its recipe was deleted before Undo', async () => {
    const { store, recipe, user } = await setup([
      { name: 'flour', amount: null, unit: null, recipeId: 'pancakes' },
    ])
    await user.click(await screen.findByRole('checkbox', { name: 'flour' }))
    await user.click(tab('Bought'))
    await user.click(await screen.findByRole('button', { name: 'Clear bought' }))
    const undo = await screen.findByRole('button', { name: 'Undo' })
    await store.removeRecipe(recipe.id)
    await user.click(undo)

    expect(await screen.findByRole('list', { name: 'Bought' })).toBeInTheDocument()
    expect(await store.listShoppingList()).toMatchObject([{ name: 'flour', recipeId: null }])
  })

  const milk = { name: 'milk', amount: null, unit: null, recipeId: null }
  const box = () => screen.getByRole('checkbox', { name: 'milk' })

  it('shows a tick at once, and reloads only the list once it is saved', async () => {
    const { store, user } = await setup([milk])
    await screen.findByRole('checkbox', { name: 'milk' })
    const save = holdNextCall(store, 'checkShoppingItems')
    const recipeLoads = vi.spyOn(store, 'listRecipes')
    const listLoads = vi.spyOn(store, 'listShoppingList')

    await user.click(box())
    await user.click(tab('Bought'))
    expect(box()).toBeChecked()
    expect(listLoads).not.toHaveBeenCalled()

    await act(async () => save.release())
    expect(box()).toBeChecked()
    expect(listLoads).toHaveBeenCalledTimes(1)
    expect(recipeLoads).not.toHaveBeenCalled()
  })

  it('takes a tick back and says why when saving it fails', async () => {
    const { store, user } = await setup([milk])
    await screen.findByRole('checkbox', { name: 'milk' })
    const save = holdNextCall(store, 'checkShoppingItems')

    await user.click(box())
    await act(async () => save.fail(new Error('Offline')))
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    expect(box()).not.toBeChecked()
  })

  it('keeps a second tick while the first is still being saved', async () => {
    const { store, user } = await setup([milk])
    await screen.findByRole('checkbox', { name: 'milk' })
    const first = holdNextCall(store, 'checkShoppingItems')
    await user.click(box())
    await user.click(tab('Bought'))
    const second = holdNextCall(store, 'checkShoppingItems')
    await user.click(box())

    await user.click(tab('To buy'))
    await act(async () => first.release())
    expect(box()).not.toBeChecked()
    await act(async () => second.release())
    expect(box()).not.toBeChecked()
    expect(await store.listShoppingList()).toMatchObject([{ checkedAt: null }])
  })

  it('offers Try again when only the list fails to load', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    await store.addToShoppingList([milk])
    vi.spyOn(store, 'listShoppingList').mockRejectedValueOnce(new Error('Offline'))
    render(
      <HouseholdData
        store={new LocalInventoryStore(window.localStorage, 'test')}
        recipeStore={store}
      >
        <ShoppingScreen />
      </HouseholdData>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    expect(screen.queryByText(/The list is empty/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('checkbox', { name: 'milk' })).toBeInTheDocument()
  })

  it('shows a tick made on another phone', async () => {
    window.localStorage.clear()
    const store: RecipeStore = new LocalRecipeStore(window.localStorage, 'test')
    let notify = () => {}
    store.subscribeShoppingList = (onChange) => {
      notify = onChange
      return () => {}
    }
    await store.addToShoppingList([milk])
    render(
      <HouseholdData
        store={new LocalInventoryStore(window.localStorage, 'test')}
        recipeStore={store}
      >
        <ShoppingScreen />
      </HouseholdData>,
    )
    await screen.findByRole('checkbox', { name: 'milk' })
    const [item] = await store.listShoppingList()
    await store.checkShoppingItems([item.id], true)
    notify()
    expect(await screen.findByRole('tab', { name: 'Bought (1)' })).toBeInTheDocument()
  })

  it('checks and removes a merged line as one', async () => {
    const { store, user } = await setup([
      { name: 'egg', amount: 2, unit: null, recipeId: 'pancakes' },
      { name: 'egg', amount: 1, unit: null, recipeId: null },
    ])
    await user.click(await screen.findByRole('checkbox', { name: /3 egg/ }))
    await user.click(tab('Bought'))
    expect((await store.listShoppingList()).every((i) => i.checkedAt !== null)).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Edit 3 egg' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText(/Nothing bought yet/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await store.listShoppingList()).toEqual([])
  })

  it("edits a merged line's name, unit and each recipe's amount", async () => {
    const { store, user } = await setup([
      { name: 'flour', amount: 2, unit: 'cups', recipeId: 'pancakes' },
      { name: 'flour', amount: 1, unit: 'cups', recipeId: null },
    ])
    await user.click(await screen.findByRole('button', { name: 'Edit 3 cups flour' }))
    const form = screen.getByRole('form', { name: 'Edit item' })
    await user.clear(within(form).getByLabelText('Item'))
    await user.type(within(form).getByLabelText('Item'), 'rye flour')
    await user.clear(within(form).getByLabelText('Amount for Pancakes'))
    await user.type(within(form).getByLabelText('Amount for Pancakes'), '1/2')
    await user.clear(within(form).getByLabelText('Amount for extra'))
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Enter every amount')

    await user.type(within(form).getByLabelText('Amount for extra'), '1')
    await user.selectOptions(within(form).getByLabelText('Unit'), 'kg')
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('button', { name: 'Edit 1.5 kg rye flour' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect((await store.listShoppingList()).map((i) => [i.name, i.amount, i.unit])).toEqual([
      ['rye flour', 0.5, 'kg'],
      ['rye flour', 1, 'kg'],
    ])
  })

  it("adds a recipe's missing items, skipping ones already on the list", async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    await store.saveRecipe(null, {
      title: 'Toast',
      steps: [],
      ingredients: [
        { name: 'bread', amount: null, unit: null, note: null },
        { name: 'butter', amount: null, unit: null, note: null },
      ],
    })
    await store.saveRecipe(null, { title: 'Water', steps: [], ingredients: [] })
    render(
      <HouseholdData store={inventory} recipeStore={store}>
        <ShoppingScreen />
      </HouseholdData>,
    )
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Add from a recipe' }))
    await user.click(screen.getByRole('button', { name: 'Toast' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Added 2 items')
    expect(screen.getByRole('button', { name: 'Edit bread' })).toHaveTextContent('For Toast')

    await user.click(screen.getByRole('button', { name: 'Add from a recipe' }))
    await user.click(screen.getByRole('button', { name: 'Toast' }))
    expect(await screen.findByRole('status')).toHaveTextContent('already on the shopping list')
    expect(await store.listShoppingList()).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Add from a recipe' }))
    await user.click(screen.getByRole('button', { name: 'Water' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Everything for Water is in stock.')
  })

  it('adds nothing for a recipe where something similar in stock may work, and says so', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    const sugar = await inventory.addProduct({ name: 'Sugar', category: 'dry_goods', brand: null })
    await inventory.addBatch({
      productId: sugar.id,
      quantity: 1,
      unit: 'kg',
      location: 'pantry',
      expiryDate: null,
    })
    await store.saveRecipe(null, {
      title: 'Fudge',
      steps: [],
      ingredients: [{ name: 'brown sugar', amount: 1, unit: 'cups', note: null }],
    })
    render(
      <HouseholdData store={inventory} recipeStore={store}>
        <ShoppingScreen />
      </HouseholdData>,
    )
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add from a recipe' }))
    await user.click(screen.getByRole('button', { name: 'Fudge' }))
    expect(await screen.findByRole('status')).toHaveTextContent('may work for Fudge')
    expect(await store.listShoppingList()).toEqual([])
  })

  it('does not list an ingredient whose remembered match is in stock', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    const flour = await inventory.addProduct({
      name: 'Bread flour',
      category: 'dry_goods',
      brand: null,
    })
    await inventory.addBatch({
      productId: flour.id,
      quantity: 1000,
      unit: 'g',
      location: 'pantry',
      expiryDate: null,
    })
    await store.saveRecipe(null, {
      title: 'Loaf',
      steps: [],
      ingredients: [{ name: 'strong white flour', amount: 500, unit: 'g', note: null }],
    })
    store.listMatches = async () => [
      { ingredientKey: 'strong white flour', productId: flour.id, updatedAt: '' },
    ]
    render(
      <HouseholdData store={inventory} recipeStore={store}>
        <ShoppingScreen />
      </HouseholdData>,
    )
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add from a recipe' }))
    await user.click(screen.getByRole('button', { name: 'Loaf' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Everything for Loaf is in stock.')
    expect(await store.listShoppingList()).toEqual([])
  })

  it('clears the status message after a few seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      window.localStorage.clear()
      const store = new LocalRecipeStore(window.localStorage, 'test')
      const inventory = new LocalInventoryStore(window.localStorage, 'test')
      await store.saveRecipe(null, { title: 'Water', steps: [], ingredients: [] })
      render(
        <HouseholdData store={inventory} recipeStore={store}>
          <ShoppingScreen />
        </HouseholdData>,
      )
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      await user.click(await screen.findByRole('button', { name: 'Add from a recipe' }))
      await user.click(screen.getByRole('button', { name: 'Water' }))
      expect(screen.getByRole('status')).toHaveTextContent('Everything for Water is in stock.')
      act(() => vi.advanceTimersByTime(5000))
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('starts empty with a hint', async () => {
    await setup()
    expect(await screen.findByText(/The list is empty/)).toBeInTheDocument()
  })

  it('shows an error when an item cannot be added', async () => {
    const { store, user } = await setup()
    store.addToShoppingList = () => Promise.reject(new Error('Offline'))
    await user.type(await screen.findByLabelText('Item to buy'), 'bread{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    expect(screen.getByLabelText('Item to buy')).toHaveValue('bread')
  })

  it('floats a failed tick over the list until it is dismissed', async () => {
    const { store, user } = await setup([
      { name: 'milk', amount: null, unit: null, recipeId: null },
    ])
    vi.spyOn(store, 'checkShoppingItems').mockRejectedValueOnce(new Error('Offline'))
    await user.click(await screen.findByRole('checkbox', { name: 'milk' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Offline')
    expect(alert.parentElement).toHaveClass('toast')
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows a failed edit once, in its sheet, without an older error from the list', async () => {
    const { store, user } = await setup([
      { name: 'milk', amount: null, unit: null, recipeId: null },
    ])
    vi.spyOn(store, 'checkShoppingItems').mockRejectedValueOnce(new Error('Offline'))
    await user.click(await screen.findByRole('checkbox', { name: 'milk' }))
    await screen.findByRole('alert')
    await user.click(screen.getByRole('button', { name: 'Edit milk' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    vi.spyOn(store, 'editShoppingItems').mockRejectedValueOnce(new Error('Network down'))
    const sheet = screen.getByRole('dialog', { name: 'Edit item' })
    await user.click(within(sheet).getByRole('button', { name: 'Save changes' }))
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('Network down')
    expect(screen.getAllByRole('alert')).toHaveLength(1)

    await user.click(within(sheet).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
