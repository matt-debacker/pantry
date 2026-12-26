import type { Unit } from '../inventory/types'
import { parseAmount } from './format'
import { takeModifiers } from './modifiers'
import type { Ingredient } from './types'

const VULGAR_FRACTIONS: Record<string, string> = {
  '½': '1/2',
  '⅓': '1/3',
  '⅔': '2/3',
  '¼': '1/4',
  '¾': '3/4',
  '⅕': '1/5',
  '⅖': '2/5',
  '⅗': '3/5',
  '⅘': '4/5',
  '⅙': '1/6',
  '⅚': '5/6',
  '⅛': '1/8',
  '⅜': '3/8',
  '⅝': '5/8',
  '⅞': '7/8',
}

/** Other ways recipe sites write the app's units, by unit code. */
const UNIT_ALIASES: Record<string, string[]> = {
  cups: ['c'],
  tbsp: ['tablespoon', 'tablespoons', 'tbs', 'tbl', 'tbsps', 'T'],
  tsp: ['teaspoon', 'teaspoons', 'tsps', 't'],
  oz: ['ounce', 'ounces'],
  lb: ['pound', 'pounds', 'lbs'],
  g: ['gram', 'grams', 'gr'],
  kg: ['kilogram', 'kilograms', 'kgs'],
  ml: ['milliliter', 'milliliters', 'millilitre', 'millilitres', 'mL'],
  L: ['liter', 'liters', 'litre', 'litres', 'l'],
  fl_oz: ['fluid ounce', 'fluid ounces', 'fl. oz'],
  pints: ['pt'],
  quarts: ['qt'],
  gallons: ['gal'],
  packs: ['package', 'packages', 'packet', 'packets', 'pkg'],
}

const NUMBER = String.raw`\d+/\d+|\d+(?:[.,]\d+)?(?:\s+\d+/\d+)?`
/** An amount, or a range such as "2-3" or "2 to 3", at the start of a line. */
const LEADING_AMOUNT = new RegExp(String.raw`^(${NUMBER})(?:\s*(?:-|–|to|or)\s*(${NUMBER}))?\s*`)

const MAX_TEXT = 200

/** Units that hold a bought product, where "diced tomatoes" is what's on the label. */
const PACKAGED = new Set(['cans', 'jars', 'packs', 'bags', 'boxes', 'bottles', 'cartons'])

/** Lowercase name for every spelling of a unit; case is kept only for "T" and "t". */
function unitLookup(units: Unit[]): Map<string, string> {
  const lookup = new Map<string, string>()
  const add = (spelling: string, code: string) =>
    lookup.set(spelling.length === 1 ? spelling : spelling.toLowerCase(), code)
  for (const unit of units) {
    for (const spelling of [
      unit.code,
      unit.label,
      unit.labelOne,
      ...(UNIT_ALIASES[unit.code] ?? []),
    ])
      add(spelling, unit.code)
  }
  return lookup
}

/** The unit at the start of text ("cups flour" → cups), trying two-word units first. */
function leadingUnit(text: string, lookup: Map<string, string>) {
  const words = text.split(/\s+/)
  for (const count of [2, 1]) {
    const spelling = words.slice(0, count).join(' ').replace(/\.$/, '')
    const code = lookup.get(spelling.length === 1 ? spelling : spelling.toLowerCase())
    if (code && words.length > count) return { code, rest: words.slice(count).join(' ') }
  }
  return null
}

/** Splits "flour, sifted" or "flour (optional)" into a name and a note. */
function nameAndNote(text: string): Pick<Ingredient, 'name' | 'note'> {
  const cleaned = text.replace(/^of\s+/i, '').trim()
  const comma = cleaned.indexOf(',')
  if (comma > 0)
    return { name: cleaned.slice(0, comma).trim(), note: cleaned.slice(comma + 1).trim() || null }
  const trailing = /^(.+?)\s*\(([^()]+)\)$/.exec(cleaned)
  if (trailing) return { name: trailing[1], note: trailing[2].trim() }
  return { name: cleaned, note: null }
}

/**
 * nameAndNote, with how it is cut, sized or prepared moved to the front of the note: "chopped
 * fresh basil, divided" is "fresh basil", noted "chopped, divided".
 */
function plainNameAndNote(text: string): Pick<Ingredient, 'name' | 'note'> {
  // First, so the comma in "boneless, skinless chicken" isn't taken for the end of the name.
  const start = takeModifiers(text.replace(/^of\s+/i, ''), { leadingOnly: true })
  const { name, note } = nameAndNote(start.rest)
  const inside = takeModifiers(name)
  return { name: inside.rest, note: joinNotes(...start.modifiers, ...inside.modifiers, note) }
}

const joinNotes = (...notes: (string | null | undefined)[]) =>
  notes.filter(Boolean).join(', ') || null

