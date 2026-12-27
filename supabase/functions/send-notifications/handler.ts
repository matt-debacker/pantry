import type { PushResult, PushSender } from '../_shared/push.ts'
import { notificationMessage, type UnsentNotification } from './message.ts'

export interface Deps extends PushSender {
  /** Hands over each new notification once. */
  claimUnsent: () => Promise<UnsentNotification[]>
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/**
 * Pushes every notification that hasn't been yet, to all its member's phones and browsers. Each is
 * tried once: one that fails is still on the Notifications screen.
 */
export async function sendUnsent(deps: Deps): Promise<void> {
  const notifications = await deps.claimUnsent()
  if (!notifications.length) return
  const targets = await deps.pushTargets([...new Set(notifications.map((n) => n.user_id))])
  const results = await Promise.all(
    notifications.flatMap((notification) =>
      targets
        .filter((target) => target.user_id === notification.user_id)
        .map(async (target) => ({
          endpoint: target.endpoint,
          result: await deps
            .sendPush(target, notificationMessage(notification))
            .catch((): PushResult => 'failed'),
        })),
    ),
  )
  const gone = results.filter(({ result }) => result === 'gone').map(({ endpoint }) => endpoint)
  if (gone.length) await deps.removePushTargets([...new Set(gone)])
}

/**
 * Handles the POST the app makes after an invite or a join. It answers before sending, and always
 * the same, so neither the answer nor its timing tells an inviter whether an email has an account.
 * A call only sends what is already waiting, so it needs nothing from the request.
 */
export function handleSend(
  request: Request,
  deps: Deps,
  /** Keeps the function running until the work is done, after it has answered. */
  finishLater: (work: Promise<void>) => void,
): Response {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: CORS_HEADERS })
  }
  finishLater(
    sendUnsent(deps).catch((error) => console.error('sending notifications failed', error)),
  )
  return Response.json({ accepted: true }, { status: 202, headers: CORS_HEADERS })
}
