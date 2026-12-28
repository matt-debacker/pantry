import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import type { SuggestClient } from '@shelftotable/core/recipes/suggestClient'
import { ScreenWithAdd } from './ScreenWithAdd'

/** Opens "What can I cook?" with one saved recipe, and one idea from a stand-in for Claude. */
async function open() {
  window.localStorage.clear()
  const store = new LocalRecipeStore(window.localStorage, 'test')
  const inventory = new LocalInventoryStore(window.localStorage, 'test')
  const product = await inventory.addProduct({ name: 'Rice', category: 'other', brand: null })
  await inventory.addBatch({
    productId: product.id,
    quantity: 500,
    unit: 'g',
    location: 'pantry',
    expiryDate: null,
  })
  await store.saveRecipe(null, {
    title: 'Plain rice',
    steps: [],
    ingredients: [{ name: 'Rice', amount: 100, unit: 'g', note: null }],
  })
  const suggest = {
    isOn: vi.fn(async () => true),
    setOn: vi.fn<SuggestClient['setOn']>(async () => {}),
    suggest: vi.fn<SuggestClient['suggest']>(async () => ({
      callId: 'call-1',
      recipes: [
        {
          title: 'Fried rice',
          description: 'Quick and savoury.',
          ingredients: [{ name: 'Rice', amount: 200, unit: 'g', note: null }],
          steps: ['Fry it.'],
        },
      ],
    })),
  }
  const user = userEvent.setup()
  render(<ScreenWithAdd store={store} inventory={inventory} suggest={suggest} />)
  await user.click(await screen.findByRole('tab', { name: 'What can I cook?' }))
  const feedback = async (title: string) => {
    await user.click(await screen.findByRole('button', { name: `Feedback: ${title}` }))
    return within(screen.getByRole('dialog', { name: title }))
  }
  return { store, suggest, user, feedback }
}

describe('Feedback on suggestions', () => {
  it('asks for less like an idea, with a reason, and tells Claude next time', async () => {
    const { store, suggest, user, feedback } = await open()
    await user.click(await screen.findByRole('button', { name: 'Suggest something new' }))
    const sheet = await feedback('Fried rice')
    expect(sheet.queryByRole('button', { name: /Cooked it/ })).not.toBeInTheDocument()

    await user.click(sheet.getByRole('button', { name: 'Less like this' }))
    await user.click(await sheet.findByRole('button', { name: 'Takes too long' }))
    expect(await sheet.findByRole('button', { name: 'Takes too long' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(await store.listFeedback()).toMatchObject([
      { title: 'Fried rice', recipeId: null, kind: 'down', reason: 'too_long' },
    ])

    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Suggest something else' }))
    expect(suggest.suggest.mock.calls[1][0].disliked).toEqual([
      { title: 'Fried rice', reason: 'too_long' },
    ])
  })

  it('takes a mark back when it is tapped again', async () => {
    const { store, user, feedback } = await open()
    const sheet = await feedback('Plain rice')
    const more = sheet.getByRole('button', { name: 'More like this' })
    await user.click(more)
    expect(more).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/You asked for more like this/)).toBeInTheDocument()
    await user.click(more)
    expect(await store.listFeedback()).toEqual([])
  })

  it('hides a recipe for tonight, and Undo brings it back', async () => {
    const { user, feedback } = await open()
    const sheet = await feedback('Plain rice')
    await user.click(sheet.getByRole('button', { name: /Not tonight/ }))
    expect(await screen.findByText('Plain rice is hidden until tomorrow')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Plain rice/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('button', { name: /^Plain rice/ })).toBeInTheDocument()
  })

  it('opens the cook log from "Cooked it"', async () => {
    const { user, feedback } = await open()
    const sheet = await feedback('Plain rice')
    await user.click(sheet.getByRole('button', { name: /Cooked it/ }))
    expect(await screen.findByRole('dialog', { name: 'Log a cook' })).toBeInTheDocument()
  })
})
