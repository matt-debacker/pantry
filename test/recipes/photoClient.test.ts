import type { SupabaseClient } from '@supabase/supabase-js'
import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import { importRecipeFromPhoto } from '@shelftotable/core/recipes/photoClient'
import { photoRequestSchema } from '../../supabase/functions/_shared/photoImport'

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQ'

const ask = async (answer: { data: unknown; error: unknown }) => {
  const invoke = vi.fn(async (_name: string, _options: { body: unknown }) => answer)
  const client = { functions: { invoke } } as unknown as SupabaseClient
  return { result: await importRecipeFromPhoto(client, PHOTO, BUILT_IN_UNITS), invoke }
}

describe('importRecipeFromPhoto', () => {
  it('sends the photo and units, and turns the reply into a recipe the form accepts', async () => {
    const { result, invoke } = await ask({
      data: {
        recipe: {
          title: 'Pancakes',
          ingredients: [
            { name: 'flour', amount: 190, unit: 'g', note: 'sifted', section: ' Batter ' },
            { name: 'eggs', amount: 2, unit: null, note: 'large' },
            { name: 'saffron', amount: 1, unit: 'smidgen', note: null },
            {
              name: 'salt and pepper',
              amount: null,
              unit: null,
              note: null,
              section: `Topping${'!'.repeat(200)}`,
            },
          ],
          steps: ['Stir\nwell.', 'Fry.'],
        },
      },
      error: null,
    })
    const [name, { body }] = invoke.mock.calls[0]
    expect(name).toBe('import-recipe-photo')
    expect(photoRequestSchema.safeParse(body).success).toBe(true)
    expect(result).toEqual({
      recipe: {
        title: 'Pancakes',
        steps: ['Stir well.', 'Fry.'],
        ingredients: [
          { name: 'flour', amount: 190, unit: 'g', note: 'sifted', section: 'Batter' },
          // A function from before sections leaves them out.
          { name: 'eggs', amount: 2, unit: null, note: 'large', section: null },
          { name: 'saffron', amount: null, unit: null, note: '1 smidgen', section: null },
          {
            name: 'salt',
            amount: null,
            unit: null,
            note: null,
            section: `Topping${'!'.repeat(93)}`,
          },
          {
            name: 'pepper',
            amount: null,
            unit: null,
            note: null,
            section: `Topping${'!'.repeat(93)}`,
          },
        ],
        photo: PHOTO,
      },
    })
  })

  it.each([
    ['no_recipe', { data: { recipe: null }, error: null }],
    ['unavailable', { data: { recipe: { title: 1 } }, error: null }],
    ['unavailable', { data: null, error: { name: 'FunctionsFetchError' } }],
    [
      'daily_cap',
      { data: null, error: { context: Response.json({ error: 'daily_cap' }, { status: 429 }) } },
    ],
  ])('reports %s', async (error, answer) => {
    expect((await ask(answer)).result).toEqual({ error })
  })
})
