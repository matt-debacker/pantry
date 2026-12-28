import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { vi } from 'vitest'
import { platform } from '../../src/platform'
import { Sheet } from '../../src/ui/Sheet'

function Form() {
  return (
    <>
      <input aria-label="Name" />
      <fieldset>
        {['a', 'b', 'c'].map((v) => (
          <label key={v}>
            <input type="radio" name="pick" value={v} defaultChecked={v === 'b'} />
            {v}
          </label>
        ))}
      </fieldset>
      <button type="button">Save</button>
    </>
  )
}

describe('Sheet', () => {
  it('tabs through one radio per group and wraps around', async () => {
    const user = userEvent.setup()
    render(
      <Sheet label="Form" onClose={vi.fn()}>
        <Form />
      </Sheet>,
    )
    expect(screen.getByLabelText('Name')).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('radio', { name: 'b' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus()
    await user.tab()
    expect(screen.getByLabelText('Name')).toHaveFocus()
  })

  it('focuses the panel itself when it has nothing to focus', async () => {
    const user = userEvent.setup()
    render(
      <Sheet label="Busy" onClose={vi.fn()}>
        <p>Working…</p>
      </Sheet>,
    )
    expect(screen.getByRole('dialog', { name: 'Busy' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('dialog', { name: 'Busy' })).toHaveFocus()
  })

  it('does not focus a date field on opening, as iOS would open its calendar', async () => {
    const user = userEvent.setup()
    render(
      <Sheet label="Log a cook" onClose={vi.fn()}>
        <input type="date" aria-label="Date cooked" />
        <button type="button">Next</button>
      </Sheet>,
    )
    expect(screen.getByRole('dialog', { name: 'Log a cook' })).toHaveFocus()
    await user.tab()
    expect(screen.getByLabelText('Date cooked')).toHaveFocus()
  })

  it('closes on a tap outside only when allowed', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const { rerender } = render(
      <Sheet label="Menu" onClose={onClose} closeOn="escape">
        <button type="button">One</button>
      </Sheet>,
    )
    await user.click(document.querySelector('.sheet-backdrop')!)
    expect(onClose).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    rerender(
      <Sheet label="Menu" onClose={onClose}>
        <button type="button">One</button>
      </Sheet>,
    )
    await user.click(document.querySelector('.sheet-backdrop')!)
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('skips controls in a disabled fieldset', async () => {
    const user = userEvent.setup()
    render(
      <Sheet label="Form" onClose={vi.fn()}>
        <button type="button">First</button>
        <fieldset disabled>
          <input aria-label="Off" />
        </fieldset>
        <button type="button">Last</button>
      </Sheet>,
    )
    await user.tab()
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus()
  })

  it('gives focus back to the first opener when one sheet replaces another', async () => {
    const user = userEvent.setup()
    function Flow() {
      const [step, setStep] = useState(0)
      const next = () => setStep(step === 3 ? 0 : step + 1)
      return (
        <>
          <button onClick={next}>Add</button>
          {step > 0 && (
            <Sheet key={step} label={`Step ${step}`} onClose={next}>
              {step === 3 && <input aria-label="Name" autoFocus />}
              <button onClick={next}>Next</button>
            </Sheet>
          )}
        </>
      )
    }
    render(<Flow />)
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByLabelText('Name')).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('button', { name: 'Add' })).toHaveFocus()
  })
})

describe('Sheet with the keyboard open', () => {
  afterEach(() => vi.unstubAllGlobals())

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

  function renderSheet() {
    render(
      <Sheet label="Add item" onClose={() => {}}>
        <input aria-label="Name" autoFocus />
      </Sheet>,
    )
    return screen.getByRole('dialog').parentElement!
  }

  it('fits above the keyboard and goes back when it closes', () => {
    const change = fakeViewport()
    const scrollIntoView = vi.fn()
    const backdrop = renderSheet()
    screen.getByLabelText('Name').scrollIntoView = scrollIntoView
    expect(backdrop).not.toHaveClass('above-keyboard')

    change({ height: 460, offsetTop: 90 })
    expect(backdrop).toHaveClass('above-keyboard')
    expect(backdrop.style.getPropertyValue('--visible-height')).toBe('460px')
    expect(backdrop.style.getPropertyValue('--covered-height')).toBe('250px')
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })

    change({ height: 800, offsetTop: 0 })
    expect(backdrop).not.toHaveClass('above-keyboard')
    expect(backdrop.style.getPropertyValue('--visible-height')).toBe('')
  })

  it('keeps the height a form had with the keyboard after it closes', () => {
    const change = fakeViewport()
    const backdrop = renderSheet()

    change({ height: 460 })
    expect(backdrop).toHaveClass('above-keyboard', 'keyboard-used')
    change({ height: 800 })
    expect(backdrop).not.toHaveClass('above-keyboard')
    expect(backdrop).toHaveClass('keyboard-used')
  })

  it('slides up from the height it had when the keyboard opens after it arrived', () => {
    const change = fakeViewport()
    const backdrop = renderSheet()
    const panel = screen.getByRole('dialog')
    vi.spyOn(panel, 'offsetHeight', 'get').mockImplementation(() =>
      panel.style.height === 'auto' ? 400 : 750,
    )
    // jsdom has no animations, so React listens for the event's old WebKit name there.
    fireEvent(panel, new Event('webkitAnimationEnd', { bubbles: true }))

    change({ height: 460 })
    expect(backdrop).toHaveClass('rises')
    expect(panel.style.getPropertyValue('--rise')).toBe('350px')
    expect(panel.style.height).toBe('')
  })

  it('carries on sliding in when the keyboard opens before it arrived', () => {
    const change = fakeViewport()
    const backdrop = renderSheet()

    change({ height: 460 })
    expect(backdrop).toHaveClass('keyboard-used')
    expect(backdrop).not.toHaveClass('rises')
  })

  it('holds the page while it is open, and lets go when it closes', () => {
    const release = vi.fn()
    const holdPage = vi.fn(() => release)
    platform.holdPage = holdPage
    try {
      const { unmount } = render(
        <Sheet label="Add item" onClose={() => {}}>
          Form
        </Sheet>,
      )
      expect(holdPage).toHaveBeenCalledTimes(1)
      expect(release).not.toHaveBeenCalled()
      unmount()
      expect(release).toHaveBeenCalledTimes(1)
    } finally {
      delete platform.holdPage
    }
  })

  it('leaves its height alone while a keyboard from the page behind closes', () => {
    const change = fakeViewport()
    render(
      <Sheet label="Filter" onClose={() => {}}>
        <input type="radio" aria-label="All" />
      </Sheet>,
    )
    change({ height: 460 })
    expect(screen.getByRole('dialog').parentElement).not.toHaveClass('keyboard-used')
  })

  it('brings the next field into view when focus moves with the keyboard open', () => {
    const change = fakeViewport()
    render(
      <Sheet label="Add item" onClose={() => {}}>
        <input aria-label="Name" autoFocus />
        <input aria-label="Quantity" />
      </Sheet>,
    )
    change({ height: 460 })
    const scrollIntoView = vi.fn()
    const quantity = screen.getByLabelText('Quantity')
    quantity.scrollIntoView = scrollIntoView
    act(() => quantity.focus())
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
  })

  it('follows the visible part when the page behind was scrolled with the keyboard open', () => {
    const change = fakeViewport()
    const backdrop = renderSheet()

    change({ height: 460, offsetTop: 340 })
    expect(backdrop.style.getPropertyValue('--visible-top')).toBe('340px')
    expect(backdrop.style.getPropertyValue('--keyboard-height')).toBe('340px')
    expect(backdrop.style.getPropertyValue('--covered-height')).toBe('0px')
  })

  it('stays put for a browser toolbar or a pinch zoom', () => {
    const change = fakeViewport()
    const backdrop = renderSheet()

    change({ height: 750 })
    expect(backdrop).not.toHaveClass('above-keyboard')
    change({ height: 400, scale: 2 })
    expect(backdrop).not.toHaveClass('above-keyboard')
  })
})
