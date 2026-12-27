import { createClient } from '@supabase/supabase-js'
import { fetchUnlessOffline } from '@shelftotable/core/lib/connection'
import { toError, unwrap } from '@shelftotable/core/lib/supabaseError'
import { vi } from 'vitest'

const OFFLINE = "You're offline. Check your connection and try again."
const NO_ANSWER = "Couldn't connect. Check your connection and try again."

// Uses the real Supabase client, since the fix relies on how it marks and retries failed requests.
const newClient = () =>
  createClient('https://project.supabase.co', 'anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchUnlessOffline },
  })

/** Makes every request fail the way it does on iPhone. */
function failRequests({ onLine }: { onLine: boolean }) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError('Load failed'))
  vi.stubGlobal('fetch', fetch)
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(onLine)
  return fetch
}

describe('requests without a connection', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('says a load failed because the device is offline, without retrying first', async () => {
    const fetch = failRequests({ onLine: false })
    const result = await newClient().from('products').select('id')
    expect(() => unwrap(result)).toThrow(new Error(OFFLINE))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('says a change failed because the device is offline', async () => {
    failRequests({ onLine: false })
    const result = await newClient().from('products').delete().eq('id', '1')
    expect(() => unwrap(result)).toThrow(new Error(OFFLINE))
  })

  it('says a sign-in failed because the device is offline', async () => {
    failRequests({ onLine: false })
    const { error } = await newClient().auth.signInWithIdToken({ provider: 'apple', token: 't' })
    expect(toError(error).message).toBe(OFFLINE)
  })

  it('still retries a load when the device thinks it is online, then says it could not connect', async () => {
    vi.useFakeTimers()
    const fetch = failRequests({ onLine: true })
    const request = newClient()
      .from('products')
      .select('id')
      .then((result) => result)
    await vi.runAllTimersAsync()
    expect(toError((await request).error).message).toBe(NO_ANSWER)
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it('says it could not connect when the connection drops partway through an answer', async () => {
    failRequests({ onLine: true }).mockImplementation(async () => {
      const body = new ReadableStream({ start: (c) => c.error(new TypeError('Load failed')) })
      return new Response(body)
    })
    const { error } = await newClient().from('products').select('id')
    expect(toError(error).message).toBe(NO_ANSWER)
  })

  it("keeps the server's own message when it does answer", async () => {
    failRequests({ onLine: true }).mockImplementation(async () =>
      Response.json(
        { message: 'You already belong to a household', code: 'P0001' },
        { status: 400 },
      ),
    )
    const { error } = await newClient().rpc('create_household')
    expect(toError(error).message).toBe('You already belong to a household')
  })
})
