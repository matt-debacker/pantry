import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TabBar } from '../../src/nav/TabBar'

describe('TabBar', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  /** A phone screen 800 pixels tall whose visible part can be changed, as a keyboard does. */
  function fakeViewport() {
    const viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 })
    vi.stubGlobal('visualViewport', viewport)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800)
    return (changes: Partial<typeof viewport>) =>
      act(() => {
        Object.assign(viewport, changes)
        viewport.dispatchEvent(new Event('resize'))
      })
  }

  function renderBar() {
    render(
      <TabBar
        current="recipes"
        tabs={['pantry', 'recipes', 'shopping']}
        onSelect={() => {}}
        onAdd={() => {}}
      />,
    )
    return screen.getByRole('navigation', { name: 'Sections' })
  }

  it('hides while the keyboard is open, however far the page is scrolled', () => {
    const change = fakeViewport()
    const bar = renderBar()
    expect(bar).not.toHaveClass('keyboard-open')

    change({ height: 460 })
    expect(bar).toHaveClass('keyboard-open')
    change({ offsetTop: 340 })
    expect(bar).toHaveClass('keyboard-open')

    change({ height: 800, offsetTop: 0 })
    expect(bar).not.toHaveClass('keyboard-open')
  })

  it('stays for a pinch zoom', () => {
    const change = fakeViewport()
    const bar = renderBar()

    change({ height: 400, scale: 2 })
    expect(bar).not.toHaveClass('keyboard-open')
  })
})
