import { act, renderHook, render } from '@testing-library/react'
import { UNDO_MS, useUndo } from '../../src/ui/useUndo'

describe('useUndo', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('takes the offer away after a while, restarting for a newer one', () => {
    const { result } = renderHook(() => useUndo())
    const text = () => render(result.current.toast).container.textContent

    act(() => result.current.offer('Removed Rice.', vi.fn()))
    act(() => void vi.advanceTimersByTime(UNDO_MS - 1))
    act(() => result.current.offer('Removed Milk.', vi.fn()))
    act(() => void vi.advanceTimersByTime(UNDO_MS - 1))
    expect(text()).toBe('Removed Milk.Undo')

    act(() => void vi.advanceTimersByTime(1))
    expect(text()).toBe('')
  })
})
