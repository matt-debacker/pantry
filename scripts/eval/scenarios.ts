import { readdirSync, readFileSync } from 'node:fs'
import { BUILT_IN_UNITS } from '../../packages/core/src/inventory/reference'
import type { StockedBatch } from '../../packages/core/src/inventory/types'
import { suggestRequest } from '../../packages/core/src/recipes/suggestClient'

/** A made-up pantry and what a good answer to it looks like. Never real household data. */
export interface Scenario {
  name: string
  about: string
  styles?: string[]
  avoid?: string[]
  /** Words no title or ingredient may have. */
  banned?: string[]
  /** Names that are fine although they have a banned word, such as "coconut milk". */
  allowed?: string[]
  /** Every recipe needs an ingredient with one of these, so a cuisine shows in more than the title. */
  needsOneOf?: string[]
  pantry: {
    name: string
    qty: number
    unit: string
    /** Days from today; negative is expired. */
    expiresIn?: number
    category?: string
  }[]
}

/** Fixed, so a scenario means the same thing whenever it is run. */
export const TODAY = new Date(2027, 0, 15)
export const STAPLES = ['salt', 'pepper', 'olive oil', 'vegetable oil']

const FOLDER = 'test/fixtures/suggest'

export function loadScenarios(): Scenario[] {
  return readdirSync(FOLDER)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => ({
      name: file.replace('.json', ''),
      ...JSON.parse(readFileSync(`${FOLDER}/${file}`, 'utf8')),
    }))
}

export function stockOf({ pantry }: Scenario): StockedBatch[] {
  return pantry.map(({ name, qty, unit, expiresIn, category = 'other' }) => {
    const expiry = new Date(TODAY)
    expiry.setDate(expiry.getDate() + (expiresIn ?? 0))
    return {
      id: name,
      productId: name,
      quantity: qty,
      unit,
      location: 'fridge',
      expiryDate: expiresIn === undefined ? null : expiry.toLocaleDateString('en-CA'),
      createdAt: '',
      product: {
        id: name,
        householdId: 'eval',
        name,
        brand: null,
        category,
        barcode: null,
        packageSize: null,
        packageUnit: null,
      },
    }
  })
}

/** What the app would send for this scenario. */
export const requestFor = (scenario: Scenario) =>
  suggestRequest(stockOf(scenario), BUILT_IN_UNITS, {
    styles: scenario.styles,
    avoid: scenario.avoid,
    today: TODAY,
  })!
