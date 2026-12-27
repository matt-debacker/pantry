import { connectionMessage } from './connection'

/**
 * Whether Supabase never answered. Its libraries put the browser's own words in the message
 * ("Failed to fetch", or "Load failed" on iPhone), but mark these errors: a query's has an empty
 * `code`, which the database never sends, and an auth call's has status 0.
 */
function neverAnswered(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { name, code, status } = error as { name?: unknown; code?: unknown; status?: unknown }
  return code === '' || (name === 'AuthRetryableFetchError' && status === 0)
}

/**
 * Supabase returns query errors as plain `{ message, code, details, hint }`
 * objects, not `Error` instances, so screens that read `err.message` from an
 * `Error` would fall back to generic text. This turns any returned error into
 * an `Error` carrying the database's message (for example "You already belong
 * to a household"), or plain words when there was no connection.
 */
export function toError(error: unknown): Error {
  if (neverAnswered(error)) return new Error(connectionMessage(), { cause: error })
  if (error instanceof Error) return error
  const message =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message: unknown }).message)
      : ''
  return Object.assign(new Error(message || 'Something went wrong'), { cause: error })
}

/** Unwraps a Supabase `{ data, error }` result, throwing the error as an `Error`. */
export function unwrap<T>({ data, error }: { data: T | null; error: unknown }): T {
  if (error) throw toError(error)
  return data as T
}
