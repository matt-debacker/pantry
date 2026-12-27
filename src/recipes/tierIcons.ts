import type { Tier } from '@shelftotable/core/recipes/tiers'
import type { IconName } from '../ui/icons'

export const TIER_ICONS: Record<Tier, IconName> = {
  winner: 'thumbsUp',
  ok: 'circleDash',
  loser: 'thumbsDown',
}
