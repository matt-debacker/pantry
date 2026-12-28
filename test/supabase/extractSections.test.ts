import { extractRecipe } from '../../supabase/functions/import-recipe/extract'

const page = (ingredients: string[], body = '') =>
  `<html><head><script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe',
    name: 'Tart',
    recipeIngredient: ingredients,
  })}</script></head><body>${body}</body></html>`

const lines = ['1 cup sugar', '3 lemons, zested', '1 cup sugar', '2 eggs']
const sections = ['Curd', 'Curd', 'Batter', 'Batter']

const li = (text: string, attrs = '') => `<li ${attrs}>${text}</li>`

const wprmGroup = (name: string | null, items: string[]) =>
  `<div class="wprm-recipe-ingredient-group">${
    name ? `<h4 class="wprm-recipe-group-name wprm-recipe-ingredient-group-name">${name}</h4>` : ''
  }<ul class="wprm-recipe-ingredients">${items
    .map((text) =>
      li(
        `<span class="wprm-checkbox-container">&#9634;</span> ${text}`,
        'class="wprm-recipe-ingredient"',
      ),
    )
    .join('')}</ul></div>`

describe('ingredient sections from a page', () => {
  it('reads WP Recipe Maker groups, leaving an unnamed one in no section', () => {
    const html = page(
      [...lines, '1 lime'],
      wprmGroup('For the curd:', ['1 cup sugar', '3 <span>lemons</span> (zested)']) +
        wprmGroup('Batter', ['1 cup sugar', '2 eggs']) +
        wprmGroup(null, ['1 lime']),
    )
    expect(extractRecipe(html)).toMatchObject({
      ingredients: [...lines, '1 lime'],
      sections: [...sections, null],
    })
  })

  it.each([
    [
      'Tasty Recipes with headings',
      `<div class="tasty-recipes-ingredients"><h3>Ingredients</h3><div class="tasty-recipes-ingredients-body"><div><h4>Curd</h4><ul>${li(lines[0])}${li(lines[1])}</ul><h4>Batter</h4><ul>${li(lines[2])}${li(lines[3])}</ul></div></div></div>`,
    ],
    [
      'Tasty Recipes with bold paragraphs',
      `<div class="tasty-recipes-ingredients-body"><p><strong>Curd:</strong></p><ul>${li(lines[0])}${li(lines[1])}</ul><p><b>Batter</b></p><ul>${li(lines[2])}${li(lines[3])}</ul></div>`,
    ],
    [
      'Mediavine Create',
      `<div class="mv-create-ingredients"><h3 class="mv-create-ingredients-title">Ingredients</h3><h4>Curd</h4><ul>${li(lines[0])}${li(lines[1])}</ul><h4>BATTER</h4><ul>${li(lines[2])}${li(lines[3])}</ul></div>`,
    ],
    [
      'Dotdash Meredith',
      `<div class="mm-recipes-structured-ingredients"><p class="mm-recipes-structured-ingredients__list-heading">Curd:</p><ul>${li(`<p><span>1</span> <span>cup</span> sugar</p>`)}${li(lines[1])}</ul><p class="mm-recipes-structured-ingredients__list-heading">Batter:</p><ul>${li(lines[2])}${li(lines[3])}</ul></div>`,
    ],
  ])('reads %s', (_name, body) => {
    expect(extractRecipe(page(lines, body))?.sections).toEqual(sections)
  })

  it('finds its recipe on a page that shows another first', () => {
    const other = wprmGroup('Sauce', ['1 tin tomatoes', '2 cloves garlic'])
    const own = wprmGroup('Curd', lines.slice(0, 2)) + wprmGroup('Batter', lines.slice(2))
    expect(extractRecipe(page(lines, other + own))?.sections).toEqual(sections)
  })

  it.each([
    ['one ingredient is missing', wprmGroup('Curd', lines.slice(0, 3))],
    ['the lines differ', wprmGroup('Curd', ['flour', 'butter', 'salt', 'water'])],
    ['no group is named', wprmGroup(null, lines)],
    ['the groups are only in a comment', `<!-- ${wprmGroup('Curd', lines)} -->`],
  ])('gives the flat list when %s', (_name, body) => {
    const recipe = extractRecipe(page(lines, body))
    expect(recipe?.ingredients).toEqual(lines)
    expect(recipe).not.toHaveProperty('sections')
  })

  it('turns a line that is only a heading into a section', () => {
    const html = page(['1 lime', 'For the curd:', '3 lemons', 'For the lemon batter', '2 eggs'])
    expect(extractRecipe(html)).toMatchObject({
      ingredients: ['1 lime', '3 lemons', '2 eggs'],
      sections: [null, 'Curd', 'Lemon batter'],
    })
  })

  it('takes the page’s groups over heading lines', () => {
    const html = page(
      ['For the curd:', ...lines],
      wprmGroup('Curd', lines.slice(0, 2)) + wprmGroup('Batter', lines.slice(2)),
    )
    expect(extractRecipe(html)).toMatchObject({ ingredients: lines, sections })
  })

  it.each([
    [['Juice of a lemon, plus extra for serving:', '2 eggs']],
    [['A good handful of whatever herbs you like:', '2 eggs']],
    [['1 lemon, for the:', '2 eggs']],
    [['2 eggs', 'For the table']],
    [['To serve:']],
  ])('keeps an ingredient that only looks a bit like a heading: %j', (list) => {
    const recipe = extractRecipe(page(list))
    expect(recipe?.ingredients).toEqual(list)
    expect(recipe).not.toHaveProperty('sections')
  })

  it('keeps a nested list with unclosed items inside its own item', () => {
    const body = `<div class="mv-create-ingredients"><h4>Curd</h4><ul><li>${lines[0]}<ul><li>caster</ul><li>${lines[1]}</ul><h4>Batter</h4><ul><li>${lines[2]}<li>${lines[3]}</ul></div>`
    const nested = [`${lines[0]} caster`, ...lines.slice(1)]
    expect(extractRecipe(page(nested, body))?.sections).toEqual(sections)
  })

  it('reads list items and paragraphs that are never closed', () => {
    const body = `<div class="tasty-recipes-ingredients-body"><p><strong>Curd</strong><ul><li>${lines[0]}<li>${lines[1]}</ul><p><strong>Batter</strong><ul><li>${lines[2]}<li>${lines[3]}</ul></div>`
    expect(extractRecipe(page(lines, body))?.sections).toEqual(sections)
  })
})
