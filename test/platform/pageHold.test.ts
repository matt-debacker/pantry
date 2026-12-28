import { beforeEach, describe, expect, it, vi } from 'vitest'

const { set } = vi.hoisted(() => ({ set: vi.fn(async (_options: { held: boolean }) => {}) }))
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ set }) }))

import { holdPage, resetPageHold } from '../../src/platform/pageHold'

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
