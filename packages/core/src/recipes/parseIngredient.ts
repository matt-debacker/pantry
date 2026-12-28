import { roundTo3Decimals } from '../lib/round'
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

const METRIC = new Set(['g', 'kg', 'ml', 'L'])
/** Spoons stay as they are: metric recipes measure small amounts with them too. */
const US_MEASURES = new Set(['oz', 'lb', 'fl_oz', 'cups', 'pints', 'quarts', 'gallons'])

/** A whole text that is one measure, such as "180 ml" or "about 100-120 g". */
function readMeasure(text: string, lookup: Map<string, string>) {
  const plain = text.replace(/^(?:about|approx(?:imately|\.)?|around|~)\s*/i, '').trim()
  const match = LEADING_AMOUNT.exec(plain)
  if (!match) return null
  const spelling = plain.slice(match[0].length).replace(/\.$/, '')
  const unit = lookup.get(spelling.length === 1 ? spelling : spelling.toLowerCase())
  const ends = [match[1], match[2]].filter((end) => end !== undefined)
  const amount = Math.max(...ends.map(parseAmount))
  if (!unit || !(amount > 0)) return null
  return { amount, unit, range: ends.length > 1 ? ends.join(' to ') : null }
}

/**
 * The metric amount a line gives in brackets beside a US one, as in "cup (180 ml) milk" or
 * "cups flour (9 oz / 260 g)", and the text without it.
 */
