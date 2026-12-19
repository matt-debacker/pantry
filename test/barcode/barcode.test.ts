import { expandUpcE, normalizeBarcode } from '@shelftotable/core/barcode/barcode'

describe('normalizeBarcode', () => {
  it('keeps a valid EAN-13 and EAN-8', () => {
    expect(normalizeBarcode('3017624010701')).toBe('3017624010701')
    expect(normalizeBarcode('96385074')).toBe('96385074')
  })

  it('pads a UPC-A to its EAN-13 form', () => {
    expect(normalizeBarcode('049000028911')).toBe('0049000028911')
  })

  it('expands a UPC-E to the same EAN-13 as its UPC-A', () => {
    expect(normalizeBarcode('04252614', 'upc_e')).toBe('0042100005264')
    // Typed, it isn't a valid EAN-8, so it's read as UPC-E.
    expect(normalizeBarcode('04252614')).toBe('0042100005264')
    expect(normalizeBarcode('042100005264')).toBe('0042100005264')
  })

  it('follows the format the scanner reports for 8 digits', () => {
    expect(normalizeBarcode('96385074', 'ean_8')).toBe('96385074')
    expect(normalizeBarcode('04252614', 'ean_8')).toBeNull()
  })

  it('ignores spaces and dashes', () => {
    expect(normalizeBarcode(' 3017620-422003 ')).toBe('3017620422003')
  })

  it.each(['3017624010702', '12345', 'abc', '', '04900002891'])('rejects %j', (code) => {
    expect(normalizeBarcode(code)).toBeNull()
  })
})

describe('expandUpcE', () => {
  it.each([
    ['04252614', '042100005264'],
    ['01234505', '012000003455'],
    ['01234536', '012300000456'],
    ['01234547', '012340000057'],
    ['01234558', '012345000058'],
  ])('expands %s to %s', (upcE, upcA) => {
    expect(expandUpcE(upcE)).toBe(upcA)
  })

  it('rejects codes outside number systems 0 and 1', () => {
    expect(expandUpcE('21234505')).toBeNull()
  })
})
