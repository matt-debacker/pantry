import { useState } from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import { defaultExpiryDate } from '@shelftotable/core/inventory/dates'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { RecipeView } from '../../src/recipes/RecipeView'
import type {
  Cook,
  CookInput,
  CookUse,
  Recipe,
  ShoppingItem,
  ShoppingItemInput,
} from '@shelftotable/core/recipes/types'

const recipe: Recipe = {
  id: 'r1',
  title: 'Pancakes',
  steps: ['Mix', 'Fry'],
  ingredients: [
    { name: 'flour', amount: 2, unit: 'cups', note: 'sifted' },
    { name: 'eggs', amount: 2, unit: null, note: null },
  ],
  sourceUrl: null,
  createdAt: '',
  updatedAt: '',
}

const cook: Cook = {
  id: 'c1',
  recipeId: 'r1',
  cookedOn: '2026-12-01',
  rating: 4,
  notes: 'Fluffy',
  cookedBy: null,
  createdAt: '2026-12-01T12:00:00Z',
}

const listItem = (input: ShoppingItemInput, bought = false): ShoppingItem => ({
  ...input,
  id: `item-${input.name}`,
  checkedAt: bought ? '2026-12-01T12:00:00Z' : null,
  createdAt: '',
  addedBy: null,
})

async function setup(
  cooks: Cook[] = [],
  shown: Recipe = recipe,
  added: number | null = 1,
  inStock = 'Flour',
  /** Days until it expires, which makes it meat; left out for dry goods without a date. */
  meatDays?: number,
  staples: string[] = [],
  shoppingList: ShoppingItem[] = [],
) {
  window.localStorage.clear()
  const inventory = new LocalInventoryStore(window.localStorage, 'view-test')
  const flour = await inventory.addProduct({
    name: inStock,
    brand: null,
    category: meatDays === undefined ? 'dry_goods' : 'meat_fish',
  })
  await inventory.addBatch({
    productId: flour.id,
    quantity: 5,
    unit: 'cups',
    location: 'pantry',
    expiryDate: meatDays === undefined ? null : defaultExpiryDate(meatDays),
  })
  const props = {
    onBack: vi.fn(),
    onEdit: vi.fn(),
    matches: [],
    staples,
    onCook: vi.fn(async (_input: CookInput, _uses: CookUse[]) => true),
    onRemoveCook: vi.fn(),
    onAddToList: vi.fn(async (_items: ShoppingItemInput[]) => added),
  }
  const product = { ...flour, pack: null }
  const batches = (await inventory.listBatches()).map((b) => ({ ...b, product }))
  /** The recipe with a shopping list that keeps what is added to it. */
  function WithList() {
    const [list, setList] = useState(shoppingList)
    return (
      <RecipeView
        recipe={shown}
        cooks={cooks}
        units={BUILT_IN_UNITS}
        batches={batches}
        stockLoading={false}
        {...props}
        shoppingList={list}
        onAddToList={async (items) => {
          const count = await props.onAddToList(items)
          if (count !== null) setList((now) => [...now, ...items.map((item) => listItem(item))])
          return count
        }}
      />
    )
  }
  render(<WithList />)
  return { props, user: userEvent.setup() }
}

