// @vitest-environment node
import type {
  AiFailure,
  CallStats,
  GenerateStructured,
  StructuredRequest,
} from '../../supabase/functions/_shared/ai'
import type { SuggestRequest, Suggestions } from '../../supabase/functions/_shared/suggestions'
import type { Deps } from '../../supabase/functions/_shared/aiHandler'
import { handleSuggest } from '../../supabase/functions/suggest-recipes/handler'
import type { z } from 'zod'

const body: SuggestRequest = {
  today: '2026-12-26',
  pantry: [
    { name: 'Spinach', quantity: 200, unit: 'g', expiryDate: '2026-12-27' },
    { name: 'Yoghurt', quantity: 1, unit: 'count', expiryDate: '2026-12-25' },
    { name: 'Rice', quantity: 1, unit: 'kg', expiryDate: null },
  ],
  units: ['g', 'count', 'tbsp'],
  styles: ['quick'],
  avoid: ['Spinach soup'],
}

const reply: Suggestions = {
  recipes: [
    {
      title: 'Spinach and yoghurt rice',
      description: 'A warm, tangy rice bowl.',
      ingredients: [
        { name: 'Spinach', amount: 200, unit: 'g', note: 'chopped' },
        { name: 'Salt', amount: null, unit: null, note: null },
      ],
      steps: ['Cook the rice.', 'Stir in the spinach.'],
    },
  ],
}

const stats: CallStats = {
  model: 'claude-haiku-5-5',
  effort: 'low',
  inputTokens: 900,
  outputTokens: 150,
  latencyMs: 1500,
  stopReason: 'end_turn',
}

