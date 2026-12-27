import type { Category } from './types'

/**
 * Words and phrases that say what a food is, by category code. Singular; plurals match too.
 * Foods that keep for very different times depending on how they are sold (juice, soup, tuna in a
 * can or fresh) are listed under the shorter-lived category, under `ASK_FOODS`, or not at all.
 */
const FOODS: Record<string, string> = {
  produce: `apple, apricot, artichoke, arugula, asparagus, aubergine, avocado, banana, basil, beet,
    beetroot, bean sprout, berry, blackberry, blueberry, bok choy, broccoli, brussels sprout,
    cabbage, cantaloupe, carrot, cauliflower, celery, chard, cherry, chive, cilantro, clementine,
    coriander, corn, courgette, cranberry, cucumber, dill, eggplant, fennel, fig, fruit, garlic,
    ginger, grape, grapefruit, green bean, greens, herb, jalapeno, kale, kiwi, leek, lemon, lettuce,
    lime, mandarin, mango, melon, mint, mushroom, nectarine, onion, orange, papaya, parsley, parsnip,
    pea, peach, pear, pepper, pineapple, plum, pomegranate, potato, pumpkin, radish, raspberry,
    rocket, salad, salad mix, scallion, shallot, spinach, spring mix, squash, strawberry, thyme,
    tomato, turnip, vegetable, veggie, watermelon, yam, zucchini`,
  dairy: `brie, butter, buttermilk, cheddar, cheese, cream, creme fraiche, custard, egg, feta, ghee,
    gouda, half and half, kefir, mascarpone, milk, mozzarella, parmesan, ricotta, yoghurt, yogurt`,
  meat_fish: `bacon, beef, bratwurst, breast, brisket, burger, chicken, chop, chorizo, clam, cod,
    crab, crab cake, drumstick, duck, fillet, fish, fish cake, halibut, ham, hot dog, lamb, lobster,
    meat, meatball, mince, mussel, oyster, pepperoni, pork, prawn, prosciutto, rib, salami, salmon,
    sausage, scallop, seafood, shrimp, sirloin, squid, steak, thigh, tilapia, trout, tuna, turkey,
    veal, venison, wing`,
  bakery: `bagel, baguette, bread, bread roll, brioche, bun, cake, ciabatta, croissant, donut, doughnut, loaf,
    loaves, muffin, naan, pastry, pita, scone, sourdough, tortilla`,
  frozen: 'gelato, ice cream, ice cube, ice lolly, popsicle, sorbet',
  dry_goods: `baking powder, baking soda, barley, bean, black pepper, bouillon, bouillon cube, bread
    flour, breadcrumb, bulgur, cake mix, cereal, chickpea, cinnamon, cornflour, cornmeal, cornstarch,
    couscous, cumin, flour, granola, ground pepper, lentil, macaroni, noodle, oat, oatmeal, pancake
    mix, paprika, pasta, penne, pepper flake, peppercorn, quinoa, ramen, rice, salt, salt and pepper,
    seasoning, spaghetti, spice, sugar, white pepper, yeast`,
  canned: 'baked bean, coconut milk, condensed milk, evaporated milk, refried bean, tomato paste',
  condiments: `almond butter, apple butter, barbecue sauce, bbq sauce, curry paste, dressing, fish
    sauce, honey, hot sauce, jam, jelly, ketchup, marmalade, mayo, mayonnaise, mustard, nutella, oil,
    oyster sauce, peanut butter, soy sauce, sriracha, syrup, vinegar, worcestershire sauce`,
  snacks: `almond, candy, cashew, chip, chocolate, cookie, cracker, crisps, granola bar, jerky, nut,
    peanut, pecan, pistachio, popcorn, pretzel, protein bar, raisin, rice cake, trail mix, walnut`,
  beverages: `beer, coffee, coffee bean, cola, ginger ale, lemonade, soda, soft drink, sparkling
    water, tea, tea bag, water, wine`,
}

/** Foods that could belong to several categories, so the person has to say. */
const ASK_FOODS = `broth, curry, dough, food, formula, juice, pie, pizza, pudding, sandwich, sauce,
  smoothie, soup, stew, stock`

