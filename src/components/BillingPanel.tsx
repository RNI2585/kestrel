import { useEffect, useState } from 'react'
import {
  billingProviderLabel,
  billingStatusLabel,
  checkoutReady,
  isPaidPlan,
  providerReady,
  type BillingCycle,
  type BillingState,
  type PaidPlanId,
} from '../billing'
import { money } from '../format'
import { PLANS } from '../plans'

interface Props {
  billing: BillingState
  notice?: string
  onCheckout: (plan: PaidPlanId, cycle: BillingCycle) => Promise<string | void>
  onActivateMock: (plan: PaidPlanId, cycle: BillingCycle) => void
  onCancel: () => void
}

const PAID_PLANS = PLANS.filter(
  (plan): plan is (typeof PLANS)[number] & { id: PaidPlanId } => plan.monthly > 0,
)

export default function BillingPanel({
  billing,
  notice,
  onCheckout,
  onActivateMock,
  onCancel,
}: Props) {
  const [cycle, setCycle] = useState<BillingCycle>(billing.cycle)
  const [pending, setPending] = useState<{ plan: PaidPlanId; cycle: BillingCycle } | null>(null)
  const [localNotice, setLocalNotice] = useState('')
  const [problem, setProblem] = useState('')

  const current = PLANS.find((plan) => plan.id === billing.plan) ?? PLANS[0]
  const ready = providerReady(billing.provider)
  useEffect(() => {
    setLocalNotice((currentNotice) =>
      currentNotice && currentNotice !== notice ? '' : currentNotice,
    )
  }, [notice])
  const message = localNotice || notice || ''
  const renews = billing.currentPeriodEnd
    ? new Date(billing.currentPeriodEnd).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : null

  const start = async (plan: PaidPlanId) => {
    setProblem('')
    setLocalNotice('')
    if (billing.provider === 'mock') {
      setPending({ plan, cycle })
      return
    }
    try {
      const next = await onCheckout(plan, cycle)
      if (next) setLocalNotice(next)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Checkout could not start.')
    }
  }

  return (
    <section className="panel billing" aria-labelledby="billing-title">
      <header className="panel__head">
        <h2 id="billing-title">Billing</h2>
        <span className={`status ${ready ? 'status--on' : 'status--warn'}`}>
          <i aria-hidden="true" />
          {billingProviderLabel(billing.provider)}
          {billing.provider === 'mock' ? '' : ready ? ' · ready' : ' · keys missing'}
        </span>
      </header>

      <div className="billing__summary">
        <div>
          <span>Current plan</span>
          <strong>{current.name}</strong>
        </div>
        <div>
          <span>Status</span>
          <strong>{billingStatusLabel(billing.status)}</strong>
        </div>
        <div>
          <span>{renews ? 'Renews' : 'Price'}</span>
          <strong>
            {renews ?? (current.monthly === 0 ? 'Free' : `${money(current.monthly, 0)}/mo`)}
          </strong>
        </div>
      </div>

      <p className="hint">
        {billing.provider === 'mock'
          ? 'Test mode: checkout is simulated locally. No card is charged, and the plan changes only in this browser.'
          : `Live checkout uses ${billingProviderLabel(billing.provider)}. The plan activates after the provider confirms payment; the signed webhook is the durable source of truth.`}
      </p>

      {!ready && (
        <p className="billing__problem">
          Add the {billingProviderLabel(billing.provider)} keys from <code>.env.example</code>{' '}
          before testing a real checkout.
        </p>
      )}

      <div className="billing__cycle" role="group" aria-label="Billing cycle">
        <button
          type="button"
          className={cycle === 'monthly' ? 'is-active' : ''}
          aria-pressed={cycle === 'monthly'}
          onClick={() => setCycle('monthly')}
        >
          Monthly
        </button>
        <button
          type="button"
          className={cycle === 'annual' ? 'is-active' : ''}
          aria-pressed={cycle === 'annual'}
          onClick={() => setCycle('annual')}
        >
          Annual <em>2 months free</em>
        </button>
      </div>

      <div className="billing__plans">
        {PAID_PLANS.map((plan) => {
          const active = billing.plan === plan.id
          const canCheckout = checkoutReady(billing.provider, plan.id, cycle)
          const amount = cycle === 'annual' ? plan.annual : plan.monthly
          return (
            <article className={`billing__plan${active ? ' is-active' : ''}`} key={plan.id}>
              <header>
                <h3>{plan.name}</h3>
                {active && <span className="billing__current">Current</span>}
              </header>
              <p>
                <strong>{money(amount, 0)}</strong>
                <span>/{cycle === 'annual' ? 'yr' : 'mo'}</span>
              </p>
              <button
                type="button"
                className="mini-btn"
                disabled={active || !canCheckout}
                onClick={() => void start(plan.id)}
              >
                {active ? 'Current plan' : `Upgrade to ${plan.name}`}
              </button>
            </article>
          )
        })}
      </div>

      {message && (
        <p className="billing__notice" role="status">
          {message}
        </p>
      )}
      {problem && <p className="billing__problem">{problem}</p>}

      {isPaidPlan(billing.plan) && billing.provider === 'mock' && (
        <button type="button" className="mini-btn mini-btn--quiet" onClick={onCancel}>
          Cancel test plan
        </button>
      )}
      {isPaidPlan(billing.plan) && billing.provider !== 'mock' && (
        <p className="hint">
          Cancel or change payment details in your {billingProviderLabel(billing.provider)} account.
          This panel follows the entitlement reported by the signed webhook.
        </p>
      )}

      {pending && (
        <div className="billing__checkout" role="dialog" aria-label="Test checkout">
          <div>
            <strong>Test checkout</strong>
            <p>
              {PLANS.find((plan) => plan.id === pending.plan)?.name} ·{' '}
              {pending.cycle === 'annual' ? 'annual' : 'monthly'} ·{' '}
              {money(
                pending.cycle === 'annual'
                  ? (PLANS.find((plan) => plan.id === pending.plan)?.annual ?? 0)
                  : (PLANS.find((plan) => plan.id === pending.plan)?.monthly ?? 0),
                0,
              )}
            </p>
            <p className="hint">No card is charged. This only changes the local test plan.</p>
          </div>
          <div className="billing__checkout-actions">
            <button
              type="button"
              className="mini-btn"
              onClick={() => {
                onActivateMock(pending.plan, pending.cycle)
                setPending(null)
              }}
            >
              Pay test
            </button>
            <button
              type="button"
              className="mini-btn mini-btn--quiet"
              onClick={() => setPending(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
