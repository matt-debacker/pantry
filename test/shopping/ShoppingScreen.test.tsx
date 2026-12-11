import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '../../src/inventory/store'
import { LocalRecipeStore } from '../../src/recipes/store'
import type { ShoppingItemInput } from '../../src/recipes/types'
import { ShoppingScreen } from '../../src/shopping/ShoppingScreen'

/** The screen over a list holding `items`; a recipeId of 'pancakes' is a saved recipe's. */
async function setup(items: ShoppingItemInput[] = []) {
  window.localStorage.clear()
  const store = new LocalRecipeStore(window.localStorage, 'test')
  const inventory = new LocalInventoryStore(window.localStorage, 'test')
  const recipe = await store.saveRecipe(null, { title: 'Pancakes', steps: [], ingredients: [] })
  await store.addToShoppingList(items.map((i) => ({ ...i, recipeId: i.recipeId && recipe.id })))
  render(<ShoppingScreen store={store} inventory={inventory} />)
  return { store, recipe, user: userEvent.setup() }
}

describe('ShoppingScreen', () => {
  it('adds a one-off item and shows recipe items with their recipe', async () => {
    const { user } = await setup([{ name: 'flour', amount: 2, unit: 'cups', recipeId: 'pancakes' }])

    await user.type(await screen.findByLabelText('Item to buy'), '  bread {Enter}')
    const list = await screen.findByRole('list', { name: 'To buy' })
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['2 cups flourFor Pancakes', 'bread'])
    expect(screen.getByLabelText('Item to buy')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
  })

  it('checks items off into Bought, back again, and clears them', async () => {
    const { store, user } = await setup([
      { name: 'milk', amount: null, unit: null, recipeId: null },
      { name: 'yogurt', amount: null, unit: null, recipeId: null },
    ])
    await user.click(await screen.findByRole('checkbox', { name: 'milk' }))
    const bought = await screen.findByRole('list', { name: 'Bought' })
    expect(within(bought).getByRole('checkbox', { name: 'milk' })).toBeChecked()

    await user.click(screen.getByRole('checkbox', { name: 'yogurt' }))
    expect(await screen.findByText('Everything is bought.')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'yogurt' }))
    expect(await screen.findByRole('list', { name: 'To buy' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear bought' }))
    expect(await store.listShoppingList()).toMatchObject([{ name: 'yogurt' }])
    expect(screen.queryByRole('list', { name: 'Bought' })).not.toBeInTheDocument()
  })

  it('checks and removes a merged line as one', async () => {
    const { store, user } = await setup([
      { name: 'egg', amount: 2, unit: null, recipeId: 'pancakes' },
      { name: 'egg', amount: 1, unit: null, recipeId: null },
    ])
    await user.click(await screen.findByRole('checkbox', { name: /3 egg/ }))
    await screen.findByRole('list', { name: 'Bought' })
    expect((await store.listShoppingList()).every((i) => i.checkedAt !== null)).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Remove 3 egg' }))
    expect(await screen.findByText(/The list is empty/)).toBeInTheDocument()
    expect(await store.listShoppingList()).toEqual([])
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
})
