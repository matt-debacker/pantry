import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { supabaseAuthClient } from '../../src/auth/authClient'

const { openAuthPage, askApple } = vi.hoisted(() => ({
  openAuthPage: vi.fn(async (_url: string) => {}),
  askApple: vi.fn(),
}))
vi.mock('../../src/platform', () => ({
  platform: { authReturnUrl: () => 'shelftotable://auth', openAuthPage, askApple },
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

  describe('Sign in with Apple', () => {
    const credential = { identityToken: 'token', nonce: 'nonce' }
    function appleClient({ signInError = null as Error | null, nameError = null as Error | null }) {
      const auth = {
        signInWithIdToken: vi.fn(async () => ({ error: signInError })),
        updateUser: vi.fn(async () => ({ error: nameError })),
      }
      return { auth, client: supabaseAuthClient({ auth } as unknown as SupabaseClient) }
    }

    it("signs in with Apple's token and saves the name it gives the first time", async () => {
      askApple.mockResolvedValueOnce({ ...credential, fullName: 'Avery Apple' })
      const { auth, client } = appleClient({})
      await client.signInWithApple?.()
      expect(auth.signInWithIdToken).toHaveBeenCalledWith({
        provider: 'apple',
        token: 'token',
        nonce: 'nonce',
      })
      expect(auth.updateUser).toHaveBeenCalledWith({ data: { full_name: 'Avery Apple' } })
    })

    it('leaves the name alone when Apple gives none', async () => {
      askApple.mockResolvedValueOnce(credential)
      const { auth, client } = appleClient({})
      await client.signInWithApple?.()
      expect(auth.updateUser).not.toHaveBeenCalled()
    })

    it('does nothing when the person closes the sheet', async () => {
      askApple.mockResolvedValueOnce(null)
      const { auth, client } = appleClient({})
      await client.signInWithApple?.()
      expect(auth.signInWithIdToken).not.toHaveBeenCalled()
    })

    it('throws when Supabase refuses the token', async () => {
      askApple.mockResolvedValueOnce({ ...credential, fullName: 'Avery Apple' })
      const { auth, client } = appleClient({ signInError: new Error('Bad token') })
      await expect(client.signInWithApple?.()).rejects.toThrow('Bad token')
      expect(auth.updateUser).not.toHaveBeenCalled()
    })

    it('still counts as signed in when the name cannot be saved', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      askApple.mockResolvedValueOnce({ ...credential, fullName: 'Avery Apple' })
      const { client } = appleClient({ nameError: new Error('offline') })
      await expect(client.signInWithApple?.()).resolves.toBeUndefined()
      expect(log).toHaveBeenCalled()
      log.mockRestore()
    })
  })
})
