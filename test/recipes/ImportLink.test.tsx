import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import type { ImportResult } from '@shelftotable/core/recipes/importClient'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import { ScreenWithAdd } from './ScreenWithAdd'

const LINK = 'https://www.food.example/pancakes/'

const imported: ImportResult = {
  recipe: {
    title: 'Pancakes',
    ingredients: [
      { amount: 2, unit: 'cups', name: 'flour', note: 'sifted' },
      { amount: null, unit: null, name: '1 (14 oz) can milk', note: null },
    ],
    steps: ['Mix.', 'Fry.'],
    sourceUrl: LINK,
  },
}

async function setup(
  importRecipe?: (url: string) => Promise<ImportResult>,
  savedTitle?: string,
  alsoSaved: { title: string; sourceUrl: string }[] = [],
) {
  window.localStorage.clear()
  const store = new LocalRecipeStore(window.localStorage, 'test')
  if (savedTitle) {
    await store.saveRecipe(null, { title: savedTitle, steps: [], ingredients: [], sourceUrl: LINK })
  }
  for (const saved of alsoSaved) {
    await store.saveRecipe(null, { ...saved, steps: [], ingredients: [] })
  }
  const inventory = new LocalInventoryStore(window.localStorage, 'test')
  render(<ScreenWithAdd store={store} inventory={inventory} importRecipe={importRecipe} />)
  return { store, user: userEvent.setup() }
}

async function paste(user: ReturnType<typeof userEvent.setup>, link: string) {
  await user.click(await screen.findByRole('button', { name: 'Import from link' }))
  await user.type(await screen.findByLabelText('Recipe link'), link)
}

