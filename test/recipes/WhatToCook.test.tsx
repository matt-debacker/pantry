import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { defaultExpiryDate } from '@shelftotable/core/inventory/dates'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import { ScreenWithAdd } from './ScreenWithAdd'

async function setup() {
  window.localStorage.clear()
  const store = new LocalRecipeStore(window.localStorage, 'test')
  const inventory = new LocalInventoryStore(window.localStorage, 'test')
  const stock = async (name: string, expiryDate: string | null) => {
    const product = await inventory.addProduct({ name, category: 'other', brand: null })
    await inventory.addBatch({
      productId: product.id,
      quantity: 500,
      unit: 'g',
      location: 'fridge',
      expiryDate,
    })
  }
  const save = (title: string, ...names: string[]) =>
    store.saveRecipe(null, {
      title,
      steps: [],
      ingredients: names.map((name) => ({ name, amount: 100, unit: 'g', note: null })),
    })
  await stock('Rice', null)
  await stock('Spinach', defaultExpiryDate(1))
  await save('Plain rice', 'rice')
  await save('Spinach pie', 'spinach', 'feta')
  await save('Beef stew', 'beef', 'leek')
  return { store, inventory, user: userEvent.setup() }
}

describe('What can I cook?', () => {
  it('ranks recipes with a reason and returns to the ranking from a recipe', async () => {
    const { store, inventory, user } = await setup()
    render(<ScreenWithAdd store={store} inventory={inventory} />)
    await user.click(await screen.findByRole('button', { name: 'What can I cook?' }))

    const cards = within(await screen.findByRole('list')).getAllByRole('listitem')
    expect(cards).toHaveLength(2)
    expect(cards[0]).toHaveTextContent('Uses up Spinach, need to buy feta')
    expect(cards[1]).toHaveTextContent('Everything is in stock')

    await user.click(within(cards[1]).getByRole('button', { name: /Plain rice/ }))
    await user.click(screen.getByRole('button', { name: 'Back to recipes' }))
    expect(screen.getByRole('button', { name: 'What can I cook?' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await user.click(screen.getByRole('button', { name: 'All recipes' }))
    expect(screen.getByRole('button', { name: /Beef stew/ })).toBeInTheDocument()
  })

  it('adds what is missing to the shopping list once', async () => {
    const { store, inventory, user } = await setup()
    render(<ScreenWithAdd store={store} inventory={inventory} />)
    await user.click(await screen.findByRole('button', { name: 'What can I cook?' }))
    await user.dblClick(
      await screen.findByRole('button', { name: 'Add missing to list: Spinach pie' }),
    )

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Spinach pie: Added 1 item to the shopping list.',
    )
    expect(screen.getByRole('button', { name: 'On the shopping list: Spinach pie' })).toBeDisabled()
    expect(await store.listShoppingList()).toMatchObject([{ name: 'feta', amount: 100, unit: 'g' }])
  })

  it('shows an error instead of a ranking when the inventory cannot load', async () => {
    const { store, inventory, user } = await setup()
    vi.spyOn(inventory, 'listBatches').mockRejectedValue(new Error('Offline'))
    render(<ScreenWithAdd store={store} inventory={inventory} />)
    await user.click(await screen.findByRole('button', { name: 'What can I cook?' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
  })
})
