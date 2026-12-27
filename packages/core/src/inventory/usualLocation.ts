import type { Location } from './types'

/** Where food of each category usually goes, by category code; the pantry when not listed. */
const USUAL_LOCATIONS: Record<string, Location> = {
  produce: 'fridge',
  dairy: 'fridge',
  meat_fish: 'fridge',
  frozen: 'freezer',
}

/** The usual place for a category; the pantry when no category is chosen yet. */
export const usualLocation = (category: string): Location => USUAL_LOCATIONS[category] ?? 'pantry'
