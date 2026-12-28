import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import type { Recipe, RecipeInput } from '@shelftotable/core/recipes/types'
import { RecipeForm } from '../../src/recipes/RecipeForm'

const line = (name: string, amount: number | null, section: string | null) => ({
  name,
  amount,
  unit: amount && name !== 'eggs' ? 'g' : null,
  note: null,
  section,
})

const cake: Recipe = {
  id: 'r1',
  title: 'Lemon cake',
  steps: [],
  ingredients: [
    line('sugar', 150, 'Curd'),
    line('eggs', 3, 'Curd'),
    line('flour', 200, 'Batter'),
    line('mint', null, null),
  ],
  sourceUrl: null,
  createdAt: '',
  updatedAt: '',
}

function setup(initial?: Recipe) {
  const onSubmit = vi.fn<(input: RecipeInput) => void>()
  const onUnsaved = vi.fn()
  render(
    <RecipeForm
      units={BUILT_IN_UNITS}
      initial={initial}
      onSubmit={onSubmit}
      saveError={null}
      onCancel={() => {}}
      onUnsaved={onUnsaved}
    />,
  )
  const user = userEvent.setup()
  const press = (name: string) => user.click(screen.getByRole('button', { name }))
  return {
    user,
    press,
    onUnsaved,
    /** Saves, and gives each ingredient as "name: section". */
    saved: async () => {
      await press('Save recipe')
      return onSubmit.mock.lastCall?.[0].ingredients.map((i) => `${i.name}: ${i.section ?? '-'}`)
    },
  }
}

const groups = () =>
  screen.getAllByRole('group').flatMap((group) => group.getAttribute('aria-label') ?? [])

describe('Sections in the recipe form', () => {
  it('groups a recipe by section, and adds an ingredient to one', async () => {
    const { user, saved, onUnsaved } = setup(cake)
    expect(groups()).toEqual(['Curd', 'Batter', 'Not in a section'])
    const curd = within(screen.getByRole('group', { name: 'Curd' }))
    await user.click(curd.getByRole('button', { name: 'Add ingredient' }))
    expect(onUnsaved).toHaveBeenLastCalledWith(null)
    await user.type(curd.getByLabelText('Ingredient 3'), 'salt and pepper')
    // Split here, so an older app that saves the two again finds them by name.
    expect(await saved()).toEqual([
      'sugar: Curd',
      'eggs: Curd',
      'salt: Curd',
      'pepper: Curd',
      'flour: Batter',
      'mint: -',
    ])
  })
})
