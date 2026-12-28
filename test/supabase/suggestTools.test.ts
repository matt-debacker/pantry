// @vitest-environment node
import { MAX_TOOL_RESULT_CHARS } from '../../supabase/functions/_shared/ai'
import type { SuggestRequest } from '../../supabase/functions/_shared/suggestions'
import { suggestAsk } from '../../supabase/functions/suggest-recipes/handler'
import { pantryTools } from '../../supabase/functions/suggest-recipes/tools'

const item = (name: string, expiryDate: string | null = null) => ({
  name,
  quantity: 1,
  unit: 'kg',
  expiryDate,
})

const body: SuggestRequest = {
  today: '2026-12-26',
  pantry: [
    item('Yoghurt', '2026-12-25'),
    item('Spinach', '2026-12-27'),
    item('Carrots', '2027-01-05'),
    item('Peanut butter'),
    item('All-purpose flour'),
  ],
  units: ['g'],
  styles: ['quick'],
  avoid: [],
}

/** Runs one tool as the wrapper would, with its arguments checked. */
function run(name: string, args: unknown, request = body) {
  const tool = pantryTools(request).find((one) => one.name === name)!
  return tool.run(tool.input.parse(args)) as { items: unknown[]; notShown?: number }
}

const line = (name: string, extra: object = {}) => ({ name, amount: '1 kg', ...extra })

describe('pantry tools', () => {
  it('lists every name, marking what is expired or expires soon', () => {
    expect(run('list_pantry', {})).toEqual({
      items: [
        'Yoghurt (expired)',
        'Spinach (soon)',
        'Carrots',
        'Peanut butter',
        'All-purpose flour',
      ],
    })
  })

  it('lists the soonest to expire first, however the pantry arrives', () => {
    const shuffled = { ...body, pantry: [...body.pantry].reverse() }
    expect(run('list_pantry', {}, shuffled).items.slice(0, 3)).toEqual([
      'Yoghurt (expired)',
      'Spinach (soon)',
      'Carrots',
    ])
  })

  it('gets what expires within the days asked for, never more than 14', () => {
    expect(run('get_expiring_items', { days: 3 }).items).toEqual([
      line('Yoghurt', { expires: '2026-12-25', status: 'expired' }),
      line('Spinach', { expires: '2026-12-27', status: 'soon' }),
    ])
    const later = { ...body, pantry: [item('Honey', '2027-01-30')] }
    expect(run('get_expiring_items', { days: 999 }, later).items).toEqual([])
  })

  it('finds several foods in one search, without repeats', () => {
    expect(run('search_pantry', { queries: ['flour', 'carrot', 'carrots', 'beef'] })).toEqual({
      items: [line('All-purpose flour'), line('Carrots', { expires: '2027-01-05' })],
    })
  })

  it('cuts a huge pantry to what fits, and says so', () => {
    const big = { ...body, pantry: Array(300).fill(item('x'.repeat(200))) }
    const result = run('list_pantry', {}, big)
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(MAX_TOOL_RESULT_CHARS)
    expect(result.items.length + result.notShown!).toBe(300)
  })
})

describe('suggestAsk', () => {
  it('leaves the pantry out of the prompt in tool mode', () => {
    const asked = suggestAsk(body, 'tools')
    expect(JSON.parse(asked.input)).toEqual({
      today: '2026-12-26',
      units: ['g'],
      styles: ['quick'],
      avoid: [],
    })
    expect(asked.tools?.map((tool) => tool.name)).toEqual([
      'list_pantry',
      'get_expiring_items',
      'search_pantry',
    ])
    expect(asked.system).toContain('Never use raw meat, poultry, fish or seafood marked "expired"')
  })

  it('sends the pantry up front otherwise, with no tools', () => {
    const asked = suggestAsk(body, undefined)
    expect(asked.input).toContain('Peanut butter')
    expect(asked.tools).toBeUndefined()
  })
})
