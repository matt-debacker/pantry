/**
 * Supabase returns query errors as plain `{ message, code, details, hint }`
 * objects, not `Error` instances, so screens that read `err.message` from an
 * `Error` would fall back to generic text. This turns any returned error into
 * an `Error` carrying the database's message (for example "You already belong
 * to a household").
 */
export function toError(error: unknown): Error {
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
