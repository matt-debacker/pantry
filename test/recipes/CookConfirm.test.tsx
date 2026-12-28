import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import type { StockedBatch } from '@shelftotable/core/inventory/types'
import type { CookUse, Ingredient } from '@shelftotable/core/recipes/types'
import { CookConfirm } from '../../src/recipes/CookConfirm'

const stock = (name: string, quantity: number, unit: string): StockedBatch => ({
  id: `batch-${name}`,
  productId: name,
  quantity,
  unit,
  location: 'pantry',
  expiryDate: null,
  createdAt: '',
  product: {
    id: name,
    householdId: 'h1',
    name,
    brand: null,
    category: 'dry_goods',
    barcode: null,
    packageSize: null,
    packageUnit: null,
    pack: null,
  },
})

const needs = (name: string, amount: number | null, unit: string | null = null): Ingredient => ({
  name,
  amount,
  unit,
  note: null,
})

function setup(ingredients: Ingredient[], batches: StockedBatch[]) {
  const onConfirm = vi.fn(async (_uses: CookUse[]) => {})
  const step = (stocked: StockedBatch[]) => (
    <CookConfirm
      recipe={{
        id: 'r1',
        title: 'Curry',
        steps: [],
        ingredients,
        sourceUrl: null,
        createdAt: '',
        updatedAt: '',
      }}
      batches={stocked}
      units={BUILT_IN_UNITS}
      matches={[]}
      staples={[]}
      onConfirm={onConfirm}
      onBack={() => {}}
    />
  )
  const { rerender } = render(step(batches))
  return {
    user: userEvent.setup(),
    restock: (stocked: StockedBatch[]) => rerender(step(stocked)),
    /** Confirms, and gives what comes off as [item, amount, unit]. */
    confirmed: async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Confirm and save cook' }))
      return onConfirm.mock.calls[0][0].map((u) => [u.productId, u.amount, u.unit])
    },
  }
}

const headings = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const picker = (name: string) => screen.getByLabelText(`Item to take off for ${name}`)

