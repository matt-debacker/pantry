// Supabase Edge Function (Deno): new recipes from Claude (#76, #94).
// The app calls it with its pantry; it answers { recipes } or { error }.
import { deps } from '../_shared/aiDeps.ts'
import { handleSuggest } from './handler.ts'

Deno.serve((request) => handleSuggest(request, deps))
