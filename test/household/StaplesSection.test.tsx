import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import { HouseholdData } from '../../src/household/HouseholdData'
import { StaplesSection } from '../../src/household/StaplesSection'

function setup() {
  window.localStorage.clear()
  const store = new LocalRecipeStore(window.localStorage, 'test')
  render(
    <HouseholdData store={new LocalInventoryStore(window.localStorage, 'test')} recipeStore={store}>
      <StaplesSection />
    </HouseholdData>,
  )
  return { store, user: userEvent.setup(), field: screen.getByLabelText(/always have/) }
}

describe('StaplesSection', () => {
  it('adds an item, says when it is already there, and takes it off again', async () => {
    const { store, user, field } = setup()
    await user.type(field, ' Salt {Enter}')
    const remove = await screen.findByRole('button', { name: 'Remove Salt' })
    expect(field).toHaveValue('')

    await user.type(field, 'salt{Enter}')
    expect(await screen.findByText('Salt is already on the list.')).toBeInTheDocument()
    expect(await store.listStaples()).toEqual(['Salt'])

    await user.click(remove)
    await vi.waitFor(() => expect(remove).not.toBeInTheDocument())
    expect(await store.listStaples()).toEqual([])
  })

  it('keeps what was typed when adding fails', async () => {
    const { store, user, field } = setup()
    vi.spyOn(store, 'addStaple').mockRejectedValueOnce(new Error('Offline'))
    await user.type(field, 'Salt{Enter}')
    expect(await screen.findByText('Offline')).toBeInTheDocument()
    expect(field).toHaveValue('Salt')
  })
})
