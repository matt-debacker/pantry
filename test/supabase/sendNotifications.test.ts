// @vitest-environment node
import { vi } from 'vitest'
import type { PushResult, PushTarget } from '../../supabase/functions/_shared/push'
import { handleSend, type Deps } from '../../supabase/functions/send-notifications/handler'
import {
  notificationMessage,
  type UnsentNotification,
} from '../../supabase/functions/send-notifications/message'

const invite: UnsentNotification = {
  user_id: 'gus',
  kind: 'household_invite',
  source_key: '0b7c2a52-6f0e-4a86-9d8e-0f6a5f1f2a11',
  data: { household_name: 'The Smiths', invited_by: 'Fay' },
}
const joined: UnsentNotification = {
  user_id: 'fay',
  kind: 'member_joined',
  source_key: '0b7c2a52-6f0e-4a86-9d8e-0f6a5f1f2a11',
  data: { name: 'Gus', household_name: 'The Smiths' },
}
const target = (user_id: string, endpoint: string): PushTarget => ({
  user_id,
  endpoint,
  p256dh: '',
  auth: '',
  kind: 'apns',
})

function fakeDeps(waiting: UnsentNotification[], targets: PushTarget[], result?: PushResult) {
  return {
    claimUnsent: vi.fn(async () => waiting),
    pushTargets: vi.fn(async () => targets),
    sendPush: vi.fn(async () => result ?? 'sent'),
    removePushTargets: vi.fn(async () => {}),
  } satisfies Deps
}

/** Calls the function and waits for what it does after answering. */
async function post(deps: Deps, method = 'POST') {
  let work = Promise.resolve()
  const response = handleSend(new Request('https://x', { method }), deps, (later) => (work = later))
  await work
  return response
}

describe('notificationMessage', () => {
  it('says who invited you, or who joined, in one line', () => {
    expect(notificationMessage(invite).title).toBe('Fay invited you to The Smiths')
    expect(notificationMessage(joined).title).toBe('Gus joined The Smiths')
  })

  it('copes with an inviter whose name is gone', () => {
    const data = { household_name: 'The Smiths', invited_by: null }
    expect(notificationMessage({ ...invite, kind: 'household_invite', data }).title).toBe(
      'Someone invited you to The Smiths',
    )
  })

  it('has a topic web push accepts', () => {
    expect(notificationMessage(invite).topic).toMatch(/^[\w-]{1,32}$/)
  })
})

describe('handleSend', () => {
  it('sends each notification to its own member’s devices', async () => {
    const deps = fakeDeps([invite, joined], [target('gus', 'g1'), target('fay', 'f1')])
    expect((await post(deps)).status).toBe(202)
    expect(deps.sendPush.mock.calls).toEqual([
      [target('gus', 'g1'), notificationMessage(invite)],
      [target('fay', 'f1'), notificationMessage(joined)],
    ])
    expect(deps.removePushTargets).not.toHaveBeenCalled()
  })

  it('forgets a phone that no longer wants notifications', async () => {
    const deps = fakeDeps([invite], [target('gus', 'g1')], 'gone')
    await post(deps)
    expect(deps.removePushTargets).toHaveBeenCalledWith(['g1'])
  })

  it('gives the same answer with nothing to send, or when sending fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const nothing = fakeDeps([], [])
    const broken = fakeDeps([invite], [])
    broken.pushTargets.mockRejectedValue(new Error('database down'))
    const answers = [
      await post(nothing),
      await post(broken),
      await post(fakeDeps([invite], [target('gus', 'g1')])),
    ]
    expect(nothing.pushTargets).not.toHaveBeenCalled()
    expect(answers.map((a) => a.status)).toEqual([202, 202, 202])
    expect(new Set(await Promise.all(answers.map((a) => a.text()))).size).toBe(1)
  })

  it('answers the app’s preflight and refuses other methods', async () => {
    const deps = fakeDeps([invite], [])
    expect((await post(deps, 'OPTIONS')).headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect((await post(deps, 'GET')).status).toBe(405)
    expect(deps.claimUnsent).not.toHaveBeenCalled()
  })
})
