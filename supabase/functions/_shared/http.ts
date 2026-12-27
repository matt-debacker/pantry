const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/** Answers the OPTIONS request sent before the real one, to ask whether the app may call. */
export function preflightReply(): Response {
  return new Response('ok', { headers: CORS_HEADERS })
}

/** Makes a function's `reply`: JSON the app can read, with the status its error code maps to. */
export function replier<Body extends object, ErrorCode extends string>(
  statuses: Record<ErrorCode, number>,
) {
  return (body: Body | { error: ErrorCode }): Response =>
    new Response(JSON.stringify(body), {
      status: 'error' in body ? statuses[body.error as ErrorCode] : 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    })
}
