import {
  capturePendingInvite,
  clearPendingInvite,
  getPendingInvite,
  inviteCodeFromPath,
} from '../../src/household/pendingInvite'

describe('pending invite', () => {
  afterEach(() => {
    localStorage.clear()
    window.history.replaceState(null, '', '/')
  })

  it('reads the code from a join path', () => {
    expect(inviteCodeFromPath('/join/abc123')).toBe('abc123')
    expect(inviteCodeFromPath('/join/abc123/')).toBe('abc123')
    expect(inviteCodeFromPath('/')).toBeNull()
    expect(inviteCodeFromPath('/join/')).toBeNull()
    expect(inviteCodeFromPath('/other/abc123')).toBeNull()
    expect(inviteCodeFromPath('/join/%E0%A4%A')).toBeNull()
  })

  it('saves the code from a join link and changes the address to the home page', () => {
    window.history.replaceState(null, '', '/join/abc123')
    expect(capturePendingInvite()).toBe('abc123')
    expect(window.location.pathname).toBe('/')
    expect(getPendingInvite()).toBe('abc123')
  })

  it('keeps a saved code after the sign-in redirect returns to the home page', () => {
    window.history.replaceState(null, '', '/join/abc123')
    capturePendingInvite()
    expect(capturePendingInvite()).toBe('abc123')
  })

  it('has no code once cleared', () => {
    window.history.replaceState(null, '', '/join/abc123')
    capturePendingInvite()
    clearPendingInvite()
    expect(capturePendingInvite()).toBeNull()
  })
})
