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
const sheet = () => within(screen.getByRole('dialog'))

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

  it('adds a section with the ticked ingredients to a recipe without any', async () => {
    const plain = cake.ingredients.map((i) => ({ ...i, section: null }))
    const { user, press, saved, onUnsaved } = setup({ ...cake, ingredients: plain })
    expect(groups()).toEqual([])
    await press('Add section')
    expect(sheet().getByLabelText('Name')).toHaveFocus()
    await user.click(sheet().getByRole('button', { name: 'Add section' }))
    expect(sheet().getByRole('alert')).toHaveTextContent('Enter a name for the section.')
    await user.click(sheet().getByRole('checkbox', { name: '150 g sugar' }))
    await user.click(sheet().getByRole('checkbox', { name: '3 eggs' }))
    // Return in the name saves the section, not the recipe.
    await user.type(sheet().getByLabelText('Name'), ' Curd {Enter}')
    expect(screen.queryByRole('dialog')).toBeNull()
    // Only the sections changed.
    expect(onUnsaved).toHaveBeenLastCalledWith('changed')
    expect(await saved()).toEqual(['sugar: Curd', 'eggs: Curd', 'flour: -', 'mint: -'])
  })

  it('renames a section, moves ingredients in and out, and refuses a name in use', async () => {
    const { user, press, saved } = setup(cake)
    await press('Edit section Batter')
    expect(sheet().getByRole('checkbox', { name: '200 g flour' })).toBeChecked()
    await user.click(sheet().getByRole('checkbox', { name: '3 eggs In Curd' }))
    await user.click(sheet().getByRole('checkbox', { name: '200 g flour' }))
    await user.clear(sheet().getByLabelText('Name'))
    await user.type(sheet().getByLabelText('Name'), 'curd')
    await user.click(sheet().getByRole('button', { name: 'Save section' }))
    expect(sheet().getByRole('alert')).toHaveTextContent('already a section called Curd')
    await user.clear(sheet().getByLabelText('Name'))
    await user.type(sheet().getByLabelText('Name'), 'Sponge')
    await user.click(sheet().getByRole('button', { name: 'Save section' }))
    expect(await saved()).toEqual(['sugar: Curd', 'eggs: Sponge', 'flour: -', 'mint: -'])
  })

  it('removes a section but not its ingredients, and saves no empty one', async () => {
    const { user, press, saved } = setup(cake)
    await press('Edit section Curd')
    await user.click(sheet().getByRole('button', { name: 'Remove section' }))
    await press('Add section')
    await user.type(sheet().getByLabelText('Name'), 'Topping')
    await user.click(sheet().getByRole('button', { name: 'Add section' }))
    expect(groups()).toEqual(['Not in a section', 'Batter', 'Not in a section', 'Topping'])
    expect(await saved()).toEqual(['sugar: -', 'eggs: -', 'flour: Batter', 'mint: -'])
  })
})
