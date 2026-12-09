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

async function setup(cooks: Cook[] = []) {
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
    onLogCook: vi.fn(async () => true),
    onRemoveCook: vi.fn(),
    onAddToList: vi.fn(async () => true),
  }
  render(
    <RecipeView
      recipe={recipe}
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
  })

  it('logs a cook with date, rating and notes', async () => {
    const { props, user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Mark as cooked' }))
    const form = screen.getByRole('form', { name: 'Log a cook' })
    const date = within(form).getByLabelText('Date cooked')
    expect(date).not.toHaveValue('')
    await user.clear(date)
    await user.type(date, '2026-12-08')
    await user.click(within(form).getByRole('button', { name: '5 stars' }))
    await user.type(within(form).getByLabelText('Notes'), 'Great')
    await user.click(within(form).getByRole('button', { name: 'Save cook' }))

    expect(props.onLogCook).toHaveBeenCalledWith({
      recipeId: 'r1',
      cookedOn: '2026-12-08',
      rating: 5,
      notes: 'Great',
    })
    expect(screen.queryByRole('form', { name: 'Log a cook' })).not.toBeInTheDocument()
  })

  it('lists past cooks and the steps', async () => {
    const { props, user } = await setup([cook])
    expect(await screen.findByLabelText('4 of 5 stars')).toBeInTheDocument()
    expect(screen.getByText('Fluffy')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toContain('Fry')

    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: /Delete cook on/ }))
    expect(props.onRemoveCook).toHaveBeenCalledWith('c1')
  })
})
