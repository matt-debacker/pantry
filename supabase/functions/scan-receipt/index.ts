// Supabase Edge Function (Deno): reads a grocery receipt with Claude (#96).
// The app calls it with { photos, today, units, categories }; it answers { store, purchasedOn,
// lines }, with no lines when there is no receipt to read, or { error }.
import { deps } from '../_shared/aiDeps.ts'
import { handleReceipt } from './handler.ts'

Deno.serve((request) => handleReceipt(request, deps))
