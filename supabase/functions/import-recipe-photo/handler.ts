import { handleAiRequest, type Deps } from '../_shared/aiHandler.ts'
import { MAX_PHOTO_CHARS, photoReplySchema, photoRequestSchema } from '../_shared/photoImport.ts'
import { SYSTEM_PROMPT } from './prompt.ts'

/** Handles POST PhotoRequest: has Claude read the recipe in the photo. The photo isn't kept here. */
export const handlePhoto = (request: Request, deps: Deps): Promise<Response> =>
  handleAiRequest(request, deps, {
    name: 'import-recipe-photo',
    bodySchema: photoRequestSchema,
    // The photo, and room for the units.
    maxBodyChars: MAX_PHOTO_CHARS + 10_000,
    ask: ({ photo, units }) => ({
      schema: photoReplySchema,
      system: SYSTEM_PROMPT,
      input: `Copy the recipe in this photo. The units you can use: ${JSON.stringify(units)}`,
      photos: [photo],
    }),
  })