describe('CookConfirm', () => {
  it('shows matched ingredients as closed rows, and says only what is worth knowing', () => {
    setup(
      [needs('eggs', 3), needs('coconut milk', 400, 'ml')],
      [stock('Eggs', 12, 'count'), stock('Coconut milk', 250, 'ml')],
    )
    expect(headings()).toEqual(['Ready (2)'])
    expect(screen.getByRole('button', { name: 'eggs 3' })).toHaveAttribute('aria-expanded', 'false')
    expect(
      screen.getByRole('button', {
        name: 'coconut milk All you have. The recipe uses 400 ml. 250 ml',
      }),
    ).toBeInTheDocument()
  })

  it('leaves out "Needs a look" when everything matches, and changes a row’s item', async () => {
    const { user, confirmed } = setup(
      [needs('butter', 10, 'g')],
      [stock('Butter', 250, 'g'), stock('Margarine', 500, 'g')],
    )
    expect(headings()).toEqual(['Ready (1)'])
    expect(screen.queryByRole('combobox')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'butter 10 g' }))
    await user.selectOptions(picker('butter'), 'Margarine')
    expect(
      screen.getByRole('button', { name: 'butter From Margarine 10 g', expanded: true }),
    ).toBeInTheDocument()
    expect(await confirmed()).toEqual([['Margarine', 10, 'g']])
  })

  it('keeps the amount field open while typing, and sorts the card', async () => {
    const { user, restock, confirmed } = setup(
      [needs('garlic', 3, 'cloves')],
      [stock('Garlic', 20, 'heads')],
    )
    expect(headings()).toEqual(['Needs a look (1)'])
    expect(screen.getByRole('status')).toHaveTextContent('Cloves don’t convert to heads.')

    const amount = screen.getByLabelText('Amount to take off for garlic, in heads')
    await user.type(amount, '12')
    // Someone else uses some meanwhile.
    restock([stock('Garlic', 15, 'heads')])
    expect(amount).toBeInTheDocument()
    expect(amount).toHaveValue(12)
    expect(screen.getByRole('status')).toHaveTextContent('Takes off 12 heads.')
    expect(headings()).toEqual(['All checked'])
    expect(await confirmed()).toEqual([['Garlic', 12, 'heads']])
  })

  it('takes nothing off for several fitting items until one is picked', async () => {
    const ingredients = [needs('rice', 200, 'g')]
    const batches = [
      stock('Almonds', 1, 'bags'),
      stock('Brown rice', 500, 'g'),
      stock('Jasmine rice', 500, 'g'),
    ]
    const { user, confirmed } = setup(ingredients, batches)
    expect(screen.getByRole('status')).toHaveTextContent('Several items fit.')
    expect(picker('rice')).toHaveDisplayValue('Choose an item')
    // The ones that fit come before the rest.
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Choose an item',
      'Skip this one',
      'Brown rice',
      'Jasmine rice',
      'Almonds',
    ])

    await user.selectOptions(picker('rice'), 'Jasmine rice')
    expect(headings()).toEqual(['All checked'])
    expect(await confirmed()).toEqual([['Jasmine rice', 200, 'g']])
  })

  it('confirms with cards left unsorted, taking nothing off for them', async () => {
    const { confirmed } = setup(
      [needs('rice', 200, 'g'), needs('coriander', 1, 'bunches'), needs('eggs', 2)],
      [stock('Brown rice', 500, 'g'), stock('Jasmine rice', 500, 'g'), stock('Eggs', 6, 'count')],
    )
    expect(headings()).toEqual(['Needs a look (2)', 'Ready (1)'])
    expect(await confirmed()).toEqual([['Eggs', 2, 'count']])
  })

  it('says which section a repeated ingredient is for', async () => {
    const inSection = (section: string | null, ingredient: Ingredient) => ({
      ...ingredient,
      section,
    })
    const { user, confirmed } = setup(
      [
        inSection('Curd', needs('lemons', 3)),
        inSection('Curd', needs('sugar', 150, 'g')),
        inSection('BBQ Rub', needs('butter', 100, 'g')),
        inSection('Batter', needs('sugar', 200, 'g')),
        inSection(null, needs('butter', 170, 'g')),
        inSection('Curd', needs('vanilla', 1, 'tsp')),
        inSection('For the batter', needs('vanilla', 2, 'tsp')),
      ],
      [stock('Lemons', 6, 'count'), stock('Sugar', 300, 'g'), stock('Unsalted butter', 500, 'g')],
    )
    expect(
      screen
        .getAllByRole('button', { expanded: false })
        .map((row) => row.textContent?.replace(/\s+/g, ' ')),
    ).toEqual([
      'lemons 3',
      'sugar For curd 150 g',
      'butter For BBQ rub, from Unsalted butter 100 g',
      'sugar For batter. All you have. The recipe uses 200 g. 150 g',
      'butter From Unsalted butter 170 g',
    ])
    expect(screen.getByText('For curd', { selector: '.cook-card-section' })).toBeVisible()
    expect(screen.getByText('For the batter')).toBeVisible()
    expect(picker('vanilla, Curd')).toBeVisible()

    await user.click(screen.getByRole('button', { name: /^sugar For curd/ }))
    expect(picker('sugar, Curd')).toBeVisible()
    // Both come off.
    expect(await confirmed()).toEqual([
      ['Lemons', 3, 'count'],
      ['Sugar', 150, 'g'],
      ['Unsalted butter', 100, 'g'],
      ['Sugar', 200, 'g'],
      ['Unsalted butter', 170, 'g'],
    ])
  })

  it('puts back what needs a look after undoing "Skip all"', async () => {
    const { user } = setup(
      [needs('garlic', 3, 'cloves'), needs('eggs', 2)],
      [stock('Garlic', 2, 'heads'), stock('Eggs', 6, 'count')],
    )
    await user.type(screen.getByLabelText('Amount to take off for garlic, in heads'), '1')
    await user.click(screen.getByRole('button', { name: 'Skip all' }))
    expect(headings()).toEqual(['All checked', 'Ready (1)'])
    await user.click(screen.getByRole('button', { name: 'Undo skip all' }))
    expect(headings()).toEqual(['Needs a look (1)', 'Ready (1)'])
    expect(screen.getByLabelText('Amount to take off for garlic, in heads')).toHaveValue(null)
    expect(screen.getByRole('button', { name: 'eggs 2' })).toBeInTheDocument()
  })
})
