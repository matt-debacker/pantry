/**
 * Words that say how an ingredient is cut, sized or prepared, not what it is: "large eggs" are
 * eggs. Left out on purpose are words that make it a different item to buy or stock, such as
 * ground, dried, cooked, crushed, toasted, smoked, unsalted or baby.
 */
const MODIFIERS = new Set(
  `large medium small jumbo ripe large-sized medium-sized small-sized bite-sized
  chopped minced diced sliced grated shredded cubed halved quartered julienned torn snipped crumbled
  mashed peeled pitted seeded deseeded cored stemmed trimmed deveined boneless skinless bone-in skin-on
  beaten whisked melted softened squeezed sifted packed heaping
  rinsed drained washed thawed chilled cold warm lukewarm boiling`.split(/\s+/),
)

/** These only count with a modifier (or "ground") after them: "finely chopped", "freshly ground". */
const ADVERBS = new Set(
  'freshly finely roughly coarsely thinly thickly lightly loosely firmly tightly well'.split(' '),
)

const PAIRS = new Set(['extra large', 'room temperature'])

const bare = (token: string | undefined) => (token ?? '').toLowerCase().replace(/[,;.]+$/, '')

/** How many tokens the modifier starting at `index` takes, or 0 when there isn't one. */
function modifierLength(tokens: string[], index: number): number {
  const token = bare(tokens[index])
  if (MODIFIERS.has(token)) return 1
  const next = bare(tokens[index + 1])
  if (PAIRS.has(`${token} ${next}`)) return 2
  if (ADVERBS.has(token) && (MODIFIERS.has(next) || next === 'ground')) return 2
  // "extra-large" and "freshly-ground" are the same pairs written as one word.
  const parts = token.split('-')
  return parts.length === 2 && modifierLength(parts, 0) === 2 ? 1 : 0
}

/**
 * Takes the modifiers out of an ingredient's name: "small red onion" gives "red onion" and
 * "small", "peeled and diced carrots" gives "carrots" and "peeled and diced". With `leadingOnly`,
 * stops at the first other word. A name with nothing else in it is left alone.
 */
export function takeModifiers(
  text: string,
  { leadingOnly = false } = {},
): { rest: string; modifiers: string[] } {
  const tokens = text.split(/\s+/).filter(Boolean)
  const rest: string[] = []
  const runs: string[][] = []
  let run: string[] | null = null
  for (let i = 0; i < tokens.length;) {
    if (leadingOnly && rest.length > 0) {
      rest.push(...tokens.slice(i))
      break
    }
    // "and" goes along only between two modifiers.
    const joins = run !== null && bare(tokens[i]) === 'and' && modifierLength(tokens, i + 1) > 0
    const length = joins ? 1 : modifierLength(tokens, i)
    if (length === 0) {
      run = null
      rest.push(tokens[i])
      i += 1
      continue
    }
    if (run === null) runs.push((run = []))
    run.push(...tokens.slice(i, i + length))
    i += length
  }
  if (rest.length === 0) return { rest: text, modifiers: [] }
  return {
    rest: rest.join(' ').replace(/[,;]+$/, ''),
    modifiers: runs.map((words) => words.join(' ').replace(/[,;]+$/, '')),
  }
}
