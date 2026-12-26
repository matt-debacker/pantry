import { z } from 'zod'

/**
 * What the app and the suggest-recipes function say to each other, and the
 * shape Claude has to reply in. The types, the schema sent to Claude and the
 * checks on both sides all come from here, so they can't drift apart.
 */

export const MAX_PANTRY_ITEMS = 300
export const MAX_UNITS = 60
/** Titles already suggested, so asking again brings something else. */
export const MAX_AVOID = 20

const name = z.string().min(1).max(200)
const date = z.iso.date()
const unitCode = z.string().min(1).max(40)

/** Fixed choices rather than free text, so the function can't be used to ask Claude anything else. */
export const STYLES = ['quick', 'vegetarian', 'one_pan'] as const
export type Style = (typeof STYLES)[number]

/** What the app sends: only pantry items, unit codes and fixed choices. Unknown fields are refused. */
export const suggestRequestSchema = z.strictObject({
  /** The person's own date, to judge what expires soon. */
  today: date,
  pantry: z
    .array(
      z.strictObject({
        name,
        quantity: z.number().positive(),
        /** A unit code, such as "g" or "count". */
        unit: unitCode,
        expiryDate: date.nullable(),
      }),
    )
    .min(1)
    .max(MAX_PANTRY_ITEMS),
  /** The unit codes a recipe can use. */
  units: z.array(unitCode).min(1).max(MAX_UNITS),
  styles: z.array(z.enum(STYLES)).max(STYLES.length),
  avoid: z.array(name).max(MAX_AVOID),
})

export type SuggestRequest = z.infer<typeof suggestRequestSchema>

/**
 * Claude's reply: new recipes. It isn't asked what is in stock or what to buy; the app works
 * that out itself, so a wrong claim about the pantry can't reach the person.
 */
export const suggestionsSchema = z.object({
  recipes: z
    .array(
      z.object({
        title: name,
        description: z
          .string()
          .min(1)
          .max(400)
          .describe('One sentence on what the dish is like. Nothing about the pantry or expiry'),
        ingredients: z
          .array(
            z.object({
              name: name.describe('The ingredient alone, such as "onion"'),
              amount: z.number().nullable().describe('Null when there is no set amount'),
              unit: z.string().max(40).nullable().describe('One of the units given, or null'),
              note: z.string().max(200).nullable().describe('Preparation, such as "chopped"'),
            }),
          )
          .min(1)
          .max(40),
        steps: z.array(z.string().min(1).max(1000)).min(1).max(20),
      }),
    )
    .max(3),
})

export type Suggestions = z.infer<typeof suggestionsSchema>
export type SuggestedRecipe = Suggestions['recipes'][number]

/** Why there are no suggestions, for the app to show the right note. */
export type SuggestError =
  'signed_out' | 'invalid_request' | 'no_household' | 'ai_off' | 'daily_cap' | 'unavailable'
