/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import PlansPanel from '../components/PlansPanel'

afterEach(cleanup)

describe('PlansPanel', () => {
  it('shows the free-beta offer without a paywall', () => {
    render(<PlansPanel />)
    expect(
      screen.getByText('Every paid feature is free while we find the first paying desks.'),
    ).toBeTruthy()
    expect(screen.getByText('All features unlocked')).toBeTruthy()
    expect(screen.getAllByText('Free now')).toHaveLength(3)
    expect(screen.getAllByText('Included in your beta desk')).toHaveLength(3)
  })
})