/** Words saying a long-lasting food has been opened up or never was one: "cooked rice". */
const SPOILS_SOONER = `cooked, defrosted, fresh, fried, homemade, leftover, leftovers, prepared,
  previously, thawed`

const listed = (text: string) => text.split(',').map((entry) => entry.trim().replace(/\s+/g, ' '))
/** Every food's category code, or null for the foods to ask about. */
const CATEGORY_OF = new Map<string, string | null>([
  ...Object.entries(FOODS).flatMap(([code, foods]) =>
    listed(foods).map((food): [string, string] => [food, code]),
  ),
  ...listed(ASK_FOODS).map((food): [string, null] => [food, null]),
])
const SPOILS_SOONER_WORDS = new Set(listed(SPOILS_SOONER))
const LONGEST_PHRASE = 3

/** Food that lasts longer than this is only guessed when nothing else in the name says otherwise. */
const PERISHABLE_DAYS = 7

/** A word or phrase as typed, then the singulars it could be the plural of. */
const singulars = (text: string) => [
  text,
  text.replace(/s$/, ''),
  text.replace(/es$/, ''),
  text.replace(/ies$/, 'y'),
]

/** The category of a word or phrase; undefined when it isn't a listed food. */
function categoryOf(text: string): string | null | undefined {
  const food = singulars(text).find((form) => CATEGORY_OF.has(form))
  return food === undefined ? undefined : CATEGORY_OF.get(food)
}

/** The category of the last food named in `words`, and whether the words end with that food. */
function lastFood(words: string[]): { code: string | null; endsName: boolean } {
  for (let end = words.length; end > 0; end--) {
    for (let start = Math.max(0, end - LONGEST_PHRASE); start < end; start++) {
      const code = categoryOf(words.slice(start, end).join(' '))
      if (code !== undefined) return { code, endsName: end === words.length }
    }
  }
  return { code: null, endsName: false }
}

/** Words of a name, without amounts such as "500g", which say nothing about the food. */
const wordsOf = (text: string) =>
  text.split(/[^a-z0-9]+/).filter((word) => word && !/\d/.test(word))

/**
 * Guesses a category from a typed name ("Chicken breast" is meat & fish), or returns null when the
 * name doesn't settle it, so the person chooses. The guess sets the suggested expiry date, so it
 * errs towards food that spoils sooner:
 * - The last food named counts: "chicken noodles" are noodles.
 * - Of several foods ("beef with rice"), the one that spoils first counts.
 * - Long-lasting food needs a name that says nothing else: "brown rice" is dry goods, but "rice
 *   bowl" and "cooked rice" are left open.
 */
export function guessCategoryFromName(name: string, categories: Category[]): string | null {
  const shelfLife = (code: string) => categories.find((c) => c.code === code)?.shelfLifeDays
  const known = (code: string) => (shelfLife(code) === undefined ? null : code)
  const text = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
  const words = wordsOf(text)

  // Names listed whole, such as "half and half", which would otherwise be split below.
  const whole = categoryOf(words.join(' '))
  if (whole) return known(whole)

  const spoilsSooner = words.some((word) => SPOILS_SOONER_WORDS.has(word))
  if (!spoilsSooner) {
    if (words.includes('frozen')) return known('frozen')
    if (words.includes('canned') || words.includes('tinned')) return known('canned')
  }

  const foods = text
    .split(/[,;()/]|\b(?:and|with|in)\b/)
    .map(wordsOf)
    .filter((part) => part.length > 0)
    .map(lastFood)
  const soonest = foods
    .flatMap(({ code }) => (code && known(code) ? [code] : []))
    .sort((a, b) => shelfLife(a)! - shelfLife(b)!)[0]
  if (!soonest) return null
  // Dried fruit and herbs keep. Dried meat, such as air-dried ham, may not.
  if (words.includes('dried') && soonest === 'produce') return known('dry_goods')
  if (shelfLife(soonest)! <= PERISHABLE_DAYS) return soonest
  const settled = !spoilsSooner && foods.every(({ code, endsName }) => code && endsName)
  return settled ? soonest : null
}
