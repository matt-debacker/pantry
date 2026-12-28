import { handleAiRequest, type Deps } from '../_shared/aiHandler.ts'
import { MAX_PHOTO_CHARS } from '../_shared/photoImport.ts'
import { MAX_RECEIPT_PHOTOS, receiptReplySchema, receiptRequestSchema } from '../_shared/receipt.ts'
import { SYSTEM_PROMPT } from './prompt.ts'

/** Handles POST ReceiptRequest: has Claude list what a receipt says was bought. No photo is kept. */
export const handleReceipt = (request: Request, deps: Deps): Promise<Response> =>
  handleAiRequest(request, deps, {
    name: 'scan-receipt',
    bodySchema: receiptRequestSchema,
    // The photos, and room for the codes.
    maxBodyChars: MAX_RECEIPT_PHOTOS * MAX_PHOTO_CHARS + 10_000,
    // A weekly shop is a long reply, at about 80 tokens a line.
    timeoutMs: 90_000,
    ask: ({ photos, today, units, categories }) => ({
      schema: receiptReplySchema,
      system: SYSTEM_PROMPT,
      input: `List what was bought on ${
        photos.length === 1
          ? 'the receipt in this photo'
          : `the receipt in these ${photos.length} photos, which go from top to bottom`
      }. Today is ${today}. The units you can use: ${JSON.stringify(units)}. The categories you can use: ${JSON.stringify(categories)}`,
      photos,
      maxTokens: 16_000,
    }),
  })
