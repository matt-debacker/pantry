import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { defaultExpiryDate } from '@shelftotable/core/inventory/dates'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import type { SuggestClient, SuggestResult } from '@shelftotable/core/recipes/suggestClient'
import { loadOwnTags, saveOwnTags } from '../../src/recipes/ownTags'
import { ScreenWithAdd } from './ScreenWithAdd'

const pie = (title = 'Spinach pie'): SuggestResult => ({
  recipes: [
    {
      title,
      description: 'Crisp and green.',
      ingredients: [
        { name: 'Spinach', amount: 200, unit: 'g', note: 'chopped' },
        { name: 'Feta', amount: 100, unit: 'g', note: null },
      ],
      steps: ['Mix it.', 'Bake for 30 minutes.'],
    },
  ],
})

/** Opens "What can I cook?" for a household with spinach, no recipes and a stand-in for Claude. */
async function open({
  on = true,
  answer = pie(),
  stocked = true,
  tags = [],
}: { on?: boolean | Error; answer?: SuggestResult; stocked?: boolean; tags?: string[] } = {}) {
  window.localStorage.clear()
  saveOwnTags('', tags)
  const store = new LocalRecipeStore(window.localStorage, 'test')
  const inventory = new LocalInventoryStore(window.localStorage, 'test')
  if (stocked) {
    const product = await inventory.addProduct({ name: 'Spinach', category: 'other', brand: null })
    await inventory.addBatch({
      productId: product.id,
      quantity: 500,
      unit: 'g',
      location: 'fridge',
      expiryDate: defaultExpiryDate(1),
    })
  }
  const suggest = {
    isOn: vi.fn(async () => {
      if (on instanceof Error) throw on
      return on
    }),
    setOn: vi.fn<SuggestClient['setOn']>(async () => {}),
    suggest: vi.fn<SuggestClient['suggest']>(async () => answer),
  }
  const user = userEvent.setup()
  render(<ScreenWithAdd store={store} inventory={inventory} suggest={suggest} />)
  await user.click(await screen.findByRole('tab', { name: 'What can I cook?' }))
  return { store, suggest, user }
}

/** Opens the sheet of tags from the row that says what is picked. */
const openTags = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(await screen.findByRole('button', { name: /^Tags / }))

const done = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Done' }))

const askButton = () => screen.findByRole('button', { name: 'Suggest something new' })

