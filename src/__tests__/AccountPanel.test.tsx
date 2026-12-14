/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AccountPanel from '../components/AccountPanel'
import { START_CASH, newCashFlow, startingPortfolio, type CashFlow } from '../trade'

afterEach(cleanup)

function panel(onAdjust: (amount: number) => string | null, flows: CashFlow[] = []) {
  return render(
    <AccountPanel
      portfolio={startingPortfolio()}
      equity={START_CASH}
      unrealized={0}
      flows={flows}
      onOpenSettings={vi.fn()}
      onAdjust={onAdjust}
    />,
  )
}

describe('AccountPanel capital controls', () => {
  it('deposits and withdraws through the account handler', () => {
    const onAdjust = vi.fn(() => null)
    panel(onAdjust)

    fireEvent.change(screen.getByLabelText('Paper capital'), { target: { value: '5000' } })
    fireEvent.click(screen.getByText('Deposit'))
    expect(onAdjust).toHaveBeenCalledWith(5000)

    fireEvent.change(screen.getByLabelText('Paper capital'), { target: { value: '2000' } })
    fireEvent.click(screen.getByText('Withdraw'))
    expect(onAdjust).toHaveBeenCalledWith(-2000)
  })

  it('shows the reason a withdrawal was refused', () => {
    panel(() => 'You can withdraw capital you deposited, not trading profits.')
    fireEvent.change(screen.getByLabelText('Paper capital'), { target: { value: '2000' } })
    fireEvent.click(screen.getByText('Withdraw'))
    expect(
      screen.getByText('You can withdraw capital you deposited, not trading profits.'),
    ).toBeTruthy()
  })

  it('shows the most recent capital flows', () => {
    panel(
      vi.fn(() => null),
      [newCashFlow(5_000, 1_700_000_000_000), newCashFlow(-2_000, 1_700_000_060_000)],
    )
    expect(screen.getByText('Capital flows')).toBeTruthy()
    expect(screen.getByText('+$5,000.00')).toBeTruthy()
    expect(screen.getByText('-$2,000.00')).toBeTruthy()
  })

  it('rejects an empty amount before calling the handler', () => {
    const onAdjust = vi.fn(() => null)
    panel(onAdjust)
    fireEvent.click(screen.getByText('Deposit'))
    expect(onAdjust).not.toHaveBeenCalled()
    expect(screen.getByText('Enter an amount above zero.')).toBeTruthy()
  })
})
