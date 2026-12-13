/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AlertsPanel from '../components/AlertsPanel'
import { newAlert } from '../alerts'
import type { Instrument } from '../market'

afterEach(cleanup)

const gold: Instrument = {
  symbol: 'XAU',
  name: 'Gold',
  cls: 'Metals',
  dp: 2,
  price: 2000,
  prevClose: 1990,
  history: [1990, 1995, 2000],
  vol: 0.01,
  base: 2000,
}

function panel(overrides: Partial<ComponentProps<typeof AlertsPanel>> = {}) {
  return (
    <AlertsPanel
      instruments={[gold]}
      selected="XAU"
      alerts={[]}
      onCreate={vi.fn()}
      onUpdate={vi.fn()}
      onSnooze={vi.fn()}
      onResume={vi.fn()}
      onRearm={vi.fn()}
      onRemove={vi.fn()}
      onClearTriggered={vi.fn()}
      {...overrides}
    />
  )
}

describe('AlertsPanel', () => {
  it('arms a level on the chosen market with an optional note', () => {
    const onCreate = vi.fn()
    render(panel({ onCreate }))
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '2100' } })
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'CPI print' } })
    fireEvent.click(screen.getByText('Arm alert'))
    expect(onCreate).toHaveBeenCalledWith('XAU', 'above', 2100, 'CPI print')
  })

  it('rejects a level that is not a price', () => {
    const onCreate = vi.fn()
    render(panel({ onCreate }))
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '0' } })
    fireEvent.click(screen.getByText('Arm alert'))
    expect(onCreate).not.toHaveBeenCalled()
    expect(screen.getByText('Enter a price above zero.')).toBeTruthy()
  })

  it('shows the live distance and note on an armed alert', () => {
    const alert = newAlert('XAU', 'above', 2100, 'Breakout watch')
    render(panel({ alerts: [alert] }))
    expect(screen.getByText('5.00% away')).toBeTruthy()
    expect(screen.getByText('now 2,000.00')).toBeTruthy()
    expect(screen.getByText('Breakout watch')).toBeTruthy()
  })

  it('snoozes and resumes an armed alert', () => {
    const onSnooze = vi.fn()
    const onResume = vi.fn()
    const alert = newAlert('XAU', 'above', 2100)
    const { rerender } = render(panel({ alerts: [alert], onSnooze, onResume }))
    fireEvent.click(screen.getByText('Snooze 1h'))
    expect(onSnooze).toHaveBeenCalledTimes(1)
    expect(onSnooze.mock.calls[0][0]).toBe(alert.id)
    expect(onSnooze.mock.calls[0][1]).toBeGreaterThan(Date.now())

    rerender(panel({ alerts: [{ ...alert, snoozedUntil: Date.now() + 3_600_000 }], onResume }))
    expect(screen.getByText(/^snoozed \d+m$/)).toBeTruthy()
    fireEvent.click(screen.getByText('Resume'))
    expect(onResume).toHaveBeenCalledWith(alert.id)
  })

  it('shows a triggered alert, lets it be re-armed or removed', () => {
    const onRearm = vi.fn()
    const onRemove = vi.fn()
    const alert = { ...newAlert('XAU', 'below', 1900), triggeredAt: Date.now() }
    render(panel({ alerts: [alert], onRearm, onRemove }))
    expect(screen.getByText(/^hit /)).toBeTruthy()
    fireEvent.click(screen.getByText('Re-arm'))
    expect(onRearm).toHaveBeenCalledWith(alert.id)
    fireEvent.click(screen.getByText('Remove'))
    expect(onRemove).toHaveBeenCalledWith(alert.id)
  })

  it('edits a level in place', () => {
    const onUpdate = vi.fn()
    const alert = newAlert('XAU', 'above', 2100)
    render(panel({ alerts: [alert], onUpdate }))
    fireEvent.click(screen.getByText('Edit'))
    fireEvent.change(screen.getByLabelText('Edit price for XAU'), { target: { value: '2200' } })
    fireEvent.change(screen.getByLabelText('Edit note for XAU'), { target: { value: 'New level' } })
    fireEvent.click(screen.getByText('Save'))
    expect(onUpdate).toHaveBeenCalledWith(alert.id, {
      direction: 'above',
      price: 2200,
      note: 'New level',
    })
  })
})
