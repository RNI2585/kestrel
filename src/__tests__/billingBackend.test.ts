import { describe, expect, it } from 'vitest'
import {
  normalizeEmail,
  paddlePriceMap,
  parsePaddleSubscription,
  parsePaddleTransaction,
  parsePaystackSubscription,
  parsePaystackTransaction,
  paystackPlanMap,
  paystackStatus,
} from '../../billing/shared'

const NOW = 1_800_000_000_000

describe('billing backend payload parsing', () => {
  it('maps public price and plan IDs to plans and cycles', () => {
    expect(
      paddlePriceMap({
        PADDLE_PRICE_TRADER_MONTHLY: 'pri_trader_m',
        PADDLE_PRICE_DESK_ANNUAL: 'pri_desk_a',
      }),
    ).toEqual({
      pri_trader_m: { plan: 'trader', cycle: 'monthly' },
      pri_desk_a: { plan: 'desk', cycle: 'annual' },
    })
    expect(
      paystackPlanMap({
        PAYSTACK_PLAN_TRADER_ANNUAL: 'PLN_trader_a',
        PAYSTACK_PLAN_DESK_MONTHLY: 'PLN_desk_m',
      }),
    ).toEqual({
      PLN_trader_a: { plan: 'trader', cycle: 'annual' },
      PLN_desk_m: { plan: 'desk', cycle: 'monthly' },
    })
  })

  it('parses a Paddle subscription and preserves its status', () => {
    const parsed = parsePaddleSubscription(
      {
        id: 'sub_123',
        customer_id: 'ctm_123',
        status: 'trialing',
        custom_data: { email: ' Buyer@Example.com ', plan: 'desk', cycle: 'annual' },
        items: [{ price: { id: 'pri_desk_a' } }],
        current_billing_period: { ends_at: '2027-01-01T00:00:00.000Z' },
      },
      { pri_desk_a: { plan: 'desk', cycle: 'annual' } },
      NOW,
    )
    expect(parsed).toMatchObject({
      provider: 'paddle',
      email: 'buyer@example.com',
      providerCustomerId: 'ctm_123',
      providerSubscriptionId: 'sub_123',
      plan: 'desk',
      cycle: 'annual',
      status: 'trialing',
      currentPeriodEnd: Date.parse('2027-01-01T00:00:00.000Z'),
      updatedAt: NOW,
    })
  })

  it('falls back to the Paddle price ID when custom data is absent', () => {
    const parsed = parsePaddleSubscription(
      {
        id: 'sub_456',
        customer_id: 'ctm_456',
        status: 'active',
        custom_data: { email: 'buyer@example.com' },
        items: [{ price: { id: 'pri_trader_m' } }],
      },
      { pri_trader_m: { plan: 'trader', cycle: 'monthly' } },
      NOW,
    )
    expect(parsed?.plan).toBe('trader')
    expect(parsed?.cycle).toBe('monthly')
  })

  it('prefers the purchased price over client-supplied plan metadata', () => {
    const parsed = parsePaddleSubscription(
      {
        id: 'sub_789',
        customer_id: 'ctm_789',
        status: 'active',
        custom_data: { email: 'buyer@example.com', plan: 'desk', cycle: 'annual' },
        items: [{ price: { id: 'pri_trader_m' } }],
      },
      { pri_trader_m: { plan: 'trader', cycle: 'monthly' } },
      NOW,
    )
    expect(parsed?.plan).toBe('trader')
    expect(parsed?.cycle).toBe('monthly')
  })

  it('rejects an unrecognized purchased price instead of trusting plan metadata', () => {
    expect(
      parsePaddleSubscription(
        {
          id: 'sub_unknown',
          status: 'active',
          custom_data: { email: 'buyer@example.com', plan: 'desk', cycle: 'annual' },
          items: [{ price: { id: 'pri_not_configured' } }],
        },
        { pri_trader_m: { plan: 'trader', cycle: 'monthly' } },
        NOW,
      ),
    ).toBeNull()
  })

  it('rejects a Paddle payload without a recognized purchased price', () => {
    expect(
      parsePaddleSubscription(
        {
          id: 'sub_no_price',
          status: 'active',
          custom_data: { email: 'buyer@example.com', plan: 'desk', cycle: 'annual' },
        },
        {},
        NOW,
      ),
    ).toBeNull()
    expect(
      parsePaddleTransaction(
        {
          id: 'txn_no_price',
          status: 'completed',
          subscription_id: 'sub_no_price',
          custom_data: { email: 'buyer@example.com', plan: 'desk', cycle: 'annual' },
        },
        {},
        NOW,
      ),
    ).toBeNull()
  })

  it('rejects a Paddle transaction without a subscription id', () => {
    expect(
      parsePaddleTransaction(
        {
          id: 'txn_one_off',
          status: 'completed',
          custom_data: { email: 'buyer@example.com' },
          items: [{ price: { id: 'pri_trader_m' } }],
        },
        { pri_trader_m: { plan: 'trader', cycle: 'monthly' } },
        NOW,
      ),
    ).toBeNull()
  })

  it('rejects an unrecognized Paddle transaction price', () => {
    expect(
      parsePaddleTransaction(
        {
          id: 'txn_unknown',
          status: 'completed',
          subscription_id: 'sub_unknown',
          custom_data: { email: 'buyer@example.com', plan: 'desk', cycle: 'annual' },
          items: [{ price: { id: 'pri_not_configured' } }],
        },
        { pri_trader_m: { plan: 'trader', cycle: 'monthly' } },
        NOW,
      ),
    ).toBeNull()
  })

  it('only claims a completed Paddle transaction', () => {
    const completed = parsePaddleTransaction(
      {
        id: 'txn_123',
        status: 'completed',
        customer_id: 'ctm_123',
        subscription_id: 'sub_123',
        custom_data: { email: 'buyer@example.com', plan: 'trader', cycle: 'monthly' },
        items: [{ price: { id: 'pri_trader_m' } }],
        billing_period: { ends_at: '2027-01-01T00:00:00.000Z' },
      },
      { pri_trader_m: { plan: 'trader', cycle: 'monthly' } },
      NOW,
    )
    expect(completed).toMatchObject({
      provider: 'paddle',
      providerSubscriptionId: 'sub_123',
      plan: 'trader',
      status: 'active',
    })
    expect(
      parsePaddleTransaction({ id: 'txn_123', status: 'ready', custom_data: {} }, {}, NOW),
    ).toBeNull()
    expect(
      parsePaddleTransaction({ id: 'txn_123', status: 'billed', custom_data: {} }, {}, NOW),
    ).toBeNull()
  })

  it('maps Paystack subscription states without treating attention as active', () => {
    expect(paystackStatus('active')).toBe('active')
    expect(paystackStatus('non-renewing')).toBe('active')
    expect(paystackStatus('attention')).toBe('past_due')
    expect(paystackStatus('completed')).toBe('canceled')
    expect(paystackStatus('some_future_state')).toBe('canceled')
  })

  it('parses a Paystack subscription using its plan code', () => {
    const parsed = parsePaystackSubscription(
      {
        subscription_code: 'SUB_123',
        status: 'active',
        customer: { email: 'Buyer@Example.com', customer_code: 'CUS_123' },
        plan: { plan_code: 'PLN_desk_a' },
        next_payment_date: '2027-01-01T00:00:00.000Z',
      },
      { PLN_desk_a: { plan: 'desk', cycle: 'annual' } },
      NOW,
    )
    expect(parsed).toMatchObject({
      provider: 'paystack',
      email: 'buyer@example.com',
      providerSubscriptionId: 'SUB_123',
      plan: 'desk',
      cycle: 'annual',
      status: 'active',
    })
  })

  it('rejects a Paystack payload without a recognized plan code', () => {
    expect(
      parsePaystackSubscription(
        {
          subscription_code: 'SUB_no_plan',
          status: 'active',
          customer: { email: 'buyer@example.com' },
          metadata: { plan: 'desk', cycle: 'annual' },
        },
        {},
        NOW,
      ),
    ).toBeNull()
  })

  it('rejects an unrecognized Paystack plan code', () => {
    expect(
      parsePaystackSubscription(
        {
          subscription_code: 'SUB_unknown',
          status: 'active',
          customer: { email: 'buyer@example.com' },
          plan: { plan_code: 'PLN_not_configured' },
        },
        { PLN_desk_a: { plan: 'desk', cycle: 'annual' } },
        NOW,
      ),
    ).toBeNull()
  })

  it('rejects a Paystack transaction that only carries plan metadata', () => {
    expect(
      parsePaystackTransaction(
        {
          reference: 'ref_metadata_only',
          status: 'success',
          customer: { email: 'buyer@example.com' },
          metadata: { plan: 'desk', cycle: 'annual' },
          subscription: { subscription_code: 'SUB_metadata_only' },
        },
        { PLN_trader_m: { plan: 'trader', cycle: 'monthly' } },
        NOW,
      ),
    ).toBeNull()
  })

  it('rejects an unrecognized Paystack transaction plan code', () => {
    expect(
      parsePaystackTransaction(
        {
          reference: 'ref_unknown',
          status: 'success',
          customer: { email: 'buyer@example.com' },
          plan: { plan_code: 'PLN_not_configured' },
          subscription: { subscription_code: 'SUB_unknown' },
        },
        { PLN_trader_m: { plan: 'trader', cycle: 'monthly' } },
        NOW,
      ),
    ).toBeNull()
  })

  it('only claims a successful Paystack transaction', () => {
    const parsed = parsePaystackTransaction(
      {
        reference: 'ref_123',
        status: 'success',
        customer: { email: 'buyer@example.com', customer_code: 'CUS_123' },
        plan: { plan_code: 'PLN_trader_m' },
        subscription: { subscription_code: 'SUB_123', next_payment_date: '2027-01-01T00:00:00Z' },
      },
      { PLN_trader_m: { plan: 'trader', cycle: 'monthly' } },
      NOW,
    )
    expect(parsed).toMatchObject({
      provider: 'paystack',
      providerSubscriptionId: 'SUB_123',
      plan: 'trader',
      cycle: 'monthly',
      status: 'active',
    })
    expect(parsePaystackTransaction({ status: 'failed' }, {}, NOW)).toBeNull()
  })

  it('rejects malformed payloads and normalizes email input', () => {
    expect(parsePaddleSubscription(null, {}, NOW)).toBeNull()
    expect(parsePaystackSubscription({}, {}, NOW)).toBeNull()
    expect(normalizeEmail('  A@B.COM ')).toBe('a@b.com')
    expect(normalizeEmail('x'.repeat(400))).toHaveLength(320)
  })
})
