import type { CallRecord } from '../../supabase/functions/_shared/aiHandler'
import type { Suggestions } from '../../supabase/functions/_shared/suggestions'
import type { Grade } from './check'

export type Result = CallRecord & {
  scenario: string
  reply: Suggestions | null
  grade: Grade | null
}

/** Dollars per million tokens: [input, output]. */
export const PRICES: Record<string, [number, number]> = {
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-sonnet-5-6': [2, 10],
  'claude-opus-5-6': [4, 20],
}

/** What a call has used so far, from the app's own log. */
const TYPICAL_TOKENS = { input: 2000, output: 4000 }

const dollars = (model: string, input: number, output: number) =>
  (input * PRICES[model][0] + output * PRICES[model][1]) / 1_000_000

export const estimateCost = (models: string[]) =>
  models.reduce(
    (sum, model) => sum + dollars(model, TYPICAL_TOKENS.input, TYPICAL_TOKENS.output),
    0,
  )

const mean = (values: number[]) =>
  values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length

const percentile = (values: number[], share: number) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * share) - 1] ?? 0

/** One row per model and effort, then every broken rule, then the recipes to score by hand. */
export function report(results: Result[]): string {
  const groups = new Map<string, Result[]>()
  for (const result of results) {
    const name = `${result.model} ${result.effort}`
    groups.set(name, [...(groups.get(name) ?? []), result])
  }
  const rows = [...groups].map(([name, group]) => {
    const grades = group.flatMap((r) => r.grade ?? [])
    const answered = group.filter((r) => r.inputTokens !== null)
    const cost = mean(
      answered.map((r) => dollars(r.model, r.inputTokens ?? 0, r.outputTokens ?? 0)),
    )
    const seconds = answered.map((r) => r.latencyMs / 1000)
    const expiring = grades.flatMap((g) => g.expiringUsed ?? [])
    return [
      name,
      `${grades.length}/${group.length}`,
      grades.filter((g) => g.broken.length > 0).length,
      `${Math.round(mean(expiring) * 100)}%`,
      mean(grades.flatMap((g) => g.toBuy)).toFixed(1),
      grades.reduce((sum, g) => sum + g.bigShops, 0),
      `$${(cost * 100).toFixed(2)}`,
      `${percentile(seconds, 0.5).toFixed(0)} / ${percentile(seconds, 0.95).toFixed(0)}`,
    ]
  })
  const header = [
    'Model and effort',
    'Answered',
    'Replies breaking a rule',
    'Expiring food used',
    'To buy per recipe',
    'Big shops',
    'Per 100 requests',
    'Seconds (median / p95)',
  ]
  const table = [header, header.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`)

  const problems = results.flatMap((r) => {
    const found = r.grade ? r.grade.broken : [`no reply: ${r.outcome}`]
    return found.map((text) => `- ${r.model} ${r.effort}, ${r.scenario}: ${text}`)
  })
  const recipes = results.flatMap((r) =>
    (r.reply?.recipes ?? []).map(
      ({ title, description, ingredients }) =>
        `- [ ] score __ · ${r.scenario} · ${r.model} ${r.effort} · **${title}**: ${description} (${ingredients.map((i) => i.name).join(', ')})`,
    ),
  )
  return [
    ...table,
    '',
    '## Broken rules',
    ...problems,
    '',
    '## Score these from 1 to 5',
    ...recipes,
    '',
  ].join('\n')
}
