import { vi } from 'vitest'

const { authorize } = vi.hoisted(() => ({ authorize: vi.fn() }))
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ authorize }) }))

import { askApple } from '../../src/platform/appleSignIn'

describe('askApple', () => {
  it("hands back Apple's token, nonce and name", async () => {
    const credential = {
      identityToken: 'token',
      nonce: 'nonce',
      authorizationCode: 'code',
      fullName: 'Avery Apple',
    }
    authorize.mockResolvedValueOnce(credential)
    expect(await askApple()).toEqual(credential)
  })

  it('is null when the person closes the sheet', async () => {
    authorize.mockResolvedValueOnce({ cancelled: true })
    expect(await askApple()).toBeNull()
  })

  it('fails when the token is missing', async () => {
    authorize.mockResolvedValueOnce({ nonce: 'nonce' })
    await expect(askApple()).rejects.toThrow(/Try again/)
  })
})
