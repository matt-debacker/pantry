// How item names are compared. It imports nothing, so the Edge Functions (Deno) can use it too.

/** Lower case, single spaces, and a simple plural trimmed ("Eggs" → "egg"). */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
}

/**
 * Whether an inventory item's name covers an ingredient: every word of the
 * ingredient appears in the item's name, and the item's name ends with the
 * ingredient's last word (the thing itself). So "flour" finds "All-purpose
 * flour" and "eggs" finds "Large egg", but "egg" doesn't find "Egg noodles".
 * It's still loose: "butter" finds "Peanut butter". It only decides when the
 * household has no remembered match in stock (see planCook in matching.ts).
 */
export function nameMatches(ingredientName: string, productName: string): boolean {
  const wanted = words(ingredientName)
  const name = words(productName)
  const have = new Set(name)
  return (
    wanted.length > 0 &&
    wanted.every((w) => have.has(w)) &&
    name[name.length - 1] === wanted[wanted.length - 1]
  )
}
