import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BUILT_IN_UNITS } from '../../src/inventory/reference'
import { LocalInventoryStore } from '../../src/inventory/store'
import { RecipeView } from '../../src/recipes/RecipeView'
import type { Cook, Recipe } from '../../src/recipes/types'

const recipe: Recipe = {
  id: 'r1',
  title: 'Pancakes',
  steps: ['Mix', 'Fry'],
  ingredients: [
    { name: 'flour', amount: 2, unit: 'cups', note: 'sifted' },
    { name: 'eggs', amount: 2, unit: null, note: null },
  ],
  sourceUrl: null,
  createdAt: '',
  updatedAt: '',
}

const cook: Cook = {
  id: 'c1',
  recipeId: 'r1',
  cookedOn: '2026-12-01',
  rating: 4,
  notes: 'Fluffy',
  cookedBy: null,
  createdAt: '2026-12-01T12:00:00Z',
}

async function setup(cooks: Cook[] = [], shown: Recipe = recipe, added = true) {
  window.localStorage.clear()
  const inventory = new LocalInventoryStore(window.localStorage, 'view-test')
  const flour = await inventory.addProduct({ name: 'Flour', brand: null, category: 'dry_goods' })
  await inventory.addBatch({
    productId: flour.id,
    quantity: 5,
    unit: 'cups',
    location: 'pantry',
    expiryDate: null,
  })
  const props = {
    onBack: vi.fn(),
    onEdit: vi.fn(),
    onAddToList: vi.fn(async () => added),
  }
  render(
    <RecipeView
      recipe={shown}
      cooks={cooks}
      units={BUILT_IN_UNITS}
      inventory={inventory}
      {...props}
    />,
  )
  return { props, user: userEvent.setup() }
}

describe('RecipeView', () => {
  it('shows which ingredients are in stock and adds the missing ones to the list', async () => {
    const { props, user } = await setup()
    const flour = (await screen.findByText('2 cups flour, sifted')).closest('li')!
    expect(await within(flour).findByText('In stock')).toBeInTheDocument()
    const eggs = screen.getByText('2 eggs').closest('li')!
    expect(within(eggs).getByText('Missing')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add missing to shopping list' }))
    expect(props.onAddToList).toHaveBeenCalledWith([
      { name: 'eggs', amount: 2, unit: null, recipeId: 'r1' },
    ])
    expect(screen.getByRole('status')).toHaveTextContent('Added 1 item to the shopping list.')
    // Added once: the button can't add the same items again.
    expect(screen.getByRole('button', { name: 'Added to shopping list' })).toBeDisabled()
    expect(props.onAddToList).toHaveBeenCalledTimes(1)
  })

  it('shows the steps in order and the cook summary', async () => {
    await setup([cook])
    expect(await screen.findByText(/^Cooked once/)).toBeInTheDocument()
    const steps = screen.getByRole('heading', { name: 'Steps' }).nextElementSibling!
    expect(
      within(steps as HTMLElement)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Mix', 'Fry'])
  })

  it('adds the shortfall of an ingredient there is not enough of', async () => {
    const short = {
      ...recipe,
      ingredients: [{ name: 'flour', amount: 8, unit: 'cups', note: null }],
    }
    const { props, user } = await setup([], short)
    const row = (await screen.findByText('8 cups flour')).closest('li')!
    expect(await within(row).findByText('Not enough')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add missing to shopping list' }))
    expect(props.onAddToList).toHaveBeenCalledWith([
      { name: 'flour', amount: 3, unit: 'cups', recipeId: 'r1' },
    ])
  })

  it('shows no message and allows another try when adding fails', async () => {
    const { user } = await setup([], recipe, false)
    await user.click(await screen.findByRole('button', { name: 'Add missing to shopping list' }))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add missing to shopping list' })).toBeEnabled()
  })

  it('disables the button when nothing is missing', async () => {
    const stocked = { ...recipe, ingredients: [recipe.ingredients[0]] }
    await setup([], stocked)
    await screen.findByText('In stock')
    expect(screen.getByRole('button', { name: 'Add missing to shopping list' })).toBeDisabled()
  })
})
