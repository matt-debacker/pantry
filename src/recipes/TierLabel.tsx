import { TIER_NAMES, type Tier } from '@shelftotable/core/recipes/tiers'
import { Icon } from '../ui/icons'
import { TIER_ICONS } from './tierIcons'

/** A tier as its icon and name, or nothing when there is none. */
export function TierLabel({ tier, badge = false }: { tier: Tier | null; badge?: boolean }) {
  if (!tier) return null
  return (
    <span className={`tier tier-${tier}${badge ? ' tier-badge' : ''}`}>
      <Icon name={TIER_ICONS[tier]} size={16} />
      <span>{TIER_NAMES[tier]}</span>
    </span>
  )
}
