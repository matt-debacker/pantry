import { z } from 'zod'
import { jpegSchema } from './photoImport.ts'
import { MAX_UNITS } from './suggestions.ts'

/**
 * What the app and the scan-receipt function say to each other, and the shape Claude has to reply
 * in. See suggestions.ts for why they share it.
 */

/** A long receipt can be split over this many photos. */
export const MAX_RECEIPT_PHOTOS = 3

const code = z.string().min(1).max(40)

export const receiptRequestSchema = z.strictObject({
  /** In order, from the top of the receipt to the bottom. */
  photos: z.array(jpegSchema).min(1).max(MAX_RECEIPT_PHOTOS),
  /** The person's own date, to make sense of a printed one such as 03/12. */
  today: z.iso.date(),
  /** The unit and category codes a line can use. */
  units: z.array(code).min(1).max(MAX_UNITS),
  categories: z.array(code).min(1).max(40),
})

export type ReceiptRequest = z.infer<typeof receiptRequestSchema>

/** Prices are left out on purpose: the app doesn't track spending, so they aren't asked for. */
export const receiptReplySchema = z.object({
  store: z.string().max(100).nullable().describe('The store’s name, or null'),
  purchasedOn: z.string().max(40).nullable().describe('YYYY-MM-DD when a date is printed, or null'),
  lines: z
    .array(
      z.object({
        receiptText: z
          .string()
          .max(200)
          .describe('The line as printed, without its price, such as "GV WHL MLK 1GAL"'),
        name: z
          .string()
          .max(200)
          .describe('What it is in plain words, such as "Whole milk". Empty when unreadable'),
        quantity: z.number().describe('How many packages, or the weight of loose food'),
        unit: z
          .string()
          .max(40)
          .nullable()
          .describe('A unit given, for a weight or a container such as cans. Null for a count'),
        packageSize: z.number().nullable().describe('What one package holds, such as 1 for 1 gal'),
        packageUnit: z.string().max(40).nullable().describe('One of the units given, or null'),
        category: z.string().max(40).nullable().describe('One of the categories given, or null'),
        isFood: z.boolean(),
        unsure: z.boolean().describe('True when the name, amount or category is a guess'),
      }),
    )
    .max(200)
    .describe('Empty when no receipt can be read'),
})

export type ReceiptReply = z.infer<typeof receiptReplySchema>
export type ReceiptLine = ReceiptReply['lines'][number]
