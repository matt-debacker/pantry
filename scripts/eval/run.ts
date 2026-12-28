import { mkdirSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import {
  createGenerateStructured,
  type CallStats,
  type Effort,
} from '../../supabase/functions/_shared/ai'
import type { CallRecord } from '../../supabase/functions/_shared/aiHandler'
import type { Suggestions } from '../../supabase/functions/_shared/suggestions'
import { handleSuggest } from '../../supabase/functions/suggest-recipes/handler'
import { loadScenarios, requestFor, type Scenario } from './scenarios'
import { estimateCost, PRICES, report, type Result } from './report'
import { grade } from './check'

interface Config {
  model: string
  effort: Effort
}

const DEFAULT_CONFIGS: Config[] = [
  { model: 'claude-haiku-5-5', effort: 'low' },
  { model: 'claude-haiku-5-5', effort: 'medium' },
  { model: 'claude-sonnet-5-6', effort: 'low' },
]

const AT_ONCE = 4

/** One call, through the Edge Function's own handler, with the database left out. */
async function runOnce(scenario: Scenario, config: Config, apiKey: string): Promise<Result> {
  let record: CallRecord | undefined
  const response = await handleSuggest(
    new Request('http://eval', {
      method: 'POST',
      headers: { Authorization: 'eval' },
      body: JSON.stringify(requestFor(scenario)),
    }),
    {
      ...config,
      generate: createGenerateStructured(apiKey),
      userIdFor: async () => 'eval',
      startCall: async () => ({ callId: 'eval' }),
      finishCall: async (_, finished) => {
        record = finished
      },
    },
  )
  if (!record) throw new Error(`${scenario.name}: the request was turned down before the model`)
  const reply = record.outcome === 'passed' ? ((await response.json()) as Suggestions) : null
  const stats: CallStats = record
  return {
    scenario: scenario.name,
    ...stats,
    outcome: record.outcome,
    reply,
    grade: reply && grade(scenario, reply),
  }
}

export async function main(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      model: { type: 'string' },
      effort: { type: 'string', default: 'low' },
      runs: { type: 'string', default: '3' },
      only: { type: 'string' },
      yes: { type: 'boolean', default: false },
    },
  })
  const configs = values.model
    ? [{ model: values.model, effort: values.effort as Effort }]
    : DEFAULT_CONFIGS
  for (const { model, effort } of configs) {
    if (!PRICES[model]) throw new Error(`No price for ${model}: add it to scripts/eval/report.ts`)
    if (!['low', 'medium', 'high'].includes(effort)) throw new Error(`Unknown effort ${effort}`)
  }
  const runs = Number(values.runs)
  if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a whole number')
  const scenarios = loadScenarios().filter((s) => !values.only || s.name === values.only)
  if (scenarios.length === 0) throw new Error(`No scenario called ${values.only}`)

  const calls = configs.flatMap((config) =>
    scenarios.flatMap((scenario) => Array.from({ length: runs }, () => ({ scenario, config }))),
  )
  const cost = estimateCost(calls.map(({ config }) => config.model))
  console.log(`${calls.length} calls, about $${cost.toFixed(2)} in API charges.`)
  if (!values.yes) return console.log('Nothing was sent. Add --yes to run it.')

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error('Set ANTHROPIC_API_KEY, such as in .env.local')

  const folder = `eval-results/${new Date().toISOString().replaceAll(':', '-').slice(0, 19)}`
  mkdirSync(folder, { recursive: true })
  const results: Result[] = []
  let failed = 0
  let next = 0
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (next < calls.length) {
        const { scenario, config } = calls[next++]
        const label = `${config.model} ${config.effort} ${scenario.name}`
        try {
          results.push(await runOnce(scenario, config, apiKey))
        } catch (error) {
          failed++
          console.error(`${label} failed`, error)
          continue
        }
        // Saved after every call, as each one is paid for.
        writeFileSync(`${folder}/results.json`, JSON.stringify(results, null, 2))
        console.log(`${results.length + failed}/${calls.length} ${label}`)
      }
    }),
  )
  if (failed > 0) console.error(`${failed} calls threw and are left out of the report.`)

  writeFileSync(`${folder}/report.md`, report(results))
  console.log(`\n${report(results)}\nSaved in ${folder}`)
}
