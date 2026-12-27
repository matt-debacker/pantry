import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import { RecipePhoto } from '../../src/recipes/RecipePhoto'
import { ScreenWithAdd } from './ScreenWithAdd'

// jsdom has no object URLs.
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:photo')
  URL.revokeObjectURL = vi.fn()
})

const open = async (loadPhoto: (path: string) => Promise<Blob>) => {
  const view = render(<RecipePhoto title="Pancakes" path="h1/p.jpg" loadPhoto={loadPhoto} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'View original photo' }))
  return { user, ...view }
}

describe('RecipePhoto', () => {
  it('opens the photo full screen, and frees it when the recipe is left', async () => {
    const loadPhoto = vi.fn(async () => new Blob(['x']))
    const { user, unmount } = await open(loadPhoto)
    expect(loadPhoto).toHaveBeenCalledExactlyOnceWith('h1/p.jpg')
    expect(screen.getByRole('dialog', { name: 'Photo of Pancakes' })).toBeVisible()
    expect(await screen.findByRole('img', { name: /Pancakes/ })).toHaveAttribute(
      'src',
      'blob:photo',
    )
    await user.click(screen.getByRole('button', { name: 'Close photo' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo')
  })

  it('says when the photo can’t be loaded, and tries again', async () => {
    const loadPhoto = vi
      .fn<(path: string) => Promise<Blob>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(new Blob(['x']))
    // Opening it after the thumbnail failed is a second try.
    const { user } = await open(loadPhoto)
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load the photo')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('img', { name: /Pancakes/ })).toBeVisible()
  })

  it('shows on a saved recipe that has a photo', async () => {
    window.localStorage.clear()
    const store = new LocalRecipeStore(window.localStorage, 'test')
    const saved = await store.saveRecipe(null, { title: 'Pancakes', steps: [], ingredients: [] })
    const loadPhoto = vi.fn(async () => new Blob(['x']))
    Object.assign(store, {
      listRecipes: async () => [{ ...saved, photoPath: 'h1/p.jpg' }],
      loadPhoto,
    })
    render(
      <ScreenWithAdd
        store={store}
        inventory={new LocalInventoryStore(window.localStorage, 'test')}
      />,
    )
    await userEvent.setup().click(await screen.findByRole('button', { name: /Pancakes/ }))
    expect(await screen.findByRole('button', { name: 'View original photo' })).toBeVisible()
    expect(loadPhoto).toHaveBeenCalledExactlyOnceWith('h1/p.jpg')
  })
})
