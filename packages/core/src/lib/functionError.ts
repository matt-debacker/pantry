/** The `error` code in an Edge Function's error response, or null when it didn't answer with one. */
export async function functionErrorCode(error: unknown): Promise<unknown> {
  const response = (error as { context?: unknown }).context
  if (!(response instanceof Response)) return null
  const body: unknown = await response.json().catch(() => null)
  return body && typeof body === 'object' && 'error' in body ? body.error : null
}
