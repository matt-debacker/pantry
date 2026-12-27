/** True when the device knows it has no connection. With poor signal it may not know. */
const isOffline = () => navigator.onLine === false

/** What to tell the person when a request got no answer. */
export const connectionMessage = () =>
  isOffline()
    ? "You're offline. Check your connection and try again."
    : "Couldn't connect. Check your connection and try again."

/**
 * `fetch` for the Supabase client. Supabase retries a failed read for about 7 seconds, which helps
 * with poor signal but only delays the error with none. It doesn't retry aborted requests, so a
 * request that fails while offline is marked as one.
 */
export const fetchUnlessOffline: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, init)
  } catch (cause) {
    if (!isOffline()) throw cause
    throw Object.assign(new Error('No connection', { cause }), { code: 'ABORT_ERR' })
  }
}
