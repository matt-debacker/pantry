import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import type { ShoppingItem } from '@shelftotable/core/recipes/types'
import { LineForm } from '../../src/shopping/LineForm'
import type { ShoppingLine } from '@shelftotable/core/shopping/lines'

const item = (id: string, amount: number): ShoppingItem => ({
  id,
  name: 'egg',
  amount,
  unit: null,
  recipeId: null,
  checkedAt: null,
  addedBy: null,
  createdAt: '2026-12-10T00:00:00Z',
})
const line = (items: ShoppingItem[]): ShoppingLine => ({
  key: items[0].id,
  items,
  name: 'egg',
  amount: items.reduce((sum, i) => sum + (i.amount ?? 0), 0),
  unit: null,
  recipes: [],
  bought: false,
})

describe('LineForm', () => {
  it('saves only the rows it opened with when another merges in meanwhile', async () => {
    const onSave = vi.fn()
    const props = {
      recipeTitles: new Map(),
      units: BUILT_IN_UNITS,
      saveError: null,
      onDelete: vi.fn(),
    }
    const { rerender } = render(
      <LineForm {...props} line={line([item('a', 2)])} onSave={onSave} onCancel={vi.fn()} />,
    )
    rerender(
      <LineForm
        {...props}
        line={line([item('a', 2), item('b', 6)])}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    )
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSave).toHaveBeenCalledWith([{ id: 'a', edit: { name: 'egg', amount: 2, unit: null } }])
  })

  it('saves once when tapped twice, then can save again if the sheet stays open', async () => {
    let finish: () => void = () => {}
    const onSave = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    render(
      <LineForm
        line={line([item('a', 2)])}
        recipeTitles={new Map()}
        units={BUILT_IN_UNITS}
        saveError={null}
        onSave={onSave}
        onDelete={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Item'), 's')
    await user.dblClick(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSave).toHaveBeenCalledTimes(1)
    for (const name of ['Saving…', 'Cancel', 'Delete']) {
      expect(screen.getByRole('button', { name })).toBeDisabled()
    }

    // The screen closes the sheet only when the save worked, so a failed one ends up here.
    finish()
    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    expect(screen.getByLabelText('Item')).toHaveValue('eggs')
  })
})
