import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { vi } from 'vitest'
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
