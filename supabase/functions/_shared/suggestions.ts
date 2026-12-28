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

/** Styles can be the person's own words, so they are kept too short and few to ask much else. */
export const MAX_STYLES = 20
export const MAX_STYLE_LENGTH = 30

/** The most ideas the household wanted more, or less, of that go along. */
export const MAX_FEEDBACK = 10
export const FEEDBACK_REASON_CODES = ['too_long', 'not_our_taste', 'too_much_to_buy'] as const
export type FeedbackReason = (typeof FEEDBACK_REASON_CODES)[number]

const dislikedSchema = z.strictObject({
  title: name,
  reason: z.enum(FEEDBACK_REASON_CODES).nullable(),
})
export type DislikedIdea = z.infer<typeof dislikedSchema>

/** What the app sends: only pantry items, unit codes, styles, past titles and feedback on them. Unknown fields are refused. */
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
  styles: z.array(z.string().trim().min(1).max(MAX_STYLE_LENGTH)).max(MAX_STYLES),
  avoid: z.array(name).max(MAX_AVOID),
  /** Titles of earlier ideas the household wanted more of. Left out when there are none. */
  liked: z.array(name).max(MAX_FEEDBACK).optional(),
  /** The same for less of, with why. */
  disliked: z.array(dislikedSchema).max(MAX_FEEDBACK).optional(),
})

export type SuggestRequest = z.infer<typeof suggestRequestSchema>

/** An ingredient the way Claude writes one. */
export const ingredientSchema = z.object({
  name: name.describe('The ingredient alone, such as "onion"'),
  amount: z.number().nullable().describe('Null when there is no set amount'),
  unit: z.string().max(40).nullable().describe('One of the units given, or null'),
  note: z.string().max(200).nullable().describe('Preparation, such as "chopped"'),
})

export type WrittenIngredient = z.infer<typeof ingredientSchema>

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
        ingredients: z.array(ingredientSchema).min(1).max(40),
        steps: z.array(z.string().min(1).max(1000)).min(1).max(20),
      }),
    )
    .max(3),
})

export type Suggestions = z.infer<typeof suggestionsSchema>

/** What the function answers: Claude's reply and the logged call it came from. */
export const suggestReplySchema = suggestionsSchema.extend({ callId: z.uuid().optional() })
export type SuggestReply = z.infer<typeof suggestReplySchema>
export type SuggestedRecipe = Suggestions['recipes'][number]

/** Why Claude couldn't be asked, for the app to show the right note. */
export type AiError =
  'signed_out' | 'invalid_request' | 'no_household' | 'ai_off' | 'daily_cap' | 'unavailable'

export type SuggestError = AiError
