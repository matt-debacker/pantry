// @vitest-environment node
import {
  runDigest,
  handleDigest,
  type Deps,
  type DueDigest,
} from '../../supabase/functions/expiry-digest/handler'
import type { PushTarget } from '../../supabase/functions/_shared/push'
import { digestMessage } from '../../supabase/functions/expiry-digest/message'

describe('digestMessage', () => {
  const titleFor = (...dates: string[]) =>
    digestMessage(
      dates.map((expiry_date) => ({ name: 'Milk', expiry_date })),
      '2030-01-10',
    ).title

  it('says how many items there are, without naming them', () => {
    expect(
      digestMessage(
        [
          { name: 'Milk', expiry_date: '2030-01-10' },
          { name: 'Eggs', expiry_date: '2030-01-11' },
          { name: 'Cheese', expiry_date: '2030-01-13' },
        ],
        '2030-01-10',
      ),
    ).toEqual({
      title: '3 items expire soon',
      body: 'Tap to see what to use soon.',
      kind: 'expiry_digest',
      topic: 'expiry-digest',
    })
  })

  it('counts expired items apart, and leaves out a count that is zero', () => {
    expect(titleFor('2030-01-10')).toBe('1 item expires soon')
    expect(titleFor('2030-01-09')).toBe('1 item expired')
    expect(titleFor('2030-01-08', '2030-01-09', '2030-01-12')).toBe(
      '2 items expired, 1 expires soon',
    )
    expect(titleFor('2029-12-31', '2030-01-12', '2030-01-13')).toBe('1 item expired, 2 expire soon')
  })
})

const milk = [{ name: 'Milk', expiry_date: '2030-01-10' }]
const digest = (user_id: string, channel: DueDigest['channel'] = 'push'): DueDigest => ({
  user_id,
  channel,
  local_date: '2030-01-10',
  items: milk,
})
const target = (user_id: string, token: string): PushTarget => ({ user_id, token })

function fakeDeps(
  digests: DueDigest[],
  targets: PushTarget[],
  results: Record<string, string> = {},
) {
  return {
    claimDueDigests: vi.fn(async () => digests),
    pushTargets: vi.fn(async (ids: string[]) => targets.filter((t) => ids.includes(t.user_id))),
    sendPush: vi.fn(async (t: PushTarget) => (results[t.token] ?? 'sent') as 'sent'),
    removePushTargets: vi.fn(async () => {}),
    releaseDigest: vi.fn(async () => {}),
  } satisfies Deps
}

describe('runDigest', () => {
  it('pushes each member’s digest to each of their phones', async () => {
    const deps = fakeDeps(
      [digest('ann'), digest('bo', 'both')],
      [target('ann', 'a/1'), target('ann', 'a/2'), target('bo', 'b/1')],
    )
    expect(await runDigest(deps)).toEqual({
      members: 2,
      sent: 3,
      failed: 0,
      removed: 0,
      retrying: 0,
      noPhone: 0,
      skipped: 0,
    })
    expect(deps.sendPush).toHaveBeenCalledWith(
      target('bo', 'b/1'),
      expect.objectContaining({ title: '1 item expires soon' }),
    )
  })

  it('removes signed-off phones and retries a member none of whose phones took it', async () => {
    const deps = fakeDeps(
      [digest('ann'), digest('bo')],
      [
        target('ann', 'a/gone'),
        target('ann', 'a/down'),
        target('bo', 'b/down'),
        target('bo', 'b/1'),
      ],
      { 'a/gone': 'gone', 'a/down': 'failed', 'b/down': 'failed' },
    )
    expect(await runDigest(deps)).toMatchObject({ sent: 1, failed: 2, removed: 1, retrying: 1 })
    expect(deps.removePushTargets).toHaveBeenCalledWith(['a/gone'])
    expect(deps.releaseDigest).toHaveBeenCalledTimes(1)
    expect(deps.releaseDigest).toHaveBeenCalledWith(digest('ann'))
  })

  it('counts a member with no phone signed up', async () => {
    const deps = fakeDeps([digest('ann')], [])
    expect(await runDigest(deps)).toMatchObject({ members: 1, sent: 0, noPhone: 1, retrying: 0 })
  })

  it('removes signed-off phones even when handing a claim back fails', async () => {
    const deps = fakeDeps(
      [digest('ann'), digest('bo')],
      [target('ann', 'a/down'), target('bo', 'b/gone')],
      { 'a/down': 'failed', 'b/gone': 'gone' },
    )
    deps.releaseDigest.mockRejectedValue(new Error('database down'))
    await expect(runDigest(deps)).rejects.toThrow('database down')
    expect(deps.removePushTargets).toHaveBeenCalledWith(['b/gone'])
  })

  it('hands claims back when removing signed-off phones fails', async () => {
    const deps = fakeDeps(
      [digest('ann'), digest('bo')],
      [target('ann', 'a/down'), target('bo', 'b/gone')],
      { 'a/down': 'failed', 'b/gone': 'gone' },
    )
    deps.removePushTargets.mockRejectedValue(new Error('database down'))
    await expect(runDigest(deps)).rejects.toThrow('database down')
    expect(deps.releaseDigest).toHaveBeenCalledWith(digest('ann'))
  })

  it('hands every claim back when the phones can’t be looked up', async () => {
    const deps = fakeDeps([digest('ann'), digest('cy', 'email')], [])
    deps.pushTargets.mockRejectedValue(new Error('timeout'))
    await expect(runDigest(deps)).rejects.toThrow('timeout')
    expect(deps.releaseDigest).toHaveBeenCalledTimes(1)
    expect(deps.releaseDigest).toHaveBeenCalledWith(digest('ann'))
  })

  it('counts a push that throws as failed', async () => {
    const deps = fakeDeps([digest('ann')], [target('ann', 'a/1')])
    deps.sendPush.mockRejectedValue(new Error('boom'))
    expect(await runDigest(deps)).toMatchObject({ failed: 1, retrying: 1 })
  })

  it('does not retry a message Apple refused', async () => {
    const deps = fakeDeps([digest('ann')], [target('ann', 'a/1')], {
      'a/1': 'rejected',
    })
    expect(await runDigest(deps)).toMatchObject({ failed: 1, retrying: 0 })
    expect(deps.releaseDigest).not.toHaveBeenCalled()
  })

  it('does not retry a member whose only phone signed off', async () => {
    const deps = fakeDeps([digest('ann')], [target('ann', 'a/gone')], {
      'a/gone': 'gone',
    })
    expect(await runDigest(deps)).toMatchObject({ removed: 1, retrying: 0 })
    expect(deps.releaseDigest).not.toHaveBeenCalled()
  })

  it('skips email-only members and does nothing when no one is due', async () => {
    const emailOnly = fakeDeps([digest('cy', 'email')], [target('cy', 'c/1')])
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
