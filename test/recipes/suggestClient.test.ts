import type { SupabaseClient } from '@supabase/supabase-js'
import type { StockedBatch } from '@shelftotable/core/inventory/types'
import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import { suggestRequest, supabaseSuggestClient } from '@shelftotable/core/recipes/suggestClient'
import { suggestRequestSchema } from '../../supabase/functions/_shared/suggestions'

const batch = (name: string, expiryDate: string | null, quantity = 1) =>
  ({ id: 'secret', quantity, unit: 'kg', expiryDate, product: { name } }) as StockedBatch

const today = new Date(2026, 11, 26)
const request = suggestRequest(
  [batch('Rice', null), batch('Milk', '2026-12-27'), batch('Old jar', null, 0)],
  BUILT_IN_UNITS,
  { styles: ['quick'], avoid: ['Rice pudding'], today },
)!

const clientAnswering = (...answers: { data: unknown; error: unknown }[]) => {
  const invoke = vi.fn(async () => answers.shift() ?? { data: null, error: new Error('none left') })
  const client = { functions: { invoke } } as unknown as SupabaseClient
  return { client: supabaseSuggestClient(client, 'h1'), invoke }
}

const httpError = (error: string) => ({
  context: new Response(JSON.stringify({ error }), { status: 429 }),
})

describe('suggestRequest', () => {
  it('sends only the pantry in stock, soonest expiring first, and the fixed choices', () => {
    expect(request).toEqual({
      today: '2026-12-26',
      pantry: [
        { name: 'Milk', quantity: 1, unit: 'kg', expiryDate: '2026-12-27' },
        { name: 'Rice', quantity: 1, unit: 'kg', expiryDate: null },
      ],
      units: BUILT_IN_UNITS.map((unit) => unit.code),
      styles: ['quick'],
      avoid: ['Rice pudding'],
    })
  })

  it('stays within what the function accepts', () => {
    const titles = Array.from({ length: 30 }, (_, i) => `Dish ${i}`)
    const big = suggestRequest(
      Array.from({ length: 400 }, () => batch('x'.repeat(250), null)),
      BUILT_IN_UNITS,
      { avoid: titles },
    )
    expect(suggestRequestSchema.safeParse(big).success).toBe(true)
    // The most recent titles are the ones to avoid.
    expect(big?.avoid).toEqual(titles.slice(10))
  })

  it('leaves out meat and fish that has expired, but not other food', () => {
    const meat = (name: string, expiryDate: string) => {
      const item = batch(name, expiryDate)
      return { ...item, product: { ...item.product, category: 'meat_fish' } }
    }
    const asked = suggestRequest(
      [meat('Chicken', '2026-12-25'), meat('Salmon', '2026-12-26'), batch('Milk', '2026-12-25')],
      BUILT_IN_UNITS,
      { today },
    )
    expect(asked?.pantry.map((item) => item.name)).toEqual(['Milk', 'Salmon'])
  })

  it('has nothing to ask when nothing is in stock', () => {
    expect(suggestRequest([batch('Old jar', null, 0)], BUILT_IN_UNITS)).toBeNull()
  })
})

describe('supabaseSuggestClient', () => {
  it('asks the function and returns its recipes', async () => {
    const { client, invoke } = clientAnswering({ data: { recipes: [] }, error: null })
    expect(await client.suggest(request)).toEqual({ recipes: [] })
    expect(invoke).toHaveBeenCalledWith('suggest-recipes', {
      body: request,
      timeout: expect.any(Number),
    })
  })

  it('passes on why the function refused', async () => {
    const { client } = clientAnswering({ data: null, error: httpError('daily_cap') })
    expect(await client.suggest(request)).toEqual({ error: 'daily_cap' })
  })

  it.each([
    ['being offline or timing out', { data: null, error: { name: 'FunctionsFetchError' } }],
    ['an unknown code', { data: null, error: httpError('teapot') }],
    ['a reply of the wrong shape', { data: { recipes: [{ title: 1 }] }, error: null }],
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
