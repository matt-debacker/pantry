import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { supabaseAuthClient } from '../../src/auth/authClient'

const { openAuthPage } = vi.hoisted(() => ({ openAuthPage: vi.fn(async (_url: string) => {}) }))
vi.mock('../../src/platform', () => ({
  platform: { authReturnUrl: () => 'shelftotable://auth', openAuthPage },
}))

describe('supabaseAuthClient in the iOS app', () => {
  it('sends sign-in back through the app and opens Google outside the web view', async () => {
    const signInWithOAuth = vi.fn(async () => ({
      data: { url: 'https://accounts.google.com/x' },
      error: null,
    }))
    const client = { auth: { signInWithOAuth } } as unknown as SupabaseClient
    await supabaseAuthClient(client).signInWithGoogle()
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'shelftotable://auth', skipBrowserRedirect: true },
    })
    expect(openAuthPage).toHaveBeenCalledWith('https://accounts.google.com/x')
  })
})
