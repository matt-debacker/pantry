// @vitest-environment node
import { generateKeyPairSync } from 'node:crypto'
import {
  pushResultForStatus,
  runDigest,
  handleDigest,
  type Deps,
  type DueDigest,
  type PushTarget,
} from '../../supabase/functions/expiry-digest/handler'
import { digestMessage } from '../../supabase/functions/expiry-digest/message'
import { vapidJwks } from '../../supabase/functions/expiry-digest/vapid'

describe('digestMessage', () => {
  it('counts expired and soon items and groups names by day', () => {
    const message = digestMessage(
      [
        { name: 'Bread', expiry_date: '2030-01-08' },
        { name: 'Jam', expiry_date: '2030-01-09' },
        { name: 'Milk', expiry_date: '2030-01-10' },
        { name: 'Milk', expiry_date: '2030-01-10' },
        { name: 'Eggs', expiry_date: '2030-01-11' },
        { name: 'Cheese', expiry_date: '2030-01-13' },
      ],
      '2030-01-10',
    )
    expect(message).toEqual({
      title: 'Shelf To Table: 2 expired, 4 expiring soon',
      body: 'Expired: Bread, Jam\nToday: Milk\nTomorrow: Eggs\nIn 3 days: Cheese',
      url: '/',
    })
  })

  it('keeps a long digest short enough for a push message', () => {
    const many = Array.from({ length: 300 }, (_, i) => ({
      name: `${'Very long product name '.repeat(5)}${i}`,
      expiry_date: `2030-01-${String(7 + (i % 7)).padStart(2, '0')}`,
    }))
    const message = digestMessage(many, '2030-01-10')
    expect(message.title).toBe('Shelf To Table: 129 expired, 171 expiring soon')
    expect(message.body.length).toBeLessThanOrEqual(1000)
    expect(message.body.split('\n')[0]).toMatch(/^Expired: .{39}…, .* and 124 more$/)
  })

  it('leaves out a count that is zero', () => {
    expect(digestMessage([{ name: 'Milk', expiry_date: '2030-01-12' }], '2030-01-10').title).toBe(
      'Shelf To Table: 1 expiring soon',
    )
    expect(digestMessage([{ name: 'Milk', expiry_date: '2030-01-01' }], '2030-01-10').title).toBe(
      'Shelf To Table: 1 expired',
    )
  })
})

const milk = [{ name: 'Milk', expiry_date: '2030-01-10' }]
const digest = (user_id: string, channel: DueDigest['channel'] = 'push'): DueDigest => ({
  user_id,
  channel,
  local_date: '2030-01-10',
  items: milk,
})
const target = (user_id: string, endpoint: string): PushTarget => ({
  user_id,
  endpoint,
  p256dh: 'key',
  auth: 'secret',
})

function fakeDeps(
  digests: DueDigest[],
  targets: PushTarget[],
  results: Record<string, string> = {},
) {
  return {
    claimDueDigests: vi.fn(async () => digests),
    pushTargets: vi.fn(async (ids: string[]) => targets.filter((t) => ids.includes(t.user_id))),
    sendPush: vi.fn(async (t: PushTarget) => (results[t.endpoint] ?? 'sent') as 'sent'),
    removePushTargets: vi.fn(async () => {}),
    releaseDigest: vi.fn(async () => {}),
  } satisfies Deps
}

