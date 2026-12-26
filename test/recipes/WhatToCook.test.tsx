import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { defaultExpiryDate } from '@shelftotable/core/inventory/dates'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import type { SuggestClient, SuggestResult } from '@shelftotable/core/recipes/suggestClient'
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

describe('AI suggestions', () => {
  const suggestion = (recipeId: string, reason: string) => ({
    recipeId,
    title: 'Any',
    usesIngredients: [],
    missingIngredients: [],
    usesExpiring: [],
    swaps: [],
    reason,
  })

  /** Opens "What can I cook?" with a stand-in for the function's client. */
  async function open(on: boolean, answer: (ids: Map<string, string>) => SuggestResult) {
    const { store, inventory, user } = await setup()
    const ids = new Map((await store.listRecipes()).map((r) => [r.title, r.id]))
    const suggest = {
      isOn: vi.fn(async () => on),
      setOn: vi.fn<SuggestClient['setOn']>(async () => {}),
      suggest: vi.fn<SuggestClient['suggest']>(async () => answer(ids)),
    }
    render(<ScreenWithAdd store={store} inventory={inventory} suggest={suggest} />)
    await user.click(await screen.findByRole('button', { name: 'What can I cook?' }))
    return { suggest, user }
  }

  it('asks nothing until the household turns it on', async () => {
    const { suggest, user } = await open(false, (ids) => ({
      suggestions: [suggestion(ids.get('Plain rice')!, 'Quick and easy.')],
    }))
    const toggle = await screen.findByRole('checkbox', { name: 'AI suggestions' })
    expect(toggle).not.toBeChecked()
    expect(screen.getByText(/to Anthropic/)).toBeInTheDocument()
    expect(suggest.suggest).not.toHaveBeenCalled()

    await user.click(toggle)
    expect(suggest.setOn).toHaveBeenCalledWith(true)
    expect(await screen.findByText('Quick and easy.')).toBeInTheDocument()
  })

  it('shows Claude’s picks first with its reasons, dropping recipes it made up', async () => {
    const { suggest } = await open(true, (ids) => ({
      suggestions: [
        suggestion('made-up', 'Not a real one.'),
        suggestion(ids.get('Plain rice')!, 'Quick and easy.'),
        suggestion(ids.get('Plain rice')!, 'Said twice.'),
      ],
    }))
    const picks = await screen.findByRole('region', { name: 'Claude’s picks' })
    expect(within(picks).getAllByRole('listitem')).toHaveLength(1)
    expect(picks).toHaveTextContent('Quick and easy.')
    expect(picks).toHaveTextContent('Everything is in stock')
    // The rest of the ranking stays below, and nothing is listed twice.
    expect(screen.getAllByRole('button', { name: /Plain rice/ })).toHaveLength(1)
    expect(screen.getByText('Spinach pie')).toBeInTheDocument()
    expect(screen.queryByText('Not a real one.')).not.toBeInTheDocument()
    expect(suggest.suggest).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['unavailable', /unavailable right now/],
    ['daily_cap', /used all your AI suggestions/],
  ] as const)('keeps the ranking with a note on %s', async (error, note) => {
    await open(true, () => ({ error }))
    expect(await screen.findByText(note)).toBeInTheDocument()
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2)
  })

  it('says so when Claude answers without a usable pick', async () => {
    await open(true, () => ({ suggestions: [suggestion('made-up', 'Not a real one.')] }))
    expect(await screen.findByText(/no picks this time/)).toBeInTheDocument()
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2)
  })

  it('keeps the setting and says so when it cannot be saved', async () => {
    const { suggest, user } = await open(false, () => ({ suggestions: [] }))
    suggest.setOn.mockRejectedValue(new Error('Offline'))
    await user.click(await screen.findByRole('checkbox', { name: 'AI suggestions' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not change the AI setting')
    expect(screen.getByRole('checkbox', { name: 'AI suggestions' })).not.toBeChecked()
  })
})
