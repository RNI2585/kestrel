export type PlanId = 'scout' | 'trader' | 'desk'

export interface Plan {
  id: PlanId
  name: string
  tagline: string
  monthly: number
  annual: number
  features: string[]
  badge?: string
}

/**
 * The public price list. The terminal stays free during beta; the billing
 * panel can run a local test checkout against these tiers until live billing
 * is switched on.
 */
export const BETA_ACCESS = {
  active: true,
  label: 'Free beta',
  headline: 'Every paid feature is free while we find the first paying desks.',
  detail:
    'No card, no trial timer, no feature gates. Early desks keep a founder discount when billing starts.',
}

export const PLANS: Plan[] = [
  {
    id: 'scout',
    name: 'Scout',
    tagline: 'Learn the tape without risk.',
    monthly: 0,
    annual: 0,
    features: [
      'One paper account',
      'Live public crypto quotes',
      'Three saved models',
      'Twenty price alerts',
      'Local backup and restore',
    ],
  },
  {
    id: 'trader',
    name: 'Trader',
    tagline: 'For one serious paper desk.',
    monthly: 19,
    annual: 190,
    badge: 'Most popular',
    features: [
      'Unlimited paper accounts',
      'Every model and backtest',
      'Broker bridge and reconciliation',
      'Capital-flow ledger and CSV export',
      'Advanced risk governor',
    ],
  },
  {
    id: 'desk',
    name: 'Desk',
    tagline: 'For small teams and prop desks.',
    monthly: 59,
    annual: 590,
    features: [
      'Everything in Trader',
      'Team seats and shared playbooks',
      'Audit export and retention controls',
      'Priority feed bridge support',
      'Onboarding for a trading team',
    ],
  },
]

export function priceFor(plan: Plan): number {
  return BETA_ACCESS.active ? 0 : plan.monthly
}
