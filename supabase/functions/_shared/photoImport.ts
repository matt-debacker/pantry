import { z } from 'zod'
import { ingredientSchema, MAX_UNITS } from './suggestions.ts'

/**
 * What the app and the import-recipe-photo function say to each other, and the shape Claude has to
 * reply in. See suggestions.ts for why they share it.
 */

/** The app shrinks a photo to well under this. In base64, so about 3 MB of JPEG. */
export const MAX_PHOTO_CHARS = 4_000_000

/** A JPEG as base64. Every JPEG starts with the same bytes, which read "/9j/". */
export const jpegSchema = z
  .string()
  .max(MAX_PHOTO_CHARS)
  .regex(/^\/9j\/[A-Za-z0-9+/]+={0,2}$/)

export const photoRequestSchema = z.strictObject({
  photo: jpegSchema,
  /** The unit codes a recipe can use. */
  units: z.array(z.string().min(1).max(40)).min(1).max(MAX_UNITS),
})

export type PhotoRequest = z.infer<typeof photoRequestSchema>

/**
 * An ingredient, and the heading it is under. A function from before sections leaves that out. It has
 * no limit here, as refusing a long one would lose the whole recipe: the app shortens it.
 */
const photoIngredientSchema = ingredientSchema.extend({
  section: z
    .string()
    .nullish()
    .describe('The heading it is listed under, such as "Batter". Null when it is under none'),
})

export const photoReplySchema = z.object({
  recipe: z
    .object({
      title: z.string().min(1).max(200),
      ingredients: z.array(photoIngredientSchema).min(1).max(80),
      steps: z
        .array(z.string().min(1).max(3000))
        .max(60)
        .describe('In order, without their numbers. Empty when the photo shows none'),
    })
    .nullable()
    .describe('Null when the photo shows no recipe that can be read'),
})

export type PhotoReply = z.infer<typeof photoReplySchema>