describe('Import from link', () => {
  it('fills the recipe form to check, and saves it with its link', async () => {
    const importRecipe = vi.fn(async () => imported)
    const { store, user } = await setup(importRecipe)
    await paste(user, ` ${LINK} `)
    await user.click(screen.getByRole('button', { name: 'Get recipe' }))

    expect(importRecipe).toHaveBeenCalledWith(LINK, expect.any(Array))
    expect(await screen.findByRole('heading', { name: 'Check the imported recipe' })).toBeVisible()
    expect(screen.getByLabelText('Title')).toHaveValue('Pancakes')
    expect(screen.getByLabelText('Amount 1')).toHaveValue('2')
    expect(screen.getByLabelText('Unit 1')).toHaveValue('cups')
    expect(screen.getByLabelText('Ingredient 2')).toHaveValue('1 (14 oz) can milk')
    expect(screen.getByLabelText('Steps, one per line')).toHaveValue('Mix.\nFry.')

    await user.clear(screen.getByLabelText('Ingredient 2'))
    await user.type(screen.getByLabelText('Ingredient 2'), 'milk')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))

    const original = await screen.findByRole('link', { name: 'View original' })
    expect(original).toHaveAttribute('href', LINK)
    expect(original).toHaveAttribute('target', '_blank')
    expect(screen.getByText(/on food\.example/)).toBeInTheDocument()
    const [saved] = await store.listRecipes()
    expect(saved).toMatchObject({ title: 'Pancakes', sourceUrl: LINK })
    expect(saved.ingredients[1].name).toBe('milk')
  })

  it('opens a blank form when New recipe is picked over an imported draft', async () => {
    const { user } = await setup(async () => imported)
    await paste(user, LINK)
    await user.click(screen.getByRole('button', { name: 'Get recipe' }))
    expect(await screen.findByLabelText('Title')).toHaveValue('Pancakes')

    await user.click(screen.getByRole('button', { name: 'New recipe' }))
    expect(screen.getByRole('heading', { name: 'New recipe' })).toBeVisible()
    expect(screen.getByLabelText('Title')).toHaveValue('')
  })

  it('says why a page could not be imported, and offers to add it by hand', async () => {
    const { user } = await setup(async () => ({ error: 'no_recipe' }))
    await paste(user, 'https://blog.example/story')
    await user.click(screen.getByRole('button', { name: 'Get recipe' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('no recipe data')
    await user.click(screen.getByRole('button', { name: 'Add by hand' }))
    expect(screen.getByRole('heading', { name: 'New recipe' })).toBeVisible()
  })

  it.each([
    ['blocked', "didn't let the app read"],
    ['unreachable', "Couldn't load that page"],
    ['signed_out', 'Sign in again'],
    ['failed', "Couldn't import right now"],
  ] as const)('explains a %s failure', async (error, text) => {
    const { user } = await setup(async () => ({ error }))
    await paste(user, 'https://food.example/x')
    await user.click(screen.getByRole('button', { name: 'Get recipe' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
  })

  it('asks for a link before trying', async () => {
    const importRecipe = vi.fn(async () => imported)
    const { user } = await setup(importRecipe)
    await user.click(await screen.findByRole('button', { name: 'Import from link' }))
    await user.click(screen.getByRole('button', { name: 'Get recipe' }))
    expect(screen.getByRole('alert')).toHaveTextContent("doesn't look like a web link")
    expect(importRecipe).not.toHaveBeenCalled()
  })

  it('points out a recipe already imported from the same page', async () => {
    const importRecipe = vi.fn(async () => imported)
    const { user } = await setup(importRecipe, 'Our pancakes')
    await paste(user, 'https://food.example/pancakes#comments')

    expect(await screen.findByText('You already have Our pancakes from this link.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Get recipe' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Import a copy' }))
    await user.click(screen.getByRole('button', { name: 'Get recipe' }))
    expect(await screen.findByRole('heading', { name: 'Check the imported recipe' })).toBeVisible()
  })

  it('warns again when the page reports another saved recipe after a copy was chosen', async () => {
    const { user } = await setup(async () => imported, 'Reported match', [
      { title: 'Typed match', sourceUrl: 'https://other.example/x' },
    ])
    await paste(user, 'https://other.example/x')
    await user.click(await screen.findByRole('button', { name: 'Import a copy' }))
    await user.click(screen.getByRole('button', { name: 'Get recipe' }))

    expect(await screen.findByText('You already have Reported match from this link.')).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Check the imported recipe' })).toBeNull()
  })

  it('opens the recipe already imported from the link', async () => {
    const { user } = await setup(async () => imported, 'Our pancakes')
    await paste(user, LINK)
    await user.click(await screen.findByRole('button', { name: 'Open it' }))
    expect(await screen.findByRole('heading', { name: 'Our pancakes' })).toBeVisible()
  })

  it('ignores a page that arrives after Cancel', async () => {
    let finish: (result: ImportResult) => void = () => {}
    const importRecipe = vi.fn(() => new Promise<ImportResult>((resolve) => (finish = resolve)))
    const { user } = await setup(importRecipe)
    await paste(user, LINK)
    await user.click(screen.getByRole('button', { name: 'Get recipe' }))
    expect(await screen.findByText('Reading the page…')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await act(async () => finish(imported))
    expect(screen.queryByRole('heading', { name: 'Check the imported recipe' })).toBeNull()
    expect(await screen.findByText(/No recipes yet/)).toBeVisible()
  })

  it('also catches a duplicate by the address the page reports', async () => {
    const importRecipe = vi.fn(async () => imported)
    const { user } = await setup(importRecipe, 'Our pancakes')
    await paste(user, 'https://short.example/p1')
    await user.click(screen.getByRole('button', { name: 'Get recipe' }))

    expect(await screen.findByText('You already have Our pancakes from this link.')).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Check the imported recipe' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Import a copy' }))
    expect(await screen.findByRole('heading', { name: 'Check the imported recipe' })).toBeVisible()
    expect(screen.getByLabelText('Title')).toHaveValue('Pancakes')
  })

  it('explains that importing needs Supabase in the browser-only app', async () => {
    const { user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Import from link' }))
    expect(screen.getByText(/needs the app to be signed in/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Get recipe' })).toBeNull()
  })
})
