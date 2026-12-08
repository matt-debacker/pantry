import migration from '../../supabase/migrations/20261206000000_households_products_batches.sql?raw'
import { BUILT_IN_CATEGORIES, BUILT_IN_UNITS, convert } from '../../src/inventory/reference'

describe('built-in reference data', () => {
  it('matches the units seeded by the migration', () => {
    for (const u of BUILT_IN_UNITS) {
      const line = migration.split('\n').find((l) => l.trim().startsWith(`('${u.code}',`))
      expect(line, u.code).toBeDefined()
      const values = line!.replace(/[(),]/g, ' ').split(/\s+/).filter(Boolean)
      expect(values[2]).toBe(`'${u.dimension}'`)
      expect(values[3]).toBe(u.toBase === null ? 'null' : String(u.toBase))
      expect(values[4]).toBe(String(u.forInventory))
    }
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
  })

  it('refuses across dimensions and for units without a factor', () => {
    expect(convert(1, unit('cups'), unit('g'))).toBeNull()
    expect(convert(2, unit('cans'), unit('count'))).toBeNull()
    expect(convert(2, unit('cans'), unit('cans'))).toBe(2)
  })
})
