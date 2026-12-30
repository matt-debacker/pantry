import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import type { Recipe } from '@shelftotable/core/recipes/types'
import { vi } from 'vitest'
import App from '../src/App'

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: 'u1', email: 'alex@example.com' } } },
      })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}))

vi.mock('@shelftotable/core/household/householdClient', () => ({
  supabaseHouseholdClient: () => ({
    current: async () => ({ id: 'h1', name: 'The Smiths' }),
    create: vi.fn(),
    subscribe: () => () => {},
  }),
}))

vi.mock('@shelftotable/core/recipes/importClient', async (original) => ({
  ...(await original<object>()),
  importRecipeFromLink: async (_client: unknown, sourceUrl: string) => ({
    recipe: { title: 'Pancakes', ingredients: [], steps: [], sourceUrl },
  }),
}))

vi.mock('@shelftotable/core/recipes/suggestClient', async (original) => ({
  ...(await original<object>()),
  supabaseSuggestClient: () => ({
    isOn: async () => true,
    setOn: async () => {},
    suggest: async () => ({
      recipes: [{ title: 'Spinach pie', description: 'Green.', ingredients: [], steps: [] }],
    }),
  }),
}))

/** Opens the Recipes tab for a household with spinach and one saved recipe, Toast. */
async function open() {
  window.localStorage.clear()
  const store = new LocalInventoryStore(window.localStorage, 'test')
  const recipeStore = new LocalRecipeStore(window.localStorage, 'test')
  const spinach = await store.addProduct({ name: 'Spinach', category: 'other', brand: null })
  await store.addBatch({
    productId: spinach.id,
    quantity: 500,
    unit: 'g',
    location: 'fridge',
    expiryDate: null,
  })
  await recipeStore.saveRecipe(null, { title: 'Toast', ingredients: [], steps: [] })
  const user = userEvent.setup()
  // The stores are passed as the signed-in ones, so importing and new ideas are available.
  stores.inventory = store
  stores.recipes = recipeStore
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Recipes' }))
  await screen.findByRole('button', { name: /Toast/ })
  const add = async (name: string) => {
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(
      within(screen.getByRole('dialog', { name: 'Add' })).getByRole('button', { name }),
    )
  }
  const visitPantry = async () => {
    await user.click(screen.getByRole('button', { name: 'Pantry' }))
    expect(screen.getByRole('heading', { name: 'Pantry' })).toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Recipes' }))
  }
  return { user, recipeStore, add, visitPantry }
}

const stores = vi.hoisted(() => ({ inventory: {} as unknown, recipes: {} as unknown }))
vi.mock('@shelftotable/core/inventory/supabaseStore', () => ({
  SupabaseInventoryStore: function () {
    return stores.inventory
  },
}))
vi.mock('@shelftotable/core/recipes/supabaseStore', () => ({
  SupabaseRecipeStore: function () {
    return stores.recipes
  },
}))

const title = () => screen.findByLabelText('Title')