describe('New recipe ideas', () => {
  it('asks nothing until it is turned on and the button is pressed', async () => {
    const { suggest, user } = await open({ on: false })
    await user.click(await screen.findByRole('button', { name: 'Go to Household' }))
    const toggle = await screen.findByRole('checkbox', { name: 'Use AI for recipes and receipts' })
    expect(screen.getByText(/sends Anthropic/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Suggest something new' })).not.toBeInTheDocument()

    await user.click(toggle)
    expect(suggest.setOn).toHaveBeenCalledWith(true)
    const ask = await askButton()
    expect(suggest.suggest).not.toHaveBeenCalled()
    await user.dblClick(ask)
    expect(await screen.findByText('Crisp and green.')).toBeInTheDocument()
    expect(screen.getByText('Uses up Spinach, need to buy Feta')).toBeInTheDocument()
  })

  it('pays for one call when the button is tapped twice', async () => {
    const { suggest, user } = await open()
    let answer: (result: SuggestResult) => void = () => {}
    suggest.suggest.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await user.dblClick(await askButton())
    expect(suggest.suggest).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/Claude is writing recipes/)).toBeInTheDocument()
    answer(pie())
    expect(await screen.findByText('Spinach pie')).toBeInTheDocument()
  })

  it('sends tags of your own, and remembers them until they are removed', async () => {
    const { suggest, user } = await open()
    await openTags(user)
    const box = await screen.findByRole('textbox', { name: 'Your own tag' })
    await user.type(box, ' Thai {Enter}')
    // One that is already there is not added again.
    await user.type(box, 'Quick{Enter}')
    await user.type(box, 'thai{Enter}')
    expect(screen.getAllByRole('listitem').map((tag) => tag.textContent)).toEqual(['Thai', 'Quick'])
    await done(user)
    expect(screen.getByRole('button', { name: 'Tags Thai, Quick' })).toBeInTheDocument()
    await user.click(await askButton())
    expect(suggest.suggest).toHaveBeenLastCalledWith(
      expect.objectContaining({ styles: ['Thai', 'Quick'] }),
    )
    expect(loadOwnTags('')).toEqual(['Thai', 'Quick'])

    await openTags(user)
    await user.click(screen.getByRole('button', { name: 'Remove tag Thai' }))
    expect(screen.queryByRole('button', { name: 'Remove tag Thai' })).not.toBeInTheDocument()
    expect(loadOwnTags('')).toEqual(['Quick'])
    await done(user)
    await user.click(screen.getByRole('button', { name: 'Suggest something else' }))
    expect(suggest.suggest).toHaveBeenLastCalledWith(expect.objectContaining({ styles: ['Quick'] }))
  })

  it('keeps the input focused after adding a tag, so the keyboard stays open', async () => {
    const { user } = await open()
    await openTags(user)
    const box = screen.getByRole('textbox', { name: 'Your own tag' })
    await user.type(box, 'Thai')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(box).toHaveFocus()
    await user.type(box, 'Soup{Enter}')
    expect(box).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Remove tag Soup' })).toBeInTheDocument()
  })

  it('keeps a tag that was typed but not added when the sheet is done', async () => {
    const { user } = await open()
    await openTags(user)
    await user.type(screen.getByRole('textbox', { name: 'Your own tag' }), 'Thai')
    await done(user)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tags Thai' })).toBeInTheDocument()
  })

  it('applies the tags saved on the device after reopening', async () => {
    const { suggest, user } = await open({ tags: ['Nut-free', ' Nut-free ', ' ', 'Soup'] })
    expect(await screen.findByRole('button', { name: 'Tags Nut-free, Soup' })).toBeInTheDocument()
    await user.click(await askButton())
    expect(suggest.suggest).toHaveBeenLastCalledWith(
      expect.objectContaining({ styles: ['Nut-free', 'Soup'] }),
    )
  })

  it('stops taking tags once there are ten', async () => {
    const { user } = await open({ tags: Array.from({ length: 12 }, (_, i) => `Tag ${i}`) })
    await openTags(user)
    expect(await screen.findAllByRole('button', { name: /^Remove tag/ })).toHaveLength(10)
    expect(screen.queryByRole('textbox', { name: 'Your own tag' })).not.toBeInTheDocument()
  })

  it('sends the tags, and the titles to avoid when asked again', async () => {
    const { suggest, user } = await open({ tags: ['Quick'] })
    await user.click(await askButton())
    expect(suggest.suggest).toHaveBeenLastCalledWith(
      expect.objectContaining({ styles: ['Quick'], avoid: [] }),
    )
    await openTags(user)
    await user.click(screen.getByRole('button', { name: 'Remove tag Quick' }))
    await done(user)
    suggest.suggest.mockResolvedValue(pie('Spinach soup'))
    await user.click(await screen.findByRole('button', { name: 'Suggest something else' }))
    expect(suggest.suggest).toHaveBeenLastCalledWith(
      expect.objectContaining({ styles: [], avoid: ['Spinach pie'] }),
    )
    expect(await screen.findByText('Spinach soup')).toBeInTheDocument()
    expect(screen.queryByText('Spinach pie')).not.toBeInTheDocument()
  })

  it('saves an idea only on Save, and moves its shopping items to the recipe', async () => {
    const { store, user } = await open()
    await user.click(await askButton())
    await user.click(
      await screen.findByRole('button', { name: 'Add missing to list: Spinach pie' }),
    )
    expect(
      await screen.findByRole('button', { name: 'On the shopping list: Spinach pie' }),
    ).toBeDisabled()
    expect(await store.listShoppingList()).toMatchObject([{ name: 'Feta', recipeId: null }])

    // It opens to read, not as a form.
    await user.click(screen.getByRole('button', { name: /Crisp and green/ }))
    expect(screen.getByRole('note')).toHaveTextContent('nobody has tested it')
    expect(screen.getByText('200 g Spinach, chopped')).toBeInTheDocument()
    expect(screen.getByText('Have 1 of 2')).toBeInTheDocument()
    expect(screen.getByText('Bake for 30 minutes.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark as cooked' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'On the shopping list' })).toBeDisabled()

    // Cancelling an edit goes back to the idea.
    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))
    expect(screen.getByText(/nobody has tested it/)).toBeInTheDocument()
    expect(screen.getByLabelText('Steps, one per line')).toHaveValue(
      'Mix it.\nBake for 30 minutes.',
    )
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('article', { name: 'Spinach pie' })).toBeInTheDocument()
    expect(await store.listRecipes()).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByText('Drafted by AI')).toBeInTheDocument()

    // Still there after an edit, on the recipe and in the list.
    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))
    await user.type(screen.getByLabelText('Title'), ' for two')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByText('Drafted by AI')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to recipes' }))
    await user.click(screen.getByRole('tab', { name: 'All recipes' }))
    expect(screen.getByRole('button', { name: /Spinach pie for two.*Drafted by AI/ })).toBeVisible()
    await user.click(screen.getByRole('tab', { name: 'What can I cook?' }))
    const [saved] = await store.listRecipes()
    expect(saved).toMatchObject({ title: 'Spinach pie for two', source: 'ai' })
    expect(await store.listShoppingList()).toMatchObject([{ name: 'Feta', recipeId: saved.id }])
    // It is a saved recipe now, so it is only in the ranking.
    expect(screen.queryByText('Crisp and green.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Spinach pie.*Not cooked yet/ })).toBeInTheDocument()
  })

  it('saves an idea from its edit form', async () => {
    const { store, user } = await open()
    await user.click(await askButton())
    await user.click(await screen.findByRole('button', { name: /Crisp and green/ }))
    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))
    await user.type(screen.getByLabelText('Title'), ' for two')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('article', { name: 'Spinach pie for two' })).toBeInTheDocument()
    expect(await store.listRecipes()).toMatchObject([{ source: 'ai' }])
  })

  it('goes back to the list when an idea is not for tonight, with Undo', async () => {
    const { user } = await open()
    await user.click(await askButton())
    await user.click(await screen.findByRole('button', { name: /Crisp and green/ }))
    await user.click(screen.getByRole('button', { name: 'Feedback' }))
    await user.click(await screen.findByRole('button', { name: /Not tonight/ }))
    expect(await screen.findByText('Spinach pie is hidden until tomorrow')).toBeInTheDocument()
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.queryByText('Crisp and green.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Crisp and green.')).toBeInTheDocument()
  })

  it('lists a similar ingredient from an idea, and moves it to the recipe on Save', async () => {
    const { store, user } = await open({
      answer: {
        recipes: [
          {
            title: 'Greens',
            description: 'Wilted.',
            ingredients: [{ name: 'Baby spinach', amount: 100, unit: 'g', note: null }],
            steps: ['Wilt it.'],
          },
        ],
      },
    })
    await user.click(await askButton())
    await user.click(await screen.findByRole('button', { name: /Wilted/ }))
    await user.click(screen.getByRole('button', { name: 'Add Baby spinach to shopping list' }))
    expect(await screen.findByRole('button', { name: /Add Baby spinach/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    await screen.findByRole('button', { name: 'Mark as cooked' })
    const [saved] = await store.listRecipes()
    expect(await store.listShoppingList()).toMatchObject([
      { name: 'Baby spinach', recipeId: saved.id },
    ])
  })

  it.each([
    ['unavailable', /Try again in a moment/],
    ['daily_cap', /Try again tomorrow/],
  ] as const)('says so on %s and can ask again', async (error, note) => {
    const { user } = await open({ answer: { error } })
    await user.click(await askButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(note)
    expect(await askButton()).toBeEnabled()
  })

  it('points to the setting when someone else turned it off', async () => {
    const { user } = await open({ answer: { error: 'ai_off' } })
    await user.click(await askButton())
    expect(await screen.findByRole('button', { name: 'Go to Household' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Suggest something new' })).not.toBeInTheDocument()
  })

  it('has nothing to ask with an empty pantry', async () => {
    await open({ stocked: false })
    expect(await askButton()).toBeDisabled()
    expect(screen.getByText('Add food to the pantry first.')).toBeInTheDocument()
  })

  it('shows only the ranking when the setting was never read', async () => {
    await open({ on: new Error('no column') })
    expect(await screen.findByText(/Nothing in your recipes is close/)).toBeInTheDocument()
    expect(screen.queryByText('New recipe ideas')).not.toBeInTheDocument()
  })

  it('keeps ideas on screen when the setting cannot be read again', async () => {
    const { suggest, user } = await open()
    await user.click(await askButton())
    await screen.findByText('Crisp and green.')
    suggest.isOn.mockRejectedValue(new Error('Offline'))
    await user.click(screen.getByRole('tab', { name: 'All recipes' }))
    await user.click(screen.getByRole('tab', { name: 'What can I cook?' }))
    expect(await screen.findByText('Crisp and green.')).toBeInTheDocument()
  })

  it('still saves the recipe once when its shopping items cannot be moved', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { store, user } = await open()
    await user.click(await askButton())
    await user.click(
      await screen.findByRole('button', { name: 'Add missing to list: Spinach pie' }),
    )
    await screen.findByRole('button', { name: 'On the shopping list: Spinach pie' })
    vi.spyOn(store, 'removeShoppingItems').mockRejectedValue(new Error('Offline'))
    await user.click(screen.getByRole('button', { name: /Crisp and green/ }))
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('button', { name: 'Back to recipes' })).toBeInTheDocument()
    expect(await store.listRecipes()).toHaveLength(1)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('keeps the setting and says so when it cannot be saved', async () => {
    const { suggest, user } = await open({ on: false })
    suggest.setOn.mockRejectedValue(new Error('Offline'))
    await user.click(await screen.findByRole('button', { name: 'Go to Household' }))
    await user.click(
      await screen.findByRole('checkbox', { name: 'Use AI for recipes and receipts' }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not change the AI setting')
    expect(
      screen.getByRole('checkbox', { name: 'Use AI for recipes and receipts' }),
    ).not.toBeChecked()
  })
})