function metricInBrackets(text: string, lookup: Map<string, string>) {
  for (const bracket of text.matchAll(/\s*\(([^()]+)\)/g)) {
    const parts = bracket[1].split(/\s*[/;|]\s*|,\s+|\s+or\s+/)
    const measures = parts.map((part) => readMeasure(part, lookup))
    const metric = measures.find((measure) => measure && METRIC.has(measure.unit))
    if (!metric) continue
    const after = text.slice(bracket.index + bracket[0].length)
    return {
      ...metric,
      rest: (text.slice(0, bracket.index) + after).trim(),
      // Anything else in there, such as "1 stick", but not the same amount in US units again.
      note: parts
        .filter((_, i) => {
          const unit = measures[i]?.unit
          return !unit || !(METRIC.has(unit) || US_MEASURES.has(unit))
        })
        .join(', '),
    }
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

/** The line with its numbers written one way: "1½" as "1 1/2" and "1,000" as "1000". */
function plainNumbers(line: string): string {
  return (
    line
      .replace(/(\d)?([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (_, whole: string | undefined, fraction: string) =>
        whole ? `${whole} ${VULGAR_FRACTIONS[fraction]}` : VULGAR_FRACTIONS[fraction],
      )
      .replace(/(\d)⁄(\d)/g, '$1/$2')
      // "1,000 g" is a thousand, not 1.000.
      .replace(/^(\d{1,3}),(\d{3})(?!\d)/, '$1$2')
      // "1-1/2 cups" is a mixed number, not the range 1 to 1/2.
      .replace(/^(\d+)-(\d+\/\d+)/, '$1 $2')
      // "7oz/200g butter" gives the amount twice, like "7oz (200g) butter".
      .replace(/^(\d[\d\s./–-]*[a-z]+)\s*\/\s*(\d[\d.,]*\s*[a-z]+)\s+/i, '$1 ($2) ')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

/**
 * The amount at the start of a line from plainNumbers, and the text after it. Null when it can't
 * be read cleanly.
 */
function leadingAmount(text: string) {
  const match = LEADING_AMOUNT.exec(text)
  if (!match) return null
  const [, low, high] = match
  // For a range, buy and use the larger amount, and keep the range as a note. An end that isn't a
  // number (such as "1/0") makes the whole amount NaN, so it isn't dropped silently.
  const amount = roundTo3Decimals(
    high === undefined ? parseAmount(low) : Math.max(parseAmount(low), parseAmount(high)),
  )
  if (!(amount > 0)) return null
  const rest = text.slice(match[0].length)
  // "(14 oz) can" and "8-ounce can" put the size before the item, and "2% milk" is a kind of milk.
  if (/^[(\-–%]/.test(rest)) return null
  return { amount, range: high === undefined ? null : `${low} to ${high}`, rest }
}

/**
 * Turns an imported ingredient line, such as "2 cups all-purpose flour, sifted",
 * into amount, unit, name and note. Words like "large" or "chopped" go in the
 * note, so the name is the thing itself. When a line gives both US and metric
 * amounts, as in "3/4 cup (180 ml) milk", the metric one is used. A line it can't read cleanly, such as
 * "1 (14 oz) can tomatoes", comes back whole as the name for the person to fix.
 */
export function parseIngredientLine(line: string, units: Unit[]): Ingredient {
  const text = plainNumbers(line)
  // The line as written, so a line left for the person to fix isn't reworded.
  const asWritten = line.replace(/\s+/g, ' ').trim()
  const whole: Ingredient = { name: fit(asWritten) ?? '', amount: null, unit: null, note: null }

  if (!LEADING_AMOUNT.test(text)) {
    const { name, note } = plainNameAndNote(text)
    return name ? { name: fit(name)!, amount: null, unit: null, note: fit(note) } : whole
  }
  const leading = leadingAmount(text)
  if (!leading) return whole
  const { amount, range } = leading
  let { rest } = leading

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
  // "1 cup plus 2 tbsp (150 g) flour" is left alone: the bracket may cover only part of it.
  if (unit && US_MEASURES.has(unit.code) && !/^(?:plus|and|\+|&)\s/i.test(rest)) {
    const metric = metricInBrackets(rest, lookup)
    // With a range on one side only, the two amounts may not mean the same thing.
    if (metric?.rest && (range !== null) === (metric.range !== null)) {
      const { name, note } = plainNameAndNote(metric.rest)
      return {
        name: fit(name)!,
        amount: metric.amount,
        unit: metric.unit,
        note: fit(joinNotes(metric.range, metric.note, ...size, note)),
      }
    }
  }
  // "2 tbsp (30 ml) oil": the bracket after the unit is a note, not part of the name.
  const bracket = unit && /^\(([^()]+)\)\s*(.+)$/.exec(rest)
  if (bracket) rest = bracket[2]
  const { name, note } = PACKAGED.has(unit?.code ?? '') ? nameAndNote(rest) : plainNameAndNote(rest)
  if (!name) return whole
  return {
    name: fit(name)!,
    amount,
    unit: unit?.code ?? null,
    note: fit(joinNotes(range, bracket?.[1], ...size, note)),
  }
}

/**
 * Reads what someone typed to buy, such as "2 lb apples". Unlike a recipe line, it has nowhere to
 * keep a note, so words like "large" stay in the name. Text without a clear amount, such as
 * "Bread" or "7up", is the name as typed.
 */
export function parseTypedItem(
  typed: string,
  units: Unit[],
): Pick<Ingredient, 'name' | 'amount' | 'unit'> {
  const asTyped = { name: typed.trim(), amount: null, unit: null }
  const text = plainNumbers(typed)
  const leading = leadingAmount(text)
  if (!leading) return asTyped
  const { amount, rest } = leading
  // "80/20 ground beef" is a kind of beef, and a "12 pack" is one pack.
  const ratio = /^(\d+)\/(\d+)/.exec(text)
  if (ratio && Number(ratio[1]) > Number(ratio[2])) return asTyped
  if (amount > 1 && /^pack\s/i.test(rest)) return asTyped

  const unit = leadingUnit(rest, unitLookup(units))
  // "7up": a number run into a word that isn't a unit is part of the name.
  if (!unit && /^[\d.,/]+[a-z]/i.test(text)) return asTyped
  const name = (unit?.rest ?? rest).replace(/^of\s+/i, '')
  return name ? { name, amount, unit: unit?.code ?? null } : asTyped
}

/** parseIngredientLine for a line that may name two ingredients, such as "Salt and pepper". */
export function parseIngredientLines(line: string, units: Unit[]): Ingredient[] {
  return (saltAndPepper(line) ?? [line]).map((part) => parseIngredientLine(part, units))
}

/** Splits "salt and pepper" in recipes saved before import did it, or typed that way. */
export function splitCombined(ingredients: Ingredient[], units: Unit[]): Ingredient[] {
  return ingredients.flatMap((ingredient) => {
    if (ingredient.amount !== null) return [ingredient]
    const { name, note, section } = ingredient
    const parts = saltAndPepper(note ? `${name}, ${note}` : name)
    if (!parts) return [ingredient]
    return parts.map((part) => ({
      ...parseIngredientLine(part, units),
      ...(section !== undefined && { section }),
    }))
  })
}
