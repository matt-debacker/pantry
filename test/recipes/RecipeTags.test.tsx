import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import { ScreenWithAdd } from './ScreenWithAdd'

async function setup(recipes: [string, string[]?][] = []) {
  window.localStorage.clear()
  const store = new LocalRecipeStore(window.localStorage, 'test')
  const inventory = new LocalInventoryStore(window.localStorage, 'test')
  for (const [title, tags] of recipes) {
    await store.saveRecipe(null, { title, tags, steps: [], ingredients: [] })
  }
  render(<ScreenWithAdd store={store} inventory={inventory} />)
  return { store, user: userEvent.setup() }
}

const card = (name: string) => screen.queryByRole('button', { name: new RegExp(`^${name}`) })

describe('recipe tags', () => {
  it('adds tags with the household’s spelling, and shows and removes them', async () => {
    const { store, user } = await setup([['Curry', ['Thai']]])
    await user.click(await screen.findByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Soup')
    await user.type(screen.getByLabelText('Tag'), 'thai{Enter}')
    // Enter added the tag, and left the form open.
    expect(screen.getByRole('button', { name: 'Remove tag Thai' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add tag Thai' })).not.toBeInTheDocument()
    // Typed and not added still counts.
    await user.type(screen.getByLabelText('Tag'), 'Vegan')
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))

    const tags = await screen.findByRole('list', { name: 'Tags' })
    expect(
      within(tags)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Thai', 'Vegan'])

    await user.click(screen.getByRole('button', { name: 'Edit recipe' }))
    await user.click(screen.getByRole('button', { name: 'Remove tag Vegan' }))
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    await screen.findByRole('list', { name: 'Tags' })
    const soup = (await store.listRecipes()).find((r) => r.title === 'Soup')
    expect(soup?.tags).toEqual(['Thai'])
  })

  it('offers tags used before', async () => {
    const { store, user } = await setup([['Curry', ['Indian']]])
    await user.click(await screen.findByRole('button', { name: 'New recipe' }))
    await user.type(screen.getByLabelText('Title'), 'Dal')
    await user.click(screen.getByRole('button', { name: 'Add tag Indian' }))
    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    await screen.findByRole('list', { name: 'Tags' })
    expect((await store.listRecipes()).map((r) => r.tags)).toEqual([['Indian'], ['Indian']])
  })

  it('filters by every picked tag, with search, and clears', async () => {
    const { user } = await setup([['Curry', ['Vegan', 'Thai']], ['Salad', ['Vegan']], ['Toast']])
    await user.click(await screen.findByRole('button', { name: 'Filter' }))
    await user.click(screen.getByRole('button', { name: 'Vegan 2' }))
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByRole('status')).toHaveTextContent('2 recipes')
    expect(card('Toast')).not.toBeInTheDocument()

    await user.type(screen.getByRole('searchbox'), 'toast')
    expect(screen.getByText('No recipes match.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear search and filter' }))
    expect(card('Toast')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await user.click(screen.getByRole('button', { name: 'Thai 1' }))
    await user.click(screen.getByRole('button', { name: 'Done' }))
    await user.click(screen.getByRole('button', { name: 'Remove filter Thai' }))
    expect(card('Salad')).toBeInTheDocument()
  })

  it('has no Filter button while no recipe has a tag', async () => {
    await setup([['Toast']])
    await screen.findByRole('searchbox')
    expect(screen.queryByRole('button', { name: 'Filter' })).not.toBeInTheDocument()
  })
})
