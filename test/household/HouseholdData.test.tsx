import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../../src/App'
import { LocalInventoryStore, type InventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore, type RecipeStore } from '@shelftotable/core/recipes/store'

/** The app over local stores that can send live sync events, with their loads counted. */
function setup() {
  window.localStorage.clear()
  const store: InventoryStore = new LocalInventoryStore(window.localStorage, 'test')
  const recipeStore: RecipeStore = new LocalRecipeStore(window.localStorage, 'test')
  const live = { stock: () => {}, recipes: () => {} }
  store.subscribe = vi.fn((onChange: () => void) => {
    live.stock = onChange
    return () => {}
  })
  recipeStore.subscribe = vi.fn((onChange: () => void) => {
    live.recipes = onChange
    return () => {}
  })
  const stockLoads = vi.spyOn(store, 'listBatches')
  const recipeLoads = vi.spyOn(recipeStore, 'listRecipes')
  const show = () => render(<App store={store} recipeStore={recipeStore} />)
  return { store, recipeStore, live, stockLoads, recipeLoads, show, user: userEvent.setup() }
}

/** Longer than live sync events are gathered for. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 400)))
const goTo = (user: ReturnType<typeof userEvent.setup>, tab: string) =>
  user.click(screen.getByRole('button', { name: tab }))

describe('HouseholdData', () => {
  it('loads and subscribes once, however often the tab changes', async () => {
    const { store, recipeStore, stockLoads, recipeLoads, show, user } = setup()
    await recipeStore.saveRecipe(null, { title: 'Chili', steps: [], ingredients: [] })
    recipeLoads.mockClear()
    show()
    await goTo(user, 'Recipes')
    await user.click(await screen.findByRole('button', { name: /Chili/ }))
    await goTo(user, 'Shopping')
    await goTo(user, 'Pantry')
    await goTo(user, 'Recipes')
    expect(await screen.findByRole('article', { name: 'Chili' })).toBeInTheDocument()

    expect(stockLoads).toHaveBeenCalledTimes(1)
    expect(recipeLoads).toHaveBeenCalledTimes(1)
    expect(store.subscribe).toHaveBeenCalledTimes(1)
    expect(recipeStore.subscribe).toHaveBeenCalledTimes(1)
  })

  it('reloads once for a burst of live sync events', async () => {
    const { live, recipeLoads, stockLoads, show } = setup()
    show()
    await screen.findByText(/Your pantry is empty/)
    for (let i = 0; i < 10; i++) live.recipes()
    await settle()
    expect(recipeLoads).toHaveBeenCalledTimes(2)
    expect(stockLoads).toHaveBeenCalledTimes(1)
  })

  it('reloads when the app comes back into view, and stays quiet if that fails', async () => {
    const { stockLoads, show } = setup()
    show()
    await screen.findByText(/Your pantry is empty/)
    stockLoads.mockRejectedValueOnce(new Error('Offline'))
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect(stockLoads).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('still shows a change when a background reload started after it fails', async () => {
    const { store, live, stockLoads, show } = setup()
    show()
    await screen.findByText(/Your pantry is empty/)
    const milk = await store.addProduct({ name: 'Milk', category: 'dairy', brand: null })
    await store.addBatch({
      productId: milk.id,
      quantity: 1,
      unit: 'L',
      location: 'fridge',
      expiryDate: null,
    })
    const batches = await store.listBatches()
    let finishFirst = () => {}
    stockLoads.mockImplementationOnce(
      () => new Promise((resolve) => (finishFirst = () => resolve(batches))),
    )
    stockLoads.mockRejectedValueOnce(new Error('Offline'))
    live.stock()
    await settle()
    live.stock()
    await settle()
    finishFirst()
    expect(await screen.findByRole('heading', { name: 'Milk' })).toBeInTheDocument()
  })

  it('reloads the recipes after a change fails, and says so only on that tab', async () => {
    const { recipeStore, show, user } = setup()
    show()
    await goTo(user, 'Shopping')
    await screen.findByText(/The list is empty/)
    // Someone else added milk, and this phone hasn't heard yet.
    await recipeStore.addToShoppingList([
      { name: 'milk', amount: null, unit: null, recipeId: null },
    ])
    recipeStore.addToShoppingList = () => Promise.reject(new Error('Offline'))
    await user.type(screen.getByLabelText('Item to buy'), 'bread{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    expect(screen.getByRole('checkbox', { name: 'milk' })).toBeInTheDocument()

    await goTo(user, 'Recipes')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('offers Try again on the Pantry tab when loading fails', async () => {
    const { stockLoads, show, user } = setup()
    stockLoads.mockRejectedValueOnce(new Error('Offline'))
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/Your pantry is empty/)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })
})
