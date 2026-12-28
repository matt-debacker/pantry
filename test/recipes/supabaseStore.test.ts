import type { SupabaseClient } from '@supabase/supabase-js'
import { SupabaseRecipeStore } from '@shelftotable/core/recipes/supabaseStore'

/** A chainable stand-in for the query builder that resolves to `result`. */
function query(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {}
  for (const method of [
    'select',
    'eq',
    'in',
    'insert',
    'update',
    'upsert',
    'delete',
    'order',
    'single',
  ]) {
    builder[method] = vi.fn(() => builder)
  }
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve)
  return builder
}

const recipeRow = {
  id: 'r1',
  title: 'Pancakes',
  steps: ['Mix', 'Fry'],
  source_url: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  recipe_ingredients: [
    { position: 2, name: 'salt', amount: null, unit: null, note: 'to taste', section: null },
    { position: 1, name: 'flour', amount: '2.000', unit: 'cups', note: null, section: 'Batter' },
  ],
}

describe('SupabaseRecipeStore', () => {
  it('lists recipes with ingredients in order and amounts as numbers', async () => {
    const store = new SupabaseRecipeStore({
      from: vi.fn(() => query({ data: [recipeRow], error: null })),
    } as unknown as SupabaseClient)

    const [recipe] = await store.listRecipes()
    expect(recipe.ingredients).toEqual([
      { name: 'flour', amount: 2, unit: 'cups', note: null, section: 'Batter' },
      { name: 'salt', amount: null, unit: null, note: 'to taste', section: null },
    ])
    expect(recipe).toMatchObject({ id: 'r1', title: 'Pancakes', steps: ['Mix', 'Fry'] })
  })

  it('saves through save_recipe with the cleaned recipe, then reads it back', async () => {
    const rpc = vi.fn(async () => ({ data: 'r1', error: null }))
    const read = query({ data: recipeRow, error: null })
    const store = new SupabaseRecipeStore({
      rpc,
      from: vi.fn(() => read),
    } as unknown as SupabaseClient)

    const saved = await store.saveRecipe(null, {
      title: ' Pancakes ',
      steps: ['Mix', ''],
      ingredients: [{ name: 'flour', amount: 2, unit: 'cups', note: null, section: ' Batter ' }],
    })
    expect(rpc).toHaveBeenCalledWith('save_recipe', {
      recipe_id: null,
      title: 'Pancakes',
      steps: ['Mix'],
      ingredients: [{ name: 'flour', amount: 2, unit: 'cups', note: null, section: 'Batter' }],
    })
    expect(read.eq).toHaveBeenCalledWith('id', 'r1')
    expect(saved.id).toBe('r1')
  })

  describe('with a photo', () => {
    const input = {
      title: 'Pancakes',
      steps: [],
      ingredients: [],
      photo: 'data:image/jpeg;base64,/9j/4AAQ',
    }
    const setup = (uploadError: unknown = null, from?: ReturnType<typeof vi.fn>) => {
      const rpc = vi.fn(async (name: string) => ({
        data: name === 'current_household_id' ? 'h1' : 'r1',
        error: null,
      }))
      const upload = vi.fn(async (_path: string, _bytes: Uint8Array, _options: object) => ({
        data: null,
        error: uploadError,
      }))
      const row = query({ data: { ...recipeRow, photo_path: 'h1/p.jpg' }, error: null })
      const bucket = vi.fn(() => ({ upload }))
      const store = new SupabaseRecipeStore({
        rpc,
        from: from ?? vi.fn(() => row),
        storage: { from: bucket },
      } as unknown as SupabaseClient)
      return { store, rpc, upload, bucket, row }
    }

    it('stores it in the household’s folder and points the recipe at it', async () => {
      const { store, upload, bucket, row } = setup()
      const saved = await store.saveRecipe(null, input)
      expect(bucket).toHaveBeenCalledWith('recipe-photos')
      const [path, bytes, options] = upload.mock.calls[0]
      expect(path).toMatch(/^h1\/[0-9a-f-]{36}\.jpg$/)
      expect([...bytes.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff])
      expect(options).toMatchObject({ contentType: 'image/jpeg' })
      expect(row.update).toHaveBeenCalledWith({ photo_path: path })
      expect(saved.photoPath).toBe('h1/p.jpg')
    })

    it('saves no recipe when the photo can’t be stored, so trying again is safe', async () => {
      const { store, rpc } = setup({ message: 'offline' })
      await expect(store.saveRecipe(null, input)).rejects.toThrow('Couldn’t save the photo')
      expect(rpc).not.toHaveBeenCalledWith('save_recipe', expect.anything())
    })

    it('tries once more to point the recipe at its photo, or the photo would be deleted', async () => {
      const failed = query({ data: null, error: { message: 'timeout' } })
      const done = query({ data: null, error: null })
      const read = query({ data: { ...recipeRow, photo_path: 'h1/p.jpg' }, error: null })
      const from = vi
        .fn()
        .mockReturnValueOnce(failed)
        .mockReturnValueOnce(done)
        .mockReturnValueOnce(read)
      const { store } = setup(null, from)
      await store.saveRecipe(null, input)
      expect(failed.update).toHaveBeenCalledOnce()
      expect(done.update).toHaveBeenCalledWith({ photo_path: expect.stringMatching(/^h1\//) })
    })
  })

  it('saves the link of a new imported recipe, and still returns it if that fails', async () => {
    const rpc = vi.fn(async () => ({ data: 'r1', error: null }))
    const link = query({ data: null, error: { message: 'offline' } })
    const read = query({ data: { ...recipeRow, source_url: null }, error: null })
    const from = vi.fn().mockReturnValueOnce(link).mockReturnValueOnce(read)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const store = new SupabaseRecipeStore({ rpc, from } as unknown as SupabaseClient)

    const saved = await store.saveRecipe(null, {
      title: 'Pancakes',
      steps: [],
      ingredients: [],
      sourceUrl: 'https://food.example/p',
    })
    expect(link.update).toHaveBeenCalledWith({ source_url: 'https://food.example/p' })
    expect(link.eq).toHaveBeenCalledWith('id', 'r1')
    expect(saved.id).toBe('r1')
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('marks a recipe Claude wrote, trying once more because the mark can’t be put back', async () => {
    const rpc = vi.fn(async () => ({ data: 'r1', error: null }))
    const failed = query({ data: null, error: { message: 'timeout' } })
    const done = query({ data: null, error: null })
    const read = query({ data: { ...recipeRow, source: 'ai' }, error: null })
    const from = vi.fn().mockReturnValueOnce(failed).mockReturnValueOnce(done)
    from.mockReturnValueOnce(read)
    const store = new SupabaseRecipeStore({ rpc, from } as unknown as SupabaseClient)

    const saved = await store.saveRecipe(null, {
      title: 'Pancakes',
      steps: [],
      ingredients: [],
      source: 'ai',
    })
    expect(done.update).toHaveBeenCalledWith({ source: 'ai' })
    // Named columns would fail on a database that doesn't have `source` yet.
    expect(read.select).toHaveBeenCalledWith(expect.stringMatching(/^\*, /))
    expect(saved.source).toBe('ai')
  })

  it('leaves the link alone when editing', async () => {
    const rpc = vi.fn(async () => ({ data: 'r1', error: null }))
    const from = vi.fn(() => query({ data: recipeRow, error: null }))
    const store = new SupabaseRecipeStore({ rpc, from } as unknown as SupabaseClient)
    await store.saveRecipe('r1', {
      title: 'X',
      steps: [],
      ingredients: [],
      sourceUrl: 'https://a.b/c',
    })
    expect(from).toHaveBeenCalledTimes(1)
  })

  it('throws the database message when saving fails', async () => {
    const store = new SupabaseRecipeStore({
      rpc: vi.fn(async () => ({ data: null, error: { message: 'Recipe not found' } })),
    } as unknown as SupabaseClient)
    await expect(
      store.saveRecipe('gone', { title: 'X', steps: [], ingredients: [] }),
    ).rejects.toThrow('Recipe not found')
  })

  it('lists cooks newest first', async () => {
    const cookRow = {
      id: 'c1',
      recipe_id: 'r1',
      cooked_on: '2026-12-01',
      rating: 5,
      notes: 'Fluffy',
      cooked_by: 'u1',
      created_at: '2026-12-01T10:00:00Z',
    }
    const list = query({
      data: [cookRow, { ...cookRow, id: 'c2', cooked_on: '2026-12-03' }],
      error: null,
    })
    const from = vi.fn(() => list)
    const store = new SupabaseRecipeStore({ from } as unknown as SupabaseClient)

    const cooks = await store.listCooks()
    expect(cooks.map((c) => c.id)).toEqual(['c2', 'c1'])
    expect(cooks[1]).toMatchObject({ recipeId: 'r1', rating: 5, notes: 'Fluffy', cookedBy: 'u1' })
  })

  it('adds shopping list items with their recipe, and skips an empty list', async () => {
    const builder = query({ data: null, error: null })
    const from = vi.fn(() => builder)
    const store = new SupabaseRecipeStore({ from } as unknown as SupabaseClient)

    await store.addToShoppingList([])
    expect(from).not.toHaveBeenCalled()

    await store.addToShoppingList([{ name: 'flour', amount: 2, unit: 'cups', recipeId: 'r1' }])
    expect(from).toHaveBeenCalledWith('shopping_list_items')
    expect(builder.insert).toHaveBeenCalledWith([
      { name: 'flour', amount: 2, unit: 'cups', recipe_id: 'r1' },
    ])
  })

  it('lists the shopping list oldest first, with amounts as numbers', async () => {
    const builder = query({
      data: [
        {
          id: 'i1',
          name: 'flour',
          amount: '2.000',
          unit: 'cups',
          recipe_id: 'r1',
          checked_at: null,
          added_by: 'u1',
          created_at: '2026-12-01T00:00:00Z',
        },
      ],
      error: null,
    })
    const from = vi.fn(() => builder)
    const store = new SupabaseRecipeStore({ from } as unknown as SupabaseClient)

    expect(await store.listShoppingList()).toEqual([
      {
        id: 'i1',
        name: 'flour',
        amount: 2,
        unit: 'cups',
        recipeId: 'r1',
        checkedAt: null,
        addedBy: 'u1',
        createdAt: '2026-12-01T00:00:00Z',
      },
    ])
    expect(from).toHaveBeenCalledWith('shopping_list_items')
    expect(builder.order).toHaveBeenCalledWith('created_at')
  })

  it('edits, checks off and removes shopping list lines', async () => {
    const builder = query({ data: null, error: null })
    const from = vi.fn(() => builder)
    const rpc = vi.fn(async () => ({ data: null, error: null }))
    const store = new SupabaseRecipeStore({ from, rpc } as unknown as SupabaseClient)

    await store.checkShoppingItems([], true)
    await store.removeShoppingItems([])
    await store.editShoppingItems([])
    expect(from).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()

    await store.editShoppingItems([
      { id: 'i1', edit: { name: ' Rye flour ', amount: 3, unit: 'cups' } },
      { id: 'i2', edit: { name: 'Rye flour', amount: 1, unit: 'cups' } },
    ])
    expect(rpc).toHaveBeenCalledWith('edit_shopping_items', {
      edits: [
        { id: 'i1', name: 'Rye flour', amount: 3, unit: 'cups' },
        { id: 'i2', name: 'Rye flour', amount: 1, unit: 'cups' },
      ],
    })

    await store.checkShoppingItems(['i1', 'i2'], true)
    expect(builder.update).toHaveBeenLastCalledWith({ checked_at: expect.any(String) })
    expect(builder.in).toHaveBeenCalledWith('id', ['i1', 'i2'])
    await store.checkShoppingItems(['i1'], false)
    expect(builder.update).toHaveBeenLastCalledWith({ checked_at: null })

    await store.removeShoppingItems(['i2'])
    expect(builder.delete).toHaveBeenCalled()
    expect(builder.in).toHaveBeenLastCalledWith('id', ['i2'])
  })

  it('restores removed lines with their ids, bought time and date', async () => {
    const builder = query({ data: null, error: null })
    const from = vi.fn(() => builder)
    const store = new SupabaseRecipeStore({ from } as unknown as SupabaseClient)

    await store.restoreShoppingItems([
      {
        id: 'i1',
        name: 'Milk',
        amount: 2,
        unit: 'L',
        recipeId: null,
        checkedAt: '2026-01-02T00:00:00Z',
        addedBy: 'someone',
        createdAt: '2026-01-01T00:00:00Z',
      },
    ])
    expect(builder.insert).toHaveBeenCalledWith([
      {
        id: 'i1',
        name: 'Milk',
        amount: 2,
        unit: 'L',
        recipe_id: null,
        checked_at: '2026-01-02T00:00:00Z',
        created_at: '2026-01-01T00:00:00Z',
      },
    ])
  })

  it('deletes recipes and cooks by id', async () => {
    const builder = query({ data: null, error: null })
    const from = vi.fn(() => builder)
    const store = new SupabaseRecipeStore({ from } as unknown as SupabaseClient)

    await store.removeRecipe('r1')
    await store.removeCook('c1')
    expect(from.mock.calls).toEqual([['recipes'], ['cook_log']])
    expect(builder.eq).toHaveBeenNthCalledWith(1, 'id', 'r1')
    expect(builder.eq).toHaveBeenNthCalledWith(2, 'id', 'c1')
  })

  it('refuses a bad cook before calling the database', async () => {
    const rpc = vi.fn()
    const store = new SupabaseRecipeStore({ rpc } as unknown as SupabaseClient)
    await expect(
      store.cookRecipe({ recipeId: 'r1', cookedOn: '2026-12-01', rating: 9, notes: null }, []),
    ).rejects.toThrow('1 to 5')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('subscribes on its own channel, to the shopping list apart from the rest', () => {
    const channel = { on: vi.fn(), subscribe: vi.fn() }
    channel.on.mockReturnValue(channel)
    const client = { channel: vi.fn(() => channel), removeChannel: vi.fn() }
    const store = new SupabaseRecipeStore(client as unknown as SupabaseClient)
    const tables = () => channel.on.mock.calls.map((call) => call[1].table)

    const stop = store.subscribe(() => {})
    store.subscribe(() => {})
    const [first, second] = client.channel.mock.calls.map((call: unknown[]) => call[0])
    expect(first).not.toBe(second)
    const rest = ['recipes', 'recipe_ingredients', 'cook_log', 'ingredient_matches', 'staples']
    const each = [...rest, 'suggestion_feedback']
    expect(tables()).toEqual([...each, ...each])

    channel.on.mockClear()
    store.subscribeShoppingList(() => {})
    expect(tables()).toEqual(['shopping_list_items'])
    stop()
    expect(client.removeChannel).toHaveBeenCalledWith(channel)
  })

  it('lists remembered matches', async () => {
    const from = vi.fn(() =>
      query({
        data: [{ ingredient_key: 'flour', product_id: 'p1', updated_at: '2026-12-01T00:00:00Z' }],
        error: null,
      }),
    )
    const store = new SupabaseRecipeStore({ from } as unknown as SupabaseClient)
    expect(await store.listMatches()).toEqual([
      { ingredientKey: 'flour', productId: 'p1', updatedAt: '2026-12-01T00:00:00Z' },
    ])
    expect(from).toHaveBeenCalledWith('ingredient_matches')
  })

  it('lists staples, or none before their migration is applied', async () => {
    const results = [
      { data: [{ name: 'Salt' }], error: null },
      { data: null, error: { code: 'PGRST205', message: 'no table' } },
      { data: null, error: { code: '42501', message: 'permission denied' } },
    ]
    const from = vi.fn(() => query(results.shift()!))
    const store = new SupabaseRecipeStore({ from } as unknown as SupabaseClient)
    expect(await store.listStaples()).toEqual(['Salt'])
    expect(await store.listStaples()).toEqual([])
    await expect(store.listStaples()).rejects.toThrow('permission denied')
  })

  it('adds a staple once, whatever its case', async () => {
    const table = query({ data: null, error: null })
    const store = new SupabaseRecipeStore({ from: () => table } as unknown as SupabaseClient)
    await store.addStaple(' Salt ')
    expect(table.upsert).toHaveBeenCalledWith(
      { name: 'Salt' },
      { onConflict: 'household_id,name_key', ignoreDuplicates: true },
    )
  })

  it('cooks through cook_recipe with normalized uses and returns the cook id', async () => {
    const rpc = vi.fn(async () => ({ data: 'c1', error: null }))
    const store = new SupabaseRecipeStore({ rpc } as unknown as SupabaseClient)
    const id = await store.cookRecipe(
      { recipeId: 'r1', cookedOn: '2026-12-10', rating: 4, notes: ' good ' },
      [
        { ingredientKey: ' Plain  FLOUR ', productId: 'p1', amount: 2, unit: 'cups' },
        { ingredientKey: 'salt', productId: 'p2', amount: null, unit: 'g' },
      ],
    )
    expect(id).toBe('c1')
    expect(rpc).toHaveBeenCalledWith('cook_recipe', {
      recipe_id: 'r1',
      cooked_on: '2026-12-10',
      rating: 4,
      notes: 'good',
      uses: [
        { ingredient_key: 'plain flour', product_id: 'p1', amount: 2, unit: 'cups' },
        { ingredient_key: 'salt', product_id: 'p2', amount: null, unit: null },
      ],
    })
  })

  it('refuses a bad amount before calling the database', async () => {
    const rpc = vi.fn()
    const store = new SupabaseRecipeStore({ rpc } as unknown as SupabaseClient)
    await expect(
      store.cookRecipe({ recipeId: 'r1', cookedOn: '2026-12-10', rating: null, notes: null }, [
        { ingredientKey: 'flour', productId: 'p1', amount: 0, unit: 'g' },
      ]),
    ).rejects.toThrow('Enter an amount above 0')
    expect(rpc).not.toHaveBeenCalled()
  })
})
