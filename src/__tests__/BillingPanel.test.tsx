/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BillingPanel from '../components/BillingPanel'
import { activateMockPlan, defaultSubscription } from '../billing'

afterEach(cleanup)

describe('BillingPanel', () => {
  it('shows the current plan and local test mode', () => {
    render(
      <BillingPanel
        billing={defaultSubscription('mock')}
        onCheckout={vi.fn()}
        onActivateMock={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.getByText('Test mode')).toBeTruthy()
    expect(screen.getByText('Scout')).toBeTruthy()
    expect(screen.getByText(/No card is charged/)).toBeTruthy()
  })

  it('runs a local test checkout for the monthly price', () => {
    const onActivateMock = vi.fn()
    render(
      <BillingPanel
        billing={defaultSubscription('mock')}
        onCheckout={vi.fn()}
        onActivateMock={onActivateMock}
        onCancel={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Upgrade to Trader' }))
    expect(screen.getByRole('dialog', { name: 'Test checkout' })).toBeTruthy()
    expect(screen.getByText('$19')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Pay test' }))
    expect(onActivateMock).toHaveBeenCalledWith('trader', 'monthly')
  })

  it('uses the annual price when the annual toggle is active', () => {
    const onActivateMock = vi.fn()
    render(
      <BillingPanel
        billing={defaultSubscription('mock')}
        onCheckout={vi.fn()}
        onActivateMock={onActivateMock}
        onCancel={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /Annual/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Upgrade to Desk' }))
    expect(screen.getByText('$590')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Pay test' }))
    expect(onActivateMock).toHaveBeenCalledWith('desk', 'annual')
  })

  it('does not pretend a live provider plan was canceled locally', () => {
    render(
      <BillingPanel
        billing={activateMockPlan('trader', 'monthly', 'paddle')}
        onCheckout={vi.fn()}
        onActivateMock={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: /Cancel/ })).toBeNull()
    expect(screen.getByText(/Cancel or change payment details/)).toBeTruthy()
  })

  it('lets an active test plan be canceled', () => {
    const onCancel = vi.fn()
    render(
      <BillingPanel
        billing={activateMockPlan('trader', 'monthly', 'mock')}
        onCheckout={vi.fn()}
        onActivateMock={vi.fn()}
        onCancel={onCancel}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel test plan' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