describe('An unsaved recipe', () => {
  const confirm = vi.spyOn(window, 'confirm')
  beforeEach(() => confirm.mockReset().mockReturnValue(false))

  it('is kept while another tab is open, when new', async () => {
    const { user, add, visitPantry } = await open()
    await add('New recipe')
    await user.type(await title(), 'Soup')
    await user.type(screen.getByLabelText('Ingredient 1'), 'Leek')
    await visitPantry()
    expect(await title()).toHaveValue('Soup')
    expect(screen.getByLabelText('Ingredient 1')).toHaveValue('Leek')
    expect(confirm).not.toHaveBeenCalled()
  })

  it('is kept when edited', async () => {
    const { user, visitPantry } = await open()
    await user.click(screen.getByRole('button', { name: /Toast/ }))
    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))
    await user.type(await title(), ' deluxe')
    await visitPantry()
    expect(screen.getByRole('form', { name: 'Edit Toast' })).toBeInTheDocument()
    expect(await title()).toHaveValue('Toast deluxe')
  })

  it('is kept when imported, changed or not', async () => {
    const { user, add, visitPantry } = await open()
    await add('Import from link')
    await user.type(await screen.findByLabelText('Recipe link'), 'https://food.example/p')
    await user.click(screen.getByRole('button', { name: 'Get recipe' }))
    expect(await title()).toHaveValue('Pancakes')
    await visitPantry()
    expect(await title()).toHaveValue('Pancakes')
    await user.type(await title(), ' for two')
    await visitPantry()
    expect(await title()).toHaveValue('Pancakes for two')
  })

  it('is kept when it is a changed idea from Claude', async () => {
    const { user, visitPantry } = await open()
    await user.click(screen.getByRole('tab', { name: 'What can I cook?' }))
    await user.click(await screen.findByRole('button', { name: 'Suggest something new' }))
    await user.click(await screen.findByRole('button', { name: /^Spinach pie/ }))
    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))
    await user.type(await title(), ' for two')
    await visitPantry()
    expect(await title()).toHaveValue('Spinach pie for two')
  })

  it('keeps an open idea, and its form, across a look at another tab', async () => {
    const { user, visitPantry } = await open()
    await user.click(screen.getByRole('tab', { name: 'What can I cook?' }))
    await user.click(await screen.findByRole('button', { name: 'Suggest something new' }))
    await user.click(await screen.findByRole('button', { name: /^Spinach pie/ }))
    await visitPantry()
    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))
    await visitPantry()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('article', { name: 'Spinach pie' })).toBeInTheDocument()
  })

  it('closes without asking when nothing was changed', async () => {
    const { user, add, visitPantry } = await open()
    await add('New recipe')
    await user.type(await title(), 'x{Backspace}')
    await user.click(screen.getByRole('button', { name: 'Add ingredient' }))
    await visitPantry()
    expect(await screen.findByRole('button', { name: /Toast/ })).toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('asks before another form from the Add sheet takes its place', async () => {
    const { user, add } = await open()
    await add('New recipe')
    await user.type(await title(), 'Soup')
    await user.click(screen.getByRole('button', { name: 'Pantry' }))
    await add('New recipe')
    expect(confirm).not.toHaveBeenCalled()
    expect(await title()).toHaveValue('Soup')

    await add('Import from link')
    expect(confirm).toHaveBeenCalledOnce()
    expect(await title()).toHaveValue('Soup')

    confirm.mockReturnValue(true)
    await add('Import from link')
    expect(await screen.findByLabelText('Recipe link')).toBeInTheDocument()
  })

  it.each(['New recipe', 'Import from link'])(
    'asks before %s takes the place of an untouched imported recipe',
    async (pick) => {
      const { user, add } = await open()
      await add('Import from link')
      await user.type(await screen.findByLabelText('Recipe link'), 'https://food.example/p')
      await user.click(screen.getByRole('button', { name: 'Get recipe' }))
      expect(await title()).toHaveValue('Pancakes')
      await add(pick)
      expect(confirm).toHaveBeenCalledOnce()
      expect(await title()).toHaveValue('Pancakes')
    },
  )

  it('is saved once when the tab is left while saving', async () => {
    const { user, recipeStore, add } = await open()
    let finish = () => {}
    const saving = new Promise<void>((resolve) => (finish = resolve))
    const real = recipeStore.saveRecipe.bind(recipeStore)
    const save = vi.spyOn(recipeStore, 'saveRecipe').mockImplementation(async (...args) => {
      await saving
      return real(...args) as Promise<Recipe>
    })
    await add('New recipe')
    await user.type(await title(), 'Soup')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    await user.click(screen.getByRole('button', { name: 'Pantry' }))
    await user.click(screen.getByRole('button', { name: 'Recipes' }))
    expect(screen.getByRole('button', { name: 'Save recipe' })).toBeDisabled()
    finish()
    expect(await screen.findByRole('article', { name: 'Soup' })).toBeInTheDocument()
    expect(save).toHaveBeenCalledOnce()
  })
})
