import { handleAiRequest, type Deps } from '../_shared/aiHandler.ts'
import {
  suggestionsSchema,
  suggestRequestSchema,
  type SuggestRequest,
} from '../_shared/suggestions.ts'
import { suggestInput, SYSTEM_PROMPT, TOOLS_SYSTEM_PROMPT, toolsInput } from './prompt.ts'
import { pantryTools } from './tools.ts'

/**
 * What to ask Claude, either way (#95): 'prompt' sends the whole pantry up front; 'tools'
 * lets Claude look up what it needs.
 */
export const suggestAsk = (body: SuggestRequest, mode: Deps['suggestMode']) =>
  mode === 'tools'
    ? {
        schema: suggestionsSchema,
        system: TOOLS_SYSTEM_PROMPT,
        input: toolsInput(body),
        tools: pantryTools(body),
      }
    : { schema: suggestionsSchema, system: SYSTEM_PROMPT, input: suggestInput(body) }

/** Handles POST SuggestRequest: asks Claude for new recipes, or says why it couldn't. */
export const handleSuggest = (request: Request, deps: Deps): Promise<Response> =>
  handleAiRequest(request, deps, {
    name: 'suggest-recipes',
    bodySchema: suggestRequestSchema,
    maxBodyChars: 200_000,
    ask: (body) => suggestAsk(body, deps.suggestMode),
  })
