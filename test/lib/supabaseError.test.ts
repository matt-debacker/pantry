import { toError, unwrap } from '@shelftotable/core/lib/supabaseError'

describe('toError', () => {
  it('keeps Error instances as they are', () => {
    const err = new Error('boom')
    expect(toError(err)).toBe(err)
  })

  it('turns a Supabase error object into an Error with its message', () => {
    const raw = { message: 'Enter a name for your household', code: 'P0001' }
    const err = toError(raw)
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe('Enter a name for your household')
    expect(err.cause).toBe(raw)
  })

  it('falls back to a generic message', () => {
    expect(toError('???').message).toBe('Something went wrong')
  })
})

describe('unwrap', () => {
  it('returns the data when there is no error', () => {
    expect(unwrap({ data: [1], error: null })).toEqual([1])
  })

  it('throws the error as an Error', () => {
    expect(() => unwrap({ data: null, error: { message: 'denied' } })).toThrow(Error)
  })
})
