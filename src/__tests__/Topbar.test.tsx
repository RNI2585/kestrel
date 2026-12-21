/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Topbar from '../components/Topbar'

afterEach(cleanup)

function renderTopbar(dayChangePct: number, onOpenPalette = vi.fn()) {
  return render(
    <Topbar
      autoOn={false}
      onToggleAuto={vi.fn()}
      botRunning={false}
      clock="12:00:00"
      feedBadge="Simulated feed"
      feedTitle=""
      sessionBadge="US cash open"
      sessionTitle="US equities are open"
      sessionOpen
      feedWarn={false}
      feedLive={false}
      equity={101_000}
      dayChangePct={dayChangePct}
      pendingCount={0}
      settingsActive={false}
      onOpenSettings={vi.fn()}
      onOpenPalette={onOpenPalette}
      name="Alex Mercer"
    />,
  )
}

describe('topbar equity readout', () => {
  it('shows the change since the trading day opened, not since the account opened', () => {
    renderTopbar(1.25)
    expect(screen.getByText('+1.25% today')).toBeTruthy()
  })

  it('marks a losing day as down', () => {
    const { container } = renderTopbar(-0.5)
    expect(screen.getByText('-0.50% today')).toBeTruthy()
    expect(container.querySelector('.topbar__equity-delta')?.className).toContain('down')
  })
})

describe('topbar chrome', () => {
  it('marks the free beta and opens the command palette', () => {
    const onOpenPalette = vi.fn()
    renderTopbar(0, onOpenPalette)
    expect(screen.getByText('Free beta')).toBeTruthy()
    expect(screen.getByText('US cash open')).toBeTruthy()
    expect(screen.getByText('Simulated feed').getAttribute('aria-live')).toBe('polite')
    fireEvent.click(screen.getByRole('button', { name: 'Open command palette' }))
    expect(onOpenPalette).toHaveBeenCalledOnce()
  })
})
