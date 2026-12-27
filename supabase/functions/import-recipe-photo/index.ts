// Supabase Edge Function (Deno): reads the recipe in a photo with Claude (#15).
// The app calls it with { photo, units }; it answers { recipe }, null when there is none, or { error }.
import { deps } from '../_shared/aiDeps.ts'
import { handlePhoto } from './handler.ts'

Deno.serve((request) => handlePhoto(request, deps))
