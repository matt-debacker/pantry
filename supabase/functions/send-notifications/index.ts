// Supabase Edge Function (Deno): pushes household invites and joins (#177).
// The app calls it right after either. See docs/supabase-setup.md for deploying it.
import { adminClient, createPushSender, unwrap } from '../_shared/pushSender.ts'
import { handleSend, type Deps } from './handler.ts'
import type { UnsentNotification } from './message.ts'

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void }

const supabase = adminClient()

const deps: Deps = {
  ...(await createPushSender(supabase)),
  claimUnsent: async () =>
    unwrap<UnsentNotification[]>(await supabase.rpc('claim_unsent_notifications')) ?? [],
}

Deno.serve((request) => handleSend(request, deps, (work) => EdgeRuntime.waitUntil(work)))
