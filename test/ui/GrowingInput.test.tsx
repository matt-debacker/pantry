import { useState } from 'react'
import { createEvent, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GrowingInput } from '../../src/ui/GrowingInput'

function setup(start = '') {
  const onSubmit = vi.fn()
  function Form() {
    const [value, setValue] = useState(start)
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit(value)
        }}
      >
        <GrowingInput label="Name" placeholder="flour" value={value} onChange={setValue} />
      </form>
    )
  }
  render(<Form />)
  return { field: screen.getByLabelText('Name'), onSubmit, user: userEvent.setup() }
}

describe('GrowingInput', () => {
  it('takes its height from the text, or the placeholder while empty', async () => {
    const { field, user } = setup()
    expect(field.parentElement).toHaveAttribute('data-value', 'flour')
    await user.type(field, 'all-purpose flour')
    expect(field.parentElement).toHaveAttribute('data-value', 'all-purpose flour')
  })

  it('submits the form on Return instead of adding a line', async () => {
    const { field, onSubmit, user } = setup()
    await user.type(field, 'rice{Enter}')
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('rice')
    expect(field).toHaveValue('rice')
  })

  it.each([
    ['while composing', { isComposing: true }],
    ['just after composing, as in Safari', { keyCode: 229 }],
  ])('leaves Return to the keyboard %s', (_, init) => {
    const { field, onSubmit } = setup('ごはん')
    const event = createEvent.keyDown(field, { key: 'Enter', ...init })
    fireEvent(field, event)
    expect(event.defaultPrevented).toBe(false)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('joins pasted lines into one', async () => {
    const { field, user } = setup()
    await user.click(field)
    await user.paste('canned\r\ntomatoes')
    expect(field).toHaveValue('canned tomatoes')
  })

  it('keeps the cursor after lines pasted into the middle', async () => {
    const { field, user } = setup('red onions')
    await user.click(field)
    ;(field as HTMLTextAreaElement).setSelectionRange(4, 4)
    await user.paste('or\nwhite ')
    expect(field).toHaveValue('red or white onions')
    expect((field as HTMLTextAreaElement).selectionStart).toBe('red or white '.length)
  })
})