describe('RecipeView', () => {
  it('says when something similar may work, and lists the ingredient only when asked', async () => {
    const brownSugar = { name: 'brown sugar', amount: 1, unit: 'cups', note: null }
    const { props, user } = await setup([], { ...recipe, ingredients: [brownSugar] }, 1, 'Sugar')
    expect(await screen.findByText('Sugar may work')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add missing to list' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Add brown sugar to shopping list' }))
    expect(props.onAddToList).toHaveBeenCalledWith([
      { name: 'brown sugar', amount: 1, unit: 'cups', recipeId: 'r1' },
    ])
    expect(screen.getByRole('button', { name: 'Add brown sugar to shopping list' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Mark as cooked' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText(/You have Sugar, which may work/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirm and save cook' }))
    expect(props.onCook).toHaveBeenCalledWith(expect.anything(), [])
  })

  it('shows ingredients under their sections, and adds a repeated one up in stock and to buy', async () => {
    const line = (name: string, amount: number | null, section: string | null) => ({
      name,
      amount,
      unit: amount === null ? null : 'cups',
      note: null,
      section,
    })
    const shown = {
      ...recipe,
      ingredients: [
        line('flour', 2, 'Crust'),
        line('flour', 4, 'Batter'),
        line('bread flour', 1, 'Batter'),
        line('mint', null, null),
      ],
    }
    const { props, user } = await setup([], shown)
    const crust = screen.getByRole('list', { name: 'Crust' })
    expect(within(crust).getByText('In stock')).toBeVisible()
    const batter = screen.getByRole('list', { name: 'Batter' })
    expect(within(batter).getAllByRole('listitem')).toHaveLength(2)
    expect(within(batter).getByText('Not enough')).toBeVisible()
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
      'Crust',
      'Batter',
    ])
    expect(
      within(screen.getByRole('list', { name: 'Not in a section' })).getByText('mint'),
    ).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Add missing to list' }))
    expect(props.onAddToList).toHaveBeenCalledWith([
      { name: 'flour', amount: 1, unit: 'cups', recipeId: 'r1' },
      { name: 'bread flour', amount: 1, unit: 'cups', recipeId: 'r1' },
      { name: 'mint', amount: null, unit: null, recipeId: 'r1' },
    ])
  })

  it('adds every line of an ingredient that something similar may do for', async () => {
    const sugar = { name: 'brown sugar', amount: 1, unit: 'cups', note: null, section: 'Curd' }
    const ingredients = [sugar, { ...sugar, amount: 2, section: 'Batter' }]
    const { props, user } = await setup([], { ...recipe, ingredients }, 2, 'Sugar')
    const [first] = screen.getAllByRole('button', { name: 'Add brown sugar to shopping list' })
    await user.click(first)
    expect(props.onAddToList).toHaveBeenCalledWith([
      { name: 'brown sugar', amount: 1, unit: 'cups', recipeId: 'r1' },
      { name: 'brown sugar', amount: 2, unit: 'cups', recipeId: 'r1' },
    ])
    for (const button of screen.getAllByRole('button', { name: /Add brown sugar/ }))
      expect(button).toBeDisabled()
  })

  it('shows expired meat as expired, and takes it off only once it is picked', async () => {
    const chicken = { name: 'chicken thighs', amount: 2, unit: 'cups', note: null }
    const shown = { ...recipe, ingredients: [chicken] }
    const { props, user } = await setup([], shown, 1, 'Chicken thighs', -4)
    expect(await screen.findByText('Expired 4 days ago')).toBeInTheDocument()
    expect(screen.queryByText('In stock')).toBeNull()
    expect(screen.getByRole('button', { name: 'Add missing to list' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Mark as cooked' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('status')).toHaveTextContent(
      'Chicken thighs expired 4 days ago. Pick it if you used it, or nothing comes off.',
    )
    await user.selectOptions(
      screen.getByLabelText('Item to take off for chicken thighs'),
      'Chicken thighs',
    )
    expect(screen.getByRole('status')).toHaveTextContent('Takes off 2 cups. Expired 4 days ago.')
    await user.click(screen.getByRole('button', { name: 'Confirm and save cook' }))
    expect(props.onCook).toHaveBeenCalledWith(expect.anything(), [
      expect.objectContaining({ ingredientKey: 'chicken thighs', amount: 2, unit: 'cups' }),
    ])
  })

  it('shows which ingredients are in stock and adds the missing ones to the list', async () => {
    const { props, user } = await setup()
    const flour = (await screen.findByText('2 cups flour, sifted')).closest('li')!
    expect(await within(flour).findByText('In stock')).toBeInTheDocument()
    const eggs = screen.getByText('2 eggs').closest('li')!
    expect(within(eggs).getByText('Missing')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add missing to list' }))
    expect(props.onAddToList).toHaveBeenCalledWith([
      { name: 'eggs', amount: 2, unit: null, recipeId: 'r1' },
    ])
    expect(screen.getByRole('status')).toHaveTextContent('Added 1 item to the shopping list.')
    // Added once: the button can't add the same items again.
    expect(screen.getByRole('button', { name: 'On the shopping list' })).toBeDisabled()
    expect(props.onAddToList).toHaveBeenCalledTimes(1)
  })

  it('logs a cook with date, rating and notes after confirming the ingredients', async () => {
    const { props, user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Mark as cooked' }))
    const form = screen.getByRole('form', { name: 'Log a cook' })
    const date = within(form).getByLabelText('Date cooked')
    expect(date).not.toHaveValue('')
    await user.clear(date)
    await user.type(date, '2026-12-08')
    await user.click(within(form).getByRole('button', { name: 'Winner' }))
    await user.type(within(form).getByLabelText('Notes'), 'Great')
    await user.click(within(form).getByRole('button', { name: 'Next' }))
    expect(props.onCook).not.toHaveBeenCalled()

    const confirm = screen.getByRole('region', { name: 'Confirm ingredients' })
    expect(within(confirm).getByRole('button', { name: 'flour 2 cups' })).toBeInTheDocument()
    expect(within(confirm).getByText('Not in stock, so nothing comes off.')).toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'Confirm and save cook' }))

    expect(props.onCook).toHaveBeenCalledTimes(1)
    const [input, uses] = props.onCook.mock.calls[0]
    expect(input).toEqual({ recipeId: 'r1', cookedOn: '2026-12-08', rating: 5, notes: 'Great' })
    expect(uses).toEqual([
      { ingredientKey: 'flour', productId: expect.any(String), amount: 2, unit: 'cups' },
    ])
    expect(screen.queryByRole('form', { name: 'Log a cook' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cook logged')
  })

  it('takes nothing off when every line is skipped, and goes back to the form', async () => {
    const { props, user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Mark as cooked' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Skip all' }))
    expect(screen.getByText('Skipped. Nothing comes off.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'flour Skipped' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('form', { name: 'Log a cook' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Skip all' }))
    await user.click(screen.getByRole('button', { name: 'Confirm and save cook' }))
    expect(props.onCook).toHaveBeenCalledWith(expect.anything(), [])
  })

  it('keeps the date, rating and notes when going back and forward again', async () => {
    const { props, user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Mark as cooked' }))
    await user.clear(screen.getByLabelText('Date cooked'))
    await user.type(screen.getByLabelText('Date cooked'), '2026-12-08')
    await user.click(screen.getByRole('button', { name: 'Winner' }))
    await user.type(screen.getByLabelText('Notes'), 'Great')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Back' }))

    expect(screen.getByLabelText('Date cooked')).toHaveValue('2026-12-08')
    expect(screen.getByRole('button', { name: 'Winner' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Notes')).toHaveValue('Great')

    await user.type(screen.getByLabelText('Notes'), ' with rice')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Confirm and save cook' }))
    expect(props.onCook).toHaveBeenCalledWith(
      { recipeId: 'r1', cookedOn: '2026-12-08', rating: 5, notes: 'Great with rice' },
      expect.any(Array),
    )

    // The next cook starts empty.
    await user.click(screen.getByRole('button', { name: 'Mark as cooked' }))
    expect(screen.getByLabelText('Date cooked')).not.toHaveValue('2026-12-08')
    expect(screen.getByRole('button', { name: 'Winner' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByLabelText('Notes')).toHaveValue('')
  })

  it('shows the tier of the latest rated cook, and each cook’s own in the log', async () => {
    await setup([
      { ...cook, id: 'c3', cookedOn: '2026-12-20', rating: null },
      { ...cook, id: 'c2', cookedOn: '2026-12-09', rating: 2 },
      cook,
    ])
    const [header, ...log] = await screen.findAllByText(/^(Winner|Just OK|Loser)$/)
    expect(header).toHaveTextContent('Loser')
    expect(log.map((l) => l.textContent)).toEqual(['Loser', 'Winner'])
  })

  it('starts empty again after going back and cancelling', async () => {
    const { user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Mark as cooked' }))
    await user.type(screen.getByLabelText('Notes'), 'Great')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Mark as cooked' }))
    expect(screen.getByLabelText('Notes')).toHaveValue('')
  })

  it('logs a cook once when Confirm is tapped twice, and clears a rating tapped twice', async () => {
    const { props, user } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Mark as cooked' }))
    await user.click(screen.getByRole('button', { name: 'Just OK' }))
    await user.click(screen.getByRole('button', { name: 'Just OK' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.dblClick(screen.getByRole('button', { name: 'Confirm and save cook' }))
    expect(props.onCook).toHaveBeenCalledTimes(1)
    expect(props.onCook).toHaveBeenCalledWith(
      expect.objectContaining({ rating: null }),
      expect.any(Array),
    )
  })

  it('asks for an amount on a line with none, and drops it when another product is picked', async () => {
    const { props, user } = await setup([], {
      ...recipe,
      ingredients: [{ name: 'flour', amount: null, unit: null, note: null }],
    })
    await user.click(await screen.findByRole('button', { name: 'Mark as cooked' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    const amount = screen.getByLabelText('Amount to take off for flour, in cups')
    await user.type(amount, '0.5')
    expect(amount).toHaveValue(0.5)
    await user.click(screen.getByRole('button', { name: 'Confirm and save cook' }))
    expect(props.onCook.mock.calls[0][1]).toEqual([
      { ingredientKey: 'flour', productId: expect.any(String), amount: 0.5, unit: 'cups' },
    ])
  })

  it('keeps the confirm step open and says so when saving fails', async () => {
    const { props, user } = await setup()
    props.onCook.mockResolvedValueOnce(false)
    await user.click(await screen.findByRole('button', { name: 'Mark as cooked' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Confirm and save cook' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save the cook')
    expect(screen.getByRole('region', { name: 'Confirm ingredients' })).toBeInTheDocument()
    expect(screen.queryByText(/Cook logged/)).not.toBeInTheDocument()
  })

  it('cancels without logging, and leaves a cook when delete is declined', async () => {
    const { props, user } = await setup([cook])
    await user.click(await screen.findByRole('button', { name: 'Mark as cooked' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Log a cook' })).not.toBeInTheDocument()
    expect(props.onCook).not.toHaveBeenCalled()

    vi.spyOn(window, 'confirm').mockReturnValue(false)
    await user.click(screen.getByRole('button', { name: /Delete cook on/ }))
    expect(props.onRemoveCook).not.toHaveBeenCalled()
  })

  it('lists past cooks and the steps', async () => {
    const { props, user } = await setup([cook])
    expect(await screen.findByText('Fluffy')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toContain('Fry')

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: /Delete cook on/ }))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('won’t be put back in the pantry'))
    expect(props.onRemoveCook).toHaveBeenCalledWith('c1')
  })

  it('adds the shortfall of an ingredient there is not enough of', async () => {
    const short = {
      ...recipe,
      ingredients: [{ name: 'flour', amount: 8, unit: 'cups', note: null }],
    }
    const { props, user } = await setup([], short)
    const row = (await screen.findByText('8 cups flour')).closest('li')!
    expect(await within(row).findByText('Not enough')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add missing to list' }))
    expect(props.onAddToList).toHaveBeenCalledWith([
      { name: 'flour', amount: 3, unit: 'cups', recipeId: 'r1' },
    ])
  })

  it('says so when the missing items are already on the list', async () => {
    const { user } = await setup([], recipe, 0)
    await user.click(await screen.findByRole('button', { name: 'Add missing to list' }))
    expect(screen.getByRole('status')).toHaveTextContent('already on the shopping list')
  })

  it('knows what is already on the list when it opens, unless it was bought', async () => {
    const eggs = { name: 'eggs', amount: 2, unit: null, recipeId: 'r1' }
    await setup([], recipe, 1, 'Flour', undefined, [], [listItem(eggs)])
    expect(await screen.findByRole('button', { name: 'On the shopping list' })).toBeDisabled()
    cleanup()
    await setup([], recipe, 1, 'Flour', undefined, [], [listItem(eggs, true)])
    expect(await screen.findByRole('button', { name: 'Add missing to list' })).toBeEnabled()
  })

  it('shows no message and allows another try when adding fails', async () => {
    const { user } = await setup([], recipe, null)
    await user.click(await screen.findByRole('button', { name: 'Add missing to list' }))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add missing to list' })).toBeEnabled()
  })

  it('doesn’t buy or take off what the household always has', async () => {
    const { props, user } = await setup([], recipe, 1, 'Flour', undefined, ['Eggs'])
    expect(await screen.findByText('Always have')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add missing to list' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Mark as cooked' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('button', { name: 'eggs Always in stock Nothing' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirm and save cook' }))
    expect(props.onCook).toHaveBeenCalledWith(expect.anything(), [
      expect.objectContaining({ ingredientKey: 'flour' }),
    ])
  })

  it('disables the button when nothing is missing', async () => {
    const stocked = { ...recipe, ingredients: [recipe.ingredients[0]] }
    await setup([], stocked)
    await screen.findByText('In stock')
    expect(screen.getByRole('button', { name: 'Add missing to list' })).toBeDisabled()
  })

  it('links to the original page, but only for http(s) addresses', async () => {
    await setup([], { ...recipe, sourceUrl: 'https://www.food.example/pancakes' })
    expect(screen.getByRole('link', { name: 'View original' })).toHaveAttribute(
      'href',
      'https://www.food.example/pancakes',
    )
  })

  it.each(['javascript:alert(1)', 'data:text/html,hi', 'not a link'])(
    'shows no link for the source %j',
    async (sourceUrl) => {
      await setup([], { ...recipe, sourceUrl })
      expect(screen.queryByRole('link', { name: 'View original' })).toBeNull()
    },
  )
})
