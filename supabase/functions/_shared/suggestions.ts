import { z } from 'zod'

/**
 * What the app and the suggest-recipes function say to each other, and the
 * shape Claude has to reply in. The types, the schema sent to Claude and the
 * checks on both sides all come from here, so they can't drift apart.
 */

/** Rows from the top of the ranking that are worth asking about. */
export const MAX_RECIPES = 8
export const MAX_PANTRY_ITEMS = 300
export const MAX_INGREDIENTS = 60

const name = z.string().min(1).max(200)
const date = z.iso.date()

/** What the app sends: only pantry items and shortlisted recipes. Unknown fields are refused. */
export const suggestRequestSchema = z.strictObject({
  /** The person's own date, to judge what expires soon. */
  today: date,
  pantry: z
    .array(
      z.strictObject({
        name,
        quantity: z.number().positive(),
        /** A unit code, such as "g" or "count". */
        unit: z.string().min(1).max(40),
        expiryDate: date.nullable(),
      }),
    )
    .max(MAX_PANTRY_ITEMS),
  recipes: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(100),
        title: name,
        /** One line each, such as "2 cups flour, sifted". */
        ingredients: z.array(z.string().min(1).max(300)).max(MAX_INGREDIENTS),
      }),
    )
    .min(1)
    .max(MAX_RECIPES),
})

export type SuggestRequest = z.infer<typeof suggestRequestSchema>

const names = z.array(name).max(MAX_INGREDIENTS)

/** Claude's reply. This checks its shape only; whether its claims are true is checked separately (#77). */
export const suggestionsSchema = z.object({
  suggestions: z
    .array(
      z.object({
        recipeId: z.string().describe('The id of one of the recipes given'),
        title: name,
        usesIngredients: names.describe('Pantry items the recipe uses'),
        missingIngredients: names.describe('Ingredients that are not in the pantry'),
        usesExpiring: names.describe('Pantry items it uses that are expired or expire soon'),
        swaps: z
          .array(z.object({ missing: name, use: name }))
          .max(20)
          .describe('Sensible substitutes from the pantry for missing ingredients; often empty'),
        reason: z.string().min(1).max(500).describe('One or two short sentences for the person'),
      }),
    )
    .max(MAX_RECIPES),
})

export type Suggestions = z.infer<typeof suggestionsSchema>
export type Suggestion = Suggestions['suggestions'][number]

/** Why there are no suggestions, for the app to show the right note. */
export type SuggestError =
  'signed_out' | 'invalid_request' | 'no_household' | 'ai_off' | 'daily_cap' | 'unavailable'
