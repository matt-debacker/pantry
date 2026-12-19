import { digestMessage, type DigestItem, type DigestMessage } from './message.ts'

/** One member's digest, as claim_due_digests returns it. */
export interface DueDigest {
  user_id: string
  channel: 'push' | 'email' | 'both'
  local_date: string
  items: DigestItem[]
}

export interface PushTarget {
  /** A web push address, or an iPhone's device token when `kind` is 'apns'. */
  endpoint: string
  user_id: string
  p256dh: string
  auth: string
  /** Defaults to 'web'. */
  kind?: 'web' | 'apns'
}

/**
 * `gone`: the browser or phone withdrew the subscription for good.
 * `failed`: worth another try (push service down, rate limited, network).
 * `rejected`: the push service refused this message, so trying again won't help.
 */
export type PushResult = 'sent' | 'gone' | 'failed' | 'rejected'

/** Sorts a push service's error status into a PushResult. */
export function pushResultForStatus(status: number): Exclude<PushResult, 'sent'> {
  if (status === 404 || status === 410) return 'gone'
  if (status === 429 || status >= 500) return 'failed'
  return 'rejected'
}

export interface Deps {
  /** Marks due members as done for today and returns those with something to report. */
  claimDueDigests: () => Promise<DueDigest[]>
  pushTargets: (userIds: string[]) => Promise<PushTarget[]>
  sendPush: (target: PushTarget, message: DigestMessage) => Promise<PushResult>
  removePushTargets: (endpoints: string[]) => Promise<void>
  /** Hands a member's claim back so the next hourly run tries again. */
  releaseDigest: (digest: DueDigest) => Promise<void>
}

export interface DigestRunSummary {
  members: number
  sent: number
  failed: number
  removed: number
  /** Members whose every browser failed, left for the next run to retry. */
  retrying: number
  /** Members due a push digest who have no browser signed up, so got nothing. */
  noBrowser: number
  /** Members who chose email only, which isn't built yet. */
  skipped: number
}

const wantsPush = (digest: DueDigest) => digest.channel !== 'email'

/**
 * One hourly run: claims the due digests and pushes each to every browser its
 * member has allowed. Safe to call any number of times, since a member is
 * claimed at most once a day. Delivery is at most once: if the run dies after
 * claiming, that day's digest is lost rather than risking two.
 */
export async function runDigest(deps: Deps): Promise<DigestRunSummary> {
  const digests = await deps.claimDueDigests()
  const pushDigests = digests.filter(wantsPush)
  let targets: PushTarget[] = []
  try {
    if (pushDigests.length)
      targets = await deps.pushTargets(pushDigests.map((digest) => digest.user_id))
  } catch (error) {
    // Nothing was sent, so hand every claim back for the next run.
    await Promise.allSettled(pushDigests.map((digest) => deps.releaseDigest(digest)))
    throw error
  }

  // A household has a handful of browsers, so all pushes go out at once.
  const sends = await Promise.all(
    pushDigests.map(async (digest) => {
      const message = digestMessage(digest.items, digest.local_date)
      const mine = targets.filter((target) => target.user_id === digest.user_id)
      const results = await Promise.all(
        mine.map(async (target) => ({
          target,
          result: await deps.sendPush(target, message).catch((): PushResult => 'failed'),
        })),
      )
      return { digest, results }
    }),
  )
  const results = sends.flatMap((send) => send.results)

  // Retry a member when a browser failed and none took it. Withdrawn browsers
  // and refused messages won't do better next hour, so they don't count.
  const toRetry = sends
    .filter(({ results }) => results.some(({ result }) => result === 'failed'))
    .filter(({ results }) => !results.some(({ result }) => result === 'sent'))
    .map(({ digest }) => digest)
  const gone = results
    .filter(({ result }) => result === 'gone')
    .map(({ target }) => target.endpoint)

  // Cleanup and retries are independent: one failing doesn't stop the other,
  // and the run still reports the failure.
  const outcomes = await Promise.allSettled([
    gone.length ? deps.removePushTargets(gone) : Promise.resolve(),
    ...toRetry.map((digest) => deps.releaseDigest(digest)),
  ])
  const failure = outcomes.find((outcome) => outcome.status === 'rejected')
  if (failure) throw failure.reason

  return {
    members: digests.length,
    sent: results.filter(({ result }) => result === 'sent').length,
    failed: results.filter(({ result }) => result === 'failed' || result === 'rejected').length,
    removed: gone.length,
    retrying: toRetry.length,
    noBrowser: sends.filter(({ results }) => results.length === 0).length,
    skipped: digests.length - pushDigests.length,
  }
}

/** Handles the scheduled POST. Supabase checks the caller's key before this runs. */
export async function handleDigest(request: Request, deps: Deps): Promise<Response> {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  try {
    const summary = await runDigest(deps)
    return Response.json(summary)
  } catch (error) {
    console.error('expiry digest failed', error)
    return Response.json({ error: 'digest_failed' }, { status: 500 })
  }
}
