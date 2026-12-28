import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import type { PhotoFailure, PhotoImportResult } from '@shelftotable/core/recipes/photoClient'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import type { SuggestClient } from '@shelftotable/core/recipes/suggestClient'
import { shrinkPhoto } from '../../src/recipes/shrinkPhoto'
import { ScreenWithAdd } from './ScreenWithAdd'

// jsdom can't draw pictures.
vi.mock('../../src/recipes/shrinkPhoto', () => ({ shrinkPhoto: vi.fn() }))

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQ'

const pancakes: PhotoImportResult = {
  recipe: {
    title: 'Banana pancakes',
    ingredients: [{ amount: 190, unit: 'g', name: 'flour', note: 'sifted' }],
    steps: ['Stir.', 'Fry.'],
    photo: PHOTO,
  },
}

async function open({
  on = true,
  importPhoto = vi.fn(async () => pancakes),
}: {
  on?: boolean
  importPhoto?: (photo: string) => Promise<PhotoImportResult>
} = {}) {
  window.localStorage.clear()
  vi.mocked(shrinkPhoto).mockReset().mockResolvedValue(PHOTO)
  const store = new LocalRecipeStore(window.localStorage, 'test')
  const inventory = new LocalInventoryStore(window.localStorage, 'test')
  const suggest = {
    isOn: vi.fn(async () => on),
    setOn: vi.fn(async () => {}),
    suggest: vi.fn<SuggestClient['suggest']>(),
  }
  render(
    <ScreenWithAdd
      store={store}
      inventory={inventory}
      importPhoto={importPhoto}
      suggest={suggest}
    />,
  )
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Import from photo' }))
  return { store, suggest, importPhoto, user }
}

const pick = async (user: ReturnType<typeof userEvent.setup>, from = 'camera') =>
  user.upload(
    await screen.findByLabelText(`Photo from the ${from}`),
    new File(['x'], 'page.jpg', { type: 'image/jpeg' }),
  )

describe('Import from photo', () => {
  it('says where the photo goes, then fills the recipe form to check and saves it', async () => {
    const { store, importPhoto, user } = await open()
    const saveRecipe = vi.spyOn(store, 'saveRecipe')
    expect(await screen.findByText(/Your photo goes to Anthropic/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeVisible()
    expect(screen.getByLabelText('Photo from the camera')).toHaveAttribute('capture', 'environment')
    expect(screen.getByLabelText('Photo from the library')).not.toHaveAttribute('capture')
    await pick(user)

    expect(await screen.findByRole('heading', { name: 'Check the imported recipe' })).toBeVisible()
    expect(importPhoto).toHaveBeenCalledWith(PHOTO, expect.any(Array))
    expect(screen.getByLabelText('Title')).toHaveValue('Banana pancakes')
    expect(screen.getByLabelText('Amount 1')).toHaveValue('190')
    expect(screen.getByText(/changed to metric/)).toBeVisible()

    await user.click(screen.getByRole('button', { name: /View photo/ }))
    const viewer = screen.getByRole('dialog', { name: 'Photo of Banana pancakes' })
    expect(viewer.querySelector('img')).toHaveAttribute('src', PHOTO)
    await user.click(screen.getByRole('button', { name: 'Close photo' }))
    expect(screen.getByLabelText('Title')).toHaveValue('Banana pancakes')

    await user.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('button', { name: 'Edit recipe' })).toBeVisible()
    expect(saveRecipe).toHaveBeenCalledWith(null, expect.objectContaining({ photo: PHOTO }))
  })

  it('sends nothing while the household has AI off, and points to the setting', async () => {
    const { user } = await open({ on: false })
    expect(await screen.findByText(/Turn on AI in the Household tab/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Take photo' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Go to Household' }))
    await user.click(screen.getByRole('checkbox', { name: 'Use AI for recipes and receipts' }))
    expect(await screen.findByRole('button', { name: 'Take photo' })).toBeVisible()
  })

  it('shows the setting is off when someone turned it off meanwhile', async () => {
    const { suggest, user } = await open({ importPhoto: async () => ({ error: 'ai_off' }) })
    await screen.findByRole('button', { name: 'Take photo' })
    suggest.isOn.mockResolvedValue(false)
    await pick(user)
    expect(await screen.findByRole('button', { name: 'Go to Household' })).toBeVisible()
  })

  it('offers another photo or adding by hand when there is no recipe in it', async () => {
    const importPhoto = vi
      .fn<(photo: string) => Promise<PhotoImportResult>>()
      .mockResolvedValueOnce({ error: 'no_recipe' })
      .mockResolvedValueOnce(pancakes)
    const { user } = await open({ importPhoto })
    await pick(user, 'library')
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t find a recipe')
    expect(screen.getByRole('button', { name: 'Add by hand' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Take another photo' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    await pick(user)
    expect(await screen.findByRole('heading', { name: 'Check the imported recipe' })).toBeVisible()
  })

  it('can send the same photo again after a connection problem', async () => {
    const importPhoto = vi
      .fn<(photo: string) => Promise<PhotoImportResult>>()
      .mockResolvedValueOnce({ error: 'unavailable' })
      .mockResolvedValueOnce(pancakes)
    const { user } = await open({ importPhoto })
    await pick(user)
    await user.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Check the imported recipe' })).toBeVisible()
    expect(shrinkPhoto).toHaveBeenCalledTimes(1)
  })

  it.each<[PhotoFailure, string]>([
    ['daily_cap', 'used all its AI requests'],
    ['signed_out', 'Sign in again'],
    ['invalid_request', 'Couldn’t read the photo right now'],
  ])('explains a %s failure', async (error, text) => {
    const { user } = await open({ importPhoto: async () => ({ error }) })
    await pick(user)
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
  })

  it('says so when the file is not a picture it can open', async () => {
    const { importPhoto, user } = await open()
    await screen.findByRole('button', { name: 'Take photo' })
    vi.mocked(shrinkPhoto).mockRejectedValue(new Error('bad'))
    await pick(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t open that photo')
    expect(importPhoto).not.toHaveBeenCalled()
  })

  it('ignores an answer that arrives after Cancel', async () => {
    let finish: (result: PhotoImportResult) => void = () => {}
    const { user } = await open({
      importPhoto: () => new Promise((resolve) => (finish = resolve)),
    })
    await pick(user)
    expect(await screen.findByText('Reading the recipe…')).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Reading the recipe.')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await act(async () => finish(pancakes))
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeVisible()
  })
})
