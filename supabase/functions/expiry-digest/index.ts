// Supabase Edge Function (Deno): the daily expiry digest (#10).
// Supabase Cron calls it every hour; each member gets at most one digest a day,
// at the hour they chose. See docs/supabase-setup.md for the secrets and schedule.
import { adminClient, createPushSender, unwrap } from '../_shared/pushSender.ts'
import { handleDigest, type Deps, type DueDigest } from './handler.ts'

const supabase = adminClient()

const deps: Deps = {
  ...(await createPushSender(supabase)),
  claimDueDigests: async () => unwrap<DueDigest[]>(await supabase.rpc('claim_due_digests')) ?? [],
  releaseDigest: async (digest) => {
    unwrap(
      await supabase.rpc('release_digest', {
        member: digest.user_id,
        local_date: digest.local_date,
      }),
    )
  },
}

Deno.serve((request) => handleDigest(request, deps))
