import { money } from '../format'
import { BETA_ACCESS, PLANS, priceFor } from '../plans'

export default function PlansPanel() {
  return (
    <section className="panel plans" aria-labelledby="plans-title">
      <header className="panel__head">
        <h2 id="plans-title">Plans &amp; access</h2>
        <span className="plans__badge">{BETA_ACCESS.label}</span>
      </header>

      <div className="plans__intro">
        <div>
          <strong>{BETA_ACCESS.headline}</strong>
          <p>{BETA_ACCESS.detail}</p>
        </div>
        <span className="plans__unlocked">All features unlocked</span>
      </div>

      <div className="plans__grid">
        {PLANS.map((plan) => {
          const price = priceFor(plan)
          return (
            <article className={`plan${plan.badge ? ' plan--featured' : ''}`} key={plan.id}>
              <header className="plan__head">
                <h3>{plan.name}</h3>
                {plan.badge && <span className="plan__badge">{plan.badge}</span>}
              </header>
              <p className="plan__tagline">{plan.tagline}</p>
              <div className="plan__price">
                <strong>{price === 0 ? 'Free now' : `${money(price, 0)}/mo`}</strong>
                {BETA_ACCESS.active && plan.monthly > 0 && (
                  <span>
                    <s>{money(plan.monthly, 0)}/mo</s> after beta
                  </span>
                )}
                {!BETA_ACCESS.active && plan.annual > 0 && (
                  <span>{money(plan.annual, 0)}/yr billed annually</span>
                )}
              </div>
              <ul className="plan__features">
                {plan.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
              <span className="plan__access">Included in your beta desk</span>
            </article>
          )
        })}
      </div>

      <p className="hint plans__note">
        Live billing is off while the product earns its first customers. The tiers above are the
        planned offer, not a paywall: every feature in this build is available today. Use the
        billing panel below to test the upgrade flow without charging a card.
      </p>
    </section>
  )
}
