import type { SupabaseClient } from '@supabase/supabase-js'
import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import { importRecipeFromLink, sameLinkKey } from '@shelftotable/core/recipes/importClient'

const clientReturning = (result: { data: unknown; error: unknown }) => {
  const invoke = vi.fn(async () => result)
  return { client: { functions: { invoke } } as unknown as SupabaseClient, invoke }
}

/** Shaped like supabase-js's FunctionsHttpError: the response is on `context`. */
const httpError = (body: unknown, status = 422) => ({
  name: 'FunctionsHttpError',
  context: new Response(JSON.stringify(body), { status }),
})

describe('importRecipeFromLink', () => {
  it('calls import-recipe and parses the ingredient lines', async () => {
    const { client, invoke } = clientReturning({
      data: {
        recipe: {
          title: 'Pancakes',
          ingredients: ['2 cups flour', 'Salt, to taste'],
          steps: ['Mix.', 'Fry.'],
          sourceUrl: 'https://food.example/pancakes',
        },
      },
      error: null,
    })
    const result = await importRecipeFromLink(
      client,
      'https://food.example/pancakes',
      BUILT_IN_UNITS,
    )
    expect(invoke).toHaveBeenCalledWith('import-recipe', {
      body: { url: 'https://food.example/pancakes' },
    })
    expect(result).toEqual({
      recipe: {
        title: 'Pancakes',
        steps: ['Mix.', 'Fry.'],
        ingredients: [
          { amount: 2, unit: 'cups', name: 'flour', note: null },
          { amount: null, unit: null, name: 'Salt', note: 'to taste' },
        ],
        sourceUrl: 'https://food.example/pancakes',
      },
    })
  })

  it('puts each line in its section, keeping them aligned past a blank line', async () => {
    const { client } = clientReturning({
      data: {
        recipe: {
          title: 'Tart',
          ingredients: ['1 lemon', ' ', 'Salt and pepper', '2 eggs'],
          sections: ['Curd', null, 'Crust', null],
          steps: [],
          sourceUrl: 'https://food.example/tart',
        },
      },
      error: null,
    })
    const result = await importRecipeFromLink(client, 'https://food.example/tart', BUILT_IN_UNITS)
    expect('recipe' in result && result.recipe.ingredients.map((i) => [i.name, i.section])).toEqual(
      [
        ['lemon', 'Curd'],
        ['Salt', 'Crust'],
        ['pepper', 'Crust'],
        ['eggs', undefined],
      ],
    )
  })

  it('drops blank ingredient lines', async () => {
    const { client } = clientReturning({
      data: {
        recipe: {
          title: 'X',
          sourceUrl: 'https://x.example',
          ingredients: ['1 egg', '  '],
          steps: [],
        },
      },
      error: null,
    })
    const result = await importRecipeFromLink(client, 'https://x.example', BUILT_IN_UNITS)
    expect('recipe' in result && result.recipe.ingredients).toHaveLength(1)
  })

  it.each(['no_recipe', 'blocked', 'unreachable', 'invalid_url', 'signed_out'])(
    'passes on the function failure %s',
    async (code) => {
      const { client } = clientReturning({ data: null, error: httpError({ error: code }) })
      expect(await importRecipeFromLink(client, 'https://x.example', [])).toEqual({ error: code })
    },
  )

  it('reports anything else, such as being offline or an unknown code, as failed', async () => {
    const offline = clientReturning({ data: null, error: { name: 'FunctionsFetchError' } })
    expect(await importRecipeFromLink(offline.client, 'https://x.example', [])).toEqual({
      error: 'failed',
    })
    const odd = clientReturning({ data: null, error: httpError({ error: 'teapot' }, 418) })
    expect(await importRecipeFromLink(odd.client, 'https://x.example', [])).toEqual({
      error: 'failed',
    })
    const notJson = clientReturning({
      data: null,
      error: { context: new Response('Not found', { status: 404 }) },
    })
    expect(await importRecipeFromLink(notJson.client, 'https://x.example', [])).toEqual({
      error: 'failed',
    })
    const malformed = clientReturning({ data: { recipe: { title: 'X' } }, error: null })
    expect(await importRecipeFromLink(malformed.client, 'https://x.example', [])).toEqual({
      error: 'failed',
    })
    const odd1 = clientReturning({
      data: {
        recipe: { title: 'X', sourceUrl: 'https://x.example', ingredients: [null], steps: [] },
      },
      error: null,
    })
    expect(await importRecipeFromLink(odd1.client, 'https://x.example', [])).toEqual({
      error: 'failed',
    })
    const empty = clientReturning({ data: {}, error: null })
    expect(await importRecipeFromLink(empty.client, 'https://x.example', [])).toEqual({
      error: 'failed',
    })
  })
})

describe('sameLinkKey', () => {
  it('treats links to the same page as the same', () => {
    const key = sameLinkKey('https://food.example/pancakes')
    expect(sameLinkKey('http://www.Food.example/pancakes/#reviews')).toBe(key)
    expect(sameLinkKey('https://food.example/waffles')).not.toBe(key)
    expect(sameLinkKey('https://food.example/p?id=1')).not.toBe(
      sameLinkKey('https://food.example/p?id=2'),
    )
  })
})
