import { guessCategoryFromName } from '@shelftotable/core/inventory/guessCategory'
import { BUILT_IN_CATEGORIES } from '@shelftotable/core/inventory/reference'

const guess = (name: string) => guessCategoryFromName(name, BUILT_IN_CATEGORIES)

describe('guessCategoryFromName', () => {
  it.each([
    ['Chicken breast', 'meat_fish'],
    ['  CHICKEN Thighs 500g ', 'meat_fish'],
    ['Fresh salmon', 'meat_fish'],
    ['Cherry tomatoes', 'produce'],
    ['Strawberries', 'produce'],
    ['Jalapeño', 'produce'],
    ['Whole milk', 'dairy'],
    ['Half & half', 'dairy'],
    ['Sourdough', 'bakery'],
    ['Brown rice', 'dry_goods'],
    ['Kikkoman soy sauce', 'condiments'],
    ['Tortilla chips', 'snacks'],
    ['Green tea', 'beverages'],
    ['Lemon sorbet', 'frozen'],
    ['Tomato paste', 'canned'],
  ])('guesses %s is %s', (name, category) => {
    expect(guess(name)).toBe(category)
  })

  it('goes by the last food named, and by whole phrases', () => {
    expect(guess('Chicken noodles')).toBe('dry_goods')
    expect(guess('Butter chicken')).toBe('meat_fish')
    expect(guess('Peanut butter')).toBe('condiments')
    expect(guess('Hot dogs')).toBe('meat_fish')
    expect(guess('Hot dog buns')).toBe('bakery')
    expect(guess('Baking soda')).toBe('dry_goods')
  })

  it('goes by how the food is kept', () => {
    expect(guess('Frozen peas')).toBe('frozen')
    expect(guess('Canned tuna')).toBe('canned')
    expect(guess('Dried apricots')).toBe('dry_goods')
    expect(guess('Air-dried ham')).toBe('meat_fish')
    expect(guess('Previously frozen shrimp')).toBe('meat_fish')
  })

  it('goes by the food that spoils first when there are several', () => {
    expect(guess('Beef with rice')).toBe('meat_fish')
    expect(guess('Fish and chips')).toBe('meat_fish')
  })

  it.each(['', 'Leftover', 'Rice bowl', 'Rice with gravy', 'Cooked rice', 'Fresh pasta', 'Soup'])(
    'leaves "%s" open rather than guess a long shelf life',
    (name) => {
      expect(guess(name)).toBeNull()
    },
  )

  it('leaves foods open when their category depends on how they are sold', () => {
    expect(guess('Orange juice')).toBeNull()
    expect(guess('Chicken soup')).toBeNull()
    expect(guess('Lasagne')).toBeNull()
  })

  it('only gives categories the household has', () => {
    const noMeat = BUILT_IN_CATEGORIES.filter((c) => c.code !== 'meat_fish')
    expect(guessCategoryFromName('Chicken breast', noMeat)).toBeNull()
  })
})
