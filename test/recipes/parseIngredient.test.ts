import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import {
  parseIngredientLine,
  parseIngredientLines,
  parseTypedItem,
  splitCombined,
} from '@shelftotable/core/recipes/parseIngredient'

const parse = (line: string) => parseIngredientLine(line, BUILT_IN_UNITS)

describe('parseIngredientLine', () => {
  it.each([
    ['2 cups all-purpose flour, sifted', 2, 'cups', 'all-purpose flour', 'sifted'],
    ['1 cup milk', 1, 'cups', 'milk', null],
    ['1 1/2 tablespoons sugar', 1.5, 'tbsp', 'sugar', null],
    ['½ tsp. salt', 0.5, 'tsp', 'salt', null],
    ['1½ teaspoons baking powder', 1.5, 'tsp', 'baking powder', null],
    ['3/4 c sugar', 0.75, 'cups', 'sugar', null],
    ['1 T olive oil', 1, 'tbsp', 'olive oil', null],
    ['1 t vanilla', 1, 'tsp', 'vanilla', null],
    ['200g butter', 200, 'g', 'butter', null],
    ['1.5 lbs ground beef', 1.5, 'lb', 'ground beef', null],
    ['8 fl oz cream', 8, 'fl_oz', 'cream', null],
    ['2 Ounces dark chocolate', 2, 'oz', 'dark chocolate', null],
    ['3 cloves garlic, minced', 3, 'cloves', 'garlic', 'minced'],
    ['1 can black beans (drained)', 1, 'cans', 'black beans', 'drained'],
    ['2 cups of water', 2, 'cups', 'water', null],
    ['1 package cream cheese', 1, 'packs', 'cream cheese', null],
  ])('reads %j', (line, amount, unit, name, note) => {
    expect(parse(line)).toEqual({ amount, unit, name, note })
  })

  it('reads a plain count with no unit', () => {
    expect(parse('2 eggs')).toEqual({ amount: 2, unit: null, name: 'eggs', note: null })
  })

  it.each([
    ['2 Large Eggs', 2, null, 'Eggs', 'Large'],
    ['2 Tablespoons Grated Parmesan', 2, 'tbsp', 'Parmesan', 'Grated'],
    ['3/4 cup chopped fresh basil, divided', 0.75, 'cups', 'fresh basil', 'chopped, divided'],
    ['1 small red onion', 1, null, 'red onion', 'small'],
    ['2 boneless, skinless chicken breasts', 2, null, 'chicken breasts', 'boneless, skinless'],
    ['2 cups peeled and finely diced carrots', 2, 'cups', 'carrots', 'peeled and finely diced'],
    ['1/2 cup unsalted melted butter', 0.5, 'cups', 'unsalted butter', 'melted'],
    ['2 tbsp (30 ml) warm milk', 2, 'tbsp', 'milk', '30 ml, warm'],
    ['Freshly ground black pepper', null, null, 'black pepper', 'Freshly ground'],
    ['3 large cloves garlic, minced', 3, 'cloves', 'garlic', 'large, minced'],
    ['1 heaping cup flour', 1, 'cups', 'flour', 'heaping'],
  ])(
    'moves how it is cut, sized or prepared in %j to the note',
    (line, amount, unit, name, note) => {
      expect(parse(line)).toEqual({ amount, unit, name, note })
    },
  )

  it.each([
    ['1 lb ground beef', 'ground beef'],
    ['1 tsp dried oregano', 'dried oregano'],
    ['1/2 tsp crushed red pepper', 'crushed red pepper'],
    ['2 cups fresh spinach', 'fresh spinach'],
    ['1 can diced tomatoes', 'diced tomatoes'],
    ['2 jars sliced olives', 'sliced olives'],
    ['2 cups cooked chicken', 'cooked chicken'],
    ['2 large', 'large'],
  ])('keeps words in %j that say what to buy', (line, name) => {
    expect(parse(line)).toMatchObject({ name, note: null })
  })

  it('reads a line with no amount, splitting off a note', () => {
    expect(parse('Salt, to taste')).toEqual({
      amount: null,
      unit: null,
      name: 'Salt',
      note: 'to taste',
    })
    expect(parse('fresh parsley')).toEqual({
      amount: null,
      unit: null,
      name: 'fresh parsley',
      note: null,
    })
  })

  it('uses the larger amount of a range and keeps the range as a note', () => {
    expect(parse('2-3 cloves garlic, minced')).toEqual({
      amount: 3,
      unit: 'cloves',
      name: 'garlic',
      note: '2 to 3, minced',
    })
    expect(parse('1 to 2 tbsp honey').amount).toBe(2)
  })

  it('reads "1-1/2" as a mixed number, and uses the larger end of a backwards range', () => {
    expect(parse('1-1/2 cups flour')).toEqual({
      amount: 1.5,
      unit: 'cups',
      name: 'flour',
      note: null,
    })
    expect(parse('3-2 cloves garlic')).toMatchObject({ amount: 3, note: '3 to 2' })
  })

  it.each(['1-inch piece fresh ginger', '8-ounce can tomatoes', '2–pound roast'])(
    'leaves a hyphenated size, %j, whole in the name',
    (line) => {
      expect(parse(line)).toEqual({ amount: null, unit: null, name: line, note: null })
    },
  )

  it('leaves a line whole when the end of a range is not a number', () => {
    expect(parse('2-1/0 cups flour')).toEqual({
      amount: null,
      unit: null,
      name: '2-1/0 cups flour',
      note: null,
    })
  })

  it('moves a bracket after the unit into the note', () => {
    expect(parse('2 tbsp (30 ml) milk, warmed')).toEqual({
      amount: 2,
      unit: 'tbsp',
      name: 'milk',
      note: '30 ml, warmed',
    })
  })

  it.each([
    ['¾ cup (180 ml) milk (room temperature)', 180, 'ml', 'milk', 'room temperature'],
    ['½ cup (100 g) granulated sugar', 100, 'g', 'granulated sugar', null],
    ['2 cups all-purpose flour (260g), sifted', 260, 'g', 'all-purpose flour', 'sifted'],
    ['1 lb (about 450 grams) ground beef', 450, 'g', 'ground beef', null],
    ['1 cup (8 fl oz / 240 mL) cream', 240, 'ml', 'cream', null],
    ['½ cup (1 stick, 113 g) butter, melted', 113, 'g', 'butter', '1 stick, melted'],
    ['2-3 cups (250-375 g) flour', 375, 'g', 'flour', '250 to 375'],
    ['7oz/200g dark chocolate', 200, 'g', 'dark chocolate', null],
    ['4 cups (1 l) chicken stock', 1, 'L', 'chicken stock', null],
  ])('uses the metric amount when %j gives both', (line, amount, unit, name, note) => {
    expect(parse(line)).toEqual({ amount, unit, name, note })
  })

  it.each([
    ['200g/7oz butter', 200, 'g', 'butter', '7oz'],
    ['180 ml (3/4 cup) milk', 180, 'ml', 'milk', '3/4 cup'],
    ['1 can (400 g) chickpeas', 1, 'cans', 'chickpeas', '400 g'],
    ['2-3 cups (300 g) flour', 3, 'cups', 'flour', '2 to 3, 300 g'],
    ['1 lb beef (cut in 2 cm cubes)', 1, 'lb', 'beef', 'cut in 2 cm cubes'],
    ['1 cup (packed) basil', 1, 'cups', 'basil', 'packed'],
  ])('keeps the main amount of %j', (line, amount, unit, name, note) => {
    expect(parse(line)).toEqual({ amount, unit, name, note })
  })

  it('does not use a metric amount that may cover only part of the line', () => {
    expect(parse('1 cup plus 2 tbsp (150 g) flour')).toMatchObject({ amount: 1, unit: 'cups' })
  })

  it('reads a thousands separator', () => {
    expect(parse('1,000 g flour')).toEqual({ amount: 1000, unit: 'g', name: 'flour', note: null })
    expect(parse('1,5 kg potatoes').amount).toBe(1.5)
  })

  it.each(['1 (14 oz) can diced tomatoes', '0 cups sugar', '2% milk'])(
    'puts a line it cannot read cleanly, %j, whole into the name',
    (line) => {
      expect(parse(line)).toEqual({ amount: null, unit: null, name: line, note: null })
    },
  )

  it('reads a unit word with nothing after it as the name, and "t" in a word as no unit', () => {
    expect(parse('2 cloves')).toEqual({ amount: 2, unit: null, name: 'cloves', note: null })
    expect(parse('1 tomato')).toEqual({ amount: 1, unit: null, name: 'tomato', note: null })
  })

  it('keeps names and notes to 200 characters', () => {
    const long = 'x'.repeat(300)
    const parsed = parse(`1 cup ${long}, ${long}`)
    expect(parsed.name).toHaveLength(200)
    expect(parsed.note).toHaveLength(200)
  })
})

