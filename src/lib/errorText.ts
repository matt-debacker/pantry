/** What to tell the person about something caught: its own message, or `fallback` when it has none. */
export const errorText = (err: unknown, fallback = 'Something went wrong') =>
  err instanceof Error && err.message ? err.message : fallback
