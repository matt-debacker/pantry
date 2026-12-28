import {
  cleanCook,
  cleanRecipe,
  cleanShoppingItem,
  LocalRecipeStore,
} from '@shelftotable/core/recipes/store'
import type { Batch, Product } from '@shelftotable/core/inventory/types'
import type { RecipeInput } from '@shelftotable/core/recipes/types'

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

describe('staples', () => {
  it('keeps each name once, in order, until it is taken off', async () => {
    const store = freshStore()
    await store.addStaple(' Salt ')
    await store.addStaple('Olive  oil')
    await store.addStaple('salt')
    expect(await store.listStaples()).toEqual(['Olive oil', 'Salt'])
    await store.removeStaple('Salt')
    expect(await store.listStaples()).toEqual(['Olive oil'])
    await expect(store.addStaple(' ')).rejects.toThrow('Enter something you always have')
  })
})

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

  it('tells an ingredient in no section from one whose section isn’t given', () => {
    const egg = { name: 'egg', amount: 1, unit: null, note: null }
    const sections = [{ section: ' Batter ' }, { section: ' ' }, {}]
    const { ingredients } = cleanRecipe({
      ...pancakes,
      ingredients: sections.map((section) => ({ ...egg, ...section })),
    })
    expect(ingredients).toStrictEqual([
      { ...egg, section: 'Batter' },
      { ...egg, section: null },
      egg,
    ])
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
    [
      { ...pancakes, ingredients: [{ ...pancakes.ingredients[0], section: 'x'.repeat(101) }] },
      'section names to 100 characters',
    ],
  ])('refuses bad input (%#)', (input, message) => {
    expect(() => cleanRecipe(input)).toThrow(message)
  })
})

describe('cleanCook and cleanShoppingItem', () => {
  const cook = { recipeId: 'r1', cookedOn: '2026-12-01', rating: 3, notes: ' ok ' }

  it('trims and passes good input', () => {
    expect(cleanCook(cook)).toEqual({ ...cook, notes: 'ok' })
    expect(cleanShoppingItem({ name: ' milk ', amount: 1, unit: 'L', recipeId: null })).toEqual({
      name: 'milk',
      amount: 1,
      unit: 'L',
      recipeId: null,
    })
  })

  it.each([
    [() => cleanCook({ ...cook, cookedOn: '' }), 'Pick the date'],
    [() => cleanCook({ ...cook, cookedOn: '2026-13-45' }), 'Pick the date'],
    [() => cleanCook({ ...cook, cookedOn: '2026-02-30' }), 'Pick the date'],
    [
      () => cleanShoppingItem({ name: 'milk', amount: Infinity, unit: null, recipeId: null }),
      'above 0',
    ],
    [() => cleanCook({ ...cook, rating: 2.5 }), '1 to 5'],
    [() => cleanCook({ ...cook, notes: 'x'.repeat(2001) }), '2000 characters'],
    [
      () => cleanShoppingItem({ name: ' ', amount: null, unit: null, recipeId: null }),
      'what to buy',
    ],
    [() => cleanShoppingItem({ name: 'milk', amount: -1, unit: null, recipeId: null }), 'above 0'],
    [
      () => cleanShoppingItem({ name: 'milk', amount: null, unit: 'L', recipeId: null }),
      'clear its unit',
    ],
  ])('refuses bad input (%#)', (run, message) => {
    expect(run).toThrow(message)
  })
})