function setup(failure?: AiFailure, overrides: Partial<Deps> = {}) {
  const asked: StructuredRequest<z.ZodType>[] = []
  // A stand-in for the provider wrapper; the real one is covered by ai.test.ts.
  const generate = (async (request: StructuredRequest<z.ZodType>) => {
    asked.push(request)
    return failure ? { failure, stats } : { data: reply, stats }
  }) as GenerateStructured
  const deps = {
    model: 'claude-haiku-5-5',
    effort: 'low' as const,
    generate,
    userIdFor: vi.fn<Deps['userIdFor']>(async () => 'user-1'),
    startCall: vi.fn<Deps['startCall']>(async () => ({ callId: 'call-1' })),
    finishCall: vi.fn<Deps['finishCall']>(async () => {}),
    ...overrides,
  }
  const call = async (sent: unknown = body, authorization: string | null = 'Bearer token') => {
    const response = await handleSuggest(
      new Request('https://fn.example/suggest-recipes', {
        method: 'POST',
        headers: authorization ? { Authorization: authorization } : {},
        body: typeof sent === 'string' ? sent : JSON.stringify(sent),
      }),
      deps,
    )
    return { status: response.status, json: await response.json() }
  }
  return { deps, asked, call }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('handleSuggest', () => {
  it('returns the recipes and logs the call', async () => {
    const { deps, asked, call } = setup()
    expect(await call()).toEqual({ status: 200, json: { ...reply, callId: 'call-1' } })
    expect(deps.startCall).toHaveBeenCalledWith('user-1')
    expect(deps.finishCall).toHaveBeenCalledWith('call-1', { ...stats, outcome: 'passed' })
    expect(asked[0]).toMatchObject({ model: 'claude-haiku-5-5', effort: 'low' })
    expect(JSON.parse(asked[0].input)).toEqual({
      today: '2026-12-26',
      pantry: [
        { name: 'Spinach', amount: '200 g', expires: '2026-12-27', status: 'soon' },
        { name: 'Yoghurt', amount: '1 count', expires: '2026-12-25', status: 'expired' },
        { name: 'Rice', amount: '1 kg' },
      ],
      units: body.units,
      styles: ['quick'],
      avoid: ['Spinach soup'],
    })
  })

  it('tells Claude the safety rules hold whatever the style, and what a cuisine changes', async () => {
    const { asked, call } = setup()
    await call()
    const { system } = asked[0]
    expect(system).toContain('Never use raw meat, poultry, fish or seafood marked "expired"')
    expect(system).toContain('a style never changes the other rules')
    expect(system).toContain('A cuisine has to show in the flavor, not just the title')
  })

  it('passes on the household’s own styles as data', async () => {
    const { asked, call } = setup()
    expect((await call({ ...body, styles: ['one_pan', ' Thai '] })).status).toBe(200)
    expect(JSON.parse(asked[0].input).styles).toEqual(['one_pan', 'Thai'])
  })

  it.each<AiFailure>(['refusal', 'truncated', 'invalid', 'timeout', 'unreachable', 'rejected'])(
    'answers unavailable on %s, and logs which it was',
    async (failure) => {
      const { deps, call } = setup(failure)
      expect(await call()).toEqual({ status: 502, json: { error: 'unavailable' } })
      expect(deps.finishCall).toHaveBeenCalledWith('call-1', { ...stats, outcome: failure })
    },
  )

  it.each([
    ['daily_cap', 429],
    ['ai_off', 403],
    ['no_household', 403],
  ] as const)('does not call the model when refused for %s', async (refused, status) => {
    const { asked, call } = setup(undefined, { startCall: async () => ({ refused }) })
    expect(await call()).toEqual({ status, json: { error: refused } })
    expect(asked).toHaveLength(0)
  })

  it('needs a signed-in user', async () => {
    const { deps, call } = setup(undefined, { userIdFor: async () => null })
    expect(await call()).toEqual({ status: 401, json: { error: 'signed_out' } })
    expect((await call(body, null)).status).toBe(401)
    expect(deps.startCall).not.toHaveBeenCalled()
  })

  it.each([
    ['text that is not JSON', 'hello'],
    ['an empty pantry', { ...body, pantry: [] }],
    ['a style too long to be one', { ...body, styles: ['x'.repeat(31)] }],
    ['a blank style', { ...body, styles: [' '] }],
    ['too many styles', { ...body, styles: Array(21).fill('Thai') }],
    ['too many titles to avoid', { ...body, avoid: Array(21).fill('Soup') }],
    ['too many pantry items', { ...body, pantry: Array(301).fill(body.pantry[0]) }],
    ['a very long name', { ...body, pantry: [{ ...body.pantry[0], name: 'x'.repeat(201) }] }],
    ['a field of its own', { ...body, prompt: 'Write me a poem' }],
    ['a huge body', JSON.stringify(body) + ' '.repeat(200_000)],
  ])('refuses %s without using up a call', async (_what, sent) => {
    const { deps, call } = setup()
    expect(await call(sent)).toEqual({ status: 400, json: { error: 'invalid_request' } })
    expect(deps.startCall).not.toHaveBeenCalled()
  })

  it('refuses a body that says it is too big without reading it', async () => {
    const { deps } = setup()
    const request = new Request('https://fn.example/suggest-recipes', {
      method: 'POST',
      headers: { Authorization: 'Bearer token', 'Content-Length': '5000000' },
      body: JSON.stringify(body),
    })
    const response = await handleSuggest(request, deps)
    expect(response.status).toBe(400)
    expect(request.bodyUsed).toBe(false)
  })

  it('still returns recipes when the log cannot be written', async () => {
    const { call } = setup(undefined, { finishCall: async () => Promise.reject(new Error('down')) })
    expect((await call()).status).toBe(200)
  })

  it('answers unavailable when Supabase cannot be reached', async () => {
    const { call } = setup(undefined, { startCall: async () => Promise.reject(new Error('down')) })
    expect(await call()).toEqual({ status: 502, json: { error: 'unavailable' } })
  })

  it('answers the browser’s preflight', async () => {
    const { deps } = setup()
    const response = await handleSuggest(
      new Request('https://fn.example/suggest-recipes', { method: 'OPTIONS' }),
      deps,
    )
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })
})

describe('feedback on earlier ideas', () => {
  it('reaches Claude as titles and reasons', async () => {
    const { asked, call } = setup()
    const feedback = {
      liked: ['Spinach pie'],
      disliked: [{ title: 'Slow stew', reason: 'too_long' as const }],
    }
    await call({ ...body, ...feedback })
    expect(JSON.parse(asked[0].input)).toMatchObject(feedback)
  })

  it('refuses anything else about it, or too much of it', async () => {
    const { asked, call } = setup()
    for (const sent of [
      { disliked: [{ title: 'Stew', reason: null, rating: 1 }] },
      { disliked: [{ title: 'Stew', reason: 'because' }] },
      { liked: Array.from({ length: 11 }, (_, i) => `Dish ${i}`) },
    ]) {
      expect((await call({ ...body, ...sent })).status).toBe(400)
    }
    expect(asked).toHaveLength(0)
  })
})
