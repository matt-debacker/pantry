import { afterEach, describe, expect, it, vi } from 'vitest'
import { webPlatform } from '../../src/platform/web'

afterEach(() => {
  window.history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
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

  it('spots iPhones and iPadOS, which reports itself as a Mac with a touch screen', () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)',
      maxTouchPoints: 5,
    })
    expect(webPlatform.isAppleMobile()).toBe(true)
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)',
      maxTouchPoints: 5,
    })
    expect(webPlatform.isAppleMobile()).toBe(true)
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)',
      maxTouchPoints: 0,
    })
    expect(webPlatform.isAppleMobile()).toBe(false)
  })

  it('reports standalone display mode as installed', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('standalone') }))
    expect(webPlatform.isInstalled()).toBe(true)
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    expect(webPlatform.isInstalled()).toBe(false)
  })
})
