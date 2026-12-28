import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import App from '../src/App'
import { holdNextCall } from './holdCall'

/** Opens the app with milk and rice in stock and two saved recipes, Toast and Soup. */
async function open() {
  window.localStorage.clear()
  document.documentElement.scrollTop = 0
  const store = new LocalInventoryStore(window.localStorage, 'test')
  const recipeStore = new LocalRecipeStore(window.localStorage, 'test')
  for (const name of ['Milk', 'Rice']) {
    const { id } = await store.addProduct({ name, category: 'other', brand: null })
    await store.addBatch({
      productId: id,
      quantity: 1,
      unit: 'l',
      location: 'fridge',
      expiryDate: null,
    })
  }
  const bread = { amount: 2, unit: null, name: 'Bread', note: null }
  await recipeStore.saveRecipe(null, { title: 'Toast', ingredients: [bread], steps: [] })
  await recipeStore.saveRecipe(null, { title: 'Soup', ingredients: [], steps: [] })
  const user = userEvent.setup()
  render(<App store={store} recipeStore={recipeStore} />)
  await screen.findByRole('button', { name: 'Milk' })
  const nav = within(screen.getByRole('navigation', { name: 'Sections' }))
  const goTo = (tab: string) => user.click(nav.getByRole('button', { name: tab }))
  const openToast = async () => {
    await goTo('Recipes')
    await user.click(await screen.findByRole('button', { name: /Toast/ }))
  }
  return { user, recipeStore, goTo, openToast }
}

const toast = () => screen.queryByRole('article', { name: 'Toast' })

describe('Switching tabs', () => {
  it('goes back to the recipe that was open, as it was left', async () => {
    const { user, goTo, openToast } = await open()
    await openToast()
    await user.click(screen.getByRole('button', { name: 'Add missing to list' }))
    expect(await screen.findByRole('button', { name: 'On the shopping list' })).toBeDisabled()
    await goTo('Shopping')
    expect(toast()).not.toBeInTheDocument()
    await goTo('Recipes')
    expect(toast()).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'On the shopping list' })).toBeDisabled()
  })

  it('still says the missing items are on the list after leaving the recipe', async () => {
    const { user, openToast } = await open()
    await openToast()
    await user.click(screen.getByRole('button', { name: 'Add missing to list' }))
    await screen.findByRole('button', { name: 'On the shopping list' })
    await user.click(screen.getByRole('button', { name: 'Back to recipes' }))
    await openToast()
    expect(screen.getByRole('button', { name: 'On the shopping list' })).toBeDisabled()
  })

  it('goes back to a recipe open for editing', async () => {
    const { user, goTo, openToast } = await open()
    await openToast()
    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))
    await goTo('Shopping')
    await goTo('Recipes')
    expect(screen.getByRole('form', { name: 'Edit Toast' })).toBeInTheDocument()
  })

  it('has two ways back to the full list: the back button and tapping Recipes again', async () => {
    const { user, goTo, openToast } = await open()
    await openToast()
    await goTo('Shopping')
    await goTo('Recipes')
    await goTo('Recipes')
    expect(toast()).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Soup/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Toast/ }))
    await user.click(screen.getByRole('button', { name: 'Back to recipes' }))
    await goTo('Shopping')
    await goTo('Recipes')
    expect(toast()).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Soup/ })).toBeInTheDocument()
  })

  it('opens a new recipe from the Add sheet in place of the one being read', async () => {
    const { user, goTo, openToast } = await open()
    await openToast()
    document.documentElement.scrollTop = 300
    await goTo('Pantry')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'New recipe' }))
    expect(await screen.findByLabelText('Title')).toHaveValue('')
    expect(document.documentElement.scrollTop).toBe(0)
  })

  it('keeps the pantry search', async () => {
    const { user, goTo } = await open()
    await user.type(screen.getByRole('searchbox', { name: 'Search items' }), 'mil')
    expect(screen.queryByRole('button', { name: 'Rice' })).not.toBeInTheDocument()
    await goTo('Shopping')
    await goTo('Pantry')
    expect(screen.getByRole('searchbox', { name: 'Search items' })).toHaveValue('mil')
    expect(screen.getByRole('button', { name: 'Milk' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Rice' })).not.toBeInTheDocument()
  })

  it('keeps the recipe search, also after opening a recipe', async () => {
    const { user, goTo, openToast } = await open()
    await goTo('Recipes')
    await user.type(await screen.findByRole('searchbox'), 'bread')
    expect(screen.queryByRole('button', { name: /Soup/ })).not.toBeInTheDocument()
    await goTo('Shopping')
    await openToast()
    await user.click(screen.getByRole('button', { name: 'Back to recipes' }))
    expect(screen.getByRole('searchbox')).toHaveValue('bread')
    expect(screen.queryByRole('button', { name: /Soup/ })).not.toBeInTheDocument()
  })

  it('returns each tab to where it was scrolled', async () => {
    const { goTo, openToast } = await open()
    await openToast()
    document.documentElement.scrollTop = 300
    await goTo('Shopping')
    expect(document.documentElement.scrollTop).toBe(0)
    await goTo('Recipes')
    expect(document.documentElement.scrollTop).toBe(300)
  })
})

/** Scrolls the page, with the event a browser sends. */
function scrollTo(top: number) {
  document.documentElement.scrollTop = top
  fireEvent.scroll(window)
}

describe('Scrolling in Recipes', () => {
  it('opens a recipe at the top after saving, then the list where it was left', async () => {
    const { user, goTo } = await open()
    await goTo('Recipes')
    await screen.findByRole('button', { name: /Toast/ })
    scrollTo(200)
    await user.click(screen.getByRole('button', { name: /Toast/ }))
    expect(document.documentElement.scrollTop).toBe(0)
    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))
    scrollTo(500)
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('article', { name: 'Toast' })).toBeInTheDocument()
    expect(document.documentElement.scrollTop).toBe(0)
    await user.click(screen.getByRole('button', { name: 'Back to recipes' }))
    expect(document.documentElement.scrollTop).toBe(200)
  })

  it('keeps the list’s place through a look at another tab', async () => {
    const { user, goTo } = await open()
    await goTo('Recipes')
    await screen.findByRole('button', { name: /Toast/ })
    scrollTo(500)
    await goTo('Pantry')
    // Same place as the list, so a browser sends no scroll event on return.
    scrollTo(500)
    await goTo('Recipes')
    await user.click(await screen.findByRole('button', { name: /Toast/ }))
    await user.click(screen.getByRole('button', { name: 'Back to recipes' }))
    expect(document.documentElement.scrollTop).toBe(500)
  })

  it('leaves another tab where it is when a save finishes behind it', async () => {
    const { user, recipeStore, goTo, openToast } = await open()
    await openToast()
    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))
    scrollTo(500)
    const { release } = holdNextCall(recipeStore, 'saveRecipe')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    await goTo('Shopping')
    scrollTo(100)
    release()
    await screen.findByRole('article', { name: 'Toast', hidden: true })
    expect(document.documentElement.scrollTop).toBe(100)
    await goTo('Recipes')
    expect(document.documentElement.scrollTop).toBe(0)
  })
})
