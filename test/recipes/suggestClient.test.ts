import type { SupabaseClient } from '@supabase/supabase-js'
import type { StockedBatch } from '@shelftotable/core/inventory/types'
import type { RankedRecipe } from '@shelftotable/core/recipes/rank'
import { suggestRequest, supabaseSuggestClient } from '@shelftotable/core/recipes/suggestClient'
import { suggestRequestSchema } from '../../supabase/functions/_shared/suggestions'

const batch = (name: string, expiryDate: string | null, quantity = 1) =>
  ({ quantity, unit: 'kg', expiryDate, product: { name } }) as StockedBatch

const ranked = (id: string) =>
  ({
    recipe: {
      id,
      title: `Recipe ${id}`,
      steps: ['Secret step'],
      ingredients: [
        { name: 'flour', amount: 2, unit: 'cups', note: 'sifted' },
        { name: 'eggs', amount: 2, unit: null, note: null },
        { name: 'salt', amount: null, unit: null, note: null },
      ],
    },
  }) as RankedRecipe

const request = suggestRequest(
  [ranked('a')],
  [batch('Rice', null), batch('Milk', '2026-12-27'), batch('Old jar', null, 0)],
  new Date(2026, 11, 26),
)

const clientAnswering = (...answers: { data: unknown; error: unknown }[]) => {
  const invoke = vi.fn(async () => answers.shift() ?? { data: null, error: new Error('none left') })
  const client = { functions: { invoke } } as unknown as SupabaseClient
  return { client: supabaseSuggestClient(client, 'h1'), invoke }
}

const httpError = (error: string) => ({
  context: new Response(JSON.stringify({ error }), { status: 429 }),
})

describe('suggestRequest', () => {
  it('sends only the pantry in stock, soonest expiring first, and the recipes’ ingredients', () => {
    expect(request).toEqual({
      today: '2026-12-26',
      pantry: [
        { name: 'Milk', quantity: 1, unit: 'kg', expiryDate: '2026-12-27' },
        { name: 'Rice', quantity: 1, unit: 'kg', expiryDate: null },
      ],
      recipes: [
        { id: 'a', title: 'Recipe a', ingredients: ['2 cups flour, sifted', '2 eggs', 'salt'] },
      ],
    })
  })

  it('stays within what the function accepts', () => {
    const big = suggestRequest(
      Array.from({ length: 20 }, (_, i) => ranked(String(i))),
      Array.from({ length: 400 }, () => batch('x'.repeat(250), null)),
    )
    expect(suggestRequestSchema.safeParse(big).success).toBe(true)
    expect(big.recipes.map((r) => r.id)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7'])
  })
})

describe('supabaseSuggestClient', () => {
  it('asks once for the same pantry and recipes', async () => {
    const { client, invoke } = clientAnswering({ data: { suggestions: [] }, error: null })
    expect(await client.suggest(request)).toEqual({ suggestions: [] })
    expect(await client.suggest(request)).toEqual({ suggestions: [] })
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledWith('suggest-recipes', {
      body: request,
      timeout: expect.any(Number),
    })
  })

  it('tries again after a failure', async () => {
    const { client } = clientAnswering(
      { data: null, error: httpError('daily_cap') },
      { data: { suggestions: [] }, error: null },
    )
    expect(await client.suggest(request)).toEqual({ error: 'daily_cap' })
    expect(await client.suggest(request)).toEqual({ suggestions: [] })
  })

  it.each([
    ['being offline or timing out', { data: null, error: { name: 'FunctionsFetchError' } }],
    ['an unknown code', { data: null, error: httpError('teapot') }],
    ['a reply of the wrong shape', { data: { suggestions: [{ recipeId: 1 }] }, error: null }],
  ])('reports %s as unavailable', async (_what, answer) => {
    const { client } = clientAnswering(answer)
    expect(await client.suggest(request)).toEqual({ error: 'unavailable' })
  })

  /** A client whose one-row queries all answer with `result`. */
  const settingClient = (result: { data: unknown; error: unknown }) => {
    const query = { eq: vi.fn(), select: vi.fn(), update: vi.fn(), single: async () => result }
    for (const step of [query.eq, query.select, query.update]) step.mockReturnValue(query)
    const client = { from: () => query } as unknown as SupabaseClient
    return { client: supabaseSuggestClient(client, 'h1'), query }
  }

  it('reads and changes the household’s setting', async () => {
    const { client, query } = settingClient({ data: { ai_suggestions: true }, error: null })
    expect(await client.isOn()).toBe(true)
    await client.setOn(false)
    expect(query.update).toHaveBeenCalledWith({ ai_suggestions: false })
    expect(query.eq).toHaveBeenLastCalledWith('id', 'h1')
  })

  it('fails to change the setting when no household was reached', async () => {
    const { client } = settingClient({ data: null, error: { message: 'no rows' } })
    await expect(client.setOn(true)).rejects.toThrow('no rows')
  })
})
