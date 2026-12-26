/** The parts of a web page's recipe that the app keeps. */
export interface ImportedRecipe {
  title: string
  /**
   * Ingredient lines as the page wrote them, such as "2 cups flour, sifted", with the page's
   * metric amount added when it keeps that elsewhere: "2 cups (260 g) flour, sifted".
   */
  ingredients: string[]
  steps: string[]
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type JsonObject = { [key: string]: Json }

const LD_JSON_SCRIPT =
  /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi

/**
 * Reads the schema.org Recipe from a page's JSON-LD blocks, or null when the
 * page has none with a title and ingredients.
 */
export function extractRecipe(html: string): ImportedRecipe | null {
  for (const [, body] of html.matchAll(LD_JSON_SCRIPT)) {
    const data = parseJson(body)
    const recipe = data === undefined ? null : findRecipe(data)
    if (!recipe) continue
    const title = cleanText(recipe.name)
    const ingredients = textList(recipe.recipeIngredient ?? recipe.ingredients)
    if (title && ingredients.length > 0)
      return {
        title,
        ingredients: withMetric(ingredients, html),
        steps: instructionSteps(recipe.recipeInstructions),
      }
  }
  return null
}

const METRIC_UNIT = /^(?:g|grams?|kg|kilograms?|ml|millilit(?:er|re)s?|l|lit(?:er|re)s?)\.?$/i

/**
 * Adds metric amounts from WP Recipe Maker, a common recipe plugin for blogs. Its JSON-LD holds
 * only the site's main units; the other system is in a script that sets window.wprm_recipes.
 */
function withMetric(lines: string[], html: string): string[] {
  const script = /window\.wprm_recipes\s*=\s*(\{[\s\S]*?\})\s*;?\s*<\/script>/i.exec(html)
  const recipes = script ? parseJson(script[1]) : undefined
  if (!isObject(recipes)) return lines
  const conversions = Object.values(recipes)
    .flatMap((recipe) =>
      isObject(recipe) && Array.isArray(recipe.ingredients) ? recipe.ingredients : [],
    )
    .flatMap((ingredient) => {
      if (!isObject(ingredient) || !isObject(ingredient.converted)) return []
      const measure = joinText(ingredient.amount, ingredient.unit)
      const name = cleanText(ingredient.name)
      const metric = Object.values(ingredient.converted)
        .filter(isObject)
        .find((other) => cleanText(other.amount) && METRIC_UNIT.test(cleanText(other.unit)))
      if (!measure || !name || !metric || METRIC_UNIT.test(cleanText(ingredient.unit))) return []
      return [{ measure, name, metric: joinText(metric.amount, metric.unit) }]
    })
  return lines.map((line) => {
    const match = conversions.find(({ measure, name }) => {
      const start = `${measure} ${name}`
      // Only a note may follow, so "2 cups sugar" isn't taken for "2 cups sugar syrup".
      return line.startsWith(start) && /^\s*(?:[(,]|$)/.test(line.slice(start.length))
    })
    if (!match) return line
    return `${match.measure} (${match.metric})${line.slice(match.measure.length)}`
  })
}

const joinText = (...values: (Json | undefined)[]) =>
  values.map(cleanText).filter(Boolean).join(' ')

function parseJson(text: string): Json | undefined {
  try {
    return JSON.parse(text) as Json
  } catch {
    return undefined
  }
}

const isObject = (value: Json | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function hasType(node: JsonObject, type: string): boolean {
  const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']]
  return types.some((t) => typeof t === 'string' && t.replace(/^.*[/:]/, '') === type)
}

// Real pages nest a Recipe a few levels down; this stops hostile nesting overflowing the stack.
const MAX_DEPTH = 20

/** Finds the first Recipe node, looking through arrays, @graph and nesting such as mainEntity. */
function findRecipe(data: Json, depth = 0): JsonObject | null {
  if (depth > MAX_DEPTH) return null
  if (Array.isArray(data)) {
    for (const item of data) {
      const found = findRecipe(item, depth + 1)
      if (found) return found
    }
    return null
  }
  if (!isObject(data)) return null
  if (hasType(data, 'Recipe')) return data
  for (const value of Object.values(data)) {
    const found = findRecipe(value, depth + 1)
    if (found) return found
  }
  return null
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  frac12: '½',
  frac14: '¼',
  frac34: '¾',
  deg: '°',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  hellip: '…',
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const point =
        code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1))
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match
    }
    return ENTITIES[code.toLowerCase()] ?? match
  })
}

/** Plain text: no HTML tags or entities, and runs of whitespace made one space. */
function cleanText(value: Json | undefined): string {
  if (typeof value !== 'string') return ''
  // Entities are decoded twice because some sites escape them twice ("&amp;frac12;").
  // Block tags become a space; inline tags such as <b> go without one.
  const noTags = value.replace(/<\/?(p|br|div|li|ul|ol|h\d)\b[^>]*>/gi, ' ').replace(/<[^>]*>/g, '')
  const decoded = decodeEntities(decodeEntities(noTags))
  return decoded.replace(/\s+/g, ' ').trim()
}

function textList(value: Json | undefined): string[] {
  const items = Array.isArray(value) ? value : [value]
  return items.map(cleanText).filter(Boolean)
}

/**
 * Steps from recipeInstructions, which sites write as one text, a list of
 * texts, HowToStep objects, or HowToSection objects holding steps.
 */
function instructionSteps(value: Json | undefined, depth = 0): string[] {
  if (depth > MAX_DEPTH) return []
  if (typeof value === 'string') {
    // One block of text: split it on line breaks or HTML paragraphs.
    return value
      .split(/\n|<br\s*\/?>|<\/p>|<\/li>/i)
      .map(cleanText)
      .filter(Boolean)
  }
  if (Array.isArray(value)) return value.flatMap((item) => instructionSteps(item, depth + 1))
  if (!isObject(value)) return []
  if (value.itemListElement !== undefined) return instructionSteps(value.itemListElement, depth + 1)
  const text = cleanText(value.text) || cleanText(value.name)
  return text ? [text] : []
}
