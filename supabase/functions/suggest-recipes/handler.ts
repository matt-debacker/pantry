import { handleAiRequest, type Deps } from '../_shared/aiHandler.ts'
import { suggestionsSchema, suggestRequestSchema } from '../_shared/suggestions.ts'
import { suggestInput, SYSTEM_PROMPT } from './prompt.ts'

/** Handles POST SuggestRequest: asks Claude for new recipes, or says why it couldn't. */
export const handleSuggest = (request: Request, deps: Deps): Promise<Response> =>
  handleAiRequest(request, deps, {
    name: 'suggest-recipes',
    bodySchema: suggestRequestSchema,
    maxBodyChars: 200_000,
    ask: (body) => ({
      schema: suggestionsSchema,
      system: SYSTEM_PROMPT,
      input: suggestInput(body),
    }),
    answerWith: (data, callId) => ({ ...data, callId }),
  })
