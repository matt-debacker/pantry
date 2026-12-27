import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { supabaseAuthClient } from '../../src/auth/authClient'

function fakeClient(error: Error | null = null) {
  const result = { data: {}, error }
  const auth = {
    signInWithOtp: vi.fn(async () => result),
    verifyOtp: vi.fn(async () => result),
    signInWithOAuth: vi.fn(async () => result),
    signOut: vi.fn(async () => result),
  }
  return { client: { auth } as unknown as SupabaseClient, auth }
}

describe('supabaseAuthClient', () => {
  const back = window.location.origin + window.location.pathname

  it('sends the email link back to this page', async () => {
    const { client, auth } = fakeClient()
    await supabaseAuthClient(client).sendEmailLink('sam@example.com')
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'sam@example.com',
      options: { emailRedirectTo: back, shouldCreateUser: true },
    })
  })

  it('verifies the typed code as an email code', async () => {
    const { client, auth } = fakeClient()
    await supabaseAuthClient(client).verifyEmailCode('sam@example.com', '123456')
    expect(auth.verifyOtp).toHaveBeenCalledWith({
      email: 'sam@example.com',
      token: '123456',
      type: 'email',
    })
  })

  it('sends Google sign-in back to this page', async () => {
    const { client, auth } = fakeClient()
    await supabaseAuthClient(client).signInWithGoogle()
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: back },
    })
  })

  it('signs out this device only', async () => {
    const { client, auth } = fakeClient()
    await supabaseAuthClient(client).signOut()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('throws Supabase errors so the screen can show them', async () => {
    const { client } = fakeClient(new Error('Email rate limit exceeded'))
    await expect(supabaseAuthClient(client).sendEmailLink('sam@example.com')).rejects.toThrow(
      'Email rate limit exceeded',
    )
    await expect(supabaseAuthClient(client).signOut()).rejects.toThrow()
  })
})