/** "Salt and black pepper, to taste": two things to have in, written as one line without an amount. */
const SALT_AND_PEPPER =
  /^(?:((?:an? )?(?:[a-z]+ )?(?:pinch|dash|sprinkle)(?:es)?) of )?((?:[a-z-]+ )*?salt) (?:and|&) ((?:[a-z-]+ )*?pepper)(?:\s*,\s*(.+)| (to taste))?$/i

function saltAndPepper(text: string): string[] | null {
  const match = SALT_AND_PEPPER.exec(text.replace(/\s+/g, ' ').trim())
  if (!match) return null
  const [, pinch, salt, pepper, note, toTaste] = match
  // "A pinch of" is about both of them.
  return [salt, pepper].map((name) => [name, pinch, note ?? toTaste].filter(Boolean).join(', '))
}

const fit = (text: string | null) => (text === null ? null : text.slice(0, MAX_TEXT))

/**
 * Turns an imported ingredient line, such as "2 cups all-purpose flour, sifted",
 * into amount, unit, name and note. Words like "large" or "chopped" go in the
 * note, so the name is the thing itself. A line it can't read cleanly, such as
 * "1 (14 oz) can tomatoes", comes back whole as the name for the person to fix.
 */
export function parseIngredientLine(line: string, units: Unit[]): Ingredient {
  const text = line
    .replace(/(\d)?([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (_, whole: string | undefined, fraction: string) =>
      whole ? `${whole} ${VULGAR_FRACTIONS[fraction]}` : VULGAR_FRACTIONS[fraction],
    )
    .replace(/(\d)⁄(\d)/g, '$1/$2')
    // "1,000 g" is a thousand, not 1.000.
    .replace(/^(\d{1,3}),(\d{3})(?!\d)/, '$1$2')
    // "1-1/2 cups" is a mixed number, not the range 1 to 1/2.
    .replace(/^(\d+)-(\d+\/\d+)/, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
  // The line as written, so a line left for the person to fix isn't reworded.
  const asWritten = line.replace(/\s+/g, ' ').trim()
  const whole: Ingredient = { name: fit(asWritten) ?? '', amount: null, unit: null, note: null }

  const match = LEADING_AMOUNT.exec(text)
  if (!match) {
    const { name, note } = plainNameAndNote(text)
    return name ? { name: fit(name)!, amount: null, unit: null, note: fit(note) } : whole
  }
  const [low, high] = [parseAmount(match[1]), match[2] ? parseAmount(match[2]) : NaN]
  // For a range, buy and use the larger amount, and keep the range as a note.
  const isRange = match[2] !== undefined
  // A range end that isn't a number (such as "1/0") would otherwise be dropped silently.
  if (isRange && Number.isNaN(high)) return whole
  const amount = isRange ? Math.max(low, high) : low
  if (!(amount > 0)) return whole
  let rest = text.slice(match[0].length)
  // "(14 oz) can" and "8-ounce can" put the size before the item; leave those whole to fix.
  if (/^[(\-–]/.test(rest)) return whole

  const lookup = unitLookup(units)
  let unit = leadingUnit(rest, lookup)
  // "3 large cloves garlic" and "1 heaping cup flour" describe the unit.
  let size: string[] = []
  if (!unit) {
    const sized = takeModifiers(rest, { leadingOnly: true })
    unit = leadingUnit(sized.rest, lookup)
    if (unit) size = sized.modifiers
  }
  if (unit) rest = unit.rest
  // "1 cup (240 ml) milk": the bracket after the unit is a note, not part of the name.
  const bracket = unit && /^\(([^()]+)\)\s*(.+)$/.exec(rest)
  if (bracket) rest = bracket[2]
  const { name, note } = PACKAGED.has(unit?.code ?? '') ? nameAndNote(rest) : plainNameAndNote(rest)
  if (!name) return whole
  const range = isRange ? `${match[1]} to ${match[2]}` : null
  return {
    name: fit(name)!,
    amount: Math.round(amount * 1000) / 1000,
    unit: unit?.code ?? null,
    note: fit(joinNotes(range, bracket?.[1], ...size, note)),
  }
}

/** parseIngredientLine for a line that may name two ingredients, such as "Salt and pepper". */
export function parseIngredientLines(line: string, units: Unit[]): Ingredient[] {
  return (saltAndPepper(line) ?? [line]).map((part) => parseIngredientLine(part, units))
}

/** Splits "salt and pepper" in recipes saved before import did it, or typed that way. */
export function splitCombined(ingredients: Ingredient[], units: Unit[]): Ingredient[] {
  return ingredients.flatMap((ingredient) => {
    if (ingredient.amount !== null) return [ingredient]
    const { name, note } = ingredient
    const parts = saltAndPepper(note ? `${name}, ${note}` : name)
    return parts ? parts.map((part) => parseIngredientLine(part, units)) : [ingredient]
  })
}
