import { normalizeBarcode } from './barcode'

describe('normalizeBarcode', () => {
  it('keeps a valid EAN-13 and EAN-8', () => {
    expect(normalizeBarcode('3017624010701')).toBe('3017624010701')
    expect(normalizeBarcode('96385074')).toBe('96385074')
  })

  it('pads a UPC-A to its EAN-13 form', () => {
    expect(normalizeBarcode('049000028911')).toBe('0049000028911')
  })

  it('ignores spaces and dashes', () => {
    expect(normalizeBarcode(' 3017620-422003 ')).toBe('3017620422003')
  })

  it.each(['3017624010702', '12345', 'abc', '', '04900002891'])('rejects %j', (code) => {
    expect(normalizeBarcode(code)).toBeNull()
  })
})
