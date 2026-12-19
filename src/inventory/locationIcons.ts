import type { IconName } from '../ui/icons'
import type { Location } from '@shelftotable/core/inventory/types'

/** Each location's icon: on item tiles, and in the add form's location picker. */
export const LOCATION_ICONS: Record<Location, IconName> = {
  pantry: 'jar',
  fridge: 'fridge',
  freezer: 'snowflake',
}