describe('runDigest', () => {
  it('pushes each member’s digest to each of their browsers', async () => {
    const deps = fakeDeps(
      [digest('ann'), digest('bo', 'both')],
      [target('ann', 'https://a/1'), target('ann', 'https://a/2'), target('bo', 'https://b/1')],
    )
    expect(await runDigest(deps)).toEqual({
      members: 2,
      sent: 3,
      failed: 0,
      removed: 0,
      retrying: 0,
      noBrowser: 0,
      skipped: 0,
    })
    expect(deps.sendPush).toHaveBeenCalledWith(
      target('bo', 'https://b/1'),
      expect.objectContaining({ body: 'Today: Milk' }),
    )
  })

  it('removes withdrawn browsers and retries a member none of whose browsers took it', async () => {
    const deps = fakeDeps(
      [digest('ann'), digest('bo')],
      [
        target('ann', 'https://a/gone'),
        target('ann', 'https://a/down'),
        target('bo', 'https://b/down'),
        target('bo', 'https://b/1'),
      ],
      { 'https://a/gone': 'gone', 'https://a/down': 'failed', 'https://b/down': 'failed' },
    )
    expect(await runDigest(deps)).toMatchObject({ sent: 1, failed: 2, removed: 1, retrying: 1 })
    expect(deps.removePushTargets).toHaveBeenCalledWith(['https://a/gone'])
    expect(deps.releaseDigest).toHaveBeenCalledTimes(1)
    expect(deps.releaseDigest).toHaveBeenCalledWith(digest('ann'))
  })

  it('counts a member with no browser signed up', async () => {
    const deps = fakeDeps([digest('ann')], [])
    expect(await runDigest(deps)).toMatchObject({ members: 1, sent: 0, noBrowser: 1, retrying: 0 })
  })

  it('removes withdrawn browsers even when handing a claim back fails', async () => {
    const deps = fakeDeps(
      [digest('ann'), digest('bo')],
      [target('ann', 'https://a/down'), target('bo', 'https://b/gone')],
      { 'https://a/down': 'failed', 'https://b/gone': 'gone' },
    )
    deps.releaseDigest.mockRejectedValue(new Error('database down'))
    await expect(runDigest(deps)).rejects.toThrow('database down')
    expect(deps.removePushTargets).toHaveBeenCalledWith(['https://b/gone'])
  })

  it('hands claims back when removing withdrawn browsers fails', async () => {
    const deps = fakeDeps(
      [digest('ann'), digest('bo')],
      [target('ann', 'https://a/down'), target('bo', 'https://b/gone')],
      { 'https://a/down': 'failed', 'https://b/gone': 'gone' },
    )
    deps.removePushTargets.mockRejectedValue(new Error('database down'))
    await expect(runDigest(deps)).rejects.toThrow('database down')
    expect(deps.releaseDigest).toHaveBeenCalledWith(digest('ann'))
  })

  it('hands every claim back when the browsers can’t be looked up', async () => {
    const deps = fakeDeps([digest('ann'), digest('cy', 'email')], [])
    deps.pushTargets.mockRejectedValue(new Error('timeout'))
    await expect(runDigest(deps)).rejects.toThrow('timeout')
    expect(deps.releaseDigest).toHaveBeenCalledTimes(1)
    expect(deps.releaseDigest).toHaveBeenCalledWith(digest('ann'))
  })

  it('counts a push that throws as failed', async () => {
    const deps = fakeDeps([digest('ann')], [target('ann', 'https://a/1')])
    deps.sendPush.mockRejectedValue(new Error('boom'))
    expect(await runDigest(deps)).toMatchObject({ failed: 1, retrying: 1 })
  })

  it('does not retry a message the push service refused', async () => {
    const deps = fakeDeps([digest('ann')], [target('ann', 'https://a/1')], {
      'https://a/1': 'rejected',
    })
    expect(await runDigest(deps)).toMatchObject({ failed: 1, retrying: 0 })
    expect(deps.releaseDigest).not.toHaveBeenCalled()
  })

  it('sorts push service errors into gone, retry and refused', () => {
    expect([404, 410, 429, 500, 503, 400, 403, 413].map(pushResultForStatus)).toEqual([
      'gone',
      'gone',
      'failed',
      'failed',
      'failed',
      'rejected',
      'rejected',
      'rejected',
    ])
  })

  it('does not retry a member whose only browser was withdrawn', async () => {
    const deps = fakeDeps([digest('ann')], [target('ann', 'https://a/gone')], {
      'https://a/gone': 'gone',
    })
    expect(await runDigest(deps)).toMatchObject({ removed: 1, retrying: 0 })
    expect(deps.releaseDigest).not.toHaveBeenCalled()
  })

  it('skips email-only members and does nothing when no one is due', async () => {
    const emailOnly = fakeDeps([digest('cy', 'email')], [target('cy', 'https://c/1')])
    expect(await runDigest(emailOnly)).toMatchObject({ members: 1, sent: 0, skipped: 1 })
    expect(emailOnly.pushTargets).not.toHaveBeenCalled()

    const nobody = fakeDeps([], [])
    expect(await runDigest(nobody)).toMatchObject({ members: 0, sent: 0 })
    expect(nobody.sendPush).not.toHaveBeenCalled()
  })
})

describe('handleDigest', () => {
  it('answers a POST with the run summary', async () => {
    const response = await handleDigest(
      new Request('https://x', { method: 'POST' }),
      fakeDeps([], []),
    )
    expect(await response.json()).toMatchObject({ members: 0 })
  })

  it('reports a failed run as an error', async () => {
    const deps = fakeDeps([], [])
    deps.claimDueDigests.mockRejectedValue(new Error('database down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await handleDigest(new Request('https://x', { method: 'POST' }), deps)
    expect(response.status).toBe(500)
  })

  it('refuses other methods', async () => {
    const response = await handleDigest(new Request('https://x'), fakeDeps([], []))
    expect(response.status).toBe(405)
  })
})

describe('vapidJwks', () => {
  it('turns base64url VAPID keys into JWKs Web Crypto can sign with', async () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const jwk = privateKey.export({ format: 'jwk' })
    const raw = Buffer.concat([
      Buffer.of(4),
      Buffer.from(jwk.x!, 'base64url'),
      Buffer.from(jwk.y!, 'base64url'),
    ])
    const keys = vapidJwks(raw.toString('base64url'), jwk.d!)
    expect(keys.privateKey).toMatchObject({ x: jwk.x, y: jwk.y, d: jwk.d })
    const algorithm = { name: 'ECDSA', namedCurve: 'P-256' }
    await expect(
      crypto.subtle.importKey('jwk', keys.privateKey, algorithm, false, ['sign']),
    ).resolves.toBeDefined()
  })

  it('rejects keys of the wrong shape', () => {
    expect(() => vapidJwks('', '')).toThrow('not a P-256 key')
  })
})