describe('salt and pepper on one line', () => {
  const lines = (text: string) =>
    parseIngredientLines(text, BUILT_IN_UNITS).map(({ name, note }) => [name, note])

  it.each([
    ['Salt and pepper', ['Salt', null], ['pepper', null]],
    ['A pinch of salt and pepper', ['salt', 'A pinch'], ['pepper', 'A pinch']],
    ['Salt and black pepper to taste', ['Salt', 'to taste'], ['black pepper', 'to taste']],
    [
      'Kosher salt & freshly ground black pepper, to taste',
      ['Kosher salt', 'to taste'],
      ['black pepper', 'freshly ground, to taste'],
    ],
  ])('splits %j', (text, salt, pepper) => {
    expect(lines(text)).toEqual([salt, pepper])
  })

  it.each(['macaroni and cheese', 'half and half', '1 tsp salt and pepper', 'salt'])(
    'leaves %j as one',
    (text) => {
      expect(lines(text)).toHaveLength(1)
    },
  )

  it('splits it in a saved recipe and leaves the rest as they are', () => {
    const plain = (name: string, amount: number | null = null) => ({
      name,
      amount,
      unit: null,
      note: null,
    })
    const saved = [
      plain('large eggs', 2),
      { ...plain('Salt and black pepper'), section: 'Rub' },
      plain('chopped basil'),
    ]
    expect(splitCombined(saved, BUILT_IN_UNITS)).toEqual([
      plain('large eggs', 2),
      { ...plain('Salt'), section: 'Rub' },
      { ...plain('black pepper'), section: 'Rub' },
      plain('chopped basil'),
    ])
  })
})

