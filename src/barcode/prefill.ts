import type { ScanPrefill } from '../inventory/BatchForm'
import type { BarcodeResult } from '@shelftotable/core/barcode/lookup'

/** Turns a lookup into what the add form fills in. */
export function toPrefill(result: BarcodeResult): ScanPrefill {
  const blank = { barcode: result.barcode, name: '', brand: null, category: null }
  const noPackage = { packageSize: null, packageUnit: null, pack: null }
  switch (result.kind) {
    case 'saved': {
      const { name, brand, category, packageSize, packageUnit, pack } = result.product
      return {
        ...blank,
        name,
        brand,
        category,
        packageSize,
        packageUnit,
        pack: pack ?? null,
        note: 'Found in your saved items.',
        savedName: name,
      }
    }
    case 'suggested':
      return {
        ...blank,
        ...result.suggestion,
        // "Other" here means Open Food Facts' categories didn't match ours, so nobody chose it.
        category: result.suggestion.category === 'other' ? null : result.suggestion.category,
        note: result.suggestion.name
          ? 'Filled in from Open Food Facts. Check the details.'
          : 'Open Food Facts knows this barcode but not its name. Enter a name and it’s saved for next time.',
      }
    case 'unknown':
      return {
        ...blank,
        ...noPackage,
        note: 'This barcode isn’t known yet. Enter it once and it’s saved for next time.',
      }
    case 'unavailable':
      return {
        ...blank,
        ...noPackage,
        note: 'Couldn’t look this barcode up right now. Enter it yourself and it’s saved for next time.',
      }
  }
}
