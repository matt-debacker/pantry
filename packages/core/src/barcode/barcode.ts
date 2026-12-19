/** Barcode formats the scanner can report (names as BarcodeDetector uses them). */
export type GroceryFormat = 'ean_13' | 'ean_8' | 'upc_a' | 'upc_e'

/**
 * Cleans up a scanned or typed grocery barcode (EAN-13, EAN-8, UPC-A, UPC-E)
 * and checks its check digit. UPC-E codes expand to UPC-A, and UPC-A codes get
 * a leading 0, so each product has one EAN-13 form, the one Open Food Facts
 * uses. Returns null when the code isn't a valid grocery barcode.
 *
 * Eight digits can be EAN-8 or UPC-E. The scanner says which; for a typed code
 * EAN-8 wins when its check digit fits, otherwise it's read as UPC-E.
 */
export function normalizeBarcode(raw: string, format?: GroceryFormat): string | null {
  const digits = raw.replace(/[\s-]/g, '')
  if (!/^\d+$/.test(digits)) return null
  if (digits.length === 12) return toEan13FromUpcA(digits)
  if (digits.length === 13) return hasValidCheckDigit(digits) ? digits : null
  if (digits.length === 8) {
    if (format !== 'upc_e' && hasValidCheckDigit(digits)) return digits
    if (format === 'ean_8') return null
    const upcA = expandUpcE(digits)
    return upcA ? toEan13FromUpcA(upcA) : null
  }
  return null
}

function toEan13FromUpcA(upcA: string): string | null {
  return hasValidCheckDigit(upcA) ? `0${upcA}` : null
}

/** Expands an 8-digit UPC-E (number system 0 or 1) to its 12-digit UPC-A. */
export function expandUpcE(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null
  const [n, d1, d2, d3, d4, d5, d6, check] = code
  let body: string
  if (d6 <= '2') body = `${d1}${d2}${d6}0000${d3}${d4}${d5}`
  else if (d6 === '3') body = `${d1}${d2}${d3}00000${d4}${d5}`
  else if (d6 === '4') body = `${d1}${d2}${d3}${d4}00000${d5}`
  else body = `${d1}${d2}${d3}${d4}${d5}0000${d6}`
  return `${n}${body}${check}`
}

/** GS1 check digit: weights 3 and 1 alternate from the right, skipping the check digit. */
function hasValidCheckDigit(code: string): boolean {
  const body = code.slice(0, -1)
  let sum = 0
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[body.length - 1 - i])
    sum += i % 2 === 0 ? digit * 3 : digit
  }
  return (10 - (sum % 10)) % 10 === Number(code[code.length - 1])
}