describe('LocalRecipeStore', () => {
  it('treats unreadable saved data as empty', async () => {
    window.localStorage.clear()
    window.localStorage.setItem('recipe-test.recipes', '{not json')
    window.localStorage.setItem('recipe-test.cooks', '{}')
    const store = new LocalRecipeStore(window.localStorage, 'recipe-test')
    expect(await store.listRecipes()).toEqual([])
    expect(await store.listCooks()).toEqual([])
  })

  it('saves, lists by title, and edits a recipe', async () => {
    const store = freshStore()
    const saved = await store.saveRecipe(null, pancakes)
    await store.saveRecipe(null, { title: 'Apple pie', steps: [], ingredients: [] })
    expect((await store.listRecipes()).map((r) => r.title)).toEqual(['Apple pie', 'Pancakes'])

    const edited = await store.saveRecipe(saved.id, { ...pancakes, title: 'Crepes' })
    expect(edited).toMatchObject({ id: saved.id, title: 'Crepes', createdAt: saved.createdAt })
    expect(await store.listRecipes()).toHaveLength(2)
  })

  it('keeps the link an imported recipe came from, and keeps it through edits', async () => {
    const store = freshStore()
    const saved = await store.saveRecipe(null, { ...pancakes, sourceUrl: 'https://food.example/p' })
    expect(saved.sourceUrl).toBe('https://food.example/p')
    const edited = await store.saveRecipe(saved.id, { ...pancakes, sourceUrl: null })
    expect(edited.sourceUrl).toBe('https://food.example/p')
    expect((await store.saveRecipe(null, pancakes)).sourceUrl).toBeNull()
  })

  it('drops a source link that is not an http(s) address', async () => {
    const store = freshStore()
    const saved = await store.saveRecipe(null, { ...pancakes, sourceUrl: 'javascript:alert(1)' })
    expect(saved.sourceUrl).toBeNull()
    const long = await store.saveRecipe(null, {
      ...pancakes,
      sourceUrl: `https://food.example/${'a'.repeat(2100)}`,
    })
    expect(long.sourceUrl).toBeNull()
    const tidy = await store.saveRecipe(null, {
      ...pancakes,
      sourceUrl: 'https://me:secret@food.example/p',
    })
    expect(tidy.sourceUrl).toBe('https://food.example/p')
  })

  it('refuses to edit a recipe that is gone', async () => {
    const store = freshStore()
    await expect(store.saveRecipe('missing', pancakes)).rejects.toThrow('Recipe not found')
  })

  it('logs cooks newest first and checks the rating', async () => {
    const store = freshStore()
    const recipe = await store.saveRecipe(null, pancakes)
    await store.cookRecipe(
      { recipeId: recipe.id, cookedOn: '2026-12-01', rating: 4, notes: ' Good ' },
      [],
    )
    await store.cookRecipe(
      { recipeId: recipe.id, cookedOn: '2026-12-05', rating: null, notes: '' },
      [],
    )

    const cooks = await store.listCooks()
    expect(cooks.map((c) => [c.cookedOn, c.rating, c.notes])).toEqual([
      ['2026-12-05', null, null],
      ['2026-12-01', 4, 'Good'],
    ])
    await expect(
      store.cookRecipe({ recipeId: recipe.id, cookedOn: '2026-12-01', rating: 6, notes: null }, []),
    ).rejects.toThrow('1 to 5')
    await expect(
      store.cookRecipe(
        { recipeId: 'missing', cookedOn: '2026-12-01', rating: null, notes: null },
        [],
      ),
    ).rejects.toThrow('Recipe not found')

    await store.removeCook(cooks[0].id)
    expect(await store.listCooks()).toHaveLength(1)
  })

  it('removes a recipe with its cooks, keeping its list items as one-offs', async () => {
    const store = freshStore()
    const recipe = await store.saveRecipe(null, pancakes)
    await store.cookRecipe(
      { recipeId: recipe.id, cookedOn: '2026-12-01', rating: 5, notes: null },
      [],
    )
    await store.addToShoppingList([{ name: 'egg', amount: 1, unit: null, recipeId: recipe.id }])
    await store.removeRecipe(recipe.id)
    expect(await store.listRecipes()).toEqual([])
    expect(await store.listCooks()).toEqual([])
    const list = JSON.parse(window.localStorage.getItem('recipe-test.shoppingList') ?? '[]')
    expect(list).toMatchObject([{ name: 'egg', recipeId: null }])
  })

  it('adds items to the shopping list for a recipe that exists', async () => {
    const store = freshStore()
    const recipe = await store.saveRecipe(null, pancakes)
    await store.addToShoppingList([{ name: 'flour', amount: 2, unit: 'cups', recipeId: recipe.id }])
    const saved = JSON.parse(window.localStorage.getItem('recipe-test.shoppingList') ?? '[]')
    expect(saved).toMatchObject([{ name: 'flour', amount: 2, unit: 'cups', recipeId: recipe.id }])
    await expect(
      store.addToShoppingList([{ name: 'egg', amount: 1, unit: null, recipeId: 'missing' }]),
    ).rejects.toThrow('Recipe not found')
  })

  it('lists, edits, checks off and removes shopping list lines', async () => {
    const store = freshStore()
    const recipe = await store.saveRecipe(null, pancakes)
    await store.addToShoppingList([
      { name: 'flour', amount: 2, unit: 'cups', recipeId: recipe.id },
      { name: 'bread', amount: null, unit: null, recipeId: null },
    ])
    const [flour, bread] = await store.listShoppingList()
    expect(flour).toMatchObject({ name: 'flour', recipeId: recipe.id, checkedAt: null })
    expect(bread).toMatchObject({ name: 'bread', recipeId: null, addedBy: null })

    await store.editShoppingItems([
      { id: flour.id, edit: { name: ' Rye flour ', amount: 3, unit: 'cups' } },
    ])
    await store.checkShoppingItems([bread.id, 'gone'], true)
    let list = await store.listShoppingList()
    expect(list[0]).toMatchObject({ name: 'Rye flour', amount: 3, recipeId: recipe.id })
    expect(list[1].checkedAt).not.toBeNull()
    await expect(
      store.editShoppingItems([
        { id: bread.id, edit: { name: 'rolls', amount: null, unit: null } },
        { id: flour.id, edit: { name: ' ', amount: null, unit: null } },
      ]),
    ).rejects.toThrow('Enter what to buy')
    expect((await store.listShoppingList())[1].name).toBe('bread')

    await store.checkShoppingItems([bread.id], false)
    expect((await store.listShoppingList())[1].checkedAt).toBeNull()
    await store.removeShoppingItems([flour.id])
    list = await store.listShoppingList()
    expect(list.map((item) => item.name)).toEqual(['bread'])
  })

  it('reads lines saved before addedBy existed', async () => {
    const store = freshStore()
    const old = { id: 'i1', name: 'egg', amount: null, unit: null, recipeId: null }
    window.localStorage.setItem(
      'recipe-test.shoppingList',
      JSON.stringify([{ ...old, checkedAt: null, createdAt: '2026-12-10T00:00:00Z' }]),
    )
    expect(await store.listShoppingList()).toMatchObject([{ ...old, addedBy: null }])
  })

  describe('cookRecipe', () => {
    const product = (id: string, name: string): Product => ({
      id,
      householdId: 'local',
      name,
      brand: null,
      category: 'dry_goods',
      barcode: null,
      packageSize: null,
      packageUnit: null,
    })
    const stockBatch = (
      id: string,
      productId: string,
      quantity: number,
      unit: string,
      expiry: string | null,
    ): Batch => ({
      id,
      productId,
      quantity,
      unit,
      location: 'pantry',
      expiryDate: expiry,
      createdAt: `2026-12-0${id.length}T00:00:00Z`,
    })
    const cook = { cookedOn: '2026-12-10', rating: 5, notes: null }

    async function setup() {
      const store = freshStore()
      const recipe = await store.saveRecipe(null, pancakes)
      window.localStorage.setItem(
        'recipe-test.products',
        JSON.stringify([product('flour', 'Flour'), product('egg', 'Egg')]),
      )
      window.localStorage.setItem(
        'recipe-test.batches',
        JSON.stringify([
          stockBatch('late', 'flour', 1, 'kg', '2027-01-01'),
          stockBatch('soon', 'flour', 300, 'g', '2026-12-20'),
          stockBatch('eggs', 'egg', 2, 'count', null),
        ]),
      )
      return { store, recipe }
    }
    const batches = () => JSON.parse(window.localStorage.getItem('recipe-test.batches') ?? '[]')

    it('logs the cook, remembers matches and subtracts soonest-expiring first', async () => {
      const { store, recipe } = await setup()
      const id = await store.cookRecipe({ recipeId: recipe.id, ...cook }, [
        { ingredientKey: 'Flour', productId: 'flour', amount: 0.5, unit: 'kg' },
        { ingredientKey: 'egg', productId: 'egg', amount: 2, unit: null },
        { ingredientKey: 'salt', productId: 'egg', amount: null, unit: null },
      ])
      expect((await store.listCooks()).map((c) => c.id)).toEqual([id])
      expect((await store.listMatches()).map((m) => [m.ingredientKey, m.productId])).toEqual([
        ['flour', 'flour'],
        ['egg', 'egg'],
        ['salt', 'egg'],
      ])
      // 500 g: the 300 g batch is emptied (deleted), 200 g comes off the kilo.
      expect(batches().map((b: Batch) => [b.id, b.quantity])).toEqual([['late', 0.8]])
    })

    it('replaces a remembered match and stops quietly when stock runs out', async () => {
      const { store, recipe } = await setup()
      await store.cookRecipe({ recipeId: recipe.id, ...cook }, [
        { ingredientKey: 'flour', productId: 'egg', amount: null, unit: null },
      ])
      await store.cookRecipe({ recipeId: recipe.id, ...cook }, [
        { ingredientKey: 'flour', productId: 'flour', amount: 5, unit: 'kg' },
      ])
      expect(await store.listMatches()).toMatchObject([
        { ingredientKey: 'flour', productId: 'flour' },
      ])
      expect(batches().map((b: Batch) => b.id)).toEqual(['eggs'])
    })

    it('skips batches that cannot convert', async () => {
      const { store, recipe } = await setup()
      await store.cookRecipe({ recipeId: recipe.id, ...cook }, [
        { ingredientKey: 'egg', productId: 'egg', amount: 1, unit: 'g' },
      ])
      expect(batches()).toHaveLength(3)
    })

    it('changes nothing when a use is invalid', async () => {
      const { store, recipe } = await setup()
      const before = window.localStorage.getItem('recipe-test.batches')
      await expect(
        store.cookRecipe({ recipeId: recipe.id, ...cook }, [
          { ingredientKey: 'flour', productId: 'flour', amount: 100, unit: 'g' },
          { ingredientKey: 'x', productId: 'nope', amount: 1, unit: null },
        ]),
      ).rejects.toThrow('Product is not available')
      await expect(store.cookRecipe({ recipeId: 'missing', ...cook }, [])).rejects.toThrow(
        'Recipe not found',
      )
      expect(window.localStorage.getItem('recipe-test.batches')).toBe(before)
      expect(await store.listCooks()).toEqual([])
      expect(await store.listMatches()).toEqual([])
    })
  })
})
