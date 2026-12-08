/**
 * Cleans up a scanned or typed grocery barcode (EAN-13, EAN-8, UPC-A, UPC-E)
 * and checks its check digit. UPC-A codes get a leading 0 so they match the
 * same product's EAN-13, the form Open Food Facts uses. Returns null when the
 * code isn't a valid grocery barcode.
 */
export function normalizeBarcode(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, '')
  if (!/^\d+$/.test(digits)) return null
  if (digits.length === 12) return hasValidCheckDigit(digits) ? `0${digits}` : null
  if (digits.length === 13 || digits.length === 8) {
    return hasValidCheckDigit(digits) ? digits : null
  }
  return null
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
