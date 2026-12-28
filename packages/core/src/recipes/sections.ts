/** Items in a row that are in the same section; null for ones in no section. */
export interface SectionGroup<T> {
  section: string | null
  items: T[]
}

/** Splits a list into its sections, keeping its order. A section that comes back later is a new group. */
export function bySection<T>(
  items: T[],
  sectionOf: (item: T) => string | null | undefined,
): SectionGroup<T>[] {
  const groups: SectionGroup<T>[] = []
  for (const item of items) {
    const section = sectionOf(item) ?? null
    const last = groups[groups.length - 1]
    if (last && last.section === section) last.items.push(item)
    else groups.push({ section, items: [item] })
  }
  return groups
}
