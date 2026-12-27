import type { SupabaseClient } from '@supabase/supabase-js'
// The Edge Function's own contract, so the app and the function can't drift apart.
import type {
  DeleteAccountDone,
  DeleteAccountError,
  DeleteAccountRequest,
} from '../../../../supabase/functions/_shared/deleteAccount.ts'
import { functionErrorCode } from '../lib/functionError'
import { unwrap } from '../lib/supabaseError'

export type { DeleteAccountDone, DeleteAccountRequest }

/** What deleting an account would leave in its household. */
export interface HouseholdShare {
  /** Someone else is in the household, so it stays. */
  shared: boolean
  /** Recipes this person added to it. */
  ownRecipes: number
}

/** Deleting the signed-in person's account. */
export interface AccountClient {
  householdShare(householdId: string, userId: string): Promise<HouseholdShare>
  /** Deletes the account for good. Rejects, with nothing deleted, when it couldn't. */
  deleteAccount(request: DeleteAccountRequest): Promise<DeleteAccountDone>
}

/** Longer than the function gives Apple, which it asks twice. */
const TIMEOUT_MS = 40_000

const SIGNED_OUT: DeleteAccountError = 'signed_out'

export function supabaseAccountClient(client: SupabaseClient): AccountClient {
  // An attempt that got no answer may still have deleted the account.
  let unanswered = false
  return {
    async householdShare(householdId, userId) {
      const [others, recipes] = await Promise.all([
        client
          .from('household_members')
          .select('user_id')
          .eq('household_id', householdId)
          .neq('user_id', userId)
          .limit(1),
        client
          .from('recipes')
          .select('id', { count: 'exact', head: true })
          .eq('household_id', householdId)
          .eq('created_by', userId),
      ])
      unwrap(recipes)
      return {
        shared: unwrap<unknown[]>(others).length > 0,
        ownRecipes: recipes.count ?? 0,
      }
    },
    async deleteAccount(request) {
      const { data, error } = await client.functions.invoke<DeleteAccountDone>('delete-account', {
        body: request,
        timeout: TIMEOUT_MS,
      })
      if (error) {
        const code = await functionErrorCode(error)
        // The account from the unanswered attempt is gone, and so was its answer about Apple.
        if (code === SIGNED_OUT && unanswered) {
          return { deleted: true, appleAccessLeft: request.appleCode !== undefined }
        }
        unanswered ||= code === null
        throw new Error(
          code === SIGNED_OUT
            ? 'Your sign-in has ended. Sign in again to delete your account.'
            : 'Could not delete your account. Check your connection and try again.',
        )
      }
      return { deleted: true, appleAccessLeft: data?.appleAccessLeft === true }
    },
  }
}
