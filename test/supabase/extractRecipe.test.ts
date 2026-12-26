import { extractRecipe } from '../../supabase/functions/import-recipe/extract'

const page = (...blocks: unknown[]) =>
  `<html><head><title>Site</title>${blocks
    .map(
      (b) =>
        `<script type="application/ld+json">${typeof b === 'string' ? b : JSON.stringify(b)}</script>`,
    )
    .join('')}</head><body></body></html>`

const pancakes = {
  '@context': 'https://schema.org',
  '@type': 'Recipe',
  name: 'Fluffy Pancakes',
  recipeIngredient: ['2 cups all-purpose flour', '1 &frac12; cups milk', ' 2  eggs '],
  recipeInstructions: [
    { '@type': 'HowToStep', text: 'Whisk the dry ingredients.' },
    { '@type': 'HowToStep', text: 'Add milk &amp; eggs.' },
  ],
}

describe('extractRecipe', () => {
  it('reads the title, ingredients and steps of a Recipe block', () => {
    expect(extractRecipe(page(pancakes))).toEqual({
      title: 'Fluffy Pancakes',
      ingredients: ['2 cups all-purpose flour', '1 ½ cups milk', '2 eggs'],
      steps: ['Whisk the dry ingredients.', 'Add milk & eggs.'],
    })
  })

  it('finds the Recipe inside an @graph next to other nodes', () => {
    const graph = {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebSite', name: 'Site' },
        { ...pancakes, '@type': ['Recipe', 'NewsArticle'] },
      ],
    }
    expect(extractRecipe(page(graph))?.title).toBe('Fluffy Pancakes')
  })

  it('finds the Recipe in a top-level array or nested under mainEntity', () => {
    expect(extractRecipe(page([{ '@type': 'Person' }, pancakes]))?.title).toBe('Fluffy Pancakes')
    expect(extractRecipe(page({ '@type': 'WebPage', mainEntity: pancakes }))?.title).toBe(
      'Fluffy Pancakes',
    )
  })

  it('skips blocks that are broken or hold no recipe', () => {
    expect(extractRecipe(page('{ not json', { '@type': 'Organization' }, pancakes))?.title).toBe(
      'Fluffy Pancakes',
    )
  })

  it('accepts a full schema.org type URL', () => {
    expect(extractRecipe(page({ ...pancakes, '@type': 'http://schema.org/Recipe' }))).not.toBeNull()
  })

  it('flattens HowToSection steps in order', () => {
    const sections = {
      ...pancakes,
      recipeInstructions: [
        {
          '@type': 'HowToSection',
          name: 'Batter',
          itemListElement: [{ '@type': 'HowToStep', text: 'Mix.' }],
        },
        {
          '@type': 'HowToSection',
          name: 'Cook',
          itemListElement: [{ '@type': 'HowToStep', text: 'Fry.' }, 'Serve.'],
        },
      ],
    }
    expect(extractRecipe(page(sections))?.steps).toEqual(['Mix.', 'Fry.', 'Serve.'])
  })

  it('splits steps written as one block of text or HTML', () => {
    const text = { ...pancakes, recipeInstructions: 'Mix.\nFry.\n\nServe.' }
    expect(extractRecipe(page(text))?.steps).toEqual(['Mix.', 'Fry.', 'Serve.'])
    const html = { ...pancakes, recipeInstructions: '<p>Mix <b>well</b>.</p><p>Fry.</p>' }
    expect(extractRecipe(page(html))?.steps).toEqual(['Mix well.', 'Fry.'])
  })

  it('uses a step name when it has no text, and allows no steps', () => {
    expect(
      extractRecipe(
        page({ ...pancakes, recipeInstructions: [{ '@type': 'HowToStep', name: 'Mix.' }] }),
      )?.steps,
    ).toEqual(['Mix.'])
    expect(extractRecipe(page({ ...pancakes, recipeInstructions: undefined }))?.steps).toEqual([])
  })

  it('reads the older "ingredients" property and a single ingredient string', () => {
    const { recipeIngredient: _, ...rest } = pancakes
    expect(extractRecipe(page({ ...rest, ingredients: '1 egg' }))?.ingredients).toEqual(['1 egg'])
  })

  it('decodes numeric and doubly escaped entities', () => {
    const recipe = { ...pancakes, name: 'Mom&#39;s &amp;amp; Dad&#x2019;s' }
    expect(extractRecipe(page(recipe))?.title).toBe("Mom's & Dad’s")
  })

  it('returns null when there is no recipe, or one without a title or ingredients', () => {
    expect(extractRecipe('<html><body><h1>Pancakes</h1></body></html>')).toBeNull()
    expect(extractRecipe(page({ '@type': 'Article', name: 'News' }))).toBeNull()
    expect(extractRecipe(page({ ...pancakes, name: '' }))).toBeNull()
    expect(extractRecipe(page({ ...pancakes, recipeIngredient: [] }))).toBeNull()
  })

  it('gives up on hostile nesting instead of overflowing the stack', () => {
    const deep = '['.repeat(50_000) + ']'.repeat(50_000)
    expect(extractRecipe(page(deep, pancakes))?.title).toBe('Fluffy Pancakes')
    let nested: unknown = pancakes
    for (let i = 0; i < 30; i++) nested = { child: nested }
    expect(extractRecipe(page(nested))).toBeNull()
  })

  it('reads a script tag with extra attributes and single quotes', () => {
    const html = `<script id="x" type='application/ld+json' class="y">${JSON.stringify(pancakes)}</script>`
    expect(extractRecipe(html)?.title).toBe('Fluffy Pancakes')
  })
})

describe('metric amounts from WP Recipe Maker', () => {
  const muffins = {
    '@type': 'Recipe',
    name: 'Muffins',
    recipeIngredient: [
      '2 cups flour',
      '¾ cup milk (room temperature)',
      '½ teaspoon salt',
      '2 cups flour mix',
      '100 g butter',
    ],
  }
  const metric = (amount: string, unit: string) => ({ converted: { 2: { amount, unit } } })
  const card = {
    'recipe-1': {
      ingredients: [
        { amount: '2', unit: 'cups', name: 'flour', ...metric('260', 'g') },
        { amount: '\u00be', unit: 'cup', name: 'milk', ...metric('180', 'ml') },
        { amount: '½', unit: 'teaspoon', name: 'salt' },
        { amount: '100', unit: 'g', name: 'butter', ...metric('7', 'tbsp') },
      ],
    },
  }
  const withScript = (text: string) => `${page(muffins)}<script>${text}</script>`

  it('adds them after the main amount, only on the lines that have one', () => {
    const html = withScript(`window.wprm_recipes = ${JSON.stringify(card)}`)
    expect(extractRecipe(html)?.ingredients).toEqual([
      '2 cups (260 g) flour',
      '¾ cup (180 ml) milk (room temperature)',
      '½ teaspoon salt',
      '2 cups flour mix',
      '100 g butter',
    ])
  })

  it.each([
    'window.wprm_recipes = {broken}',
    'window.wprm_recipes = {"a":{"ingredients":[null]}};',
  ])('leaves the lines alone when the data is unusable: %s', (text) => {
    expect(extractRecipe(withScript(text))?.ingredients).toEqual(muffins.recipeIngredient)
  })
})
