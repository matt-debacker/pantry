import type {
  DeleteAccountDone,
  DeleteAccountError,
  DeleteAccountRequest,
} from '../_shared/deleteAccount.ts'

export interface Person {
  id: string
  /** Apple's ID for them, when they have used Sign in with Apple. */
  appleUserId: string | null
}

export interface Deps {
  /**
   * The signed-in person the Authorization header belongs to, or null. 'deleted' when the token is
   * genuine but its account no longer exists.
   */
  personFor: (authorization: string) => Promise<Person | 'deleted' | null>
  /** Deletes everything in one step, or rejects with nothing deleted. */
  deleteAccount: (userId: string, alsoRecipes: boolean) => Promise<void>
  /** Ends the app's access to their Apple Account; false when it couldn't. */
  revokeApple: (code: string, appleUserId: string) => Promise<boolean>
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const STATUS: Record<DeleteAccountError, number> = {
  invalid_request: 400,
  signed_out: 401,
  unavailable: 502,
}

const MAX_CODE_CHARS = 2000

function reply(body: DeleteAccountDone | { error: DeleteAccountError }): Response {
  return new Response(JSON.stringify(body), {
    status: 'error' in body ? STATUS[body.error] : 200,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

async function readRequest(request: Request): Promise<DeleteAccountRequest | null> {
  const body = (await request.json().catch(() => null)) as Partial<DeleteAccountRequest> | null
  if (typeof body?.alsoRecipes !== 'boolean') return null
  const { alsoRecipes, appleCode } = body
  if (appleCode === undefined) return { alsoRecipes }
  if (typeof appleCode !== 'string' || appleCode.length > MAX_CODE_CHARS) return null
  return { alsoRecipes, appleCode }
}

/**
 * Handles POST DeleteAccountRequest: deletes the account of whoever is signed in, never one named
 * in the request. Apple's access is ended afterwards, so a failed deletion leaves the account
 * fully working, and a failure at Apple doesn't stop someone deleting their account.
 */
export async function handleDeleteAccount(request: Request, deps: Deps): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (request.method !== 'POST') return reply({ error: 'invalid_request' })
  try {
    const authorization = request.headers.get('Authorization')
    const person = authorization ? await deps.personFor(authorization) : null
    if (!person) return reply({ error: 'signed_out' })
    const asked = await readRequest(request)
    if (!asked) return reply({ error: 'invalid_request' })

    // A retry, when the answer to the attempt that deleted the account got lost. Which Apple user it
    // belonged to went with it, so Apple access may be left.
    if (person === 'deleted') {
      return reply({ deleted: true, appleAccessLeft: asked.appleCode !== undefined })
    }

    await deps.deleteAccount(person.id, asked.alsoRecipes)

    const { appleUserId } = person
    const revoked =
      appleUserId !== null &&
      asked.appleCode !== undefined &&
      (await deps.revokeApple(asked.appleCode, appleUserId).catch(() => false))
    return reply({ deleted: true, appleAccessLeft: appleUserId !== null && !revoked })
  } catch (error) {
    console.error('delete-account failed', error)
    return reply({ error: 'unavailable' })
  }
}
