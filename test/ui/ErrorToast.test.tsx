import { act, render, screen } from '@testing-library/react'
import { ErrorToast } from '../../src/ui/ErrorToast'

describe('ErrorToast', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('moves above the on-screen keyboard as it opens', () => {
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800)
    const viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0 })
    vi.stubGlobal('visualViewport', viewport)
    render(<ErrorToast onDismiss={vi.fn()}>Offline</ErrorToast>)
    const toast = screen.getByRole('alert').parentElement!
    expect(toast.style.getPropertyValue('--covered-height')).toBe('0px')

    act(() => {
      viewport.height = 460
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(toast.style.getPropertyValue('--covered-height')).toBe('340px')
  })
})