describe('parseTypedItem', () => {
  const typed = (text: string) => parseTypedItem(text, BUILT_IN_UNITS)

  it.each([
    ['2 lb apples', 2, 'lb', 'apples'],
    [' 1½  pounds of ground beef ', 1.5, 'lb', 'ground beef'],
    ['500g flour', 500, 'g', 'flour'],
    ['1 dozen eggs', 1, 'dozen', 'eggs'],
    ['2 packs gum', 2, 'packs', 'gum'],
    ['1 pack gum', 1, 'packs', 'gum'],
    ['6 bagels', 6, null, 'bagels'],
    ['2-3 avocados', 3, null, 'avocados'],
  ])('reads %j', (text, amount, unit, name) => {
    expect(typed(text)).toEqual({ amount, unit, name })
  })

  it('keeps words that recipe import would move to a note', () => {
    expect(typed('2 large eggs, free range')).toMatchObject({
      amount: 2,
      name: 'large eggs, free range',
    })
  })

  it.each([
    'Bread',
    'Chopped tomatoes, no salt',
    '2% milk',
    '7up',
    '80/20 ground beef',
    '12 pack coke',
    '8-ounce steak',
    '2',
  ])('leaves %j as typed', (text) => {
    expect(typed(` ${text} `)).toEqual({ name: text, amount: null, unit: null })
  })
})
