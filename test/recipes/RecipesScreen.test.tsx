import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { ScreenWithAdd } from './ScreenWithAdd'
import { LocalRecipeStore, type RecipeStore } from '@shelftotable/core/recipes/store'

function setup() {
  window.localStorage.clear()
  const store = new LocalRecipeStore(window.localStorage, 'test')
  const inventory = new LocalInventoryStore(window.localStorage, 'test')
  render(<ScreenWithAdd store={store} inventory={inventory} />)
  return { store, user: userEvent.setup() }
}

describe('RecipesScreen', () => {
  it('saves on Return in an ingredient name', async () => {
    const { store, user } = setup()
    await user.click(await screen.findByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Rice')
    await user.type(screen.getByLabelText('Ingredient 1'), 'rice{Enter}')

    expect(await screen.findByRole('button', { name: 'Back to recipes' })).toBeVisible()
    const [saved] = await store.listRecipes()
    expect(saved.ingredients).toMatchObject([{ name: 'rice' }])
  })

  it('adds a recipe with ingredients and steps', async () => {
    const { store, user } = setup()
    expect(await screen.findByText(/No recipes yet/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Pancakes')
    await user.type(screen.getByLabelText('Amount 1'), '2')
    await user.selectOptions(screen.getByLabelText('Unit 1'), 'cups')
    await user.type(screen.getByLabelText('Ingredient 1'), 'flour')
    await user.type(screen.getByLabelText('Note 1'), 'sifted')
    await user.type(screen.getByLabelText('Ingredient 2'), 'salt')
    await user.click(screen.getByRole('button', { name: 'Add ingredient' }))
    await user.type(screen.getByLabelText('Amount 3'), '1 1/2')
    await user.type(screen.getByLabelText('Ingredient 3'), 'egg')
    await user.type(screen.getByLabelText('Steps, one per line'), 'Mix{Enter}{Enter}Fry')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))

    // Saving opens the recipe; going back lists it.
    await user.click(await screen.findByRole('button', { name: 'Back to recipes' }))
    const item = await screen.findByRole('button', { name: /Pancakes/ })
    expect(within(item).getByText('Not cooked yet')).toBeInTheDocument()
    const [saved] = await store.listRecipes()
    expect(saved.steps).toEqual(['Mix', 'Fry'])
    expect(saved.ingredients).toEqual([
      { name: 'flour', amount: 2, unit: 'cups', note: 'sifted', section: null },
      { name: 'salt', amount: null, unit: null, note: null, section: null },
      { name: 'egg', amount: 1.5, unit: null, note: null, section: null },
    ])
  })

  it('asks for a name when an ingredient row has only an amount', async () => {
    const { store, user } = setup()
    await user.click(await screen.findByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Soup')
    await user.type(screen.getByLabelText('Amount 2'), '3')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a name for ingredient 2')
    expect(await store.listRecipes()).toEqual([])
  })

  it.each(['0', '0.0004', 'lots'])('refuses an amount of %s', async (amount) => {
    const { store, user } = setup()
    await user.click(await screen.findByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Soup')
    await user.type(screen.getByLabelText('Amount 1'), amount)
    await user.type(screen.getByLabelText('Ingredient 1', { exact: true }), 'salt')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount above 0 for salt')
    expect(await store.listRecipes()).toEqual([])
  })

  it('refuses a unit without an amount and keeps the form open', async () => {
    const { store, user } = setup()
    await user.click(await screen.findByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Soup')
    await user.selectOptions(screen.getByLabelText('Unit 1'), 'cups')
    await user.type(screen.getByLabelText('Ingredient 1'), 'stock')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount for stock')
    expect(await store.listRecipes()).toEqual([])
  })

  it('edits and deletes a recipe', async () => {
    const { store, user } = setup()
    await user.click(await screen.findByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Toast')
    await user.type(screen.getByLabelText('Ingredient 1'), 'bread')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))

    await user.click(await screen.findByRole('button', { name: 'Edit recipe' }))
    expect(screen.getByLabelText('Ingredient 1')).toHaveValue('bread')
    await user.click(screen.getByRole('button', { name: 'Remove ingredient 1' }))
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Dry toast')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('heading', { name: 'Dry toast' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))

    // The shopping list's items belong to recipes, so it is read again too.
    const listLoads = vi.spyOn(store, 'listShoppingList')
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: 'Delete recipe' }))
    expect(await screen.findByText(/No recipes yet/)).toBeInTheDocument()
    expect(listLoads).toHaveBeenCalled()
  })

  it('saves a new recipe once, even when Save is tapped twice', async () => {
    const { store, user } = setup()
    await user.click(await screen.findByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Soup')
    await user.dblClick(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('heading', { name: 'Soup' })).toBeInTheDocument()
    expect(await store.listRecipes()).toHaveLength(1)
  })

  it('offers to try again when loading fails', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    vi.spyOn(store, 'listRecipes').mockRejectedValueOnce(new Error('Offline'))
    render(<ScreenWithAdd store={store} inventory={inventory} />)
    const user = userEvent.setup()

    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/No recipes yet/)).toBeInTheDocument()
  })

  it('floats a failed "Add missing to list" over the recipe until it is dismissed', async () => {
    const { store, user } = setup()
    await user.click(await screen.findByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Stew')
    await user.type(screen.getByLabelText('Ingredient 1'), 'carrots')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    vi.spyOn(store, 'addToShoppingList').mockRejectedValueOnce(new Error('Offline'))
    await user.click(await screen.findByRole('button', { name: 'Add missing to list' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Offline')
    expect(alert.parentElement).toHaveClass('toast')
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    // An error left on the recipe doesn't follow into its form, where it would look like a failed save.
    vi.spyOn(store, 'addToShoppingList').mockRejectedValueOnce(new Error('Offline'))
    await user.click(screen.getByRole('button', { name: 'Add missing to list' }))
    await screen.findByRole('alert')
    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps the form open with the error when saving fails, and keeps a recipe when delete is cancelled', async () => {
    const { store, user } = setup()
    await user.click(await screen.findByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Stew')
    vi.spyOn(store, 'saveRecipe').mockRejectedValueOnce(new Error('Recipe not found'))
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Recipe not found')
    // In the form, by its buttons: a pop-up would cover Save.
    expect(screen.getByRole('button', { name: 'Save recipe' }).closest('form')).toContainElement(
      alert,
    )
    expect(screen.getByLabelText('Title')).toHaveValue('Stew')
    expect(await store.listRecipes()).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    await user.click(await screen.findByRole('button', { name: 'Edit recipe' }))
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    await user.click(screen.getByRole('button', { name: 'Delete recipe' }))
    expect(await store.listRecipes()).toHaveLength(1)
  })

  it('reloads when another device changes recipes', async () => {
    window.localStorage.clear()
    const store: RecipeStore = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    let notify = () => {}
    store.subscribe = (onChange: () => void) => {
      notify = onChange
      return () => {}
    }
    render(<ScreenWithAdd store={store} inventory={inventory} />)
    expect(await screen.findByText(/No recipes yet/)).toBeInTheDocument()

    await store.saveRecipe(null, { title: 'Chili', steps: [], ingredients: [] })
    notify()
    expect(await screen.findByRole('button', { name: /Chili/ })).toBeInTheDocument()
  })

  it('logs a cook and shows it in the log and the list summary', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    await store.saveRecipe(null, { title: 'Chili', steps: [], ingredients: [] })
    render(
      <ScreenWithAdd
        store={store}
        inventory={new LocalInventoryStore(window.localStorage, 'test')}
      />,
    )
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Chili/ }))
    await user.click(screen.getByRole('button', { name: 'Mark as cooked' }))
    await user.click(screen.getByRole('button', { name: 'Winner' }))
    await user.type(screen.getByLabelText('Notes'), 'Spicy')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Confirm and save cook' }))

    expect(await screen.findByText('Spicy')).toBeInTheDocument()
    // On the recipe and on its cook.
    expect(screen.getAllByText('Winner')).toHaveLength(2)
    expect(await store.listCooks()).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Back to recipes' }))
    expect(await screen.findByText(/Cooked once, last on/)).toBeInTheDocument()
    expect(screen.getByText('Winner')).toBeInTheDocument()
  })

  it('takes the confirmed ingredients off the inventory and remembers the match', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    const flour = await inventory.addProduct({ name: 'Flour', category: 'dry_goods', brand: null })
    await inventory.addBatch({
      productId: flour.id,
      quantity: 500,
      unit: 'g',
      location: 'pantry',
      expiryDate: null,
    })
    await store.saveRecipe(null, {
      title: 'Bread',
      steps: [],
      ingredients: [{ name: 'flour', amount: 200, unit: 'g', note: null }],
    })
    render(<ScreenWithAdd store={store} inventory={inventory} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Bread/ }))
    await user.click(screen.getByRole('button', { name: 'Mark as cooked' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('button', { name: 'flour 200 g' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirm and save cook' }))

    expect(await screen.findByText(/Cook logged/)).toBeInTheDocument()
    expect((await inventory.listBatches())[0].quantity).toBe(300)
    expect(await store.listMatches()).toMatchObject([
      { ingredientKey: 'flour', productId: flour.id },
    ])
  })

  it('searches the list by title and ingredient, and clears a search with no results', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    const bread = { name: 'bread', amount: null, unit: null, note: null }
    await store.saveRecipe(null, { title: 'Toast', steps: [], ingredients: [bread] })
    await store.saveRecipe(null, { title: 'Soup', steps: [], ingredients: [] })
    render(<ScreenWithAdd store={store} inventory={inventory} />)
    const user = userEvent.setup()
    const box = await screen.findByRole('searchbox', { name: 'Search recipes or ingredients' })
    const card = (name: RegExp) => screen.queryByRole('button', { name })

    await user.type(box, 'bread')
    expect(card(/Toast/)).toBeInTheDocument()
    expect(card(/Soup/)).not.toBeInTheDocument()

    await user.clear(box)
    await user.type(box, 'curry')
    expect(screen.getByRole('status')).toHaveTextContent('No recipes match.')
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(box).toHaveValue('')
    expect(card(/Toast/)).toBeInTheDocument()
    expect(card(/Soup/)).toBeInTheDocument()
  })

  it('clears the search when a new recipe is saved, so the list shows it', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    await store.saveRecipe(null, { title: 'Toast', steps: [], ingredients: [] })
    render(<ScreenWithAdd store={store} inventory={inventory} />)
    const user = userEvent.setup()
    await user.type(await screen.findByRole('searchbox'), 'toast')
    await user.click(screen.getByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Soup')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    await user.click(await screen.findByRole('button', { name: 'Back to recipes' }))
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(screen.getByRole('button', { name: /Soup/ })).toBeInTheDocument()
  })

  it('has no search box without recipes', async () => {
    setup()
    await screen.findByText(/No recipes yet/)
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })

  it('shows how much of each recipe is in stock on its card', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    const rice = await inventory.addProduct({ name: 'Rice', category: 'dry_goods', brand: null })
    await inventory.addBatch({
      productId: rice.id,
      quantity: 2,
      unit: 'kg',
      location: 'pantry',
      expiryDate: null,
    })
    const line = (name: string) => ({ name, amount: null, unit: null, note: null })
    await store.saveRecipe(null, {
      title: 'Rice bowl',
      steps: [],
      ingredients: [line('rice'), line('egg')],
    })
    render(<ScreenWithAdd store={store} inventory={inventory} />)
    const card = await screen.findByRole('button', { name: /Rice bowl/ })
    expect(await within(card).findByText('Have 1 of 2')).toHaveClass('tone-warn')
    expect(within(card).getByText('RB')).toBeInTheDocument()
  })

  it('counts a remembered match as in stock in the list and on the recipe', async () => {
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
    render(<ScreenWithAdd store={store} inventory={inventory} />)
    const card = await screen.findByRole('button', { name: /Loaf/ })
    expect(await within(card).findByText('Have the one ingredient')).toBeInTheDocument()

    await userEvent.click(card)
    expect(await screen.findByText('In stock')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add missing to list' })).toBeDisabled()
  })

  it('shows what is left in stock right after cooking', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const inventory = new LocalInventoryStore(window.localStorage, 'test')
    const flour = await inventory.addProduct({ name: 'Flour', category: 'dry_goods', brand: null })
    await inventory.addBatch({
      productId: flour.id,
      quantity: 800,
      unit: 'g',
      location: 'pantry',
      expiryDate: null,
    })
    await store.saveRecipe(null, {
      title: 'Loaf',
      steps: [],
      ingredients: [{ name: 'flour', amount: 500, unit: 'g', note: null }],
    })
    render(<ScreenWithAdd store={store} inventory={inventory} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Loaf/ }))
    expect(await screen.findByText('In stock')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Mark as cooked' }))
    await user.click(screen.getByRole('button', { name: /Next/ }))
    await user.click(screen.getByRole('button', { name: 'Confirm and save cook' }))
    // 300 g left of the 500 g it needs.
    expect(await screen.findByText('Not enough')).toBeInTheDocument()
  })
})
