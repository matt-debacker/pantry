// Supabase Edge Function (Deno): deletes recipe photos that no recipe uses any more (#15).
// Supabase Cron calls it every hour. See docs/supabase-setup.md for the schedule.
import { adminClient, unwrap } from '../_shared/pushSender.ts'
import { handleClean, type Deps } from './handler.ts'

const supabase = adminClient()

const deps: Deps = {
  unusedPhotos: async () => unwrap<string[]>(await supabase.rpc('unused_recipe_photos')) ?? [],
  deletePhotos: async (paths) =>
    unwrap(await supabase.storage.from('recipe-photos').remove(paths)).length,
}

Deno.serve((request) => handleClean(request, deps))
