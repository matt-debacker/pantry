import {
  guessCategory,
  parsePack,
  lookupOpenFoodFacts,
  LookupUnavailableError,
} from '@shelftotable/core/barcode/openFoodFacts'

const respond = (status: number, body: unknown) =>
  vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
    )

describe('lookupOpenFoodFacts', () => {
  it('fills in name, brand, size and category', async () => {
    const fetchFn = respond(200, {
      status: 1,
      product: {
        product_name: 'Diet Coke Soft Drink',
        brands: 'Coca-Cola, The Coca-Cola Company',
        product_quantity: 4258.584,
        product_quantity_unit: 'ml',
        categories_tags: ['en:beverages', 'en:carbonated-drinks', 'en:sodas'],
      },
    })
    expect(await lookupOpenFoodFacts('0049000028911', fetchFn)).toEqual({
      name: 'Diet Coke Soft Drink',
      brand: 'Coca-Cola',
      category: 'beverages',
      packageSize: 4.259,
      packageUnit: 'L',
      pack: null,
    })
    expect(fetchFn.mock.calls[0][0]).toMatch(
      /^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/0049000028911\.json\?fields=/,
    )
  })

  it('leaves the size empty when it is missing or not in g or ml', async () => {
    const result = await lookupOpenFoodFacts(
      '1',
      respond(200, { status: 1, product: { product_name: 'Eggs', product_quantity: 12 } }),
    )
    expect(result).toMatchObject({
      name: 'Eggs',
      brand: null,
      packageSize: null,
      packageUnit: null,
    })
  })

  it('returns null for unknown codes and entries with nothing usable', async () => {
    expect(await lookupOpenFoodFacts('1', respond(404, { status: 0 }))).toBeNull()
    expect(await lookupOpenFoodFacts('1', respond(200, { status: 0 }))).toBeNull()
    expect(
      await lookupOpenFoodFacts('1', respond(200, { status: 1, product: { product_name: ' ' } })),
    ).toBeNull()
  })

  it('falls back to other name fields', async () => {
    const product = { product_name: '', product_name_en: ' ', generic_name: 'Black tea' }
    expect(await lookupOpenFoodFacts('1', respond(200, { status: 1, product }))).toMatchObject({
      name: 'Black tea',
    })
  })

  it('still suggests a category when the entry has no name', async () => {
    // Real entry 0742676400288: a tin of tea with categories but no name or brand.
    const product = { categories_tags: ['en:beverages', 'en:teas', 'en:flavored-black-teas'] }
    expect(await lookupOpenFoodFacts('1', respond(200, { status: 1, product }))).toEqual({
      name: '',
      brand: null,
      category: 'beverages',
      packageSize: null,
      packageUnit: null,
      pack: null,
    })
  })

  it('keeps entries with only a brand or a size', async () => {
    const brandOnly = { brands: 'Republic of Tea' }
    expect(
      await lookupOpenFoodFacts('1', respond(200, { status: 1, product: brandOnly })),
    ).toMatchObject({ name: '', brand: 'Republic of Tea', category: 'other' })
    const sizeOnly = { product_quantity: 250, product_quantity_unit: 'g' }
    expect(
      await lookupOpenFoodFacts('1', respond(200, { status: 1, product: sizeOnly })),
    ).toMatchObject({ name: '', packageSize: 250, packageUnit: 'g' })
  })

  it('passes a timeout signal and treats a timeout as unavailable', async () => {
    const timedOut = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'))
    await expect(lookupOpenFoodFacts('1', timedOut)).rejects.toBeInstanceOf(LookupUnavailableError)
    expect(timedOut.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
  })

  it('reports when the service cannot be reached', async () => {
    const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(lookupOpenFoodFacts('1', offline)).rejects.toBeInstanceOf(LookupUnavailableError)
    await expect(lookupOpenFoodFacts('1', respond(503, 'busy'))).rejects.toBeInstanceOf(
      LookupUnavailableError,
    )
    await expect(lookupOpenFoodFacts('1', respond(200, '<html>'))).rejects.toBeInstanceOf(
      LookupUnavailableError,
    )
  })
})

describe('guessCategory', () => {
  it('goes by the most specific tag', () => {
    expect(
      guessCategory([
        'en:plant-based-foods-and-beverages',
        'en:cereals-and-their-products',
        'en:flours',
      ]),
    ).toBe('dry_goods')
    expect(guessCategory(['en:dairies', 'en:milks'])).toBe('dairy')
    expect(guessCategory(['en:frozen-foods', 'en:frozen-vegetables'])).toBe('frozen')
  })

  it('puts anything frozen in frozen, including ice cream', () => {
    expect(guessCategory(['en:dairies', 'en:frozen-desserts', 'en:ice-creams'])).toBe('frozen')
    expect(guessCategory(['en:plant-based-foods', 'en:vegetables', 'en:frozen-peas'])).toBe(
      'frozen',
    )
  })

  it('ignores tags that say what something is not', () => {
    expect(guessCategory(['en:non-frozen-desserts', 'en:yogurts'])).toBe('dairy')
    expect(guessCategory(['en:beverages', 'en:non-alcoholic-beverages'])).toBe('beverages')
  })

  it('matches whole words only', () => {
    expect(guessCategory(['en:soft-boiled-eggs'])).toBe('other')
    expect(guessCategory(['en:champagnes'])).toBe('other')
    expect(guessCategory(['en:olive-oils'])).toBe('condiments')
  })

  it('falls back to other', () => {
    expect(guessCategory([])).toBe('other')
    expect(guessCategory(['en:something-new'])).toBe('other')
  })
})

describe('parsePack', () => {
  it('reads counted items, putting bags and pods in boxes', () => {
    expect(parsePack('20 tea bags')).toEqual({ unit: 'boxes', amount: 20, contentsUnit: 'bags' })
    expect(parsePack('16 Pods (160 g)')).toEqual({
      unit: 'boxes',
      amount: 16,
      contentsUnit: 'pods',
    })
    expect(parsePack('6 cans')).toEqual({ unit: 'packs', amount: 6, contentsUnit: 'cans' })
    expect(parsePack('2 bags')).toEqual({ unit: 'boxes', amount: 2, contentsUnit: 'bags' })
  })

  it('reads "N x size" as N items', () => {
    expect(parsePack('20 x 2 g')).toEqual({ unit: 'packs', amount: 20, contentsUnit: 'count' })
    expect(parsePack('6 × 330 ml')).toEqual({ unit: 'packs', amount: 6, contentsUnit: 'count' })
  })

  it('returns null for plain sizes, single items and unknown words', () => {
    for (const text of [
      '500 g',
      '1 L',
      '1 bag',
      '1 x 330 ml',
      '3 x',
      '12 oz',
      '3 apples',
      '',
      undefined,
    ]) {
      expect(parsePack(text), String(text)).toBeNull()
    }
  })
})
