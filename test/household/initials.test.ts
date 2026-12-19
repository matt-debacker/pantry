import { initials } from '@shelftotable/core/household/initials'

describe('initials', () => {
  it('takes the first letter of up to two words', () => {
    expect(initials('Alex Smith')).toBe('AS')
    expect(initials('  ana maría de la cruz ')).toBe('AM')
    expect(initials('Sam')).toBe('S')
  })

  it('shows a question mark for a blank name', () => {
    expect(initials('   ')).toBe('?')
  })
})
