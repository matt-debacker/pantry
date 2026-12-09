import { cleanRecipe, LocalRecipeStore } from '../../src/recipes/store'
import type { RecipeInput } from '../../src/recipes/types'

const pancakes: RecipeInput = {
  title: ' Pancakes ',
  steps: ['Mix', ' ', 'Fry '],
  ingredients: [
    { name: ' flour ', amount: 2, unit: 'cups', note: ' sifted ' },
    { name: 'egg', amount: 1, unit: null, note: null },
    { name: 'salt', amount: null, unit: null, note: '' },
    { name: '  ', amount: 3, unit: 'g', note: null },
  ],
}

function freshStore() {
  window.localStorage.clear()
  return new LocalRecipeStore(window.localStorage, 'recipe-test')
}

describe('cleanRecipe', () => {
  it('trims everything and drops blank steps and ingredients', () => {
    expect(cleanRecipe(pancakes)).toEqual({
      title: 'Pancakes',
      steps: ['Mix', 'Fry'],
      ingredients: [
        { name: 'flour', amount: 2, unit: 'cups', note: 'sifted' },
        { name: 'egg', amount: 1, unit: null, note: null },
        { name: 'salt', amount: null, unit: null, note: null },
      ],
    })
  })

  it.each([
    [{ ...pancakes, title: '  ' }, 'Enter a title'],
    [{ ...pancakes, title: 'x'.repeat(201) }, '200 characters'],
    [
      { ...pancakes, ingredients: [{ name: 'flour', amount: 0, unit: null, note: null }] },
      'above 0 for flour',
    ],
    [
      { ...pancakes, ingredients: [{ name: 'flour', amount: null, unit: 'cups', note: null }] },
      'Enter an amount for flour',
    ],
  ])('refuses bad input (%#)', (input, message) => {
    expect(() => cleanRecipe(input)).toThrow(message)
  })
})

describe('LocalRecipeStore', () => {
  it('saves, lists by title, and edits a recipe', async () => {
    const store = freshStore()
    const saved = await store.saveRecipe(null, pancakes)
    await store.saveRecipe(null, { title: 'Apple pie', steps: [], ingredients: [] })
    expect((await store.listRecipes()).map((r) => r.title)).toEqual(['Apple pie', 'Pancakes'])

    const edited = await store.saveRecipe(saved.id, { ...pancakes, title: 'Crepes' })
    expect(edited).toMatchObject({ id: saved.id, title: 'Crepes', createdAt: saved.createdAt })
    expect(await store.listRecipes()).toHaveLength(2)
  })

  it('refuses to edit a recipe that is gone', async () => {
    const store = freshStore()
    await expect(store.saveRecipe('missing', pancakes)).rejects.toThrow('Recipe not found')
  })

  it('logs cooks newest first and checks the rating', async () => {
    const store = freshStore()
    const recipe = await store.saveRecipe(null, pancakes)
    await store.logCook({ recipeId: recipe.id, cookedOn: '2026-12-01', rating: 4, notes: ' Good ' })
    await store.logCook({ recipeId: recipe.id, cookedOn: '2026-12-05', rating: null, notes: '' })

    const cooks = await store.listCooks()
    expect(cooks.map((c) => [c.cookedOn, c.rating, c.notes])).toEqual([
      ['2026-12-05', null, null],
      ['2026-12-01', 4, 'Good'],
    ])
    await expect(
      store.logCook({ recipeId: recipe.id, cookedOn: '2026-12-01', rating: 6, notes: null }),
    ).rejects.toThrow('1 to 5')
    await expect(
      store.logCook({ recipeId: 'missing', cookedOn: '2026-12-01', rating: null, notes: null }),
    ).rejects.toThrow('Recipe not found')

    await store.removeCook(cooks[0].id)
    expect(await store.listCooks()).toHaveLength(1)
  })

  it('removes a recipe with its cooks', async () => {
    const store = freshStore()
    const recipe = await store.saveRecipe(null, pancakes)
    await store.logCook({ recipeId: recipe.id, cookedOn: '2026-12-01', rating: 5, notes: null })
    await store.removeRecipe(recipe.id)
    expect(await store.listRecipes()).toEqual([])
    expect(await store.listCooks()).toEqual([])
  })

  it('adds items to the shopping list', async () => {
    const store = freshStore()
    await store.addToShoppingList([{ name: 'flour', amount: 2, unit: 'cups', recipeId: 'r1' }])
    const saved = JSON.parse(window.localStorage.getItem('recipe-test.shoppingList') ?? '[]')
    expect(saved).toMatchObject([{ name: 'flour', amount: 2, unit: 'cups', recipeId: 'r1' }])
  })
})
