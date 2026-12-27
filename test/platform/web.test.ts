import { afterEach, describe, expect, it } from 'vitest'
import { webPlatform } from '../../src/platform/web'

afterEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('webPlatform', () => {
  it('keeps the web sign-in flow', () => {
    expect(webPlatform.authFlow).toBe('implicit')
  })

  it('builds auth return and invite links from the current address', () => {
    window.history.replaceState(null, '', '/inventory')
    expect(webPlatform.authReturnUrl()).toBe(`${window.location.origin}/inventory`)
    expect(webPlatform.inviteLink('abc')).toBe(`${window.location.origin}/join/abc`)
  })

  it('reads the launch path and resets it to the root', () => {
    window.history.replaceState(null, '', '/join/abc')
    expect(webPlatform.launchPath()).toBe('/join/abc')
    webPlatform.resetLaunchPath()
    expect(webPlatform.launchPath()).toBe('/')
  })

  it('uses localStorage for storage', () => {
    expect(webPlatform.storage()).toBe(window.localStorage)
  })
})
