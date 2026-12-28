import { beforeEach, describe, expect, it, vi } from 'vitest'

const { set } = vi.hoisted(() => ({ set: vi.fn(async (_options: { held: boolean }) => {}) }))
const { addListener } = vi.hoisted(() => ({
  addListener: vi.fn(async (_event: string, _handler: (k: { covered: number }) => void) => {}),
}))
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ set, addListener }) }))

import { holdPage, resetPageHold, watchKeyboardToolbar } from '../../src/platform/pageHold'

describe('holdPage', () => {
  beforeEach(() => {
    resetPageHold()
    set.mockClear()
  })

  it('holds the page until the last sheet lets go', () => {
    const first = holdPage()
    const second = holdPage()
    expect(set.mock.calls).toEqual([[{ held: true }]])

    first()
    first()
    expect(set).toHaveBeenCalledTimes(1)
    second()
    expect(set).toHaveBeenLastCalledWith({ held: false })
  })

  it('lets go of a hold from before a reload', () => {
    holdPage()
    resetPageHold()
    expect(set).toHaveBeenLastCalledWith({ held: false })
  })
})

describe('watchKeyboardToolbar', () => {
  it('notes the height of the toolbar, and leaves the on-screen keyboard to the page', () => {
    watchKeyboardToolbar()
    const [event, keyboard] = addListener.mock.calls[0]
    expect(event).toBe('keyboard')
    const noted = () => document.documentElement.style.getPropertyValue('--keyboard-toolbar')

    keyboard({ covered: 68.4 })
    expect(noted()).toBe('68px')
    keyboard({ covered: 396 })
    expect(noted()).toBe('0px')
    keyboard({ covered: 0 })
    expect(noted()).toBe('0px')
  })
})
