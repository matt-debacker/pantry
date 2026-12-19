import migration from '../../supabase/migrations/20261206000000_households_products_batches.sql?raw'
import unitsMigration from '../../supabase/migrations/20261209000000_more_units.sql?raw'
import {
  BUILT_IN_CATEGORIES,
  BUILT_IN_UNITS,
  convert,
  unitFactor,
  formatAmount,
  unitLabel,
  usEquivalent,
} from '@shelftotable/core/inventory/reference'

describe('built-in reference data', () => {
  it('matches the units listed by the latest units migration', () => {
    const rows = unitsMigration.split('\n').filter((l) => /^\s*\('/.test(l))
    expect(rows).toHaveLength(BUILT_IN_UNITS.length)
    for (const u of BUILT_IN_UNITS) {
      const line = rows.find((l) => l.trim().startsWith(`('${u.code}',`))
      expect(line, u.code).toBeDefined()
      const values = line!.match(/'[^']*'|[^\s,()]+/g)!
      expect(values.slice(1, 6)).toEqual([
        `'${u.label}'`,
        `'${u.labelOne}'`,
        `'${u.dimension}'`,
        u.toBase === null ? 'null' : String(u.toBase),
        String(u.forInventory),
      ])
    }
  })

  it('lists US units ahead of metric ones', () => {
    const codes = BUILT_IN_UNITS.map((u) => u.code)
    expect(codes.indexOf('oz')).toBeLessThan(codes.indexOf('g'))
    expect(codes.indexOf('fl_oz')).toBeLessThan(codes.indexOf('ml'))
  })

  it('matches the categories seeded by the migration', () => {
    for (const c of BUILT_IN_CATEGORIES) {
      expect(migration).toMatch(
        new RegExp(`\\('${c.code}',\\s+'${c.label}',\\s+${c.shelfLifeDays},`),
      )
    }
  })
})

describe('convert', () => {
  const unit = (code: string) => BUILT_IN_UNITS.find((u) => u.code === code)!

  it('converts within a dimension', () => {
    expect(convert(1.5, unit('kg'), unit('g'))).toBe(1500)
    expect(convert(2, unit('cups'), unit('ml'))).toBe(473.176)
    expect(convert(3, unit('tsp'), unit('tbsp'))).toBe(1)
    expect(convert(1, unit('lb'), unit('oz'))).toBe(16)
    expect(convert(1, unit('gallons'), unit('quarts'))).toBe(4)
    expect(convert(2, unit('dozen'), unit('count'))).toBe(24)
  })

  it('refuses across dimensions and for units without a factor', () => {
    expect(convert(1, unit('cups'), unit('g'))).toBeNull()
    expect(convert(2, unit('cans'), unit('count'))).toBeNull()
    expect(convert(1, unit('boxes'), unit('bags'))).toBeNull()
    expect(convert(2, unit('cans'), unit('cans'))).toBe(2)
  })
})

describe('unitFactor', () => {
  const box = { unit: 'boxes', amount: 20, contentsUnit: 'bags' }
  const factor = (from: string, to: string, pack?: typeof box) =>
    unitFactor(from, to, BUILT_IN_UNITS, pack)

  it('converts within a dimension, and refuses otherwise without a pack', () => {
    expect(factor('kg', 'g')).toBe(1000)
    expect(factor('bags', 'bags')).toBe(1)
    expect(factor('boxes', 'bags')).toBeNull()
  })

  it('converts between a pack and its contents', () => {
    expect(factor('boxes', 'bags', box)).toBe(20)
    expect(factor('bags', 'boxes', box)).toBe(0.05)
    expect(factor('boxes', 'cans', box)).toBeNull()
  })

  it('converts a pack to units that convert to its contents', () => {
    const bag = { unit: 'bags', amount: 500, contentsUnit: 'g' }
    expect(factor('bags', 'kg', bag)).toBe(0.5)
    expect(factor('kg', 'bags', bag)).toBe(2)
  })
})

describe('formatAmount', () => {
  it('uses the singular label for exactly 1 and the plural otherwise', () => {
    expect(formatAmount(1, 'cans', BUILT_IN_UNITS)).toBe('1 can')
    expect(formatAmount(2, 'cans', BUILT_IN_UNITS)).toBe('2 cans')
    expect(formatAmount(0.5, 'loaves', BUILT_IN_UNITS)).toBe('0.5 loaves')
    expect(formatAmount(1, 'fl_oz', BUILT_IN_UNITS)).toBe('1 fl oz')
  })

  it('rounds to 3 decimals and falls back to the code for an unknown unit', () => {
    expect(formatAmount(1.00001, 'boxes', BUILT_IN_UNITS)).toBe('1 box')
    expect(formatAmount(2, 'crates', BUILT_IN_UNITS)).toBe('2 crates')
  })
})

describe('unitLabel', () => {
  it('gives the plural label, or the code when unknown', () => {
    expect(unitLabel('fl_oz', BUILT_IN_UNITS)).toBe('fl oz')
    expect(unitLabel('crates', BUILT_IN_UNITS)).toBe('crates')
  })
})

describe('usEquivalent', () => {
  it('gives ounces for metric weights and fluid ounces for metric volumes', () => {
    expect(usEquivalent(400, 'g', BUILT_IN_UNITS)).toBe('14.1 oz')
    expect(usEquivalent(1, 'L', BUILT_IN_UNITS)).toBe('33.8 fl oz')
  })

  it('returns null for US or count units', () => {
    expect(usEquivalent(12, 'oz', BUILT_IN_UNITS)).toBeNull()
    expect(usEquivalent(6, 'cans', BUILT_IN_UNITS)).toBeNull()
  })
})
